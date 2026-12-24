/**
 * Small bounded-concurrency helpers (no dependency). Used to make
 * module assembly parallel without hammering keyless sources:
 * lesson searches and modules run with explicit limits, AI calls
 * are serialized, and result ordering stays deterministic.
 */

export interface ConcurrencyLimiter {
  /** Run `task` once a slot is free; at most `limit` run at once. */
  run<T>(task: () => Promise<T>): Promise<T>;
  /** Tasks currently executing. */
  active(): number;
  /** Tasks waiting for a slot. */
  pending(): number;
}

/**
 * FIFO semaphore-style limiter. Slots are handed to waiters in
 * arrival order; a throwing task always releases its slot.
 */
export function createLimiter(limit: number): ConcurrencyLimiter {
  const max = Math.max(1, Math.trunc(limit) || 1);
  let activeCount = 0;
  const waiters: (() => void)[] = [];
  const acquire = (): Promise<void> => {
    if (activeCount < max) {
      activeCount += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      waiters.push(() => {
        activeCount += 1;
        resolve();
      });
    });
  };
  const release = () => {
    activeCount -= 1;
    const next = waiters.shift();
    if (next) next();
  };
  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
    active: () => activeCount,
    pending: () => waiters.length,
  };
}

/**
 * Map with bounded concurrency. Results are returned in input
 * order regardless of completion order (deterministic outcomes).
 * The first rejection rejects the whole map; tasks already running
 * are not cancelled (callers make per-item work best-effort).
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limiter = createLimiter(limit);
  return Promise.all(items.map((item, index) => limiter.run(() => worker(item, index))));
}
