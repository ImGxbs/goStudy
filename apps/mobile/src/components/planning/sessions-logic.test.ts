/** Sessões C logic: heatmap, day grouping, readable duration. */
import { describe, expect, it } from "vitest";

import type { StudySession } from "@study-platform/core";

import {
  buildHeatmap,
  bySubjectWeek,
  clampManualMinutes,
  groupByDayDesc,
  heatmapStartKey,
  intensityLevel,
  mondayOfWeek,
  olderSessions,
  readableDuration,
  repeatFocusMinutes,
  sessionsOfDay,
  shiftTime,
  summarize,
  weekDays,
} from "./sessions-logic";

// 2026-12-29 is a Tuesday; its week starts Monday 2026-12-28.
const TODAY = "2026-12-29";
const dayKeyOf = (session: StudySession) => session.startedAt.slice(0, 10);

function session(
  id: string,
  dateKey: string,
  minutes: number,
  patch: Partial<StudySession> = {},
): StudySession {
  const startedAt = `${dateKey}T12:00:00.000Z`;
  return {
    id,
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
    durationSeconds: minutes * 60,
    kind: "pomodoro",
    notes: null,
    createdAt: startedAt,
    updatedAt: startedAt,
    deletedAt: null,
    originDeviceId: "test",
    ...patch,
  } as StudySession;
}

describe("readableDuration", () => {
  it("reads like a person, never raw minutes over an hour", () => {
    expect(readableDuration(47 * 60)).toBe("47 min");
    expect(readableDuration(65 * 60)).toBe("1h05");
    expect(readableDuration(192 * 60)).toBe("3h12");
    expect(readableDuration(120 * 60)).toBe("2h");
    expect(readableDuration(60)).toBe("1 min");
  });

  it("a sub-minute session shows seconds, never 0 min", () => {
    expect(readableDuration(20)).toBe("20 s");
    expect(readableDuration(0)).toBe("0 s");
    expect(readableDuration(59)).toBe("59 s");
  });
});

describe("intensityLevel", () => {
  it("fixed honest thresholds", () => {
    expect(intensityLevel(0)).toBe(0);
    expect(intensityLevel(20)).toBe(1);
    expect(intensityLevel(14 * 60)).toBe(1);
    expect(intensityLevel(15 * 60)).toBe(2);
    expect(intensityLevel(29 * 60)).toBe(2);
    expect(intensityLevel(30 * 60)).toBe(3);
    expect(intensityLevel(59 * 60)).toBe(3);
    expect(intensityLevel(60 * 60)).toBe(4);
    expect(intensityLevel(300 * 60)).toBe(4);
  });
});

describe("buildHeatmap", () => {
  it("35 Monday-aligned cells ending in the current week", () => {
    expect(mondayOfWeek(TODAY)).toBe("2026-12-28");
    expect(heatmapStartKey(TODAY)).toBe("2026-11-30");
    const cells = buildHeatmap([], TODAY, dayKeyOf);
    expect(cells).toHaveLength(35);
    expect(cells[0]?.dateKey).toBe("2026-11-30");
    expect(cells[34]?.dateKey).toBe("2027-01-03");
    expect(cells.filter((cell) => cell.isToday)).toHaveLength(1);
    expect(cells.find((cell) => cell.isToday)?.dateKey).toBe(TODAY);
    // Wed–Sun of this week are future, honest and unpainted.
    expect(cells.filter((cell) => cell.isFuture).map((cell) => cell.dateKey)).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("paints real minutes per day and ignores deleted/future/old", () => {
    const cells = buildHeatmap(
      [
        session("a", TODAY, 25),
        session("b", TODAY, 22),
        session("c", "2026-12-28", 90),
        session("d", "2026-12-30", 90), // future: not constancy yet
        session("e", "2026-11-01", 90), // before the window
        session("f", TODAY, 90, { deletedAt: "2026-12-29T13:00:00.000Z" }),
      ],
      TODAY,
      dayKeyOf,
    );
    const today = cells.find((cell) => cell.isToday);
    expect(today).toMatchObject({ seconds: 47 * 60, sessions: 2, level: 3 });
    expect(cells.find((cell) => cell.dateKey === "2026-12-28")).toMatchObject({
      seconds: 90 * 60,
      level: 4,
    });
    expect(cells.find((cell) => cell.dateKey === "2026-12-30")?.seconds).toBe(0);
    expect(cells.reduce((sum, cell) => sum + cell.seconds, 0)).toBe(137 * 60);
  });

  it("empty history is an honest empty grid, today still present", () => {
    const cells = buildHeatmap([], TODAY, dayKeyOf);
    expect(cells.every((cell) => cell.level === 0 && cell.sessions === 0)).toBe(true);
    expect(cells.some((cell) => cell.isToday)).toBe(true);
  });
});

describe("day grouping and summaries", () => {
  const sessions = [
    session("late", TODAY, 25, { startedAt: "2026-12-29T19:10:00.000Z" }),
    session("early", TODAY, 22, { startedAt: "2026-12-29T08:02:00.000Z" }),
    session("yesterday", "2026-12-28", 55),
    session("old", "2026-10-05", 30),
  ];

  it("sessionsOfDay is chronological", () => {
    expect(sessionsOfDay(sessions, TODAY, dayKeyOf).map((entry) => entry.id)).toEqual([
      "early",
      "late",
    ]);
    expect(sessionsOfDay(sessions, "2026-12-27", dayKeyOf)).toEqual([]);
  });

  it("summarize counts distinct days", () => {
    expect(summarize(sessions, dayKeyOf)).toEqual({
      seconds: 132 * 60,
      sessions: 4,
      days: 3,
    });
    expect(summarize([], dayKeyOf)).toEqual({ seconds: 0, sessions: 0, days: 0 });
  });

  it("olderSessions keeps pre-window history reachable", () => {
    expect(olderSessions(sessions, TODAY, dayKeyOf).map((entry) => entry.id)).toEqual(["old"]);
  });

  it("groupByDayDesc: newest day first, chronological inside", () => {
    const groups = groupByDayDesc(sessions, dayKeyOf);
    expect(groups.map((group) => group.dateKey)).toEqual([TODAY, "2026-12-28", "2026-10-05"]);
    expect(groups[0]?.seconds).toBe(47 * 60);
    expect(groups[0]?.sessions.map((entry) => entry.id)).toEqual(["early", "late"]);
  });

  it("weekDays covers Mon–Sun with future marked", () => {
    const days = weekDays(sessions, TODAY, dayKeyOf);
    expect(days.map((day) => day.dateKey)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(days[0]).toMatchObject({ seconds: 55 * 60, sessions: 1, isFuture: false });
    expect(days[1]).toMatchObject({ seconds: 47 * 60, sessions: 2, isToday: true });
    expect(days[2]?.isFuture).toBe(true);
  });
});

describe("bySubjectWeek", () => {
  it("exact studied seconds beside planned, plan-only rows kept", () => {
    const rows = bySubjectWeek(
      [
        session("a", TODAY, 25),
        session("b", "2026-12-28", 30, { durationSeconds: 30 * 60 + 40 }),
        session("c", TODAY, 22, { subjectId: null }),
        session("d", "2026-12-20", 90), // last week: excluded
      ],
      [
        { subjectId: "s1", plannedMinutes: 100, plannedBlocks: 2, studiedMinutes: 55, sessions: 2 },
        { subjectId: "s2", plannedMinutes: 40, plannedBlocks: 1, studiedMinutes: 0, sessions: 0 },
      ],
      TODAY,
      dayKeyOf,
    );
    expect(rows.map((row) => row.subjectId)).toEqual(["s1", "s2", null]);
    expect(rows[0]).toMatchObject({
      studiedSeconds: 55 * 60 + 40,
      sessions: 2,
      plannedMinutes: 100,
    });
    expect(rows[1]).toMatchObject({ studiedSeconds: 0, plannedMinutes: 40 });
    expect(rows[2]).toMatchObject({ studiedSeconds: 22 * 60, plannedMinutes: 0 });
  });
});

describe("manual entry helpers", () => {
  it("clampManualMinutes bounds the stepper", () => {
    expect(clampManualMinutes(1)).toBe(5);
    expect(clampManualMinutes(25)).toBe(25);
    expect(clampManualMinutes(999)).toBe(480);
  });

  it("shiftTime steps inside the day, never wraps the date", () => {
    expect(shiftTime("09:10", 15)).toBe("09:25");
    expect(shiftTime("09:10", -15)).toBe("08:55");
    expect(shiftTime("00:05", -15)).toBe("00:00");
    expect(shiftTime("23:50", 15)).toBe("23:59");
    expect(shiftTime("bad", 15)).toBe("bad");
  });

  it("repeatFocusMinutes mirrors the session inside config bounds", () => {
    expect(repeatFocusMinutes(session("a", TODAY, 25))).toBe(25);
    expect(repeatFocusMinutes(session("b", TODAY, 300))).toBe(180);
    expect(repeatFocusMinutes(session("c", TODAY, 0, { durationSeconds: 20 }))).toBe(1);
  });
});
