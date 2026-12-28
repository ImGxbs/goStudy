/**
 * Refinement 2 Slice C surfaces: R2.4 total focus mode (entry +
 * overlay), R2.9 guided first opening card, R2.11 daily-goal ring +
 * unified streak card. All gentle, non-punitive, reduced-motion
 * safe (FeedbackPulse settles instantly under reduced motion), and
 * honest about limits (focus is in-app only).
 */
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { phaseDurationMs, timerRemainingMs } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";

import {
  DAILY_GOAL_MINUTES_OPTIONS,
  DAILY_GOAL_QUESTIONS_OPTIONS,
  dailyGoalProgress,
  focusSnapshot,
  isDeliberateExit,
  shouldCelebrateDailyGoal,
  type DailyGoal,
} from "../../refinement/refinement2c-logic";
import {
  loadDailyGoal,
  loadDailyGoalCelebrated,
  markDailyGoalCelebrated,
  saveDailyGoal,
} from "../../refinement/refinement2c-service";
import { formatClock } from "../../services/planning-logic";
import {
  configureIdleTimer,
  finishCurrentTimer,
  loadTimerStateOnly,
  pauseCurrentTimer,
  startOrResumeTimer,
} from "../../services/planning-service";
import type { PerformanceData } from "../../services/performance-service";
import { claimCelebrationOnce } from "../../celebration-logic";
import { FeedbackPulse, useHaptics, useReducedMotion } from "../../motion";
import { phaseTransition, resolveFocusMotion } from "./focus-motion-logic";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { useUiStore } from "../../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { GoalPicker } from "../catalog/auto-track";
import { Icon } from "../icon";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";

/* ------------------------------------------------------------------ */
/* R2.11 Daily goal ring + unified streak                              */
/* ------------------------------------------------------------------ */

/** Segmented ring: dots filled by fraction; never color alone. */
function GoalRing({
  fraction,
  label,
  size = 104,
}: {
  fraction: number;
  label: string;
  size?: number;
}) {
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const typography = useTypography();
  const radius = size / 2 - 8;
  const dots = size < 80 ? 12 : 20;
  const dotSize = size < 80 ? 6 : 10;
  const filled = Math.round(Math.min(1, Math.max(0, fraction)) * dots);
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
    >
      {Array.from({ length: dots }, (_, index) => {
        const angle = (index / dots) * Math.PI * 2 - Math.PI / 2;
        return (
          <View
            key={index}
            style={{
              position: "absolute",
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              left: size / 2 + Math.cos(angle) * radius - dotSize / 2,
              top: size / 2 + Math.sin(angle) * radius - dotSize / 2,
              backgroundColor: index < filled ? theme.colors.success : theme.colors.surfaceVariant,
            }}
          />
        );
      })}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{
            color: theme.colors.onSurface,
            fontSize: size < 80 ? typography.label : typography.heading,
            fontWeight: "800",
          }}
        >
          {formatPercent(fraction, locale)}
        </Text>
      </View>
    </View>
  );
}

/**
 * Pilot C B: the day-close gesture is 1x/day across surfaces. The
 * Home strip and the Progresso card can both be mounted (tabs stay
 * alive) and race the persisted marker; the first to claim plays
 * the 450ms close, the other renders the static seal/text.
 */
const dailyGoalCelebrationClaims = new Set<string>();

export function DailyGoalCard({
  performance,
  editable = false,
  variant = "card",
}: {
  performance: PerformanceData;
  editable?: boolean;
  /** UX refinement: Home shows the compact strip (streak lives in
   * the greeting subtitle, never repeated); Progresso keeps card. */
  variant?: "card" | "strip";
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [goal, setGoal] = useState<DailyGoal | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [loadedGoal, celebrated] = await Promise.all([
        loadDailyGoal(),
        loadDailyGoalCelebrated(),
      ]);
      if (!alive) return;
      setGoal(loadedGoal);
      const progress = dailyGoalProgress(loadedGoal, {
        minutes: performance.minutesToday,
        questions: performance.answeredToday,
      });
      if (
        shouldCelebrateDailyGoal({
          met: progress.met,
          todayKey: performance.todayKey,
          lastCelebratedKey: celebrated,
        }) &&
        claimCelebrationOnce(dailyGoalCelebrationClaims, `daily-goal:${performance.todayKey}`)
      ) {
        setCelebrating(true);
        void markDailyGoalCelebrated(performance.todayKey).catch(() => undefined);
      }
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [performance.minutesToday, performance.answeredToday, performance.todayKey]);

  if (!goal) return null;
  const progress = dailyGoalProgress(goal, {
    minutes: performance.minutesToday,
    questions: performance.answeredToday,
  });
  const styles = StyleSheet.create({
    row: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.lg },
    texts: { flex: 1, gap: theme.spacing.xs },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  });

  const updateGoal = (next: DailyGoal) => {
    setGoal(next);
    void saveDailyGoal(next).catch(() => undefined);
  };

  if (variant === "strip") {
    const stripLabel = t("ux.metaStripLabel", {
      minutes: progress.minutes,
      minutesTarget: goal.minutes,
      questions: progress.questions,
      questionsTarget: goal.questions,
    });
    return (
      <View
        style={{
          minHeight: 56,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.extraLarge,
          borderWidth: 1,
          borderColor: theme.colors.divider,
          backgroundColor: theme.colors.surface,
        }}
        accessibilityLabel={stripLabel}
      >
        {/* Sessão viva meso layer: today ring, fixed on Home.
            Pilot C B: the strip now plays the same 1x/day 450ms
            day-close as the Progresso card (it used to return
            before celebrating, so the ring was just born full).
            Reduced motion: fade + the full ring/"Meta batida" text. */}
        {celebrating && progress.met ? (
          <FeedbackPulse signal="day-close" signalKey={performance.todayKey}>
            <GoalRing fraction={progress.fraction} label={stripLabel} size={56} />
          </FeedbackPulse>
        ) : (
          <GoalRing fraction={progress.fraction} label={stripLabel} size={56} />
        )}
        <View style={{ flex: 1, minWidth: 0, gap: theme.spacing.xs }}>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.body,
              fontWeight: "800",
            }}
          >
            {progress.met ? t("refinement2c.dailyGoalMet") : t("refinement2c.dailyGoalTitle")}
          </Text>
          {/* Slice 5: presence-minimum is separate from the goal. */}
          <Text
            style={{
              color: performance.retentionSummary.presence.kept
                ? theme.colors.success
                : theme.colors.onSurfaceMuted,
              fontSize: typography.label,
              fontWeight: "700",
            }}
          >
            {performance.retentionSummary.presence.kept
              ? t("retention.presenceKept")
              : performance.retentionSummary.weekly.todayIsRest
                ? t("retention.restTodayKept")
                : t("retention.presencePending")}
          </Text>
          <ProgressBar
            value={progress.fraction}
            accessibilityLabel={stripLabel}
            color={theme.colors.success}
          />
        </View>
      </View>
    );
  }

  return (
    <Card>
      <SectionHeader title={t("refinement2c.dailyGoalTitle")} icon="target" />
      <View style={styles.row}>
        <GoalRing
          fraction={progress.fraction}
          label={[
            t("refinement2c.dailyGoalMinutes", { done: progress.minutes, target: goal.minutes }),
            t("refinement2c.dailyGoalQuestions", {
              done: progress.questions,
              target: goal.questions,
            }),
          ].join(". ")}
        />
        <View style={styles.texts}>
          <Text style={styles.body}>
            {[
              t("refinement2c.dailyGoalMinutes", { done: progress.minutes, target: goal.minutes }),
              t("refinement2c.dailyGoalQuestions", {
                done: progress.questions,
                target: goal.questions,
              }),
            ].join(" \u00b7 ")}
          </Text>
          <Text style={styles.body}>
            {progress.met ? t("refinement2c.dailyGoalMet") : t("refinement2c.dailyGoalBody")}
          </Text>
        </View>
      </View>
      {/* Remaining lines run full-width below the ring: stacking all
          six beside the 104dp ring left a tall empty column under it. */}
      <Text style={styles.body}>
        {[
          performance.retentionSummary.presence.kept
            ? t("retention.presenceKept")
            : t("retention.presencePending"),
          t("retention.flexibleHeadline", {
            kept: performance.retentionSummary.weekly.last7PlanKeptDays,
          }),
          t("retention.totalStudyDays", {
            count: performance.retentionSummary.weekly.totalActiveDays,
          }),
          t("retention.presenceSeparate"),
        ].join(" \u00b7 ")}
      </Text>
      <Text style={styles.body}>
        {[
          performance.streak.current > 0
            ? t("refinement2c.streakDays", { count: performance.streak.current })
            : t("refinement2c.streakNone"),
          performance.freezeAvailable
            ? t("refinement2c.streakFreezeAvailable")
            : t("refinement2c.streakFreezeUsed"),
        ].join(" \u00b7 ")}
      </Text>
      {celebrating && progress.met ? (
        // Pilot C B N2: closing the day is 450ms once, above a
        // single correct answer (300ms) and below the ceiling.
        <FeedbackPulse signal="day-close" signalKey={performance.todayKey}>
          <View style={styles.chips}>
            <Chip
              label={t("refinement2c.dailyGoalCelebration")}
              icon="medal-outline"
              tone="success"
              selected
            />
          </View>
        </FeedbackPulse>
      ) : null}
      {editable ? (
        <>
          <View style={styles.chips}>
            <Chip
              label={t("refinement2c.dailyGoalEdit")}
              icon="pencil-outline"
              onPress={() => setEditing(!editing)}
            />
          </View>
          {editing ? (
            <>
              <Text style={styles.body}>{t("refinement2c.dailyGoalMinutesLabel")}</Text>
              <View style={styles.chips}>
                {DAILY_GOAL_MINUTES_OPTIONS.map((minutes) => (
                  <Chip
                    key={minutes}
                    label={String(minutes)}
                    selected={goal.minutes === minutes}
                    onPress={() => updateGoal({ ...goal, minutes })}
                  />
                ))}
              </View>
              <Text style={styles.body}>{t("refinement2c.dailyGoalQuestionsLabel")}</Text>
              <View style={styles.chips}>
                {DAILY_GOAL_QUESTIONS_OPTIONS.map((questions) => (
                  <Chip
                    key={questions}
                    label={String(questions)}
                    selected={goal.questions === questions}
                    onPress={() => updateGoal({ ...goal, questions })}
                  />
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* R2.4 Total focus mode                                               */
/* ------------------------------------------------------------------ */

export function FocusEntryCard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const setFocusMode = useUiStore((state) => state.setFocusMode);
  const styles = StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
  });
  return (
    <Card>
      <SectionHeader title={t("refinement2c.focusTitle")} icon="eye-off-outline" />
      <Text style={styles.body}>{t("refinement2c.focusBody")}</Text>
      <AppButton
        label={t("refinement2c.focusStart")}
        icon="eye-off-outline"
        variant="cta"
        onPress={() => setFocusMode(true)}
      />
    </Card>
  );
}

/**
 * Distraction-free overlay: island/badges hidden by the tab layout,
 * Pomodoro-linked through the shared timer service (focus phases
 * record study sessions exactly like the planning timer). Exit is
 * deliberate (press-and-hold) with an always-visible emergency exit
 * that leaves immediately — the user is never trapped, and exiting
 * restores the exact previous UI (screens stay mounted underneath).
 *
 * Pilot E3 motion (focus-motion-logic): contained entry fade in
 * the theme sheet duration (paint over the mount — the timer
 * start below is never delayed), hold-to-exit fill over exactly
 * the 1200ms threshold (kept under reduced motion/low-end: it is
 * information), and a phase fade-through on foreground turns.
 * Exit itself is never animated: emergency, Android back and a
 * completed hold cut immediately in every tier.
 */
export function FocusOverlay() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  const setFocusMode = useUiStore((state) => state.setFocusMode);
  const motion = resolveFocusMotion(
    {
      id: theme.id,
      sheetEnterMs: theme.motion.sheet.enterMs,
      sheetLowEndMs: theme.motion.sheet.lowEndMs,
      sheetReducedMs: theme.motion.sheet.reducedMs,
    },
    { reducedMotion, lowEnd },
  );
  const entryProgress = useRef(new Animated.Value(0)).current;
  const holdProgressValue = useRef(new Animated.Value(0)).current;
  const phaseProgress = useRef(new Animated.Value(1)).current;
  const holdAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(
    () => () => {
      holdAnimationRef.current?.stop();
    },
    [],
  );
  const [snapshot, setSnapshot] = useState<{
    phase: string;
    status: string;
    remainingMs: number | null;
    phaseMs: number;
  } | null>(null);
  const holdStartedRef = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);

  const refresh = async () => {
    const timer = await loadTimerStateOnly().catch(() => null);
    if (!timer) return;
    setSnapshot({
      phase: timer.phase,
      status: timer.status,
      remainingMs: timerRemainingMs(timer, Date.now()),
      phaseMs: phaseDurationMs(timer),
    });
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      // One tap in: configure Pomodoro (if idle) and start it.
      await configureIdleTimer({ mode: "pomodoro", subjectId: null, topicId: null }).catch(
        () => undefined,
      );
      await startOrResumeTimer().catch(() => undefined);
      if (alive) await refresh();
    })();
    const interval = setInterval(() => {
      if (alive) void refresh();
    }, 1000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
    // Mount-only start; refresh is stable enough for the overlay.
  }, []);

  // E3 entry: fade (+ 8dp settle where the voice allows) over the
  // mount above. The overlay already blocks touch and the timer
  // already started; this is paint only, resolved once at mount
  // so a mid-focus theme/tier change cannot replay it.
  const entryMotionRef = useRef(motion);
  const entryCurveRef = useRef(theme.motion.curve[motion.entryCurve]);
  useEffect(() => {
    const entry = entryMotionRef.current;
    const curve = entryCurveRef.current;
    const animation = Animated.timing(entryProgress, {
      toValue: 1,
      duration: entry.entryMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Mount-only entry; theme curve is read once with the motion.
  }, [entryProgress]);

  // E3 phase turn: fade-through + one polite announcement on a
  // real turn (never per tick, never stealing focus). A turn
  // first seen after a background gap is born settled visually.
  const previousSnapshotRef = useRef<{ phase: string; at: number } | null>(null);
  const phaseMs = motion.phaseMs;
  const phaseCurveName = motion.phaseCurve;
  useEffect(() => {
    if (!snapshot) return;
    const now = Date.now();
    const previous = previousSnapshotRef.current;
    const nextPhase =
      snapshot.phase === "break" ? "break" : snapshot.phase === "longBreak" ? "longBreak" : "focus";
    const decision = phaseTransition({
      previousPhase:
        previous === null
          ? null
          : previous.phase === "break"
            ? "break"
            : previous.phase === "longBreak"
              ? "longBreak"
              : "focus",
      nextPhase,
      msSincePreviousSnapshot: previous === null ? null : now - previous.at,
    });
    previousSnapshotRef.current = { phase: snapshot.phase, at: now };
    if (decision.announce) {
      AccessibilityInfo.announceForAccessibility(
        t(
          nextPhase === "break"
            ? "refinement2c.focusPhaseBreak"
            : nextPhase === "longBreak"
              ? "refinement2c.focusPhaseLongBreak"
              : "refinement2c.focusPhaseFocus",
        ),
      );
    }
    if (decision.visual !== "crossfade") {
      // Settled renders fully opaque; also un-sticks a crossfade
      // interrupted by a pause/resume refresh inside its window.
      phaseProgress.setValue(1);
      return;
    }
    const curve = theme.motion.curve[phaseCurveName];
    phaseProgress.setValue(0);
    const animation = Animated.timing(phaseProgress, {
      toValue: 1,
      duration: phaseMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [snapshot, phaseProgress, phaseMs, phaseCurveName, t, theme]);

  const exit = async (finish: boolean) => {
    if (finish) await finishCurrentTimer().catch(() => undefined);
    else await pauseCurrentTimer().catch(() => undefined);
    setFocusMode(false);
  };

  // Android back exits focus (same as the emergency exit) instead
  // of unwinding the screen underneath the overlay. The overlay
  // lives in the tabs layout, outside any screen, so it registers
  // non-focus-aware and gates itself to tab routes: if a stack
  // screen is somehow above the tabs, back belongs to that screen.
  const pathname = usePathname();
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      void exit(true);
      return true;
    },
    {
      focusAware: false,
      enabled: ["/", "/study", "/practice", "/progress"].includes(pathname),
    },
  );

  const focus = snapshot
    ? focusSnapshot({
        phase: snapshot.phase,
        remainingMs: snapshot.remainingMs,
        phaseDurationMs: snapshot.phaseMs,
      })
    : null;
  const phaseLabel = t(
    focus?.phase === "break"
      ? "refinement2c.focusPhaseBreak"
      : focus?.phase === "longBreak"
        ? "refinement2c.focusPhaseLongBreak"
        : "refinement2c.focusPhaseFocus",
  );
  const styles = StyleSheet.create({
    root: {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: theme.colors.background,
      zIndex: 50,
      elevation: 50,
    },
    // Scrollable centering: in landscape / at font 1.3 the clock +
    // three 56dp actions exceed the height and a centered
    // non-scroll root clips the emergency exit off-screen.
    content: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: theme.spacing.xl,
      paddingTop: theme.spacing.xl + insets.top,
      paddingBottom: theme.spacing.xl + insets.bottom,
      gap: theme.spacing.lg,
    },
    phase: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
      textAlign: "center",
    },
    clock: {
      color: theme.colors.onSurface,
      fontSize: typography.heading * 2.2,
      lineHeight: typography.heading * 2.2 * 1.1,
      fontWeight: "800",
      textAlign: "center",
      alignSelf: "stretch",
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      textAlign: "center",
    },
    actions: { gap: theme.spacing.md, alignSelf: "stretch" },
    holdButton: {
      minHeight: 56,
      borderRadius: theme.shape.full,
      borderWidth: 1,
      borderColor: theme.colors.divider,
      backgroundColor: theme.colors.surfaceElevated,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.sm,
      // E3: the hold fill clips to the pill radius in every theme.
      overflow: "hidden",
    },
    // E3 hold fill: scaleX from the left edge (native driver),
    // exactly the 1200ms threshold; monochrome container tone in
    // Minimalist, no glass/glow in Liquid Glass.
    holdFill: {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: theme.colors.primaryContainer,
      transformOrigin: "0% 50%",
    },
    holdLabel: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "800",
      textAlign: "center",
      flexShrink: 1,
    },
  });

  return (
    <Animated.View style={[styles.root, { opacity: entryProgress }]} accessibilityViewIsModal>
      <Animated.View
        style={{
          flex: 1,
          transform: [
            {
              translateY: entryProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [motion.entrySlideDp, 0],
              }),
            },
          ],
        }}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <Icon name="eye-off-outline" size={44} color={theme.colors.primary} />
          {/* E3 phase fade-through: only the new phase exists in
              the tree; opacity dips to the house floor and settles. */}
          <Animated.View
            style={{
              alignSelf: "stretch",
              alignItems: "center",
              gap: theme.spacing.lg,
              opacity: phaseProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.35, 1],
              }),
            }}
          >
            <Text style={styles.phase} accessibilityRole="header">
              {[t("refinement2c.focusTitle"), phaseLabel].join(" \u00b7 ")}
            </Text>
            <Text
              style={styles.clock}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={1.2}
              accessibilityLabel={
                focus?.remainingSeconds !== null && focus?.remainingSeconds !== undefined
                  ? t("refinement2c.focusRemaining", {
                      time: formatClock(focus.remainingSeconds * 1000),
                    })
                  : phaseLabel
              }
            >
              {focus?.remainingSeconds !== null && focus?.remainingSeconds !== undefined
                ? formatClock(focus.remainingSeconds * 1000)
                : "--:--"}
            </Text>
            {/* Sessão viva focus Now Bar: timer + phase progress +
                pause below, same pill language as the island. E3:
                bar color voices the phase (focus primary, break
                success — monochrome in Minimalist) and crosses
                with the label/clock fade-through above. */}
            {snapshot && snapshot.remainingMs !== null && snapshot.phaseMs > 0 ? (
              <View style={{ alignSelf: "stretch" }}>
                <ProgressBar
                  value={Math.max(0, Math.min(1, 1 - snapshot.remainingMs / snapshot.phaseMs))}
                  accessibilityLabel={phaseLabel}
                  color={
                    focus?.phase === "break" || focus?.phase === "longBreak"
                      ? theme.colors.success
                      : theme.colors.primary
                  }
                />
              </View>
            ) : null}
          </Animated.View>
          <Text style={styles.body}>{t("refinement2c.focusInAppOnly")}</Text>
          <View style={styles.actions}>
            {snapshot?.status === "running" ? (
              <AppButton
                label={t("refinement2c.focusPause")}
                icon="pause"
                variant="tonal"
                onPress={() =>
                  void pauseCurrentTimer()
                    .then(refresh)
                    .catch(() => undefined)
                }
              />
            ) : (
              <AppButton
                label={t("refinement2c.focusResume")}
                icon="play"
                variant="tonal"
                onPress={() =>
                  void startOrResumeTimer()
                    .then(refresh)
                    .catch(() => undefined)
                }
              />
            )}
            <Pressable
              style={styles.holdButton}
              accessibilityRole="button"
              accessibilityLabel={t("refinement2c.focusExitHold")}
              accessibilityHint={t("refinement2c.focusExitHint")}
              onPressIn={() => {
                holdStartedRef.current = Date.now();
                setHolding(true);
                // E3: fill left -> right over exactly the 1200ms
                // threshold, linear, every tier (information).
                holdAnimationRef.current?.stop();
                holdProgressValue.setValue(0);
                const animation = Animated.timing(holdProgressValue, {
                  toValue: 1,
                  duration: motion.holdFillMs,
                  easing: Easing.linear,
                  useNativeDriver: true,
                });
                holdAnimationRef.current = animation;
                animation.start();
              }}
              onPressOut={() => {
                const held = holdStartedRef.current ? Date.now() - holdStartedRef.current : 0;
                holdStartedRef.current = null;
                setHolding(false);
                holdAnimationRef.current?.stop();
                holdAnimationRef.current = null;
                if (isDeliberateExit(held)) {
                  // Completed hold: one light haptic, exit cuts now.
                  haptics("light");
                  void exit(true);
                } else {
                  // Released early: fill returns, nothing happens.
                  const animation = Animated.timing(holdProgressValue, {
                    toValue: 0,
                    duration: motion.holdReleaseMs,
                    easing: Easing.linear,
                    useNativeDriver: true,
                  });
                  holdAnimationRef.current = animation;
                  animation.start();
                }
              }}
            >
              <Animated.View
                pointerEvents="none"
                style={[styles.holdFill, { transform: [{ scaleX: holdProgressValue }] }]}
              />
              <Text style={styles.holdLabel}>
                {holding ? t("refinement2c.focusExitHolding") : t("refinement2c.focusExitHold")}
              </Text>
            </Pressable>
            <AppButton
              label={t("refinement2c.focusEmergencyExit")}
              icon="exit-run"
              variant="danger"
              accessibilityHint={t("refinement2c.focusEmergencyHint")}
              onPress={() => void exit(true)}
            />
          </View>
        </ScrollView>
      </Animated.View>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* R2.9 Guided first opening                                           */
/* ------------------------------------------------------------------ */

export function OnboardingCard({
  surface,
  preparing,
  busyTrackId,
  onChooseGoal,
  onSkip,
  onStudyNow,
}: {
  surface: "goal" | "preparing" | "ready";
  preparing: { done: number; total: number } | null;
  busyTrackId: string | null;
  onChooseGoal: (trackId: string) => void;
  onSkip: () => void;
  onStudyNow: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const step = surface === "goal" ? 1 : surface === "preparing" ? 2 : 3;
  const styles = StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  });
  return (
    <Card>
      <SectionHeader
        title={t("refinement2c.onboardingTitle")}
        icon="compass-outline"
        subtitle={t("refinement2c.onboardingStep", { step })}
      />
      {surface === "goal" ? (
        <>
          <Text style={styles.body}>{t("refinement2c.onboardingGoalBody")}</Text>
          <GoalPicker busyTrackId={busyTrackId} currentTrackId={null} onChooseGoal={onChooseGoal} />
        </>
      ) : null}
      {surface === "preparing" ? (
        <>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t("refinement2c.onboardingPreparing")}
          </Text>
          {preparing ? (
            <Text style={styles.body}>{t("refinement2c.onboardingPreparingBody", preparing)}</Text>
          ) : null}
          <AppButton
            label={t("refinement2c.onboardingStudyNow")}
            icon="play"
            variant="cta"
            onPress={onStudyNow}
          />
        </>
      ) : null}
      {surface === "ready" ? (
        <>
          <Text style={styles.body}>{t("refinement2c.onboardingReady")}</Text>
          <Text style={styles.body}>{t("refinement2c.onboardingReadyBody")}</Text>
          <AppButton
            label={t("refinement2c.onboardingStudyNow")}
            icon="play"
            variant="cta"
            onPress={onStudyNow}
          />
        </>
      ) : null}
      <View style={styles.actions}>
        <Chip
          label={t(surface === "goal" ? "firstWin.skipExplore" : "refinement2c.onboardingSkip")}
          icon="compass-outline"
          onPress={onSkip}
        />
      </View>
    </Card>
  );
}
