import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { PressGlow, usePressMotion, useReducedMotion } from "../motion";
import { useLowEndMode } from "../theme-context";

import { useTheme, useTypography } from "../theme-context";
import { FUNCTIONAL_GLASS } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { goStudyBrand } from "@study-platform/theme";
import { AccordionChevron } from "./accordion";
import { Icon, type IconName } from "./icon";
import { resolveMinimalistSignature } from "./minimalist-signature-logic";
import { LOADING_STATUS, StatusMark } from "./quick-motion";

const MINIMALIST_BUTTON_INK_TEST_ID = "minimalist-button-ink";
const MINIMALIST_BUTTON_INK_ROW_TEST_ID = "minimalist-button-ink-row";

export type ButtonVariant = "primary" | "cta" | "secondary" | "tonal" | "danger" | "ghost";

interface AppButtonProps {
  label: string;
  onPress: () => void | Promise<void>;
  variant?: ButtonVariant | undefined;
  icon?: IconName | undefined;
  selected?: boolean | undefined;
  /**
   * Accordion toggle (Pilot D1): announced as expanded/collapsed
   * by TalkBack, and the icon becomes the single rotating
   * chevron (pass icon="chevron-down"; rotation carries open).
   */
  expanded?: boolean | undefined;
  /** False snaps the chevron (programmatic expand/collapse). */
  animateExpanded?: boolean | undefined;
  disabled?: boolean | undefined;
  busy?: boolean | undefined;
  accessibilityHint?: string | undefined;
  /** Overrides the spoken label when the visible label is shortened. */
  accessibilityLabel?: string | undefined;
  /**
   * Compact row mode (e.g. three controls side by side): small
   * padding/icon and a single-line label, so text never wraps
   * mid-word in a narrow button.
   */
  compact?: boolean | undefined;
  /** M3 Expressive button size (XS 32 / S 40 / M 56 / L 96 / XL 136). */
  size?: "xs" | "s" | "m" | "l" | "xl" | undefined;
  shape?: "round" | "square" | undefined;
  /**
   * Floating-layer glass style (Apple: .glass / .glassProminent).
   * Only for buttons that live on the floating functional layer —
   * a sheet's primary action (prominent, tinted) or a floating
   * action (regular). In-flow buttons stay standard material and
   * must not pass this. No visual change outside Liquid Glass.
   */
  glass?: "prominent" | "regular" | undefined;
  testID?: string | undefined;
}

/**
 * Token-driven button with clear hierarchy: primary (filled) > tonal
 * (container) > secondary (outlined) > ghost (text); danger for
 * destructive actions. Variants resolve from semantic theme tokens,
 * so each theme is authentic: MD3 filled=primary, tonal=
 * secondaryContainer, outlined=transparent+outline+primary text,
 * ghost=text button; Liquid Glass = tinted/translucent glass over
 * blur; One UI = blue filled pill; minimalist = flat inverted /
 * hairline outlined; goStudy = vivid violet / white CTA preserved.
 * MD3 pressed state layer (10%) overlays every variant.
 * Icon + text, never icon-only; >=52dp.
 */
export const AppButton = memo(function AppButton({
  label,
  onPress,
  variant = "secondary",
  icon,
  selected = false,
  expanded,
  animateExpanded = true,
  disabled = false,
  busy = false,
  accessibilityHint,
  accessibilityLabel,
  compact = false,
  size,
  shape = "round",
  glass,
  testID,
}: AppButtonProps) {
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Width-aware label fit: no caller passes `compact`, yet buttons
  // sit 2-3 per row where lg padding (24x2) + icon + gap starve
  // the label to ~30-40dp and it wraps syllable by syllable
  // (Gabriel, font 1.3). A measured narrow button switches itself
  // to the compact geometry; full-width buttons keep the vivid
  // pill exactly as approved.
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [pressed, setPressed] = useState(false);
  const narrow = compact || (measuredWidth > 0 && measuredWidth < 168);
  const effective: ButtonVariant = selected ? "primary" : variant;
  // Pilot P1 press by hierarchy: primary/cta (and prominent
  // glass) get the gel press with bloom at the touch point;
  // tonal/secondary/ghost/danger press at half strength, no
  // bloom. Pill base scale stays 0.94 at full deviation.
  const press = usePressMotion({
    kind: "pill",
    hierarchy:
      effective === "primary" || effective === "cta" || glass === "prominent"
        ? "primary"
        : "secondary",
    haptic: variant === "primary" || variant === "cta" ? "light" : undefined,
    // Ink-inverting surface (scene 4): no opacity dip on top.
    inkInvert: true,
  });
  // Minimalist signature scene 4: press inverts the ink
  // only (~120ms); geometry never changes. One progress
  // drives inverted surface + inverted row in lockstep.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const inkProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!minimalistSignature.active || disabled || busy) {
      inkProgress.stopAnimation();
      inkProgress.setValue(0);
      return undefined;
    }
    const animation = Animated.timing(inkProgress, {
      toValue: pressed ? 1 : 0,
      duration: minimalistSignature.pressInkMs,
      easing: Easing.bezier(...theme.motion.curve.standard),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [
    busy,
    disabled,
    inkProgress,
    minimalistSignature.active,
    minimalistSignature.pressInkMs,
    pressed,
    theme,
  ]);
  const palette = {
    primary: {
      bg: theme.colors.filledButton,
      fg: theme.colors.onFilledButton,
      border: theme.colors.filledButton,
    },
    cta: {
      bg: theme.colors.ctaSurface,
      fg: theme.colors.onCtaSurface,
      border: theme.colors.ctaSurface,
    },
    tonal: {
      bg: theme.colors.tonalButton,
      fg: theme.colors.onTonalButton,
      border: theme.colors.tonalButton,
    },
    secondary: {
      bg: theme.colors.outlinedButtonSurface,
      fg: theme.colors.onOutlinedButton,
      border: theme.colors.outlinedButtonBorder,
    },
    danger: {
      bg: theme.colors.errorContainer,
      fg: theme.colors.onErrorContainer,
      border: theme.colors.errorContainer,
    },
    ghost: { bg: "transparent", fg: theme.colors.primary, border: "transparent" },
  }[effective];
  // Slice 3 M6: disabled used to be group opacity 0.5, which
  // measured 2.2-3.8:1 across themes. Disabled now resolves to an
  // explicit AA palette (muted on the highest container tier,
  // matrix-tested) — still visibly inactive via surface + border +
  // accessibilityState, never by washing the text out. Busy keeps
  // full contrast (spinner + busy state carry the signal).
  const glassActive = glass !== undefined && theme.effects.translucent && !disabled;
  const effectivePalette = disabled
    ? {
        bg: theme.colors.surfaceContainerHighest,
        fg: theme.colors.onSurfaceMuted,
        border: theme.colors.outlineVariant,
      }
    : glassActive && glass === "regular"
      ? // Regular glass button on the floating layer: frosted
        // island fill, monochrome label, glass hairline.
        {
          bg: theme.colors.islandSurface,
          fg: theme.colors.onSurface,
          border: theme.colors.glassBorder,
        }
      : theme.effects.translucent && effective !== "ghost"
        ? // Liquid Glass: the filled/tonal/outlined button is tinted
          // standard material (Apple content layer: an in-flow button
          // is not floating glass) with one hairline — never the opaque
          // print gradient (brandGradientEnabled is default-only).
          { ...palette, border: theme.colors.glassBorder }
        : palette;
  const expressive = theme.components.expressive;
  const inkInverted = {
    bg: effectivePalette.fg,
    fg: effectivePalette.bg === "transparent" ? theme.colors.background : effectivePalette.bg,
  };
  const buttonHeight =
    expressive && size ? theme.components.buttonSizes[size] : theme.components.buttonHeight;
  const labelSize = expressive && size ? { xs: 14, s: 14, m: 16, l: 22, xl: 28 }[size] : null;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        button: {
          // Per-theme geometry token: print 56, MD3 40 (labelLarge),
          // One UI 52, Liquid Glass 50, minimalist 48. Heights
          // under 48 keep the touch target via hitSlop below.
          minHeight: buttonHeight,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: narrow ? theme.spacing.xs : theme.components.buttonPaddingHorizontal,
          paddingVertical: theme.spacing.sm,
          borderRadius: expressive
            ? pressed
              ? theme.components.buttonPressedRadius
              : selected || shape === "square"
                ? theme.components.buttonSquareRadius
                : theme.shape.button
            : theme.shape.button,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: effectivePalette.bg,
          borderWidth: 1,
          borderColor: effectivePalette.border,
          overflow: "hidden",
        },
        row: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: narrow ? theme.spacing.xs : theme.spacing.sm,
          flexShrink: 1,
          minWidth: 0,
        },
        label: {
          color: effectivePalette.fg,
          // Per-theme label token scaled with the label tier:
          // print 17/800, MD3 labelLarge 14/500, One UI 16/700,
          // Liquid Glass 17/600, minimalist 15/600.
          fontSize: narrow
            ? typography.label
            : (labelSize ?? typography.label * (theme.components.buttonLabelSize / 14)),
          lineHeight:
            (narrow
              ? typography.label
              : (labelSize ?? typography.label * (theme.components.buttonLabelSize / 14))) *
            typography.lineHeightMultiplier,
          fontWeight: theme.components.buttonLabelWeight,
          letterSpacing: typography.letterSpacingLabel,
          textAlign: "center",
          flexShrink: 1,
          minWidth: 0,
        },
      }),
    [
      theme,
      typography,
      narrow,
      effectivePalette.bg,
      effectivePalette.fg,
      effectivePalette.border,
      buttonHeight,
      labelSize,
      pressed,
      selected,
      shape,
      expressive,
    ],
  );
  return (
    <Pressable
      testID={testID}
      onPressIn={(event) => {
        setPressed(true);
        press.handlers.onPressIn(event);
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
      }}
      // MD3: ripple + pressed state layer; other themes keep the
      // press motion/glow only (print byte-identical).
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      hitSlop={Math.max(0, (48 - buttonHeight) / 2)}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        selected,
        disabled: disabled || busy,
        busy,
        ...(expanded !== undefined ? { expanded } : null),
      }}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View style={press.style}>
        <GlassSurface
          style={styles.button}
          intensityScale={0.8}
          material={glassActive ? FUNCTIONAL_GLASS : undefined}
          nativeLiquidGlass={glassActive}
          lensRole={glass === "prominent" ? "primary" : "other"}
        >
          {effective === "primary" && !disabled && theme.effects.brandGradientEnabled ? (
            <>
              <LinearGradient
                // Print primary action is the brand g gradient.
                colors={[goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              {/* AA veil under the pill label only: white on the
                  raw pink stop is 3.46:1; the calculated veil
                  lifts it past 4.5:1, stops stay print-verbatim. */}
              <View
                style={[StyleSheet.absoluteFill, { backgroundColor: goStudyBrand.pillTextVeil }]}
                pointerEvents="none"
              />
            </>
          ) : null}
          {pressed && theme.components.stateLayer && !expressive && !disabled ? (
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.statePressed }]}
              pointerEvents="none"
            />
          ) : null}
          {minimalistSignature.active && !disabled && !busy ? (
            <Animated.View
              pointerEvents="none"
              testID={MINIMALIST_BUTTON_INK_TEST_ID}
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: inkInverted.bg, opacity: inkProgress },
              ]}
            />
          ) : null}
          {expressive ? null : <PressGlow press={press} color={effectivePalette.fg} />}
          <View style={{ position: "relative", flexShrink: 1, minWidth: 0 }}>
            <View style={styles.row}>
              {busy ? (
                <StatusMark status={LOADING_STATUS} label={label} size={22} />
              ) : expanded !== undefined ? (
                <AccordionChevron
                  expanded={expanded}
                  animate={animateExpanded}
                  size={narrow ? 16 : 20}
                  color={effectivePalette.fg}
                />
              ) : icon ? (
                <Icon name={icon} size={narrow ? 16 : 20} color={effectivePalette.fg} />
              ) : null}
              <Text
                style={styles.label}
                numberOfLines={compact ? 1 : narrow ? 2 : undefined}
                adjustsFontSizeToFit={narrow}
                minimumFontScale={narrow ? 0.8 : undefined}
              >
                {label}
              </Text>
            </View>
            {minimalistSignature.active && !disabled && !busy ? (
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                testID={MINIMALIST_BUTTON_INK_ROW_TEST_ID}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  opacity: inkProgress,
                }}
              >
                <View style={styles.row}>
                  {expanded !== undefined ? (
                    <AccordionChevron
                      expanded={expanded}
                      animate={animateExpanded}
                      size={narrow ? 16 : 20}
                      color={inkInverted.fg}
                    />
                  ) : icon ? (
                    <Icon name={icon} size={narrow ? 16 : 20} color={inkInverted.fg} />
                  ) : null}
                  <Text
                    style={[styles.label, { color: inkInverted.fg }]}
                    numberOfLines={compact ? 1 : narrow ? 2 : undefined}
                    adjustsFontSizeToFit={narrow}
                    minimumFontScale={narrow ? 0.8 : undefined}
                  >
                    {label}
                  </Text>
                </View>
              </Animated.View>
            ) : null}
          </View>
        </GlassSurface>
      </Animated.View>
    </Pressable>
  );
});
