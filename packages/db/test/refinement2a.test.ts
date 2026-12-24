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
  type Profile,
  type Question,
  type Subject,
  type Tag,
  type TagAssignment,
} from "@study-platform/core";

import {
  createExamFromQuestions,
  FlashcardRepository,
  getExamQuestions,
  migrate,
  MIGRATIONS,
  ProfileRepository,
  QuestionRepository,
  recordAttempt,
  SCHEMA_VERSION,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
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
  const question: Question = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    topicId: null,
    type: "multiple_choice",
    prompt: "Quanto é 2+2?",
    explanation: "FUVEST 2023 · Banco de Questões (bsvaz)\nref:ext-1",
    difficulty: "hard",
    source: "imported",
    aiProvider: "expanded-bank",
    aiModel: "license",
    payload: { options: ["3", "4"], correctIndex: 1 },
    sortOrder: 0,
    ...QUESTION_FIELD_DEFAULTS,
    banca: "FUVEST",
    examYear: 2023,
    area: "matematica",
    ...base,
  };
  await new QuestionRepository(db).upsert(question);
  const card: Flashcard = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    topicId: null,
    front: "2+2?",
    back: "4",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    ...initialScheduling(new Date(NOW)),
    ...base,
  };
  await new FlashcardRepository(db).upsert(card);
  return { db, profile, subject, question, card };
}

describe("Refinement 2 Slice A migration v6", () => {
  it("upgrades a v5 database preserving questions and tag assignments", async () => {
    const db = nodeDriver();
    // Build a v5 database exactly as the previous app version left it.
    await migrate(
      db,
      MIGRATIONS.filter((m) => m.version <= 5),
    );
    const profileId = uuidv7();
    const subjectId = uuidv7();
    const questionId = uuidv7();
    const tagId = uuidv7();
    const assignmentId = uuidv7();
    await db.run(
      "INSERT INTO profile (id, display_name, created_at, updated_at, deleted_at, origin_device_id) VALUES (?, 'Gabriel', ?, ?, NULL, ?)",
      [profileId, NOW, NOW, deviceId],
    );
    await db.run(
      `INSERT INTO subject (id, profile_id, category_id, name, color_token, icon, sort_order,
         archived_at, is_favorite, search_text, created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, NULL, 'Matemática', NULL, NULL, 0, NULL, 0, 'matematica', ?, ?, NULL, ?)`,
      [subjectId, profileId, NOW, NOW, deviceId],
    );
    await db.run(
      `INSERT INTO question (id, profile_id, subject_id, topic_id, type, prompt, explanation,
         difficulty, source, ai_provider, ai_model, payload, sort_order, search_text,
         created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, ?, NULL, 'multiple_choice', '2+2?', NULL, 'easy', 'manual', NULL, NULL,
         '{"options":["3","4"],"correctIndex":1}', 0, '2 2', ?, ?, NULL, ?)`,
      [questionId, profileId, subjectId, NOW, NOW, deviceId],
    );
    await db.run(
      `INSERT INTO tag (id, profile_id, name, color_token, search_text,
         created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, 'revisão', NULL, 'revisao', ?, ?, NULL, ?)`,
      [tagId, profileId, NOW, NOW, deviceId],
    );
    await db.run(
      `INSERT INTO tag_assignment (id, profile_id, tag_id, entity_type, entity_id,
         created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, ?, 'lesson', ?, ?, ?, NULL, ?)`,
      [assignmentId, profileId, tagId, uuidv7(), NOW, NOW, deviceId],
    );

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6);

    const question = await new QuestionRepository(db).get(questionId);
    expect(question?.prompt).toBe("2+2?");
    expect(question?.bookmarked).toBe(false);
    expect(question?.personalNote).toBeNull();
    expect(question?.banca).toBeNull();
    const assignments = await new TagAssignmentRepository(db).list(profileId);
    expect(assignments.map((a) => a.id)).toEqual([assignmentId]);
    expect(assignments[0]?.entityType).toBe("lesson");
  });
});

describe("R2.12/R2.14/R2.18 question fields, filters and tags", () => {
  it("round-trips bookmark/note/metadata and filters by them", async () => {
    const { db, profile, question } = await seeded();
    const repo = new QuestionRepository(db);
    await repo.upsert({
      ...question,
      bookmarked: true,
      personalNote: "cai sempre",
      editedAt: NOW,
      updatedAt: NOW,
    });
    const loaded = await repo.get(question.id);
    expect(loaded?.bookmarked).toBe(true);
    expect(loaded?.personalNote).toBe("cai sempre");
    expect(loaded?.editedAt).toBe(NOW);
    expect(loaded?.banca).toBe("FUVEST");

    expect(await repo.listFiltered(profile.id, { bookmarked: true })).toHaveLength(1);
    expect(await repo.listFiltered(profile.id, { banca: "FUVEST", examYear: 2023 })).toHaveLength(
      1,
    );
    expect(await repo.listFiltered(profile.id, { area: "matematica" })).toHaveLength(1);
    expect(await repo.listFiltered(profile.id, { orgao: "Banco do Brasil" })).toHaveLength(0);
  });

  it("tags questions and flashcards; tag filters return only tagged items", async () => {
    const { db, profile, question, card } = await seeded();
    const tag: Tag = {
      id: uuidv7(),
      profileId: profile.id,
      name: "revisão",
      colorToken: null,
      ...base,
    };
    await new TagRepository(db).upsert(tag);
    const assignments = new TagAssignmentRepository(db);
    const make = (entityType: TagAssignment["entityType"], entityId: string): TagAssignment => ({
      id: uuidv7(),
      profileId: profile.id,
      tagId: tag.id,
      entityType,
      entityId,
      ...base,
    });
    await assignments.upsert(make("question", question.id));
    await assignments.upsert(make("flashcard", card.id));

    expect(await assignments.listForEntity("question", question.id)).toHaveLength(1);
    expect(
      await new QuestionRepository(db).listFiltered(profile.id, { tagId: tag.id }),
    ).toHaveLength(1);
    expect(
      await new FlashcardRepository(db).listFiltered(profile.id, { tagId: tag.id }),
    ).toHaveLength(1);
    expect(
      await new FlashcardRepository(db).listFiltered(profile.id, { tagId: uuidv7() }),
    ).toHaveLength(0);
  });
});

describe("R2.10 exam snapshots survive edits and deletion", () => {
  it("freezes the drawn question; later edit/delete never rewrites history", async () => {
    const { db, profile, question } = await seeded();
    const { exam } = await createExamFromQuestions(db, {
      profileId: profile.id,
      name: "Simulado",
      config: { count: 1 },
      questionIds: [question.id],
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    const attempt = await recordAttempt(db, {
      profileId: profile.id,
      question,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      examId: exam.id,
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    expect(attempt.isCorrect).toBe(true);

    // Edit the bank question (statement + gabarito flip), then delete it.
    const repo = new QuestionRepository(db);
    await repo.upsert({
      ...question,
      prompt: "Quanto é 3+3?",
      payload: { options: ["5", "6"], correctIndex: 1 },
      editedAt: NOW,
      updatedAt: NOW,
    });
    let entries = await getExamQuestions(db, exam.id);
    expect(entries[0]?.question.prompt).toBe("Quanto é 2+2?");
    expect(entries[0]?.examQuestion.questionSnapshot?.prompt).toBe("Quanto é 2+2?");

    await repo.softDelete(question.id, NOW);
    entries = await getExamQuestions(db, exam.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.question.prompt).toBe("Quanto é 2+2?");
  });
});
