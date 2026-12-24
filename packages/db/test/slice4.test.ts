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
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type DatabaseDriver,
  type Profile,
  type Question,
  type Subject,
} from "@study-platform/core";

import {
  accuracyStats,
  AttemptRepository,
  migrate,
  MIGRATIONS,
  mostMissedQuestions,
  ProfileRepository,
  QuestionRepository,
  recordAttempt,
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

const NOW = "2026-12-22T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: uuidv7() };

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
  const question: Question = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    topicId: null,
    type: "multiple_choice",
    prompt: "Quanto é 2+2?",
    difficulty: "easy",
    payload: { options: ["3", "4"], correctIndex: 1 },
    explanation: null,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    ...QUESTION_FIELD_DEFAULTS,
    sortOrder: 0,
    ...base,
  } as Question;
  await new QuestionRepository(db).upsert(question);
  return { db, profile, subject, question };
}

describe("slice4 migration v9", () => {
  it("upgrades a v8 database additively with attempt defaults", async () => {
    const db = nodeDriver();
    for (const migration of MIGRATIONS.filter((entry) => entry.version <= 8)) {
      await db.exec(migration.sql);
    }
    await db.exec("PRAGMA user_version = 8");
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
    const questionId = uuidv7();
    await db.run(
      `INSERT INTO question (id, profile_id, subject_id, type, prompt, difficulty, source,
        payload, sort_order, created_at, updated_at, origin_device_id)
       VALUES (?, ?, ?, 'multiple_choice', 'Q?', 'easy', 'manual',
        '{"options":["3","4"],"correctIndex":1}', 0, ?, ?, ?)`,
      [questionId, profile.id, subject.id, NOW, NOW, base.originDeviceId],
    );
    // Pre-v9 attempt row without the Slice 4 columns.
    await db.run(
      `INSERT INTO attempt (id, profile_id, question_id, answer, is_correct, score,
        answered_at, created_at, updated_at, origin_device_id)
       VALUES (?, ?, ?, '{"type":"multiple_choice","selectedIndex":1}', 1, 1, ?, ?, ?, ?)`,
      [uuidv7(), profile.id, questionId, NOW, NOW, NOW, base.originDeviceId],
    );
    await migrate(db);
    expect(SCHEMA_VERSION).toBe(10);
    const attempts = await new AttemptRepository(db).list(profile.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ confidence: null, context: "practice", hintLevel: 0 });
  });

  it("round-trips confidence/context/hint level and excludes pretest from stats", async () => {
    const { db, profile, question } = await seeded();
    const sure = await recordAttempt(db, {
      profileId: profile.id,
      question,
      answer: { type: "multiple_choice", selectedIndex: 0 },
      originDeviceId: base.originDeviceId,
      confidence: "sure",
      hintLevel: 2,
    });
    expect(sure).toMatchObject({ confidence: "sure", context: "practice", hintLevel: 2 });
    const loaded = await new AttemptRepository(db).get(sure.id);
    expect(loaded).toMatchObject({ confidence: "sure", hintLevel: 2 });

    await recordAttempt(db, {
      profileId: profile.id,
      question,
      answer: { type: "multiple_choice", selectedIndex: 0 },
      originDeviceId: base.originDeviceId,
      confidence: "guess",
      context: "pretest",
    });
    // Pretest is unscored: accuracy + most-missed ignore it.
    const stats = await accuracyStats(db, profile.id);
    expect(stats).toMatchObject({ answered: 1, graded: 1, correct: 0 });
    const missed = await mostMissedQuestions(db, profile.id);
    expect(missed[0]?.attempts).toBe(1);
  });
});
