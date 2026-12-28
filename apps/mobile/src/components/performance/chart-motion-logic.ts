/**
 * Pilot C3: Performance chart period morph (7/30/90) + hero
 * number counting (pure decisions).
 *
 * One progress per period change drives every slot: accuracy
 * height, minutes height, column flex/gutter, the empty-bucket
 * overlay and the hero number counting integer by integer.
 * Thirteen slots (the 90-day bucket count) stay mounted; a slot
 * outside the current period targets flex 0 / scale 0, so new
 * bars are born from the base, removed bars recolhem to the
 * base and the rest grow/shrink — never a remount by startKey.
 * Retargeting snapshots the values currently on screen and
 * interpolates snapshot -> new target, so rapid 7 -> 90 -> 30
 * taps never queue and never reset.
 *
 * No new tokens: the table below only names existing theme
 * motion tokens (card 300ms decelerate, transition 260ms
 * oneUi, sheet 260ms sheet curve, normalMs 220 standard,
 * scheme.spatialDefault for Material). Voice detection is
 * shared with the chip/segmented continuity (chip-motion-logic).
 * Bars stay neutral opaque content in every theme — Liquid
 * Glass gets the calm sheet rhythm, never glass on the chart.
 */
import type { ChipVoice } from "../chip-motion-logic";

export type ChartVoice = ChipVoice;
export type ChartCurveName = "decelerate" | "oneUi" | "sheet" | "standard";

/** 90 days = 13 weekly buckets; 30 = 10, 7 = 7. Slots never unmount. */
export const CHART_SLOT_COUNT = 13;
/** Fixed bar boxes the scaleY rides on (% of the 120dp chart). */
export const ACCURACY_BAR_PERCENT = 72;
export const MINUTES_BAR_PERCENT = 20;
/** Current minimum heights, as scale floors on the fixed boxes. */
const ACCURACY_MIN_PERCENT = 4;
const MINUTES_MIN_PERCENT = 2;
/** Column gutter (the chart row's old gap: 4 between columns). */
export const CHART_GUTTER_DP = 4;

export interface ChartBucketLike {
  answered: number;
  accuracy: number | null;
  studyMinutes: number;
}

export interface ChartSlot {
  /** Column flex: 1 inside the period, 0 outside (width 0). */
  flex: number;
  /** Right gutter dp: 4 inside the period, 0 outside. */
  gutter: number;
  /** scaleY on the fixed 72% accuracy box, origin at the base. */
  accuracyScale: number;
  /** scaleY on the fixed 20% minutes box, origin at the base. */
  minutesScale: number;
  /** surfaceVariant overlay opacity: 1 = bucket without accuracy. */
  emptyOverlay: number;
  /**
   * Accuracy stack offset as a ratio of the column height. The
   * fixed boxes would otherwise float the accuracy bar above a
   * short minutes bar; offset = 20% x (1 - minutesScale) keeps
   * the accuracy base exactly one gutter above the minutes top,
   * as the old stacked heights did, at every progress value.
   */
  accuracyOffsetRatio: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

function lerp(from: number, to: number, progress: number): number {
  const clamped = clamp01(progress);
  if (clamped <= 0) return from;
  if (clamped >= 1) return to;
  return from + (to - from) * clamped;
}

/** All buckets zero (or none): the honest empty state, never invented data. */
export function isChartEmpty(buckets: readonly ChartBucketLike[]): boolean {
  return buckets.every((bucket) => bucket.answered === 0 && bucket.studyMinutes === 0);
}

/**
 * Slot targets for a period's buckets, always CHART_SLOT_COUNT
 * long. Geometry is exactly today's: accuracy height
 * max(4, accuracy x 72)% and minutes max(2, minutes/max x 20)%,
 * expressed as scaleY on the fixed maximum boxes; a bucket
 * without accuracy keeps the minimum height in surfaceVariant
 * (overlay 1). Slots past the bucket count target 0 — recolhido
 * na base, largura 0.
 */
export function chartSlotTargets(buckets: readonly ChartBucketLike[]): ChartSlot[] {
  const maxMinutes = Math.max(1, ...buckets.map((bucket) => bucket.studyMinutes));
  return Array.from({ length: CHART_SLOT_COUNT }, (_, index) => {
    const bucket = buckets[index];
    if (!bucket) {
      return {
        flex: 0,
        gutter: 0,
        accuracyScale: 0,
        minutesScale: 0,
        emptyOverlay: 0,
        accuracyOffsetRatio: MINUTES_BAR_PERCENT / 100,
      };
    }
    const minutesScale = Math.max(
      MINUTES_MIN_PERCENT / MINUTES_BAR_PERCENT,
      clamp01(bucket.studyMinutes / maxMinutes),
    );
    return {
      flex: 1,
      gutter: CHART_GUTTER_DP,
      accuracyScale: Math.max(
        ACCURACY_MIN_PERCENT / ACCURACY_BAR_PERCENT,
        clamp01(bucket.accuracy ?? 0),
      ),
      minutesScale,
      emptyOverlay: bucket.accuracy === null ? 1 : 0,
      accuracyOffsetRatio: (MINUTES_BAR_PERCENT / 100) * (1 - minutesScale),
    };
  });
}

/**
 * Retarget snapshot -> new targets. A slot leaving the period
 * keeps the overlay color it is currently showing while it
 * recolhe (fading to success on the way out would invent a
 * value); every other field targets the new period as-is.
 */
export function retargetChartSlots(
  snapshot: readonly ChartSlot[],
  targets: readonly ChartSlot[],
): ChartSlot[] {
  return targets.map((target, index) =>
    target.flex === 0
      ? { ...target, emptyOverlay: snapshot[index]?.emptyOverlay ?? target.emptyOverlay }
      : target,
  );
}

/** Slot values on screen at a progress — the retarget snapshot. */
export function interpolateChartSlots(
  from: readonly ChartSlot[],
  to: readonly ChartSlot[],
  progress: number,
): ChartSlot[] {
  return from.map((slot, index) => {
    const target = to[index] ?? slot;
    return {
      flex: lerp(slot.flex, target.flex, progress),
      gutter: lerp(slot.gutter, target.gutter, progress),
      accuracyScale: lerp(slot.accuracyScale, target.accuracyScale, progress),
      minutesScale: lerp(slot.minutesScale, target.minutesScale, progress),
      emptyOverlay: lerp(slot.emptyOverlay, target.emptyOverlay, progress),
      accuracyOffsetRatio: lerp(slot.accuracyOffsetRatio, target.accuracyOffsetRatio, progress),
    };
  });
}

/** Scalar twin of interpolateChartSlots (empty-state opacity). */
export function interpolateChartValue(from: number, to: number, progress: number): number {
  return lerp(from, to, progress);
}

/** Hero percent as the integer the counter displays. */
export function percentIntFor(accuracy: number): number {
  return Math.round(clamp01(accuracy) * 100);
}

/**
 * Counting hero number: integer by integer from the displayed
 * value to the new one, on the same progress as the chart.
 * Progress is clamped, so a spring overshoot never counts past
 * the target; the exact formatted percent lands on settle.
 */
export function countingPercentAt(fromInt: number, toInt: number, progress: number): number {
  return Math.round(lerp(fromInt, toInt, progress));
}

export interface ChartMotion {
  voice: ChartVoice;
  /** Progress driver: timing on the theme curve, or Material spring. */
  kind: "timing" | "spring";
  /** Timing duration; nominal window when kind is spring. */
  durationMs: number;
  curve: ChartCurveName;
  /** Hero number counts integer by integer (full tier only). */
  countNumber: boolean;
  /** Geometry morphs; reduced keeps final geometry + crossfade. */
  animateGeometry: boolean;
  /** Fade-through window for dates/subtitle (and low-end number). */
  fadeThroughMs: number;
  /** Progress at which fade-through text swaps, at the dip. */
  swapProgress: number;
  reduced: boolean;
  lowEnd: boolean;
}

const VOICE_TABLE: Record<
  ChartVoice,
  { kind: "timing" | "spring"; durationMs: number; curve: ChartCurveName }
> = {
  // Intent card as-is: 300ms decelerate.
  gostudy: { kind: "timing", durationMs: 300, curve: "decelerate" },
  // Intent transition: 260ms on the One UI path curve.
  oneui: { kind: "timing", durationMs: 260, curve: "oneUi" },
  // Intent sheet: 260ms on the Apple sheet curve, no overshoot.
  // Bars are neutral opaque content — rhythm only, never glass.
  "liquid-glass": { kind: "timing", durationMs: 260, curve: "sheet" },
  // M3 Expressive spatialDefault spring (scheme token); the
  // nominal 300ms only sizes the fade-through window. Low-end
  // timing falls back to the emphasized-decelerate curve.
  material: { kind: "spring", durationMs: 300, curve: "decelerate" },
  // motion.normalMs on the standard curve, flat, no overshoot.
  minimalist: { kind: "timing", durationMs: 220, curve: "standard" },
};

/**
 * Resolve the period-change motion for a voice + device tier.
 * Priority: reduced motion > low-end > full voice.
 * - Reduced: 80ms crossfade (the system ceiling); final
 *   geometry/text immediately, nothing grows, nothing counts.
 * - Low-end: 160ms timing on the theme curve, no overshoot,
 *   no counting — number and dates fade through in 120ms.
 *   Column width still animates; it is what prevents the jump.
 */
export function resolveChartMotion(
  voice: ChartVoice,
  options: { reducedMotion: boolean; lowEnd: boolean },
): ChartMotion {
  const base = VOICE_TABLE[voice];
  if (options.reducedMotion) {
    return {
      voice,
      kind: "timing",
      durationMs: 80,
      curve: base.curve,
      countNumber: false,
      animateGeometry: false,
      fadeThroughMs: 80,
      swapProgress: 0,
      reduced: true,
      lowEnd: options.lowEnd,
    };
  }
  if (options.lowEnd) {
    return {
      voice,
      kind: "timing",
      durationMs: 160,
      curve: base.curve,
      countNumber: false,
      animateGeometry: true,
      fadeThroughMs: 120,
      swapProgress: 60 / 160,
      reduced: false,
      lowEnd: true,
    };
  }
  return {
    voice,
    kind: base.kind,
    durationMs: base.durationMs,
    curve: base.curve,
    countNumber: true,
    animateGeometry: true,
    fadeThroughMs: base.durationMs,
    swapProgress: 0.5,
    reduced: false,
    lowEnd: false,
  };
}

export interface ChartFadeRanges {
  inputRange: number[];
  outputRange: number[];
}

/**
 * Fade-through opacity over the shared progress: dip to `dip`
 * at the swap point, back to 1 when the fade window ends (the
 * low-end 120ms fade finishes inside the 160ms geometry).
 * Reduced is not a dip: final text under a 0.35 -> 1 crossfade.
 * One text node throughout — never duplicated for TalkBack.
 */
export function chartFadeThroughRanges(motion: ChartMotion, dip: number): ChartFadeRanges {
  if (motion.reduced) {
    return { inputRange: [0, 1], outputRange: [0.35, 1] };
  }
  const fadeEnd = motion.durationMs > 0 ? Math.min(1, motion.fadeThroughMs / motion.durationMs) : 1;
  if (fadeEnd >= 1) {
    return { inputRange: [0, motion.swapProgress, 1], outputRange: [1, dip, 1] };
  }
  return {
    inputRange: [0, motion.swapProgress, fadeEnd, 1],
    outputRange: [1, dip, 1, 1],
  };
}
