/**
 * Refinement 2 Slice C application service (R2.2/R2.3/R2.9/R2.11).
 * Everything rides portable per-profile preferences (additive keys,
 * no schema migration, no .studyprofile format-version change):
 * lesson watch progress, read-aloud rate, guided first-opening
 * state, daily goal + celebration marker. Streak/daily totals are
 * derived from existing records by performance-service.
 */
import { nowIso, PREFERENCE_KEYS } from "@study-platform/core";
import { PreferencesRepository } from "@study-platform/db";

import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import {
  nextOnboardingState,
  parseDailyGoal,
  parseOnboardingState,
  parseReadAloudRate,
  parseWatchProgressMap,
  type DailyGoal,
  type OnboardingState,
  type WatchProgress,
} from "./refinement2c-logic";

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

async function getPreference(
  key: string,
  token: ProfileToken = captureProfileToken(),
): Promise<unknown> {
  const ctx = await context(token);
  if (!ctx) return null;
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return preferences.find((entry) => entry.key === key)?.value ?? null;
}

async function setPreference(
  key: string,
  value: unknown,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await context(token);
  if (!ctx) return;
  await new PreferencesRepository(ctx.driver).set({
    profileId: ctx.profileId,
    key,
    value,
    updatedAt: nowIso(),
    originDeviceId: ctx.deviceId,
  });
}

/* R2.2 watch progress --------------------------------------------------- */

export async function loadWatchProgress(lessonId: string): Promise<WatchProgress | null> {
  const map = parseWatchProgressMap(await getPreference(PREFERENCE_KEYS.lessonWatchProgress));
  return map[lessonId] ?? null;
}

export async function saveWatchProgress(lessonId: string, progress: WatchProgress): Promise<void> {
  const token = captureProfileToken();
  const map = parseWatchProgressMap(
    await getPreference(PREFERENCE_KEYS.lessonWatchProgress, token),
  );
  map[lessonId] = progress;
  await setPreference(PREFERENCE_KEYS.lessonWatchProgress, parseWatchProgressMap(map), token);
}

/* R2.3 read-aloud rate -------------------------------------------------- */

export async function loadReadAloudRate(): Promise<number> {
  return parseReadAloudRate(await getPreference(PREFERENCE_KEYS.readAloudRate));
}

export async function saveReadAloudRate(rate: number): Promise<void> {
  await setPreference(PREFERENCE_KEYS.readAloudRate, parseReadAloudRate(rate));
}

/* R2.9 guided first opening --------------------------------------------- */

export async function loadOnboardingState(token?: ProfileToken): Promise<OnboardingState | null> {
  return parseOnboardingState(await getPreference(PREFERENCE_KEYS.onboardingState, token));
}

/** Persist a full onboarding state (first-win updates ride this). */
export async function saveOnboardingState(
  state: OnboardingState,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  await setPreference(PREFERENCE_KEYS.onboardingState, state, token);
}

export async function advanceOnboarding(
  action: "choose-goal" | "modules-ready" | "finish" | "skip" | "resume",
  trackId: string | null = null,
): Promise<OnboardingState> {
  const token = captureProfileToken();
  const current = await loadOnboardingState(token);
  const next = nextOnboardingState(current, action, trackId, nowIso());
  await setPreference(PREFERENCE_KEYS.onboardingState, next, token);
  return next;
}

/* R2.11 daily goal -------------------------------------------------------- */

export async function loadDailyGoal(): Promise<DailyGoal> {
  return parseDailyGoal(await getPreference(PREFERENCE_KEYS.dailyGoal));
}

export async function saveDailyGoal(goal: DailyGoal): Promise<DailyGoal> {
  const parsed = parseDailyGoal(goal);
  await setPreference(PREFERENCE_KEYS.dailyGoal, parsed);
  return parsed;
}

export async function loadDailyGoalCelebrated(): Promise<string | null> {
  const value = await getPreference(PREFERENCE_KEYS.dailyGoalCelebrated);
  return typeof value === "string" && value ? value : null;
}

export async function markDailyGoalCelebrated(todayKey: string): Promise<void> {
  await setPreference(PREFERENCE_KEYS.dailyGoalCelebrated, todayKey);
}
