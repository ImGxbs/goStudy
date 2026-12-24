import { describe, expect, it } from "vitest";

import { goStudyBrand, themes, type Theme } from "../src/index";

/**
 * Pre-APK Slice 3 (M6) — muted/placeholder/disabled AA matrix.
 *
 * Every text role is checked on every surface it is actually
 * rendered on in the app (audited from component usage), across all
 * 8 themes. Translucent (Liquid Glass) surfaces composite over the
 * app background AND over every ambient color at full ambient
 * opacity — the brightest backdrop that can show through — so the
 * matrix is the worst case, not the average case.
 *
 * Deliberately NOT asserted (not real placements): muted text on
 * CTA/filled/selected surfaces (those carry onCta/onFilled/
 * onSelected tokens), semantic colors on the text-field container
 * tier (helper/error text sits on the card below the field), and
 * decorative shapes (no text). Icon glyphs on glass tiles are
 * non-text and held to WCAG 3:1.
 */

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

/** Worst-case contrast of fg on bg (optionally layered over `under`). */
function worstContrast(
  theme: Theme,
  fg: string,
  bg: string,
  under?: string,
  extraBackdrops: string[] = [],
): number {
  const background = parseColor(theme.colors.background);
  const backdrops = [
    background,
    ...extraBackdrops.map((color) => parseColor(color)),
    ...theme.effects.ambientColors.map((color) => {
      const [r, g, b] = parseColor(color);
      return compositeOver([r, g, b, theme.effects.ambientOpacity], background);
    }),
  ];
  return Math.min(
    ...backdrops.map((backdrop) => {
      const base = under ? compositeOver(parseColor(under), backdrop) : backdrop;
      const effectiveBg = compositeOver(parseColor(bg), base);
      return ratioOf(compositeOver(parseColor(fg), effectiveBg), effectiveBg);
    }),
  );
}

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

describe("M6 contrast matrix (all 8 themes)", () => {
  it("muted text (subtitle/helper/value) is AA on every neutral surface", () => {
    for (const theme of themes) {
      const c = theme.colors;
      const surfaces = [
        c.background,
        c.surface,
        c.surfaceElevated,
        c.surfaceVariant,
        c.surfaceDim,
        c.surfaceBright,
        c.surfaceContainerLowest,
        c.surfaceContainerLow,
        c.surfaceContainer,
        c.surfaceContainerHigh,
        c.surfaceContainerHighest,
        c.islandSurface,
        c.chipSurface,
        c.tonalButton,
        c.outlinedButtonSurface,
        c.primaryContainer,
        c.secondaryContainer,
        c.tertiaryContainer,
        c.successContainer,
        c.warningContainer,
        c.errorContainer,
      ];
      for (const surface of surfaces) {
        expect(
          worstContrast(theme, c.onSurfaceMuted, surface),
          `${theme.id} muted on ${surface}`,
        ).toBeGreaterThanOrEqual(AA_TEXT);
        expect(
          worstContrast(theme, c.onSurface, surface),
          `${theme.id} onSurface on ${surface}`,
        ).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it("placeholder text is AA on the text-field container", () => {
    for (const theme of themes) {
      // TextField: placeholder = onSurfaceMuted on
      // surfaceContainerHighest, in every theme incl. glass.
      expect(
        worstContrast(theme, theme.colors.onSurfaceMuted, theme.colors.surfaceContainerHighest),
        `${theme.id} placeholder`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("disabled text is AA (explicit palette, no group opacity)", () => {
    for (const theme of themes) {
      const c = theme.colors;
      // AppButton disabled: onSurfaceMuted on surfaceContainerHighest.
      expect(
        worstContrast(theme, c.onSurfaceMuted, c.surfaceContainerHighest),
      ).toBeGreaterThanOrEqual(AA_TEXT);
      // OptionRow disabled answer: onSurfaceMuted on surfaceVariant.
      expect(
        worstContrast(theme, c.onSurfaceMuted, c.surfaceVariant),
        `${theme.id} disabled option`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("semantic text colors are AA on card/background surfaces", () => {
    for (const theme of themes) {
      const c = theme.colors;
      const surfaces = [c.background, c.surface, c.surfaceContainerLow, c.islandSurface];
      const semantics = [c.primary, c.secondary, c.tertiary, c.success, c.warning, c.error];
      for (const fg of semantics) {
        for (const surface of surfaces) {
          expect(
            worstContrast(theme, fg, surface),
            `${theme.id} semantic ${fg} on ${surface}`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
        }
      }
    }
  });

  it("area text is AA on both gradient stops, badge over gradient too", () => {
    for (const theme of themes) {
      for (const [name, area] of Object.entries(theme.areas)) {
        for (const stop of area.gradient) {
          expect(
            worstContrast(theme, area.onContainer, stop),
            `${theme.id}/${name} onContainer`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
          expect(
            worstContrast(theme, area.onContainerMuted, stop),
            `${theme.id}/${name} onContainerMuted`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
          // Badge text on the translucent badge over the gradient.
          expect(
            worstContrast(theme, theme.colors.onBadgeSurface, theme.colors.badgeSurface, stop),
            `${theme.id}/${name} badge`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
          // Glass icon tile glyph: non-text, 3:1.
          expect(
            worstContrast(theme, area.onContainer, area.glassSurface, stop),
            `${theme.id}/${name} glass tile icon`,
          ).toBeGreaterThanOrEqual(AA_NON_TEXT);
        }
      }
    }
  });

  it("every on* pair is AA", () => {
    for (const theme of themes) {
      const c = theme.colors;
      const pairs: [string, string, string?][] = [
        [c.onPrimary, c.primary],
        [c.onPrimaryContainer, c.primaryContainer],
        [c.onSecondary, c.secondary],
        [c.onSecondaryContainer, c.secondaryContainer],
        [c.onTertiary, c.tertiary],
        [c.onTertiaryContainer, c.tertiaryContainer],
        [c.onSuccessContainer, c.successContainer],
        [c.onWarningContainer, c.warningContainer],
        [c.onErrorContainer, c.errorContainer],
        [c.onError, c.error],
        [c.onSurfaceVariant, c.surfaceVariant],
        [c.onGlass, c.glassSurface],
        [c.onCtaSurface, c.ctaSurface],
        [c.onIslandSelected, c.islandSelected, c.islandSurface],
        [c.onFilledButton, c.filledButton],
        [c.onTonalButton, c.tonalButton],
        [c.onOutlinedButton, c.outlinedButtonSurface],
        [c.onChipSurface, c.chipSurface],
        [c.onChipSelectedSurface, c.chipSelectedSurface],
        [c.inverseOnSurface, c.inverseSurface],
      ];
      for (const [fg, bg, under] of pairs) {
        expect(
          worstContrast(theme, fg, bg, under),
          `${theme.id} ${fg} on ${bg}`,
        ).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it("pill label is AA over the brand g gradient via the calculated veil", () => {
    // White pill text on the raw pink stop fails AA (3.46:1) at
    // label sizes; the veil token is the calculated fix, applied
    // only under pill text (primary/Responder pills). Print stops
    // stay verbatim underneath.
    const [pink, violet] = goStudyBrand.gGradient;
    expect(ratioOf(parseColor("#FFFFFF"), parseColor(pink))).toBeLessThan(AA_TEXT);
    expect(goStudyBrand.gGradient).toEqual(["#FF2D96", "#913CFF"]);
    const veil = parseColor(goStudyBrand.pillTextVeil);
    // Subtle: alpha stays a shade, not a repaint of the gradient.
    expect(veil[3]).toBeGreaterThan(0);
    expect(veil[3]).toBeLessThanOrEqual(0.2);
    // Worst point along the interpolated gradient, veil composited.
    const a = parseColor(pink);
    const b = parseColor(violet);
    for (let step = 0; step <= 20; step++) {
      const t = step / 20;
      const stop: Rgba = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        1,
      ];
      const veiled = compositeOver(veil, stop);
      expect(
        ratioOf(parseColor("#FFFFFF"), veiled),
        `veil over gradient step ${step}`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("floating surfaces are AA over bright scrolled content, not just ambient", () => {
    // Island tab bar, FAB and return pill float over whatever
    // scrolls beneath them (white CTA cards, images). Liquid
    // Glass measured 1.8-2.3:1 there before the darker glass.
    for (const theme of themes) {
      const c = theme.colors;
      const bright = ["#FFFFFF", "#000000"];
      expect(
        worstContrast(theme, c.onSurfaceMuted, c.islandSurface, undefined, bright),
        `${theme.id} island muted over content`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
      expect(
        worstContrast(theme, c.onSurface, c.islandSurface, undefined, bright),
        `${theme.id} island label over content`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
      expect(
        worstContrast(theme, c.onIslandSelected, c.islandSelected, c.islandSurface, bright),
        `${theme.id} island selected over content`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
      expect(
        worstContrast(theme, c.onFilledButton, c.filledButton, undefined, bright),
        `${theme.id} FAB/return pill over content`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("progress fill and control borders are identifiable (non-text 3:1)", () => {
    for (const theme of themes) {
      const c = theme.colors;
      // ProgressBar default fill = primary on the surfaceVariant
      // track (islandSelected measured 1.0:1 in Material).
      expect(
        worstContrast(theme, c.primary, c.surfaceVariant),
        `${theme.id} progress fill vs track`,
      ).toBeGreaterThanOrEqual(AA_NON_TEXT);
      // Chip / outlined-button / field boundaries on canvas+card.
      for (const border of [c.chipBorder, c.outlinedButtonBorder, c.outline]) {
        for (const surface of [c.background, c.surfaceContainerLow]) {
          expect(
            worstContrast(theme, border, surface),
            `${theme.id} border ${border} on ${surface}`,
          ).toBeGreaterThanOrEqual(AA_NON_TEXT);
        }
      }
    }
  });

  it("area accent is AA as meta text and identifiable as badge glyph/progress (Direction A)", () => {
    // Compact cards / ListRows / SectionHeaders tint badge, icon,
    // meta and progress with area.accent on neutral surfaces — no
    // gradient. Meta is text (4.5:1); glyph and progress fill are
    // non-text (3:1) on the tinted wash / track.
    for (const theme of themes) {
      const c = theme.colors;
      for (const [name, area] of Object.entries(theme.areas)) {
        for (const surface of [c.background, c.surfaceContainerLow]) {
          expect(
            worstContrast(theme, area.accent, surface),
            `${theme.id}/${name} accent meta on ${surface}`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
        }
        const [r, g, b] = parseColor(area.accent);
        const wash = `rgba(${r},${g},${b},${theme.dark ? 0.18 : 0.14})`;
        expect(
          worstContrast(theme, area.accent, wash, c.surfaceContainerLow),
          `${theme.id}/${name} accent glyph on badge wash`,
        ).toBeGreaterThanOrEqual(AA_NON_TEXT);
        expect(
          worstContrast(theme, area.accent, c.surfaceVariant),
          `${theme.id}/${name} accent progress vs track`,
        ).toBeGreaterThanOrEqual(AA_NON_TEXT);
      }
    }
  });
});
