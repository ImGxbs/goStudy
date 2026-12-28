/**
 * Proportional celebrations (Pilot C B, front 1): the gesture size
 * follows the size of the moment, reusing only motion intents that
 * already exist — no new token, no confetti, nothing modal.
 *
 * Scale (durations are the nominal token values already approved):
 * - correction (N0): shake 200ms on the option alone (existing).
 * - correct (N1): feedback 300ms, one gesture, repeatable (existing).
 * - welcome: entrance 240ms + sprout seal selection 180ms, once per
 *   return (existing ack), copy unchanged — no guilt, no day count.
 * - day-close (N2): 450ms once per day (daily goal, daily questions
 *   closed, "Seu dia"); repeating the same close is N1/static.
 * - achievement-common: feedback 300ms + medal at +60ms.
 * - exam-complete: celebration 520ms, result screen only, celebrates
 *   finishing the whole booklet — never the grade.
 * - achievement-major ("marco maior", never "rare": offline, there
 *   is no population data to call anything rare): celebration 520ms
 *   + medal at +60ms. This is the reserved ceiling.
 *
 * Reduced motion: fade <= 80ms + static seal/text (meaning never by
 * motion or color alone). Low-end is NOT reduced: the gesture stays,
 * shortened/simplified — half the deviation, capped at 200-240ms,
 * no GlowSweep. Themes speak through tokens; components never branch
 * by theme id.
 *
 * One gesture per moment: when several closes coincide on one
 * surface, the highest level wins and the rest stay static
 * text/seal (see resultCelebration / achievementGesture).
 */

export type CelebrationLevel =
  | "correction"
  | "correct"
  | "welcome"
  | "day-close"
  | "achievement-common"
  | "exam-complete"
  | "achievement-major";

/** FeedbackPulse signal each level plays (existing intents only). */
export type CelebrationSignal = "wrong" | "correct" | "pop" | "day-close" | "celebration";

export interface CelebrationSpec {
  level: CelebrationLevel;
  signal: CelebrationSignal;
  /** Nominal duration of the gesture on a capable device. */
  durationMs: number;
  /** Scale deviation at the squash (fraction); theme token may calm it. */
  maxScaleDeviation: number;
  /** Low-end cap: shortened, never erased. */
  lowEndDurationMs: number;
  /** Medal/seal stagger behind the main gesture. */
  sealDelayMs: number;
}

export const CELEBRATION_SCALE: Record<CelebrationLevel, CelebrationSpec> = {
  correction: {
    level: "correction",
    signal: "wrong",
    durationMs: 200,
    maxScaleDeviation: 0,
    lowEndDurationMs: 200,
    sealDelayMs: 0,
  },
  correct: {
    level: "correct",
    signal: "correct",
    durationMs: 300,
    maxScaleDeviation: 0.03,
    lowEndDurationMs: 200,
    sealDelayMs: 0,
  },
  welcome: {
    level: "welcome",
    // The seal pop; the card itself rides the entrance intent (240ms).
    signal: "pop",
    durationMs: 240,
    maxScaleDeviation: 0.02,
    lowEndDurationMs: 200,
    sealDelayMs: 120,
  },
  "day-close": {
    level: "day-close",
    signal: "day-close",
    durationMs: 450,
    maxScaleDeviation: 0.03,
    lowEndDurationMs: 240,
    sealDelayMs: 0,
  },
  "achievement-common": {
    level: "achievement-common",
    signal: "correct",
    durationMs: 300,
    maxScaleDeviation: 0.03,
    lowEndDurationMs: 200,
    sealDelayMs: 60,
  },
  "exam-complete": {
    level: "exam-complete",
    signal: "celebration",
    durationMs: 520,
    maxScaleDeviation: 0.08,
    lowEndDurationMs: 240,
    sealDelayMs: 0,
  },
  "achievement-major": {
    level: "achievement-major",
    signal: "celebration",
    durationMs: 520,
    maxScaleDeviation: 0.08,
    lowEndDurationMs: 240,
    sealDelayMs: 60,
  },
};

/** Welcome seal (selection intent) nominal duration. */
export const WELCOME_SEAL_MS = 180;

/** Reduced-motion fade ceiling for every level. */
export const CELEBRATION_REDUCED_MS = 80;

export interface ResolvedCelebration {
  level: CelebrationLevel;
  signal: CelebrationSignal;
  durationMs: number;
  maxScaleDeviation: number;
  sealDelayMs: number;
  /** Reduced motion: static seal + text carry the meaning. */
  staticSeal: boolean;
}

/**
 * Resolve a level against device constraints. The theme token still
 * owns the actual deviation/spring at render time (Minimalist calms
 * feedback/celebration); this decides duration/deviation ceilings so
 * reduced and low-end rules are unit-tested in one place.
 */
export function resolveCelebration(
  level: CelebrationLevel,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedCelebration {
  const spec = CELEBRATION_SCALE[level];
  if (options.reducedMotion) {
    return {
      level,
      signal: spec.signal,
      durationMs: Math.min(spec.durationMs, CELEBRATION_REDUCED_MS),
      maxScaleDeviation: 0,
      sealDelayMs: 0,
      staticSeal: true,
    };
  }
  if (options.lowEnd) {
    return {
      level,
      signal: spec.signal,
      durationMs: Math.min(spec.durationMs, spec.lowEndDurationMs),
      maxScaleDeviation: spec.maxScaleDeviation / 2,
      sealDelayMs: spec.sealDelayMs,
      staticSeal: false,
    };
  }
  return {
    level,
    signal: spec.signal,
    durationMs: spec.durationMs,
    maxScaleDeviation: spec.maxScaleDeviation,
    sealDelayMs: spec.sealDelayMs,
    staticSeal: false,
  };
}

/* Achievements: common vs marco maior ------------------------------- */

/**
 * Criterion is typical effort/time of the existing target, not
 * population rarity (offline: no telemetry, "rare" would be fiction).
 * Unknown ids default to common — the safe, smaller gesture.
 */
export const ACHIEVEMENT_COMMON_IDS: ReadonlySet<string> = new Set([
  "first-question",
  "questions-100",
  "correct-50",
  "first-exam",
  "streak-3",
  "streak-7",
  "lessons-10",
  "module-completed",
  "level-5",
]);

export const ACHIEVEMENT_MAJOR_IDS: ReadonlySet<string> = new Set([
  "questions-500",
  "questions-1000",
  "correct-250",
  "accuracy-80",
  "exams-5",
  "exam-80",
  "streak-30",
  "lessons-50",
  "reviews-100",
  "daily-7",
  "study-10h",
  "level-10",
]);

export type AchievementCelebrationLevel = "common" | "major";

export function achievementCelebrationLevel(id: string): AchievementCelebrationLevel {
  return ACHIEVEMENT_MAJOR_IDS.has(id) ? "major" : "common";
}

export interface AchievementGesture {
  level: AchievementCelebrationLevel;
  /** Card signal: common = feedback 300ms, major = celebration 520ms. */
  signal: "correct" | "celebration";
  durationMs: number;
  /** Medal pop stagger behind the card gesture. */
  medalDelayMs: number;
}

/**
 * Several unlocks at once = one gesture at the highest level; the
 * names all stay as text. Empty = no gesture.
 */
export function achievementGesture(ids: readonly string[]): AchievementGesture | null {
  if (ids.length === 0) return null;
  const major = ids.some((id) => achievementCelebrationLevel(id) === "major");
  const spec = CELEBRATION_SCALE[major ? "achievement-major" : "achievement-common"];
  return {
    level: major ? "major" : "common",
    signal: major ? "celebration" : "correct",
    durationMs: spec.durationMs,
    medalDelayMs: spec.sealDelayMs,
  };
}

/* Result screen: one gesture per moment ------------------------------ */

export type ResultCelebrationReason = "exam-complete" | "milestone" | "daily-close";

export interface ResultCelebration {
  /** Banner signal: celebration 520ms or day-close 450ms. */
  signal: "celebration" | "day-close";
  durationMs: number;
  reason: ResultCelebrationReason;
}

/**
 * The result screen's single gesture, highest level wins:
 * - A complete past exam (or a just-finished ENEM mock, passed as
 *   "complete") celebrates completion at 520ms; a high grade only
 *   changes the banner text (milestone wording rides along), it
 *   never doubles the gesture.
 * - A partial past exam never gets the complete gesture — and no
 *   milestone ceiling either on that surface; the honest partial
 *   text stays static.
 * - Otherwise a milestone session keeps its celebration banner.
 * - Otherwise closing the daily questions for the first time today
 *   is the day-close (450ms); a repeat close the same day is static
 *   (the answers already got their N1 during the session).
 * Callers only invoke this after the result is recorded; nothing
 * here ever fires before an attempt.
 */
export function resultCelebration(input: {
  pastExam: "complete" | "partial" | null;
  milestone: boolean;
  dailyFirstClose: boolean;
}): ResultCelebration | null {
  if (input.pastExam === "partial") return null;
  if (input.pastExam === "complete") {
    return {
      signal: "celebration",
      durationMs: CELEBRATION_SCALE["exam-complete"].durationMs,
      reason: "exam-complete",
    };
  }
  if (input.milestone) {
    return {
      signal: "celebration",
      durationMs: CELEBRATION_SCALE["exam-complete"].durationMs,
      reason: "milestone",
    };
  }
  if (input.dailyFirstClose) {
    return {
      signal: "day-close",
      durationMs: CELEBRATION_SCALE["day-close"].durationMs,
      reason: "daily-close",
    };
  }
  return null;
}

/**
 * First-win victory level: day-close (450ms, once). It is literally
 * closing the first day of the 7-day arc — above a common
 * achievement's feedback+medal, below the celebration ceiling
 * reserved for a whole booklet / marco maior.
 */
export const FIRST_WIN_CELEBRATION_LEVEL: CelebrationLevel = "day-close";

/**
 * In-memory once-claim for surfaces that can mount twice in one
 * session (Home strip + Progresso card racing the same daily-goal
 * marker, first-win victory revisited): first claim wins, later
 * mounts render static text/seal. Persistence (1x/day, 1x/return,
 * never re-celebrate achievements) stays with the existing stores.
 */
export function claimCelebrationOnce(registry: Set<string>, key: string): boolean {
  if (registry.has(key)) return false;
  registry.add(key);
  return true;
}
