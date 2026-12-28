/**
 * Notice / inline feedback decisions (Pilot D3): only what the
 * student's action caused animates, vibrates and announces.
 * A notice that is born with the screen (hint, empty state,
 * coverage note, review entry) renders settled, silent and
 * explorable; a notice that surfaces because of a tap or an
 * async result enters in the theme's own voice, with one polite
 * announcement and no focus theft. Pure decisions only — the
 * component renders what this returns, like content-arrival.
 *
 * Layout rule: reserve when there is a wait or a message/error
 * pair (NoticeSlot, result swaps in place, nothing below moves),
 * otherwise open smoothly (height 0 -> measured + opacity, the
 * content below slides instead of jumping). Never a floating
 * overlay (that would be a new toast), never auto-dismiss:
 * error stays until corrected, success until the next action.
 * Exit, when the state clears inside a slot, is one 120ms
 * accelerate fade; leaving is always faster than entering.
 *
 * Degradations are separate and proportional: reduced motion is
 * one 80ms fade (system ceiling), no rise, no delay, height
 * swaps dry; low-end is a 120ms fade, no rise, no animated
 * height (per-frame reflow is the cost a weak phone cannot pay)
 * but the haptic stays — it is cheap and carries meaning.
 * Reduced wins over low-end. Durations/curves/springs read the
 * existing theme tokens only; no new token, no new dependency.
 */
import type { CubicBezier, MotionTokens, SpringTokens } from "@study-platform/theme";

export type NoticeTone = "primary" | "success" | "warning" | "error";
export type NoticeOrigin = "static" | "action";
export type NoticeEmphasis = "banner" | "caption";

/** Reduced-motion ceiling, shared with effectiveDurationMs. */
export const NOTICE_REDUCED_MS = 80;
/** Low-end single fade: shorter and simpler, never a dry cut. */
export const NOTICE_LOW_END_MS = 120;
/** Exit / crossfade between tones in the same point. */
export const NOTICE_EXIT_MS = 120;
/** Skeleton bars only after this wait (house SKELETON_DELAY_MS). */
export const NOTICE_SKELETON_DELAY_MS = 250;
/** Pilot A correct banner: fade behind the option gesture. */
export const NOTICE_ANSWER_FADE_MS = 150;
export const NOTICE_ANSWER_DELAY_MS = 60;

/**
 * Default origin so the 153 existing uses keep working: a
 * primary caption is born static (hint line), a banner is born
 * action (preserves the Pilot A success/error behaviour).
 * Call sites override where the default guesses wrong: static
 * success/error/warning empty states and review entries, action
 * primary captions that validate or reveal.
 */
export function resolveNoticeOrigin(options: {
  tone: NoticeTone;
  emphasis?: NoticeEmphasis | undefined;
  origin?: NoticeOrigin | undefined;
}): NoticeOrigin {
  if (options.origin) return options.origin;
  const caption =
    (options.emphasis ?? (options.tone === "primary" ? "caption" : "banner")) === "caption";
  return caption ? "static" : "action";
}

export interface ResolvedNoticeMotion {
  origin: NoticeOrigin;
  /** False renders settled: static origin. */
  animate: boolean;
  delayMs: number;
  /** Timing duration; null when the theme fades by spring. */
  durationMs: number | null;
  curve: CubicBezier;
  /** Material effects spring (opacity); null for timing themes. */
  spring: SpringTokens | null;
  /** Material spatial spring (rise); null otherwise. */
  riseSpring: SpringTokens | null;
  /** Rise distance for success; 0 for other tones/degradations. */
  riseDp: number;
  /** Opacity the entrance starts from (error settles from 0.55). */
  fromOpacity: number;
  /** Animated height opening (JS driver + reflow): capable only. */
  animateHeight: boolean;
  /** One haptic per surfacing; warning/primary/static stay silent. */
  haptic: "success" | "warning" | null;
  /** One polite announcement per surfacing; static never announces. */
  liveRegion: "polite" | "none";
  /** Amber seal on error / wrong-answer banners (never a shake). */
  seal: boolean;
  exitMs: number;
  exitCurve: CubicBezier;
}

type NoticeFamily = "gostudy" | "one-ui" | "liquid-glass" | "material" | "minimalist";

function noticeFamily(themeId: string): NoticeFamily {
  if (themeId.startsWith("one-ui")) return "one-ui";
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  return "gostudy";
}

/**
 * Resolve one surfacing. `followsGesture` is the Pilot A answer
 * banner (feedbackSignal correct/wrong): success keeps its
 * 150ms fade delayed 60ms behind the option gesture, wrong
 * keeps the static amber seal — in every theme, because that
 * choreography is already approved on device. A plain action
 * success (saved, imported) has no gesture to follow: delay 0.
 * `inSlot` skips the height opening (the slot already reserved
 * the geometry; the result swaps in place).
 */
export function resolveNoticeMotion(
  motion: MotionTokens,
  themeId: string,
  options: {
    tone: NoticeTone;
    origin: NoticeOrigin;
    reducedMotion: boolean;
    lowEnd?: boolean;
    followsGesture?: "correct" | "wrong" | null;
    inSlot?: boolean;
  },
): ResolvedNoticeMotion {
  const family = noticeFamily(themeId);
  const curve =
    family === "one-ui"
      ? motion.curve.oneUi
      : family === "liquid-glass"
        ? motion.curve.sheet
        : family === "minimalist"
          ? motion.curve.standard
          : motion.curve.decelerate;
  const seal = options.tone === "error" || options.followsGesture === "wrong";
  const base = {
    origin: options.origin,
    curve,
    spring: null,
    riseSpring: null,
    riseDp: 0,
    fromOpacity: 0,
    animateHeight: false,
    seal,
    exitMs: NOTICE_EXIT_MS,
    exitCurve: motion.curve.accelerate,
  } satisfies Partial<ResolvedNoticeMotion>;

  if (options.origin === "static") {
    return {
      ...base,
      animate: false,
      delayMs: 0,
      durationMs: 0,
      fromOpacity: 1,
      haptic: null,
      liveRegion: "none",
    };
  }

  const haptic =
    options.tone === "success"
      ? ("success" as const)
      : options.tone === "error" || options.followsGesture === "wrong"
        ? ("warning" as const)
        : null;
  const fromOpacity = options.tone === "error" || options.followsGesture === "wrong" ? 0.55 : 0;

  // Reduced > low-end: one fade, no rise, no delay, dry height.
  if (options.reducedMotion) {
    return {
      ...base,
      animate: true,
      delayMs: 0,
      durationMs: NOTICE_REDUCED_MS,
      fromOpacity,
      haptic,
      liveRegion: "polite",
    };
  }
  if (options.lowEnd) {
    return {
      ...base,
      animate: true,
      delayMs: 0,
      durationMs: NOTICE_LOW_END_MS,
      fromOpacity,
      haptic,
      liveRegion: "polite",
    };
  }

  const animateHeight = !options.inSlot;
  if (options.followsGesture) {
    // Pilot A, unchanged: 150ms fade; success delayed 60ms
    // behind the option pop/check, wrong settles with no delay.
    return {
      ...base,
      animate: true,
      delayMs: options.tone === "success" ? NOTICE_ANSWER_DELAY_MS : 0,
      durationMs: NOTICE_ANSWER_FADE_MS,
      curve: motion.curve.decelerate,
      fromOpacity,
      animateHeight,
      haptic,
      liveRegion: "polite",
    };
  }

  if (family === "material") {
    // Google's criterion: opacity is an effects scheme
    // (effectsDefault, critically damped, no overshoot), the
    // success rise is spatial (spatialDefault).
    return {
      ...base,
      animate: true,
      delayMs: 0,
      durationMs: null,
      spring: motion.scheme.effectsDefault,
      riseSpring: options.tone === "success" ? motion.scheme.spatialDefault : null,
      riseDp: options.tone === "success" ? 6 : 0,
      fromOpacity,
      animateHeight,
      haptic,
      liveRegion: "polite",
    };
  }

  const isError = options.tone === "error";
  const durationMs =
    family === "liquid-glass"
      ? isError
        ? 160
        : 200
      : family === "minimalist"
        ? motion.duration.shortMs
        : isError
          ? motion.duration.shortMs
          : motion.intent.selection.durationMs;
  return {
    ...base,
    animate: true,
    delayMs: 0,
    durationMs,
    riseDp:
      options.tone === "success"
        ? family === "liquid-glass"
          ? 4
          : family === "minimalist"
            ? 0
            : 6
        : 0,
    fromOpacity,
    animateHeight,
    haptic,
    liveRegion: "polite",
  };
}

/**
 * Reserved slot geometry: the real one-line notice height from
 * the live typography/spacing tokens (never a frozen px), so a
 * larger in-app font scale reserves a taller slot. Banner is
 * padding + max(icon, body line); caption is padding + max(meta
 * icon, meta line). Multi-line text grows past the minimum in
 * place — the slot is a floor, not a cage.
 */
export function noticeSlotMinHeight(options: {
  emphasis: NoticeEmphasis;
  spacingMd: number;
  spacingXs: number;
  bodyLineHeight: number;
  metaLineHeight: number;
  /** OS font scale multiplier for the text line (1 = default). */
  fontScale?: number;
}): number {
  const scale = Math.max(1, options.fontScale ?? 1);
  if (options.emphasis === "caption") {
    return options.spacingXs * 2 + Math.max(18, options.metaLineHeight * scale);
  }
  return options.spacingMd * 2 + Math.max(28, options.bodyLineHeight * scale);
}

/** Skeleton bars appear only once the wait is real (250ms). */
export function noticeSkeletonVisible(elapsedMs: number): boolean {
  return Number.isFinite(elapsedMs) && elapsedMs >= NOTICE_SKELETON_DELAY_MS;
}
