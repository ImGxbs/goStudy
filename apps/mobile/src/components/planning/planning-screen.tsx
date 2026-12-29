/**
 * Progresso tab (A+C mix, Gabriel approved 2026-12-27; formerly
 * the Planejamento tab, Stage 7): corrective hero of today +
 * week + level/achievements + milestone, Agenda / Pomodoro /
 * Metas / Tarefas in one thin row; Sessões, Lembretes, the next-module
 * suggestion and Configurações live behind a discreet "Mais" toggle.
 * All data is real local SQLite data via planning-service; the
 * timer display derives from persisted timestamps, so backgrounding
 * and restart keep it correct. Stage 8's Performance section
 * (dashboard analytics + non-competitive gamification) is the
 * primary hero of this hub.
 *
 * Presentation: card hub (`section` route param, deep-linkable from
 * Home as /progress?section=...); each section renders only that
 * functionality with a back-to-hub action. Planned-vs-studied
 * by subject lives in the sessions section (history + manual +
 * by-subject). Tarefas/Agenda C+ (2026-12-29): both entries open
 * the same day surface (TasksDay — timeline or numbered queue);
 * creating/editing lives in a quick GlassSheet drawer (title +
 * presets, rest in "Mais opções"). Timer C+ (2026-12-29): fused
 * day+clock hero, "Seu dia" 3 lines, presets select / fixed bar
 * starts, adjust-times drawer, total focus as an internal tile
 * preserving the prepared subject/topic. Timer engine, session
 * recording and notification semantics unchanged. Sessões C
 * (2026-12-29): constancy calendar — 5-week intensity hero,
 * selected day, Semana/Por matéria tiles, manual/detail in
 * drawers, fixed bar above the island. Lembretes C (2026-12-29):
 * the protected day — day-line hero with school silence, real
 * scheduled queue read back from the device, sources/settings in
 * drawers, test ping + new task with reminder in the fixed bar.
 */
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Vibration,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  addDaysToDateKey,
  localDateKey,
  timerElapsedMs,
  timerRemainingMs,
  weekdayOfDateKey,
  type Goal,
  type RecurrenceRule,
  type StudySession,
  type Task,
  type TaskPriority,
} from "@study-platform/core";

import {
  reminderPermission,
  requestReminderPermission,
  scheduledReminders,
  sendTestReminder,
  type ReminderPermission,
} from "../../services/notifications-service";
import {
  loadTaskReminderDefault,
  saveTaskReminderDefault,
} from "../../services/reminders-prefs-service";
import type { ScheduledReminder } from "../../services/planning-logic";
import {
  loadCalendarAlertPrefs,
  saveCalendarAlertPrefs,
} from "../../content/calendar-alert-prefs-service";
import { DEFAULT_SLICE7_SETTINGS, type SchoolHours } from "../../product/slice7-logic";
import { loadSlice7Settings, saveSlice7Settings } from "../../product/slice7-service";
import type { IntentionId } from "../../retention/slice5-logic";
import {
  loadRetentionSettings,
  saveRetentionSettings,
  syncRetentionNotification,
} from "../../retention/slice5-service";
import {
  formatClock,
  isoToLocalInputs,
  localInputToIso,
  parsePositiveInt,
  reminderAtFor,
  reminderOffsetFor,
  type ReminderOffset,
} from "../../services/planning-logic";
import {
  addManualSession,
  configureIdleTimer,
  deleteGoal,
  deleteSession,
  deleteTask,
  finishCurrentTimer,
  loadPlanningData,
  pauseCurrentTimer,
  resetCurrentTimer,
  saveGoal,
  savePomodoroConfig,
  saveTask,
  setTaskDone,
  startOrResumeTimer,
  syncAllReminders,
  updateSession,
  type PlanningData,
} from "../../services/planning-service";
import { loadPerformanceData, type PerformanceData } from "../../services/performance-service";
import { AgendaPlanLine } from "../retention/retention-cards";
import { nextPendingOccurrenceKey, type TaskOccurrence } from "../../refinement/refinement2d-logic";
import {
  deleteOccurrence,
  deleteSeries,
  saveOccurrenceEdit,
  setOccurrenceDone,
} from "../../refinement/refinement2d-service";
import {
  PerformanceSection,
  type PerformanceDestination,
} from "../performance/performance-section";
import { ProgressAcHub } from "../performance/progress-ac-hub";
import { BackupReminderCard } from "../refinement/slice-d-cards";
import { ExamGoalSection } from "../refinement/exam-goal";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { NextModuleSuggestion } from "../catalog/suggestion-card";
import { CardRow, useSectionParam } from "../hub";
import { HubSkeleton } from "../skeleton";
import { ContentArrival, ContentArrivalStack, useContentArrivalSignal } from "../content-arrival";
import { Icon } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { GlassSheet } from "../glass-sheet";
import { Screen } from "../screen";
import { TasksDay } from "./tasks-day";
import { GoalsSection } from "./goals-section";
import { TimerSection } from "./timer-section";
import { SessionsSection, type SessionInputLike } from "./sessions-section";
import { RemindersSection, type RemindersSettingsState } from "./reminders-section";
import { buildReminderEntries, dayOffsetOf } from "./reminders-logic";
import { readableDuration, repeatFocusMinutes } from "./sessions-logic";
import type { GoalInputLike } from "./goals-logic";
import { Segmented, type SegmentOption } from "../segmented";
import { TextField } from "../text-field";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const NONE = "__none__";

/** Deep-section header titles (Direction A): title = section. */
const PLANNING_SECTION_TITLES = {
  "exam-goal": "refinement.goalTitle",
  timer: "planning.timerTitle",
  agenda: "planning.agendaTitle",
  // Alias of agenda (same day surface); kept only so old
  // ?section=tasks deep links still land on it — there is no
  // separate Tarefas shortcut anymore (Gabriel, 2026-12-29).
  tasks: "planning.agendaTitle",
  goals: "planning.goalsTitle",
  sessions: "planning.sessionsTitle",
  reminders: "planning.remindersTitle",
  performance: "declutter.progressPrimary",
} as const;
const NUMERIC = "numeric" as const;

/** Labeled single-choice picker (segmented chips with check state). */
function Picker({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: SegmentOption<string>[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const styles = useLearningStyles();
  return (
    <View style={styles.actions}>
      <Text style={styles.label}>{label}</Text>
      <Segmented
        accessibilityLabel={label}
        options={options}
        value={selected}
        onChange={onSelect}
      />
    </View>
  );
}

export function PlanningScreen() {
  const { t } = useTranslation();
  const [showMore, setShowMore] = useState(false);
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const { section, open, close } = useSectionParam([
    "exam-goal",
    "timer",
    "agenda",
    "tasks",
    "goals",
    "sessions",
    "reminders",
    "performance",
  ] as const);
  const [data, setData] = useState<PlanningData | null>(null);
  const [performance, setPerformance] = useState<PerformanceData | null>(null);
  // Which Desempenho page is showing (null = summary). Owned here
  // so entry points that name a destination — the hub's Conquistas
  // card, Home's achievement notice (?destination=achievements) —
  // land straight on it instead of the summary (Gabriel,
  // 2026-12-27). Leaving the section clears the aux param, and
  // opening the summary explicitly resets this to null.
  const [performanceDestination, setPerformanceDestination] =
    useState<PerformanceDestination | null>(null);
  const routeParams = useLocalSearchParams<{ destination?: string; taskId?: string }>();
  const router = useRouter();
  // Buscar C+: taskId is one-shot — clear it after the Agenda
  // opens the task detail (child effects run first), so
  // returning to the Agenda later does not reopen it.
  useEffect(() => {
    if ((section === "agenda" || section === "tasks") && routeParams.taskId) {
      router.setParams({ taskId: undefined });
    }
  }, [section, routeParams.taskId, router]);
  useEffect(() => {
    if (section === "performance" && routeParams.destination === "achievements") {
      setPerformanceDestination("achievements");
    }
  }, [section, routeParams.destination]);
  const [loaded, setLoaded] = useState(false);
  // Pilot C4: fade only if the HubSkeleton was visible.
  const arrival = useContentArrivalSignal(!loaded);
  const [loadFailed, setLoadFailed] = useState(false);
  const runningRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const nowMsRef = useRef(nowMs);
  const [permission, setPermission] = useState<ReminderPermission>("undetermined");
  // Lembretes C: the real scheduled queue + the four sources'
  // settings, loaded on focus / section entry (never invented).
  const [scheduled, setScheduled] = useState<ScheduledReminder[] | null>(null);
  const [remindersLoading, setRemindersLoading] = useState(true);
  const [remindersSettings, setRemindersSettings] = useState<RemindersSettingsState>({
    intentionId: null,
    calendarAlertsOn: true,
    schoolHours: DEFAULT_SLICE7_SETTINGS.schoolHours,
    defaultOffset: "none",
  });
  const permissionRef = useRef(permission);
  permissionRef.current = permission;
  const advancingRef = useRef(false);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskSheetOpen, setTaskSheetOpen] = useState(false);
  const [taskMoreOpen, setTaskMoreOpen] = useState(false);
  const [taskPreset, setTaskPreset] = useState<
    "todayAnytime" | "todayTimed" | "tomorrow" | "noDate"
  >("todayAnytime");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskNotes, setTaskNotes] = useState("");
  const [taskSubjectId, setTaskSubjectId] = useState<string | null>(null);
  const [taskTopicId, setTaskTopicId] = useState<string | null>(null);
  const [taskDate, setTaskDate] = useState("");
  const [taskStart, setTaskStart] = useState("");
  const [taskEnd, setTaskEnd] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("normal");
  const [taskReminder, setTaskReminder] = useState<ReminderOffset>("none");
  // R2.16 recurrence form state.
  const [recurrenceFreq, setRecurrenceFreq] = useState<"none" | "daily" | "weekly" | "custom">(
    "none",
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState("1");
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<number[]>([]);
  const [recurrenceUntil, setRecurrenceUntil] = useState("");
  const [recurrenceCount, setRecurrenceCount] = useState("");
  const [editingOccurrence, setEditingOccurrence] = useState<{
    masterId: string;
    occurrenceKey: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    void loadPerformanceData()
      .then(setPerformance)
      .catch(() => undefined);
    let result: PlanningData | null;
    try {
      result = await loadPlanningData();
      setLoadFailed(false);
    } catch {
      // A DB error is not "no profile": keep any data already shown
      // and surface a retry instead of the create-profile empty state.
      setLoadFailed(true);
      setLoaded(true);
      return null;
    }
    setData(result);
    setLoaded(true);
    if (result) {
      setAnchorKey((current) => current ?? localDateKey(new Date(), result.timeZone));
    }
    return result;
  }, []);

  const loadScheduled = useCallback(async () => {
    const list = await scheduledReminders().catch(() => null);
    setScheduled(list);
    setRemindersLoading(false);
    return list;
  }, []);
  const loadRemindersSettings = useCallback(async () => {
    const [retention, calendarPrefs, slice7, defaultOffset] = await Promise.all([
      loadRetentionSettings().catch(() => null),
      loadCalendarAlertPrefs().catch(() => null),
      loadSlice7Settings().catch(() => null),
      loadTaskReminderDefault().catch(() => "none" as const),
    ]);
    setRemindersSettings((current) => ({
      intentionId: retention?.intentionId ?? current.intentionId,
      calendarAlertsOn: calendarPrefs?.enabled ?? current.calendarAlertsOn,
      schoolHours: slice7?.schoolHours ?? current.schoolHours,
      defaultOffset,
    }));
  }, []);
  // Reconcile every source with reality, then read the queue back.
  // Fresh performance first: the convite planner reads its settings
  // from there, so a just-changed moment must not sync stale.
  const refreshReminders = useCallback(async () => {
    await syncAllReminders().catch(() => undefined);
    const fresh = await loadPerformanceData().catch(() => null);
    if (fresh) {
      setPerformance(fresh);
      await syncRetentionNotification(fresh).catch(() => undefined);
    }
    return loadScheduled();
  }, [loadScheduled]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      void reminderPermission(t("planning.remindersTitle")).then(setPermission);
      void loadScheduled();
      // Also feeds the Agenda new-task default lead time.
      void loadRemindersSettings();
    }, [reload, t, loadScheduled, loadRemindersSettings]),
  );
  // Entering Lembretes: settings + a reconcile (permission may
  // have been granted in Android settings since the last visit),
  // then the queue as the device really holds it.
  useEffect(() => {
    if (section !== "reminders") return;
    void loadRemindersSettings();
    if (permissionRef.current === "granted") {
      void refreshReminders();
    } else {
      void loadScheduled();
    }
    // Entry only; permission changes re-enter through AppState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const profileId = data?.profileId ?? null;
  const lastProfileId = useRef<string | null>(null);
  useEffect(() => {
    if (!profileId || lastProfileId.current === profileId) return;
    const switched = lastProfileId.current !== null;
    lastProfileId.current = profileId;
    if (!switched) return;
    setEditingTaskId(null);
    setEditingOccurrence(null);
    setTaskSubjectId(null);
    setTaskTopicId(null);
    setAnchorKey(null);
    setMessage(null);
    setError(null);
  }, [profileId]);

  const sectionRef = useRef(section);
  sectionRef.current = section;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void reload();
      // Returning from Android settings must update Lembretes
      // without leaving and re-entering the section.
      void reminderPermission(t("planning.remindersTitle")).then((next) => {
        setPermission(next);
        if (sectionRef.current === "reminders") {
          void loadRemindersSettings();
          if (next === "granted") void refreshReminders();
          else void loadScheduled();
        }
      });
    });
    return () => subscription.remove();
  }, [reload, t, loadRemindersSettings, loadScheduled, refreshReminders]);

  const timerState = data?.timer ?? null;
  const timerRunning = timerState?.status === "running";

  useEffect(() => {
    if (!timerRunning || !timerState) return;
    // Perf: setNowMs re-renders this whole screen, so only the
    // timer section ticks state every second; the hub label state
    // updates every 30s. The 1s callback itself still checks phase
    // completion, so vibration/message/reload stay timely.
    const interval = setInterval(() => {
      const now = Date.now();
      if (section === "timer" || now - nowMsRef.current >= 30000) {
        nowMsRef.current = now;
        setNowMs(now);
      }
      const remaining = timerRemainingMs(timerState, now);
      if (remaining !== null && remaining <= 0 && !advancingRef.current) {
        advancingRef.current = true;
        Vibration.vibrate([0, 300, 200, 300]);
        setMessage(
          timerState.phase === "focus"
            ? t("planning.phaseDoneFocus")
            : t("planning.phaseDoneBreak"),
        );
        void reload().finally(() => {
          advancingRef.current = false;
        });
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning, timerState, reload, t, section]);

  const run = async (action: () => Promise<string | null>) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const resultMessage = await action();
      await reload();
      if (resultMessage) setMessage(resultMessage);
    } catch {
      setError(t("planning.error"));
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  };

  if (!loaded || !data) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={section ? t(PLANNING_SECTION_TITLES[section]) : t("declutter.progressTitle")}
        subtitle={section ? undefined : t("declutter.progressSubtitle")}
        backAction={section ? { label: t("hub.backToHub"), onPress: close } : undefined}
      >
        {loaded && loadFailed ? (
          <ContentArrival signal={arrival}>
            <EmptyState
              icon="alert-circle-outline"
              title={t("planning.error")}
              body={t("planning.noProfileBody")}
              actionLabel={t("practice.modes.retry")}
              onAction={() => void reload()}
            />
          </ContentArrival>
        ) : loaded ? (
          <ContentArrival signal={arrival}>
            <EmptyState
              icon="account-plus"
              title={t("planning.noProfileTitle")}
              body={t("planning.noProfileBody")}
            />
          </ContentArrival>
        ) : (
          <HubSkeleton />
        )}
      </Screen>
    );
  }

  const tz = data.timeZone;
  const timer = data.timer;
  const subjectName = (id: string | null) =>
    data.subjects.find((s) => s.id === id)?.name ?? t("planning.noSubject");
  const subjectOptions = [
    { value: NONE, label: t("planning.noSubject") },
    ...data.subjects.map((s) => ({ value: s.id, label: s.name, icon: profileSubjectIcon(s) })),
  ];
  const topicOptionsFor = (subjectId: string | null) => [
    { value: NONE, label: t("planning.noTopic") },
    ...data.topics
      .filter((topic) => topic.subjectId === subjectId)
      .map((topic) => ({
        value: topic.id,
        label: topic.name,
        icon: profileModuleIcon(subjectName(subjectId), topic.name),
      })),
  ];
  const pick = (setter: (id: string | null) => void) => (value: string) =>
    setter(value === NONE ? null : value);
  const formatDay = (key: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: "2-digit" }).format(
      new Date(`${key}T12:00:00`),
    );
  const anchor = anchorKey ?? localDateKey(new Date(), tz);
  const clockMs =
    timer.mode === "pomodoro"
      ? (timerRemainingMs(timer, nowMs) ?? 0)
      : timerElapsedMs(timer, nowMs);
  const statusLabel =
    timer.status === "running"
      ? t("planning.timerRunning")
      : timer.status === "paused"
        ? t("planning.timerPaused")
        : t("planning.timerIdle");

  const resetTaskForm = () => {
    setEditingTaskId(null);
    setTaskTitle("");
    setTaskNotes("");
    setTaskSubjectId(null);
    setTaskTopicId(null);
    setTaskDate("");
    setTaskStart("");
    setTaskEnd("");
    setTaskDueDate("");
    setTaskPriority("normal");
    setTaskReminder("none");
    setRecurrenceFreq("none");
    setRecurrenceInterval("1");
    setRecurrenceWeekdays([]);
    setRecurrenceUntil("");
    setRecurrenceCount("");
    setEditingOccurrence(null);
  };
  const editTask = (task: Task, occurrence?: TaskOccurrence) => {
    // Editing one occurrence of a series materializes an override;
    // editing the master edits the whole series.
    setEditingOccurrence(
      occurrence?.isRecurring && occurrence.occurrenceKey
        ? { masterId: occurrence.masterId, occurrenceKey: occurrence.occurrenceKey }
        : null,
    );
    setEditingTaskId(occurrence?.isRecurring ? null : task.id);
    setTaskTitle(task.title);
    setTaskNotes(task.description ?? "");
    setTaskSubjectId(task.subjectId);
    setTaskTopicId(task.topicId);
    if (task.startsAt && task.endsAt) {
      setTaskDate(isoToLocalInputs(task.startsAt, tz).dateKey);
      setTaskStart(isoToLocalInputs(task.startsAt, tz).time);
      setTaskEnd(isoToLocalInputs(task.endsAt, tz).time);
    } else {
      setTaskDate("");
      setTaskStart("");
      setTaskEnd("");
    }
    setTaskDueDate(task.dueAt ? isoToLocalInputs(task.dueAt, tz).dateKey : "");
    setTaskPriority(task.priority);
    setTaskReminder(reminderOffsetFor(task));
    if (task.recurrence && !occurrence?.isRecurring) {
      setRecurrenceFreq(task.recurrence.freq);
      setRecurrenceInterval(String(task.recurrence.interval));
      setRecurrenceWeekdays(task.recurrence.weekdays);
      setRecurrenceUntil(task.recurrence.untilKey ?? "");
      setRecurrenceCount(task.recurrence.count ? String(task.recurrence.count) : "");
    } else if (occurrence?.isRecurring) {
      const master = data.tasks.find((entry) => entry.id === occurrence.masterId);
      setRecurrenceFreq(master?.recurrence?.freq ?? "none");
      setRecurrenceWeekdays(master?.recurrence?.weekdays ?? []);
    } else {
      setRecurrenceFreq("none");
      setRecurrenceWeekdays([]);
      setRecurrenceUntil("");
      setRecurrenceCount("");
      setRecurrenceInterval("1");
    }
    // Editing opens the quick drawer with every field visible.
    setTaskMoreOpen(true);
    setTaskSheetOpen(true);
  };

  const buildRecurrenceRule = (anchorIso: string | null): RecurrenceRule | null => {
    if (recurrenceFreq === "none" || editingOccurrence) return null;
    const interval = parsePositiveInt(recurrenceInterval, 52) ?? 1;
    const anchorWeekday = anchorIso
      ? weekdayOfDateKey(localDateKey(new Date(anchorIso), tz))
      : weekdayOfDateKey(localDateKey(new Date(), tz));
    const weekdays =
      recurrenceFreq === "daily"
        ? []
        : recurrenceWeekdays.length > 0
          ? [...recurrenceWeekdays].sort((a, b) => a - b)
          : [anchorWeekday];
    const existing = editingTaskId
      ? data.tasks.find((entry) => entry.id === editingTaskId)?.recurrence
      : null;
    return {
      freq: recurrenceFreq,
      interval,
      weekdays,
      untilKey: recurrenceUntil.trim() || null,
      count: parsePositiveInt(recurrenceCount, 1000),
      exceptions: existing?.exceptions ?? [],
    };
  };
  const submitTask = () =>
    run(async () => {
      let startsAt: string | null = null;
      let endsAt: string | null = null;
      if (taskDate.trim() !== "" || taskStart.trim() !== "" || taskEnd.trim() !== "") {
        startsAt = localInputToIso(taskDate, taskStart, tz);
        endsAt = localInputToIso(taskDate, taskEnd, tz);
        if (!startsAt || !endsAt || endsAt <= startsAt) {
          setError(t("planning.invalidTask"));
          return null;
        }
      }
      let dueAt: string | null = null;
      if (taskDueDate.trim() !== "") {
        dueAt = localInputToIso(taskDueDate, "23:59", tz);
        if (!dueAt) {
          setError(t("planning.invalidTask"));
          return null;
        }
      }
      if (taskTitle.trim() === "") {
        setError(t("planning.invalidTask"));
        return null;
      }
      const fields = {
        title: taskTitle,
        description: taskNotes.trim() === "" ? null : taskNotes.trim(),
        subjectId: taskSubjectId,
        topicId: taskTopicId,
        startsAt,
        endsAt,
        dueAt,
        reminderAt: reminderAtFor(startsAt ?? dueAt, taskReminder),
        priority: taskPriority,
      };
      if (editingOccurrence) {
        await saveOccurrenceEdit(
          editingOccurrence.masterId,
          editingOccurrence.occurrenceKey,
          fields,
          tz,
        );
        await syncAllReminders().catch(() => undefined);
      } else {
        await saveTask(
          { ...fields, recurrence: buildRecurrenceRule(startsAt ?? dueAt) },
          editingTaskId ?? undefined,
        );
      }
      resetTaskForm();
      setTaskSheetOpen(false);
      void loadScheduled();
      return t("planning.saved");
    });

  // Metas A+: hero/tile action opens Focus with what is left of
  // the goal (one-off duration snapshot; saved Pomodoro config
  // untouched) or Fixação with the remaining count filtered.
  const startGoalFocus = (goal: Goal, minutes: number | null) => {
    if (timer.status === "idle") {
      void run(async () => {
        await configureIdleTimer({
          mode: "pomodoro",
          subjectId: goal.subjectId,
          topicId: null,
          ...(minutes !== null ? { focusMinutes: minutes } : {}),
        });
        return null;
      });
    }
    open("timer");
  };
  const startGoalPractice = (goal: Goal, count: number) => {
    router.navigate({
      pathname: "/practice",
      params: {
        section: "fixation",
        count: String(Math.min(60, Math.max(1, count))),
        nonce: String(Date.now()),
        ...(goal.subjectId ? { moduleSubjectId: goal.subjectId } : {}),
      },
    });
  };
  const saveGoalFromSection = async (input: GoalInputLike, existingId?: string) => {
    await run(async () => {
      await saveGoal(input, existingId);
      return t("planning.saved");
    });
  };
  const deleteGoalFromSection = async (goal: Goal) => {
    await run(async () => {
      await deleteGoal(goal.id);
      return t("planning.deleted");
    });
  };

  // Sessões C: manual/correct/delete from the drawers; feedback
  // renders inside the section, near the bar. Returning false
  // keeps the drawer open with its own error line.
  const saveManualSession = async (input: SessionInputLike): Promise<boolean> => {
    let ok = false;
    await run(async () => {
      await addManualSession(input);
      ok = true;
      return t("sessionsUi.recorded", {
        duration: readableDuration(input.durationMinutes * 60, t("planning.minutesUnit")),
      });
    });
    return ok;
  };
  const correctSession = async (sessionId: string, input: SessionInputLike): Promise<boolean> => {
    let ok = false;
    await run(async () => {
      await updateSession(sessionId, input);
      ok = true;
      return t("sessionsUi.corrected");
    });
    return ok;
  };
  const deleteSessionFromSection = async (session: StudySession) => {
    await run(async () => {
      await deleteSession(session.id);
      return t("planning.deleted");
    });
  };
  // Estudar de novo: Timer prepared with the session's subject,
  // topic and duration (free repeats as free); a running/paused
  // timer is never reconfigured — the section offers Voltar.
  const studyAgain = (session: StudySession) => {
    if (timer.status === "idle") {
      void run(async () => {
        await configureIdleTimer({
          mode: session.kind === "free" ? "free" : "pomodoro",
          subjectId: session.subjectId,
          topicId: session.topicId,
          ...(session.kind === "free" ? {} : { focusMinutes: repeatFocusMinutes(session) }),
        });
        return null;
      });
    }
    open("timer");
  };
  // First focus from the empty state: configure + start in one
  // tap, landing on the Timer already running.
  const startFirstFocus = (subjectId: string | null, minutes: number | null) => {
    if (timer.status === "idle") {
      void run(async () => {
        await configureIdleTimer({
          mode: minutes === null ? "free" : "pomodoro",
          subjectId,
          topicId: null,
          ...(minutes === null ? {} : { focusMinutes: minutes }),
        });
        await startOrResumeTimer();
        setNowMs(Date.now());
        return null;
      });
    }
    open("timer");
  };

  // Lembretes C handlers: every adjustment saves through the same
  // service its home screen uses (single source of truth), then
  // reconciles and reads the queue back. Feedback stays in-section.
  const remindersAction = async (action: () => Promise<string | null>) => {
    setError(null);
    try {
      const feedback = await action();
      if (feedback) setMessage(feedback);
    } catch {
      setError(t("planning.error"));
    }
  };
  const enableReminders = (moment: IntentionId) =>
    void remindersAction(async () => {
      const current = await loadRetentionSettings();
      await saveRetentionSettings({ ...current, intentionId: moment });
      setRemindersSettings((state) => ({ ...state, intentionId: moment }));
      await requestReminderPermission(t("planning.remindersTitle"));
      const next = await reminderPermission(t("planning.remindersTitle"));
      setPermission(next);
      if (next !== "granted") return t("remindersUi.deniedFeedback");
      const list = await refreshReminders();
      return list?.some((entry) => entry.identifier.startsWith("retention-"))
        ? t("remindersUi.enabledFeedback")
        : t("remindersUi.enabledNoConviteFeedback");
    });
  const testReminder = () =>
    void remindersAction(async () => {
      const sent = await sendTestReminder(
        t("planning.remindersTitle"),
        t("remindersUi.testNotifTitle"),
        t("remindersUi.testNotifBody"),
      );
      return sent ? t("remindersUi.testSent") : t("remindersUi.testFailed");
    });
  const changeIntention = (id: IntentionId) =>
    void remindersAction(async () => {
      const current = await loadRetentionSettings();
      await saveRetentionSettings({ ...current, intentionId: id });
      setRemindersSettings((state) => ({ ...state, intentionId: id }));
      await refreshReminders();
      return t("remindersUi.savedFeedback");
    });
  const changeDefaultOffset = (offset: ReminderOffset) =>
    void remindersAction(async () => {
      await saveTaskReminderDefault(offset);
      setRemindersSettings((state) => ({ ...state, defaultOffset: offset }));
      return t("remindersUi.savedFeedback");
    });
  const toggleCalendarAlerts = (on: boolean) =>
    void remindersAction(async () => {
      const prefs = await loadCalendarAlertPrefs();
      saveCalendarAlertPrefs({ ...prefs, enabled: on });
      setRemindersSettings((state) => ({ ...state, calendarAlertsOn: on }));
      await refreshReminders();
      return t("remindersUi.savedFeedback");
    });
  const changeSchoolHours = (schoolHours: SchoolHours) =>
    void remindersAction(async () => {
      const current = await loadSlice7Settings();
      await saveSlice7Settings({ ...current, schoolHours });
      setRemindersSettings((state) => ({ ...state, schoolHours }));
      await refreshReminders();
      return t("remindersUi.savedFeedback");
    });

  const ui = StyleSheet.create({
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    heroTitle: {
      color: theme.areas.planning.onContainer,
      fontSize: typography.heading,
      fontWeight: "700",
    },
    notice: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    // Row text must shrink/wrap beside the icon, never push past
    // the card edge at large font scales.
    noticeText: { flex: 1 },
    // Progresso A+C: planning tools as one thin row of real
    // >=48dp targets under the milestone, not four equal rows.
    toolsRow: { flexDirection: "row", gap: theme.spacing.sm },
    tool: {
      flex: 1,
      minWidth: 0,
      minHeight: 52,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
      paddingHorizontal: 4,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      backgroundColor: theme.colors.surfaceContainerLow,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.effects.translucent
        ? theme.colors.glassBorder
        : theme.colors.outlineVariant,
    },
    toolText: {
      color: theme.colors.onSurface,
      fontSize: typography.caption + 1,
      fontWeight: "700",
      textAlign: "center",
    },
  });

  const confirmDelete = (body: string, onConfirm: () => Promise<void>) => {
    Alert.alert(t("planning.delete"), body, [
      { text: t("ui.cancel") },
      { text: t("planning.delete"), onPress: () => void onConfirm() },
    ]);
  };

  // C+ day surface callbacks: same occurrence/series semantics
  // the giant cards had, now behind compact rows + detail drawer.
  const toggleTaskDone = (task: Task, occurrence?: TaskOccurrence) => {
    const done = task.status === "done";
    void run(async () => {
      if (occurrence?.isRecurring && occurrence.occurrenceKey) {
        await setOccurrenceDone(occurrence.masterId, occurrence.occurrenceKey, !done, tz);
        await syncAllReminders().catch(() => undefined);
      } else if (task.recurrence && !done) {
        const key = nextPendingOccurrenceKey(data.tasks, task, tz, localDateKey(new Date(), tz));
        if (key) {
          await setOccurrenceDone(task.id, key, true, tz);
          await syncAllReminders().catch(() => undefined);
        }
      } else {
        await setTaskDone(task.id, !done);
      }
      return null;
    });
  };
  const chooseEditTask = (task: Task, occurrence?: TaskOccurrence) => {
    const master = occurrence ? data.tasks.find((entry) => entry.id === occurrence.masterId) : task;
    if (occurrence?.isRecurring && master) {
      Alert.alert(t("refinement2d.recurrenceEditTitle"), task.title, [
        { text: t("ui.cancel") },
        {
          text: t("refinement2d.recurrenceEditOccurrence"),
          onPress: () => editTask(task, occurrence),
        },
        {
          text: t("refinement2d.recurrenceEditSeries"),
          onPress: () => editTask(master),
        },
      ]);
    } else {
      editTask(task);
    }
  };
  const chooseDeleteTask = (task: Task, occurrence?: TaskOccurrence) => {
    if (occurrence?.isRecurring && occurrence.occurrenceKey) {
      Alert.alert(t("planning.delete"), task.title, [
        { text: t("ui.cancel") },
        {
          text: t("refinement2d.recurrenceDeleteOccurrence"),
          onPress: () =>
            void run(async () => {
              await deleteOccurrence(occurrence.masterId, occurrence.occurrenceKey as string);
              await syncAllReminders().catch(() => undefined);
              return t("planning.deleted");
            }),
        },
        {
          text: t("refinement2d.recurrenceDeleteSeries"),
          onPress: () =>
            void run(async () => {
              await deleteSeries(occurrence.masterId);
              await syncAllReminders().catch(() => undefined);
              return t("planning.deleted");
            }),
        },
      ]);
    } else if (task.recurrence) {
      confirmDelete(task.title, () =>
        run(async () => {
          await deleteSeries(task.id);
          await syncAllReminders().catch(() => undefined);
          return t("planning.deleted");
        }),
      );
    } else {
      confirmDelete(task.title, () =>
        run(async () => {
          await deleteTask(task.id);
          return t("planning.deleted");
        }),
      );
    }
  };
  // Quick create: title + preset only; the preset writes the same
  // date/time fields the full form edits in "Mais opções".
  const applyTaskPreset = (preset: "todayAnytime" | "todayTimed" | "tomorrow" | "noDate") => {
    setTaskPreset(preset);
    const todayKey = localDateKey(new Date(), tz);
    if (preset === "todayAnytime") {
      setTaskDate("");
      setTaskStart("");
      setTaskEnd("");
      setTaskDueDate(todayKey);
    } else if (preset === "todayTimed") {
      const now = new Date();
      const startHour = Math.min(22, now.getHours() + 1);
      setTaskDate(todayKey);
      setTaskStart(`${String(startHour).padStart(2, "0")}:00`);
      setTaskEnd(`${String(startHour + 1).padStart(2, "0")}:00`);
      setTaskDueDate("");
      setTaskMoreOpen(true);
    } else if (preset === "tomorrow") {
      setTaskDate("");
      setTaskStart("");
      setTaskEnd("");
      setTaskDueDate(addDaysToDateKey(todayKey, 1));
    } else {
      setTaskDate("");
      setTaskStart("");
      setTaskEnd("");
      setTaskDueDate("");
    }
  };
  const openNewTask = () => {
    resetTaskForm();
    setTaskMoreOpen(false);
    applyTaskPreset("todayAnytime");
    // Lembretes C: the chosen default lead time pre-marks new
    // tasks (existing tasks keep theirs).
    setTaskReminder(remindersSettings.defaultOffset);
    setTaskSheetOpen(true);
  };
  // Lembretes C "+ Tarefa": same Agenda drawer, timed preset and
  // the reminder already marked (15 min unless a default is set),
  // so a reminder is born from a task — no parallel model.
  const openNewTaskWithReminder = () => {
    resetTaskForm();
    applyTaskPreset("todayTimed");
    setTaskReminder(
      remindersSettings.defaultOffset !== "none" ? remindersSettings.defaultOffset : "15m",
    );
    setTaskSheetOpen(true);
  };
  // Hero Começar: focus on the task — configure the idle timer
  // with its subject/topic and land on the timer section.
  const startTaskFocus = (task: Task) => {
    if (timer.status === "idle") {
      void run(async () => {
        await configureIdleTimer({
          mode: timer.mode,
          subjectId: task.subjectId,
          topicId: task.topicId,
        });
        return null;
      });
    }
    open("timer");
  };

  const pendingTasks = data.tasks.filter((task) => task.status !== "done").length;
  // Lembretes C hub meta: the next real alert, not just "ativados".
  const nextReminder = buildReminderEntries(scheduled ?? [], data.tasks, Date.now(), tz)[0];
  const remindersHubMeta =
    permission === "denied"
      ? t("remindersUi.hubDenied")
      : permission === "undetermined"
        ? t("remindersUi.hubOff")
        : nextReminder
          ? dayOffsetOf(nextReminder.dateKey, localDateKey(new Date(), tz)) === 0
            ? t("remindersUi.hubNextToday", { time: nextReminder.time })
            : dayOffsetOf(nextReminder.dateKey, localDateKey(new Date(), tz)) === 1
              ? t("remindersUi.hubNextTomorrow", { time: nextReminder.time })
              : t("remindersUi.hubNextDay", {
                  day: formatDay(nextReminder.dateKey),
                  time: nextReminder.time,
                })
          : t("remindersUi.hubNone");
  const timerMeta = `${statusLabel} · ${formatClock(clockMs)}`;
  const tasksMeta = t("planning.pendingCount", { count: pendingTasks });
  const goalsMeta = t("planning.goalsCount", { count: data.goals.length });
  // Quick drawer: title + presets first, every other field in
  // "Mais opções" (editing opens it expanded). Same fields and
  // submit path as the old always-open form.
  const taskFormSheet = (
    <GlassSheet
      visible={taskSheetOpen}
      onClose={() => setTaskSheetOpen(false)}
      closeLabel={t("ui.close")}
    >
      <ScrollView contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}>
        <Text style={ui.heroTitle}>
          {editingTaskId || editingOccurrence ? t("planning.editTask") : t("planning.newTask")}
        </Text>
        <TextField
          label={t("planning.taskTitle")}
          icon="format-title"
          value={taskTitle}
          onChangeText={setTaskTitle}
          placeholder={t("planning.taskTitle")}
        />
        {!editingTaskId && !editingOccurrence ? (
          <View style={ui.chips}>
            {(
              [
                { value: "todayAnytime", label: t("declutter.tasksPresetTodayAnytime") },
                { value: "todayTimed", label: t("declutter.tasksPresetTodayTimed") },
                { value: "tomorrow", label: t("declutter.tasksPresetTomorrow") },
                { value: "noDate", label: t("declutter.tasksPresetNoDate") },
              ] as const
            ).map((preset) => (
              <Chip
                key={preset.value}
                label={preset.label}
                selected={taskPreset === preset.value}
                onPress={() => applyTaskPreset(preset.value)}
              />
            ))}
          </View>
        ) : null}
        <Pressable
          onPress={() => setTaskMoreOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: taskMoreOpen }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.xs,
            minHeight: 48,
          }}
        >
          <Text style={styles.label}>{t("declutter.tasksMoreOptions")}</Text>
          <AccordionChevron expanded={taskMoreOpen} />
        </Pressable>
        <AccordionReveal
          expanded={taskMoreOpen}
          keepMounted
          spacing={theme.spacing.md}
          contentStyle={{ gap: theme.spacing.md }}
        >
          <>
            <TextField
              label={t("planning.taskNotes")}
              icon="note-text-outline"
              value={taskNotes}
              onChangeText={setTaskNotes}
              placeholder={t("planning.taskNotes")}
              multiline
            />
            <Picker
              label={t("planning.subject")}
              options={subjectOptions}
              selected={taskSubjectId ?? NONE}
              onSelect={(v) => {
                pick(setTaskSubjectId)(v);
                setTaskTopicId(null);
              }}
            />
            {taskSubjectId ? (
              <Picker
                label={t("planning.topic")}
                options={topicOptionsFor(taskSubjectId)}
                selected={taskTopicId ?? NONE}
                onSelect={pick(setTaskTopicId)}
              />
            ) : null}
            <TextField
              label={t("planning.date")}
              helper={t("planning.scheduleHint")}
              icon="calendar-outline"
              value={taskDate}
              onChangeText={setTaskDate}
              placeholder={t("planning.date")}
            />
            <TextField
              label={t("planning.startTime")}
              icon="clock-start"
              value={taskStart}
              onChangeText={setTaskStart}
              placeholder={t("planning.startTime")}
            />
            <TextField
              label={t("planning.endTime")}
              icon="clock-end"
              value={taskEnd}
              onChangeText={setTaskEnd}
              placeholder={t("planning.endTime")}
            />
            <TextField
              label={t("planning.dueDate")}
              icon="calendar-alert-outline"
              value={taskDueDate}
              onChangeText={setTaskDueDate}
              placeholder={t("planning.dueDate")}
            />
            <Picker
              label={t("planning.priority")}
              options={[
                { value: "low", label: t("planning.priorityLow"), icon: "flag-outline" },
                {
                  value: "normal",
                  label: t("planning.priorityNormal"),
                  icon: "flag-outline",
                },
                { value: "high", label: t("planning.priorityHigh"), icon: "flag" },
              ]}
              selected={taskPriority}
              onSelect={(v) => setTaskPriority(v as TaskPriority)}
            />
            <Picker
              label={t("planning.reminder")}
              options={[
                {
                  value: "none",
                  label: t("planning.reminderNone"),
                  icon: "bell-off-outline",
                },
                {
                  value: "atStart",
                  label: t("planning.reminderAtStart"),
                  icon: "bell-outline",
                },
                { value: "15m", label: t("planning.reminder15"), icon: "bell-outline" },
                { value: "1h", label: t("planning.reminder60"), icon: "bell-outline" },
                { value: "1d", label: t("planning.reminderDay"), icon: "bell-outline" },
              ]}
              selected={taskReminder}
              onSelect={(v) => setTaskReminder(v as ReminderOffset)}
            />
            {editingOccurrence ? (
              <View style={ui.chips}>
                <Chip
                  icon="calendar-sync-outline"
                  tone="primary"
                  label={t("refinement2d.recurrenceEditingOccurrence")}
                />
              </View>
            ) : (
              <>
                <Picker
                  label={t("refinement2d.recurrenceTitle")}
                  options={[
                    {
                      value: "none",
                      label: t("refinement2d.recurrenceNone"),
                      icon: "calendar-blank-outline",
                    },
                    {
                      value: "daily",
                      label: t("refinement2d.recurrenceDaily"),
                      icon: "calendar-sync-outline",
                    },
                    {
                      value: "weekly",
                      label: t("refinement2d.recurrenceWeekly"),
                      icon: "calendar-week-outline",
                    },
                    {
                      value: "custom",
                      label: t("refinement2d.recurrenceCustom"),
                      icon: "calendar-multiselect-outline",
                    },
                  ]}
                  selected={recurrenceFreq}
                  onSelect={(v) => setRecurrenceFreq(v as "none" | "daily" | "weekly" | "custom")}
                />
                {recurrenceFreq !== "none" ? (
                  <>
                    <Text style={styles.body}>{t("refinement2d.recurrenceHint")}</Text>
                    {recurrenceFreq !== "daily" ? (
                      <View style={ui.chips}>
                        {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                          <Chip
                            key={day}
                            label={new Intl.DateTimeFormat(locale, {
                              weekday: "short",
                              timeZone: "UTC",
                            }).format(new Date(Date.UTC(2026, 11, 20 + day)))}
                            selected={recurrenceWeekdays.includes(day)}
                            onPress={() =>
                              setRecurrenceWeekdays((current) =>
                                current.includes(day)
                                  ? current.filter((entry) => entry !== day)
                                  : [...current, day],
                              )
                            }
                          />
                        ))}
                      </View>
                    ) : null}
                    <TextField
                      label={t("refinement2d.recurrenceInterval")}
                      icon="repeat"
                      value={recurrenceInterval}
                      onChangeText={setRecurrenceInterval}
                      placeholder="1"
                      keyboardType={NUMERIC}
                    />
                    <TextField
                      label={t("refinement2d.recurrenceUntil")}
                      helper={t("planning.scheduleHint")}
                      icon="calendar-end-outline"
                      value={recurrenceUntil}
                      onChangeText={setRecurrenceUntil}
                      placeholder={t("refinement2d.recurrenceUntil")}
                    />
                    <TextField
                      label={t("refinement2d.recurrenceCount")}
                      icon="counter"
                      value={recurrenceCount}
                      onChangeText={setRecurrenceCount}
                      placeholder={t("refinement2d.recurrenceCount")}
                      keyboardType={NUMERIC}
                    />
                  </>
                ) : null}
              </>
            )}
          </>
        </AccordionReveal>
        <AppButton
          label={t("planning.saveTask")}
          icon="content-save-outline"
          variant="primary"
          onPress={() => void submitTask()}
        />
        {editingTaskId || editingOccurrence ? (
          <AppButton
            label={t("planning.cancelEdit")}
            icon="close"
            variant="ghost"
            onPress={() => {
              resetTaskForm();
              setTaskSheetOpen(false);
            }}
          />
        ) : null}
      </ScrollView>
    </GlassSheet>
  );

  return (
    <Screen
      transitionKey={section ?? "hub"}
      title={section ? t(PLANNING_SECTION_TITLES[section]) : t("declutter.progressTitle")}
      subtitle={section ? undefined : t("declutter.progressSubtitle")}
      backAction={section ? { label: t("hub.backToHub"), onPress: close } : undefined}
    >
      <View style={section === null ? styles.sectionStack : styles.sections}>
        {message && section !== "timer" && section !== "sessions" && section !== "reminders" ? (
          <View style={ui.notice}>
            <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
            <Text style={[styles.success, ui.noticeText]}>{message}</Text>
          </View>
        ) : null}
        {error && section !== "timer" && section !== "sessions" && section !== "reminders" ? (
          <View style={ui.notice}>
            <Icon name="alert-circle-outline" size={22} color={theme.colors.error} />
            <Text style={[styles.error, ui.noticeText]} accessibilityLiveRegion="polite">
              {error}
            </Text>
          </View>
        ) : null}

        {section === null ? (
          <ContentArrivalStack signal={arrival} gap={24}>
            {/* Progresso A+C (Gabriel approved the mix 2026-12-27):
                corrective hero + week + level/achievements +
                milestone; tools in one thin row below. */}
            <ProgressAcHub
              performance={performance}
              onOpenPerformance={() => {
                setPerformanceDestination(null);
                open("performance");
              }}
              onOpenAchievements={() => {
                setPerformanceDestination("achievements");
                open("performance");
              }}
            />
            <View style={ui.toolsRow}>
              {(
                [
                  {
                    // Agenda and Tarefas are the same day surface
                    // (C+), so they share one shortcut carrying
                    // both metas (Gabriel, 2026-12-29).
                    section: "agenda",
                    icon: "calendar-month-outline",
                    title: t("planning.agendaTitle"),
                    meta: `${formatDay(anchor)} · ${tasksMeta}`,
                  },
                  {
                    section: "timer",
                    icon: "timer-outline",
                    title: t("planning.timerTitle"),
                    meta: timerMeta,
                  },
                  {
                    section: "goals",
                    icon: "target",
                    title: t("planning.goalsTitle"),
                    meta: goalsMeta,
                  },
                ] as const
              ).map((tool) => (
                <Pressable
                  key={tool.section}
                  onPress={() => open(tool.section)}
                  accessibilityRole="button"
                  accessibilityLabel={[tool.title, tool.meta].join(". ")}
                  style={({ pressed }) => [ui.tool, pressed ? { opacity: 0.75 } : null]}
                >
                  <Icon name={tool.icon} size={20} color={theme.colors.onSurfaceMuted} />
                  <Text style={ui.toolText} numberOfLines={2}>
                    {tool.title}
                  </Text>
                </Pressable>
              ))}
            </View>
            {/* Everything else behind a discreet "Mais" toggle. */}
            <AppButton
              label={showMore ? t("ui.showLess") : t("declutter.more")}
              icon="chevron-down"
              expanded={showMore}
              variant="ghost"
              onPress={() => setShowMore((current) => !current)}
            />
            <AccordionReveal
              expanded={showMore}
              spacing={theme.spacing.md}
              contentStyle={{ gap: theme.spacing.md }}
            >
              <>
                <BackupReminderCard />
                <NextModuleSuggestion
                  subjects={data.subjects}
                  topics={data.topics}
                  variant="planning"
                />
                <CardRow>
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.practice}
                    icon="history"
                    title={t("planning.sessionsTitle")}
                    subtitle={t("sessionsUi.subtitle")}
                    meta={
                      data.todaySessions === 0
                        ? t("sessionsUi.hubMetaEmpty")
                        : t("sessionsUi.hubMeta", {
                            duration: readableDuration(
                              data.todayMinutes * 60,
                              t("planning.minutesUnit"),
                            ),
                            sessions: t("sessionsUi.sessionsCount", {
                              count: data.todaySessions,
                            }),
                          })
                    }
                    onPress={() => open("sessions")}
                  />
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.settings}
                    icon="bell-outline"
                    title={t("planning.remindersTitle")}
                    subtitle={t("remindersUi.subtitle")}
                    meta={remindersHubMeta}
                    onPress={() => open("reminders")}
                  />
                </CardRow>
                <CardRow>
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.ai}
                    icon="target"
                    title={t("refinement.goalTitle")}
                    subtitle={t("refinement.goalSubtitle")}
                    onPress={() => open("exam-goal")}
                  />
                </CardRow>
              </>
            </AccordionReveal>
          </ContentArrivalStack>
        ) : (
          <ContentArrivalStack signal={arrival} gap={theme.spacing.md}>
            {section === "timer" ? (
              <TimerSection
                timer={timer}
                savedConfig={data.pomodoroConfig}
                subjects={data.subjects}
                topics={data.topics}
                sessions={data.sessions}
                goals={data.goals}
                goalProgress={data.goalProgress}
                todayMinutes={data.todayMinutes}
                weekMinutes={data.weekMinutes}
                timeZone={tz}
                nowMs={nowMs}
                permission={permission}
                busy={busy}
                feedback={{ message, error }}
                onSelectPreset={(minutes) => {
                  // Presets only select; the fixed bar starts.
                  // A minute preset is the saved rhythm from now
                  // on; Livre only switches the idle mode.
                  void run(async () => {
                    if (minutes === null) {
                      await configureIdleTimer({
                        mode: "free",
                        subjectId: timer.subjectId,
                        topicId: timer.topicId,
                      });
                    } else {
                      await savePomodoroConfig({
                        ...data.pomodoroConfig,
                        focusMinutes: minutes,
                      });
                      if (timer.mode !== "pomodoro") {
                        await configureIdleTimer({
                          mode: "pomodoro",
                          subjectId: timer.subjectId,
                          topicId: timer.topicId,
                        });
                      }
                    }
                    return null;
                  });
                }}
                onConfigureSubject={(subjectId, topicId) => {
                  void run(async () => {
                    await configureIdleTimer({
                      mode: timer.mode,
                      subjectId,
                      topicId,
                      // Changing subject never wipes a focus
                      // Metas/Agenda prepared (one-off snapshot).
                      ...(timer.config.focusMinutes !== data.pomodoroConfig.focusMinutes
                        ? { focusMinutes: timer.config.focusMinutes }
                        : {}),
                    });
                    return null;
                  });
                }}
                onStart={() =>
                  void run(async () => {
                    await startOrResumeTimer();
                    setNowMs(Date.now());
                    return null;
                  })
                }
                onPause={() =>
                  void run(async () => {
                    await pauseCurrentTimer();
                    return null;
                  })
                }
                onResume={() =>
                  void run(async () => {
                    await startOrResumeTimer();
                    setNowMs(Date.now());
                    return null;
                  })
                }
                onFinish={() =>
                  void run(async () => {
                    const result = await finishCurrentTimer();
                    return result.recordedMinutes !== null
                      ? t("planning.sessionRecorded", { minutes: result.recordedMinutes })
                      : t("timerUi.nothingRecorded");
                  })
                }
                onReset={() =>
                  void run(async () => {
                    await resetCurrentTimer();
                    return t("timerUi.restarted");
                  })
                }
                onSaveConfig={(config, mode) => {
                  void run(async () => {
                    await savePomodoroConfig(config);
                    if (timer.status === "idle" && mode !== timer.mode) {
                      await configureIdleTimer({
                        mode,
                        subjectId: timer.subjectId,
                        topicId: timer.topicId,
                      });
                    }
                    return timer.status === "idle"
                      ? t("planning.configSaved")
                      : t("timerUi.configSavedNext");
                  });
                }}
                onFocusTotal={() => useUiStore.getState().setFocusMode(true)}
                onOpenSessions={() => open("sessions")}
                onOpenGoals={() => open("goals")}
                onRequestPermission={() =>
                  void (async () => {
                    const result = await requestReminderPermission(t("planning.remindersTitle"));
                    setPermission(result);
                    if (result === "granted") await syncAllReminders().catch(() => undefined);
                  })()
                }
              />
            ) : null}
            {section === "agenda" || section === "tasks" ? (
              <>
                {/* C+: one Agenda shortcut opens this day surface
                    (tasks included, same data); "tasks" survives
                    only as a deep-link alias. The if–then plan
                    rides as a quiet line inside the day. */}
                <TasksDay
                  tasks={data.tasks}
                  subjects={data.subjects}
                  topics={data.topics}
                  timeZone={tz}
                  nowMs={Date.now()}
                  planLine={<AgendaPlanLine />}
                  onToggle={toggleTaskDone}
                  onEdit={chooseEditTask}
                  onDelete={chooseDeleteTask}
                  onNew={openNewTask}
                  onStart={startTaskFocus}
                  initialTaskId={
                    typeof routeParams.taskId === "string" && routeParams.taskId
                      ? routeParams.taskId
                      : null
                  }
                />
                {taskFormSheet}
              </>
            ) : null}
            {section === "goals" ? (
              <GoalsSection
                goals={data.goals}
                goalProgress={data.goalProgress}
                subjects={data.subjects}
                busy={false}
                onSave={saveGoalFromSection}
                onDelete={deleteGoalFromSection}
                onStudy={startGoalFocus}
                onPractice={startGoalPractice}
                onOpenExamGoal={() => open("exam-goal")}
              />
            ) : null}
            {section === "sessions" ? (
              <SessionsSection
                sessions={data.sessions}
                subjects={data.subjects}
                topics={data.topics}
                weekPlan={data.weekPlan}
                timer={timer}
                timeZone={tz}
                nowMs={nowMs}
                busy={busy}
                feedback={{ message, error }}
                onSaveManual={saveManualSession}
                onCorrect={correctSession}
                onDelete={deleteSessionFromSection}
                onStudyAgain={studyAgain}
                onOpenTimer={() => open("timer")}
                onStartFirstFocus={startFirstFocus}
              />
            ) : null}
            {section === "reminders" ? (
              <>
                <RemindersSection
                  permission={permission}
                  scheduled={scheduled}
                  loading={remindersLoading}
                  tasks={data.tasks}
                  timeZone={tz}
                  nowMs={Date.now()}
                  settings={remindersSettings}
                  busy={busy}
                  feedback={{ message, error }}
                  onEnable={enableReminders}
                  onTest={testReminder}
                  onNewTask={openNewTaskWithReminder}
                  onOpenTask={(taskId) => open("agenda", { taskId })}
                  onOpenCalendar={() =>
                    router.navigate({ pathname: "/practice", params: { section: "calendar" } })
                  }
                  onOpenTimer={() => open("timer")}
                  onOpenAndroidSettings={() => void Linking.openSettings()}
                  onChangeIntention={changeIntention}
                  onChangeDefaultOffset={changeDefaultOffset}
                  onToggleCalendarAlerts={toggleCalendarAlerts}
                  onChangeSchoolHours={changeSchoolHours}
                />
                {taskFormSheet}
              </>
            ) : null}
            {section === "exam-goal" ? <ExamGoalSection /> : null}
            {section === "performance" ? (
              performance ? (
                <PerformanceSection
                  data={performance}
                  destination={performanceDestination}
                  onDestinationChange={setPerformanceDestination}
                />
              ) : (
                <Card>
                  <Text style={styles.body}>{t("profiles.loading")}</Text>
                </Card>
              )
            ) : null}
          </ContentArrivalStack>
        )}
      </View>
    </Screen>
  );
}
