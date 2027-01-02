/**
 * Pilot P5 flashcard motion decisions (approved pilot:
 * your_files/animacao-p5-piloto/relatorio-p5-flashcard.md).
 *
 * The review gesture is one physical card: a visible pile, tap
 * expands it to center (~450ms, focus veil, island
 * dematerializing), an attempt pause with the answer hidden, an
 * intentional "Virar cartão", a true perspective flip (~450ms,
 * no bounce, light edge + darkening at profile), grade buttons
 * cascading in with their intervals, the graded card leaving
 * with a slight rotation and the next card born from the pile
 * front-only. Gesture and times are the same in every theme;
 * only the material voice changes (curve, veil, rim light).
 *
 * Pure decisions only — components wire these numbers into
 * native-driver Animated transforms. Reduced motion is a pure
 * crossfade everywhere (expand, flip, grades, next card): no
 * rotation, travel or scale. Low-end is NOT reduced: it keeps
 * the gesture shorter and simpler (no light edge, half
 * darkening, tighter cascade) to protect a weak phone's frame
 * budget. Nothing here exceeds ~800ms end to end.
 */
import type { MotionTokens } from "@study-platform/theme";

import { carouselThemeFamily, type CarouselThemeFamily } from "./carousel-motion-logic";

export type FlashcardP5CurveName = keyof MotionTokens["curve"];

/** Pilot times: expand and flip both land near 450ms. */
export const P5_EXPAND_MS = 450;
export const P5_FLIP_MS = 450;
/** Graded card leaves; exit + next-born stays under ~800ms. */
export const P5_EXIT_MS = 420;
export const P5_NEXT_BORN_MS = 320;
/** House reduced-motion fade ceiling. */
export const P5_REDUCED_FADE_MS = 80;
/** Low-end keeps the gesture, shorter (never a dry cut). */
export const P5_LOW_END_EXPAND_MS = 300;
export const P5_LOW_END_FLIP_MS = 300;
export const P5_LOW_END_EXIT_MS = 280;
/** Slight rotation on the graded exit — a toss, not a spin. */
export const P5_EXIT_ROTATION_DEG = 6;
/**
 * Grade touches arm no sooner than this after the buttons
 * mount, whatever the cascade delay: reduced motion mounts
 * them with zero base delay, and the second tap of a flip
 * double-tap must never grade a card the user has not seen.
 */
export const P5_GRADE_ARM_MIN_MS = 240;

export interface FlashcardP5Motion {
  family: CarouselThemeFamily;
  /** Compact -> center expansion (timing, never bounce). */
  expandMs: number;
  expandCurve: FlashcardP5CurveName;
  /** Return/fade on close: leaving is faster than arriving. */
  closeMs: number;
  closeCurve: FlashcardP5CurveName;
  /** Focus veil alpha at full expansion (0..1). */
  veilAlpha: number;
  /** True perspective flip; crossfade under reduced motion. */
  flipMs: number;
  flipCurve: FlashcardP5CurveName;
  flipCrossfade: boolean;
  /** Perspective distance: lower = nearer edge reads larger. */
  perspective: number;
  /** Peak light-edge / darkening opacity at profile (0..1). */
  lightEdgePeak: number;
  darkenPeak: number;
  /** Grade cascade: per-button delay step, rise and duration. */
  gradeCascadeStepMs: number;
  gradeCascadeRiseDp: number;
  gradeCascadeMs: number;
  /** Graded exit + next card born from the pile. */
  exitMs: number;
  exitRotationDeg: number;
  nextBornMs: number;
}

interface P5Voice {
  expandCurve: FlashcardP5CurveName;
  veilAlpha: number;
  perspective: number;
  lightEdgePeak: number;
  darkenPeak: number;
}

/**
 * Per-theme voices (pilot section 3): same gesture/times, the
 * material speaks differently. Liquid Glass gets the strongest
 * rim light over a lighter veil (ambient identity stays alive
 * behind it, card itself opaque — Apple criterion); One UI a
 * calmer, deeper veil and softer edge; Material the M3
 * emphasized curve with a contained edge; Minimalist almost
 * plain. Curves are the themes' own tokens, no new token.
 */
const P5_VOICES: Record<CarouselThemeFamily, P5Voice> = {
  goStudy: {
    expandCurve: "decelerate",
    veilAlpha: 0.84,
    perspective: 800,
    lightEdgePeak: 0.55,
    darkenPeak: 0.2,
  },
  oneUi: {
    expandCurve: "oneUi",
    veilAlpha: 0.88,
    perspective: 850,
    lightEdgePeak: 0.4,
    darkenPeak: 0.18,
  },
  liquidGlass: {
    expandCurve: "sheet",
    veilAlpha: 0.78,
    perspective: 750,
    lightEdgePeak: 0.75,
    darkenPeak: 0.22,
  },
  material: {
    expandCurve: "emphasized",
    veilAlpha: 0.86,
    perspective: 900,
    lightEdgePeak: 0.35,
    darkenPeak: 0.16,
  },
  minimalist: {
    expandCurve: "standard",
    veilAlpha: 0.9,
    perspective: 1000,
    lightEdgePeak: 0.2,
    darkenPeak: 0.12,
  },
};

export function resolveFlashcardP5Motion(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd: boolean },
): FlashcardP5Motion {
  const family = carouselThemeFamily(themeId);
  const voice = P5_VOICES[family];
  if (options.reducedMotion) {
    // Pure crossfade in everything, including expand and flip:
    // no rotation, no travel, no scale, no cascade stagger.
    return {
      family,
      expandMs: P5_REDUCED_FADE_MS,
      expandCurve: "decelerate",
      closeMs: P5_REDUCED_FADE_MS,
      closeCurve: "accelerate",
      veilAlpha: voice.veilAlpha,
      flipMs: P5_REDUCED_FADE_MS,
      flipCurve: "decelerate",
      flipCrossfade: true,
      perspective: voice.perspective,
      lightEdgePeak: 0,
      darkenPeak: 0,
      gradeCascadeStepMs: 0,
      gradeCascadeRiseDp: 0,
      gradeCascadeMs: P5_REDUCED_FADE_MS,
      exitMs: P5_REDUCED_FADE_MS,
      exitRotationDeg: 0,
      nextBornMs: P5_REDUCED_FADE_MS,
    };
  }
  if (options.lowEnd) {
    // Weak phone (Galaxy A04 class): same physical gesture,
    // shorter, no light edge, half darkening, tighter cascade.
    // Transform/opacity only, so the cost stays in composition.
    return {
      family,
      expandMs: P5_LOW_END_EXPAND_MS,
      expandCurve: voice.expandCurve,
      closeMs: 220,
      closeCurve: "accelerate",
      veilAlpha: voice.veilAlpha,
      flipMs: P5_LOW_END_FLIP_MS,
      flipCurve: "flip",
      flipCrossfade: false,
      perspective: 1000,
      lightEdgePeak: 0,
      darkenPeak: voice.darkenPeak / 2,
      gradeCascadeStepMs: 30,
      gradeCascadeRiseDp: 6,
      gradeCascadeMs: 180,
      exitMs: P5_LOW_END_EXIT_MS,
      exitRotationDeg: P5_EXIT_ROTATION_DEG,
      nextBornMs: 220,
    };
  }
  return {
    family,
    expandMs: P5_EXPAND_MS,
    expandCurve: voice.expandCurve,
    closeMs: 320,
    closeCurve: "accelerate",
    veilAlpha: voice.veilAlpha,
    flipMs: P5_FLIP_MS,
    flipCurve: "flip",
    flipCrossfade: false,
    perspective: voice.perspective,
    lightEdgePeak: voice.lightEdgePeak,
    darkenPeak: voice.darkenPeak,
    gradeCascadeStepMs: 55,
    gradeCascadeRiseDp: 14,
    gradeCascadeMs: 260,
    exitMs: P5_EXIT_MS,
    exitRotationDeg: P5_EXIT_ROTATION_DEG,
    nextBornMs: P5_NEXT_BORN_MS,
  };
}

/**
 * Grade cascade delay for button `index` (De novo, Difícil,
 * Bom, Fácil): they rise one after another, never all at once
 * and never blocking touch — the first button is pressable
 * from frame zero of its own fade.
 */
export function p5GradeCascadeDelayMs(index: number, motion: FlashcardP5Motion): number {
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return safeIndex * motion.gradeCascadeStepMs;
}

/**
 * Flip shading at progress 0..1 (0 = front flat, 0.5 = profile,
 * 1 = back flat): darkening and the light edge peak edge-on
 * and are exactly zero on both faces, so resting text is never
 * dimmed. Sine profile — smooth in and out, no step.
 */
export function p5FlipShadingAt(
  progress: number,
  motion: FlashcardP5Motion,
): { darken: number; lightEdge: number } {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const profile = Math.sin(Math.PI * p);
  return {
    darken: motion.darkenPeak * profile,
    lightEdge: motion.lightEdgePeak * profile,
  };
}

/**
 * Which face is showing at a flip progress: the back exists
 * only past profile. Before that the answer is not rendered
 * at all — the attempt pause cannot leak it mid-turn.
 */
export function p5FlipFaceAt(progress: number): "front" | "back" {
  return Number.isFinite(progress) && progress > 0.5 ? "back" : "front";
}
