import { describe, expect, it } from "vitest";

import {
  ONE_UI_DYNAMIC_ROLES,
  initialDarkTheme,
  liquidGlassTheme,
  materialDarkTheme,
  minimalistDarkTheme,
  oneUiDarkTheme,
  oneUiLightTheme,
  themes,
} from "../src/index";

/**
 * One UI 9.0 (Gabriel approved the 14 sketch boards, 2027-01-01):
 * Samsung blue, neutral selection capsule, frosted island/sheet,
 * grouped lists, collapsing title, bottom search, thick sliders,
 * thin progress, 600/700 weights, neutral focus blocks — in this
 * theme only. Other themes keep their tokens untouched.
 */
describe("One UI 9.0 theme", () => {
  const pair = [oneUiDarkTheme, oneUiLightTheme];

  it("Samsung blue tokens, Google blue gone", () => {
    expect(oneUiDarkTheme.colors.primary).toBe("#0381FE");
    expect(oneUiLightTheme.colors.filledButton).toBe("#0072DE");
    expect(oneUiDarkTheme.colors.filledButton).toBe("#0072DE");
    for (const theme of pair) {
      expect(Object.values(theme.colors)).not.toContain("#0B57D0");
      expect(theme.colors.chipSelectedSurface).toBe("#0072DE");
    }
  });

  it("neutral selection capsule on island and segmented, never blue", () => {
    expect(oneUiDarkTheme.colors.islandSelected).toBe("#4A4A4F");
    expect(oneUiLightTheme.colors.islandSelected).toBe("#E3E3EA");
    for (const theme of pair) {
      expect(theme.components.segmentedStyle).toBe("one-ui");
      expect(theme.components.navigationBorderWidth).toBe(0);
      // The dynamic map can never repaint the capsule either.
      expect(ONE_UI_DYNAMIC_ROLES.dark.islandSelected).toBeUndefined();
      expect(ONE_UI_DYNAMIC_ROLES.light.islandSelected).toBeUndefined();
    }
  });

  it("frosted island/sheet: translucent, strong blur, no gradient/ambient", () => {
    for (const theme of pair) {
      expect(theme.effects.frostedBlur).toBe(true);
      expect(theme.effects.translucent).toBe(false);
      expect(theme.effects.blurIntensity).toBeGreaterThanOrEqual(60);
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.ambientColors).toHaveLength(0);
      expect(theme.effects.specularWidth).toBe(0);
      expect(theme.colors.islandSurface).toMatch(/^rgba\(/);
      expect(theme.colors.sheetSurface).toMatch(/^rgba\(/);
      // Island ~82% of the window, as measured/sketched.
      expect(theme.components.islandWidthFraction).toBe(0.82);
    }
  });

  it("structural 9.0 tokens: grouped list, collapsing title, bottom search", () => {
    for (const theme of pair) {
      expect(theme.components.groupedList).toBe(true);
      expect(theme.components.collapsingTitle).toBe(true);
      expect(theme.components.bottomSearch).toBe(true);
      expect(theme.components.textFieldStyle).toBe("borderless");
      expect(theme.components.cardStyle).toBe("neutral");
    }
  });

  it("thick sliders, circular thumb, thin progress, circular controls", () => {
    for (const theme of pair) {
      expect(theme.components.sliderTrackHeight).toBe(14);
      expect(theme.components.sliderThumbSize).toBe(28);
      expect(theme.components.progressTrackHeight).toBeLessThanOrEqual(5);
      expect(theme.shape.chip).toBe(999);
      expect(theme.shape.button).toBe(999);
      expect(theme.components.iconButtonSize).toBeGreaterThanOrEqual(48);
      expect(theme.components.tabMinHeight).toBeGreaterThanOrEqual(48);
      expect(theme.components.buttonHeight).toBeGreaterThanOrEqual(48);
    }
  });

  it("600/700 weights only, own motion curve", () => {
    for (const theme of pair) {
      expect(theme.typography.maxFontWeight).toBe(700);
      expect(theme.components.buttonLabelWeight).toBe("700");
      expect(theme.components.chipLabelWeight).toBe("600");
      for (const role of Object.values(theme.typography.scale)) {
        expect(["400", "500", "600", "700"]).toContain(role.fontWeight);
      }
      expect(theme.motion.intent.selection.curve).toBe("oneUi");
      expect(theme.motion.intent.card.curve).toBe("oneUi");
      expect(theme.motion.curve.oneUi).toEqual([0.22, 0.25, 0, 1]);
    }
  });

  it("neutral focus blocks: area surfaces are neutral, color in accent only", () => {
    for (const area of Object.values(oneUiDarkTheme.areas)) {
      expect(area.gradient).toEqual(["#1C1C1C", "#171717"]);
      expect(area.onContainer).toBe("#FAFAFA");
    }
    for (const area of Object.values(oneUiLightTheme.areas)) {
      expect(area.gradient).toEqual(["#FFFFFF", "#FFFFFF"]);
      expect(area.onContainer).toBe("#111114");
    }
  });

  it("other themes keep their identity tokens (no 9.0 leak)", () => {
    for (const theme of themes) {
      if (theme.id.startsWith("one-ui-")) continue;
      expect(theme.effects.frostedBlur, theme.id).toBe(false);
      expect(theme.components.groupedList, theme.id).toBe(false);
      expect(theme.components.collapsingTitle, theme.id).toBe(false);
      expect(theme.components.bottomSearch, theme.id).toBe(false);
      expect(theme.components.islandWidthFraction, theme.id).toBe(0);
      expect(theme.components.sliderTrackHeight, theme.id).toBe(0);
      expect(theme.typography.maxFontWeight, theme.id).toBe(800);
    }
    expect(initialDarkTheme.effects.brandGradientEnabled).toBe(true);
    expect(liquidGlassTheme.effects.translucent).toBe(true);
    expect(materialDarkTheme.components.expressive).toBe(true);
    expect(minimalistDarkTheme.components.cardStyle).toBe("flat");
  });
});
