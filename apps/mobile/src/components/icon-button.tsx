/**
 * Quiet 48dp icon-only button (slice 1 question extras: bookmark,
 * confidence, hint, note, report). Meaning is carried by the
 * accessibility label; selected state pairs the filled icon
 * variant (caller) with the selected chip surface + border and
 * accessibilityState — never color alone. Press motion is the
 * subtle selection squash; no entrance animation (seen on every
 * question, so it stays instant).
 */
import { useState } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";

import { usePressMotion } from "../motion";
import { useTheme } from "../theme-context";
import { FUNCTIONAL_GLASS } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icon";

export function IconButton({
  icon,
  label,
  selected = false,
  busy = false,
  glass = false,
  testID,
  onPress,
}: {
  icon: IconName;
  /** Accessibility label (icon-only button). */
  label: string;
  selected?: boolean;
  busy?: boolean;
  /**
   * Regular glass circle for the floating functional layer only
   * (sheet close, modal close over content/media). In-flow icon
   * buttons stay standard material. No change outside Liquid Glass.
   */
  glass?: boolean;
  testID?: string | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  const press = usePressMotion({ haptic: "selection" });
  const [pressed, setPressed] = useState(false);
  const expressive = theme.components.expressive;
  const glassActive = glass && theme.effects.translucent && !expressive;
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      onPressIn={(event) => {
        setPressed(true);
        press.handlers.onPressIn(event);
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
      }}
      android_ripple={
        theme.components.stateLayer
          ? { color: theme.colors.statePressed, borderless: true }
          : undefined
      }
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, busy }}
      hitSlop={expressive ? 4 : 2}
    >
      <Animated.View style={press.style}>
        <GlassSurface
          material={glassActive ? FUNCTIONAL_GLASS : undefined}
          nativeLiquidGlass={glassActive}
          style={{
            ...styles.button,
            ...(glassActive
              ? {
                  // Regular glass circle (Apple sheet close):
                  // light frosted fill, not the dark island tint
                  // — on device the island fill read as a solid
                  // black disc on the sheet (2026-12-27).
                  backgroundColor: theme.colors.glassSurface,
                  borderColor: theme.colors.glassBorder,
                }
              : expressive
                ? {
                    width: theme.components.iconButtonSize,
                    height: theme.components.iconButtonSize,
                    minWidth: theme.components.iconButtonSize,
                    minHeight: theme.components.iconButtonSize,
                    borderRadius: pressed
                      ? theme.components.iconButtonPressedRadius
                      : selected
                        ? theme.components.iconButtonSquareRadius
                        : theme.shape.full,
                    backgroundColor: selected ? theme.colors.secondaryContainer : "transparent",
                    borderColor: "transparent",
                    borderWidth: 0,
                  }
                : {
                    backgroundColor: selected
                      ? theme.colors.chipSelectedSurface
                      : theme.colors.chipSurface,
                    borderColor: selected
                      ? theme.colors.chipSelectedSurface
                      : theme.colors.chipBorder,
                  }),
          }}
        >
          <Icon
            name={icon}
            size={expressive ? 24 : 22}
            color={
              glassActive
                ? theme.colors.onSurface
                : expressive
                  ? selected
                    ? theme.colors.onSecondaryContainer
                    : theme.colors.onSurfaceVariant
                  : selected
                    ? theme.colors.onChipSelectedSurface
                    : theme.colors.onChipSurface
            }
          />
        </GlassSurface>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    minWidth: 48,
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});
