import { memo, useMemo, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { PressGlow, usePressMotion } from "../motion";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { goStudyBrand } from "@study-platform/theme";
import { Icon, type IconName } from "./icon";
import { LOADING_STATUS, StatusMark } from "./quick-motion";

export type ButtonVariant = "primary" | "cta" | "secondary" | "tonal" | "danger" | "ghost";

interface AppButtonProps {
  label: string;
  onPress: () => void | Promise<void>;
  variant?: ButtonVariant | undefined;
  icon?: IconName | undefined;
  selected?: boolean | undefined;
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
  disabled = false,
  busy = false,
  accessibilityHint,
  accessibilityLabel,
  compact = false,
  testID,
}: AppButtonProps) {
  const theme = useTheme();
  const typography = useTypography();
  // Width-aware label fit: no caller passes `compact`, yet buttons
  // sit 2-3 per row where lg padding (24x2) + icon + gap starve
  // the label to ~30-40dp and it wraps syllable by syllable
  // (Gabriel, font 1.3). A measured narrow button switches itself
  // to the compact geometry; full-width buttons keep the vivid
  // pill exactly as approved.
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [pressed, setPressed] = useState(false);
  const narrow = compact || (measuredWidth > 0 && measuredWidth < 168);
  // Sessão viva universal press token: pills compress to 0.94 with
  // a finger-following glow on the glass surface.
  const press = usePressMotion({
    kind: "pill",
    haptic: variant === "primary" || variant === "cta" ? "light" : undefined,
  });
  const effective: ButtonVariant = selected ? "primary" : variant;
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
  const effectivePalette = disabled
    ? {
        bg: theme.colors.surfaceContainerHighest,
        fg: theme.colors.onSurfaceMuted,
        border: theme.colors.outlineVariant,
      }
    : theme.effects.translucent && effective !== "ghost"
      ? // Liquid Glass: the filled/tonal/outlined button is tinted
        // translucent glass (token alpha < 1) edged with the bright
        // glass hairline + specular catch below — never the opaque
        // print gradient (brandGradientEnabled is default-only).
        { ...palette, border: theme.colors.glassBorder }
      : palette;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        button: {
          // Per-theme geometry token: print 56, MD3 40 (labelLarge),
          // One UI 52, Liquid Glass 50, minimalist 48. Heights
          // under 48 keep the touch target via hitSlop below.
          minHeight: theme.components.buttonHeight,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: narrow ? theme.spacing.xs : theme.components.buttonPaddingHorizontal,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.button,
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
            : typography.label * (theme.components.buttonLabelSize / 14),
          lineHeight:
            (narrow
              ? typography.label
              : typography.label * (theme.components.buttonLabelSize / 14)) *
            typography.lineHeightMultiplier,
          fontWeight: theme.components.buttonLabelWeight,
          letterSpacing: typography.letterSpacingLabel,
          textAlign: "center",
          flexShrink: 1,
          minWidth: 0,
        },
      }),
    [theme, typography, narrow, effectivePalette.bg, effectivePalette.fg, effectivePalette.border],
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
      hitSlop={Math.max(0, (48 - theme.components.buttonHeight) / 2)}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected, disabled: disabled || busy, busy }}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View style={press.style}>
        <GlassSurface style={styles.button} intensityScale={0.8}>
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
          {theme.effects.translucent && effective !== "ghost" && !disabled ? (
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
          {pressed && theme.components.stateLayer && !disabled ? (
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.statePressed }]}
              pointerEvents="none"
            />
          ) : null}
          <PressGlow press={press} color={effectivePalette.fg} />
          <View style={styles.row}>
            {busy ? (
              <StatusMark status={LOADING_STATUS} label={label} size={22} />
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
        </GlassSurface>
      </Animated.View>
    </Pressable>
  );
});
