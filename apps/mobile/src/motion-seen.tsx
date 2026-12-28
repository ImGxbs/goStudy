/**
 * Pilot B learning motion, rendered side: progress bars that
 * animate from the last-seen value and the week day that lights
 * up once. Decisions are pure (motion-logic), persistence is
 * device-local schema_meta (motion-seen-service, never exported).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

import { resolveMotion, seenValueDecision, type MotionSeenState } from "./motion-logic";
import {
  loadMotionSeen,
  peekMotionSeen,
  recordLitDay,
  recordSeenValue,
} from "./motion-seen-service";
import { FeedbackPulse, useReducedMotion } from "./motion";
import { useLowEndMode, useTheme } from "./theme-context";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

/**
 * Animated bar fraction. Without a seenKey this is the legacy
 * behavior: settled on mount, spring/timing when the value
 * changes while mounted. With a seenKey, a real increase since
 * the last visit animates from the last-seen value once (500ms
 * decelerate, low-end 300ms, reduced settled), then records the
 * new value as seen — decreases and repeats never animate.
 */
export function useSeenBarValue(seenKey: string | undefined, value: number): Animated.Value {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const clamped = clamp01(value);
  const mountValue = useRef(clamped).current;
  const [initial] = useState(() => {
    if (!seenKey) return clamped;
    const seen = peekMotionSeen();
    if (!seen) return clamped;
    const decision = seenValueDecision(seen.values[seenKey] ?? null, clamped, {
      reducedMotion: reduced,
      lowEnd,
      longMs: theme.motion.duration.longMs,
    });
    return decision.animateFrom ?? clamped;
  });
  const animated = useRef(new Animated.Value(initial)).current;
  const settled = useRef(clamped);
  const decided = useRef(false);

  // Mount decision: animate from last seen exactly once. Warm
  // cache decides before first paint (initial value above); a
  // cold cache decides when the load lands and still animates.
  useEffect(() => {
    if (!seenKey || decided.current) return;
    let alive = true;
    const decide = (state: MotionSeenState) => {
      if (!alive || decided.current) return;
      decided.current = true;
      const decision = seenValueDecision(state.values[seenKey] ?? null, mountValue, {
        reducedMotion: reduced,
        lowEnd,
        longMs: theme.motion.duration.longMs,
      });
      if (decision.animateFrom === null) {
        recordSeenValue(seenKey, mountValue);
        return;
      }
      animated.setValue(decision.animateFrom);
      const curve = theme.motion.curve.decelerate;
      const animation = Animated.timing(animated, {
        toValue: mountValue,
        duration: decision.durationMs,
        easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
        useNativeDriver: true,
      });
      animation.start(({ finished }) => {
        if (finished) recordSeenValue(seenKey, mountValue);
      });
    };
    const seen = peekMotionSeen();
    if (seen) decide(seen);
    else void loadMotionSeen().then(decide);
    return () => {
      alive = false;
      // Leaving mid-animation still counts as seen: no replay.
      if (decided.current) recordSeenValue(seenKey, mountValue);
    };
    // Mount-only decision; later value changes ride the effect below.
  }, []);

  // Live value changes while mounted keep the legacy settle, and
  // update the seen record so the same gain never re-animates.
  useEffect(() => {
    if (settled.current === clamped) return;
    settled.current = clamped;
    if (seenKey) recordSeenValue(seenKey, clamped);
    // Legacy settle, unchanged: reduced/low-end short timing,
    // otherwise the card spring.
    const cardMotion = resolveMotion(theme.motion, "card", {
      reducedMotion: reduced || lowEnd,
      lowEnd,
    });
    const animation =
      reduced || lowEnd
        ? Animated.timing(animated, {
            toValue: clamped,
            duration: cardMotion.durationMs,
            useNativeDriver: true,
          })
        : Animated.spring(animated, {
            toValue: clamped,
            ...cardMotion.spring,
            useNativeDriver: true,
          });
    animation.start();
    return () => animation.stop();
  }, [animated, clamped, lowEnd, reduced, seenKey, theme]);

  return animated;
}

interface LightUpOnceProps {
  /** Date key of the day this dot represents. */
  dateKey: string;
  /** True only for today already done — the gain to light up. */
  active: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle> | undefined;
}

/**
 * Week day lights up once (Pilot B): when today became done
 * since the last visit, the dot pops (feedback spring, token
 * deviation cap) with the check fading in over 300ms, exactly
 * once per date, then stays static forever that day. Reduced:
 * static dot + check. Low-end: 150ms fade, no pop. A missed day
 * never animates — no guilt motion.
 */
export function LightUpOnce({ dateKey, active, children, style }: LightUpOnceProps) {
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const [lighting, setLighting] = useState(() => {
    if (!active || reduced) return false;
    const seen = peekMotionSeen();
    return seen !== null && !seen.litDays.includes(dateKey);
  });
  const decided = useRef(false);
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active || decided.current) return;
    let alive = true;
    const decide = (state: MotionSeenState) => {
      if (!alive || decided.current) return;
      decided.current = true;
      if (state.litDays.includes(dateKey)) return;
      recordLitDay(dateKey);
      if (!reduced) setLighting(true);
    };
    const seen = peekMotionSeen();
    if (seen) decide(seen);
    else void loadMotionSeen().then(decide);
    return () => {
      alive = false;
    };
    // Once per mount/date; the persisted record guards replays.
  }, [active, dateKey, reduced]);

  useEffect(() => {
    if (!lighting) return;
    opacity.setValue(0.35);
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: lowEnd ? 150 : 300,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [lighting, lowEnd, opacity]);

  if (!lighting) return <>{children}</>;
  return (
    <Animated.View style={[style, { opacity }]}>
      {lowEnd ? (
        children
      ) : (
        <FeedbackPulse signal="pop" signalKey={dateKey} haptic={false}>
          {children}
        </FeedbackPulse>
      )}
    </Animated.View>
  );
}
