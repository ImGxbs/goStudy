/**
 * Modo escola A · Pacote pronto (Gabriel chose A pure,
 * 2026-12-29): pure presentation logic over the existing
 * slice7 school-hours config + day pack. The silence semantics
 * themselves stay in product/slice7-logic (discard, no catch-up,
 * Timer exempt, one config shared with Lembretes); this module
 * only answers what the screen says: the real clock state, the
 * real configured days (never a fixed "seg a sex"), how many of
 * today's agenda reminders fall in the window, which real flow
 * the pack CTA opens first, and the edit-drawer arithmetic.
 */
import { localDateKey } from "@study-platform/core";

import {
  isSchoolHoursAt,
  localMinutesAndWeekday,
  type DayPack,
  type SchoolHours,
} from "../../product/slice7-logic";

/** "07:00" from minutes-from-midnight (clamped to a real clock). */
export function minutesLabel(minutes: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(minutes)));
  const hour = String(Math.floor(clamped / 60)).padStart(2, "0");
  const minute = String(clamped % 60).padStart(2, "0");
  return `${hour}:${minute}`;
}

/** "07:00–12:30" for the configured window. */
export function windowLabel(school: SchoolHours): string {
  return `${minutesLabel(school.startMinutes)}–${minutesLabel(school.endMinutes)}`;
}

export type WeekdaysKind = "weekdays" | "everyDay" | "custom" | "none";

/**
 * How the configured days read as a phrase. "weekdays" is only
 * ever Mon–Fri exactly — a Saturday class or a free Friday reads
 * as the real custom list, never the old fixed chip lie.
 */
export function weekdaysKind(weekdays: readonly number[]): WeekdaysKind {
  const days = [...new Set(weekdays)].sort((a, b) => a - b);
  if (days.length === 0) return "none";
  if (days.length === 7) return "everyDay";
  if (days.join(",") === "1,2,3,4,5") return "weekdays";
  return "custom";
}

/**
 * The configured days as one honest phrase, with the caller's
 * localized words: Mon–Fri only when it really is Mon–Fri, the
 * real day list otherwise.
 */
export function daysPhrase(
  weekdays: readonly number[],
  labels: {
    weekdays: string;
    everyDay: string;
    none: string;
    shortName: (day: number) => string;
  },
): string {
  switch (weekdaysKind(weekdays)) {
    case "weekdays":
      return labels.weekdays;
    case "everyDay":
      return labels.everyDay;
    case "none":
      return labels.none;
    case "custom":
      return [...new Set(weekdays)]
        .sort((a, b) => a - b)
        .map((day) => labels.shortName(day))
        .join(" · ");
  }
}

export type SchoolClockState =
  | { kind: "off" }
  | { kind: "noDays" }
  | { kind: "active"; endsInMinutes: number }
  | { kind: "startsToday"; startsInMinutes: number }
  | { kind: "startsLater"; weekday: number; startsInMinutes: number };

/**
 * The clock sentence for the fixed bar / silence line: inside the
 * window (ends in X), before today's window (starts in X), or
 * the next configured day. Minutes are whole minutes from now,
 * rounded up so "daqui a 1 min" never reads as already started.
 */
export function schoolClockState(
  school: SchoolHours,
  now: Date,
  timeZone: string,
): SchoolClockState {
  if (!school.enabled) return { kind: "off" };
  if (school.weekdays.length === 0) return { kind: "noDays" };
  const { minutes, weekday } = localMinutesAndWeekday(now, timeZone);
  const secondsIntoMinute = now.getSeconds() + now.getMilliseconds() / 1000;
  const until = (targetMinutes: number, dayOffset: number) =>
    Math.max(1, Math.ceil(dayOffset * 1440 + targetMinutes - minutes - secondsIntoMinute / 60));
  if (
    school.weekdays.includes(weekday) &&
    minutes >= school.startMinutes &&
    minutes < school.endMinutes
  ) {
    return { kind: "active", endsInMinutes: until(school.endMinutes, 0) };
  }
  if (school.weekdays.includes(weekday) && minutes < school.startMinutes) {
    return { kind: "startsToday", startsInMinutes: until(school.startMinutes, 0) };
  }
  for (let offset = 1; offset <= 7; offset += 1) {
    const nextWeekday = (weekday + offset) % 7;
    if (school.weekdays.includes(nextWeekday)) {
      return {
        kind: "startsLater",
        weekday: nextWeekday,
        startsInMinutes: until(school.startMinutes, offset),
      };
    }
  }
  return { kind: "noDays" };
}

/**
 * How many of today's still-upcoming agenda reminders the window
 * silences. The input is the desired (pre-silence) agenda fire
 * times — the same source syncTaskReminders filters — so the
 * count is real, and scoped to the agenda in the copy (the
 * convite/calendar sources resync through Lembretes and are not
 * counted here rather than guessed).
 */
export function silencedAgendaTodayCount(
  desiredFireAtMs: readonly number[],
  school: SchoolHours,
  now: Date,
  timeZone: string,
): number {
  if (!school.enabled) return 0;
  const todayKey = localDateKey(now, timeZone);
  return desiredFireAtMs.filter((fireAtMs) => {
    const instant = new Date(fireAtMs);
    return (
      localDateKey(instant, timeZone) === todayKey && isSchoolHoursAt(school, instant, timeZone)
    );
  }).length;
}

export interface PackCounts {
  cards: number;
  errors: number;
  lessons: number;
  total: number;
}

export function packCounts(pack: DayPack): PackCounts {
  const cards = pack.dueCardIds.length;
  const errors = pack.errorQuestionIds.length;
  const lessons = pack.nextLessonIds.length;
  return { cards, errors, lessons, total: cards + errors + lessons };
}

export type PackPrimaryAction = "cards" | "errors" | "lesson" | "practice";

/**
 * Where "Revisar" honestly lands. There is no single mixed
 * cards+errors+lessons session in the app, so the CTA names and
 * opens the first real flow in pack order (due flashcards,
 * then the error notebook, then the next lesson) and each pack
 * line/tile opens its own flow — the hero never promises a
 * mixed session it cannot deliver. An empty pack is a door to
 * practice, never a dead end.
 */
export function packPrimaryAction(counts: PackCounts): PackPrimaryAction {
  if (counts.cards > 0) return "cards";
  if (counts.errors > 0) return "errors";
  if (counts.lessons > 0) return "lesson";
  return "practice";
}

/** Preset windows named as school shifts (drawer chips). */
export const SCHOOL_SHIFT_NAMES = ["morning", "afternoon", "full"] as const;
export type SchoolShiftName = (typeof SCHOOL_SHIFT_NAMES)[number];

/** Applying a preset is the 1-tap enable, as before. */
export function applySchoolWindow(
  school: SchoolHours,
  window: { start: number; end: number },
): SchoolHours {
  return { ...school, enabled: true, startMinutes: window.start, endMinutes: window.end };
}

export function toggleSchoolWeekday(school: SchoolHours, day: number): SchoolHours {
  const weekdays = school.weekdays.includes(day)
    ? school.weekdays.filter((entry) => entry !== day)
    : [...school.weekdays, day].sort((a, b) => a - b);
  return { ...school, weekdays };
}

export const SCHOOL_STEP_MINUTES = 15;
export const SCHOOL_MIN_WINDOW_MINUTES = 15;

/**
 * Custom start/end steppers (±15 min, no typing). The window
 * always keeps end > start by at least the minimum, and stays
 * inside the day — a stepper can never produce the inverted
 * window parseSlice7Settings would have to repair.
 */
export function stepSchoolWindow(
  school: SchoolHours,
  field: "start" | "end",
  direction: 1 | -1,
): SchoolHours {
  const delta = direction * SCHOOL_STEP_MINUTES;
  if (field === "start") {
    const startMinutes = Math.min(
      school.endMinutes - SCHOOL_MIN_WINDOW_MINUTES,
      Math.max(0, school.startMinutes + delta),
    );
    return { ...school, startMinutes };
  }
  const endMinutes = Math.max(
    school.startMinutes + SCHOOL_MIN_WINDOW_MINUTES,
    Math.min(23 * 60 + 59, school.endMinutes + delta),
  );
  return { ...school, endMinutes };
}

/** The printable sheet carries at most 3 summaries (one page). */
export const SHEET_MAX_SUMMARIES = 3;

/**
 * Toggle one summary in the sheet selection. Adding beyond the
 * cap is a no-op (the drawer says why), never a silent swap of
 * a summary the student already chose.
 */
export function toggleSheetSummary(selectedIds: readonly string[], id: string): string[] {
  if (selectedIds.includes(id)) return selectedIds.filter((entry) => entry !== id);
  if (selectedIds.length >= SHEET_MAX_SUMMARIES) return [...selectedIds];
  return [...selectedIds, id];
}

/** Default sheet selection: the 3 most recently updated summaries. */
export function defaultSheetSummaryIds(
  notes: readonly { id: string; updatedAt: string; deletedAt: string | null; body: string }[],
): string[] {
  return notes
    .filter((note) => !note.deletedAt && note.body.trim())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, SHEET_MAX_SUMMARIES)
    .map((note) => note.id);
}
