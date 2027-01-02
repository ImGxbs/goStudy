/**
 * Pure motion decisions (animation pass), kept free of React Native
 * imports so they are unit-testable like the other *-logic modules.
 * Curves/durations/springs live in theme motion tokens; this module
 * decides how reduced motion and stagger caps apply to them.
 *
 * Theory item 10 (motion tokens + frequency rule): call sites name
 * an intent (press/selection/card/celebration/...); the theme token
 * carries duration/curve/spring/frequency/reduced-variant/haptic.
 * Repeated motion stays subtle, rare motion may be expressive, and
 * every animation has a named reduced-motion variant that keeps
 * the meaning in a static signifier (flip→crossfade,
 * shake→static border, celebration→static seal).
 */
import type {
  CubicBezier,
  HapticToken,
  MotionIntentName,
  MotionTokens,
  ReducedMotionVariant,
  SpringTokens,
} from "@study-platform/theme";

export type { HapticToken, MotionIntentName, ReducedMotionVariant };

/** Legacy haptic names still used at call sites → palette token. */
export type LegacyHapticKind = "light" | "selection" | "success" | "warning" | "error";

const LEGACY_HAPTIC: Record<LegacyHapticKind, HapticToken> = {
  light: "tap",
  selection: "select",
  success: "success",
  warning: "warning",
  // The harsh error buzz is retired: a wrong answer warns softly.
  error: "warning",
};

export function hapticTokenFor(kind: HapticToken | LegacyHapticKind): HapticToken {
  return kind in LEGACY_HAPTIC ? LEGACY_HAPTIC[kind as LegacyHapticKind] : (kind as HapticToken);
}

export interface ResolvedMotion {
  intent: MotionIntentName;
  durationMs: number;
  curve: CubicBezier;
  spring: SpringTokens;
  frequency: MotionTokens["intent"][MotionIntentName]["frequency"];
  maxScaleDeviation: number;
  /** "full" normally; the token's reduced variant when reduced. */
  variant: "full" | ReducedMotionVariant;
  /** Travel/scale multiplier: 0 when the variant is static/crossfade. */
  travelScale: number;
  haptic: HapticToken | null;
}

/**
 * Resolve an intent against the theme + device constraints.
 * Reduced motion collapses duration to a short fade (or the static
 * variant) and zeroes travel; low-end keeps the same feel with the
 * constrained tier (callers swap springs for timing / drop glow).
 */
export function resolveMotion(
  motion: MotionTokens,
  intent: MotionIntentName,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedMotion {
  const token = motion.intent[intent];
  const reduced = options.reducedMotion;
  return {
    intent,
    durationMs: effectiveDurationMs(token.durationMs, reduced),
    curve: motion.curve[token.curve],
    spring: motion.spring[token.spring],
    frequency: token.frequency,
    maxScaleDeviation: reduced ? 0 : token.maxScaleDeviation,
    variant: reduced ? token.reducedVariant : "full",
    travelScale: reduced ? 0 : 1,
    haptic: token.haptic,
  };
}

export interface ResolvedSheetMotion {
  enterMs: number;
  exitMs: number;
  enterCurve: CubicBezier;
  exitCurve: CubicBezier;
  /** Fraction of the entrance at which the backdrop is fully in. */
  backdropFraction: number;
  /** Fraction of the entrance at which shell opacity is fully in. */
  shellOpacityFraction: number;
  /** Rise distance; 0 under reduced motion (fade only). */
  riseDp: number;
  /**
   * Pilot P3 origin morph: "spring" (interruptible morphSpring,
   * settle in the 300-420ms band) when the caller supplied an
   * origin rect, "timing" on low-end (same morph geometry,
   * decelerate timing — transform-only stays cheap), "none"
   * without an origin or under reduced motion (Pilot A rise /
   * crossfade, exactly as before).
   */
  morphMode: "spring" | "timing" | "none";
  /** Theme morph spring; only meaningful when morphMode is spring. */
  morphSpring: SpringTokens;
  /** Low-end morph timing duration (inside the 300-420 band). */
  morphMs: number;
  /** Low-end morph return duration (leaving faster). */
  morphExitMs: number;
}

/**
 * Resolve the sheet/gaveta token (Pilot A) against device
 * constraints. Reduced motion is a short fade with no rise — the
 * same soft variant as the rest of the app, never a 1ms cut.
 * Low-end keeps the meaning with a shorter simple entrance
 * (backdrop capture is the expensive surface on a weak phone);
 * it does not collapse to the reduced variant. Exit always uses
 * the accelerate curve and is faster than the entrance.
 */
export function resolveSheetMotion(
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean; hasOrigin?: boolean },
): ResolvedSheetMotion {
  const sheet = motion.sheet;
  if (options.reducedMotion) {
    // Pilot P3 reduced: crossfade only — no morph, no slide,
    // even with an origin (the pilot's reduced section).
    return {
      enterMs: sheet.reducedMs,
      exitMs: sheet.reducedMs,
      enterCurve: motion.curve.decelerate,
      exitCurve: motion.curve.accelerate,
      backdropFraction: 1,
      shellOpacityFraction: 1,
      riseDp: 0,
      morphMode: "none",
      morphSpring: sheet.morphSpring,
      morphMs: sheet.reducedMs,
      morphExitMs: sheet.reducedMs,
    };
  }
  const enterMs = options.lowEnd ? Math.min(sheet.enterMs, sheet.lowEndMs) : sheet.enterMs;
  const fraction = (ms: number) =>
    sheet.enterMs > 0 ? Math.min(1, Math.max(0, ms / sheet.enterMs)) : 1;
  return {
    enterMs,
    exitMs: sheet.exitMs,
    enterCurve: motion.curve.sheet,
    exitCurve: motion.curve.accelerate,
    backdropFraction: fraction(sheet.backdropMs),
    shellOpacityFraction: fraction(sheet.shellOpacityMs),
    riseDp: sheet.riseDp,
    morphMode: options.hasOrigin ? (options.lowEnd ? "timing" : "spring") : "none",
    morphSpring: sheet.morphSpring,
    morphMs: 300,
    morphExitMs: 260,
  };
}

export interface ResolvedAccordionMotion {
  /** "height" animates measured height; "fade" is instant height. */
  mode: "height" | "fade";
  expandMs: number;
  collapseMs: number;
  /** 0 under reduced motion: orientation swaps instantly. */
  chevronMs: number;
  expandCurve: CubicBezier;
  collapseCurve: CubicBezier;
  chevronCurve: CubicBezier;
  /** Inner slide distance; 0 under reduced motion / Minimalist. */
  slideDp: number;
  /** Fraction of the expand at which inner opacity reaches 1. */
  fadeFraction: number;
  maxExpandMs: number;
  maxCollapseMs: number;
  referenceHeightDp: number;
}

/**
 * Resolve the accordion token (Pilot D1) against device
 * constraints. Reduced motion and low-end are SEPARATE paths:
 * reduced drops rotation and height travel entirely (instant
 * height, 80ms fade, chevron orientation swaps in place — the
 * expanded state carries the meaning); low-end keeps the
 * chevron rotation (native-driver transform, ~zero cost, same
 * reasoning as the flip keeping its turn) and a 160ms content
 * fade, dropping only the animated height — the per-frame
 * JS-driver relayout of siblings is the expensive part on a
 * weak phone. Full mode animates measured height; duration
 * scaling for tall content is `accordionDurationMs`.
 */
export function resolveAccordionMotion(
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedAccordionMotion {
  const accordion = motion.accordion;
  const curves = {
    expandCurve: motion.curve[accordion.expandCurve],
    collapseCurve: motion.curve.accelerate,
    chevronCurve: motion.curve[accordion.chevronCurve],
  };
  if (options.reducedMotion) {
    return {
      mode: "fade",
      expandMs: accordion.reducedMs,
      collapseMs: accordion.reducedMs,
      chevronMs: 0,
      ...curves,
      slideDp: 0,
      fadeFraction: 1,
      maxExpandMs: accordion.reducedMs,
      maxCollapseMs: accordion.reducedMs,
      referenceHeightDp: accordion.referenceHeightDp,
    };
  }
  if (options.lowEnd) {
    return {
      mode: "fade",
      expandMs: accordion.lowEndMs,
      collapseMs: accordion.lowEndMs,
      chevronMs: accordion.lowEndMs,
      ...curves,
      slideDp: 0,
      fadeFraction: 1,
      maxExpandMs: accordion.lowEndMs,
      maxCollapseMs: accordion.lowEndMs,
      referenceHeightDp: accordion.referenceHeightDp,
    };
  }
  return {
    mode: "height",
    expandMs: accordion.expandMs,
    collapseMs: accordion.collapseMs,
    chevronMs: accordion.chevronMs,
    ...curves,
    slideDp: accordion.slideDp,
    fadeFraction: accordion.fadeFraction,
    maxExpandMs: accordion.maxExpandMs,
    maxCollapseMs: accordion.maxCollapseMs,
    referenceHeightDp: accordion.referenceHeightDp,
  };
}

/**
 * Accordion duration for a measured height (Pilot D1): short
 * content (<= reference, 240dp) uses the theme base verbatim;
 * taller content scales by sqrt(height/reference) so speed
 * grows sub-linearly, capped (360ms expand / 280ms collapse) —
 * a ~1200dp error notebook opens in ~360ms instead of flying
 * in the short duration, and never drags past the cap however
 * tall it gets. Non-finite/negative heights fall back to base.
 */
export function accordionDurationMs(
  resolved: ResolvedAccordionMotion,
  direction: "expand" | "collapse",
  heightDp: number,
): number {
  const base = direction === "expand" ? resolved.expandMs : resolved.collapseMs;
  const cap = direction === "expand" ? resolved.maxExpandMs : resolved.maxCollapseMs;
  if (!Number.isFinite(heightDp) || heightDp <= resolved.referenceHeightDp) {
    return Math.min(base, cap);
  }
  const scaled = base * Math.sqrt(heightDp / resolved.referenceHeightDp);
  return Math.min(cap, Math.round(scaled));
}

/** Frequency-rule guard: repeated intents must stay subtle. */
export function motionFrequencyViolations(motion: MotionTokens): string[] {
  const violations: string[] = [];
  for (const [name, token] of Object.entries(motion.intent)) {
    if (token.frequency === "repeated" && token.maxScaleDeviation > 0.03) {
      violations.push(`${name}: repeated motion squash ${token.maxScaleDeviation} > 0.03`);
    }
    if (token.frequency === "repeated" && token.durationMs > 350) {
      violations.push(`${name}: repeated motion ${token.durationMs}ms > 350ms`);
    }
    if (name === "celebration" && token.frequency !== "rare") {
      violations.push("celebration must stay rare (celebration fatigue)");
    }
  }
  return violations;
}

/** Entrance delay for the nth sibling, capped so long lists stay snappy. */
export function staggerDelayMs(
  index: number,
  staggerMs: number,
  maxStaggered: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion) return 0;
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return Math.min(safeIndex, Math.max(0, maxStaggered)) * Math.max(0, staggerMs);
}

/** Reduced motion turns travel into a short fade (or instant). */
export function effectiveDurationMs(durationMs: number, reducedMotion: boolean): number {
  if (!reducedMotion) return durationMs;
  return Math.min(durationMs, 80);
}

/** Press scale collapses to 1 when motion is reduced (opacity still responds). */
export function effectivePressScale(scale: number, reducedMotion: boolean): number {
  return reducedMotion ? 1 : scale;
}

/** Entrance rise distance; zero under reduced motion (fade only). */
export function effectiveEntranceOffset(offset: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : offset;
}

/* Pilot P1: entry discipline + press by hierarchy ----------------
 * Entry: a short spring settle, and the stagger cascade plays
 * once per surface per session — revisiting a hub/section renders
 * settled (the screen transition carries the motion) instead of
 * re-cascading every visit. Press: primary = gel press with a
 * bloom at the touch point, secondary = half-strength, answer
 * (alternatives) = flat timing under 200ms with no bounce.
 * Pilot P4 adds responder: the Responder pill above the island
 * gels subtly (half-ish deviation/depth, gentle release, bloom
 * where the theme voices it) while alternatives stay flat.
 * Reduced motion is fade only everywhere: no scale, no depth,
 * no bloom, durations capped at the 80ms house fade.
 */

export type PressHierarchy = "primary" | "secondary" | "responder" | "answer";

export interface ResolvedPressHierarchy {
  hierarchy: PressHierarchy;
  /** Scale while fully pressed (1 under reduced motion). */
  scale: number;
  /** Depth-collapse shift while pressed (0 reduced/answer). */
  depthDp: number;
  /** Opacity while fully pressed. */
  opacityFloor: number;
  /** Bloom at the touch point (primary only, never reduced/low-end). */
  bloom: boolean;
  pressInMs: number;
  /** Release mode: spring rebound vs flat timing settle. */
  release: "spring" | "timing";
  /** Spring for a spring release (press primary, gentle secondary). */
  releaseSpring: SpringTokens;
  /** Timing release duration (answer; also the low-end fallback). */
  releaseMs: number;
  /** pressIn + release for timing releases; null for springs. */
  totalMs: number | null;
}

/**
 * Resolve a press hierarchy rank against the theme tokens and
 * device constraints. `baseScale` is the surface's own press
 * scale (kind token or explicit); the rank scales its deviation
 * from 1, so Material's near-invisible 0.99 stays near-invisible
 * at every rank. Low-end keeps the rank's scale/depth (cheap
 * native-driver transform) but drops the bloom and settles by
 * timing instead of spring physics — it is not reduced motion.
 */
export function resolvePressHierarchy(
  motion: MotionTokens,
  options: {
    hierarchy: PressHierarchy;
    baseScale: number;
    reducedMotion: boolean;
    lowEnd?: boolean;
  },
): ResolvedPressHierarchy {
  const token = motion.press.hierarchy[options.hierarchy];
  const reduced = options.reducedMotion;
  const lowEnd = options.lowEnd ?? false;
  const base = Number.isFinite(options.baseScale) ? options.baseScale : 1;
  const release: "spring" | "timing" = reduced || lowEnd ? "timing" : token.release;
  const pressInMs = effectiveDurationMs(token.pressInMs, reduced);
  const releaseMs =
    token.release === "timing"
      ? effectiveDurationMs(token.releaseMs, reduced)
      : effectiveDurationMs(motion.intent.press.durationMs, reduced);
  return {
    hierarchy: options.hierarchy,
    scale: reduced ? 1 : 1 - (1 - base) * token.deviationScale,
    depthDp: reduced ? 0 : motion.press.translateY * token.depthScale,
    opacityFloor: token.opacityFloor,
    bloom: token.bloom && !reduced && !lowEnd,
    pressInMs,
    release,
    releaseSpring: options.hierarchy === "primary" ? motion.spring.press : motion.spring.gentle,
    releaseMs,
    totalMs: release === "timing" ? pressInMs + releaseMs : null,
  };
}

/**
 * Entrance cascade once-per-surface decision (Pilot P1): the
 * first cascade batch on a surface plays; siblings mounting
 * inside the batch window belong to that same batch and play
 * too; anything mounting later on an already-played surface
 * renders settled, so revisits never re-stagger. A surface that
 * never played (undefined) always plays.
 */
export const ENTRANCE_BATCH_WINDOW_MS = 600;

export function entranceBatchDecision(
  playedAtMs: number | undefined,
  nowMs: number,
): "play" | "settled" {
  if (playedAtMs === undefined || !Number.isFinite(playedAtMs)) return "play";
  if (!Number.isFinite(nowMs)) return "settled";
  return nowMs - playedAtMs < ENTRANCE_BATCH_WINDOW_MS ? "play" : "settled";
}

/**
 * Direction of a shared-axis transition between two ordered stops
 * (tabs, hub <-> section): +1 forward/lateral-right, -1 back.
 */
export function sharedAxisDirection(fromIndex: number, toIndex: number): 1 | -1 {
  return toIndex >= fromIndex ? 1 : -1;
}

/**
 * Hub <-> section direction from transition keys: leaving the hub is
 * forward (+1, content arrives from the right), returning to the hub
 * is back (-1), section -> section keeps moving forward.
 */
export function sectionTransitionDirection(
  fromKey: string | undefined,
  toKey: string | undefined,
): 1 | -1 {
  if (toKey === "hub" && fromKey !== "hub") return -1;
  return 1;
}

export interface TabSceneRanges {
  inputRange: number[];
  opacity: number[];
  translateX: number[];
  scale: number[];
}

/**
 * Interpolation ranges for a tab scene, driven by React Navigation's
 * per-scene progress (-1 = tab before the active one, 0 = active,
 * +1 = tab after). Pilot P2: content fades, it never slides — the
 * droplet indicator is the only thing that travels between tabs
 * (frequency gate: tabs change tens of times a day, so the scene
 * itself stays put). The stock "shift" preset fades both scenes
 * fully over 150ms, so mid-transition both are half-transparent
 * over black (a visible dip = the dry cut Gabriel reported). Here
 * opacity reaches 1 well before the scene settles and only leaves
 * 1 late on the way out, so the incoming scene (rendered on top)
 * overlaps an outgoing scene that is still essentially opaque:
 * combined alpha never dips, and there is no translate/scale at
 * all. Reduced motion: the same fade, plain and short (the layout
 * caps it at the 80ms house ceiling); low-end keeps the overlap
 * fade — opacity is the cheap part — only shorter.
 */
export function tabSceneRanges(reducedMotion: boolean): TabSceneRanges {
  if (reducedMotion) {
    return {
      inputRange: [-1, 0, 1],
      opacity: [0, 1, 0],
      translateX: [0, 0, 0],
      scale: [1, 1, 1],
    };
  }
  return {
    inputRange: [-1, -0.4, 0, 0.4, 1],
    opacity: [0, 1, 1, 1, 0],
    translateX: [0, 0, 0, 0, 0],
    scale: [1, 1, 1, 1, 1],
  };
}

/**
 * Whether card entrances inside a screen should be suppressed
 * because a screen transition is already carrying the motion.
 * Stacking the stagger cascade on top of the section/tab transition
 * is what made screen changes feel dry and slow (double motion,
 * content still cascading after the surface settled). Cascade stays
 * for a hub's first arrival; it is suppressed on section changes
 * and on deep-link arrivals straight into a section (tab crossfade
 * + section settle already read as one motion).
 */
export function shouldSuppressEntranceCascade(options: {
  firstMount: boolean;
  transitionKey: string | undefined;
  keyChanged: boolean;
}): boolean {
  if (options.transitionKey === undefined) return false;
  if (options.keyChanged) return true;
  return options.firstMount && options.transitionKey !== "hub";
}

/* Refresh-rate tiers (Gabriel: 60/90/120/144Hz phones) -------------
 * All animations are time-based (durations in ms, springs by
 * physics) on the native driver, so the UI thread samples them at
 * the display's vsync — the same curve/duration feels identical at
 * 60Hz and 120Hz, just with more intermediate frames. There is no
 * hardcoded 60fps assumption anywhere: no frame-count durations, no
 * JS-thread rAF loops. RN/Expo Go exposes no reliable refresh-rate
 * API, so tiers are decided by device capability (low-end signal),
 * not by reading Hz: weak devices degrade effects (blur, shadows,
 * stagger, specular) to protect their frame budget, whatever the
 * panel rate; capable devices get full effects at native rate.
 */
export type RefreshTier = "constrained" | "standard" | "high";

export function refreshTierFor(options: {
  lowEnd: boolean;
  reducedMotion: boolean;
  /** Panel rate when a future native API provides it; null today. */
  refreshRateHz?: number | null;
}): RefreshTier {
  if (options.lowEnd || options.reducedMotion) return "constrained";
  const hz = options.refreshRateHz ?? null;
  if (hz !== null && hz <= 60) return "standard";
  return "high";
}

/** Frame budget in ms for a panel rate (diagnostics/tests). */
export function frameBudgetMs(refreshRateHz: number): number {
  if (!Number.isFinite(refreshRateHz) || refreshRateHz <= 0) return 1000 / 60;
  return 1000 / refreshRateHz;
}

/**
 * Frames a time-based animation spans at a panel rate — proof the
 * duration (feel) is rate-independent; only sampling density grows.
 */
export function animationFrames(durationMs: number, refreshRateHz: number): number {
  return Math.max(1, Math.round(durationMs / frameBudgetMs(refreshRateHz)));
}

/* Pilot B: learning motion ---------------------------------------
 * The gesture animated, its learning consequence did not: the
 * explanation mounted dry, the module bar was born at the new
 * value, the week day lit with a dry swap. The decisions below
 * are pure so the once-only / only-up / reduced / low-end rules
 * are unit-tested; components only render what they return.
 */

export interface ResolvedFlipMotion {
  durationMs: number;
  curve: CubicBezier;
  /** Scale at profile (90deg); 1 = no dip (reduced / low-end). */
  dipScale: number;
  /** Reduced motion: crossfade, no rotation. Low-end KEEPS the
   * rotation (meaning preserved), just shorter and dip-free. */
  crossfade: boolean;
}

/**
 * One continuous 0->180deg flip on the theme's own flip curve
 * (320ms token). The old two 160ms easeInOut halves zeroed the
 * angular velocity at profile — the card hesitated edge-on.
 */
export function resolveFlipMotion(
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedFlipMotion {
  const token = motion.intent.flip;
  if (options.reducedMotion) {
    return {
      durationMs: effectiveDurationMs(token.durationMs, true),
      curve: motion.curve[token.curve],
      dipScale: 1,
      crossfade: true,
    };
  }
  return {
    durationMs: options.lowEnd ? 240 : token.durationMs,
    curve: motion.curve[token.curve],
    dipScale: options.lowEnd ? 1 : 0.985,
    crossfade: false,
  };
}

/**
 * Time fraction (0..1) at which a cubic-bezier easing reaches
 * `target` progress — e.g. when a flip crosses profile (0.5) so
 * the face can swap edge-on. Numeric inversion (bisection on the
 * bezier parameter); curves here are monotonic in both axes.
 */
export function bezierTimeForProgress(curve: CubicBezier, target: number): number {
  const clamped = Math.min(1, Math.max(0, target));
  if (clamped === 0) return 0;
  if (clamped === 1) return 1;
  const axis = (p1: number, p2: number, t: number) => {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  };
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (axis(curve[1], curve[3], mid) < clamped) low = mid;
    else high = mid;
  }
  return axis(curve[0], curve[2], (low + high) / 2);
}

export interface ResolvedCascadeEntrance {
  delayMs: number;
  durationMs: number;
  curve: CubicBezier;
  /** Rise distance; 0 under reduced motion (fade only). */
  riseDp: number;
}

/**
 * Explanation cascade (Pilot B): the answer-key card enters
 * 120ms after the option feedback (240ms decelerate, rise 12),
 * commentary/tutor 60ms behind it. Liquid Glass content settles
 * on its sheet curve; Material's decelerate already IS Google's
 * emphasized-decelerate. Reduced: 80ms fade, no delay, no rise.
 * Low-end: 180ms, rise 4, and the stagger collapses (the second
 * block rides the first delay instead of adding its own).
 */
export function resolveCascadeEntrance(
  motion: MotionTokens,
  themeId: string,
  options: { reducedMotion: boolean; lowEnd?: boolean; step: 0 | 1 },
): ResolvedCascadeEntrance {
  const curve = themeId.startsWith("liquid-glass") ? motion.curve.sheet : motion.curve.decelerate;
  if (themeId.startsWith("minimalist")) {
    // Minimalist signature: contained fade, zero
    // displacement, no stagger — identical under reduced
    // motion and low-end (scene 1+6).
    return { delayMs: 0, durationMs: 150, curve: motion.curve.standard, riseDp: 0 };
  }
  if (options.reducedMotion) {
    return { delayMs: 0, durationMs: 80, curve, riseDp: 0 };
  }
  if (options.lowEnd) {
    return { delayMs: 120, durationMs: 180, curve, riseDp: 4 };
  }
  return {
    delayMs: 120 + options.step * 60,
    durationMs: motion.intent.entrance.durationMs,
    curve,
    riseDp: motion.entrance.translateY,
  };
}

export interface SeenValueDecision {
  /** Animate from this value on mount; null = render settled. */
  animateFrom: number | null;
  durationMs: number;
}

/**
 * Progress bar "animate from last seen" (Pilot B): only a real
 * increase since the last visit animates (500ms decelerate;
 * low-end 300ms timing; reduced settles instantly — the final
 * value + text carry the meaning). First sight, no change and
 * decreases render settled: motion of gain, never of punishment,
 * and never a replay on every visit. The caller persists the
 * current value as seen either way.
 */
export function seenValueDecision(
  lastSeen: number | null,
  value: number,
  options: { reducedMotion: boolean; lowEnd?: boolean; longMs: number },
): SeenValueDecision {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  if (
    lastSeen === null ||
    !Number.isFinite(lastSeen) ||
    clamped - lastSeen < 0.005 ||
    options.reducedMotion
  ) {
    return { animateFrom: null, durationMs: 0 };
  }
  return {
    animateFrom: Math.min(1, Math.max(0, lastSeen)),
    durationMs: options.lowEnd ? 300 : options.longMs,
  };
}

/**
 * Device-local "already seen/lit" presentation state (Pilot B),
 * persisted as one schema_meta JSON value per profile — same
 * pattern as the Pilot A day celebration, never exported in
 * .studyprofile. `values` = last-seen bar fraction per stable
 * key; `litDays` = date keys whose week dot already lit up;
 * `litSteps` = per-date "Seu dia" step keys already cascaded.
 */
export interface MotionSeenState {
  values: Record<string, number>;
  litDays: string[];
  litSteps: Record<string, string[]>;
}

export const EMPTY_MOTION_SEEN: MotionSeenState = { values: {}, litDays: [], litSteps: {} };

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Parse persisted state defensively; anything malformed is empty. */
export function parseMotionSeen(raw: string | null): MotionSeenState {
  if (!raw) return { values: {}, litDays: [], litSteps: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<MotionSeenState>;
    const values: Record<string, number> = {};
    if (parsed.values && typeof parsed.values === "object") {
      for (const [key, value] of Object.entries(parsed.values)) {
        if (typeof value === "number" && Number.isFinite(value)) {
          values[key] = Math.min(1, Math.max(0, value));
        }
      }
    }
    const litDays = Array.isArray(parsed.litDays)
      ? parsed.litDays.filter((day): day is string => typeof day === "string" && DATE_KEY.test(day))
      : [];
    const litSteps: Record<string, string[]> = {};
    if (parsed.litSteps && typeof parsed.litSteps === "object") {
      for (const [dateKey, steps] of Object.entries(parsed.litSteps)) {
        if (DATE_KEY.test(dateKey) && Array.isArray(steps)) {
          litSteps[dateKey] = steps.filter((step): step is string => typeof step === "string");
        }
      }
    }
    return { values, litDays, litSteps };
  } catch {
    return { values: {}, litDays: [], litSteps: {} };
  }
}

/**
 * Bound the persisted state: keep the newest 14 lit days / step
 * dates (older ones can never light again) and cap bar keys so a
 * long-lived profile does not grow the JSON forever. Bar values
 * keep insertion order; the cap drops the oldest keys first.
 */
export function pruneMotionSeen(state: MotionSeenState): MotionSeenState {
  const litDays = [...new Set(state.litDays)].sort().slice(-14);
  const stepDates = Object.keys(state.litSteps).sort().slice(-14);
  const litSteps: Record<string, string[]> = {};
  for (const dateKey of stepDates) litSteps[dateKey] = state.litSteps[dateKey] ?? [];
  const valueEntries = Object.entries(state.values).slice(-200);
  return { values: Object.fromEntries(valueEntries), litDays, litSteps };
}

export interface TierEffects {
  nativeBlur: boolean;
  specular: boolean;
  ambient: boolean;
  stagger: boolean;
  tabTravel: boolean;
  pressSpring: boolean;
}

/** Effect budget per tier: constrained protects weak/60Hz devices. */
export function tierEffects(tier: RefreshTier): TierEffects {
  if (tier === "constrained") {
    return {
      nativeBlur: false,
      specular: false,
      ambient: false,
      stagger: false,
      tabTravel: false,
      pressSpring: false,
    };
  }
  return {
    nativeBlur: true,
    specular: true,
    ambient: true,
    stagger: true,
    tabTravel: true,
    pressSpring: true,
  };
}
