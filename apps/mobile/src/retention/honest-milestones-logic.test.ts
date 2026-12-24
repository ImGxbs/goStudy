import { describe, expect, it } from "vitest";

import {
  nearMilestoneCandidates,
  nearMilestoneForModule,
  peakEndClosing,
  pickNearMilestone,
  type NearMilestoneInput,
} from "./honest-milestones-logic";
import { moduleMastery } from "../refinement/refinement-logic";

function moduleInput(overrides: Partial<NearMilestoneInput> = {}): NearMilestoneInput {
  return {
    topicId: "funcoes",
    subjectId: "mat",
    moduleName: "Funções",
    subjectName: "Matemática",
    lessonsTotal: 10,
    lessonsCompleted: 0,
    lessonsOpened: 0,
    gradedAttempts: 0,
    correctAttempts: 0,
    distinctQuestionsAttempted: 0,
    ...overrides,
  };
}

/** Applying the promised actions (lessons done + correct on new
 *  questions) must really flip moduleMastery to mastered. */
function promiseHolds(input: NearMilestoneInput): boolean {
  const milestone = nearMilestoneForModule(input);
  if (!milestone) return false;
  const after = moduleMastery({
    topicId: input.topicId,
    lessonsTotal: input.lessonsTotal,
    lessonsCompleted: input.lessonsCompleted + milestone.lessonsNeeded,
    lessonsOpened: input.lessonsOpened,
    gradedAttempts: input.gradedAttempts + milestone.correctNeeded,
    correctAttempts: input.correctAttempts + milestone.correctNeeded,
    distinctQuestionsAttempted: input.distinctQuestionsAttempted + milestone.correctNeeded,
    override: input.override ?? null,
    consolidatedFraction: input.consolidatedFraction ?? null,
  });
  return after.state === "mastered";
}

describe("slice 4 honest near milestones", () => {
  it("shows the exact remaining correct answers near mastery", () => {
    // 8/10 lessons, 4 graded all correct: 1 more correct reaches
    // >=5 graded at 100% on the lessons+practice path.
    const milestone = nearMilestoneForModule(
      moduleInput({
        lessonsCompleted: 8,
        gradedAttempts: 4,
        correctAttempts: 4,
        distinctQuestionsAttempted: 4,
      }),
    );
    expect(milestone).toMatchObject({
      moduleName: "Funções",
      lessonsNeeded: 0,
      correctNeeded: 1,
      remaining: 1,
    });
  });

  it("counts accuracy repair honestly, not just the attempt floor", () => {
    // Lessons done, 5 graded with 3 correct (60%): need n with
    // (3+n)/(5+n) >= 0.8 -> n >= 5. That is the whole near window.
    const input = moduleInput({
      lessonsCompleted: 9,
      gradedAttempts: 5,
      correctAttempts: 3,
      distinctQuestionsAttempted: 5,
    });
    const milestone = nearMilestoneForModule(input);
    expect(milestone?.correctNeeded).toBe(5);
    expect(promiseHolds(input)).toBe(true);
  });

  it("combines lessons + correct answers on the cheapest true path", () => {
    const input = moduleInput({
      lessonsCompleted: 7,
      gradedAttempts: 4,
      correctAttempts: 4,
      distinctQuestionsAttempted: 4,
    });
    const milestone = nearMilestoneForModule(input);
    expect(milestone).toMatchObject({ lessonsNeeded: 1, correctNeeded: 1, remaining: 2 });
    expect(promiseHolds(input)).toBe(true);
  });

  it("practice-only path needs distinct questions, not repeats", () => {
    // No lessons: 9 graded / 8 distinct / 8 correct (89%). One more
    // correct on a NEW question: 10 graded, 9 distinct, 90%.
    const input = moduleInput({
      lessonsTotal: 0,
      gradedAttempts: 9,
      correctAttempts: 8,
      distinctQuestionsAttempted: 8,
    });
    const milestone = nearMilestoneForModule(input);
    expect(milestone).toMatchObject({ path: "practice", correctNeeded: 1 });
    expect(promiseHolds(input)).toBe(true);
  });

  it("consolidated path only when consolidation is already real", () => {
    const base = moduleInput({
      lessonsTotal: 0,
      gradedAttempts: 7,
      correctAttempts: 6,
      distinctQuestionsAttempted: 7,
    });
    // Without consolidation the practice path needs 3 more
    // (10 graded at >=85%): still near, but via practice.
    expect(nearMilestoneForModule(base)?.path).toBe("practice");
    const consolidated = { ...base, consolidatedFraction: 0.75 };
    expect(nearMilestoneForModule(consolidated)).toMatchObject({
      path: "consolidated",
      correctNeeded: 1,
    });
    expect(promiseHolds(consolidated)).toBe(true);
  });

  it("hides when far, not started, or already complete", () => {
    expect(nearMilestoneForModule(moduleInput())).toBeNull();
    expect(
      nearMilestoneForModule(moduleInput({ lessonsCompleted: 1, lessonsOpened: 1 })),
    ).toBeNull();
    expect(
      nearMilestoneForModule(
        moduleInput({
          lessonsCompleted: 2,
          gradedAttempts: 10,
          correctAttempts: 4,
          distinctQuestionsAttempted: 9,
        }),
      ),
    ).toBeNull();
    // Already mastered by evidence.
    expect(
      nearMilestoneForModule(
        moduleInput({
          lessonsCompleted: 10,
          gradedAttempts: 6,
          correctAttempts: 6,
          distinctQuestionsAttempted: 6,
        }),
      ),
    ).toBeNull();
    // Manual override mastered: complete, never a near line.
    expect(
      nearMilestoneForModule(
        moduleInput({
          lessonsCompleted: 8,
          gradedAttempts: 4,
          correctAttempts: 4,
          override: "mastered",
        }),
      ),
    ).toBeNull();
  });

  it("never inflates: score matches moduleMastery and credit is real", () => {
    const input = moduleInput({
      lessonsCompleted: 8,
      gradedAttempts: 4,
      correctAttempts: 3,
      distinctQuestionsAttempted: 4,
    });
    const milestone = nearMilestoneForModule(input);
    const mastery = moduleMastery({
      topicId: input.topicId,
      lessonsTotal: input.lessonsTotal,
      lessonsCompleted: input.lessonsCompleted,
      lessonsOpened: 0,
      gradedAttempts: input.gradedAttempts,
      correctAttempts: input.correctAttempts,
      distinctQuestionsAttempted: input.distinctQuestionsAttempted,
    });
    expect(milestone?.score).toBe(mastery.score);
    expect(milestone).toMatchObject({ lessonsCompleted: 8, correctAttempts: 3 });
    expect(promiseHolds(input)).toBe(true);
  });

  it("picks the closest module across subjects", () => {
    const far = moduleInput({
      topicId: "a",
      moduleName: "A",
      lessonsCompleted: 6,
      gradedAttempts: 5,
      correctAttempts: 5,
      distinctQuestionsAttempted: 5,
    });
    const near = moduleInput({
      topicId: "b",
      moduleName: "B",
      lessonsCompleted: 8,
      gradedAttempts: 4,
      correctAttempts: 4,
      distinctQuestionsAttempted: 4,
    });
    expect(pickNearMilestone([far, near])?.moduleName).toBe("B");
    expect(pickNearMilestone([moduleInput()])).toBeNull();
  });

  it("candidates aggregate like mastery: pretest/deleted excluded, subtopics roll up", () => {
    const candidates = nearMilestoneCandidates({
      subjects: [{ id: "mat", name: "Matemática" }],
      topics: [
        { id: "funcoes", subjectId: "mat", parentTopicId: null, name: "Funções", sortOrder: 0 },
        { id: "afim", subjectId: "mat", parentTopicId: "funcoes", name: "Afim", sortOrder: 0 },
      ],
      lessons: [
        { topicId: "funcoes", completedAt: "2026-12-20T00:00:00Z", lastOpenedAt: null },
        { topicId: "funcoes", completedAt: null, lastOpenedAt: "2026-12-20T00:00:00Z" },
      ],
      questions: [
        { id: "q1", topicId: "afim" },
        { id: "q2", topicId: "funcoes" },
        { id: "q3", topicId: "funcoes" },
      ],
      attempts: [
        { questionId: "q1", isCorrect: true },
        { questionId: "q2", isCorrect: false },
        { questionId: "q3", isCorrect: true, context: "pretest" },
        { questionId: "q3", isCorrect: true, deletedAt: "2026-12-21T00:00:00Z" },
        { questionId: "q3", isCorrect: null },
      ],
      overrides: { funcoes: "learning" },
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      topicId: "funcoes",
      lessonsTotal: 2,
      lessonsCompleted: 1,
      gradedAttempts: 2,
      correctAttempts: 1,
      distinctQuestionsAttempted: 2,
      override: "learning",
    });
  });
});

describe("slice 8 peak-end closing", () => {
  it("ends on the corrected trap with the real score", () => {
    const closing = peakEndClosing({
      correct: 4,
      total: 5,
      repairedCount: 1,
      correctedTrap: "sign_error",
      weakest: { label: "Funções", correct: 2, total: 3 },
    });
    expect(closing).toMatchObject({
      tone: "win",
      winKind: "trap",
      celebrate: false,
      correct: 4,
      total: 5,
      wrong: 1,
      nextKind: "weakestArea",
    });
  });

  it("celebrates only real milestones or level-ups", () => {
    expect(peakEndClosing({ correct: 5, total: 5, milestone: true })).toMatchObject({
      tone: "celebration",
      winKind: "milestone",
      celebrate: true,
      nextKind: "tomorrow",
    });
    expect(peakEndClosing({ correct: 8, total: 10, leveledUpLabel: "Matemática" })).toMatchObject({
      tone: "celebration",
      winKind: "levelUp",
      celebrate: true,
    });
    // A merely good score is a win, not a celebration.
    expect(peakEndClosing({ correct: 4, total: 5 })).toMatchObject({
      tone: "win",
      celebrate: false,
    });
  });

  it("poor result: honest headline, no fake praise, decided next step", () => {
    const closing = peakEndClosing({
      correct: 1,
      total: 5,
      strongest: { label: "Geometria", correct: 1, total: 1 },
      weakest: { label: "Funções", correct: 0, total: 4 },
    });
    expect(closing).toMatchObject({
      tone: "honest",
      winKind: "none",
      celebrate: false,
      nextKind: "weakestArea",
    });
    // Even a claimed milestone cannot celebrate a poor session.
    expect(peakEndClosing({ correct: 1, total: 10, milestone: true }).celebrate).toBe(false);
  });

  it("a factual repaired win may headline a poor session, without praise tone", () => {
    const closing = peakEndClosing({
      correct: 2,
      total: 5,
      repairedCount: 1,
      correctedTrap: "unit_mismatch",
    });
    expect(closing).toMatchObject({ tone: "honest", winKind: "trap", celebrate: false });
  });

  it("generic traps stay unnamed; corrected notebook questions headline", () => {
    expect(
      peakEndClosing({ correct: 3, total: 5, repairedCount: 1, correctedTrap: "generic" })
        .correctedTrap,
    ).toBeNull();
    expect(peakEndClosing({ correct: 3, total: 4, correctedCount: 3 })).toMatchObject({
      winKind: "corrected",
      tone: "win",
    });
  });

  it("strongest area needs a sizable real win; diagnostic never praises", () => {
    expect(
      peakEndClosing({
        correct: 6,
        total: 10,
        strongest: { label: "Funções", correct: 4, total: 5 },
      }).winKind,
    ).toBe("strongest");
    expect(
      peakEndClosing({
        correct: 9,
        total: 12,
        diagnostic: true,
        strongest: { label: "Funções", correct: 4, total: 5 },
      }),
    ).toMatchObject({ tone: "diagnostic", celebrate: false });
  });

  it("empty session claims nothing", () => {
    expect(peakEndClosing({ correct: 0, total: 0 })).toMatchObject({
      tone: "empty",
      winKind: "none",
      celebrate: false,
      nextKind: "continue",
    });
  });
});
