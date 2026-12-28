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
 * by-subject). Editing a task from the agenda opens the tasks
 * section where the form lives. Timer/notification logic unchanged.
 */
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, Vibration, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  addDaysToDateKey,
  dayWindow,
  dueClass,
  localDateKey,
  timerElapsedMs,
  timerRemainingMs,
  weekWindow,
  weekdayOfDateKey,
  type Goal,
  type GoalKind,
  type RecurrenceRule,
  type Task,
  type TaskPriority,
} from "@study-platform/core";

import {
  reminderPermission,
  requestReminderPermission,
  type ReminderPermission,
} from "../../services/notifications-service";
import {
  formatClock,
  isoToLocalInputs,
  localInputToIso,
  parseOptionalTarget,
  parsePomodoroConfig,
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
  type PlanningData,
} from "../../services/planning-service";
import { loadPerformanceData, type PerformanceData } from "../../services/performance-service";
import { AgendaPlanLine } from "../retention/retention-cards";
import {
  expandTaskOccurrences,
  nextPendingOccurrenceKey,
  type TaskOccurrence,
} from "../../refinement/refinement2d-logic";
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
import { FocusEntryCard } from "../refinement/slice-c-cards";
import { BackupReminderCard } from "../refinement/slice-d-cards";
import { ExamGoalSection } from "../refinement/exam-goal";
import { useUiStore } from "../../store/ui-store";
import { GlassIconTile } from "../gradient-surface";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { NextModuleSuggestion } from "../catalog/suggestion-card";
import { CardRow, useSectionParam } from "../hub";
import { HubSkeleton } from "../skeleton";
import { ContentArrival, ContentArrivalStack, useContentArrivalSignal } from "../content-arrival";
import { TABULAR_NUMBERS } from "../ui-rhythm";
import { Icon, type IconName } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { SpringCheck } from "../quick-motion";
import { FadeThrough, FeedbackPulse } from "../../motion";
import { ProgressBar } from "../progress-bar";
import { Screen } from "../screen";
import { SectionHeader } from "../section-header";
import { Segmented, type SegmentOption } from "../segmented";
import { TextField } from "../text-field";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const NONE = "__none__";

/** Deep-section header titles (Direction A): title = section. */
const PLANNING_SECTION_TITLES = {
  "exam-goal": "refinement.goalTitle",
  timer: "planning.timerTitle",
  agenda: "planning.agendaTitle",
  tasks: "planning.tasksTitle",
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
  const routeParams = useLocalSearchParams<{ destination?: string }>();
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
  const cfgSeededFor = useRef<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const nowMsRef = useRef(nowMs);
  const [permission, setPermission] = useState<ReminderPermission>("undetermined");
  const advancingRef = useRef(false);
  const [agendaView, setAgendaView] = useState<"day" | "week">("day");
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskFormFirst, setTaskFormFirst] = useState(false);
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
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalFormFirst, setGoalFormFirst] = useState(false);
  const [sessionFormFirst, setSessionFormFirst] = useState(false);
  const [goalKind, setGoalKind] = useState<GoalKind>("daily");
  const [goalMinutes, setGoalMinutes] = useState("");
  const [goalSessions, setGoalSessions] = useState("");
  const [goalQuestions, setGoalQuestions] = useState("");
  const [goalSubjectId, setGoalSubjectId] = useState<string | null>(null);
  const [sessionSubjectId, setSessionSubjectId] = useState<string | null>(null);
  const [sessionDate, setSessionDate] = useState("");
  const [sessionStart, setSessionStart] = useState("");
  const [sessionMinutes, setSessionMinutes] = useState("");
  const [sessionNotes, setSessionNotes] = useState("");
  const [cfgFocus, setCfgFocus] = useState("");
  const [cfgBreak, setCfgBreak] = useState("");
  const [cfgLongBreak, setCfgLongBreak] = useState("");
  const [cfgCycles, setCfgCycles] = useState("");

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
      // Seed the Pomodoro config form once per profile (and after a
      // save resets the seed): the old `v || stored` seeding kept the
      // previous profile's values after a profile switch and
      // refilled fields the user had just cleared.
      if (cfgSeededFor.current !== result.profileId) {
        cfgSeededFor.current = result.profileId;
        setCfgFocus(String(result.pomodoroConfig.focusMinutes));
        setCfgBreak(String(result.pomodoroConfig.breakMinutes));
        setCfgLongBreak(String(result.pomodoroConfig.longBreakMinutes));
        setCfgCycles(String(result.pomodoroConfig.cyclesBeforeLongBreak));
      }
    }
    return result;
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
      void reminderPermission(t("planning.remindersTitle")).then(setPermission);
    }, [reload, t]),
  );

  const profileId = data?.profileId ?? null;
  const lastProfileId = useRef<string | null>(null);
  useEffect(() => {
    if (!profileId || lastProfileId.current === profileId) return;
    const switched = lastProfileId.current !== null;
    lastProfileId.current = profileId;
    if (!switched) return;
    setEditingTaskId(null);
    setEditingGoalId(null);
    setGoalFormFirst(false);
    setSessionFormFirst(false);
    setEditingOccurrence(null);
    setTaskSubjectId(null);
    setTaskTopicId(null);
    setGoalSubjectId(null);
    setSessionSubjectId(null);
    setAnchorKey(null);
    setMessage(null);
    setError(null);
  }, [profileId]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void reload();
    });
    return () => subscription.remove();
  }, [reload]);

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
    setError(null);
    try {
      const resultMessage = await action();
      await reload();
      if (resultMessage) setMessage(resultMessage);
    } catch {
      setError(t("planning.error"));
    } finally {
      runningRef.current = false;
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
  const taskTimeLabel = (task: Task) =>
    task.startsAt && task.endsAt
      ? `${isoToLocalInputs(task.startsAt, tz).time}–${isoToLocalInputs(task.endsAt, tz).time}`
      : "";
  const anchor = anchorKey ?? localDateKey(new Date(), tz);
  const agendaWindow = agendaView === "day" ? dayWindow(anchor, tz) : weekWindow(anchor, tz);
  // R2.16: series expand into occurrences for this window (same
  // wall-clock time each day, DST-safe); overrides replace theirs.
  const agendaOccurrences = expandTaskOccurrences(
    data.tasks,
    agendaWindow.startKey,
    agendaWindow.endKeyExclusive,
    tz,
  ).filter(
    (occurrence) =>
      occurrence.task.startsAt !== null &&
      Date.parse(occurrence.task.startsAt) >= agendaWindow.start.getTime() &&
      Date.parse(occurrence.task.startsAt) < agendaWindow.end.getTime(),
  );
  const agendaSwapKey = agendaView + anchor;
  const agendaGroups: [string, TaskOccurrence[]][] = (() => {
    const groups = new Map<string, TaskOccurrence[]>();
    for (const occurrence of agendaOccurrences) {
      const key =
        occurrence.occurrenceKey ?? localDateKey(new Date(occurrence.task.startsAt as string), tz);
      const list = groups.get(key) ?? [];
      list.push(occurrence);
      groups.set(key, list);
    }
    return agendaView === "week"
      ? [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
      : [[anchor, agendaOccurrences]];
  })();

  const clockMs =
    timer.mode === "pomodoro"
      ? (timerRemainingMs(timer, nowMs) ?? 0)
      : timerElapsedMs(timer, nowMs);
  const phaseLabel =
    timer.mode === "free"
      ? t("planning.modeFree")
      : timer.phase === "focus"
        ? t("planning.phaseFocus")
        : timer.phase === "break"
          ? t("planning.phaseBreak")
          : t("planning.phaseLongBreak");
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
    // The task form lives in the tasks section (e.g. editing from agenda).
    open("tasks");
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
      setTaskFormFirst(false);
      return t("planning.saved");
    });

  const editGoal = (goal: Goal) => {
    setEditingGoalId(goal.id);
    setGoalFormFirst(true);
    setGoalKind(goal.kind);
    setGoalMinutes(goal.targetMinutes?.toString() ?? "");
    setGoalSessions(goal.targetSessions?.toString() ?? "");
    setGoalQuestions(goal.targetQuestions?.toString() ?? "");
    setGoalSubjectId(goal.subjectId);
  };
  const submitGoal = () =>
    run(async () => {
      const targetMinutes = parseOptionalTarget(goalMinutes, 100000);
      const targetSessions = parseOptionalTarget(goalSessions, 100000);
      const targetQuestions = parseOptionalTarget(goalQuestions, 100000);
      if (
        targetMinutes === undefined ||
        targetSessions === undefined ||
        targetQuestions === undefined ||
        (targetMinutes === null && targetSessions === null && targetQuestions === null)
      ) {
        setError(t("planning.invalidGoal"));
        return null;
      }
      await saveGoal(
        {
          kind: goalKind,
          targetMinutes,
          targetSessions,
          targetQuestions,
          subjectId: goalSubjectId,
        },
        editingGoalId ?? undefined,
      );
      setEditingGoalId(null);
      setGoalFormFirst(false);
      setGoalMinutes("");
      setGoalSessions("");
      setGoalQuestions("");
      setGoalSubjectId(null);
      return t("planning.saved");
    });

  const submitSession = () =>
    run(async () => {
      const startedAt = localInputToIso(sessionDate, sessionStart, tz);
      const minutes = parsePositiveInt(sessionMinutes, 1440);
      if (!startedAt || !minutes) {
        setError(t("planning.invalidSession"));
        return null;
      }
      await addManualSession({
        subjectId: sessionSubjectId,
        topicId: null,
        startedAt,
        durationMinutes: minutes,
        notes: sessionNotes.trim() === "" ? null : sessionNotes.trim(),
      });
      setSessionMinutes("");
      setSessionNotes("");
      setSessionFormFirst(false);
      return t("planning.sessionRecorded", { minutes });
    });

  const goalKindLabel = (kind: GoalKind) =>
    kind === "daily"
      ? t("planning.kindDaily")
      : kind === "weekly"
        ? t("planning.kindWeekly")
        : t("planning.kindMonthly");

  const ui = StyleSheet.create({
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    heroTitle: {
      color: theme.areas.planning.onContainer,
      fontSize: typography.heading,
      fontWeight: "700",
    },
    heroBody: {
      color: theme.areas.planning.onContainerMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
    // Clock is the one hero numeral, but display*1.5 at OS font
    // scale 1.3 (multiplied on top of the in-app scale) wrapped
    // "1:00:00" mid-string; cap growth and fit on one line below.
    clock: {
      color: theme.areas.planning.onContainer,
      fontSize: typography.display * 1.25,
      lineHeight: typography.display * 1.25 * 1.1,
      fontWeight: "700",
      textAlign: "center",
      alignSelf: "stretch",
      ...TABULAR_NUMBERS,
    },
    clockMeta: { alignItems: "center", gap: theme.spacing.sm },
    dots: { flexDirection: "row", gap: theme.spacing.sm, alignItems: "center" },
    dot: {
      width: 14,
      height: 14,
      borderRadius: theme.shape.full,
      borderWidth: 2,
      borderColor: theme.areas.planning.accent,
    },
    dotDone: { backgroundColor: theme.areas.planning.accent },
    empty: { alignItems: "flex-start", gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
    emptyTitle: { color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" },
    dayLabel: { color: theme.colors.primary, fontSize: typography.label, fontWeight: "700" },
    subCard: {
      backgroundColor: theme.colors.surfaceElevated,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
      gap: theme.spacing.sm,
    },
    divider: { height: 1, backgroundColor: theme.colors.divider },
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

  const emptyBlock = (
    icon: IconName,
    title: string,
    body: string,
    actionLabel?: string,
    onAction?: () => void,
  ) => (
    <View style={ui.empty}>
      <Icon name={icon} size={30} color={theme.colors.primary} />
      <Text style={ui.emptyTitle}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      {actionLabel && onAction ? (
        <AppButton label={actionLabel} icon="plus" variant="primary" onPress={onAction} />
      ) : null}
    </View>
  );

  const recurrenceLabel = (task: Task): string | null => {
    if (!task.recurrence) return null;
    const rule = task.recurrence;
    if (rule.freq === "daily") {
      return rule.interval === 1
        ? t("refinement2d.recurrenceEveryDay")
        : t("refinement2d.recurrenceEveryDays", { count: rule.interval });
    }
    const names = rule.weekdays.map((day) =>
      new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
        new Date(Date.UTC(2026, 11, 20 + day)),
      ),
    );
    return t(
      rule.freq === "weekly"
        ? "refinement2d.recurrenceWeeklyOn"
        : "refinement2d.recurrenceCustomOn",
      { days: names.join(", ") },
    );
  };

  const renderTaskRow = (task: Task, occurrence?: TaskOccurrence) => {
    const timeLabel = taskTimeLabel(task);
    const cls = dueClass(task, new Date(), tz);
    const done = task.status === "done";
    const recurring = occurrence?.isRecurring ?? task.recurrence !== null;
    const master = occurrence ? data.tasks.find((entry) => entry.id === occurrence.masterId) : task;
    const chooseEdit = () => {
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
    const chooseDelete = () => {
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
    const toggleDone = () =>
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
    return (
      <View key={occurrence?.displayId ?? task.id} style={ui.subCard}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <SpringCheck checked={done} label={task.title} onPress={toggleDone} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <ListRow
              selected={done}
              label={task.title}
              subtitle={task.subjectId ? subjectName(task.subjectId) : undefined}
            />
          </View>
        </View>
        <View style={ui.chips}>
          {task.subjectId ? (
            <Chip
              icon={profileSubjectIcon({ name: subjectName(task.subjectId) })}
              label={subjectName(task.subjectId)}
            />
          ) : null}
          {timeLabel ? <Chip icon="clock-outline" label={timeLabel} /> : null}
          <Chip
            icon="flag-outline"
            tone={
              task.priority === "high"
                ? "warning"
                : task.priority === "normal"
                  ? "primary"
                  : "neutral"
            }
            label={t(
              task.priority === "high"
                ? "planning.priorityHigh"
                : task.priority === "low"
                  ? "planning.priorityLow"
                  : "planning.priorityNormal",
            )}
          />
          {task.dueAt ? (
            <Chip
              icon="calendar-alert-outline"
              label={formatDay(isoToLocalInputs(task.dueAt, tz).dateKey)}
            />
          ) : null}
          {recurring && master && recurrenceLabel(master) ? (
            <Chip
              icon="calendar-sync-outline"
              tone="primary"
              label={recurrenceLabel(master) as string}
            />
          ) : null}
          {done ? <Chip icon="check" tone="success" label={t("planning.done")} /> : null}
          {!done && cls === "overdue" ? (
            <Chip icon="alert-circle-outline" tone="error" label={t("planning.overdue")} />
          ) : null}
          {!done && cls === "today" ? (
            <Chip icon="calendar-today" tone="warning" label={t("planning.dueToday")} />
          ) : null}
        </View>
        <View style={styles.rowActions}>
          <AppButton
            compact
            label={done ? t("planning.reopen") : t("planning.complete")}
            icon={done ? "undo-variant" : "check"}
            variant={done ? "secondary" : "tonal"}
            onPress={toggleDone}
          />
          <AppButton
            compact
            label={t("planning.edit")}
            icon="pencil-outline"
            variant="ghost"
            onPress={chooseEdit}
          />
          <AppButton
            compact
            label={t("planning.delete")}
            icon="trash-can-outline"
            variant="danger"
            onPress={chooseDelete}
          />
        </View>
      </View>
    );
  };

  const clockLabel = `${phaseLabel}: ${formatClock(clockMs)}`;
  const phasePulseKey = [timer.phase, timer.cycle, timer.status].join("-");
  const pendingTasks = data.tasks.filter((task) => task.status !== "done").length;
  const timerMeta = `${statusLabel} · ${formatClock(clockMs)}`;
  const tasksMeta = t("planning.pendingCount", { count: pendingTasks });
  const goalsMeta = t("planning.goalsCount", { count: data.goals.length });
  const phaseTotalMinutes =
    timer.phase === "focus"
      ? data.pomodoroConfig.focusMinutes
      : timer.phase === "break"
        ? data.pomodoroConfig.breakMinutes
        : data.pomodoroConfig.longBreakMinutes;
  const cycleDots = Math.max(1, data.pomodoroConfig.cyclesBeforeLongBreak);

  const taskListCard = (
    <Card>
      <SectionHeader
        icon="format-list-checks"
        title={t("planning.tasksTitle")}
        actionLabel={t("planning.newTask")}
        onAction={() => {
          resetTaskForm();
          setTaskFormFirst(true);
        }}
      />
      {data.tasks.length === 0
        ? emptyBlock(
            "clipboard-text-outline",
            t("planning.tasksEmpty"),
            t("planning.tasksEmptyBody"),
            t("planning.newTask"),
            () => {
              resetTaskForm();
              setTaskFormFirst(true);
            },
          )
        : data.tasks.filter((task) => task.seriesId === null).map((task) => renderTaskRow(task))}
    </Card>
  );
  const taskFormCard = (
    <Card>
      <SectionHeader
        icon={editingTaskId ? "pencil-outline" : "plus-circle-outline"}
        title={editingTaskId || editingOccurrence ? t("planning.editTask") : t("planning.newTask")}
        subtitle={t("planning.scheduleHint")}
      />
      <TextField
        label={t("planning.taskTitle")}
        icon="format-title"
        value={taskTitle}
        onChangeText={setTaskTitle}
        placeholder={t("planning.taskTitle")}
      />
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
            setTaskFormFirst(false);
          }}
        />
      ) : null}
    </Card>
  );

  // Goals/sessions list+form cards (form-first reorder, like tasks).
  const goalListCard = (
    <Card>
      <SectionHeader
        icon="target"
        title={t("planning.goalsTitle")}
        subtitle={t("planning.goalsBody")}
        actionLabel={t("planning.newGoal")}
        onAction={() => {
          setEditingGoalId(null);
          setGoalFormFirst(true);
        }}
      />
      {data.goals.length === 0
        ? emptyBlock(
            "target",
            t("planning.goalsEmpty"),
            t("planning.goalsEmptyBody"),
            t("planning.newGoal"),
            () => {
              setEditingGoalId(null);
              setGoalFormFirst(true);
            },
          )
        : data.goals.map((goal) => {
            const progress = data.goalProgress[goal.id];
            const targets: { value: number; target: number; unit: string }[] = [];
            if (progress) {
              if (goal.targetMinutes !== null)
                targets.push({
                  value: progress.minutes,
                  target: goal.targetMinutes,
                  unit: t("planning.minutesUnit"),
                });
              if (goal.targetSessions !== null)
                targets.push({
                  value: progress.sessions,
                  target: goal.targetSessions,
                  unit: t("planning.sessionsUnit"),
                });
              if (goal.targetQuestions !== null)
                targets.push({
                  value: progress.questions,
                  target: goal.targetQuestions,
                  unit: t("planning.questionsUnit"),
                });
            }
            const state = progress?.ended
              ? t("planning.goalEnded")
              : progress?.notStarted
                ? t("planning.goalNotStarted", { date: goal.startsOn })
                : progress?.met
                  ? t("planning.goalMet")
                  : t("planning.goalNotMet");
            const goalLabel = goal.subjectId
              ? `${goalKindLabel(goal.kind)} · ${subjectName(goal.subjectId)}`
              : goalKindLabel(goal.kind);
            return (
              <View key={goal.id} style={ui.subCard}>
                <ListRow
                  icon={
                    goal.subjectId
                      ? profileSubjectIcon({ name: subjectName(goal.subjectId) })
                      : "target"
                  }
                  label={goalLabel}
                />
                <View style={ui.chips}>
                  <Chip
                    icon={progress?.met ? "check" : "timer-sand"}
                    tone={progress?.met ? "success" : progress?.ended ? "neutral" : "warning"}
                    label={state}
                  />
                </View>
                {targets.map((target) => {
                  const line = `${t("planning.goalProgress", { value: target.value, target: target.target })} ${target.unit}`;
                  const progressLabel = `${goalLabel}: ${line}`;
                  return (
                    <View key={target.unit} style={styles.actions}>
                      <Text style={styles.body}>{line}</Text>
                      <ProgressBar
                        value={target.target > 0 ? target.value / target.target : 0}
                        accessibilityLabel={progressLabel}
                        color={theme.areas.planning.accent}
                      />
                    </View>
                  );
                })}
                <View style={styles.rowActions}>
                  <AppButton
                    compact
                    label={t("planning.edit")}
                    icon="pencil-outline"
                    variant="ghost"
                    onPress={() => editGoal(goal)}
                  />
                  <AppButton
                    compact
                    label={t("planning.delete")}
                    icon="trash-can-outline"
                    variant="danger"
                    onPress={() =>
                      confirmDelete(goalLabel, () =>
                        run(async () => {
                          await deleteGoal(goal.id);
                          return t("planning.deleted");
                        }),
                      )
                    }
                  />
                </View>
              </View>
            );
          })}
    </Card>
  );
  const goalFormCard = (
    <Card>
      <SectionHeader
        icon={editingGoalId ? "pencil-outline" : "plus-circle-outline"}
        title={editingGoalId ? t("planning.editGoal") : t("planning.newGoal")}
      />
      <Picker
        label={t("planning.goalKind")}
        options={[
          { value: "daily", label: t("planning.kindDaily"), icon: "calendar-today" },
          {
            value: "weekly",
            label: t("planning.kindWeekly"),
            icon: "calendar-week-outline",
          },
          {
            value: "monthly",
            label: t("planning.kindMonthly"),
            icon: "calendar-month-outline",
          },
        ]}
        selected={goalKind}
        onSelect={(v) => setGoalKind(v as GoalKind)}
      />
      <Picker
        label={t("planning.subject")}
        options={subjectOptions}
        selected={goalSubjectId ?? NONE}
        onSelect={pick(setGoalSubjectId)}
      />
      <TextField
        label={t("planning.targetMinutes")}
        icon="timer-outline"
        value={goalMinutes}
        onChangeText={setGoalMinutes}
        placeholder={t("planning.targetMinutes")}
        keyboardType={NUMERIC}
      />
      <TextField
        label={t("planning.targetSessions")}
        icon="repeat"
        value={goalSessions}
        onChangeText={setGoalSessions}
        placeholder={t("planning.targetSessions")}
        keyboardType={NUMERIC}
      />
      <TextField
        label={t("planning.targetQuestions")}
        icon="help-circle-outline"
        value={goalQuestions}
        onChangeText={setGoalQuestions}
        placeholder={t("planning.targetQuestions")}
        keyboardType={NUMERIC}
      />
      <AppButton
        label={t("planning.saveGoal")}
        icon="content-save-outline"
        variant="primary"
        onPress={() => void submitGoal()}
      />
      {editingGoalId || goalFormFirst ? (
        <AppButton
          label={t(editingGoalId ? "planning.cancelEdit" : "ui.cancel")}
          icon="close"
          variant="ghost"
          onPress={() => {
            setEditingGoalId(null);
            setGoalFormFirst(false);
          }}
        />
      ) : null}
    </Card>
  );
  const bySubjectCard = (
    <Card>
      <SectionHeader
        icon="chart-bar"
        title={t("planning.bySubjectTitle")}
        subtitle={t("planning.bySubjectBody")}
      />
      {data.weekPlan.length === 0
        ? emptyBlock("chart-bar", t("planning.bySubjectEmpty"), t("planning.bySubjectBody"))
        : data.weekPlan.map((row) => {
            const planValue = `${t("planning.planned", { minutes: row.plannedMinutes })} · ${t("planning.studied", { minutes: row.studiedMinutes })}`;
            const planLabel = `${subjectName(row.subjectId)}: ${planValue}`;
            return (
              <View key={row.subjectId ?? NONE} style={styles.actions}>
                <ListRow
                  icon={profileSubjectIcon({ name: subjectName(row.subjectId) })}
                  label={subjectName(row.subjectId)}
                  subtitle={planValue}
                />
                <ProgressBar
                  value={row.plannedMinutes > 0 ? row.studiedMinutes / row.plannedMinutes : 0}
                  accessibilityLabel={planLabel}
                  color={theme.areas.planning.accent}
                />
              </View>
            );
          })}
    </Card>
  );
  const sessionListCard = (
    <Card>
      <SectionHeader
        icon="history"
        title={t("planning.sessionsTitle")}
        actionLabel={t("planning.manualTitle")}
        onAction={() => setSessionFormFirst(true)}
      />
      <View style={ui.chips}>
        <Chip
          icon="calendar-today"
          tone="primary"
          label={t("planning.todayTotal", {
            minutes: data.todayMinutes,
            sessions: data.todaySessions,
          })}
        />
        <Chip
          icon="calendar-week-outline"
          label={t("planning.weekTotal", {
            minutes: data.weekMinutes,
            sessions: data.weekSessions,
          })}
        />
      </View>
      {data.sessions.length === 0
        ? emptyBlock(
            "history",
            t("planning.sessionsEmpty"),
            t("planning.sessionsEmptyBody"),
            timer.status === "idle" ? t("planning.start") : undefined,
            timer.status === "idle"
              ? () => {
                  open("timer");
                  void run(async () => {
                    await startOrResumeTimer();
                    setNowMs(Date.now());
                    return null;
                  });
                }
              : undefined,
          )
        : data.sessions.slice(0, 20).map((session) => {
            const sessionWhen = `${formatDay(localDateKey(new Date(session.startedAt), tz))} ${isoToLocalInputs(session.startedAt, tz).time}`;
            const kindLabel =
              session.kind === "manual"
                ? t("planning.kindManual")
                : session.kind === "free"
                  ? t("planning.kindFree")
                  : t("planning.kindPomodoro");
            const sessionValue = `${Math.round(session.durationSeconds / 60)} ${t("planning.minutesUnit")}`;
            return (
              <View key={session.id} style={ui.subCard}>
                <ListRow
                  icon={profileSubjectIcon({ name: subjectName(session.subjectId) })}
                  label={subjectName(session.subjectId)}
                  subtitle={sessionWhen}
                  value={sessionValue}
                />
                <View style={ui.chips}>
                  <Chip
                    icon={
                      session.kind === "manual"
                        ? "pencil-outline"
                        : session.kind === "free"
                          ? "play-circle-outline"
                          : "timer-outline"
                    }
                    label={kindLabel}
                  />
                </View>
                <AppButton
                  label={t("planning.delete")}
                  icon="trash-can-outline"
                  variant="danger"
                  onPress={() =>
                    confirmDelete(`${sessionWhen} · ${subjectName(session.subjectId)}`, () =>
                      run(async () => {
                        await deleteSession(session.id);
                        return t("planning.deleted");
                      }),
                    )
                  }
                />
              </View>
            );
          })}
    </Card>
  );
  const sessionFormCard = (
    <Card>
      <SectionHeader icon="pencil-plus-outline" title={t("planning.manualTitle")} />
      <Picker
        label={t("planning.subject")}
        options={subjectOptions}
        selected={sessionSubjectId ?? NONE}
        onSelect={pick(setSessionSubjectId)}
      />
      <TextField
        label={t("planning.manualDate")}
        icon="calendar-outline"
        value={sessionDate}
        onChangeText={setSessionDate}
        placeholder={t("planning.manualDate")}
      />
      <TextField
        label={t("planning.manualStart")}
        icon="clock-start"
        value={sessionStart}
        onChangeText={setSessionStart}
        placeholder={t("planning.manualStart")}
      />
      <TextField
        label={t("planning.manualMinutes")}
        icon="timer-outline"
        value={sessionMinutes}
        onChangeText={setSessionMinutes}
        placeholder={t("planning.manualMinutes")}
        keyboardType={NUMERIC}
      />
      <TextField
        label={t("planning.manualNotes")}
        icon="note-text-outline"
        value={sessionNotes}
        onChangeText={setSessionNotes}
        placeholder={t("planning.manualNotes")}
        multiline
      />
      <AppButton
        label={t("planning.saveSession")}
        icon="content-save-outline"
        variant="primary"
        onPress={() => void submitSession()}
      />
      {sessionFormFirst ? (
        <AppButton
          label={t("ui.cancel")}
          icon="close"
          variant="ghost"
          onPress={() => setSessionFormFirst(false)}
        />
      ) : null}
    </Card>
  );

  return (
    <Screen
      transitionKey={section ?? "hub"}
      title={section ? t(PLANNING_SECTION_TITLES[section]) : t("declutter.progressTitle")}
      subtitle={section ? undefined : t("declutter.progressSubtitle")}
      backAction={section ? { label: t("hub.backToHub"), onPress: close } : undefined}
      {...(section === "tasks" || section === "agenda"
        ? {
            fab: {
              label: t("planning.newTask"),
              icon: "plus" as const,
              onPress: () => {
                resetTaskForm();
                setTaskFormFirst(true);
                open("tasks");
              },
            },
          }
        : {})}
    >
      <View style={section === null ? styles.sectionStack : styles.sections}>
        {message ? (
          <View style={ui.notice}>
            <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
            <Text style={[styles.success, ui.noticeText]}>{message}</Text>
          </View>
        ) : null}
        {error ? (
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
                    section: "agenda",
                    icon: "calendar-month-outline",
                    title: t("planning.agendaTitle"),
                    meta: formatDay(anchor),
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
                  {
                    section: "tasks",
                    icon: "format-list-checks",
                    title: t("planning.tasksTitle"),
                    meta: tasksMeta,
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
                    subtitle={t("planning.bySubjectTitle")}
                    meta={t("planning.todayTotal", {
                      minutes: data.todayMinutes,
                      sessions: data.todaySessions,
                    })}
                    onPress={() => open("sessions")}
                  />
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.settings}
                    icon="bell-outline"
                    title={t("planning.remindersTitle")}
                    subtitle={t("planning.notifTaskTitle")}
                    meta={
                      permission === "granted"
                        ? t("planning.remindersGranted")
                        : t("planning.reminder")
                    }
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
              <>
                <FocusEntryCard />
                <Card backgroundColor={theme.areas.planning.container}>
                  <GlassIconTile area={theme.areas.planning} icon="timer-outline" />
                  <Text style={ui.heroTitle} accessibilityRole="header">
                    {t("planning.timerTitle")}
                  </Text>
                  <Text style={ui.heroBody}>{t("planning.timerBody")}</Text>
                  <Segmented
                    accessibilityLabel={t("planning.timerTitle")}
                    options={[
                      {
                        value: "pomodoro",
                        label: t("planning.modePomodoro"),
                        icon: "timer-outline",
                      },
                      { value: "free", label: t("planning.modeFree"), icon: "play-circle-outline" },
                    ]}
                    value={timer.mode}
                    onChange={(value) => {
                      if (timer.status !== "idle") return;
                      void run(async () => {
                        await configureIdleTimer({
                          mode: value as "free" | "pomodoro",
                          subjectId: timer.subjectId,
                          topicId: timer.topicId,
                        });
                        return null;
                      });
                    }}
                  />
                  <Picker
                    label={t("planning.subject")}
                    options={subjectOptions}
                    selected={timer.subjectId ?? NONE}
                    onSelect={(value) => {
                      if (timer.status !== "idle") return;
                      void run(async () => {
                        await configureIdleTimer({
                          mode: timer.mode,
                          subjectId: value === NONE ? null : value,
                          topicId: null,
                        });
                        return null;
                      });
                    }}
                  />
                  <FeedbackPulse signal="pop" signalKey={phasePulseKey} haptic={false}>
                    <View style={ui.clockMeta}>
                      <View style={ui.chips}>
                        <Chip
                          icon={timer.phase === "focus" ? "target" : "coffee-outline"}
                          tone="primary"
                          label={phaseLabel}
                        />
                        <Chip
                          icon={
                            timer.status === "running"
                              ? "play"
                              : timer.status === "paused"
                                ? "pause"
                                : "timer-sand-empty"
                          }
                          tone={timer.status === "running" ? "success" : "neutral"}
                          label={statusLabel}
                        />
                      </View>
                      <Text
                        style={ui.clock}
                        accessibilityLabel={clockLabel}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.6}
                        maxFontSizeMultiplier={1.2}
                      >
                        {formatClock(clockMs)}
                      </Text>
                      {timer.mode === "pomodoro" ? (
                        <>
                          <ProgressBar
                            value={
                              phaseTotalMinutes > 0 ? clockMs / (phaseTotalMinutes * 60000) : 0
                            }
                            accessibilityLabel={clockLabel}
                            color={theme.areas.planning.accent}
                          />
                          <View
                            style={ui.dots}
                            accessibilityLabel={t("planning.cycle", {
                              cycle: timer.cycle,
                              done: timer.completedFocusCycles,
                            })}
                          >
                            {Array.from({ length: cycleDots }, (_, index) => (
                              <View
                                key={index}
                                style={[
                                  ui.dot,
                                  index < Math.min(timer.completedFocusCycles, cycleDots)
                                    ? ui.dotDone
                                    : null,
                                ]}
                              />
                            ))}
                          </View>
                          <Text style={ui.heroBody}>
                            {t("planning.cycle", {
                              cycle: timer.cycle,
                              done: timer.completedFocusCycles,
                            })}
                          </Text>
                        </>
                      ) : null}
                    </View>
                  </FeedbackPulse>
                  <View style={styles.rowActions}>
                    {timer.status === "idle" ? (
                      <AppButton
                        label={t("planning.start")}
                        icon="play"
                        variant="primary"
                        onPress={() =>
                          void run(async () => {
                            await startOrResumeTimer();
                            setNowMs(Date.now());
                            return null;
                          })
                        }
                      />
                    ) : null}
                    {timer.status === "running" ? (
                      <AppButton
                        compact
                        label={t("planning.pause")}
                        icon="pause"
                        variant="primary"
                        onPress={() =>
                          void run(async () => {
                            await pauseCurrentTimer();
                            return null;
                          })
                        }
                      />
                    ) : null}
                    {timer.status === "paused" ? (
                      <AppButton
                        compact
                        label={t("planning.resume")}
                        icon="play"
                        variant="primary"
                        onPress={() =>
                          void run(async () => {
                            await startOrResumeTimer();
                            setNowMs(Date.now());
                            return null;
                          })
                        }
                      />
                    ) : null}
                    {timer.status !== "idle" ? (
                      <AppButton
                        compact
                        label={t("planning.finish")}
                        icon="check"
                        variant="tonal"
                        onPress={() =>
                          void run(async () => {
                            const result = await finishCurrentTimer();
                            return result.recordedMinutes !== null
                              ? t("planning.sessionRecorded", { minutes: result.recordedMinutes })
                              : null;
                          })
                        }
                      />
                    ) : null}
                    {timer.status !== "idle" ? (
                      <AppButton
                        compact
                        label={t("planning.reset")}
                        icon="restart"
                        variant="secondary"
                        onPress={() =>
                          void run(async () => {
                            await resetCurrentTimer();
                            return null;
                          })
                        }
                      />
                    ) : null}
                  </View>
                  {timer.mode === "pomodoro" ? (
                    <View style={styles.actions}>
                      <View style={ui.divider} />
                      <TextField
                        label={t("planning.focusMinutes")}
                        icon="target"
                        value={cfgFocus}
                        onChangeText={setCfgFocus}
                        placeholder={t("planning.focusMinutes")}
                        keyboardType={NUMERIC}
                      />
                      <TextField
                        label={t("planning.breakMinutes")}
                        icon="coffee-outline"
                        value={cfgBreak}
                        onChangeText={setCfgBreak}
                        placeholder={t("planning.breakMinutes")}
                        keyboardType={NUMERIC}
                      />
                      <TextField
                        label={t("planning.longBreakMinutes")}
                        icon="sofa-outline"
                        value={cfgLongBreak}
                        onChangeText={setCfgLongBreak}
                        placeholder={t("planning.longBreakMinutes")}
                        keyboardType={NUMERIC}
                      />
                      <TextField
                        label={t("planning.cycles")}
                        icon="repeat"
                        value={cfgCycles}
                        onChangeText={setCfgCycles}
                        placeholder={t("planning.cycles")}
                        keyboardType={NUMERIC}
                      />
                      <AppButton
                        label={t("planning.saveConfig")}
                        icon="content-save-outline"
                        variant="tonal"
                        onPress={() =>
                          void run(async () => {
                            const config = parsePomodoroConfig({
                              focus: cfgFocus,
                              breakMinutes: cfgBreak,
                              longBreak: cfgLongBreak,
                              cycles: cfgCycles,
                            });
                            if (!config) {
                              setError(t("planning.invalidConfig"));
                              return null;
                            }
                            await savePomodoroConfig(config);
                            cfgSeededFor.current = null;
                            return t("planning.configSaved");
                          })
                        }
                      />
                    </View>
                  ) : null}
                </Card>
              </>
            ) : null}
            {section === "agenda" ? (
              <>
                <Card>
                  <SectionHeader
                    icon="calendar-month-outline"
                    title={t("planning.agendaTitle")}
                    subtitle={t("planning.agendaBody")}
                  />
                  {/* Theory item 2: chosen if–then plan + contingency
                      and today's planned rest ride the agenda. */}
                  <AgendaPlanLine />
                  <Segmented
                    accessibilityLabel={t("planning.agendaTitle")}
                    options={[
                      { value: "day", label: t("planning.viewDay"), icon: "calendar-today" },
                      {
                        value: "week",
                        label: t("planning.viewWeek"),
                        icon: "calendar-week-outline",
                      },
                    ]}
                    value={agendaView}
                    onChange={(value) => setAgendaView(value as "day" | "week")}
                  />
                  <View style={styles.rowActions}>
                    <AppButton
                      compact
                      label={t("planning.previous")}
                      icon="chevron-left"
                      variant="ghost"
                      onPress={() =>
                        setAnchorKey(addDaysToDateKey(anchor, agendaView === "day" ? -1 : -7))
                      }
                    />
                    <AppButton
                      compact
                      label={t("planning.today")}
                      icon="calendar-today"
                      variant="tonal"
                      onPress={() => setAnchorKey(localDateKey(new Date(), tz))}
                    />
                    <AppButton
                      compact
                      label={t("planning.next")}
                      icon="chevron-right"
                      variant="ghost"
                      onPress={() =>
                        setAnchorKey(addDaysToDateKey(anchor, agendaView === "day" ? 1 : 7))
                      }
                    />
                  </View>
                  <FadeThrough swapKey={agendaSwapKey} style={{ gap: theme.spacing.sm }}>
                    <Text style={ui.dayLabel}>
                      {agendaView === "day"
                        ? formatDay(anchor)
                        : `${formatDay(agendaWindow.startKey)} – ${formatDay(addDaysToDateKey(agendaWindow.endKeyExclusive, -1))}`}
                    </Text>
                    {agendaOccurrences.length === 0
                      ? emptyBlock(
                          "calendar-blank-outline",
                          t("planning.agendaEmpty"),
                          t("planning.agendaEmptyBody"),
                          t("planning.newTask"),
                          () => {
                            resetTaskForm();
                            setTaskFormFirst(true);
                            open("tasks");
                          },
                        )
                      : agendaGroups.map(([key, tasks]) => (
                          <View key={key} style={styles.actions}>
                            {agendaView === "week" ? (
                              <Chip icon="calendar-outline" label={formatDay(key)} />
                            ) : null}
                            {tasks.map((occurrence) => renderTaskRow(occurrence.task, occurrence))}
                          </View>
                        ))}
                  </FadeThrough>
                </Card>
              </>
            ) : null}
            {section === "tasks" ? (
              <>
                {/* Editing (incl. from Agenda) or a fresh FAB tap puts
                    the form first; browsing puts the list first. The
                    form used to always sit below the full task list,
                    so "Editar" looked like nothing happened. */}
                {editingTaskId || editingOccurrence || taskFormFirst ? (
                  <>
                    {taskFormCard}
                    {taskListCard}
                  </>
                ) : (
                  <>
                    {taskListCard}
                    {taskFormCard}
                  </>
                )}
              </>
            ) : null}
            {section === "goals" ? (
              <>
                {/* Form first when adding/editing (like tasks): the
                    form used to sit below the full goal list, so
                    "Editar" looked like nothing happened. */}
                {editingGoalId || goalFormFirst ? (
                  <>
                    {goalFormCard}
                    {goalListCard}
                  </>
                ) : (
                  <>
                    {goalListCard}
                    {goalFormCard}
                  </>
                )}
              </>
            ) : null}
            {section === "sessions" ? (
              <>
                {/* Manual-entry form first when adding (header action),
                    instead of below the by-subject card + session list. */}
                {sessionFormFirst ? (
                  <>
                    {sessionFormCard}
                    {bySubjectCard}
                    {sessionListCard}
                  </>
                ) : (
                  <>
                    {bySubjectCard}
                    {sessionListCard}
                    {sessionFormCard}
                  </>
                )}
              </>
            ) : null}
            {section === "reminders" ? (
              <>
                <Card>
                  <SectionHeader
                    icon="bell-outline"
                    title={t("planning.remindersTitle")}
                    subtitle={t("planning.remindersBody")}
                  />
                  <View style={ui.chips}>
                    <Chip
                      icon={
                        permission === "granted"
                          ? "bell-check-outline"
                          : permission === "denied"
                            ? "bell-off-outline"
                            : "bell-outline"
                      }
                      tone={
                        permission === "granted"
                          ? "success"
                          : permission === "denied"
                            ? "error"
                            : "warning"
                      }
                      label={
                        permission === "granted"
                          ? t("planning.remindersGranted")
                          : permission === "denied"
                            ? t("planning.remindersDenied")
                            : t("planning.remindersTitle")
                      }
                    />
                  </View>
                  <Text style={styles.body}>
                    {permission === "granted"
                      ? t("planning.remindersGranted")
                      : permission === "denied"
                        ? t("planning.remindersDenied")
                        : permission === "unavailable"
                          ? t("planning.remindersUnavailable")
                          : t("planning.remindersBestEffort")}
                  </Text>
                  {permission === "granted" ? (
                    <Text style={styles.body}>{t("planning.remindersBestEffort")}</Text>
                  ) : null}
                  {permission === "undetermined" || permission === "denied" ? (
                    <AppButton
                      label={t("planning.remindersEnable")}
                      icon="bell-outline"
                      variant="primary"
                      onPress={() =>
                        void (async () => {
                          const result = await requestReminderPermission(
                            t("planning.remindersTitle"),
                          );
                          setPermission(result);
                          if (result === "granted") await syncAllReminders().catch(() => undefined);
                        })()
                      }
                    />
                  ) : null}
                </Card>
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
