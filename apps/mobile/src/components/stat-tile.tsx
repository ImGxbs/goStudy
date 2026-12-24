/**
 * Big-number stat tiles (Direction A chip diet): statistics are
 * numbers to compare, not chips to tap. Each tile is a neutral
 * surface with the value large (tabular, so columns align) and
 * its label as a meta caption under it. Optional area accent tints
 * the icon badge + value; no gradient (budget intact).
 */
import { Children, isValidElement, memo, useMemo, type ReactNode } from "react";
import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-text";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icon";
import { TABULAR_NUMBERS, accentBadge, typeRoles } from "./ui-rhythm";

interface StatTileProps {
  /** The number itself, already localized/formatted ("85%", "42"). */
  value: string;
  /** What the number means ("Questões respondidas"). */
  label: string;
  icon?: IconName | undefined;
  area?: AreaTokens | undefined;
  /** Full sentence for assistive tech; defaults to "label: value". */
  accessibilityLabel?: string | undefined;
}

export const StatTile = memo(function StatTile({
  value,
  label,
  icon,
  area,
  accessibilityLabel,
}: StatTileProps) {
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  const badge = area ? accentBadge(theme, area.accent) : null;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        tile: {
          flex: 1,
          minWidth: 0,
          // Print stat card: 204px = 91dp, inset 36px = 16dp.
          minHeight: 92,
          gap: theme.spacing.xs,
          padding: 16,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.effects.translucent
            ? theme.colors.glassBorder
            : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceContainerLow,
          overflow: "hidden" as const,
        },
        badge: {
          width: 36,
          height: 36,
          borderRadius: theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: 1,
          borderColor: badge?.borderColor ?? "transparent",
          backgroundColor: badge?.backgroundColor ?? theme.colors.surfaceContainerHighest,
          alignItems: "center",
          justifyContent: "center",
        },
        value: {
          // Print stat value is white; accent stays on the icon badge.
          color: theme.colors.onSurface,
          ...roles.statValue,
          ...TABULAR_NUMBERS,
          flexShrink: 1,
          minWidth: 0,
        },
        label: {
          color: theme.colors.onSurfaceMuted,
          ...roles.meta,
          flexShrink: 1,
          minWidth: 0,
        },
      }),
    [theme, roles, area, badge?.backgroundColor, badge?.borderColor],
  );
  return (
    <View accessible accessibilityLabel={accessibilityLabel ?? `${label}: ${value}`}>
      <GlassSurface style={styles.tile}>
        {icon ? (
          <View style={styles.badge}>
            <Icon
              name={icon}
              size={18}
              color={area ? area.accent : theme.colors.onSurfaceVariant}
            />
          </View>
        ) : null}
        <Text style={styles.value}>{value}</Text>
        <Text style={styles.label}>{label}</Text>
      </GlassSurface>
    </View>
  );
});

/**
 * Two-column grid of stat tiles. Children pair up row by row; an
 * odd last tile spans the full row (same rule as CardRow).
 */
export function StatTileGrid({ children }: { children: ReactNode }) {
  const items = Children.toArray(children).filter(isValidElement);
  const rows: (typeof items)[] = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push(items.slice(index, index + 2));
  }
  return (
    <View style={{ gap: 12 }}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={{ flexDirection: "row", gap: 12, minWidth: 0 }}>
          {row.map((child) => (
            <View key={child.key} style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
              {child}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
