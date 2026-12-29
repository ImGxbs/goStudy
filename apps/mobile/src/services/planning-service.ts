/**
 * Stage 7 application service: agenda/tasks, goals, timer/Pomodoro,
 * study sessions, and reminder synchronization, scoped to the
 * active profile. Screens call this; they never touch SQLite or
 * expo-notifications directly.
 *
 * Timer state is device-local (schema_meta, per profile) and
 * timestamp-based: every load advances it to "now", persisting any
 * completed focus phases as sessions in the SAME transaction as
 * the new timer state, so backgrounding/restart can neither lose
 * nor double-record a session.
 */
import { dedupeInflight } from "./inflight";
import { logBestEffortFailure } from "./diagnostics-service";
import * as Crypto from "expo-crypto";

import {
  advanceTimer,
  agendaInWindow,
  dayWindow,
  DEFAULT_POMODORO,
  dueClass,
  finishTimer,
  goalProgress,
  idleTimer,
  localDateKey,
  nowIso,
  pauseTimer,
  plannedVsStudied,
  PREFERENCE_KEYS,
  sessionTotals,
  startTimer,
  TimerStateSchema,
  uuidv7,
  weekWindow,
  type AttemptFact,
  type Goal,
  type GoalKind,
  type GoalProgress,
  type PomodoroConfig,
  type StudySession,
  type Subject,
  type SubjectPlanRow,
  type Task,
  type TaskPriority,
  type TimerState,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  GoalRepository,
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
  QuestionRepository,
  StudySessionRepository,
  SubjectRepository,
  TaskRepository,
  TopicRepository,
} from "@study-platform/db";
import { initI18n } from "@study-platform/i18n";

import { NoActiveProfileError } from "./content-service";
import { notificationPort } from "./notifications-service";
import { silenceDuringSchoolHours } from "../product/slice7-logic";
import { loadSlice7Settings } from "../product/slice7-service";
import { desiredTimerNotifications, deviceTimeZone, syncNotifications } from "./planning-logic";
import { desiredOccurrenceNotifications } from "../refinement/refinement2d-logic";
import { assertProfileTokenCurrent, requireProfileContext } from "./profile-guard";
import { getAppDatabase, getThisDeviceId } from "./profile-service";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));
const t = (key: string) => initI18n().t(key);

async function context() {
  const { driver, profileId, token } = await requireProfileContext(getAppDatabase);
  const now = nowIso();
  return {
    driver,
    profileId,
    token,
    now,
    base: {
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      originDeviceId: getThisDeviceId() ?? "unknown-device",
    },
  };
}

type Ctx = Awaited<ReturnType<typeof context>>;

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

export interface PlanningData {
  profileId: string;
  timeZone: string;
  subjects: Subject[];
  topics: Topic[];
  tasks: Task[];
  goals: Goal[];
  goalProgress: Record<string, GoalProgress>;
  sessions: StudySession[];
  timer: TimerState;
  pomodoroConfig: PomodoroConfig;
  weekPlan: SubjectPlanRow[];
  todayMinutes: number;
  todaySessions: number;
  weekMinutes: number;
  weekSessions: number;
}

async function loadAttemptFacts(ctx: Ctx): Promise<AttemptFact[]> {
  const [attempts, questions] = await Promise.all([
    new AttemptRepository(ctx.driver).list(ctx.profileId),
    new QuestionRepository(ctx.driver).list(ctx.profileId, true),
  ]);
  const subjectByQuestion = new Map(questions.map((q) => [q.id, q.subjectId]));
  return attempts.map((a) => ({
    answeredAt: a.answeredAt,
    deletedAt: a.deletedAt,
    subjectId: subjectByQuestion.get(a.questionId) ?? null,
  }));
}

async function loadPlanningDataUncached(): Promise<PlanningData | null> {
  let ctx: Ctx;
  try {
    ctx = await context();
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
  // Advancing on load records focus phases that completed while the
  // app was backgrounded/killed, before anything renders totals.
  const timer = await advanceAndPersistTimer(ctx);
  const timeZone = deviceTimeZone();
  const now = new Date();
  const [subjects, topics, tasks, goals, sessions, attempts, pomodoroConfig] = await Promise.all([
    new SubjectRepository(ctx.driver).listActive(ctx.profileId),
    new TopicRepository(ctx.driver).list(ctx.profileId),
    new TaskRepository(ctx.driver).listForProfile(ctx.profileId),
    new GoalRepository(ctx.driver).list(ctx.profileId),
    new StudySessionRepository(ctx.driver).listForProfile(ctx.profileId),
    loadAttemptFacts(ctx),
    loadPomodoroConfig(ctx),
  ]);
  const progress: Record<string, GoalProgress> = {};
  for (const goal of goals)
    progress[goal.id] = goalProgress(goal, sessions, attempts, now, timeZone);
  const today = sessionTotals(sessions, dayWindow(localDateKey(now, timeZone), timeZone));
  const week = weekWindow(localDateKey(now, timeZone), timeZone);
  const weekTotals = sessionTotals(sessions, week);
  return {
    profileId: ctx.profileId,
    timeZone,
    subjects,
    topics,
    tasks,
    goals,
    goalProgress: progress,
    sessions,
    timer,
    pomodoroConfig,
    weekPlan: plannedVsStudied(tasks, sessions, week),
    todayMinutes: today.minutes,
    todaySessions: today.sessions,
    weekMinutes: weekTotals.minutes,
    weekSessions: weekTotals.sessions,
  };
}

export interface DashboardPlanning {
  agendaToday: number;
  dueTodayOrOverdue: number;
  todayMinutes: number;
  /** First active goal's headline progress, or null when none. */
  goal: { value: number; target: number; unit: "minutes" | "sessions" | "questions" } | null;
}

export async function getDashboardPlanning(): Promise<DashboardPlanning | null> {
  const data = await loadPlanningData().catch((error) => {
    logBestEffortFailure("dashboard_planning_load_failed", error);
    return null;
  });
  if (!data) return null;
  const now = new Date();
  const todayWindow = dayWindow(localDateKey(now, data.timeZone), data.timeZone);
  let goal: DashboardPlanning["goal"] = null;
  for (const candidate of data.goals) {
    const progress = data.goalProgress[candidate.id];
    if (!progress || progress.ended || progress.notStarted) continue;
    if (candidate.targetMinutes !== null) {
      goal = { value: progress.minutes, target: candidate.targetMinutes, unit: "minutes" };
    } else if (candidate.targetSessions !== null) {
      goal = { value: progress.sessions, target: candidate.targetSessions, unit: "sessions" };
    } else if (candidate.targetQuestions !== null) {
      goal = { value: progress.questions, target: candidate.targetQuestions, unit: "questions" };
    }
    break;
  }
  return {
    agendaToday: agendaInWindow(data.tasks, todayWindow).length,
    dueTodayOrOverdue: data.tasks.filter((task) => {
      const cls = dueClass(task, now, data.timeZone);
      return cls === "today" || cls === "overdue";
    }).length,
    todayMinutes: data.todayMinutes,
    goal,
  };
}

/* ------------------------------------------------------------------ */
/* Tasks / agenda                                                      */
/* ------------------------------------------------------------------ */

export interface TaskInput {
  title: string;
  description: string | null;
  subjectId: string | null;
  topicId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  dueAt: string | null;
  reminderAt: string | null;
  priority: TaskPriority;
  /** R2.16 recurrence rule for a series master; undefined keeps existing. */
  recurrence?: import("@study-platform/core").RecurrenceRule | null;
}

export async function saveTask(input: TaskInput, existingId?: string): Promise<Task> {
  const ctx = await context();
  const repo = new TaskRepository(ctx.driver);
  const existing = existingId ? await repo.get(existingId) : null;
  const { recurrence, ...fields } = input;
  const task: Task = {
    ...(existing ?? {
      ...ctx.base,
      id: newId(),
      profileId: ctx.profileId,
      status: "pending" as const,
      completedAt: null,
      recurrence: null,
      seriesId: null,
      occurrenceKey: null,
    }),
    ...fields,
    // Editing a series master edits the series (future occurrences
    // follow; materialized overrides keep their own values).
    recurrence: recurrence === undefined ? (existing?.recurrence ?? null) : recurrence,
    title: input.title.trim(),
    updatedAt: ctx.now,
  };
  await repo.upsert(task);
  await syncTaskReminders(ctx);
  return task;
}

export async function setTaskDone(taskId: string, done: boolean): Promise<void> {
  const ctx = await context();
  const repo = new TaskRepository(ctx.driver);
  const existing = await repo.get(taskId);
  if (!existing) return;
  await repo.upsert({
    ...existing,
    status: done ? "done" : "pending",
    completedAt: done ? ctx.now : null,
    updatedAt: ctx.now,
  });
  await syncTaskReminders(ctx);
}

export async function deleteTask(taskId: string): Promise<void> {
  const ctx = await context();
  await new TaskRepository(ctx.driver).softDelete(taskId, ctx.now);
  await syncTaskReminders(ctx);
}

/* ------------------------------------------------------------------ */
/* Goals                                                               */
/* ------------------------------------------------------------------ */

export interface GoalInput {
  kind: GoalKind;
  targetMinutes: number | null;
  targetSessions: number | null;
  targetQuestions: number | null;
  subjectId: string | null;
}

export async function saveGoal(input: GoalInput, existingId?: string): Promise<Goal> {
  const ctx = await context();
  const repo = new GoalRepository(ctx.driver);
  const existing = existingId ? await repo.get(existingId) : null;
  const goal: Goal = {
    ...(existing ?? {
      ...ctx.base,
      id: newId(),
      profileId: ctx.profileId,
      startsOn: localDateKey(new Date(), deviceTimeZone()),
      endsOn: null,
    }),
    ...input,
    updatedAt: ctx.now,
  };
  await repo.upsert(goal);
  return goal;
}

export async function deleteGoal(goalId: string): Promise<void> {
  const ctx = await context();
  await new GoalRepository(ctx.driver).softDelete(goalId, ctx.now);
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export async function addManualSession(input: {
  subjectId: string | null;
  topicId: string | null;
  startedAt: string;
  durationMinutes: number;
  notes: string | null;
}): Promise<StudySession> {
  const ctx = await context();
  const startedMs = Date.parse(input.startedAt);
  const session: StudySession = {
    ...ctx.base,
    id: newId(),
    profileId: ctx.profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    startedAt: input.startedAt,
    endedAt: new Date(startedMs + input.durationMinutes * 60000).toISOString(),
    durationSeconds: input.durationMinutes * 60,
    kind: "manual",
    notes: input.notes,
  };
  await new StudySessionRepository(ctx.driver).upsert(session);
  return session;
}

/**
 * Sessões C: correct a recorded session in place (subject,
 * topic, start, duration, notes). Kind is preserved — a
 * Pomodoro session stays Pomodoro; only the facts are fixed.
 */
export async function updateSession(
  sessionId: string,
  input: {
    subjectId: string | null;
    topicId: string | null;
    startedAt: string;
    durationMinutes: number;
    notes: string | null;
  },
): Promise<void> {
  const ctx = await context();
  const repo = new StudySessionRepository(ctx.driver);
  const existing = await repo.get(sessionId);
  if (!existing) return;
  const startedMs = Date.parse(input.startedAt);
  await repo.upsert({
    ...existing,
    subjectId: input.subjectId,
    topicId: input.topicId,
    startedAt: input.startedAt,
    endedAt: new Date(startedMs + input.durationMinutes * 60000).toISOString(),
    durationSeconds: input.durationMinutes * 60,
    notes: input.notes,
    updatedAt: ctx.now,
  });
}

export async function deleteSession(sessionId: string): Promise<void> {
  const ctx = await context();
  await new StudySessionRepository(ctx.driver).softDelete(sessionId, ctx.now);
}

/* ------------------------------------------------------------------ */
/* Pomodoro config (portable preferences)                              */
/* ------------------------------------------------------------------ */

async function loadPomodoroConfig(ctx: Ctx): Promise<PomodoroConfig> {
  const prefs = new PreferencesRepository(ctx.driver);
  const read = async (key: string, fallback: number): Promise<number> => {
    const pref = await prefs.get(ctx.profileId, key);
    return typeof pref?.value === "number" && Number.isFinite(pref.value) ? pref.value : fallback;
  };
  const [focusMinutes, breakMinutes, longBreakMinutes, cyclesBeforeLongBreak] = await Promise.all([
    read(PREFERENCE_KEYS.pomodoroFocusMinutes, DEFAULT_POMODORO.focusMinutes),
    read(PREFERENCE_KEYS.pomodoroBreakMinutes, DEFAULT_POMODORO.breakMinutes),
    read(PREFERENCE_KEYS.pomodoroLongBreakMinutes, DEFAULT_POMODORO.longBreakMinutes),
    read(PREFERENCE_KEYS.pomodoroCycles, DEFAULT_POMODORO.cyclesBeforeLongBreak),
  ]);
  const parsed = TimerStateSchema.shape.config.safeParse({
    focusMinutes,
    breakMinutes,
    longBreakMinutes,
    cyclesBeforeLongBreak,
  });
  return parsed.success ? parsed.data : DEFAULT_POMODORO;
}

export async function savePomodoroConfig(config: PomodoroConfig): Promise<void> {
  const ctx = await context();
  const entries: [string, number][] = [
    [PREFERENCE_KEYS.pomodoroFocusMinutes, config.focusMinutes],
    [PREFERENCE_KEYS.pomodoroBreakMinutes, config.breakMinutes],
    [PREFERENCE_KEYS.pomodoroLongBreakMinutes, config.longBreakMinutes],
    [PREFERENCE_KEYS.pomodoroCycles, config.cyclesBeforeLongBreak],
  ];
  await ctx.driver.transaction(async (tx) => {
    const txPrefs = new PreferencesRepository(tx);
    for (const [key, value] of entries) {
      await txPrefs.set({
        profileId: ctx.profileId,
        key,
        value,
        updatedAt: ctx.now,
        originDeviceId: ctx.base.originDeviceId,
      });
    }
  });
  // Apply to an idle timer immediately; a running timer keeps the
  // config it started with (changing phase lengths mid-phase would
  // rewrite history).
  const timer = await readTimerState(ctx);
  if (timer.status === "idle") {
    await writeTimerState(ctx, idleTimer(timer.mode, config, timer.subjectId, timer.topicId));
  }
}

/* ------------------------------------------------------------------ */
/* Timer                                                               */
/* ------------------------------------------------------------------ */

const timerKey = (profileId: string) => `${META_KEYS.timerStatePrefix}${profileId}`;

async function readTimerState(ctx: Ctx): Promise<TimerState> {
  const raw = await new MetaRepository(ctx.driver).get(timerKey(ctx.profileId));
  if (raw) {
    try {
      const parsed = TimerStateSchema.safeParse(JSON.parse(raw) as unknown);
      if (parsed.success) return parsed.data;
    } catch {
      // Corrupt local timer state: fall through to idle rather than crash.
    }
  }
  return idleTimer("pomodoro", await loadPomodoroConfig(ctx));
}

async function writeTimerState(ctx: Ctx, state: TimerState): Promise<void> {
  await new MetaRepository(ctx.driver).set(timerKey(ctx.profileId), JSON.stringify(state));
}

/**
 * Advance to now, recording completed focus phases as sessions in
 * the same transaction as the persisted timer state (exactly-once).
 * Returns the current state plus phases completed by this advance
 * (for vibration/feedback when it happens in the foreground).
 */
export async function advanceAndPersistTimer(ctx?: Ctx): Promise<TimerState> {
  const contextValue = ctx ?? (await context());
  const state = await readTimerState(contextValue);
  const { state: advanced, events } = advanceTimer(state, Date.now());
  const focusEvents = events.filter((event) => event.phase === "focus");
  if (events.length === 0) return state;
  await contextValue.driver.transaction(async (tx) => {
    const sessions = new StudySessionRepository(tx);
    for (const event of focusEvents) {
      await sessions.upsert({
        ...contextValue.base,
        id: newId(),
        profileId: contextValue.profileId,
        subjectId: state.subjectId,
        topicId: state.topicId,
        startedAt: new Date(event.startedAtMs).toISOString(),
        endedAt: new Date(event.endedAtMs).toISOString(),
        durationSeconds: event.durationSeconds,
        kind: "pomodoro",
        notes: null,
      });
    }
    await new MetaRepository(tx).set(timerKey(contextValue.profileId), JSON.stringify(advanced));
  });
  await syncTimerNotifications(advanced, contextValue.token);
  return advanced;
}

export interface TimerActionResult {
  timer: TimerState;
  /** Minutes recorded by this action (finish), when any. */
  recordedMinutes: number | null;
}

async function persistTimer(ctx: Ctx, state: TimerState): Promise<TimerState> {
  await writeTimerState(ctx, state);
  await syncTimerNotifications(state, ctx.token);
  return state;
}

export async function configureIdleTimer(input: {
  mode: "free" | "pomodoro";
  subjectId: string | null;
  topicId: string | null;
  /** Metas A+: one-off focus length (what is left of the goal).
   * Only this idle timer's snapshot changes — the saved Pomodoro
   * config is untouched. */
  focusMinutes?: number;
}): Promise<TimerState> {
  const ctx = await context();
  const current = await readTimerState(ctx);
  if (current.status !== "idle") return current;
  const saved = await loadPomodoroConfig(ctx);
  const config =
    input.focusMinutes !== undefined
      ? { ...saved, focusMinutes: Math.min(180, Math.max(1, Math.round(input.focusMinutes))) }
      : saved;
  return persistTimer(ctx, idleTimer(input.mode, config, input.subjectId, input.topicId));
}

export async function startOrResumeTimer(): Promise<TimerState> {
  const ctx = await context();
  const advanced = await advanceAndPersistTimer(ctx);
  return persistTimer(ctx, startTimer(advanced, Date.now()));
}

export async function pauseCurrentTimer(): Promise<TimerState> {
  const ctx = await context();
  const advanced = await advanceAndPersistTimer(ctx);
  return persistTimer(ctx, pauseTimer(advanced, Date.now()));
}

export async function resetCurrentTimer(): Promise<TimerState> {
  const ctx = await context();
  const current = await readTimerState(ctx);
  // Timer C+: the next idle carries the saved config, so times
  // adjusted while running really apply to the next focus (and a
  // consumed one-off meta snapshot does not linger). Subject,
  // topic and mode are preserved; the engine is untouched.
  const idle = idleTimer(
    current.mode,
    await loadPomodoroConfig(ctx),
    current.subjectId,
    current.topicId,
  );
  return persistTimer(ctx, idle);
}

export async function finishCurrentTimer(): Promise<TimerActionResult> {
  const ctx = await context();
  const advanced = await advanceAndPersistTimer(ctx);
  const { state: finished, session } = finishTimer(advanced, Date.now());
  // Same next-idle rule as reset: saved config, preserved
  // mode/subject/topic (see resetCurrentTimer).
  const state = idleTimer(
    finished.mode,
    await loadPomodoroConfig(ctx),
    finished.subjectId,
    finished.topicId,
  );
  await ctx.driver.transaction(async (tx) => {
    if (session) {
      await new StudySessionRepository(tx).upsert({
        ...ctx.base,
        id: newId(),
        profileId: ctx.profileId,
        subjectId: advanced.subjectId,
        topicId: advanced.topicId,
        startedAt: new Date(session.startedAtMs).toISOString(),
        endedAt: new Date(session.endedAtMs).toISOString(),
        durationSeconds: session.durationSeconds,
        kind: session.kind,
        notes: null,
      });
    }
    await new MetaRepository(tx).set(timerKey(ctx.profileId), JSON.stringify(state));
  });
  await syncTimerNotifications(state, ctx.token);
  return {
    timer: state,
    recordedMinutes: session ? Math.round(session.durationSeconds / 60) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Reminder synchronization (best-effort, never blocks CRUD)           */
/* ------------------------------------------------------------------ */

async function syncTaskReminders(ctx: Ctx): Promise<void> {
  try {
    const port = notificationPort(t("planning.remindersTitle"));
    if (!port) return;
    const tasks = await new TaskRepository(ctx.driver).listForProfile(ctx.profileId);
    // M1: notification identifiers are device-global; a stale sync
    // must never cancel the new profile's reminders.
    assertProfileTokenCurrent(ctx.token);
    // R2.16: recurring series contribute their next occurrences
    // (14-day horizon, capped); plain tasks keep their reminder.
    const desired = desiredOccurrenceNotifications(tasks, Date.now(), deviceTimeZone(), {
      title: t("planning.notifTaskTitle"),
    });
    // Slice 7 school-hours mode silences agenda reminders at school
    // (Pomodoro phase-end alerts stay: that is an active session).
    const slice7 = await loadSlice7Settings().catch(() => null);
    await syncNotifications(
      port,
      slice7 ? silenceDuringSchoolHours(desired, slice7.schoolHours, deviceTimeZone()) : desired,
      "task-",
    );
  } catch (error) {
    // Notifications are best-effort (R5); CRUD already succeeded.
    logBestEffortFailure("task_reminder_sync_failed", error);
  }
}

async function syncTimerNotifications(state: TimerState, token: Ctx["token"]): Promise<void> {
  try {
    assertProfileTokenCurrent(token);
    const port = notificationPort(t("planning.remindersTitle"));
    if (!port) return;
    await syncNotifications(
      port,
      desiredTimerNotifications(state, {
        focusDoneTitle: t("planning.notifFocusDone"),
        focusDoneBody: t("planning.notifFocusDoneBody"),
        breakDoneTitle: t("planning.notifBreakDone"),
        breakDoneBody: t("planning.notifBreakDoneBody"),
      }),
      "timer-phase-",
    );
  } catch (error) {
    // Best-effort; the timestamp-based timer stays correct regardless.
    logBestEffortFailure("timer_notification_sync_failed", error);
  }
}

/** Re-sync all reminders (e.g. after permission is granted/import). */
export async function syncAllReminders(): Promise<void> {
  const ctx = await context();
  await syncTaskReminders(ctx);
  await syncTimerNotifications(await readTimerState(ctx), ctx.token);
}

/** Perf: concurrent composed loaders share one load (see inflight). */
export function loadPlanningData(): Promise<PlanningData | null> {
  return dedupeInflight("planning-data", loadPlanningDataUncached);
}

/**
 * Perf: timer-only load for the focus overlay tick. Previously the
 * overlay ran the full planning load (7 tables + derivations)
 * every second just to read the clock.
 */
export async function loadTimerStateOnly(): Promise<TimerState | null> {
  try {
    const ctx = await context();
    return await advanceAndPersistTimer(ctx);
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
}
