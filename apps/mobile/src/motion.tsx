/**
 * Motion system (animation pass): One UI depth/settle, Material 3
 * easing/duration/stagger, Duolingo tactile press and celebratory
 * feedback — implemented with React Native Animated on the native
 * driver (transform/opacity only, sampled by the UI thread at the
 * display refresh rate — 60/90/120/144Hz identical feel, denser
 * sampling on high-rate panels; no new animation runtime;
 * Reanimated was evaluated and not needed for these patterns, which
 * keeps Expo Go SDK 58 reliability maximal).
 *
 * Rules everywhere: animations never block touch, are interruptible
 * (a new gesture/value replaces the running animation), and collapse
 * to instant/short fade under reduced motion (system setting or the
 * in-app toggle).
 */
import * as Haptics from "expo-haptics";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import type { CubicBezier, SpringTokens } from "@study-platform/theme";

import {
  effectiveDurationMs,
  effectiveEntranceOffset,
  effectivePressScale,
  entranceBatchDecision,
  hapticTokenFor,
  resolveCascadeEntrance,
  resolveFlipMotion,
  resolveMotion,
  resolvePressHierarchy,
  staggerDelayMs,
  tabSceneRanges,
  type HapticToken,
  type LegacyHapticKind,
  type PressHierarchy,
} from "./motion-logic";

export type { PressHierarchy };
import { resolveCelebration } from "./celebration-logic";
import {
  ANSWER_CHOREOGRAPHY,
  PRESS_GLOW,
  pressGlowEnabled,
  pressScaleFor,
  type PressKind,
} from "./session/session-viva-logic";
import {
  materialCascadeItem,
  resolveMaterialSignature,
} from "./components/material-signature-logic";
import {
  minimalistPressOpacityFloor,
  resolveMinimalistSignature,
} from "./components/minimalist-signature-logic";
import { useUiStore } from "./store/ui-store";
import { useLowEndMode, useTheme } from "./theme-context";

/**
 * Perf: ONE app-wide reduced-motion subscription. Previously every
 * pressable/card/chip called AccessibilityInfo + addEventListener
 * per instance (~400 listeners on a 30-card list). The provider
 * reads the system setting once; consumers read context. Outside a
 * provider (tests/isolated trees) the in-app toggle still applies.
 */
const ReducedMotionContext = createContext<boolean | null>(null);

export function ReducedMotionProvider({ children }: { children: ReactNode }) {
  const inApp = useUiStore((state) => state.reduceMotion);
  const [system, setSystem] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setSystem(enabled);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setSystem);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return (
    <ReducedMotionContext.Provider value={inApp || system}>
      {children}
    </ReducedMotionContext.Provider>
  );
}

/** System reduce-motion OR the in-app toggle. */
export function useReducedMotion(): boolean {
  const fromProvider = useContext(ReducedMotionContext);
  const inApp = useUiStore((state) => state.reduceMotion);
  return fromProvider ?? inApp;
}

function bezier(curve: CubicBezier) {
  return Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
}

function springConfig(spring: SpringTokens) {
  return { ...spring, useNativeDriver: true as const };
}

/**
 * 4-token haptic palette (theory item 10): tap / select / success /
 * warning. Legacy names ("light", "selection", "error") still map
 * in — "error" lands on warning, never the harsh buzz: correct
 * celebrates more than error punishes.
 */
export type HapticKind = HapticToken | LegacyHapticKind;

export function useHaptics(): (kind: HapticKind) => void {
  const enabled = useUiStore((state) => state.hapticsEnabled);
  const theme = useTheme();
  return (kind) => {
    if (!enabled) return;
    const paletteKind = theme.motion.haptic[hapticTokenFor(kind)].kind;
    const run =
      paletteKind === "success"
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        : paletteKind === "warning"
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
          : paletteKind === "selection"
            ? Haptics.selectionAsync()
            : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    run.catch(() => undefined);
  };
}

export interface PressMotion {
  style: {
    opacity: Animated.AnimatedInterpolation<number>;
    transform: (
      | { scale: Animated.AnimatedInterpolation<number> }
      | { translateY: Animated.AnimatedInterpolation<number> }
    )[];
  };
  handlers: {
    onPressIn: (event?: { nativeEvent?: { locationX?: number; locationY?: number } }) => void;
    onPressOut: () => void;
  };
  /** Finger-following glass glow values; render <PressGlow press={...} />. */
  glow: {
    x: Animated.Value;
    y: Animated.Value;
    opacity: Animated.Value;
    /** Bloom expansion (Pilot P1 primary); 1 = legacy static glow. */
    scale: Animated.Value;
    enabled: boolean;
  };
}

/**
 * Universal press token (Sessão viva): instant scale-down + depth
 * collapse on press-in (One UI instant touch response), elastic
 * spring rebound on release. Cards settle to 0.97, pills to 0.94
 * (`kind`), heroes stay subtle; an explicit `scale` still wins for
 * legacy callers. Glass surfaces also get a glow that follows the
 * finger (fast up, slow down, frozen where the finger lifted) via
 * <PressGlow>. Spread `handlers` on the Pressable and `style` on
 * the animated surface inside it. Interruptible: a new press
 * retargets the same values, never queues.
 *
 * Pilot P1 `hierarchy` voices the press by rank (theme tokens):
 * primary = gel press (full deviation + depth + bloom expanding
 * at the touch point + press-spring rebound), secondary = half
 * strength, no bloom, gentle release, answer = flat timing in
 * and out under 200ms, no bounce (alternatives + Responder).
 * Callers that pass no hierarchy keep the exact legacy behavior
 * (island included — Gabriel: island stays as it is). Reduced
 * motion is fade only at every rank: scale 1, no depth/bloom.
 */
export function usePressMotion(options?: {
  scale?: number;
  kind?: PressKind;
  hierarchy?: PressHierarchy | undefined;
  haptic?: HapticKind | undefined;
  /**
   * The surface inverts its own ink on press (chip/
   * app-button, Minimalist scene 4): suppress the
   * contained opacity dip other pressables get, so the
   * inversion stays the single signal. No effect outside
   * Minimalist.
   */
  inkInvert?: boolean | undefined;
}): PressMotion {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  const progress = useRef(new Animated.Value(0)).current;
  const glowX = useRef(new Animated.Value(0)).current;
  const glowY = useRef(new Animated.Value(0)).current;
  const glowOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(1)).current;
  const pressMotion = resolveMotion(theme.motion, "press", { reducedMotion: reduced, lowEnd });
  const baseScale = options?.scale ?? pressScaleFor(options?.kind ?? "card", false);
  const ranked = options?.hierarchy
    ? resolvePressHierarchy(theme.motion, {
        hierarchy: options.hierarchy,
        baseScale,
        reducedMotion: reduced,
        lowEnd,
      })
    : null;
  // Minimalist signature scene 4 (press ink invert /
  // contained dip only): size, shape and position never
  // change — no scale, no depth sink, no glow/bloom. The
  // ink inversion itself lives in the surface that owns
  // the colours (chip/app-button, inkInvert); every other
  // pressable dips opacity to the contained floor on the
  // same timing, so no press is dead (QA HIGH). Same
  // voice at every rank, reduced or not (scene 6).
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  // Ranked surfaces bloom only at primary rank; legacy surfaces
  // keep the finger glow exactly as before.
  const glowEnabled = minimalistSignature.active
    ? false
    : ranked
      ? ranked.bloom
      : pressGlowEnabled({ reducedMotion: reduced, lowEnd });
  const targetScale = minimalistSignature.active
    ? minimalistSignature.pressScale
    : ranked
      ? ranked.scale
      : effectivePressScale(baseScale, reduced);
  const depth = minimalistSignature.active
    ? 0
    : ranked
      ? ranked.depthDp
      : reduced
        ? 0
        : theme.motion.press.translateY;
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, targetScale] });
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, depth] });
  const opacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [
      1,
      minimalistSignature.active
        ? minimalistPressOpacityFloor(minimalistSignature, options?.inkInvert === true)
        : ranked
          ? ranked.opacityFloor
          : 0.92,
    ],
  });
  // Interruption settle (QA MEDIUM): glow disabled under a
  // held/decaying press (theme flip into Minimalist, reduced
  // or low-end flip) never runs the press-out decay, so the
  // peak opacity used to resurrect when PressGlow remounted
  // in the next theme. Disabled glow is settled glow.
  useEffect(() => {
    if (glowEnabled) return;
    glowOpacity.stopAnimation();
    glowOpacity.setValue(0);
    glowScale.stopAnimation();
    glowScale.setValue(1);
  }, [glowEnabled, glowOpacity, glowScale]);
  return {
    style: { opacity, transform: [{ scale }, { translateY }] },
    glow: { x: glowX, y: glowY, opacity: glowOpacity, scale: glowScale, enabled: glowEnabled },
    handlers: {
      onPressIn: (event) => {
        if (options?.haptic) haptics(options.haptic);
        if (glowEnabled) {
          const locationX = event?.nativeEvent?.locationX;
          const locationY = event?.nativeEvent?.locationY;
          if (typeof locationX === "number" && typeof locationY === "number") {
            glowX.setValue(locationX);
            glowY.setValue(locationY);
          }
          if (ranked) {
            // Pilot P1 bloom: light expands from the touch point
            // while the surface gels down (transform/opacity only).
            glowScale.setValue(0.35);
            Animated.timing(glowScale, {
              toValue: 1,
              duration: 180,
              easing: bezier(theme.motion.curve.decelerate),
              useNativeDriver: true,
            }).start();
          }
          Animated.timing(glowOpacity, {
            toValue: PRESS_GLOW.peakOpacity,
            duration: PRESS_GLOW.upMs,
            easing: bezier(theme.motion.curve.decelerate),
            useNativeDriver: true,
          }).start();
        }
        Animated.timing(progress, {
          toValue: 1,
          duration: minimalistSignature.active
            ? minimalistSignature.pressInkMs
            : ranked
              ? ranked.pressInMs
              : pressMotion.durationMs,
          easing: bezier(pressMotion.curve),
          useNativeDriver: true,
        }).start();
      },
      onPressOut: () => {
        if (glowEnabled) {
          // Freeze position, decay slowly — the light lingers where
          // the finger was instead of snapping off.
          Animated.timing(glowOpacity, {
            toValue: 0,
            duration: PRESS_GLOW.downMs,
            easing: bezier(theme.motion.curve.standard),
            useNativeDriver: true,
          }).start();
        }
        if (minimalistSignature.active) {
          // Ink returns on the same flat timing it inverted
          // with — never a spring rebound (scene 4).
          Animated.timing(progress, {
            toValue: 0,
            duration: minimalistSignature.pressInkMs,
            easing: bezier(theme.motion.curve.standard),
            useNativeDriver: true,
          }).start();
          return;
        }
        if (ranked && ranked.release === "timing") {
          // Answer rank (and ranked low-end/reduced): flat timing
          // settle, no bounce — in + out stays under 200ms.
          Animated.timing(progress, {
            toValue: 0,
            duration: ranked.releaseMs,
            easing: bezier(theme.motion.curve.decelerate),
            useNativeDriver: true,
          }).start();
          return;
        }
        // Constrained tier: short timing return instead of spring
        // physics on every card (frame-budget protection).
        if (lowEnd) {
          Animated.timing(progress, {
            toValue: 0,
            duration: pressMotion.durationMs,
            easing: bezier(pressMotion.curve),
            useNativeDriver: true,
          }).start();
          return;
        }
        Animated.spring(progress, {
          toValue: 0,
          ...springConfig(ranked ? ranked.releaseSpring : pressMotion.spring),
        }).start();
      },
    },
  };
}

/**
 * Finger-following glow for glass tiles/pills. Render inside a
 * surface with overflow hidden; purely decorative (pointerEvents
 * none, hidden from assistive tech). Two stacked discs fake a
 * radial falloff without a gradient dependency per pressable.
 */
export function PressGlow({ press, color }: { press: PressMotion; color: ColorValue }) {
  if (!press.glow.enabled) return null;
  const radius = PRESS_GLOW.radius;
  const disc = (size: number, opacityScale: number) => (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        opacity: Animated.multiply(press.glow.opacity, opacityScale),
        transform: [
          { translateX: Animated.subtract(press.glow.x, size / 2) },
          { translateY: Animated.subtract(press.glow.y, size / 2) },
          // Pilot P1 bloom expansion around the touch point;
          // legacy glow keeps scale 1 (discs unchanged).
          { scale: press.glow.scale },
        ],
      }}
    />
  );
  return (
    <>
      {disc(radius * 2, 0.45)}
      {disc(radius, 0.8)}
    </>
  );
}

// Mount-order cascade: siblings mounting in the same frame stagger
// in order; the counter resets after a quiet gap so later mounts
// (section changes, list appends) cascade afresh, capped by tokens.
let entranceCounter = 0;
let entranceResetTimer: ReturnType<typeof setTimeout> | null = null;
function nextEntranceIndex(): number {
  const index = entranceCounter;
  entranceCounter += 1;
  if (entranceResetTimer) clearTimeout(entranceResetTimer);
  entranceResetTimer = setTimeout(() => {
    entranceCounter = 0;
  }, 600);
  return index;
}

/**
 * When a screen transition is already carrying the motion (section
 * change, deep-link arrival), the Screen shell suppresses the card
 * cascade inside it: stacking stagger on top of the surface settle
 * made screen changes feel dry and slow. Suppressed entrances render
 * settled immediately; the surface transition is the one motion.
 *
 * Pilot P1 entry discipline: the provider also names the surface
 * (`onceKey`, e.g. tab + section). The cascade batch plays once
 * per surface per session; revisiting renders settled instead of
 * re-staggering every visit. Surfaces without a key (sheets,
 * isolated trees) keep the previous behavior.
 */
interface EntranceCascadeState {
  suppressed: boolean;
  onceKey?: string | undefined;
}

const EntranceCascadeContext = createContext<EntranceCascadeState>({ suppressed: false });

export function EntranceCascadeProvider({
  suppressed,
  onceKey,
  children,
}: {
  suppressed: boolean;
  onceKey?: string | undefined;
  children: ReactNode;
}) {
  return (
    <EntranceCascadeContext.Provider value={{ suppressed, onceKey }}>
      {children}
    </EntranceCascadeContext.Provider>
  );
}

/** Surfaces whose entrance cascade already played this session. */
const entranceSurfacesPlayed = new Map<string, number>();

interface EntranceProps {
  children: ReactNode;
  /** Explicit cascade position; defaults to mount order. */
  index?: number | undefined;
  /** Hero scale-in instead of fade+rise. */
  hero?: boolean | undefined;
  /**
   * The entrance IS the gesture (return welcome, Pilot C B): never
   * suppressed by cascade/low-end — low-end shortens it to 200ms
   * instead of erasing it (low-end is not reduced motion).
   */
  essential?: boolean | undefined;
  /** False renders settled (gesture already claimed elsewhere). */
  animate?: boolean | undefined;
  /**
   * Content-swap entrance (a new question replacing the old):
   * exempt from the Pilot P1 once-per-surface discipline, which
   * targets repeated screen-visit stagger, not new content.
   */
  repeat?: boolean | undefined;
  style?: StyleProp<ViewStyle> | undefined;
}

/**
 * Short spring entrance with stagger (Pilot P1); hero gets
 * scale-in. The cascade plays once per surface per session —
 * revisits render settled. Reduced motion: 80ms fade only, no
 * rise/scale/spring. Low-end: settled (essential shortens).
 */
export function Entrance({
  children,
  index,
  hero = false,
  essential = false,
  animate = true,
  repeat = false,
  style,
}: EntranceProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const cascade = useContext(EntranceCascadeContext);
  // Minimalist signature scene 1 (contained entry):
  // everything appears at once, fade ~150ms, zero
  // displacement, zero stagger, hero included (no scale).
  // Reduced motion is the same crossfade (scene 6), not a
  // shorter one; low-end keeps the same fade too — opacity
  // is already the cheapest voice a weak phone can render,
  // so the rendered numbers match the claim instead of
  // settling dry only on low-end.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  // Slice 3 M9: entrance cascades are heavy animation; low-end
  // renders settled immediately — unless the entrance itself is
  // the meaning (essential), which low-end only shortens, or
  // the voice is the Minimalist fade above.
  const [suppressed] = useState(() => {
    if (!animate) return true;
    if (essential) return false;
    if (cascade.suppressed || (lowEnd && !minimalistSignature.active)) return true;
    if (repeat || !cascade.onceKey) return false;
    // Pilot P1: first batch on this surface plays; later mounts
    // on an already-played surface (revisits, late async rows)
    // render settled instead of re-staggering.
    const now = Date.now();
    if (entranceBatchDecision(entranceSurfacesPlayed.get(cascade.onceKey), now) === "settled") {
      return true;
    }
    if (!entranceSurfacesPlayed.has(cascade.onceKey)) {
      entranceSurfacesPlayed.set(cascade.onceKey, now);
    }
    return false;
  });
  const progress = useRef(new Animated.Value(suppressed ? 1 : 0)).current;
  const [mountIndex] = useState(() => index ?? (suppressed ? 0 : nextEntranceIndex()));
  // Material signature scene 4 (expressive cascade): 45ms
  // stagger, cards rise 52dp / hero 46dp on the spatialDefault
  // entrance spring and settle firm; opacity clamps below
  // (Effects never overshoots). Reduced motion crossfades
  // only; low-end renders settled (suppressed above) or keeps
  // the token rise for essential entrances. Other themes keep
  // the P1 token cascade exactly.
  const materialSignature = resolveMaterialSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const materialCascade =
    materialSignature.active && !materialSignature.crossfadeOnly && !lowEnd
      ? materialCascadeItem(mountIndex, materialSignature, {
          hero,
          maxStaggered: theme.motion.maxStaggeredEntrances,
        })
      : null;
  // QA M3: the cascade geometry is frozen at mount, like the
  // delay/spring in the effect below. Reading the live theme/
  // reduced/low-end voice each render snapped translateY (and
  // hero scale) mid-flight when any of them flipped during the
  // entrance; the entrance now finishes in the voice it
  // started in. Reduced motion flipping ON is the one
  // exception: it settles instantly (effect below), the same
  // interruption settle as the other signature scenes.
  const [frozenGeometry] = useState(() => ({
    offset: minimalistSignature.active
      ? minimalistSignature.entryRiseDp
      : materialCascade
        ? materialCascade.riseDp
        : effectiveEntranceOffset(theme.motion.entrance.translateY, reduced),
    scaleFrom:
      hero && !reduced && !minimalistSignature.active ? theme.motion.entrance.heroScaleFrom : 1,
  }));
  const entranceAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const wasReduced = useRef(reduced);
  useEffect(() => {
    const flippedOn = reduced && !wasReduced.current;
    wasReduced.current = reduced;
    if (!flippedOn || suppressed) return;
    entranceAnimation.current?.stop();
    progress.setValue(1);
  }, [reduced, suppressed, progress]);
  useEffect(() => {
    if (suppressed) return;
    const delay = minimalistSignature.active
      ? minimalistSignature.entryStaggerMs
      : materialCascade
        ? materialCascade.delayMs
        : staggerDelayMs(
            mountIndex,
            theme.motion.staggerMs,
            theme.motion.maxStaggeredEntrances,
            reduced,
          );
    if (minimalistSignature.active) {
      // Scene 1+6: one contained fade for normal, reduced
      // and essential alike — same 150ms crossfade, standard
      // curve, no spring overshoot to refuse later.
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration: minimalistSignature.entryFadeMs,
        delay: essential ? 0 : delay,
        easing: bezier(theme.motion.curve.standard),
        useNativeDriver: true,
      });
      entranceAnimation.current = animation;
      animation.start();
      return () => animation.stop();
    }
    if (reduced || (essential && lowEnd)) {
      // Reduced: fade only. Essential welcome on a weak phone:
      // 240ms entrance capped at 200ms (resolveCelebration
      // low-end rule), never settled dry, no spring physics.
      const entranceMotion = resolveMotion(theme.motion, hero ? "card" : "entrance", {
        reducedMotion: reduced,
        lowEnd,
      });
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration:
          essential && lowEnd && !reduced
            ? resolveCelebration("welcome", { reducedMotion: false, lowEnd: true }).durationMs
            : entranceMotion.durationMs,
        delay: essential ? 0 : delay,
        easing: bezier(entranceMotion.curve),
        useNativeDriver: true,
      });
      entranceAnimation.current = animation;
      animation.start();
      return () => animation.stop();
    }
    // Pilot P1: short spring settle (theme entrance.spring) with
    // the capped stagger as its delay — quick arrival, one soft
    // gel overshoot on transform; opacity clamps below.
    const animation = Animated.spring(progress, {
      toValue: 1,
      delay: essential ? 0 : delay,
      ...springConfig(theme.motion.entrance.spring),
    });
    entranceAnimation.current = animation;
    animation.start();
    return () => animation.stop();
    // Entrance runs once on mount; token/reduced changes don't replay it.
  }, []);
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [frozenGeometry.offset, 0],
  });
  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [frozenGeometry.scaleFrom, 1],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }, { scale }] }]}>
      {children}
    </Animated.View>
  );
}

interface FeedbackPulseProps {
  /**
   * Change this value to replay. "correct" settles (feedback
   * intent), "wrong" is a calm opacity settle with an amber seal
   * (Pilot P4: no shake anywhere in the answer session), "pop"
   * is the selection spring,
   * "celebration" is the reserved-ceiling spring (marco maior /
   * complete booklet). Pilot C B "day-close" is the N2 close:
   * 450ms timing settle at the feedback deviation, once per day.
   * Pilot A banner signals: "banner-correct" only fades (150ms,
   * delayed 60ms behind the option gesture — no simultaneous pop)
   * and "banner-wrong" stays static with an amber seal.
   */
  signal:
    | "correct"
    | "wrong"
    | "pop"
    | "day-close"
    | "celebration"
    | "banner-correct"
    | "banner-wrong"
    | null;
  /** Distinguishes repeated signals of the same kind. */
  signalKey?: string | number | undefined;
  /** Set false for decorative pops (badge, phase change). */
  haptic?: boolean | undefined;
  /** Stagger behind a parent gesture (achievement medal: 60ms). */
  delayMs?: number | undefined;
  children: ReactNode;
  style?: StyleProp<ViewStyle> | undefined;
}

/**
 * Feedback moment by intent (theory item 10). Reduced motion keeps
 * the meaning statically: wrong -> warning border overlay,
 * correct/pop/celebration -> static seal (children already carry
 * icon+text), with only a short opacity settle. Low-end is NOT
 * reduced (Pilot A): it keeps the meaning with a cheaper, shorter
 * timing settle instead of spring physics. Haptics from the
 * 4-token palette via the intent token.
 */
export function FeedbackPulse({
  signal,
  signalKey,
  haptic = true,
  delayMs = 0,
  children,
  style,
}: FeedbackPulseProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  const scale = useRef(new Animated.Value(1)).current;
  // Banner signals mount at their fade start so the first frame
  // never flashes fully opaque before the effect runs.
  const opacity = useRef(
    new Animated.Value(signal === "banner-correct" ? 0 : signal === "banner-wrong" ? 0.55 : 1),
  ).current;
  const first = useRef(true);
  // Identity of the gesture already played: a reduced/low-end
  // toggle mid-gesture settles the values instead of replaying
  // (or leaving scale/opacity stuck where the cleanup stopped
  // the animation).
  const playedRef = useRef<string | null>(null);
  const intent =
    signal === "wrong" || signal === "banner-wrong"
      ? "shake"
      : signal === "pop"
        ? "selection"
        : signal === "celebration"
          ? "celebration"
          : "feedback";
  const feedbackMotion = resolveMotion(theme.motion, intent, {
    reducedMotion: reduced,
    lowEnd,
  });
  useEffect(() => {
    if (!signal) {
      // Signal cleared mid-gesture: never leave scale/opacity
      // stuck at the interrupted value.
      playedRef.current = null;
      scale.setValue(1);
      opacity.setValue(1);
      return undefined;
    }
    const identity = [signal, String(signalKey ?? "")].join(":");
    if (playedRef.current === identity) {
      // Same gesture, only reduced/low-end changed: the cleanup
      // stopped the running animation, so settle both values
      // instead of replaying or sticking mid-gesture.
      scale.setValue(1);
      opacity.setValue(1);
      return undefined;
    }
    playedRef.current = identity;
    // Every new gesture starts from rest on BOTH values: a
    // scale gesture interrupted by an opacity-only signal (or
    // vice versa) must not inherit the stuck half.
    scale.setValue(1);
    opacity.setValue(1);
    if (first.current) {
      first.current = false;
      // A signal present on first mount is a real event (the banner
      // mounts because the answer was just graded), so still play it.
    }
    if (haptic && feedbackMotion.haptic) haptics(feedbackMotion.haptic);
    if (signal === "banner-wrong") {
      // Static banner: amber seal (overlay below) + icon/text carry
      // the meaning; only a brief opacity settle (Pilot P4).
      opacity.setValue(0.55);
      const fade = Animated.timing(opacity, {
        toValue: 1,
        duration: reduced ? feedbackMotion.durationMs : ANSWER_CHOREOGRAPHY.bannerFadeMs,
        easing: bezier(feedbackMotion.curve),
        useNativeDriver: true,
      });
      fade.start();
      return () => fade.stop();
    }
    if (signal === "banner-correct") {
      // Fade only, delayed behind the option pop/check so the
      // correct gesture reads as one motion (<=300ms), not four.
      opacity.setValue(0);
      const fade = Animated.timing(opacity, {
        toValue: 1,
        duration: reduced ? feedbackMotion.durationMs : ANSWER_CHOREOGRAPHY.bannerFadeMs,
        delay: reduced ? 0 : ANSWER_CHOREOGRAPHY.bannerDelayMs,
        easing: bezier(theme.motion.curve.decelerate),
        useNativeDriver: true,
      });
      fade.start();
      return () => fade.stop();
    }
    if (reduced) {
      // Static variant: brief opacity settle only; the border
      // overlay below (wrong) / seal+text (correct) carry meaning.
      opacity.setValue(0.55);
      const fade = Animated.timing(opacity, {
        toValue: 1,
        duration: feedbackMotion.durationMs,
        easing: bezier(feedbackMotion.curve),
        useNativeDriver: true,
      });
      fade.start();
      return () => fade.stop();
    }
    if (signal === "wrong") {
      // Pilot P4 calm error: opacity settle + amber seal below,
      // never a shake. Same grammar as banner-wrong.
      opacity.setValue(0.55);
      const fade = Animated.timing(opacity, {
        toValue: 1,
        duration: ANSWER_CHOREOGRAPHY.bannerFadeMs,
        delay: delayMs,
        easing: bezier(feedbackMotion.curve),
        useNativeDriver: true,
      });
      fade.start();
      return () => fade.stop();
    }
    // With a stagger delay the element rests at full size first;
    // the squash lands when the pop actually starts.
    const squash = (deviation: number) =>
      delayMs > 0
        ? [
            Animated.delay(delayMs),
            Animated.timing(scale, {
              toValue: 1 - deviation,
              duration: 0,
              useNativeDriver: true,
            }),
          ]
        : [];
    if (signal === "day-close") {
      // N2 day-close (Pilot C B): a 450ms timing settle at the
      // feedback deviation — longer than a correct answer, calmer
      // than the celebration ceiling. Low-end keeps the gesture at
      // 240ms with half the deviation; reduced already returned
      // above as fade + static seal/text. The deviation comes from
      // the theme's feedback token, so Minimalist closes flatter
      // with no component branch by theme id.
      const resolved = resolveCelebration("day-close", {
        reducedMotion: false,
        lowEnd,
      });
      const deviation = feedbackMotion.maxScaleDeviation * (lowEnd ? 0.5 : 1);
      if (delayMs === 0) scale.setValue(1 - deviation);
      const settle = Animated.sequence([
        ...squash(deviation),
        Animated.timing(scale, {
          toValue: 1 + deviation / 2,
          duration: resolved.durationMs * 0.6,
          easing: bezier(theme.motion.curve.decelerate),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: resolved.durationMs * 0.4,
          easing: bezier(theme.motion.curve.decelerate),
          useNativeDriver: true,
        }),
      ]);
      settle.start();
      return () => settle.stop();
    }
    if (delayMs === 0) scale.setValue(1 - feedbackMotion.maxScaleDeviation);
    if (lowEnd) {
      // Weak phone: short timing settle, half the travel, no spring.
      // Ceiling gestures cap at 240ms (a short settle with seal),
      // repeated feedback at 200ms — shortened, never erased.
      if (delayMs === 0) scale.setValue(1 - feedbackMotion.maxScaleDeviation / 2);
      const capMs = signal === "celebration" ? 240 : 200;
      const settle = Animated.sequence([
        ...squash(feedbackMotion.maxScaleDeviation / 2),
        Animated.timing(scale, {
          toValue: 1,
          duration: Math.min(feedbackMotion.durationMs, capMs),
          easing: bezier(theme.motion.curve.decelerate),
          useNativeDriver: true,
        }),
      ]);
      settle.start();
      return () => settle.stop();
    }
    const bounce = Animated.sequence([
      ...squash(feedbackMotion.maxScaleDeviation),
      Animated.spring(scale, {
        toValue: 1,
        ...springConfig(feedbackMotion.spring),
      }),
    ]);
    bounce.start();
    return () => bounce.stop();
    // feedbackMotion/theme are re-derived each render; the signal
    // identity is what replays the gesture. Reduced/low-end are
    // deps only so a mid-gesture toggle settles (guard above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal, signalKey, reduced, lowEnd]);
  const showAmberSeal = signal === "banner-wrong" || signal === "wrong";
  return (
    <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>
      {children}
      {showAmberSeal ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: theme.shape.large,
            borderWidth: 2,
            borderColor: theme.colors.warning,
          }}
        />
      ) : null}
    </Animated.View>
  );
}

/** Gentle looping float for empty-state icons; still under reduced motion. */
export function Float({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration: resolveMotion(theme.motion, "ambient", { reducedMotion: reduced }).durationMs,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration: resolveMotion(theme.motion, "ambient", { reducedMotion: reduced }).durationMs,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  return <Animated.View style={[style, { transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/**
 * Flashcard flip (flip intent): mount (or remount via key when
 * front/back swaps) rotates in around the vertical axis with
 * perspective. Pilot B: same gesture, same physics as the
 * expanded card — the theme's own flip curve, 320ms, subtle
 * scale dip. Reduced-motion variant: 80ms crossfade, no
 * rotation. Low-end KEEPS the rotation (meaning preserved) at
 * 240ms without the dip — it used to lose the turn entirely.
 */
export function FlipIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const flip = resolveFlipMotion(theme.motion, { reducedMotion: reduced, lowEnd });
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: flip.durationMs,
      easing: bezier(flip.curve),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Flip runs once on mount/remount-by-key.
  }, []);
  const rotateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: flip.crossfade ? ["0deg", "0deg"] : ["72deg", "0deg"],
  });
  const scale = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1, flip.dipScale, 1],
  });
  return (
    <Animated.View
      style={[
        style,
        { opacity: progress, transform: [{ perspective: 900 }, { rotateY }, { scale }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

interface CascadeEntranceProps {
  children: ReactNode;
  /** 0 = answer-key card, 1 = commentary/tutor behind it. */
  step?: 0 | 1;
  /**
   * In-memory once key: revisiting an already-seen explanation
   * in the same session renders settled instead of replaying
   * the cascade on every navigation back.
   */
  onceKey?: string | undefined;
  /** False renders settled (e.g. lesson already done on open). */
  animate?: boolean;
  style?: StyleProp<ViewStyle> | undefined;
}

const cascadeSeenKeys = new Set<string>();

/**
 * Explanation cascade entrance (Pilot B): content that mounts
 * because the student just acted (answer graded, lesson
 * completed) arrives 120ms behind the gesture, 240ms
 * decelerate with a 12dp rise, instead of mounting dry at full
 * height and shoving the screen. The card is touchable from
 * frame zero — the animation never blocks Continuar. Reduced:
 * 80ms fade, no delay/rise. Low-end: 180ms, rise 4, no stagger.
 */
export function CascadeEntrance({
  children,
  step = 0,
  onceKey,
  animate = true,
  style,
}: CascadeEntranceProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const [shouldAnimate] = useState(() => {
    if (!animate) return false;
    if (onceKey) {
      if (cascadeSeenKeys.has(onceKey)) return false;
      cascadeSeenKeys.add(onceKey);
    }
    return true;
  });
  const cascade = resolveCascadeEntrance(theme.motion, theme.id, {
    reducedMotion: reduced,
    lowEnd,
    step,
  });
  const progress = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;
  useEffect(() => {
    if (!shouldAnimate) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: cascade.durationMs,
      delay: cascade.delayMs,
      easing: bezier(cascade.curve),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Cascade runs once on mount; token changes don't replay it.
  }, []);
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [cascade.riseDp, 0],
  });
  return (
    <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

interface FadeThroughProps {
  /** Changing this key fades/slides the new content in (M3 fade-through). */
  swapKey: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle> | undefined;
}

/**
 * In-screen content swap (agenda day/week, filter/mode changes):
 * the incoming content settles from a partial-opacity floor with a
 * short rise instead of replacing the old content in one dry frame.
 * First mount renders settled (the screen entrance owns that
 * motion); only key changes animate. Interruptible: a new key
 * restarts from the floor, never queues.
 */
export function FadeThrough({ swapKey, children, style }: FadeThroughProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Minimalist signature: content swaps crossfade in place
  // (~150ms, zero displacement), reduced identical.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const progress = useRef(new Animated.Value(1)).current;
  const previousKey = useRef(swapKey);
  useEffect(() => {
    if (previousKey.current === swapKey) {
      // Interruption settle (QA MEDIUM): a theme/reduced/
      // low-end flip mid-fade re-runs this effect after the
      // cleanup stopped the animation; without settling,
      // the content stayed frozen dim forever. Same key =
      // land at rest, never replay.
      progress.stopAnimation();
      progress.setValue(1);
      return undefined;
    }
    previousKey.current = swapKey;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: minimalistSignature.active
        ? minimalistSignature.entryFadeMs
        : effectiveDurationMs(theme.motion.transition.fadeThroughMs, reduced),
      easing: bezier(
        minimalistSignature.active ? theme.motion.curve.standard : theme.motion.curve.decelerate,
      ),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [
    progress,
    swapKey,
    reduced,
    theme,
    minimalistSignature.active,
    minimalistSignature.entryFadeMs,
  ]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                // Sessão viva: 8px shared-axis fade-through shift.
                outputRange: [reduced || minimalistSignature.active ? 0 : 8, 0],
              }),
            },
          ],
        },
      ]}
    >
      {/* The fade-through is the one motion; row/card entrances
          inside must not cascade on top of it. */}
      <EntranceCascadeProvider suppressed>{children}</EntranceCascadeProvider>
    </Animated.View>
  );
}

/**
 * Tab scene interpolator (Pilot P2): overlapping crossfade only —
 * content fades in place, never slides; the droplet indicator is
 * the only traveller between tabs. Replaces the stock "shift"
 * preset (150ms, both scenes half-transparent mid-way = dry dip).
 * Ranges are pure logic in motion-logic (unit-tested for the
 * no-alpha-dip and no-travel properties); the previous scene stays
 * attached and opaque underneath while the incoming scene fades
 * in on top. Reduced motion: plain short crossfade.
 */
export function tabSceneStyleInterpolator(reducedMotion: boolean) {
  const ranges = tabSceneRanges(reducedMotion);
  // Clamp is load-bearing: progress is the tab-index distance, so
  // a scene two tabs away sits at ±2, outside the ±1 ranges.
  // Unclamped extrapolation drove opacity negative, letting the
  // frozen Praticar scene — setup summary bar included — show
  // through on distant tabs (Gabriel, 2026-12-28).
  return ({ current }: { current: { progress: Animated.Value } }) => ({
    sceneStyle: {
      opacity: current.progress.interpolate({
        inputRange: ranges.inputRange,
        outputRange: ranges.opacity,
        extrapolate: "clamp",
      }),
    },
  });
}
