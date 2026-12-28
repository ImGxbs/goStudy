/**
 * Content arrival (Pilot C4): the skeleton is static and exact;
 * what was missing is the landing. When content replaces a
 * skeleton that was actually visible, it fades in in two steps —
 * hero/first block, then cards/navigation one short delay behind
 * — opacity only, over the geometry the skeleton already
 * reserved, so nothing shifts. No rise, no scale, no stagger
 * item by item, and no fade at all when the content was already
 * there (warm cache, cold hub painting real cards, a load that
 * beat the DelayedSkeleton's 250ms): arrival exists only where
 * a skeleton was seen, signalled explicitly per surface by the
 * state machine below, never inferred from elapsed time.
 *
 * Degradations are proportional, never dry: reduced motion gets
 * one 80ms fade of everything together (the system ceiling),
 * low-end one 120ms fade (opacity on the native driver is the
 * cheapest motion there is — the A04 must not get the driest
 * cut). Reduced wins over low-end. Per-theme voices read the
 * existing tokens only; no new token, no new dependency.
 */
import type { CubicBezier, MotionTokens, SpringTokens } from "@study-platform/theme";

/** 0 = hero/first block, 1 = cards/navigation behind it. */
export type ContentArrivalStep = 0 | 1;

export interface ResolvedContentArrival {
  /** False renders settled: no skeleton was visible. */
  animate: boolean;
  delayMs: number;
  /** Timing duration; null when the theme fades by spring. */
  durationMs: number | null;
  curve: CubicBezier;
  /** Material effects spring; null for timing themes. */
  spring: SpringTokens | null;
  /** delay + duration for timing themes; null for spring. */
  totalMs: number | null;
}

const SETTLED: ResolvedContentArrival = {
  animate: false,
  delayMs: 0,
  durationMs: 0,
  curve: [0.05, 0.7, 0.1, 1],
  spring: null,
  totalMs: 0,
};

/** Reduced-motion ceiling, shared with effectiveDurationMs. */
export const ARRIVAL_REDUCED_MS = 80;
/** Low-end single fade: shorter and simpler, never a dry cut. */
export const ARRIVAL_LOW_END_MS = 120;
/** One delay for the second step; never a per-item stagger. */
export const ARRIVAL_STEP_DELAY_MS = 60;
/** Minimalist is flat and direct: the shortest voice. */
export const ARRIVAL_MINIMALIST_STEP_DELAY_MS = 40;

type ArrivalFamily = "gostudy" | "one-ui" | "liquid-glass" | "material" | "minimalist";

function arrivalFamily(themeId: string): ArrivalFamily {
  if (themeId.startsWith("one-ui")) return "one-ui";
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  return "gostudy";
}

/**
 * Resolve one step of the arrival fade. Durations come from the
 * theme's own tokens: goStudy/One UI hero rides the selection
 * duration (180ms) and the second step closes at the entrance
 * duration (240ms); Liquid Glass hero rides the sheet's shell
 * opacity (200ms) closing at the sheet entrance (260ms) on the
 * sheet curve — neutral content clearing, no new glass;
 * Material fades through on the effectsDefault spring (opacity
 * is an effects scheme, never spatial, no overshoot);
 * Minimalist rides duration.shortMs (150ms) closing ~190ms.
 */
export function resolveContentArrival(
  motion: MotionTokens,
  themeId: string,
  options: {
    skeletonVisible: boolean;
    reducedMotion: boolean;
    lowEnd?: boolean;
    step: ContentArrivalStep;
  },
): ResolvedContentArrival {
  if (!options.skeletonVisible) return SETTLED;
  const family = arrivalFamily(themeId);
  const curve =
    family === "one-ui"
      ? motion.curve.oneUi
      : family === "liquid-glass"
        ? motion.curve.sheet
        : family === "minimalist"
          ? motion.curve.standard
          : motion.curve.decelerate;
  // Reduced > low-end: one fade of everything together, no order.
  if (options.reducedMotion) {
    return {
      animate: true,
      delayMs: 0,
      durationMs: ARRIVAL_REDUCED_MS,
      curve,
      spring: null,
      totalMs: ARRIVAL_REDUCED_MS,
    };
  }
  if (options.lowEnd) {
    return {
      animate: true,
      delayMs: 0,
      durationMs: ARRIVAL_LOW_END_MS,
      curve,
      spring: null,
      totalMs: ARRIVAL_LOW_END_MS,
    };
  }
  if (family === "material") {
    return {
      animate: true,
      delayMs: options.step === 1 ? ARRIVAL_STEP_DELAY_MS : 0,
      durationMs: null,
      curve,
      spring: motion.scheme.effectsDefault,
      totalMs: null,
    };
  }
  const heroMs =
    family === "liquid-glass"
      ? motion.sheet.shellOpacityMs
      : family === "minimalist"
        ? motion.duration.shortMs
        : motion.intent.selection.durationMs;
  const stepDelayMs =
    family === "minimalist" ? ARRIVAL_MINIMALIST_STEP_DELAY_MS : ARRIVAL_STEP_DELAY_MS;
  if (options.step === 0) {
    return { animate: true, delayMs: 0, durationMs: heroMs, curve, spring: null, totalMs: heroMs };
  }
  // The second step closes the whole arrival: entrance duration
  // (240ms) for goStudy/One UI, sheet entrance (260ms) for
  // Liquid Glass, hero + its shorter delay for Minimalist.
  const totalMs =
    family === "liquid-glass"
      ? motion.sheet.enterMs
      : family === "minimalist"
        ? heroMs + stepDelayMs
        : motion.intent.entrance.durationMs;
  return {
    animate: true,
    delayMs: stepDelayMs,
    durationMs: totalMs - stepDelayMs,
    curve,
    spring: null,
    totalMs,
  };
}

/* Explicit skeleton-visible signal ----------------------------------
 * One per surface. The surface feeds the exact condition under
 * which its skeleton branch renders (`loading`) and, for
 * DelayedSkeleton surfaces, reports when the delay elapsed and
 * the placeholder actually became visible. Arrival is armed
 * only by a loading -> loaded transition that passed through a
 * visible skeleton; consuming (or expiring) disarms it so a
 * later remount without a skeleton never replays the fade.
 */

export interface ArrivalSignalState {
  phase: "idle" | "loading" | "arrived";
  skeletonVisible: boolean;
}

export const ARRIVAL_SIGNAL_IDLE: ArrivalSignalState = { phase: "idle", skeletonVisible: false };

export function arrivalSignalInitial(
  loading: boolean,
  skeletonImmediatelyVisible: boolean,
): ArrivalSignalState {
  if (!loading) return ARRIVAL_SIGNAL_IDLE;
  return { phase: "loading", skeletonVisible: skeletonImmediatelyVisible };
}

export function arrivalSignalOnLoadingChange(
  state: ArrivalSignalState,
  loading: boolean,
  skeletonImmediatelyVisible: boolean,
): ArrivalSignalState {
  if (loading) {
    if (state.phase === "loading") return state;
    return { phase: "loading", skeletonVisible: skeletonImmediatelyVisible };
  }
  if (state.phase !== "loading") return state;
  return state.skeletonVisible ? { phase: "arrived", skeletonVisible: true } : ARRIVAL_SIGNAL_IDLE;
}

/** The DelayedSkeleton delay elapsed: the placeholder is on screen. */
export function arrivalSignalOnSkeletonVisible(state: ArrivalSignalState): ArrivalSignalState {
  if (state.phase !== "loading" || state.skeletonVisible) return state;
  return { phase: "loading", skeletonVisible: true };
}

/** Arrival claimed by the mounting content (or expired unclaimed). */
export function arrivalSignalConsume(state: ArrivalSignalState): ArrivalSignalState {
  return state.phase === "arrived" ? ARRIVAL_SIGNAL_IDLE : state;
}
