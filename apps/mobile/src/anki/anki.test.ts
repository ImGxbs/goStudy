import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";

// node:sqlite is built into Node 22.5+/24 (repo engines).
interface NodeSqliteModule {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): unknown;
      all(...params: unknown[]): unknown[];
    };
    serialize(): Uint8Array;
    deserialize(bytes: Uint8Array): void;
  };
}
const { DatabaseSync } = (await import("node:sqlite")) as NodeSqliteModule;

import type { DatabaseDriver, Flashcard, Profile } from "@study-platform/core";
import {
  FlashcardRepository,
  migrate,
  ProfileRepository,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
} from "@study-platform/db";

import { ANKI_SCHEMA_SQL, readAnkiCollection, writeAnkiCollection } from "./anki-format";
import { applyAnkiImport, collectAnkiExport } from "./anki-import";
import {
  AnkiError,
  ankiChecksum,
  ankiGuid,
  cleanAnkiField,
  clozeFrontFor,
  deckNameFor,
  isSafeZipEntryName,
  packApkg,
  schedulingFromAnki,
  sha1Hex,
  splitDeckName,
  templateFieldRefs,
  unpackApkg,
  type AnkiScheduling,
} from "./anki-logic";

function nodeDriver(bytes?: Uint8Array): { driver: DatabaseDriver; serialize: () => Uint8Array } {
  const db = new DatabaseSync(":memory:");
  if (bytes) db.deserialize(bytes);
  const driver: DatabaseDriver = {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params = []) => {
      db.prepare(sql).run(...params);
    },
    query: async <T>(sql: string, params: readonly (string | number | null)[] = []) =>
      db.prepare(sql).all(...params) as T[],
    transaction: async (work) => {
      db.exec("BEGIN");
      try {
        const result = await work(driver);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { driver, serialize: () => db.serialize() };
}

const NOW = new Date("2026-12-24T12:00:00.000Z");
const scheduling = (over: Partial<AnkiScheduling> = {}): AnkiScheduling => ({
  state: "new",
  dueAt: NOW.toISOString(),
  intervalDays: 0,
  easeFactor: 2.5,
  repetitions: 0,
  lapses: 0,
  lastReviewedAt: null,
  stability: null,
  difficultyState: null,
  ...over,
});

describe("anki logic primitives", () => {
  it("sha1 matches known vectors; checksum/guid are deterministic", () => {
    expect(sha1Hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha1Hex("Matemática")).toHaveLength(40);
    expect(ankiChecksum("abc")).toBe(0xa9993e36);
    expect(ankiGuid("deck\0front\0back")).toBe(ankiGuid("deck\0front\0back"));
    expect(ankiGuid("a")).toHaveLength(10);
  });

  it("cleans HTML, keeps cloze, placeholders media honestly", () => {
    const cleaned = cleanAnkiField(
      'Capital &amp; maior cidade?<br><div>Ver <b>mapa</b> <img src="brasil.png"> [sound:oi.mp3]</div>',
    );
    expect(cleaned.text).toContain("Capital & maior cidade?");
    expect(cleaned.text).toContain("[imagem: brasil.png]");
    expect(cleaned.text).toContain("[áudio: oi.mp3]");
    expect(cleaned.mediaRefs).toBe(2);
    expect(cleanAnkiField("A {{c1::mitocôndria::organela}} produz ATP").text).toBe(
      "A {{c1::mitocôndria::organela}} produz ATP",
    );
    expect(cleanAnkiField("&#231;&#xE3;o &nbsp; fim").text).toBe("ção fim");
  });

  it("cloze front hides only the target deletion", () => {
    const text = "{{c1::Paris}} é a capital da {{c2::França::país}}";
    expect(clozeFrontFor(text, 2)).toBe("Paris é a capital da {{c1::França::país}}");
    expect(clozeFrontFor(text, 1)).toBe("{{c1::Paris}} é a capital da França");
  });

  it("template refs ignore modifiers and FrontSide", () => {
    expect(templateFieldRefs("{{type:Front}} {{hint:Extra}}")).toEqual(["Front", "Extra"]);
    expect(templateFieldRefs("{{FrontSide}}<hr>{{Back}} {{#Tags}}x{{/Tags}}")).toEqual(["Back"]);
  });

  it("deck names split into subject/topic and back", () => {
    expect(splitDeckName("Matemática::Álgebra::Funções", "Anki")).toEqual({
      subject: "Matemática",
      topic: "Álgebra › Funções",
    });
    expect(splitDeckName("Default", "Anki")).toEqual({ subject: "Anki", topic: null });
    expect(deckNameFor("Matemática", "Álgebra")).toBe("Matemática::Álgebra");
    expect(deckNameFor("A::B", null)).toBe("A : B");
  });

  it("scheduling converts review/learning/suspended rows", () => {
    const crt = Math.floor(new Date(2026, 11, 20).getTime() / 1000);
    const review = schedulingFromAnki(
      {
        type: 2,
        queue: 2,
        due: 10,
        ivl: 21,
        factor: 2300,
        reps: 5,
        lapses: 1,
        stability: 12.5,
        difficultyState: 6,
        lastReviewedAtMs: NOW.getTime(),
      },
      crt,
      NOW,
    );
    expect(review.scheduling.state).toBe("review");
    expect(review.scheduling.intervalDays).toBe(21);
    expect(review.scheduling.easeFactor).toBe(2.3);
    expect(review.scheduling.stability).toBe(12.5);
    expect(new Date(review.scheduling.dueAt).getTime()).toBe((crt + 10 * 86_400) * 1000);

    const suspended = schedulingFromAnki(
      {
        type: 2,
        queue: -1,
        due: 10,
        ivl: 21,
        factor: 2500,
        reps: 5,
        lapses: 0,
        stability: null,
        difficultyState: null,
        lastReviewedAtMs: null,
      },
      crt,
      NOW,
    );
    expect(suspended.suspended).toBe(true);
    expect(suspended.scheduling.state).toBe("new");
  });
});

describe("apkg zip safety", () => {
  it("rejects unsafe entry names", () => {
    expect(isSafeZipEntryName("collection.anki21")).toBe(true);
    expect(isSafeZipEntryName("../evil")).toBe(false);
    expect(isSafeZipEntryName("/abs/path")).toBe(false);
    expect(isSafeZipEntryName("a\\b")).toBe(false);
    expect(isSafeZipEntryName("C:/evil")).toBe(false);
    expect(isSafeZipEntryName("a//b")).toBe(false);
  });

  it("packs and unpacks; media counted, not extracted", () => {
    const { driver, serialize } = nodeDriver();
    return writeAnkiCollection(
      driver,
      [{ front: "Q", back: "A", deckName: "Bio", tags: [], scheduling: scheduling() }],
      NOW,
    ).then(() => {
      const packed = packApkg(serialize());
      const contents = unpackApkg(packed);
      expect(contents.collectionEntry).toBe("collection.anki21");
      expect(contents.mediaFiles).toBe(0);
      // A deck with media payloads: counted from headers only.
      const withMedia = zipSync({
        "collection.anki2": contents.collectionBytes,
        media: new TextEncoder().encode('{"0":"a.png","1":"b.mp3"}'),
        "0": new Uint8Array([1, 2, 3]),
        "1": new Uint8Array([4, 5]),
        "../evil": new Uint8Array([9]),
      });
      const unpacked = unpackApkg(withMedia);
      expect(unpacked.collectionEntry).toBe("collection.anki2");
      expect(unpacked.mediaFiles).toBe(2);
      expect(unpacked.ignoredEntries).toBe(1);
    });
  });

  it("typed errors for non-apkg and new-schema-only files", () => {
    expect(() => unpackApkg(new TextEncoder().encode("hello"))).toThrowError(
      expect.objectContaining({ code: "not_apkg" }),
    );
    const newOnly = zipSync({
      "collection.anki21b": new Uint8Array([1, 2, 3]),
      media: new TextEncoder().encode("{}"),
    });
    expect(() => unpackApkg(newOnly)).toThrowError(
      expect.objectContaining({ code: "unsupported_schema" }),
    );
    expect(new AnkiError("too_large", "x").code).toBe("too_large");
  });
});

describe("collection write -> read round-trip", () => {
  it("preserves front/back/deck/tags/cloze/scheduling", async () => {
    const { driver, serialize } = nodeDriver();
    const written = await writeAnkiCollection(
      driver,
      [
        {
          front: "Capital da França?",
          back: "Paris\n\nCidade luz",
          deckName: "Geografia::Europa",
          tags: ["capitais", "prova final"],
          scheduling: scheduling({
            state: "review",
            dueAt: "2027-01-10T12:00:00.000Z",
            intervalDays: 17,
            easeFactor: 2.3,
            repetitions: 6,
            lapses: 1,
            stability: 20.5,
            difficultyState: 5.5,
          }),
        },
        {
          front: "A {{c1::mitocôndria}} produz {{c2::ATP}}",
          back: "Bioenergética",
          deckName: "Biologia",
          tags: [],
          scheduling: scheduling(),
        },
      ],
      NOW,
    );
    expect(written).toEqual({ notes: 2, cards: 3, decks: 2 });

    const contents = unpackApkg(packApkg(serialize()));
    const reader = nodeDriver(contents.collectionBytes);
    const parsed = await readAnkiCollection(reader.driver, NOW);
    expect(parsed.totalCards).toBe(3);
    expect(parsed.skippedInvalid).toBe(0);
    expect(parsed.deckNames.sort()).toEqual(["Biologia", "Geografia::Europa"]);

    const basic = parsed.cards.find((card) => card.front.startsWith("Capital"));
    expect(basic?.back).toBe("Paris\n\nCidade luz");
    expect(basic?.tags).toEqual(["capitais", "prova_final"]);
    expect(basic?.scheduling.state).toBe("review");
    expect(basic?.scheduling.intervalDays).toBe(17);
    expect(basic?.scheduling.easeFactor).toBe(2.3);
    expect(basic?.scheduling.repetitions).toBe(6);
    expect(basic?.scheduling.stability).toBe(20.5);
    // Review due is day-granular in Anki (days since crt).
    expect(
      Math.abs(Date.parse(basic?.scheduling.dueAt ?? "") - Date.parse("2027-01-10T12:00:00Z")),
    ).toBeLessThanOrEqual(86_400_000);

    const clozeCards = parsed.cards.filter((card) => card.deckName === "Biologia");
    expect(clozeCards.map((card) => card.front).sort()).toEqual([
      "A mitocôndria produz {{c1::ATP}}",
      "A {{c1::mitocôndria}} produz ATP",
    ]);
    expect(clozeCards[0]?.back).toContain("Bioenergética");
  });

  it("reads a hand-built legacy Anki export (reversed, extra field, media, suspended)", async () => {
    const { driver, serialize } = nodeDriver();
    await driver.exec(ANKI_SCHEMA_SQL);
    const crt = Math.floor(new Date(2026, 0, 1).getTime() / 1000);
    const models = {
      "111": {
        id: 111,
        name: "Basic (and reversed card)",
        type: 0,
        flds: [
          { name: "Front", ord: 0 },
          { name: "Back", ord: 1 },
          { name: "Fonte", ord: 2 },
        ],
        tmpls: [
          { name: "Card 1", ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr>{{Back}}" },
          { name: "Card 2", ord: 1, qfmt: "{{Back}}", afmt: "{{FrontSide}}<hr>{{Front}}" },
        ],
      },
    };
    const decks = {
      "1": { id: 1, name: "Default" },
      "222": { id: 222, name: "História::Brasil" },
    };
    await driver.run("INSERT INTO col VALUES (1, ?, 0, 0, 11, 0, -1, 0, '{}', ?, ?, '{}', '{}')", [
      crt,
      JSON.stringify(models),
      JSON.stringify(decks),
    ]);
    const sep = "\u001f";
    await driver.run(
      "INSERT INTO notes VALUES (1000, 'g1', 111, 0, -1, ' brasil prova ', ?, 'x', 0, 0, '')",
      [
        `Quem proclamou a República?${sep}Deodoro da Fonseca <img src="deodoro.jpg">${sep}Livro p. 42`,
      ],
    );
    await driver.run("INSERT INTO notes VALUES (1001, 'g2', 111, 0, -1, '', ?, 'y', 0, 0, '')", [
      `Só frente${sep}${sep}`,
    ]);
    // Card 1: review in História::Brasil; card 2: reversed, suspended.
    await driver.run(
      "INSERT INTO cards VALUES (2000, 1000, 222, 0, 0, -1, 2, 2, 360, 30, 2600, 8, 2, 0, 0, 0, 0, ?)",
      [JSON.stringify({ s: 33.3, d: 4.2 })],
    );
    await driver.run(
      "INSERT INTO cards VALUES (2001, 1000, 222, 1, 0, -1, 0, -1, 5, 0, 2500, 0, 0, 0, 0, 0, 0, '')",
    );
    await driver.run(
      "INSERT INTO cards VALUES (2002, 1001, 1, 0, 0, -1, 0, 0, 1, 0, 2500, 0, 0, 0, 0, 0, 0, '')",
    );
    await driver.run("INSERT INTO revlog VALUES (?, 2000, -1, 3, 30, 12, 2600, 4000, 1)", [
      NOW.getTime() - 86_400_000,
    ]);

    const parsed = await readAnkiCollection(nodeDriver(serialize()).driver, NOW);
    expect(parsed.totalCards).toBe(3);
    expect(parsed.skippedInvalid).toBe(1); // empty back
    expect(parsed.suspended).toBe(1);
    expect(parsed.mediaRefs).toBe(2); // image appears on both cards of the note

    const forward = parsed.cards.find((card) => card.front.startsWith("Quem proclamou"));
    expect(forward?.back).toContain("Deodoro da Fonseca [imagem: deodoro.jpg]");
    expect(forward?.back).toContain("Fonte: Livro p. 42");
    expect(forward?.tags).toEqual(["brasil", "prova"]);
    expect(forward?.scheduling.state).toBe("review");
    expect(forward?.scheduling.stability).toBe(33.3);
    expect(forward?.scheduling.lastReviewedAt).toBe(
      new Date(NOW.getTime() - 86_400_000).toISOString(),
    );

    const reversed = parsed.cards.find((card) => card.suspended);
    expect(reversed?.front).toContain("Deodoro da Fonseca");
    expect(reversed?.back).toContain("Quem proclamou a República?");
    expect(reversed?.scheduling.state).toBe("new");
  });
});

describe("app database round-trip (export -> import -> dedup)", () => {
  async function freshAppDb(profileId: string) {
    const { driver } = nodeDriver();
    await migrate(driver);
    const profile: Profile = {
      id: profileId,
      displayName: "Gabriel",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      deletedAt: null,
      originDeviceId: "device-1",
    };
    await new ProfileRepository(driver).upsert(profile);
    return driver;
  }

  it("exports goStudy cards and imports them into a fresh profile", async () => {
    const source = await freshAppDb("profile-a");
    const base = {
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      deletedAt: null,
      originDeviceId: "device-1",
    };
    await new SubjectRepository(source).upsert({
      id: "subject-bio",
      profileId: "profile-a",
      categoryId: null,
      name: "Biologia",
      colorToken: null,
      icon: null,
      sortOrder: 0,
      archivedAt: null,
      isFavorite: false,
      ...base,
    });
    await new TopicRepository(source).upsert({
      id: "topic-cel",
      profileId: "profile-a",
      subjectId: "subject-bio",
      parentTopicId: null,
      name: "Citologia",
      sortOrder: 0,
      isFavorite: false,
      ...base,
    });
    await new TagRepository(source).upsert({
      id: "tag-prova",
      profileId: "profile-a",
      name: "prova final",
      colorToken: null,
      ...base,
    });
    const card: Flashcard = {
      id: "card-1",
      profileId: "profile-a",
      subjectId: "subject-bio",
      topicId: "topic-cel",
      front: "Função da mitocôndria?",
      back: "Produzir ATP",
      source: "manual",
      aiProvider: null,
      aiModel: null,
      ...scheduling({ state: "review", intervalDays: 9, repetitions: 4 }),
      dueAt: "2027-01-02T12:00:00.000Z",
      ...base,
    };
    await new FlashcardRepository(source).upsert(card);
    await new TagAssignmentRepository(source).upsert({
      id: "assign-1",
      profileId: "profile-a",
      tagId: "tag-prova",
      entityType: "flashcard",
      entityId: "card-1",
      ...base,
    });

    const exportCards = await collectAnkiExport(source, "profile-a");
    expect(exportCards).toHaveLength(1);
    expect(exportCards[0]?.deckName).toBe("Biologia::Citologia");
    expect(exportCards[0]?.tags).toEqual(["prova final"]);

    const { driver: collectionDriver, serialize } = nodeDriver();
    await writeAnkiCollection(collectionDriver, exportCards, NOW);
    const contents = unpackApkg(packApkg(serialize()));
    const parsed = await readAnkiCollection(nodeDriver(contents.collectionBytes).driver, NOW);

    const target = await freshAppDb("profile-b");
    let counter = 0;
    const newId = () => `imported-${(counter += 1)}`;
    const outcome = await applyAnkiImport(target, {
      profileId: "profile-b",
      deviceId: "device-2",
      cards: parsed.cards,
      fallbackSubject: "Anki",
      now: NOW,
      newId,
    });
    expect(outcome).toEqual({
      imported: 1,
      duplicates: 0,
      subjectsCreated: 1,
      topicsCreated: 1,
      tagsCreated: 1,
    });
    const imported = await new FlashcardRepository(target).listFiltered("profile-b");
    expect(imported[0]?.front).toBe("Função da mitocôndria?");
    expect(imported[0]?.back).toBe("Produzir ATP");
    expect(imported[0]?.source).toBe("imported");
    expect(imported[0]?.state).toBe("review");
    expect(imported[0]?.intervalDays).toBe(9);
    const subjects = await new SubjectRepository(target).list("profile-b");
    expect(subjects.map((s) => s.name)).toEqual(["Biologia"]);
    const topics = await new TopicRepository(target).list("profile-b");
    expect(topics.map((topic) => topic.name)).toEqual(["Citologia"]);

    // Re-importing the same file is a no-op (dedup).
    const again = await applyAnkiImport(target, {
      profileId: "profile-b",
      deviceId: "device-2",
      cards: parsed.cards,
      fallbackSubject: "Anki",
      now: NOW,
      newId,
    });
    expect(again.imported).toBe(0);
    expect(again.duplicates).toBe(1);
    expect(again.subjectsCreated).toBe(0);
  });

  it("matches existing subjects by normalized name and dedups within the file", async () => {
    const target = await freshAppDb("profile-c");
    const base = {
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      deletedAt: null,
      originDeviceId: "device-1",
    };
    await new SubjectRepository(target).upsert({
      id: "subject-mat",
      profileId: "profile-c",
      categoryId: null,
      name: "Matemática",
      colorToken: null,
      icon: null,
      sortOrder: 0,
      archivedAt: null,
      isFavorite: false,
      ...base,
    });
    const parsedCard = {
      front: "2 + 2?",
      back: "4",
      deckName: "matematica::Aritmética",
      tags: [],
      scheduling: scheduling(),
      mediaRefs: 0,
      suspended: false,
    };
    let counter = 0;
    const outcome = await applyAnkiImport(target, {
      profileId: "profile-c",
      deviceId: "device-1",
      cards: [parsedCard, parsedCard],
      fallbackSubject: "Anki",
      now: NOW,
      newId: () => `id-${(counter += 1)}`,
    });
    expect(outcome.imported).toBe(1);
    expect(outcome.duplicates).toBe(1);
    expect(outcome.subjectsCreated).toBe(0);
    expect(outcome.topicsCreated).toBe(1);
    const cards = await new FlashcardRepository(target).listFiltered("profile-c");
    expect(cards[0]?.subjectId).toBe("subject-mat");
  });
});
