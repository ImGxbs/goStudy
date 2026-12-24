import { useEffect, useRef, useState, memo } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { resolveMotion } from "../motion-logic";
import { useReducedMotion } from "../motion";
import { useLowEndMode, useTheme } from "../theme-context";

interface ProgressBarProps {
  /** 0..1, clamped. */
  value: number;
  accessibilityLabel: string;
  color?: string;
}

/**
 * Token progress bar with progressbar role and value text for AT.
 * Sessão viva (micro progress layer): the fill springs to its new
 * value with a luminous head riding the leading edge, so answering
 * visibly moves the session forward. Native-driver transforms only
 * (sampled at the panel refresh rate), interruptible — a new value
 * retargets the spring. Reduced motion / low-end: short timing,
 * no glow head.
 */
export const ProgressBar = memo(function ProgressBar({
  value,
  accessibilityLabel,
  color,
}: ProgressBarProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const animated = useRef(new Animated.Value(clamped)).current;
  const [trackWidth, setTrackWidth] = useState(0);
  useEffect(() => {
    const animation = reduced
      ? Animated.timing(animated, {
          toValue: clamped,
          duration: resolveMotion(theme.motion, "card", { reducedMotion: reduced }).durationMs,
          useNativeDriver: true,
        })
      : Animated.spring(animated, {
          toValue: clamped,
          ...resolveMotion(theme.motion, "card", { reducedMotion: reduced }).spring,
          useNativeDriver: true,
        });
    animation.start();
    return () => animation.stop();
  }, [animated, clamped, reduced, theme]);
  const fillColor = color ?? theme.colors.primary;
  const styles = StyleSheet.create({
    wrap: { justifyContent: "center" },
    track: {
      height: 12,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.surfaceVariant,
      overflow: "hidden",
    },
    fill: {
      height: "100%",
      width: "100%",
      borderRadius: theme.shape.full,
      // Default fill is primary: islandSelected is the MD3 nav
      // indicator container (secondaryContainer), which measured
      // 1.0:1 against the track in Material — invisible progress.
      backgroundColor: fillColor,
      transformOrigin: "0% 50%",
    },
    head: {
      position: "absolute",
      left: -7,
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: fillColor,
      shadowColor: fillColor,
      shadowOpacity: 0.9,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },
  });
  const showHead = !reduced && trackWidth > 0 && clamped > 0 && clamped < 1;
  return (
    <View
      style={styles.wrap}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.track}>
        <Animated.View style={[styles.fill, { transform: [{ scaleX: animated }] }]} />
      </View>
      {showHead ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.head,
            {
              transform: [
                {
                  translateX: animated.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, trackWidth],
                  }),
                },
              ],
            },
          ]}
        />
      ) : null}
    </View>
  );
});
