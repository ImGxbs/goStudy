/**
 * Pilot B learning-motion persistence: last-seen progress-bar
 * values, week-day light-ups and "Seu dia" step cascades, so each
 * gain animates exactly once — when the student returns and sees
 * the consequence — and never replays on later visits.
 *
 * Same store as the Pilot A day celebration: one device-local
 * `schema_meta` JSON value per profile (META_KEYS.motionSeenPrefix).
 * It is presentation state ("this device already showed the gain"),
 * so it must never travel in .studyprofile export; schema_meta is
 * never exported. No AsyncStorage dependency exists and none was
 * added.
 *
 * An in-memory cache mirrors the persisted state so bars/dots can
 * decide synchronously on mount (no flash of the final value
 * before jumping back). The cache is warmed by the first load
 * (Home focus / first bar mount); a cold mount that discovers an
 * increase only after the async load still animates from the
 * last-seen value. Writes update the cache immediately and are
 * serialized so concurrent bars cannot overwrite each other.
 *
 * The DB/profile imports are dynamic: progress bars render in
 * many component tests and light surfaces that must not pull the
 * profile service (expo-crypto/file-system) into their bundle
 * graph just to read presentation state.
 */
import { parseMotionSeen, pruneMotionSeen, type MotionSeenState } from "./motion-logic";

let cache: MotionSeenState | null = null;
let cacheProfileId: string | null = null;
let loadPromise: Promise<MotionSeenState> | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function metaForActiveProfile() {
  const [{ MetaRepository, META_KEYS }, { getAppDatabase }] = await Promise.all([
    import("@study-platform/db"),
    import("./services/profile-service"),
  ]);
  const meta = new MetaRepository(await getAppDatabase());
  const activeId = await meta.get(META_KEYS.activeProfileId);
  return {
    meta,
    profileId: activeId || "device",
    key: `${META_KEYS.motionSeenPrefix}${activeId || "device"}`,
  };
}

/** Load (or return the cached) seen state for the active profile. */
export function loadMotionSeen(): Promise<MotionSeenState> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const { meta, profileId, key } = await metaForActiveProfile();
      if (cache && cacheProfileId === profileId) return cache;
      const state = parseMotionSeen(await meta.get(key));
      cache = state;
      cacheProfileId = profileId;
      return state;
    } catch {
      // Presentation state must never break a screen: an unreadable
      // store reads as "nothing seen" and bars render settled.
      cache = cache ?? { values: {}, litDays: [], litSteps: {} };
      return cache;
    } finally {
      loadPromise = null;
    }
  })();
  return loadPromise;
}

/** Synchronous cache peek for mount decisions; null = not loaded yet. */
export function peekMotionSeen(): MotionSeenState | null {
  return cache;
}

function persist(next: MotionSeenState): void {
  cache = pruneMotionSeen(next);
  const snapshot = cache;
  writeChain = writeChain
    .then(async () => {
      const { meta, profileId, key } = await metaForActiveProfile();
      // A profile switch mid-write must not stamp the old
      // profile's presentation state onto the new one.
      if (cacheProfileId !== null && profileId !== cacheProfileId) return;
      cacheProfileId = profileId;
      await meta.set(key, JSON.stringify(snapshot));
    })
    .catch(() => undefined);
}

function update(mutator: (state: MotionSeenState) => MotionSeenState): void {
  if (!cache) {
    // Never write from an unloaded cache: that would wipe the
    // persisted state with a single bar's value. Queue behind
    // the load instead; mounts in the same frame apply in order.
    void loadMotionSeen().then(() => update(mutator));
    return;
  }
  const base = cache;
  const next = mutator({
    values: { ...base.values },
    litDays: [...base.litDays],
    litSteps: { ...base.litSteps },
  });
  persist(next);
}

/** Record a bar's current value as seen (after deciding to animate). */
export function recordSeenValue(seenKey: string, value: number): void {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  if (cache && cache.values[seenKey] === clamped) return;
  update((state) => {
    // Re-insert so the prune cap drops truly stale keys first.
    delete state.values[seenKey];
    state.values[seenKey] = clamped;
    return state;
  });
}

/** Record that a week day's dot already lit up (once per date). */
export function recordLitDay(dateKey: string): void {
  if (cache?.litDays.includes(dateKey)) return;
  update((state) => {
    if (!state.litDays.includes(dateKey)) state.litDays.push(dateKey);
    return state;
  });
}

/** Record "Seu dia" steps whose cascade already played for a date. */
export function recordLitSteps(dateKey: string, stepKeys: string[]): void {
  if (stepKeys.length === 0) return;
  const existing = cache?.litSteps[dateKey] ?? [];
  if (stepKeys.every((step) => existing.includes(step))) return;
  update((state) => {
    const merged = new Set([...(state.litSteps[dateKey] ?? []), ...stepKeys]);
    state.litSteps[dateKey] = [...merged];
    return state;
  });
}
