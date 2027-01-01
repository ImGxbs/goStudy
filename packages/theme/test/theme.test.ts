import { describe, expect, it } from "vitest";

import {
  DEFAULT_THEME,
  getTheme,
  goStudyBrand,
  initialDarkTheme,
  liquidGlassLightTheme,
  themes,
} from "../src/index";

type Rgba = [number, number, number, number];

function parseColor(color: string): Rgba {
  if (color === "transparent") return [0, 0, 0, 0];
  if (color.startsWith("#")) {
    return [
      parseInt(color.slice(1, 3), 16),
      parseInt(color.slice(3, 5), 16),
      parseInt(color.slice(5, 7), 16),
      1,
    ];
  }
  const match = color.match(/rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)/);
  if (!match) throw new Error(`unparseable color ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)];
}

function compositeOver(fg: Rgba, backdrop: Rgba): Rgba {
  const alpha = fg[3];
  return [
    alpha * fg[0] + (1 - alpha) * backdrop[0],
    alpha * fg[1] + (1 - alpha) * backdrop[1],
    alpha * fg[2] + (1 - alpha) * backdrop[2],
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  const channels = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function ratioOf(fg: Rgba, bg: Rgba): number {
  const [lighter, darker] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Opaque-pair contrast (goStudy base pairs). */
function contrastRatio(a: string, b: string): number {
  return ratioOf(parseColor(a), parseColor(b));
}

/**
 * Worst-case contrast of a text/background pair in a theme. For
 * translucent (Liquid Glass) surfaces the background is composited
 * over the app background AND over every ambient color at the
 * theme's ambient opacity — the brightest thing that can show
 * through the glass — and translucent foregrounds composite over
 * that. The dark blur tint only darkens further, so this is the
 * conservative bound.
 */
function themeContrast(
  theme: (typeof themes)[number],
  fg: string,
  bg: string,
  under?: string,
): number {
  const background = parseColor(theme.colors.background);
  const backdrops = [
    background,
    ...theme.effects.ambientColors.map((color) => {
      const [r, g, b] = parseColor(color);
      return compositeOver([r, g, b, theme.effects.ambientOpacity], background);
    }),
  ];
  return Math.min(
    ...backdrops.map((backdrop) => {
      const base = under ? compositeOver(parseColor(under), backdrop) : backdrop;
      const effectiveBg = compositeOver(parseColor(bg), base);
      const effectiveFg = compositeOver(parseColor(fg), effectiveBg);
      return ratioOf(effectiveFg, effectiveBg);
    }),
  );
}

describe("theme tokens", () => {
  it("initial theme is dark with complete token groups", () => {
    expect(initialDarkTheme.dark).toBe(true);
    for (const group of [
      initialDarkTheme.colors,
      initialDarkTheme.typography,
      initialDarkTheme.shape,
      initialDarkTheme.spacing,
      initialDarkTheme.elevation,
      initialDarkTheme.motion,
      initialDarkTheme.effects,
    ]) {
      for (const value of Object.values(group)) {
        expect(value).toBeDefined();
        expect(value).not.toBe("");
      }
    }
    expect(initialDarkTheme.subjectPalette.length).toBeGreaterThanOrEqual(6);
  });

  it("every theme has the same color token keys", () => {
    const reference = Object.keys(initialDarkTheme.colors).sort();
    for (const theme of themes) {
      expect(Object.keys(theme.colors).sort()).toEqual(reference);
    }
  });

  it("meets WCAG AA contrast for main text pairs", () => {
    const { colors } = initialDarkTheme;
    expect(contrastRatio(colors.onSurface, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onSurface, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onSurfaceMuted, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(4.5);
    // UI pass: container pairs carry text/chips, so they must meet AA too.
    expect(
      contrastRatio(colors.onPrimaryContainer, colors.primaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(colors.onSecondaryContainer, colors.secondaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(colors.onSuccessContainer, colors.successContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(colors.onWarningContainer, colors.warningContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onErrorContainer, colors.errorContainer)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(colors.onSurfaceVariant, colors.surfaceVariant)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(colors.onSurfaceMuted, colors.background)).toBeGreaterThanOrEqual(4.5);
    // Approved mockup base style: white title + muted subtitle must
    // stay AA on BOTH stops of every vivid area gradient.
    for (const area of Object.values(initialDarkTheme.areas)) {
      expect(area.gradient).toHaveLength(2);
      for (const stop of area.gradient) {
        expect(contrastRatio(area.onContainer, stop)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(area.onContainerMuted, stop)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(area.onContainer, area.container)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(colors.onCtaSurface, colors.ctaSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onIslandSelected, colors.islandSelected)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(colors.onSurface, colors.islandSurface)).toBeGreaterThanOrEqual(4.5);
  });

  it("spacing follows a 4-pt scale", () => {
    for (const value of Object.values(initialDarkTheme.spacing)) {
      expect(value % 4).toBe(0);
    }
  });

  it("motion tokens carry One UI / M3 / Duolingo bases", () => {
    const { motion } = initialDarkTheme;
    // One UI basic path interpolator.
    expect(motion.curve.oneUi).toEqual([0.22, 0.25, 0, 1]);
    // M3 emphasized easing.
    expect(motion.curve.emphasized).toEqual([0.2, 0, 0, 1]);
    for (const curve of Object.values(motion.curve)) {
      expect(curve).toHaveLength(4);
      for (const point of curve) {
        expect(point).toBeGreaterThanOrEqual(0);
        expect(point).toBeLessThanOrEqual(1);
      }
    }
    // One UI touch floor + M3 duration scale.
    expect(motion.duration.instantMs).toBeGreaterThanOrEqual(100);
    expect(motion.duration.shortMs).toBeGreaterThanOrEqual(50);
    expect(motion.duration.shortMs).toBeLessThanOrEqual(200);
    expect(motion.duration.mediumMs).toBeGreaterThanOrEqual(250);
    expect(motion.duration.mediumMs).toBeLessThanOrEqual(400);
    expect(motion.duration.longMs).toBeGreaterThanOrEqual(450);
    expect(motion.duration.longMs).toBeLessThanOrEqual(600);
    // M3 stagger cascade 30-60ms, capped entrances.
    expect(motion.staggerMs).toBeGreaterThanOrEqual(30);
    expect(motion.staggerMs).toBeLessThanOrEqual(60);
    expect(motion.maxStaggeredEntrances).toBeGreaterThan(0);
    // Springs are physical and press collapses depth slightly.
    for (const spring of Object.values(motion.spring)) {
      expect(spring.damping).toBeGreaterThan(0);
      expect(spring.stiffness).toBeGreaterThan(0);
      expect(spring.mass).toBeGreaterThan(0);
    }
    // Intent tokens (theory item 10): named by intent, frequency
    // rule (repeated subtle, celebration rare), reduced variant
    // per animation, exactly 4 haptic tokens.
    expect(motion.intent.press.durationMs).toBeLessThanOrEqual(120);
    expect(motion.intent.selection.durationMs).toBeLessThanOrEqual(200);
    expect(motion.intent.card.durationMs).toBeLessThanOrEqual(350);
    expect(motion.intent.celebration.frequency).toBe("rare");
    expect(motion.intent.flip.reducedVariant).toBe("crossfade");
    expect(motion.intent.shake.reducedVariant).toBe("static-border");
    for (const token of Object.values(motion.intent)) {
      if (token.frequency === "repeated") {
        expect(token.maxScaleDeviation).toBeLessThanOrEqual(0.03);
      }
      expect(token.reducedVariant).toBeTruthy();
    }
    expect(Object.keys(motion.haptic)).toHaveLength(4);
    expect(motion.press.scale).toBeLessThan(1);
    expect(motion.press.scale).toBeGreaterThan(0.9);
    expect(motion.press.translateY).toBeGreaterThan(0);
    // Screen transitions: M3 medium band, exit shorter than enter
    // (accelerate out / decelerate in), floors keep surfaces present
    // so no transition dips to bare background or cuts dry.
    const { transition } = motion;
    expect(transition.tabMs).toBeGreaterThanOrEqual(250);
    expect(transition.tabMs).toBeLessThanOrEqual(400);
    expect(transition.sectionEnterMs).toBeGreaterThanOrEqual(250);
    expect(transition.sectionEnterMs).toBeLessThanOrEqual(400);
    expect(transition.sectionExitMs).toBeLessThan(transition.sectionEnterMs);
    expect(transition.fadeThroughMs).toBeLessThan(transition.sectionEnterMs);
    expect(transition.tabSlideDistance).toBeGreaterThan(0);
    expect(transition.sectionSlideDistance).toBeGreaterThan(0);
    expect(transition.scaleFrom).toBeLessThan(1);
    expect(transition.scaleFrom).toBeGreaterThan(0.95);
    expect(transition.incomingOpacityFloor).toBeGreaterThan(0.35);
    expect(transition.incomingOpacityFloor).toBeLessThan(1);
    expect(transition.outgoingOpacityFloor).toBeGreaterThan(0);
    expect(transition.outgoingOpacityFloor).toBeLessThan(transition.incomingOpacityFloor);
  });

  it("sheet + celebration tokens per theme voice (Pilot A)", () => {
    // goStudy/One UI default.
    expect(initialDarkTheme.motion.sheet).toMatchObject({ enterMs: 260, exitMs: 160, riseDp: 56 });
    expect(initialDarkTheme.motion.curve.sheet).toEqual([0.22, 0.25, 0, 1]);
    expect(initialDarkTheme.motion.intent.shake.durationMs).toBe(200);
    expect(initialDarkTheme.motion.intent.feedback.durationMs).toBe(300);
    // Liquid Glass (dark + light pair): own sheet curve/springs.
    for (const theme of [liquidGlassTheme, liquidGlassLightTheme]) {
      expect(theme.motion.sheet).toMatchObject({
        enterMs: 260,
        exitMs: 180,
        backdropMs: 180,
        shellOpacityMs: 200,
        lowEndMs: 200,
        reducedMs: 80,
        riseDp: 56,
      });
      expect(theme.motion.curve.sheet).toEqual([0.32, 0.72, 0, 1]);
      expect(theme.motion.spring.press).toEqual({ damping: 22, stiffness: 340, mass: 1 });
      expect(theme.motion.spring.celebration).toEqual({ damping: 16, stiffness: 260, mass: 1 });
      expect(theme.motion.intent.celebration.spring).toBe("celebration");
    }
    // Material: feedback/celebration spatialDefault, press spatialFast.
    const material = getTheme("material-dark").motion;
    expect(material.sheet).toMatchObject({ enterMs: 300, exitMs: 200 });
    expect(material.curve.sheet).toEqual([0.05, 0.7, 0.1, 1]);
    expect(material.spring.press).toEqual(material.scheme.spatialFast);
    expect(material.spring.celebration).toEqual(material.scheme.spatialDefault);
    expect(material.spring[material.intent.feedback.spring]).toEqual(
      material.scheme.spatialDefault,
    );
    expect(material.spring[material.intent.celebration.spring]).toEqual(
      material.scheme.spatialDefault,
    );
    expect(material.spring[material.intent.press.spring]).toEqual(material.scheme.spatialFast);
  });

  it("flip curve per theme voice (Pilot B)", () => {
    expect(initialDarkTheme.motion.curve.flip).toEqual([0.5, 0, 0.3, 1]);
    expect(initialDarkTheme.motion.intent.flip).toMatchObject({
      durationMs: 320,
      curve: "flip",
      reducedVariant: "crossfade",
    });
    for (const theme of [liquidGlassTheme, liquidGlassLightTheme]) {
      expect(theme.motion.curve.flip).toEqual([0.45, 0.05, 0.25, 1]);
      expect(theme.motion.intent.flip.curve).toBe("flip");
    }
    expect(getTheme("material-dark").motion.curve.flip).toEqual([0.4, 0, 0.2, 1]);
    expect(getTheme("material-light").motion.curve.flip).toEqual([0.4, 0, 0.2, 1]);
  });

  it("getTheme falls back to the default theme", () => {
    expect(getTheme("does-not-exist")).toBe(DEFAULT_THEME);
    expect(getTheme(initialDarkTheme.id)).toBe(initialDarkTheme);
  });
});

import {
  SYSTEM_THEME_ID,
  liquidGlassTheme,
  minimalistDarkTheme,
  oneUiDarkTheme,
  oneUiLightTheme,
  resolveTheme,
} from "../src/index";

describe("Stage 10 themes", () => {
  it("ships goStudy, One UI, Liquid Glass, Material 3 and minimalist", () => {
    expect(themes.map((theme) => theme.id)).toEqual([
      "initial-dark",
      "one-ui-dark",
      "one-ui-light",
      "liquid-glass",
      "material-dark",
      "material-light",
      "minimalist-dark",
      "minimalist-light",
    ]);
    expect(new Set(themes.map((theme) => theme.id)).size).toBe(themes.length);
    expect(themes.filter((theme) => !theme.dark)).toHaveLength(3);
  });

  it("every theme is token-complete with identical structure tokens", () => {
    const colorKeys = Object.keys(initialDarkTheme.colors).sort();
    const areaKeys = Object.keys(initialDarkTheme.areas).sort();
    for (const theme of themes) {
      expect(Object.keys(theme.colors).sort()).toEqual(colorKeys);
      expect(Object.keys(theme.areas).sort()).toEqual(areaKeys);
      for (const area of Object.values(theme.areas)) {
        expect(area.gradient).toHaveLength(2);
        for (const value of Object.values(area)) expect(value).toBeDefined();
      }
      // Appearance only: spacing and motion (layout/behavior) are
      // byte-identical across themes; only color/type/shape/effects vary.
      expect(theme.spacing).toEqual(initialDarkTheme.spacing);
      // Material and Liquid Glass carry their own motion voice
      // (Pilot A), Minimalist calms celebration/feedback (Pilot C
      // B: flat celebrates flat); every other theme keeps the
      // shared motion.
      if (
        !theme.id.startsWith("material-") &&
        !theme.id.startsWith("liquid-glass") &&
        !theme.id.startsWith("minimalist-") &&
        !theme.id.startsWith("one-ui-")
      ) {
        expect(theme.motion).toEqual(initialDarkTheme.motion);
      }
      expect(theme.subjectPalette.length).toBeGreaterThanOrEqual(6);
      expect(theme.typography.body).toBeGreaterThanOrEqual(15);
      expect(theme.typography.caption).toBeGreaterThanOrEqual(12);
      expect(theme.nameKey).toMatch(/^settings\.theme/);
      expect(theme.descriptionKey).toMatch(/^settings\.theme/);
    }
  });

  it("every theme meets WCAG AA on text and card pairs", () => {
    for (const theme of themes) {
      const c = theme.colors;
      const pairs: [string, string, string?][] = [
        [c.onSurface, c.background],
        [c.onSurface, c.surface],
        [c.onSurface, c.surfaceElevated],
        [c.onSurface, c.surfaceContainerLow],
        [c.onSurface, c.surfaceContainer],
        [c.onSurface, c.surfaceContainerHigh],
        [c.onSurface, c.surfaceContainerHighest],
        [c.onSurfaceMuted, c.background],
        [c.onSurfaceMuted, c.surface],
        [c.onSurfaceMuted, c.surfaceContainerLow],
        [c.onPrimary, c.primary],
        [c.onPrimaryContainer, c.primaryContainer],
        [c.onSecondary, c.secondary],
        [c.onSecondaryContainer, c.secondaryContainer],
        [c.onTertiary, c.tertiary],
        [c.onTertiaryContainer, c.tertiaryContainer],
        [c.onSuccessContainer, c.successContainer],
        [c.onWarningContainer, c.warningContainer],
        [c.onErrorContainer, c.errorContainer],
        [c.onSurfaceVariant, c.surfaceVariant],
        [c.onCtaSurface, c.ctaSurface],
        // Selected segment sits on the island surface, not bare ambient.
        [c.onIslandSelected, c.islandSelected, c.islandSurface],
        [c.onSurface, c.islandSurface],
        [c.onSurfaceMuted, c.islandSurface],
        [c.onFilledButton, c.filledButton],
        [c.onTonalButton, c.tonalButton],
        [c.onOutlinedButton, c.outlinedButtonSurface],
        [c.onChipSurface, c.chipSurface],
        [c.onChipSelectedSurface, c.chipSelectedSurface],
        [c.inverseOnSurface, c.inverseSurface],
      ];
      for (const [fg, bg, under] of pairs) {
        expect(
          themeContrast(theme, fg, bg, under),
          `${theme.id} ${fg} on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      for (const area of Object.values(theme.areas)) {
        for (const stop of area.gradient) {
          expect(themeContrast(theme, area.onContainer, stop)).toBeGreaterThanOrEqual(4.5);
          expect(themeContrast(theme, area.onContainerMuted, stop)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("personalities differ in shape/effects, minimalist has no decoration", () => {
    expect(oneUiDarkTheme.shape.extraLarge).toBeGreaterThan(initialDarkTheme.shape.extraLarge);
    expect(liquidGlassTheme.effects.blurIntensity).toBeGreaterThan(0);
    expect(liquidGlassTheme.effects.decorativeShapeOpacity).toBeGreaterThan(
      initialDarkTheme.effects.decorativeShapeOpacity,
    );
    expect(minimalistDarkTheme.effects.decorativeIconOpacity).toBe(0);
    expect(minimalistDarkTheme.effects.decorativeShapeOpacity).toBe(0);
    expect(minimalistDarkTheme.shape.extraLarge).toBeLessThan(initialDarkTheme.shape.extraLarge);
  });

  it("system follows OS scheme, unknown ids fall back to goStudy", () => {
    expect(resolveTheme(SYSTEM_THEME_ID, true)).toBe(oneUiDarkTheme);
    expect(resolveTheme(SYSTEM_THEME_ID, false)).toBe(oneUiLightTheme);
    expect(resolveTheme("liquid-glass", false)).toBe(liquidGlassTheme);
    expect(resolveTheme("nope", true)).toBe(DEFAULT_THEME);
  });
});

import {
  materialDarkTheme,
  materialLightTheme,
  minimalistLightTheme,
  oneUiDarkTheme as oneUiDark,
} from "../src/index";

describe("theme authenticity (Gabriel: glass must be transparent, Material must look Material)", () => {
  it("Liquid Glass is real translucency: low-alpha surfaces, blur, ambient, specular", () => {
    const glass = liquidGlassTheme;
    expect(glass.effects.translucent).toBe(true);
    expect(glass.effects.blurIntensity).toBeGreaterThan(0);
    expect(glass.effects.ambientColors.length).toBeGreaterThanOrEqual(3);
    expect(glass.effects.ambientOpacity).toBeGreaterThan(0.3);
    expect(glass.components.cardStyle).toBe("glass");
    expect(glass.components.chipStyle).toBe("glass");
    // Surfaces the user looks through must actually let content show.
    for (const surface of [
      glass.colors.surface,
      glass.colors.surfaceContainerLow,
      glass.colors.surfaceContainer,
      glass.colors.surfaceContainerHigh,
      glass.colors.islandSurface,
      glass.colors.chipSurface,
      glass.colors.tonalButton,
      glass.colors.outlinedButtonSurface,
    ]) {
      expect(parseColor(surface)[3], surface).toBeLessThan(0.6);
    }
    for (const area of Object.values(glass.areas)) {
      for (const stop of area.gradient) {
        expect(parseColor(stop)[3], stop).toBeLessThan(0.75);
      }
    }
    // Specular highlight is a bright edge, not a faint border.
    expect(parseColor(glass.colors.specular)[3]).toBeGreaterThan(0.5);
    expect(glass.effects.specularWidth).toBeGreaterThan(1);
    // Blur/translucency exist ONLY in Liquid Glass: other themes pay
    // zero blur cost and stay opaque.
    for (const theme of themes) {
      if (theme.id === "liquid-glass") continue;
      expect(theme.effects.blurIntensity, theme.id).toBe(0);
      expect(theme.effects.translucent, theme.id).toBe(false);
      expect(parseColor(theme.colors.surface)[3], theme.id).toBe(1);
      expect(parseColor(theme.colors.islandSurface)[3], theme.id).toBe(1);
    }
  });

  it("Material 3 carries the exact baseline tonal palette (light + dark)", () => {
    const light = materialLightTheme.colors;
    expect(light.primary).toBe("#6750A4");
    expect(light.onPrimary).toBe("#FFFFFF");
    expect(light.primaryContainer).toBe("#EADDFF");
    expect(light.onPrimaryContainer).toBe("#21005D");
    expect(light.secondary).toBe("#625B71");
    expect(light.secondaryContainer).toBe("#E8DEF8");
    expect(light.tertiary).toBe("#7D5260");
    expect(light.tertiaryContainer).toBe("#FFD8E4");
    expect(light.surface).toBe("#FEF7FF");
    expect(light.onSurface).toBe("#1D1B20");
    expect(light.surfaceContainerLowest).toBe("#FFFFFF");
    expect(light.surfaceContainerLow).toBe("#F7F2FA");
    expect(light.surfaceContainer).toBe("#F3EDF7");
    expect(light.surfaceContainerHigh).toBe("#ECE6F0");
    expect(light.surfaceContainerHighest).toBe("#E6E0E9");
    expect(light.outline).toBe("#79747E");
    expect(light.outlineVariant).toBe("#CAC4D0");
    expect(light.error).toBe("#BA1A1A");

    const dark = materialDarkTheme.colors;
    expect(dark.primary).toBe("#D0BCFF");
    expect(dark.onPrimary).toBe("#381E72");
    expect(dark.primaryContainer).toBe("#4F378B");
    expect(dark.onPrimaryContainer).toBe("#EADDFF");
    expect(dark.secondary).toBe("#CCC2DC");
    expect(dark.secondaryContainer).toBe("#4A4458");
    expect(dark.tertiary).toBe("#EFB8C8");
    expect(dark.tertiaryContainer).toBe("#633B48");
    expect(dark.surface).toBe("#141218");
    expect(dark.onSurface).toBe("#E6E0E9");
    expect(dark.surfaceContainerLowest).toBe("#0F0D13");
    expect(dark.surfaceContainerLow).toBe("#1D1B20");
    expect(dark.surfaceContainer).toBe("#211F26");
    expect(dark.surfaceContainerHigh).toBe("#2B2930");
    expect(dark.surfaceContainerHighest).toBe("#36343B");
    expect(dark.outline).toBe("#938F99");
    expect(dark.outlineVariant).toBe("#49454F");
    expect(dark.error).toBe("#FFB4AB");
  });

  it("Material 3 Expressive shape/elevation/state-layer/type/component tokens", () => {
    for (const theme of [materialLightTheme, materialDarkTheme]) {
      expect(theme.shape.extraSmall).toBe(4);
      expect(theme.shape.small).toBe(8);
      expect(theme.shape.medium).toBe(12);
      expect(theme.shape.large).toBe(16);
      expect(theme.shape.extraLarge).toBe(28);
      expect(theme.shape.card).toBe(12);
      expect(theme.shape.chip).toBe(12);
      expect(theme.shape.button).toBe(theme.shape.full);
      expect(theme.elevation).toEqual({
        level0: 0,
        level1: 1,
        level2: 3,
        level3: 6,
        level4: 8,
        level5: 12,
      });
      expect(theme.effects.stateLayerOpacity).toEqual({
        hover: 0.08,
        focus: 0.1,
        pressed: 0.1,
      });
      expect(parseColor(theme.colors.statePressed)[3]).toBeCloseTo(0.1);
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.decorativeIconOpacity).toBe(0);
      expect(theme.components.cardStyle).toBe("tonal");
      expect(theme.components.navigationIndicator).toBe("segment");
      expect(theme.components.navigationBorderWidth).toBe(0);
      expect(theme.components.segmentedStyle).toBe("segmented");
      expect(theme.components.chipStyle).toBe("outlined");
      // Filled = primary, tonal = secondaryContainer, outlined =
      // transparent + outline; nav indicator = secondaryContainer.
      expect(theme.colors.filledButton).toBe(theme.colors.primary);
      expect(theme.colors.tonalButton).toBe(theme.colors.secondaryContainer);
      expect(theme.colors.outlinedButtonSurface).toBe("transparent");
      expect(theme.colors.outlinedButtonBorder).toBe(theme.colors.outline);
      expect(theme.colors.islandSurface).toBe(theme.colors.surfaceContainer);
      expect(theme.colors.islandSelected).toBe(theme.colors.secondaryContainer);
      expect(theme.colors.chipSelectedSurface).toBe(theme.colors.secondaryContainer);
      expect(theme.colors.chipSurface).toBe("transparent");
      // Flat tonal area cards: no gradient stops differ.
      for (const area of Object.values(theme.areas)) {
        expect(area.gradient[0]).toBe(area.gradient[1]);
      }
      // MD3 type scale anchors.
      expect(theme.typography.display).toBe(36);
      expect(theme.typography.headline).toBe(28);
      expect(theme.typography.heading).toBe(22);
      expect(theme.typography.body).toBe(16);
      expect(theme.typography.letterSpacingBody).toBe(0.5);
      expect(theme.typography.label).toBe(14);
    }
  });

  it("One UI 9.0 is squircle + soft shadow + neutral blocks; minimalist is flat", () => {
    expect(oneUiDark.shape.card).toBe(26);
    expect(oneUiDark.effects.cornerCurve).toBe("continuous");
    expect(oneUiDark.effects.shadowRadius).toBeGreaterThanOrEqual(18);
    expect(oneUiDark.components.cardStyle).toBe("neutral");
    expect(oneUiDark.colors.filledButton).toBe("#0072DE");
    expect(oneUiLightTheme.colors.surfaceContainerLow).toBe("#FFFFFF");
    expect(oneUiLightTheme.colors.background).not.toBe("#FFFFFF");

    for (const theme of [minimalistDarkTheme, minimalistLightTheme]) {
      expect(theme.effects.gradientEnabled).toBe(false);
      expect(theme.effects.decorativeIconOpacity).toBe(0);
      expect(theme.effects.decorativeShapeOpacity).toBe(0);
      expect(theme.effects.shadowOpacity).toBe(0);
      expect(Object.values(theme.elevation).every((level) => level === 0)).toBe(true);
      expect(theme.components.cardStyle).toBe("flat");
      expect(theme.components.chipStyle).toBe("outlined");
      expect(theme.colors.outlinedButtonSurface).toBe("transparent");
      expect(theme.colors.chipSurface).toBe("transparent");
      for (const area of Object.values(theme.areas)) {
        expect(area.gradient[0]).toBe(area.gradient[1]);
      }
    }
  });

  it("goStudy default theme is the identity prints, token for token (Gabriel 2026-12-23)", () => {
    // Exact icon stops, exported as brand tokens.
    expect(goStudyBrand.background).toBe("#0B0714");
    expect(goStudyBrand.gGradient).toEqual(["#FF2D96", "#913CFF"]);
    expect(goStudyBrand.sGradient).toEqual(["#FF8C00", "#FF2D6E"]);
    expect(goStudyBrand.spark).toBe("#FFFFFF");
    // Print neutrals verbatim (tools/visual-identity-preview.py):
    // background/surface/elevated/muted/island/border/chip outline.
    const c = initialDarkTheme.colors;
    expect(c.background).toBe("#0B0714");
    expect(c.surface).toBe("#150F1F");
    expect(c.surfaceElevated).toBe("#21242D");
    expect(c.surfaceVariant).toBe("#21242D");
    expect(c.onSurfaceMuted).toBe("#B8BDC9");
    expect(c.islandSurface).toBe("#24262D");
    expect(c.islandBorder).toBe("#3A3E49");
    expect(c.outline).toBe("#707888");
    expect(c.chipSurface).toBe("#21242D");
    expect(c.chipBorder).toBe("#707888");
    expect(c.badgeSurface).toBe("#21242D");
    expect(c.glassSurface).toBe("rgba(255,255,255,0.18)");
    expect(c.glassBorder).toBe("rgba(255,255,255,0.30)");
    expect(c.islandSelected).toBe("#913CFF");
    expect(c.filledButton).toBe("#913CFF");
    expect(c.chipSelectedSurface).toBe("#913CFF");
    expect(c.ctaSurface).toBe("#FFFFFF");
    expect(c.onCtaSurface).toBe("#111318");
    expect(contrastRatio(c.onIslandSelected, c.islandSelected)).toBeGreaterThanOrEqual(4.5);
    // Area gradients + accents are the print stops verbatim;
    // white text is AA on both stops of every area. The raw
    // brand gradients stay reserved for the one "do now" hero /
    // progress / primary action (white on raw pink/orange fails
    // AA, so they never carry card text directly).
    expect(contrastRatio("#FFFFFF", goStudyBrand.gGradient[0])).toBeLessThan(4.5);
    expect(contrastRatio("#FFFFFF", goStudyBrand.sGradient[0])).toBeLessThan(4.5);
    const printAreas = {
      home: [["#075985", "#1E3A8A"], "#7DD3FC"],
      study: [["#047857", "#065F46"], "#6EE7B7"],
      practice: [["#BE185D", "#831843"], "#F9A8D4"],
      planning: [["#C2410C", "#7C2D12"], "#FDBA74"],
      settings: [["#0F766E", "#134E4A"], "#5EEAD4"],
      ai: [["#6D28D9", "#4C1D95"], "#C4B5FD"],
    } as const;
    for (const [name, [gradient, accent]] of Object.entries(printAreas)) {
      const area = initialDarkTheme.areas[name as keyof typeof printAreas];
      expect(area.gradient, name).toEqual([...gradient]);
      expect(area.accent, name).toBe(accent);
      expect(area.container, name).toBe(gradient[1]);
    }
    // Primary is the icon violet tinted for AA text on the icon
    // background (raw violet is 4.07:1 there).
    expect(contrastRatio("#913CFF", c.background)).toBeLessThan(4.5);
    expect(contrastRatio(c.primary, c.background)).toBeGreaterThanOrEqual(4.5);
    // Print geometry + type (920px print / 2.23 = dp) and the
    // flat, shadow-free rendering the prints show (perf).
    expect(initialDarkTheme.shape).toMatchObject({ card: 20, hero: 22, tile: 13 });
    expect(initialDarkTheme.typography).toMatchObject({
      display: 29,
      title: 24,
      heading: 17,
      body: 15,
      label: 14,
      caption: 12,
    });
    expect(Object.values(initialDarkTheme.elevation).every((level) => level === 0)).toBe(true);
    expect(initialDarkTheme.effects.shadowOpacity).toBe(0);
    expect(initialDarkTheme.effects.cardBorderWidth).toBe(0);
    expect(initialDarkTheme.effects.decorativeIconOpacity).toBe(0);
    expect(initialDarkTheme.effects.decorativeShapeOpacity).toBe(0.1);
    expect(initialDarkTheme.effects.gradientEnabled).toBe(true);
    expect(initialDarkTheme.effects.blurIntensity).toBe(0);
  });

  it("brand recolor leaves the other seven themes authentic and unchanged", () => {
    // Shared dark subject palette + semantic set are pinned
    // literals: One UI dark / Liquid Glass / Material dark keep
    // the pre-brand values even though the default theme moved.
    const pinnedPalette = [
      "#60A5FA",
      "#34D399",
      "#FBBF24",
      "#FB7185",
      "#A78BFA",
      "#22D3EE",
      "#FB923C",
      "#A3E635",
    ];
    for (const theme of [oneUiDark, liquidGlassTheme]) {
      expect(theme.subjectPalette, theme.id).toEqual(pinnedPalette);
      expect(theme.colors.background, theme.id).not.toBe(goStudyBrand.background);
    }
    expect(oneUiDark.colors.success).toBe("#7BD88F");
    // One UI 9.0 neutral capsule, never blue.
    expect(oneUiDark.colors.islandSelected).toBe("#4A4A4F");
    expect(initialDarkTheme.subjectPalette).not.toEqual(pinnedPalette);
  });

  it("every theme exposes the complete extended token surface", () => {
    const groups = ["colors", "typography", "shape", "elevation", "effects", "components"] as const;
    for (const group of groups) {
      const reference = Object.keys(initialDarkTheme[group]).sort();
      for (const theme of themes) {
        expect(Object.keys(theme[group]).sort(), `${theme.id}.${group}`).toEqual(reference);
      }
    }
    for (const theme of themes) {
      // Surface-container ladder + outline pair always resolve.
      for (const tier of [
        theme.colors.surfaceContainerLowest,
        theme.colors.surfaceContainerLow,
        theme.colors.surfaceContainer,
        theme.colors.surfaceContainerHigh,
        theme.colors.surfaceContainerHighest,
        theme.colors.outline,
        theme.colors.outlineVariant,
      ]) {
        expect(() => parseColor(tier)).not.toThrow();
      }
      expect(theme.shape.card).toBeGreaterThan(0);
      expect(theme.shape.chip).toBeGreaterThan(0);
      expect(theme.shape.island).toBeGreaterThan(0);
    }
  });

  it("question reading scale stays in the comfortable band in every theme", () => {
    // Gabriel 2026-12-22: stems rendered at title size (28sp bold)
    // filled the screen. Reading tokens must never approach that.
    for (const theme of themes) {
      const t = theme.typography;
      expect(t.questionStem, theme.id).toBeGreaterThanOrEqual(16);
      expect(t.questionStem, theme.id).toBeLessThanOrEqual(18);
      expect(t.questionAlternative, theme.id).toBeGreaterThanOrEqual(15);
      expect(t.questionAlternative, theme.id).toBeLessThanOrEqual(17);
      expect(t.questionBaseText, theme.id).toBe(t.questionStem - 1);
      expect(t.questionMeta, theme.id).toBeLessThanOrEqual(13);
      expect(t.readingLineHeightMultiplier, theme.id).toBeGreaterThanOrEqual(1.45);
      expect(t.questionStem, theme.id).toBeLessThan(t.title);
    }
  });

  it("question text pairs meet WCAG AA on the neutral reading surfaces", () => {
    for (const theme of themes) {
      const c = theme.colors;
      // Stem on the neutral card, base text on its inset block,
      // alternatives on option rows (resting + selected), meta chips.
      expect(
        themeContrast(theme, c.onSurface, c.surfaceContainerLow),
        theme.id,
      ).toBeGreaterThanOrEqual(4.5);
      expect(themeContrast(theme, c.onSurface, c.surfaceVariant), theme.id).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        themeContrast(theme, c.onPrimaryContainer, c.primaryContainer),
        theme.id,
      ).toBeGreaterThanOrEqual(4.5);
      expect(themeContrast(theme, c.onChipSurface, c.chipSurface), theme.id).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
