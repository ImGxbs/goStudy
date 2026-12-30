import { describe, expect, it } from "vitest";

import { QUESTION_FIELD_DEFAULTS, type Attempt, type Question } from "@study-platform/core";

import {
  chosenAnswerText,
  correctAnswerText,
  essayReadyToCorrect,
  essayStats,
  hintCacheKey,
  hintContextFor,
  isHintSafe,
  parseAiCache,
  photoSaveKind,
  resolutionContradictsKey,
  summaryCacheKey,
  tutorCacheKey,
  tutorContextFor,
  upsertAiCache,
  type AiCache,
} from "./ai-tools-logic";

const labels = { trueLabel: "Verdadeiro", falseLabel: "Falso" };
const base = {
  profileId: "p1",
  subjectId: "s1",
  topicId: "t1",
  explanation: "Porque 2 + 2 = 4.",
  difficulty: "easy" as const,
  source: "manual" as const,
  aiProvider: null,
  aiModel: null,
  ...QUESTION_FIELD_DEFAULTS,
  sortOrder: 0,
  createdAt: "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T10:00:00.000Z",
  deletedAt: null,
  originDeviceId: "d1",
};

const mcQuestion: Question = {
  ...base,
  id: "q1",
  type: "multiple_choice",
  prompt: "Quanto é 2 + 2?",
  payload: { options: ["3", "4", "5"], correctIndex: 1 },
};

const attempt: Attempt = {
  id: "a1",
  profileId: "p1",
  questionId: "q1",
  examId: null,
  answer: { type: "multiple_choice", selectedIndex: 0 },
  isCorrect: false,
  score: 0,
  answeredAt: "2026-12-22T10:01:00.000Z",
  durationMs: 1000,
  confidence: null,
  context: "practice",
  hintLevel: 0,
  createdAt: "2026-12-22T10:01:00.000Z",
  updatedAt: "2026-12-22T10:01:00.000Z",
  deletedAt: null,
  originDeviceId: "d1",
};

describe("AI cache (device-local, offline repeats)", () => {
  it("keys differ by scope, mode, chosen answer and locale", () => {
    expect(summaryCacheKey("lesson", "l1", "pt-BR")).not.toBe(
      summaryCacheKey("module", "l1", "pt-BR"),
    );
    expect(tutorCacheKey("q1", "explain_error", "A) 3", "pt-BR")).not.toBe(
      tutorCacheKey("q1", "explain_error", "C) 5", "pt-BR"),
    );
    // Simple mode is chosen-independent.
    expect(tutorCacheKey("q1", "simple", "A) 3", "pt-BR")).toBe(
      tutorCacheKey("q1", "simple", null, "pt-BR"),
    );
    expect(hintCacheKey("q1", "pt-BR")).not.toBe(hintCacheKey("q1", "en-US"));
  });

  it("parses tolerantly and prunes oldest beyond the cap", () => {
    expect(parseAiCache(null)).toEqual({});
    expect(parseAiCache("junk")).toEqual({});
    expect(parseAiCache('{"x":{"kind":"nope"}}')).toEqual({});
    let cache: AiCache = {};
    for (let index = 0; index < 5; index++) {
      cache = upsertAiCache(
        cache,
        `k${index}`,
        {
          kind: "tutor",
          createdAt: `2026-12-22T10:0${index}:00.000Z`,
          providerId: "pollinations",
          model: "openai-fast",
          payload: { explanation: `e${index}`, keyPoints: [] },
        },
        3,
      );
    }
    expect(Object.keys(cache).sort()).toEqual(["k2", "k3", "k4"]);
    const roundTripped = parseAiCache(JSON.stringify(cache));
    expect(Object.keys(roundTripped)).toHaveLength(3);
  });
});

describe("tutor/hint contexts (answer hiding)", () => {
  it("tutor context carries chosen vs correct; hint context never does", () => {
    const tutor = tutorContextFor(mcQuestion, attempt, "explain_error", labels);
    expect(tutor.chosenAnswer).toBe("A) 3");
    expect(tutor.correctAnswer).toBe("B) 4");
    expect(tutor.isCorrect).toBe(false);

    const hint = hintContextFor(mcQuestion);
    expect(Object.keys(hint).sort()).toEqual(["level", "options", "questionPrompt"]);
    expect(JSON.stringify(hint)).not.toContain("correct");
  });

  it("readable answer text per type", () => {
    expect(correctAnswerText(mcQuestion, labels)).toBe("B) 4");
    expect(chosenAnswerText(mcQuestion, attempt.answer, labels)).toBe("A) 3");
    const tf: Question = {
      ...base,
      id: "q2",
      type: "true_false",
      prompt: "O céu é azul.",
      payload: { correct: true },
    };
    expect(correctAnswerText(tf, labels)).toBe("Verdadeiro");
    expect(chosenAnswerText(tf, { type: "true_false", value: false }, labels)).toBe("Falso");
    expect(chosenAnswerText(mcQuestion, null, labels)).toBeNull();
  });

  it("hint safety guard rejects reveals, allows Socratic hints", () => {
    const distinctive: Question = {
      ...base,
      id: "q3",
      type: "multiple_choice",
      prompt: "Qual é a capital da França?",
      payload: { options: ["Londres", "Paris, capital da França"], correctIndex: 1 },
    };
    expect(isHintSafe("A resposta correta é Paris, capital da França.", distinctive, labels)).toBe(
      false,
    );
    expect(
      isHintSafe("Pense na cidade da Torre Eiffel. Qual cidade é essa?", distinctive, labels),
    ).toBe(true);
  });
});

describe("essay stats + photo save mapping", () => {
  it("counts words/paragraphs and gates tiny texts", () => {
    expect(essayStats("Um dois três.\n\nQuatro cinco.")).toEqual({
      chars: 28,
      words: 5,
      paragraphs: 2,
    });
    expect(essayReadyToCorrect("curto")).toBe(false);
    expect(essayReadyToCorrect("a".repeat(300))).toBe(true);
  });

  it("photo saves as MC only with trustworthy options+index", () => {
    expect(photoSaveKind({ options: ["6", "7"], correctIndex: 1 })).toBe("multiple_choice");
    expect(photoSaveKind({ options: ["6", "7"], correctIndex: null })).toBe("essay");
    expect(photoSaveKind({ options: [], correctIndex: null })).toBe("essay");
  });
});

describe("resolution fidelity contract", () => {
  it("discards a resolution concluding a different letter than the key", () => {
    expect(
      resolutionContradictsKey("Somando, a resposta correta é a alternativa A.", mcQuestion),
    ).toBe(true);
    expect(
      resolutionContradictsKey("Somando 2 + 2 = 4, a resposta correta é a B.", mcQuestion),
    ).toBe(false);
    expect(resolutionContradictsKey("Some os dois valores e compare.", mcQuestion)).toBe(false);
  });
});
