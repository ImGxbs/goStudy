import { describe, expect, it } from "vitest";

import type { Attempt, Question, Subject, Topic } from "@study-platform/core";

import {
  automaticAiActions,
  difficultyForAccuracy,
  recentWrongQuestions,
  type AutomaticAiContext,
} from "./automatic-ai-logic";

const subject = (id: string, name: string): Subject => ({ id, name }) as Subject;
const topic = (id: string, subjectId: string, name: string): Topic =>
  ({ id, subjectId, name }) as Topic;
const question = (id: string, subjectId: string, topicId: string | null): Question =>
  ({ id, subjectId, topicId, prompt: `Prompt ${id}` }) as Question;
const attempt = (questionId: string, isCorrect: boolean, answeredAt: string): Attempt =>
  ({ questionId, isCorrect, answeredAt }) as Attempt;

const base: AutomaticAiContext = {
  subjects: [subject("mat", "Matemática"), subject("por", "Português")],
  topics: [topic("fun", "mat", "Funções"), topic("int", "por", "Interpretação")],
  questions: [question("q1", "mat", "fun"), question("q2", "por", "int")],
  attempts: [
    attempt("q1", false, "2026-12-22T10:00:00.000Z"),
    attempt("q2", true, "2026-12-22T11:00:00.000Z"),
  ],
  accuracyBySubject: [
    { subjectId: "mat", accuracy: 0.3, answered: 10 },
    { subjectId: "por", accuracy: 0.9, answered: 10 },
  ],
};

describe("difficultyForAccuracy", () => {
  it("follows mastery", () => {
    expect(difficultyForAccuracy(null)).toBe("medium");
    expect(difficultyForAccuracy(0.3)).toBe("easy");
    expect(difficultyForAccuracy(0.6)).toBe("medium");
    expect(difficultyForAccuracy(0.9)).toBe("hard");
  });
});

describe("automaticAiActions", () => {
  it("derives current, errors and weak actions from context, no form", () => {
    const actions = automaticAiActions(base);
    expect(actions.map((action) => action.id)).toEqual([
      "questions-current",
      "flashcards-errors",
      "questions-weak",
    ]);
    // Current = latest attempt (Português), strong → hard.
    expect(actions[0]).toMatchObject({
      subjectName: "Português",
      topicName: "Interpretação",
      difficulty: "hard",
      count: 5,
    });
    // Flashcards grounded in the actual wrong prompt.
    expect(actions[1]).toMatchObject({ subjectName: "Matemática", errorCount: 1 });
    expect(actions[1]!.sourceText).toContain("Prompt q1");
    // Weak = lowest accuracy with enough attempts, easy questions.
    expect(actions[2]).toMatchObject({ subjectName: "Matemática", difficulty: "easy" });
  });

  it("falls back to the first subject before any attempt", () => {
    const actions = automaticAiActions({ ...base, attempts: [], accuracyBySubject: [] });
    expect(actions[0]).toMatchObject({ subjectName: "Matemática", topicName: "Funções" });
    expect(actions[1]!.sourceText).toBeNull();
    expect(actions[1]!.errorCount).toBe(0);
  });

  it("is empty with no subjects (screen points to Estudar)", () => {
    expect(automaticAiActions({ ...base, subjects: [] })).toEqual([]);
  });
});

describe("recentWrongQuestions", () => {
  it("returns newest wrong first, de-duplicated", () => {
    const wrong = recentWrongQuestions({
      ...base,
      attempts: [
        attempt("q1", false, "2026-12-22T09:00:00.000Z"),
        attempt("q1", false, "2026-12-22T12:00:00.000Z"),
        attempt("q2", false, "2026-12-22T11:00:00.000Z"),
      ],
    });
    expect(wrong.map((entry) => entry.id)).toEqual(["q1", "q2"]);
  });
});
