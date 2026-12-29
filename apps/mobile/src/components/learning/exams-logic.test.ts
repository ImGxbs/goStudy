/** Simulados B logic: evolution, weak sample, pool, unseen-first. */
import { describe, expect, it } from "vitest";

import type { Exam } from "@study-platform/core";

import {
  drawExamQuestions,
  examEvolution,
  examPool,
  formatFromExam,
  openExam,
  reviewBreakdown,
  weakSubjects,
} from "./exams-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function exam(patch: Partial<Exam> & { id: string }): Exam {
  return {
    ...base,
    name: patch.id,
    config: {
      subjectIds: [],
      topicIds: [],
      difficulties: [],
      types: [],
      questionListId: null,
      count: 20,
      timeLimitSeconds: 2400,
      shuffle: true,
    },
    status: "finished",
    startedAt: "2026-12-20T10:00:00.000Z",
    finishedAt: "2026-12-20T10:30:00.000Z",
    timeLimitSeconds: 2400,
    totalQuestions: 20,
    correctCount: 10,
    score: 0.5,
    ...patch,
  } as Exam;
}

describe("examEvolution", () => {
  it("average/last/delta/bars from real finished exams only", () => {
    const exams = [
      exam({ id: "a", score: 0.6, finishedAt: "2026-12-21T10:00:00.000Z" }),
      exam({ id: "b", score: 0.75, finishedAt: "2026-12-23T10:00:00.000Z", correctCount: 15 }),
      exam({ id: "open", status: "in_progress", score: null, finishedAt: null }),
      exam({ id: "gone", status: "abandoned", score: null, finishedAt: null }),
    ];
    const evolution = examEvolution(exams);
    expect(evolution.finishedCount).toBe(2);
    expect(evolution.average).toBeCloseTo(0.675);
    expect(evolution.last?.examId).toBe("b");
    expect(evolution.deltaVsPrevious).toBeCloseTo(0.15);
    expect(evolution.best).toBe(0.75);
    expect(evolution.bars.map((bar) => bar.examId)).toEqual(["a", "b"]);
  });

  it("first time is empty, never invented zeros", () => {
    const evolution = examEvolution([]);
    expect(evolution).toEqual({
      finishedCount: 0,
      average: null,
      last: null,
      deltaVsPrevious: null,
      best: null,
      bars: [],
    });
  });

  it("bars cap at the 7 most recent, oldest first", () => {
    const exams = Array.from({ length: 9 }, (_, i) =>
      exam({
        id: `e${i}`,
        score: i / 10,
        finishedAt: `2026-12-${String(10 + i)}T10:00:00.000Z`,
      }),
    );
    expect(examEvolution(exams).bars.map((bar) => bar.examId)).toEqual([
      "e2",
      "e3",
      "e4",
      "e5",
      "e6",
      "e7",
      "e8",
    ]);
  });
});

describe("openExam / formatFromExam", () => {
  it("most recent open wins; format repeats subject/count/time", () => {
    const older = exam({
      id: "old",
      status: "in_progress",
      score: null,
      finishedAt: null,
      startedAt: "2026-12-22T10:00:00.000Z",
    });
    const newer = exam({
      id: "new",
      status: "in_progress",
      score: null,
      finishedAt: null,
      startedAt: "2026-12-23T10:00:00.000Z",
      config: {
        subjectIds: ["math"],
        topicIds: [],
        difficulties: ["medium"],
        types: [],
        questionListId: null,
        count: 10,
        timeLimitSeconds: 1200,
        shuffle: true,
      },
    });
    expect(openExam([older, newer])?.id).toBe("new");
    expect(formatFromExam(newer)).toEqual({
      subjectId: "math",
      difficulty: "medium",
      questionListId: null,
      count: 10,
      minutes: 20,
    });
  });

  it("multi-subject track exam repeats as mixed, no time stays null", () => {
    const track = exam({
      id: "track",
      config: {
        subjectIds: ["a", "b"],
        topicIds: [],
        difficulties: [],
        types: [],
        questionListId: null,
        count: 40,
        timeLimitSeconds: null,
        shuffle: false,
      },
    });
    expect(formatFromExam(track)).toEqual({
      subjectId: null,
      difficulty: null,
      questionListId: null,
      count: 40,
      minutes: null,
    });
  });
});

describe("weakSubjects", () => {
  it("needs a real sample and sorts lowest accuracy first", () => {
    const weak = weakSubjects([
      { subjectId: "tiny", accuracy: 0, graded: 2, answered: 2 },
      { subjectId: "math", accuracy: 0.52, graded: 25, answered: 25 },
      { subjectId: "hist", accuracy: 0.8, graded: 10, answered: 10 },
      { subjectId: "none", accuracy: null, graded: 0, answered: 0 },
    ]);
    expect(weak.map((entry) => entry.subjectId)).toEqual(["math", "hist"]);
  });
});

describe("examPool + drawExamQuestions", () => {
  const questions = [
    { id: "q1", subjectId: "math", difficulty: "easy" as const },
    { id: "q2", subjectId: "math", difficulty: "hard" as const },
    { id: "q3", subjectId: "hist", difficulty: "easy" as const },
    { id: "q4", subjectId: "math", difficulty: "easy" as const },
  ];

  it("pool honors subject/difficulty/list filters", () => {
    expect(
      examPool(questions, [], { subjectId: "math", difficulty: "easy", questionListId: null }).map(
        (q) => q.id,
      ),
    ).toEqual(["q1", "q4"]);
    expect(
      examPool(
        questions,
        [
          { listId: "l1", questionId: "q3", deletedAt: null },
          { listId: "l1", questionId: "q1", deletedAt: "2026-12-20T00:00:00.000Z" },
        ],
        { subjectId: null, difficulty: null, questionListId: "l1" },
      ).map((q) => q.id),
    ).toEqual(["q3"]);
  });

  it("unseen fill first; seen refill oldest-first only when needed", () => {
    const seen = new Map([
      ["q1", 300],
      ["q2", 100],
      ["q3", 200],
    ]);
    const draw = drawExamQuestions(questions, seen, 3, () => 0);
    expect(draw.poolCount).toBe(4);
    expect(draw.unseenPoolCount).toBe(1);
    expect(draw.unseenCount).toBe(1);
    expect(draw.questions.map((q) => q.id)).toEqual(["q4", "q2", "q3"]);
  });

  it("never delivers more than the pool (honest count upstream)", () => {
    const draw = drawExamQuestions(questions.slice(0, 2), new Map(), 40, () => 0);
    expect(draw.questions).toHaveLength(2);
    expect(draw.poolCount).toBe(2);
  });
});

describe("reviewBreakdown", () => {
  it("per subject, weakest first, blanks count as not correct", () => {
    const rows = reviewBreakdown([
      { question: { subjectId: "math" }, attempt: { isCorrect: false } },
      { question: { subjectId: "math" }, attempt: { isCorrect: true } },
      { question: { subjectId: "hist" }, attempt: { isCorrect: true } },
      { question: { subjectId: "hist" }, attempt: null },
    ]);
    expect(rows).toEqual([
      { subjectId: "math", total: 2, answered: 2, correct: 1 },
      { subjectId: "hist", total: 2, answered: 1, correct: 1 },
    ]);
  });
});
