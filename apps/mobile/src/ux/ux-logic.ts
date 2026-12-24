/**
 * UX refinement pure logic (2026-12-22, see docs/UX-REFINEMENT.md):
 * hero selection, done-state compression, module collapse/anchoring,
 * lesson/module state chips, subject sorting, scroll-restore policy,
 * end-of-lesson chain and the Home height budget. Free of
 * Expo/SQLite/React imports so it is unit-testable; screens feed it
 * real data and own rendering/effects.
 */

/* Home hero zone ---------------------------------------------------- */

/**
 * The ONE primary in the Home hero zone. Exact resume (an unfinished
 * session) is the most specific "where was I" and wins; otherwise
 * the continue-watching lesson; first use and all-done keep the
 * featured-never-empty guarantee. Estudar agora (guided) and the
 * losing continue/resume entry become the single secondary row.
 */
export type HomeHeroKind = "loading" | "resume" | "continue" | "firstUse" | "allDone";
export type HomeSecondaryKind = "studyNow" | "continue" | "none";

export interface HomeHeroInput {
  loaded: boolean;
  hasGoal: boolean;
  /** Subject count; null = unknown / load failed. */
  subjects: number | null;
  hasContinueEntry: boolean;
  /**
   * An exact resume exists that is NOT the same lesson as the
   * continue entry (a lesson resume pointing at the continue lesson
   * is the continue hero, never a duplicate surface).
   */
  hasDistinctResume: boolean;
  /** Subjects exist, so the guided Estudar agora can run. */
  canStudyNow: boolean;
}

export interface HomeHeroPlan {
  hero: HomeHeroKind;
  secondary: HomeSecondaryKind;
}

export function planHomeHero(input: HomeHeroInput): HomeHeroPlan {
  if (!input.loaded) return { hero: "loading", secondary: "none" };
  if (input.hasDistinctResume) {
    return {
      hero: "resume",
      secondary: input.hasContinueEntry ? "continue" : input.canStudyNow ? "studyNow" : "none",
    };
  }
  if (input.hasContinueEntry) {
    return { hero: "continue", secondary: input.canStudyNow ? "studyNow" : "none" };
  }
  const noSubjects =
    input.subjects === null || !Number.isFinite(input.subjects) || input.subjects <= 0;
  if (!input.hasGoal && noSubjects) return { hero: "firstUse", secondary: "none" };
  return { hero: "allDone", secondary: input.canStudyNow ? "studyNow" : "none" };
}

/** True when a lesson-kind resume is exactly the continue lesson. */
export function resumeDuplicatesContinue(
  resume: { kind: string; lessonId?: string } | null,
  continueLessonId: string | null,
): boolean {
  return (
    resume !== null &&
    resume.kind === "lesson" &&
    continueLessonId !== null &&
    resume.lessonId === continueLessonId
  );
}

/* Done-state compression -------------------------------------------- */

/**
 * Done surfaces compress to a one-line row; pending surfaces keep
 * their card. "first" (nothing yet, inviting) is not done.
 */
export type SurfaceState = "pending" | "done" | "first" | "empty";
export type SurfaceWeight = "card" | "row";

export function surfaceWeight(state: SurfaceState): SurfaceWeight {
  return state === "done" || state === "empty" ? "row" : "card";
}

export function dailyQuestionsState(doneToday: boolean): SurfaceState {
  return doneToday ? "done" : "pending";
}

export function flashcardsSurfaceState(state: "due" | "first" | "allDone"): SurfaceState {
  return state === "due" ? "pending" : state === "allDone" ? "done" : "first";
}

export function agendaSurfaceState(count: number): SurfaceState {
  return count > 0 ? "pending" : "empty";
}

/* Home height budget -------------------------------------------------- */

/**
 * Layout budget (dp) for the decluttered Home, from component
 * min-heights + gaps in code. The research target is ≤ ~950dp so
 * today fits ~1.3 viewports and Questões do dia starts above the
 * fold-and-a-half, not on screen 3. Conditional one-liners
 * (assembly/achievement) are excluded; they replace nothing but add
 * at most one row each when present.
 */
export const HOME_BUDGET_DP = {
  header: 98, // padding + greeting + streak subtitle + gap
  hero: 248,
  secondaryRow: 64,
  metaStrip: 56,
  flashcardsHeader: 56,
  flashcardsCarousel: 184,
  flashcardsDots: 20,
  dailyAgendaRow: 112,
  gaps: 16 * 5,
} as const;

export function homeHeightBudgetDp(): number {
  return Object.values(HOME_BUDGET_DP).reduce((sum, value) => sum + value, 0);
}

/* Lesson / module state ---------------------------------------------- */

export type LessonState = "notStarted" | "inProgress" | "completed" | "review";

export interface LessonStateInput {
  completedAt: string | null;
  lastOpenedAt: string | null;
  /** Module has active practice errors (revisar). */
  needsReview: boolean;
}

/**
 * State chip for a lesson row. Completed wins; an unfinished lesson
 * in a module with active errors reads "revisar" (Khan-style review
 * state); opened-but-unfinished is in progress.
 */
export function lessonState(input: LessonStateInput): LessonState {
  if (input.completedAt !== null) return "completed";
  if (input.needsReview) return "review";
  if (input.lastOpenedAt !== null) return "inProgress";
  return "notStarted";
}

export type ModuleState = "completed" | "current" | "inProgress" | "future" | "empty";

export interface ModuleStateInput {
  lessonsTotal: number;
  lessonsCompleted: number;
  /** Any lesson opened (activity) in this module. */
  hasActivity: boolean;
  isCurrentModule: boolean;
}

export function moduleState(input: ModuleStateInput): ModuleState {
  if (input.lessonsTotal === 0) return "empty";
  if (input.lessonsCompleted >= input.lessonsTotal) return "completed";
  if (input.isCurrentModule) return "current";
  if (input.lessonsCompleted > 0 || input.hasActivity) return "inProgress";
  return "future";
}

/**
 * Default expansion on the subject screen: only the current module
 * (the one holding the next lesson). Completed/future/partial
 * modules start collapsed to a summary/header and expand on tap —
 * never locked. All-done subjects expand nothing.
 */
export function defaultExpandedModuleIds(
  modules: readonly { topicId: string; state: ModuleState }[],
): ReadonlySet<string> {
  const current = modules.find((entry) => entry.state === "current");
  return new Set(current ? [current.topicId] : []);
}

/** Toggle one module's expansion without mutating the previous set. */
export function toggleExpanded(
  expanded: ReadonlySet<string>,
  topicId: string,
): ReadonlySet<string> {
  const next = new Set(expanded);
  if (next.has(topicId)) next.delete(topicId);
  else next.add(topicId);
  return next;
}

/* Subject sorting (Matérias) ------------------------------------------ */

export type SubjectBucket = "inProgress" | "notStarted" | "completed";

export interface SubjectSortEntry {
  id: string;
  lessonsWatched: number;
  lessonsTotal: number;
  /** Most recent lesson open in the subject, ISO or null. */
  lastOpenedAt: string | null;
  /** Catalog/track order fallback. */
  order: number;
}

export function subjectBucket(entry: SubjectSortEntry): SubjectBucket {
  if (entry.lessonsTotal > 0 && entry.lessonsWatched >= entry.lessonsTotal) return "completed";
  if (entry.lessonsWatched > 0 || entry.lastOpenedAt !== null) return "inProgress";
  return "notStarted";
}

const BUCKET_RANK: Record<SubjectBucket, number> = {
  inProgress: 0,
  notStarted: 1,
  completed: 2,
};

/**
 * Matérias order: in-progress first (most recently opened first —
 * familiar first), then not-started in track order, completed last
 * (demoted, rendered neutral compact). Stable for equal keys.
 */
export function sortSubjectsForStudy<T extends SubjectSortEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    const bucket = BUCKET_RANK[subjectBucket(a)] - BUCKET_RANK[subjectBucket(b)];
    if (bucket !== 0) return bucket;
    if (subjectBucket(a) === "inProgress") {
      const recency = (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "");
      if (recency !== 0) return recency;
    }
    return a.order - b.order;
  });
}

/* Anchoring math -------------------------------------------------------- */

/** Current lesson lands at this fraction of the viewport height. */
export const ANCHOR_VIEWPORT_FRACTION = 0.35;

/**
 * Scroll offset that places the anchor row at ~35% of the viewport,
 * clamped to the scrollable range. Non-finite inputs anchor to top.
 */
export function anchorScrollY(input: {
  anchorY: number;
  viewportHeight: number;
  contentHeight?: number;
  fraction?: number;
}): number {
  const { anchorY, viewportHeight } = input;
  if (!Number.isFinite(anchorY) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return 0;
  }
  const fraction = input.fraction ?? ANCHOR_VIEWPORT_FRACTION;
  const target = anchorY - viewportHeight * fraction;
  const max =
    input.contentHeight !== undefined && Number.isFinite(input.contentHeight)
      ? Math.max(0, input.contentHeight - viewportHeight)
      : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(0, target), max);
}

/**
 * True when the anchor row is fully outside the visible viewport
 * (either direction) — the floating return pill shows then. A
 * partially visible row still counts as found.
 */
export function isAnchorOffScreen(input: {
  anchorY: number;
  anchorHeight?: number;
  scrollY: number;
  viewportHeight: number;
}): boolean {
  const { anchorY, scrollY, viewportHeight } = input;
  if (!Number.isFinite(anchorY) || viewportHeight <= 0) return false;
  const height = input.anchorHeight ?? 64;
  return anchorY + height <= scrollY || anchorY >= scrollY + viewportHeight;
}

/* Scroll-restore policy -------------------------------------------------- */

export type ScrollPolicy = "top" | "restore" | "anchor";

/**
 * Hubs always land on the hero (top). Anchored screens (subject
 * lessons) anchor to the current lesson instead of restoring a
 * stale offset. Other sections keep scroll restore. The restore key
 * must include the entity (subject id) — one shared key per screen
 * kind was the trap that landed users mid-list in the wrong subject.
 */
export function scrollPolicy(input: {
  transitionKey: string | undefined;
  hasAnchor: boolean;
}): ScrollPolicy {
  if (input.hasAnchor) return "anchor";
  if (input.transitionKey === undefined || input.transitionKey === "hub") return "top";
  return "restore";
}

export function scrollStateKey(pathname: string, transitionKey: string | undefined): string {
  return `${pathname}:${transitionKey ?? "hub"}`;
}

/* End-of-lesson chain ------------------------------------------------------ */

/**
 * Next lesson in the learning line after `currentId` (the player's
 * Próxima aula primary). Null at the end of the line or when the
 * current lesson is not in it.
 */
export function nextLessonAfter<T extends { id: string }>(
  line: readonly T[],
  currentId: string,
): T | null {
  const index = line.findIndex((lesson) => lesson.id === currentId);
  if (index === -1) return null;
  return line[index + 1] ?? null;
}

/* Review (revisar) derivation ---------------------------------------------- */

/**
 * Topic ids that owe review: modules containing questions with an
 * active wrong-return state. Questions carry their (sub)topic id;
 * callers pass root-topic resolution when topics nest.
 */
export function reviewTopicIds(input: {
  questions: readonly { id: string; topicId: string | null }[];
  activeWrongQuestionIds: ReadonlySet<string>;
  rootTopicId?: (topicId: string) => string;
}): ReadonlySet<string> {
  const out = new Set<string>();
  for (const question of input.questions) {
    if (!question.topicId) continue;
    if (!input.activeWrongQuestionIds.has(question.id)) continue;
    out.add(input.rootTopicId ? input.rootTopicId(question.topicId) : question.topicId);
  }
  return out;
}

/* Vivid budget --------------------------------------------------------------- */

/** Gradient surfaces allowed per hub: hero + up to 3 primaries. */
export const MAX_VIVID_PER_HUB = 4;

export function cardVariantForRank(rank: number): "vivid" | "compact" {
  return rank < MAX_VIVID_PER_HUB ? "vivid" : "compact";
}
