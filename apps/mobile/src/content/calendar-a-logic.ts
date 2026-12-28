/**
 * Calendar sketch A ("Próximo prazo", Gabriel 2026-12-28) — pure
 * view logic over the honest slice6 calendar model.
 *
 * Rules carried from the approved sketch:
 * - The hero is the next CONFIRMED deadline of the student's goal
 *   with a real countdown; when the goal has no future confirmed
 *   date, the hero is its next recurring WINDOW, shown as a window
 *   ("costuma abrir em abril") — never an exact date or countdown
 *   invented for it.
 * - With no goal, the hero is the next general confirmed deadline.
 * - "Depois disso" keeps every other confirmed deadline (nothing is
 *   hidden behind a mandatory filter), ordered by date; windows
 *   follow, ordered by next occurrence.
 * - Dates are human and locale-aware; ISO keys never reach the UI.
 * Alert planning itself is untouched (planCalendarAlerts); this
 * file only carries the student's alert preferences (master switch
 * + per-entry opt-out) used to filter the planned alerts.
 */
import { calendarView, type CalendarEntry, type CalendarExam } from "./slice6-logic";

export interface CalendarGoal {
  /** Stable id: exam key, "vestibulares" or "geral". */
  id: string;
  /** Exams whose deadlines count as "da sua meta". */
  exams: readonly CalendarExam[];
}

export const CALENDAR_GOAL_GERAL: CalendarGoal = { id: "geral", exams: [] };

const ENEM_FAMILY: readonly CalendarExam[] = ["enem", "sisu", "prouni", "fies"];
const VESTIBULARES: readonly CalendarExam[] = ["enem", "fuvest", "unicamp", "unesp", "uerj", "upe"];

/** Goal options offered by the pill sheet (view only, never forced). */
export const CALENDAR_GOAL_OPTIONS: readonly CalendarGoal[] = [
  CALENDAR_GOAL_GERAL,
  { id: "enem", exams: ENEM_FAMILY },
  { id: "fuvest", exams: ["fuvest"] },
  { id: "unicamp", exams: ["unicamp"] },
  { id: "unesp", exams: ["unesp"] },
  { id: "uerj", exams: ["uerj"] },
  { id: "upe", exams: ["upe"] },
  { id: "etec", exams: ["etec"] },
  { id: "cotuca", exams: ["cotuca"] },
  { id: "cotil", exams: ["cotil"] },
  { id: "ifsp", exams: ["ifsp"] },
  { id: "pedro-ii", exams: ["pedro-ii"] },
  { id: "colegio-militar", exams: ["colegio-militar"] },
  { id: "faetec", exams: ["faetec"] },
  { id: "epcar", exams: ["epcar"] },
];

/**
 * Resolve the app goal track to a calendar goal. Vestibulinho
 * tracks arrive with their institution's calendar exam key
 * (institutionForTrack); ENEM brings its bureaucracy family
 * (Sisu/Prouni/Fies); the generic vestibulares track covers the
 * traditional exams. School/concurso tracks have no calendar
 * goal — null, so the hero is the next general deadline and the
 * screen offers choosing a goal once.
 */
export function calendarGoalForTrack(
  trackId: string | null | undefined,
  institutionCalendarExam: string | null | undefined,
): CalendarGoal | null {
  if (institutionCalendarExam) {
    const exam = institutionCalendarExam as CalendarExam;
    return { id: exam, exams: [exam] };
  }
  if (trackId === "enem") return { id: "enem", exams: ENEM_FAMILY };
  if (trackId === "vestibulares") return { id: "vestibulares", exams: VESTIBULARES };
  return null;
}

export interface CalendarHero {
  entry: CalendarEntry;
  /** Real countdown, only for confirmed; null for a window hero. */
  daysUntil: number | null;
  /** True when the hero belongs to the chosen goal. */
  fromGoal: boolean;
}

export interface CalendarAView {
  hero: CalendarHero | null;
  /** Every other confirmed deadline, date order. */
  afterConfirmed: { entry: CalendarEntry; daysUntil: number }[];
  /** Recurring windows (hero excluded), next-occurrence order. */
  windows: { entry: CalendarEntry; daysUntil: number }[];
}

function daysBetweenKeys(fromKey: string, toKey: string): number {
  const from = Date.parse(`${fromKey}T00:00:00Z`);
  const to = Date.parse(`${toKey}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

/** Countdown to a confirmed deadline (start; ongoing ranges = 0). */
export function countdownDays(entry: CalendarEntry, todayKey: string): number | null {
  if (entry.status !== "confirmed" || !entry.startKey) return null;
  return Math.max(0, daysBetweenKeys(todayKey, entry.startKey));
}

export function calendarAView(todayKey: string, goal: CalendarGoal | null): CalendarAView {
  const all = calendarView(todayKey);
  const goalExams = goal && goal.exams.length > 0 ? new Set(goal.exams) : null;

  let hero: CalendarHero | null = null;
  if (goalExams) {
    const goalConfirmed = all.confirmedUpcoming.find((entry) => goalExams.has(entry.exam));
    if (goalConfirmed) {
      hero = {
        entry: goalConfirmed,
        daysUntil: countdownDays(goalConfirmed, todayKey),
        fromGoal: true,
      };
    } else {
      // No future confirmed date for the goal: the next window is
      // the hero AS a window — no exact date, no countdown.
      const goalWindow = all.windows.find(({ entry }) => goalExams.has(entry.exam));
      if (goalWindow) hero = { entry: goalWindow.entry, daysUntil: null, fromGoal: true };
    }
  }
  if (!hero) {
    const general = all.confirmedUpcoming[0];
    if (general) {
      hero = { entry: general, daysUntil: countdownDays(general, todayKey), fromGoal: false };
    } else if (all.windows[0]) {
      hero = { entry: all.windows[0].entry, daysUntil: null, fromGoal: false };
    }
  }

  const heroId = hero?.entry.id;
  return {
    hero,
    afterConfirmed: all.confirmedUpcoming
      .filter((entry) => entry.id !== heroId)
      .map((entry) => ({ entry, daysUntil: countdownDays(entry, todayKey) ?? 0 })),
    windows: all.windows
      .filter(({ entry }) => entry.id !== heroId)
      .map(({ entry, daysUntil }) => ({ entry, daysUntil })),
  };
}

/* Human dates (locale-aware, ISO never shown) --------------------- */

function dateFromKey(key: string): Date {
  return new Date(`${key}T12:00:00Z`);
}

/**
 * "segunda, 4 de janeiro de 2027" (pt-BR) / "Monday, January 4,
 * 2027" (en-US). Weekday/month names come from Intl; pt-BR drops
 * the "-feira" suffix to match how people say it.
 */
export function humanDateLabel(key: string, locale: string): string {
  const date = dateFromKey(key);
  const parts = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const weekday = part("weekday").replace(/-feira$/, "");
  if (locale.startsWith("pt")) {
    return `${weekday}, ${part("day")} de ${part("month")} de ${part("year")}`;
  }
  return `${weekday}, ${part("month")} ${part("day")}, ${part("year")}`;
}

/** Short human date for the detail drawer: "22 dez 2026" / "Dec 22, 2026". */
export function humanShortDateLabel(key: string, locale: string): string {
  const date = dateFromKey(key);
  const parts = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(date);
  const part = (type: string) =>
    (parts.find((item) => item.type === type)?.value ?? "").replace(/\.$/, "");
  if (locale.startsWith("pt")) return `${part("day")} ${part("month")} ${part("year")}`;
  return `${part("month")} ${part("day")}, ${part("year")}`;
}

/** Date block for compact rows: { day: "18", month: "JAN" }. */
export function dateBlockLabel(key: string, locale: string): { day: string; month: string } {
  const date = dateFromKey(key);
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" })
    .format(date)
    .replace(/\.$/, "")
    .toUpperCase();
  return { day: String(date.getUTCDate()), month };
}

/** Window block month from its "MM-DD" anchor: "ABR" / "APR". */
export function windowMonthLabel(windowStart: string | undefined, locale: string): string {
  const month = Number((windowStart ?? "01-01").slice(0, 2));
  const date = new Date(Date.UTC(2027, Math.min(11, Math.max(0, month - 1)), 15));
  return new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" })
    .format(date)
    .replace(/\.$/, "")
    .toUpperCase();
}

/* Alert preferences (filter over the unchanged planner) ----------- */

export interface CalendarAlertPrefs {
  /** Master switch for calendar alerts. */
  enabled: boolean;
  /** Entries the student opted out of, by id. */
  disabledEntryIds: readonly string[];
}

export const DEFAULT_CALENDAR_ALERT_PREFS: CalendarAlertPrefs = {
  enabled: true,
  disabledEntryIds: [],
};

export function parseCalendarAlertPrefs(raw: string | null): CalendarAlertPrefs {
  if (!raw) return DEFAULT_CALENDAR_ALERT_PREFS;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      enabled: parsed.enabled !== false,
      disabledEntryIds: Array.isArray(parsed.disabledEntryIds)
        ? parsed.disabledEntryIds.filter((id): id is string => typeof id === "string")
        : [],
    };
  } catch {
    return DEFAULT_CALENDAR_ALERT_PREFS;
  }
}

export function toggleCalendarEntryAlert(
  prefs: CalendarAlertPrefs,
  entryId: string,
  on: boolean,
): CalendarAlertPrefs {
  const disabled = new Set(prefs.disabledEntryIds);
  if (on) disabled.delete(entryId);
  else disabled.add(entryId);
  return { ...prefs, disabledEntryIds: [...disabled] };
}

export function calendarEntryAlertOn(prefs: CalendarAlertPrefs, entryId: string): boolean {
  return prefs.enabled && !prefs.disabledEntryIds.includes(entryId);
}

/**
 * Apply the student's preferences to planned alerts. The planner
 * (offsets, 1/day budget, quiet hours) is unchanged; this only
 * drops alerts the student turned off.
 */
export function filterCalendarAlertsByPrefs<T extends { entryId: string }>(
  alerts: readonly T[],
  prefs: CalendarAlertPrefs,
): T[] {
  if (!prefs.enabled) return [];
  const disabled = new Set(prefs.disabledEntryIds);
  return alerts.filter((alert) => !disabled.has(alert.entryId));
}
