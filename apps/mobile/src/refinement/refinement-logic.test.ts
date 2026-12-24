import { describe, expect, it } from "vitest";

import {
  advanceGuided,
  composeGuidedBlocks,
  dateKeyDiff,
  drawPlacement,
  dueWrongReturns,
  errorNotebookGroups,
  estimateScore,
  guidedEstimatedMinutes,
  healGuidedSession,
  healResumeState,
  moduleMastery,
  overridesForStart,
  parseGuidedSession,
  parseResumeState,
  parseStudyGoal,
  placementResult,
  reverseBehindCount,
  reverseSchedule,
  suggestedModuleIndex,
  wrongReturnStates,
  type AttemptFactR,
  type GuidedSession,
  type StudyGoal,
} from "./refinement-logic";

const attempt = (questionId: string, isCorrect: boolean, answeredAt: string): AttemptFactR => ({
  questionId,
  isCorrect,
  score: isCorrect ? 1 : 0,
  answeredAt,
});

describe("R1.3 wrong questions return spaced", () => {
  it("schedules next day, then 3 days; successive relearning retires", () => {
    let states = wrongReturnStates([attempt("q1", false, "2026-12-22T10:00:00.000Z")]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      dueAt: "2026-12-23T10:00:00.000Z",
      correctStreak: 0,
    });
    states = wrongReturnStates([
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      attempt("q1", true, "2026-12-23T10:00:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      dueAt: "2026-12-26T10:00:00.000Z",
      correctStreak: 1,
    });
    // Two spaced correct sessions alone no longer retire (Slice 4
    // successive relearning): concept consolidation or a third
    // spaced session is required.
    states = wrongReturnStates([
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      attempt("q1", true, "2026-12-23T10:00:00.000Z"),
      attempt("q1", true, "2026-12-26T10:00:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      spacedCorrectSessions: 2,
      dueAt: "2027-01-02T10:00:00.000Z",
    });
    // Third spaced session retires even without a variant.
    states = wrongReturnStates([
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      attempt("q1", true, "2026-12-23T10:00:00.000Z"),
      attempt("q1", true, "2026-12-26T10:00:00.000Z"),
      attempt("q1", true, "2027-01-02T10:00:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({ active: false, dueAt: null });
    // With concept consolidation, two spaced sessions retire.
    states = wrongReturnStates(
      [
        attempt("q1", false, "2026-12-22T10:00:00.000Z"),
        attempt("q1", true, "2026-12-23T10:00:00.000Z"),
        attempt("q1", true, "2026-12-26T10:00:00.000Z"),
      ],
      { consolidatedQuestionIds: new Set(["q1"]) },
    );
    expect(states.get("q1")).toMatchObject({ active: false, dueAt: null });
    // Same-day retry after seeing the gabarito is not a session.
    states = wrongReturnStates([
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      attempt("q1", true, "2026-12-22T10:05:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      spacedCorrectSessions: 0,
      dueAt: "2026-12-23T10:00:00.000Z",
    });
  });

  it("hypercorrection first, confirm-mastery last, pretest excluded", () => {
    const states = wrongReturnStates([
      { ...attempt("sure-wrong", false, "2026-12-20T10:00:00.000Z"), confidence: "sure" as const },
      attempt("plain-wrong", false, "2026-12-18T10:00:00.000Z"),
      {
        ...attempt("lucky", true, "2026-12-18T10:00:00.000Z"),
        difficulty: "hard" as const,
        durationMs: 3_000,
      },
      { ...attempt("pre", false, "2026-12-18T10:00:00.000Z"), context: "pretest" as const },
    ]);
    expect(states.get("sure-wrong")?.highConfidenceError).toBe(true);
    expect(states.get("lucky")).toMatchObject({
      active: true,
      reason: "confirm",
      dueAt: "2026-12-21T10:00:00.000Z",
    });
    expect(states.has("pre")).toBe(false);
    const due = dueWrongReturns(states, "2026-12-22T10:00:00.000Z", 6);
    expect(due.map((state) => state.questionId)).toEqual(["sure-wrong", "plain-wrong", "lucky"]);
    // One spaced non-guess correct confirms mastery and retires.
    const confirmed = wrongReturnStates([
      {
        ...attempt("lucky", true, "2026-12-18T10:00:00.000Z"),
        difficulty: "hard" as const,
        durationMs: 3_000,
      },
      {
        ...attempt("lucky", true, "2026-12-21T10:00:00.000Z"),
        difficulty: "hard" as const,
        durationMs: 120_000,
      },
    ]);
    expect(confirmed.get("lucky")).toMatchObject({ active: false, reason: null });
  });

  it("spaces further (3d, then 7d) when missed again and reactivates after retiring", () => {
    const states = wrongReturnStates([
      attempt("q1", false, "2026-12-01T10:00:00.000Z"),
      attempt("q1", false, "2026-12-02T10:00:00.000Z"),
      attempt("q1", false, "2026-12-05T10:00:00.000Z"),
    ]);
    expect(states.get("q1")?.dueAt).toBe("2026-12-12T10:00:00.000Z");
    const reactivated = wrongReturnStates([
      attempt("q1", false, "2026-12-01T10:00:00.000Z"),
      attempt("q1", true, "2026-12-02T10:00:00.000Z"),
      attempt("q1", true, "2026-12-05T10:00:00.000Z"),
      attempt("q1", true, "2026-12-12T10:00:00.000Z"),
      attempt("q1", false, "2026-12-20T10:00:00.000Z"),
    ]);
    expect(reactivated.get("q1")).toMatchObject({
      active: true,
      dueAt: "2026-12-21T10:00:00.000Z",
      wrongCount: 2,
    });
  });

  it("returns spaced until correct WITHOUT hint; hinted correct never retires", () => {
    // Repair-retry record: first wrong + hinted correct same instant
    // (history arrives most-recent-first) still enters spaced return.
    let states = wrongReturnStates([
      { ...attempt("q1", true, "2026-12-22T10:00:00.000Z"), hintLevel: 1 },
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      reason: "error",
      spacedCorrectSessions: 0,
      dueAt: "2026-12-23T10:00:00.000Z",
    });
    // Hinted correct on the due return: no session credit, re-spaced
    // to the next interval instead of retiring or bouncing back.
    states = wrongReturnStates([
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      { ...attempt("q1", true, "2026-12-23T10:00:00.000Z"), hintLevel: 2 },
    ]);
    expect(states.get("q1")).toMatchObject({
      active: true,
      spacedCorrectSessions: 0,
      correctStreak: 0,
      dueAt: "2026-12-26T10:00:00.000Z",
    });
    // Even three hinted corrects on spaced days do not retire it;
    // hint-free spaced corrects then do (fallback criterion).
    const hintedOnly = [
      attempt("q1", false, "2026-12-22T10:00:00.000Z"),
      { ...attempt("q1", true, "2026-12-23T10:00:00.000Z"), hintLevel: 1 },
      { ...attempt("q1", true, "2026-12-26T10:00:00.000Z"), hintLevel: 1 },
      { ...attempt("q1", true, "2027-01-02T10:00:00.000Z"), hintLevel: 3 },
    ];
    expect(wrongReturnStates(hintedOnly).get("q1")?.active).toBe(true);
    states = wrongReturnStates([
      ...hintedOnly,
      attempt("q1", true, "2027-01-09T10:00:00.000Z"),
      attempt("q1", true, "2027-01-16T10:00:00.000Z"),
      attempt("q1", true, "2027-01-23T10:00:00.000Z"),
    ]);
    expect(states.get("q1")).toMatchObject({ active: false, dueAt: null });
  });

  it("calibration scales dueAt: confident-wrong sooner, strong later", () => {
    const sure = { confidence: "sure" as const };
    const guess = { confidence: "guess" as const };
    // First error always returns next day (1-day floor), whatever
    // the multiplier; from the 3-day stage it bites.
    const hyper = wrongReturnStates([
      { ...attempt("q1", false, "2026-12-01T10:00:00.000Z"), ...sure },
      { ...attempt("q1", false, "2026-12-02T10:00:00.000Z"), ...sure },
    ]).get("q1");
    // Stage base 3 x hypercorrection 0.75 = 2 days (plain = 3).
    expect(hyper).toMatchObject({
      dueAt: "2026-12-04T10:00:00.000Z",
      returnIntervalMultiplier: 0.75,
      returnIntervalDays: 2,
    });
    const plain = wrongReturnStates([
      attempt("q1", false, "2026-12-01T10:00:00.000Z"),
      attempt("q1", false, "2026-12-02T10:00:00.000Z"),
    ]).get("q1");
    expect(plain?.dueAt).toBe("2026-12-05T10:00:00.000Z");
    expect((hyper?.dueAt ?? "") < (plain?.dueAt ?? "")).toBe(true);
    // Known-gap (guess + wrong) returns sooner still at stage 2:
    // base 7 x 0.6 = 4 days.
    const knownGap = wrongReturnStates([
      { ...attempt("q1", false, "2026-12-01T10:00:00.000Z"), ...guess },
      { ...attempt("q1", false, "2026-12-02T10:00:00.000Z"), ...guess },
      { ...attempt("q1", false, "2026-12-04T10:00:00.000Z"), ...guess },
    ]).get("q1");
    expect(knownGap).toMatchObject({
      dueAt: "2026-12-08T10:00:00.000Z",
      returnIntervalMultiplier: 0.6,
      returnIntervalDays: 4,
    });
    // Well-calibrated strong correct spaces the next return out:
    // stage base 3 x calibratedSure 1.4 = 4 days (plain = 3).
    const strong = wrongReturnStates([
      attempt("q1", false, "2026-12-01T10:00:00.000Z"),
      { ...attempt("q1", true, "2026-12-02T10:00:00.000Z"), ...sure },
    ]).get("q1");
    expect(strong).toMatchObject({
      dueAt: "2026-12-06T10:00:00.000Z",
      returnIntervalMultiplier: 1.4,
      returnIntervalDays: 4,
    });
    // Per-area multiplier (service callback) applies to no-tap
    // attempts: strong area 1.5 x base 3 = 5 days.
    const areaStrong = wrongReturnStates(
      [
        attempt("q1", false, "2026-12-01T10:00:00.000Z"),
        attempt("q1", true, "2026-12-02T10:00:00.000Z"),
      ],
      { returnIntervalMultiplierForAttempt: () => 1.5 },
    ).get("q1");
    expect(areaStrong).toMatchObject({
      dueAt: "2026-12-07T10:00:00.000Z",
      returnIntervalMultiplier: 1.5,
      returnIntervalDays: 5,
    });
    // Retiring clears the scheduling evidence.
    const retired = wrongReturnStates([
      attempt("q1", false, "2026-12-01T10:00:00.000Z"),
      attempt("q1", true, "2026-12-02T10:00:00.000Z"),
      attempt("q1", true, "2026-12-05T10:00:00.000Z"),
      attempt("q1", true, "2026-12-12T10:00:00.000Z"),
    ]).get("q1");
    expect(retired).toMatchObject({
      active: false,
      dueAt: null,
      returnIntervalMultiplier: null,
      returnIntervalDays: null,
    });
  });

  it("caps due returns per session, most overdue first, ignores ungraded/deleted", () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt(`q${i}`, false, `2026-12-${String(10 + i).padStart(2, "0")}T10:00:00.000Z`),
    );
    attempts.push({
      questionId: "essay",
      isCorrect: null,
      score: null,
      answeredAt: "2026-12-01T10:00:00.000Z",
    });
    attempts.push({
      ...attempt("gone", false, "2026-12-01T10:00:00.000Z"),
      deletedAt: "2026-12-02T10:00:00.000Z",
    });
    const due = dueWrongReturns(wrongReturnStates(attempts), "2026-12-22T10:00:00.000Z", 6);
    expect(due).toHaveLength(6);
    expect(due[0]?.questionId).toBe("q0");
    expect(dueWrongReturns(wrongReturnStates(attempts), "2026-12-10T10:00:00.000Z")).toHaveLength(
      0,
    );
  });
});

describe("R1.4 automatic error notebook", () => {
  const topics = [
    { id: "mod1", subjectId: "mat", parentTopicId: null, name: "Funções" },
    { id: "sub1", subjectId: "mat", parentTopicId: "mod1", name: "Afim" },
    { id: "mod2", subjectId: "fis", parentTopicId: null, name: "Mecânica" },
  ];
  it("groups active wrongs by subject/module/topic and empties when mastered", () => {
    const questions = [
      { id: "q1", subjectId: "mat", topicId: "sub1" },
      { id: "q2", subjectId: "mat", topicId: "sub1" },
      { id: "q3", subjectId: "fis", topicId: "mod2" },
      { id: "q4", subjectId: "mat", topicId: null },
    ];
    const states = wrongReturnStates([
      attempt("q1", false, "2026-12-20T10:00:00.000Z"),
      attempt("q2", false, "2026-12-21T10:00:00.000Z"),
      attempt("q3", false, "2026-12-21T10:00:00.000Z"),
      attempt("q3", true, "2026-12-22T10:00:00.000Z"),
      attempt("q3", true, "2026-12-25T10:00:00.000Z"),
      attempt("q3", true, "2027-01-01T10:00:00.000Z"),
      attempt("q4", false, "2026-12-21T10:00:00.000Z"),
    ]);
    const groups = errorNotebookGroups({
      questions,
      topics,
      states,
      nowIso: "2026-12-22T12:00:00.000Z",
    });
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ subjectId: "mat", moduleTopicId: "mod1", topicId: "sub1" });
    expect(groups[0]?.entries.map((e) => e.questionId)).toEqual(["q1", "q2"]);
    expect(groups[0]?.dueCount).toBe(2);
    expect(groups.some((g) => g.subjectId === "fis")).toBe(false);
  });
});

describe("R1.5 mastery + placement", () => {
  it("applies explainable thresholds and overrides, never gating", () => {
    expect(
      moduleMastery({
        topicId: "m",
        lessonsTotal: 7,
        lessonsCompleted: 0,
        lessonsOpened: 0,
        gradedAttempts: 0,
        correctAttempts: 0,
        distinctQuestionsAttempted: 0,
      }).state,
    ).toBe("not_started");
    expect(
      moduleMastery({
        topicId: "m",
        lessonsTotal: 7,
        lessonsCompleted: 2,
        lessonsOpened: 2,
        gradedAttempts: 0,
        correctAttempts: 0,
        distinctQuestionsAttempted: 0,
      }).state,
    ).toBe("learning");
    expect(
      moduleMastery({
        topicId: "m",
        lessonsTotal: 7,
        lessonsCompleted: 6,
        lessonsOpened: 6,
        gradedAttempts: 5,
        correctAttempts: 4,
        distinctQuestionsAttempted: 5,
      }).state,
    ).toBe("mastered");
    expect(
      moduleMastery({
        topicId: "m",
        lessonsTotal: 7,
        lessonsCompleted: 0,
        lessonsOpened: 0,
        gradedAttempts: 10,
        correctAttempts: 9,
        distinctQuestionsAttempted: 8,
      }).state,
    ).toBe("mastered");
    const overridden = moduleMastery({
      topicId: "m",
      lessonsTotal: 7,
      lessonsCompleted: 0,
      lessonsOpened: 0,
      gradedAttempts: 0,
      correctAttempts: 0,
      distinctQuestionsAttempted: 0,
      override: "mastered",
    });
    expect(overridden).toMatchObject({ state: "mastered", overridden: true, score: 100 });
    expect(
      suggestedModuleIndex([overridden, { ...overridden, topicId: "n", state: "learning" }]),
    ).toBe(1);
    // Slice 4 successive relearning: consolidated concepts master
    // a module even without lessons.
    expect(
      moduleMastery({
        topicId: "m",
        lessonsTotal: 7,
        lessonsCompleted: 0,
        lessonsOpened: 0,
        gradedAttempts: 8,
        correctAttempts: 6,
        distinctQuestionsAttempted: 5,
        consolidatedFraction: 0.75,
      }).state,
    ).toBe("mastered");
  });

  it("draws 10-15 objective bank questions spread across modules", () => {
    const pool = ["m1", "m2", "m3"].flatMap((moduleTopicId) =>
      Array.from({ length: 10 }, (_, i) => ({
        id: `${moduleTopicId}-q${i}`,
        subjectId: "mat",
        topicId: moduleTopicId,
        moduleTopicId,
        difficulty: (["easy", "medium", "hard"] as const)[i % 3]!,
        type: i === 0 ? "essay" : "multiple_choice",
      })),
    );
    const drawn = drawPlacement(pool, {
      subjectId: "mat",
      moduleTopicIds: ["m1", "m2", "m3"],
      seed: "s1",
    });
    expect(drawn).toHaveLength(12);
    expect(drawn.every((q) => q.type !== "essay")).toBe(true);
    for (const moduleId of ["m1", "m2", "m3"]) {
      expect(drawn.filter((q) => q.moduleTopicId === moduleId)).toHaveLength(4);
    }
    expect(
      drawPlacement(pool, { subjectId: "mat", moduleTopicIds: ["m1", "m2", "m3"], seed: "s1" }).map(
        (q) => q.id,
      ),
    ).toEqual(drawn.map((q) => q.id));
  });

  it("suggests a start module, marks proven prefix, override re-marks", () => {
    const result = placementResult({
      subjectId: "mat",
      moduleTopicIds: ["m1", "m2", "m3"],
      answers: [
        { moduleTopicId: "m1", isCorrect: true },
        { moduleTopicId: "m1", isCorrect: true },
        { moduleTopicId: "m2", isCorrect: true },
        { moduleTopicId: "m2", isCorrect: false },
        { moduleTopicId: "m2", isCorrect: true },
        { moduleTopicId: "m2", isCorrect: true },
        { moduleTopicId: "m3", isCorrect: false },
        { moduleTopicId: "m3", isCorrect: false },
      ],
      takenAt: "2026-12-22T10:00:00.000Z",
    });
    expect(result.suggestedStartIndex).toBe(2);
    expect(result.masteredTopicIds).toEqual(["m1", "m2"]);
    expect(overridesForStart(["m1", "m2", "m3"], 1)).toEqual({ m1: "mastered" });
    expect(overridesForStart(["m1", "m2", "m3"], 0)).toEqual({});
  });
});

const goal: StudyGoal = {
  targetName: "Medicina",
  examName: "ENEM",
  cutoffScore: 700,
  maxScore: 1000,
  examDateKey: "2027-11-07",
  updatedAt: "2026-12-22T10:00:00.000Z",
};

describe("R1.6 goal + cutoff estimate", () => {
  it("parses only valid goals", () => {
    expect(parseStudyGoal(goal)).toEqual(goal);
    expect(parseStudyGoal({ ...goal, cutoffScore: 1200 })).toBeNull();
    expect(parseStudyGoal({ ...goal, examDateKey: "07/11/2027" })).toBeNull();
    expect(parseStudyGoal(null)).toBeNull();
  });

  it("estimates a range with confidence, gap and countdown from simulados", () => {
    const estimate = estimateScore({
      goal,
      exams: [
        {
          score: 0.6,
          totalQuestions: 40,
          finishedAt: "2026-12-20T10:00:00.000Z",
          status: "finished",
        },
        {
          score: 0.65,
          totalQuestions: 40,
          finishedAt: "2026-12-10T10:00:00.000Z",
          status: "finished",
        },
        {
          score: 0.9,
          totalQuestions: 5,
          finishedAt: "2026-12-21T10:00:00.000Z",
          status: "finished",
        },
      ],
      attempts: Array.from({ length: 30 }, (_, i) =>
        attempt(`q${i}`, i < 21, "2026-12-21T10:00:00.000Z"),
      ),
      nowIso: "2026-12-22T10:00:00.000Z",
      todayKey: "2026-12-22",
    });
    expect(estimate.estimate).toBeGreaterThan(600);
    expect(estimate.estimate).toBeLessThan(680);
    expect(estimate.low).toBeLessThan(estimate.estimate ?? 0);
    expect(estimate.high).toBeGreaterThan(estimate.estimate ?? 0);
    expect(estimate.gap).toBe(700 - (estimate.estimate ?? 0));
    expect(estimate.daysRemaining).toBe(dateKeyDiff("2026-12-22", "2027-11-07"));
    expect(estimate.examCount).toBe(2);
  });

  it("is honest with no evidence and updates when a simulado lands", () => {
    const none = estimateScore({
      goal,
      exams: [],
      attempts: [],
      nowIso: "2026-12-22T10:00:00.000Z",
      todayKey: "2026-12-22",
    });
    expect(none).toMatchObject({ estimate: null, confidence: "none", gap: null });
    const after = estimateScore({
      goal,
      exams: [
        {
          score: 0.8,
          totalQuestions: 40,
          finishedAt: "2026-12-22T09:00:00.000Z",
          status: "finished",
        },
      ],
      attempts: [],
      nowIso: "2026-12-22T10:00:00.000Z",
      todayKey: "2026-12-22",
    });
    expect(after.estimate).toBe(800);
    expect(after.gap).toBe(-100);
    expect(after.difficultyAdjusted).toBe(false);
    // Slice 4: same raw score on a harder banca set estimates higher.
    const harder = estimateScore({
      goal,
      exams: [
        {
          score: 0.8,
          totalQuestions: 40,
          finishedAt: "2026-12-22T09:00:00.000Z",
          status: "finished",
          meanQuestionRating: 1850,
        },
      ],
      attempts: [],
      nowIso: "2026-12-22T10:00:00.000Z",
      todayKey: "2026-12-22",
    });
    expect(harder.estimate).toBeGreaterThan(800);
    expect(harder.difficultyAdjusted).toBe(true);
  });
});

describe("R1.7 reverse schedule", () => {
  const modules = ["mat", "fis"].flatMap((subjectId) =>
    Array.from({ length: 6 }, (_, i) => ({
      subjectId,
      subjectName: subjectId,
      topicId: `${subjectId}-m${i}`,
      moduleName: `Module ${i}`,
      mastered: i === 0,
    })),
  );

  it("distributes unmastered modules over weekdays before the exam, interleaved", () => {
    const plan = reverseSchedule({ modules, todayKey: "2026-12-22", examDateKey: "2027-02-22" });
    expect(plan.modulesTotal).toBe(10);
    expect(plan.assignments).toHaveLength(10);
    expect(
      plan.assignments.every((a) => a.dateKey > "2026-12-22" && a.dateKey < "2027-02-22"),
    ).toBe(true);
    expect(plan.assignments[0]?.subjectId).not.toBe(plan.assignments[1]?.subjectId);
    // Slice 4 incidence: high-priority module studies earlier
    // inside its subject queue.
    const prioritized = reverseSchedule({
      modules: modules.map((module) =>
        module.topicId === "mat-m5" ? { ...module, priority: 0.9 } : module,
      ),
      todayKey: "2026-12-22",
      examDateKey: "2027-02-22",
    });
    const matOrder = prioritized.assignments
      .filter((a) => a.subjectId === "mat")
      .map((a) => a.topicId);
    expect(matOrder[0]).toBe("mat-m5");
    expect(plan.warning).toBe("none");
    expect(plan.reserveDays).toBe(3);
    // Weekdays only.
    for (const assignment of plan.assignments) {
      const day = new Date(`${assignment.dateKey}T12:00:00Z`).getUTCDay();
      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(5);
    }
  });

  it("warns on unrealistic and past dates instead of silently planning", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      subjectId: "mat",
      subjectName: "Mat",
      topicId: `m${i}`,
      moduleName: `M${i}`,
      mastered: false,
    }));
    expect(
      reverseSchedule({ modules: many, todayKey: "2026-12-22", examDateKey: "2027-01-22" }).warning,
    ).toBe("unrealistic");
    expect(
      reverseSchedule({ modules, todayKey: "2026-12-22", examDateKey: "2026-12-22" }).warning,
    ).toBe("past");
  });

  it("counts behind generated tasks for a no-guilt replan suggestion", () => {
    const behind = reverseBehindCount(
      [
        { id: "a", startsAt: "2026-12-20T22:00:00.000Z", status: "pending" },
        { id: "b", startsAt: "2026-12-20T22:00:00.000Z", status: "done" },
        { id: "c", startsAt: "2026-12-20T22:00:00.000Z", status: "pending" },
        { id: "d", startsAt: "2026-12-25T22:00:00.000Z", status: "pending" },
      ],
      new Set(["a", "b", "d"]),
      "2026-12-22",
      (iso) => iso.slice(0, 10),
    );
    expect(behind).toBe(1);
  });
});

describe("R1.1 Estudar agora composition", () => {
  it("sequences flashcards, lesson, practice, wrong returns within ~25-40 min", () => {
    const blocks = composeGuidedBlocks({
      dueFlashcardIds: Array.from({ length: 20 }, (_, i) => `c${i}`),
      lesson: { id: "l1", subjectId: "mat", topicId: "m1", durationSeconds: 15 * 60 },
      practiceQuestionIds: Array.from({ length: 10 }, (_, i) => `p${i}`),
      wrongQuestionIds: ["w1", "w2", "w3", "w4"],
    });
    expect(blocks.map((b) => b.kind)).toEqual(["flashcards", "lesson", "practice", "wrong"]);
    const total = blocks.reduce((sum, b) => sum + b.estimatedMinutes, 0);
    expect(total).toBeGreaterThanOrEqual(25);
    expect(total).toBeLessThanOrEqual(42);
    expect(blocks[3]?.questionIds.length).toBeLessThanOrEqual(3);
  });

  it("omits empty blocks and returns nothing for an empty profile", () => {
    expect(
      composeGuidedBlocks({
        dueFlashcardIds: [],
        lesson: null,
        practiceQuestionIds: [],
        wrongQuestionIds: [],
      }),
    ).toEqual([]);
    const onlyLesson = composeGuidedBlocks({
      dueFlashcardIds: [],
      lesson: { id: "l1", subjectId: "mat", topicId: "m1", durationSeconds: null },
      practiceQuestionIds: [],
      wrongQuestionIds: [],
    });
    expect(onlyLesson.map((b) => b.kind)).toEqual(["lesson"]);
  });

  it("advances/skips blocks and completes the session", () => {
    const session: GuidedSession = {
      version: 1,
      id: "g1",
      dateKey: "2026-12-22",
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      blocks: composeGuidedBlocks({
        dueFlashcardIds: ["c1"],
        lesson: { id: "l1", subjectId: "mat", topicId: "m1", durationSeconds: 600 },
        practiceQuestionIds: ["p1"],
        wrongQuestionIds: [],
      }),
      currentBlock: 0,
      completedAt: null,
      recordedSessionId: null,
    };
    const skipped = advanceGuided(session, "skipped", "2026-12-22T10:05:00.000Z");
    expect(skipped.blocks[0]?.status).toBe("skipped");
    expect(skipped.currentBlock).toBe(1);
    const done1 = advanceGuided(skipped, "done", "2026-12-22T10:20:00.000Z");
    const done2 = advanceGuided(done1, "done", "2026-12-22T10:35:00.000Z");
    expect(done2.completedAt).toBe("2026-12-22T10:35:00.000Z");
    expect(guidedEstimatedMinutes(session)).toBeGreaterThan(0);
  });

  it("self-heals stale guided sessions after deletions / day change", () => {
    const session: GuidedSession = {
      version: 1,
      id: "g1",
      dateKey: "2026-12-22",
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      blocks: composeGuidedBlocks({
        dueFlashcardIds: ["c1", "c2"],
        lesson: { id: "l1", subjectId: "mat", topicId: "m1", durationSeconds: 600 },
        practiceQuestionIds: ["p1", "p2"],
        wrongQuestionIds: ["w1"],
      }),
      currentBlock: 2,
      completedAt: null,
      recordedSessionId: null,
    };
    const healed = healGuidedSession(
      session,
      {
        flashcardIds: new Set(["c1"]),
        lessonIds: new Set<string>(),
        questionIds: new Set(["p2", "w1"]),
      },
      "2026-12-22",
    );
    expect(healed?.blocks.map((b) => b.kind)).toEqual(["flashcards", "practice", "wrong"]);
    expect(healed?.blocks[1]?.questionIds).toEqual(["p2"]);
    expect(
      healGuidedSession(
        session,
        { flashcardIds: new Set(), lessonIds: new Set(), questionIds: new Set() },
        "2026-12-23",
      ),
    ).toBeNull();
    expect(parseGuidedSession(JSON.stringify(session))?.id).toBe("g1");
    expect(parseGuidedSession("{broken")).toBeNull();
  });
});

describe("R1.2 resume state", () => {
  const live = {
    lessonIds: new Set(["l1"]),
    subjectIds: new Set(["mat"]),
    questionIds: new Set(["q1", "q2"]),
    flashcardIds: new Set(["c1", "c2"]),
    guidedSessionId: "g1",
  };

  it("keeps exact positions and heals deleted targets", () => {
    expect(
      healResumeState(
        {
          kind: "lesson",
          subjectId: "mat",
          topicId: "m1",
          lessonId: "l1",
          title: "Aula",
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
        live,
      )?.kind,
    ).toBe("lesson");
    expect(
      healResumeState(
        {
          kind: "lesson",
          subjectId: "mat",
          topicId: "m1",
          lessonId: "gone",
          title: "Aula",
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
        live,
      ),
    ).toBeNull();
    const practice = healResumeState(
      {
        kind: "practice",
        mode: "fixation",
        selection: { subjectId: "mat" },
        questionIds: ["q1", "gone", "q2"],
        index: 2,
        drafts: { q2: { mcIndex: 1 } },
        attemptIds: { q1: "a1" },
        examId: null,
        startedAt: "2026-12-22T10:00:00.000Z",
        timeLimitSeconds: null,
        partial: false,
        targetCount: 10,
        dateKey: null,
        updatedAt: "2026-12-22T10:05:00.000Z",
      },
      live,
    );
    expect(practice).toMatchObject({ kind: "practice", questionIds: ["q1", "q2"], index: 1 });
    expect(
      healResumeState(
        {
          kind: "flashcards",
          queueIds: ["c1", "c2"],
          index: 2,
          revealed: false,
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
        live,
      ),
    ).toBeNull();
    expect(
      healResumeState(
        { kind: "guided", sessionId: "other", updatedAt: "2026-12-22T10:00:00.000Z" },
        live,
      ),
    ).toBeNull();
    expect(parseResumeState("{broken")).toBeNull();
    // Corrupt-but-valid JSON must degrade to null, never crash heal*.
    expect(
      parseResumeState(JSON.stringify({ kind: "practice", questionIds: "q1", index: -1 })),
    ).toBeNull();
    expect(
      parseResumeState(
        JSON.stringify({
          kind: "practice",
          mode: "simulado",
          selection: {},
          questionIds: ["q1"],
          index: 0,
          drafts: {},
          attemptIds: {},
          examId: null,
          startedAt: "not-a-date",
          timeLimitSeconds: 60,
          partial: false,
          targetCount: 1,
          dateKey: null,
          updatedAt: "2026-12-22T10:00:00.000Z",
        }),
      ),
    ).toBeNull();
    expect(parseResumeState(JSON.stringify({ kind: "flashcards", queueIds: [1] }))).toBeNull();
    expect(
      parseGuidedSession(
        JSON.stringify({
          version: 1,
          id: "g",
          dateKey: "2026-12-22",
          currentBlock: 0,
          blocks: [{}],
        }),
      ),
    ).toBeNull();
  });
});
