/**
 * Pre-APK Slice 1 (M1/M2/M3) at the storage layer:
 * - scoped drivers refuse cross-profile writes (entity, FK reference,
 *   soft delete, preferences, per-profile meta, profile/device rows);
 * - exportSnapshot reads inside one transaction (consistent backup);
 * - quickIntegrityCheck + migration beforeMigrate rollback hook.
 */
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
  uuidv7,
  type DatabaseDriver,
  type Profile,
  type Subject,
  type Topic,
} from "@study-platform/core";

import {
  CrossProfileWriteError,
  databaseUserVersion,
  DeviceRepository,
  exportSnapshot,
  META_KEYS,
  MetaRepository,
  migrate,
  MIGRATIONS,
  PreferencesRepository,
  ProfileRepository,
  quickIntegrityCheck,
  SubjectRepository,
  TopicRepository,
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

const NOW = "2026-12-22T10:00:00.000Z";
const base = {
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: uuidv7(),
};

function makeProfile(name: string): Profile {
  return { id: uuidv7(), displayName: name, ...base };
}

function makeSubject(profileId: string, name = "Matemática"): Subject {
  return {
    id: uuidv7(),
    profileId,
    categoryId: null,
    name,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
    ...base,
  };
}

async function seededTwoProfiles() {
  const db = nodeDriver();
  await migrate(db);
  const a = makeProfile("A");
  const b = makeProfile("B");
  await new ProfileRepository(db).upsert(a);
  await new ProfileRepository(db).upsert(b);
  const subjectA = makeSubject(a.id);
  const subjectB = makeSubject(b.id, "História");
  await new SubjectRepository(db).upsert(subjectA);
  await new SubjectRepository(db).upsert(subjectB);
  return { db, a, b, subjectA, subjectB };
}

function scoped(db: DatabaseDriver, profileId: string): DatabaseDriver {
  return { ...db, profileScopeId: profileId };
}

describe("M1 scoped-driver write isolation", () => {
  it("allows own-profile writes, refuses another profile's entity", async () => {
    const { db, a, b } = await seededTwoProfiles();
    const driverA = scoped(db, a.id);
    await new SubjectRepository(driverA).upsert(makeSubject(a.id, "Física"));
    await expect(new SubjectRepository(driverA).upsert(makeSubject(b.id))).rejects.toBeInstanceOf(
      CrossProfileWriteError,
    );
    expect(await new SubjectRepository(db).list(b.id)).toHaveLength(1);
  });

  it("refuses moving an existing row to another profile", async () => {
    const { db, a, b, subjectB } = await seededTwoProfiles();
    await expect(
      new SubjectRepository(scoped(db, a.id)).upsert({ ...subjectB, profileId: a.id }),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
    expect((await new SubjectRepository(db).get(subjectB.id))?.profileId).toBe(b.id);
  });

  it("refuses referencing a parent row of another profile (or missing)", async () => {
    const { db, a, subjectB } = await seededTwoProfiles();
    const topic: Topic = {
      id: uuidv7(),
      profileId: a.id,
      subjectId: subjectB.id,
      parentTopicId: null,
      name: "Invasão",
      sortOrder: 0,
      isFavorite: false,
      ...base,
    };
    await expect(new TopicRepository(scoped(db, a.id)).upsert(topic)).rejects.toBeInstanceOf(
      CrossProfileWriteError,
    );
    await expect(
      new TopicRepository(scoped(db, a.id)).upsert({ ...topic, subjectId: uuidv7() }),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
  });

  it("softDelete refuses another profile's row, deletes own", async () => {
    const { db, a, subjectA, subjectB } = await seededTwoProfiles();
    const repo = new SubjectRepository(scoped(db, a.id));
    await expect(repo.softDelete(subjectB.id, NOW)).rejects.toBeInstanceOf(CrossProfileWriteError);
    expect((await new SubjectRepository(db).get(subjectB.id))?.deletedAt).toBeNull();
    await repo.softDelete(subjectA.id, NOW);
    expect((await new SubjectRepository(db).get(subjectA.id))?.deletedAt).toBe(NOW);
  });

  it("preferences, per-profile meta, profile/device rows are scoped", async () => {
    const { db, a, b } = await seededTwoProfiles();
    const driverA = scoped(db, a.id);
    await new PreferencesRepository(driverA).set({
      profileId: a.id,
      key: "k",
      value: "1",
      updatedAt: NOW,
      originDeviceId: base.originDeviceId,
    });
    await expect(
      new PreferencesRepository(driverA).set({
        profileId: b.id,
        key: "k",
        value: "2",
        updatedAt: NOW,
        originDeviceId: base.originDeviceId,
      }),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
    await new MetaRepository(driverA).set(`${META_KEYS.achievementsPrefix}${a.id}`, "[]");
    await expect(
      new MetaRepository(driverA).set(`${META_KEYS.achievementsPrefix}${b.id}`, "[]"),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
    await expect(
      new MetaRepository(driverA).set(META_KEYS.activeProfileId, b.id),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
    // Device-level meta stays writable (theme, locale, device settings).
    await new MetaRepository(driverA).set(META_KEYS.deviceThemeId, "gostudy");
    await expect(new ProfileRepository(driverA).upsert(makeProfile("C"))).rejects.toBeInstanceOf(
      CrossProfileWriteError,
    );
    await expect(
      new DeviceRepository(driverA).upsert({
        id: uuidv7(),
        label: "phone",
        platform: "android",
        firstSeenAt: NOW,
        ...base,
      }),
    ).rejects.toBeInstanceOf(CrossProfileWriteError);
  });

  it("meta cache list/delete by prefix stays profile-scoped (Slice 3)", async () => {
    const { db, a, b } = await seededTwoProfiles();
    const driverA = scoped(db, a.id);
    const meta = new MetaRepository(driverA);
    await meta.set("lesson_search_cache:pt:5:algebra", '{"at":1}');
    await meta.set("lesson_search_cache:pt:5:geometria", '{"at":2}');
    await meta.set(`${META_KEYS.aiCachePrefix}${a.id}`, "{}");
    const listed = await meta.listByPrefix("lesson_search_cache:");
    expect(listed.map((entry) => entry.key)).toEqual([
      "lesson_search_cache:pt:5:algebra",
      "lesson_search_cache:pt:5:geometria",
    ]);
    await meta.delete("lesson_search_cache:pt:5:algebra");
    expect(await meta.get("lesson_search_cache:pt:5:algebra")).toBeNull();
    expect(await meta.listByPrefix("lesson_search_cache:")).toHaveLength(1);
    // Clearing another profile's AI cache is refused (M1 scope).
    await expect(meta.delete(`${META_KEYS.aiCachePrefix}${b.id}`)).rejects.toBeInstanceOf(
      CrossProfileWriteError,
    );
    await meta.delete(`${META_KEYS.aiCachePrefix}${a.id}`);
    expect(await meta.get(`${META_KEYS.aiCachePrefix}${a.id}`)).toBeNull();
  });

  it("unscoped drivers keep legacy behavior (import/restore/seeding)", async () => {
    const { db, b } = await seededTwoProfiles();
    await new SubjectRepository(db).upsert(makeSubject(b.id, "Geografia"));
    expect(await new SubjectRepository(db).list(b.id)).toHaveLength(2);
  });
});

describe("M2 consistent snapshot", () => {
  it("exportSnapshot reads all collections inside one transaction", async () => {
    const { db, a } = await seededTwoProfiles();
    let transactions = 0;
    let readsOutsideTransaction = 0;
    let inTransaction = false;
    const instrumented: DatabaseDriver = {
      ...db,
      query: async (sql, params) => {
        if (!inTransaction) readsOutsideTransaction += 1;
        return db.query(sql, params);
      },
      transaction: async (work) => {
        transactions += 1;
        return db.transaction(async (tx) => {
          inTransaction = true;
          try {
            return await work({ ...instrumented, ...tx, query: instrumented.query });
          } finally {
            inTransaction = false;
          }
        });
      },
    };
    const snapshot = await exportSnapshot(instrumented);
    expect(transactions).toBe(1);
    expect(readsOutsideTransaction).toBe(0);
    expect(snapshot.subjects).toHaveLength(2);
    expect(snapshot.profiles.map((p) => p.id)).toContain(a.id);
  });
});

describe("M3 integrity + migration rollback hook", () => {
  it("quickIntegrityCheck passes on a healthy database", async () => {
    const { db } = await seededTwoProfiles();
    expect(await quickIntegrityCheck(db)).toBe(true);
  });

  it("quickIntegrityCheck reports foreign-key violations", async () => {
    const { db, a } = await seededTwoProfiles();
    await db.exec("PRAGMA foreign_keys = OFF");
    await db.run(
      "INSERT INTO topic (id, profile_id, subject_id, parent_topic_id, name, sort_order, is_favorite, created_at, updated_at, deleted_at, origin_device_id) VALUES (?, ?, ?, NULL, 'órfão', 0, 0, ?, ?, NULL, ?)",
      [uuidv7(), a.id, uuidv7(), NOW, NOW, base.originDeviceId],
    );
    expect(await quickIntegrityCheck(db)).toBe(false);
  });

  it("beforeMigrate runs once for an existing DB, never for a fresh one", async () => {
    const fresh = nodeDriver();
    const freshCalls: unknown[] = [];
    await migrate(fresh, MIGRATIONS, {
      beforeMigrate: async (info) => {
        freshCalls.push(info);
      },
    });
    expect(freshCalls).toEqual([]);

    const existing = nodeDriver();
    await existing.exec(MIGRATIONS[0]!.sql);
    await existing.exec("PRAGMA user_version = 1");
    const calls: { fromVersion: number; toVersion: number }[] = [];
    await migrate(existing, MIGRATIONS, {
      beforeMigrate: async (info) => {
        calls.push(info);
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.fromVersion).toBe(1);
    expect(calls[0]?.toVersion).toBe(await databaseUserVersion(existing));
  });

  it("a failing beforeMigrate aborts the migration untouched", async () => {
    const db = nodeDriver();
    await db.exec(MIGRATIONS[0]!.sql);
    await db.exec("PRAGMA user_version = 1");
    await expect(
      migrate(db, MIGRATIONS, {
        beforeMigrate: async () => {
          throw new Error("rollback copy failed");
        },
      }),
    ).rejects.toThrow("rollback copy failed");
    expect(await databaseUserVersion(db)).toBe(1);
  });
});
