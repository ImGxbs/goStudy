import { describe, expect, it } from "vitest";

import {
  backdropOpacityAt,
  carouselCardAccessibilityLabel,
  carouselDepthAt,
  carouselDepthOutputs,
  carouselSnapRange,
  carouselThemeFamily,
  flightTransformAt,
  isUsableCarouselOriginRect,
  originFlightTransform,
  proportionalDurationMs,
  resolveCarouselDepth,
  resolveCarouselPress,
  resolveExpandedCloseMode,
  resolveExpandedFlightMotion,
  resolveExpandedOpenMode,
  snapAdjustedOriginRect,
} from "./carousel-motion-logic";

const NORMAL = { reducedMotion: false, lowEnd: false };
const STEP = 324; // 312dp card + 12 gap, typical phone container.

describe("carousel theme family", () => {
  it("maps every theme id to its pilot-table voice", () => {
    expect(carouselThemeFamily("initial-dark")).toBe("goStudy");
    expect(carouselThemeFamily("one-ui-dark")).toBe("oneUi");
    expect(carouselThemeFamily("one-ui-light")).toBe("oneUi");
    expect(carouselThemeFamily("liquid-glass")).toBe("liquidGlass");
    expect(carouselThemeFamily("liquid-glass-light")).toBe("liquidGlass");
    expect(carouselThemeFamily("material-dark")).toBe("material");
    expect(carouselThemeFamily("material-light")).toBe("material");
    expect(carouselThemeFamily("minimalist-dark")).toBe("minimalist");
    expect(carouselThemeFamily("something-else")).toBe("goStudy");
  });
});

describe("neighbor recede resolution", () => {
  it("uses the pilot table per theme", () => {
    expect(resolveCarouselDepth("initial-dark", NORMAL)).toEqual({
      mode: "full",
      neighborScale: 0.94,
      neighborOpacity: 0.7,
      neighborTranslateY: 6,
    });
    expect(resolveCarouselDepth("one-ui-dark", NORMAL).neighborScale).toBe(0.95);
    expect(resolveCarouselDepth("one-ui-dark", NORMAL).neighborOpacity).toBe(0.74);
    expect(resolveCarouselDepth("liquid-glass", NORMAL).neighborScale).toBe(0.96);
    expect(resolveCarouselDepth("liquid-glass", NORMAL).neighborOpacity).toBe(0.78);
    expect(resolveCarouselDepth("material-dark", NORMAL).neighborScale).toBe(0.95);
    expect(resolveCarouselDepth("material-dark", NORMAL).neighborOpacity).toBe(0.72);
    expect(resolveCarouselDepth("minimalist-dark", NORMAL).neighborScale).toBe(0.97);
    expect(resolveCarouselDepth("minimalist-dark", NORMAL).neighborOpacity).toBe(0.82);
  });

  it("low-end recedes by opacity only", () => {
    expect(resolveCarouselDepth("initial-dark", { reducedMotion: false, lowEnd: true })).toEqual({
      mode: "opacity-only",
      neighborScale: 1,
      neighborOpacity: 0.78,
      neighborTranslateY: 0,
    });
  });

  it("reduced motion keeps the row flat and wins over low-end", () => {
    const flat = { mode: "none", neighborScale: 1, neighborOpacity: 1, neighborTranslateY: 0 };
    expect(resolveCarouselDepth("initial-dark", { reducedMotion: true, lowEnd: false })).toEqual(
      flat,
    );
    expect(resolveCarouselDepth("initial-dark", { reducedMotion: true, lowEnd: true })).toEqual(
      flat,
    );
  });
});

describe("press per theme", () => {
  it("uses the theme press token, Minimalist opacity only", () => {
    expect(resolveCarouselPress("initial-dark", 0.97)).toEqual({ scale: 0.97, drop: true });
    expect(resolveCarouselPress("material-dark", 0.99)).toEqual({ scale: 0.99, drop: true });
    expect(resolveCarouselPress("minimalist-dark", 0.97)).toEqual({ scale: 1, drop: false });
    expect(resolveCarouselPress("initial-dark", Number.NaN)).toEqual({ scale: 0.97, drop: true });
  });
});

describe("recede interpolation ranges", () => {
  it("centers the input range on the card's snap point", () => {
    expect(carouselSnapRange(0, STEP)).toEqual([-STEP, 0, STEP]);
    expect(carouselSnapRange(2, STEP)).toEqual([STEP, 2 * STEP, 3 * STEP]);
    expect(carouselSnapRange(11, STEP)).toEqual([10 * STEP, 11 * STEP, 12 * STEP]);
  });

  it("sanitizes a degenerate step or index", () => {
    expect(carouselSnapRange(0, 0)).toEqual([-1, 0, 1]);
    expect(carouselSnapRange(-3, STEP)).toEqual([-STEP, 0, STEP]);
    expect(carouselSnapRange(1.9, STEP)).toEqual([0, STEP, 2 * STEP]);
  });

  it("outputs peak at the center and recede symmetrically", () => {
    const depth = resolveCarouselDepth("initial-dark", NORMAL);
    expect(carouselDepthOutputs(depth)).toEqual({
      scale: [0.94, 1, 0.94],
      opacity: [0.7, 1, 0.7],
      translateY: [6, 0, 6],
    });
  });

  it("is fully present on snap and fully receded one step away", () => {
    const depth = resolveCarouselDepth("initial-dark", NORMAL);
    expect(carouselDepthAt(2 * STEP, 2, STEP, depth)).toEqual({
      scale: 1,
      opacity: 1,
      translateY: 0,
    });
    for (const scrollX of [STEP, 3 * STEP]) {
      const at = carouselDepthAt(scrollX, 2, STEP, depth);
      expect(at.scale).toBeCloseTo(0.94);
      expect(at.opacity).toBeCloseTo(0.7);
      expect(at.translateY).toBeCloseTo(6);
    }
  });

  it("interpolates continuously halfway between snaps, no step", () => {
    const depth = resolveCarouselDepth("initial-dark", NORMAL);
    const half = carouselDepthAt(2 * STEP + STEP / 2, 2, STEP, depth);
    expect(half.scale).toBeCloseTo(0.97);
    expect(half.opacity).toBeCloseTo(0.85);
    expect(half.translateY).toBeCloseTo(3);
    // The neighbor rising into place mirrors the card leaving it.
    const neighbor = carouselDepthAt(2 * STEP + STEP / 2, 3, STEP, depth);
    expect(neighbor).toEqual(half);
    // Monotonic between the snap points.
    const quarter = carouselDepthAt(2 * STEP + STEP / 4, 2, STEP, depth);
    expect(quarter.scale).toBeGreaterThan(half.scale);
    expect(quarter.opacity).toBeGreaterThan(half.opacity);
  });

  it("clamps beyond one step instead of receding forever", () => {
    const depth = resolveCarouselDepth("initial-dark", NORMAL);
    expect(carouselDepthAt(9 * STEP, 2, STEP, depth).scale).toBeCloseTo(0.94);
    expect(carouselDepthAt(-4 * STEP, 2, STEP, depth).opacity).toBeCloseTo(0.7);
  });

  it("low-end and reduced values never scale or shift", () => {
    const lowEnd = resolveCarouselDepth("initial-dark", { reducedMotion: false, lowEnd: true });
    const at = carouselDepthAt(STEP, 0, STEP, lowEnd);
    expect(at).toEqual({ scale: 1, opacity: 0.78, translateY: 0 });
    const reduced = resolveCarouselDepth("initial-dark", { reducedMotion: true, lowEnd: false });
    expect(carouselDepthAt(STEP, 0, STEP, reduced)).toEqual({
      scale: 1,
      opacity: 1,
      translateY: 0,
    });
  });
});

describe("origin rect trust", () => {
  const window = { width: 412, height: 915 };

  it("accepts a measured carousel card, even a mostly-offscreen peek", () => {
    expect(
      isUsableCarouselOriginRect(
        { x: 16, y: 300, width: 312, height: 148 },
        window.width,
        window.height,
      ),
    ).toBe(true);
    // Neighbor peek at the right edge: center offscreen, still real.
    expect(
      isUsableCarouselOriginRect(
        { x: 340, y: 300, width: 312, height: 148 },
        window.width,
        window.height,
      ),
    ).toBe(true);
  });

  it("rejects missing, degenerate or fully offscreen rects", () => {
    expect(isUsableCarouselOriginRect(null, window.width, window.height)).toBe(false);
    expect(isUsableCarouselOriginRect(undefined, window.width, window.height)).toBe(false);
    expect(
      isUsableCarouselOriginRect(
        { x: 0, y: 0, width: 0, height: 148 },
        window.width,
        window.height,
      ),
    ).toBe(false);
    expect(
      isUsableCarouselOriginRect(
        { x: Number.NaN, y: 0, width: 312, height: 148 },
        window.width,
        window.height,
      ),
    ).toBe(false);
    expect(
      isUsableCarouselOriginRect(
        { x: 900, y: 300, width: 312, height: 148 },
        window.width,
        window.height,
      ),
    ).toBe(false);
    expect(
      isUsableCarouselOriginRect({ x: 16, y: 300, width: 312, height: 148 }, 0, window.height),
    ).toBe(false);
  });
});

describe("flight rect math", () => {
  const origin = { x: 16, y: 300, width: 312, height: 148 };
  const finalRect = { x: 16, y: 200, width: 380, height: 513 };

  it("places the expanded card exactly over the origin at progress 0", () => {
    const flight = originFlightTransform(origin, finalRect);
    expect(flight).not.toBeNull();
    if (!flight) return;
    const at = flightTransformAt(flight, 0);
    // Reconstruct the rendered rect from center + scaled size.
    const centerX = finalRect.x + finalRect.width / 2 + at.translateX;
    const centerY = finalRect.y + finalRect.height / 2 + at.translateY;
    expect(centerX - (finalRect.width * at.scaleX) / 2).toBeCloseTo(origin.x);
    expect(centerY - (finalRect.height * at.scaleY) / 2).toBeCloseTo(origin.y);
    expect(finalRect.width * at.scaleX).toBeCloseTo(origin.width);
    expect(finalRect.height * at.scaleY).toBeCloseTo(origin.height);
  });

  it("is identity at progress 1 and halfway at 0.5", () => {
    const flight = originFlightTransform(origin, finalRect);
    if (!flight) throw new Error("flight");
    expect(flightTransformAt(flight, 1)).toEqual({
      translateX: 0,
      translateY: 0,
      scaleX: 1,
      scaleY: 1,
    });
    const half = flightTransformAt(flight, 0.5);
    expect(half.translateX).toBeCloseTo(flight.translateX / 2);
    expect(half.scaleX).toBeCloseTo((flight.scaleX + 1) / 2);
    expect(half.scaleY).toBeCloseTo((flight.scaleY + 1) / 2);
  });

  it("lets a spring overshoot past the final rect instead of clamping", () => {
    const flight = originFlightTransform(origin, finalRect);
    if (!flight) throw new Error("flight");
    const over = flightTransformAt(flight, 1.05);
    expect(over.scaleX).toBeGreaterThan(1);
    expect(Math.sign(over.translateY)).toBe(-Math.sign(flight.translateY));
  });

  it("rejects degenerate rects", () => {
    expect(originFlightTransform({ ...origin, width: 0 }, finalRect)).toBeNull();
    expect(originFlightTransform(origin, { ...finalRect, height: 0 })).toBeNull();
    expect(originFlightTransform({ ...origin, x: Number.POSITIVE_INFINITY }, finalRect)).toBeNull();
  });

  it("adjusts a mid-slide origin to the snap resting position", () => {
    // Row 40dp short of card 2's snap, still sliding: the card
    // will rest 40dp further left under the modal.
    const adjusted = snapAdjustedOriginRect(origin, 2 * STEP - 40, STEP);
    expect(adjusted.x).toBe(origin.x - 40);
    expect(adjusted.y).toBe(origin.y);
    // Already on snap: unchanged. Past halfway: next snap wins.
    expect(snapAdjustedOriginRect(origin, 2 * STEP, STEP).x).toBe(origin.x);
    expect(snapAdjustedOriginRect(origin, 2 * STEP + STEP / 2 + 10, STEP).x).toBe(
      origin.x - (STEP / 2 - 10),
    );
    expect(snapAdjustedOriginRect(origin, Number.NaN, STEP)).toEqual(origin);
  });
});

describe("open/close mode decisions", () => {
  it("flies from an origin, centers without one, fades when reduced", () => {
    expect(resolveExpandedOpenMode({ hasOrigin: true, reducedMotion: false })).toBe("flight");
    expect(resolveExpandedOpenMode({ hasOrigin: false, reducedMotion: false })).toBe(
      "center-scale",
    );
    expect(resolveExpandedOpenMode({ hasOrigin: true, reducedMotion: true })).toBe("fade");
  });

  it("returns to the origin card only while it is still on top in the row", () => {
    const base = { hasOrigin: true, graded: false, navigatedAway: false, reducedMotion: false };
    expect(resolveExpandedCloseMode(base)).toBe("return");
    // Close after a note: the card leaves the row — fade center.
    expect(resolveExpandedCloseMode({ ...base, graded: true })).toBe("fade-center");
    expect(resolveExpandedCloseMode({ ...base, navigatedAway: true })).toBe("fade-center");
    expect(resolveExpandedCloseMode({ ...base, reducedMotion: true })).toBe("fade-center");
    expect(resolveExpandedCloseMode({ ...base, hasOrigin: false })).toBe("center-scale");
    expect(
      resolveExpandedCloseMode({
        hasOrigin: false,
        graded: true,
        navigatedAway: false,
        reducedMotion: false,
      }),
    ).toBe("fade-center");
  });
});

describe("flight motion per theme", () => {
  it("matches the pilot table", () => {
    expect(resolveExpandedFlightMotion("initial-dark", NORMAL)).toEqual({
      family: "goStudy",
      open: { kind: "spring", spring: "gentle", nominalMs: 300 },
      close: { kind: "timing", durationMs: 220, curve: "accelerate", nominalMs: 220 },
    });
    expect(resolveExpandedFlightMotion("one-ui-dark", NORMAL).open).toEqual({
      kind: "timing",
      durationMs: 300,
      curve: "oneUi",
      nominalMs: 300,
    });
    expect(resolveExpandedFlightMotion("one-ui-dark", NORMAL).close).toMatchObject({
      durationMs: 200,
      curve: "accelerate",
    });
    expect(resolveExpandedFlightMotion("liquid-glass", NORMAL).open).toMatchObject({
      durationMs: 300,
      curve: "sheet",
    });
    expect(resolveExpandedFlightMotion("liquid-glass", NORMAL).close).toMatchObject({
      durationMs: 180,
    });
    expect(resolveExpandedFlightMotion("material-dark", NORMAL).open).toEqual({
      kind: "spring",
      spring: "spatialDefault",
      nominalMs: 300,
    });
    expect(resolveExpandedFlightMotion("material-dark", NORMAL).close).toEqual({
      kind: "spring",
      spring: "spatialFast",
      nominalMs: 200,
    });
    expect(resolveExpandedFlightMotion("minimalist-dark", NORMAL).open).toMatchObject({
      durationMs: 220,
      curve: "standard",
    });
    expect(resolveExpandedFlightMotion("minimalist-dark", NORMAL).close).toMatchObject({
      durationMs: 160,
      curve: "standard",
    });
  });

  it("closing is never slower than opening", () => {
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      const motion = resolveExpandedFlightMotion(themeId, NORMAL);
      expect(motion.close.nominalMs).toBeLessThanOrEqual(motion.open.nominalMs);
    }
  });

  it("low-end swaps springs for 200/160ms timing on the theme curve", () => {
    const lowEnd = { reducedMotion: false, lowEnd: true };
    expect(resolveExpandedFlightMotion("initial-dark", lowEnd).open).toEqual({
      kind: "timing",
      durationMs: 200,
      curve: "decelerate",
      nominalMs: 200,
    });
    expect(resolveExpandedFlightMotion("material-dark", lowEnd).close).toEqual({
      kind: "timing",
      durationMs: 160,
      curve: "accelerate",
      nominalMs: 160,
    });
    expect(resolveExpandedFlightMotion("liquid-glass", lowEnd).open).toMatchObject({
      curve: "sheet",
    });
    expect(resolveExpandedFlightMotion("minimalist-dark", lowEnd).close).toMatchObject({
      curve: "standard",
    });
  });

  it("reduced motion is an 80ms fade both ways and wins over low-end", () => {
    for (const options of [
      { reducedMotion: true, lowEnd: false },
      { reducedMotion: true, lowEnd: true },
    ]) {
      const motion = resolveExpandedFlightMotion("material-dark", options);
      expect(motion.open).toMatchObject({ kind: "timing", durationMs: 80 });
      expect(motion.close).toMatchObject({ kind: "timing", durationMs: 80 });
    }
  });
});

describe("interruptible retargeting", () => {
  it("scales duration with remaining travel", () => {
    expect(proportionalDurationMs(220, 1, 0)).toBe(220);
    expect(proportionalDurationMs(220, 0.5, 0)).toBe(110);
    expect(proportionalDurationMs(300, 0.25, 1)).toBe(225);
    expect(proportionalDurationMs(80, 0.5, 0)).toBe(40);
  });

  it("zero travel finishes at once; overshoot still travels", () => {
    expect(proportionalDurationMs(220, 0, 0)).toBe(0);
    expect(proportionalDurationMs(220, 1.04, 0)).toBeGreaterThan(220);
    expect(proportionalDurationMs(0, 1, 0)).toBe(0);
  });

  it("backdrop opacity clamps spring overshoot", () => {
    expect(backdropOpacityAt(0)).toBe(0);
    expect(backdropOpacityAt(0.5)).toBe(0.5);
    expect(backdropOpacityAt(1.08)).toBe(1);
    expect(backdropOpacityAt(-0.2)).toBe(0);
  });
});

describe("carousel accessibility label", () => {
  it("announces subject, position and the expand action", () => {
    expect(carouselCardAccessibilityLabel("Matemática", "3 de 12", "Toque para expandir")).toBe(
      "Matemática. 3 de 12. Toque para expandir",
    );
    expect(carouselCardAccessibilityLabel("Matemática", "", "Toque para expandir")).toBe(
      "Matemática. Toque para expandir",
    );
  });
});
