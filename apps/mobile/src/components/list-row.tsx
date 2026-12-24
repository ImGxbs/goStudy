import { Children, isValidElement, memo, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Entrance, usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { ICON_SIZES, registryIcon } from "./icon-registry";
import { RHYTHM, TABULAR_NUMBERS, accentBadge, typeRoles } from "./ui-rhythm";

interface ListRowProps {
  label: string;
  value?: string | undefined;
  subtitle?: string | undefined;
  icon?: IconName | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  selected?: boolean | undefined;
  accessibilityLabel?: string | undefined;
  /**
   * Direction A: tint badge/icon/value with this area's accent on
   * neutral surfaces (no gradient). Inside an area card the
   * surface context already tints; this is for hub navigation.
   */
  area?: AreaTokens | undefined;
}

/**
 * Scannable row: optional icon badge, label + muted subtitle, value
 * and chevron when interactive. >=56dp, selection via state + check.
 * Navigation rows group inside NavGroup (one surface, hairline
 * dividers) instead of each becoming its own card.
 */
export const ListRow = memo(function ListRow({
  label,
  value,
  subtitle,
  icon,
  onPress,
  selected,
  accessibilityLabel,
  area: areaProp,
}: ListRowProps) {
  const theme = useTheme();
  const typography = useTypography();
  const surfaceArea = useAreaSurface();
  const area = areaProp ?? surfaceArea;
  const roles = typeRoles(typography);
  const badgeTint = area && !surfaceArea ? accentBadge(theme, area.accent) : null;
  const press = usePressMotion({ haptic: "selection" });
  // M6: on an area gradient, neutral muted fails AA — area tokens win.
  const labelColor = surfaceArea ? surfaceArea.onContainer : theme.colors.onSurface;
  const mutedColor = surfaceArea ? surfaceArea.onContainerMuted : theme.colors.onSurfaceMuted;
  const styles = StyleSheet.create({
    row: {
      minHeight: RHYTHM.navRowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
    },
    badge: {
      width: 44,
      height: 44,
      borderRadius: theme.shape.tile,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: badgeTint && !selected ? 1 : 0,
      borderColor: badgeTint?.borderColor ?? "transparent",
      backgroundColor: selected
        ? theme.colors.chipSelectedSurface
        : (badgeTint?.backgroundColor ?? theme.colors.surfaceContainerHighest),
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    texts: { flex: 1, minWidth: 0, gap: 2 },
    label: { color: labelColor, ...roles.cardTitle },
    subtitle: { color: mutedColor, ...roles.meta, ...TABULAR_NUMBERS },
    value: {
      color: area && !surfaceArea ? area.accent : mutedColor,
      ...roles.cardTitle,
      ...TABULAR_NUMBERS,
      // A long value (en-US) must not starve the label into
      // syllable wraps; it wraps inside its own half instead.
      flexShrink: 1,
      minWidth: 0,
      maxWidth: "45%",
      textAlign: "right",
    },
  });
  const content = (
    <>
      {icon ? (
        <View style={styles.badge}>
          <Icon
            name={selected ? registryIcon("check") : icon}
            size={ICON_SIZES.row}
            color={
              selected
                ? theme.colors.onChipSelectedSurface
                : area && !surfaceArea
                  ? area.accent
                  : theme.colors.onSurfaceVariant
            }
          />
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {onPress ? (
        <Icon name={registryIcon("chevron")} size={ICON_SIZES.row} color={mutedColor} />
      ) : null}
    </>
  );
  if (!onPress) {
    return (
      <Entrance>
        <View style={styles.row}>{content}</View>
      </Entrance>
    );
  }
  return (
    <Entrance>
      <Pressable
        {...press.handlers}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={
          accessibilityLabel ?? [label, subtitle, value].filter(Boolean).join(": ")
        }
        accessibilityState={selected === undefined ? undefined : { selected }}
      >
        <Animated.View style={[styles.row, press.style]}>{content}</Animated.View>
      </Pressable>
    </Entrance>
  );
});

/**
 * Grouped navigation (Direction A list density): rows share one
 * neutral surface with hairline dividers inset past the badge,
 * instead of a grid of identical compact cards. Each row keeps
 * its 56dp floor and >=48dp target; compact cards remain only
 * where live meta earns the bigger surface.
 */
export function NavGroup({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <GlassSurface
      style={{
        borderRadius: theme.shape.card,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.effects.translucent
          ? theme.colors.glassBorder
          : theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceContainerLow,
        paddingHorizontal: RHYTHM.cardPadding,
        paddingVertical: theme.spacing.xs,
        overflow: "hidden",
        ...shadowStyle(theme, theme.elevation.level1),
      }}
    >
      {items.map((child, index) => (
        <View key={child.key}>
          {index > 0 ? (
            <View
              style={{
                height: 1,
                marginLeft: 44 + theme.spacing.md,
                backgroundColor: theme.colors.divider,
              }}
            />
          ) : null}
          {child}
        </View>
      ))}
    </GlassSurface>
  );
}
