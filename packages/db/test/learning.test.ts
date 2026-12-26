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
  initialScheduling,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type DatabaseDriver,
  type Flashcard,
  type Profile,
  type Question,
  type Subject,
} from "@study-platform/core";

import {
  abandonExam,
  accuracyBySubject,
  accuracyStats,
  addQuestionToList,
  applyImport,
  AttemptRepository,
  createExam,
  createExamFromQuestions,
  ExamRepository,
  exportSnapshot,
  finishExam,
  FlashcardRepository,
  FlashcardReviewRepository,
  getExamQuestions,
  integrityCheck,
  learningStats,
  migrate,
  MIGRATIONS,
  mostMissedQuestions,
  ProfileRepository,
  QuestionListRepository,
  QuestionRepository,
  recordAttempt,
  recordExamAttempt,
  removeQuestionFromList,
  reviewFlashcard,
  SCHEMA_VERSION,
  selectExamQuestions,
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
  const otherSubject: Subject = { ...subject, id: uuidv7(), name: "História" };
  await new SubjectRepository(db).upsert(otherSubject);

  const qBase = {
    profileId: profile.id,
    subjectId: subject.id,
    topicId: null,
    explanation: "Explicação.",
    source: "manual" as const,
    aiProvider: null,
    aiModel: null,
    ...QUESTION_FIELD_DEFAULTS,
    sortOrder: 0,
    ...base,
  };
  const questions: Question[] = [
    {
      ...qBase,
      id: uuidv7(),
      type: "multiple_choice",
      prompt: "Quanto é 2+2?",
      difficulty: "easy",
      payload: { options: ["3", "4"], correctIndex: 1 },
    },
    {
      ...qBase,
      id: uuidv7(),
      type: "true_false",
      prompt: "O céu é azul.",
      difficulty: "easy",
      payload: { correct: true },
    },
    {
      ...qBase,
      id: uuidv7(),
      type: "essay",
      prompt: "Explique funções.",
      difficulty: "hard",
      payload: { expectedAnswer: "Relação entre conjuntos.", rubric: null },
    },
    {
      ...qBase,
      id: uuidv7(),
      type: "matching",
      prompt: "Associe capitais.",
      difficulty: "medium",
      payload: {
        pairs: [
          { left: "Brasil", right: "Brasília" },
          { left: "França", right: "Paris" },
        ],
      },
    },
    {
      ...qBase,
      id: uuidv7(),
      type: "fill_blank",
      prompt: "Complete.",
      difficulty: "medium",
      payload: { text: "A capital é ___.", answers: [["Brasília"]] },
    },
    {
      ...qBase,
      id: uuidv7(),
      subjectId: otherSubject.id,
      type: "multiple_choice",
      prompt: "Ano da independência?",
      difficulty: "medium",
      payload: { options: ["1822", "1889"], correctIndex: 0 },
    },
  ];
  questions.forEach((q, i) => {
    q.sortOrder = i;
  });
  for (const q of questions) await new QuestionRepository(db).upsert(q);
  return { db, profile, subject, otherSubject, questions };
}

function makeCard(profileId: string, subjectId: string, front = "2+2?"): Flashcard {
  return {
    id: uuidv7(),
    profileId,
    subjectId,
    topicId: null,
    front,
    back: "4",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    ...initialScheduling(new Date(NOW)),
    ...base,
  };
}

describe("migration v2 -> v3", () => {
  it("upgrades a v2 fixture with data, creates learning tables", async () => {
    const db = nodeDriver();
    await db.exec(MIGRATIONS[0]!.sql);
    await db.exec("PRAGMA user_version = 1");
    await db.exec(MIGRATIONS[1]!.sql);
    await db.exec("PRAGMA user_version = 2");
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

    // Stage 7 added v4 on top; a v2 fixture now migrates through
    // v3 (learning) and v4 (planning) to the current schema.
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6); // v6: Refinement 2 Slice A
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await integrityCheck(db)).toBe(true);
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
    expect(await new SubjectRepository(db).get(subject.id)).toEqual(subject);
    expect(await new QuestionRepository(db).list(profile.id)).toEqual([]);
    expect(await new FlashcardRepository(db).dueQueue(profile.id)).toEqual([]);
  });
});

describe("questions and lists", () => {
  it("CRUD, filters, search, soft delete, list add/remove idempotent", async () => {
    const { db, profile, subject, questions } = await seeded();
    const repo = new QuestionRepository(db);
    expect(await repo.countForProfile(profile.id)).toBe(6);
    expect(await repo.listFiltered(profile.id, { subjectId: subject.id })).toHaveLength(5);
    expect(await repo.listFiltered(profile.id, { difficulty: "easy" })).toHaveLength(2);
    expect(await repo.listFiltered(profile.id, { type: "essay" })).toHaveLength(1);
    expect(await repo.listFiltered(profile.id, { search: "ceu azul" })).toHaveLength(1);
    expect(await repo.get(questions[0]!.id)).toEqual(questions[0]);

    const list = {
      id: uuidv7(),
      profileId: profile.id,
      name: "Revisão ENEM",
      description: null,
      ...base,
    };
    await new QuestionListRepository(db).upsert(list);
    const first = await addQuestionToList(db, {
      profileId: profile.id,
      listId: list.id,
      questionId: questions[0]!.id,
      originDeviceId: deviceId,
    });
    const again = await addQuestionToList(db, {
      profileId: profile.id,
      listId: list.id,
      questionId: questions[0]!.id,
      originDeviceId: deviceId,
    });
    expect(again.id).toBe(first.id);
    await addQuestionToList(db, {
      profileId: profile.id,
      listId: list.id,
      questionId: questions[1]!.id,
      originDeviceId: deviceId,
    });
    const items = await new QuestionListRepository(db).list(profile.id);
    expect(items).toHaveLength(1);
    const { QuestionListItemRepository } = await import("../src/index");
    expect(await new QuestionListItemRepository(db).listQuestions(list.id)).toHaveLength(2);
    await removeQuestionFromList(db, list.id, questions[0]!.id);
    expect(await new QuestionListItemRepository(db).listQuestions(list.id)).toHaveLength(1);

    await repo.softDelete(questions[0]!.id, "2026-12-21T12:00:00.000Z");
    expect(await repo.list(profile.id)).toHaveLength(5);
    expect(await repo.list(profile.id, true)).toHaveLength(6);
  });

  it("rejects invalid payloads and FK violations at the boundary", async () => {
    const { db, profile, subject } = await seeded();
    const bad = {
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: null,
      type: "multiple_choice" as const,
      prompt: "?",
      explanation: null,
      difficulty: "easy" as const,
      source: "manual" as const,
      aiProvider: null,
      aiModel: null,
      ...QUESTION_FIELD_DEFAULTS,
      sortOrder: 0,
      payload: { options: ["a", "b"], correctIndex: 5 },
      ...base,
    };
    await expect(new QuestionRepository(db).upsert(bad)).rejects.toThrow();
    const orphan = {
      ...bad,
      subjectId: uuidv7(),
      payload: { options: ["a", "b"], correctIndex: 0 },
    };
    await expect(new QuestionRepository(db).upsert(orphan)).rejects.toThrow();
  });
});

describe("attempts and statistics", () => {
  it("records graded attempts, history, accuracy, most-missed, per-subject", async () => {
    const { db, profile, subject, questions } = await seeded();
    const [mc, tf, essay, matching, fill, historyQ] = questions as [
      Question,
      Question,
      Question,
      Question,
      Question,
      Question,
    ];
    const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * 60_000);
    const input = { profileId: profile.id, originDeviceId: deviceId };

    const a1 = await recordAttempt(db, {
      ...input,
      question: mc,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      now: at(1),
      durationMs: 5000,
    });
    expect(a1).toMatchObject({ isCorrect: true, score: 1, examId: null, durationMs: 5000 });
    await recordAttempt(db, {
      ...input,
      question: mc,
      answer: { type: "multiple_choice", selectedIndex: 0 },
      now: at(2),
    });
    await recordAttempt(db, {
      ...input,
      question: mc,
      answer: { type: "multiple_choice", selectedIndex: 0 },
      now: at(3),
    });
    await recordAttempt(db, {
      ...input,
      question: tf,
      answer: { type: "true_false", value: false },
      now: at(4),
    });
    const essayAttempt = await recordAttempt(db, {
      ...input,
      question: essay,
      answer: { type: "essay", text: "..." },
      now: at(5),
    });
    expect(essayAttempt).toMatchObject({ isCorrect: null, score: null });
    const matchingAttempt = await recordAttempt(db, {
      ...input,
      question: matching,
      answer: {
        type: "matching",
        matches: [
          { leftIndex: 0, rightIndex: 0 },
          { leftIndex: 1, rightIndex: 0 },
        ],
      },
      now: at(6),
    });
    expect(matchingAttempt.score).toBe(0.5);
    await recordAttempt(db, {
      ...input,
      question: fill,
      answer: { type: "fill_blank", values: ["brasilia"] },
      now: at(7),
    });
    await recordAttempt(db, {
      ...input,
      question: historyQ,
      answer: { type: "multiple_choice", selectedIndex: 0 },
      now: at(8),
    });

    const history = await new AttemptRepository(db).history(profile.id, { questionId: mc.id });
    expect(history).toHaveLength(3);
    expect(history[0]!.answeredAt).toBe(at(3).toISOString());

    const stats = await accuracyStats(db, profile.id);
    expect(stats.answered).toBe(8);
    expect(stats.graded).toBe(7);
    expect(stats.correct).toBe(3);
    expect(stats.incorrect).toBe(4);
    expect(stats.ungraded).toBe(1);
    expect(stats.accuracy).toBeCloseTo(3 / 7);
    expect(stats.averageScore).toBeCloseTo((1 + 0 + 0 + 0 + 0.5 + 1 + 1) / 7);

    const bySubject = await accuracyBySubject(db, profile.id);
    expect(bySubject.find((s) => s.subjectId === subject.id)?.answered).toBe(7);

    const missed = await mostMissedQuestions(db, profile.id);
    expect(missed[0]?.question.id).toBe(mc.id);
    expect(missed[0]).toMatchObject({ attempts: 3, incorrect: 2 });
    expect(missed[0]?.missRate).toBeCloseTo(2 / 3);
  });
});

describe("exams", () => {
  it("selects by filters with deterministic shuffle, answers, finishes with score", async () => {
    const { db, profile, subject } = await seeded();
    // Seeded RNG: same sequence -> same selection.
    const seededRandom = () => {
      let seed = 42;
      return () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
    };
    const config = { subjectIds: [subject.id], count: 3, shuffle: true };
    const first = await selectExamQuestions(db, profile.id, config, seededRandom());
    const second = await selectExamQuestions(db, profile.id, config, seededRandom());
    expect(first.map((q) => q.id)).toEqual(second.map((q) => q.id));
    expect(first).toHaveLength(3);
    expect(first.every((q) => q.subjectId === subject.id)).toBe(true);

    const easy = await selectExamQuestions(db, profile.id, {
      difficulties: ["easy"],
      count: 10,
      shuffle: false,
    });
    expect(easy).toHaveLength(2);

    const { exam, questions } = await createExam(db, {
      profileId: profile.id,
      name: "Simulado 1",
      config: { subjectIds: [subject.id], count: 2, shuffle: false, timeLimitSeconds: 600 },
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    expect(exam).toMatchObject({ status: "in_progress", totalQuestions: 2, timeLimitSeconds: 600 });
    expect(questions.map((q) => q.type)).toEqual(["multiple_choice", "true_false"]);

    const input = { profileId: profile.id, originDeviceId: deviceId, examId: exam.id };
    await recordExamAttempt(db, {
      ...input,
      question: questions[0]!,
      answer: { type: "multiple_choice", selectedIndex: 1 },
    });
    // Re-answering relinks the slot; both attempts stay in history.
    await recordExamAttempt(db, {
      ...input,
      question: questions[0]!,
      answer: { type: "multiple_choice", selectedIndex: 0 },
    });
    expect(await new AttemptRepository(db).history(profile.id, { examId: exam.id })).toHaveLength(
      2,
    );

    const entries = await getExamQuestions(db, exam.id);
    expect(entries[0]?.attempt?.isCorrect).toBe(false);
    expect(entries[1]?.attempt).toBeNull();

    const result = await finishExam(db, exam.id, new Date("2026-12-21T11:00:00.000Z"));
    expect(result).toMatchObject({
      totalQuestions: 2,
      answeredCount: 1,
      correctCount: 0,
      score: 0,
    });
    expect(result.exam.status).toBe("finished");
    // Idempotent finish; answering a finished exam throws.
    expect((await finishExam(db, exam.id)).exam.finishedAt).toBe("2026-12-21T11:00:00.000Z");
    await expect(
      recordExamAttempt(db, {
        ...input,
        question: questions[1]!,
        answer: { type: "true_false", value: true },
      }),
    ).rejects.toThrow();

    const history = await new ExamRepository(db).history(profile.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.score).toBe(0);
  });

  it("annulled slots are excluded from the exam denominator", async () => {
    const { db, profile, subject, questions } = await seeded();
    const annulled: Question = {
      ...questions[0]!,
      type: "multiple_choice",
      id: uuidv7(),
      prompt: "Questão anulada pela banca?",
      sortOrder: 99,
      payload: { options: ["3", "4"], correctIndex: null },
    };
    await new QuestionRepository(db).upsert(annulled);
    const { exam } = await createExamFromQuestions(db, {
      profileId: profile.id,
      name: "ETEC 2020/1",
      config: { subjectIds: [subject.id], count: 2, shuffle: false },
      questionIds: [questions[0]!.id, annulled.id],
      originDeviceId: deviceId,
    });
    await recordExamAttempt(db, {
      profileId: profile.id,
      originDeviceId: deviceId,
      examId: exam.id,
      question: questions[0]!,
      answer: { type: "multiple_choice", selectedIndex: 1 },
    });
    // Annulled left blank: 1/1 gradeable, booklet size kept on row.
    const result = await finishExam(db, exam.id);
    expect(result).toMatchObject({ totalQuestions: 1, correctCount: 1, score: 1 });
    expect(result.exam.totalQuestions).toBe(2);
  });

  it("partial credit counts in exam score; abandon keeps history without score", async () => {
    const { db, profile } = await seeded();
    const { exam, questions } = await createExam(db, {
      profileId: profile.id,
      name: "Simulado 2",
      config: { types: ["matching", "fill_blank"], count: 2, shuffle: false },
      originDeviceId: deviceId,
    });
    const input = { profileId: profile.id, originDeviceId: deviceId, examId: exam.id };
    await recordExamAttempt(db, {
      ...input,
      question: questions[0]!,
      answer: { type: "matching", matches: [{ leftIndex: 0, rightIndex: 0 }] },
    });
    await recordExamAttempt(db, {
      ...input,
      question: questions[1]!,
      answer: { type: "fill_blank", values: ["Brasília"] },
    });
    const result = await finishExam(db, exam.id);
    expect(result.score).toBe(0.75); // (0.5 + 1) / 2
    expect(result.correctCount).toBe(1);

    const { exam: exam2 } = await createExam(db, {
      profileId: profile.id,
      name: "Simulado 3",
      config: { count: 1, shuffle: false },
      originDeviceId: deviceId,
    });
    const abandoned = await abandonExam(db, exam2.id);
    expect(abandoned).toMatchObject({ status: "abandoned", score: null });
    await expect(finishExam(db, exam2.id)).rejects.toThrow();
    await expect(
      createExam(db, {
        profileId: profile.id,
        name: "Vazio",
        config: { subjectIds: [uuidv7()], count: 5 },
        originDeviceId: deviceId,
      }),
    ).rejects.toThrow("No questions match");
  });

  it("creates an exam from an exact drawn set (Praticar Simulado)", async () => {
    const { db, profile, questions } = await seeded();
    const drawn = [questions[5]!, questions[0]!, questions[1]!];
    const { exam, questions: slots } = await createExamFromQuestions(db, {
      profileId: profile.id,
      name: "Simulado ENEM",
      config: { count: 40, timeLimitSeconds: 7200, shuffle: false },
      questionIds: drawn.map((q) => q.id),
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    expect(exam).toMatchObject({ status: "in_progress", totalQuestions: 3 });
    expect(slots.map((q) => q.id)).toEqual(drawn.map((q) => q.id));
    const entries = await getExamQuestions(db, exam.id);
    expect(entries.map((entry) => entry.question.id)).toEqual(drawn.map((q) => q.id));
    await expect(
      createExamFromQuestions(db, {
        profileId: profile.id,
        name: "Vazio",
        config: { count: 40 },
        questionIds: [],
        originDeviceId: deviceId,
      }),
    ).rejects.toThrow("No questions match");
  });
});

describe("flashcards", () => {
  it("due queue, transactional review applying the scheduler, history", async () => {
    const { db, profile, subject } = await seeded();
    const cards = new FlashcardRepository(db);
    const card = makeCard(profile.id, subject.id);
    const later = {
      ...makeCard(profile.id, subject.id, "3+3?"),
      dueAt: "2026-12-25T10:00:00.000Z",
    };
    await cards.upsert(card);
    await cards.upsert(later);
    expect(await cards.countDue(profile.id, new Date(NOW))).toBe(1);
    expect((await cards.dueQueue(profile.id, new Date(NOW))).map((c) => c.id)).toEqual([card.id]);
    expect(await cards.listFiltered(profile.id, { search: "2+2" })).toHaveLength(1);

    const { flashcard, review } = await reviewFlashcard(db, {
      flashcardId: card.id,
      grade: "good",
      originDeviceId: deviceId,
      now: new Date(NOW),
      durationMs: 3000,
    });
    expect(flashcard).toMatchObject({
      state: "review",
      intervalDays: 1,
      repetitions: 1,
      dueAt: "2026-12-22T10:00:00.000Z",
    });
    expect(review).toMatchObject({
      grade: "good",
      previousState: "new",
      nextState: "review",
      previousIntervalDays: 0,
      nextIntervalDays: 1,
      durationMs: 3000,
    });
    expect(await cards.get(card.id)).toEqual(flashcard);
    expect(await new FlashcardReviewRepository(db).historyForCard(card.id)).toHaveLength(1);
    expect(await cards.countDue(profile.id, new Date(NOW))).toBe(0);

    // Lapse path through the repository.
    const lapsed = await reviewFlashcard(db, {
      flashcardId: card.id,
      grade: "again",
      originDeviceId: deviceId,
      now: new Date("2026-12-22T10:00:00.000Z"),
    });
    expect(lapsed.flashcard).toMatchObject({ state: "relearning", lapses: 1, intervalDays: 0 });

    await cards.softDelete(later.id, NOW);
    expect(await cards.list(profile.id)).toHaveLength(1);
    await expect(
      reviewFlashcard(db, { flashcardId: later.id, grade: "good", originDeviceId: deviceId }),
    ).rejects.toThrow();
  });

  it("learningStats aggregates counts, accuracy, exams, reviews", async () => {
    const { db, profile, subject, questions } = await seeded();
    await new FlashcardRepository(db).upsert(makeCard(profile.id, subject.id));
    await recordAttempt(db, {
      profileId: profile.id,
      question: questions[0]!,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    const card = (await new FlashcardRepository(db).list(profile.id))[0]!;
    await reviewFlashcard(db, {
      flashcardId: card.id,
      grade: "easy",
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    const stats = await learningStats(db, profile.id, new Date(NOW));
    expect(stats).toMatchObject({
      questions: 6,
      flashcards: 1,
      newFlashcards: 0,
      dueFlashcards: 0,
      examsFinished: 0,
      averageExamScore: null,
      reviewsTotal: 1,
      reviewsToday: 1,
    });
    expect(stats.attempts.accuracy).toBe(1);
  });
});

describe("learning snapshot import/export", () => {
  it("round-trips, merge dedups, history append-only, tombstone propagates, replace wipes", async () => {
    const { db, profile, subject, questions } = await seeded();
    const card = makeCard(profile.id, subject.id);
    await new FlashcardRepository(db).upsert(card);
    await recordAttempt(db, {
      profileId: profile.id,
      question: questions[0]!,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    await reviewFlashcard(db, {
      flashcardId: card.id,
      grade: "good",
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    const { exam } = await createExam(db, {
      profileId: profile.id,
      name: "Simulado",
      config: { count: 2, shuffle: false },
      originDeviceId: deviceId,
      now: new Date(NOW),
    });
    await finishExam(db, exam.id, new Date(NOW));

    const snapshot = await exportSnapshot(db);
    expect(snapshot.questions).toHaveLength(6);
    expect(snapshot.attempts).toHaveLength(1);
    expect(snapshot.exams).toHaveLength(1);
    expect(snapshot.examQuestions).toHaveLength(2);
    expect(snapshot.flashcards).toHaveLength(1);
    expect(snapshot.flashcardReviews).toHaveLength(1);

    const target = nodeDriver();
    await migrate(target);
    const first = await applyImport(target, snapshot, "merge");
    expect(first.questions.inserted).toBe(6);
    expect(first.attempts.inserted).toBe(1);
    expect(first.flashcardReviews.inserted).toBe(1);
    expect(await exportSnapshot(target)).toEqual(snapshot);
    expect(await integrityCheck(target)).toBe(true);

    // Re-import dedups; a mutated copy of an attempt never overwrites
    // history even with a newer updated_at (append-only).
    const second = await applyImport(target, snapshot, "merge");
    expect(second.questions).toEqual({ inserted: 0, updated: 0, unchanged: 6 });
    const mutatedAttempt = {
      ...snapshot.attempts[0]!,
      isCorrect: false,
      updatedAt: "2026-12-22T10:00:00.000Z",
    };
    const third = await applyImport(
      target,
      { ...EMPTY_COLLECTION, attempts: [mutatedAttempt] },
      "merge",
    );
    expect(third.attempts).toEqual({ inserted: 0, updated: 0, unchanged: 1 });
    expect((await exportSnapshot(target)).attempts[0]?.isCorrect).toBe(true);

    // Newer question edit + flashcard tombstone win on merge.
    const renamed = {
      ...questions[0]!,
      prompt: "Quanto é 2 + 2?",
      updatedAt: "2026-12-22T10:00:00.000Z",
    };
    const tombstone = {
      ...(await new FlashcardRepository(db).get(card.id))!,
      deletedAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
    };
    const fourth = await applyImport(
      target,
      { ...EMPTY_COLLECTION, questions: [renamed], flashcards: [tombstone] },
      "merge",
    );
    expect(fourth.questions.updated).toBe(1);
    expect(fourth.flashcards.updated).toBe(1);
    expect(await new FlashcardRepository(target).list(profile.id)).toHaveLength(0);
    expect(await new FlashcardRepository(target).list(profile.id, true)).toHaveLength(1);

    // Replace restores exactly, wiping learning data not in the file.
    await applyImport(target, snapshot, "replace");
    expect(await exportSnapshot(target)).toEqual(snapshot);
    expect(await integrityCheck(target)).toBe(true);
  });
});
