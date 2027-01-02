/**
 * Liquid Glass signature (Gabriel approved pilot) pure contract:
 * only the Liquid Glass pair moves, reduced motion is crossfade
 * only, low-end simplifies without erasing, and every duration
 * respects the house ceilings (UI <300ms, sheet/hero 300-420ms,
 * Responder sanctuary <200ms, nothing >500ms).
 */
import { describe, expect, it } from "vitest";

import {
  isLiquidGlassSignatureTheme,
  liquidDropletGlass,
  liquidHeroMorphTransform,
  liquidResponderIgnition,
  liquidSheetSweepOpacity,
  resolveLiquidGlassSignature,
} from "./liquid-glass-signature-logic";

const full = (themeId: string) =>
  resolveLiquidGlassSignature({ themeId, reducedMotion: false, lowEnd: false });

describe("Liquid Glass signature scope", () => {
  it("only the Liquid Glass pair carries the signature", () => {
    expect(isLiquidGlassSignatureTheme("liquid-glass")).toBe(true);
    expect(isLiquidGlassSignatureTheme("liquid-glass-light")).toBe(true);
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "one-ui-light",
      "material-dark",
      "material-light",
      "minimalist-dark",
      "minimalist-light",
    ]) {
      expect(isLiquidGlassSignatureTheme(themeId)).toBe(false);
      const spec = full(themeId);
      expect(spec.active).toBe(false);
      // Neutral: no scale, sweep, travel, halo, drift or bulge —
      // One UI and every other theme render exactly as before.
      expect(spec.sheetScaleFrom).toBe(1);
      expect(spec.sheetSweepPeakOpacity).toBe(0);
      expect(spec.sheetRimOpacity).toBe(0);
      expect(spec.heroMorphMs).toBe(0);
      expect(spec.responderIgniteMs).toBe(0);
      expect(spec.responderHaloOpacity).toBe(0);
      expect(spec.responderGrowScale).toBe(1);
      expect(spec.ambientDriftDp).toBe(0);
      expect(spec.hueCrossfadeMs).toBe(0);
      expect(spec.dropletHighlightOpacity).toBe(0);
      expect(spec.dropletHaloOpacity).toBe(0);
      expect(spec.dropletSettleBulge).toBe(1);
    }
  });

  it("full voice stays inside every house ceiling", () => {
    const spec = full("liquid-glass");
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    // Sheet materialization scale from the pilot, never scale(0).
    expect(spec.sheetScaleFrom).toBe(0.94);
    // Hero morph inside the 300-420ms sheet band.
    expect(spec.heroMorphMs).toBeGreaterThanOrEqual(300);
    expect(spec.heroMorphMs).toBeLessThanOrEqual(420);
    // Responder sanctuary: under 200ms.
    expect(spec.responderIgniteMs).toBeLessThan(200);
    // Ambient identity crossing + hue ride: nothing over 500ms.
    expect(spec.ambientCrossfadeMs).toBeLessThanOrEqual(500);
    expect(spec.hueCrossfadeMs).toBeLessThan(300);
    expect(spec.ambientDriftDp).toBeGreaterThan(0);
  });

  it("reduced motion is crossfade only, everywhere", () => {
    const spec = resolveLiquidGlassSignature({
      themeId: "liquid-glass",
      reducedMotion: true,
      lowEnd: false,
    });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(true);
    expect(spec.crossfadeMs).toBeLessThanOrEqual(80);
    // Nothing travels, stretches, sweeps, grows or drifts.
    expect(spec.sheetScaleFrom).toBe(1);
    expect(spec.sheetSweepPeakOpacity).toBe(0);
    expect(spec.sheetRimOpacity).toBe(0);
    expect(spec.heroContentRiseDp).toBe(0);
    expect(spec.responderHaloOpacity).toBe(0);
    expect(spec.responderGrowScale).toBe(1);
    expect(spec.ambientDriftDp).toBe(0);
    expect(spec.dropletHighlightOpacity).toBe(0);
    expect(spec.dropletHaloOpacity).toBe(0);
    expect(spec.dropletSettleBulge).toBe(1);
    // Same state changes, opacity only, at the house ceiling.
    expect(spec.heroMorphMs).toBeLessThanOrEqual(80);
    expect(spec.responderIgniteMs).toBeLessThanOrEqual(80);
    expect(spec.ambientCrossfadeMs).toBeLessThanOrEqual(80);
    expect(spec.hueCrossfadeMs).toBeLessThanOrEqual(80);
  });

  it("reduced motion wins over low-end", () => {
    const spec = resolveLiquidGlassSignature({
      themeId: "liquid-glass-light",
      reducedMotion: true,
      lowEnd: true,
    });
    expect(spec.crossfadeOnly).toBe(true);
    expect(spec.sheetScaleFrom).toBe(1);
  });

  it("low-end simplifies the light layers, keeps the meaning", () => {
    const spec = resolveLiquidGlassSignature({
      themeId: "liquid-glass",
      reducedMotion: false,
      lowEnd: true,
    });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    // Extra layers dropped on a weak phone (A04)...
    expect(spec.sheetSweepPeakOpacity).toBe(0);
    expect(spec.responderHaloOpacity).toBe(0);
    expect(spec.responderGrowScale).toBe(1);
    expect(spec.dropletHighlightOpacity).toBe(0);
    expect(spec.dropletHaloOpacity).toBe(0);
    expect(spec.dropletSettleBulge).toBe(1);
    // ...but the motion itself is shorter, not erased.
    expect(spec.sheetScaleFrom).toBeGreaterThan(0.94);
    expect(spec.sheetScaleFrom).toBeLessThan(1);
    expect(spec.heroMorphMs).toBeGreaterThan(0);
    expect(spec.heroMorphMs).toBeLessThan(full("liquid-glass").heroMorphMs);
    expect(spec.responderIgniteMs).toBeLessThan(200);
    expect(spec.hueCrossfadeMs).toBeGreaterThan(0);
  });
});

describe("Liquid Glass signature scene math", () => {
  it("sheet sweep is born and dies with the materialization", () => {
    expect(liquidSheetSweepOpacity(0, 0.25)).toBe(0);
    expect(liquidSheetSweepOpacity(1, 0.25)).toBeCloseTo(0);
    expect(liquidSheetSweepOpacity(0.5, 0.25)).toBeCloseTo(0.25);
    // Out-of-range progress (spring overshoot) clamps, never NaN.
    expect(liquidSheetSweepOpacity(1.2, 0.25)).toBeCloseTo(0);
    expect(liquidSheetSweepOpacity(Number.NaN, 0.25)).toBe(0);
  });

  it("Responder ignition sweeps, halos and settles without bounce", () => {
    const spec = full("liquid-glass");
    const start = liquidResponderIgnition(0, spec);
    expect(start.frontFraction).toBe(0);
    expect(start.haloOpacity).toBe(0);
    expect(start.growScale).toBe(1);
    const mid = liquidResponderIgnition(0.5, spec);
    expect(mid.frontFraction).toBe(0.5);
    expect(mid.haloOpacity).toBeGreaterThan(0);
    expect(mid.growScale).toBe(1);
    const swell = liquidResponderIgnition(0.86, spec);
    expect(swell.growScale).toBeGreaterThan(1);
    expect(swell.growScale).toBeLessThanOrEqual(spec.responderGrowScale);
    const end = liquidResponderIgnition(1, spec);
    expect(end.frontFraction).toBe(1);
    expect(end.haloOpacity).toBeCloseTo(spec.responderHaloOpacity);
    // Settles at exactly 1: a swell, never a bounce.
    expect(end.growScale).toBeCloseTo(1);
  });

  it("droplet glass breathes with stretch and bulges on settle", () => {
    const spec = full("liquid-glass");
    const rest = liquidDropletGlass(1, spec);
    expect(rest.haloOpacity).toBe(0);
    expect(rest.bulgeY).toBe(1);
    expect(rest.highlightOpacity).toBeGreaterThan(0);
    const stretched = liquidDropletGlass(1.45, spec);
    expect(stretched.highlightOpacity).toBeCloseTo(spec.dropletHighlightOpacity);
    expect(stretched.haloOpacity).toBeCloseTo(spec.dropletHaloOpacity);
    expect(stretched.highlightShiftFraction).toBeGreaterThan(0);
    const compressed = liquidDropletGlass(0.92, spec);
    expect(compressed.bulgeY).toBeCloseTo(spec.dropletSettleBulge);
    expect(liquidDropletGlass(Number.NaN, spec).bulgeY).toBe(1);
  });

  it("card -> hero FLIP lands the overlay exactly on the card", () => {
    const transform = liquidHeroMorphTransform({
      from: { x: 24, y: 400, width: 170, height: 88 },
      to: { x: 24, y: 140, width: 342, height: 120 },
    });
    expect(transform).not.toBeNull();
    expect(transform?.scaleX).toBeCloseTo(170 / 342);
    expect(transform?.scaleY).toBeCloseTo(88 / 120);
    // Centers coincide at progress 0.
    expect(transform?.translateX).toBeCloseTo(24 + 85 - (24 + 171));
    expect(transform?.translateY).toBeCloseTo(400 + 44 - (140 + 60));
  });

  it("degenerate hero rects fall back instead of morphing from nowhere", () => {
    expect(
      liquidHeroMorphTransform({
        from: { x: 0, y: 0, width: 10, height: 88 },
        to: { x: 24, y: 140, width: 342, height: 120 },
      }),
    ).toBeNull();
    expect(
      liquidHeroMorphTransform({
        from: { x: Number.NaN, y: 0, width: 170, height: 88 },
        to: { x: 24, y: 140, width: 342, height: 120 },
      }),
    ).toBeNull();
  });
});
