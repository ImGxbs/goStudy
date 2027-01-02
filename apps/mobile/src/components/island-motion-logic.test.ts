import { describe, expect, it } from "vitest";

import {
  clampIslandProgress,
  islandDropletSquashY,
  islandProgressA11yNow,
  islandRestHeight,
  islandReverseScale,
  islandThemeFamily,
  islandTransitionFraction,
  resolveIslandIndicator,
  resolveIslandMotion,
  scaleIslandMotion,
} from "./island-motion-logic";

describe("islandThemeFamily", () => {
  it("maps light/dark ids to one voice per theme", () => {
    expect(islandThemeFamily("initial-dark")).toBe("base");
    expect(islandThemeFamily("one-ui-dark")).toBe("base");
    expect(islandThemeFamily("one-ui-light")).toBe("base");
    expect(islandThemeFamily("liquid-glass")).toBe("liquid-glass");
    expect(islandThemeFamily("liquid-glass-light")).toBe("liquid-glass");
    expect(islandThemeFamily("material-dark")).toBe("material");
    expect(islandThemeFamily("material-light")).toBe("material");
    expect(islandThemeFamily("minimalist-dark")).toBe("minimalist");
    expect(islandThemeFamily("minimalist-light")).toBe("minimalist");
    expect(islandThemeFamily("unknown-theme")).toBe("base");
  });
});

describe("resolveIslandMotion per-theme table (Pilot A2 report)", () => {
  it("base (print/One UI): 340/280ms, oneUi curve, 30ms cascade", () => {
    const spec = resolveIslandMotion({
      themeId: "initial-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.enterMs).toBe(340);
    expect(spec.exitMs).toBe(280);
    expect(spec.curveName).toBe("oneUi");
    expect(spec.tabsOutMs).toBe(100);
    expect(spec.groupDelaysMs).toEqual([70, 100, 130, 160]);
    expect(spec.groupEnterMs).toBe(180);
    expect(spec.groupExitDelaysMs).toEqual([60, 40, 20, 0]);
    expect(spec.groupExitMs).toBe(110);
    expect(spec.tabsInDelayMs).toBe(95);
    expect(spec.tabsInDelayMs + spec.tabsInMs).toBe(spec.exitMs);
    expect(spec.tintMs).toBe(240);
    expect(spec.buttonScaleFrom).toBe(0.92);
    expect(spec.buttonSpring).toBe(true);
    expect(spec.cascade).toBe(true);
    expect(spec.heightSnap).toBe(false);
  });

  it("liquid glass: 360/300ms on the sheet curve", () => {
    const spec = resolveIslandMotion({
      themeId: "liquid-glass",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.enterMs).toBe(360);
    expect(spec.exitMs).toBe(300);
    expect(spec.curveName).toBe("sheet");
  });

  it("material: 350/300ms on the emphasized curve", () => {
    const spec = resolveIslandMotion({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.enterMs).toBe(350);
    expect(spec.exitMs).toBe(300);
    expect(spec.curveName).toBe("emphasized");
    expect(spec.tabsInDelayMs + spec.tabsInMs).toBe(300);
  });

  it("minimalist: 240/200ms standard, no button scale, 6dp shift", () => {
    const spec = resolveIslandMotion({
      themeId: "minimalist-light",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.enterMs).toBe(240);
    expect(spec.exitMs).toBe(200);
    expect(spec.curveName).toBe("standard");
    expect(spec.buttonScaleFrom).toBe(1);
    expect(spec.buttonSpring).toBe(false);
    expect(spec.groupShiftDp).toBe(6);
    // Cascade windows compress into the shorter total.
    expect(spec.groupDelaysMs[3] + spec.groupEnterMs).toBeLessThanOrEqual(spec.enterMs);
    expect(spec.tabsInDelayMs + spec.tabsInMs).toBe(spec.exitMs);
  });

  it("every family's cascade lands inside its enter/exit totals", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark", "minimalist-dark"]) {
      const spec = resolveIslandMotion({ themeId, reducedMotion: false, lowEnd: false });
      expect(spec.groupDelaysMs[3] + spec.groupEnterMs).toBeLessThanOrEqual(spec.enterMs);
      expect(spec.groupExitDelaysMs[0] + spec.groupExitMs).toBeLessThanOrEqual(spec.exitMs);
      expect(spec.exitMs).toBeLessThan(spec.enterMs);
    }
  });

  it("progress slides 450ms and pause morphs 160ms on capable devices", () => {
    const spec = resolveIslandMotion({
      themeId: "one-ui-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.progressMs).toBe(450);
    expect(spec.pauseMorphMs).toBe(160);
    expect(spec.pauseScaleFrom).toBe(0.82);
  });
});

describe("reduced motion vs low-end stay separate", () => {
  it("reduced motion: single 80ms crossfade, no displacement/scale/cascade", () => {
    const spec = resolveIslandMotion({
      themeId: "liquid-glass",
      reducedMotion: true,
      lowEnd: false,
    });
    expect(spec.enterMs).toBeLessThanOrEqual(80);
    expect(spec.exitMs).toBeLessThanOrEqual(80);
    expect(spec.groupShiftDp).toBe(0);
    expect(spec.exitShiftDp).toBe(0);
    expect(spec.buttonScaleFrom).toBe(1);
    expect(spec.pauseScaleFrom).toBe(1);
    expect(spec.groupDelaysMs).toEqual([0, 0, 0, 0]);
    expect(spec.heightSnap).toBe(true);
    expect(spec.progressMs).toBeLessThanOrEqual(80);
    expect(spec.pauseMorphMs).toBeLessThanOrEqual(80);
  });

  it("reduced motion wins when both constraints apply", () => {
    const spec = resolveIslandMotion({
      themeId: "material-dark",
      reducedMotion: true,
      lowEnd: true,
    });
    expect(spec.enterMs).toBe(80);
    expect(spec.heightSnap).toBe(true);
  });

  it("low-end: shorter/simplified but still animated (200/170, no cascade)", () => {
    const spec = resolveIslandMotion({
      themeId: "initial-dark",
      reducedMotion: false,
      lowEnd: true,
    });
    expect(spec.enterMs).toBe(200);
    expect(spec.exitMs).toBe(170);
    expect(spec.cascade).toBe(false);
    expect(spec.groupDelaysMs).toEqual([60, 60, 60, 60]);
    expect(spec.tabsOutMs).toBe(60);
    expect(spec.groupEnterMs).toBe(140);
    expect(spec.buttonSpring).toBe(false);
    expect(spec.buttonScaleFrom).toBe(1);
    expect(spec.heightSnap).toBe(false);
    expect(spec.progressMs).toBe(250);
    expect(spec.pauseMorphMs).toBe(100);
    // Not the reduced variant: travel remains, duration exceeds 80ms.
    expect(spec.groupShiftDp).toBeGreaterThan(0);
    expect(spec.enterMs).toBeGreaterThan(80);
  });
});

describe("progress fraction helpers", () => {
  it("clamps without rounding the visual fraction", () => {
    expect(clampIslandProgress(1 / 60)).toBeCloseTo(1 / 60);
    expect(clampIslandProgress(-0.5)).toBe(0);
    expect(clampIslandProgress(1.5)).toBe(1);
    expect(clampIslandProgress(Number.NaN)).toBe(0);
  });

  it("accessibility value announces the rounded target percent", () => {
    expect(islandProgressA11yNow(0.4)).toBe(40);
    expect(islandProgressA11yNow(0.5)).toBe(50);
    expect(islandProgressA11yNow(1 / 60)).toBe(2);
    expect(islandProgressA11yNow(2)).toBe(100);
  });
});

describe("islandRestHeight (large font: measured, not fixed floor)", () => {
  it("targets measured content when it exceeds the 72dp Now Bar floor", () => {
    expect(islandRestHeight(96, 72)).toBe(96);
    expect(islandRestHeight(72, 72)).toBe(72);
    expect(islandRestHeight(64, 72)).toBe(72);
  });

  it("falls back to the floor before measurement lands", () => {
    expect(islandRestHeight(null, 60)).toBe(60);
    expect(islandRestHeight(undefined, 68)).toBe(68);
    expect(islandRestHeight(Number.NaN, 56)).toBe(56);
  });
});

describe("interrupted transition reversal", () => {
  it("derives the current fraction from the animated height", () => {
    expect(islandTransitionFraction(60, 60, 72)).toBe(0);
    expect(islandTransitionFraction(66, 60, 72)).toBe(0.5);
    expect(islandTransitionFraction(72, 60, 72)).toBe(1);
    expect(islandTransitionFraction(80, 60, 72)).toBe(1);
    // Now Bar shorter than tabs (large-font tabs) still resolves.
    expect(islandTransitionFraction(76, 84, 72)).toBeCloseTo(2 / 3);
  });

  it("returns null when heights coincide (caller uses elapsed time)", () => {
    expect(islandTransitionFraction(72, 72, 72)).toBeNull();
    expect(islandTransitionFraction(Number.NaN, 60, 72)).toBeNull();
  });

  it("reverse scale is proportional with a visible-crossfade floor", () => {
    expect(islandReverseScale(280, 1)).toBe(1);
    expect(islandReverseScale(280, 0.5)).toBe(0.5);
    expect(islandReverseScale(280, 0)).toBeCloseTo(60 / 280);
    expect(islandReverseScale(280, 2)).toBe(1);
    expect(islandReverseScale(0, 0.5)).toBe(1);
  });

  it("scaling a spec shrinks windows/delays, keeps geometry", () => {
    const spec = resolveIslandMotion({
      themeId: "initial-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    const half = scaleIslandMotion(spec, 0.5);
    expect(half.exitMs).toBe(140);
    expect(half.tabsInDelayMs).toBe(48);
    expect(half.groupExitDelaysMs).toEqual([30, 20, 10, 0]);
    expect(half.groupShiftDp).toBe(spec.groupShiftDp);
    expect(half.buttonScaleFrom).toBe(spec.buttonScaleFrom);
    expect(scaleIslandMotion(spec, 1)).toBe(spec);
    // No phase collapses to a zero-length cut.
    const tiny = scaleIslandMotion(spec, 0.01);
    expect(tiny.exitMs).toBeGreaterThanOrEqual(40);
    expect(tiny.groupExitMs).toBeGreaterThanOrEqual(40);
  });
});

describe("resolveIslandIndicator (Pilot P2 droplet)", () => {
  it("liquid glass: most elastic droplet, deepest squash", () => {
    const spec = resolveIslandIndicator({
      themeId: "liquid-glass",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.mode).toBe("droplet");
    expect(spec.leadSpring).toEqual({ damping: 38, stiffness: 800, mass: 1 });
    expect(spec.tailSpring).toEqual({ damping: 34, stiffness: 460, mass: 1 });
    expect(spec.tailDelayMs).toBe(35);
    expect(spec.squashY).toBe(0.93);
  });

  it("base/One UI 9.0: contained droplet on the oneUi timing voice", () => {
    for (const themeId of ["initial-dark", "one-ui-dark", "one-ui-light"]) {
      const spec = resolveIslandIndicator({ themeId, reducedMotion: false, lowEnd: false });
      expect(spec.mode).toBe("droplet");
      expect(spec.leadSpring.stiffness).toBe(600);
      expect(spec.tailSpring.stiffness).toBe(400);
      expect(spec.tailDelayMs).toBe(35);
      expect(spec.squashY).toBe(0.95);
      expect(spec.timingCurveName).toBe("oneUi");
    }
  });

  it("material: spatialFast leads, spatialDefault trails, near-flat", () => {
    const spec = resolveIslandIndicator({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.mode).toBe("droplet");
    expect(spec.leadSpring).toEqual({ damping: 33.94, stiffness: 800, mass: 1 });
    expect(spec.tailSpring).toEqual({ damping: 31.19, stiffness: 380, mass: 1 });
    expect(spec.tailDelayMs).toBe(20);
    expect(spec.squashY).toBe(0.97);
  });

  it("minimalist stays flat: rigid 180ms timing, no stretch/squash", () => {
    const spec = resolveIslandIndicator({
      themeId: "minimalist-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(spec.mode).toBe("timing");
    expect(spec.timingMs).toBe(180);
    expect(spec.tailDelayMs).toBe(0);
    expect(spec.squashY).toBe(1);
  });

  it("every droplet voice: front stiffer than tail, settle under the 300ms ceiling", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark"]) {
      const spec = resolveIslandIndicator({ themeId, reducedMotion: false, lowEnd: false });
      expect(spec.leadSpring.stiffness).toBeGreaterThan(spec.tailSpring.stiffness);
      // No bounce: both springs are near/over zeta 0.55, never scale(0)-like.
      for (const spring of [spec.leadSpring, spec.tailSpring]) {
        const zeta = spring.damping / (2 * Math.sqrt(spring.stiffness * spring.mass));
        expect(zeta).toBeGreaterThan(0.55);
        expect(zeta).toBeLessThan(1);
      }
      expect(spec.tailDelayMs).toBeLessThanOrEqual(40);
      expect(spec.squashY).toBeGreaterThanOrEqual(0.9);
      expect(spec.squashY).toBeLessThan(1);
    }
    // Liquid Glass stretches/squashes most; Material is flattest.
    const glass = resolveIslandIndicator({
      themeId: "liquid-glass",
      reducedMotion: false,
      lowEnd: false,
    });
    const material = resolveIslandIndicator({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(glass.squashY).toBeLessThan(material.squashY);
  });

  it("reduced motion: crossfade only, 80ms house ceiling, no stretch", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark", "minimalist-dark"]) {
      const spec = resolveIslandIndicator({ themeId, reducedMotion: true, lowEnd: false });
      expect(spec.mode).toBe("crossfade");
      expect(spec.crossfadeMs).toBeLessThanOrEqual(80);
      expect(spec.tailDelayMs).toBe(0);
      expect(spec.squashY).toBe(1);
    }
    // Reduced wins over low-end.
    const both = resolveIslandIndicator({
      themeId: "liquid-glass",
      reducedMotion: true,
      lowEnd: true,
    });
    expect(both.mode).toBe("crossfade");
  });

  it("low-end: short rigid timing slide, simplified not erased", () => {
    const spec = resolveIslandIndicator({
      themeId: "liquid-glass",
      reducedMotion: false,
      lowEnd: true,
    });
    expect(spec.mode).toBe("timing");
    expect(spec.timingMs).toBe(220);
    expect(spec.timingMs).toBeLessThan(300);
    expect(spec.tailDelayMs).toBe(0);
    expect(spec.squashY).toBe(1);
  });
});

describe("islandDropletSquashY", () => {
  it("flat at rest width, squashes with stretch, bulges on compression", () => {
    expect(islandDropletSquashY(1, 0.93)).toBe(1);
    expect(islandDropletSquashY(1.6, 0.93)).toBeCloseTo(0.93);
    expect(islandDropletSquashY(2.6, 0.93)).toBeCloseTo(0.93);
    expect(islandDropletSquashY(1.3, 0.93)).toBeCloseTo(0.965);
    expect(islandDropletSquashY(0.92, 0.93)).toBeGreaterThan(1);
    expect(islandDropletSquashY(0.96, 0.93)).toBeGreaterThan(1);
    expect(islandDropletSquashY(1.55, 1)).toBe(1);
    expect(islandDropletSquashY(Number.NaN, 0.93)).toBe(1);
  });
});
