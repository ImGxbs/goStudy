/**
 * Liquid Glass signature scene 2 — card becomes hero: extends
 * the P3 sheet morph to navigation. The tapped card travels and
 * grows into the destination page's hero header (FLIP geometry
 * in liquid-glass-signature-logic), its rim brightening and a
 * specular sweep crossing while it forms; the real header fades
 * in underneath as the overlay lands, then the overlay leaves.
 * No dry cut, no new lens (plain translucent layer, cheap in
 * the gesture), pointer-events none throughout.
 *
 * Rendered only by the Liquid Glass pair; reduced motion never
 * mounts it (the caller crossfades the page instead) and
 * low-end travels without the sweep.
 */
import { Animated, StyleSheet, View } from "react-native";

import { useTheme, useTypography } from "../theme-context";
import { Text } from "./app-text";
import {
  liquidHeroMorphTransform,
  type LiquidGlassSignatureSpec,
  type LiquidHeroRect,
} from "./liquid-glass-signature-logic";
import { SafeLinearGradient } from "./safe-linear-gradient";

const LIQUID_HERO_MORPH_TEST_ID = "liquid-hero-morph";
const LIQUID_HERO_SWEEP_TEST_ID = "liquid-hero-sweep";

export interface LiquidHeroMorphState {
  /** Card rect in window coordinates, captured on the tap. */
  from: LiquidHeroRect;
  /** Board/card name carried by the travelling glass. */
  name: string;
  /** Accent bar color of the origin card. */
  accent: string;
}

export function LiquidHeroMorphOverlay({
  morph,
  to,
  root,
  progress,
  spec,
}: {
  morph: LiquidHeroMorphState;
  /** Hero header rect in window coordinates. */
  to: LiquidHeroRect;
  /** Positioning root rect in window coordinates. */
  root: LiquidHeroRect;
  progress: Animated.Value;
  spec: LiquidGlassSignatureSpec;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const flip = liquidHeroMorphTransform({ from: morph.from, to });
  if (!flip || !spec.active || spec.crossfadeOnly) return null;
  const interpolate = (fromValue: number, toValue: number) =>
    progress.interpolate({
      inputRange: [0, 1],
      outputRange: [fromValue, toValue],
      extrapolate: "clamp",
    });
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={LIQUID_HERO_MORPH_TEST_ID}
      style={{
        position: "absolute",
        left: to.x - root.x,
        top: to.y - root.y,
        width: to.width,
        height: to.height,
        borderRadius: theme.shape.large,
        borderWidth: 1,
        borderColor: theme.colors.glassBorder,
        backgroundColor: theme.colors.sheetSurface,
        overflow: "hidden",
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        // Lands, then hands over to the real header underneath.
        opacity: progress.interpolate({
          inputRange: [0, 0.82, 1],
          outputRange: [1, 1, 0],
          extrapolate: "clamp",
        }),
        transform: [
          { translateX: interpolate(flip.translateX, 0) },
          { translateY: interpolate(flip.translateY, 0) },
          { scaleX: interpolate(flip.scaleX, 1) },
          { scaleY: interpolate(flip.scaleY, 1) },
        ],
      }}
    >
      <View
        style={{
          width: 4,
          alignSelf: "stretch",
          marginVertical: theme.spacing.sm,
          borderRadius: 2,
          backgroundColor: morph.accent,
        }}
      />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          minWidth: 0,
          color: theme.colors.onSurface,
          fontSize: typography.title,
          fontWeight: "800",
        }}
      >
        {morph.name}
      </Text>
      {/* Rim ignites as the card becomes the hero. */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 24,
          right: 24,
          height: 2,
          borderRadius: 1,
          backgroundColor: "#FFFFFF",
          opacity: interpolate(0, spec.sheetRimOpacity),
        }}
      />
      {spec.sheetSweepPeakOpacity > 0 ? (
        <Animated.View
          pointerEvents="none"
          testID={LIQUID_HERO_SWEEP_TEST_ID}
          style={{
            position: "absolute",
            top: -40,
            bottom: -40,
            left: 0,
            width: 120,
            opacity: progress.interpolate({
              inputRange: [0, 0.5, 1],
              outputRange: [0, spec.sheetSweepPeakOpacity, 0],
              extrapolate: "clamp",
            }),
            transform: [{ translateX: interpolate(-160, to.width + 40) }, { rotate: "18deg" }],
          }}
        >
          <SafeLinearGradient
            colors={["transparent", "#FFFFFF", "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
