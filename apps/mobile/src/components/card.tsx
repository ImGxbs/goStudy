import { useMemo, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";

import { Entrance, usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { AreaSurfaceContext, GradientSurface, useEmphasisClaim } from "./gradient-surface";
import type { IconName } from "./icon";

interface CardProps {
  children: ReactNode;
  accessibilityLabel?: string | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  /** Vivid area gradient instead of the neutral surface. */
  area?: AreaTokens | undefined;
  /** Legacy area-container color; resolved to that area's gradient. */
  backgroundColor?: string | undefined;
  decorativeIcon?: IconName | undefined;
}

/**
 * Card, authentic per theme: neutral cards sit on the
 * surface-container tier (MD3 outlined card = surfaceContainerLow +
 * outlineVariant, Liquid Glass = blurred translucent glass, One UI
 * = white/gray squircle with soft shadow, minimalist = flat +
 * hairline, goStudy = charcoal). Area cards use GradientSurface.
 *
 * Direction A spacing hierarchy: neutral padding 16 (the old
 * 24 screen + 24 card double padding starved content width);
 * vivid gradient cards keep the hero padding 24.
 */
export function Card({
  children,
  accessibilityLabel,
  onPress,
  area,
  backgroundColor,
  decorativeIcon,
}: CardProps) {
  const theme = useTheme();
  // Pilot P1: generic cards are secondary rank (half-strength
  // press, no bloom); heroes/features carry the gel press.
  const press = usePressMotion({ hierarchy: "secondary" });
  const resolvedArea =
    area ??
    (backgroundColor
      ? Object.values(theme.areas).find((candidate) => candidate.container === backgroundColor)
      : undefined);
  // Emphasis budget: an area Card claims the vivid slot like a
  // feature card; demoted it renders neutral + area tint.
  const vivid = useEmphasisClaim(resolvedArea ? "feature" : null);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        neutral: {
          backgroundColor:
            backgroundColor && !resolvedArea ? backgroundColor : theme.colors.surfaceContainerLow,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.effects.translucent
            ? theme.colors.glassBorder
            : theme.colors.outlineVariant,
          // Per-theme card padding: print/MD3/minimalist 16,
          // One UI/Liquid Glass 20 (focus-block breathing room).
          padding: theme.components.cardPadding,
          gap: theme.spacing.sm,
          overflow: "hidden" as const,
        },
        gradientContent: {
          padding: 18,
          gap: theme.spacing.sm,
        },
      }),
    [theme, backgroundColor, resolvedArea],
  );
  const content = resolvedArea ? (
    <GradientSurface area={resolvedArea} decorativeIcon={decorativeIcon} vivid={vivid}>
      <View style={styles.gradientContent}>{children}</View>
    </GradientSurface>
  ) : (
    // Neutral surface nested inside an area card: reset the area
    // context so children use neutral tokens again (M6).
    <AreaSurfaceContext.Provider value={null}>
      <GlassSurface style={styles.neutral}>{children}</GlassSurface>
    </AreaSurfaceContext.Provider>
  );
  if (!onPress) {
    return (
      <Entrance>
        <View accessibilityLabel={accessibilityLabel}>{content}</View>
      </Entrance>
    );
  }
  return (
    <Entrance>
      <Pressable
        {...press.handlers}
        android_ripple={
          theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
        }
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <Animated.View style={press.style}>{content}</Animated.View>
      </Pressable>
    </Entrance>
  );
}
