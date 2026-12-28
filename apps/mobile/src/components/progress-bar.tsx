import { memo } from "react";
import { Animated, StyleSheet, View, type ColorValue } from "react-native";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { goStudyBrand } from "@study-platform/theme";

import { useSeenBarValue } from "../motion-seen";
import { useTheme } from "../theme-context";

interface ProgressBarProps {
  /** 0..1, clamped. */
  value: number;
  accessibilityLabel: string;
  color?: ColorValue;
  /**
   * Stable identity for Pilot B "animate from last seen": with a
   * key, a real increase since the last visit animates from the
   * persisted last-seen value once (device-local, never
   * exported); without one the bar renders settled on mount.
   */
  seenKey?: string | undefined;
}

/**
 * Print progress bar: 26px = 12dp pill, elevated track
 * (#21242D via surfaceVariant), brand g gradient fill
 * (#FF2D96 -> #913CFF) unless a caller color wins (white on a
 * vivid hero, area accent on neutral cards). The fill springs
 * to its new value with native-driver transforms only, sampled
 * at the panel refresh rate; no glow head (its animated
 * elevation shadow was a per-frame raster cost), no layout
 * state. Reduced motion / low-end: short timing. Pilot B: with
 * a seenKey, an increase since the last visit animates from
 * the last-seen value on mount, once (useSeenBarValue).
 */
export const ProgressBar = memo(function ProgressBar({
  value,
  accessibilityLabel,
  color,
  seenKey,
}: ProgressBarProps) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const animated = useSeenBarValue(seenKey, value);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[
        styles.track,
        {
          height: theme.components.progressTrackHeight,
          backgroundColor: theme.components.expressive
            ? theme.colors.secondaryContainer
            : theme.colors.surfaceVariant,
        },
      ]}
    >
      <Animated.View style={[styles.fill, { transform: [{ scaleX: animated }] }]}>
        {color || !theme.effects.brandGradientEnabled ? (
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: color ?? theme.colors.primary }]}
          />
        ) : (
          <LinearGradient
            colors={[goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        )}
      </Animated.View>
      {theme.components.expressive && clamped > 0 && clamped < 1 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            right: 0,
            top: 0,
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: color ?? theme.colors.primary,
          }}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  track: {
    height: 12,
    borderRadius: 999,
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    width: "100%",
    borderRadius: 999,
    overflow: "hidden",
    transformOrigin: "0% 50%",
  },
});
