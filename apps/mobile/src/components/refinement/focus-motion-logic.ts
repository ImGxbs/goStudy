/**
 * Pilot E3: Pomodoro / total-focus overlay motion (pure decisions).
 *
 * The overlay used to mount dry, the hold-to-exit button only
 * changed color while held (no visible progress toward the real
 * 1200ms threshold), and phase turns swapped in one frame. This
 * module resolves the approved proposal against the existing theme
 * tokens — no new tokens, no new dependency:
 *
 * - Entry: fade in the theme's sheet duration (goStudy/One UI and
 *   Liquid Glass 260ms, Material 300ms) with the content settling
 *   8dp; Minimalist is contained (180ms, standard curve, fade
 *   only). Entry is paint over the current mount: the Pomodoro
 *   still configures/starts in the same mount effect, so the
 *   first snapshot is never delayed by the fade.
 * - Hold-to-exit fill: linear 0 -> 1 over exactly
 *   FOCUS_EXIT_HOLD_MS (1200ms) in every theme and tier. The fill
 *   is information (how much deliberate hold remains), not
 *   decoration, so reduced motion and low-end keep it accurate;
 *   releasing early returns it in 160ms and nothing happens.
 * - Phase turn: label + clock + bar color fade through in ~300ms
 *   (Minimalist 200ms) on the theme voice curve. Only the new
 *   phase is in the accessibility tree (no duplicated text), and
 *   the turn is announced once via a polite live region on the
 *   existing phase label — never per 1s tick.
 *
 * Reduced motion and low-end stay separate: reduced collapses
 * entry/phase to a <=80ms fade with no slide (the fill stays);
 * low-end shortens entry/phase to 200ms, fade-only and simple
 * (the fill stays accurate). Emergency exit and Android back are
 * never animated or delayed in any tier — exiting is a cut.
 */
import { FOCUS_EXIT_HOLD_MS, type FocusPhase } from "../../refinement/refinement2c-logic";

export type FocusVoice = "gostudy" | "oneui" | "liquid-glass" | "material" | "minimalist";

/** Theme curve token names this surface may voice. */
export type FocusCurveName = "sheet" | "standard" | "emphasized" | "decelerate";

/** Content settle distance on entry (0 = fade only). */
export const FOCUS_ENTRY_SLIDE_DP = 8;
/** Fill return after an early release; part of the fill feedback. */
export const FOCUS_HOLD_RELEASE_MS = 160;
/** Phase fade-through window (Minimalist voices it shorter). */
export const FOCUS_PHASE_MS = 300;
export const FOCUS_PHASE_MINIMALIST_MS = 200;
/** Minimalist entry: contained, standard curve, fade only. */
export const FOCUS_ENTRY_MINIMALIST_MS = 180;
/** Weak-device cap for entry/phase (shorter, never a dry cut). */
export const FOCUS_LOW_END_MS = 200;
/** Reduced-motion ceiling for decorative motion (fill exempt). */
export const FOCUS_REDUCED_MAX_MS = 80;
/**
 * A phase change first seen after a snapshot gap longer than this
 * (app returning from background, tick suspended) is born settled:
 * crossfading a turn that happened while nobody watched would
 * replay stale motion. The 1s tick makes a foreground turn land
 * within ~1s of the previous snapshot.
 */
export const FOCUS_PHASE_SETTLE_GAP_MS = 2500;

/** Voice from the theme id family, same reading as the chip logic. */
export function focusVoiceFor(themeId: string): FocusVoice {
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "oneui";
  return "gostudy";
}

export interface FocusMotion {
  voice: FocusVoice;
  /** Overlay entry fade (theme sheet duration, tier-resolved). */
  entryMs: number;
  entryCurve: FocusCurveName;
  /** Entry settle distance; 0 under reduced/low-end/Minimalist. */
  entrySlideDp: number;
  /** Phase fade-through window. */
  phaseMs: number;
  phaseCurve: FocusCurveName;
  /**
   * Hold fill duration: always exactly the deliberate-exit
   * threshold, every theme, reduced and low-end included.
   */
  holdFillMs: number;
  /** Fill return after releasing before the threshold. */
  holdReleaseMs: number;
  reduced: boolean;
  lowEnd: boolean;
}

/**
 * Resolve E3 motion from the theme's existing sheet token.
 * `sheetEnterMs`/`sheetLowEndMs`/`sheetReducedMs` are
 * `theme.motion.sheet` values; curve names index `theme.motion.curve`
 * (sheet already voices One UI / Apple / Material-decelerate).
 */
export function resolveFocusMotion(
  theme: { id: string; sheetEnterMs: number; sheetLowEndMs: number; sheetReducedMs: number },
  options: { reducedMotion: boolean; lowEnd: boolean },
): FocusMotion {
  const voice = focusVoiceFor(theme.id);
  const minimalist = voice === "minimalist";
  const baseEntryMs = minimalist ? FOCUS_ENTRY_MINIMALIST_MS : theme.sheetEnterMs;
  const basePhaseMs = minimalist ? FOCUS_PHASE_MINIMALIST_MS : FOCUS_PHASE_MS;

  let entryMs = baseEntryMs;
  let phaseMs = basePhaseMs;
  if (options.lowEnd) {
    entryMs = Math.min(entryMs, theme.sheetLowEndMs, FOCUS_LOW_END_MS);
    phaseMs = Math.min(phaseMs, FOCUS_LOW_END_MS);
  }
  if (options.reducedMotion) {
    // Reduced wins over low-end: short fade, no slide. The hold
    // fill below is exempt — it is information, not decoration.
    entryMs = Math.min(entryMs, theme.sheetReducedMs, FOCUS_REDUCED_MAX_MS);
    phaseMs = Math.min(phaseMs, FOCUS_REDUCED_MAX_MS);
  }

  return {
    voice,
    entryMs,
    entryCurve: options.reducedMotion ? "decelerate" : minimalist ? "standard" : "sheet",
    entrySlideDp: minimalist || options.reducedMotion || options.lowEnd ? 0 : FOCUS_ENTRY_SLIDE_DP,
    phaseMs,
    phaseCurve: minimalist ? "standard" : voice === "material" ? "emphasized" : "sheet",
    holdFillMs: FOCUS_EXIT_HOLD_MS,
    holdReleaseMs: FOCUS_HOLD_RELEASE_MS,
    reduced: options.reducedMotion,
    lowEnd: options.lowEnd,
  };
}

/** 0..1 hold progress for a held duration (the fill's truth). */
export function holdProgress(heldMs: number): number {
  if (!Number.isFinite(heldMs) || heldMs <= 0) return 0;
  return Math.min(1, heldMs / FOCUS_EXIT_HOLD_MS);
}

export interface PhaseTransition {
  /** "crossfade" a foreground turn; "settled" renders as-is. */
  visual: "crossfade" | "settled";
  /** Announce the turn once (polite live region), never per tick. */
  announce: boolean;
}

/**
 * Decide a snapshot's phase against the previous snapshot.
 * First snapshot and same-phase ticks settle silently; a
 * foreground turn crossfades and announces once; a turn first
 * seen after a long gap (background return) is born settled
 * visually but still announces once, so TalkBack users are not
 * left believing the old phase.
 */
export function phaseTransition(input: {
  previousPhase: FocusPhase | null;
  nextPhase: FocusPhase;
  msSincePreviousSnapshot: number | null;
}): PhaseTransition {
  if (input.previousPhase === null || input.previousPhase === input.nextPhase) {
    return { visual: "settled", announce: false };
  }
  const gap = input.msSincePreviousSnapshot;
  const foreground = gap !== null && Number.isFinite(gap) && gap <= FOCUS_PHASE_SETTLE_GAP_MS;
  return { visual: foreground ? "crossfade" : "settled", announce: true };
}

/**
 * Exit paths are never animated: emergency exit, Android back and
 * a completed hold all cut immediately, in every tier. Entry and
 * phase motion must never delay leaving focus mode.
 */
export function shouldAnimateFocusExit(): false {
  return false;
}
