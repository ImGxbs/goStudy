/**
 * Pilot B3 decisions: per-theme chip voice, tier degradations
 * (reduced > low-end, never merged), check-slot windows whose
 * deselect is the exact reverse, and segmented content as a pure
 * function of thumb position.
 */
import { describe, expect, it } from "vitest";

import {
  checkOpacityRanges,
  checkScaleRanges,
  checkSlotWidth,
  chipVoiceFor,
  FADE_THROUGH_RANGES,
  nearestSegmentIndex,
  pastMidpoint,
  resolveChipSelectionMotion,
  resolveSegmentedMotion,
  segmentAmountAt,
  segmentAmountRanges,
  slotWidthRanges,
  thumbCrossfadeRanges,
} from "./chip-motion-logic";

const full = { reducedMotion: false, lowEnd: false };
const lowEnd = { reducedMotion: false, lowEnd: true };
const reduced = { reducedMotion: true, lowEnd: false };

describe("chipVoiceFor", () => {
  it("reads the voice from theme id, backed by component tokens", () => {
    expect(chipVoiceFor("initial-dark", "filled", false)).toBe("gostudy");
    expect(chipVoiceFor("one-ui-dark", "filled", false)).toBe("oneui");
    expect(chipVoiceFor("liquid-glass-light", "glass", false)).toBe("liquid-glass");
    expect(chipVoiceFor("material-dark", "outlined", true)).toBe("material");
    expect(chipVoiceFor("minimalist-dark", "outlined", false)).toBe("minimalist");
    // Token fallback: glass/expressive geometry wins over an unknown id.
    expect(chipVoiceFor("custom", "glass", false)).toBe("liquid-glass");
    expect(chipVoiceFor("custom", "outlined", true)).toBe("material");
  });
});

describe("resolveChipSelectionMotion voices", () => {
  it("goStudy: 180ms emphasized, check reveal 140ms after 20ms, pop 0.02", () => {
    const motion = resolveChipSelectionMotion("gostudy", full);
    expect(motion).toMatchObject({
      kind: "timing",
      durationMs: 180,
      curve: "emphasized",
      checkMode: "reveal",
      checkDelayMs: 20,
      checkMs: 140,
      slotAnimated: true,
      radiusMorph: false,
      pop: { deviation: 0.02, spring: "pop" },
    });
  });

  it("One UI: 180ms on the oneUi curve, reveal from the start", () => {
    const motion = resolveChipSelectionMotion("oneui", full);
    expect(motion).toMatchObject({ durationMs: 180, curve: "oneUi", checkMode: "reveal" });
    expect(motion.checkDelayMs).toBe(0);
  });

  it("Liquid Glass: 200ms sheet curve, fade check, calm press pop 0.01", () => {
    const motion = resolveChipSelectionMotion("liquid-glass", full);
    expect(motion).toMatchObject({
      durationMs: 200,
      curve: "sheet",
      checkMode: "fade",
      pop: { deviation: 0.01, spring: "press" },
    });
  });

  it("Material: spatialFast spring kind, radius morph, pop 0.01", () => {
    const motion = resolveChipSelectionMotion("material", full);
    expect(motion).toMatchObject({
      kind: "spring",
      checkMode: "reveal",
      radiusMorph: true,
      pop: { deviation: 0.01, spring: "pop" },
    });
  });

  it("Minimalist: 140ms standard, fade check, and no pop at all", () => {
    const motion = resolveChipSelectionMotion("minimalist", full);
    expect(motion).toMatchObject({
      durationMs: 140,
      curve: "standard",
      checkMode: "fade",
      checkMs: 120,
      pop: null,
    });
  });
});

describe("tier degradations", () => {
  it("low-end is its own tier: 120ms timing, no pop, no reveal, morph kept short", () => {
    for (const voice of ["gostudy", "oneui", "liquid-glass", "material"] as const) {
      const motion = resolveChipSelectionMotion(voice, lowEnd);
      expect(motion.kind).toBe("timing");
      expect(motion.durationMs).toBe(120);
      expect(motion.checkMode).toBe("fade");
      expect(motion.pop).toBeNull();
      expect(motion.slotAnimated).toBe(true);
      expect(motion.reduced).toBe(false);
    }
    expect(resolveChipSelectionMotion("material", lowEnd).radiusMorph).toBe(true);
    expect(resolveChipSelectionMotion("gostudy", lowEnd).radiusMorph).toBe(false);
    // Theme curve survives the downgrade.
    expect(resolveChipSelectionMotion("liquid-glass", lowEnd).curve).toBe("sheet");
    expect(resolveChipSelectionMotion("oneui", lowEnd).curve).toBe("oneUi");
  });

  it("reduced motion: 80ms crossfade, final slot/radius now, no pop/reveal/morph", () => {
    const motion = resolveChipSelectionMotion("material", reduced);
    expect(motion).toMatchObject({
      kind: "timing",
      durationMs: 80,
      checkMode: "crossfade",
      slotAnimated: false,
      radiusMorph: false,
      pop: null,
      reduced: true,
    });
  });

  it("Minimalist numbers do not split by tier (scene 6: 140/120 everywhere)", () => {
    for (const tier of [lowEnd, reduced, { reducedMotion: true, lowEnd: true }]) {
      const motion = resolveChipSelectionMotion("minimalist", tier);
      expect(motion.durationMs).toBe(140);
      expect(motion.checkMs).toBe(120);
      expect(motion.curve).toBe("standard");
      expect(motion.pop).toBeNull();
    }
    // Reduced still keeps the slot static (no layout travel).
    expect(resolveChipSelectionMotion("minimalist", reduced).slotAnimated).toBe(false);
    expect(resolveChipSelectionMotion("minimalist", lowEnd).slotAnimated).toBe(true);
  });

  it("reduced wins over low-end when both apply", () => {
    const motion = resolveChipSelectionMotion("gostudy", { reducedMotion: true, lowEnd: true });
    expect(motion.durationMs).toBe(80);
    expect(motion.checkMode).toBe("crossfade");
  });
});

describe("check slot", () => {
  it("full slot is icon + 8 = 26dp at regular size", () => {
    expect(checkSlotWidth(18)).toBe(26);
    expect(checkSlotWidth(15)).toBe(23);
  });

  it("goStudy slot opens inside its 20+140 window of the 180ms progress", () => {
    const ranges = slotWidthRanges(resolveChipSelectionMotion("gostudy", full), 26);
    expect(ranges.inputRange[0]).toBe(0);
    expect(ranges.outputRange[0]).toBe(0);
    expect(ranges.inputRange.at(-1)).toBe(1);
    expect(ranges.outputRange.at(-1)).toBe(26);
    // Window is symmetric, so deselect is the exact reverse.
    const start = ranges.inputRange[1] ?? 0;
    const end = ranges.inputRange[2] ?? 1;
    expect(start).toBeCloseTo(20 / 180);
    expect(end).toBeCloseTo(160 / 180);
    expect(start + end).toBeCloseTo(1);
  });

  it("full-window voices map progress straight onto the slot", () => {
    const ranges = slotWidthRanges(resolveChipSelectionMotion("material", full), 26);
    expect(ranges).toEqual({ inputRange: [0, 1], outputRange: [0, 26] });
  });

  it("check opacity follows the same window; scale 0.8 -> 1 only where the voice draws", () => {
    const gostudy = resolveChipSelectionMotion("gostudy", full);
    expect(checkOpacityRanges(gostudy).outputRange.at(-1)).toBe(1);
    expect(checkScaleRanges(gostudy).outputRange[0]).toBe(0.8);
    expect(checkScaleRanges(gostudy).outputRange.at(-1)).toBe(1);
    // Liquid Glass fades with the gentle scale; minimalist/low-end/reduced do not scale.
    expect(checkScaleRanges(resolveChipSelectionMotion("liquid-glass", full)).outputRange[0]).toBe(
      0.8,
    );
    expect(checkScaleRanges(resolveChipSelectionMotion("minimalist", full)).outputRange).toEqual([
      1, 1,
    ]);
    expect(
      checkScaleRanges(resolveChipSelectionMotion("liquid-glass", lowEnd)).outputRange,
    ).toEqual([1, 1]);
    expect(checkScaleRanges(resolveChipSelectionMotion("gostudy", reduced)).outputRange).toEqual([
      1, 1,
    ]);
  });
});

describe("text fade-through", () => {
  it("dips to 0.65 at mid-progress, where weight swaps", () => {
    expect(FADE_THROUGH_RANGES).toEqual({
      inputRange: [0, 0.5, 1],
      outputRange: [1, 0.65, 1],
    });
    expect(pastMidpoint(0.49)).toBe(false);
    expect(pastMidpoint(0.5)).toBe(true);
  });
});

describe("segmented motion", () => {
  it("full: spring; low-end: 140ms synced timing; reduced: 80ms thumb crossfade", () => {
    expect(resolveSegmentedMotion(full)).toMatchObject({ kind: "spring", thumbCrossfade: false });
    expect(resolveSegmentedMotion(lowEnd)).toMatchObject({
      kind: "timing",
      durationMs: 140,
      thumbCrossfade: false,
    });
    expect(resolveSegmentedMotion(reduced)).toMatchObject({
      kind: "timing",
      durationMs: 80,
      thumbCrossfade: true,
    });
    expect(resolveSegmentedMotion({ reducedMotion: true, lowEnd: true }).durationMs).toBe(80);
  });

  it("One UI 9.0 capsule: 260ms timing on the Samsung curve, tiers preserved", () => {
    expect(resolveSegmentedMotion({ ...full, voice: "one-ui" })).toMatchObject({
      kind: "timing",
      durationMs: 260,
      curve: "oneUi",
      thumbCrossfade: false,
    });
    expect(resolveSegmentedMotion({ ...lowEnd, voice: "one-ui" })).toMatchObject({
      kind: "timing",
      durationMs: 140,
      curve: "oneUi",
    });
    expect(resolveSegmentedMotion({ ...reduced, voice: "one-ui" })).toMatchObject({
      kind: "timing",
      durationMs: 80,
      curve: "oneUi",
      thumbCrossfade: true,
    });
  });

  it("segment amount is a pure function of thumb position", () => {
    expect(segmentAmountAt(1, 1)).toBe(1);
    expect(segmentAmountAt(1.5, 1)).toBe(0.5);
    expect(segmentAmountAt(1.5, 2)).toBe(0.5);
    expect(segmentAmountAt(0, 2)).toBe(0);
    expect(segmentAmountRanges(2, 26)).toEqual({
      inputRange: [1, 2, 3],
      outputRange: [0, 26, 0],
    });
    expect(nearestSegmentIndex(1.49, 3)).toBe(1);
    expect(nearestSegmentIndex(1.5, 3)).toBe(2);
    expect(nearestSegmentIndex(9, 3)).toBe(2);
    expect(nearestSegmentIndex(-1, 3)).toBe(0);
  });

  it("reduced thumb crossfade fades in place in both directions", () => {
    const forward = thumbCrossfadeRanges(0, 2);
    expect(forward.fromOpacity).toEqual({ inputRange: [0, 2], outputRange: [1, 0] });
    expect(forward.toOpacity).toEqual({ inputRange: [0, 2], outputRange: [0, 1] });
    const backward = thumbCrossfadeRanges(2, 0);
    expect(backward.fromOpacity.outputRange).toEqual([0, 1]);
    expect(backward.toOpacity.outputRange).toEqual([1, 0]);
    const same = thumbCrossfadeRanges(1, 1);
    expect(same.toOpacity.outputRange).toEqual([1, 1]);
    expect(same.fromOpacity.outputRange).toEqual([0, 0]);
  });
});
