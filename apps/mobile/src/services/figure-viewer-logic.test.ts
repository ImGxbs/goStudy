import { describe, expect, it } from "vitest";

import {
  containRectInFrame,
  figureRectFromBox,
  fullscreenContainRect,
  isUsableOriginRect,
  originStillTrustworthy,
  rectTransform,
  resolveFigureViewerMotion,
  zoomInFraming,
} from "./figure-viewer-logic";

describe("contain rects", () => {
  it("contains a wide figure in the window with vertical letterbox", () => {
    // 400x800 window, 4:3 figure -> 400x300 centered vertically.
    expect(fullscreenContainRect(400, 800, 4 / 3)).toEqual({
      x: 0,
      y: 250,
      width: 400,
      height: 300,
    });
  });

  it("contains a tall figure with horizontal letterbox", () => {
    expect(fullscreenContainRect(400, 800, 0.4)).toEqual({
      x: 40,
      y: 0,
      width: 320,
      height: 800,
    });
  });

  it("finds the displayed figure inside a height-capped inline frame", () => {
    // Frame 360x180 (capped), figure 4:3 -> displayed 240x180 centered.
    expect(containRectInFrame({ x: 16, y: 100, width: 360, height: 180 }, 4 / 3)).toEqual({
      x: 76,
      y: 100,
      width: 240,
      height: 180,
    });
  });

  it("falls back to 4:3 for a broken aspect", () => {
    expect(fullscreenContainRect(400, 800, Number.NaN).height).toBe(300);
    expect(fullscreenContainRect(400, 800, 0).height).toBe(300);
  });
});

describe("origin trust", () => {
  const window = { width: 400, height: 800 };
  const origin = { x: 16, y: 200, width: 368, height: 276 };

  it("accepts a fully visible origin", () => {
    expect(isUsableOriginRect(origin, window.width, window.height)).toBe(true);
  });

  it("rejects unmeasurable, tiny and mostly-offscreen origins", () => {
    expect(isUsableOriginRect(null, window.width, window.height)).toBe(false);
    expect(isUsableOriginRect({ ...origin, width: 10 }, window.width, window.height)).toBe(false);
    expect(isUsableOriginRect({ ...origin, y: 760 }, window.width, window.height)).toBe(false);
    expect(isUsableOriginRect({ ...origin, y: -400 }, window.width, window.height)).toBe(false);
    expect(isUsableOriginRect({ ...origin, x: Number.NaN }, window.width, window.height)).toBe(
      false,
    );
  });

  it("accepts a partially visible origin that is at least half on screen", () => {
    expect(isUsableOriginRect({ ...origin, y: 650 }, window.width, window.height)).toBe(true);
  });

  it("trusts the origin at close only if it barely moved", () => {
    expect(originStillTrustworthy(origin, { ...origin, y: 210 }, window.width, window.height)).toBe(
      true,
    );
    expect(originStillTrustworthy(origin, { ...origin, y: 300 }, window.width, window.height)).toBe(
      false,
    );
    expect(
      originStillTrustworthy(origin, { ...origin, width: 200 }, window.width, window.height),
    ).toBe(false);
    expect(originStillTrustworthy(origin, null, window.width, window.height)).toBe(false);
    expect(originStillTrustworthy(null, origin, window.width, window.height)).toBe(false);
  });
});

describe("flight transform", () => {
  it("maps the dest-laid-out copy onto the origin rect", () => {
    const dest = fullscreenContainRect(400, 800, 4 / 3);
    const origin = { x: 76, y: 100, width: 240, height: 180 };
    const transform = rectTransform(origin, dest);
    expect(transform.scale).toBeCloseTo(0.6);
    expect(transform.translateX).toBe(76);
    expect(transform.translateY).toBe(-150);
    // Visual rect: dest top-left + translate, size * scale.
    expect(dest.x + transform.translateX).toBe(origin.x);
    expect(dest.y + transform.translateY).toBe(origin.y);
    expect(dest.width * transform.scale).toBeCloseTo(origin.width);
    expect(dest.height * transform.scale).toBeCloseTo(origin.height);
  });

  it("is identity at the dest rect", () => {
    const dest = fullscreenContainRect(400, 800, 4 / 3);
    expect(rectTransform(dest, dest)).toEqual({ translateX: 0, translateY: 0, scale: 1 });
  });
});

describe("focal double-tap zoom framing", () => {
  // Window 400x800, 4:3 figure: dest 400x300 at y=250.
  it("keeps the tapped point fixed when unclamped", () => {
    const framing = zoomInFraming(400, 800, 4 / 3, 200, 400);
    // Zoomed figure 1000x750; center tap stays centered.
    expect(framing.rect).toEqual({ x: -300, y: 25, width: 1000, height: 750 });
    const fractionX = (200 - framing.rect.x) / framing.rect.width;
    const fractionY = (400 - framing.rect.y) / framing.rect.height;
    expect(fractionX).toBeCloseTo(0.5);
    expect(fractionY).toBeCloseTo(0.5);
  });

  it("clamps at the figure corner instead of leaving a gap", () => {
    const framing = zoomInFraming(400, 800, 4 / 3, 0, 250);
    // Ideal top-left would be (0, 250); clamped so the zoomed
    // figure still covers the viewport width and centers short axes.
    expect(framing.rect.x).toBe(0);
    expect(framing.rect.y).toBe(25);
  });

  it("scroll offsets reproduce the framing in the layout box", () => {
    const framing = zoomInFraming(400, 800, 4 / 3, 300, 475);
    // Box is 1000x2000; figure inset inside it:
    const insetX = (1000 - framing.rect.width) / 2;
    const insetY = (2000 - framing.rect.height) / 2;
    expect(insetX - framing.scrollX).toBeCloseTo(framing.rect.x);
    expect(insetY - framing.scrollY).toBeCloseTo(framing.rect.y);
    // Offsets stay inside the scrollable range on both axes.
    expect(framing.scrollX).toBeGreaterThanOrEqual(0);
    expect(framing.scrollX).toBeLessThanOrEqual(600);
    expect(framing.scrollY).toBeGreaterThanOrEqual(0);
    expect(framing.scrollY).toBeLessThanOrEqual(1200);
  });

  it("anchors letterbox taps to the nearest figure edge", () => {
    const framing = zoomInFraming(400, 800, 4 / 3, 200, 100);
    expect(framing.rect.y).toBe(25);
    expect(Number.isFinite(framing.scrollY)).toBe(true);
  });
});

describe("figure rect from measured box", () => {
  it("derives the panned zoomed figure rect", () => {
    // Box 1000x2000 scrolled by (300, 600): box top-left (-300,-600).
    const rect = figureRectFromBox(
      { x: -300, y: -600, width: 1000, height: 2000 },
      400,
      800,
      4 / 3,
      2.5,
    );
    expect(rect).toEqual({ x: -300, y: 25, width: 1000, height: 750 });
  });

  it("rejects a box that does not match the layout size", () => {
    expect(
      figureRectFromBox({ x: 0, y: 0, width: 500, height: 1000 }, 400, 800, 4 / 3, 2.5),
    ).toBeNull();
  });
});

describe("per-theme motion (Pilot A3 table)", () => {
  const normal = { reducedMotion: false, lowEnd: false };

  it("One UI / initial voice", () => {
    const motion = resolveFigureViewerMotion("one-ui-dark", normal);
    expect(motion.openMs).toBe(320);
    expect(motion.openCurve).toBe("oneUi");
    expect(motion.backdropMs).toBe(256);
    expect(motion.zoomMs).toBe(280);
    expect(motion.zoomCurve).toBe("decelerate");
    expect(motion.closeMs).toBe(260);
    expect(resolveFigureViewerMotion("initial-dark", normal).openMs).toBe(320);
  });

  it("Liquid Glass voice: sheet curve, backdrop ready at 180ms", () => {
    const motion = resolveFigureViewerMotion("liquid-glass", normal);
    expect(motion.openMs).toBe(340);
    expect(motion.openCurve).toBe("sheet");
    expect(motion.backdropMs).toBe(180);
    expect(motion.closeBackdropMs).toBe(180);
    expect(motion.zoomMs).toBe(300);
    expect(motion.closeButtonInMs).toBe(180);
  });

  it("Material voice: emphasized container transform", () => {
    const motion = resolveFigureViewerMotion("material-light", normal);
    expect(motion.openMs).toBe(340);
    expect(motion.openCurve).toBe("emphasized");
    expect(motion.closeMs).toBe(280);
    expect(motion.closeCurve).toBe("accelerate");
    expect(motion.zoomCurve).toBe("emphasized");
  });

  it("Minimalist voice: shorter, standard curve, fade-only X", () => {
    const motion = resolveFigureViewerMotion("minimalist-dark", normal);
    expect(motion.openMs).toBe(260);
    expect(motion.openCurve).toBe("standard");
    expect(motion.closeMs).toBe(200);
    expect(motion.zoomMs).toBe(220);
    expect(motion.closeButtonRiseDp).toBe(0);
  });

  it("X enters at 55% of the flight and exits in 100ms", () => {
    const motion = resolveFigureViewerMotion("one-ui-dark", normal);
    expect(motion.closeButtonDelayFraction).toBe(0.55);
    expect(motion.closeButtonOutMs).toBe(100);
    expect(motion.fallbackFadeMs).toBe(160);
  });

  it("low-end shortens to 220/180/200 with fade-only X", () => {
    const motion = resolveFigureViewerMotion("material-dark", {
      reducedMotion: false,
      lowEnd: true,
    });
    expect(motion.openMs).toBe(220);
    expect(motion.closeMs).toBe(180);
    expect(motion.zoomMs).toBe(200);
    expect(motion.closeButtonRiseDp).toBe(0);
  });

  it("reduced motion collapses everything to a ≤80ms fade", () => {
    const motion = resolveFigureViewerMotion("liquid-glass", {
      reducedMotion: true,
      lowEnd: false,
    });
    expect(motion.openMs).toBeLessThanOrEqual(80);
    expect(motion.closeMs).toBeLessThanOrEqual(80);
    expect(motion.zoomMs).toBeLessThanOrEqual(80);
    expect(motion.fallbackFadeMs).toBeLessThanOrEqual(80);
    expect(motion.closeButtonRiseDp).toBe(0);
  });
});
