/**
 * Pre-APK Slice 5 application service — retention / micro-sessions.
 *
 * Persistence (no schema migration, no format-version change):
 * - portable preference `retentionSettings` (intention preset, rest
 *   weekdays, weekly target) — additive .studyprofile key;
 * - device-local schema_meta per profile: notification-budget state
 *   (decay, acknowledgements, night-review ids) and the resumable
 *   retention session. Attempts/reviews travel as entities.
 *
 * Sessions compose ONLY from content already on the device (due
 * cards, due errors, current-module questions): offline by
 * construction, no fill chain, no network, no AI, no API key.
 * Notifications are local only, one budgeted nudge at a time.
 */
import * as Crypto from "expo-crypto";

import {
  addDaysToDateKey,
  localDateKey,
  nowIso,
  PREFERENCE_KEYS,
  uuidv7,
  zonedTimeToUtc,
} from "@study-platform/core";
import {
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
  StudySessionRepository,
} from "@study-platform/db";
import { initI18n } from "@study-platform/i18n";

import { loadOnboardingState } from "../refinement/refinement2c-service";
import {
  generateReverseSchedule,
  loadRefinementData,
  type RefinementData,
} from "../refinement/refinement-service";
import { rootTopicId } from "../refinement/refinement-logic";
import {
  calendarEntryById,
  planCalendarAlerts,
  suppressNudgeOnCalendarDays,
} from "../content/slice6-logic";
import { filterCalendarAlertsByPrefs } from "../content/calendar-a-logic";
import { loadCalendarAlertPrefs } from "../content/calendar-alert-prefs-service";
import { silenceDuringSchoolHours } from "../product/slice7-logic";
import { loadSlice7Settings } from "../product/slice7-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { notificationPort } from "../services/notifications-service";
import type { PerformanceData } from "../services/performance-service";
import { deviceTimeZone, syncNotifications } from "../services/planning-logic";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  registerProfileDrain,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import { createWriteChain } from "../store/section-state-logic";
import {
  accountNotificationOutcome,
  composeRetentionSession,
  healRetentionSession,
  loadBudget,
  mondayOf,
  parseNotificationState,
  parseRetentionSession,
  parseRetentionSettings,
  planRetentionNotification,
  redistributeBacklog,
  timedOffers,
  weeklyClosing,
  type CompositionPools,
  type LoadBudget,
  type NotificationState,
  type RetentionSession,
  type RetentionSessionKind,
  type RetentionSettings,
  type TimedOffers,
  type WeeklyClosing,
} from "./slice5-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));
const t = (key: string, params?: Record<string, string | number>) =>
  params ? initI18n().t(key, params) : initI18n().t(key);

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

/* Device-local retention state ------------------------------------------ */

export interface RetentionDeviceState {
  notification: NotificationState;
  /** Gap identity (`lastActiveKey`) whose return card was acknowledged. */
  returnAckKey: string | null;
  /** Gap identity whose reverse plan was already recalculated once. */
  returnReplannedKey: string | null;
  /** Week-start key whose closing was acknowledged/replanned. */
  closingAckWeekKey: string | null;
  /** Last night review, for the morning retest. */
  night: { dateKey: string; questionIds: string[]; completedAt: string | null } | null;
}

const EMPTY_STATE: RetentionDeviceState = {
  notification: parseNotificationState(null),
  returnAckKey: null,
  returnReplannedKey: null,
  closingAckWeekKey: null,
  night: null,
};

function parseDeviceState(raw: string | null): RetentionDeviceState {
  if (!raw) return { ...EMPTY_STATE };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const nightRaw = parsed.night as Record<string, unknown> | null;
    return {
      notification: parseNotificationState(parsed.notification),
      returnAckKey: typeof parsed.returnAckKey === "string" ? parsed.returnAckKey : null,
      returnReplannedKey:
        typeof parsed.returnReplannedKey === "string" ? parsed.returnReplannedKey : null,
      closingAckWeekKey:
        typeof parsed.closingAckWeekKey === "string" ? parsed.closingAckWeekKey : null,
      night:
        nightRaw && typeof nightRaw.dateKey === "string" && Array.isArray(nightRaw.questionIds)
          ? {
              dateKey: nightRaw.dateKey,
              questionIds: nightRaw.questionIds.filter(
                (id): id is string => typeof id === "string",
              ),
              completedAt: typeof nightRaw.completedAt === "string" ? nightRaw.completedAt : null,
            }
          : null,
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

// Serialized writes (same pattern as resume-store): the session UI
// saves on every answer/keystroke without awaiting; a slow earlier
// write must never overwrite a newer position. Profile switching
// drains the queue before the generation bump (M1).
const enqueueWrite = createWriteChain();
let writeTail: Promise<void> = Promise.resolve();
registerProfileDrain(() => writeTail);

function enqueue(
  token: ProfileToken,
  work: (ctx: NonNullable<Awaited<ReturnType<typeof context>>>) => Promise<void>,
): Promise<void> {
  const ctxPromise = context(token);
  const result = enqueueWrite(async () => {
    const ctx = await ctxPromise;
    if (!ctx) return;
    await work(ctx);
  });
  writeTail = result.catch(() => undefined);
  return result;
}

export async function loadRetentionDeviceState(
  token?: ProfileToken,
): Promise<RetentionDeviceState> {
  const ctx = await context(token);
  if (!ctx) return { ...EMPTY_STATE };
  return parseDeviceState(
    await new MetaRepository(ctx.driver).get(`${META_KEYS.retentionStatePrefix}${ctx.profileId}`),
  );
}

export function saveRetentionDeviceState(
  state: RetentionDeviceState,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  return enqueue(token, async (ctx) => {
    await new MetaRepository(ctx.driver).set(
      `${META_KEYS.retentionStatePrefix}${ctx.profileId}`,
      JSON.stringify(state),
    );
  });
}

/* Portable settings ------------------------------------------------------- */

export async function loadRetentionSettings(): Promise<RetentionSettings> {
  const ctx = await context();
  if (!ctx) return parseRetentionSettings(null);
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return parseRetentionSettings(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.retentionSettings)?.value,
  );
}

export async function saveRetentionSettings(
  settings: RetentionSettings,
): Promise<RetentionSettings> {
  const token = captureProfileToken();
  const parsed = parseRetentionSettings(settings);
  const ctx = await context(token);
  if (ctx) {
    await new PreferencesRepository(ctx.driver).set({
      profileId: ctx.profileId,
      key: PREFERENCE_KEYS.retentionSettings,
      value: parsed,
      updatedAt: nowIso(),
      originDeviceId: ctx.deviceId,
    });
  }
  return parsed;
}

/* Session persistence ------------------------------------------------------ */

export async function loadRetentionSessionRaw(
  token?: ProfileToken,
): Promise<RetentionSession | null> {
  const ctx = await context(token);
  if (!ctx) return null;
  return parseRetentionSession(
    await new MetaRepository(ctx.driver).get(`${META_KEYS.retentionSessionPrefix}${ctx.profileId}`),
  );
}

export function saveRetentionSession(
  session: RetentionSession | null,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  return enqueue(token, async (ctx) => {
    await new MetaRepository(ctx.driver).set(
      `${META_KEYS.retentionSessionPrefix}${ctx.profileId}`,
      session ? JSON.stringify(session) : "",
    );
  });
}

export function saveRetentionSessionSoon(session: RetentionSession | null): void {
  void saveRetentionSession(session).catch((error) =>
    logBestEffortFailure("retention_session_save_failed", error),
  );
}

/* Pools from local data (offline by construction) -------------------------- */

export interface RetentionPools extends CompositionPools {
  currentModuleName: string | null;
  dueCards: number;
  dueWrong: number;
}

export function buildPools(
  data: RefinementData,
  nightQuestionIds: readonly string[],
): RetentionPools {
  const now = nowIso();
  const topicsById = new Map(data.topics.map((topic) => [topic.id, topic]));
  const dueCards = data.flashcards
    .filter((card) => card.dueAt <= now)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const errorIds = data.dueWrong.map((state) => state.questionId);

  // Current module: first in-progress module in track order, else the
  // first unfinished one — the same "where the student is" the guided
  // session uses, derived from module progress.
  let currentModule: { topicId: string; name: string; subjectId: string } | null = null;
  for (const subject of data.subjects) {
    const modules = data.modulesBySubject[subject.id] ?? [];
    const inProgress = modules.find(
      (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
    );
    const unfinished = modules.find(
      (module) => module.lessonsTotal > 0 && module.lessonsCompleted < module.lessonsTotal,
    );
    const picked = inProgress ?? unfinished;
    if (picked) {
      currentModule = {
        topicId: picked.topic.id,
        name: picked.topic.name,
        subjectId: subject.id,
      };
      break;
    }
  }

  const errorSet = new Set(errorIds);
  const usable = data.questions.filter(
    (question) => question.type !== "essay" && !errorSet.has(question.id),
  );
  const seen = new Set(data.latestAttemptByQuestion.keys());
  const byEaseThenUnseen = (a: (typeof usable)[number], b: (typeof usable)[number]) => {
    const rank = (q: typeof a) =>
      (seen.has(q.id) ? 2 : 0) + (q.difficulty === "hard" ? 2 : q.difficulty === "medium" ? 1 : 0);
    return rank(a) - rank(b);
  };
  const currentIds = (
    currentModule
      ? usable.filter(
          (question) => rootTopicId(question.topicId, topicsById) === currentModule.topicId,
        )
      : usable
  )
    .sort(byEaseThenUnseen)
    .map((question) => question.id);
  const currentSubjectIds = currentModule
    ? usable
        .filter((question) => question.subjectId === currentModule.subjectId)
        .sort(byEaseThenUnseen)
        .map((question) => question.id)
    : [];
  const easyIds = usable
    .filter((question) => question.difficulty === "easy")
    .sort(byEaseThenUnseen)
    .map((question) => question.id);
  // Weak topics: error-notebook groups (most due first) name the
  // modules; Sunday draws fresh questions from those modules.
  const weakModuleIds = [...data.notebookGroups]
    .sort((a, b) => b.dueCount - a.dueCount)
    .map((group) => group.moduleTopicId)
    .filter((id): id is string => id !== null);
  const weakIds = usable
    .filter((question) => {
      const moduleId = rootTopicId(question.topicId, topicsById);
      return moduleId !== null && weakModuleIds.includes(moduleId);
    })
    .sort(byEaseThenUnseen)
    .map((question) => question.id);
  // Morning retest: last night's questions first; otherwise
  // yesterday's wrong answers (from latest attempts).
  const yesterdayKey = addDaysToDateKey(data.todayKey, -1);
  const yesterdayWrong = [...data.latestAttemptByQuestion.values()]
    .filter(
      (attempt) =>
        attempt.isCorrect === false &&
        localDateKey(new Date(attempt.answeredAt), data.timeZone) === yesterdayKey,
    )
    .map((attempt) => attempt.questionId);
  const liveQuestionIds = new Set(data.questions.map((question) => question.id));

  return {
    dueCardIds: dueCards.map((card) => card.id),
    errorQuestionIds: errorIds,
    currentQuestionIds: [...new Set([...currentIds, ...currentSubjectIds])],
    easyQuestionIds: easyIds,
    retestQuestionIds: [...new Set([...nightQuestionIds, ...yesterdayWrong])].filter((id) =>
      liveQuestionIds.has(id),
    ),
    weakQuestionIds: weakIds,
    currentModuleName: currentModule?.name ?? null,
    dueCards: dueCards.length,
    dueWrong: errorIds.length,
  };
}

/* Retention overview for Home / Progresso ---------------------------------- */

export interface RetentionOverview {
  settings: RetentionSettings;
  deviceState: RetentionDeviceState;
  budget: LoadBudget;
  redistribution: ReturnType<typeof redistributeBacklog>;
  closing: WeeklyClosing;
  offers: TimedOffers;
  /** Unfinished session to resume exactly, if any. */
  session: RetentionSession | null;
  examDateKey: string | null;
  /** Reverse plan recalculated from today (return mode / closing). */
  plan: { modulesTotal: number; minutesPerDay: number; weeks: number } | null;
  localHour: number;
}

export async function loadRetentionOverview(
  performance: PerformanceData,
): Promise<RetentionOverview | null> {
  const token = captureProfileToken();
  const [data, deviceState, sessionRaw] = await Promise.all([
    loadRefinementData(token),
    loadRetentionDeviceState(token),
    loadRetentionSessionRaw(token),
  ]);
  if (!data) return null;
  const pools = buildPools(data, deviceState.night?.questionIds ?? []);
  const budget = loadBudget({ dueCards: pools.dueCards, dueWrong: pools.dueWrong });
  const session = healRetentionSession(
    sessionRaw,
    {
      flashcardIds: new Set(data.flashcards.map((card) => card.id)),
      questionIds: new Set(data.questions.map((question) => question.id)),
    },
    data.todayKey,
  );
  if (sessionRaw && JSON.stringify(session) !== JSON.stringify(sessionRaw)) {
    await saveRetentionSession(session, token).catch((error) =>
      logBestEffortFailure("retention_session_heal_failed", error),
    );
  }
  const localHour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: data.timeZone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );
  return {
    settings: performance.retentionSummary.settings,
    deviceState,
    budget,
    redistribution: redistributeBacklog({
      dueCards: pools.dueCards,
      dueWrong: pools.dueWrong,
      budget,
    }),
    closing: weeklyClosing({
      activeDays: new Set(performance.retentionSummary.recentActiveKeys),
      todayKey: data.todayKey,
      settings: performance.retentionSummary.settings,
    }),
    offers: timedOffers({
      todayKey: data.todayKey,
      localHour,
      examDateKey: data.goal?.examDateKey ?? null,
      hasRetestMaterial: pools.retestQuestionIds.length > 0,
    }),
    session: session && !session.completedAt ? session : null,
    examDateKey: data.goal?.examDateKey ?? null,
    plan: data.reversePlan
      ? {
          modulesTotal: data.reversePlan.modulesTotal,
          minutesPerDay: data.reversePlan.minutesPerDay,
          weeks: data.reversePlan.weeks,
        }
      : null,
    localHour,
  };
}

/* Start / complete a retention session ------------------------------------- */

/**
 * Start (or exactly resume) a retention session. An unfinished
 * session always resumes as-is — fragmented time never loses the
 * place — whatever entry point was tapped. Composition is local
 * only; returns null when there is genuinely nothing to study yet.
 */
export async function startRetentionSession(
  kind: RetentionSessionKind,
): Promise<{ session: RetentionSession; data: RefinementData } | null> {
  const token = captureProfileToken();
  const [data, deviceState, existingRaw] = await Promise.all([
    loadRefinementData(token),
    loadRetentionDeviceState(token),
    loadRetentionSessionRaw(token),
  ]);
  if (!data) return null;
  const existing = healRetentionSession(
    existingRaw,
    {
      flashcardIds: new Set(data.flashcards.map((card) => card.id)),
      questionIds: new Set(data.questions.map((question) => question.id)),
    },
    data.todayKey,
  );
  if (existing && !existing.completedAt) return { session: existing, data };

  const pools = buildPools(data, deviceState.night?.questionIds ?? []);
  const budget = loadBudget({ dueCards: pools.dueCards, dueWrong: pools.dueWrong });
  const composition = composeRetentionSession(kind, pools, budget);
  if (composition.flashcardIds.length === 0 && composition.questionIds.length === 0) {
    return null;
  }
  assertProfileTokenCurrent(token);
  const now = nowIso();
  const session: RetentionSession = {
    version: 1,
    id: newId(),
    kind,
    dateKey: data.todayKey,
    createdAt: now,
    updatedAt: now,
    estimatedMinutes: composition.estimatedMinutes,
    moduleName: pools.currentModuleName,
    flashcardIds: composition.flashcardIds,
    questionIds: composition.questionIds,
    phase: composition.flashcardIds.length > 0 ? "cards" : "questions",
    cardIndex: 0,
    cardRevealed: false,
    cardQueueIds: composition.flashcardIds,
    questionIndex: 0,
    drafts: {},
    attemptIds: {},
    completedAt: null,
    recordedSessionId: null,
  };
  await saveRetentionSession(session, token);
  if (kind === "night") {
    await saveRetentionDeviceState(
      {
        ...deviceState,
        night: { dateKey: data.todayKey, questionIds: composition.questionIds, completedAt: null },
      },
      token,
    );
  }
  return { session, data };
}

/** Record completion once as a study session (feeds presence/XP). */
export async function completeRetentionSession(
  session: RetentionSession,
): Promise<RetentionSession> {
  if (!session.completedAt || session.recordedSessionId) return session;
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) return session;
  assertProfileTokenCurrent(token);
  const durationSeconds = Math.min(2 * 3600, Math.max(60, session.estimatedMinutes * 60));
  const recordId = newId();
  const now = nowIso();
  await new StudySessionRepository(ctx.driver).upsert({
    id: recordId,
    profileId: ctx.profileId,
    subjectId: null,
    topicId: null,
    startedAt: session.createdAt,
    endedAt: session.completedAt,
    durationSeconds,
    kind: "free",
    notes: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  });
  const next = { ...session, recordedSessionId: recordId, updatedAt: now };
  await saveRetentionSession(next, token);
  if (session.kind === "night") {
    const state = await loadRetentionDeviceState(token);
    if (state.night && state.night.dateKey === session.dateKey) {
      await saveRetentionDeviceState(
        { ...state, night: { ...state.night, completedAt: session.completedAt } },
        token,
      );
    }
  }
  return next;
}

/* Notification budget sync (local only, max 1/day) -------------------------- */

/**
 * Reconcile the single retention nudge with today's reality:
 * studied today / rest day / decay gate / anchor hour. Called on
 * Home focus and after intention changes; best-effort, never blocks.
 * Copy is an invitation ("quando quiser"), never guilt.
 */
export async function syncRetentionNotification(performance: PerformanceData): Promise<void> {
  const token = captureProfileToken();
  try {
    const state = await loadRetentionDeviceState(token);
    const activeDays = new Set(performance.retentionSummary.recentActiveKeys);
    const accounted = accountNotificationOutcome(state.notification, {
      todayKey: performance.todayKey,
      activeDays,
    });
    // Slice 6 calendar alerts first: they win their day in the
    // shared budget, and a suppressed nudge must not count as
    // ignored in decay accounting.
    // Calendar A: the planner is unchanged (offsets, 1/day
    // budget); the student's alert preferences only drop alerts
    // they turned off (master switch / per-entry opt-out).
    const calendarAlerts = filterCalendarAlertsByPrefs(
      planCalendarAlerts({
        now: new Date(),
        todayKey: performance.todayKey,
        timeZone: performance.timeZone || deviceTimeZone(),
        anchor: performance.retentionSummary.usualAnchor,
      }),
      await loadCalendarAlertPrefs(),
    );
    const plannedRaw = planRetentionNotification({
      now: new Date(),
      timeZone: performance.timeZone || deviceTimeZone(),
      todayKey: performance.todayKey,
      studiedToday: performance.retentionSummary.presence.kept,
      settings: performance.retentionSummary.settings,
      usualAnchor: performance.retentionSummary.usualAnchor,
      state: accounted,
    });
    /* Primeira vitória: an explicitly previewed + activated
       reminder is kept verbatim (exact copy/date/time the student
       saw) and wins its day in the same one-per-day budget — the
       generic nudge, calendar suppression, rest-day and school
       silence do not rewrite a promise the student opted into.
       It still uses the retention-<date> identifier, so no second
       nudge can coexist that day. */
    const onboarding = await loadOnboardingState(token).catch(() => null);
    const firstWinReminder = onboarding?.firstWin?.reminder ?? null;
    const firstWinFireAt = firstWinReminder
      ? zonedTimeToUtc(
          firstWinReminder.dateKey,
          firstWinReminder.hour,
          firstWinReminder.minute,
          performance.timeZone || deviceTimeZone(),
        ).getTime()
      : null;
    const firstWinPlanned =
      firstWinReminder && firstWinFireAt !== null && firstWinFireAt > Date.now()
        ? {
            identifier: `retention-${firstWinReminder.dateKey}`,
            dateKey: firstWinReminder.dateKey,
            fireAtMs: firstWinFireAt,
          }
        : null;
    const plannedBase = firstWinPlanned ?? suppressNudgeOnCalendarDays(plannedRaw, calendarAlerts);
    // Slice 7 school-hours mode: reminders never ring at school.
    const slice7 = await loadSlice7Settings().catch(() => null);
    const school = slice7?.schoolHours;
    const timeZone = performance.timeZone || deviceTimeZone();
    const planned =
      plannedBase && school && !firstWinPlanned
        ? (silenceDuringSchoolHours([plannedBase], school, timeZone)[0] ?? null)
        : plannedBase;
    const audibleCalendarAlerts = school
      ? silenceDuringSchoolHours(calendarAlerts, school, timeZone)
      : calendarAlerts;
    const nextState: RetentionDeviceState = {
      ...state,
      notification: {
        ...accounted,
        lastNotificationKey: planned?.dateKey ?? accounted.lastNotificationKey,
      },
    };
    if (JSON.stringify(nextState) !== JSON.stringify(state)) {
      await saveRetentionDeviceState(nextState, token);
    }
    const port = notificationPort(t("planning.remindersTitle"));
    if (!port) return;
    assertProfileTokenCurrent(token);
    await syncNotifications(
      port,
      planned
        ? [
            {
              identifier: planned.identifier,
              title:
                firstWinPlanned && firstWinReminder
                  ? firstWinReminder.title
                  : t("retention.notifTitle"),
              body:
                firstWinPlanned && firstWinReminder
                  ? firstWinReminder.body
                  : performance.retentionSummary.settings.ifThenPlanId
                    ? // Theory item 2 tie-in: the SAME single budgeted
                      // nudge, anchored at the plan's routine cue,
                      // restating the student's own if–then plan and
                      // its contingency. Invitation only, no guilt,
                      // and the contingency never gets a second nudge.
                      t("retention.notifPlanBody", {
                        plan: t(
                          `retention.plan-${performance.retentionSummary.settings.ifThenPlanId}`,
                        ),
                      })
                    : t("retention.notifBody"),
              fireAtMs: planned.fireAtMs,
            },
          ]
        : [],
      "retention-",
    );
    await syncNotifications(
      port,
      audibleCalendarAlerts.map((alert) => {
        const entry = calendarEntryById(alert.entryId);
        return {
          identifier: alert.identifier,
          title: t("content.calendarNotifTitle"),
          body: entry
            ? alert.exact
              ? t("content.calendarNotifExact", {
                  title: entry.title,
                  days: alert.daysBefore,
                  count: alert.daysBefore,
                })
              : t("content.calendarNotifWindow", { title: entry.title })
            : t("content.calendarNotifWindow", { title: "" }),
          fireAtMs: alert.fireAtMs,
        };
      }),
      "calendar-",
    );
  } catch (error) {
    logBestEffortFailure("retention_notification_sync_failed", error);
  }
}

/* Weekly closing replan ------------------------------------------------------ */

/**
 * One-tap weekly replan: adopt the suggested rest days / target and
 * regenerate the reverse schedule from today (when an exam goal
 * exists), so next week starts from a plan that fits real life.
 */
export async function replanWeek(input: {
  suggestedRestWeekdays: number[];
  suggestedTargetDays: number;
  titleFor: (subjectName: string, moduleName: string) => string;
  description: string;
  weeklyReviewTitle: string;
}): Promise<{ settings: RetentionSettings; tasksCreated: number }> {
  const settings = await saveRetentionSettings({
    ...(await loadRetentionSettings()),
    restWeekdays: input.suggestedRestWeekdays,
    weeklyTargetDays: input.suggestedTargetDays,
  });
  let tasksCreated = 0;
  try {
    const result = await generateReverseSchedule({
      titleFor: input.titleFor,
      description: input.description,
      weeklyReviewTitle: input.weeklyReviewTitle,
    });
    tasksCreated = result?.tasksCreated ?? 0;
  } catch (error) {
    logBestEffortFailure("retention_replan_reverse_failed", error);
  }
  const state = await loadRetentionDeviceState();
  const todayKey = localDateKey(new Date(), deviceTimeZone());
  await saveRetentionDeviceState({
    ...state,
    closingAckWeekKey: mondayOf(todayKey),
  }).catch((error) => logBestEffortFailure("retention_closing_ack_failed", error));
  return { settings, tasksCreated };
}

export async function acknowledgeReturn(lastActiveKey: string): Promise<void> {
  const state = await loadRetentionDeviceState();
  await saveRetentionDeviceState({ ...state, returnAckKey: lastActiveKey });
}

/**
 * Return mode: recalculate the reverse plan from today exactly once
 * per absence gap (regenerating pending agenda tasks), so the plan
 * the student returns to fits from now — never a wall of overdue
 * generated tasks. No-op without an exam goal.
 */
export async function recalculateReturnPlan(input: {
  lastActiveKey: string;
  titleFor: (subjectName: string, moduleName: string) => string;
  description: string;
  weeklyReviewTitle: string;
}): Promise<boolean> {
  const state = await loadRetentionDeviceState();
  if (state.returnReplannedKey === input.lastActiveKey) return false;
  try {
    await generateReverseSchedule({
      titleFor: input.titleFor,
      description: input.description,
      weeklyReviewTitle: input.weeklyReviewTitle,
    });
  } catch (error) {
    logBestEffortFailure("retention_return_replan_failed", error);
    return false;
  }
  await saveRetentionDeviceState({ ...state, returnReplannedKey: input.lastActiveKey }).catch(
    (error) => logBestEffortFailure("retention_return_replan_ack_failed", error),
  );
  return true;
}
