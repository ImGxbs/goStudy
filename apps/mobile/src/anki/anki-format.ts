/**
 * Anki legacy collection (schema 11, `collection.anki21` /
 * `collection.anki2`) read/write over the core DatabaseDriver
 * port. On device the driver is expo-sqlite (deserialize for
 * import, a temp database + serialize for export); in tests it
 * is node:sqlite. No WASM, no native module beyond expo-sqlite.
 *
 * Reading maps notes+cards to goStudy-shaped cards: template
 * field references decide front/back (reversed cards swap
 * correctly), cloze notes keep {{c1::...}} fronts with other
 * deletions filled in, deck names and tags travel verbatim, and
 * scheduling (type/queue/due/ivl/factor/reps/lapses, FSRS
 * memory state in cards.data) is preserved where goStudy has a
 * home for it. Writing produces a schema-11 collection Anki
 * imports natively, with Basic + Cloze note types.
 */
import type { DatabaseDriver } from "@study-platform/core";

import {
  AnkiError,
  MAX_IMPORT_CARDS,
  ankiChecksum,
  ankiGuid,
  cleanAnkiField,
  clozeAnswersFor,
  clozeFrontFor,
  clozeIndexes,
  collectionCrtSeconds,
  escapeAnkiField,
  sanitizeExportedTag,
  sanitizeImportedTag,
  schedulingFromAnki,
  schedulingToAnki,
  templateFieldRefs,
  type AnkiScheduling,
  type ParsedAnkiCard,
} from "./anki-logic";

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

interface ColRow {
  crt: number;
  ver: number;
  models: string;
  decks: string;
}

interface CardNoteRow {
  card_id: number;
  nid: number;
  did: number;
  ord: number;
  type: number;
  queue: number;
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  data: string;
  mid: number;
  tags: string;
  flds: string;
}

interface AnkiModelField {
  name: string;
  ord?: number;
}
interface AnkiModelTemplate {
  name?: string;
  ord?: number;
  qfmt?: string;
  afmt?: string;
}
interface AnkiModel {
  id?: number;
  name?: string;
  type?: number;
  flds?: AnkiModelField[];
  tmpls?: AnkiModelTemplate[];
}

export interface ParsedAnkiCollection {
  cards: ParsedAnkiCard[];
  /** Cards present in the collection (before caps/skips). */
  totalCards: number;
  /** Cards skipped: empty front/back after cleanup. */
  skippedInvalid: number;
  /** Cards beyond MAX_IMPORT_CARDS, not imported. */
  skippedOverLimit: number;
  /** Media references replaced by placeholders. */
  mediaRefs: number;
  /** Suspended/buried cards imported as new. */
  suspended: number;
  deckNames: string[];
  schemaVersion: number;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function fsrsState(data: string): { stability: number | null; difficultyState: number | null } {
  try {
    const parsed = JSON.parse(data || "{}") as { s?: unknown; d?: unknown };
    const s = typeof parsed.s === "number" && parsed.s > 0 ? parsed.s : null;
    const d = typeof parsed.d === "number" && parsed.d >= 1 && parsed.d <= 10 ? parsed.d : null;
    return { stability: s, difficultyState: d };
  } catch {
    return { stability: null, difficultyState: null };
  }
}

const FIELD_SEP = "\u001f";

/**
 * Read a legacy Anki collection through an open driver.
 * Throws AnkiError("corrupt_collection" | "unsupported_schema").
 */
export async function readAnkiCollection(
  driver: DatabaseDriver,
  now: Date = new Date(),
): Promise<ParsedAnkiCollection> {
  let tables: { name: string }[];
  try {
    tables = await driver.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
  } catch {
    throw new AnkiError("corrupt_collection", "A coleção do .apkg está ilegível");
  }
  const tableNames = new Set(tables.map((row) => row.name));
  if (!tableNames.has("notes") || !tableNames.has("cards")) {
    throw new AnkiError("unsupported_schema", "Formato de coleção do Anki não suportado");
  }

  let col: ColRow | undefined;
  let models: Record<string, AnkiModel> = {};
  const deckNameById = new Map<number, string>();
  if (tableNames.has("col")) {
    const rows = await driver
      .query<ColRow>("SELECT crt, ver, models, decks FROM col LIMIT 1")
      .catch(() => [] as ColRow[]);
    col = rows[0];
    if (col) {
      models = parseJsonObject(col.models) as Record<string, AnkiModel>;
      for (const [id, deck] of Object.entries(parseJsonObject(col.decks))) {
        const name = (deck as { name?: unknown })?.name;
        if (typeof name === "string" && name) deckNameById.set(Number(id), name);
      }
    }
  }
  // Newer collections keep decks in their own table (names joined
  // by \x1f); read it when present, col.decks wins on conflicts.
  if (tableNames.has("decks")) {
    const rows = await driver
      .query<{ id: number; name: string }>("SELECT id, name FROM decks")
      .catch(() => [] as { id: number; name: string }[]);
    for (const row of rows) {
      if (!deckNameById.has(row.id) && typeof row.name === "string") {
        deckNameById.set(row.id, row.name.split(FIELD_SEP).join("::"));
      }
    }
  }
  if (Object.keys(models).length === 0) {
    throw new AnkiError("unsupported_schema", "Tipos de nota do .apkg não encontrados");
  }

  const countRows = await driver.query<{ n: number }>("SELECT COUNT(*) AS n FROM cards");
  const totalCards = countRows[0]?.n ?? 0;

  const rows = await driver.query<CardNoteRow>(
    `SELECT cards.id AS card_id, cards.nid, cards.did, cards.ord, cards.type,
            cards.queue, cards.due, cards.ivl, cards.factor, cards.reps,
            cards.lapses, cards.data, notes.mid, notes.tags, notes.flds
       FROM cards JOIN notes ON notes.id = cards.nid
      ORDER BY cards.id ASC
      LIMIT ?`,
    [MAX_IMPORT_CARDS],
  );

  const lastReviewByCard = new Map<number, number>();
  if (tableNames.has("revlog")) {
    const revRows = await driver
      .query<{ cid: number; last_id: number }>(
        "SELECT cid, MAX(id) AS last_id FROM revlog GROUP BY cid",
      )
      .catch(() => [] as { cid: number; last_id: number }[]);
    for (const row of revRows) lastReviewByCard.set(row.cid, row.last_id);
  }

  const crtSeconds = col?.crt ?? 0;
  const cards: ParsedAnkiCard[] = [];
  const deckNames = new Set<string>();
  let skippedInvalid = 0;
  let mediaRefs = 0;
  let suspended = 0;

  for (const row of rows) {
    const model = models[String(row.mid)];
    const rawFields = (row.flds ?? "").split(FIELD_SEP);
    const fieldNames = [...(model?.flds ?? [])]
      .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0))
      .map((field) => field.name);
    const cleaned = rawFields.map((field) => cleanAnkiField(field));
    const cardMedia = cleaned.reduce((sum, field) => sum + field.mediaRefs, 0);
    const valueByName = new Map<string, string>();
    fieldNames.forEach((name, index) => valueByName.set(name, cleaned[index]?.text ?? ""));

    let front = "";
    let back = "";
    const clozeFieldIndex = cleaned.findIndex((field) =>
      clozeIndexes(field.text).includes(row.ord + 1),
    );
    const isCloze = model?.type === 1 || clozeFieldIndex >= 0;
    if (isCloze && clozeFieldIndex >= 0) {
      const text = cleaned[clozeFieldIndex]?.text ?? "";
      const target = row.ord + 1;
      front = clozeFrontFor(text, target);
      const answers = clozeAnswersFor(text, target);
      const extras = cleaned
        .filter((field, index) => index !== clozeFieldIndex && field.text)
        .map((field) => field.text);
      back = [answers.join(", "), ...extras].filter(Boolean).join("\n\n");
    } else {
      const templates = [...(model?.tmpls ?? [])].sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0));
      const template = templates[row.ord] ?? templates[0];
      const qRefs = template ? templateFieldRefs(template.qfmt ?? "") : [];
      const aRefs = template ? templateFieldRefs(template.afmt ?? "") : [];
      if (qRefs.length > 0) {
        front = qRefs
          .map((name) => valueByName.get(name) ?? "")
          .filter(Boolean)
          .join("\n\n");
        const backRefs = aRefs.filter((name) => !qRefs.includes(name));
        const backParts = backRefs.map((name) => valueByName.get(name) ?? "").filter(Boolean);
        // Fields no template shows still carry user data: keep
        // them on the back, labeled, instead of dropping them.
        fieldNames.forEach((name, index) => {
          const value = cleaned[index]?.text ?? "";
          if (value && !qRefs.includes(name) && !aRefs.includes(name)) {
            backParts.push(`${name}: ${value}`);
          }
        });
        back = backParts.join("\n\n");
      } else {
        front = cleaned[0]?.text ?? "";
        back = cleaned
          .slice(1)
          .map((field) => field.text)
          .filter(Boolean)
          .join("\n\n");
      }
    }

    front = front.trim().slice(0, 10_000);
    back = back.trim().slice(0, 20_000);
    if (!front || !back) {
      skippedInvalid += 1;
      continue;
    }

    const deckName = deckNameById.get(row.did) ?? "Default";
    deckNames.add(deckName);
    const tags = [
      ...new Set(
        (row.tags ?? "")
          .split(/\s+/)
          .map(sanitizeImportedTag)
          .filter((tag): tag is string => tag !== null),
      ),
    ].slice(0, 20);
    const { scheduling, suspended: wasSuspended } = schedulingFromAnki(
      {
        type: row.type,
        queue: row.queue,
        due: row.due,
        ivl: row.ivl,
        factor: row.factor,
        reps: row.reps,
        lapses: row.lapses,
        ...fsrsState(row.data),
        lastReviewedAtMs: lastReviewByCard.get(row.card_id) ?? null,
      },
      crtSeconds,
      now,
    );
    if (wasSuspended) suspended += 1;
    mediaRefs += cardMedia;
    cards.push({
      front,
      back,
      deckName,
      tags,
      scheduling,
      mediaRefs: cardMedia,
      suspended: wasSuspended,
    });
  }

  return {
    cards,
    totalCards,
    skippedInvalid,
    skippedOverLimit: Math.max(0, totalCards - rows.length),
    mediaRefs,
    suspended,
    deckNames: [...deckNames],
    schemaVersion: col?.ver ?? 11,
  };
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

export interface AnkiExportCard {
  front: string;
  back: string;
  deckName: string;
  tags: string[];
  scheduling: AnkiScheduling;
}

export const ANKI_SCHEMA_SQL = `
CREATE TABLE col (
  id integer primary key, crt integer not null, mod integer not null,
  scm integer not null, ver integer not null, dty integer not null,
  usn integer not null, ls integer not null, conf text not null,
  models text not null, decks text not null, dconf text not null,
  tags text not null
);
CREATE TABLE notes (
  id integer primary key, guid text not null, mid integer not null,
  mod integer not null, usn integer not null, tags text not null,
  flds text not null, sfld integer not null, csum integer not null,
  flags integer not null, data text not null
);
CREATE TABLE cards (
  id integer primary key, nid integer not null, did integer not null,
  ord integer not null, mod integer not null, usn integer not null,
  type integer not null, queue integer not null, due integer not null,
  ivl integer not null, factor integer not null, reps integer not null,
  lapses integer not null, left integer not null, odue integer not null,
  odid integer not null, flags integer not null, data text not null
);
CREATE TABLE revlog (
  id integer primary key, cid integer not null, usn integer not null,
  ease integer not null, ivl integer not null, lastIvl integer not null,
  factor integer not null, time integer not null, type integer not null
);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn ON notes (usn);
CREATE INDEX ix_cards_usn ON cards (usn);
CREATE INDEX ix_revlog_usn ON revlog (usn);
CREATE INDEX ix_cards_nid ON cards (nid);
CREATE INDEX ix_cards_sched ON cards (did, queue, due);
CREATE INDEX ix_revlog_cid ON revlog (cid);
CREATE INDEX ix_notes_csum ON notes (csum);
`;

const CARD_CSS =
  ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }";

function modelJson(id: number, name: string, type: 0 | 1, nowMs: number): Record<string, unknown> {
  const field = (fieldName: string, ord: number) => ({
    name: fieldName,
    ord,
    sticky: false,
    rtl: false,
    font: "Arial",
    size: 20,
    media: [],
  });
  const base = {
    id,
    name,
    type,
    mod: Math.floor(nowMs / 1000),
    usn: -1,
    sortf: 0,
    did: 1,
    css: CARD_CSS,
    latexPre:
      "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n",
    latexPost: "\\end{document}",
    tags: [],
    vers: [],
  };
  if (type === 1) {
    return {
      ...base,
      flds: [field("Text", 0), field("Extra", 1)],
      tmpls: [
        {
          name: "Cloze",
          ord: 0,
          qfmt: "{{cloze:Text}}",
          afmt: "{{cloze:Text}}<br>\n{{Extra}}",
          bqfmt: "",
          bafmt: "",
          did: null,
          bfont: "",
          bsize: 0,
        },
      ],
      req: [[0, "any", [0]]],
    };
  }
  return {
    ...base,
    flds: [field("Front", 0), field("Back", 1)],
    tmpls: [
      {
        name: "Card 1",
        ord: 0,
        qfmt: "{{Front}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
        bqfmt: "",
        bafmt: "",
        did: null,
        bfont: "",
        bsize: 0,
      },
    ],
    req: [[0, "any", [0]]],
  };
}

function deckJson(id: number, name: string, nowMs: number): Record<string, unknown> {
  return {
    id,
    name,
    mod: Math.floor(nowMs / 1000),
    usn: -1,
    lrnToday: [0, 0],
    revToday: [0, 0],
    newToday: [0, 0],
    timeToday: [0, 0],
    collapsed: false,
    browserCollapsed: false,
    desc: "",
    dyn: 0,
    conf: 1,
    extendNew: 10,
    extendRev: 50,
  };
}

const DCONF_JSON = {
  "1": {
    id: 1,
    name: "Default",
    replayq: true,
    lapse: { leechFails: 8, minInt: 1, delays: [10], leechAction: 0, mult: 0 },
    rev: { perDay: 200, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, ease4: 1.3, bury: true, minSpace: 1 },
    timer: 0,
    maxTaken: 60,
    usn: 0,
    new: {
      perDay: 20,
      delays: [1, 10],
      separate: true,
      ints: [1, 4, 7],
      initialFactor: 2500,
      bury: true,
      order: 1,
    },
    mod: 0,
    autoplay: true,
  },
};

/**
 * Write export cards into an empty database as a legacy Anki
 * collection. The caller serializes the database image and
 * packs it with packApkg. Returns note/card counts written.
 */
export async function writeAnkiCollection(
  driver: DatabaseDriver,
  exportCards: readonly AnkiExportCard[],
  now: Date = new Date(),
): Promise<{ notes: number; cards: number; decks: number }> {
  if (exportCards.length === 0) {
    throw new AnkiError("empty_export", "Nenhum flashcard para exportar");
  }
  const nowMs = now.getTime();
  const nowSeconds = Math.floor(nowMs / 1000);
  const crtSeconds = collectionCrtSeconds(now);
  const basicModelId = nowMs;
  const clozeModelId = nowMs + 1;

  const deckIdByName = new Map<string, number>();
  let nextDeckId = nowMs + 10;
  for (const card of exportCards) {
    if (!deckIdByName.has(card.deckName)) {
      deckIdByName.set(card.deckName, nextDeckId);
      nextDeckId += 1;
    }
  }
  const decks: Record<string, unknown> = { "1": deckJson(1, "Default", nowMs) };
  for (const [name, id] of deckIdByName) decks[String(id)] = deckJson(id, name, nowMs);
  const models = {
    [String(basicModelId)]: modelJson(basicModelId, "Basic (goStudy)", 0, nowMs),
    [String(clozeModelId)]: modelJson(clozeModelId, "Cloze (goStudy)", 1, nowMs),
  };
  const conf = {
    nextPos: exportCards.length + 1,
    estTimes: true,
    activeDecks: [1],
    sortType: "noteFld",
    timeLim: 0,
    sortBackwards: false,
    addToCur: true,
    curDeck: 1,
    newBury: true,
    newSpread: 0,
    dueCounts: true,
    curModel: basicModelId,
    collapseTime: 1200,
  };

  await driver.exec(ANKI_SCHEMA_SQL);
  let nextId = nowMs + 1000;
  let notes = 0;
  let cards = 0;
  let newPosition = 0;
  await driver.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
       VALUES (1, ?, ?, ?, 11, 0, -1, 0, ?, ?, ?, ?, '{}')`,
      [
        crtSeconds,
        nowMs,
        nowMs,
        JSON.stringify(conf),
        JSON.stringify(models),
        JSON.stringify(decks),
        JSON.stringify(DCONF_JSON),
      ],
    );
    for (const card of exportCards) {
      const cloze = clozeIndexes(card.front);
      const isCloze = cloze.length > 0;
      const noteId = nextId;
      nextId += 1;
      const sortField = cleanAnkiField(card.front).text;
      const tags = [
        ...new Set(card.tags.map(sanitizeExportedTag).filter((tag): tag is string => tag !== null)),
      ];
      await tx.run(
        `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
         VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')`,
        [
          noteId,
          ankiGuid(`${card.deckName}\u0000${card.front}\u0000${card.back}`),
          isCloze ? clozeModelId : basicModelId,
          nowSeconds,
          tags.length > 0 ? ` ${tags.join(" ")} ` : "",
          `${escapeAnkiField(card.front)}${FIELD_SEP}${escapeAnkiField(card.back)}`,
          sortField,
          ankiChecksum(sortField),
        ],
      );
      notes += 1;
      const ords = isCloze ? cloze.map((index) => index - 1) : [0];
      for (const [position, ord] of ords.entries()) {
        newPosition += 1;
        const scheduling =
          position === 0
            ? schedulingToAnki(card.scheduling, crtSeconds, newPosition)
            : schedulingToAnki({ ...card.scheduling, state: "new" }, crtSeconds, newPosition);
        await tx.run(
          `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl,
                              factor, reps, lapses, left, odue, odid, flags, data)
           VALUES (?, ?, ?, ?, ?, -1, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`,
          [
            nextId,
            noteId,
            deckIdByName.get(card.deckName) ?? 1,
            ord,
            nowSeconds,
            scheduling.type,
            scheduling.queue,
            scheduling.due,
            scheduling.ivl,
            scheduling.factor,
            scheduling.reps,
            scheduling.lapses,
            scheduling.left,
            scheduling.data,
          ],
        );
        nextId += 1;
        cards += 1;
      }
    }
  });
  return { notes, cards, decks: deckIdByName.size };
}
