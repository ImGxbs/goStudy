/**
 * Perf: request-scoped in-flight dedupe for the big loaders.
 * Home/Estudar/Praticar composed loaders used to read+parse the
 * same full tables 3-5x per focus (loadStudyData/loadPracticeData
 * called directly and again inside continue-watching/auto-track/
 * module-prep). Concurrent callers now share one promise; the
 * entry clears on settle, so the next focus/mutation reloads
 * fresh — no TTL, no stale data beyond what concurrent loads
 * already allowed.
 */
const inflight = new Map<string, Promise<unknown>>();

export function dedupeInflight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = load().finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

/** Test hook: number of distinct in-flight loads. */
export function inflightCount(): number {
  return inflight.size;
}
