/**
 * Timer C+ (Gabriel approved the improved C sketch, 2026-12-29),
 * replacing the 0.1 inline section in planning-screen (two rival
 * starts, duplicated title, always-open typed config form, silent
 * locked controls, subject chip wall, redundant state, discard
 * without confirm, silent no-record finish, idle dead end,
 * unexplained meta-prepared focus, feedback far from the action).
 *
 *  1. Fused hero, one vivid card: day ring (today vs the daily
 *     minute goal when one exists; honest week/sessions without
 *     one, never an invented fraction) left, big clock right,
 *     "restam de X · depois pausa de Y", focus bar below. Cycle
 *     lives in the hero chip only. Pause cools to teal, paused
 *     desaturates, goal closed turns green ✓ without guilt,
 *     free counts up with no focus ring/presets.
 *  2. "Seu dia" in 3 lines: Hoje até aqui (session summary with
 *     times) → Agora highlighted ("este foco fecha a meta" when
 *     true) → Depois (next phase); "ver sessões ›" opens the
 *     full Sessions section. Reading only, no session editing.
 *  3. One start: idle presets 15/25/50/Livre only select; the
 *     fixed bar above the island starts/pauses/resumes/finishes
 *     (Encerrar as its quiet secondary). Subject is a hero chip
 *     opening a drawer picker with the topic visible; running,
 *     the chip says "travado" — never a silently ignored tap.
 *  4. Adjust times in a GlassSheet drawer: rhythm presets
 *     Curto/Clássico/Profundo/Livre + steppers (no typing),
 *     subject/topic row, explicit "running: applies to the next
 *     focus" warning, phase-end notice state.
 *  5. Total focus is a tonal tile inside the screen ("mesma
 *     matéria, sem menu"); entering it preserves the prepared
 *     subject/topic/duration (the overlay no longer reconfigures
 *     the idle timer to null/null). A meta-prepared focus says
 *     so in the hero instead of diverging in silence.
 *  6. Restart confirms; finishing in a break or under 60 s warns
 *     before recording nothing. Feedback renders beside the
 *     tiles, near the bar — not at the top of the screen.
 *
 * Engine/session/notification semantics unchanged. Ring and bar
 * are static views updated by the existing 1 s tick (no
 * continuous animation: weak devices and reduced motion read the
 * number, TalkBack reads time + phase). Narrow screens shrink
 * the ring first, never the clock. Island/Responder untouched,
 * no floating gear; fixed bar focus-owned, pathname /progress.
 */
import { useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";

import {
  localDateKey,
  timerElapsedMs,
  timerRemainingMs,
  type Goal,
  type GoalProgress,
  type PomodoroConfig,
  type StudySession,
  type Subject,
  type TimerState,
  type Topic,
} from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { formatClock, isoToLocalInputs } from "../../services/planning-logic";
import type { ReminderPermission } from "../../services/notifications-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { Icon, type IconName } from "../icon";
import { TABULAR_NUMBERS } from "../ui-rhythm";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  CONFIG_PRESETS,
  IDLE_PRESET_MINUTES,
  dailyMinuteGoal,
  finishWarning,
  focusClosesDailyGoal,
  matchingPreset,
  nextPhaseInfo,
  phaseProgress,
  preparedFocusMinutes,
  restartNeedsConfirm,
  selectedIdlePreset,
  stepConfig,
  todaySessions,
  type ConfigField,
  type TimerPresetId,
} from "./timer-logic";

export interface TimerSectionProps {
  timer: TimerState;
  savedConfig: PomodoroConfig;
  subjects: Subject[];
  topics: Topic[];
  sessions: StudySession[];
  goals: Goal[];
  goalProgress: Record<string, GoalProgress>;
  todayMinutes: number;
  weekMinutes: number;
  timeZone: string;
  nowMs: number;
  permission: ReminderPermission;
  busy: boolean;
  /** Feedback near the action (message/error from the screen). */
  feedback: { message: string | null; error: string | null };
  /** Idle preset selection only; null = Livre. Never starts. */
  onSelectPreset: (minutes: number | null) => void;
  onConfigureSubject: (subjectId: string | null, topicId: string | null) => void;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onReset: () => void;
  onSaveConfig: (config: PomodoroConfig, mode: TimerState["mode"]) => void;
  onFocusTotal: () => void;
  onOpenSessions: () => void;
  onOpenGoals: () => void;
  onRequestPermission: () => void;
}

const BAR_TEST_ID = "timer-bar-primary";
const BAR_SECONDARY_TEST_ID = "timer-bar-secondary";
const SUBJECT_CHIP_TEST_ID = "timer-subject-chip";
const FOCUS_TOTAL_TEST_ID = "timer-focus-total";
const ADJUST_TEST_ID = "timer-adjust";
const SAVE_TIMES_TEST_ID = "timer-save-times";
const FREE_PRESET = "free" as const;
const presetTestId = (value: number | "free") => `timer-preset-${value}`;
const drawerPresetTestId = (id: TimerPresetId) => `timer-drawer-preset-${id}`;
const stepperTestId = (field: ConfigField, direction: "minus" | "plus") =>
  `timer-stepper-${field}-${direction}`;
const subjectRowTestId = (id: string | null) => `timer-subject-${id ?? "none"}`;
const topicRowTestId = (id: string | null) => `timer-topic-${id ?? "none"}`;

export function TimerSection(props: TimerSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const { width } = useWindowDimensions();
  const { timer } = props;
  const [sheet, setSheet] = useState<"adjust" | "subject" | null>(null);

  const idle = timer.status === "idle";
  const paused = timer.status === "paused";
  const running = timer.status === "running";
  const free = timer.mode === "free";
  const inBreak = !free && timer.phase !== "focus";
  const locked = !idle;

  const daily = useMemo(
    () => dailyMinuteGoal(props.goals, props.goalProgress),
    [props.goals, props.goalProgress],
  );
  const prepared = preparedFocusMinutes(timer, props.savedConfig);
  const next = nextPhaseInfo(timer);
  const progress = phaseProgress(timer, props.nowMs);
  const clockMs = free
    ? timerElapsedMs(timer, props.nowMs)
    : (timerRemainingMs(timer, props.nowMs) ?? 0);
  const remainingMinutes = clockMs / 60_000;

  const subjectName = (id: string | null) =>
    props.subjects.find((subject) => subject.id === id)?.name ?? t("planning.noSubject");
  const topicName = (id: string | null) =>
    props.topics.find((topic) => topic.id === id)?.name ?? null;
  const subjectLabel = subjectName(timer.subjectId);
  const topicLabel = topicName(timer.topicId);
  const subjectWithTopic = topicLabel ? `${subjectLabel} · ${topicLabel}` : subjectLabel;

  const phaseWord = free
    ? t("planning.modeFree")
    : timer.phase === "focus"
      ? t("planning.phaseFocus")
      : timer.phase === "break"
        ? t("planning.phaseBreak")
        : t("planning.phaseLongBreak");

  const todayKey = localDateKey(new Date(props.nowMs), props.timeZone);
  const todays = useMemo(
    () =>
      todaySessions(props.sessions, todayKey, (session) =>
        localDateKey(new Date(session.startedAt), props.timeZone),
      ),
    [props.sessions, todayKey, props.timeZone],
  );

  const noticesState =
    props.permission === "granted"
      ? t("timerUi.noticesOn")
      : props.permission === "unavailable"
        ? t("timerUi.noticesUnavailable")
        : t("timerUi.noticesOff");

  /* Actions with safety nets --------------------------------------- */

  const confirmFinish = () => {
    const warning = finishWarning(timer, props.nowMs);
    if (!warning) {
      props.onFinish();
      return;
    }
    Alert.alert(
      warning === "break" ? t("timerUi.finishBreakTitle") : t("timerUi.finishShortTitle"),
      warning === "break" ? t("timerUi.finishBreakBody") : t("timerUi.finishShortBody"),
      [
        { text: t("ui.cancel"), style: "cancel" },
        { text: t("timerUi.finishConfirm"), onPress: props.onFinish },
      ],
    );
  };
  const confirmRestart = () => {
    if (!restartNeedsConfirm(timer)) return;
    Alert.alert(t("timerUi.restartTitle"), t("timerUi.restartBody"), [
      { text: t("ui.cancel"), style: "cancel" },
      { text: t("timerUi.restartConfirm"), style: "destructive", onPress: props.onReset },
    ]);
  };

  /* Fixed bar above the island ------------------------------------- */
  // Callbacks read the latest actions through a ref so the chrome
  // object only changes when its labels do (not every 1 s tick).
  const actionsRef = useRef({
    start: props.onStart,
    pause: props.onPause,
    resume: props.onResume,
    finish: confirmFinish,
  });
  actionsRef.current = {
    start: props.onStart,
    pause: props.onPause,
    resume: props.onResume,
    finish: confirmFinish,
  };

  const barKind = idle ? "idle" : paused ? "paused" : inBreak ? "break" : free ? "free" : "running";
  const chrome = useMemo<QuestionChrome>(() => {
    const summary =
      barKind === "idle"
        ? props.todayMinutes === 0 && todays.length === 0
          ? {
              summaryTitle: t("timerUi.barIdleEmptyTitle"),
              summarySubtitle: t("timerUi.barIdleEmptyBody"),
            }
          : {
              summaryTitle: t("timerUi.barIdleTitle", { minutes: props.todayMinutes }),
              summarySubtitle: free
                ? t("timerUi.barIdleFreeBody", { subject: subjectLabel })
                : t("timerUi.barIdleBody", {
                    subject: subjectLabel,
                    minutes: timer.config.focusMinutes,
                  }),
            }
        : barKind === "paused"
          ? {
              summaryTitle: t("timerUi.barPausedTitle"),
              summarySubtitle: t("timerUi.barPausedBody"),
            }
          : barKind === "break"
            ? {
                summaryTitle: t("timerUi.barBreakTitle"),
                summarySubtitle: t("timerUi.barBreakBody"),
              }
            : free
              ? {
                  summaryTitle: t("timerUi.barRunningTitle"),
                  summarySubtitle: t("timerUi.barFreeBody", { subject: subjectLabel }),
                }
              : {
                  summaryTitle: t("timerUi.barRunningTitle"),
                  summarySubtitle: t("timerUi.barRunningBody"),
                };
    const primary =
      barKind === "idle"
        ? {
            label: t("timerUi.barStart"),
            actionIcon: "play",
            onPress: () => actionsRef.current.start(),
          }
        : barKind === "paused"
          ? {
              label: t("timerUi.barResume"),
              actionIcon: "play",
              onPress: () => actionsRef.current.resume(),
            }
          : barKind === "free"
            ? {
                label: t("timerUi.barFinishRecord"),
                actionIcon: "check",
                onPress: () => actionsRef.current.finish(),
              }
            : {
                label: t("timerUi.barPause"),
                actionIcon: "pause",
                onPress: () => actionsRef.current.pause(),
              };
    return {
      pathname: "/progress",
      hideHeader: false,
      footer: {
        label: primary.label,
        actionLabel: primary.label,
        actionIcon: primary.actionIcon,
        ...summary,
        busy: props.busy,
        disabled: props.busy,
        testID: BAR_TEST_ID,
        onPress: primary.onPress,
        ...(barKind === "idle"
          ? {}
          : {
              secondary: {
                label: t("timerUi.barFinish"),
                actionLabel: t("timerUi.barFinish"),
                testID: BAR_SECONDARY_TEST_ID,
                disabled: props.busy,
                onPress: () => actionsRef.current.finish(),
              },
            }),
      },
    };
  }, [
    barKind,
    free,
    props.busy,
    props.todayMinutes,
    todays.length,
    subjectLabel,
    timer.config.focusMinutes,
    t,
  ]);
  useOwnedQuestionChrome(chrome);

  /* Hero ------------------------------------------------------------ */

  const subtitle = paused
    ? t("timerUi.subtitlePaused")
    : inBreak && running
      ? t("timerUi.subtitleBreak")
      : daily
        ? daily.met
          ? t("timerUi.subtitleClosed")
          : daily.remaining === 1
            ? t("timerUi.subtitleRemainingOne")
            : t("timerUi.subtitleRemaining", { count: daily.remaining })
        : idle && props.todayMinutes === 0
          ? t("timerUi.subtitleIdleEmpty")
          : t("timerUi.subtitleNoGoal", { today: props.todayMinutes, week: props.weekMinutes });

  const heroArea: AreaTokens = inBreak
    ? theme.areas.settings
    : daily?.met
      ? theme.areas.study
      : theme.areas.planning;
  // Narrow screens: the ring shrinks first, never the clock.
  const ringSize = width < 360 ? 76 : width < 400 ? 88 : 104;

  const chipLabel = free
    ? t("timerUi.chipFree")
    : idle
      ? t("timerUi.chipReadyCycle", {
          cycle: timer.cycle,
          cycles: timer.config.cyclesBeforeLongBreak,
        })
      : timer.phase === "focus"
        ? t("timerUi.chipFocusCycle", {
            cycle: timer.cycle,
            cycles: timer.config.cyclesBeforeLongBreak,
          })
        : timer.phase === "break"
          ? t("timerUi.chipBreakCycle", {
              cycle: timer.cycle,
              cycles: timer.config.cyclesBeforeLongBreak,
            })
          : t("timerUi.chipLongBreakCycle", {
              cycle: timer.cycle,
              cycles: timer.config.cyclesBeforeLongBreak,
            });

  const clockSubLines: string[] = idle
    ? free
      ? [t("timerUi.idleBodyFree")]
      : [
          t("timerUi.idleBody", {
            minutes: timer.config.focusMinutes,
            breakMinutes: next.minutes,
          }),
        ]
    : free
      ? [paused ? t("timerUi.clockFreePaused") : t("timerUi.clockFreeRunning")]
      : [
          timer.phase === "focus"
            ? t("timerUi.clockRemainingFocus", { minutes: timer.config.focusMinutes })
            : timer.phase === "break"
              ? t("timerUi.clockRemainingBreak", { minutes: timer.config.breakMinutes })
              : t("timerUi.clockRemainingLongBreak", { minutes: timer.config.longBreakMinutes }),
          next.phase === "focus"
            ? t("timerUi.clockThenFocus", { minutes: next.minutes })
            : next.phase === "break"
              ? t("timerUi.clockThenBreak", { minutes: next.minutes })
              : t("timerUi.clockThenLongBreak", { minutes: next.minutes }),
        ];
  if (prepared !== null && timer.phase === "focus") {
    clockSubLines.push(t("timerUi.preparedFocus", { minutes: prepared }));
  }
  if (daily?.met) clockSubLines.push(t("timerUi.goalClosedHero"));

  const freePresetSelected = selectedIdlePreset(timer) === FREE_PRESET;
  const heroPill = (label: string, icon: IconName) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 36,
        paddingHorizontal: 12,
        borderRadius: theme.shape.full,
        backgroundColor: heroArea.glassSurface,
        borderWidth: theme.effects.glassBorderWidth,
        borderColor: heroArea.glassBorder,
      }}
    >
      <Icon name={icon} size={16} color={heroArea.onContainer} />
      <Text
        numberOfLines={1}
        style={{ color: heroArea.onContainer, fontWeight: "800", fontSize: typography.caption + 1 }}
      >
        {label}
      </Text>
    </View>
  );

  const hero = (
    <GradientSurface
      area={heroArea}
      decorativeIcon="timer-outline"
      radius={theme.shape.hero}
      // Paused desaturates: the demoted neutral+tint surface.
      emphasis={paused ? "supporting" : "hero"}
    >
      <View style={{ padding: 20, gap: theme.spacing.md }}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: theme.spacing.sm,
          }}
        >
          {heroPill(
            paused ? `${chipLabel} · ${t("timerUi.chipPausedSuffix")}` : chipLabel,
            paused ? "pause" : inBreak ? "coffee-outline" : "target",
          )}
          <View style={{ flex: 1 }} />
          <Pressable
            testID={SUBJECT_CHIP_TEST_ID}
            disabled={locked}
            onPress={() => setSheet("subject")}
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            accessibilityLabel={
              locked
                ? t("timerUi.subjectLocked", { subject: subjectWithTopic })
                : [t("timerUi.subjectPick"), subjectWithTopic].join(": ")
            }
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              minHeight: 48,
              paddingHorizontal: 14,
              borderRadius: theme.shape.full,
              backgroundColor: theme.colors.surfaceContainerHighest,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            {locked ? <Icon name="lock-outline" size={16} color={theme.colors.onSurface} /> : null}
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.onSurface,
                fontWeight: "800",
                fontSize: typography.caption + 1,
              }}
            >
              {locked
                ? t("timerUi.subjectLocked", { subject: subjectWithTopic })
                : `${subjectWithTopic} ›`}
            </Text>
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
          <DayRing
            size={ringSize}
            fraction={daily ? daily.ratio : null}
            value={daily ? daily.value : props.todayMinutes}
            caption={
              daily ? t("timerUi.ringOfGoal", { target: daily.target }) : t("timerUi.ringToday")
            }
            label={
              daily
                ? t("timerUi.ringLabelGoal", { value: daily.value, target: daily.target })
                : t("timerUi.ringLabelNoGoal", {
                    today: props.todayMinutes,
                    week: props.weekMinutes,
                  })
            }
            area={heroArea}
            met={daily?.met ?? false}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={1.2}
              accessibilityLabel={
                idle
                  ? undefined
                  : paused
                    ? t("timerUi.clockLabelPaused", {
                        phase: phaseWord,
                        time: formatClock(clockMs),
                      })
                    : t("timerUi.clockLabel", { phase: phaseWord, time: formatClock(clockMs) })
              }
              style={{
                color: heroArea.onContainer,
                fontSize: idle ? typography.heading + 6 : typography.display * 1.25,
                lineHeight: (idle ? typography.heading + 6 : typography.display * 1.25) * 1.1,
                fontWeight: "800",
                ...TABULAR_NUMBERS,
              }}
            >
              {idle
                ? free
                  ? t("timerUi.idleStartFree")
                  : t("timerUi.idleStartWith", { minutes: timer.config.focusMinutes })
                : formatClock(clockMs)}
            </Text>
            {clockSubLines.map((line) => (
              <Text
                key={line}
                style={{
                  color: heroArea.onContainerMuted,
                  fontSize: typography.label,
                  lineHeight: typography.label * typography.lineHeightMultiplier,
                  fontWeight: "600",
                }}
              >
                {line}
              </Text>
            ))}
          </View>
        </View>

        {idle ? (
          <View style={{ gap: theme.spacing.xs }}>
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              {IDLE_PRESET_MINUTES.map((minutes) => (
                <PresetChip
                  key={minutes}
                  testID={presetTestId(minutes)}
                  label={t("timerUi.presetMinutes", { minutes })}
                  selected={selectedIdlePreset(timer) === minutes}
                  disabled={props.busy}
                  onPress={() => props.onSelectPreset(minutes)}
                />
              ))}
              <PresetChip
                testID={presetTestId(FREE_PRESET)}
                label={t("timerUi.presetFree")}
                selected={freePresetSelected}
                disabled={props.busy}
                onPress={() => props.onSelectPreset(null)}
              />
            </View>
            <Text
              style={{
                color: heroArea.onContainerMuted,
                fontSize: typography.caption,
                fontWeight: "600",
              }}
            >
              {t("timerUi.presetHint")}
            </Text>
          </View>
        ) : progress !== null ? (
          // Static bar on the 1 s tick: no continuous animation,
          // the number above is the truth (weak device / reduced
          // motion read the same value).
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={t("timerUi.clockLabel", {
              phase: phaseWord,
              time: formatClock(clockMs),
            })}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
            style={{
              height: 8,
              borderRadius: theme.shape.full,
              backgroundColor: heroArea.glassSurface,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                height: "100%",
                width: `${Math.round(progress * 100)}%`,
                borderRadius: theme.shape.full,
                backgroundColor: heroArea.onContainer,
              }}
            />
          </View>
        ) : null}
      </View>
    </GradientSurface>
  );

  /* Seu dia --------------------------------------------------------- */

  const todayEntries = todays.slice(0, 3).map((session) => {
    const time = isoToLocalInputs(session.startedAt, props.timeZone).time;
    const minutes = Math.round(session.durationSeconds / 60);
    return `${time} ${subjectName(session.subjectId)} ${minutes}`;
  });
  const todayBody =
    todays.length === 0
      ? t("timerUi.todayEmptyBody")
      : [
          ...todayEntries,
          ...(todays.length > 3
            ? [t("timerUi.todayMoreSessions", { count: todays.length - 3 })]
            : []),
        ].join(" · ");

  const closesGoal =
    !free && timer.phase === "focus" && focusClosesDailyGoal(daily, remainingMinutes);
  const endsAt =
    running && !free
      ? isoToLocalInputs(new Date(props.nowMs + clockMs).toISOString(), props.timeZone).time
      : null;

  const nowLine = idle
    ? {
        title: t("timerUi.nowReady"),
        body: free
          ? t("timerUi.nowReadyFreeBody", { subject: subjectWithTopic })
          : t("timerUi.nowReadyBody", {
              subject: subjectWithTopic,
              minutes: timer.config.focusMinutes,
            }),
        value: free ? t("timerUi.presetFree") : `${timer.config.focusMinutes} min`,
        icon: "target" as IconName,
      }
    : paused
      ? {
          title: t("timerUi.nowPaused"),
          body: t("timerUi.nowPausedBody", { phase: phaseWord }),
          value: formatClock(clockMs),
          icon: "pause" as IconName,
        }
      : inBreak
        ? {
            title: timer.phase === "longBreak" ? t("timerUi.nowLongBreak") : t("timerUi.nowBreak"),
            body: t("timerUi.nowBreakBody", { minutes: next.minutes }),
            value: formatClock(clockMs),
            icon: "coffee-outline" as IconName,
          }
        : {
            title: free
              ? t("timerUi.nowFocusFree", { subject: subjectLabel })
              : t("timerUi.nowFocus", { subject: subjectLabel, cycle: timer.cycle }),
            body: closesGoal
              ? t("timerUi.nowClosesGoal")
              : endsAt
                ? t("timerUi.nowEndsAt", { time: endsAt })
                : subjectWithTopic,
            value: formatClock(clockMs),
            icon: "target" as IconName,
          };

  const nextLine = free
    ? { title: t("timerUi.nextFree"), body: t("timerUi.nextFreeBody"), value: "—" }
    : {
        title: t("timerUi.nextLine", {
          phase:
            next.phase === "focus"
              ? t("planning.phaseFocus").toLowerCase()
              : next.phase === "break"
                ? t("planning.phaseBreak").toLowerCase()
                : t("planning.phaseLongBreak").toLowerCase(),
          minutes: next.minutes,
        }),
        body: noticesState,
        value: `${next.minutes} min`,
      };

  const dayRow = (
    icon: IconName,
    area: AreaTokens,
    title: string,
    body: string,
    value: string,
    highlighted: boolean,
  ) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        minHeight: 60,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.shape.card,
        borderCurve: theme.effects.cornerCurve,
        backgroundColor: theme.colors.surfaceContainerLow,
        borderWidth: highlighted ? 1.5 : theme.effects.cardBorderWidth,
        borderColor: highlighted ? theme.areas.planning.accent : theme.colors.outlineVariant,
      }}
    >
      <GlassIconTile area={area} icon={icon} size={38} iconSize={19} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.onSurface,
            fontWeight: "800",
            fontSize: typography.label + 2,
          }}
        >
          {title}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            fontWeight: "600",
          }}
        >
          {body}
        </Text>
      </View>
      <Text
        style={{
          color: theme.colors.onSurface,
          fontWeight: "800",
          fontSize: typography.label + 1,
          ...TABULAR_NUMBERS,
        }}
      >
        {value}
      </Text>
    </View>
  );

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
  };

  /* Tiles ------------------------------------------------------------ */

  const tile = (
    testID: string,
    area: AreaTokens,
    icon: IconName,
    title: string,
    body: string,
    onPress: () => void,
  ) => (
    <View style={{ flex: 1, minWidth: 0 }}>
      <GradientSurface area={area} decorativeIcon={icon} emphasis="supporting" style={{ flex: 1 }}>
        <Pressable
          testID={testID}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={[title, body].join(". ")}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 116,
            padding: 16,
            justifyContent: "space-between",
            gap: 10,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <GlassIconTile area={area} icon={icon} />
          <View style={{ gap: 2, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{ color: area.onContainer, fontSize: typography.label + 3, fontWeight: "800" }}
            >
              {title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainerMuted,
                fontSize: typography.caption + 1,
                fontWeight: "600",
              }}
            >
              {body}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </View>
  );

  const adjustOpen = sheet === "adjust";
  const subjectOpen = sheet === "subject";
  const adjustKey = [
    props.savedConfig.focusMinutes,
    props.savedConfig.breakMinutes,
    props.savedConfig.longBreakMinutes,
    props.savedConfig.cyclesBeforeLongBreak,
    timer.mode,
  ].join("-");

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text
        style={{
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.caption + 1,
          fontWeight: "600",
        }}
      >
        {subtitle}
      </Text>
      {hero}

      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: theme.spacing.sm,
          }}
        >
          <Text style={sectionLabel}>{t("timerUi.yourDay")}</Text>
          <Pressable
            onPress={props.onOpenSessions}
            accessibilityRole="button"
            accessibilityLabel={t("timerUi.seeSessions")}
            style={{
              minHeight: 48,
              justifyContent: "center",
              paddingHorizontal: theme.spacing.sm,
            }}
          >
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                fontWeight: "700",
              }}
            >
              {t("timerUi.seeSessions")}
            </Text>
          </Pressable>
        </View>
        {dayRow(
          "history",
          theme.areas.planning,
          t("timerUi.todaySoFar", { minutes: props.todayMinutes }),
          todayBody,
          t("timerUi.todaySessionsCount", { count: todays.length }),
          false,
        )}
        {dayRow(
          nowLine.icon,
          theme.areas.practice,
          nowLine.title,
          nowLine.body,
          nowLine.value,
          true,
        )}
        {dayRow(
          "coffee-outline",
          theme.areas.settings,
          nextLine.title,
          nextLine.body,
          nextLine.value,
          false,
        )}
      </View>

      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {tile(
          FOCUS_TOTAL_TEST_ID,
          theme.areas.ai,
          "eye-off-outline",
          t("timerUi.focusTotal"),
          t("timerUi.focusTotalBody"),
          props.onFocusTotal,
        )}
        {tile(
          ADJUST_TEST_ID,
          theme.areas.planning,
          "tune-variant",
          t("timerUi.adjustTimes"),
          locked
            ? t("timerUi.adjustBodyRunning")
            : t("timerUi.adjustBody", {
                focus: props.savedConfig.focusMinutes,
                breakMinutes: props.savedConfig.breakMinutes,
                longBreak: props.savedConfig.longBreakMinutes,
                cycles: props.savedConfig.cyclesBeforeLongBreak,
              }),
          () => setSheet("adjust"),
        )}
      </View>

      {idle && !daily ? (
        <Pressable
          onPress={props.onOpenGoals}
          accessibilityRole="button"
          accessibilityLabel={[
            t("timerUi.noGoalTitle"),
            t("timerUi.noGoalBody"),
            t("timerUi.noGoalDefine"),
          ].join(". ")}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
        >
          <Card>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.md,
                minHeight: 48,
              }}
            >
              <GlassIconTile area={theme.areas.study} icon="target" />
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontWeight: "800",
                    fontSize: typography.label + 2,
                  }}
                >
                  {t("timerUi.noGoalTitle")}
                </Text>
                <Text
                  style={{
                    color: theme.colors.onSurfaceMuted,
                    fontSize: typography.caption + 1,
                    fontWeight: "600",
                  }}
                >
                  {t("timerUi.noGoalBody")}
                </Text>
              </View>
              <Text
                style={{
                  color: theme.areas.planning.accent,
                  fontWeight: "800",
                  fontSize: typography.label + 1,
                }}
              >
                {t("timerUi.noGoalDefine")}
              </Text>
            </View>
          </Card>
        </Pressable>
      ) : null}

      {props.permission !== "granted" && props.permission !== "unavailable" ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            minHeight: 48,
          }}
        >
          <Icon name="bell-off-outline" size={20} color={theme.colors.onSurfaceMuted} />
          <Text
            style={{
              flex: 1,
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {t("timerUi.noticesOff")}
          </Text>
          <Pressable
            onPress={props.onRequestPermission}
            accessibilityRole="button"
            accessibilityLabel={t("timerUi.noticesEnable")}
            style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: theme.spacing.sm }}
          >
            <Text
              style={{
                color: theme.areas.planning.accent,
                fontWeight: "800",
                fontSize: typography.label + 1,
              }}
            >
              {t("timerUi.noticesEnable")}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Feedback near the action, not at the top of the screen. */}
      {props.feedback.message ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
          <Text
            accessibilityLiveRegion="polite"
            style={{
              flex: 1,
              color: theme.colors.success,
              fontWeight: "700",
              fontSize: typography.label + 1,
            }}
          >
            {props.feedback.message}
          </Text>
        </View>
      ) : null}
      {props.feedback.error ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Icon name="alert-circle-outline" size={22} color={theme.colors.error} />
          <Text
            accessibilityLiveRegion="polite"
            style={{
              flex: 1,
              color: theme.colors.error,
              fontWeight: "700",
              fontSize: typography.label + 1,
            }}
          >
            {props.feedback.error}
          </Text>
        </View>
      ) : null}

      {!idle ? (
        <AppButton
          label={t("timerUi.restart")}
          icon="restart"
          variant="ghost"
          disabled={props.busy}
          onPress={confirmRestart}
        />
      ) : null}

      <GlassSheet visible={adjustOpen} onClose={() => setSheet(null)} closeLabel={t("ui.close")}>
        {adjustOpen ? (
          <AdjustTimesSheet
            key={adjustKey}
            savedConfig={props.savedConfig}
            mode={timer.mode}
            locked={locked}
            subjectWithTopic={subjectWithTopic}
            permission={props.permission}
            busy={props.busy}
            onSave={(config, mode) => {
              setSheet(null);
              props.onSaveConfig(config, mode);
            }}
            onOpenSubject={() => setSheet("subject")}
          />
        ) : null}
      </GlassSheet>

      <GlassSheet visible={subjectOpen} onClose={() => setSheet(null)} closeLabel={t("ui.close")}>
        {subjectOpen ? (
          <SubjectSheet
            subjects={props.subjects}
            topics={props.topics}
            subjectId={timer.subjectId}
            topicId={timer.topicId}
            busy={props.busy}
            onConfigure={(subjectId, topicId, close) => {
              props.onConfigureSubject(subjectId, topicId);
              if (close) setSheet(null);
            }}
          />
        ) : null}
      </GlassSheet>
    </View>
  );
}

/* Hero pieces -------------------------------------------------------- */

/**
 * Day ring: segmented dots, static on the 1 s tick. With a daily
 * minute goal the filled share is today/target; without one the
 * ring stays an honest track (no invented fraction) and the
 * number + caption carry today/week. Decoration for TalkBack —
 * the label reads the values.
 */
function DayRing({
  size,
  fraction,
  value,
  caption,
  label,
  area,
  met,
}: {
  size: number;
  fraction: number | null;
  value: number;
  caption: string;
  label: string;
  area: AreaTokens;
  met: boolean;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const dots = size < 84 ? 16 : 20;
  const dotSize = size < 84 ? 6 : 8;
  const radius = size / 2 - dotSize / 2 - 2;
  const filled = fraction === null ? 0 : Math.round(Math.min(1, Math.max(0, fraction)) * dots);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={
        fraction === null ? undefined : { min: 0, max: 100, now: Math.round(fraction * 100) }
      }
      style={{ width: size, height: size, flexShrink: 1 }}
    >
      {Array.from({ length: dots }, (_, index) => {
        const angle = (index / dots) * Math.PI * 2 - Math.PI / 2;
        return (
          <View
            key={index}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{
              position: "absolute",
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              left: size / 2 + Math.cos(angle) * radius - dotSize / 2,
              top: size / 2 + Math.sin(angle) * radius - dotSize / 2,
              backgroundColor:
                index < filled
                  ? met
                    ? theme.colors.success
                    : area.onContainer
                  : area.glassSurface,
            }}
          />
        );
      })}
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 10,
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={{
            color: area.onContainer,
            fontSize: typography.heading + 4,
            fontWeight: "800",
            ...TABULAR_NUMBERS,
          }}
        >
          {met ? `✓ ${value}` : value}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            color: area.onContainerMuted,
            fontSize: typography.caption,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          {caption}
        </Text>
      </View>
    </View>
  );
}

function PresetChip({
  testID,
  label,
  selected,
  disabled,
  onPress,
}: {
  testID: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 52,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 8,
        borderRadius: theme.shape.full,
        backgroundColor: selected
          ? theme.colors.surfaceContainerHighest
          : theme.colors.surfaceContainerLow,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? theme.colors.onSurface : theme.colors.outlineVariant,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        style={{
          color: theme.colors.onSurface,
          fontWeight: "800",
          fontSize: typography.label + 1,
          ...TABULAR_NUMBERS,
        }}
      >
        {selected ? `✓ ${label}` : label}
      </Text>
    </Pressable>
  );
}

/* Drawers -------------------------------------------------------------- */

function AdjustTimesSheet({
  savedConfig,
  mode,
  locked,
  subjectWithTopic,
  permission,
  busy,
  onSave,
  onOpenSubject,
}: {
  savedConfig: PomodoroConfig;
  mode: TimerState["mode"];
  locked: boolean;
  subjectWithTopic: string;
  permission: ReminderPermission;
  busy: boolean;
  onSave: (config: PomodoroConfig, mode: TimerState["mode"]) => void;
  onOpenSubject: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [draft, setDraft] = useState<PomodoroConfig>(savedConfig);
  const [draftMode, setDraftMode] = useState<TimerState["mode"]>(mode);
  const activePreset = matchingPreset(draft, draftMode);

  const applyPreset = (id: TimerPresetId) => {
    if (id === "free") {
      setDraftMode("free");
      return;
    }
    setDraftMode("pomodoro");
    setDraft(CONFIG_PRESETS[id].config);
  };

  const fields: { field: ConfigField; label: string; valueLabel: string }[] = [
    {
      field: "focusMinutes",
      label: t("timerUi.fieldFocus"),
      valueLabel: t("timerUi.stepperMinutes", { count: draft.focusMinutes }),
    },
    {
      field: "breakMinutes",
      label: t("timerUi.fieldBreak"),
      valueLabel: t("timerUi.stepperMinutes", { count: draft.breakMinutes }),
    },
    {
      field: "longBreakMinutes",
      label: t("timerUi.fieldLongBreak"),
      valueLabel: t("timerUi.stepperMinutes", { count: draft.longBreakMinutes }),
    },
    {
      field: "cyclesBeforeLongBreak",
      label: t("timerUi.fieldCycles"),
      valueLabel: String(draft.cyclesBeforeLongBreak),
    },
  ];

  const presetChip = (id: TimerPresetId, label: string, disabled: boolean) => {
    const selected = activePreset === id;
    return (
      <Pressable
        key={id}
        testID={drawerPresetTestId(id)}
        onPress={() => applyPreset(id)}
        disabled={disabled}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={label}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 52,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 6,
          borderRadius: theme.shape.full,
          backgroundColor: selected
            ? theme.areas.practice.container
            : theme.colors.surfaceContainerHigh,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? theme.areas.practice.accent : theme.colors.outlineVariant,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        })}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={{
            color: selected ? theme.areas.practice.onContainer : theme.colors.onSurface,
            fontWeight: "800",
            fontSize: typography.label,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      <View style={{ gap: 2 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {t("timerUi.sheetTitle")}
        </Text>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            fontWeight: "600",
          }}
        >
          {locked ? t("timerUi.sheetRunningWarning") : t("timerUi.sheetIdleHint")}
        </Text>
      </View>

      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {presetChip(
          "short",
          t("timerUi.presetShort", { minutes: CONFIG_PRESETS.short.focusMinutes }),
          false,
        )}
        {presetChip(
          "classic",
          t("timerUi.presetClassic", { minutes: CONFIG_PRESETS.classic.focusMinutes }),
          false,
        )}
        {presetChip(
          "deep",
          t("timerUi.presetDeep", { minutes: CONFIG_PRESETS.deep.focusMinutes }),
          false,
        )}
        {/* Livre is a mode: locked while a phase is active, visibly. */}
        {presetChip(
          "free",
          locked
            ? `${t("timerUi.presetFreeSheet")} · ${t("timerUi.lockedWord")}`
            : t("timerUi.presetFreeSheet"),
          locked,
        )}
      </View>

      {draftMode === "pomodoro" ? (
        <View style={{ gap: theme.spacing.xs }}>
          {fields.map(({ field, label, valueLabel }) => (
            <View
              key={field}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: theme.spacing.md,
                minHeight: 56,
              }}
            >
              <Text
                style={{
                  flex: 1,
                  color: theme.colors.onSurface,
                  fontWeight: "800",
                  fontSize: typography.label + 2,
                }}
              >
                {label}
              </Text>
              <Pressable
                testID={stepperTestId(field, "minus")}
                onPress={() => setDraft((current) => stepConfig(current, field, -1))}
                accessibilityRole="button"
                accessibilityLabel={t("timerUi.decrease", { field: label })}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: theme.shape.full,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: theme.colors.surfaceContainerHigh,
                }}
              >
                <Icon name={"minus" as IconName} size={24} color={theme.colors.onSurface} />
              </Pressable>
              <Text
                style={{
                  minWidth: 72,
                  textAlign: "center",
                  color: theme.colors.onSurface,
                  fontWeight: "800",
                  fontSize: typography.label + 3,
                  ...TABULAR_NUMBERS,
                }}
              >
                {valueLabel}
              </Text>
              <Pressable
                testID={stepperTestId(field, "plus")}
                onPress={() => setDraft((current) => stepConfig(current, field, 1))}
                accessibilityRole="button"
                accessibilityLabel={t("timerUi.increase", { field: label })}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: theme.shape.full,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: theme.colors.surfaceContainerHigh,
                }}
              >
                <Icon name="plus" size={24} color={theme.colors.onSurface} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <Pressable
        onPress={locked ? undefined : onOpenSubject}
        disabled={locked}
        accessibilityRole="button"
        accessibilityState={{ disabled: locked }}
        accessibilityLabel={[
          t("timerUi.sheetSubject"),
          locked
            ? t("timerUi.sheetSubjectLocked", { subject: subjectWithTopic })
            : t("timerUi.sheetSubjectBody", { subject: subjectWithTopic }),
        ].join(": ")}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          minHeight: 60,
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.shape.card,
          backgroundColor: theme.colors.surfaceContainerLow,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <GlassIconTile area={theme.areas.study} icon="book-open-variant" />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontWeight: "800",
              fontSize: typography.label + 2,
            }}
          >
            {t("timerUi.sheetSubject")}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {locked
              ? t("timerUi.sheetSubjectLocked", { subject: subjectWithTopic })
              : t("timerUi.sheetSubjectBody", { subject: subjectWithTopic })}
          </Text>
        </View>
        {locked ? (
          <Icon name="lock-outline" size={20} color={theme.colors.onSurfaceMuted} />
        ) : (
          <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
        )}
      </Pressable>

      <Text
        style={{
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.caption + 1,
          fontWeight: "600",
        }}
      >
        {permission === "granted" ? t("timerUi.sheetNoticesOn") : t("timerUi.sheetNoticesOff")}
      </Text>

      <AppButton
        testID={SAVE_TIMES_TEST_ID}
        label={t("timerUi.saveTimes")}
        icon="check"
        variant="primary"
        disabled={busy}
        onPress={() => onSave(draft, draftMode)}
      />
    </ScrollView>
  );
}

function SubjectSheet({
  subjects,
  topics,
  subjectId,
  topicId,
  busy,
  onConfigure,
}: {
  subjects: Subject[];
  topics: Topic[];
  subjectId: string | null;
  topicId: string | null;
  busy: boolean;
  onConfigure: (subjectId: string | null, topicId: string | null, close: boolean) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const subjectTopics = topics.filter((topic) => topic.subjectId === subjectId);
  const selectedSubject = subjects.find((subject) => subject.id === subjectId);

  const row = (testID: string, label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={testID}
      testID={testID}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: busy }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        minHeight: 52,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        borderRadius: theme.shape.card,
        backgroundColor: selected
          ? theme.colors.surfaceContainerHigh
          : theme.colors.surfaceContainerLow,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color: theme.colors.onSurface,
          fontWeight: selected ? "800" : "600",
          fontSize: typography.label + 2,
        }}
      >
        {label}
      </Text>
      {selected ? <Icon name="check" size={22} color={theme.colors.success} /> : null}
    </Pressable>
  );

  return (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.sm, paddingBottom: theme.spacing.sm }}>
      <View style={{ gap: 2 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {t("timerUi.subjectSheetTitle")}
        </Text>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            fontWeight: "600",
          }}
        >
          {t("timerUi.subjectSheetBody")}
        </Text>
      </View>
      {row(subjectRowTestId(null), t("planning.noSubject"), subjectId === null, () =>
        onConfigure(null, null, true),
      )}
      {subjects.map((subject) =>
        row(subjectRowTestId(subject.id), subject.name, subjectId === subject.id, () =>
          // Keep the drawer open so the topic can be picked next;
          // the subject already applies (chip behind updates).
          onConfigure(subject.id, subjectId === subject.id ? topicId : null, false),
        ),
      )}
      {selectedSubject && subjectTopics.length > 0 ? (
        <>
          <Text
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption,
              fontWeight: "800",
              letterSpacing: 0.8,
              textTransform: "uppercase",
              marginTop: theme.spacing.sm,
            }}
          >
            {t("timerUi.topicFor", { subject: selectedSubject.name })}
          </Text>
          {row(topicRowTestId(null), t("planning.noTopic"), topicId === null, () =>
            onConfigure(subjectId, null, true),
          )}
          {subjectTopics.map((topic) =>
            row(topicRowTestId(topic.id), topic.name, topicId === topic.id, () =>
              onConfigure(subjectId, topic.id, true),
            ),
          )}
        </>
      ) : null}
    </ScrollView>
  );
}
