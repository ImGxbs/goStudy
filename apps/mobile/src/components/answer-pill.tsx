/**
 * Print "Responder" pill: full width, 52dp, g gradient
 * (#FF2D96 → #913CFF) in the print theme only, filled-button token
 * otherwise, 17sp bold centered label, no icon. One instance
 * morphs label/action in place (verify → continue) so the next
 * tap never waits for a remount.
 *
 * Extracted from learning/shared (slice 1) so the Screen shell can
 * pin it fixed above the island during a practice session without
 * importing the whole learning surface into every screen.
 * learning/shared re-exports it; existing imports keep working.
 */
import { memo } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { goStudyBrand } from "@study-platform/theme";

import { PressGlow, usePressMotion } from "../motion";
import { staticNativeColor } from "../native-color";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme } from "../theme-context";
import { Text } from "./app-text";
import { BusyRing } from "./quick-motion";
import { glassTintToArgbHex, shouldUseNativeLiquidGlass } from "./glass-logic";
import { applyGlassIntensityToTint, GLASS_INTENSITY_PARAMS } from "./glass-ambient-logic";
import { GlassBlurBoundary, useLensBudget } from "./glass-surface";
import { isNativeLiquidGlassAvailable, NativeLiquidGlassView } from "./native-liquid-glass";

export const AnswerPill = memo(function AnswerPill({
  label,
  accessibilityLabel,
  onPress,
  busy = false,
  disabled = false,
  compact = false,
}: {
  /** Short visible pill text. */
  label: string;
  /** Shared-row slot (exam Anterior·Próxima·Finalizar): tighter
   * padding and a one-line fitting label, so a narrow slot can
   * never wrap the word letter by letter (2026-12-30). */
  compact?: boolean;
  /** Full accessibility sentence; defaults to the visible label. */
  accessibilityLabel?: string | undefined;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  // Intensity + lens budget: Responder is the primary lens above
  // the island; Opaco renders tint+rim, budget excess blur-only.
  const glassIntensity = useUiStore((state) => state.glassIntensity);
  const intensity = theme.effects.translucent
    ? GLASS_INTENSITY_PARAMS[glassIntensity]
    : GLASS_INTENSITY_PARAMS.balanced;
  const pillTint =
    theme.effects.translucent && !disabled
      ? applyGlassIntensityToTint(theme.colors.filledButton, glassIntensity, theme.dark)
      : theme.colors.filledButton;
  // Pilot P4: Responder gels subtly above the island (half-ish
  // deviation/depth, gentle release, bloom where the theme
  // voices it; Material ripple / Minimalist flat instead).
  // The base scale is the THEME's press scale (Material 0.99
  // stays near-invisible, goStudy 0.97), not the fixed pill
  // token — the responder rank scales that deviation.
  // Alternatives keep the flat answer rank; position unchanged.
  const press = usePressMotion({
    scale: theme.motion.press.scale,
    hierarchy: "responder",
    haptic: "light",
  });
  const gradient = theme.effects.brandGradientEnabled && !disabled;
  const fg = disabled ? theme.colors.onSurfaceMuted : theme.colors.onFilledButton;
  // Native AGSL glass only in a native build; Expo Go/low-end keep
  // the exact translucent pill below. Label/spinner are RN siblings
  // ABOVE the childless native backdrop layer (children inside the
  // custom ExpoView never painted on device); the native capture
  // hides this whole pill wrapper, so no ghost text either.
  const lensAllowed = useLensBudget(
    "primary",
    theme.effects.translucent && !disabled && intensity.lens,
  );
  const useNativeLiquidGlass = shouldUseNativeLiquidGlass({
    optIn: intensity.lens,
    translucent: theme.effects.translucent && !disabled,
    platform: Platform.OS,
    platformVersion: Platform.Version,
    lowEnd,
    nativeAvailable: isNativeLiquidGlassAvailable,
    failed: false,
  });
  const content = (
    <>
      {busy ? (
        <BusyRing label={label} color={fg} trackColor={theme.colors.primaryContainer} />
      ) : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit={compact}
        minimumFontScale={compact ? 0.75 : undefined}
        style={[
          pillStyles.label,
          {
            color: fg,
            fontSize: theme.components.expressive ? 16 : theme.components.buttonLabelSize,
            fontWeight: theme.components.expressive ? "700" : theme.components.buttonLabelWeight,
          },
        ]}
      >
        {label}
      </Text>
    </>
  );
  return (
    <Pressable
      testID="answer-pill"
      android_ripple={
        theme.components.stateLayer && !disabled ? { color: theme.colors.statePressed } : undefined
      }
      {...(disabled || busy ? {} : press.handlers)}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
    >
      <Animated.View
        style={[
          pillStyles.pill,
          {
            // Per-theme Responder geometry: print 52 pill, MD3
            // extended-FAB 56, One UI/Liquid 52, minimalist 48;
            // radius follows the theme button shape. Position
            // above the island is unchanged (Gabriel).
            minHeight: theme.components.responderHeight,
            borderRadius: theme.shape.button,
            paddingHorizontal: useNativeLiquidGlass
              ? 0
              : compact
                ? 8
                : theme.components.expressive
                  ? 16
                  : 24,
            backgroundColor: useNativeLiquidGlass
              ? "transparent"
              : disabled
                ? theme.colors.surfaceContainerHighest
                : pillTint,
            // Liquid Glass fallback: translucent tinted-glass pill
            // edged with the glass hairline (transparent elsewhere,
            // so the print pill is byte-identical). Native AGSL
            // glass owns the only rim — an RN border here insets
            // the absolute native layer and stacks a second
            // parallel outline (0.3 double-border bug, island).
            borderWidth: useNativeLiquidGlass ? 0 : 1,
            borderColor:
              theme.effects.translucent && !disabled && !useNativeLiquidGlass
                ? theme.colors.glassBorder
                : "transparent",
          },
          press.style,
        ]}
      >
        {gradient ? (
          <>
            <LinearGradient
              colors={[goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            {/* AA veil under the pill label only (white on raw
                pink is 3.46:1; veil lifts past 4.5:1, print
                stops unchanged underneath). */}
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: goStudyBrand.pillTextVeil }]}
              pointerEvents="none"
            />
          </>
        ) : null}
        {useNativeLiquidGlass ? (
          <GlassBlurBoundary
            fallback={
              <View
                style={[
                  pillStyles.nativeGlass,
                  {
                    borderRadius: theme.shape.button,
                    backgroundColor: pillTint,
                    // Outer pill drops its border in native mode
                    // (shader rim); if the native view fails, this
                    // fallback carries the hairline instead.
                    borderWidth: 1,
                    borderColor: theme.colors.glassBorder,
                  },
                ]}
              >
                {content}
              </View>
            }
          >
            <>
              <NativeLiquidGlassView
                cornerRadius={theme.shape.button}
                tintColor={glassTintToArgbHex(staticNativeColor(pillTint, "#e0005ad2", theme.dark))}
                dark={theme.dark}
                refraction={lensAllowed ? 0.85 * intensity.refractionScale : 0}
                blurRadius={4 * intensity.blurScale}
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[pillStyles.nativeForeground, compact ? { paddingHorizontal: 8 } : null]}
              >
                <PressGlow press={press} color={fg} />
                {content}
              </View>
            </>
          </GlassBlurBoundary>
        ) : (
          <>
            {theme.effects.translucent && !disabled ? (
              // Specular top-edge light catch (glass material).
              <LinearGradient
                colors={["transparent", theme.colors.specular, "transparent"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 16,
                  right: 16,
                  height: theme.effects.specularWidth,
                }}
              />
            ) : null}
            <PressGlow press={press} color={fg} />
            {content}
          </>
        )}
      </Animated.View>
    </Pressable>
  );
});

const pillStyles = StyleSheet.create({
  pill: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 24,
    borderRadius: 999,
    overflow: "hidden",
  },
  label: { fontSize: 17, fontWeight: "700", textAlign: "center" },
  nativeGlass: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 24,
    overflow: "hidden",
  },
  nativeForeground: {
    flexGrow: 1,
    flexShrink: 1,
    alignSelf: "stretch",
    zIndex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 24,
  },
});
