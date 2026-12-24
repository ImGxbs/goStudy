/**
 * R2.8 Preserve section state: a bounded, expiring in-memory store
 * for per-section local state (filters, search text, drafts, scroll
 * offsets) so leaving a hub section/tab and returning restores it
 * instead of restarting.
 *
 * Session-only by design: nothing here is persisted to SQLite or
 * exported — persisted data is unchanged, and an app restart starts
 * fresh (resume-where-I-left, R1.2, is the durable counterpart).
 * Bounded two ways so many visited sections cannot grow memory:
 * an LRU cap on entries and a TTL after which stale state expires.
 * Pure logic, unit-tested; the React hook lives in
 * use-preserved-state.ts.
 */

export const SECTION_STATE_MAX_ENTRIES = 120;
export const SECTION_STATE_TTL_MS = 30 * 60 * 1000;

interface Entry {
  value: unknown;
  updatedAt: number;
}

export class SectionStateStore {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxEntries: number = SECTION_STATE_MAX_ENTRIES,
    private readonly ttlMs: number = SECTION_STATE_TTL_MS,
  ) {}

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.updatedAt > this.ttlMs) this.entries.delete(key);
    }
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  /** Stored value, or undefined when absent/expired. Refreshes LRU. */
  get<T>(key: string, now: number = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now - entry.updatedAt > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    // LRU touch: re-insert as most recently used (TTL unchanged —
    // expiry counts from the last write, not the last read).
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value as T;
  }

  set(key: string, value: unknown, now: number = Date.now()): void {
    this.entries.delete(key);
    this.entries.set(key, { value, updatedAt: now });
    this.prune(now);
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** The one session store shared by every section. */
export const sectionStateStore = new SectionStateStore();

/* Scroll offsets ride the same bounded store. */
const scrollKey = (key: string) => `scroll:${key}`;

export function saveScrollOffset(key: string, offsetY: number): void {
  if (!Number.isFinite(offsetY) || offsetY < 0) return;
  sectionStateStore.set(scrollKey(key), offsetY);
}

export function loadScrollOffset(key: string): number {
  const value = sectionStateStore.get<number>(scrollKey(key));
  return typeof value === "number" && value > 0 ? value : 0;
}

/**
 * Serialize fire-and-forget writes so they land in call order.
 * Resume/guided saves are issued on every keystroke/answer without
 * awaiting; unserialized, a slow earlier write can overwrite a
 * newer one (or resurrect a just-cleared resume pointer). A failed
 * write never blocks later ones.
 */
export function createWriteChain(): (write: () => Promise<void>) => Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  return (write) => {
    const run = chain.then(write, write);
    // Keep the chain alive across failures; callers see `run`.
    chain = run.catch(() => undefined);
    return run;
  };
}
