/** Reforço A: hero rule errors > weak > current/first, real
 * samples only, coinciding paths merged, adjust subject/count. */
import { describe, expect, it } from "vitest";

import type { Attempt, Question, Subject, Topic } from "@study-platform/core";

import type { AutomaticAiContext } from "../../services/automatic-ai-logic";
import { adjustReforcoHero, reforcoPlan } from "./reforco-logic";

const subject = (id: string, name: string): Subject => ({ id, name }) as Subject;
const topic = (id: string, subjectId: string, name: string): Topic =>
  ({ id, subjectId, name }) as Topic;
const question = (id: string, subjectId: string, topicId: string | null): Question =>
  ({ id, subjectId, topicId, prompt: `Prompt ${id}` }) as Question;
const attempt = (questionId: string, isCorrect: boolean, answeredAt: string): Attempt =>
  ({ questionId, isCorrect, answeredAt }) as Attempt;

const base: AutomaticAiContext = {
  subjects: [subject("mat", "Matemática"), subject("fis", "Física"), subject("por", "Português")],
  topics: [topic("fun", "mat", "Funções"), topic("mec", "fis", "Mecânica")],
  questions: [
    question("q1", "mat", "fun"),
    question("q2", "fis", "mec"),
    question("q3", "por", null),
  ],
  attempts: [
    attempt("q1", false, "2026-12-29T10:00:00.000Z"),
    attempt("q3", true, "2026-12-29T11:00:00.000Z"),
  ],
  accuracyBySubject: [
    { subjectId: "mat", accuracy: 0.6, answered: 10 },
    { subjectId: "fis", accuracy: 0.42, answered: 12 },
    { subjectId: "por", accuracy: 0.9, answered: 10 },
  ],
};

describe("reforcoPlan", () => {
  it("hero follows recent errors: questions on the errors' topic", () => {
    const plan = reforcoPlan(base)!;
    expect(plan.hero).toMatchObject({
      kind: "questions",
      reason: "errors",
      subjectName: "Matemática",
      topicName: "Funções",
      count: 5,
    });
    expect(plan.errorCount).toBe(1);
    expect(plan.weak).toMatchObject({ subjectName: "Física", accuracyPercent: 42, answered: 12 });
    // Flashcards from errors + weak path; current (Português) too.
    expect(plan.others.map((path) => path.id)).toEqual([
      "flashcards-errors",
      "questions-weak",
      "questions-current",
    ]);
  });

  it("without errors the weak point leads, with its real percent", () => {
    const plan = reforcoPlan({
      ...base,
      attempts: [attempt("q3", true, "2026-12-29T11:00:00.000Z")],
    })!;
    expect(plan.hero).toMatchObject({ reason: "weak", subjectName: "Física", count: 5 });
    // No flashcards path without errors; current stays as other.
    expect(plan.others.map((path) => path.id)).toEqual(["questions-current"]);
  });

  it("weak point needs a real sample (>= 3 answered)", () => {
    const plan = reforcoPlan({
      ...base,
      attempts: [attempt("q3", true, "2026-12-29T11:00:00.000Z")],
      accuracyBySubject: [{ subjectId: "fis", accuracy: 0.2, answered: 2 }],
    })!;
    expect(plan.weak).toBeNull();
    expect(plan.hero).toMatchObject({ reason: "current", subjectName: "Português" });
    expect(plan.others).toEqual([]);
  });

  it("first time: honest first subject, no invented error or weak point", () => {
    const plan = reforcoPlan({ ...base, attempts: [], accuracyBySubject: [] })!;
    expect(plan.firstTime).toBe(true);
    expect(plan.hero).toMatchObject({ reason: "first", subjectName: "Matemática", count: 5 });
    expect(plan.errorCount).toBe(0);
    expect(plan.weak).toBeNull();
    expect(plan.current).toBeNull();
    expect(plan.others).toEqual([]);
  });

  it("merges coinciding paths (weak == errors subject)", () => {
    const plan = reforcoPlan({
      ...base,
      accuracyBySubject: [
        { subjectId: "mat", accuracy: 0.3, answered: 10 },
        { subjectId: "por", accuracy: 0.9, answered: 10 },
      ],
    })!;
    expect(plan.hero).toMatchObject({ reason: "errors", subjectName: "Matemática" });
    expect(plan.others.map((path) => path.id)).toEqual(["flashcards-errors", "questions-current"]);
  });

  it("is null with no subjects", () => {
    expect(reforcoPlan({ ...base, subjects: [] })).toBeNull();
  });
});

describe("adjustReforcoHero", () => {
  it("changes subject (topic clears) and count", () => {
    const plan = reforcoPlan(base)!;
    const adjusted = adjustReforcoHero(plan.hero, base.subjects, "fis", 10);
    expect(adjusted).toMatchObject({
      subjectName: "Física",
      topicId: null,
      topicName: null,
      count: 10,
    });
  });

  it("same subject keeps the topic, only count changes", () => {
    const plan = reforcoPlan(base)!;
    const adjusted = adjustReforcoHero(plan.hero, base.subjects, "mat", 10);
    expect(adjusted).toMatchObject({ subjectName: "Matemática", topicName: "Funções", count: 10 });
  });
});
