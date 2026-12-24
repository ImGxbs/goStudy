/**
 * Loading skeletons (Direction A §7): static placeholders with the
 * exact geometry of the hub/section they stand in for, so content
 * landing never shifts the layout. No shimmer and no animation —
 * weak devices, reduced motion and calm all get the same still
 * surface, and assistive tech hears one "loading" label instead
 * of a spinner with no context.
 *
 * Inline errors pair with Notice + retry (learning/shared.tsx);
 * native Alert stays only for destructive confirmation.
 */
import type { ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";

import { useTheme } from "../theme-context";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { RHYTHM, SKELETON_GEOMETRY } from "./ui-rhythm";

function SkeletonBlock({ style, children }: { style: ViewStyle; children?: ReactNode }) {
  const theme = useTheme();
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
        overflow: "hidden",
        ...shadowStyle(theme, theme.elevation.level1),
        ...style,
      }}
    >
      {children}
    </GlassSurface>
  );
}

function SkeletonBar({ widthPercent, height = 14 }: { widthPercent: number; height?: number }) {
  const theme = useTheme();
  const width = `${widthPercent}%` as ViewStyle["width"];
  return (
    <View
      style={{
        width,
        height,
        borderRadius: theme.shape.full,
        backgroundColor: theme.colors.surfaceVariant,
      }}
    />
  );
}

/**
 * Hub skeleton: hero (248) + one compact-card row (112) + grouped
 * nav rows (56), at the section rhythm (32/16). Matches the
 * Estudar/Praticar/Progresso hub geometry.
 */
export function HubSkeleton() {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = StyleSheet.create({
    stack: { gap: RHYTHM.sectionGap },
    hero: {
      minHeight: SKELETON_GEOMETRY.heroHeight,
      padding: RHYTHM.heroPadding,
      justifyContent: "flex-end",
      gap: theme.spacing.sm,
    },
    row: { flexDirection: "row", gap: theme.spacing.md },
    compact: {
      flex: 1,
      minWidth: 0,
      minHeight: SKELETON_GEOMETRY.compactCardHeight,
      padding: RHYTHM.cardPadding,
      gap: theme.spacing.sm,
    },
    navGroup: { paddingHorizontal: RHYTHM.cardPadding, paddingVertical: theme.spacing.xs },
    navRow: {
      minHeight: SKELETON_GEOMETRY.navRowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
    },
    badge: {
      width: 44,
      height: 44,
      borderRadius: theme.shape.tile,
      backgroundColor: theme.colors.surfaceVariant,
    },
  });
  return (
    <View
      style={styles.stack}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("ui.loading")}
      accessibilityLiveRegion="polite"
    >
      <SkeletonBlock style={styles.hero}>
        <SkeletonBar widthPercent={72} height={22} />
        <SkeletonBar widthPercent={48} />
      </SkeletonBlock>
      <View style={styles.row}>
        {[0, 1].map((index) => (
          <SkeletonBlock key={index} style={styles.compact}>
            <View style={styles.badge} />
            <SkeletonBar widthPercent={80} />
            <SkeletonBar widthPercent={55} height={12} />
          </SkeletonBlock>
        ))}
      </View>
      <SkeletonBlock style={styles.navGroup}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={styles.navRow}>
            <View style={styles.badge} />
            <SkeletonBar widthPercent={60} />
          </View>
        ))}
      </SkeletonBlock>
    </View>
  );
}

/**
 * Section skeleton: section header (36) glued (8) to two neutral
 * cards at card padding 16 — the deep-section geometry.
 */
export function SectionSkeleton() {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = StyleSheet.create({
    stack: { gap: RHYTHM.sectionGap },
    group: { gap: RHYTHM.headerGap },
    header: {
      minHeight: SKELETON_GEOMETRY.sectionHeaderHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
    },
    card: {
      minHeight: SKELETON_GEOMETRY.compactCardHeight,
      padding: RHYTHM.cardPadding,
      gap: theme.spacing.sm,
    },
  });
  return (
    <View
      style={styles.stack}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("ui.loading")}
      accessibilityLiveRegion="polite"
    >
      {[0, 1].map((group) => (
        <View key={group} style={styles.group}>
          <View style={styles.header}>
            <SkeletonBar widthPercent={42} height={18} />
          </View>
          <SkeletonBlock style={styles.card}>
            <SkeletonBar widthPercent={85} />
            <SkeletonBar widthPercent={65} height={12} />
            <SkeletonBar widthPercent={50} height={12} />
          </SkeletonBlock>
        </View>
      ))}
    </View>
  );
}
