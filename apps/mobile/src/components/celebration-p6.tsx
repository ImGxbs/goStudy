/**
 * Pilot P6 hero celebration (Gabriel approved 2027-01-01):
 * finishing a simulado / complete past-exam booklet lands here
 * BEFORE the result — ambient responds ~1.2s then calms (Liquid
 * Glass), island dematerializes during the core (P3 presence),
 * hero card settles, ring draws to the answered share, check
 * draws, count settles 0 -> answered, contained light motes,
 * stats cascade (tempo · em branco · respondidas/total), then
 * "Ver resultado" primary / "Revisar depois" secondary. Score,
 * correct answers and explanations are never rendered here;
 * they exist only after the deliberate "Ver resultado" tap in
 * the caller's result view.
 *
 * Interruptible: "Pular ›" pill during the core, and any touch
 * settles to the final state instantly without consuming the
 * touch (buttons keep their press). Reduced motion: pure 80ms
 * crossfade to the final static state, ambient quiet, island
 * untouched. Animated only (native driver, transform/opacity +
 * border-arc rotation) — no SVG, no new dependency, OTA-safe.
 * The ring is two clipping halves with rotating border arcs
 * (celebration-p6-logic.ts owns the geometry decisions).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import { useHaptics, useReducedMotion } from "../motion";
import { countIntegerAt, shouldEmitCountUpdate } from "../result-count-logic";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { AppButton } from "./app-button";
import { settleCelebrationAmbient, triggerCelebrationAmbient } from "./celebration-ambient";
import {
  P6_CORE_FRACTION,
  P6_WINDOWS,
  p6CheckSegments,
  p6Motes,
  p6RingFraction,
  p6RingRotations,
  p6StatWindow,
  p6WindowProgress,
  resolveCelebrationP6,
} from "./celebration-p6-logic";
import { Icon } from "./icon";
import { acquireSheetPresence } from "./sheet-presence";

const HERO_TEST_ID = "celebration-p6-hero";
const SKIP_TEST_ID = "celebration-p6-skip";
const COUNT_TEST_ID = "celebration-p6-count";
const SEE_RESULT_TEST_ID = "celebration-p6-see-result";
const ACTIONS_TEST_ID = "celebration-p6-actions";
const REVIEW_LATER_TEST_ID = "celebration-p6-review-later";
const moteTestId = (index: number) => `celebration-p6-mote-${index}`;
const CHEVRON_ICON = "chevron-right" as const;
const RESULT_ICON = "chart-box-outline" as const;
const HISTORY_ICON = "history" as const;
const RING_SIZE = 156;

export interface CelebrationHeroProps {
  /** Already-localized completion title (simulado/booklet name). */
  title: string;
  answered: number;
  total: number;
  blank: number;
  /** Preformatted elapsed time, only where honestly known. */
  timeLabel?: string | null | undefined;
  onSeeResult: () => void;
  onReviewLater: () => void;
}

export function CelebrationHero({
  title,
  answered,
  total,
  blank,
  timeLabel,
  onSeeResult,
  onReviewLater,
}: CelebrationHeroProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  const spec = useMemo(
    () => resolveCelebrationP6(theme.id, { reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );

  const progress = useRef(new Animated.Value(spec.animate ? 0 : 1)).current;
  // Count text rides a JS-driven twin of the timeline (native-
  // driven values emit no per-frame JS listener events — same
  // split as result-count.tsx); everything visual stays native.
  const countProgress = useRef(new Animated.Value(spec.animate ? 0 : 1)).current;
  const countAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const fade = useRef(new Animated.Value(spec.animate ? 1 : 0)).current;
  const [settled, setSettled] = useState(!spec.animate);
  // Actions fade in at the actions window; before that they are
  // invisible, so they must not be pressable or TalkBack-
  // focusable — a blind tap where "Ver resultado" will appear
  // would reveal the score without the deliberate tap (QA
  // 2027-01-01). Ready when they start appearing, on settle,
  // or born ready under reduced motion.
  const [actionsReady, setActionsReady] = useState(!spec.animate);
  const [count, setCount] = useState(spec.animate ? 0 : answered);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const islandReleaseRef = useRef<(() => void) | null>(null);
  const settledRef = useRef(settled);
  settledRef.current = settled;

  const settle = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    animationRef.current?.stop();
    countAnimationRef.current?.stop();
    progress.setValue(1);
    countProgress.setValue(1);
    setCount(answered);
    setSettled(true);
    setActionsReady(true);
    settleCelebrationAmbient();
    islandReleaseRef.current?.();
    islandReleaseRef.current = null;
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;

  useEffect(() => {
    // TalkBack hears the completion fact, never a score.
    AccessibilityInfo.announceForAccessibility(
      t("celebrationP6.announce", { title, answered, total }),
    );
    haptics("success");
    if (!spec.animate) {
      const animation = Animated.timing(fade, {
        toValue: 1,
        duration: spec.totalMs,
        easing: Easing.linear,
        useNativeDriver: true,
      });
      animation.start();
      return () => animation.stop();
    }
    // Island dematerializes during the core (P3 presence, same
    // mechanism as sheets/P5): one glass only, rematerializes
    // as the hero settles. Released on settle/skip/unmount.
    islandReleaseRef.current = acquireSheetPresence({
      enterMs: 320,
      exitMs: 320,
      enterCurve: theme.motion.curve.decelerate,
      exitCurve: theme.motion.curve.accelerate,
    });
    if (spec.ambientPulse) {
      triggerCelebrationAmbient(spec.totalMs * P6_CORE_FRACTION);
    }
    const curve =
      spec.voice === "liquid-glass"
        ? theme.motion.curve.sheet
        : spec.voice === "material"
          ? theme.motion.curve.decelerate
          : theme.motion.curve.oneUi;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: spec.totalMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    });
    animationRef.current = animation;
    animation.start(({ finished }) => {
      if (finished) settleRef.current();
    });
    const countAnimation = Animated.timing(countProgress, {
      toValue: 1,
      duration: spec.totalMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: false,
    });
    countAnimationRef.current = countAnimation;
    countAnimation.start();
    const actionsTimer = setTimeout(
      () => setActionsReady(true),
      spec.totalMs * P6_WINDOWS.actions[0],
    );
    return () => {
      clearTimeout(actionsTimer);
      animation.stop();
      countAnimation.stop();
      settleCelebrationAmbient();
      islandReleaseRef.current?.();
      islandReleaseRef.current = null;
    };
    // Runs once on mount: the moment is born with the finish.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reduced motion arriving late (system setting read is async)
  // must not leave the celebration running against the setting.
  useEffect(() => {
    if (reducedMotion) settleRef.current();
  }, [reducedMotion]);

  // Count text follows the timeline, throttled (weak phones
  // update ~20/s); the final frame always lands exactly.
  useEffect(() => {
    if (!spec.animate) return undefined;
    let lastEmitMs = 0;
    const id = countProgress.addListener(({ value }) => {
      const nowMs = Date.now();
      const windowProgress = p6WindowProgress(value, P6_WINDOWS.count);
      if (
        shouldEmitCountUpdate({
          lastEmitMs,
          nowMs,
          intervalMs: spec.countUpdateMs,
          progress: windowProgress,
        })
      ) {
        lastEmitMs = nowMs;
        setCount(countIntegerAt(windowProgress, answered));
      }
    });
    return () => countProgress.removeListener(id);
  }, [countProgress, spec.animate, spec.countUpdateMs, answered]);

  const ringColors =
    spec.ringArc === "teal-gold"
      ? { right: theme.colors.success, left: theme.colors.warning }
      : spec.ringArc === "tonal"
        ? { right: theme.colors.primary, left: theme.colors.tertiary }
        : { right: theme.colors.primary, left: theme.colors.primary };
  const checkColor = spec.ringArc === "teal-gold" ? theme.colors.warning : theme.colors.primary;

  // Piecewise-linear in progress, so sampling the breakpoints
  // (ring window edges + half-fill) interpolates exactly.
  const ringRotation = (side: "right" | "left") => {
    const [start, end] = P6_WINDOWS.ring;
    const fill = total > 0 ? Math.min(1, Math.max(0, answered / total)) : 0;
    const halfAt = fill > 0.5 ? start + (end - start) * (0.5 / fill) : null;
    const points = [0, start, ...(halfAt !== null ? [halfAt] : []), end, 1];
    return progress.interpolate({
      inputRange: points,
      outputRange: points.map(
        (point) =>
          `${p6RingRotations(p6RingFraction(point, answered, total))[side === "right" ? "rightDeg" : "leftDeg"]}deg`,
      ),
      extrapolate: "clamp",
    });
  };
  const checkScale = (segment: "short" | "long") => {
    const [start, end] = P6_WINDOWS.check;
    const points = [0, start, start + (end - start) * 0.35, start + (end - start) * 0.4, end, 1];
    return progress.interpolate({
      inputRange: points,
      outputRange: points.map((point) => p6CheckSegments(point)[segment]),
      extrapolate: "clamp",
    });
  };
  const windowStyle = (window: readonly [number, number], riseDp: number) => {
    // Dedupe breakpoints: the actions window ends at 1, and a
    // duplicated inputRange point is undefined interpolation.
    const points = [...new Set([0, window[0], window[1], 1])];
    const at = (point: number, from: number, to: number) =>
      point <= window[0]
        ? from
        : point >= window[1]
          ? to
          : from + (to - from) * ((point - window[0]) / (window[1] - window[0]));
    return {
      opacity: progress.interpolate({
        inputRange: points,
        outputRange: points.map((point) => at(point, 0, 1)),
        extrapolate: "clamp" as const,
      }),
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: points,
            outputRange: points.map((point) => at(point, riseDp, 0)),
            extrapolate: "clamp" as const,
          }),
        },
      ],
    };
  };

  const stats: { label: string; value: string }[] = [
    ...(timeLabel ? [{ label: t("celebrationP6.statTime"), value: timeLabel }] : []),
    { label: t("celebrationP6.statBlank"), value: String(blank) },
    {
      label: t("celebrationP6.statAnswered"),
      value: t("celebrationP6.answeredOf", { answered, total }),
    },
  ];
  const motes = p6Motes(spec.motes);

  return (
    <View
      testID={HERO_TEST_ID}
      style={styles.root}
      // Any touch during the core settles instantly; capture
      // only observes, buttons keep their own press.
      onTouchStartCapture={() => settleRef.current()}
    >
      <View style={styles.skipRow}>
        {spec.animate && !settled ? (
          <Pressable
            testID={SKIP_TEST_ID}
            onPress={() => settleRef.current()}
            accessibilityRole="button"
            accessibilityLabel={t("celebrationP6.skipLabel")}
            style={[
              styles.skipPill,
              {
                backgroundColor: theme.colors.surfaceContainerHigh,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Text style={[styles.skipLabel, { color: theme.colors.onSurface }]}>
              {t("celebrationP6.skip")}
            </Text>
            <Icon name={CHEVRON_ICON} size={18} color={theme.colors.onSurface} />
          </Pressable>
        ) : null}
      </View>
      <Animated.View style={{ opacity: fade }}>
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor:
                spec.voice === "material"
                  ? theme.colors.surfaceContainer
                  : theme.colors.surfaceContainerLow,
              borderRadius: theme.shape.card,
              borderCurve: theme.effects.cornerCurve,
              borderColor: theme.effects.translucent
                ? theme.colors.glassBorder
                : theme.colors.outlineVariant,
            },
            spec.animate
              ? {
                  opacity: progress.interpolate({
                    inputRange: [0, P6_WINDOWS.card[1], 1],
                    outputRange: [0, 1, 1],
                    extrapolate: "clamp",
                  }),
                  transform: [
                    {
                      scale: progress.interpolate({
                        inputRange: [0, P6_WINDOWS.card[1], 1],
                        outputRange: [0.96, 1, 1],
                        extrapolate: "clamp",
                      }),
                    },
                    {
                      translateY: progress.interpolate({
                        inputRange: [0, P6_WINDOWS.card[1], 1],
                        outputRange: [14, 0, 0],
                        extrapolate: "clamp",
                      }),
                    },
                  ],
                }
              : null,
          ]}
        >
          {motes.map((mote, index) => {
            const [moteStart, moteEnd] = P6_WINDOWS.motes;
            const span = moteEnd - moteStart;
            const localSpan = (1 - mote.phase) * span;
            const at = (local: number) => moteStart + mote.phase * span + local * localSpan;
            return (
              <Animated.View
                key={index}
                testID={moteTestId(index)}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[
                  styles.mote,
                  {
                    left: `${mote.x * 100}%`,
                    top: `${mote.y * 100}%`,
                    width: mote.sizeDp,
                    height: mote.sizeDp,
                    borderRadius: mote.sizeDp / 2,
                    backgroundColor: checkColor,
                    opacity: progress.interpolate({
                      inputRange: [0, at(0), at(0.25), at(0.45), moteEnd, 1],
                      outputRange: [0, 0, 0.85, 0.85, 0, 0],
                      extrapolate: "clamp",
                    }),
                    transform: [
                      {
                        translateY: progress.interpolate({
                          inputRange: [0, at(0), moteEnd, 1],
                          outputRange: [0, 0, -mote.riseDp, -mote.riseDp],
                          extrapolate: "clamp",
                        }),
                      },
                    ],
                  },
                ]}
              />
            );
          })}
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: theme.colors.onSurface, fontSize: typography.title }]}
          >
            {title}
          </Text>
          <View
            style={styles.ringWrap}
            accessible
            accessibilityLabel={t("celebrationP6.answeredOf", { answered, total })}
          >
            <View
              style={[
                styles.ringTrack,
                {
                  borderWidth: spec.ringStrokeDp,
                  borderColor: theme.colors.surfaceContainerHighest,
                },
              ]}
            />
            <View style={[styles.ringClip, styles.ringClipRight]}>
              <Animated.View
                style={[
                  styles.ringArc,
                  styles.ringArcRight,
                  {
                    borderWidth: spec.ringStrokeDp,
                    borderTopColor: ringColors.right,
                    borderRightColor: ringColors.right,
                    borderBottomColor: ringColors.right,
                    transform: [{ rotate: ringRotation("right") }],
                  },
                ]}
              />
            </View>
            <View style={[styles.ringClip, styles.ringClipLeft]}>
              <Animated.View
                style={[
                  styles.ringArc,
                  styles.ringArcLeft,
                  {
                    borderWidth: spec.ringStrokeDp,
                    borderTopColor: ringColors.left,
                    borderLeftColor: ringColors.left,
                    borderBottomColor: ringColors.left,
                    transform: [{ rotate: ringRotation("left") }],
                  },
                ]}
              />
            </View>
            <View style={styles.ringCenter}>
              <View style={styles.checkWrap}>
                <Animated.View
                  style={[
                    styles.checkShort,
                    {
                      backgroundColor: checkColor,
                      transform: [{ rotate: "45deg" }, { scaleX: checkScale("short") }],
                    },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.checkLong,
                    {
                      backgroundColor: checkColor,
                      transform: [{ rotate: "-45deg" }, { scaleX: checkScale("long") }],
                    },
                  ]}
                />
              </View>
              <Text
                testID={COUNT_TEST_ID}
                style={[styles.count, { color: theme.colors.onSurface }]}
              >
                {count}
              </Text>
            </View>
          </View>
          <Text style={[styles.answeredLabel, { color: theme.colors.onSurfaceMuted }]}>
            {t("celebrationP6.answeredLabel", { count: answered })}
          </Text>
          <View style={styles.statsRow}>
            {stats.map((stat, index) => (
              <Animated.View
                key={stat.label}
                style={[styles.stat, spec.animate ? windowStyle(p6StatWindow(index), 10) : null]}
              >
                <Text style={[styles.statValue, { color: theme.colors.onSurface }]}>
                  {stat.value}
                </Text>
                <Text style={[styles.statLabel, { color: theme.colors.onSurfaceMuted }]}>
                  {stat.label}
                </Text>
              </Animated.View>
            ))}
          </View>
          <Animated.View
            testID={ACTIONS_TEST_ID}
            pointerEvents={actionsReady ? "auto" : "none"}
            accessibilityElementsHidden={!actionsReady}
            importantForAccessibility={actionsReady ? "auto" : "no-hide-descendants"}
            style={[styles.actions, spec.animate ? windowStyle(P6_WINDOWS.actions, 12) : null]}
          >
            <AppButton
              testID={SEE_RESULT_TEST_ID}
              label={t("celebrationP6.seeResult")}
              icon={RESULT_ICON}
              variant="primary"
              onPress={onSeeResult}
            />
            <AppButton
              testID={REVIEW_LATER_TEST_ID}
              label={t("celebrationP6.reviewLater")}
              icon={HISTORY_ICON}
              variant="tonal"
              onPress={onReviewLater}
            />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  skipRow: { minHeight: 48, flexDirection: "row", justifyContent: "flex-end" },
  skipPill: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
  skipLabel: { fontSize: 14, fontWeight: "800" },
  card: {
    borderWidth: 1,
    padding: 24,
    gap: 14,
    alignItems: "center",
    overflow: "hidden",
  },
  mote: { position: "absolute" },
  title: { fontWeight: "800", textAlign: "center" },
  ringWrap: { width: RING_SIZE, height: RING_SIZE },
  ringTrack: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
  },
  ringClip: {
    position: "absolute",
    top: 0,
    width: RING_SIZE / 2,
    height: RING_SIZE,
    overflow: "hidden",
  },
  ringClipRight: { left: RING_SIZE / 2 },
  ringClipLeft: { left: 0 },
  ringArc: {
    position: "absolute",
    top: 0,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderColor: "transparent",
  },
  ringArcRight: { left: -RING_SIZE / 2 },
  ringArcLeft: { left: 0 },
  ringCenter: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  checkWrap: { width: 34, height: 24 },
  checkShort: {
    position: "absolute",
    left: 2,
    top: 12,
    width: 13,
    height: 5,
    borderRadius: 3,
    transformOrigin: "0% 50%",
  },
  checkLong: {
    position: "absolute",
    left: 9,
    top: 19,
    width: 24,
    height: 5,
    borderRadius: 3,
    transformOrigin: "0% 50%",
  },
  count: { fontSize: 44, fontWeight: "800", fontVariant: ["tabular-nums"], lineHeight: 50 },
  answeredLabel: { fontSize: 14, fontWeight: "700" },
  statsRow: { flexDirection: "row", alignSelf: "stretch", gap: 8 },
  stat: { flex: 1, alignItems: "center", gap: 2, minHeight: 48, justifyContent: "center" },
  statValue: { fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, fontWeight: "700" },
  actions: { alignSelf: "stretch", gap: 10 },
});
