import { describe, expect, it } from "vitest";

import {
  ATTEMPT_FIELD_DEFAULTS,
  QUESTION_FIELD_DEFAULTS,
  type Attempt,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";

import { EMPTY_BANK_FILTERS } from "../refinement/refinement2a-logic";
import {
  activeFilterCount,
  appliedFilterChips,
  bancaForTrack,
  bankPresets,
  clearFilterKey,
  drawBankSession,
  filterValueCounts,
  studyingContext,
  subjectBankRows,
} from "./bank-home-logic";

const NOW = "2026-12-22T10:00:00.000Z";
const base = {
  profileId: "p1",
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: "d1",
};

const subject = (id: string, name: string): Subject =>
  ({
    ...base,
    id,
    categoryId: null,
    name,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
  }) as Subject;

const topic = (id: string, subjectId: string, name: string): Topic =>
  ({
    ...base,
    id,
    subjectId,
    parentTopicId: null,
    name,
    sortOrder: 0,
    isFavorite: false,
  }) as Topic;

const question = (partial: Partial<Question> & { id: string }): Question =>
  ({
    ...base,
    subjectId: "mat",
    topicId: "funcoes",
    prompt: `Questão ${partial.id}`,
    explanation: null,
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    sortOrder: 0,
    ...QUESTION_FIELD_DEFAULTS,
    type: "multiple_choice",
    payload: { options: ["a", "b"], correctIndex: 0 },
    ...partial,
  }) as Question;

const attempt = (questionId: string, isCorrect: boolean, answeredAt = NOW): Attempt =>
  ({
    ...base,
    id: `a-${questionId}-${answeredAt}`,
    questionId,
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect,
    score: isCorrect ? 1 : 0,
    answeredAt,
    durationMs: null,
    ...ATTEMPT_FIELD_DEFAULTS,
  }) as Attempt;

const subjects = [subject("mat", "Matemática"), subject("por", "Português")];
const topics = [topic("funcoes", "mat", "Funções"), topic("gramatica", "por", "Gramática")];
const questions = [
  question({ id: "q1" }),
  question({ id: "q2" }),
  question({ id: "q3", topicId: "geometria", bookmarked: true }),
  question({ id: "q4", subjectId: "por", topicId: "gramatica", banca: "ENEM" }),
  question({ id: "q5", banca: "ENEM", difficulty: "hard" }),
];
const attempts = [attempt("q1", false), attempt("q4", true, "2026-12-21T10:00:00.000Z")];

describe("bancaForTrack", () => {
  it("maps exam tracks and never guesses generic ones", () => {
    expect(bancaForTrack("enem")).toBe("ENEM");
    expect(bancaForTrack("vestibulinho-etec")).toBe("ETEC");
    expect(bancaForTrack("vestibulares")).toBeNull();
    expect(bancaForTrack("concursos")).toBeNull();
    expect(bancaForTrack(null)).toBeNull();
  });
});

describe("studyingContext", () => {
  it("centers the continue-watching module with x/y progress", () => {
    const context = studyingContext({
      current: {
        subjectId: "mat",
        topicId: "funcoes",
        lessonTitle: "Função afim",
        lessonsWatched: 12,
        lessonsTotal: 40,
      },
      subjects,
      topics,
      questions,
      attempts,
    });
    expect(context).toMatchObject({
      subjectName: "Matemática",
      topicName: "Funções",
      lessonTitle: "Função afim",
      lessonsWatched: 12,
      lessonsTotal: 40,
      questionCount: 3,
      unansweredCount: 2,
      subjectScope: false,
    });
    expect(context?.fraction).toBeCloseTo(0.3);
  });

  it("falls back to most recent attempt activity, then first subject", () => {
    const active = studyingContext({
      current: null,
      subjects,
      topics,
      questions,
      attempts,
    });
    expect(active?.subjectId).toBe("mat"); // q1 attempt is newest
    const fresh = studyingContext({
      current: null,
      subjects,
      topics,
      questions,
      attempts: [],
    });
    expect(fresh?.subjectId).toBe("mat");
    expect(
      studyingContext({ current: null, subjects: [], topics, questions, attempts }),
    ).toBeNull();
  });

  it("widens to subject scope when the module has no questions", () => {
    const context = studyingContext({
      current: {
        subjectId: "por",
        topicId: "interpretacao",
        lessonTitle: null,
        lessonsWatched: 0,
        lessonsTotal: 0,
      },
      subjects,
      topics,
      questions,
      attempts,
    });
    expect(context?.subjectScope).toBe(true);
    expect(context?.topicId).toBeNull();
    expect(context?.questionCount).toBe(1);
  });
});

describe("bankPresets", () => {
  it("counts module/errors/favorites/banca pools live", () => {
    const context = studyingContext({
      current: {
        subjectId: "mat",
        topicId: "funcoes",
        lessonTitle: null,
        lessonsWatched: 0,
        lessonsTotal: 0,
      },
      subjects,
      topics,
      questions,
      attempts,
    });
    const presets = bankPresets({
      context,
      banca: "ENEM",
      questions,
      attempts,
      tagAssignments: [],
    });
    expect(presets.map((preset) => [preset.id, preset.count])).toEqual([
      ["module", 2],
      ["errors", 1],
      ["favorites", 1],
      ["banca", 1], // q5 unanswered ENEM; q4 already answered
    ]);
  });

  it("omits banca without a goal banca and never dead-ends module", () => {
    const done = [attempt("q1", true), attempt("q2", true), attempt("q5", true)];
    const context = studyingContext({
      current: {
        subjectId: "mat",
        topicId: "funcoes",
        lessonTitle: null,
        lessonsWatched: 0,
        lessonsTotal: 0,
      },
      subjects,
      topics,
      questions,
      attempts: done,
    });
    const presets = bankPresets({
      context,
      banca: null,
      questions,
      attempts: done,
      tagAssignments: [],
    });
    expect(presets.map((preset) => preset.id)).toEqual(["module", "errors", "favorites"]);
    expect(presets[0]?.count).toBe(3); // widened to whole module
    expect(presets[0]?.filters.state).toBe("any");
  });
});

describe("subjectBankRows", () => {
  it("orders current, then in-progress, with answered x/y", () => {
    const context = studyingContext({
      current: {
        subjectId: "por",
        topicId: "gramatica",
        lessonTitle: null,
        lessonsWatched: 1,
        lessonsTotal: 2,
      },
      subjects,
      topics,
      questions,
      attempts,
    });
    const rows = subjectBankRows({ subjects, questions, attempts, context });
    expect(rows[0]).toMatchObject({
      subjectId: "por",
      current: true,
      currentTopicName: "Gramática",
      answeredCount: 1,
      questionCount: 1,
    });
    expect(rows[1]).toMatchObject({ subjectId: "mat", inProgress: true, answeredCount: 1 });
  });
});

describe("filter sheet mechanics", () => {
  it("counts values against the other active filters", () => {
    const counts = filterValueCounts({
      questions,
      attempts,
      tagAssignments: [],
      filters: { ...EMPTY_BANK_FILTERS, subjectId: "mat" },
    });
    expect(counts.difficulties).toEqual([
      { value: "easy", count: 3 },
      { value: "medium", count: 0 },
      { value: "hard", count: 1 },
    ]);
    expect(counts.bancas).toEqual([{ value: "ENEM", count: 1 }]);
    expect(counts.bookmarked).toBe(1);
  });

  it("canonicalizes banca names so long/short forms count once", () => {
    const pool = [
      question({ id: "b1", banca: "ETEC" }),
      question({ id: "b2", banca: "Vestibulinho ETEC (Centro Paula Souza)" }),
      question({ id: "b3", banca: "COTIL" }),
      question({ id: "b4", banca: "COTIL - Colégio Técnico de Campinas" }),
      question({ id: "b5", banca: "COTUCA" }),
      question({ id: "b6", banca: "Colégio Técnico de Campinas (COTUCA)" }),
    ];
    const counts = filterValueCounts({
      questions: pool,
      attempts: [],
      tagAssignments: [],
      filters: EMPTY_BANK_FILTERS,
    });
    expect(counts.bancas).toEqual([
      { value: "COTIL", count: 2 },
      { value: "COTUCA", count: 2 },
      { value: "ETEC", count: 2 },
    ]);
  });

  it("summarizes and clears applied filters chip by chip", () => {
    const filters = {
      ...EMPTY_BANK_FILTERS,
      subjectId: "mat",
      topicId: "funcoes",
      difficulty: "hard" as const,
      state: "wrong" as const,
      bookmarkedOnly: true,
    };
    expect(activeFilterCount(filters)).toBe(5);
    expect(appliedFilterChips(filters).map((chip) => chip.key)).toEqual([
      "subjectId",
      "topicId",
      "difficulty",
      "state",
      "bookmarkedOnly",
    ]);
    const cleared = clearFilterKey(filters, "subjectId");
    expect(cleared.subjectId).toBeNull();
    expect(cleared.topicId).toBeNull(); // topic dies with subject
    expect(clearFilterKey(filters, "state").state).toBe("any");
    expect(clearFilterKey(filters, "bookmarkedOnly").bookmarkedOnly).toBe(false);
  });
});

describe("drawBankSession", () => {
  it("draws unanswered first, capped; same seed reproduces the session", () => {
    const session = drawBankSession(questions, attempts, 3, { seed: "bank:test" });
    expect(session.map((q) => q.id).sort()).toEqual(["q2", "q3", "q5"]);
    expect(drawBankSession(questions, attempts, 3, { seed: "bank:test" })).toEqual(session);
    // Backward compatible: no options still draws, size 0 falls back.
    expect(drawBankSession(questions, attempts, 0)).toHaveLength(5);
    expect(drawBankSession(questions, attempts, 2).every((q) => q.id !== "q1")).toBe(true);
  });

  it("shuffles unseen questions so sessions vary instead of repeating pool order", () => {
    const pool = Array.from({ length: 20 }, (_, i) => question({ id: `u${i}` }));
    const draws = new Set(
      Array.from({ length: 10 }, (_, i) =>
        drawBankSession(pool, [], 5, { seed: `bank:${i}` })
          .map((q) => q.id)
          .join(","),
      ),
    );
    expect(draws.size).toBeGreaterThan(1);
    // No repeats inside one session.
    const session = drawBankSession(pool, [], 10, { seed: "bank:x" });
    expect(new Set(session.map((q) => q.id)).size).toBe(10);
  });

  it("ranks unseen before exposed-unattempted before answered", () => {
    const pool = ["a", "b", "c", "d", "e"].map((id) => question({ id }));
    const history = [attempt("e", true, "2026-12-20T10:00:00.000Z")];
    const lastSeenAtById = new Map([
      ["c", 2_000],
      ["d", 1_000],
    ]);
    const session = drawBankSession(pool, history, 5, { seed: "bank:tier", lastSeenAtById });
    // a/b unseen (shuffled), then exposed oldest-first d<c, answered e last.
    expect(
      session
        .slice(0, 2)
        .map((q) => q.id)
        .sort(),
    ).toEqual(["a", "b"]);
    expect(session.slice(2).map((q) => q.id)).toEqual(["d", "c", "e"]);
    // Cap filled by unseen alone never touches exposed/answered.
    const freshOnly = drawBankSession(pool, history, 2, { seed: "bank:tier", lastSeenAtById });
    expect(freshOnly.map((q) => q.id).sort()).toEqual(["a", "b"]);
  });

  it("does not re-draw questions exposed in the previous session while unseen remain", () => {
    const pool = Array.from({ length: 20 }, (_, i) => question({ id: `u${i}` }));
    const first = drawBankSession(pool, [], 5, { seed: "bank:first" });
    const lastSeenAtById = new Map(first.map((q) => [q.id, 1_000]));
    const second = drawBankSession(pool, [], 5, { seed: "bank:second", lastSeenAtById });
    expect(second.some((q) => lastSeenAtById.has(q.id))).toBe(false);
  });

  it("refills answered least-recently attempted first when nothing fresher remains", () => {
    const pool = ["a", "b", "c"].map((id) => question({ id }));
    const history = [
      attempt("a", true, "2026-12-22T10:00:00.000Z"),
      attempt("b", false, "2026-12-20T10:00:00.000Z"),
      attempt("c", true, "2026-12-21T10:00:00.000Z"),
    ];
    const session = drawBankSession(pool, history, 3, { seed: "bank:refill" });
    expect(session.map((q) => q.id)).toEqual(["b", "c", "a"]);
  });
});
