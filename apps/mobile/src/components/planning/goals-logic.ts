/**
 * Metas A+ logic (Gabriel chose A improved, 2026-12-29): hero is
 * the goal closest to closing and does not repeat in the grade;
 * ready-made goals complement what exists (never duplicate
 * period+target); creating is presets first + stepper, no typed
 * numbers. Pure — progress comes from core `goalProgress`.
 */
import type { Goal, GoalKind, GoalProgress } from "@study-platform/core";

export type GoalTargetKind = "minutes" | "sessions" | "questions";

export interface GoalInputLike {
  kind: GoalKind;
  targetMinutes: number | null;
  targetSessions: number | null;
  targetQuestions: number | null;
  subjectId: string | null;
}

export interface ReadyGoal {
  id:
    | "dailyMinutes30"
    | "weeklyMinutes300"
    | "dailyQuestions20"
    | "weeklySessions4"
    | "monthlySessions16";
  input: GoalInputLike;
}

/** Ready-made goals, drawer order (sketch screen 2). The weekly
 * 300 min is the same one the app already auto-creates. */
export const READY_GOALS: readonly ReadyGoal[] = [
  {
    id: "dailyMinutes30",
    input: {
      kind: "daily",
      targetMinutes: 30,
      targetSessions: null,
      targetQuestions: null,
      subjectId: null,
    },
  },
  {
    id: "weeklyMinutes300",
    input: {
      kind: "weekly",
      targetMinutes: 300,
      targetSessions: null,
      targetQuestions: null,
      subjectId: null,
    },
  },
  {
    id: "dailyQuestions20",
    input: {
      kind: "daily",
      targetMinutes: null,
      targetSessions: null,
      targetQuestions: 20,
      subjectId: null,
    },
  },
  {
    id: "weeklySessions4",
    input: {
      kind: "weekly",
      targetMinutes: null,
      targetSessions: 4,
      targetQuestions: null,
      subjectId: null,
    },
  },
  {
    id: "monthlySessions16",
    input: {
      kind: "monthly",
      targetMinutes: null,
      targetSessions: 16,
      targetQuestions: null,
      subjectId: null,
    },
  },
];

export function sameGoalInput(a: GoalInputLike, b: GoalInputLike): boolean {
  return (
    a.kind === b.kind &&
    a.targetMinutes === b.targetMinutes &&
    a.targetSessions === b.targetSessions &&
    a.targetQuestions === b.targetQuestions &&
    a.subjectId === b.subjectId
  );
}

export function readyGoalOwned(ready: ReadyGoal, goals: readonly Goal[]): boolean {
  return goals.some((goal) => sameGoalInput(ready.input, goal));
}

/**
 * The ready goal suggested in the grade's last tile: never one
 * already owned, preferring a period the user has no goal in yet
 * (complement, not repetition). Null when every ready goal is
 * already owned — the tile simply disappears.
 */
export function suggestedReadyGoal(goals: readonly Goal[]): ReadyGoal | null {
  const targetKindOf = (input: GoalInputLike): GoalTargetKind =>
    input.targetMinutes !== null
      ? "minutes"
      : input.targetQuestions !== null
        ? "questions"
        : "sessions";
  // Complement, not repetition: a ready goal whose period+target
  // kind already exists (e.g. daily 45 min vs ready daily 30 min)
  // is not suggested either.
  const candidates = READY_GOALS.filter(
    (ready) =>
      !readyGoalOwned(ready, goals) &&
      !goals.some(
        (goal) =>
          goal.kind === ready.input.kind &&
          ((targetKindOf(ready.input) === "minutes" && goal.targetMinutes !== null) ||
            (targetKindOf(ready.input) === "questions" && goal.targetQuestions !== null) ||
            (targetKindOf(ready.input) === "sessions" && goal.targetSessions !== null)),
      ),
  );
  if (candidates.length === 0) return null;
  const periodsPresent = new Set(goals.map((goal) => goal.kind));
  return candidates.find((ready) => !periodsPresent.has(ready.input.kind)) ?? candidates[0] ?? null;
}

export interface GoalTargetState {
  kind: GoalTargetKind;
  value: number;
  target: number;
  remaining: number;
  ratio: number;
}

export interface GoalEntry {
  goal: Goal;
  progress: GoalProgress;
  targets: GoalTargetState[];
  /** Bottleneck ratio (min across set targets): a goal only
   * closes when every target closes, so this is its real %. */
  ratio: number;
  /** Unmet target closest to closing (drives hero action);
   * first target when everything is met. */
  primary: GoalTargetState;
  met: boolean;
  ended: boolean;
  notStarted: boolean;
  /** Last local date key of the current window (deadline). */
  deadlineKey: string;
}

const PERIOD_ORDER: Record<GoalKind, number> = { daily: 0, weekly: 1, monthly: 2 };

function previousDateKey(key: string): string {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function buildGoalEntries(
  goals: readonly Goal[],
  progressById: Readonly<Record<string, GoalProgress>>,
): GoalEntry[] {
  const entries: GoalEntry[] = [];
  for (const goal of goals) {
    const progress = progressById[goal.id];
    if (!progress) continue;
    const targets: GoalTargetState[] = [];
    const push = (kind: GoalTargetKind, value: number, target: number | null) => {
      if (target === null) return;
      targets.push({
        kind,
        value,
        target,
        remaining: Math.max(0, target - value),
        ratio: target > 0 ? Math.min(1, value / target) : 0,
      });
    };
    push("minutes", progress.minutes, goal.targetMinutes);
    push("sessions", progress.sessions, goal.targetSessions);
    push("questions", progress.questions, goal.targetQuestions);
    if (targets.length === 0) continue;
    const unmet = targets.filter((target) => target.remaining > 0);
    const primary =
      unmet.length > 0
        ? unmet.reduce((best, target) => (target.ratio > best.ratio ? target : best))
        : (targets[0] as GoalTargetState);
    entries.push({
      goal,
      progress,
      targets,
      ratio: Math.min(...targets.map((target) => target.ratio)),
      primary,
      met: progress.met,
      ended: progress.ended,
      notStarted: progress.notStarted,
      deadlineKey: previousDateKey(progress.window.endKeyExclusive),
    });
  }
  return entries.sort(
    (a, b) =>
      PERIOD_ORDER[a.goal.kind] - PERIOD_ORDER[b.goal.kind] ||
      b.ratio - a.ratio ||
      a.goal.id.localeCompare(b.goal.id),
  );
}

/**
 * Hero rule (sketch A+): highest % among today's open goals;
 * with no open daily goal, the week's, then the month's. A met,
 * ended or not-yet-started goal is never the hero.
 */
export function heroGoalEntry(entries: readonly GoalEntry[]): GoalEntry | null {
  const open = entries.filter((entry) => !entry.met && !entry.ended && !entry.notStarted);
  for (const kind of ["daily", "weekly", "monthly"] as const) {
    const inPeriod = open.filter((entry) => entry.goal.kind === kind);
    if (inPeriod.length > 0) {
      return inPeriod.reduce((best, entry) =>
        entry.ratio > best.ratio ||
        (entry.ratio === best.ratio && entry.primary.remaining < best.primary.remaining)
          ? entry
          : best,
      );
    }
  }
  return null;
}

/** Stepper bounds/steps for "montar a minha" — no typed numbers. */
export function goalStepper(
  kind: GoalKind,
  target: GoalTargetKind,
): { step: number; min: number; max: number; defaultValue: number } {
  if (target === "minutes") {
    return kind === "daily"
      ? { step: 5, min: 5, max: 240, defaultValue: 30 }
      : kind === "weekly"
        ? { step: 30, min: 30, max: 1200, defaultValue: 300 }
        : { step: 60, min: 60, max: 3000, defaultValue: 600 };
  }
  if (target === "questions") {
    return kind === "daily"
      ? { step: 5, min: 5, max: 200, defaultValue: 20 }
      : kind === "weekly"
        ? { step: 10, min: 10, max: 500, defaultValue: 50 }
        : { step: 20, min: 20, max: 1000, defaultValue: 200 };
  }
  return kind === "daily"
    ? { step: 1, min: 1, max: 4, defaultValue: 1 }
    : kind === "weekly"
      ? { step: 1, min: 1, max: 14, defaultValue: 4 }
      : { step: 1, min: 1, max: 31, defaultValue: 16 };
}

export function clampStepperValue(kind: GoalKind, target: GoalTargetKind, value: number): number {
  const { step, min, max } = goalStepper(kind, target);
  const snapped = Math.round(value / step) * step;
  return Math.min(max, Math.max(min, snapped));
}
