/**
 * Minimalist signature (Gabriel approved pilot) pure
 * contract: only the Minimalist pair speaks, every scene is
 * a short fade (entry ~150ms zero displacement, hairline
 * indicator without travel, sheet ~180ms in place, press
 * ink invert only, calm Responder + 2dp hairline progress),
 * and reduced motion / low-end resolve the exact same
 * crossfade — containment is the design. Durations respect
 * the house ceilings (UI <300ms, Responder sanctuary
 * <200ms).
 */
import { describe, expect, it } from "vitest";

import {
  isMinimalistSignatureTheme,
  minimalistFadeOpacity,
  minimalistHairlineGeometry,
  minimalistPressOpacityFloor,
  resolveMinimalistSignature,
} from "./minimalist-signature-logic";

const full = (themeId: string) =>
  resolveMinimalistSignature({ themeId, reducedMotion: false, lowEnd: false });

describe("Minimalist signature scope", () => {
  it("only the Minimalist pair carries the signature", () => {
    expect(isMinimalistSignatureTheme("minimalist-dark")).toBe(true);
    expect(isMinimalistSignatureTheme("minimalist-light")).toBe(true);
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "one-ui-light",
      "liquid-glass",
      "liquid-glass-light",
      "material-dark",
      "material-light",
      "system",
    ]) {
      expect(isMinimalistSignatureTheme(themeId)).toBe(false);
      const spec = full(themeId);
      expect(spec.active).toBe(false);
      expect(spec.crossfadeOnly).toBe(false);
      expect(spec.entryFadeMs).toBe(0);
      expect(spec.indicatorHairlineWidthDp).toBe(0);
      expect(spec.sheetFadeMs).toBe(0);
      expect(spec.pressInkMs).toBe(0);
      expect(spec.pressScale).toBe(1);
      expect(spec.pressOpacityFloor).toBe(1);
      expect(spec.responderCalmMs).toBe(0);
      expect(spec.progressHairlineHeightDp).toBe(0);
    }
  });

  it("full voice matches the six pilot scenes inside every ceiling", () => {
    for (const themeId of ["minimalist-dark", "minimalist-light"]) {
      const spec = full(themeId);
      expect(spec.active).toBe(true);
      expect(spec.crossfadeOnly).toBe(true);
      // Scene 1: contained entry, fade only, zero displacement.
      expect(spec.entryFadeMs).toBe(150);
      expect(spec.entryRiseDp).toBe(0);
      expect(spec.entryStaggerMs).toBe(0);
      // Scene 2: 30x2 hairline, crossfade, no travel/capsule.
      expect(spec.indicatorHairlineWidthDp).toBe(30);
      expect(spec.indicatorHairlineHeightDp).toBe(2);
      expect(spec.indicatorCrossfadeMs).toBe(150);
      // Scene 3: sheet in place, ~180ms + 8dp settle.
      expect(spec.sheetFadeMs).toBe(180);
      expect(spec.sheetSettleDp).toBe(8);
      expect(spec.sheetExitFadeMs).toBe(140);
      // Scene 4: press ink invert / contained dip only,
      // geometry intact, no press ever dead.
      expect(spec.pressInkMs).toBe(120);
      expect(spec.pressScale).toBe(1);
      expect(spec.pressOpacityFloor).toBe(0.8);
      // Scene 5: calm Responder, hairline progress.
      expect(spec.responderCalmMs).toBe(120);
      expect(spec.responderCalmMs).toBeLessThan(200);
      expect(spec.progressHairlineHeightDp).toBe(2);
      for (const ms of [
        spec.entryFadeMs,
        spec.indicatorCrossfadeMs,
        spec.sheetFadeMs,
        spec.pressInkMs,
      ]) {
        expect(ms).toBeLessThan(300);
      }
    }
  });

  it("reduced motion and low-end are the same crossfade, number for number", () => {
    const base = full("minimalist-dark");
    expect(
      resolveMinimalistSignature({
        themeId: "minimalist-dark",
        reducedMotion: true,
        lowEnd: false,
      }),
    ).toEqual(base);
    expect(
      resolveMinimalistSignature({
        themeId: "minimalist-dark",
        reducedMotion: false,
        lowEnd: true,
      }),
    ).toEqual(base);
    expect(
      resolveMinimalistSignature({
        themeId: "minimalist-light",
        reducedMotion: true,
        lowEnd: true,
      }),
    ).toEqual(base);
  });
});

describe("Minimalist press floor (QA HIGH: no dead press)", () => {
  it("non-ink pressables dip to the floor; ink surfaces never dip", () => {
    const spec = full("minimalist-dark");
    expect(minimalistPressOpacityFloor(spec, false)).toBe(0.8);
    expect(minimalistPressOpacityFloor(spec, true)).toBe(1);
    // Same floor reduced/low-end (scene 6).
    for (const options of [
      { reducedMotion: true, lowEnd: false },
      { reducedMotion: false, lowEnd: true },
    ]) {
      const tier = resolveMinimalistSignature({ themeId: "minimalist-light", ...options });
      expect(minimalistPressOpacityFloor(tier, false)).toBe(0.8);
      expect(minimalistPressOpacityFloor(tier, true)).toBe(1);
    }
    // Neutral themes: their own press tokens own the floor.
    expect(minimalistPressOpacityFloor(full("one-ui-dark"), false)).toBe(1);
  });
});

describe("Minimalist fade + hairline geometry", () => {
  it("fade opacity clamps and never overshoots", () => {
    expect(minimalistFadeOpacity(0)).toBe(0);
    expect(minimalistFadeOpacity(0.5)).toBe(0.5);
    expect(minimalistFadeOpacity(1)).toBe(1);
    expect(minimalistFadeOpacity(1.4)).toBe(1);
    expect(minimalistFadeOpacity(-0.2)).toBe(0);
    expect(minimalistFadeOpacity(Number.NaN)).toBe(0);
  });

  it("hairline centres under the label and caps on narrow tabs", () => {
    const spec = full("minimalist-dark");
    expect(minimalistHairlineGeometry(90, spec)).toEqual({
      widthDp: 30,
      heightDp: 2,
      leftDp: 30,
    });
    expect(minimalistHairlineGeometry(24, spec)).toEqual({
      widthDp: 24,
      heightDp: 2,
      leftDp: 0,
    });
    expect(minimalistHairlineGeometry(0, spec).widthDp).toBe(0);
    expect(minimalistHairlineGeometry(Number.NaN, spec).widthDp).toBe(0);
  });
});
