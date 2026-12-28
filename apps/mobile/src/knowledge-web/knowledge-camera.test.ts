import { describe, expect, it } from "vitest";
import {
  cameraFlightDistance,
  centeredFocusView,
  clampKnowledgeView,
  flightDurationMs,
  focusScaleFor,
  isElasticView,
  knowledgeCameraVoiceFor,
  labelCounterScaleRanges,
  labelFontSizeForScale,
  labelZoomOpacity,
  labelZoomOpacityRanges,
  panViewByRaw,
  rawViewFromRubberBand,
  resolveKnowledgeCameraMotion,
  rubberBandView,
  zoomViewAtPointRaw,
  RUBBER_BAND_FACTOR,
  type KnowledgeViewTransform,
} from "./knowledge-logic";

/* Pilot C2 camera: elastic border, centered focus, continuous
 * labels/dim decisions, distance duration and theme voice. */
const layout = { width: 600, height: 800 };
const VW = 360;
const VH = 520;
const options = { minScale: 0.5, maxScale: 2.2 };

describe("knowledge camera rubber band", () => {
  it("is the identity inside the limits", () => {
    const view = { scale: 1, x: -100, y: -100 };
    expect(rubberBandView(view, layout, VW, VH, options)).toEqual(view);
    expect(isElasticView(view, layout, VW, VH, options)).toBe(false);
  });

  it("shows ~35% of the pan excess past each border", () => {
    expect(RUBBER_BAND_FACTOR).toBe(0.35);
    // x range at scale 1 is [-240, 0], y range is [-280, 0].
    expect(rubberBandView({ scale: 1, x: 100, y: 40 }, layout, VW, VH, options)).toEqual({
      scale: 1,
      x: 35,
      y: 14,
    });
    expect(rubberBandView({ scale: 1, x: -340, y: -380 }, layout, VW, VH, options)).toEqual({
      scale: 1,
      x: -275,
      y: -315,
    });
  });

  it("resists pinch past max/min scale equivalently", () => {
    const over = rubberBandView({ scale: 3.2, x: -500, y: -500 }, layout, VW, VH, options);
    expect(over.scale).toBeCloseTo(2.2 + 1.0 * 0.35);
    expect(over.x).toBe(-500);
    const under = rubberBandView({ scale: 0.3, x: 51, y: 88 }, layout, VW, VH, options);
    expect(under.scale).toBeCloseTo(0.5 - 0.2 * 0.35);
    // Smaller than the viewport at the elastic scale: centered.
    expect(under.x).toBeCloseTo((VW - layout.width * under.scale) / 2);
    expect(under.y).toBeCloseTo((VH - layout.height * under.scale) / 2);
  });

  it("inverts exactly, so a mid-flight grab never jumps", () => {
    const raws: KnowledgeViewTransform[] = [
      { scale: 1, x: -100, y: -100 },
      { scale: 1, x: 160, y: -420 },
      { scale: 3.4, x: -900, y: 120 },
      { scale: 0.25, x: 200, y: -60 },
    ];
    for (const raw of raws) {
      const shown = rubberBandView(raw, layout, VW, VH, options);
      const back = rawViewFromRubberBand(shown, layout, VW, VH, options);
      expect(back.scale).toBeCloseTo(raw.scale, 9);
      expect(back.x).toBeCloseTo(raw.x, 7);
      expect(back.y).toBeCloseTo(raw.y, 7);
      expect(isElasticView(shown, layout, VW, VH, options)).toBe(
        JSON.stringify(raw) !== JSON.stringify(raws[0]),
      );
    }
  });

  it("commits always inside the limits (elasticity is visual only)", () => {
    const raws: KnowledgeViewTransform[] = [
      { scale: 1, x: 500, y: 500 },
      { scale: 1, x: -900, y: -1200 },
      { scale: 4, x: 300, y: -3000 },
      { scale: 0.1, x: -400, y: 900 },
    ];
    for (const raw of raws) {
      const shown = rubberBandView(raw, layout, VW, VH, options);
      const committed = clampKnowledgeView(shown, layout, VW, VH, options);
      expect(committed.scale).toBeGreaterThanOrEqual(options.minScale);
      expect(committed.scale).toBeLessThanOrEqual(options.maxScale);
      expect(committed).toEqual(clampKnowledgeView(raw, layout, VW, VH, options));
      expect(isElasticView(committed, layout, VW, VH, options)).toBe(false);
    }
  });

  it("raw gesture camera accumulates unclamped, focal point pinned", () => {
    const start = { scale: 1, x: -100, y: -100 };
    const focal = { x: 180, y: 260 };
    const zoomed = zoomViewAtPointRaw(start, focal, 1.1);
    expect(zoomed.scale).toBeCloseTo(1.1);
    const world = { x: (focal.x - start.x) / start.scale, y: (focal.y - start.y) / start.scale };
    expect(zoomed.x + world.x * zoomed.scale).toBeCloseTo(focal.x);
    expect(zoomed.y + world.y * zoomed.scale).toBeCloseTo(focal.y);
    // A wild ratio is tamed exactly like the clamped zoom.
    expect(zoomViewAtPointRaw(start, focal, 9).scale).toBeCloseTo(1.35);
    expect(panViewByRaw(start, 500, -500)).toEqual({ scale: 1, x: 400, y: -600 });
  });
});

describe("knowledge camera focus", () => {
  it("centers the tapped node at neighborhood scale", () => {
    const view = centeredFocusView({ x: 200, y: 300 }, 1.2, VW, VH);
    expect(view).toEqual({ scale: 1.2, x: -60, y: -100 });
    expect(view.x + 200 * view.scale).toBe(VW / 2);
    expect(view.y + 300 * view.scale).toBe(VH / 2);
  });

  it("focus scale: neighborhood when tighter, capped at 1.2, never looser than fit", () => {
    expect(focusScaleFor(0.8, 1.0)).toBe(1.0);
    expect(focusScaleFor(0.8, 0.6)).toBe(0.8);
    expect(focusScaleFor(0.8, 1.5)).toBe(1.2);
    expect(focusScaleFor(0.8, null)).toBe(0.8);
  });
});

describe("knowledge camera continuous labels", () => {
  it("label opacity is a continuous function of live zoom per ring", () => {
    expect(labelZoomOpacity(0, 0.4)).toBe(1);
    expect(labelZoomOpacity(0, 2.2)).toBe(1);
    expect(labelZoomOpacity(1, 0.55)).toBe(0);
    expect(labelZoomOpacity(1, 0.775)).toBeCloseTo(0.5);
    expect(labelZoomOpacity(1, 1.0)).toBe(1);
    expect(labelZoomOpacity(1, 0.3)).toBe(0);
    expect(labelZoomOpacity(1, 1.6)).toBe(1);
    expect(labelZoomOpacity(2, 0.95)).toBe(0);
    expect(labelZoomOpacity(2, 1.175)).toBeCloseTo(0.5);
    expect(labelZoomOpacity(2, 1.4)).toBe(1);
    for (const ring of [1, 2] as const) {
      let previous = -1;
      for (let scale = 0.3; scale <= 2.2; scale += 0.05) {
        const value = labelZoomOpacity(ring, scale);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    }
  });

  it("interpolation ranges agree with the opacity function", () => {
    for (const ring of [0, 1, 2] as const) {
      const ranges = labelZoomOpacityRanges(ring);
      ranges.inputRange.forEach((scale, index) => {
        expect(ranges.outputRange[index]).toBeCloseTo(labelZoomOpacity(ring, scale));
      });
    }
  });

  it("counter-scale keeps ~11.5dp labels with no jump at commit", () => {
    expect(labelFontSizeForScale(1)).toBe(11.5);
    expect(labelFontSizeForScale(0.5)).toBe(17);
    expect(labelFontSizeForScale(2)).toBe(10.5);
    const committed = 0.83;
    const ranges = labelCounterScaleRanges(committed);
    const atCommit = ranges.inputRange.indexOf(committed);
    expect(atCommit).toBeGreaterThanOrEqual(0);
    expect(ranges.outputRange[atCommit]).toBe(1);
    // Zooming in shrinks the rendered label, zooming out grows it.
    expect(ranges.outputRange[0]).toBeGreaterThan(1);
    expect(ranges.outputRange[ranges.outputRange.length - 1]).toBeLessThan(1);
    for (let index = 1; index < ranges.inputRange.length; index += 1)
      expect(ranges.inputRange[index]).toBeGreaterThan(ranges.inputRange[index - 1]!);
  });
});

describe("knowledge camera duration and voice", () => {
  it("flight distance counts translation plus scale travel", () => {
    const from = { scale: 1, x: 0, y: 0 };
    expect(cameraFlightDistance(from, from)).toBe(0);
    expect(cameraFlightDistance(from, { scale: 1, x: 3, y: 4 })).toBe(5);
    expect(cameraFlightDistance(from, { scale: 2, x: 0, y: 0 })).toBeCloseTo(Math.log(2) * 260);
  });

  it("timing duration grows with distance inside the band", () => {
    const band = { minMs: 240, baseMs: 340, maxMs: 420 };
    expect(flightDurationMs(band, 0)).toBe(240);
    expect(flightDurationMs(band, 265)).toBe(340);
    expect(flightDurationMs(band, 500)).toBe(420);
    expect(flightDurationMs(band, 5000)).toBe(420);
    let previous = -1;
    for (let distance = 0; distance <= 600; distance += 25) {
      const ms = flightDurationMs(band, distance);
      expect(ms).toBeGreaterThanOrEqual(previous);
      previous = ms;
    }
  });

  it("voice is read from the theme id family", () => {
    expect(knowledgeCameraVoiceFor("initial-dark")).toBe("gostudy");
    expect(knowledgeCameraVoiceFor("one-ui-dark")).toBe("oneui");
    expect(knowledgeCameraVoiceFor("one-ui-light")).toBe("oneui");
    expect(knowledgeCameraVoiceFor("liquid-glass")).toBe("liquid-glass");
    expect(knowledgeCameraVoiceFor("liquid-glass-light")).toBe("liquid-glass");
    expect(knowledgeCameraVoiceFor("material-dark")).toBe("material");
    expect(knowledgeCameraVoiceFor("material-light")).toBe("material");
    expect(knowledgeCameraVoiceFor("minimalist-dark")).toBe("minimalist");
    expect(knowledgeCameraVoiceFor("minimalist-light")).toBe("minimalist");
  });

  it("full voice per theme and move kind", () => {
    const full = { reducedMotion: false, lowEnd: false };
    const gostudy = resolveKnowledgeCameraMotion("initial-dark", "flight", full);
    expect(gostudy).toMatchObject({ driver: "spring", spring: "gentle", continuousDim: true });
    expect(resolveKnowledgeCameraMotion("initial-dark", "return", full).spring).toBe("gentle");
    expect(resolveKnowledgeCameraMotion("initial-dark", "inertia", full).spring).toBe("gentle");

    const oneUi = resolveKnowledgeCameraMotion("one-ui-dark", "flight", full);
    expect(oneUi).toMatchObject({ driver: "timing", curve: "oneUi" });
    expect(oneUi.duration).toEqual({ minMs: 240, baseMs: 340, maxMs: 420 });
    expect(resolveKnowledgeCameraMotion("one-ui-dark", "return", full).duration?.baseMs).toBe(260);

    const glass = resolveKnowledgeCameraMotion("liquid-glass", "flight", full);
    expect(glass).toMatchObject({ driver: "timing", curve: "sheet" });
    expect(glass.duration?.baseMs).toBe(320);
    expect(resolveKnowledgeCameraMotion("liquid-glass", "return", full)).toMatchObject({
      driver: "spring",
      spring: "returnSpring",
    });
    expect(resolveKnowledgeCameraMotion("liquid-glass", "inertia", full).spring).toBe(
      "returnSpring",
    );

    const material = resolveKnowledgeCameraMotion("material-dark", "flight", full);
    expect(material).toMatchObject({
      driver: "spring",
      spring: "spatialDefault",
      effectsSpring: "effectsDefault",
    });
    expect(resolveKnowledgeCameraMotion("material-dark", "return", full).spring).toBe(
      "spatialFast",
    );
    expect(resolveKnowledgeCameraMotion("material-dark", "inertia", full).spring).toBe(
      "spatialDefault",
    );

    const minimalist = resolveKnowledgeCameraMotion("minimalist-dark", "flight", full);
    expect(minimalist).toMatchObject({ driver: "timing", curve: "standard", spring: null });
    expect(minimalist.duration?.baseMs).toBe(220);
    expect(resolveKnowledgeCameraMotion("minimalist-dark", "return", full).duration?.baseMs).toBe(
      180,
    );
  });

  it("low-end: 200ms flight / 160ms return, elastic kept, no continuous dim/labels", () => {
    const low = { reducedMotion: false, lowEnd: true };
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      const flight = resolveKnowledgeCameraMotion(themeId, "flight", low);
      expect(flight).toMatchObject({
        driver: "timing",
        elastic: true,
        continuousDim: false,
        continuousLabels: false,
      });
      expect(flight.duration?.baseMs).toBe(200);
      expect(resolveKnowledgeCameraMotion(themeId, "inertia", low).duration?.baseMs).toBe(200);
      expect(resolveKnowledgeCameraMotion(themeId, "return", low).duration?.baseMs).toBe(160);
    }
    expect(resolveKnowledgeCameraMotion("liquid-glass", "flight", low).curve).toBe("sheet");
    expect(resolveKnowledgeCameraMotion("material-dark", "flight", low).curve).toBe("emphasized");
    expect(resolveKnowledgeCameraMotion("minimalist-dark", "flight", low).curve).toBe("standard");
  });

  it("reduced motion wins over low-end: 80ms fade, no elastic, settled dim/labels", () => {
    const reduced = resolveKnowledgeCameraMotion("material-dark", "inertia", {
      reducedMotion: true,
      lowEnd: true,
    });
    expect(reduced).toMatchObject({
      driver: "timing",
      elastic: false,
      continuousDim: false,
      continuousLabels: false,
      reduced: true,
    });
    expect(reduced.duration).toEqual({ minMs: 80, baseMs: 80, maxMs: 80 });
  });
});
