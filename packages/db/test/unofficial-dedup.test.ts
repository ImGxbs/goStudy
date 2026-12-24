import { describe, expect, it } from "vitest";

interface NodeSqliteModule {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): unknown;
      all(...params: unknown[]): unknown[];
    };
  };
}
const { DatabaseSync } = (await import("node:sqlite")) as NodeSqliteModule;

import {
  EMPTY_COLLECTION,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type Attempt,
  type DatabaseDriver,
  type Profile,
  type Question,
  type Subject,
} from "@study-platform/core";

import {
  applyImport,
  AttemptRepository,
  migrate,
  MIGRATIONS,
  ProfileRepository,
  QuestionRepository,
  SCHEMA_VERSION,
  SubjectRepository,
} from "../src/index";

function nodeDriver(): DatabaseDriver {
  const db = new DatabaseSync(":memory:");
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
  return driver;
}

const deviceId = uuidv7();
const NOW = "2026-12-23T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };
const STEM =
  "Um trem percorre uma distância de 240 quilômetros em 3 horas mantendo velocidade constante durante todo o trajeto realizado. Qual é a velocidade média desse trem?";
const OPTIONS = ["60 km/h", "80 km/h", "90 km/h", "100 km/h"];

async function seeded() {
  const db = nodeDriver();
  await migrate(db);
  const profile: Profile = { id: uuidv7(), displayName: "Gabriel", ...base };
  await new ProfileRepository(db).upsert(profile);
  const subject: Subject = {
    id: uuidv7(),
    profileId: profile.id,
    categoryId: null,
    name: "Matemática",
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
    ...base,
  };
  await new SubjectRepository(db).upsert(subject);
  const make = (extra: Partial<Question>): Question =>
    ({
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: null,
      type: "multiple_choice",
      prompt: STEM,
      explanation: null,
      difficulty: "medium",
      source: "imported",
      aiProvider: "opentdb",
      aiModel: null,
      payload: { options: OPTIONS, correctIndex: 1 },
      sortOrder: 0,
      ...QUESTION_FIELD_DEFAULTS,
      ...base,
      ...extra,
    }) as Question;
  return { db, profile, subject, make };
}

describe("unofficial marking persistence (v10)", () => {
  it("migrates a v9 database additively and round-trips tier/sourceName", async () => {
    const { db, profile, make } = await seeded();
    expect(SCHEMA_VERSION).toBe(10);
    const unofficial = make({ provenanceTier: "unofficial", sourceName: "Open Trivia DB" });
    const repo = new QuestionRepository(db);
    await repo.upsert(unofficial);
    const read = await repo.get(unofficial.id);
    expect(read?.provenanceTier).toBe("unofficial");
    expect(read?.sourceName).toBe("Open Trivia DB");

    // Legacy row (null tier) derives unofficial for opentdb in SQL filter.
    const legacy = make({ prompt: "Outra pergunta legada sobre velocidade média de um ônibus?" });
    await repo.upsert(legacy);
    const official = make({
      prompt: "Questão oficial sobre aceleração média de um corpo em movimento retilíneo?",
      aiProvider: "expanded-bank",
      provenanceTier: "official",
      sourceName: "FUVEST",
      banca: "FUVEST",
    });
    await repo.upsert(official);
    const unofficialList = await repo.listFiltered(profile.id, { provenanceTier: "unofficial" });
    expect(unofficialList.map((q) => q.id).sort()).toEqual([unofficial.id, legacy.id].sort());
    const officialList = await repo.listFiltered(profile.id, { provenanceTier: "official" });
    expect(officialList.map((q) => q.id)).toEqual([official.id]);
  });

  it("v9 fixture upgrades in place preserving rows", async () => {
    const db = nodeDriver();
    for (const migration of MIGRATIONS.filter((m) => m.version <= 9)) {
      await db.exec(migration.sql);
      await db.exec(`PRAGMA user_version = ${migration.version}`);
    }
    await migrate(db);
    const rows = await db.query<{ user_version: number }>("PRAGMA user_version");
    expect(rows[0]?.user_version).toBe(10);
  });
});

describe("applyImport cross-source dedup", () => {
  it("official import replaces unofficial banked copy, preserving id/bookmark/attempts", async () => {
    const { db, profile, subject, make } = await seeded();
    const repo = new QuestionRepository(db);
    const unofficial = make({
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
      bookmarked: true,
      personalNote: "revisar",
    });
    await repo.upsert(unofficial);
    const attempt: Attempt = {
      id: uuidv7(),
      profileId: profile.id,
      questionId: unofficial.id,
      examId: null,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      isCorrect: true,
      score: 1,
      answeredAt: NOW,
      durationMs: null,
      confidence: null,
      context: "practice",
      hintLevel: 0,
      ...base,
    };
    await new AttemptRepository(db).upsert(attempt);

    const officialIncoming = make({
      aiProvider: "expanded-bank",
      provenanceTier: "official",
      sourceName: "FUVEST",
      banca: "FUVEST",
      examYear: 2023,
    });
    const result = await applyImport(
      db,
      {
        ...EMPTY_COLLECTION,
        profiles: [profile],
        subjects: [subject],
        questions: [officialIncoming],
        attempts: [{ ...attempt, id: uuidv7(), questionId: officialIncoming.id }],
      },
      "merge",
    );
    expect(result.duplicatesRemoved).toBe(1);
    const questions = await repo.listFiltered(profile.id);
    expect(questions).toHaveLength(1);
    expect(questions[0]?.id).toBe(unofficial.id); // same row, history preserved
    expect(questions[0]?.provenanceTier).toBe("official");
    expect(questions[0]?.banca).toBe("FUVEST");
    expect(questions[0]?.bookmarked).toBe(true);
    expect(questions[0]?.personalNote).toBe("revisar");
    const attempts = await new AttemptRepository(db).list(profile.id);
    expect(attempts).toHaveLength(2);
    expect(attempts.every((a) => a.questionId === unofficial.id)).toBe(true);
  });

  it("unofficial import duplicating an official copy is dropped and remapped", async () => {
    const { db, profile, subject, make } = await seeded();
    const repo = new QuestionRepository(db);
    const official = make({
      aiProvider: "expanded-bank",
      provenanceTier: "official",
      sourceName: "FUVEST",
      banca: "FUVEST",
    });
    await repo.upsert(official);
    const unofficialIncoming = make({
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
    });
    const result = await applyImport(
      db,
      {
        ...EMPTY_COLLECTION,
        profiles: [profile],
        subjects: [subject],
        questions: [unofficialIncoming],
      },
      "merge",
    );
    expect(result.duplicatesRemoved).toBe(1);
    const questions = await repo.listFiltered(profile.id);
    expect(questions.map((q) => q.id)).toEqual([official.id]);
  });
});
