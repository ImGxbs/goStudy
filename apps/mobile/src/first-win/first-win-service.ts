/**
 * "Primeira vitória" application service (2026-12-23).
 *
 * Arming happens inside `chooseGoal` (auto-track-service) at the
 * moment of a fresh goal choice — and nowhere else. Eligibility is
 * captured BEFORE the track's subjects are added, so an existing
 * or imported profile can never be armed retroactively. Seeding is
 * idempotent and fully offline: 6 original warm-up questions
 * (3 day-0 + 3 reserve variants) and 3 flashcards from the shipped
 * starter pack, labeled `gostudy-starter` / `first-win-v1`, never
 * banca material. State rides the portable onboarding preference
 * as the versioned `firstWin` field; no schema migration.
 */
import {
  addDaysToDateKey,
  localDateKey,
  normalizeSearchText,
  nowIso,
  PREFERENCE_KEYS,
  zonedTimeToUtc,
  type Locale,
  type Question,
} from "@study-platform/core";
import { PreferencesRepository } from "@study-platform/db";

import { continueWatching } from "../catalog/auto-track-logic";
import { findExistingSubject, subjectById, trackById } from "../catalog/catalog-logic";
import { loadOnboardingState, saveOnboardingState } from "../refinement/refinement2c-service";
import {
  ifThenPlanById,
  INTENTION_PRESETS,
  parseRetentionSettings,
  withIfThenPlan,
} from "../retention/slice5-logic";
import { loadStudyData } from "../services/content-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { createFlashcard, createQuestion, loadPracticeData } from "../services/learning-service";
import {
  notificationPort,
  requestReminderPermission,
  type ReminderPermission,
} from "../services/notifications-service";
import { deviceTimeZone } from "../services/planning-logic";
import {
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  appendFunnel,
  canArmFirstWin,
  isStarterContent,
  packForTrack,
  STARTER_AI_MODEL,
  STARTER_AI_PROVIDER,
  type FirstWinIntentionId,
  type FirstWinReminder,
  type FirstWinState,
} from "./first-win-logic";

export type { FirstWinState };

export function todayKey(): string {
  return localDateKey(new Date(), deviceTimeZone());
}

/* State access ---------------------------------------------------------- */

export async function loadFirstWinState(): Promise<FirstWinState | null> {
  const onboarding = await loadOnboardingState().catch(() => null);
  return onboarding?.firstWin ?? null;
}

/**
 * Apply a patch to the armed first-win state (no-op when absent —
 * existing profiles have nothing to update). Funnel events are
 * appended once each; the log never leaves the device except via
 * the explicit export tap in Settings.
 */
export async function updateFirstWin(
  patch: Partial<FirstWinState>,
  funnelEvent?: string,
): Promise<FirstWinState | null> {
  const token = captureProfileToken();
  const onboarding = await loadOnboardingState(token).catch(() => null);
  if (!onboarding?.firstWin) return null;
  const next: FirstWinState = {
    ...onboarding.firstWin,
    ...patch,
    funnel: funnelEvent
      ? appendFunnel(onboarding.firstWin.funnel, funnelEvent, nowIso())
      : (patch.funnel ?? onboarding.firstWin.funnel),
  };
  await saveOnboardingState(
    {
      ...onboarding,
      // Winning or exploring closes the guided first opening too,
      // so its card never competes with the session/week surfaces.
      step:
        next.status === "won" ? "done" : next.status === "skipped" ? "skipped" : onboarding.step,
      firstWin: next,
      updatedAt: nowIso(),
    },
    token,
  );
  return next;
}

/** D1/D7 return markers for the local funnel (once each). */
export async function recordFirstWinReturn(): Promise<void> {
  const state = await loadFirstWinState().catch(() => null);
  if (!state || state.status !== "won") return;
  const offset = Math.round(
    (Date.parse(`${todayKey()}T12:00:00Z`) - Date.parse(`${state.chosenDateKey}T12:00:00Z`)) /
      86_400_000,
  );
  if (offset === 1) await updateFirstWin({}, "d1-return").catch(() => undefined);
  if (offset === 7) await updateFirstWin({}, "d7-return").catch(() => undefined);
}

/* Arming + seeding ------------------------------------------------------ */

/**
 * Capture arm eligibility BEFORE a goal choice adds subjects.
 * `hasGoal` is whether a track was already chosen. This is the
 * only gate; `armAndSeedFirstWin` trusts it and never re-derives
 * freshness after the fact.
 */
export async function firstWinEligibility(hasGoal: boolean): Promise<boolean> {
  try {
    const [onboarding, study] = await Promise.all([loadOnboardingState(), loadStudyData()]);
    return canArmFirstWin({
      onboardingStep: onboarding?.step ?? null,
      hasSubjects: (study?.subjects.length ?? 0) > 0,
      hasGoal,
    });
  } catch (error) {
    logBestEffortFailure("first_win_eligibility_failed", error);
    return false;
  }
}

async function seedStarterContent(
  state: FirstWinState,
  locale: Locale,
): Promise<{ questionIds: string[]; flashcardIds: string[] }> {
  const pack = packForTrack(state.trackId);
  const study = await loadStudyData();
  const practice = await loadPracticeData();
  if (!pack || !study || !practice) return { questionIds: [], flashcardIds: [] };
  const catalogSubject = subjectById(pack.catalogSubjectId);
  const subject = catalogSubject ? findExistingSubject(catalogSubject, study.subjects) : null;
  if (!subject) return { questionIds: [], flashcardIds: [] };
  const topic =
    study.topics.find(
      (entry) =>
        entry.subjectId === subject.id &&
        entry.parentTopicId === null &&
        (normalizeSearchText(entry.name) === normalizeSearchText(pack.moduleName["pt-BR"]) ||
          normalizeSearchText(entry.name) === normalizeSearchText(pack.moduleName["en-US"])),
    ) ?? null;

  // Idempotent by normalized prompt/front among starter content:
  // re-arming, retrying after a failure, or reopening the session
  // never duplicates the pack.
  const existingQuestions = new Map(
    practice.questions
      .filter((question) => isStarterContent(question))
      .map((question) => [normalizeSearchText(question.prompt), question.id]),
  );
  const questionIds: string[] = [];
  for (const starter of pack.questions) {
    const prompt = starter.prompt[locale];
    const existingId = existingQuestions.get(normalizeSearchText(prompt));
    if (existingId) {
      questionIds.push(existingId);
      continue;
    }
    const created = await createQuestion({
      subjectId: subject.id,
      topicId: topic?.id ?? null,
      type: "multiple_choice",
      prompt,
      explanation: starter.explanation[locale],
      difficulty: "easy",
      payload: { options: starter.options[locale], correctIndex: starter.correctIndex },
      source: "manual",
      aiProvider: STARTER_AI_PROVIDER,
      aiModel: STARTER_AI_MODEL,
      banca: null,
    });
    questionIds.push(created.id);
  }

  const existingCards = new Map(
    practice.flashcards
      .filter((card) => isStarterContent(card))
      .map((card) => [normalizeSearchText(card.front), card.id]),
  );
  const flashcardIds: string[] = [];
  for (const starter of pack.flashcards) {
    const front = starter.front[locale];
    const existingId = existingCards.get(normalizeSearchText(front));
    if (existingId) {
      flashcardIds.push(existingId);
      continue;
    }
    const created = await createFlashcard({
      subjectId: subject.id,
      topicId: topic?.id ?? null,
      front,
      back: starter.back[locale],
      source: "manual",
      aiProvider: STARTER_AI_PROVIDER,
      aiModel: STARTER_AI_MODEL,
    });
    flashcardIds.push(created.id);
  }
  return { questionIds, flashcardIds };
}

async function tomorrowLessonFor(trackId: string): Promise<FirstWinState["tomorrowLesson"]> {
  const study = await loadStudyData();
  if (!study) return null;
  const entry = continueWatching(study.subjects, study.topics, study.lessons, trackById(trackId));
  if (!entry) return null;
  return {
    lessonId: entry.lesson.id,
    title: entry.lesson.title,
    subjectName: entry.subject.name,
    moduleName: entry.topic?.name ?? null,
  };
}

/**
 * Arm first win for a fresh goal choice that just landed (subjects
 * and prebuilt lessons already seeded by chooseGoal): seed the
 * starter pack offline, decide tomorrow's exact lesson from the
 * continue-watching line, and persist the armed state. Returns
 * false when the track has no pack or seeding could not resolve
 * the first module — the goal choice itself never fails for this.
 */
export async function armAndSeedFirstWin(trackId: string, locale: Locale): Promise<boolean> {
  const pack = packForTrack(trackId);
  if (!pack) return false;
  const token = captureProfileToken();
  const onboarding = await loadOnboardingState(token).catch(() => null);
  // A state armed by an earlier fresh choice is never replaced.
  if (onboarding?.firstWin) return onboarding.firstWin.status !== "skipped";
  const now = nowIso();
  const state: FirstWinState = {
    version: 1,
    status: "armed",
    trackId,
    packId: pack.id,
    chosenAt: now,
    chosenDateKey: todayKey(),
    step: "concept",
    answered: [],
    reserveAnswered: [],
    questionIds: [],
    flashcardIds: [],
    tomorrowLesson: null,
    intentionId: null,
    reminder: null,
    wonAt: null,
    funnel: [{ event: "armed", at: now }],
  };
  const seeded = await seedStarterContent(state, locale);
  state.questionIds = seeded.questionIds;
  state.flashcardIds = seeded.flashcardIds;
  state.tomorrowLesson = await tomorrowLessonFor(trackId).catch(() => null);
  await saveOnboardingState(
    {
      step: onboarding?.step ?? "preparing",
      trackId,
      decisions: onboarding?.decisions ?? 1,
      updatedAt: now,
      firstWin: state,
    },
    token,
  );
  return true;
}

/**
 * Session-open repair: if seeding failed at choice time (or the
 * seeded rows were deleted), seed again idempotently. Only ever
 * touches an already-armed state — never arms a new one.
 */
export async function ensureFirstWinSeeded(locale: Locale): Promise<FirstWinState | null> {
  const state = await loadFirstWinState();
  if (!state || state.status === "won" || state.status === "skipped") return state;
  if (state.questionIds.length >= 3 && state.tomorrowLesson) return state;
  try {
    const seeded = await seedStarterContent(state, locale);
    return await updateFirstWin({
      questionIds: seeded.questionIds.length > 0 ? seeded.questionIds : state.questionIds,
      flashcardIds: seeded.flashcardIds.length > 0 ? seeded.flashcardIds : state.flashcardIds,
      tomorrowLesson: state.tomorrowLesson ?? (await tomorrowLessonFor(state.trackId)),
    });
  } catch (error) {
    logBestEffortFailure("first_win_seed_retry_failed", error);
    return state;
  }
}

/** Seeded questions in pack order (day-0 first, reserve after). */
export async function loadFirstWinQuestions(state: FirstWinState): Promise<Question[]> {
  const practice = await loadPracticeData().catch(() => null);
  if (!practice) return [];
  const byId = new Map(practice.questions.map((question) => [question.id, question]));
  return state.questionIds
    .map((id) => byId.get(id))
    .filter((question): question is Question => question !== undefined);
}

/** Whether any seeded flashcard has been reviewed (D1 arc reading). */
export async function starterFlashcardsReviewed(state: FirstWinState): Promise<boolean> {
  const practice = await loadPracticeData().catch(() => null);
  if (!practice) return false;
  const ids = new Set(state.flashcardIds);
  return practice.flashcards.some(
    (card) => ids.has(card.id) && (card.lastReviewedAt !== null || card.repetitions > 0),
  );
}

/* Intention + reminder primer ------------------------------------------- */

/** Tomorrow + cue anchor for the chosen if–then plan (or legacy preset). */
export function reminderPlanFor(
  intentionId: FirstWinIntentionId,
  fromDateKey: string,
): { dateKey: string; hour: number; minute: number } {
  const preset = INTENTION_PRESETS.find((entry) => entry.id === intentionId);
  return {
    dateKey: addDaysToDateKey(fromDateKey, 1),
    hour: preset?.hour ?? 19,
    minute: preset?.minute ?? 30,
  };
}

async function saveIntentionPreset(intentionId: FirstWinIntentionId): Promise<void> {
  const token: ProfileToken = captureProfileToken();
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return;
  const repo = new PreferencesRepository(ctx.driver);
  const preferences = await repo.listForProfile(ctx.profileId);
  const current = parseRetentionSettings(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.retentionSettings)?.value,
  );
  // Theory item 2: a plan choice persists as the profile's
  // if–then plan (cue + 5 questions + contingency), not just a
  // reminder moment; the legacy "wake" preset stays intention-only.
  const plan = ifThenPlanById(intentionId);
  await repo.set({
    profileId: ctx.profileId,
    key: PREFERENCE_KEYS.retentionSettings,
    value: plan ? withIfThenPlan(current, plan.id) : { ...current, intentionId },
    updatedAt: nowIso(),
    originDeviceId: getThisDeviceId() ?? "unknown-device",
  });
}

/**
 * One-tap if–then plan: persist the plan (and its cue anchor)
 * and the choice. This does NOT request notification permission —
 * the UI first previews the exact reminder, and permission is
 * requested only from the primer's activate tap.
 */
export async function chooseFirstWinIntention(
  intentionId: FirstWinIntentionId,
): Promise<FirstWinState | null> {
  await saveIntentionPreset(intentionId).catch((error) =>
    logBestEffortFailure("first_win_intention_save_failed", error),
  );
  return updateFirstWin({ intentionId }, "intention-chosen");
}

/**
 * Activate the previewed reminder: request permission (only ever
 * called from the primer tap, after the exact copy was shown),
 * schedule it under the single retention identifier so the daily
 * budget still holds, and store the exact copy so the retention
 * sync keeps it verbatim instead of replacing it with the generic
 * nudge.
 */
export async function activateFirstWinReminder(
  reminder: FirstWinReminder,
  channelName: string,
): Promise<ReminderPermission> {
  const permission = await requestReminderPermission(channelName).catch(
    () => "unavailable" as const,
  );
  if (permission !== "granted") return permission;
  const port = notificationPort(channelName);
  if (port) {
    const fireAt = zonedTimeToUtc(
      reminder.dateKey,
      reminder.hour,
      reminder.minute,
      deviceTimeZone(),
    );
    if (fireAt.getTime() > Date.now()) {
      await port
        .schedule({
          identifier: `retention-${reminder.dateKey}`,
          title: reminder.title,
          body: reminder.body,
          fireAtMs: fireAt.getTime(),
        })
        .catch((error) => logBestEffortFailure("first_win_reminder_schedule_failed", error));
    }
  }
  await updateFirstWin({ reminder }, "reminder-activated").catch(() => undefined);
  return permission;
}

/* Funnel export (explicit tap only) ------------------------------------- */

/** Local funnel as shareable JSON. No personal data, no content. */
export async function exportFirstWinFunnelText(): Promise<string | null> {
  const state = await loadFirstWinState();
  if (!state) return null;
  return JSON.stringify(
    {
      kind: "gostudy-first-win-funnel",
      version: 1,
      trackId: state.trackId,
      packId: state.packId,
      status: state.status,
      chosenDateKey: state.chosenDateKey,
      answeredCorrect: state.answered.filter(Boolean).length,
      answeredTotal: state.answered.length,
      intentionId: state.intentionId,
      reminderActivated: state.reminder !== null,
      events: state.funnel,
    },
    null,
    2,
  );
}
