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

import { EMPTY_COLLECTION, uuidv7, type DatabaseDriver, type Profile } from "@study-platform/core";

import {
  applyImport,
  DatabaseTooNewError,
  exportSnapshot,
  integrityCheck,
  migrate,
  MIGRATIONS,
  PreferencesRepository,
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
function makeProfile(name: string, updatedAt = "2026-12-21T10:00:00.000Z"): Profile {
  return {
    id: uuidv7(),
    displayName: name,
    createdAt: "2026-12-21T09:00:00.000Z",
    updatedAt,
    deletedAt: null,
    originDeviceId: deviceId,
  };
}

describe("migrations", () => {
  it("migrates an empty database and is idempotent", async () => {
    const db = nodeDriver();
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await integrityCheck(db)).toBe(true);
  });

  it("preserves data in a v1 fixture database", async () => {
    const db = nodeDriver();
    // Fixture: schema v1 applied by hand, with existing user data.
    await db.exec(MIGRATIONS[0]!.sql);
    await db.exec("PRAGMA user_version = 1");
    const profile = makeProfile("Gabriel");
    await new ProfileRepository(db).upsert(profile);
    await migrate(db);
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
  });

  it("refuses a database newer than the app", async () => {
    const db = nodeDriver();
    await migrate(db);
    await db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    await expect(migrate(db)).rejects.toBeInstanceOf(DatabaseTooNewError);
  });

  it("applies a future migration in order (mechanism)", async () => {
    const db = nodeDriver();
    const future = [
      ...MIGRATIONS,
      { version: SCHEMA_VERSION + 1, sql: "CREATE TABLE future_probe (id TEXT PRIMARY KEY);" },
    ];
    expect(await migrate(db, future)).toBe(SCHEMA_VERSION + 1);
    expect(await migrate(db, future)).toBe(SCHEMA_VERSION + 1);
  });
});

describe("repositories", () => {
  it("CRUD + soft delete + preferences round-trip", async () => {
    const db = nodeDriver();
    await migrate(db);
    const profiles = new ProfileRepository(db);
    const profile = makeProfile("Gabriel");
    await profiles.upsert(profile);
    const prefs = new PreferencesRepository(db);
    await prefs.set({
      profileId: profile.id,
      key: "locale",
      value: "en-US",
      updatedAt: profile.updatedAt,
      originDeviceId: deviceId,
    });
    expect((await prefs.get(profile.id, "locale"))?.value).toBe("en-US");
    await profiles.softDelete(profile.id, "2026-12-21T11:00:00.000Z");
    expect(await profiles.list()).toHaveLength(0);
    expect(await profiles.list(true)).toHaveLength(1);
  });

  it("rolls back a failed transaction", async () => {
    const db = nodeDriver();
    await migrate(db);
    const profile = makeProfile("Gabriel");
    await expect(
      db.transaction(async (tx) => {
        await new ProfileRepository(tx).upsert(profile);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await new ProfileRepository(db).list(true)).toHaveLength(0);
  });
});

describe("applyImport", () => {
  it("merge: insert, newer-wins update, older kept, tombstone propagates", async () => {
    const db = nodeDriver();
    await migrate(db);
    const local = makeProfile("Gabriel", "2026-12-21T10:00:00.000Z");
    await new ProfileRepository(db).upsert(local);

    const newer = { ...local, displayName: "Gabriel S.", updatedAt: "2026-12-21T12:00:00.000Z" };
    const other = makeProfile("Ana");
    let result = await applyImport(db, { ...EMPTY_COLLECTION, profiles: [newer, other] }, "merge");
    expect(result.profiles).toEqual({ inserted: 1, updated: 1, unchanged: 0 });
    expect((await new ProfileRepository(db).get(local.id))?.displayName).toBe("Gabriel S.");

    // Older copy must not overwrite; newer tombstone deletes.
    const stale = { ...local, displayName: "Stale" };
    const tombstone = {
      ...other,
      deletedAt: "2026-12-21T13:00:00.000Z",
      updatedAt: "2026-12-21T13:00:00.000Z",
    };
    result = await applyImport(db, { ...EMPTY_COLLECTION, profiles: [stale, tombstone] }, "merge");
    expect(result.profiles).toEqual({ inserted: 0, updated: 1, unchanged: 1 });
    expect(await new ProfileRepository(db).list()).toHaveLength(1);
  });

  it("replace wipes and imports atomically; snapshot round-trips", async () => {
    const db = nodeDriver();
    await migrate(db);
    await new ProfileRepository(db).upsert(makeProfile("Old"));
    const incoming = makeProfile("New");
    const collection = {
      ...EMPTY_COLLECTION,
      profiles: [incoming],
      preferences: [
        {
          profileId: incoming.id,
          key: "locale",
          value: "pt-BR",
          updatedAt: incoming.updatedAt,
          originDeviceId: deviceId,
        },
      ],
      devices: [],
    };
    await applyImport(db, collection, "replace");
    expect(await exportSnapshot(db)).toEqual(collection);
  });

  it("failed import leaves the database untouched", async () => {
    const db = nodeDriver();
    await migrate(db);
    const local = makeProfile("Gabriel");
    await new ProfileRepository(db).upsert(local);
    const bad = {
      ...EMPTY_COLLECTION,
      profiles: [makeProfile("Ok")],
      preferences: [
        {
          profileId: "missing-profile-id",
          key: "locale",
          value: "pt-BR",
          updatedAt: local.updatedAt,
          originDeviceId: deviceId,
        },
      ],
      devices: [],
    };
    await expect(applyImport(db, bad, "merge")).rejects.toThrow();
    expect(await new ProfileRepository(db).list(true)).toEqual([local]);
  });
});
