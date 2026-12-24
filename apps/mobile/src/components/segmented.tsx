import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import { usePressMotion } from "../motion";
import { useTheme, useTypography } from "../theme-context";
import { Chip } from "./chip";
import { dedupeOptionsByValue } from "./option-dedupe";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

interface SegmentedProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}

/**
 * Horizontally scrollable single-choice control. Material 3 renders
 * the authentic segmented button: one outlined full-radius container
 * with dividers, selected segment in secondaryContainer with a check
 * icon. Other themes use free chips (glass chips in Liquid Glass,
 * filled pills in One UI/goStudy, flat outlined in minimalist).
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: SegmentedProps<T>) {
  const theme = useTheme();
  // Duplicate values collided on key={option.value} (device console
  // error 2026-12-24); first occurrence wins, as in ChipRow.
  const uniqueOptions = dedupeOptionsByValue(options);
  const styles = StyleSheet.create({
    // Transparent over the ambient glass background; explicit theme
    // background elsewhere so no default-white layer shows under chips.
    scroll: {
      backgroundColor: theme.effects.translucent ? "transparent" : theme.colors.background,
    },
    row: { flexDirection: "row", gap: theme.spacing.sm, paddingVertical: theme.spacing.xs },
    // Chips variant: the inner radiogroup row carries the gap;
    // the scroll container must not double the vertical padding.
    segmentedRow: { flexDirection: "row", paddingVertical: theme.spacing.xs },
    segmented: {
      flexDirection: "row",
      borderWidth: 1,
      borderColor: theme.colors.outline,
      borderRadius: theme.shape.full,
      overflow: "hidden",
    },
  });
  if (theme.components.segmentedStyle === "segmented") {
    return (
      <ScrollView
        style={styles.scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.segmentedRow}
        accessibilityLabel={accessibilityLabel}
      >
        <View style={styles.segmented} accessibilityRole="radiogroup">
          {uniqueOptions.map((option, index) => (
            <Segment
              key={option.value}
              option={option}
              selected={option.value === value}
              first={index === 0}
              onPress={() => onChange(option.value)}
            />
          ))}
        </View>
      </ScrollView>
    );
  }
  return (
    <ScrollView
      style={styles.scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.row} accessibilityRole="radiogroup">
        {uniqueOptions.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            icon={option.icon}
            selected={option.value === value}
            accessibilityRole="radio"
            onPress={() => onChange(option.value)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function Segment<T extends string>({
  option,
  selected,
  first,
  onPress,
}: {
  option: SegmentOption<T>;
  selected: boolean;
  first: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const area = useAreaSurface();
  const press = usePressMotion({ haptic: "selection" });
  const [pressed, setPressed] = useState(false);
  const fg = selected
    ? theme.colors.onSecondaryContainer
    : area
      ? area.onContainer
      : theme.colors.onSurface;
  const styles = StyleSheet.create({
    segment: {
      // MD3 segmented button container height 40dp; the 48dp
      // touch target is restored with hitSlop on the Pressable.
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.xs,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.xs,
      backgroundColor: selected ? theme.colors.secondaryContainer : "transparent",
      borderLeftWidth: first ? 0 : 1,
      borderLeftColor: theme.colors.outline,
    },
    stateLayer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: theme.colors.statePressed,
    },
    label: {
      color: fg,
      fontSize: typography.label,
      fontWeight: "500",
      letterSpacing: typography.letterSpacingLabel,
    },
  });
  return (
    <Pressable
      hitSlop={{ top: 4, bottom: 4 }}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      onPressIn={() => {
        setPressed(true);
        press.handlers.onPressIn();
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
      }}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={option.label}
      accessibilityState={{ selected, checked: selected }}
    >
      <View style={styles.segment}>
        {pressed ? <View style={styles.stateLayer} pointerEvents="none" /> : null}
        {selected ? <Icon name="check" size={18} color={fg} /> : null}
        {option.icon && !selected ? <Icon name={option.icon} size={18} color={fg} /> : null}
        <Text style={styles.label}>{option.label}</Text>
      </View>
    </Pressable>
  );
}
