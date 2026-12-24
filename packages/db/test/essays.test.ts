import { describe, expect, it } from "vitest";

// node:sqlite is built into Node 22.5+/24 (repo engines).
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
  uuidv7,
  type DatabaseDriver,
  type EssaySubmission,
  type Profile,
} from "@study-platform/core";

import {
  applyImport,
  EssayRepository,
  exportSnapshot,
  integrityCheck,
  migrate,
  MIGRATIONS,
  ProfileRepository,
  SCHEMA_VERSION,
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
const NOW = "2026-12-22T10:00:00.000Z";
const profile: Profile = {
  id: uuidv7(),
  displayName: "Gabriel",
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: deviceId,
};

function makeEssay(overrides: Partial<EssaySubmission> = {}): EssaySubmission {
  return {
    id: uuidv7(),
    profileId: profile.id,
    theme: "Tema de teste",
    text: "Texto da redação de teste, com parágrafos.\n\nSegundo parágrafo.",
    correction: {
      competencies: [
        { id: "C1", score: 120, comment: "Bom domínio." },
        { id: "C2", score: 160, comment: "Tema bem abordado." },
        { id: "C3", score: 120, comment: "Argumentos claros." },
        { id: "C4", score: 160, comment: "Boa coesão." },
        { id: "C5", score: 80, comment: "Proposta incompleta." },
      ],
      total: 640,
      strengths: ["Tese clara"],
      fixes: ["Detalhar a proposta"],
      weakestParagraph: { index: 2, rewrite: "Reescrito.", why: "Mais coeso." },
      overallComment: "Bom texto.",
    },
    aiProvider: "pollinations",
    aiModel: "openai-fast",
    correctedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: deviceId,
    ...overrides,
  };
}

describe("R1.9 essay persistence (migration v5)", () => {
  it("migrates a v4 database additively and keeps existing data", async () => {
    const db = nodeDriver();
    const v4 = MIGRATIONS.filter((migration) => migration.version <= 4);
    expect(await migrate(db, v4)).toBe(4);
    await new ProfileRepository(db).upsert(profile);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6); // v6: Refinement 2 Slice A
    expect(await integrityCheck(db)).toBe(true);
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
    expect(await new EssayRepository(db).listForProfile(profile.id)).toEqual([]);
  });

  it("round-trips essays with correction JSON and tombstones", async () => {
    const db = nodeDriver();
    await migrate(db);
    await new ProfileRepository(db).upsert(profile);
    const repo = new EssayRepository(db);
    const essay = makeEssay();
    const draft = makeEssay({
      correction: null,
      aiProvider: null,
      aiModel: null,
      correctedAt: null,
    });
    await repo.upsert(essay);
    await repo.upsert(draft);
    expect(await repo.get(essay.id)).toEqual(essay);
    expect(await repo.listForProfile(profile.id)).toHaveLength(2);
    await repo.softDelete(draft.id, NOW);
    const live = await repo.listForProfile(profile.id);
    expect(live.map((entry) => entry.id)).toEqual([essay.id]);
    expect(await repo.listAll(true)).toHaveLength(2);
  });

  it("exports and imports essays (merge + replace), older snapshots lack them", async () => {
    const db = nodeDriver();
    await migrate(db);
    await new ProfileRepository(db).upsert(profile);
    const essay = makeEssay();
    await new EssayRepository(db).upsert(essay);
    const snapshot = await exportSnapshot(db);
    expect(snapshot.essays).toEqual([essay]);

    const other = nodeDriver();
    await migrate(other);
    const merged = await applyImport(
      other,
      { ...EMPTY_COLLECTION, profiles: [profile], essays: [essay] },
      "merge",
    );
    expect(merged.essays.inserted).toBe(1);
    expect(await new EssayRepository(other).get(essay.id)).toEqual(essay);
    // Re-import is unchanged; a newer tombstone wins on merge.
    const again = await applyImport(
      other,
      { ...EMPTY_COLLECTION, profiles: [profile], essays: [essay] },
      "merge",
    );
    expect(again.essays.unchanged).toBe(1);
    const tombstone = {
      ...essay,
      deletedAt: "2026-12-23T10:00:00.000Z",
      updatedAt: "2026-12-23T10:00:00.000Z",
    };
    const deleted = await applyImport(
      other,
      { ...EMPTY_COLLECTION, profiles: [profile], essays: [tombstone] },
      "merge",
    );
    expect(deleted.essays.updated).toBe(1);
    expect(await new EssayRepository(other).listForProfile(profile.id)).toEqual([]);

    // Replace wipes essays and inserts the file as-is.
    const replaced = await applyImport(
      other,
      { ...EMPTY_COLLECTION, profiles: [profile] },
      "replace",
    );
    expect(replaced.essays.inserted).toBe(0);
    expect(await new EssayRepository(other).listAll(true)).toEqual([]);
    expect(await integrityCheck(other)).toBe(true);
  });

  it("rejects a correction whose total is not the competency sum", async () => {
    const db = nodeDriver();
    await migrate(db);
    await new ProfileRepository(db).upsert(profile);
    const bad = makeEssay();
    bad.correction = { ...bad.correction!, total: 1000 };
    await expect(new EssayRepository(db).upsert(bad)).rejects.toThrow();
  });
});
