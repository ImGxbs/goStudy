/**
 * Pre-APK Slice 5 pure logic — retention / motivation / micro-sessions.
 *
 * Principles encoded here (docs/IMPROVEMENT-PROPOSALS.md B1-B7, A13-A14,
 * E4; Gabriel's standing rules): automation-first (the app composes,
 * the student just studies), guilt-free (no loss threats, no debt
 * wall, rest is planned), answers hidden pre-attempt (compositions
 * carry ids only), keyless/offline (every composition is drawn from
 * content already on the device), local-only notifications under a
 * strict budget. No Expo/SQLite/React imports — services feed plain
 * values, this module decides.
 */
import { addDaysToDateKey, weekdayOfDateKey, zonedTimeToUtc } from "@study-platform/core";

/* Date-key helpers ---------------------------------------------------- */

export function dateKeyDiff(fromKey: string, toKey: string): number {
  const toMs = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
  };
  return Math.round((toMs(toKey) - toMs(fromKey)) / 86_400_000);
}

/** Monday of the week containing `dateKey` (weeks are Mon–Sun). */
export function mondayOf(dateKey: string): string {
  return addDaysToDateKey(dateKey, -((weekdayOfDateKey(dateKey) + 6) % 7));
}

/* Presence-minimum vs daily goal (B1) ---------------------------------- */

/**
 * The presence-minimum is deliberately tiny and SEPARATE from the
 * daily goal: one real study act keeps the habit (and the streak)
 * alive; the goal (minutes/questions) stays the aspirational target.
 * Missing the goal never reads as failure when presence was kept.
 */
export const PRESENCE_MINIMUM = {
  questions: 1,
  cards: 1,
  lessons: 1,
  minutes: 2,
} as const;

export interface PresenceInput {
  questions: number;
  cards: number;
  lessons: number;
  minutes: number;
}

export interface PresenceState extends PresenceInput {
  /** Presence-minimum kept today (any single path). */
  kept: boolean;
}

export function presenceState(today: PresenceInput): PresenceState {
  const clean = {
    questions: Math.max(0, Math.floor(today.questions)),
    cards: Math.max(0, Math.floor(today.cards)),
    lessons: Math.max(0, Math.floor(today.lessons)),
    minutes: Math.max(0, Math.floor(today.minutes)),
  };
  return {
    ...clean,
    kept:
      clean.questions >= PRESENCE_MINIMUM.questions ||
      clean.cards >= PRESENCE_MINIMUM.cards ||
      clean.lessons >= PRESENCE_MINIMUM.lessons ||
      clean.minutes >= PRESENCE_MINIMUM.minutes,
  };
}

/* Weekly consistency — the headline metric (B1/B6) --------------------- */

/** Planned rest is part of the plan: default 5 active days, 2 rest. */
export const DEFAULT_WEEKLY_TARGET_DAYS = 5;
export const DEFAULT_REST_WEEKDAYS: readonly number[] = [0]; // Sunday

export interface WeekDayState {
  dateKey: string;
  /** 0=Sunday..6=Saturday. */
  weekday: number;
  active: boolean;
  isToday: boolean;
  isFuture: boolean;
  /** Planned rest: weekly rest weekday OR a specifically marked date. */
  isRest: boolean;
  /** Rest marked for this exact date (1-tap "hoje é descanso"). */
  isMarkedRest: boolean;
}

export interface WeeklyConsistency {
  weekStartKey: string;
  days: WeekDayState[];
  /** Active days so far this week (Mon–today). */
  activeDays: number;
  /** Planned active days this week (rest excluded by design). */
  targetDays: number;
  /** activeDays / targetDays, capped at 1. */
  fraction: number;
  /** Target already reached — the rest of the week is bonus/rest. */
  targetMet: boolean;
  /** Active days in the rolling last 7 days (incl. today). */
  last7Active: number;
  /**
   * Theory item 3 hero metric: plan-kept days in the rolling last
   * 7 days — studied days PLUS planned-rest days (weekly rest or
   * a marked rest date). A rest day kept is the plan kept, never
   * a miss. Rendered as "5 de 7 dias".
   */
  last7PlanKeptDays: number;
  /** Planned-rest (non-studied) days inside the last 7. */
  last7RestDays: number;
  /** Plan-kept days Mon–today this calendar week (study or rest). */
  planKeptDaysThisWeek: number;
  /** Total distinct study days up to today (hero companion metric). */
  totalActiveDays: number;
  todayIsRest: boolean;
  todayIsMarkedRest: boolean;
  /** Today already counts toward the plan (studied or planned rest). */
  todayPlanKept: boolean;
  /**
   * Consecutive completed weeks (before this one) that met the
   * target. The guilt-free "weekly streak": one light week resets
   * the count, never a punishment, and the current week can only
   * add to it once it closes.
   */
  completedWeeksMet: number;
}

export function weeklyConsistency(
  activeDays: ReadonlySet<string>,
  todayKey: string,
  options?: {
    targetDays?: number;
    restWeekdays?: readonly number[];
    /** Specific dates marked as planned rest (theory item 3). */
    restDateKeys?: readonly string[];
  },
): WeeklyConsistency {
  const rest = new Set(options?.restWeekdays ?? DEFAULT_REST_WEEKDAYS);
  const markedRest = new Set(options?.restDateKeys ?? []);
  const isRestDay = (dateKey: string) =>
    rest.has(weekdayOfDateKey(dateKey)) || markedRest.has(dateKey);
  const targetDays = Math.min(
    7,
    Math.max(1, Math.floor(options?.targetDays ?? DEFAULT_WEEKLY_TARGET_DAYS)),
  );
  const weekStartKey = mondayOf(todayKey);
  const days: WeekDayState[] = Array.from({ length: 7 }, (_, index) => {
    const dateKey = addDaysToDateKey(weekStartKey, index);
    const weekday = weekdayOfDateKey(dateKey);
    return {
      dateKey,
      weekday,
      active: activeDays.has(dateKey),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
      isRest: isRestDay(dateKey),
      isMarkedRest: markedRest.has(dateKey),
    };
  });
  const activeThisWeek = days.filter((day) => day.active && !day.isFuture).length;
  let last7Active = 0;
  let last7RestDays = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const dateKey = addDaysToDateKey(todayKey, -offset);
    if (activeDays.has(dateKey)) last7Active += 1;
    else if (isRestDay(dateKey)) last7RestDays += 1;
  }
  const totalActiveDays = [...activeDays].filter(
    (key) => key <= todayKey && /^\d{4}-\d{2}-\d{2}$/.test(key),
  ).length;
  const todayIsRest = isRestDay(todayKey);
  // Completed prior weeks meeting the target, walking back bounded.
  let completedWeeksMet = 0;
  for (let week = 1; week <= 52; week += 1) {
    const start = addDaysToDateKey(weekStartKey, -7 * week);
    let active = 0;
    for (let index = 0; index < 7; index += 1) {
      if (activeDays.has(addDaysToDateKey(start, index))) active += 1;
    }
    if (active >= targetDays) completedWeeksMet += 1;
    else break;
  }
  return {
    weekStartKey,
    days,
    activeDays: activeThisWeek,
    targetDays,
    fraction: Math.min(1, activeThisWeek / targetDays),
    targetMet: activeThisWeek >= targetDays,
    last7Active,
    last7PlanKeptDays: Math.min(7, last7Active + last7RestDays),
    last7RestDays,
    planKeptDaysThisWeek: days.filter((day) => !day.isFuture && (day.active || day.isRest)).length,
    totalActiveDays,
    todayIsRest,
    todayIsMarkedRest: markedRest.has(todayKey),
    todayPlanKept: activeDays.has(todayKey) || todayIsRest,
    completedWeeksMet,
  };
}

/* Retention settings: intention presets + rest plan (A14/B4, B6) ------- */

export type IntentionId =
  "wake" | "commute" | "after-lunch" | "after-school-work" | "after-dinner" | "before-bed";

export interface IntentionPreset {
  id: IntentionId;
  /** Anchor local time for the single daily nudge. */
  hour: number;
  minute: number;
}

/**
 * One-tap implementation intentions ("Depois do jantar…"). The
 * anchor is always inside waking, non-late hours: the latest preset
 * (before bed) still fires at 20:30 so sleep is protected (A13).
 */
export const INTENTION_PRESETS: readonly IntentionPreset[] = [
  { id: "wake", hour: 7, minute: 30 },
  { id: "commute", hour: 7, minute: 0 },
  { id: "after-lunch", hour: 13, minute: 0 },
  { id: "after-school-work", hour: 18, minute: 0 },
  { id: "after-dinner", hour: 19, minute: 30 },
  { id: "before-bed", hour: 20, minute: 30 },
];

/**
 * Theory item 2 — implementation intentions ("plano se–então").
 * Three ready one-tap plans anchored to a routine cue that
 * already exists in the student's day, each with the same small
 * action (5 questions) and one shared contingency: missing the
 * cue never breaks the plan, 1 question at night keeps it. The
 * plan id doubles as the intention preset id, so the existing
 * single budgeted nudge anchors to the cue with no new
 * notification system and no guilt copy. The contingency gets
 * NO notification of its own (that would be a second, guilt-
 * shaped nudge); it lives in the plan text only.
 */
export type IfThenPlanId = "after-lunch" | "after-school-work" | "after-dinner";

export interface IfThenPlan {
  id: IfThenPlanId;
  /** The "então" action size: 5 questions. */
  questions: number;
  /** Routine-cue anchor (mirrors the intention preset). */
  hour: number;
  minute: number;
}

export const IF_THEN_PLANS: readonly IfThenPlan[] = [
  { id: "after-lunch", questions: 5, hour: 13, minute: 0 },
  { id: "after-school-work", questions: 5, hour: 18, minute: 0 },
  { id: "after-dinner", questions: 5, hour: 19, minute: 30 },
];

/** "Perdi o horário → 1 questão à noite": always part of the plan. */
export const IF_THEN_CONTINGENCY = { questions: 1 } as const;

export function ifThenPlanById(id: unknown): IfThenPlan | null {
  return IF_THEN_PLANS.find((plan) => plan.id === id) ?? null;
}

export interface RetentionSettings {
  intentionId: IntentionId | null;
  /** Weekdays (0=Sunday) planned as rest — no nudge, no presence ask. */
  restWeekdays: number[];
  weeklyTargetDays: number;
  /** Chosen if–then plan (theory item 2); null = none chosen yet. */
  ifThenPlanId: IfThenPlanId | null;
  /**
   * The one-time plan offer for existing profiles was dismissed
   * (or a plan was chosen/cleared): never nag again. The plan
   * stays editable in Settings regardless.
   */
  ifThenOfferDismissed: boolean;
  /**
   * Specific dates marked as planned rest with one tap (theory
   * item 3): they count as plan kept and silence the nudge.
   * Bounded (most recent kept) so the portable preference stays
   * small; older rest dates have already done their job.
   */
  restDateKeys: string[];
}

export const DEFAULT_RETENTION_SETTINGS: RetentionSettings = {
  intentionId: null,
  restWeekdays: [...DEFAULT_REST_WEEKDAYS],
  weeklyTargetDays: DEFAULT_WEEKLY_TARGET_DAYS,
  ifThenPlanId: null,
  ifThenOfferDismissed: false,
  restDateKeys: [],
};

const REST_DATE_KEYS_CAP = 60;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseRetentionSettings(value: unknown): RetentionSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ...DEFAULT_RETENTION_SETTINGS,
      restWeekdays: [...DEFAULT_REST_WEEKDAYS],
      restDateKeys: [],
    };
  }
  const raw = value as Record<string, unknown>;
  const intentionId = INTENTION_PRESETS.some((preset) => preset.id === raw.intentionId)
    ? (raw.intentionId as IntentionId)
    : null;
  const restWeekdays = Array.isArray(raw.restWeekdays)
    ? [
        ...new Set(
          raw.restWeekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6),
        ),
      ]
    : [...DEFAULT_REST_WEEKDAYS];
  const weeklyTargetDays =
    typeof raw.weeklyTargetDays === "number" && Number.isFinite(raw.weeklyTargetDays)
      ? Math.min(7, Math.max(1, Math.floor(raw.weeklyTargetDays)))
      : DEFAULT_WEEKLY_TARGET_DAYS;
  const ifThenPlanId = ifThenPlanById(raw.ifThenPlanId)?.id ?? null;
  const restDateKeys = Array.isArray(raw.restDateKeys)
    ? [
        ...new Set(
          raw.restDateKeys.filter(
            (key): key is string => typeof key === "string" && DATE_KEY_RE.test(key),
          ),
        ),
      ]
        .sort()
        .slice(-REST_DATE_KEYS_CAP)
    : [];
  return {
    intentionId,
    restWeekdays,
    weeklyTargetDays,
    ifThenPlanId,
    ifThenOfferDismissed: raw.ifThenOfferDismissed === true,
    restDateKeys,
  };
}

/**
 * Choose (or clear) the if–then plan in one tap. Choosing syncs
 * the intention preset to the plan's cue so the existing single
 * daily nudge anchors there; clearing keeps the reminder moment
 * and silences the one-time offer for good (Settings can always
 * re-pick). Pure: callers persist via saveRetentionSettings.
 */
export function withIfThenPlan(
  settings: RetentionSettings,
  planId: IfThenPlanId | null,
): RetentionSettings {
  return {
    ...settings,
    ifThenPlanId: planId,
    intentionId: planId ?? settings.intentionId,
    ifThenOfferDismissed: true,
  };
}

/** Dismiss the one-time existing-profile offer; never re-nag. */
export function dismissIfThenOffer(settings: RetentionSettings): RetentionSettings {
  return { ...settings, ifThenOfferDismissed: true };
}

/** Whether the one-time plan offer may show (no plan, not dismissed). */
export function shouldOfferIfThenPlan(settings: RetentionSettings): boolean {
  return settings.ifThenPlanId === null && !settings.ifThenOfferDismissed;
}

/** Mark a specific date as planned rest (idempotent, bounded). */
export function withRestDate(settings: RetentionSettings, dateKey: string): RetentionSettings {
  if (!DATE_KEY_RE.test(dateKey) || settings.restDateKeys.includes(dateKey)) return settings;
  return {
    ...settings,
    restDateKeys: [...settings.restDateKeys, dateKey].sort().slice(-REST_DATE_KEYS_CAP),
  };
}

/** Undo a marked rest date (the weekly rest weekday is untouched). */
export function withoutRestDate(settings: RetentionSettings, dateKey: string): RetentionSettings {
  return { ...settings, restDateKeys: settings.restDateKeys.filter((key) => key !== dateKey) };
}

/** No retention notification ever fires before 07:00 or at/after 21:00. */
export const NOTIFICATION_EARLIEST = { hour: 7, minute: 0 } as const;
export const NOTIFICATION_LATEST = { hour: 20, minute: 45 } as const;

export function clampAnchor(hour: number, minute: number): { hour: number; minute: number } {
  const total = Math.floor(hour) * 60 + Math.floor(minute);
  const earliest = NOTIFICATION_EARLIEST.hour * 60 + NOTIFICATION_EARLIEST.minute;
  const latest = NOTIFICATION_LATEST.hour * 60 + NOTIFICATION_LATEST.minute;
  const clamped = Math.min(latest, Math.max(earliest, total));
  return { hour: Math.floor(clamped / 60), minute: clamped % 60 };
}

/**
 * Anchor hour from the student's own rhythm: median local hour of
 * recent study acts. Falls back to 19:00 (after dinner for most).
 */
export function usualStudyAnchor(hours: readonly number[]): { hour: number; minute: number } {
  const valid = hours.filter((h) => Number.isFinite(h) && h >= 0 && h <= 23).sort((a, b) => a - b);
  if (valid.length < 3) return { hour: 19, minute: 0 };
  const median = valid[Math.floor(valid.length / 2)] ?? 19;
  return clampAnchor(median, 0);
}

export function anchorForSettings(
  settings: RetentionSettings,
  usual: { hour: number; minute: number },
): { hour: number; minute: number } {
  // An explicit reminder moment wins; otherwise the if–then
  // plan's routine cue anchors the single daily nudge.
  const preset =
    INTENTION_PRESETS.find((entry) => entry.id === settings.intentionId) ??
    INTENTION_PRESETS.find((entry) => entry.id === settings.ifThenPlanId);
  return preset ? clampAnchor(preset.hour, preset.minute) : clampAnchor(usual.hour, usual.minute);
}

/* Notification budget (B3) ---------------------------------------------- */

/**
 * Budget rules, all enforced by `planRetentionNotification`:
 * - at most ONE retention notification per day, and only one is
 *   ever scheduled at a time (identifier `retention-<dateKey>`);
 * - none on a day the student already studied (presence kept);
 * - none on planned rest days;
 * - fires at the anchor hour, never late (>=21:00) or early (<07:00);
 * - decay on non-response: ignored nudges space the next one out
 *   (1 → 2 → 4 → 7 days), never escalate; studying resets decay;
 * - copy is an invitation, never guilt (see i18n `retention.notif*`).
 * Task/Pomodoro reminders the student set explicitly are theirs and
 * are not retention nudges; this budget governs the nudge only.
 */
export const NOTIFICATION_DECAY_DAYS: readonly number[] = [1, 2, 4, 7];

export function decayIntervalDays(consecutiveIgnored: number): number {
  const index = Math.min(
    NOTIFICATION_DECAY_DAYS.length - 1,
    Math.max(0, Math.floor(consecutiveIgnored)),
  );
  return NOTIFICATION_DECAY_DAYS[index] ?? 7;
}

export interface NotificationState {
  /** Date key the last scheduled/fired nudge belongs to. */
  lastNotificationKey: string | null;
  /** That nudge's outcome has already been accounted (decay). */
  lastAccountedKey: string | null;
  consecutiveIgnored: number;
  /** Earliest date key the next nudge may fire (decay gate). */
  nextEligibleKey: string | null;
}

export const EMPTY_NOTIFICATION_STATE: NotificationState = {
  lastNotificationKey: null,
  lastAccountedKey: null,
  consecutiveIgnored: 0,
  nextEligibleKey: null,
};

export function parseNotificationState(value: unknown): NotificationState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...EMPTY_NOTIFICATION_STATE };
  }
  const raw = value as Record<string, unknown>;
  const key = (field: unknown) =>
    typeof field === "string" && /^\d{4}-\d{2}-\d{2}$/.test(field) ? field : null;
  return {
    lastNotificationKey: key(raw.lastNotificationKey),
    lastAccountedKey: key(raw.lastAccountedKey),
    consecutiveIgnored:
      typeof raw.consecutiveIgnored === "number" && Number.isFinite(raw.consecutiveIgnored)
        ? Math.min(10, Math.max(0, Math.floor(raw.consecutiveIgnored)))
        : 0,
    nextEligibleKey: key(raw.nextEligibleKey),
  };
}

/**
 * Account for a past nudge exactly once: if the student studied on
 * (or after) its day, decay resets; if the day passed with no study,
 * the ignore count grows and the next nudge is pushed out.
 */
export function accountNotificationOutcome(
  state: NotificationState,
  input: { todayKey: string; activeDays: ReadonlySet<string> },
): NotificationState {
  const last = state.lastNotificationKey;
  if (!last || last >= input.todayKey || state.lastAccountedKey === last) return state;
  const studiedSince = [...input.activeDays].some((key) => key >= last && key <= input.todayKey);
  if (studiedSince) {
    return { ...state, lastAccountedKey: last, consecutiveIgnored: 0, nextEligibleKey: null };
  }
  const consecutiveIgnored = state.consecutiveIgnored + 1;
  return {
    ...state,
    lastAccountedKey: last,
    consecutiveIgnored,
    nextEligibleKey: addDaysToDateKey(last, decayIntervalDays(consecutiveIgnored)),
  };
}

export interface PlannedNotification {
  identifier: string;
  dateKey: string;
  fireAtMs: number;
}

export function planRetentionNotification(input: {
  now: Date;
  timeZone: string;
  todayKey: string;
  /** Presence kept today — no nudge today. */
  studiedToday: boolean;
  settings: RetentionSettings;
  usualAnchor: { hour: number; minute: number };
  state: NotificationState;
}): PlannedNotification | null {
  const anchor = anchorForSettings(input.settings, input.usualAnchor);
  const rest = new Set(input.settings.restWeekdays);
  const markedRest = new Set(input.settings.restDateKeys);
  // Search forward up to two weeks for the first eligible slot:
  // not studied (today only), not rest, past the decay gate, and
  // still in the future at the anchor time.
  for (let offset = 0; offset < 14; offset += 1) {
    const dateKey = addDaysToDateKey(input.todayKey, offset);
    if (offset === 0 && input.studiedToday) continue;
    if (rest.has(weekdayOfDateKey(dateKey)) || markedRest.has(dateKey)) continue;
    if (input.state.nextEligibleKey && dateKey < input.state.nextEligibleKey) continue;
    // A nudge already fired/scheduled for a past day never repeats
    // that day; today's identifier is unique per day by construction.
    const fireAt = zonedTimeToUtc(dateKey, anchor.hour, anchor.minute, input.timeZone);
    if (fireAt.getTime() <= input.now.getTime()) continue;
    return {
      identifier: `retention-${dateKey}`,
      dateKey,
      fireAtMs: fireAt.getTime(),
    };
  }
  return null;
}

/* Load budget (B6) ------------------------------------------------------- */

export interface LoadBudget {
  dueCards: number;
  dueWrong: number;
  /** Daily review cap actually applied to compositions. */
  reviewCardCap: number;
  reviewWrongCap: number;
  /** Backlog is high: pause new content, reviews/errors only. */
  pauseNewContent: boolean;
  /** 0 = calm, 1 = busy, 2 = backlog. */
  level: 0 | 1 | 2;
}

export const LOAD_BUDGET = {
  calmCardCap: 30,
  busyCardCap: 20,
  backlogCardCap: 15,
  calmWrongCap: 6,
  busyWrongCap: 5,
  backlogWrongCap: 4,
  pauseNewDueCards: 80,
  pauseNewDueWrong: 25,
} as const;

export function loadBudget(input: { dueCards: number; dueWrong: number }): LoadBudget {
  const dueCards = Math.max(0, Math.floor(input.dueCards));
  const dueWrong = Math.max(0, Math.floor(input.dueWrong));
  const pauseNewContent =
    dueCards >= LOAD_BUDGET.pauseNewDueCards || dueWrong >= LOAD_BUDGET.pauseNewDueWrong;
  const level: 0 | 1 | 2 = pauseNewContent ? 2 : dueCards > 30 || dueWrong > 10 ? 1 : 0;
  return {
    dueCards,
    dueWrong,
    reviewCardCap:
      level === 2
        ? LOAD_BUDGET.backlogCardCap
        : level === 1
          ? LOAD_BUDGET.busyCardCap
          : LOAD_BUDGET.calmCardCap,
    reviewWrongCap:
      level === 2
        ? LOAD_BUDGET.backlogWrongCap
        : level === 1
          ? LOAD_BUDGET.busyWrongCap
          : LOAD_BUDGET.calmWrongCap,
    pauseNewContent,
    level,
  };
}

/**
 * Redistribute an overdue backlog over coming days under the daily
 * cap — the return-mode promise: never a wall of hundreds, always
 * "today's slice" plus an honest number of days to clear.
 */
export function redistributeBacklog(input: {
  dueCards: number;
  dueWrong: number;
  budget: LoadBudget;
}): {
  cardDays: number;
  wrongDays: number;
  daysToClear: number;
  todayCards: number;
  todayWrong: number;
} {
  const cardDays = Math.ceil(input.dueCards / Math.max(1, input.budget.reviewCardCap));
  const wrongDays = Math.ceil(input.dueWrong / Math.max(1, input.budget.reviewWrongCap));
  return {
    cardDays,
    wrongDays,
    daysToClear: Math.max(cardDays, wrongDays),
    todayCards: Math.min(input.dueCards, input.budget.reviewCardCap),
    todayWrong: Math.min(input.dueWrong, input.budget.reviewWrongCap),
  };
}

/* Return after absence (B2) ---------------------------------------------- */

/** Gap (full days without study before today) that triggers return mode. */
export const RETURN_GAP_DAYS = 3;

export interface ReturnMode {
  active: boolean;
  /** Last active day before today, if any. */
  lastActiveKey: string | null;
  /** Whole days between last activity and today (0 = studied today/yesterday-ish). */
  gapDays: number;
  /** First session back is light (micro-sized, no new heavy content). */
  lightFirstSession: boolean;
}

export function returnMode(
  activeDays: ReadonlySet<string>,
  todayKey: string,
  options?: { studiedToday?: boolean },
): ReturnMode {
  const past = [...activeDays].filter((key) => key < todayKey).sort();
  const lastActiveKey = past[past.length - 1] ?? null;
  if (!lastActiveKey) {
    return { active: false, lastActiveKey: null, gapDays: 0, lightFirstSession: false };
  }
  const gapDays = Math.max(0, dateKeyDiff(lastActiveKey, todayKey) - 1);
  // Still "returning" on the first day back even after studying a
  // little: the light first session and recalculated plan stay up
  // for that day, then normal rhythm resumes.
  const active = gapDays >= RETURN_GAP_DAYS;
  return {
    active,
    lastActiveKey,
    gapDays,
    lightFirstSession: active && !options?.studiedToday,
  };
}

/* Weekly closing + replan (B7) ------------------------------------------- */

export interface WeeklyClosing {
  weekStartKey: string;
  /** True on Sunday/Monday — the natural closing moment. */
  isClosingMoment: boolean;
  activeDays: number;
  targetDays: number;
  targetMet: boolean;
  /** Suggested rest weekdays for next week (least-active, Sunday kept). */
  suggestedRestWeekdays: number[];
  /** Suggested active-day target next week (gentle ramp, never >5→6 jump). */
  suggestedTargetDays: number;
}

export function weeklyClosing(input: {
  activeDays: ReadonlySet<string>;
  todayKey: string;
  settings: RetentionSettings;
}): WeeklyClosing {
  const consistency = weeklyConsistency(input.activeDays, input.todayKey, {
    targetDays: input.settings.weeklyTargetDays,
    restWeekdays: input.settings.restWeekdays,
    restDateKeys: input.settings.restDateKeys,
  });
  const weekday = weekdayOfDateKey(input.todayKey);
  // Rest suggestion from the last 4 weeks: weekdays the student
  // rarely studies become planned rest (Sunday always offered).
  const counts = new Array<number>(7).fill(0);
  for (let offset = 0; offset < 28; offset += 1) {
    const key = addDaysToDateKey(input.todayKey, -offset);
    if (input.activeDays.has(key))
      counts[weekdayOfDateKey(key)] = (counts[weekdayOfDateKey(key)] ?? 0) + 1;
  }
  const byLeastActive = [0, 1, 2, 3, 4, 5, 6].sort(
    (a, b) => (counts[a] ?? 0) - (counts[b] ?? 0) || a - b,
  );
  const restCount = Math.max(1, 7 - input.settings.weeklyTargetDays);
  const suggestedRestWeekdays = [...new Set([0, ...byLeastActive])].slice(0, restCount).sort();
  const suggestedTargetDays = consistency.targetMet
    ? Math.min(6, input.settings.weeklyTargetDays + (consistency.activeDays >= 6 ? 1 : 0))
    : Math.max(3, input.settings.weeklyTargetDays - (consistency.activeDays <= 2 ? 1 : 0));
  return {
    weekStartKey: consistency.weekStartKey,
    isClosingMoment: weekday === 0 || weekday === 1,
    activeDays: consistency.activeDays,
    targetDays: consistency.targetDays,
    targetMet: consistency.targetMet,
    suggestedRestWeekdays,
    suggestedTargetDays,
  };
}

/* Retention sessions: micro / night / morning / exam-eve / Sunday -------- */

export type RetentionSessionKind =
  "micro5" | "micro10" | "return-light" | "night" | "morning" | "exam-eve" | "sunday";

export interface RetentionSession {
  version: 1;
  id: string;
  kind: RetentionSessionKind;
  dateKey: string;
  createdAt: string;
  updatedAt: string;
  estimatedMinutes: number;
  /** Current module the session draws from (micro), for honest copy. */
  moduleName: string | null;
  flashcardIds: string[];
  questionIds: string[];
  phase: "cards" | "questions" | "done";
  cardIndex: number;
  cardRevealed: boolean;
  cardQueueIds: string[];
  questionIndex: number;
  drafts: Record<string, unknown>;
  attemptIds: Record<string, string>;
  completedAt: string | null;
  recordedSessionId: string | null;
}

export interface SessionComposition {
  flashcardIds: string[];
  questionIds: string[];
  estimatedMinutes: number;
}

/** Honest time model: card ≈ 0.4 min, question ≈ 1.2 min. */
export const CARD_MINUTES = 0.4;
export const QUESTION_MINUTES = 1.2;

export function estimateMinutes(cards: number, questions: number): number {
  return Math.max(1, Math.round(cards * CARD_MINUTES + questions * QUESTION_MINUTES));
}

export interface CompositionPools {
  /** Due flashcards, most overdue first. */
  dueCardIds: readonly string[];
  /** Due wrong-return question ids, priority first. */
  errorQuestionIds: readonly string[];
  /** Current-module question ids (new practice), best first. */
  currentQuestionIds: readonly string[];
  /** Easy confidence question ids (exam eve / light return). */
  easyQuestionIds: readonly string[];
  /** Last night's / yesterday's question ids (morning retest). */
  retestQuestionIds: readonly string[];
  /** Weak-topic question ids (Sunday review). */
  weakQuestionIds: readonly string[];
}

function takeUnique(
  pools: readonly (readonly string[])[],
  caps: readonly number[],
  exclude: ReadonlySet<string> = new Set(),
): string[] {
  const out: string[] = [];
  const seen = new Set(exclude);
  pools.forEach((pool, index) => {
    let taken = 0;
    for (const id of pool) {
      if (taken >= (caps[index] ?? 0)) break;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      taken += 1;
    }
  });
  return out;
}

/**
 * Compose a retention session from on-device pools only (offline by
 * construction: no fill, no network, no AI). The load budget caps
 * reviews and pauses new content when the backlog is high; return
 * mode's first session is light; exam eve never introduces new
 * heavy content.
 */
export function composeRetentionSession(
  kind: RetentionSessionKind,
  pools: CompositionPools,
  budget: LoadBudget,
): SessionComposition {
  const cardCap = (wanted: number) => Math.min(wanted, budget.reviewCardCap);
  const wrongCap = (wanted: number) => Math.min(wanted, budget.reviewWrongCap);
  let flashcardIds: string[] = [];
  let questionIds: string[] = [];
  switch (kind) {
    case "micro5":
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(3)]);
      questionIds = budget.pauseNewContent
        ? takeUnique([pools.errorQuestionIds], [wrongCap(3)])
        : takeUnique([pools.errorQuestionIds, pools.currentQuestionIds], [wrongCap(1), 2]);
      break;
    case "micro10":
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(6)]);
      questionIds = budget.pauseNewContent
        ? takeUnique([pools.errorQuestionIds], [wrongCap(6)])
        : takeUnique([pools.errorQuestionIds, pools.currentQuestionIds], [wrongCap(2), 4]);
      break;
    case "return-light":
      // First session back: presence-sized, familiar content only.
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(3)]);
      questionIds = takeUnique([pools.errorQuestionIds, pools.easyQuestionIds], [wrongCap(1), 1]);
      break;
    case "night":
      // Evening retrieval before sleep: today's errors + due cards,
      // light. The same questions return tomorrow morning (retest).
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(5)]);
      questionIds = takeUnique([pools.errorQuestionIds], [wrongCap(3)]);
      break;
    case "morning":
      // Morning retest of last night / yesterday, then a few cards.
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(4)]);
      questionIds = takeUnique([pools.retestQuestionIds, pools.errorQuestionIds], [4, wrongCap(2)]);
      break;
    case "exam-eve":
      // Eve of the exam: confidence + consolidation, nothing new/heavy.
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(8)]);
      questionIds = takeUnique([pools.errorQuestionIds, pools.easyQuestionIds], [wrongCap(3), 3]);
      break;
    case "sunday":
      // Sunday review: the week's errors + weak topics + due cards.
      flashcardIds = takeUnique([pools.dueCardIds], [cardCap(8)]);
      questionIds = takeUnique([pools.errorQuestionIds, pools.weakQuestionIds], [wrongCap(4), 4]);
      break;
  }
  // Fill a short session from the other pools so 5/10 minutes is
  // honest even when one pool is empty (still capped, still local).
  const targetMinutes =
    kind === "micro5" || kind === "return-light" ? 5 : kind === "micro10" ? 10 : 0;
  if (targetMinutes > 0) {
    let guard = 0;
    while (
      estimateMinutes(flashcardIds.length, questionIds.length) < targetMinutes - 1 &&
      guard < 12
    ) {
      guard += 1;
      const extraCard = pools.dueCardIds.find(
        (id) => !flashcardIds.includes(id) && flashcardIds.length < budget.reviewCardCap,
      );
      if (extraCard && flashcardIds.length <= questionIds.length) {
        flashcardIds = [...flashcardIds, extraCard];
        continue;
      }
      // The review cap wins over the duration target: filling must
      // never push error returns past the daily cap.
      const errorCount = questionIds.filter((id) => pools.errorQuestionIds.includes(id)).length;
      const extraQuestion = [
        ...(errorCount < budget.reviewWrongCap ? pools.errorQuestionIds : []),
        ...(budget.pauseNewContent ? [] : pools.currentQuestionIds),
        ...(budget.pauseNewContent ? [] : pools.easyQuestionIds),
      ].find((id) => !questionIds.includes(id));
      if (extraQuestion) {
        questionIds = [...questionIds, extraQuestion];
        continue;
      }
      if (extraCard) {
        flashcardIds = [...flashcardIds, extraCard];
        continue;
      }
      break;
    }
  }
  return {
    flashcardIds,
    questionIds,
    estimatedMinutes: estimateMinutes(flashcardIds.length, questionIds.length),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");
const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");
const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export const RETENTION_SESSION_KINDS: readonly RetentionSessionKind[] = [
  "micro5",
  "micro10",
  "return-light",
  "night",
  "morning",
  "exam-eve",
  "sunday",
];

/** Strict parse: corrupt device-local state degrades to "no session". */
export function parseRetentionSession(raw: string | null): RetentionSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || parsed.version !== 1) return null;
    if (!RETENTION_SESSION_KINDS.includes(parsed.kind as RetentionSessionKind)) return null;
    if (typeof parsed.id !== "string" || typeof parsed.dateKey !== "string") return null;
    if (!isStringArray(parsed.flashcardIds) || !isStringArray(parsed.questionIds)) return null;
    if (!isStringArray(parsed.cardQueueIds)) return null;
    if (!["cards", "questions", "done"].includes(String(parsed.phase))) return null;
    if (!isNonNegativeInt(parsed.cardIndex) || !isNonNegativeInt(parsed.questionIndex)) return null;
    if (typeof parsed.cardRevealed !== "boolean" || !isRecord(parsed.drafts)) return null;
    if (!isStringRecord(parsed.attemptIds)) return null;
    return parsed as unknown as RetentionSession;
  } catch {
    return null;
  }
}

/**
 * Self-heal against live ids: deleted cards/questions drop out;
 * indices clamp so exact resume never points past the end. An
 * unfinished session from a previous day stays resumable (micro
 * sessions are meant to survive fragmented time), a completed one
 * from a previous day clears.
 */
export function healRetentionSession(
  session: RetentionSession | null,
  live: { flashcardIds: ReadonlySet<string>; questionIds: ReadonlySet<string> },
  todayKey: string,
): RetentionSession | null {
  if (!session) return null;
  if (session.completedAt && session.dateKey !== todayKey) return null;
  const flashcardIds = session.flashcardIds.filter((id) => live.flashcardIds.has(id));
  const cardQueueIds = session.cardQueueIds.filter((id) => live.flashcardIds.has(id));
  const questionIds = session.questionIds.filter((id) => live.questionIds.has(id));
  if (!session.completedAt && flashcardIds.length === 0 && questionIds.length === 0) return null;
  const phase =
    session.phase === "cards" && cardQueueIds.length === 0 && questionIds.length > 0
      ? "questions"
      : session.phase;
  return {
    ...session,
    flashcardIds,
    cardQueueIds: cardQueueIds.length > 0 ? cardQueueIds : flashcardIds,
    questionIds,
    phase,
    cardIndex: Math.min(session.cardIndex, Math.max(0, cardQueueIds.length - 1)),
    questionIndex: Math.min(session.questionIndex, Math.max(0, questionIds.length - 1)),
    estimatedMinutes: estimateMinutes(flashcardIds.length, questionIds.length),
  };
}

/* Time-of-day compositions (A13 + parked P.1/P.2) ------------------------ */

export type DayPart = "morning" | "day" | "evening" | "night";

/** Local hour → day part. Evening retrieval 18–22, morning retest 5–11. */
export function dayPart(localHour: number): DayPart {
  if (localHour >= 5 && localHour < 11) return "morning";
  if (localHour >= 18 && localHour < 22) return "evening";
  if (localHour >= 22 || localHour < 5) return "night";
  return "day";
}

export interface TimedOffers {
  /** Evening retrieval offered (18–22). */
  nightReview: boolean;
  /** Morning retest offered (5–11) when there is something to retest. */
  morningRetest: boolean;
  /** Exam is tomorrow (or today): eve pack offered, nothing heavy. */
  examEve: boolean;
  /** Sunday review offered. */
  sundayReview: boolean;
}

export function timedOffers(input: {
  todayKey: string;
  localHour: number;
  examDateKey: string | null;
  hasRetestMaterial: boolean;
}): TimedOffers {
  const part = dayPart(input.localHour);
  const daysToExam = input.examDateKey ? dateKeyDiff(input.todayKey, input.examDateKey) : null;
  return {
    nightReview: part === "evening",
    morningRetest: part === "morning" && input.hasRetestMaterial,
    examEve: daysToExam !== null && daysToExam >= 0 && daysToExam <= 1,
    sundayReview: weekdayOfDateKey(input.todayKey) === 0,
  };
}

/* Generic simulado resume slot (M12 decision, Slice 5) -------------------- */

/**
 * Decision (documented in docs/PRE-APK-PACKAGE.md): an unfinished
 * GENERIC simulado does NOT claim the Home continue hero — it is a
 * long exam-like session the student deliberately parked, and the
 * hero belongs to the daily rhythm (continue lesson, Estudar agora,
 * Praticar/ENEM resume). The generic simulado keeps an exact-resume
 * slot inside Praticar instead. ENEM/quick mocks and the other
 * Praticar modes keep the hero.
 */
export function resumeClaimsHomeHero(
  resume: {
    kind: string;
    mode?: string;
  } | null,
): boolean {
  if (!resume) return false;
  if (resume.kind === "practice" && resume.mode === "simulado") return false;
  return true;
}

export function isGenericSimuladoResume(
  resume: {
    kind: string;
    mode?: string;
  } | null,
): boolean {
  return resume?.kind === "practice" && resume.mode === "simulado";
}
