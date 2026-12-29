/**
 * Timer C+ logic (Gabriel approved the improved C sketch,
 * 2026-12-29): the day as frame, the clock as protagonist.
 * Pure presentation decisions only — the timer engine, session
 * recording and phase notifications in core/planning-service are
 * untouched. Everything here derives from real timer state,
 * saved config, goals and sessions already loaded by the screen.
 */
import {
  timerElapsedMs,
  type Goal,
  type GoalProgress,
  type PomodoroConfig,
  type StudySession,
  type TimerState,
} from "@study-platform/core";

/* Presets ---------------------------------------------------------- */

export type TimerPresetId = "short" | "classic" | "deep" | "free";

/** Idle hero presets: selecting only chooses; the fixed bar starts. */
export const IDLE_PRESET_MINUTES = [15, 25, 50] as const;

/** Drawer rhythm presets (focus · break · long break · cycles). */
export const CONFIG_PRESETS: Record<
  Exclude<TimerPresetId, "free">,
  { focusMinutes: number; config: PomodoroConfig }
> = {
  short: {
    focusMinutes: 15,
    config: { focusMinutes: 15, breakMinutes: 3, longBreakMinutes: 10, cyclesBeforeLongBreak: 4 },
  },
  classic: {
    focusMinutes: 25,
    config: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 4 },
  },
  deep: {
    focusMinutes: 50,
    config: { focusMinutes: 50, breakMinutes: 10, longBreakMinutes: 20, cyclesBeforeLongBreak: 2 },
  },
};

export type ConfigField = keyof PomodoroConfig;

/** Stepper ranges mirror PomodoroConfigSchema; no typed numbers. */
export const CONFIG_STEPPERS: Record<ConfigField, { min: number; max: number; step: number }> = {
  focusMinutes: { min: 1, max: 180, step: 5 },
  breakMinutes: { min: 1, max: 60, step: 1 },
  longBreakMinutes: { min: 1, max: 120, step: 5 },
  cyclesBeforeLongBreak: { min: 1, max: 12, step: 1 },
};

export function stepConfig(
  config: PomodoroConfig,
  field: ConfigField,
  direction: 1 | -1,
): PomodoroConfig {
  const { min, max, step } = CONFIG_STEPPERS[field];
  const value = Math.min(max, Math.max(min, config[field] + direction * step));
  return { ...config, [field]: value };
}

/** Which drawer preset the draft matches, if any (free = mode). */
export function matchingPreset(
  config: PomodoroConfig,
  mode: TimerState["mode"],
): TimerPresetId | null {
  if (mode === "free") return "free";
  for (const id of ["short", "classic", "deep"] as const) {
    const preset = CONFIG_PRESETS[id].config;
    if (
      preset.focusMinutes === config.focusMinutes &&
      preset.breakMinutes === config.breakMinutes &&
      preset.longBreakMinutes === config.longBreakMinutes &&
      preset.cyclesBeforeLongBreak === config.cyclesBeforeLongBreak
    ) {
      return id;
    }
  }
  return null;
}

/**
 * Idle preset selection state: a minute preset is selected only
 * when the idle snapshot actually carries that focus length in
 * Pomodoro mode. A meta-prepared 12 min selects nothing — the
 * hero explains it instead of pretending a preset is active.
 */
export function selectedIdlePreset(timer: TimerState): number | "free" | null {
  if (timer.mode === "free") return "free";
  return (IDLE_PRESET_MINUTES as readonly number[]).includes(timer.config.focusMinutes)
    ? timer.config.focusMinutes
    : null;
}

/* Phases ----------------------------------------------------------- */

export interface NextPhaseInfo {
  phase: "focus" | "break" | "longBreak";
  minutes: number;
}

/** What comes after the current phase, from the timer snapshot. */
export function nextPhaseInfo(timer: TimerState): NextPhaseInfo {
  if (timer.phase !== "focus") {
    return { phase: "focus", minutes: timer.config.focusMinutes };
  }
  const completed = timer.completedFocusCycles + 1;
  const long = completed % timer.config.cyclesBeforeLongBreak === 0;
  return long
    ? { phase: "longBreak", minutes: timer.config.longBreakMinutes }
    : { phase: "break", minutes: timer.config.breakMinutes };
}

/** 0..1 through the current Pomodoro phase; null for free/idle. */
export function phaseProgress(timer: TimerState, nowMs: number): number | null {
  if (timer.mode === "free" || timer.status === "idle") return null;
  const totalMinutes =
    timer.phase === "focus"
      ? timer.config.focusMinutes
      : timer.phase === "break"
        ? timer.config.breakMinutes
        : timer.config.longBreakMinutes;
  if (totalMinutes <= 0) return null;
  const fraction = timerElapsedMs(timer, nowMs) / (totalMinutes * 60_000);
  return Math.min(1, Math.max(0, fraction));
}

/**
 * Why finishing right now would record nothing new, so the UI
 * warns BEFORE instead of silently discarding (diagnosis #7):
 * during a break the focus was already recorded at phase end;
 * under 60 s the engine discards the fragment. Null = finishing
 * records a session.
 */
export function finishWarning(timer: TimerState, nowMs: number): "break" | "tooShort" | null {
  if (timer.status === "idle") return null;
  if (timer.mode === "pomodoro" && timer.phase !== "focus") return "break";
  return timerElapsedMs(timer, nowMs) < 60_000 ? "tooShort" : null;
}

/** Restarting discards elapsed time: always confirm when active. */
export function restartNeedsConfirm(timer: TimerState): boolean {
  return timer.status !== "idle";
}

/**
 * A focus prepared by Metas/Agenda carries a one-off snapshot
 * that differs from the saved config (diagnosis #9). Returns its
 * minutes so the hero can say "foco de X min da sua meta"
 * instead of diverging from the drawer in silence.
 */
export function preparedFocusMinutes(
  timer: TimerState,
  savedConfig: PomodoroConfig,
): number | null {
  return timer.config.focusMinutes !== savedConfig.focusMinutes ? timer.config.focusMinutes : null;
}

/* Daily minute goal -------------------------------------------------- */

export interface DailyMinuteGoal {
  goal: Goal;
  target: number;
  /** Minutes counted toward this goal today (subject-filtered). */
  value: number;
  remaining: number;
  met: boolean;
  ratio: number;
}

/**
 * The daily minute goal framing the hero ring, when one exists:
 * an active daily goal with a minute target. A goal for all
 * subjects wins over a subject-specific one (the ring is the
 * day); among equals, the closest to closing. Null is honest:
 * no goal, no invented fraction.
 */
export function dailyMinuteGoal(
  goals: readonly Goal[],
  progress: Record<string, GoalProgress>,
): DailyMinuteGoal | null {
  const candidates = goals
    .filter((goal) => goal.kind === "daily" && goal.targetMinutes !== null)
    .map((goal) => ({ goal, entry: progress[goal.id] }))
    .filter(
      (candidate): candidate is { goal: Goal; entry: GoalProgress } =>
        candidate.entry !== undefined && !candidate.entry.ended && !candidate.entry.notStarted,
    )
    .sort((a, b) => {
      const subjectRank = (goal: Goal) => (goal.subjectId === null ? 0 : 1);
      if (subjectRank(a.goal) !== subjectRank(b.goal)) {
        return subjectRank(a.goal) - subjectRank(b.goal);
      }
      return (b.entry.minutesRatio ?? 0) - (a.entry.minutesRatio ?? 0);
    });
  const chosen = candidates[0];
  if (!chosen || chosen.goal.targetMinutes === null) return null;
  const target = chosen.goal.targetMinutes;
  const value = chosen.entry.minutes;
  return {
    goal: chosen.goal,
    target,
    value,
    remaining: Math.max(0, target - value),
    met: value >= target,
    ratio: Math.min(1, value / target),
  };
}

/** True when finishing this focus closes the daily minute goal. */
export function focusClosesDailyGoal(
  daily: DailyMinuteGoal | null,
  focusMinutesRemaining: number,
): boolean {
  if (!daily || daily.met) return false;
  return daily.value + Math.ceil(Math.max(0, focusMinutesRemaining)) >= daily.target;
}

/* Today sessions ----------------------------------------------------- */

/**
 * Today's sessions for the "Hoje até aqui" line, chronological.
 * `todayKeyOf` resolves a session's local date key (the caller
 * owns the time zone); deleted sessions never count.
 */
export function todaySessions(
  sessions: readonly StudySession[],
  todayKey: string,
  todayKeyOf: (session: StudySession) => string,
): StudySession[] {
  return sessions
    .filter((session) => !session.deletedAt && todayKeyOf(session) === todayKey)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
