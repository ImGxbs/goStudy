import { describe, expect, it } from "vitest";

import { QUESTION_FIELD_DEFAULTS, type Question } from "@study-platform/core";

import {
  assignMatch,
  countBlanks,
  draftFromAnswer,
  draftToAnswer,
  emptyDraft,
  examRemainingSeconds,
  fillBlankSegments,
  formatClock,
  intervalDaysUntil,
  intervalLabel,
  isDifficultCard,
  isDraftComplete,
  isExamExpired,
  parseAcceptedAnswers,
  parsePositiveInt,
  shuffledOrder,
} from "./learning-logic";

const base = {
  id: "q1",
  profileId: "p1",
  subjectId: "s1",
  topicId: null,
  prompt: "Prompt",
  explanation: null,
  difficulty: "medium" as const,
  source: "manual" as const,
  aiProvider: null,
  aiModel: null,
  ...QUESTION_FIELD_DEFAULTS,
  sortOrder: 0,
  createdAt: "2026-12-21T00:00:00.000Z",
  updatedAt: "2026-12-21T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
};

const mc: Question = {
  ...base,
  type: "multiple_choice",
  payload: { options: ["a", "b"], correctIndex: 1 },
};
const matching: Question = {
  ...base,
  type: "matching",
  payload: {
    pairs: [
      { left: "France", right: "Paris" },
      { left: "Japan", right: "Tokyo" },
    ],
  },
};
const fill: Question = {
  ...base,
  type: "fill_blank",
  payload: { text: "A capital é ___ e o rio é ___.", answers: [["Brasília"], ["Amazonas"]] },
};
const essay: Question = {
  ...base,
  type: "essay",
  payload: { expectedAnswer: "Porque sim.", rubric: null },
};

describe("exam timer", () => {
  const start = "2026-12-21T10:00:00.000Z";
  const startMs = Date.parse(start);

  it("counts down from the limit and clamps at zero", () => {
    expect(examRemainingSeconds(start, 600, startMs)).toBe(600);
    expect(examRemainingSeconds(start, 600, startMs + 61_000)).toBe(539);
    expect(examRemainingSeconds(start, 600, startMs + 999_000)).toBe(0);
    expect(isExamExpired(start, 600, startMs + 600_000)).toBe(true);
    expect(isExamExpired(start, 600, startMs + 599_000)).toBe(false);
  });

  it("has no countdown without a limit or start", () => {
    expect(examRemainingSeconds(start, null, startMs)).toBeNull();
    expect(examRemainingSeconds(null, 600, startMs)).toBeNull();
    expect(isExamExpired(start, null, startMs + 10_000_000)).toBe(false);
  });

  it("formats clocks with and without hours", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(425)).toBe("7:05");
    expect(formatClock(4025)).toBe("1:07:05");
    expect(formatClock(-30)).toBe("0:00");
  });

  it("parses positive form integers within bounds", () => {
    expect(parsePositiveInt("10", 500)).toBe(10);
    expect(parsePositiveInt(" 3 ", 500)).toBe(3);
    expect(parsePositiveInt("0", 500)).toBeNull();
    expect(parsePositiveInt("-2", 500)).toBeNull();
    expect(parsePositiveInt("2.5", 500)).toBeNull();
    expect(parsePositiveInt("501", 500)).toBeNull();
    expect(parsePositiveInt("", 500)).toBeNull();
  });
});

describe("flashcard interval labels", () => {
  it("reads sub-day intervals as minutes and the rest as days", () => {
    expect(intervalLabel(0)).toEqual({ kind: "minutes", count: 1 });
    expect(intervalLabel(10 / (24 * 60))).toEqual({ kind: "minutes", count: 10 });
    expect(intervalLabel(1)).toEqual({ kind: "days", count: 1 });
    expect(intervalLabel(6)).toEqual({ kind: "days", count: 6 });
  });

  it("derives days-until from a due date", () => {
    const now = Date.parse("2026-12-21T10:00:00.000Z");
    expect(intervalDaysUntil("2026-12-21T10:10:00.000Z", now)).toBeCloseTo(10 / 1440);
    expect(intervalDaysUntil("2026-12-20T10:00:00.000Z", now)).toBe(0);
  });

  it("flags difficult cards by lapses or ease, never new cards", () => {
    expect(isDifficultCard({ state: "new", lapses: 5, easeFactor: 1.3 })).toBe(false);
    expect(isDifficultCard({ state: "review", lapses: 2, easeFactor: 2.5 })).toBe(true);
    expect(isDifficultCard({ state: "review", lapses: 0, easeFactor: 1.5 })).toBe(true);
    expect(isDifficultCard({ state: "review", lapses: 1, easeFactor: 2.4 })).toBe(false);
  });
});

describe("fill-blank parsing", () => {
  it("counts placeholders and splits segments", () => {
    expect(countBlanks("a ___ b ____ c")).toBe(2);
    expect(countBlanks("sem lacuna __ aqui")).toBe(0);
    expect(fillBlankSegments("A ___ B ___ C")).toEqual(["A ", " B ", " C"]);
  });

  it("parses accepted alternatives, dropping blanks and duplicates", () => {
    expect(parseAcceptedAnswers("Brasília; brasilia ; DF")).toEqual(["Brasília", "DF"]);
    expect(parseAcceptedAnswers(" ; ; ")).toEqual([]);
  });
});

describe("matching order and assignment", () => {
  it("shuffles deterministically per seed as a permutation", () => {
    const order = shuffledOrder(6, "question-abc");
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(shuffledOrder(6, "question-abc")).toEqual(order);
    expect(shuffledOrder(1, "x")).toEqual([0]);
  });

  it("assigning a right side clears it from other left sides", () => {
    expect(assignMatch([0, null, 2], 1, 0)).toEqual([null, 0, 2]);
    expect(assignMatch([0, 1], 0, 1)).toEqual([1, null]);
  });
});

describe("answer drafts", () => {
  it("starts empty and incomplete for every type", () => {
    for (const question of [mc, matching, fill, essay]) {
      expect(isDraftComplete(question, emptyDraft(question))).toBe(false);
    }
    expect(emptyDraft(matching).matching).toEqual([null, null]);
    expect(emptyDraft(fill).fillValues).toEqual(["", ""]);
  });

  it("converts complete drafts and rejects incomplete ones", () => {
    expect(draftToAnswer(mc, { ...emptyDraft(mc), mcIndex: 1 })).toEqual({
      type: "multiple_choice",
      selectedIndex: 1,
    });
    expect(() => draftToAnswer(mc, emptyDraft(mc))).toThrow();
    expect(draftToAnswer(matching, { ...emptyDraft(matching), matching: [1, 0] })).toEqual({
      type: "matching",
      matches: [
        { leftIndex: 0, rightIndex: 1 },
        { leftIndex: 1, rightIndex: 0 },
      ],
    });
    expect(
      draftToAnswer(fill, { ...emptyDraft(fill), fillValues: [" Brasília ", "Amazonas"] }),
    ).toEqual({ type: "fill_blank", values: ["Brasília", "Amazonas"] });
  });

  it("attaches essay self-assessment only when given", () => {
    const draft = { ...emptyDraft(essay), essayText: " Minha resposta " };
    expect(draftToAnswer(essay, draft)).toEqual({
      type: "essay",
      text: "Minha resposta",
      selfScore: null,
      selfCorrect: null,
    });
    expect(draftToAnswer(essay, draft, true)).toMatchObject({
      selfScore: 1,
      selfCorrect: true,
    });
    expect(draftToAnswer(essay, draft, false)).toMatchObject({
      selfScore: 0,
      selfCorrect: false,
    });
  });

  it("rebuilds a draft from a recorded answer (exam resume)", () => {
    const draft = draftFromAnswer(matching, {
      type: "matching",
      matches: [{ leftIndex: 1, rightIndex: 0 }],
    });
    expect(draft.matching).toEqual([null, 0]);
    expect(isDraftComplete(matching, draft)).toBe(false);
    expect(draftFromAnswer(fill, { type: "fill_blank", values: ["Brasília"] }).fillValues).toEqual([
      "Brasília",
      "",
    ]);
  });
});
