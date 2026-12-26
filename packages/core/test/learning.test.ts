import { describe, expect, it } from "vitest";

import {
  ExamQuestionSchema,
  gradeAnswer,
  initialScheduling,
  isAnnulledQuestion,
  isEditedOfficialCopy,
  isOfficialQuestion,
  TaggableEntityTypeSchema,
  isFlashcardDue,
  MIN_EASE_FACTOR,
  normalizeAnswerText,
  previewSchedule,
  QuestionSchema,
  QUESTION_FIELD_DEFAULTS,
  resolveGrade,
  scheduleFlashcard,
  uuidv7,
  type FlashcardScheduling,
  type Question,
} from "../src/index";

const NOW = "2026-12-21T10:00:00.000Z";
const base = {
  id: uuidv7(),
  profileId: uuidv7(),
  subjectId: uuidv7(),
  topicId: null,
  prompt: "Pergunta?",
  explanation: null,
  difficulty: "medium" as const,
  source: "manual" as const,
  aiProvider: null,
  aiModel: null,
  ...QUESTION_FIELD_DEFAULTS,
  sortOrder: 0,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: uuidv7(),
};

const mc: Question = {
  ...base,
  type: "multiple_choice",
  payload: { options: ["2", "3", "4"], correctIndex: 2 },
};
const tf: Question = { ...base, type: "true_false", payload: { correct: true } };
const essay: Question = {
  ...base,
  type: "essay",
  payload: { expectedAnswer: "Porque sim.", rubric: null },
};
const matching: Question = {
  ...base,
  type: "matching",
  payload: {
    pairs: [
      { left: "Brasil", right: "Brasília" },
      { left: "França", right: "Paris" },
      { left: "Japão", right: "Tóquio" },
      { left: "Egito", right: "Cairo" },
    ],
  },
};
const fill: Question = {
  ...base,
  type: "fill_blank",
  payload: {
    text: "A capital do Brasil é ___ e a moeda é o ___.",
    answers: [["Brasília"], ["real", "reais"]],
  },
};

describe("question schemas", () => {
  it("accepts one valid question of each type", () => {
    for (const q of [mc, tf, essay, matching, fill]) {
      expect(QuestionSchema.parse(q)).toEqual(q);
    }
  });

  it("rejects payloads that do not match the type or are inconsistent", () => {
    expect(() =>
      QuestionSchema.parse({ ...mc, payload: { options: ["a"], correctIndex: 0 } }),
    ).toThrow();
    expect(() =>
      QuestionSchema.parse({ ...mc, payload: { options: ["a", "b"], correctIndex: 2 } }),
    ).toThrow();
    expect(() => QuestionSchema.parse({ ...tf, payload: { correct: "yes" } })).toThrow();
    expect(() =>
      QuestionSchema.parse({
        ...matching,
        payload: {
          pairs: [
            { left: "A", right: "1" },
            { left: "a", right: "2" },
          ],
        },
      }),
    ).toThrow();
    // Placeholder count must match the number of blanks.
    expect(() =>
      QuestionSchema.parse({
        ...fill,
        payload: { text: "Sem lacuna.", answers: [["x"]] },
      }),
    ).toThrow();
    expect(() =>
      QuestionSchema.parse({ ...essay, payload: { expectedAnswer: "  ", rubric: null } }),
    ).toThrow();
  });
});

describe("gradeAnswer", () => {
  it("multiple choice and true/false are all-or-nothing", () => {
    expect(gradeAnswer(mc, { type: "multiple_choice", selectedIndex: 2 })).toEqual({
      isCorrect: true,
      score: 1,
    });
    expect(gradeAnswer(mc, { type: "multiple_choice", selectedIndex: 0 })).toEqual({
      isCorrect: false,
      score: 0,
    });
    expect(gradeAnswer(tf, { type: "true_false", value: true }).score).toBe(1);
    expect(gradeAnswer(tf, { type: "true_false", value: false }).score).toBe(0);
  });

  it("annulled MC (null correctIndex) parses and is never auto-graded", () => {
    const annulled: Question = {
      ...mc,
      payload: { options: ["2", "3", "4"], correctIndex: null },
    };
    expect(QuestionSchema.parse(annulled)).toEqual(annulled);
    expect(isAnnulledQuestion(annulled)).toBe(true);
    expect(isAnnulledQuestion(mc)).toBe(false);
    for (const selectedIndex of [0, 1, 2]) {
      expect(gradeAnswer(annulled, { type: "multiple_choice", selectedIndex })).toEqual({
        isCorrect: null,
        score: null,
      });
    }
    // Distractor notes cannot name a wrong option without a key.
    expect(() =>
      QuestionSchema.parse({
        ...annulled,
        payload: {
          options: ["2", "3"],
          correctIndex: null,
          distractorNotes: [{ optionIndex: 0, errorType: "sign_error", rationale: "x" }],
        },
      }),
    ).toThrow();
  });

  it("essay is never auto-graded; self-assessment resolves separately", () => {
    const plain = { type: "essay" as const, text: "minha resposta" };
    expect(gradeAnswer(essay, plain)).toEqual({ isCorrect: null, score: null });
    expect(resolveGrade(essay, plain)).toEqual({ isCorrect: null, score: null });
    const assessed = { ...plain, selfScore: 0.5, selfCorrect: false };
    expect(gradeAnswer(essay, assessed)).toEqual({ isCorrect: null, score: null });
    expect(resolveGrade(essay, assessed)).toEqual({ isCorrect: false, score: 0.5 });
  });

  it("matching gives partial credit; unmatched sides count as wrong", () => {
    const all = gradeAnswer(matching, {
      type: "matching",
      matches: [0, 1, 2, 3].map((i) => ({ leftIndex: i, rightIndex: i })),
    });
    expect(all).toEqual({ isCorrect: true, score: 1 });
    const half = gradeAnswer(matching, {
      type: "matching",
      matches: [
        { leftIndex: 0, rightIndex: 0 },
        { leftIndex: 1, rightIndex: 2 },
        { leftIndex: 2, rightIndex: 1 },
        { leftIndex: 3, rightIndex: 3 },
      ],
    });
    expect(half).toEqual({ isCorrect: false, score: 0.5 });
    const partial = gradeAnswer(matching, {
      type: "matching",
      matches: [{ leftIndex: 0, rightIndex: 0 }],
    });
    expect(partial.score).toBe(0.25);
  });

  it("fill_blank is trim/case/diacritics-insensitive and accepts alternatives", () => {
    expect(gradeAnswer(fill, { type: "fill_blank", values: ["  brasilia ", "REAL"] })).toEqual({
      isCorrect: true,
      score: 1,
    });
    expect(gradeAnswer(fill, { type: "fill_blank", values: ["Brasília.", "reais"] }).score).toBe(1);
    expect(gradeAnswer(fill, { type: "fill_blank", values: ["São Paulo", "real"] })).toEqual({
      isCorrect: false,
      score: 0.5,
    });
    expect(gradeAnswer(fill, { type: "fill_blank", values: [] }).score).toBe(0);
    expect(gradeAnswer(fill, { type: "fill_blank", values: ["", ""] }).score).toBe(0);
  });

  it("rejects mismatched or structurally invalid answers", () => {
    expect(() => gradeAnswer(mc, { type: "true_false", value: true })).toThrow();
    expect(() => gradeAnswer(mc, { type: "multiple_choice", selectedIndex: 9 })).toThrow();
    expect(() =>
      gradeAnswer(matching, {
        type: "matching",
        matches: [
          { leftIndex: 0, rightIndex: 0 },
          { leftIndex: 0, rightIndex: 1 },
        ],
      }),
    ).toThrow();
    expect(() => gradeAnswer(fill, { type: "fill_blank", values: ["a", "b", "c"] })).toThrow();
  });

  it("normalizeAnswerText keeps internal punctuation", () => {
    expect(normalizeAnswerText("  Função   Quadrática! ")).toBe("funcao quadratica");
    expect(normalizeAnswerText("3,14")).toBe("3,14");
    expect(normalizeAnswerText("SÃO PAULO.")).toBe("sao paulo");
  });
});

/* Spaced repetition -------------------------------------------------- */

const T0 = new Date("2026-12-21T10:00:00.000Z");
const daysLater = (days: number) => new Date(T0.getTime() + days * 86_400_000);

function reviewCard(overrides: Partial<FlashcardScheduling> = {}): FlashcardScheduling {
  return {
    state: "review",
    dueAt: T0.toISOString(),
    intervalDays: 6,
    easeFactor: 2.5,
    repetitions: 2,
    lapses: 0,
    lastReviewedAt: daysLater(-6).toISOString(),
    stability: null,
    difficultyState: null,
    ...overrides,
  };
}

describe("scheduleFlashcard (SM-2 variant)", () => {
  it("new card: due immediately, good graduates to 1d then 6d then ease-grown", () => {
    const fresh = initialScheduling(T0);
    expect(fresh.state).toBe("new");
    expect(isFlashcardDue({ dueAt: fresh.dueAt, deletedAt: null }, T0)).toBe(true);

    const first = scheduleFlashcard(fresh, "good", T0);
    expect(first.scheduling).toMatchObject({
      state: "review",
      intervalDays: 1,
      repetitions: 1,
      easeFactor: 2.5,
      dueAt: daysLater(1).toISOString(),
      lastReviewedAt: T0.toISOString(),
    });
    expect(first.review).toMatchObject({
      grade: "good",
      previousState: "new",
      nextState: "review",
      previousIntervalDays: 0,
      nextIntervalDays: 1,
    });

    const second = scheduleFlashcard(first.scheduling, "good", daysLater(1));
    expect(second.scheduling.intervalDays).toBe(6);
    expect(second.scheduling.dueAt).toBe(daysLater(7).toISOString());

    const third = scheduleFlashcard(second.scheduling, "good", daysLater(7));
    expect(third.scheduling.intervalDays).toBe(15); // round(6 * 2.5)
    expect(third.scheduling.repetitions).toBe(3);

    const fourth = scheduleFlashcard(third.scheduling, "good", daysLater(22));
    expect(fourth.scheduling.intervalDays).toBe(38); // round(15 * 2.5)
  });

  it("easy graduating bonus, hard/easy adjustments in review", () => {
    const fresh = initialScheduling(T0);
    expect(scheduleFlashcard(fresh, "easy", T0).scheduling.intervalDays).toBe(4);
    expect(scheduleFlashcard(fresh, "hard", T0).scheduling.intervalDays).toBe(1);

    const card = reviewCard({ intervalDays: 10, repetitions: 3 });
    const hard = scheduleFlashcard(card, "hard", T0);
    expect(hard.scheduling.intervalDays).toBe(12); // 10 * 1.2
    expect(hard.scheduling.easeFactor).toBe(2.36); // 2.5 - 0.14

    const good = scheduleFlashcard(card, "good", T0);
    expect(good.scheduling.intervalDays).toBe(25); // 10 * 2.5
    expect(good.scheduling.easeFactor).toBe(2.5);

    const easy = scheduleFlashcard(card, "easy", T0);
    expect(easy.scheduling.easeFactor).toBe(2.6); // 2.5 + 0.10
    expect(easy.scheduling.intervalDays).toBe(34); // round(10 * 2.6 * 1.3)
  });

  it("again on a new/learning card: 10 minutes, no lapse, ease untouched", () => {
    const fresh = initialScheduling(T0);
    const failed = scheduleFlashcard(fresh, "again", T0);
    expect(failed.scheduling).toMatchObject({
      state: "learning",
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      easeFactor: 2.5,
      dueAt: "2026-12-21T10:10:00.000Z",
    });
    const failedAgain = scheduleFlashcard(failed.scheduling, "again", T0);
    expect(failedAgain.scheduling.state).toBe("learning");
    expect(failedAgain.scheduling.easeFactor).toBe(2.5);
    // Passing from learning graduates with the 1d interval.
    expect(scheduleFlashcard(failed.scheduling, "good", T0).scheduling.intervalDays).toBe(1);
  });

  it("lapse from review resets to relearning and restarts 1d/6d", () => {
    const card = reviewCard({ intervalDays: 38, repetitions: 4, easeFactor: 2.5 });
    const lapsed = scheduleFlashcard(card, "again", T0);
    expect(lapsed.scheduling).toMatchObject({
      state: "relearning",
      intervalDays: 0,
      repetitions: 0,
      lapses: 1,
      easeFactor: 1.96, // 2.5 - 0.54 (classic SM-2 quality-1 update)
      dueAt: "2026-12-21T10:10:00.000Z",
    });
    // Failing again while relearning does not double-count the lapse
    // or keep cutting the ease.
    const again = scheduleFlashcard(lapsed.scheduling, "again", T0);
    expect(again.scheduling.lapses).toBe(1);
    expect(again.scheduling.easeFactor).toBe(1.96);

    const relearned = scheduleFlashcard(lapsed.scheduling, "good", T0);
    expect(relearned.scheduling).toMatchObject({
      state: "review",
      intervalDays: 1,
      repetitions: 1,
    });
    const next = scheduleFlashcard(relearned.scheduling, "good", daysLater(1));
    expect(next.scheduling.intervalDays).toBe(6);
    const grown = scheduleFlashcard(next.scheduling, "good", daysLater(7));
    expect(grown.scheduling.intervalDays).toBe(12); // round(6 * 1.96)
  });

  it("ease factor floors at 1.3 and caps at 2.8", () => {
    let card = reviewCard({ easeFactor: 1.4, intervalDays: 30, repetitions: 5 });
    card = scheduleFlashcard(card, "again", T0).scheduling;
    expect(card.easeFactor).toBe(MIN_EASE_FACTOR);
    // Repeated hard reviews in review state stay at the floor.
    let floored = reviewCard({ easeFactor: MIN_EASE_FACTOR, intervalDays: 10, repetitions: 5 });
    for (let i = 0; i < 5; i++) floored = scheduleFlashcard(floored, "hard", T0).scheduling;
    expect(floored.easeFactor).toBe(MIN_EASE_FACTOR);
    expect(floored.intervalDays).toBeGreaterThan(10);

    let capped = reviewCard({ easeFactor: 2.75, intervalDays: 10, repetitions: 5 });
    capped = scheduleFlashcard(capped, "easy", T0).scheduling;
    expect(capped.easeFactor).toBe(2.8);
  });

  it("previewSchedule shows every grade without mutating the card", () => {
    const card = reviewCard({ intervalDays: 10, repetitions: 3 });
    const preview = previewSchedule(card, T0);
    expect(preview.again.scheduling.state).toBe("relearning");
    expect(preview.hard.scheduling.intervalDays).toBe(12);
    expect(preview.good.scheduling.intervalDays).toBe(25);
    expect(preview.easy.scheduling.intervalDays).toBe(34);
    expect(card.intervalDays).toBe(10);
  });

  it("is deterministic and preserves FSRS-reserved fields", () => {
    const card = reviewCard({ stability: 12.5, difficultyState: 5 });
    const a = scheduleFlashcard(card, "good", T0);
    const b = scheduleFlashcard(card, "good", T0);
    expect(a).toEqual(b);
    expect(a.scheduling.stability).toBe(12.5);
    expect(a.scheduling.difficultyState).toBe(5);
  });
});

describe("Refinement 2 Slice A question fields", () => {
  it("defaults bookmark/note/edited/metadata for legacy questions", () => {
    const legacy = { ...mc } as Record<string, unknown>;
    for (const key of [
      "bookmarked",
      "personalNote",
      "editedAt",
      "banca",
      "examYear",
      "orgao",
      "cargo",
      "area",
    ]) {
      delete legacy[key];
    }
    const parsed = QuestionSchema.parse(legacy);
    expect(parsed.bookmarked).toBe(false);
    expect(parsed.personalNote).toBeNull();
    expect(parsed.editedAt).toBeNull();
    expect(parsed.banca).toBeNull();
    expect(parsed.examYear).toBeNull();
  });

  it("labels edited official copies only for official providers", () => {
    const official = {
      ...mc,
      source: "imported" as const,
      aiProvider: "expanded-bank",
      editedAt: NOW,
    };
    expect(isOfficialQuestion(official)).toBe(true);
    expect(isEditedOfficialCopy(official)).toBe(true);
    expect(isEditedOfficialCopy({ ...official, editedAt: null })).toBe(false);
    expect(isEditedOfficialCopy({ ...mc, editedAt: NOW })).toBe(false);
    expect(isOfficialQuestion({ ...mc, source: "imported" as const, aiProvider: "other" })).toBe(
      false,
    );
  });

  it("exam question snapshot defaults to null for legacy rows", () => {
    const parsed = ExamQuestionSchema.parse({
      id: uuidv7(),
      profileId: uuidv7(),
      examId: uuidv7(),
      questionId: mc.id,
      sortOrder: 0,
      attemptId: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      originDeviceId: uuidv7(),
    });
    expect(parsed.questionSnapshot).toBeNull();
    const withSnapshot = ExamQuestionSchema.parse({ ...parsed, questionSnapshot: mc });
    expect(withSnapshot.questionSnapshot?.id).toBe(mc.id);
  });

  it("questions and flashcards are taggable (R2.18)", () => {
    expect(TaggableEntityTypeSchema.parse("question")).toBe("question");
    expect(TaggableEntityTypeSchema.parse("flashcard")).toBe("flashcard");
    expect(TaggableEntityTypeSchema.parse("lesson")).toBe("lesson");
  });
});
