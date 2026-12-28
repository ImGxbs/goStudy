/**
 * Desempenho A+ (Gabriel approved 2026-12-27): summary that acts,
 * then one page per destination — the old ~14 stacked blocks in
 * a single scroll are gone. Screen 1 (no scroll): period selector
 * (7/30/90, drives every accuracy number on the screen), accuracy
 * hero with trend + one-line reading, the most urgent weak point
 * with a direct Train-5, and a 2x2 grid of destinations with
 * their key number already visible (Estou melhorando? / Matérias
 * e módulos / O que já conquistei? / Estou lembrando?). Tapping
 * the weak card (or Ver ranking) opens "Onde erro mais" with
 * Módulo/Matéria/Banca/Nível tabs, urgency ranking and the
 * low-evidence block outside the ranking. Week/level/streak are
 * NOT repeated here — they live on the Progresso A+C hub; the
 * full blocks (evolution, exams, planned, daily goal, module
 * progress, level/XP/achievements, retention/consistency/first
 * win) live inside their destination, nothing was dropped.
 * Every number is real local data (performance-service period
 * slices); no evidence = honest empty state, never an invented %.
 * Island untouched; Liquid Glass stays on the floating layer.
 *
 * Pilot C3 (Gabriel approved after pilot): changing period
 * 7/30/90 morphs the evolution chart and counts the summary
 * hero number on one shared progress, starting in the same
 * commit as the Segmented thumb. Thirteen slots stay mounted
 * (new bars born from the base, removed bars recolhem, columns
 * widen/narrow together); mount, return and scroll are settled
 * and never animate. Rapid taps retarget from the on-screen
 * snapshot, no queue. Low-end: 160ms, number fade-through
 * instead of counting. Reduced: 80ms crossfade, final geometry
 * and text immediately. TalkBack hears the final period from
 * the touch (chart label + hero label), no live region, and
 * intermediate counting values stay out of the a11y tree.
 * Decisions live in chart-motion-logic; bars are neutral
 * opaque content in every theme, Liquid Glass included.
 */
import { useRouter } from "expo-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import type { AreaTokens } from "@study-platform/theme";

import { achievementGesture } from "../../celebration-logic";
import { FeedbackPulse, useReducedMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import {
  moduleCoverage,
  rankAccuracyGroups,
  subjectReading,
  type AchievementId,
  type EvolutionBucket,
} from "../../services/performance-logic";
import type {
  ModuleGroup,
  NamedGroup,
  PerformanceData,
  PerformancePeriodData,
} from "../../services/performance-service";
import { nextAchievement, trustedWeakPoints } from "../../services/progress-hub-logic";
import { useUiStore } from "../../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EMPTY_STATE_ART, EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GlassIconTile } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { CardRow, SectionBack } from "../hub";
import { Icon, type IconName } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { chipVoiceFor } from "../chip-motion-logic";
import { Segmented } from "../segmented";
import { typeRoles } from "../ui-rhythm";
import {
  ACCURACY_BAR_PERCENT,
  MINUTES_BAR_PERCENT,
  chartFadeThroughRanges,
  chartSlotTargets,
  countingPercentAt,
  interpolateChartSlots,
  interpolateChartValue,
  isChartEmpty,
  percentIntFor,
  resolveChartMotion,
  retargetChartSlots,
  type ChartMotion,
  type ChartSlot,
} from "./chart-motion-logic";
import { StatTile, StatTileGrid } from "../stat-tile";
import { FirstWinWeekCard } from "../first-win/first-win-week-card";
import { DailyGoalCard } from "../refinement/slice-c-cards";
import { RetentionProgressSection } from "../retention/retention-cards";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const ACHIEVEMENT_ICONS: Record<AchievementId, IconName> = {
  "first-question": "help-circle-outline",
  "questions-100": "counter",
  "questions-500": "counter",
  "questions-1000": "counter",
  "correct-50": "check-circle-outline",
  "correct-250": "check-circle-outline",
  "accuracy-80": "target",
  "first-exam": "clipboard-text-outline",
  "exams-5": "clipboard-text-outline",
  "exam-80": "medal-outline",
  "streak-3": "fire",
  "streak-7": "fire",
  "streak-30": "fire",
  "lessons-10": "play-circle-outline",
  "lessons-50": "play-circle-outline",
  "reviews-100": "cards-outline",
  "module-completed": "flag-checkered",
  "daily-7": "calendar-check",
  "study-10h": "clock-outline",
  "level-5": "star-outline",
  "level-10": "star",
};

export const ACHIEVEMENT_KEYS: Record<AchievementId, string> = {
  "first-question": "performance.achFirstQuestion",
  "questions-100": "performance.achQuestions100",
  "questions-500": "performance.achQuestions500",
  "questions-1000": "performance.achQuestions1000",
  "correct-50": "performance.achCorrect50",
  "correct-250": "performance.achCorrect250",
  "accuracy-80": "performance.achAccuracy80",
  "first-exam": "performance.achFirstExam",
  "exams-5": "performance.achExams5",
  "exam-80": "performance.achExam80",
  "streak-3": "performance.achStreak3",
  "streak-7": "performance.achStreak7",
  "streak-30": "performance.achStreak30",
  "lessons-10": "performance.achLessons10",
  "lessons-50": "performance.achLessons50",
  "reviews-100": "performance.achReviews100",
  "module-completed": "performance.achModuleCompleted",
  "daily-7": "performance.achDaily7",
  "study-10h": "performance.achStudy10h",
  "level-5": "performance.achLevel5",
  "level-10": "performance.achLevel10",
};

export type PerformanceDestination =
  "weak" | "improving" | "modules" | "achievements" | "retention";
type WeakTab = "module" | "subject" | "origin" | "difficulty";

/* Pilot C3: period morph + hero counting ------------------------- */

type PeriodKey = "7" | "30" | "90";

/**
 * One progress per period change, driven twice in parallel:
 * native driver for scaleY/opacity (transform/opacity only,
 * the ProgressBar technique) and JS driver for column flex/
 * gutter and the counting listener, same timing/curve/spring,
 * started in the same layout effect as the Segmented thumb's
 * own effect — same touch, same clock. Born settled at 1:
 * mounting, returning or scrolling never animates.
 */
function startPeriodProgress(
  nativeValue: Animated.Value,
  jsValue: Animated.Value,
  motion: ChartMotion,
  theme: ReturnType<typeof useTheme>,
): Animated.CompositeAnimation {
  const curve = theme.motion.curve[motion.curve];
  const make = (value: Animated.Value, useNativeDriver: boolean) =>
    motion.kind === "spring"
      ? Animated.spring(value, {
          toValue: 1,
          ...theme.motion.scheme.spatialDefault,
          useNativeDriver,
        })
      : Animated.timing(value, {
          toValue: 1,
          duration: motion.durationMs,
          easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
          useNativeDriver,
        });
  return Animated.parallel([make(nativeValue, true), make(jsValue, false)]);
}

function useChartMotion(): ChartMotion {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  return resolveChartMotion(
    chipVoiceFor(theme.id, theme.components.chipStyle, theme.components.expressive),
    { reducedMotion: reduced, lowEnd },
  );
}

const CLAMP = { inputRange: [0, 1], extrapolate: "clamp" as const };

/**
 * Evolution chart with 13 always-mounted slots. A period
 * change snapshots the slots on screen and interpolates
 * snapshot -> new targets on the shared progress: accuracy
 * and minutes scaleY from the base (native), column flex and
 * gutter (JS), empty-bucket overlay, dates fade-through and
 * the empty state fading in/out over a chart area whose
 * height never changes, so nothing below is pushed. The
 * accessibility label is the final period from the touch;
 * the chart gains no live region.
 */
function PeriodChart({
  periodKey,
  buckets,
  accessibilityLabel,
  emptyText,
  captionStyle,
  bodyStyle,
}: {
  periodKey: PeriodKey;
  buckets: EvolutionBucket[];
  accessibilityLabel: string;
  emptyText: string;
  captionStyle: StyleProp<TextStyle>;
  bodyStyle: StyleProp<TextStyle>;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const motion = useChartMotion();
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const targets = chartSlotTargets(buckets);
  const empty = isChartEmpty(buckets);
  const dates = [buckets[0]?.startKey, buckets[buckets.length - 1]?.startKey]
    .filter(Boolean)
    .join(" – ");

  const progressNative = useRef(new Animated.Value(1)).current;
  const progressJs = useRef(new Animated.Value(1)).current;
  const progressRef = useRef(1);
  const [fromSlots, setFromSlots] = useState<ChartSlot[]>(targets);
  const [fromEmpty, setFromEmpty] = useState(empty ? 1 : 0);
  const [displayedDates, setDisplayedDates] = useState(dates);
  const displayedDatesRef = useRef(dates);
  const targetDatesRef = useRef(dates);
  const swapProgressRef = useRef(0.5);
  const prevRef = useRef({ periodKey, targets, empty, dates });
  if (prevRef.current.periodKey === periodKey) {
    // Same-period data refresh: future snapshots aim from the
    // freshest targets; the render below already shows them
    // (progress settled at 1, or retargeting mid-flight).
    prevRef.current = { periodKey, targets: retargetChartSlots(fromSlots, targets), empty, dates };
    targetDatesRef.current = dates;
  }

  useEffect(() => {
    const id = progressJs.addListener(({ value }) => {
      progressRef.current = value;
      if (
        value >= swapProgressRef.current &&
        displayedDatesRef.current !== targetDatesRef.current
      ) {
        displayedDatesRef.current = targetDatesRef.current;
        setDisplayedDates(targetDatesRef.current);
      }
    });
    return () => progressJs.removeListener(id);
  }, [progressJs]);

  // Dates refreshed under the same period (day rollover) land
  // settled; only a period change fades them through.
  useEffect(() => {
    if (progressRef.current >= 1 && displayedDatesRef.current !== dates) {
      displayedDatesRef.current = dates;
      setDisplayedDates(dates);
    }
  }, [dates]);

  useLayoutEffect(() => {
    const prev = prevRef.current;
    if (prev.periodKey === periodKey) return undefined;
    const currentMotion = motionRef.current;
    // Retarget from the visual state: snapshot the slots and
    // the empty opacity exactly as they are on screen now.
    const snapshot = currentMotion.animateGeometry
      ? interpolateChartSlots(fromSlots, prev.targets, progressRef.current)
      : targets;
    const emptySnapshot = currentMotion.animateGeometry
      ? interpolateChartValue(fromEmpty, prev.empty ? 1 : 0, progressRef.current)
      : empty
        ? 1
        : 0;
    setFromSlots(snapshot);
    setFromEmpty(emptySnapshot);
    targetDatesRef.current = dates;
    swapProgressRef.current = currentMotion.swapProgress;
    if (currentMotion.reduced) {
      displayedDatesRef.current = dates;
      setDisplayedDates(dates);
    }
    prevRef.current = {
      periodKey,
      targets: retargetChartSlots(snapshot, targets),
      empty,
      dates,
    };
    progressRef.current = 0;
    progressNative.setValue(0);
    progressJs.setValue(0);
    const animation = startPeriodProgress(
      progressNative,
      progressJs,
      currentMotion,
      themeRef.current,
    );
    animation.start(({ finished }) => {
      if (!finished) return;
      progressRef.current = 1;
      if (displayedDatesRef.current !== targetDatesRef.current) {
        displayedDatesRef.current = targetDatesRef.current;
        setDisplayedDates(targetDatesRef.current);
      }
    });
    return () => animation.stop();
    // Period change is the only trigger; fromSlots/fromEmpty/
    // targets/dates are read from this commit on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey]);

  const effectiveTargets = retargetChartSlots(fromSlots, targets);
  const columnHeight = 120 - theme.spacing.sm;
  const containerOpacity = motion.reduced
    ? progressNative.interpolate({ ...chartFadeThroughRanges(motion, 0.35), extrapolate: "clamp" })
    : 1;
  const datesOpacity = Animated.multiply(
    progressNative.interpolate({ ...chartFadeThroughRanges(motion, 0.35), extrapolate: "clamp" }),
    progressNative.interpolate({
      ...CLAMP,
      outputRange: [1 - fromEmpty, empty ? 0 : 1],
    }),
  );
  const emptyOpacity = progressNative.interpolate({
    ...CLAMP,
    outputRange: [fromEmpty, empty ? 1 : 0],
  });

  return (
    <Animated.View style={{ opacity: containerOpacity }}>
      <View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "stretch",
            height: 120,
            paddingTop: theme.spacing.sm,
            // Each active slot carries its 4dp right gutter;
            // compensating the last one keeps the old gap
            // geometry exact at rest.
            marginRight: -4,
          }}
          accessibilityRole="image"
          accessibilityLabel={accessibilityLabel}
          accessibilityElementsHidden={empty}
          importantForAccessibility={empty ? "no-hide-descendants" : "auto"}
        >
          {fromSlots.map((from, index) => {
            const target = effectiveTargets[index] ?? from;
            return (
              <Animated.View
                key={index}
                style={{
                  flex: progressJs.interpolate({
                    ...CLAMP,
                    outputRange: [from.flex, target.flex],
                  }),
                  marginRight: progressJs.interpolate({
                    ...CLAMP,
                    outputRange: [from.gutter, target.gutter],
                  }),
                  alignItems: "center",
                  justifyContent: "flex-end",
                  height: "100%",
                }}
              >
                <Animated.View
                  style={{
                    width: "70%",
                    height: `${ACCURACY_BAR_PERCENT}%`,
                    transform: [
                      {
                        translateY: progressNative.interpolate({
                          ...CLAMP,
                          outputRange: [
                            from.accuracyOffsetRatio * columnHeight,
                            target.accuracyOffsetRatio * columnHeight,
                          ],
                        }),
                      },
                    ],
                  }}
                >
                  <Animated.View
                    style={{
                      flex: 1,
                      borderRadius: theme.shape.small,
                      backgroundColor: theme.colors.success,
                      overflow: "hidden",
                      transformOrigin: "50% 100%",
                      transform: [
                        {
                          scaleY: progressNative.interpolate({
                            ...CLAMP,
                            outputRange: [from.accuracyScale, target.accuracyScale],
                          }),
                        },
                      ],
                    }}
                  >
                    <Animated.View
                      style={[
                        StyleSheet.absoluteFill,
                        {
                          backgroundColor: theme.colors.surfaceVariant,
                          opacity: progressNative.interpolate({
                            ...CLAMP,
                            outputRange: [from.emptyOverlay, target.emptyOverlay],
                          }),
                        },
                      ]}
                    />
                  </Animated.View>
                </Animated.View>
                <Animated.View
                  style={{
                    width: "70%",
                    height: `${MINUTES_BAR_PERCENT}%`,
                    marginTop: 2,
                    borderRadius: theme.shape.small,
                    backgroundColor: theme.colors.primary,
                    transformOrigin: "50% 100%",
                    transform: [
                      {
                        scaleY: progressNative.interpolate({
                          ...CLAMP,
                          outputRange: [from.minutesScale, target.minutesScale],
                        }),
                      },
                    ],
                  }}
                />
              </Animated.View>
            );
          })}
        </View>
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden={!empty}
          importantForAccessibility={empty ? "auto" : "no-hide-descendants"}
          style={{
            position: "absolute",
            top: theme.spacing.sm,
            left: 0,
            right: 0,
            opacity: emptyOpacity,
          }}
        >
          <Text style={bodyStyle}>{emptyText}</Text>
        </Animated.View>
      </View>
      <Animated.View
        accessibilityElementsHidden={empty}
        importantForAccessibility={empty ? "no-hide-descendants" : "auto"}
        style={{ opacity: datesOpacity, minHeight: typeRoles(typography).meta.lineHeight }}
      >
        <Text style={captionStyle} accessibilityLabel={dates}>
          {displayedDates || " "}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Summary hero on the same period progress: the accuracy
 * number counts integer by integer while the subtitle (and a
 * no-data <-> data variant swap) crosses at the fade-through
 * dip. Low-end swaps the number at the dip instead of
 * counting; reduced lands final text under the crossfade.
 * The button's accessibility label/hint are the final values
 * from the touch, so TalkBack never hears an intermediate
 * integer. HeroCard cannot fade its subtitle independently
 * (outside this front's scope), so the whole hero surface
 * dips subtly at the swap — the counting number stays legible.
 */
function PeriodHero({
  periodKey,
  accuracy,
  area,
  icon,
  eyebrow,
  title,
  subtitle,
  ctaLabel,
  onPress,
  countedTitle,
}: {
  periodKey: PeriodKey;
  accuracy: number | null;
  area: AreaTokens;
  icon: IconName;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel?: string | undefined;
  onPress: () => void;
  countedTitle: (percentInt: number) => string;
}) {
  const theme = useTheme();
  const motion = useChartMotion();
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const countedTitleRef = useRef(countedTitle);
  countedTitleRef.current = countedTitle;

  const progressNative = useRef(new Animated.Value(1)).current;
  const progressJs = useRef(new Animated.Value(1)).current;
  const progressRef = useRef(1);
  const [displayed, setDisplayed] = useState<{
    title: string;
    subtitle: string;
    ctaLabel: string | undefined;
  }>({ title, subtitle, ctaLabel });
  const displayedRef = useRef(displayed);
  const targetRef = useRef<{ title: string; subtitle: string; ctaLabel: string | undefined }>({
    title,
    subtitle,
    ctaLabel,
  });
  targetRef.current = { title, subtitle, ctaLabel };
  const countRef = useRef<{ fromInt: number; toInt: number } | null>(null);
  const displayedIntRef = useRef<number | null>(null);
  const swapProgressRef = useRef(0.5);
  const prevRef = useRef({ periodKey, accuracy });
  if (prevRef.current.periodKey === periodKey) {
    prevRef.current = { periodKey, accuracy };
    if (countRef.current && accuracy !== null) {
      countRef.current = { ...countRef.current, toInt: percentIntFor(accuracy) };
    }
  }

  const showDisplayed = (next: {
    title: string;
    subtitle: string;
    ctaLabel: string | undefined;
  }) => {
    displayedRef.current = next;
    setDisplayed(next);
  };

  useEffect(() => {
    const id = progressJs.addListener(({ value }) => {
      progressRef.current = value;
      const count = countRef.current;
      if (count) {
        const percentInt = countingPercentAt(count.fromInt, count.toInt, value);
        if (percentInt !== displayedIntRef.current) {
          displayedIntRef.current = percentInt;
          showDisplayed({
            ...displayedRef.current,
            title: countedTitleRef.current(percentInt),
          });
        }
      }
      if (value >= swapProgressRef.current) {
        const target = targetRef.current;
        const current = displayedRef.current;
        const next = {
          title: count ? current.title : target.title,
          subtitle: target.subtitle,
          ctaLabel: target.ctaLabel,
        };
        if (
          next.title !== current.title ||
          next.subtitle !== current.subtitle ||
          next.ctaLabel !== current.ctaLabel
        ) {
          showDisplayed(next);
        }
      }
    });
    return () => progressJs.removeListener(id);
  }, [progressJs]);

  // Same-period data refresh lands settled, never counts.
  useEffect(() => {
    if (progressRef.current >= 1) {
      const target = targetRef.current;
      const current = displayedRef.current;
      if (
        target.title !== current.title ||
        target.subtitle !== current.subtitle ||
        target.ctaLabel !== current.ctaLabel
      ) {
        showDisplayed(target);
      }
    }
  }, [title, subtitle, ctaLabel]);

  useLayoutEffect(() => {
    const prev = prevRef.current;
    if (prev.periodKey === periodKey) return undefined;
    const currentMotion = motionRef.current;
    const counting = currentMotion.countNumber && prev.accuracy !== null && accuracy !== null;
    // Snapshot the displayed integer: a retarget mid-count
    // continues from what is on screen, never resets.
    const fromInt = counting
      ? countRef.current
        ? countingPercentAt(countRef.current.fromInt, countRef.current.toInt, progressRef.current)
        : percentIntFor(prev.accuracy as number)
      : null;
    countRef.current =
      counting && fromInt !== null ? { fromInt, toInt: percentIntFor(accuracy as number) } : null;
    displayedIntRef.current = fromInt;
    swapProgressRef.current = currentMotion.swapProgress;
    if (currentMotion.reduced) {
      showDisplayed(targetRef.current);
    } else if (counting && fromInt !== null) {
      showDisplayed({
        ...displayedRef.current,
        title: countedTitleRef.current(fromInt),
      });
    }
    // Low-end / variant swap: old text stays until the dip.
    prevRef.current = { periodKey, accuracy };
    progressRef.current = 0;
    progressNative.setValue(0);
    progressJs.setValue(0);
    const animation = startPeriodProgress(
      progressNative,
      progressJs,
      currentMotion,
      themeRef.current,
    );
    animation.start(({ finished }) => {
      if (!finished) return;
      progressRef.current = 1;
      countRef.current = null;
      displayedIntRef.current = null;
      // Exact formatted percent (and subtitle) on settle.
      showDisplayed(targetRef.current);
    });
    return () => animation.stop();
    // Period change is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey]);

  const dip = motion.reduced ? 0.35 : motion.lowEnd ? 0.65 : 0.88;
  const opacity = progressNative.interpolate({
    ...chartFadeThroughRanges(motion, dip),
    extrapolate: "clamp",
  });

  return (
    <Animated.View style={{ opacity }}>
      <HeroCard
        area={area}
        icon={icon}
        eyebrow={eyebrow}
        title={displayed.title}
        subtitle={displayed.subtitle}
        ctaLabel={displayed.ctaLabel}
        onPress={onPress}
        accessibilityLabel={title}
        accessibilityHint={subtitle}
      />
    </Animated.View>
  );
}

export function PerformanceSection({
  data,
  destination: controlledDestination,
  onDestinationChange,
}: {
  data: PerformanceData;
  /**
   * Controlled destination: entry points that name a destination
   * (the Progresso hub's Conquistas card, Home's achievement
   * notice) land straight on that page instead of the summary.
   * Omit for the summary-first internal navigation.
   */
  destination?: PerformanceDestination | null;
  onDestinationChange?: (destination: PerformanceDestination | null) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [periodKey, setPeriodKey] = useState<PeriodKey>("30");
  const [internalDestination, setInternalDestination] = useState<PerformanceDestination | null>(
    null,
  );
  const destination =
    controlledDestination !== undefined ? controlledDestination : internalDestination;
  const setDestination = (next: PerformanceDestination | null) => {
    if (controlledDestination === undefined) setInternalDestination(next);
    onDestinationChange?.(next);
  };
  const [weakTab, setWeakTab] = useState<WeakTab>("module");

  // Android back unwinds exactly one level: destination page ->
  // summary -> (hub handler) Progresso.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setDestination(null);
      return true;
    },
    { enabled: destination !== null },
  );

  const percent = (value: number | null) => (value !== null ? formatPercent(value, locale) : "—");
  const periodDays = Number(periodKey) as 7 | 30 | 90;
  // Real service always provides period slices; the fallback only
  // keeps older fixtures rendering instead of crashing.
  const period: PerformancePeriodData = data.periods?.[periodDays] ?? {
    days: periodDays,
    overall: data.overall,
    trend: null,
    bySubject: data.bySubject,
    byModule: data.byModule.map((group) => ({
      ...group,
      subjectId: data.moduleProgress.find((entry) => entry.moduleId === group.key)?.subjectId ?? "",
      subjectName:
        data.moduleProgress.find((entry) => entry.moduleId === group.key)?.subjectName ?? "",
    })),
    byOrigin: data.byOrigin,
    byDifficulty: data.byDifficulty,
    weakSubjects: data.weakSubjects,
    weakModules: data.weakModules,
    examTrend: data.examTrend,
    retention: data.retention,
  };
  const buckets = data.evolution[periodDays] ?? [];
  const chartSummary = buckets
    .map((bucket) =>
      t("performance.bucketDetail", {
        date: bucket.startKey,
        percent: percent(bucket.accuracy),
        answered: bucket.answered,
        minutes: bucket.studyMinutes,
      }),
    )
    .join(". ");

  const originName = (group: NamedGroup): string => {
    switch (group.key) {
      case "originEnem":
        return t("performance.originEnem");
      case "originOpentdb":
        return t("performance.originOpentdb");
      case "originAi":
        return t("performance.originAi");
      case "originImported":
        return t("performance.originImported");
      case "originManual":
        return t("performance.originManual");
      default:
        return group.name;
    }
  };
  const difficultyName = (group: NamedGroup): string =>
    group.key === "easy"
      ? t("performance.difficultyEasy")
      : group.key === "hard"
        ? t("performance.difficultyHard")
        : t("performance.difficultyMedium");

  // Fresh-session nonce: a Train-5 tap always starts a new
  // restricted session, even if Praticar kept the old one mounted.
  // No weak-point evidence yet: 1 tap generates evidence in
  // Questões do dia instead of opening the empty ranking.
  const practiceDaily = () =>
    router.navigate({
      pathname: "/practice",
      params: { section: "daily", nonce: String(Date.now()) },
    });

  const train5 = (subjectId: string, moduleId?: string) => {
    if (!subjectId) return;
    router.navigate({
      pathname: "/practice",
      params: {
        section: "fixation",
        moduleSubjectId: subjectId,
        ...(moduleId ? { moduleTopicId: moduleId } : {}),
        count: "5",
        nonce: String(Date.now()),
      },
    });
  };

  const trendText = (trend: number | null, long = false): string | null => {
    if (trend === null) return null;
    const points = Math.round(Math.abs(trend) * 100);
    if (points === 0)
      return t(long ? "performance.summaryTrendStable" : "performance.trendStableShort");
    return t(
      long
        ? trend > 0
          ? "performance.summaryTrendUp"
          : "performance.summaryTrendDown"
        : trend > 0
          ? "performance.trendRisingShort"
          : "performance.trendFallingShort",
      { points },
    );
  };

  const local = StyleSheet.create({
    stack: { gap: 13 },
    periodRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
    },
    periodApplies: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "500",
      flexShrink: 1,
    },
    eyebrow: {
      color: theme.colors.error,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    cardTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    cardMeta: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "500",
    },
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
    },
    actionsRow: { flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" },
    trail: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "600",
    },
    destTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      lineHeight: typography.title * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    heroTitle: {
      color: theme.areas.ai.onContainer,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    heroBody: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    achievementGrid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    achievement: { width: "48%", flexGrow: 1, maxWidth: "49%" },
    rankRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
    rankMain: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  });

  const destinationHeader = (title: string) => (
    <View style={local.stack}>
      <SectionBack label={t("performance.backToPerformance")} onBack={() => setDestination(null)} />
      <View>
        <Text style={local.trail}>{t("performance.trail", { destination: title })}</Text>
        <Text style={local.destTitle} accessibilityRole="header">
          {title}
        </Text>
      </View>
    </View>
  );

  /* Destination: Onde erro mais ------------------------------------ */
  const renderWeak = () => {
    const groups: (NamedGroup | ModuleGroup)[] =
      weakTab === "module"
        ? period.byModule
        : weakTab === "subject"
          ? period.bySubject
          : weakTab === "origin"
            ? period.byOrigin
            : period.byDifficulty;
    const { ranked, lowEvidence } = rankAccuracyGroups(groups, new Date());
    const nameOf = (group: NamedGroup) =>
      weakTab === "origin"
        ? originName(group)
        : weakTab === "difficulty"
          ? difficultyName(group)
          : group.name;
    const improvementOf = (group: NamedGroup): number | null => {
      const point =
        weakTab === "module"
          ? period.weakModules.find((entry) => entry.key === group.key)
          : weakTab === "subject"
            ? period.weakSubjects.find((entry) => entry.key === group.key)
            : undefined;
      return point?.improvement ?? null;
    };
    return (
      <View style={styles.sections}>
        {destinationHeader(t("performance.weakDestinationTitle"))}
        <Segmented
          accessibilityLabel={t("performance.weakDestinationTitle")}
          value={weakTab}
          onChange={setWeakTab}
          options={[
            { value: "module", label: t("performance.weakTabModule") },
            { value: "subject", label: t("performance.weakTabSubject") },
            { value: "origin", label: t("performance.weakTabOrigin") },
            { value: "difficulty", label: t("performance.weakTabDifficulty") },
          ]}
        />
        <Text style={local.cardMeta}>{t("performance.weakRankingHint", { days: periodDays })}</Text>
        {ranked.length === 0 ? (
          <EmptyState
            illustration={EMPTY_STATE_ART.weakEvidence}
            illustrationHeight={132}
            title={t("performance.summaryWeakLowTitle")}
            body={t("emptyStates.weakEvidenceBody")}
            actionLabel={t("emptyStates.practiceDailyAction")}
            actionIcon="play"
            onAction={practiceDaily}
          />
        ) : (
          ranked.map((group) => {
            const detail = [
              t("performance.groupDetail", {
                percent: percent(group.accuracy),
                correct: group.correct,
                answered: group.answered,
              }),
              trendText(improvementOf(group)),
              weakTab === "module" && (group as ModuleGroup).subjectName
                ? (group as ModuleGroup).subjectName
                : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const trainable =
              weakTab === "subject" || (weakTab === "module" && (group as ModuleGroup).subjectId);
            return (
              <Card key={group.key}>
                <View style={local.rankRow}>
                  <View style={local.rankMain}>
                    <Text style={local.cardTitle}>{nameOf(group)}</Text>
                    <Text style={local.cardMeta}>{detail}</Text>
                    {group.accuracy !== null ? (
                      <ProgressBar
                        value={group.accuracy}
                        accessibilityLabel={[nameOf(group), detail].join(": ")}
                        color={
                          group.accuracy < 0.6
                            ? theme.colors.error
                            : group.accuracy < 0.8
                              ? theme.colors.warning
                              : theme.colors.success
                        }
                        seenKey={["weak", weakTab, group.key].join(":")}
                      />
                    ) : null}
                  </View>
                  {trainable ? (
                    <AppButton
                      compact
                      label={t("performance.train5")}
                      variant="primary"
                      onPress={() =>
                        weakTab === "module"
                          ? train5((group as ModuleGroup).subjectId, group.key)
                          : train5(group.key)
                      }
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
        {lowEvidence.length > 0 ? (
          <Card>
            <SectionHeader
              title={t("performance.weakLowEvidenceTitle")}
              icon="help-circle-outline"
            />
            {lowEvidence.map((group) => (
              <Text key={group.key} style={styles.body}>
                {t("performance.weakLowEvidenceDetail", {
                  name: nameOf(group),
                  count: group.answered,
                })}
              </Text>
            ))}
          </Card>
        ) : null}
      </View>
    );
  };

  /* Destination: Estou melhorando? --------------------------------- */
  const renderImproving = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destImprovingTitle"))}
      <Card>
        <SectionHeader
          title={t("performance.evolutionTitle")}
          icon="chart-line"
          area={theme.areas.home}
        />
        <Text style={styles.body}>{t("performance.evolutionBody")}</Text>
        <Segmented
          accessibilityLabel={t("performance.summaryPeriodLabel")}
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: "7", label: t("performance.period7") },
            { value: "30", label: t("performance.period30") },
            { value: "90", label: t("performance.period90") },
          ]}
        />
        <PeriodChart
          periodKey={periodKey}
          buckets={buckets}
          accessibilityLabel={t("performance.chartAccuracyLabel", { summary: chartSummary })}
          emptyText={t("performance.chartEmpty")}
          captionStyle={styles.caption}
          bodyStyle={styles.body}
        />
      </Card>

      <Card>
        <SectionHeader
          title={t("performance.examTitle")}
          icon="clipboard-text-outline"
          area={theme.areas.planning}
        />
        {period.examTrend.finished === 0 ? (
          <Text style={styles.body}>{t("performance.examEmpty")}</Text>
        ) : (
          <>
            <StatTileGrid>
              <StatTile
                value={percent(period.examTrend.averageScore)}
                label={t("performance.examAverageLabel")}
                icon="chart-line"
                area={theme.areas.planning}
                accessibilityLabel={t("performance.examAverage", {
                  percent: percent(period.examTrend.averageScore),
                })}
              />
              <StatTile
                value={percent(period.examTrend.bestScore)}
                label={t("performance.examBestLabel")}
                icon="medal-outline"
                area={theme.areas.ai}
                accessibilityLabel={t("performance.examBest", {
                  percent: percent(period.examTrend.bestScore),
                })}
              />
            </StatTileGrid>
            {period.examTrend.trend !== null && Math.abs(period.examTrend.trend) >= 0.01 ? (
              <MetaLine
                parts={[
                  period.examTrend.trend > 0
                    ? t("performance.examTrendUp", {
                        points: Math.round(period.examTrend.trend * 100),
                      })
                    : t("performance.examTrendDown", {
                        points: Math.round(period.examTrend.trend * 100),
                      }),
                ]}
              />
            ) : null}
            <Text style={styles.body}>
              {t("performance.examCount", { count: period.examTrend.finished })}
            </Text>
            {period.examTrend.history.slice(-5).map((entry) => (
              <ListRow
                key={[entry.finishedAt, entry.name].join("-")}
                label={entry.name}
                value={percent(entry.score)}
              />
            ))}
          </>
        )}
      </Card>

      <DailyGoalCard performance={data} editable />

      <Card>
        <SectionHeader title={t("performance.plannedTitle")} icon="calendar-week-outline" />
        {data.plannedVsStudiedWeek.length === 0 ? (
          <Text style={styles.body}>{t("performance.plannedEmpty")}</Text>
        ) : (
          data.plannedVsStudiedWeek.map((row, index) => (
            <ListRow
              key={[row.subjectName, index].join("-")}
              icon={row.subjectName ? profileSubjectIcon({ name: row.subjectName }) : undefined}
              label={row.subjectName || t("performance.noSubject")}
              subtitle={t("performance.plannedDetail", {
                planned: row.plannedMinutes,
                studied: row.studiedMinutes,
              })}
            />
          ))
        )}
      </Card>
    </View>
  );

  /* Destination: Matérias e módulos -------------------------------- */
  const renderModules = () => {
    const coverage = moduleCoverage(data.moduleProgress);
    const inProgress = data.moduleProgress.filter(
      (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
    );
    const completed = data.moduleProgress.filter(
      (module) => module.lessonsTotal > 0 && module.lessonsCompleted >= module.lessonsTotal,
    );
    const notStarted = data.moduleProgress.filter((module) => module.lessonsCompleted === 0);
    const moduleRow = (module: (typeof data.moduleProgress)[number]) => {
      const detail = t("performance.moduleDetail", {
        done: module.lessonsCompleted,
        total: module.lessonsTotal,
        answered: module.answered,
      });
      const fraction = module.lessonsTotal > 0 ? module.lessonsCompleted / module.lessonsTotal : 0;
      return (
        <View key={module.moduleId} style={styles.actions}>
          <ListRow
            icon={profileModuleIcon(module.subjectName, module.moduleName)}
            label={module.moduleName}
            subtitle={[module.subjectName, detail].join(" · ")}
            value={percent(fraction)}
          />
          <ProgressBar
            value={fraction}
            accessibilityLabel={[module.moduleName, detail].join(": ")}
            seenKey={["module", module.moduleId].join(":")}
          />
        </View>
      );
    };
    return (
      <View style={styles.sections}>
        {destinationHeader(t("performance.destModulesTitle"))}
        {data.moduleProgress.length === 0 ? (
          <EmptyState
            icon="layers-outline"
            title={t("performance.destModulesTitle")}
            body={t("performance.modulesEmpty")}
          />
        ) : (
          <>
            <Card>
              <Text style={local.cardTitle}>
                {t("performance.modulesCoverage", {
                  started: coverage.started,
                  total: coverage.total,
                  completed: coverage.completed,
                })}
              </Text>
              <ProgressBar
                value={coverage.total > 0 ? coverage.started / coverage.total : 0}
                accessibilityLabel={t("performance.modulesCoverage", {
                  started: coverage.started,
                  total: coverage.total,
                  completed: coverage.completed,
                })}
              />
            </Card>
            {inProgress.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesInProgressTitle")}
                  icon="play-circle-outline"
                />
                {inProgress.map(moduleRow)}
              </Card>
            ) : null}
            {completed.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesCompletedTitle")}
                  icon="check-circle-outline"
                />
                {completed.map(moduleRow)}
              </Card>
            ) : null}
            {notStarted.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesNotStartedTitle")}
                  icon="layers-outline"
                />
                <Text style={styles.body}>
                  {t("performance.modulesNotStartedCount", { count: notStarted.length })}
                </Text>
                {notStarted.slice(0, 10).map(moduleRow)}
              </Card>
            ) : null}
          </>
        )}
      </View>
    );
  };

  /* Destination: O que já conquistei? ------------------------------ */
  const renderAchievements = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destAchievementsTitle"))}
      {/* Achievements first: this page is where the Conquistas
          card lands, so the grid is visible without scrolling
          past level/XP (Gabriel, 2026-12-27). */}
      <Card>
        <SectionHeader title={t("performance.achievementsTitle")} icon="medal-outline" />
        <Text style={styles.body}>{t("performance.achievementsBody")}</Text>
        <View style={local.achievementGrid}>
          {data.achievementStates.map((state) => {
            const progressLabel = state.unlocked
              ? t("performance.achievementDone")
              : t("performance.achievementProgress", {
                  progress: state.progress,
                  target: state.target,
                });
            return (
              <View key={state.id} style={[styles.subCard, local.achievement]}>
                <GlassIconTile
                  area={state.unlocked ? theme.areas.ai : theme.areas.settings}
                  icon={ACHIEVEMENT_ICONS[state.id]}
                />
                <Text style={styles.label}>{t(ACHIEVEMENT_KEYS[state.id])}</Text>
                <Text style={styles.caption}>{progressLabel}</Text>
                <ProgressBar
                  value={state.target > 0 ? state.progress / state.target : 0}
                  accessibilityLabel={[t(ACHIEVEMENT_KEYS[state.id]), progressLabel].join(": ")}
                  color={state.unlocked ? theme.colors.success : theme.colors.primary}
                />
              </View>
            );
          })}
        </View>
      </Card>

      <Card area={theme.areas.ai} decorativeIcon="star-outline">
        <GlassIconTile area={theme.areas.ai} icon="star-outline" />
        <Text style={local.heroTitle} accessibilityRole="header">
          {t("performance.levelTitle", { level: data.level.level })}
        </Text>
        <Text style={local.heroBody}>
          {[
            t("performance.xpTotal", { count: data.xp.total }),
            t("performance.xpProgress", {
              current: data.level.xpInLevel,
              target: data.level.xpForNextLevel,
            }),
          ].join(" · ")}
        </Text>
        <ProgressBar
          value={data.level.progress}
          accessibilityLabel={t("performance.xpProgress", {
            current: data.level.xpInLevel,
            target: data.level.xpForNextLevel,
          })}
        />
        <MetaLine
          color={theme.areas.ai.onContainerMuted}
          parts={[
            [
              t("performance.streakTitle"),
              t("performance.streakDays", { count: data.streak.current }),
            ].join(": "),
            t("performance.streakLongest", { count: data.streak.longest }),
          ]}
        />
        <Text style={local.heroBody}>
          {data.streak.activeToday
            ? t("performance.streakActiveToday")
            : data.retentionSummary.weekly.todayIsRest
              ? t("retention.restTodayKept")
              : t("performance.streakPendingToday")}{" "}
          {t("performance.streakFreeze")}{" "}
          {data.freezeAvailable
            ? t("refinement2c.streakFreezeAvailable")
            : t("refinement2c.streakFreezeUsed")}
        </Text>
      </Card>

      <Card>
        <SectionHeader title={t("performance.xpBreakdownTitle")} icon="star-outline" />
        {(
          [
            ["performance.xpAnswers", data.xp.fromAnswers],
            ["performance.xpLessons", data.xp.fromLessons],
            ["performance.xpReviews", data.xp.fromReviews],
            ["performance.xpSessions", data.xp.fromSessions],
            ["performance.xpExams", data.xp.fromExams],
            ["performance.xpDaily", data.xp.fromDaily],
          ] as const
        ).map(([key, value]) => (
          <ListRow key={key} label={t(key)} value={t("performance.xpValue", { count: value })} />
        ))}
      </Card>
    </View>
  );

  /* Destination: Estou lembrando? ---------------------------------- */
  const renderRetention = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destRetentionTitle"))}
      <Card>
        <SectionHeader
          title={t("performance.retentionTitle")}
          icon="cards-outline"
          area={theme.areas.practice}
        />
        {period.retention.reviews === 0 ? (
          <Text style={styles.body}>{t("performance.retentionEmpty")}</Text>
        ) : (
          <>
            <Text style={styles.heading}>
              {t("performance.retentionValue", { percent: percent(period.retention.retention) })}
            </Text>
            <ProgressBar
              value={period.retention.retention ?? 0}
              accessibilityLabel={t("performance.retentionValue", {
                percent: percent(period.retention.retention),
              })}
              color={theme.colors.success}
            />
            <Text style={styles.body}>
              {t("performance.retentionDetail", { count: period.retention.reviews })}
            </Text>
          </>
        )}
        {data.dueFlashcards > 0 ? (
          <>
            <Text style={local.cardTitle}>
              {t("performance.retentionDueTitle", { count: data.dueFlashcards })}
            </Text>
            <AppButton
              label={t("performance.retentionDueCta")}
              icon="cards-outline"
              variant="primary"
              onPress={() =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "flashcards", start: "1", nonce: String(Date.now()) },
                })
              }
            />
          </>
        ) : null}
      </Card>
      <RetentionProgressSection
        performance={data}
        onOpenSession={(kind) =>
          router.navigate({ pathname: "/practice", params: { section: "micro", kind } })
        }
      />
      <FirstWinWeekCard variant="progress" />
    </View>
  );

  if (destination === "weak") return renderWeak();
  if (destination === "improving") return renderImproving();
  if (destination === "modules") return renderModules();
  if (destination === "achievements") return renderAchievements();
  if (destination === "retention") return renderRetention();

  /* Screen 1: resumo que age --------------------------------------- */
  const reading = subjectReading(period.bySubject);
  const readingText =
    reading.strongest && reading.weakest
      ? t("performance.summaryReading", {
          strong: reading.strongest.name,
          weak: reading.weakest.name,
        })
      : reading.strongest
        ? t("performance.summaryReadingStrong", { strong: reading.strongest.name })
        : null;
  const trusted = trustedWeakPoints({
    weakSubjects: period.weakSubjects.map((point) => ({
      kind: "subject" as const,
      key: point.key,
      name: point.name,
      subjectId: point.key,
      subjectName: point.name,
      accuracy: point.accuracy,
      answered: point.answered,
      improvement: point.improvement,
      lowEvidence: point.lowEvidence,
      score: point.score,
    })),
    weakModules: period.weakModules.map((point) => ({
      kind: "module" as const,
      key: point.key,
      name: point.name,
      subjectId: point.subjectId,
      subjectName: point.subjectName,
      accuracy: point.accuracy,
      answered: point.answered,
      improvement: point.improvement,
      lowEvidence: point.lowEvidence,
      score: point.score,
    })),
  });
  const weak = trusted[0] ?? null;
  const hasLowEvidenceWeak =
    period.weakSubjects.some((point) => point.lowEvidence) ||
    period.weakModules.some((point) => point.lowEvidence);
  const coverage = moduleCoverage(data.moduleProgress);
  const unlocked = data.achievementStates.filter((state) => state.unlocked).length;
  const unlockGesture = achievementGesture(data.newlyUnlocked);
  const next = nextAchievement(data.achievementStates);
  const improvingMeta =
    period.examTrend.finished > 0
      ? [
          t("performance.destImprovingSub"),
          t("performance.destImprovingExamMeta", {
            percent: percent(period.examTrend.averageScore),
          }),
          period.examTrend.trend !== null && Math.abs(period.examTrend.trend) >= 0.01
            ? trendText(period.examTrend.trend)
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : period.trend !== null
        ? [
            t("performance.destImprovingSub"),
            t("performance.destImprovingTrendMeta", {
              points: `${period.trend >= 0 ? "+" : "−"}${Math.round(Math.abs(period.trend) * 100)}`,
            }),
          ].join(" · ")
        : [t("performance.destImprovingSub"), t("performance.destImprovingNoExam")].join(" · ");

  return (
    <View style={local.stack}>
      {unlockGesture ? (
        // Pilot C B proportional celebrations: a common unlock is
        // feedback (300ms) + medal at +60ms; only a "marco maior"
        // (large/long target — never called rare, offline there is
        // no population data) gets the celebration ceiling (520ms).
        // Several unlocks together: one gesture at the highest
        // level, every name stays as text. Reduced motion keeps
        // the static medal seal + text; never re-celebrates
        // (syncAchievements upstream).
        <FeedbackPulse signal={unlockGesture.signal} signalKey={data.newlyUnlocked.join(",")}>
          <Card area={theme.areas.ai} decorativeIcon="medal-outline">
            <FeedbackPulse
              signal="pop"
              signalKey={data.newlyUnlocked.join(",")}
              haptic={false}
              delayMs={unlockGesture.medalDelayMs}
            >
              <GlassIconTile area={theme.areas.ai} icon="medal-outline" />
            </FeedbackPulse>
            <Text style={local.heroTitle} accessibilityRole="header">
              {data.newlyUnlocked.length === 1
                ? t("performance.achievementUnlocked")
                : t("performance.achievementsUnlockedMany", {
                    count: data.newlyUnlocked.length,
                  })}
            </Text>
            {unlockGesture.level === "major" ? (
              <Text style={local.heroBody}>{t("performance.achievementMajor")}</Text>
            ) : null}
            <Text style={local.heroBody}>
              {data.newlyUnlocked.map((id) => t(ACHIEVEMENT_KEYS[id])).join(" · ")}
            </Text>
          </Card>
        </FeedbackPulse>
      ) : null}

      <View style={local.periodRow}>
        <Segmented
          accessibilityLabel={t("performance.summaryPeriodLabel")}
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: "7", label: t("performance.period7") },
            { value: "30", label: t("performance.period30") },
            { value: "90", label: t("performance.period90") },
          ]}
        />
        <Text style={local.periodApplies}>{t("performance.summaryPeriodApplies")}</Text>
      </View>

      <PeriodHero
        periodKey={periodKey}
        accuracy={period.overall.accuracy}
        area={theme.areas.ai}
        icon="chart-line"
        eyebrow={
          period.overall.accuracy === null
            ? t("performance.summaryNoAccuracyEyebrow")
            : t("performance.summaryHeroEyebrow", { days: periodDays })
        }
        title={
          period.overall.accuracy === null
            ? t("performance.summaryNoAccuracyTitle")
            : t("performance.accuracyValue", { percent: percent(period.overall.accuracy) })
        }
        subtitle={
          period.overall.accuracy === null
            ? t("performance.summaryNoAccuracyBody")
            : [
                t("performance.summaryHeroQuestions", { count: period.overall.answered }),
                trendText(period.trend, true),
                readingText,
              ]
                .filter(Boolean)
                .join(" · ")
        }
        ctaLabel={
          period.overall.accuracy === null ? t("performance.summaryNoAccuracyCta") : undefined
        }
        onPress={
          period.overall.accuracy === null
            ? () =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "daily", nonce: String(Date.now()) },
                })
            : () => setDestination("improving")
        }
        countedTitle={(percentInt) =>
          t("performance.accuracyValue", { percent: percent(percentInt / 100) })
        }
      />

      {weak ? (
        <Card>
          <Text style={local.eyebrow}>{t("performance.summaryWeakEyebrow")}</Text>
          <View style={local.rowBetween}>
            <Text style={[local.cardTitle, { flexShrink: 1 }]}>
              {t("performance.weakActionTitle", {
                name: weak.name,
                percent: percent(weak.accuracy),
              })}
            </Text>
            <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
          </View>
          <Text style={local.cardMeta}>
            {[
              t("declutter.progressWeakQuestions", { count: weak.answered }),
              trendText(weak.improvement),
              weak.kind === "module" && weak.subjectName ? weak.subjectName : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <ProgressBar
            value={weak.accuracy}
            accessibilityLabel={t("declutter.progressWeakTitle", {
              name: weak.name,
              percent: percent(weak.accuracy),
            })}
            color={theme.colors.error}
            seenKey={["weak", weak.kind, weak.key].join(":")}
          />
          <View style={local.actionsRow}>
            <AppButton
              compact
              label={t("performance.train5")}
              icon="target"
              variant="primary"
              onPress={() =>
                weak.kind === "module" ? train5(weak.subjectId, weak.key) : train5(weak.subjectId)
              }
            />
            <AppButton
              compact
              label={t("performance.summarySeeRanking")}
              variant="ghost"
              onPress={() => setDestination("weak")}
            />
          </View>
        </Card>
      ) : period.overall.accuracy !== null ? (
        hasLowEvidenceWeak ? (
          // No evidence: illustrated invite to generate it by
          // practicing, not a tap into the empty ranking. With
          // evidence and no weak point (below) the ranking is
          // real, so that card keeps opening it.
          <EmptyState
            illustration={EMPTY_STATE_ART.weakEvidence}
            illustrationHeight={132}
            title={t("performance.summaryWeakLowTitle")}
            body={t("emptyStates.weakEvidenceBody")}
            actionLabel={t("emptyStates.practiceDailyAction")}
            actionIcon="play"
            onAction={practiceDaily}
          />
        ) : (
          <Card onPress={() => setDestination("weak")}>
            <Text style={local.eyebrow}>{t("performance.summaryWeakEyebrow")}</Text>
            <View style={local.rowBetween}>
              <Text style={[local.cardTitle, { flexShrink: 1 }]}>
                {t("performance.summaryWeakNoneTitle")}
              </Text>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </View>
            <Text style={local.cardMeta}>{t("performance.summaryWeakNoneBody")}</Text>
          </Card>
        )
      ) : null}

      <CardRow>
        <FeatureCard
          area={theme.areas.planning}
          icon="chart-line"
          title={t("performance.destImprovingTitle")}
          meta={improvingMeta}
          onPress={() => setDestination("improving")}
        />
        <FeatureCard
          area={theme.areas.study}
          icon="layers-outline"
          title={t("performance.destModulesTitle")}
          meta={[
            t("performance.destModulesSub"),
            coverage.total > 0
              ? t("performance.destModulesMeta", {
                  started: coverage.started,
                  total: coverage.total,
                })
              : t("performance.destModulesEmpty"),
          ].join(" · ")}
          onPress={() => setDestination("modules")}
        />
      </CardRow>
      <CardRow>
        <FeatureCard
          area={theme.areas.ai}
          icon="medal-outline"
          title={t("performance.destAchievementsTitle")}
          meta={[
            t("performance.destAchievementsSub"),
            t("performance.destAchievementsMeta", { count: unlocked }),
            next
              ? t(
                  unlocked > 0
                    ? "performance.destAchievementsNext"
                    : "performance.destAchievementsFirst",
                  { name: t(ACHIEVEMENT_KEYS[next.id as AchievementId]) },
                )
              : t("declutter.progressAchievementsAll"),
          ].join(" · ")}
          onPress={() => setDestination("achievements")}
        />
        <FeatureCard
          area={theme.areas.practice}
          icon="cards-outline"
          title={t("performance.destRetentionTitle")}
          meta={[
            t("performance.destRetentionSub"),
            period.retention.retention !== null
              ? t("performance.destRetentionMeta", {
                  percent: percent(period.retention.retention),
                })
              : t("performance.destRetentionEmpty"),
            data.dueFlashcards > 0
              ? t("performance.destRetentionDue", { count: data.dueFlashcards })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() => setDestination("retention")}
        />
      </CardRow>
    </View>
  );
}
