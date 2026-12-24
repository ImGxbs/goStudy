import { Children, isValidElement, memo, useMemo, type ReactNode } from "react";
import { LinearGradient } from "expo-linear-gradient";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-text";

import { usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { registryIcon } from "./icon-registry";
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
  const lowEnd = useLowEndMode();
  const surfaceArea = useAreaSurface();
  const area = areaProp ?? surfaceArea;
  const roles = typeRoles(typography);
  const badgeTint = area && !surfaceArea ? accentBadge(theme, area.accent) : null;
  const press = usePressMotion({ haptic: "selection" });
  // M6: on an area gradient, neutral muted fails AA — area tokens win.
  const labelColor = surfaceArea ? surfaceArea.onContainer : theme.colors.onSurface;
  const mutedColor = surfaceArea ? surfaceArea.onContainerMuted : theme.colors.onSurfaceMuted;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          minHeight: RHYTHM.navRowHeight,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingVertical: 12,
        },
        badge: {
          // Print row tile: 96px = 43dp, radius 28px = 13dp,
          // filled with the area gradient (see render below).
          width: 43,
          height: 43,
          borderRadius: theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: badgeTint && !selected ? 1 : 0,
          borderColor: badgeTint?.borderColor ?? "transparent",
          backgroundColor: selected
            ? theme.colors.chipSelectedSurface
            : area && !surfaceArea
              ? area.container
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
      }),
    [
      theme,
      roles,
      badgeTint?.backgroundColor,
      badgeTint?.borderColor,
      selected,
      area,
      surfaceArea,
      labelColor,
      mutedColor,
    ],
  );
  const content = (
    <>
      {icon ? (
        area && !surfaceArea && !selected && !lowEnd ? (
          <LinearGradient
            colors={[area.gradient[0], area.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.badge}
          >
            <Icon name={icon} size={21} color={area.onContainer} />
          </LinearGradient>
        ) : (
          <View style={styles.badge}>
            <Icon
              name={selected ? registryIcon("check") : icon}
              size={21}
              color={
                selected
                  ? theme.colors.onChipSelectedSurface
                  : area && !surfaceArea
                    ? area.onContainer
                    : theme.colors.onSurfaceVariant
              }
            />
          </View>
        )
      ) : null}
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {onPress ? <Icon name={registryIcon("chevron")} size={21} color={mutedColor} /> : null}
    </>
  );
  // No per-row Entrance: a hub mounts dozens of rows and each
  // Animated.View + timing competed with first scroll; the
  // parent card/section cascade carries the entrance motion.
  if (!onPress) {
    return <View style={styles.row}>{content}</View>;
  }
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [label, subtitle, value].filter(Boolean).join(": ")}
      accessibilityState={selected === undefined ? undefined : { selected }}
    >
      <Animated.View style={[styles.row, press.style]}>{content}</Animated.View>
    </Pressable>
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
  // Identity prints: each navigation row is its own dark card with
  // breathing room, not one grouped surface with hairlines.
  return (
    <View style={{ gap: 12 }}>
      {items.map((child) => (
        <GlassSurface
          key={child.key}
          style={{
            // Print row card: radius 44px = 20dp, flat surface,
            // 16dp side inset, row itself carries the 75dp floor.
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
            backgroundColor: theme.colors.surfaceContainerLow,
            paddingHorizontal: 16,
            overflow: "hidden",
          }}
        >
          {child}
        </GlassSurface>
      ))}
    </View>
  );
}
