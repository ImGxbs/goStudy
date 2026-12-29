/** Lembretes C logic: queue grouping, day line, trigger parsing. */
import { describe, expect, it } from "vitest";

import type { Task } from "@study-platform/core";

import { parseScheduledTriggerMs } from "../../services/planning-logic";
import {
  buildReminderEntries,
  dayLinePoints,
  dayOffsetOf,
  groupReminders,
  reminderSourceOf,
  remindersLayout,
  schoolBandToday,
  taskIdOfReminder,
  untilParts,
  type ScheduledReminder,
} from "./reminders-logic";

// 2026-12-29 15:25 in America/Sao_Paulo (Tuesday), the sketch's day.
const NOW = Date.parse("2026-12-29T18:25:00.000Z");
const TZ = "America/Sao_Paulo";

function task(patch: Partial<Task> = {}): Task {
  return {
    id: "t1",
    profileId: "p1",
    title: "Revisar Funções",
    description: null,
    subjectId: null,
    topicId: null,
    status: "pending",
    priority: "normal",
    startsAt: "2026-12-29T22:00:00.000Z", // 19:00 local
    endsAt: "2026-12-29T23:00:00.000Z",
    dueAt: null,
    reminderAt: "2026-12-29T21:45:00.000Z", // 18:45 local
    completedAt: null,
    recurrence: null,
    seriesId: null,
    occurrenceKey: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "test",
    ...patch,
  } as Task;
}

const SCHEDULED: ScheduledReminder[] = [
  {
    identifier: "task-t1",
    title: "Lembrete de estudo",
    body: "Revisar Funções",
    fireAtMs: Date.parse("2026-12-29T21:45:00.000Z"),
  },
  {
    identifier: "retention-2026-12-30",
    title: "Um momento para você",
    body: "Quando quiser, sem pressa.",
    fireAtMs: Date.parse("2026-12-30T22:30:00.000Z"), // amanhã 19:30
  },
  {
    identifier: "calendar-enem-2027",
    title: "Prazo chegando",
    body: "Inscrição do edital em 3 dias",
    fireAtMs: Date.parse("2027-01-02T12:00:00.000Z"), // sáb 09:00
  },
  {
    identifier: "task-t1@2027-01-04",
    title: "Lembrete de estudo",
    body: "Revisar Funções",
    fireAtMs: Date.parse("2027-01-04T21:45:00.000Z"), // seg 18:45
  },
];

describe("parseScheduledTriggerMs", () => {
  it("reads the Android date-trigger shape", () => {
    expect(parseScheduledTriggerMs({ type: "date", value: NOW, repeats: false })).toBe(NOW);
  });
  it("accepts defensive shapes and rejects the unknown", () => {
    expect(parseScheduledTriggerMs(NOW)).toBe(NOW);
    expect(parseScheduledTriggerMs({ date: NOW })).toBe(NOW);
    expect(parseScheduledTriggerMs({ type: "calendar", hour: 19 })).toBeNull();
    expect(parseScheduledTriggerMs(null)).toBeNull();
    expect(parseScheduledTriggerMs("amanha")).toBeNull();
  });
});

describe("sources", () => {
  it("classifies the four engine sources", () => {
    expect(reminderSourceOf("task-abc")).toBe("task");
    expect(reminderSourceOf("retention-2026-12-30")).toBe("convite");
    expect(reminderSourceOf("calendar-x")).toBe("deadline");
    expect(reminderSourceOf("timer-phase-0")).toBe("pomodoro");
    expect(reminderSourceOf("test-1")).toBe("other");
  });
  it("recovers the master task id from occurrences", () => {
    expect(taskIdOfReminder("task-t1")).toBe("t1");
    expect(taskIdOfReminder("task-t1@2027-01-04")).toBe("t1");
    expect(taskIdOfReminder("retention-2026-12-30")).toBeNull();
  });
});

describe("buildReminderEntries + groupReminders", () => {
  it("matches the sketch: 1 today, 3 upcoming, 4 in 14 days", () => {
    const entries = buildReminderEntries(SCHEDULED, [task()], NOW, TZ);
    const groups = groupReminders(entries, NOW, TZ);
    expect(groups.today).toHaveLength(1);
    expect(groups.upcoming).toHaveLength(3);
    expect(groups.within14Days).toBe(4);
    expect(groups.next?.time).toBe("18:45");
    expect(groups.next?.anchorTime).toBe("19:00");
    expect(groups.next?.offsetMinutes).toBe(15);
    expect(groups.upcoming[0]?.source).toBe("convite");
    expect(groups.upcoming[0]?.time).toBe("19:30");
  });

  it("occurrence anchor follows the occurrence, not the master", () => {
    const entries = buildReminderEntries(SCHEDULED, [task()], NOW, TZ);
    const occurrence = entries.find((entry) => entry.recurring);
    expect(occurrence?.dateKey).toBe("2027-01-04");
    expect(occurrence?.anchorTime).toBe("19:00");
    expect(occurrence?.offsetMinutes).toBe(15);
  });

  it("drops past alerts and the test ping, sorts soonest first", () => {
    const entries = buildReminderEntries(
      [
        ...SCHEDULED,
        { identifier: "task-old", title: "x", body: "y", fireAtMs: NOW - 60_000 },
        { identifier: "test-123", title: "Teste", body: "oi", fireAtMs: NOW + 2_000 },
      ].reverse(),
      [task()],
      NOW,
      TZ,
    );
    expect(entries.map((entry) => entry.identifier)).toEqual([
      "task-t1",
      "retention-2026-12-30",
      "calendar-enem-2027",
      "task-t1@2027-01-04",
    ]);
  });

  it("a deleted task leaves the alert honest, without anchor", () => {
    const entries = buildReminderEntries(
      SCHEDULED,
      [task({ deletedAt: "2026-12-29T00:00:00Z" })],
      NOW,
      TZ,
    );
    expect(entries[0]?.anchorMs).toBeNull();
    expect(entries[0]?.offsetMinutes).toBeNull();
  });
});

describe("dayLinePoints", () => {
  it("school, now, alert and task — neighbours alternate rows", () => {
    const entries = buildReminderEntries(SCHEDULED, [task()], NOW, TZ);
    const groups = groupReminders(entries, NOW, TZ);
    const points = dayLinePoints({
      nowMinutes: 15 * 60 + 25,
      today: groups.today,
      schoolBand: { startMinutes: 7 * 60, endMinutes: 12 * 60 },
      momentMinutes: null,
    });
    expect(points.map((point) => point.kind)).toEqual(["school", "now", "alert", "task"]);
    expect(points.find((point) => point.kind === "alert")?.emphasized).toBe(true);
    const alert = points.find((point) => point.kind === "alert");
    const taskPoint = points.find((point) => point.kind === "task");
    expect(alert?.row).not.toBe(taskPoint?.row);
    expect(alert?.fraction).toBeCloseTo((18 * 60 + 45) / 1440);
  });

  it("quiet day: only school and now, no invented points", () => {
    const points = dayLinePoints({
      nowMinutes: 600,
      today: [],
      schoolBand: null,
      momentMinutes: null,
    });
    expect(points.map((point) => point.kind)).toEqual(["now"]);
  });

  it("first time: the chosen moment is the emphasized point", () => {
    const points = dayLinePoints({
      nowMinutes: 15 * 60 + 25,
      today: [],
      schoolBand: { startMinutes: 420, endMinutes: 720 },
      momentMinutes: 19 * 60 + 30,
    });
    const moment = points.find((point) => point.kind === "moment");
    expect(moment?.emphasized).toBe(true);
    expect(moment?.minutesOfDay).toBe(1170);
  });
});

describe("schoolBandToday", () => {
  const school = { enabled: true, startMinutes: 420, endMinutes: 750, weekdays: [1, 2, 3, 4, 5] };
  it("applies on a school weekday", () => {
    expect(schoolBandToday(school, "2026-12-29")).toEqual({ startMinutes: 420, endMinutes: 750 });
  });
  it("silent on weekends and when disabled", () => {
    expect(schoolBandToday(school, "2027-01-02")).toBeNull(); // Saturday
    expect(schoolBandToday({ ...school, enabled: false }, "2026-12-29")).toBeNull();
  });
});

describe("untilParts / dayOffsetOf / layout", () => {
  it("em 3h20 from the sketch", () => {
    expect(untilParts(Date.parse("2026-12-29T21:45:00.000Z"), NOW)).toEqual({
      hours: 3,
      minutes: 20,
    });
    expect(untilParts(NOW - 1, NOW)).toBeNull();
  });
  it("day offsets", () => {
    expect(dayOffsetOf("2026-12-29", "2026-12-29")).toBe(0);
    expect(dayOffsetOf("2026-12-30", "2026-12-29")).toBe(1);
    expect(dayOffsetOf("2027-01-02", "2026-12-29")).toBe(4);
  });
  it("layout: real queue wins, first time only when empty", () => {
    expect(remindersLayout("undetermined", 0)).toBe("firstTime");
    expect(remindersLayout("undetermined", 2)).toBe("day");
    expect(remindersLayout("denied", 0)).toBe("denied");
    expect(remindersLayout("denied", 1)).toBe("day");
    expect(remindersLayout("granted", 0)).toBe("day");
    expect(remindersLayout("unavailable", 3)).toBe("unavailable");
  });
});
