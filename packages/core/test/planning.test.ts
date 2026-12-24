import { describe, expect, it } from "vitest";

import {
  advanceTimer,
  agendaInWindow,
  dayWindow,
  dueClass,
  finishTimer,
  goalProgress,
  goalWindow,
  groupAgendaByDay,
  idleTimer,
  localDateKey,
  monthWindow,
  pauseTimer,
  plannedVsStudied,
  resumeTimer,
  sessionTotals,
  startTimer,
  timerElapsedMs,
  timerRemainingMs,
  upcomingPhaseEnds,
  weekWindow,
  zonedTimeToUtc,
  type Goal,
  type StudySession,
  type Task,
} from "../src/index";

const base = {
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
  profileId: "profile-1",
};
const task = (over: Partial<Task>): Task => ({
  ...base,
  id: "t1",
  title: "Estudar",
  description: null,
  subjectId: null,
  topicId: null,
  startsAt: null,
  endsAt: null,
  dueAt: null,
  reminderAt: null,
  priority: "normal",
  status: "pending",
  completedAt: null,
  recurrence: null,
  seriesId: null,
  occurrenceKey: null,
  ...over,
});
const session = (over: Partial<StudySession>): StudySession => ({
  ...base,
  id: "s1",
  subjectId: null,
  topicId: null,
  startedAt: "2026-12-21T13:00:00.000Z",
  endedAt: "2026-12-21T13:25:00.000Z",
  durationSeconds: 1500,
  kind: "pomodoro",
  notes: null,
  ...over,
});

describe("local timezone date math", () => {
  it("buckets instants by local date, not UTC date (Sao Paulo UTC-3)", () => {
    // 01:30 UTC on Dec 22 is still Dec 21 22:30 in Sao Paulo.
    expect(localDateKey(new Date("2026-12-22T01:30:00.000Z"), "America/Sao_Paulo")).toBe(
      "2026-12-21",
    );
    expect(localDateKey(new Date("2026-12-22T01:30:00.000Z"), "UTC")).toBe("2026-12-22");
  });

  it("converts wall time to UTC with the zone offset", () => {
    expect(zonedTimeToUtc("2026-12-21", 19, 0, "America/Sao_Paulo").toISOString()).toBe(
      "2026-12-21T22:00:00.000Z",
    );
  });

  it("handles DST spring-forward and fall-back (America/New_York)", () => {
    // 2026-03-08 clocks jump 02:00 -> 03:00 EDT (UTC-4).
    expect(zonedTimeToUtc("2026-03-08", 1, 30, "America/New_York").toISOString()).toBe(
      "2026-03-08T06:30:00.000Z",
    );
    expect(zonedTimeToUtc("2026-03-08", 3, 30, "America/New_York").toISOString()).toBe(
      "2026-03-08T07:30:00.000Z",
    );
    // That local day is 23 hours long.
    const day = dayWindow("2026-03-08", "America/New_York");
    expect((day.end.getTime() - day.start.getTime()) / 3600000).toBe(23);
    // 2026-11-01 fall-back day is 25 hours.
    const fall = dayWindow("2026-11-01", "America/New_York");
    expect((fall.end.getTime() - fall.start.getTime()) / 3600000).toBe(25);
  });

  it("week window is Monday-Sunday and month window rolls the year", () => {
    // 2026-12-21 is a Monday.
    const week = weekWindow("2026-12-23", "America/Sao_Paulo");
    expect(week.startKey).toBe("2026-12-21");
    expect(week.endKeyExclusive).toBe("2026-12-28");
    const month = monthWindow("2026-12-15", "UTC");
    expect(month.startKey).toBe("2026-12-01");
    expect(month.endKeyExclusive).toBe("2027-01-01");
  });
});

describe("agenda grouping and due classification", () => {
  const tz = "America/Sao_Paulo";
  it("groups by local start day, including near-midnight tasks", () => {
    const late = task({
      id: "late",
      startsAt: "2026-12-22T01:30:00.000Z", // Dec 21 22:30 local
      endsAt: "2026-12-22T02:30:00.000Z",
    });
    const groups = groupAgendaByDay([late, task({ id: "plain" })], tz);
    expect([...groups.keys()]).toEqual(["2026-12-21"]);
    expect(groups.get("2026-12-21")?.[0]?.id).toBe("late");
  });

  it("agendaInWindow respects local day boundaries", () => {
    const inside = task({
      id: "a",
      startsAt: "2026-12-21T22:00:00.000Z",
      endsAt: "2026-12-21T23:00:00.000Z",
    });
    const outside = task({
      id: "b",
      startsAt: "2026-12-22T03:30:00.000Z",
      endsAt: "2026-12-22T04:30:00.000Z",
    });
    const today = dayWindow("2026-12-21", tz);
    expect(agendaInWindow([inside, outside], today).map((t) => t.id)).toEqual(["a"]);
  });

  it("classifies overdue/today/upcoming in local time", () => {
    const now = new Date("2026-12-21T15:00:00.000Z"); // noon local
    expect(dueClass(task({ dueAt: "2026-12-20T22:00:00.000Z" }), now, tz)).toBe("overdue");
    expect(dueClass(task({ dueAt: "2026-12-22T01:00:00.000Z" }), now, tz)).toBe("today");
    expect(dueClass(task({ dueAt: "2026-12-23T15:00:00.000Z" }), now, tz)).toBe("upcoming");
    expect(
      dueClass(
        task({ dueAt: "2026-12-20T22:00:00.000Z", status: "done", completedAt: now.toISOString() }),
        now,
        tz,
      ),
    ).toBe("none");
  });
});

describe("goal progress from real records", () => {
  const tz = "America/Sao_Paulo";
  const now = new Date("2026-12-21T15:00:00.000Z");
  const goal: Goal = {
    ...base,
    id: "g1",
    kind: "daily",
    targetMinutes: 50,
    targetSessions: 2,
    targetQuestions: 10,
    subjectId: "math",
    startsOn: "2026-12-21",
    endsOn: null,
  };

  it("counts only in-window, subject-matching sessions and attempts", () => {
    const sessions = [
      session({ id: "s1", subjectId: "math" }), // 25 min today
      session({
        id: "s2",
        subjectId: "math",
        startedAt: "2026-12-21T18:00:00.000Z",
        endedAt: "2026-12-21T18:25:00.000Z",
      }),
      session({ id: "s3", subjectId: "history" }),
      session({
        id: "s4",
        subjectId: "math",
        startedAt: "2026-12-20T13:00:00.000Z",
        endedAt: "2026-12-20T13:25:00.000Z",
      }),
      session({ id: "s5", subjectId: "math", deletedAt: "2026-12-21T20:00:00.000Z" }),
    ];
    const attempts = Array.from({ length: 10 }, (_, i) => ({
      answeredAt: "2026-12-21T14:00:00.000Z",
      deletedAt: null,
      subjectId: i < 8 ? "math" : "history",
    }));
    const progress = goalProgress(goal, sessions, attempts, now, tz);
    expect(progress.minutes).toBe(50);
    expect(progress.sessions).toBe(2);
    expect(progress.questions).toBe(8);
    expect(progress.minutesRatio).toBe(1);
    expect(progress.met).toBe(false); // questions short
  });

  it("weekly window includes earlier days of the same week", () => {
    const weekly: Goal = {
      ...goal,
      kind: "weekly",
      subjectId: null,
      targetSessions: null,
      targetQuestions: null,
    };
    const monday = session({ startedAt: "2026-12-21T13:00:00.000Z" });
    const wednesday = new Date("2026-12-23T15:00:00.000Z");
    expect(goalProgress(weekly, [monday], [], wednesday, tz).minutes).toBe(25);
    expect(goalWindow("weekly", wednesday, tz).startKey).toBe("2026-12-21");
  });

  it("empty data is honest zeros, not met", () => {
    const progress = goalProgress(goal, [], [], now, tz);
    expect(progress).toMatchObject({ minutes: 0, sessions: 0, questions: 0, met: false });
  });
});

describe("planned vs studied + totals", () => {
  it("sums planned blocks and studied sessions per subject", () => {
    const window = dayWindow("2026-12-21", "America/Sao_Paulo");
    const tasks = [
      task({
        id: "a",
        subjectId: "math",
        startsAt: "2026-12-21T22:00:00.000Z",
        endsAt: "2026-12-21T23:00:00.000Z",
      }),
      task({
        id: "b",
        subjectId: null,
        startsAt: "2026-12-21T15:00:00.000Z",
        endsAt: "2026-12-21T15:30:00.000Z",
      }),
    ];
    const sessions = [session({ subjectId: "math" })];
    const rows = plannedVsStudied(tasks, sessions, window);
    expect(rows.find((r) => r.subjectId === "math")).toMatchObject({
      plannedMinutes: 60,
      studiedMinutes: 25,
      sessions: 1,
    });
    expect(sessionTotals(sessions, window)).toEqual({ seconds: 1500, minutes: 25, sessions: 1 });
  });
});

describe("timer state machine", () => {
  const config = {
    focusMinutes: 25,
    breakMinutes: 5,
    longBreakMinutes: 15,
    cyclesBeforeLongBreak: 2,
  };
  const t0 = Date.parse("2026-12-21T13:00:00.000Z");

  it("free timer pause/resume math excludes paused time", () => {
    let state = startTimer(idleTimer("free"), t0);
    state = pauseTimer(state, t0 + 10 * 60000);
    expect(timerElapsedMs(state, t0 + 60 * 60000)).toBe(10 * 60000);
    state = resumeTimer(state, t0 + 60 * 60000);
    expect(timerElapsedMs(state, t0 + 65 * 60000)).toBe(15 * 60000);
    const finished = finishTimer(state, t0 + 65 * 60000);
    expect(finished.session).toMatchObject({ durationSeconds: 900, kind: "free" });
    expect(finished.state.status).toBe("idle");
  });

  it("pomodoro phase transitions: focus -> break -> focus -> long break", () => {
    let state = startTimer(idleTimer("pomodoro", config), t0);
    expect(timerRemainingMs(state, t0)).toBe(25 * 60000);
    let result = advanceTimer(state, t0 + 25 * 60000);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ phase: "focus", durationSeconds: 1500 });
    expect(result.state.phase).toBe("break");
    result = advanceTimer(result.state, t0 + 30 * 60000);
    expect(result.state.phase).toBe("focus");
    expect(result.state.cycle).toBe(2);
    result = advanceTimer(result.state, t0 + 55 * 60000);
    expect(result.state.phase).toBe("longBreak"); // 2 cycles done
    expect(result.state.completedFocusCycles).toBe(2);
    state = result.state;
    expect(timerRemainingMs(state, t0 + 55 * 60000)).toBe(15 * 60000);
  });

  it("advance after long backgrounding emits every completed phase with real boundaries", () => {
    const state = startTimer(idleTimer("pomodoro", config), t0);
    // 25 focus + 5 break + 25 focus + 15 long break + 10 into focus = 80 min
    const result = advanceTimer(state, t0 + 80 * 60000);
    expect(result.events.map((e) => e.phase)).toEqual(["focus", "break", "focus", "longBreak"]);
    expect(result.events[0]?.endedAtMs).toBe(t0 + 25 * 60000);
    expect(result.state.phase).toBe("focus");
    expect(timerElapsedMs(result.state, t0 + 80 * 60000)).toBe(10 * 60000);
  });

  it("paused pomodoro does not advance", () => {
    let state = startTimer(idleTimer("pomodoro", config), t0);
    state = pauseTimer(state, t0 + 10 * 60000);
    const result = advanceTimer(state, t0 + 500 * 60000);
    expect(result.events).toHaveLength(0);
    expect(timerRemainingMs(result.state, t0 + 500 * 60000)).toBe(15 * 60000);
  });

  it("finish mid-focus records partial >= 1 min; sub-minute and break record nothing", () => {
    const focus = startTimer(idleTimer("pomodoro", config), t0);
    expect(finishTimer(focus, t0 + 12 * 60000).session).toMatchObject({ durationSeconds: 720 });
    expect(finishTimer(focus, t0 + 30_000).session).toBeNull();
    const inBreak = advanceTimer(focus, t0 + 26 * 60000).state;
    expect(finishTimer(inBreak, t0 + 27 * 60000).session).toBeNull();
  });

  it("upcomingPhaseEnds projects future boundaries for notifications", () => {
    const state = startTimer(idleTimer("pomodoro", config), t0);
    const ends = upcomingPhaseEnds(state, 3);
    expect(ends.map((e) => e.phase)).toEqual(["focus", "break", "focus"]);
    expect(ends[0]?.endsAtMs).toBe(t0 + 25 * 60000);
    expect(ends[1]?.endsAtMs).toBe(t0 + 30 * 60000);
    expect(upcomingPhaseEnds(idleTimer("free"), 3)).toEqual([]);
  });
});
