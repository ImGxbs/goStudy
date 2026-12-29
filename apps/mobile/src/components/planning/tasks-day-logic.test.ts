/** Tarefas/Agenda C+: timeline when the day has timed tasks,
 * numbered queue when it does not; overdue first in the hero. */
import { describe, expect, it } from "vitest";

import { TASK_FIELD_DEFAULTS, type Task } from "@study-platform/core";

import { buildTasksDayPlan, dayTaskItemForTask } from "./tasks-day-logic";

const TZ = "America/Sao_Paulo";
// Tuesday 2026-12-29 11:06 local.
const NOW = Date.parse("2026-12-29T14:06:00.000Z");

let seq = 0;
function task(partial: Partial<Task>): Task {
  seq += 1;
  return {
    id: `task-${seq}`,
    profileId: "profile-1",
    title: `Tarefa ${seq}`,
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
    createdAt: `2026-12-20T12:00:${String(seq).padStart(2, "0")}.000Z`,
    updatedAt: "2026-12-20T12:00:00.000Z",
    deletedAt: null,
    ...TASK_FIELD_DEFAULTS,
    ...partial,
  } as Task;
}

const plan = (tasks: Task[], selectedKey = "2026-12-29") =>
  buildTasksDayPlan({ tasks, selectedKey, nowMs: NOW, timeZone: TZ });

describe("buildTasksDayPlan", () => {
  it("timed day: timeline with now marker, anytime block, overdue hero", () => {
    const overdue = task({
      title: "Geometria",
      priority: "high",
      startsAt: "2026-12-29T12:00:00.000Z", // 09:00 local
      endsAt: "2026-12-29T13:00:00.000Z",
    });
    const later = task({
      title: "Funções",
      startsAt: "2026-12-29T17:00:00.000Z", // 14:00 local
      endsAt: "2026-12-29T17:40:00.000Z",
    });
    const anytime = task({ title: "Flashcards", dueAt: "2026-12-30T02:59:00.000Z" });
    const result = plan([later, anytime, overdue]);
    expect(result.queueMode).toBe(false);
    expect(result.hero?.occurrence.task.title).toBe("Geometria");
    expect(result.anytime.map((i) => i.occurrence.task.title)).toEqual(["Flashcards"]);
    expect(result.timeline.map((e) => e.kind)).toEqual(["task", "now", "task"]);
    const nowEntry = result.timeline[1];
    expect(nowEntry?.kind === "now" && nowEntry.freeUntilIso).toBe(later.startsAt);
    expect(result.pendingToday).toBe(3);
    expect(result.overdueCount).toBe(1);
  });

  it("no timed tasks: numbered queue, overdue first then priority", () => {
    const yesterday = task({
      title: "Venceu ontem",
      priority: "high",
      dueAt: "2026-12-29T02:59:00.000Z", // 2026-12-28 23:59 local
    });
    const low = task({ title: "Baixa", priority: "low", dueAt: "2026-12-30T02:59:00.000Z" });
    const normal = task({ title: "Normal", dueAt: "2026-12-30T02:59:00.000Z" });
    const result = plan([low, normal, yesterday]);
    expect(result.queueMode).toBe(true);
    expect(result.queue.map((i) => i.occurrence.task.title)).toEqual([
      "Venceu ontem",
      "Normal",
      "Baixa",
    ]);
    expect(result.hero?.occurrence.task.title).toBe("Venceu ontem");
    expect(result.overdueBefore).toHaveLength(1);
  });

  it("week strip carries real load and the overdue dot only today", () => {
    const tomorrow = task({ dueAt: "2026-12-31T02:59:00.000Z" }); // 2026-12-30 local
    const overdue = task({ dueAt: "2026-12-28T02:59:00.000Z" });
    const result = plan([tomorrow, overdue]);
    expect(result.week).toHaveLength(7);
    expect(result.week[0]?.key).toBe("2026-12-28"); // Monday
    const today = result.week.find((day) => day.key === "2026-12-29");
    const wednesday = result.week.find((day) => day.key === "2026-12-30");
    expect(today?.hasOverdue).toBe(true);
    expect(wednesday?.pending).toBe(1);
    expect(result.tomorrowPeek?.occurrence.task.id).toBe(tomorrow.id);
  });

  it("done, no-date and after-week stay reachable, never in the queue", () => {
    const doneToday = task({
      status: "done",
      completedAt: "2026-12-29T13:00:00.000Z",
      dueAt: "2026-12-30T02:59:00.000Z",
    });
    const noDate = task({ title: "Sem data" });
    const far = task({ title: "Longe", dueAt: "2027-01-20T02:59:00.000Z" });
    const result = plan([doneToday, noDate, far]);
    expect(result.done).toHaveLength(1);
    expect(result.noDate.map((i) => i.occurrence.task.title)).toEqual(["Sem data"]);
    expect(result.afterWeek.map((i) => i.occurrence.task.title)).toEqual(["Longe"]);
    expect(result.queue).toHaveLength(0);
    expect(result.hero).toBeNull();
  });

  it("recurring series lands on its day and overdue counts once", () => {
    const series = task({
      title: "Revisão diária",
      startsAt: "2026-12-27T12:00:00.000Z", // 09:00 local, daily
      endsAt: "2026-12-27T12:30:00.000Z",
      recurrence: {
        freq: "daily",
        interval: 1,
        weekdays: [],
        untilKey: null,
        count: null,
        exceptions: [],
      },
    });
    const result = plan([series]);
    // Today's occurrence is on the timeline (09:00, already past);
    // the series also surfaces once as overdue-before (27th).
    expect(result.timedPending).toBe(1);
    expect(result.overdueBefore).toHaveLength(1);
    expect(result.overdueBefore[0]?.occurrence.occurrenceKey).toBe("2026-12-27");
  });

  it("another day: no hero, no overdue block, its own queue/timeline", () => {
    const tomorrow = task({ title: "Amanhã", dueAt: "2026-12-31T02:59:00.000Z" });
    const overdue = task({ dueAt: "2026-12-28T02:59:00.000Z" });
    const result = plan([tomorrow, overdue], "2026-12-30");
    expect(result.isToday).toBe(false);
    expect(result.hero).toBeNull();
    expect(result.overdueBefore).toHaveLength(0);
    expect(result.queue.map((i) => i.occurrence.task.title)).toEqual(["Amanhã"]);
  });
});

describe("dayTaskItemForTask (Buscar C+ deep link)", () => {
  it("plain task opens as itself; missing task is null", () => {
    const plain = task({ title: "Revisar função", dueAt: "2026-12-30T02:59:00.000Z" });
    const item = dayTaskItemForTask({ tasks: [plain], taskId: plain.id, timeZone: TZ, nowMs: NOW });
    expect(item?.occurrence.task.id).toBe(plain.id);
    expect(item?.overdue).toBe(false);
    expect(
      dayTaskItemForTask({ tasks: [plain], taskId: "gone", timeZone: TZ, nowMs: NOW }),
    ).toBeNull();
  });

  it("recurring master opens on its next pending occurrence", () => {
    const master = task({
      title: "Revisar toda semana",
      startsAt: "2026-12-28T17:00:00.000Z", // Monday 14:00 local
      endsAt: "2026-12-28T18:00:00.000Z",
      recurrence: {
        freq: "weekly",
        interval: 1,
        weekdays: [1],
        untilKey: null,
        count: null,
        exceptions: [],
      },
    });
    const item = dayTaskItemForTask({
      tasks: [master],
      taskId: master.id,
      timeZone: TZ,
      nowMs: NOW,
    });
    expect(item?.occurrence.isRecurring).toBe(true);
    expect(item?.occurrence.occurrenceKey).toBe("2026-12-28");
    expect(item?.overdue).toBe(true);
  });
});
