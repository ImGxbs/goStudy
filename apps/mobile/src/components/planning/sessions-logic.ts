/**
 * Sessões C logic (Gabriel chose C, 2026-12-29): constancy
 * calendar — last 5 weeks as an intensity grid, the selected
 * day below it, Semana / Por matéria tiles. Pure presentation
 * derivations from the sessions already loaded by the screen;
 * recording (timer exactly-once, manual, delete) is untouched.
 *
 * This screen answers "o que estudei?" (past/constancy). It is
 * not a second Agenda: no future planning lives here, and an
 * empty grid is an invitation, never a broken streak — there
 * is deliberately no streak computation in this file.
 */
import {
  addDaysToDateKey,
  weekdayOfDateKey,
  type StudySession,
  type SubjectPlanRow,
} from "@study-platform/core";

/** Local date key (YYYY-MM-DD) of a session, in the device zone. */
export type SessionDayKey = (session: StudySession) => string;

/* Readable duration ------------------------------------------------- */

/**
 * Duration the way people read it: "47 min", "1h05", "3h12",
 * "2h". Under a minute it shows seconds ("20 s") — a short
 * session never reads as "0 min" (old screen defect). Minutes
 * round to the nearest whole minute, minimum 1 once past 60 s.
 */
export function readableDuration(
  totalSeconds: number,
  minutesUnit = "min",
  secondsUnit = "s",
): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds} ${secondsUnit}`;
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} ${minutesUnit}`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h${String(minutes).padStart(2, "0")}`;
}

/* Heatmap (last 5 weeks, Monday-aligned) ---------------------------- */

export const HEATMAP_WEEKS = 5;
export const HEATMAP_DAYS = HEATMAP_WEEKS * 7;

/**
 * Intensity 0–4 from real studied minutes that day. Fixed,
 * honest thresholds (not relative to the user's best day, so
 * the grid never repaints history when a big day lands):
 * 0 = nothing, 1 = under 15 min, 2 = 15–29, 3 = 30–59,
 * 4 = 60+. Any recorded second paints at least level 1.
 */
export function intensityLevel(daySeconds: number): 0 | 1 | 2 | 3 | 4 {
  if (daySeconds <= 0) return 0;
  const minutes = daySeconds / 60;
  if (minutes < 15) return 1;
  if (minutes < 30) return 2;
  if (minutes < 60) return 3;
  return 4;
}

export interface HeatmapDay {
  dateKey: string;
  seconds: number;
  sessions: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  /** Later this week: shown honest and dimmed, never selectable. */
  isFuture: boolean;
}

/** Monday of the week containing `dateKey` (weeks start Monday). */
export function mondayOfWeek(dateKey: string): string {
  return addDaysToDateKey(dateKey, -((weekdayOfDateKey(dateKey) + 6) % 7));
}

/** First day (Monday, 4 weeks ago) of the 5-week grid. */
export function heatmapStartKey(todayKey: string): string {
  return addDaysToDateKey(mondayOfWeek(todayKey), -(HEATMAP_WEEKS - 1) * 7);
}

/**
 * The 35 cells, oldest first, row = week (Mon–Sun). The last
 * row is the current week, so today and the days after it are
 * always visible; future cells carry no sessions by definition
 * (a future-dated manual entry is not constancy yet).
 */
export function buildHeatmap(
  sessions: readonly StudySession[],
  todayKey: string,
  dayKeyOf: SessionDayKey,
): HeatmapDay[] {
  const startKey = heatmapStartKey(todayKey);
  const byDay = new Map<string, { seconds: number; sessions: number }>();
  for (const session of sessions) {
    if (session.deletedAt) continue;
    const key = dayKeyOf(session);
    if (key < startKey || key > todayKey) continue;
    const entry = byDay.get(key) ?? { seconds: 0, sessions: 0 };
    entry.seconds += session.durationSeconds;
    entry.sessions += 1;
    byDay.set(key, entry);
  }
  return Array.from({ length: HEATMAP_DAYS }, (_, index) => {
    const dateKey = addDaysToDateKey(startKey, index);
    const entry = byDay.get(dateKey);
    const seconds = entry?.seconds ?? 0;
    return {
      dateKey,
      seconds,
      sessions: entry?.sessions ?? 0,
      level: intensityLevel(seconds),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    };
  });
}

/* Day / period summaries -------------------------------------------- */

export interface PeriodSummary {
  seconds: number;
  sessions: number;
  /** Distinct days with at least one session. */
  days: number;
}

export function summarize(
  sessions: readonly StudySession[],
  dayKeyOf: SessionDayKey,
): PeriodSummary {
  const days = new Set<string>();
  let seconds = 0;
  let count = 0;
  for (const session of sessions) {
    if (session.deletedAt) continue;
    seconds += session.durationSeconds;
    count += 1;
    days.add(dayKeyOf(session));
  }
  return { seconds, sessions: count, days: days.size };
}

/** Sessions of one day, chronological (morning first). */
export function sessionsOfDay(
  sessions: readonly StudySession[],
  dateKey: string,
  dayKeyOf: SessionDayKey,
): StudySession[] {
  return sessions
    .filter((session) => !session.deletedAt && dayKeyOf(session) === dateKey)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** Sessions inside [fromKey, toKey] inclusive, newest first. */
export function sessionsInRange(
  sessions: readonly StudySession[],
  fromKey: string,
  toKey: string,
  dayKeyOf: SessionDayKey,
): StudySession[] {
  return sessions
    .filter((session) => {
      if (session.deletedAt) return false;
      const key = dayKeyOf(session);
      return key >= fromKey && key <= toKey;
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Everything older than the heatmap window, newest first. */
export function olderSessions(
  sessions: readonly StudySession[],
  todayKey: string,
  dayKeyOf: SessionDayKey,
): StudySession[] {
  const startKey = heatmapStartKey(todayKey);
  return sessions
    .filter((session) => !session.deletedAt && dayKeyOf(session) < startKey)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export interface DayGroup {
  dateKey: string;
  seconds: number;
  sessions: StudySession[];
}

/** Newest day first; inside a day, chronological. */
export function groupByDayDesc(
  sessions: readonly StudySession[],
  dayKeyOf: SessionDayKey,
): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const session of sessions) {
    if (session.deletedAt) continue;
    const key = dayKeyOf(session);
    const group = groups.get(key) ?? { dateKey: key, seconds: 0, sessions: [] };
    group.seconds += session.durationSeconds;
    group.sessions.push(session);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    .map((group) => ({
      ...group,
      sessions: [...group.sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    }));
}

/* Week + by-subject -------------------------------------------------- */

export interface WeekDaySummary {
  dateKey: string;
  seconds: number;
  sessions: number;
  isToday: boolean;
  isFuture: boolean;
}

/** Current week Mon–Sun (the Semana tile drawer). */
export function weekDays(
  sessions: readonly StudySession[],
  todayKey: string,
  dayKeyOf: SessionDayKey,
): WeekDaySummary[] {
  const monday = mondayOfWeek(todayKey);
  return Array.from({ length: 7 }, (_, index) => {
    const dateKey = addDaysToDateKey(monday, index);
    const day = sessionsOfDay(sessions, dateKey, dayKeyOf);
    return {
      dateKey,
      seconds: day.reduce((sum, session) => sum + session.durationSeconds, 0),
      sessions: day.length,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    };
  });
}

export interface SubjectWeekRow {
  subjectId: string | null;
  /** Exact studied seconds this week (not floored per session). */
  studiedSeconds: number;
  sessions: number;
  plannedMinutes: number;
}

/**
 * Por matéria drawer: studied (exact seconds from sessions)
 * beside planned (agenda blocks, from core `plannedVsStudied`).
 * Subjects with only a plan and no study stay visible, and
 * "sem matéria" is a row like any other — nothing disappears.
 */
export function bySubjectWeek(
  sessions: readonly StudySession[],
  weekPlan: readonly SubjectPlanRow[],
  todayKey: string,
  dayKeyOf: SessionDayKey,
): SubjectWeekRow[] {
  const monday = mondayOfWeek(todayKey);
  const sunday = addDaysToDateKey(monday, 6);
  const rows = new Map<string, SubjectWeekRow>();
  const rowFor = (subjectId: string | null): SubjectWeekRow => {
    const key = subjectId ?? "";
    let row = rows.get(key);
    if (!row) {
      row = { subjectId, studiedSeconds: 0, sessions: 0, plannedMinutes: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const plan of weekPlan) rowFor(plan.subjectId).plannedMinutes = plan.plannedMinutes;
  for (const session of sessionsInRange(sessions, monday, sunday, dayKeyOf)) {
    const row = rowFor(session.subjectId);
    row.studiedSeconds += session.durationSeconds;
    row.sessions += 1;
  }
  return [...rows.values()].sort(
    (a, b) => b.studiedSeconds + b.plannedMinutes * 60 - (a.studiedSeconds + a.plannedMinutes * 60),
  );
}

/* Manual entry / correction ------------------------------------------ */

export const MANUAL_DURATION_PRESETS = [15, 25, 50, 60] as const;
export const MANUAL_MIN_MINUTES = 5;
export const MANUAL_MAX_MINUTES = 480;

/** Stepper value: 5-minute steps inside 5–480, presets exact. */
export function clampManualMinutes(value: number): number {
  return Math.min(MANUAL_MAX_MINUTES, Math.max(MANUAL_MIN_MINUTES, Math.round(value)));
}

/**
 * Shift an "HH:MM" wall time by minutes, clamped inside the
 * day (a stepper never wraps a session into another date —
 * the date stepper owns the date).
 */
export function shiftTime(time: string, deltaMinutes: number): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return time;
  const total = Number(match[1]) * 60 + Number(match[2]) + deltaMinutes;
  const clamped = Math.min(23 * 60 + 59, Math.max(0, total));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/**
 * "Estudar de novo" focus length: the session's own duration
 * rounded to minutes, inside the Pomodoro config bounds.
 * Free sessions repeat as free (no length), handled by caller.
 */
export function repeatFocusMinutes(session: StudySession): number {
  return Math.min(180, Math.max(1, Math.round(session.durationSeconds / 60)));
}
