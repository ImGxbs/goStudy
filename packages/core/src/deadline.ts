/**
 * Pre-APK M4 — shared total-deadline + cancellation primitives.
 *
 * Every network operation in goStudy is a chain of requests
 * (keyless instance fallback, expanded-bank batches, AI provider
 * chain, module assembly...). A per-request timeout alone lets a
 * chain hang for minutes on real mobile data ("app travou"), so
 * each operation gets ONE total wall-clock budget:
 *
 * - `createDeadline(totalMs, parentSignal)` returns a signal that
 *   aborts when the budget expires OR the parent (user cancel,
 *   screen exit, profile switch) aborts, whichever comes first;
 * - each attempt in the chain receives `timeoutFor(cap)` — the
 *   smaller of its own per-attempt cap and the remaining budget —
 *   so the chain can never overrun the total;
 * - `reason` distinguishes "deadline" (honest timeout UI / partial
 *   results) from "parent" (cancellation: stay silent).
 *
 * Pure TypeScript, no platform imports: discovery, ai and the
 * mobile services all share this one implementation.
 */

export type DeadlineAbortReason = "deadline" | "parent";

export interface Deadline {
  /** Aborts on budget expiry or parent abort. Pass to fetches. */
  signal: AbortSignal;
  /** Total budget this deadline was created with. */
  totalMs: number;
  /** Milliseconds left; 0 once expired/aborted. */
  remainingMs(): number;
  /** True once the budget is spent or the parent aborted. */
  expired(): boolean;
  /** Why the signal aborted; null while still live. */
  reason(): DeadlineAbortReason | null;
  /**
   * Per-attempt timeout: min(cap, remaining). Returns 0 when no
   * budget remains — callers must stop instead of starting an
   * attempt that cannot finish.
   */
  timeoutFor(capMs: number): number;
  /** Release the timer + parent listener. Safe to call twice. */
  dispose(): void;
}

function saneMs(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Create a total deadline. `now` is injectable for tests; the
 * expiry timer always uses the real clock so an injected `now`
 * only shifts the remaining-time math, never hangs a fetch.
 */
export function createDeadline(
  totalMs: number,
  parentSignal?: AbortSignal | null,
  now: () => number = Date.now,
): Deadline {
  const total = saneMs(totalMs, 30_000);
  const startedAt = now();
  const controller = new AbortController();
  let abortReason: DeadlineAbortReason | null = null;

  const abort = (reason: DeadlineAbortReason) => {
    if (abortReason !== null) return;
    abortReason = reason;
    controller.abort();
  };

  const timer = setTimeout(() => abort("deadline"), total);
  // Never keep a Node process (tests/tools) alive for a deadline.
  (timer as { unref?: () => void }).unref?.();

  const onParentAbort = () => abort("parent");
  if (parentSignal) {
    if (parentSignal.aborted) abort("parent");
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }

  const remainingMs = (): number => {
    if (abortReason !== null) return 0;
    return Math.max(0, total - (now() - startedAt));
  };

  return {
    signal: controller.signal,
    totalMs: total,
    remainingMs,
    expired: () => abortReason !== null || remainingMs() <= 0,
    reason: () => abortReason,
    timeoutFor: (capMs: number) => Math.min(saneMs(capMs, total), remainingMs()),
    dispose: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

/**
 * Combine several signals into one (user cancel + profile switch
 * + screen exit). Aborts as soon as any source aborts; dispose
 * removes the listeners. With zero/one live source this is still
 * a fresh signal the caller owns.
 */
export function combineSignals(signals: readonly (AbortSignal | null | undefined)[]): {
  signal: AbortSignal;
  dispose: () => void;
} {
  const controller = new AbortController();
  const live = signals.filter((s): s is AbortSignal => Boolean(s));
  const onAbort = () => controller.abort();
  for (const source of live) {
    if (source.aborted) controller.abort();
    else source.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const source of live) source.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * Sleep that rejects promptly on abort instead of holding a chain
 * (pacing/backoff) hostage past its deadline or cancellation.
 * Rejection is a plain Error named "AbortError".
 */
export function abortableSleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  if (!(ms > 0)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function abortError(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}
