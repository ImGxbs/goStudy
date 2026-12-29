/** Metas A+ logic: hero rule, ready-goal complement, stepper. */
import { describe, expect, it } from "vitest";

import type { Goal, GoalProgress } from "@study-platform/core";

import {
  buildGoalEntries,
  clampStepperValue,
  heroGoalEntry,
  readyGoalOwned,
  READY_GOALS,
  suggestedReadyGoal,
} from "./goals-logic";

function goal(patch: Partial<Goal> & { id: string }): Goal {
  return {
    profileId: "p1",
    kind: "daily",
    targetMinutes: 45,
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
    minutes: 33,
    sessions: 1,
    questions: 0,
    minutesRatio: 33 / 45,
    sessionsRatio: null,
    questionsRatio: null,
    met: false,
    ended: false,
    notStarted: false,
    ...patch,
  };
}

describe("heroGoalEntry", () => {
  it("picks highest % among today's open goals, never a met one", () => {
    const entries = buildGoalEntries(
      [
        goal({ id: "g1" }),
        goal({ id: "g2", targetMinutes: null, targetQuestions: 20, subjectId: "s1" }),
        goal({ id: "g3", kind: "weekly", targetMinutes: 300 }),
      ],
      {
        g1: progress(),
        g2: progress({ questions: 20, minutesRatio: null, questionsRatio: 1, met: true }),
        g3: progress({ minutes: 290, minutesRatio: 290 / 300 }),
      },
    );
    expect(heroGoalEntry(entries)?.goal.id).toBe("g1");
    expect(heroGoalEntry(entries)?.primary.remaining).toBe(12);
  });

  it("falls to the week, then the month, skipping ended/not-started", () => {
    const entries = buildGoalEntries(
      [
        goal({ id: "g1", kind: "weekly", targetMinutes: 300 }),
        goal({ id: "g2", kind: "monthly", targetMinutes: null, targetSessions: 16 }),
        goal({ id: "g3", kind: "weekly", targetMinutes: 60 }),
      ],
      {
        g1: progress({ minutes: 185, minutesRatio: 185 / 300 }),
        g2: progress({ sessions: 12, minutesRatio: null, sessionsRatio: 12 / 16 }),
        g3: progress({ minutes: 59, minutesRatio: 59 / 60, ended: true }),
      },
    );
    expect(heroGoalEntry(entries)?.goal.id).toBe("g1");
    expect(entries.find((entry) => entry.goal.id === "g1")?.deadlineKey).toBe("2026-12-29");
  });

  it("multi-target ratio is the bottleneck; primary is closest unmet", () => {
    const entries = buildGoalEntries([goal({ id: "g1", targetSessions: 2, targetQuestions: 20 })], {
      g1: progress({
        minutes: 45,
        minutesRatio: 1,
        sessions: 1,
        sessionsRatio: 0.5,
        questions: 18,
        questionsRatio: 0.9,
      }),
    });
    expect(entries[0]?.ratio).toBe(0.5);
    expect(entries[0]?.primary.kind).toBe("questions");
    expect(entries[0]?.primary.remaining).toBe(2);
  });
});

describe("ready goals", () => {
  it("owned only on exact period+targets+subject match", () => {
    const weekly = READY_GOALS[1] as (typeof READY_GOALS)[number];
    expect(readyGoalOwned(weekly, [goal({ id: "g1", kind: "weekly", targetMinutes: 300 })])).toBe(
      true,
    );
    expect(
      readyGoalOwned(weekly, [
        goal({ id: "g1", kind: "weekly", targetMinutes: 300, subjectId: "s1" }),
      ]),
    ).toBe(false);
  });

  it("suggestion complements: prefers a missing period, never duplicates", () => {
    // Has daily minutes + daily questions + weekly minutes (sketch
    // screen 1): suggestion is 4 sessions/week.
    const goals = [
      goal({ id: "g1" }),
      goal({ id: "g2", targetMinutes: null, targetQuestions: 20 }),
      goal({ id: "g3", kind: "weekly", targetMinutes: 300 }),
      goal({ id: "g4", kind: "monthly", targetMinutes: null, targetSessions: 16 }),
    ];
    expect(suggestedReadyGoal(goals)?.id).toBe("weeklySessions4");
    // Only daily: weekly 300 comes before more daily.
    expect(suggestedReadyGoal([goal({ id: "g1", targetMinutes: 30 })])?.id).toBe(
      "weeklyMinutes300",
    );
    // Everything owned: no tile.
    const all = READY_GOALS.map((ready, index) => goal({ id: `g${index}`, ...ready.input }));
    expect(suggestedReadyGoal(all)).toBeNull();
  });
});

describe("stepper", () => {
  it("snaps and clamps without typed numbers", () => {
    expect(clampStepperValue("weekly", "minutes", 310)).toBe(300);
    expect(clampStepperValue("daily", "minutes", 2)).toBe(5);
    expect(clampStepperValue("daily", "questions", 999)).toBe(200);
    expect(clampStepperValue("monthly", "sessions", 16)).toBe(16);
  });
});
