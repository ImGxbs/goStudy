/**
 * Direction A "Cor e ritmo" (Gabriel authorized A+B, 2026-12-23;
 * docs/UI-IMPROVEMENT-PROPOSALS.md §A): the shared rhythm tokens
 * every hub surface reads from, so differentiation comes from the
 * shared components instead of per-screen inventions.
 *
 * - Color: compact/neutral surfaces tint badge + icon + meta with
 *   `area.accent` at low alpha — never a gradient. Theory item 1
 *   tightened the vivid budget to ONE gradient hero per screen
 *   (emphasis-logic + EmphasisBudgetProvider); the rest is neutral
 *   + area tint, and hub type stays in 3 tiers (hero / content
 *   section+card / meta) with 3 contrast levels (primary, muted,
 *   accent).
 * - Spacing hierarchy: neutral card padding 16 (hero/gradient keeps
 *   24), section gap 32, section header glued to its content (8).
 * - Typographic roles: section 17/800, card title 15/700, meta
 *   12/600 at the default scale. Roles derive from the theme's
 *   label/caption tiers so every theme keeps its own voice and the
 *   in-app + OS font scales still multiply on top.
 * - Numbers that tick or compare (stats, timers, counts, percents)
 *   use tabular figures so digits never jitter or misalign.
 */
import type { TextStyle } from "react-native";

import type { Theme, TypographyTokens } from "@study-platform/theme";

/** Spacing hierarchy (dp). Values match theme.spacing md/xl/sm. */
export const RHYTHM = {
  /** Neutral Card / compact card inner padding. */
  cardPadding: 18,
  /** Hero and vivid gradient card inner padding. */
  heroPadding: 20,
  /** Gap between two sections of a hub. */
  sectionGap: 24,
  /** Gap between a SectionHeader and the content it titles. */
  headerGap: 8,
  /** Navigation list-row floor (grouped rows, ≥48dp target). */
  navRowHeight: 72,
} as const;

/** Tabular figures for stats, timers and any compared numbers. */
export const TABULAR_NUMBERS: Pick<TextStyle, "fontVariant"> = {
  fontVariant: ["tabular-nums"],
};

export interface TypeRoles {
  /** Hero title (the one vivid surface): theme title tier, 800. */
  hero: { fontSize: number; lineHeight: number; fontWeight: "800" };
  /** SectionHeader title: 17/800 at default scale. */
  section: { fontSize: number; lineHeight: number; fontWeight: "800" };
  /** Compact card / list-row title: 15/700 at default scale. */
  cardTitle: { fontSize: number; lineHeight: number; fontWeight: "700" };
  /** Meta / caption line: 12/600 at default scale. */
  meta: { fontSize: number; lineHeight: number; fontWeight: "600" };
  /** Big stat number: heading tier, extra-bold, tabular. */
  statValue: { fontSize: number; lineHeight: number; fontWeight: "800" };
}

/**
 * Typographic roles derived from the active theme + font scale.
 * label is 14 and caption 12 in the base themes, so section lands
 * at 17 and cardTitle at 15 exactly as proposed; minimalist
 * (label 13) and Material keep their proportionally smaller voice.
 */
export function typeRoles(typography: TypographyTokens): TypeRoles {
  const sectionSize = typography.label + 6;
  const cardTitleSize = typography.label + 3;
  const metaSize = typography.caption + 2;
  const statSize = typography.heading + 9;
  return {
    hero: {
      fontSize: typography.title,
      lineHeight: typography.title * 1.15,
      fontWeight: "800",
    },
    section: { fontSize: sectionSize, lineHeight: sectionSize * 1.2, fontWeight: "800" },
    cardTitle: {
      fontSize: cardTitleSize,
      lineHeight: cardTitleSize * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    meta: {
      fontSize: metaSize,
      lineHeight: metaSize * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    statValue: { fontSize: statSize, lineHeight: statSize * 1.15, fontWeight: "800" },
  };
}

/**
 * Low-alpha tint of a hex/rgb/rgba color for badge backgrounds and
 * hairline borders. Returns the input untouched when it cannot be
 * parsed (e.g. "transparent"), so a token change can never crash a
 * render — worst case the badge is the solid accent.
 */
export function tintColor(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const hex = color.match(/^#([0-9a-fA-F]{6})$/);
  if (hex?.[1]) {
    const value = parseInt(hex[1], 16);
    const r = (value >> 16) & 0xff;
    const g = (value >> 8) & 0xff;
    const b = value & 0xff;
    return `rgba(${r},${g},${b},${clamped})`;
  }
  const shortHex = color.match(/^#([0-9a-fA-F]{3})$/);
  if (shortHex?.[1]) {
    const [r, g, b] = shortHex[1].split("").map((digit) => parseInt(digit + digit, 16));
    return `rgba(${r},${g},${b},${clamped})`;
  }
  const rgb = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*[\d.]+)?\s*\)$/);
  if (rgb) return `rgba(${rgb[1]},${rgb[2]},${rgb[3]},${clamped})`;
  return color;
}

/**
 * Badge surface for an accent on a neutral card: a wash of the
 * accent plus a slightly stronger hairline. Alpha is a touch
 * higher on light themes, where a pale wash disappears on white.
 * The accent glyph itself stays full-strength (AA non-text 3:1 is
 * covered by the theme contrast matrix placements).
 */
export function accentBadge(
  theme: Theme,
  accent: string,
): { backgroundColor: string; borderColor: string } {
  return {
    backgroundColor: tintColor(accent, theme.dark ? 0.18 : 0.14),
    borderColor: tintColor(accent, theme.dark ? 0.38 : 0.32),
  };
}

/**
 * Compact-card text contract (chip/list diet): subtitle XOR meta,
 * never both. Live meta (a real count/status) wins over the
 * generic subtitle; callers with only a descriptive line pass it
 * as subtitle and it shows as before.
 */
export function compactCardLine(subtitle?: string, meta?: string): string | undefined {
  return meta ?? subtitle;
}

/** Difficulty dot tone for the question meta caption line. */
export type Difficulty = "easy" | "medium" | "hard";

export function difficultyDotColor(theme: Theme, difficulty: Difficulty): string {
  switch (difficulty) {
    case "easy":
      return theme.colors.success;
    case "hard":
      return theme.colors.error;
    case "medium":
      return theme.colors.warning;
  }
}

/**
 * One caption line from meta parts ("Matemática · Funções · COTIL
 * 2018"): blanks dropped, duplicates removed preserving order, so
 * subject == topic never reads twice.
 */
export function metaLineText(parts: readonly (string | null | undefined)[]): string {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    kept.push(trimmed);
  }
  return kept.join(" · ");
}

/**
 * Static skeleton geometry: exact heights of the surfaces they
 * stand in for, so content landing never shifts the layout.
 * No shimmer/animation (weak devices, reduced motion, calm).
 */
export const SKELETON_GEOMETRY = {
  heroHeight: 216,
  compactCardHeight: 112,
  navRowHeight: RHYTHM.navRowHeight,
  sectionHeaderHeight: 36,
} as const;
