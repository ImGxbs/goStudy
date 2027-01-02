/**
 * Home A+ (Gabriel, 2026-12-27): "Seu dia" hero — the queue the
 * app mounted, with done steps checked, and one CTA that starts
 * the next pending step. Tapping a pending step starts that step
 * instead (adjusting the order is the exception, never a form).
 * Below it, the "Agora" card explains why that step is next.
 *
 * Sketch A finish (Gabriel, 2026-12-27): badges, a segmented
 * progress bar and a timeline panel with an icon tile, real
 * subtitle and duration chip per step — but the panel is NOT
 * glass by default; it adapts to the active theme's cardStyle:
 * translucent panel over the vivid gradient (goStudy/One UI),
 * neutral standard material under Liquid Glass (glass stays on
 * the floating layer, Apple criterion), tonal container in
 * Material 3 Expressive, flat hairline surface in Minimalist.
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import {
  HOME_DAY_COMPLETION_LOW_END_MS,
  HOME_DAY_COMPLETION_MS,
  HOME_DAY_STEP_CASCADE_LOW_END_MS,
  HOME_DAY_STEP_CASCADE_MS,
} from "../home/home-day-logic";
import { Entrance, PressGlow, usePressMotion, useReducedMotion } from "../motion";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GradientSurface, useEmphasisClaim } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { ProgressBar } from "./progress-bar";
import { typeRoles } from "./ui-rhythm";

export interface HomeDayQueueItem {
  key: string;
  label: string;
  /** Real secondary line (module, review kind, done state). */
  subtitle?: string | undefined;
  /** Duration/done chip; omitted when the duration is unknown. */
  chipLabel?: string | undefined;
  icon: IconName;
  status: "pending" | "done";
  /** The next pending step — highlighted in the timeline. */
  current?: boolean | undefined;
  /** Pending steps are tappable (start this one first). */
  onPress?: (() => void) | undefined;
}

interface HomeDayHeroProps {
  eyebrow: string;
  /** "~29 min" badge; omitted when a duration is unknown. */
  minutesLabel?: string | undefined;
  title: string;
  /** "2 passos restantes · 1 já feito" under the title. */
  summaryLabel?: string | undefined;
  items: HomeDayQueueItem[];
  ctaLabel: string;
  onPress: () => void;
  /** Quiet exception path beside the CTA (sketch: "ajustar"). */
  adjustLabel?: string | undefined;
  onAdjust?: (() => void) | undefined;
  accessibilityLabel: string;
  /**
   * Pilot A: play the once-per-day completion motion (last segment
   * fills, check seal appears, hero settles 0.99 -> 1, ~450ms).
   * Only honored when every item is done; the caller persists
   * "celebrated today" via onCompletionCelebrated so it does not
   * replay on later Home visits. Reduced motion renders the
   * static seal + text and still reports the celebration.
   */
  celebrateCompletion?: boolean | undefined;
  onCompletionCelebrated?: (() => void) | undefined;
  /**
   * Pilot B: key of the intermediate step just completed since
   * the last visit. Its segment fills (300ms), connector follows
   * (+60ms), the next row highlight fades in (+120ms) and its
   * chip pops (+180ms), once per step — the caller persists via
   * onStepAnimated. Never honored when every step is done (the
   * Pilot A completion celebration owns that moment). Reduced
   * motion renders the final state and still reports; low-end
   * keeps segment + highlight fade only.
   */
  animateStepKey?: string | undefined;
  onStepAnimated?: (() => void) | undefined;
}

export const HomeDayHero = memo(function HomeDayHero({
  eyebrow,
  minutesLabel,
  title,
  summaryLabel,
  items,
  ctaLabel,
  onPress,
  adjustLabel,
  onAdjust,
  accessibilityLabel,
  celebrateCompletion = false,
  onCompletionCelebrated,
  animateStepKey,
  onStepAnimated,
}: HomeDayHeroProps) {
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Pilot P1: the hero CTA is primary rank — gel press + bloom.
  const press = usePressMotion({
    scale: theme.motion.press.heroScale,
    hierarchy: "primary",
    haptic: "light",
  });
  const vivid = useEmphasisClaim("hero");
  const area = theme.areas.practice;
  const roles = typeRoles(typography);
  const cardStyle = theme.components.cardStyle;
  // The timeline panel only rides the vivid gradient in the
  // gradient/pastel themes; every other theme gives it its own
  // authentic content surface (neutral / tonal / flat), so row
  // text switches to the neutral on-surface pair there.
  const panelOnGradient = vivid && (cardStyle === "gradient" || cardStyle === "pastel");
  const titleColor = vivid ? area.onContainer : theme.colors.onSurface;
  const mutedColor = vivid ? area.onContainerMuted : theme.colors.onSurfaceMuted;
  const rowTitleColor = panelOnGradient ? area.onContainer : theme.colors.onSurface;
  const rowMutedColor = panelOnGradient ? area.onContainerMuted : theme.colors.onSurfaceMuted;
  const panelBackground = panelOnGradient
    ? area.glassSurface
    : cardStyle === "tonal"
      ? theme.colors.surfaceContainerLow
      : theme.colors.surface;
  const panelBorder = panelOnGradient ? area.glassBorder : theme.colors.outlineVariant;
  const currentBackground = panelOnGradient
    ? theme.colors.badgeSurface
    : cardStyle === "tonal"
      ? theme.colors.surfaceContainerHigh
      : theme.colors.surfaceElevated;
  const tileBackground = panelOnGradient
    ? theme.colors.badgeSurface
    : theme.colors.surfaceContainerHighest;
  const tileBorder = panelOnGradient ? area.glassBorder : theme.colors.outlineVariant;
  const chipBackground = panelOnGradient
    ? theme.colors.badgeSurface
    : cardStyle === "tonal"
      ? "transparent"
      : theme.colors.surfaceContainerHighest;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        content: { padding: 18, gap: theme.spacing.md },
        badgeRow: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: theme.spacing.sm,
        },
        badge: {
          minHeight: 28,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: 12,
          borderRadius: theme.shape.chip,
          backgroundColor: vivid ? theme.colors.badgeSurface : theme.colors.surfaceContainerHighest,
          borderWidth: theme.effects.glassBorderWidth,
          borderColor: vivid ? area.glassBorder : theme.colors.outlineVariant,
          overflow: "hidden",
        },
        badgeText: {
          color: vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface,
          fontSize: typography.caption,
          lineHeight: typography.caption * 1.2,
          fontWeight: "800",
          letterSpacing: 0.8,
          textTransform: "uppercase",
        },
        minutesText: {
          color: vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface,
          fontSize: typography.caption,
          lineHeight: typography.caption * 1.2,
          fontWeight: "800",
        },
        texts: { gap: 2 },
        title: {
          color: titleColor,
          fontSize: roles.hero.fontSize,
          lineHeight: roles.hero.lineHeight,
          fontWeight: "800",
        },
        summary: {
          color: mutedColor,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "600",
        },
        segments: { flexDirection: "row", gap: 6 },
        segment: { flex: 1, height: 6, borderRadius: theme.shape.full },
        panel: {
          padding: theme.spacing.sm,
          borderRadius: theme.shape.large,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: panelBackground,
          borderWidth: Math.max(1, theme.effects.cardBorderWidth),
          borderColor: panelBorder,
          overflow: "hidden",
        },
        row: {
          minHeight: 56,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: 6,
          borderRadius: theme.shape.medium,
          borderCurve: theme.effects.cornerCurve,
        },
        rowCurrent: {
          backgroundColor: currentBackground,
          borderWidth: 1,
          borderColor: panelOnGradient ? area.glassBorder : theme.colors.outlineVariant,
        },
        rail: { width: 40, alignItems: "center", alignSelf: "stretch", justifyContent: "center" },
        connector: {
          position: "absolute",
          top: 0,
          bottom: 0,
          width: 2,
          borderRadius: theme.shape.full,
          backgroundColor: panelOnGradient ? area.glassBorder : theme.colors.outlineVariant,
        },
        tile: {
          width: 40,
          height: 40,
          borderRadius: theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: tileBackground,
          borderWidth: theme.effects.glassBorderWidth,
          borderColor: tileBorder,
          overflow: "hidden",
        },
        tileDone: {
          backgroundColor: theme.colors.successContainer,
          borderColor: theme.colors.success,
        },
        rowTexts: { flex: 1, minWidth: 0, gap: 1 },
        rowLabel: {
          color: rowTitleColor,
          fontSize: typography.body,
          lineHeight: typography.body * 1.25,
          fontWeight: "700",
        },
        rowSubtitle: {
          color: rowMutedColor,
          fontSize: typography.caption + 1,
          lineHeight: (typography.caption + 1) * 1.3,
          fontWeight: "500",
        },
        rowDone: { color: theme.colors.success },
        chip: {
          minHeight: 28,
          justifyContent: "center",
          paddingHorizontal: 10,
          borderRadius: theme.shape.chip,
          backgroundColor: chipBackground,
          borderWidth: 1,
          borderColor: panelOnGradient ? area.glassBorder : theme.colors.outlineVariant,
        },
        chipText: {
          color: rowTitleColor,
          fontSize: typography.caption,
          lineHeight: typography.caption * 1.2,
          fontWeight: "800",
        },
        chipDone: {
          backgroundColor: theme.colors.successContainer,
          borderColor: theme.colors.success,
        },
        chipDoneText: { color: theme.colors.onSuccessContainer },
        bottomRow: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: theme.spacing.md,
        },
        cta: {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: 20,
          borderRadius: theme.shape.button,
          backgroundColor: vivid ? theme.colors.ctaSurface : theme.colors.filledButton,
          overflow: "hidden",
        },
        ctaText: {
          color: vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton,
          fontSize: typography.label,
          fontWeight: "800",
        },
        adjust: {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: 16,
          borderRadius: theme.shape.button,
          backgroundColor: panelOnGradient ? theme.colors.badgeSurface : "transparent",
          borderWidth: 1,
          borderColor: vivid ? area.glassBorder : theme.colors.outline,
        },
        adjustText: { color: titleColor, fontSize: typography.label, fontWeight: "700" },
      }),
    [
      theme,
      typography,
      roles,
      vivid,
      area,
      titleColor,
      mutedColor,
      rowTitleColor,
      rowMutedColor,
      panelOnGradient,
      panelBackground,
      panelBorder,
      currentBackground,
      tileBackground,
      tileBorder,
      chipBackground,
    ],
  );
  const doneCount = items.filter((item) => item.status === "done").length;
  const allDone = items.length > 0 && doneCount === items.length;
  // Completion celebration latch: starts armed when the caller says
  // today was not celebrated yet; the parent marking it persisted
  // (celebrateCompletion flipping false) must not cut it mid-flight.
  const shouldCelebrate = celebrateCompletion && allDone && !reducedMotion;
  const [celebrating, setCelebrating] = useState(shouldCelebrate);
  const completion = useRef(new Animated.Value(shouldCelebrate ? 0 : 1)).current;
  const playedRef = useRef(false);
  const celebratedRef = useRef(onCompletionCelebrated);
  celebratedRef.current = onCompletionCelebrated;
  useEffect(() => {
    if (!celebrateCompletion || !allDone || playedRef.current) return;
    playedRef.current = true;
    celebratedRef.current?.();
    if (reducedMotion) return;
    setCelebrating(true);
    completion.setValue(0);
    const animation = Animated.timing(completion, {
      toValue: 1,
      duration: lowEnd ? HOME_DAY_COMPLETION_LOW_END_MS : HOME_DAY_COMPLETION_MS,
      easing: Easing.bezier(
        theme.motion.curve.decelerate[0],
        theme.motion.curve.decelerate[1],
        theme.motion.curve.decelerate[2],
        theme.motion.curve.decelerate[3],
      ),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [allDone, celebrateCompletion, completion, lowEnd, reducedMotion, theme]);
  const heroSettle = completion.interpolate({
    inputRange: [0, 1],
    outputRange: [0.99, 1],
  });
  const lastSegmentFill = completion.interpolate({
    inputRange: [0, 0.55],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const sealScale = completion.interpolate({
    inputRange: [0.4, 0.7, 1],
    outputRange: [0.7, 1.12, 1],
    extrapolate: "clamp",
  });
  const sealOpacity = completion.interpolate({
    inputRange: [0.4, 0.65],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  // Pilot B next-step cascade latch, same pattern as the
  // celebration: the parent marking it persisted (animateStepKey
  // clearing) must not cut it mid-flight.
  const shouldCascade = Boolean(animateStepKey) && !allDone && !reducedMotion;
  const [cascading, setCascading] = useState(shouldCascade);
  const [cascadeKey, setCascadeKey] = useState<string | undefined>(
    shouldCascade ? animateStepKey : undefined,
  );
  const cascade = useRef(new Animated.Value(shouldCascade ? 0 : 1)).current;
  const cascadePlayedRef = useRef(false);
  const stepAnimatedRef = useRef(onStepAnimated);
  stepAnimatedRef.current = onStepAnimated;
  useEffect(() => {
    if (!animateStepKey || allDone || cascadePlayedRef.current) return;
    cascadePlayedRef.current = true;
    stepAnimatedRef.current?.();
    if (reducedMotion) return;
    setCascadeKey(animateStepKey);
    setCascading(true);
    cascade.setValue(0);
    const animation = Animated.timing(cascade, {
      toValue: 1,
      duration: lowEnd ? HOME_DAY_STEP_CASCADE_LOW_END_MS : HOME_DAY_STEP_CASCADE_MS,
      easing: Easing.bezier(
        theme.motion.curve.decelerate[0],
        theme.motion.curve.decelerate[1],
        theme.motion.curve.decelerate[2],
        theme.motion.curve.decelerate[3],
      ),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [allDone, animateStepKey, cascade, lowEnd, reducedMotion, theme]);
  // Cascade timeline (480ms): segment 0-300, connector 60-300,
  // next-row highlight 120-360, chip seal 180-420. Low-end
  // (320ms): segment 0-200 + highlight fade only.
  const cascadeSegmentFill = cascade.interpolate({
    inputRange: lowEnd ? [0, 0.625] : [0, 0.625],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const cascadeConnectorFill = cascade.interpolate({
    inputRange: [0.125, 0.625],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const cascadeHighlightOpacity = cascade.interpolate({
    inputRange: lowEnd ? [0.375, 1] : [0.25, 0.75],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const cascadeSealScale = cascade.interpolate({
    inputRange: [0.375, 0.65, 0.875],
    outputRange: [0.85, 1.06, 1],
    extrapolate: "clamp",
  });
  const cascadeSealOpacity = cascade.interpolate({
    inputRange: [0.375, 0.625],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const heroContent = (
    <GradientSurface area={area} decorativeSize={0} radius={theme.shape.hero} vivid={vivid}>
      <View style={styles.content}>
        <View style={styles.badgeRow}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{eyebrow}</Text>
          </View>
          {minutesLabel ? (
            <View style={styles.badge}>
              <Icon
                name="clock-outline"
                size={14}
                color={vivid ? theme.colors.onBadgeSurface : theme.colors.onSurface}
              />
              <Text style={styles.minutesText}>{minutesLabel}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{title}</Text>
          {summaryLabel ? <Text style={styles.summary}>{summaryLabel}</Text> : null}
        </View>
        <View
          style={styles.segments}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={summaryLabel ?? title}
          accessibilityValue={{ min: 0, max: items.length, now: doneCount }}
        >
          {items.map((item, index) => {
            const isCelebratedSegment = celebrating && index === items.length - 1;
            const isCascadeSegment = cascading && item.key === cascadeKey;
            const isFillingSegment = isCelebratedSegment || isCascadeSegment;
            return (
              <View
                key={item.key}
                style={[
                  styles.segment,
                  {
                    overflow: "hidden",
                    backgroundColor: isFillingSegment
                      ? vivid
                        ? theme.colors.badgeSurface
                        : theme.colors.surfaceContainerHighest
                      : item.status === "done"
                        ? theme.colors.success
                        : item.current
                          ? vivid
                            ? theme.colors.ctaSurface
                            : area.accent
                          : vivid
                            ? theme.colors.badgeSurface
                            : theme.colors.surfaceContainerHighest,
                  },
                ]}
              >
                {isFillingSegment ? (
                  <Animated.View
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: 0,
                      right: 0,
                      borderRadius: theme.shape.full,
                      backgroundColor: theme.colors.success,
                      transformOrigin: "0% 50%",
                      transform: [
                        { scaleX: isCelebratedSegment ? lastSegmentFill : cascadeSegmentFill },
                      ],
                    }}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
        <View style={styles.panel} testID="home-day-panel">
          {items.map((item, index) => {
            const done = item.status === "done";
            const isCascadeRow = cascading && item.key === cascadeKey;
            const isCascadeNext = cascading && Boolean(item.current) && !done;
            const row = (
              <>
                {isCascadeNext ? (
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      borderRadius: theme.shape.medium,
                      borderWidth: 1,
                      borderColor: panelOnGradient ? area.glassBorder : theme.colors.outlineVariant,
                      backgroundColor: currentBackground,
                      opacity: cascadeHighlightOpacity,
                    }}
                  />
                ) : null}
                <View style={styles.rail}>
                  {items.length > 1 ? (
                    <View
                      style={[
                        styles.connector,
                        index === 0 ? { top: "50%" } : null,
                        index === items.length - 1 ? { bottom: "50%" } : null,
                      ]}
                    />
                  ) : null}
                  {isCascadeRow && !lowEnd && items.length > 1 ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.connector,
                        index === 0 ? { top: "50%" } : null,
                        index === items.length - 1 ? { bottom: "50%" } : null,
                        {
                          backgroundColor: theme.colors.success,
                          transformOrigin: "50% 0%",
                          transform: [{ scaleY: cascadeConnectorFill }],
                        },
                      ]}
                    />
                  ) : null}
                  <Animated.View
                    style={[
                      styles.tile,
                      done ? styles.tileDone : null,
                      // Completion seal: the last tile's check
                      // appears after the segment fills.
                      celebrating && index === items.length - 1
                        ? { opacity: sealOpacity, transform: [{ scale: sealScale }] }
                        : null,
                    ]}
                  >
                    <Icon
                      name={done ? "check" : item.icon}
                      size={20}
                      color={
                        done
                          ? theme.colors.onSuccessContainer
                          : panelOnGradient
                            ? area.onContainer
                            : theme.colors.onSurface
                      }
                    />
                  </Animated.View>
                </View>
                <View style={styles.rowTexts}>
                  <Text style={[styles.rowLabel, done ? styles.rowDone : null]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.rowSubtitle} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                {item.chipLabel ? (
                  <Animated.View
                    style={[
                      styles.chip,
                      done ? styles.chipDone : null,
                      // "Agora" seal: the next step's chip pops in
                      // last (+180ms); low-end keeps it static.
                      isCascadeNext && !lowEnd
                        ? {
                            opacity: cascadeSealOpacity,
                            transform: [{ scale: cascadeSealScale }],
                          }
                        : null,
                    ]}
                  >
                    <Text style={[styles.chipText, done ? styles.chipDoneText : null]}>
                      {item.chipLabel}
                    </Text>
                  </Animated.View>
                ) : null}
              </>
            );
            const rowStyle = [
              styles.row,
              item.current && !done && !isCascadeNext ? styles.rowCurrent : null,
            ];
            return item.onPress && !done ? (
              <Pressable
                key={item.key}
                onPress={item.onPress}
                accessibilityRole="button"
                accessibilityLabel={item.subtitle ? `${item.label}. ${item.subtitle}` : item.label}
                accessibilityState={{ selected: Boolean(item.current) }}
                style={rowStyle}
              >
                {row}
              </Pressable>
            ) : (
              <View
                key={item.key}
                style={rowStyle}
                accessibilityLabel={item.subtitle ? `${item.label}. ${item.subtitle}` : item.label}
              >
                {row}
              </View>
            );
          })}
        </View>
        <View style={styles.bottomRow}>
          <Pressable
            {...press.handlers}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
          >
            <Animated.View style={[styles.cta, press.style]}>
              <PressGlow
                press={press}
                color={vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton}
              />
              <Icon
                name="play"
                size={18}
                color={vivid ? theme.colors.onCtaSurface : theme.colors.onFilledButton}
              />
              <Text style={styles.ctaText}>{ctaLabel}</Text>
            </Animated.View>
          </Pressable>
          {adjustLabel && onAdjust ? (
            <Pressable
              onPress={onAdjust}
              accessibilityRole="button"
              accessibilityLabel={adjustLabel}
              style={styles.adjust}
            >
              <Icon name="swap-horizontal" size={18} color={titleColor} />
              <Text style={styles.adjustText}>{adjustLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </GradientSurface>
  );
  // While celebrating/cascading, the event motion replaces the
  // entrance (one motion, not entrance + event stacked).
  return celebrating ? (
    <Animated.View style={{ transform: [{ scale: heroSettle }] }}>{heroContent}</Animated.View>
  ) : cascading ? (
    <View>{heroContent}</View>
  ) : (
    <Entrance hero>{heroContent}</Entrance>
  );
});

interface HomeNowCardProps {
  icon: IconName;
  title: string;
  subtitle?: string | undefined;
  progress?: { value: number; label: string } | undefined;
  onPress: () => void;
}

/** "Agora" card: the next step with its real position/progress. */
export const HomeNowCard = memo(function HomeNowCard({
  icon,
  title,
  subtitle,
  progress,
  onPress,
}: HomeNowCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ hierarchy: "secondary", haptic: "light" });
  const styles = useMemo(
    () =>
      StyleSheet.create({
        surface: {
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.md,
          borderRadius: theme.shape.extraLarge,
          borderWidth: 1,
          borderColor: theme.colors.divider,
          backgroundColor: theme.colors.surface,
        },
        topRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
        badge: {
          width: 44,
          height: 44,
          borderRadius: theme.shape.large,
          backgroundColor: theme.colors.surfaceVariant,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        texts: { flex: 1, minWidth: 0, gap: 2 },
        title: {
          color: theme.colors.onSurface,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        subtitle: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
        },
      }),
    [theme, typography],
  );
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
    >
      <Animated.View style={[styles.surface, press.style]}>
        <View style={styles.topRow}>
          <View style={styles.badge}>
            <Icon name={icon} size={24} color={theme.colors.onSurfaceVariant} />
          </View>
          <View style={styles.texts}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Icon name="chevron-right" size={24} color={theme.colors.onSurfaceMuted} />
        </View>
        {progress ? (
          <ProgressBar
            value={progress.value}
            accessibilityLabel={progress.label}
            color={theme.areas.practice.accent}
          />
        ) : null}
      </Animated.View>
    </Pressable>
  );
});
