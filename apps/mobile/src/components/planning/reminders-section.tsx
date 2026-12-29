/**
 * Lembretes C · O dia protegido (Gabriel chose C, 2026-12-29),
 * replacing the 0.1 permission card (title said three times,
 * duplicated copy, granted = dead end with no visible alert,
 * denied = instructions with no way to Android settings, four
 * engine sources invisible).
 *
 *  1. Hero is the day line: 00–24h track with the school-silence
 *     band dimmed, now, today's alerts and the next task itself.
 *     Every point is announced in text and opens its detail —
 *     the line is never the only way to know. A quiet day is
 *     celebrated ("silêncio total"), never an empty rail.
 *  2. Below, "Amanhã em diante" with the real queue read back
 *     from the device scheduler, then 14-days / Orçamento tiles
 *     (full queue and sources+settings in GlassSheet drawers).
 *  3. First time: the empty track becomes the moment choice —
 *     routine preset chips select, Ativar confirms (permission
 *     asked once), tasks ready at 15 min. Denied gets a real
 *     button to Android settings; unavailable explains itself.
 *  4. Fixed bar above the island (focus-owned, /progress):
 *     permission state + Testar + the action of the moment
 *     (Ativar first time, + Tarefa after, settings when denied).
 *
 * Engine semantics untouched: max 1 convite/day, deadlines win
 * their day, school silence, Primeira vitória promise. Island
 * intact, no floating gear; glass only on bar/drawers.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { localDateKey, type Task } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { SCHOOL_WINDOWS, type SchoolHours } from "../../product/slice7-logic";
import { INTENTION_PRESETS, type IntentionId } from "../../retention/slice5-logic";
import type { ReminderPermission } from "../../services/notifications-service";
import { REMINDER_OFFSETS, type ReminderOffset } from "../../services/planning-logic";
import type { QuestionChrome } from "../../store/ui-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { GradientSurface } from "../gradient-surface";
import { Icon, type IconName } from "../icon";
import { ListRow } from "../list-row";
import { TABULAR_NUMBERS } from "../ui-rhythm";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  buildReminderEntries,
  dayLinePoints,
  dayOffsetOf,
  DEFAULT_MOMENT,
  groupReminders,
  MOMENT_PRESETS,
  remindersLayout,
  schoolBandToday,
  untilParts,
  type DayLinePoint,
  type ReminderEntry,
  type ReminderSource,
  type ScheduledReminder,
} from "./reminders-logic";

export interface RemindersSettingsState {
  intentionId: IntentionId | null;
  calendarAlertsOn: boolean;
  schoolHours: SchoolHours;
  defaultOffset: ReminderOffset;
}

export interface RemindersSectionProps {
  permission: ReminderPermission;
  /** Real scheduled alerts read from the device; null = unread. */
  scheduled: ScheduledReminder[] | null;
  loading: boolean;
  tasks: Task[];
  timeZone: string;
  nowMs: number;
  settings: RemindersSettingsState;
  busy: boolean;
  feedback: { message: string | null; error: string | null };
  onEnable: (moment: IntentionId) => void;
  onTest: () => void;
  onNewTask: () => void;
  onOpenTask: (taskId: string) => void;
  onOpenCalendar: () => void;
  onOpenTimer: () => void;
  onOpenAndroidSettings: () => void;
  onChangeIntention: (id: IntentionId) => void;
  onChangeDefaultOffset: (offset: ReminderOffset) => void;
  onToggleCalendarAlerts: (on: boolean) => void;
  onChangeSchoolHours: (school: SchoolHours) => void;
}

type SheetState =
  | { kind: "detail"; identifier: string; fromQueue?: boolean }
  | { kind: "queue" }
  | { kind: "settings" }
  | null;

const BAR_TEST_ID = "reminders-bar";
const BAR_SECONDARY_TEST_ID = "reminders-bar-secondary";
const HERO_NEXT_TEST_ID = "reminders-hero-next";
const TILE_14_TEST_ID = "reminders-tile-14";
const TILE_BUDGET_TEST_ID = "reminders-tile-budget";
const SETTINGS_ROW_TEST_ID = "reminders-settings-row";
const CONVITE_READY_TEST_ID = "reminders-convite-ready";
const TASKS_READY_TEST_ID = "reminders-tasks-ready";
const DENIED_SETTINGS_TEST_ID = "reminders-denied-settings";
const DEADLINE_TOGGLE_TEST_ID = "reminders-deadline-toggle";
const SCHOOL_TOGGLE_TEST_ID = "reminders-school-toggle";
const rowTestId = (identifier: string) => `reminders-row-${identifier}`;
const pointTestId = (id: string) => `reminders-point-${id}`;

const INTENTION_KEYS: Record<IntentionId, string> = {
  wake: "retention.intentionWake",
  commute: "retention.intentionCommute",
  "after-lunch": "retention.intentionAfterLunch",
  "after-school-work": "retention.intentionAfterSchoolWork",
  "after-dinner": "retention.intentionAfterDinner",
  "before-bed": "retention.intentionBeforeBed",
};

const OFFSET_KEYS: Record<ReminderOffset, string> = {
  none: "planning.reminderNone",
  atStart: "planning.reminderAtStart",
  "15m": "planning.reminder15",
  "1h": "planning.reminder60",
  "1d": "planning.reminderDay",
};

const SOURCE_ICONS: Record<ReminderSource, IconName> = {
  task: "check",
  convite: "target",
  deadline: "calendar-alert-outline",
  pomodoro: "timer-outline",
  other: "bell-outline",
};

const presetTime = (id: IntentionId): string => {
  const preset = INTENTION_PRESETS.find((entry) => entry.id === id);
  if (!preset) return "";
  return `${String(preset.hour).padStart(2, "0")}:${String(preset.minute).padStart(2, "0")}`;
};
const presetMinutes = (id: IntentionId): number => {
  const preset = INTENTION_PRESETS.find((entry) => entry.id === id);
  return preset ? preset.hour * 60 + preset.minute : 19 * 60 + 30;
};
const minutesLabel = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const lowerFirst = (value: string): string =>
  value.length > 0 ? value.charAt(0).toLowerCase() + value.slice(1) : value;

export function RemindersSection(props: RemindersSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [moment, setMoment] = useState<IntentionId>(
    props.settings.intentionId && MOMENT_PRESETS.includes(props.settings.intentionId)
      ? props.settings.intentionId
      : DEFAULT_MOMENT,
  );
  // The "agora" point and "em 3h20" tick by the minute, never by
  // the second (weak devices); seeded from the parent clock.
  const [nowMs, setNowMs] = useState(props.nowMs);
  useEffect(() => {
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const todayKey = localDateKey(new Date(nowMs), props.timeZone);
  const entries = useMemo(
    () => buildReminderEntries(props.scheduled ?? [], props.tasks, nowMs, props.timeZone),
    [props.scheduled, props.tasks, nowMs, props.timeZone],
  );
  const groups = useMemo(
    () => groupReminders(entries, nowMs, props.timeZone),
    [entries, nowMs, props.timeZone],
  );
  const layout = remindersLayout(props.permission, entries.length);
  const schoolBand = schoolBandToday(props.settings.schoolHours, todayKey);
  const nowLocal = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: props.timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(nowMs));
    const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
    return { minutes: hour * 60 + minute, time: minutesLabel(hour * 60 + minute) };
  }, [nowMs, props.timeZone]);

  const sourceArea = (source: ReminderSource): AreaTokens =>
    source === "task"
      ? theme.areas.home
      : source === "convite"
        ? theme.areas.settings
        : source === "deadline"
          ? theme.areas.planning
          : source === "pomodoro"
            ? theme.areas.practice
            : theme.areas.ai;
  const sourceName = (source: ReminderSource): string =>
    t(
      source === "task"
        ? "remindersUi.sourceTask"
        : source === "convite"
          ? "remindersUi.sourceConvite"
          : source === "deadline"
            ? "remindersUi.sourceDeadline"
            : source === "pomodoro"
              ? "remindersUi.sourcePomodoro"
              : "remindersUi.sourceOther",
    );
  const intentionLabel = (id: IntentionId | null): string | null =>
    id ? t(INTENTION_KEYS[id]) : null;

  const titleOf = (entry: ReminderEntry): string => {
    if (entry.source === "task") return entry.body || entry.title;
    if (entry.source === "convite") return t("remindersUi.conviteTitle");
    if (entry.source === "deadline") return t("remindersUi.deadlineTitle");
    return entry.title || entry.body;
  };
  const offsetLabel = (entry: ReminderEntry): string | null => {
    if (entry.offsetMinutes === null) return null;
    if (entry.offsetMinutes <= 0) return t("remindersUi.offsetAtStart");
    if (entry.offsetMinutes === 60) return t("remindersUi.offsetHour");
    if (entry.offsetMinutes >= 1440) return t("remindersUi.offsetDay");
    return t("remindersUi.offsetMinutes", { count: entry.offsetMinutes });
  };
  const metaOf = (entry: ReminderEntry): string => {
    if (entry.source === "task") {
      const offset = offsetLabel(entry);
      if (entry.anchorTime && offset) {
        return t(entry.recurring ? "remindersUi.taskMetaRecurring" : "remindersUi.taskMeta", {
          time: entry.anchorTime,
          offset,
        });
      }
      return t(
        entry.recurring ? "remindersUi.taskMetaRecurringPlain" : "remindersUi.taskMetaPlain",
      );
    }
    if (entry.source === "convite") {
      const label = intentionLabel(props.settings.intentionId);
      return label
        ? t("remindersUi.conviteMeta", { moment: lowerFirst(label) })
        : t("remindersUi.conviteMetaPlain");
    }
    if (entry.source === "deadline") return entry.body;
    if (entry.source === "pomodoro") return t("remindersUi.pomodoroMeta");
    return entry.body;
  };
  const dayLabelOf = (dateKey: string): string => {
    const offset = dayOffsetOf(dateKey, todayKey);
    if (offset === 0) return t("remindersUi.todayWord");
    if (offset === 1) return t("remindersUi.tomorrow");
    if (offset <= 6) {
      const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
        new Date(`${dateKey}T12:00:00`),
      );
      return weekday.charAt(0).toUpperCase() + weekday.slice(1).replace(/\.$/, "");
    }
    return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(
      new Date(`${dateKey}T12:00:00`),
    );
  };
  const dateLongOf = (dateKey: string): string =>
    new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(`${dateKey}T12:00:00`));
  const durationOf = (fireAtMs: number): string | null => {
    const parts = untilParts(fireAtMs, nowMs);
    if (!parts || parts.hours >= 24) return null;
    return parts.hours > 0
      ? `${parts.hours}h${String(parts.minutes).padStart(2, "0")}`
      : `${parts.minutes} ${t("planning.minutesUnit")}`;
  };

  /* Fixed bar above the island ------------------------------------- */

  const actionsRef = useRef({
    enable: () => props.onEnable(moment),
    test: props.onTest,
    newTask: props.onNewTask,
    androidSettings: props.onOpenAndroidSettings,
  });
  actionsRef.current = {
    enable: () => props.onEnable(moment),
    test: props.onTest,
    newTask: props.onNewTask,
    androidSettings: props.onOpenAndroidSettings,
  };

  const chrome = useMemo<QuestionChrome>(() => {
    const base = { pathname: "/progress", hideHeader: false };
    if (props.permission === "granted") {
      return {
        ...base,
        footer: {
          label: t("remindersUi.barNewTask"),
          actionLabel: t("remindersUi.barNewTask"),
          actionIcon: "plus",
          summaryTitle: t("remindersUi.barOn"),
          summarySubtitle: t("remindersUi.barOnMeta"),
          busy: props.busy,
          disabled: props.busy,
          testID: BAR_TEST_ID,
          onPress: () => actionsRef.current.newTask(),
          secondary: {
            label: t("remindersUi.barTest"),
            actionLabel: t("remindersUi.barTest"),
            actionIcon: "bell-ring-outline",
            testID: BAR_SECONDARY_TEST_ID,
            disabled: props.busy,
            onPress: () => actionsRef.current.test(),
          },
        },
      };
    }
    if (props.permission === "denied") {
      return {
        ...base,
        footer: {
          label: t("remindersUi.openAndroidSettings"),
          actionLabel: t("remindersUi.openAndroidSettings"),
          actionIcon: "cog-outline",
          summaryTitle: t("remindersUi.barDenied"),
          summarySubtitle: t("remindersUi.barDeniedMeta"),
          busy: props.busy,
          disabled: props.busy,
          testID: BAR_TEST_ID,
          onPress: () => actionsRef.current.androidSettings(),
          secondary: {
            label: t("remindersUi.barNewTask"),
            actionLabel: t("remindersUi.barNewTask"),
            actionIcon: "plus",
            testID: BAR_SECONDARY_TEST_ID,
            disabled: props.busy,
            onPress: () => actionsRef.current.newTask(),
          },
        },
      };
    }
    if (props.permission === "unavailable") {
      return {
        ...base,
        footer: {
          label: t("remindersUi.barNewTask"),
          actionLabel: t("remindersUi.barNewTask"),
          actionIcon: "plus",
          summaryTitle: t("remindersUi.barUnavailable"),
          summarySubtitle: t("remindersUi.barUnavailableMeta"),
          busy: props.busy,
          disabled: props.busy,
          testID: BAR_TEST_ID,
          onPress: () => actionsRef.current.newTask(),
        },
      };
    }
    return {
      ...base,
      footer: {
        label: t("remindersUi.barEnable"),
        actionLabel: t("remindersUi.barEnable"),
        actionIcon: "bell-outline",
        summaryTitle: t("remindersUi.barOff"),
        summarySubtitle: t("remindersUi.barOffMeta"),
        busy: props.busy,
        disabled: props.busy,
        testID: BAR_TEST_ID,
        onPress: () => actionsRef.current.enable(),
        ...(entries.length > 0
          ? {
              secondary: {
                label: t("remindersUi.barNewTask"),
                actionLabel: t("remindersUi.barNewTask"),
                actionIcon: "plus",
                testID: BAR_SECONDARY_TEST_ID,
                disabled: props.busy,
                onPress: () => actionsRef.current.newTask(),
              },
            }
          : {}),
      },
    };
  }, [props.permission, props.busy, entries.length, t]);
  useOwnedQuestionChrome(chrome);

  /* Shared styles ---------------------------------------------------- */

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };
  const rowSurface = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: theme.spacing.sm,
    minHeight: 64,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.shape.card,
    borderCurve: theme.effects.cornerCurve,
    backgroundColor: theme.colors.surfaceContainerLow,
    borderWidth: theme.effects.cardBorderWidth,
    borderColor: theme.effects.translucent ? theme.colors.glassBorder : theme.colors.outlineVariant,
  };

  /* Hero: the day line ----------------------------------------------- */

  const heroArea = theme.areas.planning;
  // On the vivid gS orange→pink gradient the area's muted tint
  // washes out; near-white carries eyebrow/body/footer there.
  const heroMuted = theme.effects.brandGradientEnabled
    ? heroArea.onContainer
    : heroArea.onContainerMuted;
  const nextToday = groups.today[0] ?? null;
  const heroEyebrow =
    layout === "day" && nextToday
      ? t("remindersUi.eyebrowToday", { count: groups.today.length })
      : t("remindersUi.eyebrowQuiet");
  const heroTitle =
    layout === "firstTime"
      ? t("remindersUi.titleMoment")
      : layout === "denied"
        ? t("remindersUi.titleDenied")
        : layout === "unavailable"
          ? t("remindersUi.titleUnavailable")
          : nextToday
            ? `${nextToday.time} · ${titleOf(nextToday)}`
            : t("remindersUi.titleQuiet");
  const heroBody =
    layout === "firstTime"
      ? t("remindersUi.bodyMoment")
      : layout === "denied"
        ? t("remindersUi.bodyDenied")
        : layout === "unavailable"
          ? t("remindersUi.bodyUnavailable")
          : nextToday
            ? groups.today.length > 1
              ? t("remindersUi.heroMoreToday", { count: groups.today.length - 1 })
              : schoolBand && nextToday.minutesOfDay >= schoolBand.endMinutes
                ? t("remindersUi.heroBeforeSilence")
                : t("remindersUi.heroBeforeQuiet")
            : t("remindersUi.bodyQuiet");
  const heroFooter =
    layout === "firstTime"
      ? moment === "after-dinner"
        ? t("remindersUi.footerMoment")
        : t("remindersUi.footerMomentOther")
      : schoolBand
        ? t("remindersUi.footerSchool")
        : t("remindersUi.footerBudget");

  const points = dayLinePoints({
    nowMinutes: nowLocal.minutes,
    today: layout === "day" ? groups.today : [],
    schoolBand,
    momentMinutes: layout === "firstTime" ? presetMinutes(moment) : null,
  });
  const maxRow = points.reduce((max, point) => Math.max(max, point.row), 0);
  const trackHeight = 50 + (maxRow + 1) * 34;

  const pointLabel = (point: DayLinePoint): { time: string; kind: string } => {
    if (point.kind === "school" && schoolBand) {
      return {
        time: `${minutesLabel(schoolBand.startMinutes)}–${minutesLabel(schoolBand.endMinutes)}`,
        kind: t("remindersUi.pointSchool"),
      };
    }
    if (point.kind === "now") return { time: nowLocal.time, kind: t("remindersUi.pointNow") };
    if (point.kind === "moment")
      return { time: presetTime(moment), kind: t("remindersUi.pointMoment") };
    if (point.kind === "task" && point.entry?.anchorTime)
      return { time: point.entry.anchorTime, kind: t("remindersUi.pointTask") };
    return { time: point.entry?.time ?? "", kind: t("remindersUi.pointAlert") };
  };
  const pointA11y = (point: DayLinePoint): string => {
    if (point.kind === "school" && schoolBand) {
      return t("remindersUi.pointSchoolA11y", {
        start: minutesLabel(schoolBand.startMinutes),
        end: minutesLabel(schoolBand.endMinutes),
      });
    }
    if (point.kind === "now") return t("remindersUi.pointNowA11y", { time: nowLocal.time });
    if (point.kind === "moment")
      return t("remindersUi.pointMomentA11y", { time: presetTime(moment) });
    if (point.entry) {
      return t("remindersUi.rowA11y", {
        day: dayLabelOf(point.entry.dateKey),
        time: point.entry.time,
        title: titleOf(point.entry),
        meta: metaOf(point.entry),
      });
    }
    return "";
  };

  const hero = (
    <GradientSurface
      area={heroArea}
      gradient={theme.effects.brandGradientEnabled ? ["#FF8228", "#FF2D96"] : undefined}
      decorativeIcon="bell-outline"
      radius={theme.shape.hero}
    >
      <View style={{ padding: 20, gap: theme.spacing.sm }}>
        <Text
          style={{
            color: heroMuted,
            fontSize: typography.caption,
            fontWeight: "800",
            letterSpacing: 0.8,
          }}
        >
          {heroEyebrow}
        </Text>
        {nextToday && layout === "day" ? (
          <Pressable
            testID={HERO_NEXT_TEST_ID}
            onPress={() => setSheet({ kind: "detail", identifier: nextToday.identifier })}
            accessibilityRole="button"
            accessibilityLabel={t("remindersUi.rowA11y", {
              day: dayLabelOf(nextToday.dateKey),
              time: nextToday.time,
              title: titleOf(nextToday),
              meta: metaOf(nextToday),
            })}
            style={({ pressed }) => ({ gap: 4, opacity: pressed ? 0.85 : 1, minHeight: 48 })}
          >
            <Text
              style={{
                color: heroArea.onContainer,
                fontSize: typography.heading + 4,
                fontWeight: "800",
                ...TABULAR_NUMBERS,
              }}
            >
              {heroTitle}
            </Text>
            <Text style={{ color: heroMuted, fontSize: typography.body }}>{heroBody}</Text>
          </Pressable>
        ) : (
          <View style={{ gap: 4 }}>
            <Text
              style={{
                color: heroArea.onContainer,
                fontSize: typography.heading + 4,
                fontWeight: "800",
              }}
            >
              {heroTitle}
            </Text>
            <Text style={{ color: heroMuted, fontSize: typography.body }}>{heroBody}</Text>
          </View>
        )}

        {/* The day line: band, now, alerts, task — labels in text. */}
        <View style={{ height: trackHeight, marginTop: theme.spacing.xs }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 24,
              height: 6,
              borderRadius: 3,
              backgroundColor: heroArea.glassSurface,
              borderWidth: 1,
              borderColor: heroArea.glassBorder,
            }}
          />
          {schoolBand ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                left: `${(schoolBand.startMinutes / 1440) * 100}%`,
                width: `${((schoolBand.endMinutes - schoolBand.startMinutes) / 1440) * 100}%`,
                top: 24,
                height: 6,
                borderRadius: 3,
                backgroundColor: theme.colors.onSurface,
                opacity: 0.45,
              }}
            />
          ) : null}
          {points.map((point) => {
            const label = pointLabel(point);
            const interactive = point.kind === "school" || point.entry !== null;
            const dot = (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  width: point.emphasized ? 18 : 12,
                  height: point.emphasized ? 18 : 12,
                  borderRadius: 9,
                  backgroundColor: point.kind === "task" ? "transparent" : heroArea.onContainer,
                  borderWidth: point.emphasized ? 3 : 2,
                  borderColor: point.emphasized ? heroArea.container : heroArea.onContainer,
                  opacity: point.kind === "now" || point.kind === "school" ? 0.85 : 1,
                }}
              />
            );
            return (
              <View key={point.id}>
                {interactive ? (
                  <Pressable
                    testID={pointTestId(point.id)}
                    onPress={() =>
                      point.kind === "school"
                        ? setSheet({ kind: "settings" })
                        : point.entry
                          ? setSheet({ kind: "detail", identifier: point.entry.identifier })
                          : undefined
                    }
                    accessibilityRole="button"
                    accessibilityLabel={pointA11y(point)}
                    style={({ pressed }) => ({
                      position: "absolute",
                      left: `${point.fraction * 100}%`,
                      marginLeft: -24,
                      top: 3,
                      width: 48,
                      height: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    {dot}
                  </Pressable>
                ) : (
                  <View
                    testID={pointTestId(point.id)}
                    accessible
                    accessibilityLabel={pointA11y(point)}
                    style={{
                      position: "absolute",
                      left: `${point.fraction * 100}%`,
                      marginLeft: -24,
                      top: 3,
                      width: 48,
                      height: 48,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {dot}
                  </View>
                )}
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    position: "absolute",
                    left: `${point.fraction * 100}%`,
                    marginLeft: -84 * point.fraction,
                    top: 50 + point.row * 34,
                    width: 84,
                    alignItems: "center",
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      color: heroArea.onContainer,
                      fontSize: typography.caption + 1,
                      fontWeight: "800",
                      ...TABULAR_NUMBERS,
                    }}
                  >
                    {label.time}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: heroMuted, fontSize: typography.caption }}
                  >
                    {label.kind}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
        <Text style={{ color: heroMuted, fontSize: typography.caption + 1 }}>{heroFooter}</Text>
      </View>
    </GradientSurface>
  );

  /* Rows --------------------------------------------------------------- */

  const renderEntryRow = (entry: ReminderEntry, fromQueue = false) => {
    const area = sourceArea(entry.source);
    const title = t("remindersUi.rowTitle", {
      day: dayLabelOf(entry.dateKey),
      time: entry.time,
      title: titleOf(entry),
    });
    return (
      <Pressable
        key={entry.identifier}
        testID={fromQueue ? `reminders-queue-row-${entry.identifier}` : rowTestId(entry.identifier)}
        onPress={() => setSheet({ kind: "detail", identifier: entry.identifier, fromQueue })}
        accessibilityRole="button"
        accessibilityLabel={t("remindersUi.rowA11y", {
          day: dayLabelOf(entry.dateKey),
          time: entry.time,
          title: titleOf(entry),
          meta: metaOf(entry),
        })}
        style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: area.container,
          }}
        >
          <Icon name={SOURCE_ICONS[entry.source]} size={20} color={area.onContainer} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" }}
          >
            {title}
          </Text>
          <Text numberOfLines={1} style={sectionHint}>
            {metaOf(entry)}
          </Text>
        </View>
        <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
      </Pressable>
    );
  };

  const renderTile = ({
    testID,
    area,
    icon,
    title,
    meta,
    onPress,
  }: {
    testID: string;
    area: AreaTokens;
    icon: IconName;
    title: string;
    meta: string;
    onPress: () => void;
  }) => (
    <View style={{ flex: 1, minWidth: 0, minHeight: 118 }}>
      <GradientSurface area={area} decorativeIcon={icon} emphasis="supporting" style={{ flex: 1 }}>
        <Pressable
          testID={testID}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={[title, meta].join(". ")}
          style={({ pressed }) => ({
            flex: 1,
            padding: 16,
            justifyContent: "space-between",
            gap: 10,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View
            style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: area.container,
              }}
            >
              <Icon name={icon} size={20} color={area.onContainer} />
            </View>
            <Icon name="chevron-right" size={22} color={area.onContainerMuted} />
          </View>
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
              {meta}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </View>
  );

  /* Drawers -------------------------------------------------------------- */

  const drawerTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
    >
      {title}
    </Text>
  );
  const drawerBody = (body: string) => (
    <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>{body}</Text>
  );

  const detailEntry =
    sheet?.kind === "detail"
      ? (entries.find((entry) => entry.identifier === sheet.identifier) ?? null)
      : null;

  const detailSheet = detailEntry ? (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 2 }}>
        {drawerTitle(titleOf(detailEntry))}
        <Text style={sectionHint}>
          {t("remindersUi.detailWhen", {
            date: dateLongOf(detailEntry.dateKey),
            time: detailEntry.time,
          })}
          {durationOf(detailEntry.fireAtMs)
            ? ` · ${t("remindersUi.detailIn", { duration: durationOf(detailEntry.fireAtMs) })}`
            : ""}
        </Text>
        <Text style={sectionHint}>
          {t("remindersUi.detailSource", { source: sourceName(detailEntry.source) })}
          {detailEntry.anchorTime
            ? ` · ${t("remindersUi.detailTaskAnchor", { time: detailEntry.anchorTime })}`
            : ""}
        </Text>
      </View>
      {detailEntry.body && detailEntry.source !== "task" ? (
        <Text style={{ color: theme.colors.onSurface, fontSize: typography.body }}>
          {detailEntry.body}
        </Text>
      ) : null}
      {detailEntry.source === "task" && detailEntry.taskId ? (
        <AppButton
          label={t("remindersUi.openTask")}
          icon="calendar-month-outline"
          variant="primary"
          glass="prominent"
          onPress={() => {
            const taskId = detailEntry.taskId as string;
            setSheet(null);
            props.onOpenTask(taskId);
          }}
        />
      ) : detailEntry.source === "deadline" ? (
        <AppButton
          label={t("remindersUi.openCalendar")}
          icon="calendar-alert-outline"
          variant="primary"
          glass="prominent"
          onPress={() => {
            setSheet(null);
            props.onOpenCalendar();
          }}
        />
      ) : detailEntry.source === "pomodoro" ? (
        <AppButton
          label={t("remindersUi.openTimer")}
          icon="timer-outline"
          variant="primary"
          glass="prominent"
          onPress={() => {
            setSheet(null);
            props.onOpenTimer();
          }}
        />
      ) : detailEntry.source === "convite" ? (
        <AppButton
          label={t("remindersUi.openConviteSettings")}
          icon="target"
          variant="primary"
          glass="prominent"
          onPress={() => setSheet({ kind: "settings" })}
        />
      ) : null}
      {props.permission === "granted" ? (
        <Text style={sectionHint}>{t("remindersUi.batteryNote")}</Text>
      ) : null}
    </View>
  ) : null;

  const queueSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        {drawerTitle(t("remindersUi.queueTitle"))}
        {drawerBody(t("remindersUi.queueBody"))}
      </View>
      {entries.length === 0 ? (
        <Text style={sectionHint}>{t("remindersUi.queueEmpty")}</Text>
      ) : (
        entries.map((entry, index) => (
          <View key={entry.identifier} style={{ gap: theme.spacing.sm }}>
            {index === 0 || entries[index - 1]?.dateKey !== entry.dateKey ? (
              <Text style={sectionLabel}>{dayLabelOf(entry.dateKey)}</Text>
            ) : null}
            {renderEntryRow(entry, true)}
          </View>
        ))
      )}
      {props.permission === "granted" && entries.length > 0 ? (
        <Text style={sectionHint}>{t("remindersUi.batteryNote")}</Text>
      ) : null}
    </View>
  );

  const nextOfSource = (source: ReminderSource): ReminderEntry | null =>
    entries.find((entry) => entry.source === source) ?? null;
  const nextLabel = (source: ReminderSource): string => {
    const next = nextOfSource(source);
    return next
      ? t("remindersUi.nextAlert", { day: lowerFirst(dayLabelOf(next.dateKey)), time: next.time })
      : t("remindersUi.noNextAlert");
  };
  const school = props.settings.schoolHours;

  const settingsSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        {drawerTitle(t("remindersUi.settingsTitle"))}
        {drawerBody(t("remindersUi.settingsBody"))}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>
          {[t("remindersUi.sourceTask"), nextLabel("task")].join(" · ")}
        </Text>
        <Text style={{ color: theme.colors.onSurface, fontWeight: "700" }}>
          {t("remindersUi.tasksDefaultLabel")}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {REMINDER_OFFSETS.map((offset, index) => (
            <Chip
              key={offset}
              label={t(OFFSET_KEYS[offset])}
              selected={props.settings.defaultOffset === offset}
              accessibilityRole="radio"
              position={{ index: index + 1, total: REMINDER_OFFSETS.length }}
              onPress={() => props.onChangeDefaultOffset(offset)}
            />
          ))}
        </View>
        <Text style={sectionHint}>{t("remindersUi.tasksDefaultNote")}</Text>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>
          {[t("remindersUi.sourceConvite"), nextLabel("convite")].join(" · ")}
        </Text>
        <Text style={{ color: theme.colors.onSurface, fontWeight: "700" }}>
          {[
            t("remindersUi.conviteLabel"),
            props.settings.intentionId
              ? [
                  intentionLabel(props.settings.intentionId),
                  presetTime(props.settings.intentionId),
                ].join(" ")
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {INTENTION_PRESETS.map((preset, index) => (
            <Chip
              key={preset.id}
              label={[presetTime(preset.id), t(INTENTION_KEYS[preset.id])].join(" · ")}
              selected={props.settings.intentionId === preset.id}
              accessibilityRole="radio"
              position={{ index: index + 1, total: INTENTION_PRESETS.length }}
              onPress={() => props.onChangeIntention(preset.id)}
            />
          ))}
        </View>
        <Text style={sectionHint}>{t("remindersUi.conviteNote")}</Text>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>
          {[t("remindersUi.sourceDeadline"), nextLabel("deadline")].join(" · ")}
        </Text>
        <ListRow
          testID={DEADLINE_TOGGLE_TEST_ID}
          icon="calendar-alert-outline"
          label={t("remindersUi.deadlineLabel")}
          subtitle={t("remindersUi.deadlineNote")}
          value={t(props.settings.calendarAlertsOn ? "remindersUi.on" : "remindersUi.off")}
          toggle
          selected={props.settings.calendarAlertsOn}
          onPress={() => props.onToggleCalendarAlerts(!props.settings.calendarAlertsOn)}
        />
        <AppButton
          label={t("remindersUi.openCalendar")}
          icon="calendar-month-outline"
          variant="ghost"
          onPress={() => {
            setSheet(null);
            props.onOpenCalendar();
          }}
        />
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>
          {[t("remindersUi.sourcePomodoro"), nextLabel("pomodoro")].join(" · ")}
        </Text>
        <Text style={sectionHint}>{t("remindersUi.pomodoroNote")}</Text>
        <AppButton
          label={t("remindersUi.openTimer")}
          icon="timer-outline"
          variant="ghost"
          onPress={() => {
            setSheet(null);
            props.onOpenTimer();
          }}
        />
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>{t("remindersUi.schoolLabel")}</Text>
        <ListRow
          testID={SCHOOL_TOGGLE_TEST_ID}
          icon="school-outline"
          label={t("remindersUi.schoolLabel")}
          subtitle={t("remindersUi.schoolNote")}
          value={t(school.enabled ? "remindersUi.on" : "remindersUi.off")}
          toggle
          selected={school.enabled}
          onPress={() => props.onChangeSchoolHours({ ...school, enabled: !school.enabled })}
        />
        {school.enabled ? (
          <>
            <Text style={{ color: theme.colors.onSurface, fontWeight: "700" }}>
              {t("remindersUi.schoolWindowLabel")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              {SCHOOL_WINDOWS.map((window, index) => (
                <Chip
                  key={[window.start, window.end].join("-")}
                  label={[minutesLabel(window.start), minutesLabel(window.end)].join("–")}
                  selected={
                    school.startMinutes === window.start && school.endMinutes === window.end
                  }
                  accessibilityRole="radio"
                  position={{ index: index + 1, total: SCHOOL_WINDOWS.length }}
                  onPress={() =>
                    props.onChangeSchoolHours({
                      ...school,
                      startMinutes: window.start,
                      endMinutes: window.end,
                    })
                  }
                />
              ))}
            </View>
            <Text style={{ color: theme.colors.onSurface, fontWeight: "700" }}>
              {t("remindersUi.schoolDaysLabel")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                <Chip
                  key={day}
                  label={new Intl.DateTimeFormat(locale, {
                    weekday: "short",
                    timeZone: "UTC",
                  })
                    .format(new Date(Date.UTC(2026, 11, 20 + day)))
                    .replace(/\.$/, "")}
                  selected={school.weekdays.includes(day)}
                  accessibilityRole="switch"
                  onPress={() =>
                    props.onChangeSchoolHours({
                      ...school,
                      weekdays: school.weekdays.includes(day)
                        ? school.weekdays.filter((entry) => entry !== day)
                        : [...school.weekdays, day].sort((a, b) => a - b),
                    })
                  }
                />
              ))}
            </View>
          </>
        ) : null}
      </View>
    </View>
  );

  /* Main ----------------------------------------------------------------- */

  const upcomingVisible = groups.upcoming.slice(0, 3);
  const todayStill = groups.today.slice(1);

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text style={sectionHint}>
        {layout === "firstTime" ? t("remindersUi.subtitleFirst") : t("remindersUi.subtitle")}
      </Text>
      {props.loading && props.scheduled === null ? (
        <View style={rowSurface}>
          <Icon name="bell-outline" size={22} color={theme.colors.onSurfaceMuted} />
          <Text style={{ flex: 1, color: theme.colors.onSurface }}>{t("profiles.loading")}</Text>
        </View>
      ) : (
        hero
      )}

      {layout === "firstTime" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("remindersUi.momentGroup")}
            style={{ flexDirection: "row", gap: theme.spacing.sm }}
          >
            {MOMENT_PRESETS.map((id, index) => (
              <View key={id} style={{ flex: 1, minWidth: 0 }}>
                <Chip
                  label={presetTime(id)}
                  selected={moment === id}
                  accessibilityRole="radio"
                  accessibilityLabel={[presetTime(id), t(INTENTION_KEYS[id])].join(" · ")}
                  position={{ index: index + 1, total: MOMENT_PRESETS.length }}
                  onPress={() => setMoment(id)}
                />
              </View>
            ))}
          </View>
          <Pressable
            testID={CONVITE_READY_TEST_ID}
            onPress={() => props.onEnable(moment)}
            accessibilityRole="button"
            accessibilityLabel={[
              t("remindersUi.conviteReadyTitle", {
                moment: lowerFirst(t(INTENTION_KEYS[moment])),
              }),
              t("remindersUi.conviteReadyMeta", { time: presetTime(moment) }),
              t("remindersUi.activate"),
            ].join(". ")}
            style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.areas.settings.container,
              }}
            >
              <Icon name="target" size={20} color={theme.areas.settings.onContainer} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.body,
                  fontWeight: "700",
                }}
              >
                {t("remindersUi.conviteReadyTitle", {
                  moment: lowerFirst(t(INTENTION_KEYS[moment])),
                })}
              </Text>
              <Text numberOfLines={1} style={sectionHint}>
                {t("remindersUi.conviteReadyMeta", { time: presetTime(moment) })}
              </Text>
            </View>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 1,
                fontWeight: "800",
              }}
            >
              {t("remindersUi.activate")}
            </Text>
          </Pressable>
          <Pressable
            testID={TASKS_READY_TEST_ID}
            onPress={() => setSheet({ kind: "settings" })}
            accessibilityRole="button"
            accessibilityLabel={[
              t("remindersUi.tasksReadyTitle"),
              props.settings.defaultOffset === "none"
                ? t("remindersUi.tasksReadyMeta")
                : t("remindersUi.tasksReadyMetaSet", {
                    offset: lowerFirst(t(OFFSET_KEYS[props.settings.defaultOffset])),
                  }),
            ].join(". ")}
            style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.areas.home.container,
              }}
            >
              <Icon name="check" size={20} color={theme.areas.home.onContainer} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.body,
                  fontWeight: "700",
                }}
              >
                {t("remindersUi.tasksReadyTitle")}
              </Text>
              <Text numberOfLines={1} style={sectionHint}>
                {props.settings.defaultOffset === "none"
                  ? t("remindersUi.tasksReadyMeta")
                  : t("remindersUi.tasksReadyMetaSet", {
                      offset: lowerFirst(t(OFFSET_KEYS[props.settings.defaultOffset])),
                    })}
              </Text>
            </View>
            <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
          </Pressable>
          <Text style={sectionHint}>{t("remindersUi.firstNote")}</Text>
        </View>
      ) : null}

      {layout === "denied" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View style={rowSurface}>
            <Icon name="bell-off-outline" size={22} color={theme.colors.onSurfaceMuted} />
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.body,
                  fontWeight: "700",
                }}
              >
                {t("remindersUi.deniedRowTitle")}
              </Text>
              <Text style={sectionHint}>{t("remindersUi.deniedRowMeta")}</Text>
            </View>
          </View>
          <AppButton
            testID={DENIED_SETTINGS_TEST_ID}
            label={t("remindersUi.openAndroidSettings")}
            icon="cog-outline"
            variant="primary"
            glass="prominent"
            onPress={props.onOpenAndroidSettings}
          />
        </View>
      ) : null}

      {layout === "day" || layout === "unavailable" ? (
        <>
          {todayStill.length > 0 ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Text style={sectionLabel}>{t("remindersUi.todayStillTitle")}</Text>
              {todayStill.map((entry) => renderEntryRow(entry))}
            </View>
          ) : null}
          <View style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: theme.spacing.sm,
              }}
            >
              <Text style={sectionLabel}>{t("remindersUi.upcomingTitle")}</Text>
              <Text style={sectionHint}>
                {t("remindersUi.upcomingCount", { count: groups.upcoming.length })}
              </Text>
            </View>
            {upcomingVisible.length === 0 ? (
              <View style={[rowSurface, { minHeight: 56 }]}>
                <Icon name="moon-waning-crescent" size={22} color={theme.colors.onSurfaceMuted} />
                <Text
                  style={{
                    flex: 1,
                    color: theme.colors.onSurface,
                    fontSize: typography.body,
                    fontWeight: "600",
                  }}
                >
                  {t("remindersUi.upcomingEmpty")}
                </Text>
              </View>
            ) : (
              upcomingVisible.map((entry) => renderEntryRow(entry))
            )}
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {renderTile({
              testID: TILE_14_TEST_ID,
              area: theme.areas.ai,
              icon: "calendar-multiselect-outline",
              title: t("remindersUi.tile14Title", { count: groups.within14Days }),
              meta: t("remindersUi.tile14Meta"),
              onPress: () => setSheet({ kind: "queue" }),
            })}
            {renderTile({
              testID: TILE_BUDGET_TEST_ID,
              area: theme.areas.study,
              icon: "shield-check-outline",
              title: t("remindersUi.tileBudgetTitle"),
              meta: t("remindersUi.tileBudgetMeta"),
              onPress: () => setSheet({ kind: "settings" }),
            })}
          </View>
          <Pressable
            testID={SETTINGS_ROW_TEST_ID}
            onPress={() => setSheet({ kind: "settings" })}
            accessibilityRole="button"
            accessibilityLabel={[
              t("remindersUi.settingsRow"),
              t("remindersUi.settingsRowMeta"),
            ].join(". ")}
            style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.areas.ai.container,
              }}
            >
              <Icon name="tune" size={20} color={theme.areas.ai.onContainer} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.body,
                  fontWeight: "700",
                }}
              >
                {t("remindersUi.settingsRow")}
              </Text>
              <Text numberOfLines={1} style={sectionHint}>
                {t("remindersUi.settingsRowMeta")}
              </Text>
            </View>
            <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
          </Pressable>
        </>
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

      <GlassSheet
        visible={sheet !== null}
        onClose={() =>
          setSheet((current) =>
            current?.kind === "detail" && current.fromQueue ? { kind: "queue" } : null,
          )
        }
        closeLabel={t("ui.close")}
      >
        <ScrollView
          contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}
          showsVerticalScrollIndicator={false}
        >
          {sheet?.kind === "detail"
            ? detailSheet
            : sheet?.kind === "queue"
              ? queueSheet
              : sheet?.kind === "settings"
                ? settingsSheet
                : null}
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
