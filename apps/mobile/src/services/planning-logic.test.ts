import { describe, expect, it } from "vitest";

import { idleTimer, startTimer, type Task } from "@study-platform/core";

import {
  desiredTaskNotifications,
  desiredTimerNotifications,
  formatClock,
  isoToLocalInputs,
  localInputToIso,
  parsePomodoroConfig,
  reminderAtFor,
  reminderOffsetFor,
  syncNotifications,
  type DesiredNotification,
  type NotificationPort,
} from "./planning-logic";

const baseTask: Task = {
  id: "task-1",
  profileId: "p1",
  title: "Revisar funções",
  description: null,
  subjectId: null,
  topicId: null,
  startsAt: "2026-12-21T22:00:00.000Z",
  endsAt: "2026-12-21T23:00:00.000Z",
  dueAt: null,
  reminderAt: "2026-12-21T21:45:00.000Z",
  priority: "normal",
  status: "pending",
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
  deletedAt: null,
  originDeviceId: "d1",
  completedAt: null,
  recurrence: null,
  seriesId: null,
  occurrenceKey: null,
};

describe("local date/time inputs", () => {
  it("converts local wall time to UTC ISO and back (Sao Paulo)", () => {
    const iso = localInputToIso("2026-12-21", "19:00", "America/Sao_Paulo");
    expect(iso).toBe("2026-12-21T22:00:00.000Z");
    expect(isoToLocalInputs(iso as string, "America/Sao_Paulo")).toEqual({
      dateKey: "2026-12-21",
      time: "19:00",
    });
  });

  it("rejects invalid dates and times", () => {
    expect(localInputToIso("2026-02-30", "19:00", "UTC")).toBeNull();
    expect(localInputToIso("21/12/2026", "19:00", "UTC")).toBeNull();
    expect(localInputToIso("2026-12-21", "24:00", "UTC")).toBeNull();
    expect(localInputToIso("2026-12-21", "7pm", "UTC")).toBeNull();
  });

  it("formats the timer clock", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(25 * 60000)).toBe("25:00");
    expect(formatClock(3661000)).toBe("1:01:01");
  });

  it("validates pomodoro config bounds", () => {
    expect(
      parsePomodoroConfig({ focus: "25", breakMinutes: "5", longBreak: "15", cycles: "4" }),
    ).toEqual({
      focusMinutes: 25,
      breakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
    });
    expect(
      parsePomodoroConfig({ focus: "0", breakMinutes: "5", longBreak: "15", cycles: "4" }),
    ).toBeNull();
    expect(
      parsePomodoroConfig({ focus: "abc", breakMinutes: "5", longBreak: "15", cycles: "4" }),
    ).toBeNull();
  });
});

describe("reminders", () => {
  it("computes reminder instants from offsets and recovers the offset", () => {
    expect(reminderAtFor(baseTask.startsAt, "15m")).toBe("2026-12-21T21:45:00.000Z");
    expect(reminderAtFor(baseTask.startsAt, "none")).toBeNull();
    expect(reminderAtFor(null, "1h")).toBeNull();
    expect(reminderOffsetFor(baseTask)).toBe("15m");
    expect(reminderOffsetFor({ ...baseTask, reminderAt: null })).toBe("none");
  });

  it("desired task notifications skip done/deleted/past reminders", () => {
    const now = Date.parse("2026-12-21T12:00:00.000Z");
    const desired = desiredTaskNotifications(
      [
        baseTask,
        { ...baseTask, id: "done", status: "done", completedAt: "2026-12-21T11:00:00.000Z" },
        { ...baseTask, id: "past", reminderAt: "2026-12-21T11:00:00.000Z" },
        { ...baseTask, id: "deleted", deletedAt: "2026-12-21T11:00:00.000Z" },
      ],
      now,
      { title: "Lembrete" },
    );
    expect(desired).toHaveLength(1);
    expect(desired[0]).toMatchObject({ identifier: "task-task-1", body: "Revisar funções" });
  });

  it("desired timer notifications project phase ends", () => {
    const t0 = Date.parse("2026-12-21T13:00:00.000Z");
    const state = startTimer(idleTimer("pomodoro"), t0);
    const desired = desiredTimerNotifications(state, {
      focusDoneTitle: "Foco",
      focusDoneBody: "Pausa",
      breakDoneTitle: "Pausa",
      breakDoneBody: "Foco",
    });
    expect(desired[0]).toMatchObject({ identifier: "timer-phase-0", fireAtMs: t0 + 25 * 60000 });
    expect(desired[1]?.fireAtMs).toBe(t0 + 30 * 60000);
    expect(desired.length).toBeLessThanOrEqual(8);
  });
});

describe("notification sync (mocked port)", () => {
  function mockPort(existing: string[]) {
    const scheduled = new Map<string, DesiredNotification>();
    const cancelled: string[] = [];
    const port: NotificationPort = {
      schedule: async (n) => {
        scheduled.set(n.identifier, n);
      },
      cancel: async (id) => {
        cancelled.push(id);
      },
      scheduledIdentifiers: async () => existing,
    };
    return { port, scheduled, cancelled };
  }

  it("schedules desired, cancels stale managed, leaves others alone", async () => {
    const { port, scheduled, cancelled } = mockPort(["task-old", "task-task-1", "other-app"]);
    const desired: DesiredNotification[] = [
      { identifier: "task-task-1", title: "Lembrete", body: "Revisar", fireAtMs: 123 },
    ];
    const result = await syncNotifications(port, desired, "task-");
    expect(result).toEqual({ scheduled: 1, cancelled: 1 });
    expect(cancelled).toEqual(["task-old"]);
    expect(scheduled.get("task-task-1")?.body).toBe("Revisar");
  });

  it("empty desired cancels all managed (delete/complete/pause flow)", async () => {
    const { port, cancelled } = mockPort(["timer-phase-0", "timer-phase-1", "task-x"]);
    await syncNotifications(port, [], "timer-phase-");
    expect(cancelled).toEqual(["timer-phase-0", "timer-phase-1"]);
  });
});
