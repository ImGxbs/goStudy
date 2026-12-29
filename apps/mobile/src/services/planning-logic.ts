/**
 * Stage 7 pure planning logic for the mobile app: local date/time
 * input parsing, reminder computation, and notification scheduling
 * decisions. No Expo/RN imports — unit-tested with a mocked
 * notification port. The device time zone is passed explicitly;
 * storage stays UTC ISO (see packages/core planning).
 */
import {
  PomodoroConfigSchema,
  upcomingPhaseEnds,
  zonedTimeToUtc,
  type PomodoroConfig,
  type Task,
  type TimerState,
} from "@study-platform/core";

/** Device IANA time zone, e.g. "America/Sao_Paulo". */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidDateKey(value: string): boolean {
  const match = DATE_RE.exec(value.trim());
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as unknown as [string, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function parseTimeInput(value: string): { hour: number; minute: number } | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** Local date + HH:MM inputs -> UTC ISO instant; null when invalid. */
export function localInputToIso(dateKey: string, time: string, timeZone: string): string | null {
  if (!isValidDateKey(dateKey)) return null;
  const parsed = parseTimeInput(time);
  if (!parsed) return null;
  return zonedTimeToUtc(dateKey.trim(), parsed.hour, parsed.minute, timeZone).toISOString();
}

/** UTC ISO instant -> local {dateKey, time} inputs for editing. */
export function isoToLocalInputs(iso: string, timeZone: string): { dateKey: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

export function parsePositiveInt(value: string, max: number): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= max ? parsed : null;
}

/** Optional target field: empty -> null, valid -> number, invalid -> undefined. */
export function parseOptionalTarget(value: string, max: number): number | null | undefined {
  if (value.trim() === "") return null;
  return parsePositiveInt(value, max) ?? undefined;
}

export function parsePomodoroConfig(input: {
  focus: string;
  breakMinutes: string;
  longBreak: string;
  cycles: string;
}): PomodoroConfig | null {
  const result = PomodoroConfigSchema.safeParse({
    focusMinutes: parsePositiveInt(input.focus, 180) ?? -1,
    breakMinutes: parsePositiveInt(input.breakMinutes, 60) ?? -1,
    longBreakMinutes: parsePositiveInt(input.longBreak, 120) ?? -1,
    cyclesBeforeLongBreak: parsePositiveInt(input.cycles, 12) ?? -1,
  });
  return result.success ? result.data : null;
}

/** mm:ss (or h:mm:ss past an hour) for the timer display. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export type ReminderOffset = "none" | "atStart" | "15m" | "1h" | "1d";
export const REMINDER_OFFSETS: readonly ReminderOffset[] = ["none", "atStart", "15m", "1h", "1d"];

const OFFSET_MS: Record<Exclude<ReminderOffset, "none">, number> = {
  atStart: 0,
  "15m": 15 * 60000,
  "1h": 60 * 60000,
  "1d": 24 * 60 * 60000,
};

/**
 * Reminder instant for a task: offset before its start (agenda) or
 * due instant. Null when no reminder or no anchor instant.
 */
export function reminderAtFor(anchorIso: string | null, offset: ReminderOffset): string | null {
  if (!anchorIso || offset === "none") return null;
  return new Date(Date.parse(anchorIso) - OFFSET_MS[offset]).toISOString();
}

/** Recover the offset choice when editing an existing task. */
export function reminderOffsetFor(task: Task): ReminderOffset {
  const anchor = task.startsAt ?? task.dueAt;
  if (!anchor || !task.reminderAt) return "none";
  const diff = Date.parse(anchor) - Date.parse(task.reminderAt);
  for (const offset of ["atStart", "15m", "1h", "1d"] as const) {
    if (diff === OFFSET_MS[offset]) return offset;
  }
  return "atStart";
}

/* ------------------------------------------------------------------ */
/* Notification scheduling decisions (port mocked in tests)            */
/* ------------------------------------------------------------------ */

export interface DesiredNotification {
  /** Deterministic id: rescheduling replaces, cancelling is exact. */
  identifier: string;
  title: string;
  body: string;
  /** Epoch ms when it should fire (must be in the future). */
  fireAtMs: number;
}

export interface NotificationPort {
  schedule(notification: DesiredNotification): Promise<void>;
  cancel(identifier: string): Promise<void>;
  scheduledIdentifiers(): Promise<string[]>;
}

/** One alert as read back from the device scheduler (Lembretes C). */
export interface ScheduledReminder {
  identifier: string;
  title: string;
  body: string;
  fireAtMs: number;
}

/**
 * Fire instant from an expo-notifications trigger as serialized
 * back to JS. Android date triggers round-trip as
 * `{ type: "date", value: <epoch ms> }` (verified in the installed
 * expo-notifications native source); other shapes are accepted
 * defensively and anything unrecognized yields null instead of a
 * guessed time.
 */
export function parseScheduledTriggerMs(trigger: unknown): number | null {
  if (typeof trigger === "number" && Number.isFinite(trigger)) return trigger;
  if (!trigger || typeof trigger !== "object") return null;
  const record = trigger as Record<string, unknown>;
  for (const key of ["value", "date", "timestamp"] as const) {
    const candidate = record[key];
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0) {
      return candidate;
    }
    if (typeof candidate === "string") {
      const parsed = Date.parse(candidate);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export const taskNotificationId = (taskId: string): string => `task-${taskId}`;
export const timerNotificationId = (index: number): string => `timer-phase-${index}`;

/**
 * Desired task reminders: pending, live tasks with a future
 * reminderAt. Done/deleted/past reminders desire nothing, so sync
 * cancels them — edit/delete/complete all flow through here.
 */
export function desiredTaskNotifications(
  tasks: readonly Task[],
  nowMs: number,
  labels: { title: string },
): DesiredNotification[] {
  return tasks
    .filter(
      (t) =>
        !t.deletedAt && t.status === "pending" && t.reminderAt && Date.parse(t.reminderAt) > nowMs,
    )
    .map((t) => ({
      identifier: taskNotificationId(t.id),
      title: labels.title,
      body: t.title,
      fireAtMs: Date.parse(t.reminderAt as string),
    }));
}

/**
 * Desired Pomodoro phase-end notifications, projected ahead so a
 * backgrounded timer still announces later phases (no JS runs at
 * each boundary). Capped at 8 phases.
 */
export function desiredTimerNotifications(
  state: TimerState,
  labels: {
    focusDoneTitle: string;
    focusDoneBody: string;
    breakDoneTitle: string;
    breakDoneBody: string;
  },
): DesiredNotification[] {
  return upcomingPhaseEnds(state, 8).map((end, index) => ({
    identifier: timerNotificationId(index),
    title: end.phase === "focus" ? labels.focusDoneTitle : labels.breakDoneTitle,
    body: end.phase === "focus" ? labels.focusDoneBody : labels.breakDoneBody,
    fireAtMs: end.endsAtMs,
  }));
}

/**
 * Reconcile scheduled notifications with the desired set within a
 * managed identifier prefix: schedule/replace desired, cancel stale
 * managed ones, never touch identifiers outside the prefix.
 */
export async function syncNotifications(
  port: NotificationPort,
  desired: readonly DesiredNotification[],
  managedPrefix: string,
): Promise<{ scheduled: number; cancelled: number }> {
  const existing = await port.scheduledIdentifiers();
  const desiredIds = new Set(desired.map((d) => d.identifier));
  let cancelled = 0;
  for (const identifier of existing) {
    if (identifier.startsWith(managedPrefix) && !desiredIds.has(identifier)) {
      await port.cancel(identifier);
      cancelled++;
    }
  }
  for (const notification of desired) {
    await port.schedule(notification);
  }
  return { scheduled: desired.length, cancelled };
}
