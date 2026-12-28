import { describe, expect, it } from "vitest";

import {
  NAVIGATOR_GRID_FADE_FLOOR,
  navigatorCellEntrance,
  navigatorEntries,
  navigatorVoiceFor,
  pendingCount,
  resolveNavigatorMotion,
  type NavigatorMotionTokens,
} from "./session-navigator-logic";

describe("session navigator (package 2C)", () => {
  it("counts pending and filters to pending plus current", () => {
    const answered = new Set([0, 1, 3]);
    expect(pendingCount(50, answered)).toBe(47);
    expect(navigatorEntries(5, 1, answered, false)).toHaveLength(5);
    expect(navigatorEntries(5, 1, answered, true).map((e) => e.index)).toEqual([1, 2, 4]);
  });

  it("ignores out-of-range answered indexes", () => {
    expect(pendingCount(3, new Set([0, 9, -1]))).toBe(2);
  });
});

// House tokens as shipped (theme motion): fadeThrough 220, entrance
// intent 240, stagger 30 x 6, press scale 0.97 (Material 0.99).
const TOKENS: NavigatorMotionTokens = {
  fadeThroughMs: 220,
  entranceMs: 240,
  staggerMs: 30,
  maxStaggeredEntrances: 6,
  themePressScale: 0.97,
};
const FULL = { reducedMotion: false, lowEnd: false };

describe("navigator map motion (pilot E2)", () => {
  it("reads the voice from the theme id", () => {
    expect(navigatorVoiceFor("initial-dark")).toBe("gostudy");
    expect(navigatorVoiceFor("one-ui-light")).toBe("one-ui");
    expect(navigatorVoiceFor("liquid-glass-light")).toBe("liquid-glass");
    expect(navigatorVoiceFor("material-dark")).toBe("material");
    expect(navigatorVoiceFor("minimalist-dark")).toBe("minimalist");
  });

  it("goStudy/One UI: pill press 0.94, fade 220, stagger cap 6 open / 8 filter", () => {
    for (const voice of ["gostudy", "one-ui"] as const) {
      const motion = resolveNavigatorMotion(voice, TOKENS, FULL);
      expect(motion.pressScale).toBe(0.94);
      expect(motion.curve).toBe("oneUi");
      expect(motion.fadeThroughMs).toBe(220);
      expect(motion.entranceMs).toBe(240);
      expect(motion.staggerStepMs).toBe(30);
      expect(motion.openStaggerCap).toBe(6);
      expect(motion.filterStaggerCap).toBe(8);
      expect(motion.riseDp).toBe(8);
    }
  });

  it("Liquid Glass: pill press on the Apple sheet curve, no other change", () => {
    const motion = resolveNavigatorMotion("liquid-glass", TOKENS, FULL);
    expect(motion.pressScale).toBe(0.94);
    expect(motion.curve).toBe("sheet");
    expect(motion.fadeThroughMs).toBe(220);
    expect(motion.openStaggerCap).toBe(6);
    expect(motion.filterStaggerCap).toBe(8);
  });

  it("Material: theme press scale 0.99, emphasized fade 220", () => {
    const motion = resolveNavigatorMotion("material", { ...TOKENS, themePressScale: 0.99 }, FULL);
    expect(motion.pressScale).toBe(0.99);
    expect(motion.curve).toBe("emphasized");
    expect(motion.fadeThroughMs).toBe(220);
    expect(motion.filterStaggerCap).toBe(8);
  });

  it("Minimalist: contained 0.97, 160 standard fade, stagger cap 4 fade-only", () => {
    const motion = resolveNavigatorMotion("minimalist", TOKENS, FULL);
    expect(motion.pressScale).toBe(0.97);
    expect(motion.curve).toBe("standard");
    expect(motion.fadeThroughMs).toBe(160);
    expect(motion.entranceMs).toBe(160);
    expect(motion.openStaggerCap).toBe(4);
    expect(motion.filterStaggerCap).toBe(4);
    expect(motion.riseDp).toBe(0);
  });

  it("reduced: no sink, no stagger/rise, filter fade capped at 80", () => {
    const motion = resolveNavigatorMotion("gostudy", TOKENS, {
      reducedMotion: true,
      lowEnd: false,
    });
    expect(motion.pressScale).toBe(1);
    expect(motion.fadeThroughMs).toBe(80);
    expect(motion.staggerStepMs).toBe(0);
    expect(motion.openStaggerCap).toBe(0);
    expect(motion.filterStaggerCap).toBe(0);
    expect(motion.riseDp).toBe(0);
    expect(navigatorCellEntrance(0, motion, "open").animate).toBe(false);
    expect(navigatorCellEntrance(0, motion, "filter").animate).toBe(false);
  });

  it("weak phone is not reduced: press scale stays, stagger drops, fade 160", () => {
    const motion = resolveNavigatorMotion("gostudy", TOKENS, {
      reducedMotion: false,
      lowEnd: true,
    });
    expect(motion.pressScale).toBe(0.94);
    expect(motion.fadeThroughMs).toBe(160);
    expect(motion.staggerStepMs).toBe(0);
    expect(motion.openStaggerCap).toBe(0);
    expect(motion.filterStaggerCap).toBe(0);
    expect(motion.riseDp).toBe(0);
    expect(navigatorCellEntrance(0, motion, "filter").animate).toBe(false);
  });

  it("reduced wins over weak when both apply", () => {
    const motion = resolveNavigatorMotion(
      "material",
      { ...TOKENS, themePressScale: 0.99 },
      {
        reducedMotion: true,
        lowEnd: true,
      },
    );
    expect(motion.pressScale).toBe(1);
    expect(motion.fadeThroughMs).toBe(80);
  });

  it("staggers only the capped head; the tail of a 60-cell grid is settled", () => {
    const motion = resolveNavigatorMotion("gostudy", TOKENS, FULL);
    expect(navigatorCellEntrance(0, motion, "open")).toEqual({
      animate: true,
      delayMs: 0,
      durationMs: 240,
    });
    expect(navigatorCellEntrance(5, motion, "open")).toEqual({
      animate: true,
      delayMs: 150,
      durationMs: 240,
    });
    expect(navigatorCellEntrance(6, motion, "open").animate).toBe(false);
    expect(navigatorCellEntrance(59, motion, "open").animate).toBe(false);
    // Filtering staggers two more cells, on the fade duration.
    expect(navigatorCellEntrance(7, motion, "filter")).toEqual({
      animate: true,
      delayMs: 210,
      durationMs: 220,
    });
    expect(navigatorCellEntrance(8, motion, "filter").animate).toBe(false);
    // Worst-case settle stays in the pilot's ~450ms envelope.
    const lastOpen = navigatorCellEntrance(5, motion, "open");
    expect(lastOpen.delayMs + lastOpen.durationMs).toBeLessThanOrEqual(450);
    const lastFilter = navigatorCellEntrance(7, motion, "filter");
    expect(lastFilter.delayMs + lastFilter.durationMs).toBeLessThanOrEqual(450);
  });

  it("current question stays visible under the pending filter", () => {
    const answered = new Set([0, 1, 2, 3]);
    const entries = navigatorEntries(40, 2, answered, true);
    expect(entries.some((entry) => entry.index === 2 && entry.current)).toBe(true);
    expect(entries.filter((entry) => entry.answered)).toHaveLength(1);
  });

  it("grid fade floor never blanks the map", () => {
    expect(NAVIGATOR_GRID_FADE_FLOOR).toBeGreaterThan(0);
    expect(NAVIGATOR_GRID_FADE_FLOOR).toBeLessThan(1);
  });
});
