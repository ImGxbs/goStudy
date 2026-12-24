/**
 * Quiet 48dp icon-only button (slice 1 question extras: bookmark,
 * confidence, hint, note, report). Meaning is carried by the
 * accessibility label; selected state pairs the filled icon
 * variant (caller) with the selected chip surface + border and
 * accessibilityState — never color alone. Press motion is the
 * subtle selection squash; no entrance animation (seen on every
 * question, so it stays instant).
 */
import { Animated, Pressable, StyleSheet } from "react-native";

import { usePressMotion } from "../motion";
import { useTheme } from "../theme-context";
import { Icon, type IconName } from "./icon";

export function IconButton({
  icon,
  label,
  selected = false,
  busy = false,
  onPress,
}: {
  icon: IconName;
  /** Accessibility label (icon-only button). */
  label: string;
  selected?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const press = usePressMotion({ haptic: "selection" });
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, busy }}
      hitSlop={2}
    >
      <Animated.View
        style={[
          styles.button,
          {
            backgroundColor: selected ? theme.colors.chipSelectedSurface : theme.colors.chipSurface,
            borderColor: selected ? theme.colors.chipSelectedSurface : theme.colors.chipBorder,
          },
          press.style,
        ]}
      >
        <Icon
          name={icon}
          size={22}
          color={selected ? theme.colors.onChipSelectedSurface : theme.colors.onChipSurface}
        />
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
