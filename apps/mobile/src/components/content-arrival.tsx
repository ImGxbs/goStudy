/**
 * Content arrival wrapper (Pilot C4): content that replaces a
 * visible skeleton fades in — hero/first block first, cards one
 * short delay behind (see content-arrival-logic for the exact
 * per-theme/degradation table). Opacity only on the native
 * driver: no rise, no scale, no layout shift, interactive from
 * the first frame (pointerEvents untouched), and no accessible
 * event — TalkBack hears the one "loading" announcement leave
 * and nothing new; focus never moves. Error/empty surfaces use
 * the same wrapper: whatever replaces the skeleton arrives the
 * same way.
 *
 * The fade exists only when the surface's explicit signal says
 * a skeleton was visible. Warm cache / cold hub / a load that
 * beat the DelayedSkeleton delay render settled, exactly as
 * before. The decision is frozen at mount, so later data
 * updates and section switches never replay it; the signal is
 * consumed on mount (and expires unclaimed) so a remount
 * without a skeleton stays settled.
 */
import { Children, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, View, type StyleProp, type ViewStyle } from "react-native";

import { useReducedMotion } from "../motion";
import { useLowEndMode, useTheme } from "../theme-context";
import {
  arrivalSignalConsume,
  arrivalSignalInitial,
  arrivalSignalOnLoadingChange,
  arrivalSignalOnSkeletonVisible,
  resolveContentArrival,
  type ArrivalSignalState,
  type ContentArrivalStep,
} from "./content-arrival-logic";

export interface ContentArrivalSignal {
  /** Content is mounting right after a visible skeleton. */
  arrivedFromSkeleton: boolean;
  /** Claim the arrival; idempotent across the two steps. */
  consume: () => void;
}

/** Unclaimed arrivals expire: a later remount must not replay. */
const ARRIVAL_EXPIRY_MS = 1000;

/**
 * Explicit per-surface signal. `loading` is the exact condition
 * under which the surface renders its skeleton branch. For
 * DelayedSkeleton surfaces pass `visibleAfterMs` (the skeleton
 * delay): a load that lands before it never arms the fade,
 * matching the placeholder never appearing.
 */
export function useContentArrivalSignal(
  loading: boolean,
  options?: { visibleAfterMs?: number },
): ContentArrivalSignal {
  const visibleAfterMs = options?.visibleAfterMs ?? 0;
  const immediatelyVisible = visibleAfterMs <= 0;
  const [state, setState] = useState<ArrivalSignalState>(() =>
    arrivalSignalInitial(loading, immediatelyVisible),
  );
  const [previousLoading, setPreviousLoading] = useState(loading);
  if (loading !== previousLoading) {
    setPreviousLoading(loading);
    setState((current) => arrivalSignalOnLoadingChange(current, loading, immediatelyVisible));
  }
  useEffect(() => {
    if (!loading || immediatelyVisible) return;
    const timer = setTimeout(() => {
      setState((current) => arrivalSignalOnSkeletonVisible(current));
    }, visibleAfterMs);
    return () => clearTimeout(timer);
  }, [loading, immediatelyVisible, visibleAfterMs]);
  const arrived = state.phase === "arrived";
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => {
      setState((current) => arrivalSignalConsume(current));
    }, ARRIVAL_EXPIRY_MS);
    return () => clearTimeout(timer);
  }, [arrived]);
  const consume = useCallback(() => {
    setState((current) => arrivalSignalConsume(current));
  }, []);
  return useMemo(() => ({ arrivedFromSkeleton: arrived, consume }), [arrived, consume]);
}

interface ContentArrivalProps {
  signal: ContentArrivalSignal;
  /** 0 = hero/first block, 1 = cards/navigation behind it. */
  step?: ContentArrivalStep;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function ContentArrival({ signal, step = 0, style, children }: ContentArrivalProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Frozen at mount: arrival is once per skeleton, and theme or
  // constraint changes mid-fade never restart or replay it.
  const [decision] = useState(() =>
    resolveContentArrival(theme.motion, theme.id, {
      skeletonVisible: signal.arrivedFromSkeleton,
      reducedMotion,
      lowEnd,
      step,
    }),
  );
  const opacity = useRef(new Animated.Value(decision.animate ? 0 : 1)).current;
  const consume = signal.consume;
  useEffect(() => {
    if (!decision.animate) return;
    consume();
    const fade =
      decision.spring !== null
        ? Animated.spring(opacity, {
            toValue: 1,
            ...decision.spring,
            useNativeDriver: true,
          })
        : Animated.timing(opacity, {
            toValue: 1,
            duration: decision.durationMs ?? 0,
            easing: Easing.bezier(
              decision.curve[0],
              decision.curve[1],
              decision.curve[2],
              decision.curve[3],
            ),
            useNativeDriver: true,
          });
    const animation =
      decision.delayMs > 0 ? Animated.sequence([Animated.delay(decision.delayMs), fade]) : fade;
    animation.start();
    return () => animation.stop();
    // Decision/opacity/consume are mount-stable: runs once.
  }, [consume, decision, opacity]);
  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}

interface ContentArrivalStackProps {
  signal: ContentArrivalSignal;
  /** The stack gap the children already had; preserved exactly. */
  gap: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * Two-step arrival for a column stack: the first block is the
 * hero step, everything behind it is the cards step, grouped
 * with the same gap so spacing never shifts. A single block
 * (a deep section rendering one component) fades as the hero
 * step. The wrapper structure is stable whether or not the
 * fade armed, so settled content never remounts.
 */
export function ContentArrivalStack({ signal, gap, style, children }: ContentArrivalStackProps) {
  const items = Children.toArray(children);
  if (items.length <= 1) {
    return (
      <ContentArrival signal={signal} step={0} style={style}>
        {items}
      </ContentArrival>
    );
  }
  return (
    <View style={[style, { gap }]}>
      <ContentArrival signal={signal} step={0}>
        {items[0]}
      </ContentArrival>
      <ContentArrival signal={signal} step={1} style={{ gap }}>
        {items.slice(1)}
      </ContentArrival>
    </View>
  );
}
