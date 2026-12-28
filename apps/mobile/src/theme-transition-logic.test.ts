import { describe, expect, it } from "vitest";

import { getTheme, resolveTheme } from "@study-platform/theme";

import {
  THEME_TRANSITION_BOOT_SETTLE_MS,
  THEME_TRANSITION_FOREGROUND_SETTLE_MS,
  THEME_VEIL_PEAK_OPACITY,
  classifyThemeFamily,
  cubicBezierY,
  resolveThemeTransition,
  retargetThemeTransition,
  shouldAnimateThemeTransition,
  themeTransitionSignature,
  veilOpacityAt,
} from "./theme-transition-logic";

const specFor = (
  id: string,
  options: { reducedMotion: boolean; lowEnd?: boolean } = { reducedMotion: false },
) => resolveThemeTransition(id, getTheme(id).motion, options);

describe("classifyThemeFamily", () => {
  it("maps every resolved theme id to its family, light variants included", () => {
    expect(classifyThemeFamily("initial-dark")).toBe("gostudy");
    expect(classifyThemeFamily("one-ui-dark")).toBe("one-ui");
    expect(classifyThemeFamily("one-ui-light")).toBe("one-ui");
    expect(classifyThemeFamily("liquid-glass")).toBe("liquid-glass");
    expect(classifyThemeFamily("liquid-glass-light")).toBe("liquid-glass");
    expect(classifyThemeFamily("material-dark")).toBe("material");
    expect(classifyThemeFamily("material-light")).toBe("material");
    expect(classifyThemeFamily("minimalist-dark")).toBe("minimalist");
    expect(classifyThemeFamily("minimalist-light")).toBe("minimalist");
  });

  it("falls back to the goStudy voice for unknown / pseudo ids", () => {
    expect(classifyThemeFamily("system")).toBe("gostudy");
    expect(classifyThemeFamily("some-future-theme")).toBe("gostudy");
  });
});

describe("resolveThemeTransition (destination voice)", () => {
  it("Minimalist: 300ms standard, no decoration", () => {
    const spec = specFor("minimalist-light");
    expect(spec.durationMs).toBe(300);
    expect(spec.curveName).toBe("standard");
    expect(spec.curve).toEqual(getTheme("minimalist-light").motion.curve.standard);
    expect(spec.variant).toBe("veil");
    expect(spec.swatchEmphasis).toBe("scale");
  });

  it("goStudy and One UI: 340ms One UI path curve", () => {
    for (const id of ["initial-dark", "one-ui-dark", "one-ui-light"]) {
      const spec = specFor(id);
      expect(spec.durationMs).toBe(340);
      expect(spec.curveName).toBe("oneUi");
      expect(spec.curve).toEqual([0.22, 0.25, 0, 1]);
    }
  });

  it("Material: 380ms emphasized, effects never overshoot", () => {
    const spec = specFor("material-dark");
    expect(spec.durationMs).toBe(380);
    expect(spec.curveName).toBe("emphasized");
    expect(spec.curve).toEqual([0.2, 0, 0, 1]);
    // No overshoot: easing output stays within 0..1 everywhere.
    for (let x = 0; x <= 1; x += 0.05) {
      expect(cubicBezierY(spec.curve, x)).toBeGreaterThanOrEqual(0);
      expect(cubicBezierY(spec.curve, x)).toBeLessThanOrEqual(1);
    }
  });

  it("Liquid Glass: 420ms Apple sheet curve from its own tokens", () => {
    const spec = specFor("liquid-glass");
    expect(spec.durationMs).toBe(420);
    expect(spec.curveName).toBe("sheet");
    expect(spec.curve).toEqual([0.32, 0.72, 0, 1]);
    // Liquid Glass light only exists via the system pseudo-theme on
    // iOS; the veil reads the resolved theme's motion, so do the same.
    const light = resolveTheme("system", false, "ios");
    expect(light.id).toBe("liquid-glass-light");
    expect(resolveThemeTransition(light.id, light.motion, { reducedMotion: false }).curve).toEqual([
      0.32, 0.72, 0, 1,
    ]);
  });

  it("veil peak is 0.60 in every variant (never a blank frame)", () => {
    for (const id of ["initial-dark", "material-dark", "liquid-glass", "minimalist-dark"]) {
      expect(specFor(id).veilPeakOpacity).toBe(THEME_VEIL_PEAK_OPACITY);
      expect(THEME_VEIL_PEAK_OPACITY).toBe(0.6);
    }
  });

  it("reduced motion: 80ms fade ceiling, opacity-only swatch emphasis", () => {
    for (const id of ["initial-dark", "material-dark", "liquid-glass", "minimalist-dark"]) {
      const spec = specFor(id, { reducedMotion: true });
      expect(spec.durationMs).toBe(80);
      expect(spec.variant).toBe("veil-reduced");
      expect(spec.swatchEmphasis).toBe("fade");
    }
  });

  it("low-end: veil only at 200ms, no swatch emphasis", () => {
    const spec = specFor("liquid-glass", { reducedMotion: false, lowEnd: true });
    expect(spec.durationMs).toBe(200);
    expect(spec.variant).toBe("veil-low-end");
    expect(spec.swatchEmphasis).toBe("none");
  });

  it("reduced motion wins over low-end", () => {
    const spec = specFor("material-dark", { reducedMotion: true, lowEnd: true });
    expect(spec.durationMs).toBe(80);
    expect(spec.variant).toBe("veil-reduced");
  });
});

describe("themeTransitionSignature", () => {
  it("changes with id, appearance, or static background only", () => {
    const base = themeTransitionSignature("material-dark", true, "#141218");
    expect(themeTransitionSignature("material-dark", true, "#141218")).toBe(base);
    expect(themeTransitionSignature("material-light", false, "#FEF7FF")).not.toBe(base);
    // High-contrast background flip on the same theme is visible.
    expect(themeTransitionSignature("material-dark", true, "#000000")).not.toBe(base);
  });
});

describe("shouldAnimateThemeTransition", () => {
  const visible = {
    signatureChanged: true,
    appState: "active" as const,
    msSinceMount: THEME_TRANSITION_BOOT_SETTLE_MS + 5000,
    msSinceForeground: null,
  };

  it("animates a visible foreground change", () => {
    expect(shouldAnimateThemeTransition(visible)).toBe(true);
  });

  it("never animates without a signature change (first render, churn)", () => {
    expect(shouldAnimateThemeTransition({ ...visible, signatureChanged: false })).toBe(false);
  });

  it("never animates in background/inactive (OS flip, error fallback)", () => {
    expect(shouldAnimateThemeTransition({ ...visible, appState: "background" })).toBe(false);
    expect(shouldAnimateThemeTransition({ ...visible, appState: "inactive" })).toBe(false);
    expect(shouldAnimateThemeTransition({ ...visible, appState: "unknown" })).toBe(false);
  });

  it("does not replay the stored-theme restore during boot settle", () => {
    expect(shouldAnimateThemeTransition({ ...visible, msSinceMount: 100 })).toBe(false);
    expect(
      shouldAnimateThemeTransition({ ...visible, msSinceMount: THEME_TRANSITION_BOOT_SETTLE_MS }),
    ).toBe(true);
  });

  it("does not replay an OS flip delivered right after foregrounding", () => {
    expect(shouldAnimateThemeTransition({ ...visible, msSinceForeground: 50 })).toBe(false);
    expect(
      shouldAnimateThemeTransition({
        ...visible,
        msSinceForeground: THEME_TRANSITION_FOREGROUND_SETTLE_MS,
      }),
    ).toBe(true);
    expect(shouldAnimateThemeTransition({ ...visible, msSinceForeground: 60_000 })).toBe(true);
  });
});

describe("veilOpacityAt / retargetThemeTransition (interruptible)", () => {
  const spec = specFor("initial-dark"); // 340ms One UI curve, peak 0.6

  it("starts at peak, ends at 0, and only decreases", () => {
    const at = (elapsedMs: number) =>
      veilOpacityAt({
        elapsedMs,
        durationMs: spec.durationMs,
        peakOpacity: spec.veilPeakOpacity,
        curve: spec.curve,
      });
    expect(at(0)).toBeCloseTo(0.6);
    expect(at(spec.durationMs)).toBe(0);
    expect(at(spec.durationMs * 2)).toBe(0);
    let previous = at(0);
    for (let elapsed = 20; elapsed <= spec.durationMs; elapsed += 20) {
      const current = at(elapsed);
      expect(current).toBeLessThan(previous);
      previous = current;
    }
  });

  it("retargets from the current value, scaled, never back to peak", () => {
    const midOpacity = veilOpacityAt({
      elapsedMs: 170,
      durationMs: spec.durationMs,
      peakOpacity: spec.veilPeakOpacity,
      curve: spec.curve,
    });
    const retarget = retargetThemeTransition({ currentOpacity: midOpacity, spec });
    expect(retarget.startOpacity).toBeCloseTo(midOpacity);
    expect(retarget.startOpacity).toBeLessThan(spec.veilPeakOpacity);
    expect(retarget.durationMs).toBe(Math.round(340 * (midOpacity / 0.6)));
    expect(retarget.durationMs).toBeLessThan(340);
  });

  it("clamps out-of-range current opacity", () => {
    expect(retargetThemeTransition({ currentOpacity: 2, spec })).toEqual({
      startOpacity: 0.6,
      durationMs: 340,
    });
    expect(retargetThemeTransition({ currentOpacity: -1, spec })).toEqual({
      startOpacity: 0,
      durationMs: 0,
    });
  });

  it("reduced retarget stays within the 80ms ceiling", () => {
    const reduced = specFor("liquid-glass", { reducedMotion: true });
    const retarget = retargetThemeTransition({ currentOpacity: 0.6, spec: reduced });
    expect(retarget.durationMs).toBeLessThanOrEqual(80);
  });
});
