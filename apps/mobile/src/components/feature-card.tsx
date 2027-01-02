import { memo, useMemo } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";

import { PressGlow, usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { GlassIconTile, GradientSurface, useEmphasisClaim } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { registryIcon } from "./icon-registry";
import { ProgressBar } from "./progress-bar";
import { TABULAR_NUMBERS, accentBadge, compactCardLine, typeRoles } from "./ui-rhythm";

interface FeatureCardProps {
  area: AreaTokens;
  icon: IconName;
  title: string;
  subtitle?: string | undefined;
  /** Optional status line, e.g. a real count or due indicator. */
  meta?: string | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  /**
   * Emphasis budget (theory item 1): "vivid" claims the screen's
   * ONE gradient slot (gradient = do this now) and demotes to
   * compact neutral + area tint when a hero/another vivid card
   * already owns it. Default is "compact" — vivid is opt-in, so a
   * new card can never silently spend the budget.
   */
  variant?: "vivid" | "compact" | "row" | undefined;
  /** Optional x/y progress bar (Netflix-style continue signal). */
  progress?: { value: number; label: string } | undefined;
  /** Maestro/RNTL selector (slice 5); no behavior change. */
  testID?: string | undefined;
}

/**
 * Base-style area card from Gabriel's approved mockup: vivid
 * gradient, glass icon tile top-left, bold white title and soft
 * muted subtitle anchored low, oversized translucent icon bleeding
 * off the edge. Used in 2-column grids on home/hubs. Color is
 * never the only signal — icon + title text carry the meaning.
 *
 * The compact variant keeps the same content contract on a neutral
 * surface at ~112dp so secondary functions stop competing with the
 * hero (equal-weight cards were the audit's core complaint).
 *
 * Direction A "Cor e ritmo": compact cards tint badge, icon, meta
 * and progress with `area.accent` (wash + hairline, no gradient —
 * the vivid budget is untouched), so ~19 tools no longer read as
 * identical charcoal. Text contract: subtitle XOR meta, live meta
 * wins (see compactCardLine).
 */
export const FeatureCard = memo(function FeatureCard({
  area,
  icon,
  title,
  subtitle,
  meta,
  onPress,
  variant = "compact",
  progress,
  testID,
}: FeatureCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  const lowEnd = useLowEndMode();
  // Pilot P1: feature cards are primary rank — gel + bloom.
  const press = usePressMotion({ hierarchy: "primary", haptic: "light" });
  const vividClaim = useEmphasisClaim(variant === "vivid" ? "feature" : null);
  const row = variant === "row";
  const compact = variant === "compact" || (!row && !vividClaim);
  const roles = typeRoles(typography);
  const badge = accentBadge(theme, area.accent);
  const compactLine = compactCardLine(subtitle, meta);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        // Vivid floor 152 (was 176) + tighter vertical padding/gap:
        // tile + one-line title/subtitle intrinsically need ~150dp, so
        // 176 left a band of empty gradient on short-subtitle cards.
        // Row equalization is preserved by flex: 1 on pressable/card —
        // a taller sibling still stretches this card to match.
        // Print geometry: row 168px=75dp, 2-col subject card
        // 288px=129dp, vivid feature card a step taller.
        pressable: { flex: 1, minWidth: 0, minHeight: row ? 75 : compact ? 128 : 140 },
        card: { flex: 1, minWidth: 0, minHeight: compact ? 128 : 140 },
        content: {
          flex: 1,
          paddingHorizontal: 16,
          paddingVertical: 16,
          justifyContent: "space-between",
          gap: compact ? theme.spacing.sm : theme.spacing.md,
        },
        rowSurface: {
          flex: 1,
          minHeight: 75,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.effects.translucent
            ? theme.colors.glassBorder
            : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceContainerLow,
          overflow: "hidden",
        },
        rowTile: {
          width: 42,
          height: 42,
          borderRadius: theme.shape.tile,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        rowTexts: { flex: 1, minWidth: 0, gap: 2 },
        rowTitle: { color: theme.colors.onSurface, ...roles.cardTitle, fontWeight: "800" as const },
        rowSubtitle: {
          color: theme.colors.onSurfaceMuted,
          ...roles.meta,
          fontWeight: "500" as const,
        },
        compactSurface: {
          flex: 1,
          minHeight: 128,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.effects.translucent
            ? theme.colors.glassBorder
            : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceContainerLow,
          overflow: "hidden",
        },
        compactTop: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
        compactMeta: { flex: 1, minWidth: 0, textAlign: "right" },
        compactBadge: {
          width: 36,
          height: 36,
          borderRadius: theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: 1,
          borderColor: badge.borderColor,
          backgroundColor: badge.backgroundColor,
          alignItems: "center",
          justifyContent: "center",
        },
        // Full content width: the old 92% cap starved half-grid
        // titles at font 1.3 (single words broke mid-word).
        texts: { gap: theme.spacing.xs, maxWidth: "100%", minWidth: 0, flexShrink: 1 },
        title: compact
          ? { color: theme.colors.onSurface, ...roles.cardTitle }
          : { color: area.onContainer, ...roles.section },
        subtitle: compact
          ? { color: theme.colors.onSurfaceMuted, ...roles.meta, ...TABULAR_NUMBERS }
          : { color: area.onContainerMuted, ...roles.meta, fontWeight: "500" as const },
        meta: {
          color: compact ? area.accent : area.onContainer,
          ...roles.meta,
          fontWeight: "800" as const,
          ...TABULAR_NUMBERS,
        },
      }),
    [theme, roles, row, compact, area, badge.backgroundColor, badge.borderColor],
  );
  const texts = (
    <View style={styles.texts}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      {progress ? (
        <ProgressBar
          value={progress.value}
          accessibilityLabel={progress.label}
          color={compact ? theme.colors.success : theme.colors.ctaSurface}
        />
      ) : null}
    </View>
  );
  const bloom = onPress ? (
    <PressGlow
      press={press}
      color={vividClaim && !row && !compact ? area.onContainer : theme.colors.onSurface}
    />
  ) : null;
  const content = row ? (
    <GlassSurface style={styles.rowSurface}>
      {bloom}
      {theme.effects.gradientEnabled ? (
        // Print / Liquid Glass tinted tile.
        <LinearGradient
          colors={lowEnd ? [area.container, area.container] : [area.gradient[0], area.gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.rowTile}
        >
          <Icon name={icon} size={21} color={area.onContainer} />
        </LinearGradient>
      ) : theme.components.cardStyle === "neutral" ? (
        // One UI 9.0: saturated Settings tile, white glyph.
        <View style={[styles.rowTile, { backgroundColor: area.accent }]}>
          <Icon name={icon} size={21} color={theme.colors.onFilledButton} />
        </View>
      ) : (
        // Material 3 / minimalist: no vivid tile — tonal wash
        // badge + accent glyph, same geometry (slice 4).
        <View
          style={[
            styles.rowTile,
            {
              backgroundColor: badge.backgroundColor,
              borderWidth: 1,
              borderColor: badge.borderColor,
            },
          ]}
        >
          <Icon name={icon} size={21} color={area.accent} />
        </View>
      )}
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle}>{title}</Text>
        {compactLine ? <Text style={styles.rowSubtitle}>{compactLine}</Text> : null}
      </View>
      {onPress ? (
        <Icon name={registryIcon("chevron")} size={22} color={theme.colors.onSurfaceMuted} />
      ) : null}
    </GlassSurface>
  ) : compact ? (
    <GlassSurface style={styles.compactSurface}>
      {bloom}
      <View style={styles.content}>
        <View style={styles.compactTop}>
          <View
            style={[
              styles.compactBadge,
              theme.components.cardStyle === "neutral"
                ? { backgroundColor: area.accent, borderWidth: 0 }
                : null,
            ]}
          >
            <Icon
              name={icon}
              size={20}
              color={
                theme.components.cardStyle === "neutral" ? theme.colors.onFilledButton : area.accent
              }
            />
          </View>
          {meta ? <Text style={[styles.meta, styles.compactMeta]}>{meta}</Text> : null}
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{title}</Text>
          {/* Subtitle XOR meta: meta already sits top-right. */}
          {!meta && compactLine ? <Text style={styles.subtitle}>{compactLine}</Text> : null}
          {progress ? (
            <ProgressBar
              value={progress.value}
              accessibilityLabel={progress.label}
              color={area.accent}
            />
          ) : null}
        </View>
      </View>
    </GlassSurface>
  ) : (
    <GradientSurface area={area} decorativeIcon={icon} style={styles.card} vivid={vividClaim}>
      {bloom}
      <View style={styles.content}>
        <GlassIconTile area={area} icon={icon} />
        {texts}
      </View>
    </GradientSurface>
  );
  if (!onPress) return <View style={styles.pressable}>{content}</View>;
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      style={styles.pressable}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={meta ? `${title}. ${meta}` : title}
      accessibilityHint={subtitle}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>{content}</Animated.View>
    </Pressable>
  );
});

interface DoneRowProps {
  icon: IconName;
  title: string;
  /** x/y or status detail, e.g. "5/5" or "Feitas hoje". */
  meta?: string | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
}

/**
 * Done-state compression (UX refinement): a finished surface is a
 * one-line neutral row (check + label + detail + chevron), never a
 * full vivid card competing with what's still pending.
 */
export const DoneRow = memo(function DoneRow({ icon, title, meta, onPress }: DoneRowProps) {
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  const press = usePressMotion({ hierarchy: "secondary", haptic: "selection" });
  const styles = StyleSheet.create({
    surface: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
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
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.successContainer,
      alignItems: "center",
      justifyContent: "center",
    },
    texts: { flex: 1, minWidth: 0, gap: 2 },
    title: { color: theme.colors.onSurface, ...roles.cardTitle },
    meta: { color: theme.colors.onSurfaceMuted, ...roles.meta, ...TABULAR_NUMBERS },
  });
  const content = (
    <GlassSurface style={styles.surface}>
      <View style={styles.badge}>
        <Icon name={icon} size={20} color={theme.colors.onSuccessContainer} />
      </View>
      <View style={styles.texts}>
        <Text style={styles.title}>{title}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>
      {onPress ? (
        <Icon name={registryIcon("chevron")} size={22} color={theme.colors.onSurfaceMuted} />
      ) : null}
    </GlassSurface>
  );
  if (!onPress) return content;
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={meta ? `${title}. ${meta}` : title}
    >
      <Animated.View style={press.style}>{content}</Animated.View>
    </Pressable>
  );
});
