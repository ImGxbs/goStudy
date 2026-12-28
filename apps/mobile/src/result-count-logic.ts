/**
 * Result count-up decisions (Pilot E1): the session/simulado score
 * used to be born at its final value and the per-subject deltas
 * mounted static in one commit. The count is a short reading
 * gesture — correct answers and percent count together to the
 * REAL value (never past it, ending exactly on it), deltas stagger
 * in right behind the score, and nothing ever waits for it:
 * buttons are tappable from frame 1 and any touch settles the
 * count instantly (see result-count.tsx).
 *
 * Pending pilot decisions, resolved in the proposed option:
 * - a proportional celebration (Pilot C B, untouched) SHORTENS the
 *   count (cap 500ms) instead of removing it or running it full —
 *   two spectacles never stack;
 * - the ENEM mock result counts in the same pass as Praticar,
 *   only on a fresh finish (`justFinished`); reopening history
 *   renders settled;
 * - the percent counts together with the correct answers (whole
 *   percent on the way, the exact formatted value at the end).
 *
 * Reduced motion and low-end are SEPARATE paths, never merged:
 * reduced = final value immediately + fade <= 80ms, no count, no
 * stagger (a changing number is motion); low-end = the count
 * stays, shorter (450ms, text updates throttled to ~50ms), and
 * the delta stagger drops. If both apply, reduced wins — it is
 * the accessibility need.
 *
 * Pure decisions only (no React Native imports), unit-tested like
 * the other *-logic modules; curves/durations read the existing
 * theme motion tokens, no new token and no new dependency.
 */
import type { CubicBezier, MotionTokens } from "@study-platform/theme";

import { effectiveDurationMs, staggerDelayMs } from "./motion-logic";

export type ResultCountVoice = "go-study" | "liquid-glass" | "material" | "minimalist";

/** Theme family voice, same id-prefix rule as the other motion logic. */
export function resultCountVoice(themeId: string): ResultCountVoice {
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  return "go-study";
}

/**
 * Count duration/curve per theme voice (pilot spec): goStudy and
 * Liquid Glass 700ms (One UI curve / Apple sheet curve), Material
 * 800ms emphasized-decelerate with no overshoot (a count that
 * passes the value lies), Minimalist a contained 500ms standard.
 * Curves are the theme's own tokens, so a theme that retunes its
 * sheet/oneUi/decelerate/standard curve retunes the count too.
 */
const COUNT_VOICE: Record<
  ResultCountVoice,
  { durationMs: number; curve: "oneUi" | "sheet" | "decelerate" | "standard" }
> = {
  "go-study": { durationMs: 700, curve: "oneUi" },
  "liquid-glass": { durationMs: 700, curve: "sheet" },
  material: { durationMs: 800, curve: "decelerate" },
  minimalist: { durationMs: 500, curve: "standard" },
};

/** With a celebration on the surface the count caps here. */
export const RESULT_COUNT_CELEBRATION_CAP_MS = 500;
/** Weak phone (A04-class): count stays, at this duration. */
export const RESULT_COUNT_LOW_END_MS = 450;
/** Text update throttle: ~60/s normally, ~20/s on a weak phone. */
export const RESULT_COUNT_UPDATE_MS = 16;
export const RESULT_COUNT_LOW_END_UPDATE_MS = 50;
/** Deltas start this far behind the score, then stagger 30ms. */
export const RESULT_STAGGER_BASE_MS = 60;
/** Minimalist staggers fewer rows, fade only (pilot spec). */
export const RESULT_STAGGER_MINIMALIST_CAP = 4;

export interface ResolvedResultCount {
  /** False renders the final value settled (reduced / reopened). */
  animate: boolean;
  /** Count duration; 0 when not animating. */
  durationMs: number;
  curve: CubicBezier;
  /** Minimum ms between displayed-value updates. */
  updateIntervalMs: number;
  /** Reduced-motion fade ceiling (the hero entrance carries it). */
  fadeMs: number;
}

export function resolveResultCount(
  motion: MotionTokens,
  themeId: string,
  options: {
    reducedMotion: boolean;
    lowEnd?: boolean;
    /** A proportional celebration shares the surface. */
    celebration?: boolean;
    /** False = reopened result; born settled, never replays. */
    animate?: boolean;
  },
): ResolvedResultCount {
  const voice = COUNT_VOICE[resultCountVoice(themeId)];
  const curve = motion.curve[voice.curve];
  if (options.animate === false) {
    return { animate: false, durationMs: 0, curve, updateIntervalMs: 0, fadeMs: 0 };
  }
  if (options.reducedMotion) {
    // Final value direct, only a short fade; no count at all.
    return {
      animate: false,
      durationMs: 0,
      curve,
      updateIntervalMs: 0,
      fadeMs: effectiveDurationMs(voice.durationMs, true),
    };
  }
  if (options.lowEnd) {
    // Weak shortens, never cuts dry: 450ms + throttled text.
    return {
      animate: true,
      durationMs: RESULT_COUNT_LOW_END_MS,
      curve,
      updateIntervalMs: RESULT_COUNT_LOW_END_UPDATE_MS,
      fadeMs: 0,
    };
  }
  return {
    animate: true,
    durationMs: options.celebration
      ? Math.min(voice.durationMs, RESULT_COUNT_CELEBRATION_CAP_MS)
      : voice.durationMs,
    curve,
    updateIntervalMs: RESULT_COUNT_UPDATE_MS,
    fadeMs: 0,
  };
}

export interface ResolvedResultStagger {
  /** True renders the row settled immediately (weak / reopened). */
  settled: boolean;
  delayMs: number;
  durationMs: number;
  curve: CubicBezier;
  /** Rise distance; 0 = fade only (Minimalist / reduced). */
  riseDp: number;
  /** Fraction of the entrance at which opacity reaches 1. */
  fadeFraction: number;
}

/**
 * Delta-row stagger (pilot spec): house stagger (token 30ms,
 * capped by `maxStaggeredEntrances`) starting 60ms behind the
 * score, entrance duration, 12dp rise. Liquid Glass finishes its
 * fade before the slide settles; Minimalist is fade-only with a
 * cap of 4. Reduced: zero delay/rise, fade <= 80ms. Low-end: the
 * stagger drops entirely and rows render settled — the count is
 * the one gesture a weak phone spends on. Rows are accessible
 * and tappable from mount either way; this is visual only.
 */
export function resolveResultStagger(
  motion: MotionTokens,
  themeId: string,
  options: {
    index: number;
    reducedMotion: boolean;
    lowEnd?: boolean;
    animate?: boolean;
  },
): ResolvedResultStagger {
  const voice = resultCountVoice(themeId);
  const curve = motion.curve[COUNT_VOICE[voice].curve];
  if (options.animate === false || options.lowEnd) {
    return { settled: true, delayMs: 0, durationMs: 0, curve, riseDp: 0, fadeFraction: 1 };
  }
  if (options.reducedMotion) {
    return {
      settled: false,
      delayMs: 0,
      durationMs: effectiveDurationMs(motion.intent.entrance.durationMs, true),
      curve,
      riseDp: 0,
      fadeFraction: 1,
    };
  }
  const cap =
    voice === "minimalist"
      ? Math.min(RESULT_STAGGER_MINIMALIST_CAP, motion.maxStaggeredEntrances)
      : motion.maxStaggeredEntrances;
  return {
    settled: false,
    delayMs: RESULT_STAGGER_BASE_MS + staggerDelayMs(options.index, motion.staggerMs, cap, false),
    durationMs: motion.intent.entrance.durationMs,
    curve,
    riseDp: voice === "minimalist" ? 0 : motion.entrance.translateY,
    fadeFraction: voice === "liquid-glass" ? 0.7 : 1,
  };
}

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return progress > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, progress));
}

/**
 * Displayed integer at a count progress: floors on the way (the
 * count never rounds up past a value it has not reached, and
 * never exceeds the real one) and lands EXACTLY on the target at
 * progress 1. Non-finite/negative targets display 0.
 */
export function countIntegerAt(progress: number, target: number): number {
  const safeTarget = Number.isFinite(target) ? Math.max(0, target) : 0;
  const clamped = clampProgress(progress);
  if (clamped >= 1) return safeTarget;
  return Math.min(safeTarget, Math.floor(clamped * safeTarget));
}

/**
 * Displayed whole-percent points at a count progress, from the
 * real score fraction (0..1): floors on the way so the percent
 * never claims more than the final value, and returns the exact
 * percent points at progress 1 (the caller formats the exact
 * final percent there, decimals included).
 */
export function countPercentPointsAt(progress: number, scoreFraction: number): number {
  const safeScore = Number.isFinite(scoreFraction) ? Math.min(1, Math.max(0, scoreFraction)) : 0;
  const clamped = clampProgress(progress);
  if (clamped >= 1) return safeScore * 100;
  return Math.min(safeScore * 100, Math.floor(clamped * safeScore * 100));
}

/**
 * Whether a count frame should reach the screen: throttled to
 * the resolved interval (weak phones update text ~every 50ms),
 * but the final frame always emits so the count ends exactly on
 * the real value even inside a throttle window.
 */
export function shouldEmitCountUpdate(options: {
  lastEmitMs: number;
  nowMs: number;
  intervalMs: number;
  progress: number;
}): boolean {
  if (clampProgress(options.progress) >= 1) return true;
  return options.nowMs - options.lastEmitMs >= Math.max(0, options.intervalMs);
}

/**
 * Settle switch shared between the result surface (any touch /
 * scroll start settles) and the counting hero: the count is
 * reading, not a toll — touching anything lands it on the final
 * value instantly, without consuming the touch. Idempotent;
 * late subscribers check `isSettled` instead of being replayed.
 */
export interface ResultCountController {
  settle: () => void;
  isSettled: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

export function createResultCountController(): ResultCountController {
  let settled = false;
  const listeners = new Set<() => void>();
  return {
    settle: () => {
      if (settled) return;
      settled = true;
      for (const listener of [...listeners]) listener();
    },
    isSettled: () => settled,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
