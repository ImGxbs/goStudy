import { describe, expect, it } from "vitest";

import { getTheme } from "@study-platform/theme";

import {
  ARRIVAL_SIGNAL_IDLE,
  arrivalSignalConsume,
  arrivalSignalInitial,
  arrivalSignalOnLoadingChange,
  arrivalSignalOnSkeletonVisible,
  resolveContentArrival,
  type ContentArrivalStep,
} from "./content-arrival-logic";

function arrival(
  themeId: string,
  step: ContentArrivalStep,
  options?: { skeletonVisible?: boolean; reducedMotion?: boolean; lowEnd?: boolean },
) {
  const theme = getTheme(themeId);
  return resolveContentArrival(theme.motion, theme.id, {
    skeletonVisible: options?.skeletonVisible ?? true,
    reducedMotion: options?.reducedMotion ?? false,
    lowEnd: options?.lowEnd ?? false,
    step,
  });
}

describe("content arrival decision (Pilot C4)", () => {
  it("never animates when no skeleton was visible (warm cache)", () => {
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      for (const step of [0, 1] as const) {
        const resolved = arrival(themeId, step, { skeletonVisible: false });
        expect(resolved.animate).toBe(false);
        expect(resolved.delayMs).toBe(0);
        expect(resolved.totalMs).toBe(0);
      }
    }
  });

  it("goStudy: hero 180, cards delayed 60 closing at 240, decelerate", () => {
    const hero = arrival("initial-dark", 0);
    const cards = arrival("initial-dark", 1);
    expect(hero).toMatchObject({ animate: true, delayMs: 0, durationMs: 180, totalMs: 180 });
    expect(cards).toMatchObject({ animate: true, delayMs: 60, durationMs: 180, totalMs: 240 });
    expect(hero.curve).toEqual([0.05, 0.7, 0.1, 1]);
    expect(cards.curve).toEqual([0.05, 0.7, 0.1, 1]);
    expect(hero.spring).toBeNull();
  });

  it("One UI: same two steps on the One UI curve", () => {
    for (const themeId of ["one-ui-dark", "one-ui-light"]) {
      expect(arrival(themeId, 0)).toMatchObject({ delayMs: 0, durationMs: 180, totalMs: 180 });
      expect(arrival(themeId, 1)).toMatchObject({ delayMs: 60, durationMs: 180, totalMs: 240 });
      expect(arrival(themeId, 0).curve).toEqual([0.22, 0.25, 0, 1]);
    }
  });

  it("Liquid Glass: hero 200, cards delayed 60 closing at 260, sheet curve", () => {
    expect(arrival("liquid-glass", 0)).toMatchObject({
      delayMs: 0,
      durationMs: 200,
      totalMs: 200,
    });
    expect(arrival("liquid-glass", 1)).toMatchObject({
      delayMs: 60,
      durationMs: 200,
      totalMs: 260,
    });
    expect(arrival("liquid-glass", 0).curve).toEqual([0.32, 0.72, 0, 1]);
  });

  it("Material: fade-through on the effectsDefault spring, cards delayed 60", () => {
    for (const themeId of ["material-dark", "material-light"]) {
      const hero = arrival(themeId, 0);
      const cards = arrival(themeId, 1);
      expect(hero.spring).toEqual({ damping: 80, stiffness: 1600, mass: 1 });
      expect(cards.spring).toEqual({ damping: 80, stiffness: 1600, mass: 1 });
      expect(hero.durationMs).toBeNull();
      expect(hero.delayMs).toBe(0);
      expect(cards.delayMs).toBe(60);
    }
  });

  it("Minimalist: hero 150, cards delayed 40 closing at 190, standard curve", () => {
    for (const themeId of ["minimalist-dark", "minimalist-light"]) {
      expect(arrival(themeId, 0)).toMatchObject({ delayMs: 0, durationMs: 150, totalMs: 150 });
      expect(arrival(themeId, 1)).toMatchObject({ delayMs: 40, durationMs: 150, totalMs: 190 });
      expect(arrival(themeId, 0).curve).toEqual([0.2, 0, 0, 1]);
    }
  });

  it("low-end: one 120ms fade together, no two steps, every theme", () => {
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      for (const step of [0, 1] as const) {
        expect(arrival(themeId, step, { lowEnd: true })).toMatchObject({
          animate: true,
          delayMs: 0,
          durationMs: 120,
          totalMs: 120,
          spring: null,
        });
      }
    }
  });

  it("reduced motion: one 80ms fade together; reduced beats low-end", () => {
    for (const step of [0, 1] as const) {
      expect(arrival("material-dark", step, { reducedMotion: true })).toMatchObject({
        animate: true,
        delayMs: 0,
        durationMs: 80,
        totalMs: 80,
        spring: null,
      });
      expect(arrival("liquid-glass", step, { reducedMotion: true, lowEnd: true }).durationMs).toBe(
        80,
      );
    }
  });
});

describe("arrival signal state machine", () => {
  it("immediate skeleton: loading -> loaded arms arrival once", () => {
    const loading = arrivalSignalInitial(true, true);
    expect(loading).toEqual({ phase: "loading", skeletonVisible: true });
    const arrived = arrivalSignalOnLoadingChange(loading, false, true);
    expect(arrived.phase).toBe("arrived");
    // Consumed: a later remount without a skeleton stays settled.
    expect(arrivalSignalConsume(arrived)).toEqual(ARRIVAL_SIGNAL_IDLE);
    expect(arrivalSignalOnLoadingChange(ARRIVAL_SIGNAL_IDLE, false, true)).toEqual(
      ARRIVAL_SIGNAL_IDLE,
    );
  });

  it("warm cache: never loading, never armed", () => {
    const idle = arrivalSignalInitial(false, true);
    expect(idle).toEqual(ARRIVAL_SIGNAL_IDLE);
    expect(arrivalSignalOnLoadingChange(idle, false, true)).toEqual(ARRIVAL_SIGNAL_IDLE);
  });

  it("delayed skeleton: a load beating the delay never arms", () => {
    const loading = arrivalSignalInitial(true, false);
    expect(loading.skeletonVisible).toBe(false);
    expect(arrivalSignalOnLoadingChange(loading, false, false)).toEqual(ARRIVAL_SIGNAL_IDLE);
  });

  it("delayed skeleton: visible past the delay arms on arrival", () => {
    const loading = arrivalSignalInitial(true, false);
    const visible = arrivalSignalOnSkeletonVisible(loading);
    expect(visible).toEqual({ phase: "loading", skeletonVisible: true });
    expect(arrivalSignalOnLoadingChange(visible, false, false).phase).toBe("arrived");
  });

  it("a second skeleton cycle re-arms; visibility does not leak across cycles", () => {
    const arrived = arrivalSignalOnLoadingChange(arrivalSignalInitial(true, true), false, true);
    const consumed = arrivalSignalConsume(arrived);
    // Next cycle is a delayed skeleton that loads fast: no arm,
    // even though the previous cycle's skeleton was visible.
    const loading = arrivalSignalOnLoadingChange(consumed, true, false);
    expect(loading).toEqual({ phase: "loading", skeletonVisible: false });
    expect(arrivalSignalOnLoadingChange(loading, false, false)).toEqual(ARRIVAL_SIGNAL_IDLE);
  });

  it("skeleton-visible outside loading is ignored", () => {
    expect(arrivalSignalOnSkeletonVisible(ARRIVAL_SIGNAL_IDLE)).toEqual(ARRIVAL_SIGNAL_IDLE);
  });
});
