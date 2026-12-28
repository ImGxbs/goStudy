import { describe, expect, it } from "vitest";

import {
  ACHIEVEMENT_COMMON_IDS,
  ACHIEVEMENT_MAJOR_IDS,
  CELEBRATION_SCALE,
  FIRST_WIN_CELEBRATION_LEVEL,
  WELCOME_SEAL_MS,
  achievementCelebrationLevel,
  achievementGesture,
  claimCelebrationOnce,
  resolveCelebration,
  resultCelebration,
  type CelebrationLevel,
} from "./celebration-logic";
import { achievements } from "./services/performance-logic";

describe("proportional celebration scale", () => {
  it("keeps N0/N1 as they were: shake 200, feedback 300 repeatable", () => {
    expect(CELEBRATION_SCALE.correction.durationMs).toBe(200);
    expect(CELEBRATION_SCALE.correction.signal).toBe("wrong");
    expect(CELEBRATION_SCALE.correct.durationMs).toBe(300);
    expect(CELEBRATION_SCALE.correct.maxScaleDeviation).toBe(0.03);
  });

  it("welcome is entrance 240 + seal selection 180, below day-close", () => {
    expect(CELEBRATION_SCALE.welcome.durationMs).toBe(240);
    expect(WELCOME_SEAL_MS).toBe(180);
    expect(CELEBRATION_SCALE.welcome.durationMs).toBeLessThan(
      CELEBRATION_SCALE["day-close"].durationMs,
    );
  });

  it("day-close is 450 at feedback deviation, not the ceiling", () => {
    const dayClose = CELEBRATION_SCALE["day-close"];
    expect(dayClose.durationMs).toBe(450);
    expect(dayClose.maxScaleDeviation).toBe(0.03);
    expect(dayClose.signal).toBe("day-close");
  });

  it("common achievement is feedback+medal; marco maior is the 520 ceiling", () => {
    expect(CELEBRATION_SCALE["achievement-common"].durationMs).toBe(300);
    expect(CELEBRATION_SCALE["achievement-common"].sealDelayMs).toBe(60);
    expect(CELEBRATION_SCALE["achievement-major"].durationMs).toBe(520);
    expect(CELEBRATION_SCALE["achievement-major"].maxScaleDeviation).toBe(0.08);
    expect(CELEBRATION_SCALE["achievement-major"].sealDelayMs).toBe(60);
    expect(CELEBRATION_SCALE["exam-complete"].durationMs).toBe(520);
  });

  it("first-win closes the day (450), under the celebration ceiling", () => {
    expect(FIRST_WIN_CELEBRATION_LEVEL).toBe("day-close");
  });

  it("reduced motion: fade <=80ms, no deviation, static seal at every level", () => {
    for (const level of Object.keys(CELEBRATION_SCALE) as CelebrationLevel[]) {
      const resolved = resolveCelebration(level, { reducedMotion: true });
      expect(resolved.durationMs, level).toBeLessThanOrEqual(80);
      expect(resolved.maxScaleDeviation, level).toBe(0);
      expect(resolved.staticSeal, level).toBe(true);
      expect(resolved.sealDelayMs, level).toBe(0);
    }
  });

  it("low-end is not reduced: gesture stays, half deviation, 200-240ms cap", () => {
    for (const level of Object.keys(CELEBRATION_SCALE) as CelebrationLevel[]) {
      const full = resolveCelebration(level, { reducedMotion: false });
      const lowEnd = resolveCelebration(level, { reducedMotion: false, lowEnd: true });
      expect(lowEnd.staticSeal, level).toBe(false);
      expect(lowEnd.durationMs, level).toBeLessThanOrEqual(240);
      expect(lowEnd.durationMs, level).toBeGreaterThanOrEqual(180);
      expect(lowEnd.maxScaleDeviation, level).toBeCloseTo(full.maxScaleDeviation / 2);
    }
    // The ceiling levels shorten to a 240ms settle, never vanish.
    expect(
      resolveCelebration("achievement-major", { reducedMotion: false, lowEnd: true }).durationMs,
    ).toBe(240);
    expect(resolveCelebration("day-close", { reducedMotion: false, lowEnd: true }).durationMs).toBe(
      240,
    );
  });
});

describe("achievement criterion (effort, never 'rare')", () => {
  it("classifies every existing achievement exactly once", () => {
    const states = achievements(
      {
        attempts: [],
        exams: [],
        lessons: [],
        sessions: [],
        modules: [],
        dailyCompletedKeys: [],
        reviews: [],
      },
      { current: 0, longest: 0, activeToday: false, freezesUsed: 0 },
      { level: 1, xp: 0, xpInLevel: 0, xpForNextLevel: 100, progress: 0 },
    );
    expect(states).toHaveLength(21);
    for (const state of states) {
      const inCommon = ACHIEVEMENT_COMMON_IDS.has(state.id);
      const inMajor = ACHIEVEMENT_MAJOR_IDS.has(state.id);
      expect(inCommon !== inMajor, state.id).toBe(true);
    }
    expect(ACHIEVEMENT_COMMON_IDS.size).toBe(9);
    expect(ACHIEVEMENT_MAJOR_IDS.size).toBe(12);
  });

  it("common list and marco maior list match the spec criterion", () => {
    for (const id of [
      "first-question",
      "questions-100",
      "correct-50",
      "first-exam",
      "streak-3",
      "streak-7",
      "lessons-10",
      "module-completed",
      "level-5",
    ]) {
      expect(achievementCelebrationLevel(id), id).toBe("common");
    }
    for (const id of [
      "questions-500",
      "questions-1000",
      "correct-250",
      "accuracy-80",
      "exams-5",
      "exam-80",
      "streak-30",
      "lessons-50",
      "reviews-100",
      "daily-7",
      "study-10h",
      "level-10",
    ]) {
      expect(achievementCelebrationLevel(id), id).toBe("major");
    }
  });

  it("unknown ids default to common (the smaller, safe gesture)", () => {
    expect(achievementCelebrationLevel("some-future-achievement")).toBe("common");
    expect(achievementGesture(["some-future-achievement"])?.signal).toBe("correct");
  });

  it("one gesture at the highest level when several unlock together", () => {
    expect(achievementGesture([])).toBeNull();
    expect(achievementGesture(["first-question"])).toEqual({
      level: "common",
      signal: "correct",
      durationMs: 300,
      medalDelayMs: 60,
    });
    expect(achievementGesture(["first-question", "streak-30", "lessons-10"])).toEqual({
      level: "major",
      signal: "celebration",
      durationMs: 520,
      medalDelayMs: 60,
    });
  });
});

describe("result screen: one gesture per moment", () => {
  it("complete past exam celebrates completion at 520, grade or not", () => {
    expect(
      resultCelebration({ pastExam: "complete", milestone: false, dailyFirstClose: false }),
    ).toEqual({ signal: "celebration", durationMs: 520, reason: "exam-complete" });
    // High grade changes the text, never doubles the gesture.
    expect(
      resultCelebration({ pastExam: "complete", milestone: true, dailyFirstClose: false }),
    ).toEqual({ signal: "celebration", durationMs: 520, reason: "exam-complete" });
  });

  it("partial past exam gets no complete gesture and no ceiling", () => {
    expect(
      resultCelebration({ pastExam: "partial", milestone: false, dailyFirstClose: false }),
    ).toBeNull();
    expect(
      resultCelebration({ pastExam: "partial", milestone: true, dailyFirstClose: false }),
    ).toBeNull();
  });

  it("milestone keeps its celebration when no exam completion owns it", () => {
    expect(resultCelebration({ pastExam: null, milestone: true, dailyFirstClose: true })).toEqual({
      signal: "celebration",
      durationMs: 520,
      reason: "milestone",
    });
  });

  it("daily questions closed first time today is the 450 day-close", () => {
    expect(resultCelebration({ pastExam: null, milestone: false, dailyFirstClose: true })).toEqual({
      signal: "day-close",
      durationMs: 450,
      reason: "daily-close",
    });
    // Repeat close the same day: no second gesture (answers got N1).
    expect(
      resultCelebration({ pastExam: null, milestone: false, dailyFirstClose: false }),
    ).toBeNull();
  });
});

describe("claimCelebrationOnce", () => {
  it("first surface to claim wins; later mounts stay static", () => {
    const registry = new Set<string>();
    expect(claimCelebrationOnce(registry, "daily-goal:2026-12-27")).toBe(true);
    expect(claimCelebrationOnce(registry, "daily-goal:2026-12-27")).toBe(false);
    expect(claimCelebrationOnce(registry, "daily-goal:2026-12-28")).toBe(true);
  });
});
