/**
 * Pilot B2 sliding switches: per-theme voice resolved from the
 * real theme tokens, unchanged 52x32 geometry, and the low-end /
 * reduced-motion degradations. The goStudy brand switch is the
 * pilot's proposed option (implemented on approval without the
 * text-only decision being answered).
 */
import {
  initialDarkTheme,
  liquidGlassTheme,
  materialDarkTheme,
  minimalistDarkTheme,
  oneUiDarkTheme,
  themes,
} from "@study-platform/theme";
import { describe, expect, it } from "vitest";

import {
  SWITCH_DEFORM_SCALE_X,
  SWITCH_DEFORM_SCALE_Y,
  SWITCH_GEOMETRY,
  SWITCH_GLYPH_INPUT,
  SWITCH_GLYPH_SCALE,
  resolveSwitchMotion,
  resolveSwitchPressedMotion,
  resolveSwitchVisualStyle,
  switchBorderWidth,
  switchThumbBoxLeft,
  switchThumbTravel,
} from "./switch-logic";

const full = { reducedMotion: false };
const lowEnd = { reducedMotion: false, lowEnd: true };
const reduced = { reducedMotion: true };

describe("switch visual style resolution (Pilot B2)", () => {
  it("goStudy (switchStyle none + brand gradient) gets the proposed brand switch", () => {
    expect(initialDarkTheme.components.switchStyle).toBe("none");
    expect(initialDarkTheme.effects.brandGradientEnabled).toBe(true);
    expect(resolveSwitchVisualStyle("none", true)).toBe("gostudy");
  });

  it("a text-only theme without the brand gradient stays text-only", () => {
    expect(resolveSwitchVisualStyle("none", false)).toBeNull();
  });

  it("authentic styles pass through, and only goStudy enables the brand gradient", () => {
    expect(resolveSwitchVisualStyle("material", false)).toBe("material");
    expect(resolveSwitchVisualStyle("one-ui", false)).toBe("one-ui");
    expect(resolveSwitchVisualStyle("ios", false)).toBe("ios");
    expect(resolveSwitchVisualStyle("flat", false)).toBe("flat");
    const brand = themes.filter((theme) => theme.effects.brandGradientEnabled);
    expect(brand.map((theme) => theme.id)).toEqual(["initial-dark"]);
    // Every shipped theme now resolves a switch visual.
    for (const theme of themes) {
      expect(
        resolveSwitchVisualStyle(theme.components.switchStyle, theme.effects.brandGradientEnabled),
      ).not.toBeNull();
    }
  });
});

describe("switch geometry (unchanged 52x32, padding 3)", () => {
  it("keeps the dry geometry and border widths", () => {
    expect(SWITCH_GEOMETRY).toEqual({
      trackWidth: 52,
      trackHeight: 32,
      padding: 3,
      thumbBox: 24,
    });
    expect(switchBorderWidth("material")).toBe(2);
    expect(switchBorderWidth("flat")).toBe(2);
    expect(switchBorderWidth("one-ui")).toBe(1);
    expect(switchBorderWidth("ios")).toBe(1);
    expect(switchBorderWidth("gostudy")).toBe(1);
  });

  it("thumb travel lands at the old resting positions", () => {
    // Material: 16dp handle centered in the 24dp box travels 22dp.
    expect(switchThumbBoxLeft("material", 16, 24)).toBe(1);
    expect(switchThumbTravel("material", 16, 24)).toBe(22);
    // 1dp border themes: box 4 -> 24.
    expect(switchThumbBoxLeft("one-ui", 24, 24)).toBe(4);
    expect(switchThumbTravel("one-ui", 24, 24)).toBe(20);
    expect(switchThumbTravel("ios", 24, 24)).toBe(20);
    expect(switchThumbTravel("gostudy", 24, 24)).toBe(20);
    // 2dp border flat: box 5 -> 23.
    expect(switchThumbBoxLeft("flat", 24, 24)).toBe(5);
    expect(switchThumbTravel("flat", 24, 24)).toBe(18);
  });

  it("glyph emerges between progress 0.35 and 0.85, scaling 0.6 -> 1", () => {
    expect([...SWITCH_GLYPH_INPUT]).toEqual([0.35, 0.85]);
    expect([...SWITCH_GLYPH_SCALE]).toEqual([0.6, 1]);
  });

  it("Liquid Glass deform peaks mid-slide and rests at 1 on both ends", () => {
    expect([...SWITCH_DEFORM_SCALE_X]).toEqual([1, 1.08, 1]);
    expect([...SWITCH_DEFORM_SCALE_Y]).toEqual([1, 0.96, 1]);
  });
});

describe("per-theme switch voice (Pilot B2 spec)", () => {
  it("Material: spatialFast spring, handle growth + check scale", () => {
    const motion = resolveSwitchMotion("material", materialDarkTheme.motion, full);
    expect(motion.kind).toBe("spring");
    expect(motion.spring).toEqual({ damping: 33.94, stiffness: 800, mass: 1 });
    expect(motion.spring).toBe(materialDarkTheme.motion.scheme.spatialFast);
    expect(motion.thumbGrowth).toBe(true);
    expect(motion.glyphScale).toBe(true);
    expect(motion.deform).toBe(false);
    expect(motion.crossfade).toBe(false);
  });

  it("One UI: press spring 18/420/0.9, constant thumb", () => {
    const motion = resolveSwitchMotion("one-ui", oneUiDarkTheme.motion, full);
    expect(motion.kind).toBe("spring");
    expect(motion.spring).toEqual({ damping: 18, stiffness: 420, mass: 0.9 });
    expect(motion.thumbGrowth).toBe(false);
    expect(motion.deform).toBe(false);
  });

  it("Liquid Glass: press spring 22/340/1 with mid-slide deform", () => {
    const motion = resolveSwitchMotion("ios", liquidGlassTheme.motion, full);
    expect(motion.kind).toBe("spring");
    expect(motion.spring).toEqual({ damping: 22, stiffness: 340, mass: 1 });
    expect(motion.deform).toBe(true);
    expect(motion.thumbGrowth).toBe(false);
  });

  it("Minimalist: 150ms standard timing, no bounce, no deform", () => {
    const motion = resolveSwitchMotion("flat", minimalistDarkTheme.motion, full);
    expect(motion.kind).toBe("timing");
    expect(motion.durationMs).toBe(150);
    expect(motion.curve).toEqual([0.2, 0, 0, 1]);
    expect(motion.deform).toBe(false);
    expect(motion.glyphScale).toBe(false);
  });

  it("goStudy: pop spring 11/320/0.8 with spark scale", () => {
    const motion = resolveSwitchMotion("gostudy", initialDarkTheme.motion, full);
    expect(motion.kind).toBe("spring");
    expect(motion.spring).toEqual({ damping: 11, stiffness: 320, mass: 0.8 });
    expect(motion.glyphScale).toBe(true);
    expect(motion.deform).toBe(false);
  });
});

describe("switch degradations", () => {
  it("low-end: 120ms timing everywhere, no deform, glyph fade only, Material growth kept", () => {
    const cases = [
      ["material", materialDarkTheme.motion],
      ["one-ui", oneUiDarkTheme.motion],
      ["ios", liquidGlassTheme.motion],
      ["flat", minimalistDarkTheme.motion],
      ["gostudy", initialDarkTheme.motion],
    ] as const;
    for (const [style, tokens] of cases) {
      const motion = resolveSwitchMotion(style, tokens, lowEnd);
      expect(motion.kind).toBe("timing");
      expect(motion.durationMs).toBe(120);
      expect(motion.deform).toBe(false);
      expect(motion.glyphScale).toBe(false);
      expect(motion.crossfade).toBe(false);
      expect(motion.thumbGrowth).toBe(style === "material");
    }
  });

  it("reduced motion: 80ms crossfade, no slide, no growth, no deform", () => {
    const cases = [
      ["material", materialDarkTheme.motion],
      ["ios", liquidGlassTheme.motion],
      ["gostudy", initialDarkTheme.motion],
    ] as const;
    for (const [style, tokens] of cases) {
      const motion = resolveSwitchMotion(style, tokens, reduced);
      expect(motion.kind).toBe("timing");
      expect(motion.durationMs).toBe(80);
      expect(motion.crossfade).toBe(true);
      expect(motion.deform).toBe(false);
      expect(motion.glyphScale).toBe(false);
      expect(motion.thumbGrowth).toBe(false);
    }
    // Reduced wins over low-end.
    expect(
      resolveSwitchMotion("ios", liquidGlassTheme.motion, {
        reducedMotion: true,
        lowEnd: true,
      }).durationMs,
    ).toBe(80);
  });

  it("Material pressed handle: spatialFast, 120ms on low-end, still under reduced", () => {
    expect(materialDarkTheme.components.switchHandlePressed).toBe(28);
    const pressed = resolveSwitchPressedMotion(materialDarkTheme.motion, full);
    expect(pressed?.kind).toBe("spring");
    expect(pressed?.spring).toEqual({ damping: 33.94, stiffness: 800, mass: 1 });
    const pressedLowEnd = resolveSwitchPressedMotion(materialDarkTheme.motion, lowEnd);
    expect(pressedLowEnd?.kind).toBe("timing");
    expect(pressedLowEnd?.durationMs).toBe(120);
    expect(resolveSwitchPressedMotion(materialDarkTheme.motion, reduced)).toBeNull();
  });
});
