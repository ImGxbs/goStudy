/**
 * Per-pathname parent stacks for hub sections (navigation fix).
 *
 * Hub navigation swaps a `?section` route param with setParams, so
 * React Navigation has no history for it: Praticar hub → Ferramentas
 * → Flashcards used to lose the Ferramentas level entirely and
 * Android back jumped to Home. This store remembers, per pathname,
 * the chain of sections the user opened through, so close/back pops
 * exactly one level (flashcards → tools → hub) instead of always
 * clearing to the hub.
 *
 * Semantics:
 * - `open(path, current, next)` pushes `current` (null = hub) as the
 *   parent of `next`. Opening the section already shown is a no-op.
 * - `close(path, current)` pops one parent and returns it (null =
 *   hub). With an empty stack (deep-linked straight into a section)
 *   it returns null, i.e. back goes to the hub.
 * - `syncExternal(path, section)` records a section change that did
 *   NOT come from open/close (Home shortcut, cross-tab deep link,
 *   router.navigate from another screen): the parent chain resets,
 *   because the user did not walk through those levels this time.
 * - `snapshot`/`restore` let the hub roll the stack back when a
 *   pending animated section swap is cancelled by a back press.
 *
 * Pure logic, unit-tested; the React wiring lives in
 * src/components/hub.tsx (useSectionParam).
 */

export type SectionId = string | null;

interface PathState {
  /** Section currently shown (last value we navigated/synced to). */
  current: SectionId;
  /** Parents below `current`, oldest first; null entry = hub. */
  parents: SectionId[];
}

export class SectionStackStore {
  private paths = new Map<string, PathState>();

  private stateFor(pathname: string): PathState {
    let state = this.paths.get(pathname);
    if (!state) {
      state = { current: null, parents: [] };
      this.paths.set(pathname, state);
    }
    return state;
  }

  current(pathname: string): SectionId {
    return this.paths.get(pathname)?.current ?? null;
  }

  parents(pathname: string): readonly SectionId[] {
    return this.paths.get(pathname)?.parents ?? [];
  }

  /**
   * Open `next` from `current`: `current` becomes the level back
   * returns to. Returns false when already on `next` (no-op).
   * `current` is taken from the caller (the live route param) rather
   * than trusted from the store, so a missed sync cannot corrupt
   * the chain — it just becomes the parent.
   */
  open(pathname: string, current: SectionId, next: SectionId): boolean {
    if (current === next) return false;
    const state = this.stateFor(pathname);
    state.parents.push(current);
    state.current = next;
    return true;
  }

  /**
   * Pop one level from `current`; returns the section to show next
   * (null = hub). Closing from the hub itself stays on the hub.
   */
  close(pathname: string, current: SectionId): SectionId {
    const state = this.stateFor(pathname);
    if (current === null) {
      state.current = null;
      state.parents = [];
      return null;
    }
    const parent = state.parents.pop() ?? null;
    state.current = parent;
    return parent;
  }

  /**
   * A section change from outside open/close (deep link, cross-tab
   * navigate): reset the parent chain so back from here goes to
   * the hub, not to a stale level from an earlier walk.
   */
  syncExternal(pathname: string, section: SectionId): void {
    const state = this.stateFor(pathname);
    state.current = section;
    state.parents = [];
  }

  /** Deep-enough copy of one path's state, for cancel rollback. */
  snapshot(pathname: string): PathState {
    const state = this.paths.get(pathname);
    return state
      ? { current: state.current, parents: [...state.parents] }
      : { current: null, parents: [] };
  }

  restore(pathname: string, snapshot: PathState): void {
    this.paths.set(pathname, {
      current: snapshot.current,
      parents: [...snapshot.parents],
    });
  }

  clear(): void {
    this.paths.clear();
  }
}

/** The one store shared by every hub (keyed by pathname). */
export const sectionStacks = new SectionStackStore();

/**
 * Aux route params that belong to one section entry (deep-link
 * payloads: auto-start/resume flags, module/question targets,
 * catalog prefill). They must not survive leaving the section, or
 * re-entering it later would replay the deep link (auto-start a
 * review, reopen a solving panel, re-prefill discovery).
 */
export const SECTION_AUX_PARAMS = [
  "start",
  "resume",
  "destination",
  "questionId",
  "moduleSubjectId",
  "moduleTopicId",
  "catalogQuery",
  "catalogSubject",
  "catalogTopic",
] as const;

/**
 * Params for a section swap: the new section (undefined clears it
 * back to the hub), every aux param cleared, then any explicit
 * extras for the incoming section layered on top.
 */
export function sectionSwapParams(
  next: SectionId,
  extra?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const params: Record<string, string | undefined> = {
    section: next ?? undefined,
  };
  for (const key of SECTION_AUX_PARAMS) params[key] = undefined;
  if (extra) {
    for (const [key, value] of Object.entries(extra)) params[key] = value;
  }
  return params;
}
