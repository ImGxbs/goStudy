import { describe, expect, it } from "vitest";
import {
  ANDROID_DYNAMIC_ROLES_EXACT,
  initialDarkTheme,
  materialDarkTheme,
  materialLightTheme,
  oneUiDarkTheme,
  themes,
} from "../src/index";

describe("Material 3 Expressive (Google criteria)", () => {
  it("only Material themes are expressive", () => {
    for (const theme of themes) {
      expect(theme.components.expressive, theme.id).toBe(theme.id.startsWith("material-"));
    }
    expect(initialDarkTheme.shape.card).toBe(20);
    expect(oneUiDarkTheme.shape.card).toBe(26);
  });
  it("15 baseline + 15 emphasized type roles, one weight step up, no 800", () => {
    for (const theme of [materialDarkTheme, materialLightTheme]) {
      expect(Object.keys(theme.typography.scale)).toHaveLength(15);
      expect(Object.keys(theme.typography.emphasizedScale)).toHaveLength(15);
      expect(theme.typography.scale.displayLarge).toMatchObject({
        fontSize: 57,
        lineHeight: 64,
        fontWeight: "400",
      });
      expect(theme.typography.scale.bodyLarge).toMatchObject({ fontSize: 16, lineHeight: 24 });
      expect(theme.typography.scale.labelSmall).toMatchObject({
        fontSize: 11,
        lineHeight: 16,
        fontWeight: "500",
      });
      expect(theme.typography.emphasizedScale.bodyLarge.fontWeight).toBe("500");
      expect(theme.typography.emphasizedScale.labelLarge.fontWeight).toBe("700");
      expect(theme.typography.fontFamily).toBe("Roboto");
      // Reading scale unchanged.
      expect(theme.typography.questionStem).toBeGreaterThanOrEqual(16);
      expect(theme.typography.questionStem).toBeLessThanOrEqual(18);
    }
  });
  it("expanded shape scale and component geometry", () => {
    for (const theme of [materialDarkTheme, materialLightTheme]) {
      expect(theme.shape).toMatchObject({
        none: 0,
        extraSmall: 4,
        small: 8,
        medium: 12,
        large: 16,
        largeIncreased: 20,
        extraLarge: 28,
        extraLargeIncreased: 32,
        extraExtraLarge: 48,
        card: 12,
        hero: 32,
        chip: 12,
      });
      expect(theme.components.buttonSizes).toEqual({ xs: 32, s: 40, m: 56, l: 96, xl: 136 });
      expect(theme.components).toMatchObject({
        buttonPaddingHorizontal: 16,
        chipSelectedRadius: 999,
        progressTrackHeight: 4,
        listInnerRadius: 4,
        listOuterRadius: 16,
        switchHandleOff: 16,
        switchHandleOn: 24,
        switchHandlePressed: 28,
        responderHeight: 56,
      });
      expect(theme.colors.chipBorder).toBe(theme.colors.outlineVariant);
      expect(theme.areas.planning.container).toBe(theme.colors.surfaceContainerHigh);
      expect(theme.areas.planning.container).not.toBe(theme.colors.errorContainer);
    }
  });
  it("motion physics: spatial overshoots, effects critically damped", () => {
    const scheme = materialDarkTheme.motion.scheme;
    expect(scheme.spatialFast.stiffness).toBe(800);
    expect(scheme.spatialDefault.stiffness).toBe(380);
    expect(scheme.spatialSlow.stiffness).toBe(200);
    for (const spring of [scheme.effectsFast, scheme.effectsDefault, scheme.effectsSlow]) {
      expect(spring.damping / (2 * Math.sqrt(spring.stiffness))).toBeCloseTo(1, 2);
    }
    expect(scheme.spatialFast.damping / (2 * Math.sqrt(800))).toBeCloseTo(0.6, 2);
  });
  it("Android 14+ exact role resources, fixed roles unsuffixed", () => {
    expect(ANDROID_DYNAMIC_ROLES_EXACT.dark.primary).toBe("@android:color/system_primary_dark");
    expect(ANDROID_DYNAMIC_ROLES_EXACT.light.surfaceContainerHigh).toBe(
      "@android:color/system_surface_container_high_light",
    );
    expect(ANDROID_DYNAMIC_ROLES_EXACT.dark.primaryFixed).toBe(
      "@android:color/system_primary_fixed",
    );
    expect(ANDROID_DYNAMIC_ROLES_EXACT.dark.chipBorder).toBe(
      "@android:color/system_outline_variant_dark",
    );
  });
});
