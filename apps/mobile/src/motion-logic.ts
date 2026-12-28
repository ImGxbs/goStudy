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
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedSheetMotion {
  const sheet = motion.sheet;
  if (options.reducedMotion) {
    return {
      enterMs: sheet.reducedMs,
      exitMs: sheet.reducedMs,
      enterCurve: motion.curve.decelerate,
      exitCurve: motion.curve.accelerate,
      backdropFraction: 1,
      shellOpacityFraction: 1,
      riseDp: 0,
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
  };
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
 * +1 = tab after). The stock "shift" preset fades both scenes fully
 * over 150ms, so mid-transition both are half-transparent over black
 * (a visible dip = the dry cut Gabriel reported). Here opacity
 * reaches 1 well before the scene settles and only leaves 1 late on
 * the way out, so the incoming scene (rendered on top) overlaps an
 * outgoing scene that is still essentially opaque: combined alpha
 * never dips, the slide is short, and a subtle scale adds One UI
 * depth. Direction is automatic from the progress sign (tab order).
 * Reduced motion: no travel/scale, plain short crossfade.
 */
export function tabSceneRanges(
  slideDistance: number,
  scaleFrom: number,
  reducedMotion: boolean,
): TabSceneRanges {
  if (reducedMotion) {
    return {
      inputRange: [-1, 0, 1],
      opacity: [0, 1, 0],
      translateX: [0, 0, 0],
      scale: [1, 1, 1],
    };
  }
  const distance = Math.max(0, slideDistance);
  const scale = Math.min(1, Math.max(0.9, scaleFrom));
  return {
    inputRange: [-1, -0.4, 0, 0.4, 1],
    opacity: [0, 1, 1, 1, 0],
    translateX: [-distance, -distance * 0.4, 0, distance * 0.4, distance],
    scale: [scale, 1, 1, 1, scale],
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
