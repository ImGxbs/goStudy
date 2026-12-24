/**
 * Central hardware/gesture back registry (navigation fix).
 *
 * Before this, the app had zero BackHandler registrations: Android
 * back fell straight through to React Navigation, whose tab default
 * (`firstRoute`) always landed on Home, and hub sections (a
 * `?section` param swapped with setParams) had no history at all —
 * back from any depth jumped home or left the app.
 *
 * Screens/components register a handler for the deepest thing they
 * currently show; a single BackHandler listener (installed by
 * use-back-handler.ts) dispatches here. Dispatch order is by
 * priority tier, most recently registered first within a tier, so
 * back always unwinds exactly one level:
 *
 *   focus overlay > session/view > catalog/subject > section
 *     > (nothing registered) tab history / stack / exit
 *
 * A handler returns true when it consumed the press (closed a
 * session, popped a section, showed a quit confirmation, …) and
 * false to let the next handler — ultimately the navigator — have
 * it. Pure logic, unit-tested; the React/RN wiring lives in
 * use-back-handler.ts.
 */

export const BACK_PRIORITY = {
  /** Modal-like overlays above everything (focus mode, lesson player). */
  overlay: 100,
  /** Active sessions (practice, ENEM mock, flashcards, exams, guided). */
  session: 80,
  /** Sub-views inside a section (setup/result/review/form/solving). */
  view: 70,
  /** Catalog track/subject exploration, subject-lessons hero. */
  catalog: 50,
  /** Hub section (`?section=…`) — pops to its parent section/hub. */
  section: 20,
} as const;

export type BackPriority = (typeof BACK_PRIORITY)[keyof typeof BACK_PRIORITY] | number;

/** Return true when the press was consumed. */
export type BackHandlerFn = () => boolean;

interface Entry {
  priority: number;
  seq: number;
  handler: BackHandlerFn;
}

export class BackRegistry {
  private entries: Entry[] = [];
  private nextSeq = 0;

  /**
   * Register a handler; returns an idempotent unregister function.
   * Re-registering (e.g. on focus) makes the handler the newest in
   * its tier, which is what we want: the screen the user is looking
   * at wins over a still-mounted sibling at the same depth.
   */
  register(priority: BackPriority, handler: BackHandlerFn): () => void {
    const entry: Entry = { priority, seq: this.nextSeq++, handler };
    this.entries.push(entry);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const index = this.entries.indexOf(entry);
      if (index !== -1) this.entries.splice(index, 1);
    };
  }

  /**
   * Offer the press to handlers from the deepest tier down. The
   * first handler returning true consumes it. A throwing handler is
   * treated as not consuming (back must never crash the app) and
   * dispatch continues to the next handler.
   */
  dispatch(): boolean {
    // Snapshot: handlers may unregister themselves while running
    // (e.g. closing the view that registered them).
    const ordered = [...this.entries].sort((a, b) => b.priority - a.priority || b.seq - a.seq);
    for (const entry of ordered) {
      let consumed = false;
      try {
        consumed = entry.handler();
      } catch {
        consumed = false;
      }
      if (consumed) return true;
    }
    return false;
  }

  get size(): number {
    return this.entries.length;
  }

  clear(): void {
    this.entries = [];
  }
}

/** The one registry shared by every screen. */
export const backRegistry = new BackRegistry();
