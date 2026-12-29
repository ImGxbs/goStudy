/** Caderno de erros A: hero split, today session composition,
 * almost-mastering queue and next return — pure derivations. */
import { describe, expect, it } from "vitest";

import type {
  ErrorNotebookEntry,
  ErrorNotebookGroup,
  WrongReturnState,
} from "../../refinement/refinement-logic";
import {
  ERROR_SESSION_CAP,
  almostMasteringEntries,
  dueSplitBySubject,
  nextReturnAt,
  sortNotebookGroups,
  spacedDots,
  todaySessionQuestionIds,
} from "./error-notebook-logic";

const NOW = "2026-12-28T12:00:00.000Z";

function entry(overrides: Partial<ErrorNotebookEntry> = {}): ErrorNotebookEntry {
  return {
    questionId: "q1",
    subjectId: "mat",
    moduleTopicId: null,
    topicId: null,
    wrongCount: 1,
    correctStreak: 0,
    reason: "error",
    highConfidenceError: false,
    spacedCorrectSessions: 0,
    dueAt: "2026-12-28T09:00:00.000Z",
    due: true,
    lastWrongAt: "2026-12-27T09:00:00.000Z",
    ...overrides,
  };
}

function group(overrides: Partial<ErrorNotebookGroup> = {}): ErrorNotebookGroup {
  const entries = overrides.entries ?? [entry()];
  return {
    key: "mat::",
    subjectId: "mat",
    moduleTopicId: null,
    topicId: null,
    entries,
    dueCount: entries.filter((item) => item.due).length,
    lastWrongAt: null,
    ...overrides,
  };
}

function state(overrides: Partial<WrongReturnState> = {}): WrongReturnState {
  return {
    questionId: "q1",
    active: true,
    reason: "error",
    highConfidenceError: false,
    correctStreak: 0,
    spacedCorrectSessions: 0,
    stage: 0,
    dueAt: "2026-12-28T09:00:00.000Z",
    returnIntervalMultiplier: 1,
    returnIntervalDays: 1,
    wrongCount: 1,
    gradedCount: 1,
    lastWrongAt: "2026-12-27T09:00:00.000Z",
    lastAnsweredAt: "2026-12-27T09:00:00.000Z",
    ...overrides,
  };
}

describe("dueSplitBySubject", () => {
  it("aggregates dueCount per subject, top 3 + rest", () => {
    const split = dueSplitBySubject([
      group({ key: "mat::", subjectId: "mat", dueCount: 15 }),
      group({ key: "por::", subjectId: "por", dueCount: 7 }),
      group({ key: "por:leitura:", subjectId: "por", dueCount: 4 }),
      group({ key: "fis::", subjectId: "fis", dueCount: 6 }),
      group({ key: "qui::", subjectId: "qui", dueCount: 4 }),
      group({ key: "his::", subjectId: "his", dueCount: 3 }),
      group({ key: "bio::", subjectId: "bio", dueCount: 2 }),
    ]);
    expect(split.top).toEqual([
      { subjectId: "mat", count: 15 },
      { subjectId: "por", count: 11 },
      { subjectId: "fis", count: 6 },
    ]);
    expect(split.restCount).toBe(9);
    expect(split.total).toBe(41);
  });

  it("ignores groups with nothing due and handles empty", () => {
    expect(dueSplitBySubject([])).toEqual({ top: [], restCount: 0, total: 0 });
    expect(dueSplitBySubject([group({ dueCount: 0 })]).total).toBe(0);
  });
});

describe("sortNotebookGroups", () => {
  it("orders by due, then confident errors, then wrong total", () => {
    const sorted = sortNotebookGroups([
      group({
        key: "a",
        dueCount: 2,
        entries: [entry({ questionId: "a1", wrongCount: 9 })],
      }),
      group({
        key: "b",
        dueCount: 5,
        entries: [entry({ questionId: "b1" })],
      }),
      group({
        key: "c",
        dueCount: 2,
        entries: [entry({ questionId: "c1", highConfidenceError: true })],
      }),
    ]);
    expect(sorted.map((item) => item.key)).toEqual(["b", "c", "a"]);
  });
});

describe("todaySessionQuestionIds", () => {
  it("mixes groups in motor order: confident first, then dueAt, confirm last", () => {
    const states = new Map(
      [
        state({ questionId: "confirm", reason: "confirm", dueAt: "2026-12-20T09:00:00.000Z" }),
        state({ questionId: "late", dueAt: "2026-12-28T10:00:00.000Z" }),
        state({ questionId: "early", dueAt: "2026-12-26T10:00:00.000Z" }),
        state({
          questionId: "confident",
          highConfidenceError: true,
          dueAt: "2026-12-28T11:00:00.000Z",
        }),
        state({ questionId: "future", dueAt: "2026-12-30T09:00:00.000Z" }),
        state({ questionId: "retired", active: false }),
      ].map((item) => [item.questionId, item]),
    );
    const available = new Set(states.keys());
    expect(todaySessionQuestionIds(states, available, NOW)).toEqual([
      "confident",
      "early",
      "late",
      "confirm",
    ]);
  });

  it("caps at 20 and drops unavailable ids before the cap", () => {
    const states = new Map<string, WrongReturnState>();
    for (let index = 0; index < 25; index += 1) {
      const id = `q${String(index).padStart(2, "0")}`;
      states.set(
        id,
        state({
          questionId: id,
          dueAt: `2026-12-${String(1 + index).padStart(2, "0")}T09:00:00.000Z`,
        }),
      );
    }
    const available = new Set([...states.keys()].filter((id) => id !== "q00"));
    const session = todaySessionQuestionIds(states, available, NOW);
    expect(ERROR_SESSION_CAP).toBe(20);
    expect(session).toHaveLength(20);
    expect(session[0]).toBe("q01");
    expect(session).not.toContain("q00");
  });
});

describe("almostMasteringEntries", () => {
  it("keeps only spaced-correct entries, due first then next return", () => {
    const entries = almostMasteringEntries([
      group({
        entries: [
          entry({ questionId: "none", spacedCorrectSessions: 0 }),
          entry({
            questionId: "later",
            spacedCorrectSessions: 1,
            due: false,
            dueAt: "2026-12-31T09:00:00.000Z",
          }),
          entry({ questionId: "due-now", spacedCorrectSessions: 2, due: true }),
          entry({
            questionId: "soon",
            spacedCorrectSessions: 1,
            due: false,
            dueAt: "2026-12-29T09:00:00.000Z",
          }),
        ],
      }),
    ]);
    expect(entries.map((item) => item.questionId)).toEqual(["due-now", "soon", "later"]);
  });
});

describe("nextReturnAt", () => {
  it("returns the smallest future dueAt, ignoring due and null", () => {
    const groups = [
      group({
        entries: [
          entry({ questionId: "due", dueAt: "2026-12-28T09:00:00.000Z" }),
          entry({ questionId: "none", dueAt: null, due: false }),
          entry({ questionId: "far", dueAt: "2027-01-04T09:00:00.000Z", due: false }),
          entry({ questionId: "near", dueAt: "2026-12-29T09:00:00.000Z", due: false }),
        ],
      }),
    ];
    expect(nextReturnAt(groups, NOW)).toBe("2026-12-29T09:00:00.000Z");
    expect(nextReturnAt([group({ entries: [entry()] })], NOW)).toBeNull();
  });
});

describe("spacedDots", () => {
  it("fills by spaced sessions, capped at 2", () => {
    expect(spacedDots(entry({ spacedCorrectSessions: 0 }))).toEqual({ filled: 0, total: 2 });
    expect(spacedDots(entry({ spacedCorrectSessions: 1 }))).toEqual({ filled: 1, total: 2 });
    expect(spacedDots(entry({ spacedCorrectSessions: 3 }))).toEqual({ filled: 2, total: 2 });
  });
});
