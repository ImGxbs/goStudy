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
  uuidv7,
  type DatabaseDriver,
  type Goal,
  type Profile,
  type StudySession,
  type Subject,
  type Task,
} from "@study-platform/core";

import {
  applyImport,
  exportSnapshot,
  GoalRepository,
  integrityCheck,
  migrate,
  MIGRATIONS,
  ProfileRepository,
  SCHEMA_VERSION,
  StudySessionRepository,
  SubjectRepository,
  TaskRepository,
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
const NOW = "2026-12-21T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };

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
  return { db, profile, subject };
}

const makeTask = (profileId: string, subjectId: string | null, over: Partial<Task> = {}): Task => ({
  id: uuidv7(),
  profileId,
  title: "Revisar funções",
  description: null,
  subjectId,
  topicId: null,
  startsAt: "2026-12-21T22:00:00.000Z",
  endsAt: "2026-12-21T23:00:00.000Z",
  dueAt: null,
  reminderAt: "2026-12-21T21:45:00.000Z",
  priority: "high",
  status: "pending",
  completedAt: null,
  recurrence: null,
  seriesId: null,
  occurrenceKey: null,
  ...base,
  ...over,
});
const makeGoal = (profileId: string, over: Partial<Goal> = {}): Goal => ({
  id: uuidv7(),
  profileId,
  kind: "daily",
  targetMinutes: 60,
  targetSessions: null,
  targetQuestions: 20,
  subjectId: null,
  startsOn: "2026-12-21",
  endsOn: null,
  ...base,
  ...over,
});
const makeSession = (profileId: string, over: Partial<StudySession> = {}): StudySession => ({
  id: uuidv7(),
  profileId,
  subjectId: null,
  topicId: null,
  startedAt: "2026-12-21T13:00:00.000Z",
  endedAt: "2026-12-21T13:25:00.000Z",
  durationSeconds: 1500,
  kind: "pomodoro",
  notes: null,
  ...base,
  ...over,
});

describe("migration v4 (Stage 7 planning)", () => {
  it("upgrades a v3 fixture database preserving existing data", async () => {
    const db = nodeDriver();
    for (const migration of MIGRATIONS.filter((m) => m.version <= 3)) {
      await db.exec(migration.sql);
      await db.exec(`PRAGMA user_version = ${migration.version}`);
    }
    const profile: Profile = { id: uuidv7(), displayName: "Gabriel", ...base };
    await new ProfileRepository(db).upsert(profile);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6); // v6: Refinement 2 Slice A
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
    // Planning tables exist and are empty.
    expect(await new TaskRepository(db).listForProfile(profile.id)).toEqual([]);
    expect(await integrityCheck(db)).toBe(true);
    // Idempotent.
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
  });
});

describe("planning repositories", () => {
  it("task/goal/session CRUD with tombstones, profile-scoped", async () => {
    const { db, profile, subject } = await seeded();
    const tasks = new TaskRepository(db);
    const agenda = makeTask(profile.id, subject.id);
    const plain = makeTask(profile.id, null, {
      title: "Comprar caderno",
      startsAt: null,
      endsAt: null,
      reminderAt: null,
      dueAt: "2026-12-23T03:00:00.000Z",
    });
    await tasks.upsert(agenda);
    await tasks.upsert(plain);
    expect(await tasks.listForProfile(profile.id)).toHaveLength(2);
    expect(await tasks.listForProfile(uuidv7())).toHaveLength(0);

    const done: Task = {
      ...agenda,
      status: "done",
      completedAt: "2026-12-21T23:05:00.000Z",
      updatedAt: "2026-12-21T23:05:00.000Z",
    };
    await tasks.upsert(done);
    expect((await tasks.get(agenda.id))?.status).toBe("done");

    await tasks.softDelete(plain.id, "2026-12-21T23:10:00.000Z");
    expect(await tasks.listForProfile(profile.id)).toHaveLength(1);
    expect(await tasks.listAll(true)).toHaveLength(2); // tombstone kept

    const goals = new GoalRepository(db);
    const goal = makeGoal(profile.id, { subjectId: subject.id });
    await goals.upsert(goal);
    expect(await goals.list(profile.id)).toEqual([goal]);

    const sessions = new StudySessionRepository(db);
    const session = makeSession(profile.id, { subjectId: subject.id });
    await sessions.upsert(session);
    expect(await sessions.listForProfile(profile.id)).toEqual([session]);
    await sessions.softDelete(session.id, "2026-12-21T23:20:00.000Z");
    expect(await sessions.listForProfile(profile.id)).toHaveLength(0);
  });

  it("rejects invalid planning rows at the Zod boundary", async () => {
    const { db, profile } = await seeded();
    await expect(
      new TaskRepository(db).upsert(
        makeTask(profile.id, null, { endsAt: "2026-12-21T21:00:00.000Z" }),
      ),
    ).rejects.toThrow();
    await expect(
      new GoalRepository(db).upsert(
        makeGoal(profile.id, { targetMinutes: null, targetQuestions: null }),
      ),
    ).rejects.toThrow();
  });
});

describe("planning import/export apply", () => {
  it("snapshot + merge + replace round-trip, dedup, session tombstone propagation", async () => {
    const { db, profile, subject } = await seeded();
    const task = makeTask(profile.id, subject.id);
    const goal = makeGoal(profile.id);
    const session = makeSession(profile.id, { subjectId: subject.id });
    await new TaskRepository(db).upsert(task);
    await new GoalRepository(db).upsert(goal);
    await new StudySessionRepository(db).upsert(session);
    const snapshot = await exportSnapshot(db);
    expect(snapshot.tasks).toHaveLength(1);
    expect(snapshot.goals).toHaveLength(1);
    expect(snapshot.studySessions).toHaveLength(1);

    // Merge into a fresh DB, then merge again (idempotent dedup).
    const db2 = nodeDriver();
    await migrate(db2);
    const first = await applyImport(db2, snapshot, "merge");
    expect(first.tasks.inserted).toBe(1);
    expect(first.studySessions.inserted).toBe(1);
    const second = await applyImport(db2, snapshot, "merge");
    expect(second.tasks).toEqual({ inserted: 0, updated: 0, unchanged: 1 });
    expect(second.studySessions.unchanged).toBe(1);

    // A newer session tombstone deletes; a newer content edit does not.
    const tombstoned = {
      ...snapshot,
      studySessions: [
        {
          ...session,
          deletedAt: "2026-12-22T10:00:00.000Z",
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
      ],
    };
    const third = await applyImport(db2, tombstoned, "merge");
    expect(third.studySessions.updated).toBe(1);
    expect(await new StudySessionRepository(db2).listForProfile(profile.id)).toHaveLength(0);
    const edited = {
      ...snapshot,
      studySessions: [{ ...session, notes: "tampered", updatedAt: "2026-12-23T10:00:00.000Z" }],
    };
    await applyImport(db2, edited, "merge");
    expect((await new StudySessionRepository(db2).get(session.id))?.notes).toBeNull();

    // Replace wipes planning data too.
    await applyImport(
      db2,
      { ...EMPTY_COLLECTION, profiles: [profile], devices: snapshot.devices },
      "replace",
    );
    expect(await new TaskRepository(db2).listAll(true)).toHaveLength(0);
    expect(await new GoalRepository(db2).listAll(true)).toHaveLength(0);
    expect(await integrityCheck(db2)).toBe(true);
  });
});
