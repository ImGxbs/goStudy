import { describe, expect, it } from "vitest";

import {
  anchorOffScreenDistanceDp,
  pillInteractiveGate,
  pillInterpolationRange,
  pillMountGate,
  resolveScrollOverlayVoice,
  scrollOverlayThemeFamily,
  stickyInterpolationRange,
  stickyMountGate,
} from "./sticky-pill-logic";

const full = { reducedMotion: false, lowEnd: false };

describe("resolveScrollOverlayVoice", () => {
  it("maps every theme id to its pilot-table voice", () => {
    expect(scrollOverlayThemeFamily("initial-dark")).toBe("goStudy");
    expect(scrollOverlayThemeFamily("one-ui-dark")).toBe("oneUi");
    expect(scrollOverlayThemeFamily("one-ui-light")).toBe("oneUi");
    expect(scrollOverlayThemeFamily("liquid-glass")).toBe("liquidGlass");
    expect(scrollOverlayThemeFamily("liquid-glass-light")).toBe("liquidGlass");
    expect(scrollOverlayThemeFamily("material-dark")).toBe("material");
    expect(scrollOverlayThemeFamily("material-light")).toBe("material");
    expect(scrollOverlayThemeFamily("minimalist-dark")).toBe("minimalist");
    expect(scrollOverlayThemeFamily("minimalist-light")).toBe("minimalist");
    expect(scrollOverlayThemeFamily("unknown")).toBe("goStudy");
  });

  it("carries the pilot band/offset/curve table per theme", () => {
    expect(resolveScrollOverlayVoice("initial-dark", full)).toEqual({
      stickyBandDp: 56,
      stickyTranslateYDp: -14,
      pillBandDp: 72,
      pillTranslateYDp: 18,
      curve: "decelerate",
    });
    expect(resolveScrollOverlayVoice("one-ui-dark", full)).toEqual({
      stickyBandDp: 64,
      stickyTranslateYDp: -16,
      pillBandDp: 80,
      pillTranslateYDp: 20,
      curve: "oneUi",
    });
    expect(resolveScrollOverlayVoice("liquid-glass", full)).toEqual({
      stickyBandDp: 48,
      stickyTranslateYDp: -10,
      pillBandDp: 64,
      pillTranslateYDp: 14,
      curve: "sheet",
    });
    expect(resolveScrollOverlayVoice("material-dark", full)).toEqual({
      stickyBandDp: 56,
      stickyTranslateYDp: -8,
      pillBandDp: 64,
      pillTranslateYDp: 16,
      curve: "decelerate",
    });
    expect(resolveScrollOverlayVoice("minimalist-dark", full)).toEqual({
      stickyBandDp: 40,
      stickyTranslateYDp: -6,
      pillBandDp: 48,
      pillTranslateYDp: 10,
      curve: "standard",
    });
  });

  it("reduced motion is a short opacity-only band, separate from low-end", () => {
    const reduced = resolveScrollOverlayVoice("one-ui-dark", {
      reducedMotion: true,
      lowEnd: false,
    });
    expect(reduced.stickyBandDp).toBe(24);
    expect(reduced.pillBandDp).toBe(32);
    expect(reduced.stickyTranslateYDp).toBe(0);
    expect(reduced.pillTranslateYDp).toBe(0);
    expect(reduced.curve).toBe("oneUi");
  });

  it("low-end is a wider opacity-only band; reduced wins when both", () => {
    const lowEnd = resolveScrollOverlayVoice("initial-dark", {
      reducedMotion: false,
      lowEnd: true,
    });
    expect(lowEnd.stickyBandDp).toBe(40);
    expect(lowEnd.pillBandDp).toBe(56);
    expect(lowEnd.stickyTranslateYDp).toBe(0);
    expect(lowEnd.pillTranslateYDp).toBe(0);

    const both = resolveScrollOverlayVoice("initial-dark", {
      reducedMotion: true,
      lowEnd: true,
    });
    expect(both.stickyBandDp).toBe(24);
    expect(both.pillBandDp).toBe(32);
  });
});

describe("anchorOffScreenDistanceDp", () => {
  const base = { anchorY: 1000, anchorHeight: 64, viewportHeight: 700 };

  it("is positive beyond either edge, by the crossing depth", () => {
    // Below: anchor top 300dp past the viewport bottom at scrollY 0.
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 0 })).toBe(300);
    // Above: scrolled 936dp past the anchor bottom (1064).
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 2000 })).toBe(936);
    // Exactly at the edge counts as just left (distance 0).
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 300 })).toBe(0);
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 1064 })).toBe(0);
  });

  it("is negative while visible, magnitude to the nearer exit", () => {
    // Anchored view (~35%): 309dp from leaving by the top.
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 755 })).toBe(-309);
    // Partially visible at the top: 34dp from fully leaving.
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 1030 })).toBe(-34);
    // Partially visible at the bottom: 50dp from fully leaving.
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 350 })).toBe(-50);
  });

  it("is null without real geometry", () => {
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 0, viewportHeight: 0 })).toBeNull();
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: 0, anchorY: Number.NaN })).toBeNull();
    expect(anchorOffScreenDistanceDp({ ...base, scrollY: Number.NaN })).toBeNull();
  });
});

describe("mount gates with hysteresis", () => {
  it("sticky mounts 8dp before the centered band, unmounts 8dp past that", () => {
    // showAfterY 500, band 56: band 472..528, mount at 464.
    expect(stickyMountGate(false, 463, 500, 56)).toBe(false);
    expect(stickyMountGate(false, 464, 500, 56)).toBe(true);
    expect(stickyMountGate(true, 500, 500, 56)).toBe(true);
    // Oscillating around the mount point does not remount.
    expect(stickyMountGate(true, 460, 500, 56)).toBe(true);
    expect(stickyMountGate(true, 456, 500, 56)).toBe(true);
    expect(stickyMountGate(true, 455, 500, 56)).toBe(false);
  });

  it("sticky never mounts before the header is measured", () => {
    expect(stickyMountGate(false, 5000, Number.POSITIVE_INFINITY, 56)).toBe(false);
    expect(stickyMountGate(true, 5000, Number.NaN, 56)).toBe(false);
  });

  it("pill mounts 8dp before the anchor leaves, unmounts 8dp past that", () => {
    expect(pillMountGate(false, -9)).toBe(false);
    expect(pillMountGate(false, -8)).toBe(true);
    expect(pillMountGate(true, 40)).toBe(true);
    expect(pillMountGate(true, -12)).toBe(true);
    expect(pillMountGate(true, -16)).toBe(true);
    expect(pillMountGate(true, -17)).toBe(false);
    expect(pillMountGate(true, null)).toBe(false);
    expect(pillMountGate(false, null)).toBe(false);
  });
});

describe("pillInteractiveGate", () => {
  it("opens touch/TalkBack at 50% of the band, never before", () => {
    expect(pillInteractiveGate(null, 72)).toBe(false);
    expect(pillInteractiveGate(-8, 72)).toBe(false);
    expect(pillInteractiveGate(0, 72)).toBe(false);
    expect(pillInteractiveGate(35, 72)).toBe(false);
    expect(pillInteractiveGate(36, 72)).toBe(true);
    expect(pillInteractiveGate(72, 72)).toBe(true);
    // Reduced band 32: gate at 16dp beyond the edge.
    expect(pillInteractiveGate(15, 32)).toBe(false);
    expect(pillInteractiveGate(16, 32)).toBe(true);
  });
});

describe("interpolation ranges", () => {
  it("sticky band is centered on the existing threshold", () => {
    expect(stickyInterpolationRange(500, 56)).toEqual([472, 528]);
    expect(stickyInterpolationRange(500, 24)).toEqual([488, 512]);
    expect(stickyInterpolationRange(Number.POSITIVE_INFINITY, 56)).toBeNull();
  });

  it("pill range covers both exits and the visible span between", () => {
    // Anchor 1000..1064, viewport 700, band 72: present below
    // scrollY 228, transparent 300..1064, present above 1136.
    expect(
      pillInterpolationRange({ anchorY: 1000, anchorHeight: 64, viewportHeight: 700, bandDp: 72 }),
    ).toEqual([228, 300, 1064, 1136]);
  });

  it("pill range is strictly increasing and null without geometry", () => {
    const range = pillInterpolationRange({
      anchorY: 100,
      anchorHeight: 48,
      viewportHeight: 700,
      bandDp: 32,
    });
    expect(range).toEqual([-632, -600, 148, 180]);
    expect(pillInterpolationRange({ anchorY: 100, viewportHeight: 0, bandDp: 72 })).toBeNull();
    expect(
      pillInterpolationRange({ anchorY: Number.NaN, viewportHeight: 700, bandDp: 72 }),
    ).toBeNull();
  });
});
