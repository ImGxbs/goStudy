/**
 * Pre-APK M4 — mobile network operation wrapper.
 *
 * Every network operation in the app runs under:
 * 1. a TOTAL deadline (shared @study-platform/core wrapper), so a
 *    chain of requests can never hang the UI for minutes; and
 * 2. a profile-scoped cancellation signal: switching profile (or
 *    importing over it — any generation bump) aborts in-flight
 *    fetches immediately instead of letting them burn mobile data
 *    and land as stale writes (M1 guard is the second line).
 * Callers may add their own signal (screen exit / cancel button);
 * whichever fires first wins. Deadline expiry and cancellation
 * stay distinguishable via `deadline.reason()`.
 *
 * No React Native imports: unit-testable in plain vitest.
 */
import { combineSignals, createDeadline, type Deadline } from "@study-platform/core";

import {
  captureProfileToken,
  isProfileTokenCurrent,
  subscribeProfileGeneration,
  type ProfileToken,
} from "./profile-guard";

export interface ProfileScopedSignal {
  signal: AbortSignal;
  /** True when aborted because the profile generation moved on. */
  abortedByProfileSwitch(): boolean;
  dispose(): void;
}

/**
 * Signal that aborts when the captured profile token stops being
 * current (switch A→B, A→B→A, import invalidation) or when the
 * optional parent signal aborts (exit/cancel).
 */
export function profileScopedSignal(
  token: ProfileToken = captureProfileToken(),
  parentSignal?: AbortSignal | null | undefined,
): ProfileScopedSignal {
  const controller = new AbortController();
  let byProfile = false;
  const abortForProfile = () => {
    byProfile = true;
    controller.abort();
  };
  if (!isProfileTokenCurrent(token)) abortForProfile();
  const unsubscribe = subscribeProfileGeneration(() => {
    if (!isProfileTokenCurrent(token)) abortForProfile();
  });
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  return {
    signal: controller.signal,
    abortedByProfileSwitch: () => byProfile,
    dispose: () => {
      unsubscribe();
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

export interface NetworkOperation {
  /** Pass to every fetch in the operation. */
  signal: AbortSignal;
  deadline: Deadline;
  token: ProfileToken;
  /** Remaining total budget; 0 = stop, keep partial results. */
  remainingMs(): number;
  expired(): boolean;
  dispose(): void;
}

/**
 * Start one bounded network operation. `totalMs` is the whole
 * operation budget across all its requests; per-request caps are
 * applied by the provider packages from the remaining budget.
 */
export function startNetworkOperation(options: {
  totalMs: number;
  token?: ProfileToken | undefined;
  parentSignal?: AbortSignal | null | undefined;
}): NetworkOperation {
  const token = options.token ?? captureProfileToken();
  const scoped = profileScopedSignal(token, options.parentSignal);
  const deadline = createDeadline(options.totalMs, scoped.signal);
  return {
    signal: deadline.signal,
    deadline,
    token,
    remainingMs: () => deadline.remainingMs(),
    expired: () => deadline.expired(),
    dispose: () => {
      deadline.dispose();
      scoped.dispose();
    },
  };
}

/**
 * Watchdog race: settle with `work`, or reject the moment the
 * operation's signal aborts (total budget spent, user cancel,
 * profile switch) EVEN IF the underlying source ignores its abort
 * signal and never settles. A deadline that only aborts a signal
 * cannot bound a spinner when a fetch/AI queue hangs past it
 * (Fixação loading loop, 2026-12-23). The orphaned work may still
 * finish provider-side; callers must not persist its late result
 * (they only save after this race resolves, so they never see it).
 * Rejection carries `code: "cancelled"` for parent aborts and
 * `code: "timeout"` for budget expiry, matching provider errors.
 */
export function raceWithOperation<T>(
  work: Promise<T>,
  operation: NetworkOperation,
  capMs?: number,
): Promise<T> {
  if (operation.signal.aborted) {
    // Still observe `work` so a late rejection is not unhandled.
    work.catch(() => undefined);
    return Promise.reject(operationAbortError(operation));
  }
  return new Promise<T>((resolve, reject) => {
    // Optional per-leg cap: one source leg must not eat the whole
    // operation budget even when it ignores its abort signal.
    const cap =
      capMs !== undefined && Number.isFinite(capMs) && capMs > 0
        ? Math.min(capMs, operation.remainingMs())
        : null;
    const timer =
      cap !== null
        ? setTimeout(() => {
            const error = new Error("Source leg did not finish within its cap");
            (error as { code?: string }).code = "timeout";
            reject(error);
          }, cap)
        : null;
    (timer as { unref?: () => void } | null)?.unref?.();
    const settle = () => {
      if (timer !== null) clearTimeout(timer);
      operation.signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      settle();
      reject(operationAbortError(operation));
    };
    operation.signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        settle();
        resolve(value);
      },
      (error: unknown) => {
        settle();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function operationAbortError(operation: NetworkOperation): Error {
  const cancelled = operation.deadline.reason() === "parent";
  const error = new Error(
    cancelled ? "Operation cancelled" : "Operation did not finish within its total budget",
  );
  (error as { code?: string }).code = cancelled ? "cancelled" : "timeout";
  return error;
}

/** Run `work` under a bounded, profile-scoped operation. */
export async function withNetworkOperation<T>(
  options: {
    totalMs: number;
    token?: ProfileToken | undefined;
    parentSignal?: AbortSignal | null | undefined;
  },
  work: (operation: NetworkOperation) => Promise<T>,
): Promise<T> {
  const operation = startNetworkOperation(options);
  try {
    return await work(operation);
  } finally {
    operation.dispose();
  }
}

/**
 * Merge a caller signal with profile-switch cancellation without
 * a deadline (single-request paths whose provider package owns
 * the total budget). Dispose when the call settles.
 */
export function mergeProfileSignal(
  parentSignal?: AbortSignal | null | undefined,
  token: ProfileToken = captureProfileToken(),
): ProfileScopedSignal {
  return profileScopedSignal(token, parentSignal);
}

export { combineSignals };

/** Operation budgets (ms), one place, honest about slow sources. */
export const NETWORK_BUDGETS = {
  /** Manual lesson/question search (provider totals also apply). */
  search: 65_000,
  /** Practice session preparation fill chain. */
  practicePrepare: 150_000,
  /** Placement test fill. */
  placementPrepare: 120_000,
  /** ENEM mock preparation (4 areas, expanded + ENEM API). */
  enemMockPrepare: 240_000,
  /** One module-preparation run (background, resumable). */
  modulePrepRun: 300_000,
  /** Single AI generation (keyless chain total is 150s). */
  aiGeneration: 160_000,
  /** Chunked essay correction (several generations). */
  essayCorrection: 420_000,
  /** Connection tests (settings). */
  connectionTest: 35_000,
  /** Dead-video probe + replacement session run. */
  videoHealthRun: 120_000,
  /** Slice 9 own-material ingestion: transcription + chunked AI. */
  materialIngestion: 420_000,
  /** Slice 9 official concursos PDF download (allowlisted bancas). */
  concursosFetch: 120_000,
} as const;
