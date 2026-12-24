import { useEffect, useMemo, useRef, memo } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";

import {
  radioAccessibilityState,
  spokenLabel,
  switchAccessibilityState,
  validRadioPosition,
  type RadioPosition,
} from "./accessibility-logic";
import { Text } from "./app-text";

import { usePressMotion, useReducedMotion } from "../motion";
import { resolveMotion } from "../motion-logic";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { TABULAR_NUMBERS } from "./ui-rhythm";
import { Icon, type IconName } from "./icon";

interface ChipProps {
  label: string;
  icon?: IconName | undefined;
  selected?: boolean | undefined;
  tone?: "neutral" | "primary" | "success" | "warning" | "error";
  onPress?: (() => void | Promise<void>) | undefined;
  /** Slice 7: long-press secondary action (e.g. delete a saved preset). */
  onLongPress?: (() => void) | undefined;
  accessibilityLabel?: string | undefined;
  /**
   * Segmented/matching single-choice chips announce as radios
   * (checked + position); boolean setting chips announce as
   * switches (on/off). Spoken only, zero visual change.
   */
  accessibilityRole?: "button" | "radio" | "switch" | undefined;
  position?: RadioPosition | undefined;
  /** Compact meta chip (question subject/topic/banca rows): smaller
      type and padding so metadata never competes with the stem.
      Non-interactive meta chips may be under 48dp; interactive
      small chips keep the 48dp target. */
  size?: "regular" | "small" | undefined;
}

/**
 * Selectable filter/state chip ONLY (Direction A chip diet):
 * metadata that cannot be tapped is a MetaLine caption, statistics
 * are StatTiles, question meta is QuestionMetaLine. Do not add new
 * non-interactive chips for labels/counts.
 *
 * Authentic per theme: MD3 outlined chip
 * (transparent + outline, small 8 radius, selected =
 * secondaryContainer), Liquid Glass blurred glass chip, One UI /
 * goStudy filled pill, minimalist flat outlined. Selected state
 * uses container + check icon + accessibilityState — never color
 * alone. Pressed state layer (MD3 10%) overlays the chip.
 * Interactive chips are at least 48dp tall.
 */
export const Chip = memo(function Chip({
  label,
  icon,
  selected = false,
  tone = "neutral",
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityRole = "button",
  position,
  size = "regular",
}: ChipProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const press = usePressMotion({ haptic: "selection" });
  // Selection pop: becoming selected springs in (filter/mode swaps
  // read as one motion with the content fade-through). First mount
  // and reduced motion render settled.
  const pop = useRef(new Animated.Value(1)).current;
  const wasSelected = useRef(selected);
  useEffect(() => {
    if (selected && !wasSelected.current && !reduced) {
      pop.setValue(
        1 - resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).maxScaleDeviation,
      );
      const animation = Animated.spring(pop, {
        toValue: 1,
        ...resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).spring,
        useNativeDriver: true,
      });
      animation.start();
      wasSelected.current = selected;
      return () => animation.stop();
    }
    wasSelected.current = selected;
    return undefined;
  }, [selected, reduced, pop, theme]);
  const tones = {
    neutral: { bg: theme.colors.chipSurface, fg: theme.colors.onChipSurface },
    primary: { bg: theme.colors.chipSelectedSurface, fg: theme.colors.onChipSelectedSurface },
    success: { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    warning: { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer },
  } as const;
  const palette = selected ? tones.primary : tones[tone];
  const styles = useMemo(
    () =>
      StyleSheet.create({
        chip: {
          // Print chip: ~64px = 29dp tall, 26px = 12dp side
          // padding; interactive chips keep the 48dp target.
          minHeight: onPress ? 48 : size === "small" ? 28 : 32,
          // Short labels ("Sim"/"OK") still get a 48dp-wide target.
          minWidth: onPress ? 48 : undefined,
          justifyContent: "center",
          maxWidth: "100%",
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: theme.spacing.xs,
          paddingHorizontal: size === "small" ? 12 : 14,
          paddingVertical: theme.spacing.xs,
          borderRadius: theme.shape.chip,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: palette.bg,
          borderWidth: 1,
          borderColor: selected ? theme.colors.chipSelectedSurface : theme.colors.chipBorder,
          overflow: "hidden" as const,
        },
        label: {
          color: palette.fg,
          fontSize: size === "small" ? typography.questionMeta : typography.label,
          fontWeight: size === "small" ? "600" : "700",
          letterSpacing: typography.letterSpacingLabel,
          lineHeight:
            (size === "small" ? typography.questionMeta : typography.label) *
            typography.lineHeightMultiplier,
          flexShrink: 1,
          minWidth: 0,
          ...TABULAR_NUMBERS,
        },
      }),
    [theme, typography, onPress, size, palette.bg, palette.fg, selected],
  );
  const content = (
    <>
      {selected ? <Icon name="check" size={size === "small" ? 15 : 18} color={palette.fg} /> : null}
      {icon && !selected ? (
        <Icon name={icon} size={size === "small" ? 15 : 18} color={palette.fg} />
      ) : null}
      <Text style={styles.label}>{label}</Text>
    </>
  );
  const radioPosition = accessibilityRole === "radio" ? validRadioPosition(position) : null;
  if (!onPress) {
    return (
      <Animated.View
        style={{ alignSelf: "flex-start", maxWidth: "100%", transform: [{ scale: pop }] }}
      >
        <GlassSurface style={styles.chip} intensityScale={0.8}>
          {content}
        </GlassSurface>
      </Animated.View>
    );
  }
  return (
    <Animated.View
      style={{ alignSelf: "flex-start", maxWidth: "100%", transform: [{ scale: pop }] }}
    >
      <Pressable
        {...press.handlers}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={spokenLabel([
          accessibilityLabel ?? label,
          radioPosition ? t("practice.alternativePosition", radioPosition) : null,
        ])}
        accessibilityState={
          accessibilityRole === "radio"
            ? radioAccessibilityState(selected)
            : accessibilityRole === "switch"
              ? switchAccessibilityState(selected)
              : { selected }
        }
      >
        <Animated.View style={press.style}>
          <GlassSurface style={styles.chip} intensityScale={0.8}>
            {content}
          </GlassSurface>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
});
