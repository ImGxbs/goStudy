/**
 * Zero-marking auto-track service: choosing a goal auto-adds ALL
 * subjects/modules of the track (dedup/merge), creates the starter
 * plan, persists the chosen track + assembly queue device-locally
 * per profile (schema_meta, never exported), and assembles content
 * progressively in capped batches via the existing module-prep APIs.
 * Mounting Estudar/Home resumes assembly automatically in the
 * background — no marking, no confirming, ready lessons are
 * watchable immediately while the rest keeps preparing.
 */
import type { Locale } from "@study-platform/core";
import { MetaRepository, META_KEYS } from "@study-platform/db";

import { armAndSeedFirstWin, firstWinEligibility } from "../first-win/first-win-service";
import { maybeAutoTopUpOfflinePack } from "../practice/offline-pack-service";
import { loadStudyData } from "../services/content-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  isProfileTokenCurrent,
  registerProfileDrain,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";
import {
  assemblyDecision,
  assemblyProgress,
  continueWatching,
  goalChangeQueue,
  mergeQueue,
  parseAutoTrackState,
  prioritizeQueue,
  type AssemblyProgress,
  type AutoTrackState,
  type ContinueWatching,
} from "./auto-track-logic";
import { trackById, trackSelection } from "./catalog-logic";
import { addCatalogSelection, createStarterPlan } from "./catalog-service";
import { isModuleIncomplete, type ModuleTarget } from "./module-prep-logic";
import {
  completeModules,
  loadModulePrepStatuses,
  runModulePreparation,
  seedPrebuiltLessons,
  targetsForSelection,
  type ModulePrepOutcome,
  type ModulePrepProgress,
} from "./module-prep-service";

export type { AssemblyProgress, AutoTrackState, ContinueWatching };

/* Persistence ---------------------------------------------------------- */

async function stateContext(
  token: ProfileToken = captureProfileToken(),
): Promise<{ meta: MetaRepository; key: string } | null> {
  try {
    const ctx = await resolveProfileContext(getAppDatabase, token);
    if (!ctx) return null;
    return {
      meta: new MetaRepository(ctx.driver),
      key: `${META_KEYS.autoTrackPrefix}${ctx.profileId}`,
    };
  } catch (error) {
    logBestEffortFailure("auto_track_context_failed", error);
    return null;
  }
}

export async function loadAutoTrackState(token?: ProfileToken): Promise<AutoTrackState | null> {
  const ctx = await stateContext(token);
  if (!ctx) return null;
  const state = parseAutoTrackState(
    await ctx.meta.get(ctx.key).catch((error) => {
      logBestEffortFailure("auto_track_state_read_failed", error);
      return null;
    }),
  );
  // A track id that no longer exists in the catalog is no goal.
  if (state && !trackById(state.trackId)) return null;
  return state;
}

async function saveAutoTrackState(
  state: AutoTrackState,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await stateContext(token);
  if (!ctx) return;
  await ctx.meta
    .set(ctx.key, JSON.stringify(state))
    .catch((error) => logBestEffortFailure("auto_track_state_write_failed", error));
}

/* Queue derivation ------------------------------------------------------- */

/**
 * V3 queue incompleteness: lessons (prebuilt line counts as the
 * offer, even when shorter than a full line) + questions.
 * Flashcards are lazy and never keep a module in the queue.
 */
function isIncomplete(target: ModuleTarget): boolean {
  return isModuleIncomplete(target);
}

interface QueueSnapshot {
  state: AutoTrackState;
  targets: ModuleTarget[];
  /** Incomplete targets in assembly priority order. */
  queue: ModuleTarget[];
  progress: AssemblyProgress;
}

async function queueSnapshot(
  state: AutoTrackState,
  locale: Locale,
  focusSubjectId?: string | null,
  token?: ProfileToken,
): Promise<QueueSnapshot | null> {
  const track = trackById(state.trackId);
  if (!track) return null;
  const targets = await targetsForSelection(trackSelection(track), locale);
  const incomplete = targets.filter(isIncomplete);
  const prioritized = prioritizeQueue(
    incomplete,
    (target) => target.profileSubjectId,
    focusSubjectId ?? null,
  );
  // A focused subject tap jumps the queue; otherwise resume keeps
  // the persisted order across app opens.
  const queueTopicIds = focusSubjectId
    ? prioritized.map((target) => target.profileTopicId)
    : mergeQueue(
        state.queueTopicIds,
        prioritized.map((target) => target.profileTopicId),
      );
  const byTopicId = new Map(prioritized.map((target) => [target.profileTopicId, target]));
  const queue = queueTopicIds
    .map((topicId) => byTopicId.get(topicId))
    .filter((target): target is ModuleTarget => target !== undefined);
  const statuses = await loadModulePrepStatuses(token);
  const progress = assemblyProgress({
    totalModules: targets.length,
    watchableModules: targets.filter((target) => target.existing.lessons > 0).length,
    readyModules: targets.filter(
      (target) => statuses[target.profileTopicId]?.status === "ready" && !isIncomplete(target),
    ).length,
    remainingModules: incomplete.length,
  });
  return { state, targets, queue, progress };
}

export interface AutoTrackStatus {
  state: AutoTrackState;
  progress: AssemblyProgress;
  assembling: boolean;
}

/** Current goal + honest assembly progress, without starting work. */
export async function loadAutoTrackStatus(locale: Locale): Promise<AutoTrackStatus | null> {
  const token = captureProfileToken();
  const state = await loadAutoTrackState(token);
  if (!state) return null;
  const snapshot = await queueSnapshot(state, locale, null, token);
  if (!snapshot) return null;
  return { state, progress: snapshot.progress, assembling: assemblyInFlight !== null };
}

/* Progressive assembly --------------------------------------------------- */

export interface AssemblyResult {
  /** Modules assembled in this batch (0 when nothing ran). */
  assembledModules: number;
  outcomes: ModulePrepOutcome[];
  progress: AssemblyProgress | null;
  /** True when another batch is still queued for a later mount. */
  hasMore: boolean;
}

let assemblyInFlight: Promise<AssemblyResult> | null = null;
let pendingFocusSubjectId: string | null = null;
let pendingRerun = false;
let pendingLocale: Locale = "pt-BR";
let pendingOnProgress: ((progress: ModulePrepProgress) => void) | undefined;
let pendingToken: ProfileToken | null = null;

// M1+M4: a profile switch cancels queued assembly work for the
// old profile and aborts the in-flight batch's fetches (the
// module-prep operation signal is profile-scoped); the loop stops
// between batches. The new profile's assembly resumes on its
// next Home/Estudar mount.
registerProfileDrain(() => {
  pendingFocusSubjectId = null;
  pendingRerun = false;
  pendingToken = null;
});

async function runOneBatch(
  locale: Locale,
  focusSubjectId: string | null,
  onProgress?: (progress: ModulePrepProgress) => void,
  token: ProfileToken = captureProfileToken(),
): Promise<AssemblyResult> {
  const state = await loadAutoTrackState(token);
  if (!state) return { assembledModules: 0, outcomes: [], progress: null, hasMore: false };
  /* Instant offer: seed every empty module's shipped prebuilt line
     in one bulk transaction before any network work, so tapping a
     subject (or choosing a goal) shows lessons immediately for the
     whole track, not just this batch. No-op once seeded. */
  const track = trackById(state.trackId);
  if (track) {
    const allTargets = await targetsForSelection(trackSelection(track), locale);
    assertProfileTokenCurrent(token);
    await seedPrebuiltLessons(allTargets).catch((error) => {
      logBestEffortFailure("auto_track_prebuilt_seed_failed", error);
      return 0;
    });
  }
  const snapshot = await queueSnapshot(state, locale, focusSubjectId, token);
  if (!snapshot) return { assembledModules: 0, outcomes: [], progress: null, hasMore: false };
  const decision = assemblyDecision({
    trackId: state.trackId,
    queueTopicIds: snapshot.queue.map((target) => target.profileTopicId),
    alreadyRunning: false,
  });
  if (decision.action === "none") {
    // Goal may have changed while deriving the queue: never
    // overwrite the newer goal with this stale snapshot.
    if ((await loadAutoTrackState(token))?.trackId !== state.trackId) {
      return { assembledModules: 0, outcomes: [], progress: snapshot.progress, hasMore: true };
    }
    await saveAutoTrackState(
      {
        ...state,
        queueTopicIds: [],
        totalModules: snapshot.targets.length,
        updatedAt: new Date().toISOString(),
      },
      token,
    );
    return { assembledModules: 0, outcomes: [], progress: snapshot.progress, hasMore: false };
  }
  const batchIds = new Set(decision.batchTopicIds);
  const batch = snapshot.queue.filter((target) => batchIds.has(target.profileTopicId));
  // Persist the queue BEFORE the batch: an app kill mid-assembly
  // resumes exactly here on the next Estudar/Home mount.
  assertProfileTokenCurrent(token);
  await saveAutoTrackState(
    {
      ...state,
      queueTopicIds: snapshot.queue.map((target) => target.profileTopicId),
      totalModules: snapshot.targets.length,
      updatedAt: new Date().toISOString(),
    },
    token,
  );
  assertProfileTokenCurrent(token);
  const outcomes = await runModulePreparation(batch, locale, onProgress, {
    trackId: state.trackId,
    focusSubjectId,
  });
  // Re-derive what remains (partial modules stay queued for the
  // next mount; finished ones drop out) and persist it.
  const after = await queueSnapshot(state, locale, null, token);
  if (after && (await loadAutoTrackState(token))?.trackId === state.trackId) {
    await saveAutoTrackState(
      {
        ...state,
        queueTopicIds: after.queue.map((target) => target.profileTopicId),
        totalModules: after.targets.length,
        updatedAt: new Date().toISOString(),
      },
      token,
    );
    return {
      assembledModules: batch.length,
      outcomes,
      progress: after.progress,
      hasMore: after.queue.length > 0,
    };
  }
  return {
    assembledModules: batch.length,
    outcomes,
    progress: snapshot.progress,
    hasMore: decision.remainingTopicIds.length > 0,
  };
}

/**
 * Continue assembling the chosen track in the background
 * (continuous capped batches until the queue empties or a batch
 * makes no progress). Safe to call on every Estudar/Home mount: no goal
 * or nothing incomplete means no work; an in-flight batch is shared,
 * and a subject focus requested mid-batch runs right after it.
 * Never blocks the UI — callers fire and refresh when it settles.
 */
export function resumeAutoTrackAssembly(
  locale: Locale,
  options?: {
    focusSubjectId?: string | null | undefined;
    onProgress?: ((progress: ModulePrepProgress) => void) | undefined;
  },
): Promise<AssemblyResult> {
  const token = captureProfileToken();
  const focusSubjectId = options?.focusSubjectId ?? null;
  if (assemblyInFlight) {
    // A goal change / new mount during a run re-runs after it lands
    // (queue is re-derived, so the new goal is what gets filled).
    pendingRerun = true;
    pendingLocale = locale;
    pendingToken = token;
    if (options?.onProgress) pendingOnProgress = options.onProgress;
    if (focusSubjectId) pendingFocusSubjectId = focusSubjectId;
    return assemblyInFlight;
  }
  assemblyInFlight = (async () => {
    try {
      let result = await runOneBatch(locale, focusSubjectId, options?.onProgress, token);
      /* Continuous background fill: keep running batches (questions
         by recipe, lazy flashcards for near-use modules) while the
         queue shrinks; stop when a batch makes no progress so
         permanently partial modules never spin. Lessons are already
         instant via prebuilt seeding. */
      for (let batch = 0; batch < 12 && result.hasMore; batch += 1) {
        if (!isProfileTokenCurrent(token)) break;
        const remainingBefore = result.progress?.remainingModules ?? null;
        const next = await runOneBatch(locale, null, options?.onProgress, token);
        const added = next.outcomes.reduce(
          (sum, outcome) =>
            sum + outcome.lessonsAdded + outcome.questionsAdded + outcome.flashcardsAdded,
          0,
        );
        result = {
          assembledModules: result.assembledModules + next.assembledModules,
          outcomes: [...result.outcomes, ...next.outcomes],
          progress: next.progress,
          hasMore: next.hasMore,
        };
        const remainingAfter = next.progress?.remainingModules ?? null;
        if (
          next.assembledModules === 0 ||
          (added === 0 &&
            remainingBefore !== null &&
            remainingAfter !== null &&
            remainingAfter >= remainingBefore)
        ) {
          break;
        }
      }
      while (pendingFocusSubjectId || pendingRerun) {
        const focus = pendingFocusSubjectId;
        const rerunToken = pendingToken ?? token;
        pendingFocusSubjectId = null;
        pendingRerun = false;
        pendingToken = null;
        if (!isProfileTokenCurrent(rerunToken)) break;
        result = await runOneBatch(pendingLocale, focus, pendingOnProgress, rerunToken);
      }
      return result;
    } catch (error) {
      // A profile switch mid-assembly is a clean stop, not a failure:
      // whatever landed belongs to the old profile, nothing leaked.
      if (!isProfileTokenCurrent(token)) {
        return { assembledModules: 0, outcomes: [], progress: null, hasMore: true };
      }
      throw error;
    } finally {
      assemblyInFlight = null;
      pendingFocusSubjectId = null;
      pendingRerun = false;
      pendingToken = null;
    }
  })();
  return assemblyInFlight;
}

export function isAssembling(): boolean {
  return assemblyInFlight !== null;
}

/**
 * First tap on a subject prioritizes assembling that subject's
 * first modules. With a chosen goal this reorders the queue;
 * without one (manually added subject) it completes that subject's
 * modules directly via the existing filtered completeModules.
 */
export async function prioritizeSubjectAssembly(
  subjectId: string,
  locale: Locale,
  onProgress?: (progress: ModulePrepProgress) => void,
): Promise<AssemblyResult> {
  const token = captureProfileToken();
  const state = await loadAutoTrackState(token);
  if (state) {
    return resumeAutoTrackAssembly(locale, { focusSubjectId: subjectId, onProgress });
  }
  if (assemblyInFlight) return assemblyInFlight;
  assemblyInFlight = (async () => {
    try {
      assertProfileTokenCurrent(token);
      const outcomes = await completeModules(locale, onProgress, { subjectId });
      return {
        assembledModules: outcomes.length,
        outcomes,
        progress: null,
        hasMore: false,
      };
    } finally {
      assemblyInFlight = null;
    }
  })();
  return assemblyInFlight;
}

/* Choosing a goal -------------------------------------------------------- */

export interface ChooseGoalResult {
  trackId: string;
  subjectsCreated: number;
  topicsCreated: number;
  starterTasksCreated: number;
  assembly: AssemblyResult;
  /**
   * "Primeira vitória" armed by THIS choice (fresh profile only).
   * Callers route straight into the ~5-minute session when true;
   * existing/imported profiles always get false here.
   */
  firstWinArmed: boolean;
}

/**
 * The one decision: pick a goal and everything else is automatic —
 * all subjects/modules added (missing ones only, existing data and
 * progress kept), starter plan created, track persisted, first
 * assembly batch started. Also serves existing users
 * ("Completar minha trilha") and goal changes.
 */
export async function chooseGoal(
  trackId: string,
  locale: Locale,
  titleFor: (subjectName: string, moduleName: string) => string,
  onProgress?: (progress: ModulePrepProgress) => void,
): Promise<ChooseGoalResult> {
  const token = captureProfileToken();
  const track = trackById(trackId);
  if (!track) throw new Error("Unknown track");
  const previous = await loadAutoTrackState(token);
  /* Primeira vitória eligibility is captured BEFORE any subject is
     added: only a fresh profile choosing a goal right now (after
     the 2026-12-23 update) may be armed. Existing, preparing, or
     imported profiles are never armed retroactively. */
  const firstWinEligible = await firstWinEligibility(previous !== null);
  const selection = trackSelection(track);
  assertProfileTokenCurrent(token);
  const added = await addCatalogSelection(selection, locale);
  const plan = await createStarterPlan(selection, locale, titleFor).catch((error) => {
    logBestEffortFailure("starter_plan_failed", error);
    return { tasksCreated: 0, goalCreated: false };
  });
  const now = new Date().toISOString();
  const targets = await targetsForSelection(selection, locale);
  const prioritized = prioritizeQueue(
    targets.filter(isIncomplete),
    (target) => target.profileSubjectId,
  ).map((target) => target.profileTopicId);
  const state: AutoTrackState = {
    version: 1,
    trackId,
    chosenAt: previous?.trackId === trackId ? previous.chosenAt : now,
    queueTopicIds: previous
      ? goalChangeQueue({
          previousQueueTopicIds: previous.queueTopicIds,
          prioritizedIncompleteTopicIds: prioritized,
        })
      : prioritized,
    totalModules: targets.length,
    updatedAt: now,
  };
  await saveAutoTrackState(state, token);
  /* Instant: every module of the chosen track gets its shipped
     learning line now (bulk, offline, zero live search); question
     fill + lazy flashcards continue in background batches. */
  assertProfileTokenCurrent(token);
  await seedPrebuiltLessons(targets).catch((error) => {
    logBestEffortFailure("choose_goal_prebuilt_seed_failed", error);
    return 0;
  });
  /* Question fill + lazy flashcards continue in continuous
     background batches; choosing a goal returns as soon as the
     lessons are watchable instead of blocking on the network. A
     batch still running for the previous goal re-runs for the new
     one (pendingRerun), and the persisted queue resumes on mount
     after an app kill either way. */
  /* Primeira vitória: seed the offline starter pack + decide
     tomorrow's exact lesson now, so the session that follows the
     choice needs no network and no waiting. Best-effort: a seeding
     failure never fails the goal choice (the session retries). */
  let firstWinArmed = false;
  if (firstWinEligible) {
    assertProfileTokenCurrent(token);
    firstWinArmed = await armAndSeedFirstWin(trackId, locale).catch((error) => {
      logBestEffortFailure("first_win_arm_failed", error);
      return false;
    });
  }
  void resumeAutoTrackAssembly(locale, { onProgress }).catch((error) =>
    logBestEffortFailure("auto_track_assembly_failed", error),
  );
  /* Offline question pack: start stocking official questions for
     this goal right away. Wi-Fi-gated inside (cellular = honest
     pending state, size shown in Praticar/Settings), foreground
     chunks, resumable; the starter pack above already covers the
     first session offline either way. */
  void maybeAutoTopUpOfflinePack().catch((error) =>
    logBestEffortFailure("offline_pack_goal_kick_failed", error),
  );
  return {
    trackId,
    subjectsCreated: added.subjectsCreated,
    topicsCreated: added.topicsCreated,
    starterTasksCreated: plan.tasksCreated,
    assembly: { assembledModules: 0, outcomes: [], progress: null, hasMore: true },
    firstWinArmed,
  };
}

/* Continue watching ------------------------------------------------------ */

export async function loadContinueWatching(): Promise<ContinueWatching | null> {
  const [data, state] = await Promise.all([loadStudyData(), loadAutoTrackState()]);
  if (!data) return null;
  const track = state ? trackById(state.trackId) : null;
  return continueWatching(data.subjects, data.topics, data.lessons, track);
}
