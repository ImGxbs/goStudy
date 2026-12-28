/**
 * Sessão viva (UI direction B, Gabriel authorized A+B 2026-12-23):
 * pure decisions for answer/session choreography, the universal
 * press token, island morphing, progress layers, result skill
 * delta, milestone celebration, delayed skeleton and the optional
 * feedback-sound earcons. Kept free of React Native imports so it
 * is unit-testable like the other *-logic modules.
 *
 * Design rule (proposal B): correct celebrates MORE than error
 * punishes. Every number below keeps that asymmetry: the correct
 * bounce/glow is larger and longer than the damped error shake,
 * error color is soft amber (warning tokens, never harsh red) and
 * the error haptic is "warning", never the harsh error buzz.
 */
import {
  deriveLadderMasteryLevel,
  type LadderMasteryFacts,
} from "../learning-loops/worked-example-logic";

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
 * Pilot A choreography — every constant here is read by the
 * components (dead/divergent mirrors of token values were removed:
 * the correct pop/check/glow durations live in the feedback token,
 * 300ms, one gesture; the celebration token is rare-only).
 *
 * Correct: option pop + stroke-drawn check + glow sweep share the
 * feedback token (300ms); the banner only fades in after a short
 * delay so four motions never stack. Error: damped shake on the
 * OPTION only (5 x 40ms, decaying offsets), soft amber static
 * banner with seal, the correct alternative pulses exactly once
 * (240ms, decelerate both halves), warning haptic.
 */
export const ANSWER_CHOREOGRAPHY = {
  errorShakeOffsets: [4, -4, 2, -1, 0] as readonly number[],
  errorShakeStepMs: 40,
  revealPulseTo: 1.03,
  revealPulseMs: 240,
  /** Correct banner: fade only, delayed behind the option gesture. */
  bannerFadeMs: 150,
  bannerDelayMs: 60,
  /** Achievement medal pops just after the card celebration starts. */
  achievementMedalDelayMs: 60,
} as const;

export function errorShakeMs(): number {
  return ANSWER_CHOREOGRAPHY.errorShakeOffsets.length * ANSWER_CHOREOGRAPHY.errorShakeStepMs;
}

/* Between questions ------------------------------------------------ */

/**
 * Answered card leaves with a slight rotation, the next enters
 * with a stagger of at most 4 items (stem, options, feedback,
 * action). The progress bar and the morphing action pill persist
 * outside the swap, so the next tap never waits for animation.
 */
export const QUESTION_SWAP = {
  exitRotateDeg: -1.4,
  enterRotateDeg: 1.2,
  enterTranslateY: 10,
  maxStaggerItems: 4,
  staggerMs: 40,
} as const;

export function questionStaggerIndex(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.floor(index)), QUESTION_SWAP.maxStaggerItems - 1);
}

export function questionStaggerDelayMs(index: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : questionStaggerIndex(index) * QUESTION_SWAP.staggerMs;
}

/* Island morphing -------------------------------------------------- */

/** Content fade-through shift when the island selection changes. */
export const ISLAND_FADE_THROUGH_PX = 8;

/**
 * Jelly stretch for the sliding indicator: widest mid-flight
 * between two tabs, settled (1) on a tab. `position` is the
 * animated indicator value in tab units (fractional while moving).
 */
export function islandJellyScaleX(position: number, reducedMotion: boolean): number {
  if (reducedMotion || !Number.isFinite(position)) return 1;
  const fraction = Math.abs(position - Math.round(position));
  // fraction 0 on a tab, 0.5 mid-flight.
  return 1 + 0.36 * fraction;
}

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
