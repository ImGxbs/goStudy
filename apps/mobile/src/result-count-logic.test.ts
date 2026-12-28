import { describe, expect, it } from "vitest";

import {
  initialDarkTheme,
  liquidGlassTheme,
  materialDarkTheme,
  minimalistDarkTheme,
  oneUiDarkTheme,
} from "@study-platform/theme";

import {
  RESULT_COUNT_CELEBRATION_CAP_MS,
  RESULT_COUNT_LOW_END_MS,
  RESULT_COUNT_LOW_END_UPDATE_MS,
  RESULT_STAGGER_BASE_MS,
  countIntegerAt,
  countPercentPointsAt,
  createResultCountController,
  resolveResultCount,
  resolveResultStagger,
  resultCountVoice,
  shouldEmitCountUpdate,
} from "./result-count-logic";

const full = { reducedMotion: false };

describe("result count voice per theme (Pilot E1)", () => {
  it("maps theme ids to voices, defaulting to go-study", () => {
    expect(resultCountVoice("one-ui-dark")).toBe("go-study");
    expect(resultCountVoice("initial-dark")).toBe("go-study");
    expect(resultCountVoice("liquid-glass-light")).toBe("liquid-glass");
    expect(resultCountVoice("material-dark")).toBe("material");
    expect(resultCountVoice("minimalist-light")).toBe("minimalist");
  });

  it("goStudy/One UI counts 700ms on the One UI curve token", () => {
    for (const theme of [initialDarkTheme, oneUiDarkTheme]) {
      const resolved = resolveResultCount(theme.motion, theme.id, full);
      expect(resolved.animate, theme.id).toBe(true);
      expect(resolved.durationMs, theme.id).toBe(700);
      expect(resolved.curve, theme.id).toBe(theme.motion.curve.oneUi);
    }
  });

  it("Liquid Glass counts 700ms on the Apple sheet curve, no new glass", () => {
    const resolved = resolveResultCount(liquidGlassTheme.motion, liquidGlassTheme.id, full);
    expect(resolved.durationMs).toBe(700);
    expect(resolved.curve).toBe(liquidGlassTheme.motion.curve.sheet);
    expect(resolved.curve).toEqual([0.32, 0.72, 0, 1]);
  });

  it("Material counts 800ms emphasized-decelerate, Minimalist 500ms standard", () => {
    const material = resolveResultCount(materialDarkTheme.motion, materialDarkTheme.id, full);
    expect(material.durationMs).toBe(800);
    expect(material.curve).toBe(materialDarkTheme.motion.curve.decelerate);
    const minimalist = resolveResultCount(minimalistDarkTheme.motion, minimalistDarkTheme.id, full);
    expect(minimalist.durationMs).toBe(500);
    expect(minimalist.curve).toBe(minimalistDarkTheme.motion.curve.standard);
  });

  it("a celebration shortens the count to the 500ms cap, never removes it", () => {
    for (const theme of [oneUiDarkTheme, liquidGlassTheme, materialDarkTheme]) {
      const resolved = resolveResultCount(theme.motion, theme.id, {
        ...full,
        celebration: true,
      });
      expect(resolved.animate, theme.id).toBe(true);
      expect(resolved.durationMs, theme.id).toBe(RESULT_COUNT_CELEBRATION_CAP_MS);
    }
    // Minimalist already sits at the cap; celebration changes nothing.
    const minimalist = resolveResultCount(minimalistDarkTheme.motion, minimalistDarkTheme.id, {
      ...full,
      celebration: true,
    });
    expect(minimalist.durationMs).toBe(500);
  });

  it("reopened result (animate false) is born settled in every theme", () => {
    for (const theme of [
      oneUiDarkTheme,
      liquidGlassTheme,
      materialDarkTheme,
      minimalistDarkTheme,
    ]) {
      const resolved = resolveResultCount(theme.motion, theme.id, { ...full, animate: false });
      expect(resolved.animate, theme.id).toBe(false);
      expect(resolved.durationMs, theme.id).toBe(0);
    }
  });
});

describe("reduced motion vs low-end are separate paths", () => {
  it("reduced: no count, final value direct, fade <= 80ms", () => {
    for (const theme of [
      oneUiDarkTheme,
      liquidGlassTheme,
      materialDarkTheme,
      minimalistDarkTheme,
    ]) {
      const resolved = resolveResultCount(theme.motion, theme.id, { reducedMotion: true });
      expect(resolved.animate, theme.id).toBe(false);
      expect(resolved.durationMs, theme.id).toBe(0);
      expect(resolved.fadeMs, theme.id).toBeGreaterThan(0);
      expect(resolved.fadeMs, theme.id).toBeLessThanOrEqual(80);
    }
  });

  it("low-end: count stays at 450ms with 50ms text throttle, any theme", () => {
    for (const theme of [
      oneUiDarkTheme,
      liquidGlassTheme,
      materialDarkTheme,
      minimalistDarkTheme,
    ]) {
      const resolved = resolveResultCount(theme.motion, theme.id, {
        ...full,
        lowEnd: true,
        celebration: true,
      });
      expect(resolved.animate, theme.id).toBe(true);
      expect(resolved.durationMs, theme.id).toBe(RESULT_COUNT_LOW_END_MS);
      expect(resolved.updateIntervalMs, theme.id).toBe(RESULT_COUNT_LOW_END_UPDATE_MS);
    }
  });

  it("reduced + low-end together: reduced wins (accessibility need)", () => {
    const resolved = resolveResultCount(materialDarkTheme.motion, materialDarkTheme.id, {
      reducedMotion: true,
      lowEnd: true,
    });
    expect(resolved.animate).toBe(false);
    expect(resolved.fadeMs).toBeLessThanOrEqual(80);
  });
});

describe("count values are real and end exactly", () => {
  it("integer count floors on the way, never exceeds, lands exact", () => {
    expect(countIntegerAt(0, 32)).toBe(0);
    expect(countIntegerAt(0.5, 32)).toBe(16);
    expect(countIntegerAt(0.999, 32)).toBe(31);
    expect(countIntegerAt(1, 32)).toBe(32);
    expect(countIntegerAt(1.5, 32)).toBe(32);
    expect(countIntegerAt(-0.2, 32)).toBe(0);
    let previous = 0;
    for (let step = 0; step <= 100; step += 1) {
      const value = countIntegerAt(step / 100, 180);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeLessThanOrEqual(180);
      previous = value;
    }
    expect(previous).toBe(180);
  });

  it("zero and malformed targets display zero, never NaN", () => {
    expect(countIntegerAt(0.5, 0)).toBe(0);
    expect(countIntegerAt(1, 0)).toBe(0);
    expect(countIntegerAt(0.5, Number.NaN)).toBe(0);
    expect(countIntegerAt(1, -5)).toBe(0);
  });

  it("percent counts together in whole points, exact at the end", () => {
    expect(countPercentPointsAt(0, 0.833)).toBe(0);
    expect(countPercentPointsAt(0.5, 0.833)).toBe(41);
    expect(countPercentPointsAt(0.999, 0.833)).toBe(83);
    expect(countPercentPointsAt(1, 0.833)).toBeCloseTo(83.3);
    expect(countPercentPointsAt(0.5, 1)).toBe(50);
    expect(countPercentPointsAt(1, 1)).toBe(100);
    expect(countPercentPointsAt(0.5, Number.NaN)).toBe(0);
    for (let step = 0; step <= 100; step += 1) {
      expect(countPercentPointsAt(step / 100, 0.833)).toBeLessThanOrEqual(83.3);
    }
  });

  it("throttle emits on interval and always emits the final frame", () => {
    expect(
      shouldEmitCountUpdate({ lastEmitMs: 100, nowMs: 149, intervalMs: 50, progress: 0.5 }),
    ).toBe(false);
    expect(
      shouldEmitCountUpdate({ lastEmitMs: 100, nowMs: 150, intervalMs: 50, progress: 0.5 }),
    ).toBe(true);
    expect(
      shouldEmitCountUpdate({ lastEmitMs: 100, nowMs: 101, intervalMs: 50, progress: 1 }),
    ).toBe(true);
  });
});

describe("delta stagger", () => {
  it("house stagger: 60ms behind the score, 30ms steps, capped", () => {
    const motion = oneUiDarkTheme.motion;
    const delays = [0, 1, 2, 5, 6, 20].map(
      (index) => resolveResultStagger(motion, oneUiDarkTheme.id, { ...full, index }).delayMs,
    );
    expect(delays).toEqual([
      RESULT_STAGGER_BASE_MS,
      RESULT_STAGGER_BASE_MS + 30,
      RESULT_STAGGER_BASE_MS + 60,
      RESULT_STAGGER_BASE_MS + 150,
      RESULT_STAGGER_BASE_MS + 180,
      RESULT_STAGGER_BASE_MS + 180,
    ]);
    const first = resolveResultStagger(motion, oneUiDarkTheme.id, { ...full, index: 0 });
    expect(first.settled).toBe(false);
    expect(first.durationMs).toBe(motion.intent.entrance.durationMs);
    expect(first.riseDp).toBe(motion.entrance.translateY);
    expect(first.fadeFraction).toBe(1);
    // Whole choreography stays under the ~1.1s pilot ceiling.
    expect(RESULT_STAGGER_BASE_MS + 180 + first.durationMs).toBeLessThanOrEqual(1100);
  });

  it("Liquid Glass fade finishes before the slide; Material rides decelerate", () => {
    const glass = resolveResultStagger(liquidGlassTheme.motion, liquidGlassTheme.id, {
      ...full,
      index: 0,
    });
    expect(glass.fadeFraction).toBeLessThan(1);
    expect(glass.curve).toBe(liquidGlassTheme.motion.curve.sheet);
    const material = resolveResultStagger(materialDarkTheme.motion, materialDarkTheme.id, {
      ...full,
      index: 0,
    });
    expect(material.curve).toBe(materialDarkTheme.motion.curve.decelerate);
    expect(material.riseDp).toBe(materialDarkTheme.motion.entrance.translateY);
  });

  it("Minimalist: fade only, stagger cap 4", () => {
    const motion = minimalistDarkTheme.motion;
    const row = (index: number) =>
      resolveResultStagger(motion, minimalistDarkTheme.id, { ...full, index });
    expect(row(0).riseDp).toBe(0);
    expect(row(4).delayMs).toBe(RESULT_STAGGER_BASE_MS + 120);
    expect(row(9).delayMs).toBe(RESULT_STAGGER_BASE_MS + 120);
  });

  it("reduced: zero delay/rise, fade <= 80ms; low-end: rows settled", () => {
    const motion = materialDarkTheme.motion;
    const reduced = resolveResultStagger(motion, materialDarkTheme.id, {
      index: 3,
      reducedMotion: true,
    });
    expect(reduced.settled).toBe(false);
    expect(reduced.delayMs).toBe(0);
    expect(reduced.riseDp).toBe(0);
    expect(reduced.durationMs).toBeLessThanOrEqual(80);
    const lowEnd = resolveResultStagger(motion, materialDarkTheme.id, {
      ...full,
      index: 3,
      lowEnd: true,
    });
    expect(lowEnd.settled).toBe(true);
    expect(lowEnd.delayMs).toBe(0);
    expect(lowEnd.durationMs).toBe(0);
  });

  it("reopened result rows render settled", () => {
    const row = resolveResultStagger(oneUiDarkTheme.motion, oneUiDarkTheme.id, {
      ...full,
      index: 0,
      animate: false,
    });
    expect(row.settled).toBe(true);
  });
});

describe("settle controller", () => {
  it("settle notifies once, is idempotent, late subscribers see settled", () => {
    const controller = createResultCountController();
    let calls = 0;
    const unsubscribe = controller.subscribe(() => {
      calls += 1;
    });
    expect(controller.isSettled()).toBe(false);
    controller.settle();
    controller.settle();
    expect(calls).toBe(1);
    expect(controller.isSettled()).toBe(true);
    unsubscribe();
    controller.settle();
    expect(calls).toBe(1);
  });

  it("unsubscribed listeners are not called (unmount-safe)", () => {
    const controller = createResultCountController();
    let calls = 0;
    const unsubscribe = controller.subscribe(() => {
      calls += 1;
    });
    unsubscribe();
    controller.settle();
    expect(calls).toBe(0);
  });
});
