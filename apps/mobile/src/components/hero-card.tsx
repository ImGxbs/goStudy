import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Entrance, FeedbackPulse, usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { GlassIconTile, GradientSurface, useEmphasisClaim } from "./gradient-surface";
import { typeRoles } from "./ui-rhythm";
import { Icon, type IconName } from "./icon";
import { ProgressBar } from "./progress-bar";

interface HeroCardProps {
  area: AreaTokens;
  icon: IconName;
  eyebrow?: string | undefined;
  title: string;
  subtitle?: string | undefined;
  badgeLabel?: string | undefined;
  badgeIcon?: IconName | undefined;
  ctaLabel?: string | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  accessibilityLabel?: string | undefined;
  accessibilityHint?: string | undefined;
  /** Optional x/y progress bar under the subtitle (continue signal). */
  progress?: { value: number; label: string } | undefined;
}

/**
 * Featured hero from Gabriel's approved mockup: large vivid
 * gradient card, glass icon tile, optional translucent badge at
 * top-right, bold title, muted subtitle, white pill CTA, and the
 * oversized translucent icon bleeding off the lower-right edge.
 * The whole card is one >=48dp button when onPress is given; the
 * pill is its visual call to action, not a nested target.
 */
export function HeroCard({
  area,
  icon,
  eyebrow,
  title,
  subtitle,
  badgeLabel,
  badgeIcon,
  ctaLabel,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  progress,
}: HeroCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ scale: theme.motion.press.heroScale, haptic: "light" });
  // Emphasis budget: the hero claims the screen's vivid slot; if a
  // higher/equal hero already owns it, this renders neutral + tint
  // with neutral text tokens (never white-on-neutral).
  const vivid = useEmphasisClaim("hero");
  const roles = typeRoles(typography);
  const titleColor = vivid ? area.onContainer : theme.colors.onSurface;
  const mutedColor = vivid ? area.onContainerMuted : theme.colors.onSurfaceMuted;
  // Full hero height only when there is something to fill it
  // (CTA/badge/progress); a title+subtitle hero at 248dp was mostly
  // empty gradient. Compact still grows past the floor if the
  // texts wrap (minHeight, not fixed height).
  const heroMinHeight = ctaLabel || badgeLabel || progress ? 248 : 176;
  const styles = StyleSheet.create({
    pressable: { minHeight: heroMinHeight },
    card: { minHeight: heroMinHeight },
    content: {
      flex: 1,
      padding: theme.spacing.lg,
      justifyContent: "space-between",
      gap: theme.spacing.lg,
    },
    topRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: theme.spacing.md,
    },
    badge: {
      minHeight: 40,
      flexShrink: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.xs,
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.shape.chip,
      backgroundColor: vivid ? theme.colors.badgeSurface : theme.colors.surfaceContainerHighest,
      overflow: "hidden" as const,
      borderWidth: theme.effects.glassBorderWidth,
      borderColor: area.glassBorder,
    },
    badgeText: {
      color: vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface,
      fontSize: roles.meta.fontSize,
      lineHeight: roles.meta.lineHeight,
      fontWeight: "800",
      flexShrink: 1,
      minWidth: 0,
      textAlign: "center",
    },
    // Full width (was 88%): the cap starved long titles/subtitles
    // while the decorative icon already bleeds behind the text.
    texts: { gap: theme.spacing.sm, maxWidth: "100%", minWidth: 0, flexShrink: 1 },
    eyebrow: {
      flexShrink: 1,
      minWidth: 0,
      color: mutedColor,
      fontSize: roles.meta.fontSize,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    title: {
      flexShrink: 1,
      minWidth: 0,
      color: titleColor,
      fontSize: roles.hero.fontSize,
      lineHeight: roles.hero.lineHeight,
      fontWeight: "800",
    },
    subtitle: {
      flexShrink: 1,
      minWidth: 0,
      color: mutedColor,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "500",
    },
    cta: {
      alignSelf: "flex-start",
      maxWidth: "100%",
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.shape.button,
      backgroundColor: vivid ? theme.colors.ctaSurface : theme.colors.filledButton,
      ...shadowStyle(theme, theme.elevation.level2),
    },
    ctaText: {
      color: vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "800",
      flexShrink: 1,
      minWidth: 0,
    },
  });
  const content = (
    <GradientSurface
      area={area}
      decorativeIcon={icon}
      decorativeSize={176}
      radius={theme.shape.hero}
      vivid={vivid}
      style={styles.card}
    >
      <View style={styles.content}>
        <View style={styles.topRow}>
          <GlassIconTile area={area} icon={icon} size={64} iconSize={34} />
          {badgeLabel ? (
            <FeedbackPulse signal="pop" signalKey={badgeLabel} haptic={false}>
              <GlassSurface style={styles.badge} intensityScale={0.7}>
                {badgeIcon ? (
                  <Icon
                    name={badgeIcon}
                    size={19}
                    color={vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface}
                  />
                ) : null}
                <Text style={styles.badgeText}>{badgeLabel}</Text>
              </GlassSurface>
            </FeedbackPulse>
          ) : null}
        </View>
        <View style={styles.texts}>
          {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          {progress ? (
            <ProgressBar
              value={progress.value}
              accessibilityLabel={progress.label}
              color={vivid ? theme.colors.ctaSurface : area.accent}
            />
          ) : null}
          {ctaLabel ? (
            <View style={styles.cta}>
              <Text style={styles.ctaText}>{ctaLabel}</Text>
              <Icon
                name="chevron-right"
                size={24}
                color={vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton}
              />
            </View>
          ) : null}
        </View>
      </View>
    </GradientSurface>
  );
  if (!onPress) {
    return (
      <Entrance hero>
        <View style={styles.pressable}>{content}</View>
      </Entrance>
    );
  }
  return (
    <Entrance hero>
      <Pressable
        {...press.handlers}
        style={styles.pressable}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityHint={accessibilityHint ?? subtitle}
      >
        <Animated.View style={press.style}>{content}</Animated.View>
      </Pressable>
    </Entrance>
  );
}
