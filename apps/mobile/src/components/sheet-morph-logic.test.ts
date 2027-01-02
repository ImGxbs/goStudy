import { describe, expect, it } from "vitest";

import { themes } from "@study-platform/theme";

import { resolveSheetMotion } from "../motion-logic";
import {
  islandDematerialize,
  morphDragCloseFinishMs,
  morphDragRestThresholds,
  morphReturnVelocity,
  morphSpringFinishMs,
  morphSpringSettleMs,
  sanitizeSheetOrigin,
  sheetCheapMaterialActive,
  sheetExpandedActive,
  sheetInternalScrollActive,
  sheetMorphContentLayout,
  sheetMorphTransform,
  springZeta,
  SHEET_INTERNAL_SCROLL_QUIET_MS,
  SHEET_MORPH_MAX_MS,
  SHEET_MORPH_MIN_MS,
  SHEET_MORPH_MIN_SCALE,
} from "./sheet-morph-logic";

/**
 * Pilot P3 sheet morph: origin geometry, spring band per theme,
 * gesture velocity into the return, island dematerialize and
 * the cheap-material rule. Component wiring is pinned by the
 * glass-sheet component test; device feel is Gabriel's verdict.
 */

const WINDOW = { width: 412, height: 915 };

describe("sanitizeSheetOrigin", () => {
  it("keeps a real card rect untouched", () => {
    const origin = { x: 20, y: 300, width: 372, height: 96 };
    expect(sanitizeSheetOrigin(origin, WINDOW)).toEqual(origin);
  });

  it("rejects degenerate, non-finite and mostly off-screen rects", () => {
    expect(sanitizeSheetOrigin(null, WINDOW)).toBeNull();
    expect(sanitizeSheetOrigin(undefined, WINDOW)).toBeNull();
    expect(sanitizeSheetOrigin({ x: 0, y: 0, width: 0, height: 96 }, WINDOW)).toBeNull();
    expect(sanitizeSheetOrigin({ x: 0, y: 0, width: 372, height: 10 }, WINDOW)).toBeNull();
    expect(sanitizeSheetOrigin({ x: Number.NaN, y: 0, width: 372, height: 96 }, WINDOW)).toBeNull();
    // Card scrolled almost entirely above the window.
    expect(sanitizeSheetOrigin({ x: 20, y: -90, width: 372, height: 96 }, WINDOW)).toBeNull();
    expect(sanitizeSheetOrigin({ x: 400, y: 300, width: 372, height: 96 }, WINDOW)).toBeNull();
  });

  it("clamps a partially off-screen card into the window", () => {
    const clamped = sanitizeSheetOrigin({ x: 20, y: -30, width: 372, height: 96 }, WINDOW);
    expect(clamped).toEqual({ x: 20, y: 0, width: 372, height: 96 });
  });
});

describe("sheetMorphTransform", () => {
  it("at progress 0 the shell visual rect IS the origin rect", () => {
    const origin = { x: 20, y: 300, width: 372, height: 96 };
    const sheetHeight = 520;
    const morph = sheetMorphTransform({
      origin,
      windowWidth: WINDOW.width,
      windowHeight: WINDOW.height,
      sheetHeight,
    });
    // Rest center + translate = origin center; scaled size = origin size.
    const centerX = WINDOW.width / 2 + morph.translateX;
    const centerY = WINDOW.height - sheetHeight / 2 + morph.translateY;
    expect(centerX).toBeCloseTo(origin.x + origin.width / 2);
    expect(centerY).toBeCloseTo(origin.y + origin.height / 2);
    expect(WINDOW.width * morph.scaleX).toBeCloseTo(origin.width);
    expect(sheetHeight * morph.scaleY).toBeCloseTo(origin.height);
  });

  it("never scale(0), even for a tiny origin in a tall sheet", () => {
    const morph = sheetMorphTransform({
      origin: { x: 180, y: 800, width: 48, height: 24 },
      windowWidth: WINDOW.width,
      windowHeight: WINDOW.height,
      sheetHeight: 860,
    });
    expect(morph.scaleX).toBeGreaterThanOrEqual(SHEET_MORPH_MIN_SCALE);
    expect(morph.scaleY).toBe(SHEET_MORPH_MIN_SCALE);
    expect(morph.scaleX).toBeLessThanOrEqual(1);
    expect(morph.scaleY).toBeLessThanOrEqual(1);
  });
});

describe("morph spring band per theme (300-420ms, slight overshoot)", () => {
  it("every theme settles inside the sheet band", () => {
    for (const theme of themes) {
      const settle = morphSpringSettleMs(theme.motion.sheet.morphSpring);
      expect(settle, theme.id).toBeGreaterThanOrEqual(SHEET_MORPH_MIN_MS);
      expect(settle, theme.id).toBeLessThanOrEqual(SHEET_MORPH_MAX_MS);
    }
  });

  it("actually finishes inside the band with the real rest thresholds (ODE)", () => {
    // Regression: the settle estimate above was in band while
    // the spring's rest thresholds (0.002/0.02) finished at
    // 557-612ms — veil blocking touches after the sheet was
    // visually gone, refraction lighting ~580ms into the open.
    // Simulate RN's closed-form spring ODE with the thresholds
    // glass-sheet really passes, entrance and return from rest.
    for (const theme of themes) {
      const spring = theme.motion.sheet.morphSpring;
      const open = morphSpringFinishMs(spring);
      expect(open, `${theme.id} open`).toBeGreaterThanOrEqual(SHEET_MORPH_MIN_MS);
      expect(open, `${theme.id} open`).toBeLessThanOrEqual(SHEET_MORPH_MAX_MS);
      const close = morphSpringFinishMs(spring, { from: 1, to: 0 });
      expect(close, `${theme.id} close`).toBeGreaterThanOrEqual(SHEET_MORPH_MIN_MS);
      expect(close, `${theme.id} close`).toBeLessThanOrEqual(SHEET_MORPH_MAX_MS);
      // A flick's velocity entering the return only helps it
      // finish sooner, never later than the from-rest return.
      const flick = morphSpringFinishMs(spring, {
        from: 1,
        to: 0,
        velocity: morphReturnVelocity({ vy: 2, travelDp: 400 }),
      });
      expect(flick, `${theme.id} flick`).toBeLessThanOrEqual(close);
    }
  });

  it("voiced per theme: underdamped, never bouncy, never ease-in dead", () => {
    for (const theme of themes) {
      const zeta = springZeta(theme.motion.sheet.morphSpring);
      expect(zeta, theme.id).toBeGreaterThan(0.7);
      expect(zeta, theme.id).toBeLessThan(0.9);
    }
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    // Liquid Glass calmer than goStudy/One UI; Material spatial.
    expect(springZeta(byId.get("liquid-glass")!.motion.sheet.morphSpring)).toBeGreaterThan(
      springZeta(byId.get("initial-dark")!.motion.sheet.morphSpring),
    );
  });

  it("resolveSheetMotion: spring with origin, timing low-end, none otherwise", () => {
    for (const theme of themes) {
      const morph = resolveSheetMotion(theme.motion, {
        reducedMotion: false,
        hasOrigin: true,
      });
      expect(morph.morphMode, theme.id).toBe("spring");
      expect(morph.morphSpring).toBe(theme.motion.sheet.morphSpring);

      const lowEnd = resolveSheetMotion(theme.motion, {
        reducedMotion: false,
        lowEnd: true,
        hasOrigin: true,
      });
      expect(lowEnd.morphMode, theme.id).toBe("timing");
      expect(lowEnd.morphMs).toBeGreaterThanOrEqual(SHEET_MORPH_MIN_MS);
      expect(lowEnd.morphMs).toBeLessThanOrEqual(SHEET_MORPH_MAX_MS);
      expect(lowEnd.morphExitMs).toBeLessThan(lowEnd.morphMs);

      // No origin: Pilot A rise unchanged.
      const rise = resolveSheetMotion(theme.motion, { reducedMotion: false });
      expect(rise.morphMode, theme.id).toBe("none");
      expect(rise.enterMs).toBe(theme.motion.sheet.enterMs);

      // Reduced: crossfade only, origin ignored.
      const reduced = resolveSheetMotion(theme.motion, {
        reducedMotion: true,
        hasOrigin: true,
      });
      expect(reduced.morphMode, theme.id).toBe("none");
      expect(reduced.enterMs).toBe(80);
      expect(reduced.riseDp).toBe(0);
    }
  });
});

describe("morph drag-close full parallel (progress + dragY + veil)", () => {
  it("finishes inside the band across themes and gestures (parallel = max)", () => {
    // Regression: notifyExited waits for the whole
    // Animated.parallel, but the band test above simulated
    // progress alone. dragY's fixed 0.5dp/5dp-per-second rest
    // pair finished at 416-650ms, so the invisible veil blocked
    // touches ~100-290ms after the sheet was back at its origin.
    // Simulate the full path — progress spring, dragY spring
    // with its real rest thresholds, veil timing, max of the
    // three — for every theme, drag distance and flick.
    for (const theme of themes) {
      const spring = theme.motion.sheet.morphSpring;
      for (const dy of [40, 80, 120, 200]) {
        for (const vy of [0, 0.55, 1, 2, 3]) {
          for (const travelDp of [120, 400]) {
            const finish = morphDragCloseFinishMs(spring, { dy, vy, travelDp });
            expect(finish, `${theme.id} dy=${dy} vy=${vy} travel=${travelDp}`).toBeLessThanOrEqual(
              SHEET_MORPH_MAX_MS,
            );
          }
        }
      }
    }
  });

  it("dragY rest thresholds are proportional to the excursion, with floors", () => {
    const spring = themes[0]!.motion.sheet.morphSpring;
    // At rest: sane floors, never a visible snap.
    expect(morphDragRestThresholds({ dy: 0, vy: 0, spring })).toEqual({
      displacement: 1,
      speed: 5,
    });
    // 2% criterion on the offset, like the progress spring.
    const dragged = morphDragRestThresholds({ dy: 200, vy: 0, spring });
    expect(dragged.displacement).toBeCloseTo(4);
    expect(dragged.speed).toBeCloseTo(40);
    // A hard flick from a short drag excursions far past dy, so
    // its thresholds must exceed the dy-only pair — dy-only
    // scaling still finished past 500ms in simulation.
    const flicked = morphDragRestThresholds({ dy: 40, vy: 3, spring });
    const dyOnly = morphDragRestThresholds({ dy: 40, vy: 0, spring });
    expect(flicked.displacement).toBeGreaterThan(dyOnly.displacement * 2);
    expect(flicked.speed).toBeGreaterThan(dyOnly.speed * 2);
  });
});

describe("morphReturnVelocity (gesture velocity enters the spring)", () => {
  it("veil/Back/× close starts from rest", () => {
    expect(morphReturnVelocity({ vy: 0, travelDp: 400 })).toBe(0);
  });

  it("a downward flick accelerates the return, bounded", () => {
    const slow = morphReturnVelocity({ vy: 0.5, travelDp: 400 });
    const fast = morphReturnVelocity({ vy: 2, travelDp: 400 });
    expect(slow).toBeLessThan(0);
    expect(fast).toBeLessThan(slow);
    expect(morphReturnVelocity({ vy: 20, travelDp: 400 })).toBe(-6);
  });

  it("upward velocity never pushes the sheet back open", () => {
    expect(morphReturnVelocity({ vy: -1, travelDp: 400 })).toBe(0);
  });
});

describe("islandDematerialize (island under the veil, Responder stays)", () => {
  it("fades, shrinks slightly and sinks with presence", () => {
    expect(islandDematerialize(0, false)).toEqual({ opacity: 1, scale: 1, translateY: 0 });
    const gone = islandDematerialize(1, false);
    expect(gone.opacity).toBe(0);
    expect(gone.scale).toBeCloseTo(0.95);
    expect(gone.translateY).toBe(8);
    const half = islandDematerialize(0.5, false);
    expect(half.opacity).toBeCloseTo(0.5);
    expect(half.scale).toBeGreaterThan(gone.scale);
  });

  it("reduced motion is the pilot crossfade: opacity only", () => {
    expect(islandDematerialize(1, true)).toEqual({ opacity: 0, scale: 1, translateY: 0 });
    expect(islandDematerialize(0.5, true)).toEqual({ opacity: 0.5, scale: 1, translateY: 0 });
  });
});

describe("sheetCheapMaterialActive (barato no gesto)", () => {
  it("cheap while moving, refraction only when settled open", () => {
    expect(sheetCheapMaterialActive({ settled: false, dragging: false })).toBe(true);
    expect(sheetCheapMaterialActive({ settled: false, dragging: true })).toBe(true);
    expect(sheetCheapMaterialActive({ settled: true, dragging: true })).toBe(true);
    expect(sheetCheapMaterialActive({ settled: true, dragging: false })).toBe(false);
  });

  it("fix C: internal scroll of the expanded sheet is a gesture too", () => {
    expect(
      sheetCheapMaterialActive({ settled: true, dragging: false, internalScrolling: true }),
    ).toBe(true);
    expect(
      sheetCheapMaterialActive({ settled: true, dragging: false, internalScrolling: false }),
    ).toBe(false);
  });
});

describe("sheetInternalScrollActive (fix C quiet window)", () => {
  it("active inside the quiet window, stopped after it", () => {
    const lastActivityAtMs = 10_000;
    expect(sheetInternalScrollActive({ lastActivityAtMs, nowMs: lastActivityAtMs })).toBe(true);
    expect(
      sheetInternalScrollActive({
        lastActivityAtMs,
        nowMs: lastActivityAtMs + SHEET_INTERNAL_SCROLL_QUIET_MS - 1,
      }),
    ).toBe(true);
    expect(
      sheetInternalScrollActive({
        lastActivityAtMs,
        nowMs: lastActivityAtMs + SHEET_INTERNAL_SCROLL_QUIET_MS,
      }),
    ).toBe(false);
  });
});

describe("sheetExpandedActive (fix B hold)", () => {
  it("measured height past 72% of the window is expanded", () => {
    expect(sheetExpandedActive({ sheetHeight: 800, windowHeight: 915 })).toBe(true);
    expect(sheetExpandedActive({ sheetHeight: 500, windowHeight: 915 })).toBe(false);
    expect(sheetExpandedActive({ sheetHeight: 0, windowHeight: 915 })).toBe(false);
  });

  it("declared 94% counts before first layout; partial declarations do not", () => {
    expect(
      sheetExpandedActive({ sheetHeight: 0, windowHeight: 915, declaredHeight: "94%" }),
    ).toBe(true);
    expect(
      sheetExpandedActive({ sheetHeight: 0, windowHeight: 915, declaredHeight: "60%" }),
    ).toBe(false);
    expect(sheetExpandedActive({ sheetHeight: 0, windowHeight: 915, declaredHeight: 860 })).toBe(
      true,
    );
    expect(
      sheetExpandedActive({ sheetHeight: 0, windowHeight: 915, declaredHeight: "auto" }),
    ).toBe(false);
    expect(sheetExpandedActive({ sheetHeight: 0, windowHeight: 915, declaredHeight: null })).toBe(
      false,
    );
  });
});

describe("sheetMorphContentLayout (auto-height collapse, device 2027-01-01)", () => {
  it("auto-height origin sheet (past-exam details): no flex, content counts intrinsically", () => {
    // flex: 1 implies flexBasis: 0 in Yoga — the wrapper would
    // contribute 0 to intrinsic height and the sheet settles as
    // a ~65dp sliver with content below the window.
    for (const declared of [undefined, null, "auto", "", 0]) {
      const layout = sheetMorphContentLayout(declared);
      expect(layout).toEqual({ flexShrink: 1, minHeight: 0 });
      expect(layout).not.toHaveProperty("flex");
    }
  });

  it("declared-height origin sheet (question-bank Personalizar 94%): fills the shell", () => {
    expect(sheetMorphContentLayout("94%")).toEqual({ flex: 1, minHeight: 0 });
    expect(sheetMorphContentLayout(860)).toEqual({ flex: 1, minHeight: 0 });
  });
});
