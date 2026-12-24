import { memo, useMemo, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import { usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme, useTypography } from "../theme-context";
import { useAreaSurface } from "./gradient-surface";
import type { IconName } from "./icon";
import { RHYTHM, accentBadge, typeRoles } from "./ui-rhythm";

interface SectionHeaderProps {
  title: string;
  subtitle?: string | undefined;
  icon?: IconName | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
  /**
   * Direction A: tint the icon badge with this area's accent when
   * the header sits on a neutral hub surface (inside an area card
   * the surface context already provides it).
   */
  area?: AreaTokens | undefined;
}

/**
 * Section title (17/800 role) with a tinted icon badge and a
 * >=48dp text action. The badge wash is area.accent at low alpha
 * (primary when no area), never a gradient.
 */
export const SectionHeader = memo(function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
  area: areaProp,
}: SectionHeaderProps) {
  const theme = useTheme();
  const typography = useTypography();
  const surfaceArea = useAreaSurface();
  const area = areaProp ?? surfaceArea;
  const press = usePressMotion({ haptic: "selection" });
  const roles = typeRoles(typography);
  const accent = area ? area.accent : theme.colors.primary;
  const badge = accentBadge(theme, accent);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
        badge: {
          width: 36,
          height: 36,
          borderRadius: theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: 1,
          // On a vivid area surface the wash would vanish into the
          // gradient; the glass tile tokens carry it there instead.
          borderColor: surfaceArea ? surfaceArea.glassBorder : badge.borderColor,
          backgroundColor: surfaceArea ? surfaceArea.glassSurface : badge.backgroundColor,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        texts: { flex: 1, minWidth: 0, gap: 2 },
        title: {
          color: surfaceArea ? surfaceArea.onContainer : theme.colors.onSurface,
          ...roles.section,
        },
        // Emphasis budget type tiers: subtitle/action are meta tier
        // (weight carries the difference), so a hub screen stays in
        // hero/content/meta sizes instead of adding a label size.
        subtitle: {
          color: surfaceArea ? surfaceArea.onContainerMuted : theme.colors.onSurfaceMuted,
          ...roles.meta,
          fontWeight: "500",
        },
        action: {
          minHeight: 48,
          justifyContent: "center",
          paddingHorizontal: theme.spacing.sm,
          // The action never shrinks: flexShrink/minWidth 0 here let
          // the title column squeeze "Fechar" into one letter per
          // line (Gabriel screenshot, 2026-12-24). The title texts
          // column is the flexible one (flex 1, minWidth 0).
          flexShrink: 0,
        },
        actionLabel: {
          color: surfaceArea ? surfaceArea.onContainer : accent,
          ...roles.meta,
          fontWeight: "800",
          textAlign: "right",
        },
      }),
    [theme, roles, surfaceArea, accent, badge.backgroundColor, badge.borderColor],
  );
  return (
    <View style={styles.container}>
      <View style={styles.texts}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable
          style={{ flexShrink: 0 }}
          {...press.handlers}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Animated.View style={[styles.action, press.style]}>
            <Text style={styles.actionLabel} numberOfLines={1}>
              {actionLabel}
            </Text>
          </Animated.View>
        </Pressable>
      ) : null}
    </View>
  );
});

/**
 * A titled section: header glued to its content (8dp) so grouping
 * reads by proximity; hub stacks put 32dp between SectionGroups
 * (RHYTHM.sectionGap). Replaces the flat uniform-16 rhythm where
 * a header floated as far from its cards as from the section above.
 */
export function SectionGroup({
  title,
  subtitle,
  icon,
  area,
  actionLabel,
  onAction,
  children,
}: SectionHeaderProps & { children: ReactNode }) {
  return (
    <View style={{ gap: RHYTHM.headerGap }}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        icon={icon}
        area={area}
        actionLabel={actionLabel}
        onAction={onAction}
      />
      {children}
    </View>
  );
}
