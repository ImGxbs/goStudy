/** Package 2C: simulado navigator sheet logic (pure). */
export interface NavigatorEntry {
  index: number;
  answered: boolean;
  current: boolean;
}

export function navigatorEntries(
  total: number,
  currentIndex: number,
  answeredIndexes: ReadonlySet<number>,
  pendingOnly: boolean,
): NavigatorEntry[] {
  const entries: NavigatorEntry[] = [];
  for (let index = 0; index < total; index += 1) {
    const answered = answeredIndexes.has(index);
    if (pendingOnly && answered && index !== currentIndex) continue;
    entries.push({ index, answered, current: index === currentIndex });
  }
  return entries;
}

export function pendingCount(total: number, answeredIndexes: ReadonlySet<number>): number {
  let answered = 0;
  answeredIndexes.forEach((index) => {
    if (index >= 0 && index < total) answered += 1;
  });
  return Math.max(0, total - answered);
}

/* Pilot E2: question-map motion (press + capped stagger + filter
 * fade-through). Pure decisions only — the sheet component owns the
 * Animated values. No new tokens: durations/steps name the existing
 * theme motion tokens (fadeThroughMs, entrance intent, staggerMs,
 * maxStaggeredEntrances, press scale); the per-theme voice only
 * picks the curve, the press depth and the Minimalist caps, the
 * same way chip-motion-logic reads voice from the theme id.
 *
 * Pending pilot decisions, resolved as proposed: light `selection`
 * haptic on the cell, press keeps its scale on a weak phone
 * (native-driver transform; usePressMotion already returns by short
 * timing there), and the capped stagger also runs on open.
 */

export type NavigatorVoice = "gostudy" | "one-ui" | "liquid-glass" | "material" | "minimalist";

export type NavigatorCurveName = "oneUi" | "sheet" | "emphasized" | "standard";

export type NavigatorEntrancePhase = "open" | "filter";

/** Grid fade-through floor: house FadeThrough dips to 0.35, never blank. */
export const NAVIGATOR_GRID_FADE_FLOOR = 0.35;

/** Pill press depth for the goStudy/One UI/Liquid Glass voices. */
const NAVIGATOR_PILL_PRESS_SCALE = 0.94;
/** Minimalist voice: fade-through/entrance cap and stagger cap. */
const NAVIGATOR_MINIMALIST_FADE_MS = 160;
const NAVIGATOR_MINIMALIST_STAGGER_CAP = 4;
/** Weak phone: stagger drops, the filter fade shortens to this. */
const NAVIGATOR_LOW_END_FADE_MS = 160;
/** Reduced motion ceiling for the filter fade. */
const NAVIGATOR_REDUCED_FADE_MS = 80;
/** Short entrance rise; Minimalist/reduced/weak stay fade-only. */
const NAVIGATOR_RISE_DP = 8;

export function navigatorVoiceFor(themeId: string): NavigatorVoice {
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "one-ui";
  return "gostudy";
}

const NAVIGATOR_CURVE: Record<NavigatorVoice, NavigatorCurveName> = {
  gostudy: "oneUi",
  "one-ui": "oneUi",
  // Apple sheet curve; cells stay neutral content, no new glass.
  "liquid-glass": "sheet",
  material: "emphasized",
  minimalist: "standard",
};

export interface NavigatorMotionTokens {
  /** theme.motion.transition.fadeThroughMs (220). */
  fadeThroughMs: number;
  /** theme.motion.intent.entrance.durationMs (240). */
  entranceMs: number;
  /** theme.motion.staggerMs (30). */
  staggerMs: number;
  /** theme.motion.maxStaggeredEntrances (6). */
  maxStaggeredEntrances: number;
  /** theme.motion.press.scale (0.97, Material 0.99). */
  themePressScale: number;
}

export interface NavigatorMotion {
  voice: NavigatorVoice;
  curve: NavigatorCurveName;
  /**
   * Press sink for usePressMotion: pill 0.94 in the goStudy/One
   * UI/Liquid Glass voices; Material/Minimalist read the theme
   * press scale (0.99 no-translateY / 0.97 contained). Reduced
   * motion collapses to 1 — only opacity answers the touch. A weak
   * phone keeps the scale (separate tier, not reduced).
   */
  pressScale: number;
  /** Filter fade-through duration for the whole grid. */
  fadeThroughMs: number;
  /** Per-cell entrance duration on open. */
  entranceMs: number;
  staggerStepMs: number;
  /** Cells that stagger on open; the rest render settled. */
  openStaggerCap: number;
  /** Cells that stagger when the pending filter toggles. */
  filterStaggerCap: number;
  riseDp: number;
  reduced: boolean;
  lowEnd: boolean;
}

export function resolveNavigatorMotion(
  voice: NavigatorVoice,
  tokens: NavigatorMotionTokens,
  options: { reducedMotion: boolean; lowEnd: boolean },
): NavigatorMotion {
  const reduced = options.reducedMotion;
  const lowEnd = options.lowEnd;
  const minimalist = voice === "minimalist";
  const baseFadeMs = minimalist
    ? Math.min(tokens.fadeThroughMs, NAVIGATOR_MINIMALIST_FADE_MS)
    : tokens.fadeThroughMs;
  // Priority: reduced > weak > full voice. Reduced and weak are
  // separate tiers: reduced loses the sink and the stagger, weak
  // keeps the press and only loses the stagger + fade length.
  const fadeThroughMs = reduced
    ? Math.min(baseFadeMs, NAVIGATOR_REDUCED_FADE_MS)
    : lowEnd
      ? Math.min(baseFadeMs, NAVIGATOR_LOW_END_FADE_MS)
      : baseFadeMs;
  const entranceMs = reduced
    ? Math.min(tokens.entranceMs, NAVIGATOR_REDUCED_FADE_MS)
    : minimalist
      ? Math.min(tokens.entranceMs, NAVIGATOR_MINIMALIST_FADE_MS)
      : tokens.entranceMs;
  const staggerDropped = reduced || lowEnd;
  const openCap = minimalist
    ? Math.min(tokens.maxStaggeredEntrances, NAVIGATOR_MINIMALIST_STAGGER_CAP)
    : tokens.maxStaggeredEntrances;
  // Filtering staggers two more cells than opening (pilot table:
  // teto 6 abrir / 8 filtrar); Minimalist keeps its cap of 4.
  const filterCap = minimalist ? openCap : openCap + 2;
  const themePressScale = Math.min(1, Math.max(0.9, tokens.themePressScale));
  return {
    voice,
    curve: NAVIGATOR_CURVE[voice],
    pressScale: reduced
      ? 1
      : voice === "material" || minimalist
        ? themePressScale
        : NAVIGATOR_PILL_PRESS_SCALE,
    fadeThroughMs,
    entranceMs,
    staggerStepMs: staggerDropped ? 0 : Math.max(0, tokens.staggerMs),
    openStaggerCap: staggerDropped ? 0 : Math.max(0, Math.floor(openCap)),
    filterStaggerCap: staggerDropped ? 0 : Math.max(0, Math.floor(filterCap)),
    riseDp: reduced || lowEnd || minimalist ? 0 : NAVIGATOR_RISE_DP,
    reduced,
    lowEnd,
  };
}

export interface NavigatorCellEntrance {
  /** False renders settled immediately (past the cap, or tier drops stagger). */
  animate: boolean;
  delayMs: number;
  durationMs: number;
}

/**
 * One cell's entrance at a grid position. Only the first capped
 * cells cascade (fade + short rise); a 60-cell grid never waits on
 * the tail and every cell stays tappable from frame zero.
 */
export function navigatorCellEntrance(
  position: number,
  motion: NavigatorMotion,
  phase: NavigatorEntrancePhase,
): NavigatorCellEntrance {
  const cap = phase === "open" ? motion.openStaggerCap : motion.filterStaggerCap;
  const durationMs = phase === "open" ? motion.entranceMs : motion.fadeThroughMs;
  const safePosition = Number.isFinite(position) ? Math.floor(position) : -1;
  if (safePosition < 0 || safePosition >= cap) {
    return { animate: false, delayMs: 0, durationMs };
  }
  return { animate: true, delayMs: safePosition * motion.staggerStepMs, durationMs };
}
