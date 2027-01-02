import { describe, expect, it } from "vitest";

import {
  isOneUiSignatureTheme,
  oneUiCollapseProgress,
  oneUiIslandElevation,
  oneUiSheetDepth,
  resolveOneUiSignature,
} from "./oneui-signature-logic";

const oneUi = { themeId: "one-ui-dark", reducedMotion: false, lowEnd: false };

describe("One UI signature gate", () => {
  it("only the One UI pair carries the signature", () => {
    expect(isOneUiSignatureTheme("one-ui-dark")).toBe(true);
    expect(isOneUiSignatureTheme("one-ui-light")).toBe(true);
    for (const themeId of [
      "initial-dark",
      "liquid-glass",
      "liquid-glass-light",
      "material-dark",
      "material-light",
      "minimalist-dark",
      "system",
    ]) {
      expect(isOneUiSignatureTheme(themeId)).toBe(false);
      const spec = resolveOneUiSignature({ themeId, reducedMotion: false, lowEnd: false });
      expect(spec.active).toBe(false);
      // Neutral: nothing moves, scales, sinks or dims.
      expect(spec.islandLiftDp).toBe(0);
      expect(spec.islandShadowOpacity).toBe(0);
      expect(spec.sheetDepthScale).toBe(1);
      expect(spec.sheetDepthTranslateYDp).toBe(0);
      expect(spec.sheetDepthDimOpacity).toBe(0);
      expect(spec.headerScaleTo).toBe(1);
      expect(spec.barScaleFrom).toBe(1);
    }
  });
});

describe("viewing / interaction collapse", () => {
  it("progress runs over the 48-96dp band and clamps", () => {
    expect(oneUiCollapseProgress(0)).toBe(0);
    expect(oneUiCollapseProgress(48)).toBe(0);
    expect(oneUiCollapseProgress(72)).toBe(0.5);
    expect(oneUiCollapseProgress(96)).toBe(1);
    expect(oneUiCollapseProgress(400)).toBe(1);
    expect(oneUiCollapseProgress(-20)).toBe(0);
    expect(oneUiCollapseProgress(Number.NaN)).toBe(0);
  });

  it("island gains elevation with collapse: lift + deepening shadow", () => {
    const spec = resolveOneUiSignature(oneUi);
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    expect(oneUiIslandElevation(0, spec)).toEqual({
      liftDp: 0,
      shadowOpacity: 0,
      shadowSinkDp: 0,
    });
    const full = oneUiIslandElevation(1, spec);
    expect(full.liftDp).toBe(-4);
    expect(full.shadowOpacity).toBeCloseTo(0.38);
    expect(full.shadowSinkDp).toBe(8);
    const half = oneUiIslandElevation(0.5, spec);
    expect(half.liftDp).toBe(-2);
    expect(half.shadowOpacity).toBeCloseTo(0.19);
    // The lift never eats the 12dp Responder gap above the island.
    expect(Math.abs(full.liftDp)).toBeLessThan(12);
  });

  it("large header shrinks as it fades; compact bar settles in", () => {
    const spec = resolveOneUiSignature(oneUi);
    expect(spec.headerScaleTo).toBeLessThan(1);
    expect(spec.headerScaleTo).toBeGreaterThan(0.9);
    expect(spec.barScaleFrom).toBeLessThan(1);
    expect(spec.barTranslateYDp).toBe(-8);
  });
});

describe("sheet pushes content in depth", () => {
  it("content recedes, sinks and dims on sheet presence", () => {
    const spec = resolveOneUiSignature(oneUi);
    expect(oneUiSheetDepth(0, spec)).toEqual({ scale: 1, translateYDp: 0, dimOpacity: 0 });
    const full = oneUiSheetDepth(1, spec);
    expect(full.scale).toBeCloseTo(0.95);
    expect(full.translateYDp).toBe(18);
    expect(full.dimOpacity).toBeCloseTo(0.18);
    expect(spec.sheetDepthRadiusDp).toBe(36);
    // Never scale(0)-like; the receded layer stays recognisable.
    expect(full.scale).toBeGreaterThan(0.9);
  });
});

describe("reduced motion: crossfade only", () => {
  it("no lift, no depth, no shrink — opacity carries the change", () => {
    const spec = resolveOneUiSignature({ ...oneUi, reducedMotion: true });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(true);
    expect(spec.islandLiftDp).toBe(0);
    expect(spec.islandShadowSinkDp).toBe(0);
    expect(spec.barTranslateYDp).toBe(0);
    expect(spec.barScaleFrom).toBe(1);
    expect(spec.headerScaleTo).toBe(1);
    expect(oneUiSheetDepth(1, spec)).toEqual({ scale: 1, translateYDp: 0, dimOpacity: 0 });
    // The shadow still deepens, but as a pure opacity crossfade.
    expect(oneUiIslandElevation(1, spec).shadowOpacity).toBeGreaterThan(0);
    expect(oneUiIslandElevation(1, spec).liftDp).toBe(0);
  });

  it("reduced wins over low-end", () => {
    const spec = resolveOneUiSignature({ ...oneUi, reducedMotion: true, lowEnd: true });
    expect(spec.crossfadeOnly).toBe(true);
  });
});

describe("low-end: simplified, not erased", () => {
  it("smaller lift, no full-screen depth raster", () => {
    const spec = resolveOneUiSignature({ ...oneUi, lowEnd: true });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    expect(spec.islandLiftDp).toBe(-2);
    expect(spec.sheetDepthScale).toBe(1);
    expect(spec.sheetDepthTranslateYDp).toBe(0);
    expect(spec.sheetDepthDimOpacity).toBe(0);
  });
});
