/**
 * Result count-up rendering (Pilot E1): the counting hero and the
 * delta-row stagger, on the house RN Animated stack — no new
 * dependency, no Reanimated. Decisions (durations/curves per
 * theme voice, reduced vs low-end, celebration cap, stagger caps)
 * are pure in result-count-logic.ts; this file only renders them.
 *
 * Rules: the count never blocks or delays the next action
 * (buttons mount tappable at frame 1, nothing overlays them), any
 * touch on the surface settles it on the real value instantly via
 * the controller (the touch itself is never consumed), and it is
 * interruptible/unmount-safe. TalkBack never hears intermediates:
 * callers pass the hero a final-value accessibilityLabel (see
 * HeroCard), so the visual counting text stays out of the a11y
 * tree and the announced label is born final.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

import { useReducedMotion } from "./motion";
import {
  createResultCountController,
  resolveResultCount,
  resolveResultStagger,
  shouldEmitCountUpdate,
  type ResultCountController,
} from "./result-count-logic";
import { useLowEndMode, useTheme } from "./theme-context";

export type { ResultCountController };

/**
 * One settle switch per result surface: spread
 * `onTouchStartCapture={() => controller.settle()}` on the surface
 * root so a tap or scroll start lands the count on its final
 * value immediately, and pass the controller to the counting
 * hero. Capture-phase only observes; it never takes the touch.
 */
export function useResultCountController(): ResultCountController {
  return useMemo(() => createResultCountController(), []);
}

interface AnimatedResultCountProps {
  controller?: ResultCountController | undefined;
  /** A proportional celebration shares the surface (count caps). */
  celebration?: boolean | undefined;
  /** False renders settled (reopened result never replays). */
  animate?: boolean | undefined;
  /** Receives count progress 0..1; exactly 1 when settled/done. */
  children: (progress: number) => ReactNode;
}

/**
 * Drives one count progress for a result hero. The displayed
 * value state lives HERE, in the smallest subtree that shows it,
 * so per-frame updates re-render only the hero — never the whole
 * result screen (the weak-phone mitigation, with the 50ms text
 * throttle from the logic). Reduced motion renders the final
 * value directly (the hero entrance carries the <=80ms fade);
 * if reduced motion turns on mid-count, the count settles at
 * once. Voice/duration are captured at mount: a theme switch
 * mid-count does not restart the gesture.
 */
export function AnimatedResultCount({
  controller,
  celebration = false,
  animate = true,
  children,
}: AnimatedResultCountProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const [resolved] = useState(() =>
    resolveResultCount(theme.motion, theme.id, {
      reducedMotion,
      lowEnd,
      celebration,
      animate,
    }),
  );
  const [progress, setProgress] = useState(resolved.animate ? 0 : 1);
  const settledRef = useRef(!resolved.animate);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);

  const settle = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    animationRef.current?.stop();
    animationRef.current = null;
    setProgress(1);
  }, []);

  // Surface touch/scroll settles; a controller settled before this
  // hero mounted (touch raced the mount) settles it immediately.
  useEffect(() => {
    if (!controller) return;
    if (controller.isSettled()) settle();
    return controller.subscribe(settle);
  }, [controller, settle]);

  // Reduced motion arriving late (system setting read is async)
  // must not leave a count running against the user's setting.
  useEffect(() => {
    if (reducedMotion) settle();
  }, [reducedMotion, settle]);

  useEffect(() => {
    if (!resolved.animate || settledRef.current) return;
    const value = new Animated.Value(0);
    let lastEmitMs = 0;
    const listenerId = value.addListener(({ value: current }) => {
      const nowMs = Date.now();
      if (
        shouldEmitCountUpdate({
          lastEmitMs,
          nowMs,
          intervalMs: resolved.updateIntervalMs,
          progress: current,
        })
      ) {
        lastEmitMs = nowMs;
        setProgress(Math.min(1, Math.max(0, current)));
      }
    });
    const animation = Animated.timing(value, {
      toValue: 1,
      duration: resolved.durationMs,
      easing: Easing.bezier(
        resolved.curve[0],
        resolved.curve[1],
        resolved.curve[2],
        resolved.curve[3],
      ),
      // Text updates ride the JS thread by nature; the throttle
      // above bounds them (16ms capable / 50ms weak).
      useNativeDriver: false,
    });
    animationRef.current = animation;
    animation.start(({ finished }) => {
      if (finished && !settledRef.current) {
        settledRef.current = true;
        setProgress(1);
      }
    });
    return () => {
      animation.stop();
      value.removeListener(listenerId);
      if (animationRef.current === animation) animationRef.current = null;
    };
    // Runs once on mount; resolved is captured at first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <>{children(progress)}</>;
}

interface ResultDeltaEntranceProps {
  /** Row position; stagger delay caps per the logic. */
  index: number;
  /** False renders settled (reopened result never replays). */
  animate?: boolean | undefined;
  children: ReactNode;
  style?: StyleProp<ViewStyle> | undefined;
}

/**
 * One delta/area row entering behind the score: house stagger
 * (30ms, capped), native-driver opacity/translateY only, content
 * accessible and tappable from mount — the entrance is visual,
 * it never gates reading or touch. Low-end renders settled;
 * reduced is a <=80ms fade with no delay/rise. Reduced motion
 * turning on mid-stagger lands the row visible at once.
 */
export function ResultDeltaEntrance({
  index,
  animate = true,
  children,
  style,
}: ResultDeltaEntranceProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const [resolved] = useState(() =>
    resolveResultStagger(theme.motion, theme.id, {
      index,
      reducedMotion,
      lowEnd,
      animate,
    }),
  );
  const progress = useRef(new Animated.Value(resolved.settled ? 1 : 0)).current;
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const [initialReducedMotion] = useState(reducedMotion);

  useEffect(() => {
    if (resolved.settled) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: resolved.durationMs,
      delay: resolved.delayMs,
      easing: Easing.bezier(
        resolved.curve[0],
        resolved.curve[1],
        resolved.curve[2],
        resolved.curve[3],
      ),
      useNativeDriver: true,
    });
    animationRef.current = animation;
    animation.start();
    return () => {
      animation.stop();
      if (animationRef.current === animation) animationRef.current = null;
    };
    // Entrance runs once on mount; resolved is captured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Only a mid-stagger switch to reduced lands the row at once;
    // reduced from the start keeps its resolved <=80ms fade.
    if (!reducedMotion || initialReducedMotion || resolved.settled) return;
    animationRef.current?.stop();
    animationRef.current = null;
    progress.setValue(1);
  }, [reducedMotion, initialReducedMotion, resolved.settled, progress]);

  const opacity =
    resolved.fadeFraction < 1
      ? progress.interpolate({
          inputRange: [0, resolved.fadeFraction, 1],
          outputRange: [0, 1, 1],
        })
      : progress;
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [resolved.riseDp, 0],
  });
  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}
