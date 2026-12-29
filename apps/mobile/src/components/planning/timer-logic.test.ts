/** Timer C+ logic: presets/steppers, next phase, finish warnings,
 * prepared-focus divergence, daily minute goal, today sessions. */
import { describe, expect, it } from "vitest";

import type { Goal, GoalProgress, StudySession, TimerState } from "@study-platform/core";

import {
  dailyMinuteGoal,
  finishWarning,
  focusClosesDailyGoal,
  matchingPreset,
  nextPhaseInfo,
  phaseProgress,
  preparedFocusMinutes,
  restartNeedsConfirm,
  selectedIdlePreset,
  stepConfig,
  todaySessions,
} from "./timer-logic";

const CONFIG = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};

function timer(patch: Partial<TimerState> = {}): TimerState {
  return {
    mode: "pomodoro",
    phase: "focus",
    status: "idle",
    subjectId: "s1",
    topicId: "t1",
    config: { ...CONFIG },
    cycle: 1,
    completedFocusCycles: 0,
    sessionStartedAtMs: null,
    phaseStartedAtMs: null,
    phaseAccumulatedMs: 0,
    segmentStartedAtMs: null,
    ...patch,
  };
}

function running(patch: Partial<TimerState> = {}): TimerState {
  const start = 1_000_000;
  return timer({
    status: "running",
    sessionStartedAtMs: start,
    phaseStartedAtMs: start,
    segmentStartedAtMs: start,
    ...patch,
  });
}

function goal(patch: Partial<Goal> & { id: string }): Goal {
  return {
    profileId: "p1",
    kind: "daily",
    targetMinutes: 60,
    targetSessions: null,
    targetQuestions: null,
    subjectId: null,
    startsOn: "2026-12-01",
    endsOn: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "test",
    ...patch,
  } as Goal;
}

function progress(patch: Partial<GoalProgress> = {}): GoalProgress {
  return {
    window: {
      start: new Date("2026-12-29T03:00:00.000Z"),
      end: new Date("2026-12-30T03:00:00.000Z"),
      startKey: "2026-12-29",
      endKeyExclusive: "2026-12-30",
    },
    minutes: 47,
    sessions: 2,
    questions: 0,
    minutesRatio: 47 / 60,
    sessionsRatio: null,
    questionsRatio: null,
    met: false,
    ended: false,
    notStarted: false,
    ...patch,
  };
}

describe("presets and steppers", () => {
  it("steppers clamp to the schema ranges without typing", () => {
    expect(stepConfig(CONFIG, "focusMinutes", 1).focusMinutes).toBe(30);
    expect(stepConfig(CONFIG, "focusMinutes", -1).focusMinutes).toBe(20);
    expect(stepConfig({ ...CONFIG, focusMinutes: 180 }, "focusMinutes", 1).focusMinutes).toBe(180);
    expect(stepConfig({ ...CONFIG, breakMinutes: 1 }, "breakMinutes", -1).breakMinutes).toBe(1);
    expect(stepConfig(CONFIG, "cyclesBeforeLongBreak", 1).cyclesBeforeLongBreak).toBe(5);
  });

  it("matching preset recognizes rhythms and free mode", () => {
    expect(matchingPreset(CONFIG, "pomodoro")).toBe("classic");
    expect(
      matchingPreset(
        {
          ...CONFIG,
          focusMinutes: 50,
          breakMinutes: 10,
          longBreakMinutes: 20,
          cyclesBeforeLongBreak: 2,
        },
        "pomodoro",
      ),
    ).toBe("deep");
    expect(matchingPreset({ ...CONFIG, focusMinutes: 30 }, "pomodoro")).toBeNull();
    expect(matchingPreset(CONFIG, "free")).toBe("free");
  });

  it("idle preset selection reflects the snapshot, prepared selects none", () => {
    expect(selectedIdlePreset(timer())).toBe(25);
    expect(selectedIdlePreset(timer({ config: { ...CONFIG, focusMinutes: 50 } }))).toBe(50);
    expect(selectedIdlePreset(timer({ config: { ...CONFIG, focusMinutes: 12 } }))).toBeNull();
    expect(selectedIdlePreset(timer({ mode: "free" }))).toBe("free");
  });
});

describe("phases and warnings", () => {
  it("next phase is break, long break on the last cycle, then focus", () => {
    expect(nextPhaseInfo(timer())).toEqual({ phase: "break", minutes: 5 });
    expect(nextPhaseInfo(timer({ completedFocusCycles: 3 }))).toEqual({
      phase: "longBreak",
      minutes: 15,
    });
    expect(nextPhaseInfo(timer({ phase: "break" }))).toEqual({ phase: "focus", minutes: 25 });
    expect(nextPhaseInfo(timer({ phase: "longBreak" }))).toEqual({ phase: "focus", minutes: 25 });
  });

  it("phase progress is elapsed fraction, null for free/idle", () => {
    const state = running();
    expect(phaseProgress(state, 1_000_000 + 12.5 * 60_000)).toBeCloseTo(0.5);
    expect(phaseProgress(timer(), 1_000_000)).toBeNull();
    expect(phaseProgress(running({ mode: "free" }), 1_600_000)).toBeNull();
  });

  it("finish warns in break and under 60s, never when it records", () => {
    expect(finishWarning(running({ phase: "break" }), 1_600_000)).toBe("break");
    expect(finishWarning(running({ phase: "longBreak" }), 1_600_000)).toBe("break");
    expect(finishWarning(running(), 1_030_000)).toBe("tooShort");
    expect(finishWarning(running({ mode: "free" }), 1_030_000)).toBe("tooShort");
    expect(finishWarning(running(), 1_120_000)).toBeNull();
    expect(finishWarning(timer(), 1_000_000)).toBeNull();
    // Paused accumulated time counts toward the minute.
    expect(
      finishWarning(timer({ status: "paused", phaseAccumulatedMs: 90_000 }), 2_000_000),
    ).toBeNull();
  });

  it("restart confirms whenever the timer is active", () => {
    expect(restartNeedsConfirm(timer())).toBe(false);
    expect(restartNeedsConfirm(running())).toBe(true);
    expect(restartNeedsConfirm(timer({ status: "paused" }))).toBe(true);
  });

  it("prepared focus divergence is the snapshot differing from saved", () => {
    expect(preparedFocusMinutes(timer({ config: { ...CONFIG, focusMinutes: 12 } }), CONFIG)).toBe(
      12,
    );
    expect(preparedFocusMinutes(timer(), CONFIG)).toBeNull();
  });
});

describe("daily minute goal", () => {
  it("picks the active all-subjects daily minute goal", () => {
    const daily = dailyMinuteGoal(
      [
        goal({ id: "weekly", kind: "weekly", targetMinutes: 300 }),
        goal({ id: "subject", subjectId: "s1", targetMinutes: 30 }),
        goal({ id: "day", targetMinutes: 60 }),
        goal({ id: "questions", targetMinutes: null, targetQuestions: 20 }),
      ],
      {
        weekly: progress({ minutes: 185, minutesRatio: 185 / 300 }),
        subject: progress({ minutes: 25, minutesRatio: 25 / 30 }),
        day: progress(),
        questions: progress({ minutesRatio: null }),
      },
    );
    expect(daily).toMatchObject({ target: 60, value: 47, remaining: 13, met: false });
    expect(daily?.goal.id).toBe("day");
  });

  it("no daily minute goal is null, ended/not-started never frame the ring", () => {
    expect(dailyMinuteGoal([], {})).toBeNull();
    expect(dailyMinuteGoal([goal({ id: "g" })], { g: progress({ ended: true }) })).toBeNull();
    expect(dailyMinuteGoal([goal({ id: "g", kind: "weekly" })], { g: progress() })).toBeNull();
  });

  it("met goal reports closed with no remaining", () => {
    const daily = dailyMinuteGoal([goal({ id: "g" })], {
      g: progress({ minutes: 75, minutesRatio: 1, met: true }),
    });
    expect(daily).toMatchObject({ value: 75, remaining: 0, met: true, ratio: 1 });
  });

  it("this focus closes the goal only when it covers the remainder", () => {
    const daily = dailyMinuteGoal([goal({ id: "g" })], { g: progress() });
    expect(focusClosesDailyGoal(daily, 18.7)).toBe(true);
    expect(focusClosesDailyGoal(daily, 12)).toBe(false);
    expect(focusClosesDailyGoal(null, 25)).toBe(false);
  });
});

describe("today sessions", () => {
  it("filters deleted/other days and sorts chronologically", () => {
    const session = (id: string, startedAt: string, deletedAt: string | null = null) =>
      ({ id, startedAt, deletedAt }) as StudySession;
    const sessions = [
      session("b", "2026-12-29T12:10:00.000Z"),
      session("a", "2026-12-29T11:02:00.000Z"),
      session("old", "2026-12-28T11:02:00.000Z"),
      session("gone", "2026-12-29T13:00:00.000Z", "2026-12-29T14:00:00.000Z"),
    ];
    const keyOf = (s: StudySession) => s.startedAt.slice(0, 10);
    expect(todaySessions(sessions, "2026-12-29", keyOf).map((s) => s.id)).toEqual(["a", "b"]);
  });
});
