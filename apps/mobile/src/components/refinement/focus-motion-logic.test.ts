/**
 * Pilot E3 decisions: entry in the theme sheet duration, hold
 * fill over exactly the 1200ms deliberate-exit threshold in every
 * tier (information, not decoration), phase fade-through, and
 * reduced vs low-end kept separate. Exit is never animated.
 */
import { describe, expect, it } from "vitest";

import { FOCUS_EXIT_HOLD_MS } from "../../refinement/refinement2c-logic";
import {
  FOCUS_PHASE_SETTLE_GAP_MS,
  FOCUS_REDUCED_MAX_MS,
  focusVoiceFor,
  holdProgress,
  phaseTransition,
  resolveFocusMotion,
  shouldAnimateFocusExit,
} from "./focus-motion-logic";

const full = { reducedMotion: false, lowEnd: false };
const lowEnd = { reducedMotion: false, lowEnd: true };
const reduced = { reducedMotion: true, lowEnd: false };
const reducedLowEnd = { reducedMotion: true, lowEnd: true };

// theme.motion.sheet values per family (packages/theme).
const gostudy = { id: "initial-dark", sheetEnterMs: 260, sheetLowEndMs: 200, sheetReducedMs: 80 };
const oneUi = { id: "one-ui-dark", sheetEnterMs: 260, sheetLowEndMs: 200, sheetReducedMs: 80 };
const liquidGlass = {
  id: "liquid-glass",
  sheetEnterMs: 260,
  sheetLowEndMs: 200,
  sheetReducedMs: 80,
};
const material = { id: "material-dark", sheetEnterMs: 300, sheetLowEndMs: 200, sheetReducedMs: 80 };
const minimalist = {
  id: "minimalist-dark",
  sheetEnterMs: 260,
  sheetLowEndMs: 200,
  sheetReducedMs: 80,
};
const allThemes = [gostudy, oneUi, liquidGlass, material, minimalist];

describe("focusVoiceFor", () => {
  it("reads the voice from the theme id family", () => {
    expect(focusVoiceFor("initial-dark")).toBe("gostudy");
    expect(focusVoiceFor("one-ui-light")).toBe("oneui");
    expect(focusVoiceFor("liquid-glass-light")).toBe("liquid-glass");
    expect(focusVoiceFor("material-light")).toBe("material");
    expect(focusVoiceFor("minimalist-light")).toBe("minimalist");
  });
});

describe("resolveFocusMotion entry + phase", () => {
  it("enters in the theme sheet duration with an 8dp settle", () => {
    for (const theme of [gostudy, oneUi, liquidGlass]) {
      const motion = resolveFocusMotion(theme, full);
      expect(motion.entryMs).toBe(260);
      expect(motion.entryCurve).toBe("sheet");
      expect(motion.entrySlideDp).toBe(8);
      expect(motion.phaseMs).toBe(300);
      expect(motion.phaseCurve).toBe("sheet");
    }
    const materialMotion = resolveFocusMotion(material, full);
    expect(materialMotion.entryMs).toBe(300);
    expect(materialMotion.entryCurve).toBe("sheet");
    expect(materialMotion.phaseMs).toBe(300);
    expect(materialMotion.phaseCurve).toBe("emphasized");
  });

  it("Minimalist is contained: 180ms standard fade only, 200ms phase", () => {
    const motion = resolveFocusMotion(minimalist, full);
    expect(motion.entryMs).toBe(180);
    expect(motion.entryCurve).toBe("standard");
    expect(motion.entrySlideDp).toBe(0);
    expect(motion.phaseMs).toBe(200);
    expect(motion.phaseCurve).toBe("standard");
  });

  it("reduced motion: entry/phase fade <=80ms, no slide, every theme", () => {
    for (const theme of allThemes) {
      const motion = resolveFocusMotion(theme, reduced);
      expect(motion.entryMs).toBeLessThanOrEqual(FOCUS_REDUCED_MAX_MS);
      expect(motion.phaseMs).toBeLessThanOrEqual(FOCUS_REDUCED_MAX_MS);
      expect(motion.entrySlideDp).toBe(0);
      expect(motion.reduced).toBe(true);
    }
  });

  it("low-end shortens entry/phase to 200ms fade-only, never a cut", () => {
    for (const theme of [gostudy, liquidGlass, material]) {
      const motion = resolveFocusMotion(theme, lowEnd);
      expect(motion.entryMs).toBe(200);
      expect(motion.phaseMs).toBe(200);
      expect(motion.entrySlideDp).toBe(0);
    }
    // Minimalist already sits under the cap; it is not lengthened.
    expect(resolveFocusMotion(minimalist, lowEnd).entryMs).toBe(180);
  });

  it("reduced wins over low-end when both apply", () => {
    const motion = resolveFocusMotion(material, reducedLowEnd);
    expect(motion.entryMs).toBeLessThanOrEqual(FOCUS_REDUCED_MAX_MS);
    expect(motion.phaseMs).toBeLessThanOrEqual(FOCUS_REDUCED_MAX_MS);
    expect(motion.entrySlideDp).toBe(0);
  });
});

describe("hold-to-exit fill", () => {
  it("fills over exactly the 1200ms threshold in every theme and tier", () => {
    expect(FOCUS_EXIT_HOLD_MS).toBe(1200);
    for (const theme of allThemes) {
      for (const tier of [full, lowEnd, reduced, reducedLowEnd]) {
        const motion = resolveFocusMotion(theme, tier);
        expect(motion.holdFillMs).toBe(1200);
        expect(motion.holdReleaseMs).toBe(160);
      }
    }
  });

  it("holdProgress is the fill truth: 0 at press, 1 only at threshold", () => {
    expect(holdProgress(0)).toBe(0);
    expect(holdProgress(-50)).toBe(0);
    expect(holdProgress(Number.NaN)).toBe(0);
    expect(holdProgress(600)).toBe(0.5);
    expect(holdProgress(1100)).toBeCloseTo(1100 / 1200);
    expect(holdProgress(1100)).toBeLessThan(1);
    expect(holdProgress(1200)).toBe(1);
    expect(holdProgress(5000)).toBe(1);
  });
});

describe("phaseTransition", () => {
  it("first snapshot and same-phase ticks settle silently", () => {
    expect(
      phaseTransition({ previousPhase: null, nextPhase: "break", msSincePreviousSnapshot: null }),
    ).toEqual({ visual: "settled", announce: false });
    expect(
      phaseTransition({
        previousPhase: "focus",
        nextPhase: "focus",
        msSincePreviousSnapshot: 1000,
      }),
    ).toEqual({ visual: "settled", announce: false });
  });

  it("a foreground turn crossfades and announces once", () => {
    expect(
      phaseTransition({
        previousPhase: "focus",
        nextPhase: "break",
        msSincePreviousSnapshot: 1000,
      }),
    ).toEqual({ visual: "crossfade", announce: true });
    expect(
      phaseTransition({
        previousPhase: "longBreak",
        nextPhase: "focus",
        msSincePreviousSnapshot: FOCUS_PHASE_SETTLE_GAP_MS,
      }),
    ).toEqual({ visual: "crossfade", announce: true });
  });

  it("a turn first seen after background return is born settled, still announced", () => {
    expect(
      phaseTransition({
        previousPhase: "focus",
        nextPhase: "break",
        msSincePreviousSnapshot: FOCUS_PHASE_SETTLE_GAP_MS + 1,
      }),
    ).toEqual({ visual: "settled", announce: true });
    expect(
      phaseTransition({
        previousPhase: "focus",
        nextPhase: "break",
        msSincePreviousSnapshot: null,
      }),
    ).toEqual({ visual: "settled", announce: true });
  });
});

describe("exit immediacy", () => {
  it("emergency/back/completed-hold exit is never animated", () => {
    expect(shouldAnimateFocusExit()).toBe(false);
  });
});
