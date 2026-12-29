/**
 * Lembretes C · O dia protegido (Gabriel chose C, 2026-12-29) —
 * pure logic for the day-line screen.
 *
 * The screen shows what the notification engine already scheduled
 * on this device (read back from expo-notifications), never an
 * invented future: task reminders (14-day horizon, cap 20), the
 * single daily convite, edital deadline alerts and Pomodoro
 * phase ends, minus whatever school-hours silence removed. This
 * module only classifies, groups and positions those real alerts;
 * scheduling semantics live in planning-service / slice5-service
 * and are untouched.
 */
import { addDaysToDateKey, localDateKey, weekdayOfDateKey, type Task } from "@study-platform/core";

import { isoToLocalInputs, type ScheduledReminder } from "../../services/planning-logic";
import type { SchoolHours } from "../../product/slice7-logic";
import type { IntentionId } from "../../retention/slice5-logic";

export type { ScheduledReminder };

export type ReminderSource = "task" | "convite" | "deadline" | "pomodoro" | "other";

export interface ReminderEntry extends ScheduledReminder {
  source: ReminderSource;
  /** Local date key of the fire instant. */
  dateKey: string;
  /** Local "HH:MM" of the fire instant. */
  time: string;
  /** Minutes from local midnight (day-line position). */
  minutesOfDay: number;
  /** Task id for task alerts (series master for occurrences). */
  taskId: string | null;
  /** True when the alert belongs to one occurrence of a series. */
  recurring: boolean;
  /**
   * For task alerts: the task's own start/due instant (occurrence
   * aware), derived from the master's anchor minus reminder offset.
   * Null when the task is gone or carries no anchor.
   */
  anchorMs: number | null;
  anchorTime: string | null;
  /** Minutes between the alert and the task anchor, when known. */
  offsetMinutes: number | null;
}

export function reminderSourceOf(identifier: string): ReminderSource {
  if (identifier.startsWith("task-")) return "task";
  if (identifier.startsWith("retention-")) return "convite";
  if (identifier.startsWith("calendar-")) return "deadline";
  if (identifier.startsWith("timer-phase-")) return "pomodoro";
  return "other";
}

/** `task-<id>` or `task-<id>@<occurrenceKey>` → master task id. */
export function taskIdOfReminder(identifier: string): string | null {
  if (!identifier.startsWith("task-")) return null;
  const rest = identifier.slice("task-".length);
  const id = rest.split("@")[0];
  return id ? id : null;
}

function minutesOfDayOf(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

/**
 * Future alerts only, soonest first, enriched with source and —
 * for tasks — the occurrence's anchor instant. The immediate
 * "test" alert is a conference ping, never part of the queue.
 */
export function buildReminderEntries(
  scheduled: readonly ScheduledReminder[],
  tasks: readonly Task[],
  nowMs: number,
  timeZone: string,
): ReminderEntry[] {
  const taskById = new Map(tasks.filter((task) => !task.deletedAt).map((task) => [task.id, task]));
  return scheduled
    .filter((entry) => entry.fireAtMs > nowMs && !entry.identifier.startsWith("test-"))
    .sort((a, b) => a.fireAtMs - b.fireAtMs)
    .map((entry) => {
      const source = reminderSourceOf(entry.identifier);
      const local = isoToLocalInputs(new Date(entry.fireAtMs).toISOString(), timeZone);
      const taskId = source === "task" ? taskIdOfReminder(entry.identifier) : null;
      const task = taskId ? taskById.get(taskId) : undefined;
      let anchorMs: number | null = null;
      if (task?.reminderAt && (task.startsAt ?? task.dueAt)) {
        const masterAnchor = Date.parse(task.startsAt ?? (task.dueAt as string));
        const masterReminder = Date.parse(task.reminderAt);
        if (Number.isFinite(masterAnchor) && Number.isFinite(masterReminder)) {
          anchorMs = entry.fireAtMs + (masterAnchor - masterReminder);
        }
      }
      return {
        ...entry,
        source,
        dateKey: local.dateKey,
        time: local.time,
        minutesOfDay: minutesOfDayOf(local.time),
        taskId,
        recurring: entry.identifier.includes("@"),
        anchorMs,
        anchorTime:
          anchorMs !== null
            ? isoToLocalInputs(new Date(anchorMs).toISOString(), timeZone).time
            : null,
        offsetMinutes: anchorMs !== null ? Math.round((anchorMs - entry.fireAtMs) / 60_000) : null,
      };
    });
}

export interface ReminderGroups {
  /** Alerts still to come today, soonest first. */
  today: ReminderEntry[];
  /** Alerts after today, soonest first (the real queue). */
  upcoming: ReminderEntry[];
  /** Count inside the engine's 14-day horizon (today included). */
  within14Days: number;
  next: ReminderEntry | null;
}

export function groupReminders(
  entries: readonly ReminderEntry[],
  nowMs: number,
  timeZone: string,
): ReminderGroups {
  const todayKey = localDateKey(new Date(nowMs), timeZone);
  const horizonMs = nowMs + 14 * 86_400_000;
  return {
    today: entries.filter((entry) => entry.dateKey === todayKey),
    upcoming: entries.filter((entry) => entry.dateKey > todayKey),
    within14Days: entries.filter((entry) => entry.fireAtMs <= horizonMs).length,
    next: entries[0] ?? null,
  };
}

/** Whole days from today to a date key (0 = today, 1 = tomorrow). */
export function dayOffsetOf(dateKey: string, todayKey: string): number {
  let offset = 0;
  let cursor = todayKey;
  while (cursor < dateKey && offset < 370) {
    cursor = addDaysToDateKey(cursor, 1);
    offset += 1;
  }
  return offset;
}

/**
 * "em 3h20" parts for the next alert. Null when it is not today
 * (the day label carries it instead) or already due.
 */
export function untilParts(
  fireAtMs: number,
  nowMs: number,
): { hours: number; minutes: number } | null {
  const diffMinutes = Math.ceil((fireAtMs - nowMs) / 60_000);
  if (diffMinutes <= 0) return null;
  return { hours: Math.floor(diffMinutes / 60), minutes: diffMinutes % 60 };
}

/** School silence band for today, or null when it does not apply. */
export function schoolBandToday(
  school: SchoolHours,
  todayKey: string,
): { startMinutes: number; endMinutes: number } | null {
  if (!school.enabled) return null;
  if (!school.weekdays.includes(weekdayOfDateKey(todayKey))) return null;
  if (school.endMinutes <= school.startMinutes) return null;
  return { startMinutes: school.startMinutes, endMinutes: school.endMinutes };
}

export type DayLinePointKind = "school" | "now" | "alert" | "task" | "moment";

export interface DayLinePoint {
  id: string;
  kind: DayLinePointKind;
  /** 0–1 across the 00–24h track. */
  fraction: number;
  minutesOfDay: number;
  /** Label row (0 or 1) so neighbours never overlap. */
  row: 0 | 1;
  /** The alert this point opens, when it is one. */
  entry: ReminderEntry | null;
  emphasized: boolean;
}

/**
 * Points of the day line: school silence (band centre), now,
 * today's alerts and — for the next task alert — the task itself,
 * so "aviso 18:45 · tarefa 19:00" reads at a glance. In the
 * first-time state the chosen convite moment replaces alerts.
 * Labels alternate rows when points sit closer than ~3h20.
 */
export function dayLinePoints(input: {
  nowMinutes: number;
  today: readonly ReminderEntry[];
  schoolBand: { startMinutes: number; endMinutes: number } | null;
  momentMinutes: number | null;
}): DayLinePoint[] {
  const points: DayLinePoint[] = [];
  if (input.schoolBand) {
    const centre = Math.round((input.schoolBand.startMinutes + input.schoolBand.endMinutes) / 2);
    points.push({
      id: "school",
      kind: "school",
      fraction: centre / 1440,
      minutesOfDay: centre,
      row: 0,
      entry: null,
      emphasized: false,
    });
  }
  points.push({
    id: "now",
    kind: "now",
    fraction: Math.min(1, Math.max(0, input.nowMinutes / 1440)),
    minutesOfDay: input.nowMinutes,
    row: 0,
    entry: null,
    emphasized: false,
  });
  if (input.momentMinutes !== null) {
    points.push({
      id: "moment",
      kind: "moment",
      fraction: input.momentMinutes / 1440,
      minutesOfDay: input.momentMinutes,
      row: 0,
      entry: null,
      emphasized: true,
    });
  }
  input.today.forEach((entry, index) => {
    points.push({
      id: entry.identifier,
      kind: "alert",
      fraction: entry.minutesOfDay / 1440,
      minutesOfDay: entry.minutesOfDay,
      row: 0,
      entry,
      emphasized: index === 0,
    });
    // Only the next task alert also marks the task itself; more
    // anchors would crowd the line (the queue drawer has them all).
    if (index === 0 && entry.source === "task" && entry.anchorMs !== null && entry.anchorTime) {
      const anchorMinutes = minutesOfDayOf(entry.anchorTime);
      if (anchorMinutes !== entry.minutesOfDay) {
        points.push({
          id: `${entry.identifier}-task`,
          kind: "task",
          fraction: anchorMinutes / 1440,
          minutesOfDay: anchorMinutes,
          row: 0,
          entry,
          emphasized: false,
        });
      }
    }
  });
  const sorted = [...points].sort((a, b) => a.minutesOfDay - b.minutesOfDay);
  let previous: DayLinePoint | null = null;
  for (const point of sorted) {
    if (previous && point.minutesOfDay - previous.minutesOfDay < 200 && previous.row === 0) {
      point.row = 1;
    }
    previous = point;
  }
  return sorted;
}

/** First-time moment chips (sketch C): real routine presets. */
export const MOMENT_PRESETS: readonly IntentionId[] = [
  "wake",
  "after-lunch",
  "after-school-work",
  "after-dinner",
];

/** Default first-time selection: after dinner, the sketch's pick. */
export const DEFAULT_MOMENT: IntentionId = "after-dinner";

export type RemindersLayout = "firstTime" | "denied" | "unavailable" | "day";

/**
 * Which face the screen wears. Real scheduled alerts always win
 * the day layout (even if permission was later revoked, the queue
 * stays visible and the bar offers the way back); the moment
 * picker is only for a genuinely empty first time.
 */
export function remindersLayout(
  permission: "granted" | "denied" | "undetermined" | "unavailable",
  futureCount: number,
): RemindersLayout {
  if (permission === "unavailable") return "unavailable";
  if (futureCount > 0) return "day";
  if (permission === "denied") return "denied";
  if (permission === "undetermined") return "firstTime";
  return "day";
}
