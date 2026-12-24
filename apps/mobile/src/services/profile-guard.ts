/**
 * Pre-APK M1 — cross-profile write isolation, central mechanism.
 *
 * Every profile-scoped service captures a ProfileToken
 * (profileId + generation) synchronously at entry, then writes only
 * through a guarded driver:
 *
 * - the guarded driver asserts the token is still current before
 *   every write (run/exec/transaction), so an async completion that
 *   lands after a profile switch cannot write anywhere;
 * - the driver carries `profileScopeId`, so repositories refuse
 *   entities/references/preferences/meta keys belonging to another
 *   profile even when a stale caller re-reads the active profile
 *   after a long await (see CrossProfileWriteError in packages/db);
 * - profile switching first drains registered queues (resume
 *   writes, assembly cancellation, …) while old-profile writes are
 *   still legal, then bumps the generation, applies the switch and
 *   bumps again — tokens captured before or during the switch are
 *   stale afterwards, including A -> B -> A.
 *
 * Reads through a guarded driver are allowed to complete: loaders
 * discard stale results by generation (M8-lite loader gate), and a
 * read of the previous profile can never contaminate the new one.
 *
 * No React Native / Expo imports: unit-testable in plain vitest.
 */
import type { DatabaseDriver } from "@study-platform/core";
import { MetaRepository, META_KEYS } from "@study-platform/db";

export class StaleProfileError extends Error {
  readonly code = "STALE_PROFILE" as const;
  constructor(message = "The active profile changed; this operation was discarded") {
    super(message);
    this.name = "StaleProfileError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class NoActiveProfileError extends Error {
  readonly code = "NO_ACTIVE_PROFILE" as const;
  constructor() {
    super("No active profile");
    this.name = "NoActiveProfileError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isStaleProfileError(error: unknown): boolean {
  return (
    error instanceof StaleProfileError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "STALE_PROFILE")
  );
}

export interface ProfileToken {
  /** Active profile at capture time; null = known to have none. */
  profileId: string | null;
  generation: number;
  /** False until the first database open resolves the active profile. */
  known: boolean;
}

interface GuardState {
  profileId: string | null;
  known: boolean;
  generation: number;
  switching: Promise<void> | null;
}

const state: GuardState = {
  profileId: null,
  known: false,
  generation: 0,
  switching: null,
};

const listeners = new Set<(token: ProfileToken) => void>();
const drainHandlers = new Set<() => Promise<void> | void>();

export function captureProfileToken(): ProfileToken {
  return { profileId: state.profileId, generation: state.generation, known: state.known };
}

export function currentProfileGeneration(): number {
  return state.generation;
}

export function isProfileTokenCurrent(token: ProfileToken): boolean {
  return token.generation === state.generation && token.profileId === state.profileId;
}

export function assertProfileTokenCurrent(token: ProfileToken): void {
  if (!isProfileTokenCurrent(token)) throw new StaleProfileError();
}

function notify(): void {
  const token = captureProfileToken();
  for (const listener of [...listeners]) {
    try {
      listener(token);
    } catch {
      // A broken listener must never break profile switching.
    }
  }
}

/** Subscribe to generation changes (loader invalidation, caches). */
export function subscribeProfileGeneration(listener: (token: ProfileToken) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Register a queue to drain/cancel on profile switch. Handlers run
 * (allSettled, time-capped) BEFORE the generation bump, while
 * old-profile writes are still legal: flush queued writes, or flag
 * long background work cancelled so its next write aborts as stale.
 */
export function registerProfileDrain(handler: () => Promise<void> | void): () => void {
  drainHandlers.add(handler);
  return () => drainHandlers.delete(handler);
}

/**
 * Record the active profile resolved from storage (first open, or a
 * change made outside the switch orchestration). A change bumps the
 * generation so older tokens/loaders are stale.
 */
export function noteActiveProfile(profileId: string | null): void {
  if (state.known && state.profileId === profileId) return;
  const changed = state.known && state.profileId !== profileId;
  state.profileId = profileId;
  state.known = true;
  if (changed) {
    state.generation += 1;
    notify();
  }
}

/**
 * Invalidate every outstanding token/loader without changing the
 * active profile (import replace/merge rewrote the data under the
 * same profile id).
 */
export function invalidateProfileGeneration(): void {
  state.generation += 1;
  notify();
}

export function waitForProfileSwitch(): Promise<void> {
  return state.switching ?? Promise.resolve();
}

const DEFAULT_DRAIN_TIMEOUT_MS = 5_000;

/**
 * Orchestrate a profile switch: drain queues (capped), bump the
 * generation so in-flight completions abort, apply the persisted
 * switch, then publish the new profile with a fresh generation.
 * Switching to the already-active profile is a no-op.
 */
export async function performProfileSwitch(
  nextProfileId: string | null,
  apply: () => Promise<void>,
  options: { drainTimeoutMs?: number } = {},
): Promise<void> {
  if (state.switching) await state.switching;
  if (state.known && state.profileId === nextProfileId) {
    await apply();
    return;
  }
  let release!: () => void;
  state.switching = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const timeoutMs = options.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
    if (drainHandlers.size > 0) {
      await Promise.race([
        Promise.allSettled([...drainHandlers].map(async (handler) => handler())),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    }
    // From here, every token captured for the old profile is stale:
    // guarded writes abort instead of landing in either profile.
    state.generation += 1;
    notify();
    await apply();
    state.profileId = nextProfileId;
    state.known = true;
    state.generation += 1;
    notify();
  } finally {
    state.switching = null;
    release();
  }
}

/**
 * Wrap a driver so writes assert the token and repositories see the
 * profile scope. Transaction drivers are wrapped recursively.
 */
export function guardDriver(driver: DatabaseDriver, token: ProfileToken): DatabaseDriver {
  const guarded: DatabaseDriver = {
    profileScopeId: token.profileId,
    exec: async (sql) => {
      assertProfileTokenCurrent(token);
      await driver.exec(sql);
    },
    run: async (sql, params) => {
      assertProfileTokenCurrent(token);
      await driver.run(sql, params);
    },
    query: (sql, params) => driver.query(sql, params),
    transaction: async (work) => {
      assertProfileTokenCurrent(token);
      return driver.transaction(async (tx) => work(guardDriver(tx, token)));
    },
  };
  return guarded;
}

export interface ProfileContext {
  /** Guarded, profile-scoped driver — the only write path. */
  driver: DatabaseDriver;
  profileId: string;
  token: ProfileToken;
}

/**
 * Resolve the service context for a token captured at entry.
 *
 * If the token was captured before the first open resolved the
 * active profile, the stored active profile is adopted. Otherwise
 * the token's profile wins even if storage has since switched:
 * reads return that profile's data (loaders discard by generation)
 * and writes abort as stale. Returns null when no profile was
 * active at capture time.
 */
export async function resolveProfileContext(
  loadDriver: () => Promise<DatabaseDriver>,
  token: ProfileToken = captureProfileToken(),
): Promise<ProfileContext | null> {
  await waitForProfileSwitch();
  const driver = await loadDriver();
  if (!token.known) {
    const stored = await new MetaRepository(driver).get(META_KEYS.activeProfileId);
    noteActiveProfile(stored || null);
    token = captureProfileToken();
  }
  if (!token.profileId) return null;
  return { driver: guardDriver(driver, token), profileId: token.profileId, token };
}

/** Required-profile variant: throws NoActiveProfileError. */
export async function requireProfileContext(
  loadDriver: () => Promise<DatabaseDriver>,
  token: ProfileToken = captureProfileToken(),
): Promise<ProfileContext> {
  const ctx = await resolveProfileContext(loadDriver, token);
  if (!ctx) throw new NoActiveProfileError();
  return ctx;
}

/** Test-only reset of module state. */
export function resetProfileGuardForTests(): void {
  state.profileId = null;
  state.known = false;
  state.generation = 0;
  state.switching = null;
  listeners.clear();
  drainHandlers.clear();
}
