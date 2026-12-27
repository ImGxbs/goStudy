/**
 * Progresso A+C (Gabriel approved the mix 2026-12-27): the tab
 * answers "o que melhorar hoje" with ONE corrective hero action,
 * chosen automatically from real local data — never a manual
 * decision, never an invented weakness. Priority, exactly as
 * sketched:
 *   1. weak point with enough evidence (lowEvidence respected)
 *      -> train 5 restricted questions;
 *   2. due flashcards -> review them;
 *   3. Questões do dia still open -> answer the 5;
 *   4. everything done -> honest receipt of today (real counts
 *      only; no before/after percentage is stored, so none is
 *      shown) leading to the full Desempenho.
 * The rest of the queue rides under the hero CTA ("depois: ...")
 * so the app sets the order and the student just taps.
 * Pure and unit-testable; the component resolves copy/navigation.
 */

export interface ProgressWeakCandidate {
  kind: "subject" | "module";
  /** Subject id (kind=subject) or module topic id (kind=module). */
  key: string;
  name: string;
  /** Owning subject id — the Fixação restriction always needs it. */
  subjectId: string;
  subjectName: string;
  accuracy: number;
  answered: number;
  /** Accuracy delta last 14d vs previous 14d; null = no trend data. */
  improvement: number | null;
  lowEvidence: boolean;
  score: number;
}

export type ProgressHero =
  | { kind: "weak"; weak: ProgressWeakCandidate; nextWeak: ProgressWeakCandidate | null }
  | { kind: "flashcards"; due: number }
  | { kind: "daily"; hasEvidenceGap: boolean }
  | { kind: "done" };

export interface ProgressHeroInput {
  weakSubjects: readonly ProgressWeakCandidate[];
  weakModules: readonly ProgressWeakCandidate[];
  dueFlashcards: number;
  dailyDoneToday: boolean;
  /** Any real study record exists (attempts/sessions/reviews/lessons). */
  hasAnyData: boolean;
}

/**
 * Trusted weak points, most urgent first. Modules and subjects
 * compete by the same evidence-weighted score; a module wins ties
 * because it is the more specific, more trainable target.
 */
export function trustedWeakPoints(
  input: Pick<ProgressHeroInput, "weakSubjects" | "weakModules">,
): ProgressWeakCandidate[] {
  return [...input.weakModules, ...input.weakSubjects]
    .filter((point) => !point.lowEvidence && point.subjectId !== "")
    .sort((a, b) => b.score - a.score || (a.kind === b.kind ? 0 : a.kind === "module" ? -1 : 1));
}

export function progressHero(input: ProgressHeroInput): ProgressHero {
  const trusted = trustedWeakPoints(input);
  const [weak, nextWeak] = trusted;
  if (weak) {
    // The "next weak point" must be a different target, not the
    // same module seen again through its subject (or vice versa).
    const next =
      trusted.find(
        (point) =>
          point !== weak &&
          !(point.kind === "subject" && point.key === weak.subjectId) &&
          !(weak.kind === "subject" && point.subjectId === weak.key),
      ) ?? nextWeak;
    return { kind: "weak", weak, nextWeak: next && next !== weak ? next : null };
  }
  if (input.dueFlashcards > 0) return { kind: "flashcards", due: input.dueFlashcards };
  if (!input.dailyDoneToday) {
    // Evidence gap = the app cannot name a weak point yet (new
    // student, or every signal still lowEvidence). The hero says
    // so instead of inventing a weakness.
    return { kind: "daily", hasEvidenceGap: !input.hasAnyData || trusted.length === 0 };
  }
  return { kind: "done" };
}

/** What waits after the hero action, in the app's own order. */
export type ProgressQueueItem =
  | { kind: "flashcards"; due: number }
  | { kind: "daily" }
  | { kind: "nextWeak"; weak: ProgressWeakCandidate };

export function progressQueue(input: ProgressHeroInput, hero: ProgressHero): ProgressQueueItem[] {
  const queue: ProgressQueueItem[] = [];
  if (hero.kind === "weak") {
    if (input.dueFlashcards > 0) queue.push({ kind: "flashcards", due: input.dueFlashcards });
    else if (!input.dailyDoneToday) queue.push({ kind: "daily" });
    else if (hero.nextWeak) queue.push({ kind: "nextWeak", weak: hero.nextWeak });
  } else if (hero.kind === "flashcards") {
    if (!input.dailyDoneToday) queue.push({ kind: "daily" });
  }
  return queue;
}

/* Next achievement ------------------------------------------------------- */

export interface AchievementProgressLike {
  id: string;
  unlocked: boolean;
  progress: number;
  target: number;
}

/**
 * The next achievement to name on the hub: the locked one closest
 * to done (highest progress ratio; ties go to the smallest
 * remaining count, so a brand-new student hears "primeira
 * questão", not "1000 questões"). Null when all are unlocked.
 */
export function nextAchievement<T extends AchievementProgressLike>(states: readonly T[]): T | null {
  const locked = states.filter((state) => !state.unlocked && state.target > 0);
  if (locked.length === 0) return null;
  return [...locked].sort((a, b) => {
    const ratioDelta = b.progress / b.target - a.progress / a.target;
    if (ratioDelta !== 0) return ratioDelta;
    return a.target - a.progress - (b.target - b.progress);
  })[0] as T;
}

/* Next milestone ---------------------------------------------------------- */

export interface ModuleProgressLike {
  moduleId: string;
  moduleName: string;
  subjectId: string;
  lessonsTotal: number;
  lessonsCompleted: number;
}

export interface ProgressMilestone {
  current: ModuleProgressLike | null;
  next: ModuleProgressLike | null;
  /** 0..1 progress through the current module (or the week). */
  fraction: number;
  /** Lessons left in the current module; null without a module. */
  lessonsLeft: number | null;
}

/**
 * Próximo marco, same derivation the old print hub used: the
 * module in progress (else the next unfinished, else the last),
 * the following module of the same subject, and real lesson
 * counts. Without modules the milestone is the week goal and the
 * fraction is the week's own.
 */
export function progressMilestone(
  modules: readonly ModuleProgressLike[],
  weekFraction: number,
): ProgressMilestone {
  const withLessons = modules.filter((module) => module.lessonsTotal > 0);
  const current =
    withLessons.find(
      (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
    ) ??
    withLessons.find((module) => module.lessonsCompleted < module.lessonsTotal) ??
    withLessons[withLessons.length - 1] ??
    null;
  if (!current || current.lessonsCompleted >= current.lessonsTotal) {
    return {
      current,
      next: null,
      fraction: Math.min(1, Math.max(0, weekFraction)),
      lessonsLeft: current ? 0 : null,
    };
  }
  const next =
    withLessons
      .slice(withLessons.indexOf(current) + 1)
      .find((module) => module.subjectId === current.subjectId) ?? null;
  return {
    current,
    next,
    fraction: current.lessonsCompleted / current.lessonsTotal,
    lessonsLeft: current.lessonsTotal - current.lessonsCompleted,
  };
}
