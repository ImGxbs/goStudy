import { describe, expect, it } from "vitest";

import {
  goStudyBrand,
  initialDarkTheme,
  liquidGlassTheme,
  materialDarkTheme,
  materialLightTheme,
  minimalistDarkTheme,
  minimalistLightTheme,
  oneUiDarkTheme,
  oneUiLightTheme,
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

  it("One UI primary button is its blue filled pill, never pink-violet", () => {
    for (const theme of [oneUiDarkTheme, oneUiLightTheme]) {
      expect(theme.colors.filledButton).toBe("#0B57D0");
      expect(theme.colors.filledButton).not.toBe(goStudyBrand.gGradient[0]);
      expect(theme.colors.filledButton).not.toBe(goStudyBrand.gGradient[1]);
      expect(theme.effects.brandGradientEnabled).toBe(false);
      // One UI keeps its own calm pastel area gradients.
      expect(theme.effects.gradientEnabled).toBe(true);
      expect(theme.components.cardStyle).toBe("pastel");
    }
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

  it("font is per theme: Noto Sans only in the print theme, System elsewhere", () => {
    expect(initialDarkTheme.typography.fontFamily).toBe("NotoSans");
    for (const theme of themes) {
      if (theme.id === initialDarkTheme.id) continue;
      expect(theme.typography.fontFamily, theme.id).toBe("System");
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
