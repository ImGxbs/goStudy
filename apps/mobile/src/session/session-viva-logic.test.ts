import { describe, expect, it } from "vitest";

import { getTheme } from "@study-platform/theme";

import {
  ANSWER_CHOREOGRAPHY,
  FEEDBACK_EARCONS,
  islandTintOpacity,
  isMilestoneSession,
  masteryName,
  nextStepSubject,
  pressGlowEnabled,
  pressScaleFor,
  questionSwapBlockDelayMs,
  questionSwapDirection,
  resolveAnswerFeedbackMotion,
  resolveQuestionSwapMotion,
  shouldPlayFeedbackSound,
  skeletonShouldShow,
  skillDeltas,
  wrongQuestionIds,
  type QuestionSwapDirection,
} from "./session-viva-logic";

const swap = (
  themeId: string,
  options: {
    direction?: QuestionSwapDirection;
    reducedMotion?: boolean;
    lowEnd?: boolean;
    heavy?: boolean;
  } = {},
) =>
  resolveQuestionSwapMotion(themeId, getTheme(themeId).motion, {
    direction: options.direction ?? 1,
    reducedMotion: options.reducedMotion ?? false,
    lowEnd: options.lowEnd,
    heavy: options.heavy,
  });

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

  it("Pilot P4 calm feedback: one settle, no shake/bounce/glow constants", () => {
    // Banner fade ends inside the feedback gesture.
    expect(
      ANSWER_CHOREOGRAPHY.bannerDelayMs + ANSWER_CHOREOGRAPHY.bannerFadeMs,
    ).toBeLessThanOrEqual(300);
    expect(ANSWER_CHOREOGRAPHY.feedbackSettleMs).toBe(180);
    expect(ANSWER_CHOREOGRAPHY.feedbackSettleFrom).toBe(0.995);
    expect(ANSWER_CHOREOGRAPHY.confidenceFadeMs).toBeLessThanOrEqual(200);
    expect(ANSWER_CHOREOGRAPHY.resolutionRevealMs).toBeLessThanOrEqual(450);
    expect(ANSWER_CHOREOGRAPHY.achievementMedalDelayMs).toBe(60);
    // The shake/reveal-pulse vocabulary is retired, not hidden.
    expect(ANSWER_CHOREOGRAPHY).not.toHaveProperty("errorShakeOffsets");
    expect(ANSWER_CHOREOGRAPHY).not.toHaveProperty("revealPulseMs");
    expect(resolveAnswerFeedbackMotion({ reducedMotion: false })).toEqual({
      mode: "settle",
      durationMs: 180,
      settleFrom: 0.995,
    });
    expect(resolveAnswerFeedbackMotion({ reducedMotion: false, lowEnd: true })).toEqual({
      mode: "settle",
      durationMs: 140,
      settleFrom: 0.995,
    });
    // Reduced motion: pure crossfade, row static, seal speaks.
    expect(resolveAnswerFeedbackMotion({ reducedMotion: true, lowEnd: true })).toEqual({
      mode: "fade",
      durationMs: 80,
      settleFrom: 1,
    });
  });

  it("question swap direction is the sign of the index change, jumps included", () => {
    expect(questionSwapDirection(0, 1)).toBe(1);
    expect(questionSwapDirection(1, 0)).toBe(-1);
    // Navigator jump: sign of the difference, however far.
    expect(questionSwapDirection(2, 17)).toBe(1);
    expect(questionSwapDirection(17, 2)).toBe(-1);
    // Same question: no animation.
    expect(questionSwapDirection(3, 3)).toBe(0);
    expect(questionSwapDirection(Number.NaN, 1)).toBe(0);
  });

  it("Pilot P4 swap: ~180ms fade + minimal displacement, per-theme curve", () => {
    const gostudy = swap("initial-dark");
    expect(gostudy).toMatchObject({
      family: "gostudy",
      variant: "full",
      enterMs: 180,
      exitMs: 120,
      enterCurveName: "oneUi",
      exitCurveName: "accelerate",
      enterTranslateX: 8,
      exitTranslateX: -6,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 1,
      staggerMs: 0,
      showExitOverlay: true,
      safetyMs: 200,
      maxTotalMs: 180,
    });
    expect(gostudy.enterCurve).toEqual([0.22, 0.25, 0, 1]);
    expect(gostudy.exitCurve).toEqual([0.3, 0, 0.8, 0.15]);
    // One UI speaks with the goStudy voice.
    expect(swap("one-ui-dark")).toMatchObject({ family: "one-ui", enterMs: 180, staggerMs: 0 });
    expect(swap("one-ui-light")).toMatchObject({ family: "one-ui", enterTranslateX: 8 });

    const glass = swap("liquid-glass");
    expect(glass).toMatchObject({
      family: "liquid-glass",
      enterMs: 180,
      exitMs: 120,
      enterCurveName: "sheet",
      enterTranslateX: 8,
      exitTranslateX: -6,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 0.995,
      staggerMs: 0,
      safetyMs: 200,
      maxTotalMs: 180,
    });
    // The Apple sheet curve comes from the theme token, not a copy.
    expect(glass.enterCurve).toEqual([0.32, 0.72, 0, 1]);
    // Light variant resolves by family with the same motion tokens.
    expect(
      resolveQuestionSwapMotion("liquid-glass-light", getTheme("liquid-glass").motion, {
        direction: 1,
        reducedMotion: false,
      }),
    ).toMatchObject({ family: "liquid-glass", enterMs: 180, enterRotateDeg: 0 });

    const material = swap("material-dark");
    expect(material).toMatchObject({
      family: "material",
      enterMs: 180,
      exitMs: 120,
      enterCurveName: "decelerate",
      exitCurveName: "accelerate",
      enterTranslateX: 8,
      exitTranslateX: -6,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 0.995,
      staggerMs: 0,
      safetyMs: 200,
      maxTotalMs: 180,
    });
    // Emphasized-decelerate in, emphasized-accelerate out.
    expect(material.enterCurve).toEqual([0.05, 0.7, 0.1, 1]);
    expect(material.exitCurve).toEqual([0.3, 0, 0.8, 0.15]);
    expect(swap("material-light")).toMatchObject({ family: "material", enterRotateDeg: 0 });

    const minimalist = swap("minimalist-dark");
    expect(minimalist).toMatchObject({
      family: "minimalist",
      enterMs: 160,
      exitMs: 110,
      enterCurveName: "standard",
      exitCurveName: "standard",
      enterTranslateX: 6,
      exitTranslateX: -4,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 1,
      staggerMs: 0,
      safetyMs: 190,
      maxTotalMs: 160,
    });
    expect(minimalist.enterCurve).toEqual([0.2, 0, 0, 1]);
    expect(swap("minimalist-light")).toMatchObject({ family: "minimalist", enterMs: 160 });
  });

  it("Pilot P4 swap: going back mirrors the minimal travel; no theme rotates", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark", "minimalist-dark"]) {
      const forward = swap(themeId, { direction: 1 });
      const back = swap(themeId, { direction: -1 });
      expect(back.enterTranslateX + forward.enterTranslateX).toBe(0);
      expect(back.exitTranslateX + forward.exitTranslateX).toBe(0);
      expect(back.enterRotateDeg + forward.enterRotateDeg).toBe(0);
      expect(back.exitRotateDeg + forward.exitRotateDeg).toBe(0);
      expect(back.enterMs).toBe(forward.enterMs);
      expect(back.exitMs).toBe(forward.exitMs);
    }
    for (const direction of [1, -1] as const) {
      expect(swap("material-dark", { direction }).enterRotateDeg).toBe(0);
      expect(swap("material-dark", { direction }).exitRotateDeg).toBe(0);
      expect(swap("minimalist-dark", { direction }).enterRotateDeg).toBe(0);
      expect(swap("minimalist-dark", { direction }).exitRotateDeg).toBe(0);
    }
  });

  it("Pilot P4 swap: reduced motion is an 80ms crossfade, no overlay/travel", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark", "minimalist-dark"]) {
      // Priority: reduced beats heavy and low-end combined.
      const reduced = swap(themeId, { reducedMotion: true, heavy: true, lowEnd: true });
      expect(reduced).toMatchObject({
        variant: "reduced",
        enterMs: 80,
        exitMs: 0,
        enterTranslateX: 0,
        exitTranslateX: 0,
        enterRotateDeg: 0,
        exitRotateDeg: 0,
        enterScaleFrom: 1,
        staggerMs: 0,
        showExitOverlay: false,
        safetyMs: 0,
        maxTotalMs: 80,
      });
    }
  });

  it("Pilot P4 swap: heavy question fades 140ms on the theme curve, figure never duplicates", () => {
    const heavy = swap("liquid-glass", { heavy: true, lowEnd: true });
    expect(heavy).toMatchObject({
      variant: "heavy",
      enterMs: 140,
      exitMs: 0,
      enterCurveName: "sheet",
      enterTranslateX: 0,
      exitTranslateX: 0,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 1,
      staggerMs: 0,
      showExitOverlay: false,
      safetyMs: 0,
      maxTotalMs: 140,
    });
    expect(heavy.enterCurve).toEqual([0.32, 0.72, 0, 1]);
    expect(swap("material-dark", { heavy: true }).enterCurveName).toBe("decelerate");
  });

  it("Pilot P4 swap: low-end is shorter but directional, never a dry cut", () => {
    const lowEnd = swap("initial-dark", { lowEnd: true });
    expect(lowEnd).toMatchObject({
      variant: "low-end",
      enterMs: 160,
      exitMs: 100,
      enterCurveName: "oneUi",
      enterTranslateX: 6,
      exitTranslateX: -6,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      staggerMs: 0,
      showExitOverlay: true,
      safetyMs: 180,
      maxTotalMs: 160,
    });
    // Mirrored going back, theme scale kept, travel cap does not
    // grow Minimalist's smaller exit.
    expect(swap("initial-dark", { lowEnd: true, direction: -1 })).toMatchObject({
      enterTranslateX: -6,
      exitTranslateX: 6,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
    });
    expect(swap("liquid-glass", { lowEnd: true })).toMatchObject({
      enterScaleFrom: 0.995,
      enterRotateDeg: 0,
    });
    expect(swap("material-dark", { lowEnd: true })).toMatchObject({
      enterScaleFrom: 0.995,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
    });
    expect(swap("minimalist-dark", { lowEnd: true })).toMatchObject({
      enterTranslateX: 6,
      exitTranslateX: -4,
      enterRotateDeg: 0,
    });
  });

  it("swap block delay helper stays capped at 2 blocks (P4 stagger is 0)", () => {
    expect(questionSwapBlockDelayMs(0, 30)).toBe(0);
    expect(questionSwapBlockDelayMs(1, 30)).toBe(30);
    expect(questionSwapBlockDelayMs(2, 30)).toBe(30);
    expect(questionSwapBlockDelayMs(1, 0)).toBe(0);
    expect(questionSwapBlockDelayMs(Number.NaN, 30)).toBe(0);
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
