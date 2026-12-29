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
  initialScheduling,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type DatabaseDriver,
  type Flashcard,
  type Lesson,
  type Note,
  type Profile,
  type Question,
  type Subject,
  type Task,
  type Topic,
} from "@study-platform/core";

import {
  FlashcardRepository,
  LessonRepository,
  migrate,
  MIGRATIONS,
  NoteRepository,
  ProfileRepository,
  QuestionRepository,
  SCHEMA_VERSION,
  searchGlobal,
  staleYouTubeLessons,
  SubjectRepository,
  TaskRepository,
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

const deviceId = uuidv7();
const NOW = "2026-12-22T10:00:00.000Z";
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
  const topic: Topic = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    parentTopicId: null,
    name: "Função quadrática",
    sortOrder: 0,
    isFavorite: false,
    ...base,
  };
  await new TopicRepository(db).upsert(topic);
  return { db, profile, subject, topic };
}

const lesson = (profileId: string, subjectId: string, over: Partial<Lesson> = {}): Lesson => ({
  id: uuidv7(),
  profileId,
  subjectId,
  topicId: null,
  categoryId: null,
  title: "Função quadrática — aula",
  kind: "video",
  url: "https://www.youtube.com/watch?v=abc123XYZ_-",
  description: "Introdução",
  durationSeconds: 600,
  thumbnailUrl: null,
  provider: "youtube",
  providerRef: "abc123XYZ_-",
  isFavorite: false,
  lastOpenedAt: null,
  completedAt: null,
  sortOrder: 0,
  metadataRefreshedAt: null,
  videoHealth: "unknown" as const,
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
  ...base,
  ...over,
});

describe("migration v7 (Slice D)", () => {
  it("upgrades a v6 database in place, preserving rows", async () => {
    const db = nodeDriver();
    await migrate(
      db,
      MIGRATIONS.filter((m) => m.version <= 6),
    );
    const profile: Profile = { id: uuidv7(), displayName: "Gabriel", ...base };
    await new ProfileRepository(db).upsert(profile);
    // v7 columns land; later additive migrations (v8 Slice 2) ride along.
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
    // Idempotent.
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
  });

  it("task recurrence + override round-trip with unique occurrence", async () => {
    const { db, profile } = await seeded();
    const repo = new TaskRepository(db);
    const master: Task = {
      id: uuidv7(),
      profileId: profile.id,
      title: "Revisar funções",
      description: null,
      subjectId: null,
      topicId: null,
      startsAt: "2026-12-21T22:00:00.000Z",
      endsAt: "2026-12-21T23:00:00.000Z",
      dueAt: null,
      reminderAt: null,
      priority: "normal",
      status: "pending",
      completedAt: null,
      recurrence: {
        freq: "weekly",
        interval: 1,
        weekdays: [1, 3],
        untilKey: null,
        count: null,
        exceptions: ["2026-12-23"],
      },
      seriesId: null,
      occurrenceKey: null,
      ...base,
    };
    await repo.upsert(master);
    expect(await repo.get(master.id)).toEqual(master);
    const override: Task = {
      ...master,
      id: uuidv7(),
      recurrence: null,
      seriesId: master.id,
      occurrenceKey: "2026-12-28",
      status: "done",
      completedAt: NOW,
    };
    await repo.upsert(override);
    expect(await repo.listSeriesOverrides(profile.id, master.id)).toEqual([override]);
    await expect(repo.upsert({ ...override, id: uuidv7() })).rejects.toThrow();
  });
});

describe("R2.6 global search", () => {
  it("finds every entity type, diacritics-insensitive, statement-only", async () => {
    const { db, profile, subject, topic } = await seeded();
    await new LessonRepository(db).upsert(lesson(profile.id, subject.id, { topicId: topic.id }));
    const note: Note = {
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: null,
      lessonId: null,
      title: "Resumo de funções",
      body: "Vértice da parábola",
      isFavorite: false,
      ...base,
    };
    await new NoteRepository(db).upsert(note);
    const question: Question = {
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: topic.id,
      type: "multiple_choice",
      prompt: "Qual é o vértice da função quadrática f(x)=x²-4x+3?",
      explanation: "RESPOSTA-SECRETA explicação",
      difficulty: "medium",
      source: "imported",
      aiProvider: "enem",
      aiModel: null,
      sortOrder: 0,
      ...QUESTION_FIELD_DEFAULTS,
      banca: "ENEM",
      examYear: 2024,
      payload: { options: ["(2,-1)", "(0,3)"], correctIndex: 0 },
      ...base,
    };
    await new QuestionRepository(db).upsert(question);
    const card: Flashcard = {
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: topic.id,
      front: "Vértice da parábola?",
      back: "RESPOSTA-SECRETA do verso",
      source: "manual",
      aiProvider: null,
      aiModel: null,
      ...initialScheduling(new Date(NOW)),
      ...base,
    };
    await new FlashcardRepository(db).upsert(card);
    const task: Task = {
      id: uuidv7(),
      profileId: profile.id,
      title: "Revisar função quadrática",
      description: null,
      subjectId: subject.id,
      topicId: null,
      startsAt: null,
      endsAt: null,
      dueAt: null,
      reminderAt: null,
      priority: "normal",
      status: "pending",
      completedAt: null,
      recurrence: null,
      seriesId: null,
      occurrenceKey: null,
      ...base,
    };
    await new TaskRepository(db).upsert(task);

    const results = await searchGlobal(db, profile.id, "funcao quadratica");
    expect(results.subjects).toHaveLength(0); // name is Matemática
    expect(results.modules.map((m) => m.id)).toContain(topic.id);
    expect(results.lessons).toHaveLength(1);
    expect(results.questions).toHaveLength(1);
    expect(results.questions[0]?.prompt).toContain("vértice");
    expect(JSON.stringify(results.questions)).not.toContain("RESPOSTA-SECRETA");
    expect(results.questions[0]).not.toHaveProperty("payload");
    expect(results.tasks).toHaveLength(1);

    const bySubject = await searchGlobal(db, profile.id, "matematica");
    expect(bySubject.subjects.map((s) => s.id)).toEqual([subject.id]);

    // A word that only exists on the flashcard back / explanation
    // reveals nothing.
    const secret = await searchGlobal(db, profile.id, "RESPOSTA-SECRETA");
    expect(secret.flashcards).toHaveLength(0);
    expect(secret.questions).toHaveLength(0);

    const front = await searchGlobal(db, profile.id, "vertice parabola");
    expect(front.flashcards.map((c) => c.id)).toEqual([card.id]);
    expect(front.notes.map((n) => n.id)).toEqual([note.id]);
  });

  it("pages per group with limit/offset and hasMore", async () => {
    const { db, profile, subject } = await seeded();
    for (let i = 0; i < 5; i++) {
      await new LessonRepository(db).upsert(
        lesson(profile.id, subject.id, {
          title: `Funções parte ${i}`,
          providerRef: `vid${i}000000`,
        }),
      );
    }
    const page1 = await searchGlobal(db, profile.id, "funcoes", 2, 0);
    expect(page1.lessons).toHaveLength(2);
    expect(page1.hasMore.lessons).toBe(true);
    const page3 = await searchGlobal(db, profile.id, "funcoes", 2, 4);
    expect(page3.lessons).toHaveLength(1);
    expect(page3.hasMore.lessons).toBe(false);
  });
});

describe("Buscar C+ counts, names and overview", () => {
  it("counts reconcile with pages and names resolve outside the hits", async () => {
    const { db, profile, subject, topic } = await seeded();
    for (let i = 0; i < 12; i++) {
      await new LessonRepository(db).upsert(
        lesson(profile.id, subject.id, {
          title: `Função parte ${i}`,
          topicId: topic.id,
          providerRef: `vid${i}0000000`,
          updatedAt: `2026-12-${String(10 + i).padStart(2, "0")}T10:00:00.000Z`,
        }),
      );
    }
    const page1 = await searchGlobal(db, profile.id, "funcao", 10, 0);
    expect(page1.counts.lessons).toBe(12);
    expect(page1.lessons).toHaveLength(10);
    expect(page1.hasMore.lessons).toBe(true);
    // "Matemática" is not a hit for "funcao", yet rows name it.
    expect(page1.subjects).toHaveLength(0);
    expect(page1.subjectNames[subject.id]).toBe("Matemática");
    expect(page1.topicNames[topic.id]).toBe("Função quadrática");
    expect(page1.counts.modules).toBe(1);

    // Filtered paging: only lessons scanned, page 2 completes 12.
    const page2 = await searchGlobal(db, profile.id, "funcao", 10, 10, "lessons");
    expect(page2.lessons).toHaveLength(2);
    expect(page2.counts.lessons).toBe(12);
    expect(page2.hasMore.lessons).toBe(false);
    expect(page2.modules).toHaveLength(0);
    const ids = new Set([...page1.lessons, ...page2.lessons].map((l) => l.id));
    expect(ids.size).toBe(12);
  });

  it("empty query is the profile overview with whole-profile counts", async () => {
    const { db, profile, subject, topic } = await seeded();
    await new LessonRepository(db).upsert(lesson(profile.id, subject.id, { topicId: topic.id }));
    const overview = await searchGlobal(db, profile.id, "  ");
    expect(overview.counts.subjects).toBe(1);
    expect(overview.counts.modules).toBe(1);
    expect(overview.counts.lessons).toBe(1);
    expect(overview.counts.questions).toBe(0);
    expect(overview.lessons).toHaveLength(1);
    expect(overview.subjectNames[subject.id]).toBe("Matemática");
  });

  it("flashcard count and paging are front-verified exactly", async () => {
    const { db, profile, subject, topic } = await seeded();
    const card = (front: string, back: string, day: number): Flashcard => ({
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: topic.id,
      front,
      back,
      source: "manual",
      aiProvider: null,
      aiModel: null,
      ...initialScheduling(new Date(NOW)),
      ...base,
      updatedAt: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
    });
    // Back-only matches must not count nor fill pages.
    for (let i = 0; i < 5; i++) {
      await new FlashcardRepository(db).upsert(
        card(`Pergunta ${i}?`, "funcao escondida no verso", 10 + i),
      );
    }
    for (let i = 0; i < 3; i++) {
      await new FlashcardRepository(db).upsert(card(`Função frente ${i}?`, "verso", 20 + i));
    }
    const page1 = await searchGlobal(db, profile.id, "funcao", 2, 0);
    expect(page1.counts.flashcards).toBe(3);
    expect(page1.flashcards).toHaveLength(2);
    expect(page1.hasMore.flashcards).toBe(true);
    const page2 = await searchGlobal(db, profile.id, "funcao", 2, 2, "flashcards");
    expect(page2.flashcards).toHaveLength(1);
    expect(page2.hasMore.flashcards).toBe(false);
    expect(JSON.stringify(page1.flashcards)).not.toContain("escondida");
  });
});

describe("R2.19 stale YouTube lessons", () => {
  it("selects only stale youtube lessons, oldest first, capped", async () => {
    const { db, profile, subject } = await seeded();
    const repo = new LessonRepository(db);
    await repo.upsert(
      lesson(profile.id, subject.id, {
        title: "Antiga",
        providerRef: "old00000001",
        createdAt: "2026-10-01T10:00:00.000Z",
      }),
    );
    await repo.upsert(
      lesson(profile.id, subject.id, {
        title: "Recente",
        providerRef: "new00000001",
        createdAt: "2026-12-20T10:00:00.000Z",
      }),
    );
    await repo.upsert(
      lesson(profile.id, subject.id, {
        title: "Atualizada",
        providerRef: "upd00000001",
        createdAt: "2026-09-01T10:00:00.000Z",
        metadataRefreshedAt: "2026-12-21T10:00:00.000Z",
      }),
    );
    await repo.upsert(
      lesson(profile.id, subject.id, {
        title: "Manual",
        provider: "manual",
        providerRef: null,
        createdAt: "2026-09-01T10:00:00.000Z",
      }),
    );
    const stale = await staleYouTubeLessons(db, profile.id, "2026-11-22T10:00:00.000Z", 20);
    expect(stale.map((l) => l.title)).toEqual(["Antiga"]);
    const capped = await staleYouTubeLessons(db, profile.id, "2027-01-01T00:00:00.000Z", 2);
    expect(capped).toHaveLength(2);
  });
});
