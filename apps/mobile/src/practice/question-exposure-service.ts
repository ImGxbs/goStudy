/**
 * Persistent question exposure registry — service (repetition fix
 * part C, Gabriel 2026-12-25). Pure logic lives in
 * question-exposure-logic.ts; this module only persists it.
 *
 * Persistence (no schema migration, no format-version change):
 * - portable per-profile preference `questionExposureState` —
 *   included in .studyprofile export, so the registry follows the
 *   student across devices; older files lack it (starts empty) and
 *   older apps ignore the unknown key on import;
 * - device-local schema_meta mirror, keyed per profile — load
 *   merges both copies (max count/last-seen per key), so importing
 *   an older backup, whose preference wins last-writer-wins only
 *   when newer, can never roll the registry back on this device.
 *
 * Writes are serialized (a session-presented record and an answer
 * record must not lose each other's update), captured under the
 * profile token at call time (M1: a write landing after a profile
 * switch aborts instead of contaminating the new profile), and
 * registered as a profile-switch drain. Everything is best-effort:
 * exposure bookkeeping must never break studying.
 */
import { nowIso, PREFERENCE_KEYS } from "@study-platform/core";
import { MetaRepository, META_KEYS, PreferencesRepository } from "@study-platform/db";

import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  captureProfileToken,
  registerProfileDrain,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import { createWriteChain } from "../store/section-state-logic";
import {
  emptyExposureState,
  exposureStateFromDeviceRegistry,
  mergeExposureStates,
  parseQuestionExposureState,
  recordQuestionExposures,
  type DeviceExposureRegistry,
  type ExposableQuestion,
  type QuestionExposureState,
} from "./question-exposure-logic";

/**
 * Part A's device-local registry key (practice-service). Read here
 * so exposures it recorded are promoted into the portable
 * preference on the next record; never written from this module.
 */
const DEVICE_REGISTRY_META_PREFIX = "practice_exposure_";

export type { ExposableQuestion, QuestionExposureState } from "./question-exposure-logic";

interface ExposureContext {
  profileId: string;
  preferences: PreferencesRepository;
  meta: MetaRepository;
}

async function exposureContext(token: ProfileToken): Promise<ExposureContext | null> {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return {
    profileId: ctx.profileId,
    preferences: new PreferencesRepository(ctx.driver),
    meta: new MetaRepository(ctx.driver),
  };
}

async function loadFrom(ctx: ExposureContext, nowMs: number): Promise<QuestionExposureState> {
  const [preference, mirror, deviceRegistry] = await Promise.all([
    ctx.preferences.get(ctx.profileId, PREFERENCE_KEYS.questionExposureState),
    ctx.meta.get(`${META_KEYS.questionExposurePrefix}${ctx.profileId}`),
    ctx.meta.get(`${DEVICE_REGISTRY_META_PREFIX}${ctx.profileId}`),
  ]);
  let deviceState = emptyExposureState();
  if (deviceRegistry) {
    try {
      deviceState = exposureStateFromDeviceRegistry(
        JSON.parse(deviceRegistry) as DeviceExposureRegistry,
        nowMs,
      );
    } catch {
      // Corrupt device registry: portable copies still load.
    }
  }
  return mergeExposureStates(
    mergeExposureStates(
      parseQuestionExposureState(preference?.value, nowMs),
      parseQuestionExposureState(mirror, nowMs),
      nowMs,
    ),
    deviceState,
    nowMs,
  );
}

async function saveTo(ctx: ExposureContext, state: QuestionExposureState): Promise<void> {
  await ctx.preferences.set({
    profileId: ctx.profileId,
    key: PREFERENCE_KEYS.questionExposureState,
    value: state,
    updatedAt: nowIso(),
    originDeviceId: getThisDeviceId() ?? "unknown-device",
  });
  await ctx.meta.set(`${META_KEYS.questionExposurePrefix}${ctx.profileId}`, JSON.stringify(state));
}

/**
 * Load the active profile's exposure registry (portable preference
 * merged with the device mirror). Empty state when there is no
 * profile or nothing was recorded yet; never throws.
 */
export async function loadQuestionExposureState(
  nowMs: number = Date.now(),
): Promise<QuestionExposureState> {
  try {
    const ctx = await exposureContext(captureProfileToken());
    if (!ctx) return emptyExposureState();
    return await loadFrom(ctx, nowMs);
  } catch (error) {
    logBestEffortFailure("question_exposure_load_failed", error);
    return emptyExposureState();
  }
}

const enqueueWrite = createWriteChain();
let writeTail: Promise<void> = Promise.resolve();

function enqueue(
  work: () => Promise<QuestionExposureState | null>,
): Promise<QuestionExposureState | null> {
  let result: QuestionExposureState | null = null;
  const done = enqueueWrite(async () => {
    result = await work().catch((error) => {
      logBestEffortFailure("question_exposure_write_failed", error);
      return null;
    });
  });
  writeTail = done.catch(() => undefined);
  return done.then(() => result);
}

// Profile switching drains pending exposure writes before the
// generation bump, so the last session's record lands in the
// profile that actually saw the questions.
registerProfileDrain(() => writeTail);

/**
 * Record that these questions were shown to the student (session
 * presented, not merely drawn) and persist the registry. Returns
 * the updated state, or null when there is no active profile / the
 * write was discarded as stale. Never throws.
 */
export function recordShownQuestions(
  questions: readonly ExposableQuestion[],
  nowMs: number = Date.now(),
): Promise<QuestionExposureState | null> {
  const token = captureProfileToken();
  const shown = [...questions];
  return enqueue(async () => {
    const ctx = await exposureContext(token);
    if (!ctx) return null;
    const next = recordQuestionExposures(await loadFrom(ctx, nowMs), shown, nowMs);
    await saveTo(ctx, next);
    return next;
  });
}

/**
 * Persist a registry the caller already computed (e.g. merged with
 * attempt history at draw time). Same guarantees as
 * recordShownQuestions.
 */
export function saveQuestionExposureState(
  state: QuestionExposureState,
): Promise<QuestionExposureState | null> {
  const token = captureProfileToken();
  return enqueue(async () => {
    const ctx = await exposureContext(token);
    if (!ctx) return null;
    const merged = mergeExposureStates(await loadFrom(ctx, Date.now()), state, Date.now());
    await saveTo(ctx, merged);
    return merged;
  });
}
