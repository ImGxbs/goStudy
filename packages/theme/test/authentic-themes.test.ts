import { describe, expect, it } from "vitest";

import {
  ANDROID_DYNAMIC_ROLES,
  IOS_SYSTEM_ROLES,
  ONE_UI_DYNAMIC_ROLES,
  SYSTEM_THEME_ID,
  goStudyBrand,
  initialDarkTheme,
  liquidGlassLightTheme,
  liquidGlassTheme,
  materialDarkTheme,
  materialLightTheme,
  minimalistDarkTheme,
  minimalistLightTheme,
  oneUiDarkTheme,
  oneUiLightTheme,
  resolveTheme,
  themes,
} from "../src/index";

function alphaOf(color: string): number {
  const match = color.match(/rgba\(\d+,\d+,\d+,([\d.]+)\)/);
  return match ? Number(match[1]) : 1;
}

describe("authentic themes: no print leak (slice 4)", () => {
  it("brand pink-violet gradient paints actions ONLY in the default print theme", () => {
    expect(initialDarkTheme.effects.brandGradientEnabled).toBe(true);
    for (const theme of themes) {
      if (theme.id === initialDarkTheme.id) continue;
      expect(theme.effects.brandGradientEnabled, theme.id).toBe(false);
    }
  });

  it("One UI 9.0 primary button is Samsung blue, never pink-violet/Google blue", () => {
    for (const theme of [oneUiDarkTheme, oneUiLightTheme]) {
      // Filled = light Samsung blue in both appearances (white
      // label AA); the Google blue #0B57D0 is gone.
      expect(theme.colors.filledButton).toBe("#0072DE");
      expect(theme.colors.filledButton).not.toBe(goStudyBrand.gGradient[0]);
      expect(theme.colors.filledButton).not.toBe(goStudyBrand.gGradient[1]);
      expect(theme.effects.brandGradientEnabled).toBe(false);
      // Neutral focus blocks: no area gradient in this theme.
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.components.cardStyle).toBe("neutral");
    }
    expect(oneUiDarkTheme.colors.primary).toBe("#0381FE");
  });

  it("Material has no gradient tiles: flat tonal areas, gradientEnabled off", () => {
    for (const theme of [materialDarkTheme, materialLightTheme]) {
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.brandGradientEnabled).toBe(false);
      expect(theme.components.cardStyle).toBe("tonal");
      for (const area of Object.values(theme.areas)) {
        expect(area.gradient[0]).toBe(area.gradient[1]);
      }
      // MD3 filled button = primary, not the print violet.
      expect(theme.colors.filledButton).toBe(theme.colors.primary);
      expect(theme.colors.filledButton).not.toBe(goStudyBrand.islandSelected);
    }
    for (const theme of [minimalistDarkTheme, minimalistLightTheme]) {
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.brandGradientEnabled).toBe(false);
    }
  });

  it("Liquid Glass button is translucent glass with specular, not opaque print gradient", () => {
    expect(liquidGlassTheme.effects.translucent).toBe(true);
    expect(liquidGlassTheme.effects.brandGradientEnabled).toBe(false);
    expect(alphaOf(liquidGlassTheme.colors.filledButton)).toBeLessThan(1);
    expect(alphaOf(liquidGlassTheme.colors.glassBorder)).toBeLessThan(1);
    expect(alphaOf(liquidGlassTheme.colors.specular)).toBeGreaterThan(0.5);
    expect(liquidGlassTheme.effects.specularWidth).toBeGreaterThan(0);
    expect(liquidGlassTheme.effects.blurIntensity).toBeGreaterThan(0);
  });

  it("Liquid Glass drawer shell is regular glass: frosted tint, never clear, never opaque paint", () => {
    // Gabriel 2026-12-27, twice: first question text read through
    // the drawers, then the 0.92 near-opaque fix erased the glass
    // ("Não está liquid glass, apenas o botão azul ficou"). The
    // tint must stay translucent enough for the blurred backdrop
    // to show (legibility comes from the 16dp blur, not alpha),
    // while remaining more opaque than the island; clear is only
    // for controls over rich media.
    for (const theme of [liquidGlassTheme, liquidGlassLightTheme]) {
      expect(alphaOf(theme.colors.sheetSurface)).toBeGreaterThanOrEqual(0.65);
      expect(alphaOf(theme.colors.sheetSurface)).toBeLessThanOrEqual(0.75);
      expect(alphaOf(theme.colors.sheetSurface)).toBeGreaterThan(
        alphaOf(theme.colors.islandSurface),
      );
    }
  });

  it("font is per theme: Noto Sans print, Roboto Material, System elsewhere", () => {
    expect(initialDarkTheme.typography.fontFamily).toBe("NotoSans");
    for (const theme of themes) {
      if (theme.id === initialDarkTheme.id) continue;
      expect(theme.typography.fontFamily, theme.id).toBe(
        theme.id.startsWith("material-") ? "Roboto" : "System",
      );
    }
  });

  it("default print theme stays exact (colors/layout tokens untouched)", () => {
    expect(initialDarkTheme.colors.background).toBe("#0B0714");
    expect(initialDarkTheme.colors.islandSelected).toBe("#913CFF");
    expect(initialDarkTheme.colors.ctaSurface).toBe("#FFFFFF");
    expect(initialDarkTheme.colors.onCtaSurface).toBe("#111318");
    expect(initialDarkTheme.shape).toMatchObject({ card: 20, hero: 22, tile: 13, button: 999 });
    expect(initialDarkTheme.effects.gradientEnabled).toBe(true);
    expect(initialDarkTheme.effects.translucent).toBe(false);
    expect(goStudyBrand.gGradient).toEqual(["#FF2D96", "#913CFF"]);
  });

  it("same layout contract in every theme (spacing shared)", () => {
    for (const theme of themes) {
      expect(theme.spacing, theme.id).toEqual(initialDarkTheme.spacing);
    }
  });
});

describe("authentic themes: geometry + dynamic color (2026-12-24)", () => {
  it("default print geometry is exact in component tokens", () => {
    expect(initialDarkTheme.components).toMatchObject({
      dynamicColor: "none",
      buttonHeight: 56,
      buttonLabelSize: 17,
      buttonLabelWeight: "800",
      chipHeight: 48,
      islandMargin: 25,
      islandMinHeight: 60,
      islandPadding: 5,
      tabMinHeight: 50,
      screenMargin: 25,
      cardPadding: 16,
      responderHeight: 52,
      stateLayer: false,
      switchStyle: "none",
    });
  });

  it("Material geometry is M3 Expressive: button 40/labelLarge, chip 32 outlined, island 68 capsule full-segment", () => {
    for (const theme of [materialDarkTheme, materialLightTheme]) {
      expect(theme.components).toMatchObject({
        dynamicColor: "material-you",
        buttonHeight: 40,
        buttonPaddingHorizontal: 16,
        buttonLabelSize: 14,
        buttonLabelWeight: "500",
        chipHeight: 32,
        chipStyle: "outlined",
        navigationIndicator: "segment",
        navigationBorderWidth: 0,
        islandMargin: 16,
        islandMinHeight: 68,
        islandPadding: 6,
        tabMinHeight: 56,
        navigationIconSize: 24,
        navigationIconSlotHeight: 32,
        screenMargin: 16,
        stateLayer: true,
        switchStyle: "material",
      });
      // Symmetric capsule corners, never the asymmetric 28dp bar.
      expect(theme.shape.island).toBe(999);
      expect(theme.shape.chip).toBe(12);
      expect(theme.shape.card).toBe(12);
      expect(theme.effects.stateLayerOpacity.pressed).toBe(0.1);
    }
  });

  it("One UI 9.0 surfaces: black/#171717 dark, #F2F2F7/white light", () => {
    expect(oneUiDarkTheme.colors.background).toBe("#000000");
    expect(oneUiDarkTheme.colors.surface).toBe("#171717");
    expect(oneUiLightTheme.colors.background).toBe("#F2F2F7");
    expect(oneUiLightTheme.colors.surface).toBe("#FFFFFF");
    for (const theme of [oneUiDarkTheme, oneUiLightTheme]) {
      // Static Samsung blue as sketched, not wallpaper dynamic.
      expect(theme.components.dynamicColor).toBe("none");
      expect(theme.components.switchStyle).toBe("one-ui");
      expect(theme.shape.card).toBe(26);
      expect(theme.effects.cornerCurve).toBe("continuous");
      expect(theme.typography.fontFamily).toBe("System");
    }
  });

  it("Liquid Glass geometry is iOS: 50 capsule, floating tab bar inset 16", () => {
    for (const theme of [liquidGlassTheme, liquidGlassLightTheme]) {
      expect(theme.components).toMatchObject({
        dynamicColor: "ios-system",
        buttonHeight: 50,
        buttonLabelWeight: "600",
        chipHeight: 40,
        chipStyle: "glass",
        islandMargin: 16,
        islandMinHeight: 64,
        switchStyle: "ios",
      });
      expect(theme.effects.translucent).toBe(true);
      expect(theme.effects.cornerCurve).toBe("continuous");
    }
    expect(liquidGlassLightTheme.dark).toBe(false);
    expect(liquidGlassLightTheme.effects.blurTint).toBe("systemUltraThinMaterialLight");
  });

  it("minimalist is truly flat mono: gray semantics, hairlines, no shadow/gradient", () => {
    for (const theme of [minimalistDarkTheme, minimalistLightTheme]) {
      const c = theme.colors;
      // onError included: the dark default (#690005 Material
      // red) must never leak into the mono palette.
      for (const value of [c.success, c.warning, c.error, c.onError, c.primary, c.secondary]) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
        expect(r, `${theme.id} ${value}`).toBe(g);
        expect(g).toBe(b);
      }
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.shadowOpacity).toBe(0);
      expect(theme.effects.cardBorderWidth).toBe(1);
      expect(theme.components.dynamicColor).toBe("none");
      expect(theme.elevation.level3).toBe(0);
    }
  });

  it("minimalist celebrates flat: celebration 3% gentle, feedback 2% (Pilot C B)", () => {
    for (const theme of [minimalistDarkTheme, minimalistLightTheme]) {
      const { celebration, feedback } = theme.motion.intent;
      // Same moments/durations, calmer voice — via token only.
      expect(celebration.durationMs, theme.id).toBe(520);
      expect(celebration.maxScaleDeviation, theme.id).toBe(0.03);
      expect(celebration.spring, theme.id).toBe("gentle");
      expect(celebration.frequency, theme.id).toBe("rare");
      expect(feedback.durationMs, theme.id).toBe(300);
      expect(feedback.maxScaleDeviation, theme.id).toBe(0.02);
    }
    // The vibrant default keeps the full bounce; only Minimalist calms.
    expect(initialDarkTheme.motion.intent.celebration.maxScaleDeviation).toBe(0.08);
    expect(initialDarkTheme.motion.intent.feedback.maxScaleDeviation).toBe(0.03);
    expect(oneUiDarkTheme.motion.intent.celebration.maxScaleDeviation).toBe(0.08);
  });

  it("system theme follows platform design language + appearance", () => {
    expect(resolveTheme(SYSTEM_THEME_ID, true, "android")).toBe(oneUiDarkTheme);
    expect(resolveTheme(SYSTEM_THEME_ID, false, "android")).toBe(oneUiLightTheme);
    expect(resolveTheme(SYSTEM_THEME_ID, true, "ios")).toBe(liquidGlassTheme);
    expect(resolveTheme(SYSTEM_THEME_ID, false, "ios")).toBe(liquidGlassLightTheme);
    // Picker keeps the eight named themes; liquid light is system-only.
    expect(themes).toHaveLength(8);
    expect(themes.map((t) => t.id)).not.toContain("liquid-glass-light");
  });

  it("dynamic role maps cover the MD3 roles with AOSP resources", () => {
    for (const roles of [ANDROID_DYNAMIC_ROLES.dark, ANDROID_DYNAMIC_ROLES.light]) {
      for (const token of [
        "primary",
        "onPrimary",
        "primaryContainer",
        "surface",
        "onSurface",
        "outline",
        "filledButton",
        "chipSelectedSurface",
      ] as const) {
        expect(roles[token], token).toMatch(
          /^@android:color\/system_(accent[123]|neutral[12])_\d+$/,
        );
      }
    }
    expect(ONE_UI_DYNAMIC_ROLES.dark.filledButton).toBe("@android:color/system_accent1_600");
    expect(IOS_SYSTEM_ROLES.primary).toBe("systemBlue");
  });

  it("liquid glass light text pairs keep AA on frosted surfaces", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    };
    const c = liquidGlassLightTheme.colors;
    // Frosted white glass over the pastel ambient composites near
    // white; ink text must clear AA against plain white (worst
    // bright backdrop) and the filled blue pill under white text.
    expect(ratio(c.onSurface, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c.onSurfaceMuted, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(ratio("#FFFFFF", "#005AD2")).toBeGreaterThanOrEqual(4.5);
    for (const area of Object.values(liquidGlassLightTheme.areas)) {
      expect(ratio(area.onContainer, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
