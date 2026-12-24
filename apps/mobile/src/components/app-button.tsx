import { useState } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { PressGlow, usePressMotion } from "../motion";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { Icon, type IconName } from "./icon";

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
export function AppButton({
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
}: AppButtonProps) {
  const theme = useTheme();
  const typography = useTypography();
  const [pressed, setPressed] = useState(false);
  // Width-aware label fit: no caller passes `compact`, yet buttons
  // sit 2-3 per row where lg padding (24x2) + icon + gap starve
  // the label to ~30-40dp and it wraps syllable by syllable
  // (Gabriel, font 1.3). A measured narrow button switches itself
  // to the compact geometry; full-width buttons keep the vivid
  // pill exactly as approved.
  const [measuredWidth, setMeasuredWidth] = useState(0);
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
  const flat = theme.components.cardStyle === "tonal" || theme.components.cardStyle === "flat";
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
    : palette;
  const styles = StyleSheet.create({
    button: {
      minHeight: 56,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: narrow ? theme.spacing.xs : theme.spacing.lg,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.button,
      borderCurve: theme.effects.cornerCurve,
      backgroundColor: effectivePalette.bg,
      borderWidth: 1,
      borderColor: effectivePalette.border,
      overflow: "hidden",
      ...(flat || effective === "ghost" ? null : shadowStyle(theme, theme.elevation.level1)),
    },
    stateLayer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: theme.colors.statePressed,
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
      fontSize: narrow ? typography.label : typography.body,
      lineHeight: (narrow ? typography.label : typography.body) * typography.lineHeightMultiplier,
      fontWeight: "800",
      letterSpacing: typography.letterSpacingLabel,
      textAlign: "center",
      flexShrink: 1,
      minWidth: 0,
    },
  });
  return (
    <Pressable
      onPressIn={() => {
        setPressed(true);
        press.handlers.onPressIn();
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
      }}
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
          {effective === "primary" && !disabled && theme.effects.gradientEnabled ? (
            <LinearGradient
              colors={[theme.areas.ai.gradient[0], theme.areas.ai.gradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          ) : null}
          {pressed && !disabled && !busy ? (
            <View style={styles.stateLayer} pointerEvents="none" />
          ) : null}
          <PressGlow press={press} color={effectivePalette.fg} />
          <View style={styles.row}>
            {busy ? (
              <ActivityIndicator color={effectivePalette.fg} size="small" />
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
}
