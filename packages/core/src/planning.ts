/**
 * Planning and productivity domain (Stage 7): agenda/tasks, goals,
 * study sessions, Pomodoro/free timer state machine, and explicit
 * local-timezone date math.
 *
 * Decision (DATA_MODEL proposal, confirmed in Stage 7): ONE `Task`
 * entity with an optional time block (`startsAt`/`endsAt`). A task
 * with a time block is an agenda/calendar item; a task without one
 * is a plain to-do (optionally with `dueAt`). There is no separate
 * AgendaEvent entity, so agenda and task list can never disagree.
 *
 * Recurrence (Refinement 2 R2.16): a series master task carries a
 * `RecurrenceRule`; occurrences are expanded virtually on local
 * calendar dates (DST-safe — wall-clock times are re-derived per
 * occurrence via `zonedTimeToUtc`). Per-occurrence completion/edits
 * materialize as override tasks (`seriesId` + `occurrenceKey`);
 * skipped occurrences are `exceptions` on the rule. See
 * `expandRecurrence` below and docs/REFINEMENT2D-NOTES.md.
 *
 * All instants are stored as UTC ISO 8601. Calendar concepts (today,
 * this week, goal windows) are computed in an explicit IANA time
 * zone passed by the caller (the device zone in the app), never by
 * silently assuming UTC days.
 */
import { z } from "zod";

const isoDateTime = z.string().datetime({ offset: true });
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

const mergeFields = {
  id: z.string().min(1),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
};

/* ------------------------------------------------------------------ */
/* Tasks / agenda                                                      */
/* ------------------------------------------------------------------ */

export const TaskPrioritySchema = z.enum(["low", "normal", "high"]);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskStatusSchema = z.enum(["pending", "done"]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

/**
 * R2.16 recurrence rule, stored on the series master task.
 * - `daily`: every `interval` days from the anchor date.
 * - `weekly`: on `weekdays` (0=Sunday..6=Saturday) every `interval`
 *   weeks, weeks counted from the Monday of the anchor week.
 * - `custom`: like weekly, but the weekday set is user-chosen
 *   (e.g. Mon/Wed/Fri) — same expansion, distinct UI intent.
 * `untilKey` (inclusive local date) and/or `count` (total
 * occurrences including the anchor) bound the series; whichever
 * ends first wins. `exceptions` are occurrence date keys the user
 * deleted individually; they never expand.
 */
export const RecurrenceRuleSchema = z
  .object({
    freq: z.enum(["daily", "weekly", "custom"]),
    interval: z.number().int().min(1).max(52).default(1),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    untilKey: dateKey.nullable().default(null),
    count: z.number().int().min(1).max(1000).nullable().default(null),
    exceptions: z.array(dateKey).max(1000).default([]),
  })
  .refine((r) => r.freq === "daily" || r.weekdays.length > 0, {
    message: "weekly/custom recurrence needs at least one weekday",
  })
  .refine((r) => new Set(r.weekdays).size === r.weekdays.length, {
    message: "weekdays must be unique",
  });
export type RecurrenceRule = z.output<typeof RecurrenceRuleSchema>;

export const TaskSchema = z
  .object({
    ...mergeFields,
    profileId: z.string().min(1),
    title: z.string().trim().min(1).max(300),
    description: z.string().max(5000).nullable(),
    subjectId: z.string().min(1).nullable(),
    topicId: z.string().min(1).nullable(),
    /** Agenda time block; both null = plain task, both set = agenda item. */
    startsAt: isoDateTime.nullable(),
    endsAt: isoDateTime.nullable(),
    /** Optional deadline, independent of the time block. */
    dueAt: isoDateTime.nullable(),
    /** When a local reminder should fire; null = no reminder. */
    reminderAt: isoDateTime.nullable(),
    priority: TaskPrioritySchema,
    status: TaskStatusSchema,
    completedAt: isoDateTime.nullable(),
    /* Refinement 2 R2.16 recurrence. Additive with defaults so older
     * .studyprofile files import unchanged; older apps strip them.
     * Master: recurrence set, seriesId/occurrenceKey null.
     * Override (one edited/completed occurrence): recurrence null,
     * seriesId = master id, occurrenceKey = occurrence local date. */
    recurrence: RecurrenceRuleSchema.nullable().default(null),
    seriesId: z.string().min(1).nullable().default(null),
    occurrenceKey: dateKey.nullable().default(null),
  })
  .refine((t) => (t.startsAt === null) === (t.endsAt === null), {
    message: "startsAt and endsAt must be set together",
  })
  .refine((t) => !t.startsAt || !t.endsAt || t.endsAt > t.startsAt, {
    message: "endsAt must be after startsAt",
  })
  .refine((t) => t.status !== "done" || t.completedAt !== null, {
    message: "done tasks need completedAt",
  })
  .refine((t) => !(t.recurrence && t.seriesId), {
    message: "a task is either a series master or an occurrence override, not both",
  })
  .refine((t) => (t.seriesId === null) === (t.occurrenceKey === null), {
    message: "seriesId and occurrenceKey must be set together",
  });
export type Task = z.infer<typeof TaskSchema>;

/** Defaults for the R2.16 task fields (fixtures/constructors). */
export const TASK_FIELD_DEFAULTS = {
  recurrence: null,
  seriesId: null,
  occurrenceKey: null,
} as const;

/** A task shown on the agenda/calendar (has a time block). */
export const isAgendaTask = (task: Task): boolean => task.startsAt !== null;

/** True for a recurring series master (occurrences expand from it). */
export const isSeriesMaster = (task: Task): boolean => task.recurrence !== null;

/** True for a materialized single-occurrence override. */
export const isOccurrenceOverride = (task: Task): boolean => task.seriesId !== null;

/**
 * Expand a recurrence rule into occurrence local date keys inside
 * `[windowStartKey, windowEndKeyExclusive)`. Pure calendar math on
 * date keys — DST never shifts an occurrence to another day; the
 * caller derives each occurrence's wall-clock instants with
 * `zonedTimeToUtc`. The anchor date is the series' first occurrence
 * date (master start/due local date) and always counts toward
 * `count`, even when it falls before the window. Exceptions are
 * removed. Expansion is capped (`cap`, default 400) so a daily
 * series over a huge window cannot run away.
 */
export function expandRecurrence(
  rule: RecurrenceRule,
  anchorKey: string,
  windowStartKey: string,
  windowEndKeyExclusive: string,
  cap = 400,
): string[] {
  if (windowEndKeyExclusive <= windowStartKey || cap <= 0) return [];
  const exceptions = new Set(rule.exceptions);
  const out: string[] = [];
  let produced = 0; // occurrences from the anchor, for `count`
  const consider = (key: string): boolean => {
    // Returns false when the series is exhausted.
    if (key < anchorKey) return true;
    if (rule.untilKey && key > rule.untilKey) return false;
    produced += 1;
    if (rule.count !== null && produced > rule.count) return false;
    if (key >= windowStartKey && key < windowEndKeyExclusive && !exceptions.has(key)) {
      out.push(key);
    }
    return out.length < cap;
  };
  if (rule.freq === "daily") {
    // Jump straight to the first step >= window start when unbounded
    // by count; with count we must count from the anchor.
    let key = anchorKey;
    if (rule.count === null && windowStartKey > anchorKey) {
      const diff = daysBetweenKeys(anchorKey, windowStartKey);
      const steps = Math.floor(diff / rule.interval);
      key = addDaysToDateKey(anchorKey, steps * rule.interval);
      if (key < windowStartKey) key = addDaysToDateKey(key, rule.interval);
    }
    while (key < windowEndKeyExclusive) {
      if (!consider(key)) break;
      key = addDaysToDateKey(key, rule.interval);
    }
    return out;
  }
  // weekly / custom: iterate weeks from the anchor week's Monday.
  const weekdays = [...rule.weekdays].sort((a, b) => a - b);
  const anchorMonday = addDaysToDateKey(anchorKey, -((weekdayOfDateKey(anchorKey) + 6) % 7));
  let weekStart = anchorMonday;
  if (rule.count === null && windowStartKey > anchorMonday) {
    const diffWeeks = Math.floor(daysBetweenKeys(anchorMonday, windowStartKey) / 7);
    const steps = Math.floor(diffWeeks / rule.interval);
    weekStart = addDaysToDateKey(anchorMonday, steps * rule.interval * 7);
  }
  outer: while (weekStart < windowEndKeyExclusive) {
    for (const weekday of weekdays) {
      const offset = (weekday + 6) % 7; // Monday-based offset
      const key = addDaysToDateKey(weekStart, offset);
      if (key >= windowEndKeyExclusive && rule.count === null) break outer;
      if (!consider(key)) break outer;
    }
    weekStart = addDaysToDateKey(weekStart, rule.interval * 7);
  }
  return out;
}

/** Whole calendar days from `fromKey` to `toKey` (negative if before). */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) /
      86_400_000,
  );
}

/** First occurrence key strictly after `afterKey`, or null if ended. */
export function nextOccurrenceKey(
  rule: RecurrenceRule,
  anchorKey: string,
  afterKey: string,
): string | null {
  const horizon = rule.untilKey
    ? addDaysToDateKey(rule.untilKey, 1)
    : addDaysToDateKey(afterKey, 366 * 3);
  const keys = expandRecurrence(rule, anchorKey, addDaysToDateKey(afterKey, 1), horizon, 1);
  return keys[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Goals                                                               */
/* ------------------------------------------------------------------ */

export const GoalKindSchema = z.enum(["daily", "weekly", "monthly"]);
export type GoalKind = z.infer<typeof GoalKindSchema>;

const target = z.number().int().min(1).max(100_000).nullable();

export const GoalSchema = z
  .object({
    ...mergeFields,
    profileId: z.string().min(1),
    kind: GoalKindSchema,
    /** At least one target must be set (minutes and/or sessions/questions). */
    targetMinutes: target,
    targetSessions: target,
    targetQuestions: target,
    subjectId: z.string().min(1).nullable(),
    /** Local date (YYYY-MM-DD) the goal starts counting from. */
    startsOn: dateKey,
    /** Local date the goal stops; null = ongoing, window rolls per period. */
    endsOn: dateKey.nullable(),
  })
  .refine(
    (g) => g.targetMinutes !== null || g.targetSessions !== null || g.targetQuestions !== null,
    {
      message: "a goal needs at least one target",
    },
  )
  .refine((g) => !g.endsOn || g.endsOn >= g.startsOn, {
    message: "endsOn must not be before startsOn",
  });
export type Goal = z.infer<typeof GoalSchema>;

/* ------------------------------------------------------------------ */
/* Study sessions (history)                                            */
/* ------------------------------------------------------------------ */

export const StudySessionKindSchema = z.enum(["manual", "free", "pomodoro"]);
export type StudySessionKind = z.infer<typeof StudySessionKindSchema>;

export const StudySessionSchema = z
  .object({
    ...mergeFields,
    profileId: z.string().min(1),
    subjectId: z.string().min(1).nullable(),
    topicId: z.string().min(1).nullable(),
    startedAt: isoDateTime,
    endedAt: isoDateTime,
    /** Authoritative studied time; may be < ended-started when paused. */
    durationSeconds: z
      .number()
      .int()
      .min(0)
      .max(7 * 24 * 3600),
    kind: StudySessionKindSchema,
    notes: z.string().max(5000).nullable(),
  })
  .refine((s) => s.endedAt >= s.startedAt, { message: "endedAt must not be before startedAt" });
export type StudySession = z.infer<typeof StudySessionSchema>;

/* ------------------------------------------------------------------ */
/* Local-timezone date math (explicit IANA zone)                       */
/* ------------------------------------------------------------------ */

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Wall-clock parts of an instant in `timeZone`. */
export function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dateKeyOf = (p: { year: number; month: number; day: number }): string =>
  `${p.year}-${pad(p.month)}-${pad(p.day)}`;

/** Local calendar date (YYYY-MM-DD) containing `instant` in `timeZone`. */
export function localDateKey(instant: Date, timeZone: string): string {
  return dateKeyOf(localParts(instant, timeZone));
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  if (!year || !month || !day) throw new Error(`Invalid date key: ${key}`);
  return { year, month, day };
}

/** Add whole calendar days to a date key (pure calendar math, DST-free). */
export function addDaysToDateKey(key: string, days: number): string {
  const { year, month, day } = parseDateKey(key);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return dateKeyOf({
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  });
}

/** Weekday of a date key: 0 = Sunday … 6 = Saturday (calendar math). */
export function weekdayOfDateKey(key: string): number {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * UTC instant of a wall-clock time in `timeZone`. Iteratively refines
 * the zone offset, so DST transitions resolve correctly. A wall time
 * inside a spring-forward gap resolves to the instant the refined
 * offset produces (shifted forward); an ambiguous fall-back time
 * resolves to one of the two occurrences — both documented, neither
 * silently treated as UTC.
 */
export function zonedTimeToUtc(
  key: string,
  hour: number,
  minute: number,
  timeZone: string,
  second = 0,
): Date {
  const { year, month, day } = parseDateKey(key);
  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = targetUtcMs;
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = asUtc - guess;
    const next = targetUtcMs - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

export const startOfLocalDayUtc = (key: string, timeZone: string): Date =>
  zonedTimeToUtc(key, 0, 0, timeZone);

export interface TimeWindow {
  /** Inclusive start instant. */
  start: Date;
  /** Exclusive end instant. */
  end: Date;
  startKey: string;
  endKeyExclusive: string;
}

function windowFromKeys(startKey: string, endKeyExclusive: string, timeZone: string): TimeWindow {
  return {
    start: startOfLocalDayUtc(startKey, timeZone),
    end: startOfLocalDayUtc(endKeyExclusive, timeZone),
    startKey,
    endKeyExclusive,
  };
}

export const dayWindow = (key: string, timeZone: string): TimeWindow =>
  windowFromKeys(key, addDaysToDateKey(key, 1), timeZone);

/** Week window, Monday–Sunday (documented choice for weekly goals/agenda). */
export function weekWindow(key: string, timeZone: string): TimeWindow {
  const sinceMonday = (weekdayOfDateKey(key) + 6) % 7;
  const monday = addDaysToDateKey(key, -sinceMonday);
  return windowFromKeys(monday, addDaysToDateKey(monday, 7), timeZone);
}

export function monthWindow(key: string, timeZone: string): TimeWindow {
  const { year, month } = parseDateKey(key);
  const first = `${year}-${pad(month)}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
  return windowFromKeys(first, next, timeZone);
}

/** Current goal period window containing `now` in `timeZone`. */
export function goalWindow(kind: GoalKind, now: Date, timeZone: string): TimeWindow {
  const key = localDateKey(now, timeZone);
  return kind === "daily"
    ? dayWindow(key, timeZone)
    : kind === "weekly"
      ? weekWindow(key, timeZone)
      : monthWindow(key, timeZone);
}

const inWindow = (iso: string, w: TimeWindow): boolean => {
  const t = Date.parse(iso);
  return t >= w.start.getTime() && t < w.end.getTime();
};

/* ------------------------------------------------------------------ */
/* Agenda grouping / due classification                                */
/* ------------------------------------------------------------------ */

/**
 * Group agenda tasks by the local date they start on. A task that
 * starts before midnight and ends after belongs to its start day
 * (documented; it still shows its real end time).
 */
export function groupAgendaByDay(tasks: readonly Task[], timeZone: string): Map<string, Task[]> {
  const groups = new Map<string, Task[]>();
  const agenda = tasks
    .filter((t) => !t.deletedAt && t.startsAt)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  for (const task of agenda) {
    const key = localDateKey(new Date(task.startsAt as string), timeZone);
    const list = groups.get(key) ?? [];
    list.push(task);
    groups.set(key, list);
  }
  return groups;
}

/** Agenda tasks whose start falls in `window`, chronological. */
export function agendaInWindow(tasks: readonly Task[], window: TimeWindow): Task[] {
  return tasks
    .filter((t) => !t.deletedAt && t.startsAt && inWindow(t.startsAt, window))
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
}

export type DueClass = "overdue" | "today" | "upcoming" | "none";

/** Classify a pending task's due/start instant against local today. */
export function dueClass(task: Task, now: Date, timeZone: string): DueClass {
  const instant = task.dueAt ?? task.startsAt;
  if (!instant || task.status === "done") return "none";
  const key = localDateKey(new Date(instant), timeZone);
  const today = localDateKey(now, timeZone);
  if (key < today) return "overdue";
  if (key === today) return "today";
  return "upcoming";
}

/* ------------------------------------------------------------------ */
/* Goal progress + totals (from real records only)                     */
/* ------------------------------------------------------------------ */

export interface AttemptFact {
  answeredAt: string;
  deletedAt: string | null;
  /** Resolved via the attempt's question; null when unknown/deleted. */
  subjectId: string | null;
}

export interface GoalProgress {
  window: TimeWindow;
  minutes: number;
  sessions: number;
  questions: number;
  /** 0..1 per set target; null when that target is not set. */
  minutesRatio: number | null;
  sessionsRatio: number | null;
  questionsRatio: number | null;
  /** True only when every set target is met in the current window. */
  met: boolean;
  /** Goal has ended (endsOn before today) — progress is historical. */
  ended: boolean;
  /** Goal has not started yet (startsOn after today). */
  notStarted: boolean;
}

export function goalProgress(
  goal: Goal,
  sessions: readonly StudySession[],
  attempts: readonly AttemptFact[],
  now: Date,
  timeZone: string,
): GoalProgress {
  const window = goalWindow(goal.kind, now, timeZone);
  const today = localDateKey(now, timeZone);
  const subjectOk = (subjectId: string | null) => !goal.subjectId || subjectId === goal.subjectId;
  const liveSessions = sessions.filter(
    (s) => !s.deletedAt && subjectOk(s.subjectId) && inWindow(s.startedAt, window),
  );
  const minutes = Math.floor(liveSessions.reduce((sum, s) => sum + s.durationSeconds, 0) / 60);
  const questions = attempts.filter(
    (a) => !a.deletedAt && subjectOk(a.subjectId) && inWindow(a.answeredAt, window),
  ).length;
  const ratio = (value: number, targetValue: number | null) =>
    targetValue === null ? null : Math.min(1, value / targetValue);
  const ratios = [
    ratio(minutes, goal.targetMinutes),
    ratio(liveSessions.length, goal.targetSessions),
    ratio(questions, goal.targetQuestions),
  ];
  return {
    window,
    minutes,
    sessions: liveSessions.length,
    questions,
    minutesRatio: ratios[0] ?? null,
    sessionsRatio: ratios[1] ?? null,
    questionsRatio: ratios[2] ?? null,
    met: ratios.every((r) => r === null || r >= 1),
    ended: goal.endsOn !== null && goal.endsOn < today,
    notStarted: goal.startsOn > today,
  };
}

export interface SessionTotals {
  seconds: number;
  minutes: number;
  sessions: number;
}

export function sessionTotals(
  sessions: readonly StudySession[],
  window: TimeWindow,
): SessionTotals {
  const live = sessions.filter((s) => !s.deletedAt && inWindow(s.startedAt, window));
  const seconds = live.reduce((sum, s) => sum + s.durationSeconds, 0);
  return { seconds, minutes: Math.floor(seconds / 60), sessions: live.length };
}

export interface SubjectPlanRow {
  subjectId: string | null;
  /** Planned minutes from agenda time blocks starting in the window. */
  plannedMinutes: number;
  plannedBlocks: number;
  /** Studied minutes from sessions starting in the window. */
  studiedMinutes: number;
  sessions: number;
}

/**
 * Planned vs studied per subject for a window — raw numbers only.
 * No scoring, streaks, or recommendations (Stage 8 owns those).
 */
export function plannedVsStudied(
  tasks: readonly Task[],
  sessions: readonly StudySession[],
  window: TimeWindow,
): SubjectPlanRow[] {
  const rows = new Map<string, SubjectPlanRow>();
  const rowFor = (subjectId: string | null): SubjectPlanRow => {
    const key = subjectId ?? "";
    let row = rows.get(key);
    if (!row) {
      row = { subjectId, plannedMinutes: 0, plannedBlocks: 0, studiedMinutes: 0, sessions: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const task of tasks) {
    if (task.deletedAt || !task.startsAt || !task.endsAt || !inWindow(task.startsAt, window))
      continue;
    const row = rowFor(task.subjectId);
    row.plannedMinutes += Math.round((Date.parse(task.endsAt) - Date.parse(task.startsAt)) / 60000);
    row.plannedBlocks++;
  }
  for (const session of sessions) {
    if (session.deletedAt || !inWindow(session.startedAt, window)) continue;
    const row = rowFor(session.subjectId);
    row.studiedMinutes += Math.floor(session.durationSeconds / 60);
    row.sessions++;
  }
  return [...rows.values()].sort(
    (a, b) => b.plannedMinutes + b.studiedMinutes - (a.plannedMinutes + a.studiedMinutes),
  );
}

/* ------------------------------------------------------------------ */
/* Timer / Pomodoro state machine (timestamp-based, background-safe)   */
/* ------------------------------------------------------------------ */

export const PomodoroConfigSchema = z.object({
  focusMinutes: z.number().int().min(1).max(180),
  breakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(1).max(120),
  cyclesBeforeLongBreak: z.number().int().min(1).max(12),
});
export type PomodoroConfig = z.infer<typeof PomodoroConfigSchema>;

export const DEFAULT_POMODORO: PomodoroConfig = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};

export const TimerPhaseSchema = z.enum(["focus", "break", "longBreak"]);
export type TimerPhase = z.infer<typeof TimerPhaseSchema>;

/**
 * Persisted timer state (device-local, never exported). Elapsed time
 * is ALWAYS derived from wall-clock timestamps (`segmentStartedAtMs`
 * + `phaseAccumulatedMs`), never from a ticking counter, so
 * backgrounding, process death, and restart cannot lose or gain time.
 */
export const TimerStateSchema = z.object({
  mode: z.enum(["free", "pomodoro"]),
  phase: TimerPhaseSchema,
  status: z.enum(["idle", "running", "paused"]),
  subjectId: z.string().nullable(),
  topicId: z.string().nullable(),
  config: PomodoroConfigSchema,
  /** 1-based focus cycle currently in progress. */
  cycle: z.number().int().min(1),
  completedFocusCycles: z.number().int().min(0),
  /** Wall time the whole timer session first started; null when idle. */
  sessionStartedAtMs: z.number().nullable(),
  /** Wall time the current phase first started (for session records). */
  phaseStartedAtMs: z.number().nullable(),
  /** Elapsed ms accumulated in the current phase before this segment. */
  phaseAccumulatedMs: z.number().min(0),
  /** Wall time the current running segment began; null when paused/idle. */
  segmentStartedAtMs: z.number().nullable(),
});
export type TimerState = z.infer<typeof TimerStateSchema>;

export function idleTimer(
  mode: "free" | "pomodoro",
  config: PomodoroConfig = DEFAULT_POMODORO,
  subjectId: string | null = null,
  topicId: string | null = null,
): TimerState {
  return {
    mode,
    phase: "focus",
    status: "idle",
    subjectId,
    topicId,
    config: PomodoroConfigSchema.parse(config),
    cycle: 1,
    completedFocusCycles: 0,
    sessionStartedAtMs: null,
    phaseStartedAtMs: null,
    phaseAccumulatedMs: 0,
    segmentStartedAtMs: null,
  };
}

export function phaseDurationMs(state: TimerState): number {
  if (state.mode === "free") return Number.POSITIVE_INFINITY;
  const minutes =
    state.phase === "focus"
      ? state.config.focusMinutes
      : state.phase === "break"
        ? state.config.breakMinutes
        : state.config.longBreakMinutes;
  return minutes * 60_000;
}

/** Elapsed ms in the current phase at `nowMs` (pause-aware). */
export function timerElapsedMs(state: TimerState, nowMs: number): number {
  if (state.status !== "running" || state.segmentStartedAtMs === null) {
    return state.phaseAccumulatedMs;
  }
  return state.phaseAccumulatedMs + Math.max(0, nowMs - state.segmentStartedAtMs);
}

/** Remaining ms in a Pomodoro phase; null for the free timer. */
export function timerRemainingMs(state: TimerState, nowMs: number): number | null {
  if (state.mode === "free") return null;
  return Math.max(0, phaseDurationMs(state) - timerElapsedMs(state, nowMs));
}

/** Wall instant the current running phase ends; null if not applicable. */
export function timerPhaseEndsAtMs(state: TimerState): number | null {
  if (state.mode === "free" || state.status !== "running" || state.segmentStartedAtMs === null) {
    return null;
  }
  return state.segmentStartedAtMs + (phaseDurationMs(state) - state.phaseAccumulatedMs);
}

export function startTimer(state: TimerState, nowMs: number): TimerState {
  if (state.status === "running") return state;
  return {
    ...state,
    status: "running",
    sessionStartedAtMs: state.sessionStartedAtMs ?? nowMs,
    phaseStartedAtMs: state.phaseStartedAtMs ?? nowMs,
    segmentStartedAtMs: nowMs,
  };
}

export function pauseTimer(state: TimerState, nowMs: number): TimerState {
  if (state.status !== "running") return state;
  return {
    ...state,
    status: "paused",
    phaseAccumulatedMs: timerElapsedMs(state, nowMs),
    segmentStartedAtMs: null,
  };
}

export const resumeTimer = startTimer;

export function resetTimer(state: TimerState): TimerState {
  return idleTimer(state.mode, state.config, state.subjectId, state.topicId);
}

export interface PhaseCompletedEvent {
  phase: TimerPhase;
  cycle: number;
  /** Real wall boundaries of the completed phase. */
  startedAtMs: number;
  endedAtMs: number;
  durationSeconds: number;
}

export interface AdvanceResult {
  state: TimerState;
  events: PhaseCompletedEvent[];
}

function nextPhase(state: TimerState): { phase: TimerPhase; cycle: number; completed: number } {
  if (state.phase === "focus") {
    const completed = state.completedFocusCycles + 1;
    const long = completed % state.config.cyclesBeforeLongBreak === 0;
    return { phase: long ? "longBreak" : "break", cycle: state.cycle, completed };
  }
  return { phase: "focus", cycle: state.cycle + 1, completed: state.completedFocusCycles };
}

/**
 * Advance a running Pomodoro to `nowMs`, emitting one event per
 * completed phase. Handles arbitrarily long backgrounding (multiple
 * phases) by walking real phase boundaries; the returned state is
 * running in the correct current phase with correct accumulated ms.
 * Focus events are what the caller persists as study sessions —
 * exactly once, in the same transaction as the new timer state.
 */
export function advanceTimer(state: TimerState, nowMs: number): AdvanceResult {
  const events: PhaseCompletedEvent[] = [];
  let current = state;
  // Bound the loop: even a week away at 1-minute phases is finite,
  // but never loop unboundedly on corrupt state.
  for (let guard = 0; guard < 10_000; guard++) {
    if (current.mode === "free" || current.status !== "running") break;
    const endsAt = timerPhaseEndsAtMs(current);
    if (endsAt === null || nowMs < endsAt) break;
    events.push({
      phase: current.phase,
      cycle: current.cycle,
      startedAtMs: current.phaseStartedAtMs ?? endsAt - phaseDurationMs(current),
      endedAtMs: endsAt,
      durationSeconds: Math.round(phaseDurationMs(current) / 1000),
    });
    const next = nextPhase(current);
    current = {
      ...current,
      phase: next.phase,
      cycle: next.cycle,
      completedFocusCycles: next.completed,
      phaseStartedAtMs: endsAt,
      phaseAccumulatedMs: 0,
      segmentStartedAtMs: endsAt,
    };
  }
  return { state: current, events };
}

export interface FinishedTimer {
  state: TimerState;
  /** Session to record, or null when nothing worth recording elapsed. */
  session: {
    startedAtMs: number;
    endedAtMs: number;
    durationSeconds: number;
    kind: "free" | "pomodoro";
  } | null;
}

/**
 * Finish/stop the timer. A free timer records its (pause-excluded)
 * elapsed time; a Pomodoro stopped mid-focus records the partial
 * focus when at least a minute elapsed. Stopping during a break
 * records nothing new (the focus was already recorded at phase end).
 * Sub-minute fragments are discarded rather than inflating history.
 */
export function finishTimer(state: TimerState, nowMs: number): FinishedTimer {
  const idle = resetTimer(state);
  if (state.status === "idle" || state.sessionStartedAtMs === null) {
    return { state: idle, session: null };
  }
  const elapsedMs = timerElapsedMs(state, nowMs);
  const durationSeconds = Math.floor(elapsedMs / 1000);
  if (state.mode === "pomodoro" && state.phase !== "focus") {
    return { state: idle, session: null };
  }
  if (durationSeconds < 60) return { state: idle, session: null };
  return {
    state: idle,
    session: {
      startedAtMs:
        state.mode === "free"
          ? state.sessionStartedAtMs
          : (state.phaseStartedAtMs ?? state.sessionStartedAtMs),
      endedAtMs: nowMs,
      durationSeconds,
      kind: state.mode,
    },
  };
}

/**
 * Future phase-end instants for scheduling local notifications ahead
 * of time (so a backgrounded Pomodoro still announces later phases
 * even though no JS runs at each boundary). Pure projection from the
 * current state; capped to `count` phases.
 */
export function upcomingPhaseEnds(
  state: TimerState,
  count: number,
): { phase: TimerPhase; endsAtMs: number }[] {
  if (state.mode === "free" || state.status !== "running") return [];
  const result: { phase: TimerPhase; endsAtMs: number }[] = [];
  let simulated = state;
  for (let i = 0; i < count; i++) {
    const endsAt = timerPhaseEndsAtMs(simulated);
    if (endsAt === null) break;
    result.push({ phase: simulated.phase, endsAtMs: endsAt });
    const next = nextPhase(simulated);
    simulated = {
      ...simulated,
      phase: next.phase,
      cycle: next.cycle,
      completedFocusCycles: next.completed,
      phaseStartedAtMs: endsAt,
      phaseAccumulatedMs: 0,
      segmentStartedAtMs: endsAt,
    };
  }
  return result;
}
