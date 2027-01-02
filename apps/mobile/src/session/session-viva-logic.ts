/**
 * Sessão viva (UI direction B, Gabriel authorized A+B 2026-12-23):
 * pure decisions for answer/session choreography, the universal
 * press token, island morphing, progress layers, result skill
 * delta, milestone celebration, delayed skeleton and the optional
 * feedback-sound earcons. Kept free of React Native imports so it
 * is unit-testable like the other *-logic modules.
 *
 * Design rule (proposal B): correct celebrates MORE than error
 * punishes. Pilot P4 (answering is a sanctuary) retires the
 * per-question bounce/glow/shake entirely: correct and wrong
 * settle with the same calm timing, error color is soft amber
 * (warning tokens, never harsh red) and the error haptic is
 * "warning", never the harsh error buzz. No shake, no confetti
 * per question — celebration stays milestone-only.
 */
import type { CubicBezier, MotionTokens } from "@study-platform/theme";

import {
  deriveLadderMasteryLevel,
  type LadderMasteryFacts,
} from "../learning-loops/worked-example-logic";
import { classifyThemeFamily, type ThemeFamily } from "../theme-transition-logic";

/* Universal press token ------------------------------------------- */

export type PressKind = "card" | "pill" | "hero";

/**
 * One press token for the whole app: cards settle to 0.97, pills
 * (buttons, island tabs, option rows) compress further to 0.94,
 * heroes stay subtle. Reduced motion collapses scale to 1 (the
 * opacity/state layer still answers the touch).
 */
export const PRESS_TOKEN: Record<PressKind, number> = {
  card: 0.97,
  pill: 0.94,
  hero: 0.985,
};

export function pressScaleFor(kind: PressKind, reducedMotion: boolean): number {
  return reducedMotion ? 1 : PRESS_TOKEN[kind];
}

/**
 * Glass glow following the finger: fast up on press-in, slow down
 * on release, position frozen where the finger lifted (only the
 * opacity decays). Weak/reduced devices get no glow at all — the
 * scale + state layer already answer the touch.
 */
export const PRESS_GLOW = {
  radius: 72,
  peakOpacity: 0.22,
  upMs: 60,
  downMs: 340,
} as const;

export function pressGlowEnabled(options: { reducedMotion: boolean; lowEnd: boolean }): boolean {
  return !options.reducedMotion && !options.lowEnd;
}

/* Answer choreography --------------------------------------------- */

/**
 * Pilot P4 calm choreography — every constant here is read by
 * the components. Selection is the flat answer press (<200ms,
 * no bounce; theme hierarchy token). Post-attempt, correct /
 * reveal / wrong rows share ONE settle: scale from 0.995 to 1
 * by timing (decelerate, no overshoot) with the seal/check
 * carrying the meaning; the banner only fades. There is no
 * shake, glow sweep or confetti per question. Confidence chips
 * fade in on mount with the question (named and iconOnly), and the
 * step-by-step resolution reveals by fade + a small rise on
 * tap (reduced motion: crossfade only, no rise).
 */
export const ANSWER_CHOREOGRAPHY = {
  /** Calm feedback settle shared by correct/reveal/wrong rows. */
  feedbackSettleMs: 180,
  feedbackSettleFrom: 0.995,
  /** Confidence chips surface on mount (opacity/rise). */
  confidenceFadeMs: 180,
  confidenceRiseDp: 4,
  /** Step-by-step reveal on tap; reduced motion drops the rise. */
  resolutionRevealMs: 220,
  resolutionRiseDp: 6,
  /** Correct banner: fade only, delayed behind the option gesture. */
  bannerFadeMs: 150,
  bannerDelayMs: 60,
  /** Achievement medal pops just after the card celebration starts. */
  achievementMedalDelayMs: 60,
} as const;

export interface AnswerFeedbackMotion {
  /** "settle" = timing scale; "fade" = reduced-motion crossfade. */
  mode: "settle" | "fade";
  durationMs: number;
  /** Scale the row settles from; 1 under reduced motion. */
  settleFrom: number;
}

/**
 * Resolve the P4 feedback settle. Reduced motion is a pure
 * 80ms crossfade (seal/check/border carry the meaning, static);
 * low-end keeps the same settle shorter — transform-only timing
 * is cheap, so the calm grammar survives on a weak phone.
 */
export function resolveAnswerFeedbackMotion(options: {
  reducedMotion: boolean;
  lowEnd?: boolean;
}): AnswerFeedbackMotion {
  if (options.reducedMotion) {
    return { mode: "fade", durationMs: 80, settleFrom: 1 };
  }
  return {
    mode: "settle",
    durationMs: options.lowEnd ? 140 : ANSWER_CHOREOGRAPHY.feedbackSettleMs,
    settleFrom: ANSWER_CHOREOGRAPHY.feedbackSettleFrom,
  };
}

/* Between questions ------------------------------------------------ */

/**
 * Pilot P4 question swap: the next question arrives in ~180ms —
 * fade plus a minimal directional displacement, almost
 * invisible, in each theme's own curve voice (One UI path,
 * Apple sheet, M3 emphasized, standard). No rotation, no
 * cascade, no full-screen slide: answering is a sanctuary and
 * the ambient stays calm across the swap. Advancing (+1) still
 * enters from the right and leaves to the left (mirrored going
 * back), just barely. The progress bar and the Responder pill
 * persist outside the swap, so the next tap never waits for
 * animation, and the exiting copy is a non-interactive overlay
 * (the new question is tappable from the first frame).
 *
 * Degradations are proportional, never a dry cut, in priority
 * order reduced > heavy > low-end:
 * - reduced motion: 80ms crossfade only (the app-wide ceiling),
 *   no exit overlay, no travel;
 * - heavy question on either side (>=2 figures or >2,500 chars,
 *   judged by the caller): no exit overlay — the previous question
 *   unmounts at once so figures never duplicate — and the next
 *   enters with a 140ms fade on the theme curve, nothing else;
 * - low-end: same direction/curve, shorter (160/100ms), travel
 *   capped at 6dp. Directional, not a cut.
 *
 * Curves reuse the existing theme tokens (no new curve token):
 * One UI path, Apple sheet, M3 emphasized-decelerate/accelerate
 * (curve.decelerate/accelerate) and standard.
 */
export type QuestionSwapDirection = 1 | -1;

export type QuestionSwapVariant = "full" | "low-end" | "heavy" | "reduced";

/**
 * Direction of a question-index change, navigator jumps included:
 * the sign of the difference. Same index = 0 (no swap animation);
 * the caller keeps the previous direction in that case.
 */
export function questionSwapDirection(
  fromIndex: number,
  toIndex: number,
): QuestionSwapDirection | 0 {
  if (!Number.isFinite(fromIndex) || !Number.isFinite(toIndex) || toIndex === fromIndex) {
    return 0;
  }
  return toIndex > fromIndex ? 1 : -1;
}

type QuestionSwapCurveName = keyof MotionTokens["curve"];

interface QuestionSwapVoice {
  enterMs: number;
  exitMs: number;
  enterCurve: QuestionSwapCurveName;
  exitCurve: QuestionSwapCurveName;
  /** Unsigned travel; signed by direction when resolved. */
  enterTravelDp: number;
  exitTravelDp: number;
  /** Unsigned rotation; 0 = this theme never rotates. */
  enterRotateDeg: number;
  exitRotateDeg: number;
  enterScaleFrom: number;
  /** Cascade step between the 2 blocks; 0 = no cascade. */
  staggerMs: number;
}

const QUESTION_SWAP_VOICE: Record<ThemeFamily, QuestionSwapVoice> = {
  gostudy: {
    enterMs: 180,
    exitMs: 120,
    enterCurve: "oneUi",
    exitCurve: "accelerate",
    enterTravelDp: 8,
    exitTravelDp: 6,
    enterRotateDeg: 0,
    exitRotateDeg: 0,
    enterScaleFrom: 1,
    staggerMs: 0,
  },
  "one-ui": {
    enterMs: 180,
    exitMs: 120,
    enterCurve: "oneUi",
    exitCurve: "accelerate",
    enterTravelDp: 8,
    exitTravelDp: 6,
    enterRotateDeg: 0,
    exitRotateDeg: 0,
    enterScaleFrom: 1,
    staggerMs: 0,
  },
  "liquid-glass": {
    enterMs: 180,
    exitMs: 120,
    enterCurve: "sheet",
    exitCurve: "accelerate",
    enterTravelDp: 8,
    exitTravelDp: 6,
    enterRotateDeg: 0,
    exitRotateDeg: 0,
    enterScaleFrom: 0.995,
    staggerMs: 0,
  },
  material: {
    enterMs: 180,
    exitMs: 120,
    // curve.decelerate is M3 emphasized-decelerate [0.05,0.7,0.1,1];
    // curve.accelerate is emphasized-accelerate [0.3,0,0.8,0.15].
    enterCurve: "decelerate",
    exitCurve: "accelerate",
    enterTravelDp: 8,
    exitTravelDp: 6,
    enterRotateDeg: 0,
    exitRotateDeg: 0,
    enterScaleFrom: 0.995,
    staggerMs: 0,
  },
  minimalist: {
    enterMs: 160,
    exitMs: 110,
    enterCurve: "standard",
    exitCurve: "standard",
    enterTravelDp: 6,
    exitTravelDp: 4,
    enterRotateDeg: 0,
    exitRotateDeg: 0,
    enterScaleFrom: 1,
    staggerMs: 0,
  },
};

/** Reduced-motion ceiling, same as effectiveDurationMs / sheet.reducedMs. */
export const QUESTION_SWAP_REDUCED_MS = 80;
/** Heavy-question fade (no overlay, figures never duplicate). */
export const QUESTION_SWAP_HEAVY_MS = 140;
export const QUESTION_SWAP_LOW_END_ENTER_MS = 160;
export const QUESTION_SWAP_LOW_END_EXIT_MS = 100;
export const QUESTION_SWAP_LOW_END_TRAVEL_DP = 6;
export const QUESTION_SWAP_LOW_END_ROTATE_DEG = 0;
/** The cascade is exactly 2 blocks: stem, then alternatives+feedback. */
export const QUESTION_SWAP_CASCADE_BLOCKS = 2;

export interface QuestionSwapMotion {
  family: ThemeFamily;
  variant: QuestionSwapVariant;
  direction: QuestionSwapDirection;
  enterMs: number;
  exitMs: number;
  enterCurveName: QuestionSwapCurveName;
  exitCurveName: QuestionSwapCurveName;
  /** The theme's own token values for the named curves. */
  enterCurve: CubicBezier;
  exitCurve: CubicBezier;
  /** Signed: advancing enters from +travel, leaves to -travel. */
  enterTranslateX: number;
  exitTranslateX: number;
  /** Signed start (enter) / end (exit) rotation; 0 = no rotation. */
  enterRotateDeg: number;
  exitRotateDeg: number;
  enterScaleFrom: number;
  /** Real delay between cascade blocks; 0 = one block, no cascade. */
  staggerMs: number;
  /** False for heavy/reduced: previous unmounts, figure never doubles. */
  showExitOverlay: boolean;
  /** Overlay safety unmount: exit + 80ms (0 when there is no overlay). */
  safetyMs: number;
  /** Longest the entrance can run: enter + one cascade step. */
  maxTotalMs: number;
}

/**
 * Resolve one swap. `motion` must be the current theme's tokens so
 * curve values stay owned by packages/theme. `heavy` means a heavy
 * question on EITHER side of the swap (caller judges both).
 */
export function resolveQuestionSwapMotion(
  themeId: string,
  motion: MotionTokens,
  options: {
    direction: QuestionSwapDirection;
    reducedMotion: boolean;
    lowEnd?: boolean | undefined;
    heavy?: boolean | undefined;
  },
): QuestionSwapMotion {
  const family = classifyThemeFamily(themeId);
  const voice = QUESTION_SWAP_VOICE[family];
  const direction = options.direction;
  // Signed magnitude without -0 (Material/Minimalist rotation is 0).
  const signed = (magnitude: number, sign: number) => (magnitude === 0 ? 0 : magnitude * sign);
  const base = {
    family,
    direction,
    enterCurveName: voice.enterCurve,
    exitCurveName: voice.exitCurve,
    enterCurve: motion.curve[voice.enterCurve],
    exitCurve: motion.curve[voice.exitCurve],
  };
  if (options.reducedMotion || options.heavy) {
    const reduced = options.reducedMotion;
    const enterMs = reduced ? QUESTION_SWAP_REDUCED_MS : QUESTION_SWAP_HEAVY_MS;
    return {
      ...base,
      variant: reduced ? "reduced" : "heavy",
      enterMs,
      exitMs: 0,
      enterTranslateX: 0,
      exitTranslateX: 0,
      enterRotateDeg: 0,
      exitRotateDeg: 0,
      enterScaleFrom: 1,
      staggerMs: 0,
      showExitOverlay: false,
      safetyMs: 0,
      maxTotalMs: enterMs,
    };
  }
  if (options.lowEnd) {
    const enterTravel = Math.min(voice.enterTravelDp, QUESTION_SWAP_LOW_END_TRAVEL_DP);
    const exitTravel = Math.min(voice.exitTravelDp, QUESTION_SWAP_LOW_END_TRAVEL_DP);
    return {
      ...base,
      variant: "low-end",
      enterMs: QUESTION_SWAP_LOW_END_ENTER_MS,
      exitMs: QUESTION_SWAP_LOW_END_EXIT_MS,
      enterTranslateX: signed(enterTravel, direction),
      exitTranslateX: signed(exitTravel, -direction),
      enterRotateDeg: signed(
        Math.min(voice.enterRotateDeg, QUESTION_SWAP_LOW_END_ROTATE_DEG),
        direction,
      ),
      exitRotateDeg: signed(
        Math.min(voice.exitRotateDeg, QUESTION_SWAP_LOW_END_ROTATE_DEG),
        -direction,
      ),
      enterScaleFrom: voice.enterScaleFrom,
      staggerMs: 0,
      showExitOverlay: true,
      safetyMs: QUESTION_SWAP_LOW_END_EXIT_MS + 80,
      maxTotalMs: QUESTION_SWAP_LOW_END_ENTER_MS,
    };
  }
  return {
    ...base,
    variant: "full",
    enterMs: voice.enterMs,
    exitMs: voice.exitMs,
    enterTranslateX: signed(voice.enterTravelDp, direction),
    exitTranslateX: signed(voice.exitTravelDp, -direction),
    enterRotateDeg: signed(voice.enterRotateDeg, direction),
    exitRotateDeg: signed(voice.exitRotateDeg, -direction),
    enterScaleFrom: voice.enterScaleFrom,
    staggerMs: voice.staggerMs,
    showExitOverlay: true,
    safetyMs: voice.exitMs + 80,
    maxTotalMs: voice.enterMs + voice.staggerMs * (QUESTION_SWAP_CASCADE_BLOCKS - 1),
  };
}

/**
 * Real delay for a cascade block: block 0 starts at once, block 1
 * (and anything after it, sharing its step) after `staggerMs`.
 * Each block then runs the full enter duration on its own value —
 * no progress-fraction clamp cutting the second block short.
 */
export function questionSwapBlockDelayMs(index: number, staggerMs: number): number {
  if (!Number.isFinite(index) || index < 1 || !Number.isFinite(staggerMs) || staggerMs <= 0) {
    return 0;
  }
  return staggerMs;
}

/* Island morphing -------------------------------------------------- */

/**
 * Adaptive tint behind the island glass: a whisper of the current
 * area's accent so a vivid gradient card passing underneath never
 * fights the labels (iOS 26.1 lesson). The glass stays translucent
 * — transparency is intended (Gabriel, 2026-12-23); this only
 * tints, it never opaque-ifies. Now-Bar (timed session) tints a
 * touch stronger because it carries a live timer.
 */
export function islandTintOpacity(options: {
  glassTheme: boolean;
  nowBar: boolean;
  lowEnd: boolean;
}): number {
  if (options.lowEnd) return 0;
  if (options.nowBar) return options.glassTheme ? 0.14 : 0.08;
  return options.glassTheme ? 0.08 : 0.04;
}

/* Mastery names + result skill delta ------------------------------- */

/** pt-BR mastery names (proposal B): Começando/Firmando/Dominado. */
export type MasteryName = "starting" | "firming" | "mastered";

export const MASTERY_NAME_KEYS: Record<MasteryName, string> = {
  starting: "sessionViva.masteryStarting",
  firming: "sessionViva.masteryFirming",
  mastered: "sessionViva.masteryMastered",
};

/**
 * Same evidence bar as the worked-example ladder (novice /
 * intermediate / advanced), renamed for the student. Reusing the
 * ladder thresholds keeps one definition of "dominado" in the app.
 */
export function masteryName(facts: LadderMasteryFacts): MasteryName {
  const level = deriveLadderMasteryLevel(facts);
  return level === "advanced" ? "mastered" : level === "intermediate" ? "firming" : "starting";
}

export interface SessionAreaResult {
  subjectId: string;
  questionId: string;
  isCorrect: boolean | null;
  score: number | null;
  /** Officially annulled slot: no mastery evidence either way. */
  annulled?: boolean;
}

export interface SkillDelta {
  subjectId: string;
  correct: number;
  total: number;
  before: MasteryName;
  after: MasteryName;
  /** True when the session actually moved the student up a level. */
  leveledUp: boolean;
}

/**
 * Honest skill delta for the result sheet: `before` is the mastery
 * evidence loaded before the session started (ladder facts), `after`
 * adds only this session's scored attempts. Distinct-correct after
 * is a lower bound (max of before/session distinct) so a repeated
 * question can never inflate "Dominado". Unanswered/partial items
 * count in the area total but not as correct evidence.
 */
export function skillDeltas(
  beforeBySubject: ReadonlyMap<string, LadderMasteryFacts>,
  results: readonly SessionAreaResult[],
): SkillDelta[] {
  const bySubject = new Map<
    string,
    { correct: number; total: number; scored: number; distinctCorrect: Set<string> }
  >();
  for (const result of results) {
    if (result.annulled) continue;
    const entry = bySubject.get(result.subjectId) ?? {
      correct: 0,
      total: 0,
      scored: 0,
      distinctCorrect: new Set<string>(),
    };
    entry.total += 1;
    if (result.isCorrect !== null || result.score !== null) entry.scored += 1;
    if (result.isCorrect === true) {
      entry.correct += 1;
      entry.distinctCorrect.add(result.questionId);
    }
    bySubject.set(result.subjectId, entry);
  }
  return [...bySubject.entries()]
    .map(([subjectId, entry]) => {
      const beforeFacts = beforeBySubject.get(subjectId) ?? {
        scoredAttempts: 0,
        correctAttempts: 0,
        distinctCorrectQuestions: 0,
      };
      const afterFacts: LadderMasteryFacts = {
        scoredAttempts: beforeFacts.scoredAttempts + entry.scored,
        correctAttempts: beforeFacts.correctAttempts + entry.correct,
        distinctCorrectQuestions: Math.max(
          beforeFacts.distinctCorrectQuestions,
          entry.distinctCorrect.size,
        ),
        ...(beforeFacts.consolidated !== undefined
          ? { consolidated: beforeFacts.consolidated }
          : {}),
      };
      const before = masteryName(beforeFacts);
      const after = masteryName(afterFacts);
      const order: MasteryName[] = ["starting", "firming", "mastered"];
      return {
        subjectId,
        correct: entry.correct,
        total: entry.total,
        before,
        after,
        leveledUp: order.indexOf(after) > order.indexOf(before),
      };
    })
    .sort((a, b) => b.total - a.total || a.subjectId.localeCompare(b.subjectId));
}

/** Weakest area of the session (automatic "Próximo passo"), if any miss. */
export function nextStepSubject(deltas: readonly SkillDelta[]): string | null {
  const withMiss = deltas.filter((delta) => delta.correct < delta.total);
  if (withMiss.length === 0) return null;
  return [...withMiss].sort(
    (a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total,
  )[0]!.subjectId;
}

/** Question ids the "Revisar o que errou" CTA filters the review to. */
export function wrongQuestionIds(results: readonly SessionAreaResult[]): string[] {
  return results.filter((result) => result.isCorrect === false).map((result) => result.questionId);
}

/* Milestone celebration -------------------------------------------- */

/**
 * Celebration only at milestones/records, contained and skippable —
 * never per-question confetti. A milestone is a perfect session of
 * real size, a strong score on a long session (simulado), or a
 * streak record week/month boundary.
 */
export function isMilestoneSession(options: {
  correct: number;
  total: number;
  streak: number | null;
}): boolean {
  const { correct, total, streak } = options;
  if (streak !== null && streak > 0 && (streak % 30 === 0 || streak === 7)) return true;
  if (total >= 5 && correct === total) return true;
  if (total >= 20 && correct / total >= 0.9) return true;
  return false;
}

/* Delayed skeleton -------------------------------------------------- */

/**
 * Skeleton only after ~250ms (fast loads never flash a placeholder)
 * and always static — no shimmer on weak devices, and none anywhere
 * by default: a calm exact-geometry placeholder beats a moving one.
 */
export const SKELETON_DELAY_MS = 250;

export function skeletonShouldShow(elapsedMs: number): boolean {
  return Number.isFinite(elapsedMs) && elapsedMs >= SKELETON_DELAY_MS;
}

/* Optional feedback sound ------------------------------------------- */

export type FeedbackEarcon = "select" | "correct" | "wrong" | "milestone";

export interface EarconSpec {
  /** Short sine-ish tones (Hz) played in sequence. */
  tonesHz: readonly number[];
  toneMs: number;
  gain: number;
}

/**
 * Four earcons, designed quiet and short. Playback is NOT wired to
 * a native audio module in this pass: the app has no expo-audio /
 * expo-av dependency and adding one mid-Expo-Go-testing is exactly
 * the native-dep risk Gabriel's scope excluded. The setting (off by
 * default, persisted) + this logic ship now; a future pass with a
 * bundled audio module plays these specs and must respect the
 * device silent switch (see shouldPlayFeedbackSound).
 */
export const FEEDBACK_EARCONS: Record<FeedbackEarcon, EarconSpec> = {
  select: { tonesHz: [660], toneMs: 45, gain: 0.12 },
  correct: { tonesHz: [660, 880], toneMs: 90, gain: 0.18 },
  wrong: { tonesHz: [392, 330], toneMs: 110, gain: 0.12 },
  milestone: { tonesHz: [660, 880, 1100], toneMs: 120, gain: 0.2 },
};

export function shouldPlayFeedbackSound(options: {
  enabled: boolean;
  /** Device silent/vibrate mode; unknown counts as silent-safe. */
  silentMode: boolean | null;
}): boolean {
  return options.enabled && options.silentMode === false;
}
