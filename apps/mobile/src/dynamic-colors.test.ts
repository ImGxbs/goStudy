import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  PlatformColor: (...args: unknown[]) => ({ platformColor: args }),
  DynamicColorIOS: (value: unknown) => ({ dynamicColorIOS: value }),
}));

import {
  initialDarkTheme,
  liquidGlassLightTheme,
  liquidGlassTheme,
  materialDarkTheme,
  materialLightTheme,
  minimalistDarkTheme,
  oneUiDarkTheme,
} from "@study-platform/theme";

import { applyDynamicColors, applyReduceTransparency } from "./dynamic-colors";

describe("dynamic system colors", () => {
  it("Material You follows the Android 12+ wallpaper palette with static fallback", () => {
    const themed = applyDynamicColors(materialDarkTheme, "android", 34);
    expect(themed.colors.primary).toEqual({
      platformColor: [
        "@android:color/system_accent1_200",
        { fallback: materialDarkTheme.colors.primary },
      ],
    });
    expect(themed.colors.filledButton).toEqual({
      platformColor: [
        "@android:color/system_accent1_200",
        { fallback: materialDarkTheme.colors.filledButton },
      ],
    });
    const light = applyDynamicColors(materialLightTheme, "android", 31);
    expect(light.colors.primary).toEqual({
      platformColor: [
        "@android:color/system_accent1_600",
        { fallback: materialLightTheme.colors.primary },
      ],
    });
  });

  it("falls back to the static palette below Android 12 and off Android", () => {
    expect(applyDynamicColors(materialDarkTheme, "android", 30)).toBe(materialDarkTheme);
    expect(applyDynamicColors(materialDarkTheme, "ios", "26.0")).toBe(materialDarkTheme);
    expect(applyDynamicColors(oneUiDarkTheme, "android", 29)).toBe(oneUiDarkTheme);
  });

  it("One UI 9.0 keeps static Samsung blue (no wallpaper repaint)", () => {
    expect(applyDynamicColors(oneUiDarkTheme, "android", 34)).toBe(oneUiDarkTheme);
    expect(oneUiDarkTheme.colors.primary).toBe("#0381FE");
    expect(oneUiDarkTheme.colors.background).toBe("#000000");
    expect(oneUiDarkTheme.colors.surface).toBe("#171717");
  });

  it("Liquid Glass follows iOS system colors only on iOS", () => {
    const themed = applyDynamicColors(liquidGlassTheme, "ios", "26.0");
    expect(themed.colors.primary).toEqual({
      platformColor: ["systemBlue", { fallback: liquidGlassTheme.colors.primary }],
    });
    expect(applyDynamicColors(liquidGlassTheme, "android", 34)).toBe(liquidGlassTheme);
    const light = applyDynamicColors(liquidGlassLightTheme, "ios", "26.0");
    expect(light.colors.onSurface).toEqual({
      dynamicColorIOS: { light: "#10243E", dark: "#FFFFFF" },
    });
  });

  it("print and minimalist themes never take dynamic color", () => {
    expect(applyDynamicColors(initialDarkTheme, "android", 34)).toBe(initialDarkTheme);
    expect(applyDynamicColors(initialDarkTheme, "ios", "26.0")).toBe(initialDarkTheme);
    expect(applyDynamicColors(minimalistDarkTheme, "android", 34)).toBe(minimalistDarkTheme);
  });
});

describe("reduce transparency", () => {
  it("solidifies Liquid Glass surfaces, disables blur, keeps ambient identity", () => {
    const solid = applyReduceTransparency(liquidGlassTheme, true);
    expect(solid.effects.translucent).toBe(false);
    expect(solid.effects.blurIntensity).toBe(0);
    expect(solid.effects.ambientColors).toEqual(liquidGlassTheme.effects.ambientColors);
    expect(solid.effects.ambientOpacity).toBe(liquidGlassTheme.effects.ambientOpacity);
    expect(solid.colors.islandSurface).not.toContain("rgba");
    expect(solid.colors.surface).not.toContain("rgba");
  });

  it("solidifies One UI 9.0 frosted island/sheet and disables blur", () => {
    const solid = applyReduceTransparency(oneUiDarkTheme, true);
    expect(solid.effects.frostedBlur).toBe(false);
    expect(solid.effects.blurIntensity).toBe(0);
    expect(solid.colors.islandSurface).not.toContain("rgba");
    expect(solid.colors.sheetSurface).not.toContain("rgba");
    // Geometry/hierarchy untouched.
    expect(solid.components.islandWidthFraction).toBe(0.82);
  });

  it("is a no-op when off or the theme is already opaque", () => {
    expect(applyReduceTransparency(liquidGlassTheme, false)).toBe(liquidGlassTheme);
    expect(applyReduceTransparency(initialDarkTheme, true)).toBe(initialDarkTheme);
  });
});
