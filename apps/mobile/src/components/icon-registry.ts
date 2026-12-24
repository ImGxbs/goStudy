/**
 * Icon registry (Direction A §6): one icon → one meaning, so the
 * same glyph never means two different things in different hubs
 * (the audit found e.g. "target" for accuracy, goals and practice).
 *
 * Rules:
 * - Outline is the default/resting form; the filled form means
 *   active/selected/completed — never decoration.
 * - Sizes come from ICON_SIZES only: 18 meta/inline, 22 row,
 *   28 feature/section. Touch targets stay ≥48dp regardless.
 * - Meaning is never carried by the icon alone; adjacent text or
 *   an accessibility label always says it (see icon.tsx).
 * - Adding a meaning means adding it here; reusing a glyph for a
 *   second meaning fails ui-rhythm.test.ts.
 *
 * Domain-specific glyphs (subject icons, achievement medals,
 * catalog roles) stay with their feature: they name content, not
 * chrome, and are labeled by the content title itself.
 */
import type { IconName } from "./icon";

export const ICON_SIZES = {
  /** Inline with caption/meta text, Notice caption line. */
  meta: 18,
  /** List rows, badges, back/chevron chrome. */
  row: 22,
  /** Section headers, feature tiles, empty states. */
  feature: 28,
} as const;

export type IconSizeRole = keyof typeof ICON_SIZES;

export interface IconMeaning {
  /** Resting/default form. */
  outline: IconName;
  /** Active/selected/completed form, when one exists. */
  filled?: IconName;
}

export const ICON_REGISTRY = {
  back: { outline: "arrow-left" },
  chevron: { outline: "chevron-right" },
  expand: { outline: "chevron-down" },
  collapse: { outline: "chevron-up" },
  check: { outline: "check" },
  close: { outline: "close", filled: "close-circle" },
  add: { outline: "plus" },
  play: { outline: "play-circle-outline", filled: "play-circle" },
  pause: { outline: "pause-circle-outline", filled: "pause-circle" },
  timer: { outline: "timer-outline" },
  calendar: { outline: "calendar-month-outline" },
  stats: { outline: "chart-line" },
  flashcards: { outline: "cards-outline", filled: "cards" },
  questions: { outline: "help-circle-outline" },
  exam: { outline: "clipboard-text-outline" },
  search: { outline: "magnify" },
  settings: { outline: "cog-outline" },
  home: { outline: "home-outline", filled: "home" },
  study: { outline: "book-open-outline", filled: "book-open" },
  practice: { outline: "target" },
  progress: { outline: "chart-box-outline" },
  retry: { outline: "refresh" },
  info: { outline: "information-outline" },
  success: { outline: "check-circle-outline", filled: "check-circle" },
  warning: { outline: "alert-outline" },
  error: { outline: "alert-circle-outline", filled: "alert-circle" },
  locked: { outline: "lock-outline" },
  offline: { outline: "cloud-off-outline" },
  favorite: { outline: "heart-outline", filled: "heart" },
  streak: { outline: "fire" },
  goal: { outline: "flag-outline", filled: "flag" },
} as const satisfies Record<string, IconMeaning>;

export type IconMeaningName = keyof typeof ICON_REGISTRY;

/** Resolve a meaning to its glyph; filled only for active states. */
export function registryIcon(meaning: IconMeaningName, active = false): IconName {
  const entry: IconMeaning = ICON_REGISTRY[meaning];
  return active && entry.filled ? entry.filled : entry.outline;
}
