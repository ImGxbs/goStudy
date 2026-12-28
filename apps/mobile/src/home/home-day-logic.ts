/**
 * Home A+ (Gabriel, 2026-12-27): the Home's own job is to
 * orchestrate the day — one queue the app mounts from real state
 * (exact resume first, then the current lesson, due flashcards,
 * and today's daily questions with their real done state), one
 * tap starts the next pending step. Nothing is invented: no due
 * cards means no flashcard step, an unknown lesson duration means
 * no total, and a finished daily shows a check instead of
 * pretending it is still pending. Pure logic so the mounting
 * rules are unit-tested without rendering.
 */

export type HomeDayStepKind = "resume" | "lesson" | "flashcards" | "daily";

export interface HomeDayStep {
  kind: HomeDayStepKind;
  status: "pending" | "done";
  /** Real/estimated minutes; null when unknown (never invented). */
  minutes: number | null;
  /** Due flashcard count (flashcards step only). */
  count: number | null;
}

export interface HomeDayInput {
  /** Exact resume waiting (retomada exata vem primeiro). */
  hasResume: boolean;
  /** Today's lesson: pending (next lesson) or already watched
   * today (completedAt today — the queue advances instead of
   * queueing the following lesson forever). Null = no lesson
   * in today's plan. Minutes null = unknown duration. */
  lesson: { done: boolean; minutes: number | null } | null;
  /** Flashcards due now (real count). */
  dueFlashcards: number;
  /** Daily questions done today; null = unknown yet. */
  dailyDone: boolean | null;
}

/** Daily questions estimate already shown in Praticar ("uns 4 min"). */
export const HOME_DAY_DAILY_MINUTES = 4;

/**
 * Due-card estimate: ~20s a card, so 11 due reads "~4 min" like
 * the approved sketch. It is always rendered with "~".
 */
export function flashcardMinutes(due: number): number {
  return Math.max(1, Math.round(due / 3));
}

export interface HomeDayPlan {
  steps: HomeDayStep[];
  /** First pending step — what "Começar agora" starts. */
  next: HomeDayStep | null;
  /** Every mounted step is done (hero becomes "tudo em dia"). */
  allDone: boolean;
  /** Sum of pending minutes; null if any pending step is unknown. */
  pendingMinutes: number | null;
  doneCount: number;
}

/**
 * Pilot A day-completion motion: ~450ms once per day (last segment
 * fills, check seal appears, hero settles 0.99 -> 1). Low-end keeps
 * a shorter version; reduced motion is the static seal + text.
 * The "celebrated today" date key persists device-locally (see
 * home-day-celebration-service) so it never replays per Home visit.
 */
export const HOME_DAY_COMPLETION_MS = 450;
export const HOME_DAY_COMPLETION_LOW_END_MS = 240;

export function shouldCelebrateHomeDay(options: {
  allDone: boolean;
  /** Persisted date key of the last celebration; null = never. */
  celebratedDateKey: string | null;
  todayKey: string;
}): boolean {
  return (
    options.allDone && options.todayKey.length > 0 && options.celebratedDateKey !== options.todayKey
  );
}

/**
 * Pilot B next-step cascade: when an intermediate step was
 * completed since the last Home visit, its segment fills, the
 * connector follows, and the next row lights up — once per step,
 * persisted device-locally (motion-seen-service). The final step
 * belongs to the Pilot A completion celebration, never both.
 * Several steps completed away from Home cascade only the most
 * recent one; all done steps are marked lit so none replays.
 * `litStepKeys` null = not loaded yet (never cascade blind).
 */
export const HOME_DAY_STEP_CASCADE_MS = 480;
export const HOME_DAY_STEP_CASCADE_LOW_END_MS = 320;

export function homeDayStepCascade(options: {
  items: readonly { key: string; status: "pending" | "done" }[];
  litStepKeys: readonly string[] | null;
}): { animateKey: string; markKeys: string[] } | null {
  if (options.litStepKeys === null || options.items.length === 0) return null;
  const done = options.items.filter((item) => item.status === "done");
  if (done.length === 0 || done.length === options.items.length) return null;
  const lit = new Set(options.litStepKeys);
  const unlit = done.filter((item) => !lit.has(item.key));
  if (unlit.length === 0) return null;
  return {
    animateKey: unlit[unlit.length - 1]?.key ?? done[done.length - 1]?.key ?? "",
    markKeys: done.map((item) => item.key),
  };
}

export function planHomeDay(input: HomeDayInput): HomeDayPlan {
  const steps: HomeDayStep[] = [];
  if (input.hasResume) {
    steps.push({ kind: "resume", status: "pending", minutes: null, count: null });
  }
  if (input.lesson) {
    steps.push({
      kind: "lesson",
      status: input.lesson.done ? "done" : "pending",
      minutes: input.lesson.done ? null : input.lesson.minutes,
      count: null,
    });
  }
  if (input.dueFlashcards > 0) {
    steps.push({
      kind: "flashcards",
      status: "pending",
      minutes: flashcardMinutes(input.dueFlashcards),
      count: input.dueFlashcards,
    });
  }
  if (input.dailyDone !== null) {
    steps.push({
      kind: "daily",
      status: input.dailyDone ? "done" : "pending",
      minutes: input.dailyDone ? null : HOME_DAY_DAILY_MINUTES,
      count: null,
    });
  }
  const pending = steps.filter((step) => step.status === "pending");
  return {
    steps,
    next: pending[0] ?? null,
    allDone: steps.length > 0 && pending.length === 0,
    pendingMinutes:
      pending.length > 0 && pending.every((step) => step.minutes !== null)
        ? pending.reduce((sum, step) => sum + (step.minutes ?? 0), 0)
        : null,
    doneCount: steps.length - pending.length,
  };
}
