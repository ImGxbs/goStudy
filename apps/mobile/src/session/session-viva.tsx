/**
 * Sessão viva (UI direction B) session components: stroke-drawn
 * check, green glow sweep, Verify→Continue morphing pill, question
 * swap (exit rotation + ≤4 stagger, next tap never waits), delayed
 * static skeleton and the contained milestone celebration.
 *
 * All animation is React Native Animated on the native driver
 * (transform/opacity only, sampled at the panel refresh rate —
 * 60/90/120/144Hz identical feel), interruptible, and collapses
 * under reduced motion / low-end. Hooks are unconditional.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, type ColorValue } from "react-native";
import { Text } from "../components/app-text";
import { useTranslation } from "react-i18next";

import { FeedbackPulse, usePressMotion, useReducedMotion } from "../motion";
import { resolveMotion } from "../motion-logic";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { AppButton, type ButtonVariant } from "../components/app-button";
import { Icon, type IconName } from "../components/icon";
import { QUESTION_SWAP, SKELETON_DELAY_MS, questionStaggerDelayMs } from "./session-viva-logic";

/* Stroke-drawn check ------------------------------------------------ */

/**
 * Check drawn as two strokes in sequence (short leg, then long leg)
 * with a spring settle — no SVG dependency, native-driver scaleX
 * with a left transform origin per segment. Reduced motion renders
 * the finished check immediately; meaning is never motion-only
 * (callers pair it with text).
 */
export function DrawnCheck({
  size = 28,
  color,
  signalKey,
}: {
  size?: number;
  color: ColorValue;
  signalKey?: string | number | undefined;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Pilot A: low-end keeps the drawn check (meaning), just faster
  // and without spring physics; only reduced renders it static.
  const reduced = reducedMotion;
  const legA = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const legB = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) {
      legA.setValue(1);
      legB.setValue(1);
      pop.setValue(1);
      return;
    }
    legA.setValue(0);
    legB.setValue(0);
    pop.setValue(0.85);
    const feedbackMotion = resolveMotion(theme.motion, "feedback", {
      reducedMotion: reduced,
    });
    const drawMs = lowEnd ? 200 : feedbackMotion.durationMs;
    const decelerate = Easing.bezier(
      theme.motion.curve.decelerate[0],
      theme.motion.curve.decelerate[1],
      theme.motion.curve.decelerate[2],
      theme.motion.curve.decelerate[3],
    );
    const animation = Animated.parallel([
      Animated.sequence([
        Animated.timing(legA, {
          toValue: 1,
          duration: drawMs * 0.35,
          easing: decelerate,
          useNativeDriver: true,
        }),
        Animated.timing(legB, {
          toValue: 1,
          duration: drawMs * 0.65,
          easing: decelerate,
          useNativeDriver: true,
        }),
      ]),
      lowEnd
        ? Animated.timing(pop, {
            toValue: 1,
            duration: drawMs,
            easing: decelerate,
            useNativeDriver: true,
          })
        : Animated.spring(pop, {
            toValue: 1,
            ...feedbackMotion.spring,
            useNativeDriver: true,
          }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [legA, legB, lowEnd, pop, reduced, signalKey, theme]);
  const unit = size / 28;
  const stroke = Math.max(3, 3.4 * unit);
  const segment = (
    progress: Animated.Value,
    left: number,
    top: number,
    width: number,
    rotate: string,
  ) => (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: left * unit,
        top: top * unit,
        width: width * unit,
        height: stroke,
        borderRadius: stroke / 2,
        backgroundColor: color,
        transformOrigin: "0% 50%",
        transform: [{ rotate }, { scaleX: progress }],
      }}
    />
  );
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, transform: [{ scale: pop }] }}
    >
      {/* Polyline (4,14) -> (11,21) -> (24,6) in a 28 box. */}
      {segment(legA, 4, 12.5, 10, "45deg")}
      {segment(legB, 11, 19.5, 20, "-49deg")}
    </Animated.View>
  );
}

/* Green glow sweep -------------------------------------------------- */

/**
 * One soft light sweep across the correct row. Pilot A: it rides
 * the feedback token (300ms, repeated) — the celebration token
 * (520ms, rare) no longer leaks into every correct answer.
 * Decorative only; skipped on weak/reduced devices (the pop +
 * drawn check carry the meaning there).
 */
export function GlowSweep({
  color,
  signalKey,
}: {
  color: ColorValue;
  signalKey?: string | number | undefined;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const [width, setWidth] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || width === 0) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: resolveMotion(theme.motion, "feedback", { reducedMotion: reducedMotion })
        .durationMs,
      easing: Easing.bezier(
        theme.motion.curve.decelerate[0],
        theme.motion.curve.decelerate[1],
        theme.motion.curve.decelerate[2],
        theme.motion.curve.decelerate[3],
      ),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced, reducedMotion, signalKey, theme, width]);
  if (reduced) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={StyleSheet.absoluteFill}
    >
      <Animated.View
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          width: Math.max(64, width * 0.45),
          backgroundColor: color,
          opacity: progress.interpolate({
            inputRange: [0, 0.25, 1],
            outputRange: [0, 0.16, 0],
          }),
          transform: [
            {
              translateX: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [-width * 0.5, width],
              }),
            },
            { skewX: "-18deg" },
          ],
        }}
      />
    </View>
  );
}

/* Verify → Continue morphing pill ----------------------------------- */

interface MorphingActionPillProps {
  /** Changing this morphs the pill (label/icon/variant swap in place). */
  morphKey: string;
  label: string;
  icon?: IconName | undefined;
  variant?: ButtonVariant | undefined;
  busy?: boolean | undefined;
  disabled?: boolean | undefined;
  onPress: () => void;
}

/**
 * One pill for Verify → Continue (and Confirm → Next/Finish): the
 * same surface morphs in place with a spring settle + fade-through
 * instead of one button vanishing and another appearing elsewhere.
 * The morph never disables or delays the tap — the next action is
 * pressable in the same frame the feedback lands.
 */
export function MorphingActionPill({
  morphKey,
  label,
  icon,
  variant = "primary",
  busy = false,
  disabled = false,
  onPress,
}: MorphingActionPillProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const scale = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const previousKey = useRef(morphKey);
  useEffect(() => {
    if (previousKey.current === morphKey) return;
    previousKey.current = morphKey;
    if (reduced) return;
    scale.setValue(0.96);
    fade.setValue(0.35);
    const animation = Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        ...resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).spring,
        useNativeDriver: true,
      }),
      Animated.timing(fade, {
        toValue: 1,
        duration: resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).durationMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [fade, morphKey, reduced, scale]);
  return (
    <Animated.View style={{ opacity: fade, transform: [{ scale }] }}>
      <AppButton
        label={label}
        icon={icon}
        variant={variant}
        busy={busy}
        disabled={disabled}
        onPress={onPress}
      />
    </Animated.View>
  );
}

/* Between questions ------------------------------------------------- */

interface QuestionSwapProps {
  /** Question identity; changing it swaps with exit/enter motion. */
  swapKey: string;
  /** At most 4 staggered blocks (stem, options, feedback, action). */
  items: ReactNode[];
  /**
   * Figure-dense/long question (COTUCA reload audit 2026-12-26):
   * the exiting overlay re-mounts the previous question whole, so
   * a heavy question on either side of the swap would double the
   * mounted RichImages/bitmaps during the transition. Heavy swaps
   * are instant, like reduced motion.
   */
  heavy?: boolean;
}

/**
 * Answered card exits with a slight rotation while the next enters
 * with a ≤4-item stagger. The exiting copy is a non-interactive
 * overlay: the new question is mounted and tappable immediately —
 * animation never gates the next tap. Progress bar and action pill
 * live outside this swap and persist. Reduced/low-end: instant.
 */
export function QuestionSwap({ swapKey, items, heavy = false }: QuestionSwapProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd || heavy;
  const [exiting, setExiting] = useState<{ key: string; items: ReactNode[] } | null>(null);
  const previousRef = useRef<{ key: string; items: ReactNode[]; heavy: boolean }>({
    key: swapKey,
    items,
    heavy,
  });
  const enter = useRef(new Animated.Value(1)).current;
  const exit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = { key: swapKey, items, heavy };
    if (previous.key === swapKey || reduced || previous.heavy) {
      setExiting(null);
      return;
    }
    setExiting(previous);
    enter.setValue(0);
    exit.setValue(0);
    const animation = Animated.parallel([
      Animated.timing(enter, {
        toValue: 1,
        duration: resolveMotion(theme.motion, "card", { reducedMotion: reduced }).durationMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(exit, {
        toValue: 1,
        duration: resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).durationMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setExiting(null);
    });
    // Safety: an interrupted animation must never leave the exiting
    // copy mounted (it duplicates every image of the old question).
    const safety = setTimeout(() => setExiting(null), 600);
    return () => {
      animation.stop();
      clearTimeout(safety);
    };
    // items identity changes every render; only swapKey drives motion.
  }, [swapKey, reduced]);
  const renderItems = (blocks: ReactNode[], animated: boolean) =>
    blocks.slice(0, QUESTION_SWAP.maxStaggerItems).map((item, index) => {
      if (!animated || reduced) return <View key={index}>{item}</View>;
      const delay =
        questionStaggerDelayMs(index, false) /
        resolveMotion(theme.motion, "card", { reducedMotion: reduced }).durationMs;
      const progress = enter.interpolate({
        inputRange: [delay, Math.min(1, delay + 0.75)],
        outputRange: [0, 1],
        extrapolate: "clamp",
      });
      return (
        <Animated.View
          key={index}
          style={{
            opacity: progress,
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [QUESTION_SWAP.enterTranslateY, 0],
                }),
              },
              {
                rotate: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [`${QUESTION_SWAP.enterRotateDeg}deg`, "0deg"],
                }),
              },
            ],
          }}
        >
          {item}
        </Animated.View>
      );
    });
  return (
    <View>
      <View style={{ gap: 16 }}>{renderItems(items, true)}</View>
      {exiting && !reduced ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            gap: 16,
            opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
            transform: [
              {
                rotate: exit.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0deg", `${QUESTION_SWAP.exitRotateDeg}deg`],
                }),
              },
              {
                translateY: exit.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -8],
                }),
              },
            ],
          }}
        >
          {exiting.items.slice(0, QUESTION_SWAP.maxStaggerItems).map((item, index) => (
            <View key={index}>{item}</View>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

/* Delayed static skeleton ------------------------------------------- */

/**
 * Skeleton only after ~250ms, static geometry, no shimmer (weak
 * devices and calm alike). Before the delay it reserves the same
 * height empty, so fast loads never flash a placeholder and slow
 * loads never jump.
 */
export function DelayedSkeleton({ rows = 3 }: { rows?: number }) {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  const widths = ["72%", "48%", "88%", "60%"] as const;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: theme.spacing.sm, minHeight: rows * 22 + (rows - 1) * theme.spacing.sm }}
    >
      {visible
        ? Array.from({ length: rows }, (_, index) => (
            <View
              key={index}
              style={{
                height: 22,
                width: widths[index % widths.length],
                borderRadius: theme.shape.medium,
                backgroundColor: theme.colors.surfaceVariant,
              }}
            />
          ))
        : null}
    </View>
  );
}

/* Milestone celebration --------------------------------------------- */

/**
 * Contained, skippable celebration banner (Pilot C B): one banner
 * with a drawn check and a dismiss target — no confetti, nothing
 * blocking the result or navigation. `level` is the proportional
 * gesture: "celebration" (520ms ceiling: milestone, complete
 * booklet, marco maior) or "day-close" (450ms: daily questions
 * closed). Reduced motion: fade + static check seal + text.
 */
export function MilestoneBanner({
  text,
  signalKey,
  level = "celebration",
}: {
  text: string;
  signalKey: string;
  level?: "celebration" | "day-close";
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <FeedbackPulse signal={level} signalKey={signalKey}>
      <View
        testID="celebration-banner"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          backgroundColor: theme.colors.successContainer,
          borderRadius: theme.shape.large,
          padding: theme.spacing.md,
        }}
        accessibilityLiveRegion="polite"
      >
        <DrawnCheck color={theme.colors.success} signalKey={signalKey} />
        <Text
          style={{
            flex: 1,
            flexShrink: 1,
            minWidth: 0,
            color: theme.colors.onSuccessContainer,
            fontSize: typography.body,
            lineHeight: typography.body * typography.lineHeightMultiplier,
            fontWeight: "700",
          }}
        >
          {text}
        </Text>
        <Pressable
          {...press.handlers}
          onPress={() => setDismissed(true)}
          accessibilityRole="button"
          accessibilityLabel={t("sessionViva.celebrationDismiss")}
          style={{
            minWidth: 48,
            minHeight: 48,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Animated.View style={press.style}>
            <Icon name="close" size={22} color={theme.colors.onSuccessContainer} />
          </Animated.View>
        </Pressable>
      </View>
    </FeedbackPulse>
  );
}
