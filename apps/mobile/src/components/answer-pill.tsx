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
import { memo, useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { goStudyBrand } from "@study-platform/theme";

import { PressGlow, usePressMotion, useReducedMotion } from "../motion";
import { staticNativeColor } from "../native-color";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme } from "../theme-context";
import { Text } from "./app-text";
import { BusyRing } from "./quick-motion";
import { glassTintToArgbHex, shouldUseNativeLiquidGlass } from "./glass-logic";
import { applyGlassIntensityToTint, GLASS_INTENSITY_PARAMS } from "./glass-ambient-logic";
import { GlassBlurBoundary, useLensBudget } from "./glass-surface";
import { resolveLiquidGlassSignature } from "./liquid-glass-signature-logic";
import { resolveMaterialSignature } from "./material-signature-logic";
import { resolveMinimalistSignature } from "./minimalist-signature-logic";
import { isNativeLiquidGlassAvailable, NativeLiquidGlassView } from "./native-liquid-glass";

const MATERIAL_RESPONDER_CALM_TEST_ID = "material-responder-calm";
const MATERIAL_RESPONDER_CALM_FG_TEST_ID = "material-responder-calm-fg";
const MINIMALIST_RESPONDER_CALM_TEST_ID = "minimalist-responder-calm";
const MINIMALIST_RESPONDER_CALM_FG_TEST_ID = "minimalist-responder-calm-fg";
const LIQUID_RESPONDER_REVEAL_TEST_ID = "liquid-responder-reveal";
const LIQUID_RESPONDER_FRONT_TEST_ID = "liquid-responder-front";
const LIQUID_RESPONDER_GLOW_TEST_ID = "liquid-responder-glow";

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
  const reducedMotion = useReducedMotion();
  // Liquid Glass signature scene 3 (Responder ignites): choosing
  // an alternative flips disabled -> enabled and the pill lights
  // up — tint revealed left to right behind a bright front, inner
  // glow born with the light, a whisper of settle growth.
  // Sanctuary: 180ms, no bounce/shake/confetti, answer never
  // revealed early. Other themes resolve neutral and keep the
  // instant swap; reduced motion crossfades the reveal only;
  // low-end drops glow/grow. Mounting already enabled (Próxima)
  // never ignites — only the selection moment does.
  const liquidSignature = resolveLiquidGlassSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const ignite = useRef(new Animated.Value(1)).current;
  const [igniting, setIgniting] = useState(false);
  const [pillWidth, setPillWidth] = useState(0);
  const wasDisabledRef = useRef(disabled);
  useEffect(() => {
    const wasDisabled = wasDisabledRef.current;
    wasDisabledRef.current = disabled;
    if (!liquidSignature.active || !wasDisabled || disabled) {
      // Interruption settle (QA grave): the cleanup stopped any
      // running ignition, so a theme/reduced/low-end flip (or a
      // re-disable) mid-ignition lands lit instead of leaving
      // igniting=true with a disabled-looking enabled pill.
      setIgniting(false);
      ignite.setValue(1);
      return undefined;
    }
    ignite.setValue(0);
    setIgniting(true);
    const animation = Animated.timing(ignite, {
      toValue: 1,
      duration: liquidSignature.responderIgniteMs,
      easing: Easing.bezier(...theme.motion.curve.sheet),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setIgniting(false);
    });
    return () => animation.stop();
  }, [disabled, ignite, liquidSignature.active, liquidSignature.responderIgniteMs, theme]);
  // Material signature scene 5 (calm Responder): choosing an
  // alternative crossfades the pill above the island from its
  // disabled tonal surface to the lit filled tint — Effects
  // only, 160ms (<200ms sanctuary), no bounce, no sweep, no
  // halo, no growth; the answer is never revealed early. The
  // label colour crossfades on the same value (QA M2): it used
  // to swap instantly to the lit colour over the still-disabled
  // surface, a low-contrast flash for the whole 160ms. Dynamic
  // PlatformColor cannot interpolate, so the lit label fades
  // in over the disabled label (opacity, native driver).
  // Reduced motion shortens the same crossfade to 80ms;
  // low-end to 120ms. Mounting already enabled never calms —
  // only the selection moment does. Interruption settle (QA
  // grave lesson): a theme/reduced/low-end flip or re-disable
  // mid-crossfade lands lit, never disabled-looking.
  const materialSignature = resolveMaterialSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  // Minimalist signature scene 5 (calm Responder): the same
  // ink-only crossfade grammar, spoken in containment —
  // disabled hairline surface to lit ink in ~120ms, label
  // crossfading in lockstep, no sweep/halo/growth, and the
  // exact same numbers under reduced motion (scene 6).
  // Only one signature is ever active, so both voices share
  // the calm value/state below without interacting.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const calmSignatureActive = materialSignature.active || minimalistSignature.active;
  const calmSignatureMs = minimalistSignature.active
    ? minimalistSignature.responderCalmMs
    : materialSignature.responderCalmMs;
  const calm = useRef(new Animated.Value(1)).current;
  const [calming, setCalming] = useState(false);
  const materialWasDisabledRef = useRef(disabled);
  useEffect(() => {
    const wasDisabled = materialWasDisabledRef.current;
    materialWasDisabledRef.current = disabled;
    if (!calmSignatureActive || !wasDisabled || disabled) {
      setCalming(false);
      calm.setValue(1);
      return undefined;
    }
    calm.setValue(0);
    setCalming(true);
    const animation = Animated.timing(calm, {
      toValue: 1,
      duration: calmSignatureMs,
      easing: Easing.bezier(...theme.motion.curve.standard),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setCalming(false);
    });
    return () => animation.stop();
  }, [calm, disabled, calmSignatureActive, calmSignatureMs, theme]);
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
  const fgDisabled = theme.colors.onSurfaceMuted;
  const fgEnabled = theme.colors.onFilledButton;
  const fg = disabled ? fgDisabled : fgEnabled;
  // QA M2: while the calm crossfade runs, foreground elements
  // that cannot crossfade (spinner, press glow) keep the
  // disabled colour until the lit fill has arrived; the label
  // itself crossfades below.
  const calmingMaterial = calming && calmSignatureActive;
  const fgCalm = calmingMaterial ? fgDisabled : fg;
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
  const labelStyle = (color: string) => [
    pillStyles.label,
    {
      color,
      fontSize: theme.components.expressive ? 16 : theme.components.buttonLabelSize,
      fontWeight: theme.components.expressive
        ? ("700" as const)
        : theme.components.buttonLabelWeight,
    },
  ];
  const content = (
    <>
      {busy ? (
        <BusyRing label={label} color={fgCalm} trackColor={theme.colors.primaryContainer} />
      ) : null}
      {/* Wrapper can shrink in a compact shared-row slot so
          adjustsFontSizeToFit still constrains the label. */}
      <View style={pillStyles.labelWrap}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit={compact}
          minimumFontScale={compact ? 0.75 : undefined}
          style={labelStyle(calmingMaterial ? fgDisabled : fg)}
        >
          {label}
        </Text>
        {calmingMaterial ? (
          // QA M2: lit label crossfading in exact lockstep with
          // the calm background layer (same Animated.Value, so
          // fg is never ahead of bg). Decorative duplicate for
          // assistive tech; the base label above is the real one.
          <Animated.View
            pointerEvents="none"
            testID={
              minimalistSignature.active
                ? MINIMALIST_RESPONDER_CALM_FG_TEST_ID
                : MATERIAL_RESPONDER_CALM_FG_TEST_ID
            }
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, pillStyles.calmFg, { opacity: calm }]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit={compact}
              minimumFontScale={compact ? 0.75 : undefined}
              style={labelStyle(fgEnabled)}
            >
              {label}
            </Text>
          </Animated.View>
        ) : null}
      </View>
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
              : minimalistSignature.active && (disabled || calming)
                ? // Pilot: disabled Responder is just the page
                  // with a hairline; the ink crossfades over it.
                  theme.colors.background
                : disabled ||
                    (igniting && liquidSignature.active) ||
                    (calming && calmSignatureActive)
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
                : minimalistSignature.active
                  ? theme.colors.divider
                  : "transparent",
          },
          liquidSignature.active && liquidSignature.responderGrowScale > 1
            ? {
                opacity: press.style.opacity,
                transform: [
                  ...press.style.transform,
                  {
                    scale: ignite.interpolate({
                      inputRange: [0, 0.72, 0.86, 1],
                      outputRange: [1, 1, liquidSignature.responderGrowScale, 1],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }
            : press.style,
        ]}
        onLayout={(event) => {
          const { width } = event.nativeEvent.layout;
          setPillWidth((previous) => (Math.abs(previous - width) > 0.5 ? width : previous));
        }}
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
        {igniting && liquidSignature.active && !useNativeLiquidGlass ? (
          // Ignition reveal: the lit tint sweeps in from the left
          // (scaleX about the left edge, transform-only). Under
          // reduced motion this is the whole effect — an 80ms
          // crossfade of the same reveal, no front/glow/grow.
          <Animated.View
            pointerEvents="none"
            testID={LIQUID_RESPONDER_REVEAL_TEST_ID}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: theme.shape.button,
              backgroundColor: pillTint,
              opacity: liquidSignature.crossfadeOnly ? ignite : 1,
              transformOrigin: "0% 50%",
              transform: liquidSignature.crossfadeOnly ? [] : [{ scaleX: ignite }],
            }}
          />
        ) : null}
        {calming && calmSignatureActive ? (
          // Calm crossfade: the lit tint fades in over the
          // disabled tonal surface. Opacity only — no travel,
          // sweep, halo or growth (sanctuary).
          <Animated.View
            pointerEvents="none"
            testID={
              minimalistSignature.active
                ? MINIMALIST_RESPONDER_CALM_TEST_ID
                : MATERIAL_RESPONDER_CALM_TEST_ID
            }
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: theme.shape.button,
              backgroundColor: pillTint,
              opacity: calm,
            }}
          />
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
                <PressGlow press={press} color={fgCalm} />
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
            <PressGlow press={press} color={fgCalm} />
            {content}
          </>
        )}
        {igniting && liquidSignature.active && !liquidSignature.crossfadeOnly && pillWidth > 0 ? (
          <>
            {/* Bright light front riding the reveal edge. */}
            <Animated.View
              pointerEvents="none"
              testID={LIQUID_RESPONDER_FRONT_TEST_ID}
              style={{
                position: "absolute",
                top: 4,
                bottom: 4,
                left: 0,
                width: liquidSignature.responderFrontWidthDp,
                opacity: ignite.interpolate({
                  inputRange: [0, 0.15, 0.85, 1],
                  outputRange: [0, 0.9, 0.9, 0],
                  extrapolate: "clamp",
                }),
                transform: [
                  {
                    translateX: ignite.interpolate({
                      inputRange: [0, 1],
                      outputRange: [
                        -liquidSignature.responderFrontWidthDp / 2,
                        pillWidth - liquidSignature.responderFrontWidthDp / 2,
                      ],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            >
              <LinearGradient
                colors={["transparent", "#FFF3D6", "transparent"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{ flex: 1 }}
              />
            </Animated.View>
            {/* Inner glow born with the light (the pill clips its
                own halo; an outer one would fight the chrome
                layout above the island). */}
            {liquidSignature.responderHaloOpacity > 0 ? (
              <Animated.View
                pointerEvents="none"
                testID={LIQUID_RESPONDER_GLOW_TEST_ID}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  borderRadius: theme.shape.button,
                  borderWidth: 2,
                  borderColor: "#FFFFFF",
                  opacity: ignite.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, liquidSignature.responderHaloOpacity],
                    extrapolate: "clamp",
                  }),
                }}
              />
            ) : null}
          </>
        ) : null}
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
  calmFg: { alignItems: "center", justifyContent: "center" },
  labelWrap: { flexShrink: 1, minWidth: 0 },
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
