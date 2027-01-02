/**
 * Pilot P6 hero celebration (Gabriel approved 2027-01-01): the
 * rare, significant completion — finishing a simulado / past-exam
 * booklet — gets one hero moment before the result. Never per
 * question, never per correct answer. The ambient responds for
 * ~1.2s and calms, the hero card settles, the ring draws, the
 * check draws, the answered count settles 0 -> answered, light
 * motes stay contained inside the core, stats cascade in, and
 * the next step is explicit: "Ver resultado" (primary) /
 * "Revisar depois" (secondary). Score, correct answers and
 * explanations NEVER appear before the deliberate "Ver
 * resultado" tap — the hero shows only the fact of completion
 * (answered, blank, time when honestly known).
 *
 * Interruptible: a "Pular ›" pill during the core and any tap
 * settle straight to the final state, no punishment. Reduced
 * motion is a pure crossfade to the final static state (ring
 * complete, count final, stats/actions present, ambient quiet).
 * Low-end degrades (fewer motes, throttled count text, no
 * ambient pulse — the ambient layer itself is off there), it
 * never erases the moment.
 *
 * Theme voices share one timing; only the material speaks:
 * Liquid Glass ambient + gold, One UI navy/blue ring with
 * minimal particles, Material tonal thick ring. Pure decisions
 * only (no React Native imports), unit-tested like the other
 * *-logic modules; Animated only at render, no new dependency,
 * so the whole moment is OTA-preservable.
 */

/** Core of the celebration: ambient responds, then calms. */
export const P6_CORE_MS = 1200;
/** Whole timeline: core + stats cascade + actions settle. */
export const P6_TOTAL_MS = 1600;
/** Reduced-motion crossfade ceiling (house rule). */
export const P6_REDUCED_MS = 80;
/** Low-end core: shortened, never erased. */
export const P6_LOW_END_TOTAL_MS = 1100;

/**
 * Timeline windows as fractions of P6_TOTAL_MS. The ambient
 * pulse lives inside the core (0 -> P6_CORE_MS); stats and
 * actions cascade after it, already calm.
 */
export const P6_WINDOWS = {
  /** Hero card morph/settle (scale + rise + fade). */
  card: [0, 0.34],
  /** Ring draws. */
  ring: [0.06, 0.62],
  /** Answered count settles. */
  count: [0.09, 0.66],
  /** Check draws inside the ring. */
  check: [0.4, 0.62],
  /** Contained light motes rise and fade. */
  motes: [0.12, 0.75],
  /** First stat starts; each next staggers behind. */
  statsStart: 0.66,
  statsStagger: 0.055,
  statsDuration: 0.19,
  /** Actions settle last. */
  actions: [0.8, 1],
} as const;

/** Fraction of the timeline where the core (and skip pill) ends. */
export const P6_CORE_FRACTION = P6_CORE_MS / P6_TOTAL_MS;

export type CelebrationP6Voice = "liquid-glass" | "one-ui" | "material" | "default";

/** Theme family voice, same id-prefix rule as the other motion logic. */
export function celebrationP6Voice(themeId: string): CelebrationP6Voice {
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("one-ui")) return "one-ui";
  if (themeId.startsWith("material")) return "material";
  return "default";
}

export interface CelebrationP6Spec {
  voice: CelebrationP6Voice;
  /** Ring stroke width (dp): Material speaks thick/tonal. */
  ringStrokeDp: number;
  /** Contained motes at full strength (One UI: almost none). */
  moteCount: number;
  /** Ambient warm pulse (Liquid Glass identity only). */
  ambientPulse: boolean;
  /** Ring arc colors resolve from these token roles at render. */
  ringArc: "teal-gold" | "blue" | "tonal" | "primary";
}

const P6_VOICES: Record<CelebrationP6Voice, CelebrationP6Spec> = {
  "liquid-glass": {
    voice: "liquid-glass",
    ringStrokeDp: 10,
    moteCount: 10,
    ambientPulse: true,
    ringArc: "teal-gold",
  },
  "one-ui": {
    voice: "one-ui",
    ringStrokeDp: 8,
    moteCount: 3,
    ambientPulse: false,
    ringArc: "blue",
  },
  material: {
    voice: "material",
    ringStrokeDp: 16,
    moteCount: 6,
    ambientPulse: false,
    ringArc: "tonal",
  },
  default: {
    voice: "default",
    ringStrokeDp: 10,
    moteCount: 6,
    ambientPulse: false,
    ringArc: "primary",
  },
};

export interface ResolvedCelebrationP6 extends CelebrationP6Spec {
  /** False = born settled (reduced motion): crossfade only. */
  animate: boolean;
  /** Timeline duration; P6_REDUCED_MS when reduced. */
  totalMs: number;
  /** Motes actually rendered (0 reduced, capped low-end). */
  motes: number;
  /** Count text update throttle (weak phones ~20/s). */
  countUpdateMs: number;
}

/** Low-end mote cap: degrade, never erase. */
export const P6_LOW_END_MOTE_CAP = 3;

export function resolveCelebrationP6(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedCelebrationP6 {
  const spec = P6_VOICES[celebrationP6Voice(themeId)];
  if (options.reducedMotion) {
    // Pure crossfade to the final static state: ring complete,
    // count final, no motes, ambient quiet. Reduced wins over
    // low-end — it is the accessibility need.
    return {
      ...spec,
      animate: false,
      totalMs: P6_REDUCED_MS,
      motes: 0,
      ambientPulse: false,
      countUpdateMs: 0,
    };
  }
  if (options.lowEnd) {
    return {
      ...spec,
      animate: true,
      totalMs: P6_LOW_END_TOTAL_MS,
      motes: Math.min(spec.moteCount, P6_LOW_END_MOTE_CAP),
      // The ambient layer is off on low-end; no pulse cost.
      ambientPulse: false,
      countUpdateMs: 50,
    };
  }
  return {
    ...spec,
    animate: true,
    totalMs: P6_TOTAL_MS,
    motes: spec.moteCount,
    countUpdateMs: 16,
  };
}

/**
 * Minimum size for a generic simulado/exam to earn the hero:
 * the smallest simulado formats in the app are 20 questions
 * (vestibulinho format, mixed preset). Below that — quick /
 * reinforce presets (10), a custom 1-question exam, a partial
 * pool draw — the completion is everyday work with its
 * proportional gesture, never the rare hero (QA 2027-01-01:
 * a 1-question custom exam must not celebrate per question).
 */
export const P6_MIN_QUESTIONS = 20;

/**
 * Who earns the hero: finishing a simulado or a complete
 * past-exam booklet. A partial booklet never gets the complete
 * gesture (same rule as resultCelebration — the honest partial
 * text stays), and daily/fixation/review/challenge sessions
 * keep their proportional gestures, never this one. A complete
 * booklet earns it at any size (a real prova completa is the
 * significant completion); a generic simulado/exam must reach
 * P6_MIN_QUESTIONS.
 */
export function celebrationP6Eligible(input: {
  mode: string;
  pastExamComplete: boolean | null;
  total: number;
}): boolean {
  if (input.mode !== "simulado") return false;
  if (input.pastExamComplete === false) return false;
  if (input.pastExamComplete === true) return true;
  return Number.isFinite(input.total) && input.total >= P6_MIN_QUESTIONS;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

/** Progress inside a [start, end] timeline window, clamped. */
export function p6WindowProgress(progress: number, window: readonly [number, number]): number {
  const [start, end] = window;
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((clamp01(progress) - start) / (end - start));
}

/**
 * Ring fill fraction: answered/total, drawn through the ring
 * window. The ring celebrates completion, so it fills to the
 * answered share — blanks stay honestly unfilled. Total 0 or
 * non-finite fills nothing; answered clamps into [0, total].
 */
export function p6RingFraction(progress: number, answered: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const safeAnswered = Number.isFinite(answered) ? Math.min(total, Math.max(0, answered)) : 0;
  return p6WindowProgress(progress, P6_WINDOWS.ring) * (safeAnswered / total);
}

/**
 * Half-ring rotations (degrees) for the border-arc ring: the
 * right arc sweeps top -> right -> bottom over the first half,
 * the left arc bottom -> left -> top over the second. Each arc
 * is a half-circle border inside a clipping half; rotating from
 * -180 (arc clipped away) to 0 (arc fully in its half) draws
 * it clockwise. No SVG dependency needed.
 */
export function p6RingRotations(fraction: number): { rightDeg: number; leftDeg: number } {
  const clamped = clamp01(fraction);
  const right = Math.min(clamped, 0.5) * 2;
  const left = Math.max(0, clamped - 0.5) * 2;
  return { rightDeg: -180 + right * 180, leftDeg: -180 + left * 180 };
}

/** Check draw: short segment first, then the long one. */
export function p6CheckSegments(progress: number): { short: number; long: number } {
  const draw = p6WindowProgress(progress, P6_WINDOWS.check);
  return {
    short: clamp01(draw / 0.4),
    long: clamp01((draw - 0.35) / 0.65),
  };
}

/** Stat cascade window for the index-th stat. */
export function p6StatWindow(index: number): readonly [number, number] {
  const start = P6_WINDOWS.statsStart + Math.max(0, index) * P6_WINDOWS.statsStagger;
  return [start, Math.min(1, start + P6_WINDOWS.statsDuration)];
}

/**
 * Deterministic mote field: fixed pseudo-random placement from
 * the index (no Math.random — same field every mount, testable,
 * no layout churn). Positions are fractions of the hero card;
 * motes rise `riseDp` and fade inside the motes window, each
 * offset by its own phase so they never move as one blob.
 */
export interface P6Mote {
  /** Horizontal position, fraction of card width (0.08..0.92). */
  x: number;
  /** Vertical start, fraction of card height (0.55..0.9). */
  y: number;
  sizeDp: number;
  riseDp: number;
  /** Phase offset inside the motes window (0..0.45). */
  phase: number;
}

export function p6Motes(count: number): P6Mote[] {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return Array.from({ length: safe }, (_, index) => {
    // Knuth multiplicative hash fractions: stable, well spread.
    const hash = (seed: number) => ((index + 1) * seed) % 1;
    return {
      x: 0.08 + hash(0.6180339887) * 0.84,
      y: 0.55 + hash(0.7548776662) * 0.35,
      sizeDp: 4 + hash(0.5698402909) * 5,
      riseDp: 34 + hash(0.4386913375) * 40,
      phase: hash(0.3375102381) * 0.45,
    };
  });
}

/** One mote's opacity/rise at a timeline progress. */
export function p6MoteState(
  progress: number,
  mote: P6Mote,
): { opacity: number; riseFraction: number } {
  const window = p6WindowProgress(progress, P6_WINDOWS.motes);
  const local = clamp01((window - mote.phase) / (1 - mote.phase));
  // Fade in fast, out slow; gone by the end of the core.
  const opacity = local <= 0 || local >= 1 ? 0 : Math.min(local / 0.25, (1 - local) / 0.55, 1);
  return { opacity: clamp01(opacity), riseFraction: local };
}
