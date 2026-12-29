/**
 * Primeira vitória B · "Vitória em uma tela" (pilot approved by
 * Gabriel, 2026-12-29) — pure presentation decisions for the
 * compact session. No Expo/SQLite/React imports: the session
 * component feeds plain values, this module decides which
 * Manhã/Noite segment a stored intention reads as, how dense
 * the victory screen may be on this window/font scale, and how
 * the question/week dots read.
 *
 * Motor untouched: the segments map onto the existing intention
 * presets — Manhã is the legacy "wake" preset (7h30, already
 * parsed for won profiles) and Noite is the "after-dinner"
 * if–then plan (19h30, persists cue + contingency as before).
 * The pilot's 19h was illustrative; the real preset time is what
 * the preview promises, so the label always shows the preset.
 * A stored midday plan (after-lunch / after-school-work) maps
 * to NO segment: its preview stays exact and tappable, and
 * picking a segment is what changes it — never a silent remap.
 */
import { INTENTION_PRESETS } from "../retention/slice5-logic";
import type { FirstWinIntentionId } from "./first-win-logic";

export type FirstWinSegmentId = "morning" | "night";

export interface FirstWinSegment {
  id: FirstWinSegmentId;
  intentionId: FirstWinIntentionId;
  hour: number;
  minute: number;
}

function segment(id: FirstWinSegmentId, intentionId: FirstWinIntentionId): FirstWinSegment {
  const preset = INTENTION_PRESETS.find((entry) => entry.id === intentionId);
  return { id, intentionId, hour: preset?.hour ?? 19, minute: preset?.minute ?? 30 };
}

/** The two pilot segments, in pilot order (Manhã, Noite). */
export const FIRST_WIN_SEGMENTS: readonly FirstWinSegment[] = [
  segment("morning", "wake"),
  segment("night", "after-dinner"),
];

export function intentionForSegment(id: FirstWinSegmentId): FirstWinIntentionId {
  return id === "morning" ? "wake" : "after-dinner";
}

/** Which segment a stored intention reads as; null = midday plan. */
export function segmentForIntention(
  intentionId: FirstWinIntentionId | null,
): FirstWinSegmentId | null {
  if (intentionId === "wake") return "morning";
  if (intentionId === "after-dinner") return "night";
  return null;
}

/* Victory density (the pilot's stated risk + defense) ------------- */

/**
 * "full": hero + week + tomorrow tile (with metadata) +
 * intention + full reminder preview + fixed bar, no scroll.
 * "compact": the tomorrow tile shrinks first (metadata line
 * goes), per the pilot defense. "tight": the reminder preview
 * also collapses to one line and the hero paddings shrink —
 * the fixed bar never leaves the screen at any density.
 * Effective height divides by the system font scale: a tall
 * phone at font 1.3 is a short phone for layout purposes.
 */
export type VictoryDensity = "full" | "compact" | "tight";

export function victoryDensity(input: { windowHeight: number; fontScale: number }): VictoryDensity {
  const scale = input.fontScale > 0 ? input.fontScale : 1;
  const effective = input.windowHeight / scale;
  if (effective >= 820) return "full";
  if (effective >= 680) return "compact";
  return "tight";
}

/* Dots -------------------------------------------------------------- */

export type QuestionDotState = "correct" | "missed" | "current" | "upcoming";

/**
 * The 3 warm-up dots ("1 de 3" + pontos, no duplicated bar).
 * Answered slots read correct/missed; the slot being attempted
 * (including its reserve variant) reads current until graded.
 */
export function questionDots(input: {
  answered: readonly boolean[];
  currentIndex: number;
  total?: number;
}): QuestionDotState[] {
  const total = input.total ?? 3;
  return Array.from({ length: total }, (_, index) => {
    if (index < input.answered.length) return input.answered[index] ? "correct" : "missed";
    return index === input.currentIndex ? "current" : "upcoming";
  });
}

/**
 * The 7 week dots fused into the victory hero: days up to and
 * including `dayOfSeven` read done (day 1 is endowed on the
 * choice day, guilt-free — a later day never un-fills a dot).
 */
export function weekDots(dayOfSeven: number): boolean[] {
  const day = Math.min(7, Math.max(1, Math.floor(dayOfSeven) || 1));
  return Array.from({ length: 7 }, (_, index) => index < day);
}
