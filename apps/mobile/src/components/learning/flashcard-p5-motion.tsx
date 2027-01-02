/**
 * Pilot P5 presentational wrappers for the inline review card:
 * the visible pile behind the compact card, the true flip when
 * "Virar cartão" is tapped (front turns away, back only exists
 * past profile — the answer is never in the tree during the
 * attempt), the next card born from the pile, and the grade
 * cascade. The expanded card wires the same decisions from
 * flashcard-p5-motion-logic directly.
 *
 * Animated native-driver transform/opacity only (OTA-safe, no
 * new dependency), interruptible (a new reveal/card retargets
 * from the current value, timers always cleaned), and pure
 * crossfade under reduced motion. Nothing here blocks touch:
 * grade buttons are pressable from their first fade frame.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { bezierTimeForProgress } from "../../motion-logic";
import { useTheme } from "../../theme-context";
import { stackLayer, stackPeekCount } from "./card-stack-logic";
import {
  P5_GRADE_ARM_MIN_MS,
  p5GradeCascadeDelayMs,
  type FlashcardP5Motion,
} from "./flashcard-p5-motion-logic";

function bezier(curve: FlashcardP5Motion["flipCurve"], theme: ReturnType<typeof useTheme>) {
  const points = theme.motion.curve[curve];
  return Easing.bezier(points[0], points[1], points[2], points[3]);
}

/**
 * Visible pile behind the compact review card: the next cards
 * peek scaled/offset/rotated (same geometry as the expanded
 * pile), blank neutral surfaces — front-only by construction,
 * hidden from TalkBack, never an answer. Low-end shows one
 * peek; the last card shows none.
 */
export function P5CompactStack({
  remainingAfterTop,
  lowEnd,
  children,
}: {
  remainingAfterTop: number;
  lowEnd: boolean;
  children: ReactNode;
}) {
  const theme = useTheme();
  const peekCount = Math.min(stackPeekCount(remainingAfterTop), lowEnd ? 1 : 2);
  const peekStyle = (depth: number): ViewStyle => {
    const layer = stackLayer(depth);
    return {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 18,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.colors.outlineVariant,
      backgroundColor: theme.colors.surfaceContainerLow,
      opacity: layer.opacity,
      transform: [
        { translateY: layer.translateY },
        { scale: layer.scale },
        { rotate: `${layer.rotateDeg}deg` },
      ],
    };
  };
  return (
    <View style={{ paddingBottom: peekCount > 0 ? 18 : 0 }}>
      {peekCount >= 2 ? (
        <View
          testID="flashcard-stack-peek-2"
          style={peekStyle(2)}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : null}
      {peekCount >= 1 ? (
        <View
          testID="flashcard-stack-peek-1"
          style={peekStyle(1)}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : null}
      {children}
    </View>
  );
}

/**
 * Inline card face + entrance. Mount (new card, front only):
 * born from the pile — rises/scales/fades into place, or a
 * plain crossfade when reduced. Reveal: one continuous
 * perspective turn on the theme flip curve; the back node is
 * mounted only as the card crosses profile, with darkening +
 * light edge peaking edge-on and zero at rest. Reversing the
 * reveal mid-turn retargets from the current angle.
 */
export function P5InlineCard({
  revealed,
  motion,
  front,
  back,
  style,
}: {
  revealed: boolean;
  motion: FlashcardP5Motion;
  front: ReactNode;
  back: ReactNode;
  style?: StyleProp<ViewStyle> | undefined;
}) {
  const theme = useTheme();
  const [face, setFace] = useState<"front" | "back">(revealed ? "back" : "front");
  const born = useRef(new Animated.Value(0)).current;
  const flip = useRef(new Animated.Value(revealed ? 1 : 0)).current;
  const flipValue = useRef(revealed ? 1 : 0);
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstReveal = useRef(true);

  useEffect(() => {
    const id = flip.addListener(({ value }) => {
      flipValue.current = value;
    });
    return () => flip.removeListener(id);
  }, [flip]);

  // Born from the pile on mount (the caller keys this by card
  // id, so each next card is a fresh mount, front only).
  useEffect(() => {
    const animation = Animated.timing(born, {
      toValue: 1,
      duration: motion.nextBornMs,
      easing: bezier(motion.expandCurve, theme),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Mount only: motion/theme changes do not replay the birth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (firstReveal.current) {
      firstReveal.current = false;
      return undefined;
    }
    const to = revealed ? 1 : 0;
    const from = flipValue.current;
    const distance = Math.abs(to - from);
    if (distance <= 0.001) {
      setFace(revealed ? "back" : "front");
      return undefined;
    }
    const durationMs = Math.max(1, motion.flipMs * distance);
    if (swapTimer.current) clearTimeout(swapTimer.current);
    // Swap faces exactly at profile; before it the back node
    // does not exist in the tree (attempt cannot leak).
    const crossesProfile = (from - 0.5) * (to - 0.5) < 0;
    if (crossesProfile) {
      // The flip curve is eased, so profile is crossed before
      // the linear midpoint: invert the bezier (same as the
      // expanded card) or the front rides mirrored past edge-on
      // and the reduced crossfade swaps at nonzero opacity.
      const easedFraction = (0.5 - from) / (to - from);
      const swapMs =
        durationMs * bezierTimeForProgress(theme.motion.curve[motion.flipCurve], easedFraction);
      swapTimer.current = setTimeout(() => {
        swapTimer.current = null;
        setFace(revealed ? "back" : "front");
      }, swapMs);
    }
    const animation = Animated.timing(flip, {
      toValue: to,
      duration: durationMs,
      easing: bezier(motion.flipCurve, theme),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setFace(revealed ? "back" : "front");
    });
    return () => {
      animation.stop();
      if (swapTimer.current) clearTimeout(swapTimer.current);
      swapTimer.current = null;
    };
    // motion/theme are re-derived per render; reveal is the gesture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);

  const crossfade = motion.flipCrossfade;
  const rotateY = flip.interpolate({
    inputRange: [0, 0.499, 0.501, 1],
    outputRange: crossfade
      ? ["0deg", "0deg", "0deg", "0deg"]
      : ["0deg", "89.8deg", "-89.8deg", "0deg"],
  });
  const flipOpacity = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: crossfade ? [1, 0, 1] : [1, 1, 1],
  });
  const darken = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, motion.darkenPeak, 0],
  });
  const lightEdge = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, motion.lightEdgePeak, 0],
  });
  const bornOpacity = born.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const bornTranslateY = born.interpolate({
    inputRange: [0, 1],
    outputRange: [crossfade ? 0 : 14, 0],
  });
  const bornScale = born.interpolate({
    inputRange: [0, 1],
    outputRange: [crossfade ? 1 : 0.96, 1],
  });
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: Animated.multiply(bornOpacity, flipOpacity),
          transform: [
            { perspective: motion.perspective },
            { translateY: bornTranslateY },
            { scale: bornScale },
            { rotateY },
          ],
        },
      ]}
    >
      {face === "back" ? back : front}
      {/* Turn shading: zero on both faces, peak edge-on. */}
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "#000000", opacity: darken, borderRadius: theme.shape.card },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: "50%",
          width: 3,
          marginLeft: -1.5,
          backgroundColor: "#FFFFFF",
          opacity: lightEdge,
        }}
      />
    </Animated.View>
  );
}

/**
 * One grade button in the cascade: rises/fades in behind its
 * predecessors (delay by position), pressable throughout.
 * Reduced motion: plain fade, no rise, no stagger.
 */
export function P5GradeCascadeItem({
  index,
  motion,
  baseDelayMs = 0,
  style,
  children,
}: {
  index: number;
  motion: FlashcardP5Motion;
  /** Wait for the flip to land before the cascade starts. */
  baseDelayMs?: number;
  style?: StyleProp<ViewStyle> | undefined;
  children: ReactNode;
}) {
  const theme = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  // Abuse guard: a double-tap on "Virar cartão" must not land
  // on a grade button that replaced it — touches arm only as
  // each button's cascade starts, and never sooner than
  // P5_GRADE_ARM_MIN_MS after mount: reduced motion mounts the
  // grades with no base delay, so without the floor the second
  // tap of the flip double-tap would grade the card unseen.
  // (TalkBack still reaches them throughout.)
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const delay = baseDelayMs + p5GradeCascadeDelayMs(index, motion);
    const armTimer = setTimeout(() => setArmed(true), Math.max(delay, P5_GRADE_ARM_MIN_MS));
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: motion.gradeCascadeMs,
      delay,
      easing: bezier(motion.expandCurve, theme),
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
      clearTimeout(armTimer);
    };
    // Mount is the cascade (caller keys by card + revealed).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      pointerEvents={armed ? "auto" : "none"}
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [motion.gradeCascadeRiseDp, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
