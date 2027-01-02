import { memo, useMemo } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import { Entrance, FeedbackPulse, PressGlow, usePressMotion } from "../motion";

import type { AreaTokens } from "@study-platform/theme";

import { useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { GlassIconTile, GradientSurface, useEmphasisClaim } from "./gradient-surface";
import { TABULAR_NUMBERS, typeRoles } from "./ui-rhythm";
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
  /** Sketch A (Praticar): badges own the top row (principal left,
   * trailing right, no icon tile) and progress dots sit beside
   * the CTA. Default keeps the approved mockup hero untouched. */
  badgeRow?: boolean | undefined;
  trailingBadgeLabel?: string | undefined;
  trailingBadgeIcon?: IconName | undefined;
  progressDots?: { filled: number; total: number; label: string } | undefined;
  ctaLabel?: string | undefined;
  /** Optional second path beside the CTA (Estudar A+: Ver módulo).
   * It is a real nested target; the card itself stays the primary. */
  secondaryCtaLabel?: string | undefined;
  onSecondaryPress?: (() => void | Promise<void>) | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  /**
   * Pressable hero: the button label. Informational hero (no
   * onPress/CTA/progress): eyebrow/title/subtitle group under
   * this label and the visual texts leave the a11y tree — the
   * result count-up (Pilot E1) passes the FINAL score here so
   * TalkBack announces it once, never the intermediates.
   */
  accessibilityLabel?: string | undefined;
  /** Tabular figures in title/subtitle (counting score, E1). */
  tabularNumbers?: boolean | undefined;
  accessibilityHint?: string | undefined;
  /** Optional x/y progress bar under the subtitle (continue signal). */
  progress?: { value: number; label: string } | undefined;
  /** Progresso A+C: queue line under the CTA ("depois: ...").
   * Opt-in; existing heroes render exactly as before. */
  footerLabel?: string | undefined;
  gradient?: readonly [string, string] | undefined;
  /** Maestro/RNTL selector (slice 5); no behavior change. */
  testID?: string | undefined;
}

/**
 * Featured hero from Gabriel's approved mockup: large vivid
 * gradient card, glass icon tile, optional translucent badge at
 * top-right, bold title, muted subtitle, white pill CTA, and the
 * oversized translucent icon bleeding off the lower-right edge.
 * The whole card is one >=48dp button when onPress is given; the
 * pill is its visual call to action, not a nested target.
 */
export const HeroCard = memo(function HeroCard({
  area,
  icon,
  eyebrow,
  title,
  subtitle,
  badgeLabel,
  badgeIcon,
  badgeRow = false,
  trailingBadgeLabel,
  trailingBadgeIcon,
  progressDots,
  ctaLabel,
  secondaryCtaLabel,
  onSecondaryPress,
  onPress,
  accessibilityLabel,
  tabularNumbers = false,
  accessibilityHint,
  progress,
  footerLabel,
  gradient,
  testID,
}: HeroCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  // Pilot P1: hero is primary rank — gel press + bloom.
  const press = usePressMotion({
    scale: theme.motion.press.heroScale,
    hierarchy: "primary",
    haptic: "light",
  });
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
  // Print hero heights: 430/400/380/360px = 193/179/170/161dp.
  const heroMinHeight = ctaLabel || badgeLabel || progress ? 184 : 160;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        pressable: { minHeight: heroMinHeight },
        card: { minHeight: heroMinHeight },
        content: {
          flex: 1,
          padding: 18,
          justifyContent: "space-between",
          gap: theme.spacing.md,
        },
        topRow: {
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: theme.spacing.md,
        },
        badge: {
          minHeight: 30,
          flexShrink: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: 12,
          borderRadius: theme.shape.chip,
          backgroundColor: vivid ? theme.colors.badgeSurface : theme.colors.surfaceContainerHighest,
          overflow: "hidden" as const,
          borderWidth: theme.effects.glassBorderWidth,
          // Print badge outline is the chip outline #707888.
          borderColor: theme.colors.outline,
        },
        badgeText: {
          color: vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface,
          fontSize: typography.caption,
          lineHeight: typography.caption * 1.2,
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
          ...(tabularNumbers ? TABULAR_NUMBERS : null),
        },
        subtitle: {
          flexShrink: 1,
          minWidth: 0,
          color: mutedColor,
          ...(tabularNumbers ? TABULAR_NUMBERS : null),
          // Print hero subtitle 31-32px = 14dp.
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "500",
        },
        bottomRow: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: theme.spacing.md,
        },
        dots: { flexDirection: "row", alignItems: "center", gap: 7 },
        dot: { width: 11, height: 11, borderRadius: 999 },
        cta: {
          alignSelf: "flex-start",
          maxWidth: "100%",
          // Print white pill: 76px = 34dp tall, 36px = 16dp
          // side padding; the whole card is the >=48dp target.
          minHeight: 38,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: 18,
          borderRadius: theme.shape.button,
          backgroundColor: vivid ? theme.colors.ctaSurface : theme.colors.filledButton,
        },
        ctaText: {
          color: vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "800",
          flexShrink: 1,
          minWidth: 0,
        },
        secondaryCta: {
          minHeight: 48,
          flexShrink: 1,
          minWidth: 0,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 18,
          borderRadius: theme.shape.button,
          backgroundColor: vivid ? theme.colors.badgeSurface : theme.colors.surfaceContainerHighest,
          borderWidth: theme.effects.glassBorderWidth,
          borderColor: theme.colors.outline,
        },
        footer: {
          color: mutedColor,
          fontSize: typography.caption + 1,
          lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
          fontWeight: "500",
          flexShrink: 1,
          minWidth: 0,
        },
        secondaryCtaText: {
          color: vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "800",
          flexShrink: 1,
          minWidth: 0,
          textAlign: "center",
        },
      }),
    [
      theme,
      typography,
      roles,
      vivid,
      titleColor,
      mutedColor,
      heroMinHeight,
      area.glassBorder,
      tabularNumbers,
    ],
  );
  // Informational hero with an explicit label: the texts group
  // under it (final result value) and leave the a11y tree as
  // separate stops. Guarded to heroes with nothing interactive
  // or progress-bearing inside the texts block.
  const groupedLabel =
    !onPress && accessibilityLabel && !ctaLabel && !secondaryCtaLabel && !progress && !progressDots
      ? accessibilityLabel
      : undefined;
  const content = (
    <GradientSurface
      area={area}
      decorativeSize={0}
      radius={theme.shape.hero}
      vivid={vivid}
      gradient={gradient}
      style={styles.card}
    >
      {/* Pilot P1 bloom at the touch point (primary rank). */}
      {onPress ? (
        <PressGlow press={press} color={vivid ? area.onContainer : theme.colors.onSurface} />
      ) : null}
      <View style={styles.content}>
        <View style={styles.topRow}>
          {badgeRow ? null : <GlassIconTile area={area} icon={icon} />}
          {badgeLabel ? (
            <FeedbackPulse signal="pop" signalKey={badgeLabel} haptic={false}>
              <GlassSurface style={styles.badge} intensityScale={0.7}>
                {badgeIcon ? (
                  <Icon
                    name={badgeIcon}
                    size={16}
                    color={vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface}
                  />
                ) : null}
                <Text style={styles.badgeText}>{badgeLabel}</Text>
              </GlassSurface>
            </FeedbackPulse>
          ) : null}
          {trailingBadgeLabel ? (
            <GlassSurface style={styles.badge} intensityScale={0.7}>
              {trailingBadgeIcon ? (
                <Icon
                  name={trailingBadgeIcon}
                  size={16}
                  color={vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface}
                />
              ) : null}
              <Text style={styles.badgeText}>{trailingBadgeLabel}</Text>
            </GlassSurface>
          ) : null}
        </View>
        <View
          style={styles.texts}
          accessible={groupedLabel ? true : undefined}
          accessibilityLabel={groupedLabel}
        >
          {eyebrow ? (
            <Text
              style={styles.eyebrow}
              accessibilityElementsHidden={groupedLabel ? true : undefined}
              importantForAccessibility={groupedLabel ? "no-hide-descendants" : undefined}
            >
              {eyebrow}
            </Text>
          ) : null}
          <Text
            style={styles.title}
            accessibilityElementsHidden={groupedLabel ? true : undefined}
            importantForAccessibility={groupedLabel ? "no-hide-descendants" : undefined}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={styles.subtitle}
              accessibilityElementsHidden={groupedLabel ? true : undefined}
              importantForAccessibility={groupedLabel ? "no-hide-descendants" : undefined}
            >
              {subtitle}
            </Text>
          ) : null}
          {progress ? (
            <ProgressBar
              value={progress.value}
              accessibilityLabel={progress.label}
              color={vivid ? theme.colors.ctaSurface : area.accent}
            />
          ) : null}
          {progressDots || ctaLabel || secondaryCtaLabel ? (
            <View style={styles.bottomRow}>
              {progressDots ? (
                <View
                  style={styles.dots}
                  accessibilityRole="progressbar"
                  accessibilityLabel={progressDots.label}
                  accessibilityValue={{
                    min: 0,
                    max: progressDots.total,
                    now: progressDots.filled,
                  }}
                >
                  {Array.from({ length: progressDots.total }, (_, dotIndex) => (
                    <View
                      key={dotIndex}
                      style={[
                        styles.dot,
                        {
                          backgroundColor:
                            dotIndex < progressDots.filled
                              ? vivid
                                ? theme.colors.ctaSurface
                                : area.accent
                              : vivid
                                ? theme.colors.badgeSurface
                                : theme.colors.surfaceContainerHighest,
                        },
                      ]}
                    />
                  ))}
                </View>
              ) : secondaryCtaLabel ? null : (
                <View />
              )}
              {ctaLabel ? (
                <View style={styles.cta}>
                  <Text style={styles.ctaText}>{ctaLabel}</Text>
                </View>
              ) : null}
              {secondaryCtaLabel && onSecondaryPress ? (
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    void onSecondaryPress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={secondaryCtaLabel}
                  style={styles.secondaryCta}
                >
                  <Text style={styles.secondaryCtaText}>{secondaryCtaLabel}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {footerLabel ? <Text style={styles.footer}>{footerLabel}</Text> : null}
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
        testID={testID}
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
});
