import { describe, expect, it } from "vitest";

import {
  ANSWER_CHOREOGRAPHY,
  FEEDBACK_EARCONS,
  errorShakeMs,
  islandJellyScaleX,
  islandTintOpacity,
  isMilestoneSession,
  masteryName,
  nextStepSubject,
  pressGlowEnabled,
  pressScaleFor,
  questionStaggerDelayMs,
  questionStaggerIndex,
  shouldPlayFeedbackSound,
  skeletonShouldShow,
  skillDeltas,
  wrongQuestionIds,
} from "./session-viva-logic";

describe("sessão viva logic", () => {
  it("press token: cards 0.97, pills 0.94, reduced motion collapses", () => {
    expect(pressScaleFor("card", false)).toBe(0.97);
    expect(pressScaleFor("pill", false)).toBe(0.94);
    expect(pressScaleFor("hero", false)).toBe(0.985);
    expect(pressScaleFor("pill", true)).toBe(1);
    expect(pressGlowEnabled({ reducedMotion: false, lowEnd: false })).toBe(true);
    expect(pressGlowEnabled({ reducedMotion: true, lowEnd: false })).toBe(false);
    expect(pressGlowEnabled({ reducedMotion: false, lowEnd: true })).toBe(false);
  });

  it("correct is one <=300ms gesture; error shakes 200ms on the option", () => {
    // Pilot A: banner fade ends inside the feedback gesture.
    expect(
      ANSWER_CHOREOGRAPHY.bannerDelayMs + ANSWER_CHOREOGRAPHY.bannerFadeMs,
    ).toBeLessThanOrEqual(300);
    expect(errorShakeMs()).toBe(200);
    expect(ANSWER_CHOREOGRAPHY.errorShakeOffsets).toEqual([4, -4, 2, -1, 0]);
    expect(ANSWER_CHOREOGRAPHY.revealPulseMs).toBe(240);
    expect(ANSWER_CHOREOGRAPHY.achievementMedalDelayMs).toBe(60);
    // Damped shake: offsets decay, never grow.
    const offsets = ANSWER_CHOREOGRAPHY.errorShakeOffsets.map(Math.abs);
    for (let i = 1; i < offsets.length; i += 1) {
      expect(offsets[i]!).toBeLessThanOrEqual(offsets[i - 1]!);
    }
    expect(offsets[offsets.length - 1]).toBe(0);
  });

  it("question swap stagger caps at 4 items and respects reduced motion", () => {
    expect(questionStaggerIndex(0)).toBe(0);
    expect(questionStaggerIndex(3)).toBe(3);
    expect(questionStaggerIndex(9)).toBe(3);
    expect(questionStaggerDelayMs(2, false)).toBe(80);
    expect(questionStaggerDelayMs(2, true)).toBe(0);
  });

  it("island jelly stretches mid-flight and settles on a tab", () => {
    expect(islandJellyScaleX(1, false)).toBe(1);
    expect(islandJellyScaleX(1.5, false)).toBeCloseTo(1.18);
    expect(islandJellyScaleX(1.5, true)).toBe(1);
    expect(islandJellyScaleX(Number.NaN, false)).toBe(1);
  });

  it("adaptive tint stays translucent and never opaque-ifies", () => {
    expect(islandTintOpacity({ glassTheme: true, nowBar: false, lowEnd: false })).toBe(0.08);
    expect(islandTintOpacity({ glassTheme: true, nowBar: true, lowEnd: false })).toBe(0.14);
    expect(islandTintOpacity({ glassTheme: false, nowBar: false, lowEnd: false })).toBe(0.04);
    expect(islandTintOpacity({ glassTheme: true, nowBar: true, lowEnd: true })).toBe(0);
    for (const glassTheme of [true, false]) {
      for (const nowBar of [true, false]) {
        expect(islandTintOpacity({ glassTheme, nowBar, lowEnd: false })).toBeLessThan(0.2);
      }
    }
  });

  it("mastery names reuse the ladder evidence bar", () => {
    expect(
      masteryName({ scoredAttempts: 0, correctAttempts: 0, distinctCorrectQuestions: 0 }),
    ).toBe("starting");
    expect(
      masteryName({ scoredAttempts: 4, correctAttempts: 3, distinctCorrectQuestions: 3 }),
    ).toBe("firming");
    expect(
      masteryName({ scoredAttempts: 10, correctAttempts: 9, distinctCorrectQuestions: 6 }),
    ).toBe("mastered");
    // Many attempts, low accuracy: still Começando, never inflated.
    expect(
      masteryName({ scoredAttempts: 20, correctAttempts: 8, distinctCorrectQuestions: 8 }),
    ).toBe("starting");
  });

  it("skill delta adds only this session to the pre-session evidence", () => {
    const before = new Map([
      ["mat", { scoredAttempts: 6, correctAttempts: 5, distinctCorrectQuestions: 4 }],
      ["por", { scoredAttempts: 0, correctAttempts: 0, distinctCorrectQuestions: 0 }],
    ]);
    const deltas = skillDeltas(before, [
      { subjectId: "mat", questionId: "q1", isCorrect: true, score: 1 },
      { subjectId: "mat", questionId: "q2", isCorrect: true, score: 1 },
      { subjectId: "mat", questionId: "q3", isCorrect: true, score: 1 },
      { subjectId: "por", questionId: "q4", isCorrect: false, score: 0 },
      { subjectId: "por", questionId: "q5", isCorrect: null, score: null },
    ]);
    const mat = deltas.find((delta) => delta.subjectId === "mat")!;
    expect(mat).toMatchObject({ correct: 3, total: 3, before: "firming", after: "mastered" });
    expect(mat.leveledUp).toBe(true);
    const por = deltas.find((delta) => delta.subjectId === "por")!;
    expect(por).toMatchObject({ correct: 0, total: 2, before: "starting", after: "starting" });
    expect(por.leveledUp).toBe(false);
    expect(nextStepSubject(deltas)).toBe("por");
    expect(
      wrongQuestionIds([
        { subjectId: "por", questionId: "q4", isCorrect: false, score: 0 },
        { subjectId: "mat", questionId: "q1", isCorrect: true, score: 1 },
      ]),
    ).toEqual(["q4"]);
  });

  it("celebration only at milestones", () => {
    expect(isMilestoneSession({ correct: 4, total: 5, streak: null })).toBe(false);
    expect(isMilestoneSession({ correct: 5, total: 5, streak: null })).toBe(true);
    expect(isMilestoneSession({ correct: 3, total: 3, streak: null })).toBe(false);
    expect(isMilestoneSession({ correct: 36, total: 40, streak: null })).toBe(true);
    expect(isMilestoneSession({ correct: 20, total: 40, streak: 7 })).toBe(true);
    expect(isMilestoneSession({ correct: 20, total: 40, streak: 8 })).toBe(false);
  });

  it("skeleton only after ~250ms", () => {
    expect(skeletonShouldShow(0)).toBe(false);
    expect(skeletonShouldShow(249)).toBe(false);
    expect(skeletonShouldShow(250)).toBe(true);
  });

  it("feedback sound: off by default logic, respects silent mode", () => {
    expect(Object.keys(FEEDBACK_EARCONS)).toEqual(["select", "correct", "wrong", "milestone"]);
    expect(shouldPlayFeedbackSound({ enabled: false, silentMode: false })).toBe(false);
    expect(shouldPlayFeedbackSound({ enabled: true, silentMode: true })).toBe(false);
    expect(shouldPlayFeedbackSound({ enabled: true, silentMode: null })).toBe(false);
    expect(shouldPlayFeedbackSound({ enabled: true, silentMode: false })).toBe(true);
    // Wrong earcon is softer than correct (celebrate > punish).
    expect(FEEDBACK_EARCONS.wrong.gain).toBeLessThan(FEEDBACK_EARCONS.correct.gain);
  });
});
