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
  LESSON_FIELD_DEFAULTS,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type DatabaseDriver,
  type Lesson,
  type Profile,
  type Question,
  type Subject,
} from "@study-platform/core";

import {
  LessonRepository,
  lessonsDueVideoHealthProbe,
  migrate,
  MIGRATIONS,
  ProfileRepository,
  qualityFlaggedDedupKeys,
  QuestionRepository,
  SCHEMA_VERSION,
  selectExamQuestions,
  SubjectRepository,
  videoHealthCounts,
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
  return { db, profile, subject };
}

function lesson(profileId: string, subjectId: string, over: Partial<Lesson> = {}): Lesson {
  return {
    id: uuidv7(),
    profileId,
    subjectId,
    topicId: null,
    categoryId: null,
    title: "Aula",
    kind: "video",
    description: null,
    url: "https://www.youtube.com/watch?v=abc12345678",
    provider: "youtube",
    providerRef: "abc12345678",
    thumbnailUrl: null,
    durationSeconds: 600,
    sortOrder: 0,
    completedAt: null,
    lastOpenedAt: null,
    isFavorite: false,
    ...LESSON_FIELD_DEFAULTS,
    ...base,
    ...over,
  };
}

function question(profileId: string, subjectId: string, over: Partial<Question> = {}): Question {
  return {
    id: uuidv7(),
    profileId,
    subjectId,
    topicId: null,
    type: "multiple_choice" as const,
    prompt: "Quanto é 2+2?",
    difficulty: "easy",
    payload: { options: ["3", "4"], correctIndex: 1 },
    explanation: "ref:ext-1",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    ...QUESTION_FIELD_DEFAULTS,
    sortOrder: 0,
    ...base,
    ...over,
  } as Question;
}

describe("slice2 migration v8", () => {
  it("upgrades a v7 database additively with defaults", async () => {
    const db = nodeDriver();
    for (const migration of MIGRATIONS.filter((entry) => entry.version <= 7)) {
      await db.exec(migration.sql);
    }
    await db.exec("PRAGMA user_version = 7");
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
    // Pre-v8 rows inserted without the new columns.
    await db.run(
      `INSERT INTO lesson (id, profile_id, subject_id, title, kind, url, provider, provider_ref,
        sort_order, is_favorite, created_at, updated_at, origin_device_id)
       VALUES (?, ?, ?, 'Aula antiga', 'video', 'https://youtu.be/x', 'youtube', 'x1234567890', 0, 0, ?, ?, ?)`,
      [uuidv7(), profile.id, subject.id, NOW, NOW, base.originDeviceId],
    );
    await migrate(db);
    expect(SCHEMA_VERSION).toBe(10);
    const lessons = await new LessonRepository(db).list(profile.id);
    expect(lessons).toHaveLength(1);
    expect(lessons[0]!.videoHealth).toBe("unknown");
    expect(lessons[0]!.videoHealthFailures).toBe(0);
    expect(lessons[0]!.videoReplacedAt).toBeNull();
  });

  it("round-trips health/replacement and quality flag fields", async () => {
    const { db, profile, subject } = await seeded();
    const replaced = lesson(profile.id, subject.id, {
      videoHealth: "ok",
      videoHealthCheckedAt: NOW,
      videoHealthFailures: 0,
      videoReplacedFromRef: "dead1234567",
      videoReplacedAt: NOW,
    });
    await new LessonRepository(db).upsert(replaced);
    const loaded = await new LessonRepository(db).get(replaced.id);
    expect(loaded?.videoReplacedFromRef).toBe("dead1234567");
    expect(loaded?.videoHealth).toBe("ok");

    const flagged = question(profile.id, subject.id, { qualityFlaggedAt: NOW });
    await new QuestionRepository(db).upsert(flagged);
    const loadedQ = await new QuestionRepository(db).get(flagged.id);
    expect(loadedQ?.qualityFlaggedAt).toBe(NOW);
  });
});

describe("report-question exclusion", () => {
  it("hides flagged questions from draws, counts and exam selection", async () => {
    const { db, profile, subject } = await seeded();
    const repo = new QuestionRepository(db);
    const good = question(profile.id, subject.id, { prompt: "Boa?" });
    const bad = question(profile.id, subject.id, {
      prompt: "Ruim?",
      qualityFlaggedAt: NOW,
    });
    await repo.upsert(good);
    await repo.upsert(bad);

    const listed = await repo.listFiltered(profile.id, {});
    expect(listed.map((entry) => entry.id)).toEqual([good.id]);
    const withFlagged = await repo.listFiltered(profile.id, { includeQualityFlagged: true });
    expect(withFlagged).toHaveLength(2);
    expect(await repo.countForProfile(profile.id)).toBe(1);

    const exam = await selectExamQuestions(db, profile.id, {
      subjectIds: [subject.id],
      difficulties: ["easy"],
      count: 10,
      seed: "slice2",
    } as never);
    expect(exam.map((entry: Question) => entry.id)).toEqual([good.id]);
  });

  it("exposes flagged dedup keys so fills never re-fetch the same item", async () => {
    const { db, profile, subject } = await seeded();
    await new QuestionRepository(db).upsert(
      question(profile.id, subject.id, { qualityFlaggedAt: NOW }),
    );
    const keys = await qualityFlaggedDedupKeys(db, profile.id);
    expect(keys.prompts).toEqual(["Quanto é 2+2?"]);
    expect(keys.externalIds).toEqual(["ext-1"]);
  });
});

describe("video health probe queue", () => {
  it("orders dead → due suspect → unknown → stale ok, capped", async () => {
    const { db, profile, subject } = await seeded();
    const repo = new LessonRepository(db);
    const mk = (over: Partial<Lesson>) => repo.upsert(lesson(profile.id, subject.id, over));
    await mk({
      title: "ok stale",
      videoHealth: "ok",
      videoHealthCheckedAt: "2026-01-01T00:00:00.000Z",
    });
    await mk({ title: "unknown", videoHealth: "unknown" });
    await mk({
      title: "suspect due",
      videoHealth: "suspect",
      videoHealthCheckedAt: "2026-12-20T00:00:00.000Z",
    });
    await mk({
      title: "suspect fresh",
      videoHealth: "suspect",
      videoHealthCheckedAt: NOW,
    });
    await mk({ title: "dead", videoHealth: "dead", videoHealthCheckedAt: NOW });
    await mk({ title: "ok fresh", videoHealth: "ok", videoHealthCheckedAt: NOW });

    const due = await lessonsDueVideoHealthProbe(db, profile.id, {
      suspectBeforeIso: "2026-12-22T00:00:00.000Z",
      okBeforeIso: "2026-11-22T00:00:00.000Z",
      cap: 10,
    });
    expect(due.map((entry) => entry.title)).toEqual(["dead", "suspect due", "unknown", "ok stale"]);

    const capped = await lessonsDueVideoHealthProbe(db, profile.id, {
      suspectBeforeIso: "2026-12-22T00:00:00.000Z",
      okBeforeIso: "2026-11-22T00:00:00.000Z",
      cap: 2,
    });
    expect(capped.map((entry) => entry.title)).toEqual(["dead", "suspect due"]);

    const counts = await videoHealthCounts(db, profile.id);
    expect(counts).toEqual({ unknown: 1, ok: 2, suspect: 2, dead: 1 });
  });
});
