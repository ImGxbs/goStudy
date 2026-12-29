/**
 * Tarefas/Agenda C+ (Gabriel chose C, approved C+, 2026-12-29):
 * one day surface for the same task data — a timeline when the
 * day has timed tasks, a numbered suggested queue when it does
 * not (time stays truly optional, nobody builds a grid to use
 * it). Pure plan: week strip load, hero task ("Comece por"),
 * overdue, "quando der" (due that day, no time), the timeline
 * with the now marker and collapsed free gaps, tomorrow peek,
 * done-that-day, no-date and after-this-week leftovers so no
 * task becomes unreachable.
 */
import { addDaysToDateKey, localDateKey, weekdayOfDateKey, type Task } from "@study-platform/core";

import {
  expandTaskOccurrences,
  nextPendingOccurrenceKey,
  type TaskOccurrence,
} from "../../refinement/refinement2d-logic";

export interface DayTaskItem {
  occurrence: TaskOccurrence;
  /** Pending and its instant already passed (before today, or
   * earlier today for a timed task). */
  overdue: boolean;
}

export interface WeekDayLoad {
  key: string;
  /** Pending tasks landing that day (timed + due-no-time). */
  pending: number;
  /** Today carries an overdue pending task (red dot). */
  hasOverdue: boolean;
}

export type TimelineEntry =
  | { kind: "task"; item: DayTaskItem }
  | {
      kind: "now";
      /** Next timed start after now, when one exists. */ freeUntilIso: string | null;
    };

export interface TasksDayPlan {
  todayKey: string;
  selectedKey: string;
  isToday: boolean;
  week: WeekDayLoad[];
  /** No pending timed task that day: numbered queue instead of
   * an empty timeline. */
  queueMode: boolean;
  /** Hero task: overdue first, then next timed, then queue head.
   * Only on today's view; null when nothing is pending. */
  hero: DayTaskItem | null;
  /** Pending overdue from before today (today's view only). */
  overdueBefore: DayTaskItem[];
  /** Due that day without a time ("quando der hoje"). */
  anytime: DayTaskItem[];
  /** Suggested queue (queue mode): overdue + anytime ordered. */
  queue: DayTaskItem[];
  /** Timed tasks that day in start order (pending; done are in
   * `done`), with the now marker woven in on today's view. */
  timeline: TimelineEntry[];
  timedPending: number;
  /** First pending task tomorrow, for the quiet peek line. */
  tomorrowPeek: DayTaskItem | null;
  tomorrowPending: number;
  /** Done tasks landing that day (collapsed at the end). */
  done: DayTaskItem[];
  /** Pending + done with no date at all (quiet expandable). */
  noDate: DayTaskItem[];
  /** Pending landing after the visible week (quiet expandable),
   * so a far-future task never becomes unreachable. */
  afterWeek: DayTaskItem[];
  /** Pending due today (timed + anytime), for the subtitle/bar. */
  pendingToday: number;
  overdueCount: number;
}

const priorityRank = (task: Task): number =>
  task.priority === "high" ? 0 : task.priority === "normal" ? 1 : 2;

const instantOf = (task: Task): string | null => task.startsAt ?? task.dueAt;

/** Suggested order: overdue first, then priority, then the
 * earliest instant, then creation (stable, no drag reorder). */
function suggestedOrder(a: DayTaskItem, b: DayTaskItem): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  const byPriority = priorityRank(a.occurrence.task) - priorityRank(b.occurrence.task);
  if (byPriority !== 0) return byPriority;
  const byInstant = (instantOf(a.occurrence.task) ?? "").localeCompare(
    instantOf(b.occurrence.task) ?? "",
  );
  if (byInstant !== 0) return byInstant;
  return a.occurrence.task.createdAt.localeCompare(b.occurrence.task.createdAt);
}

/** Occurrences landing on one local day: recurring occurrences of
 * that key plus plain tasks starting (timed) or due (no time)
 * that day. A plain task with both lands by its start. */
function occurrencesOnDay(
  tasks: readonly Task[],
  dayKey: string,
  timeZone: string,
): TaskOccurrence[] {
  return expandTaskOccurrences(tasks, dayKey, addDaysToDateKey(dayKey, 1), timeZone).filter(
    (occurrence) => {
      if (occurrence.isRecurring) return occurrence.occurrenceKey === dayKey;
      const instant = instantOf(occurrence.task);
      return instant !== null && localDateKey(new Date(instant), timeZone) === dayKey;
    },
  );
}

function pendingCountOnDay(tasks: readonly Task[], dayKey: string, timeZone: string): number {
  return occurrencesOnDay(tasks, dayKey, timeZone).filter((o) => o.task.status !== "done").length;
}

export function buildTasksDayPlan(input: {
  tasks: readonly Task[];
  selectedKey: string;
  nowMs: number;
  timeZone: string;
}): TasksDayPlan {
  const { tasks, selectedKey, nowMs, timeZone } = input;
  const todayKey = localDateKey(new Date(nowMs), timeZone);
  const isToday = selectedKey === todayKey;
  const live = tasks.filter((task) => task.deletedAt === null);

  // Overdue from before today: plain pending tasks whose instant
  // is past, plus one item per series (its first not-done
  // occurrence) so a daily series does not flood the day.
  const overdueBefore: DayTaskItem[] = [];
  for (const task of live) {
    if (task.seriesId !== null || task.status === "done") continue;
    if (task.recurrence) {
      const key = nextPendingOccurrenceKey(live, task, timeZone, todayKey);
      if (key && key < todayKey) {
        const occurrence = expandTaskOccurrences(
          live,
          key,
          addDaysToDateKey(key, 1),
          timeZone,
        ).find((entry) => entry.masterId === task.id && entry.occurrenceKey === key);
        if (occurrence) overdueBefore.push({ occurrence, overdue: true });
      }
      continue;
    }
    const instant = instantOf(task);
    if (instant && localDateKey(new Date(instant), timeZone) < todayKey) {
      overdueBefore.push({
        occurrence: {
          task,
          masterId: task.id,
          occurrenceKey: null,
          isOverride: false,
          isRecurring: false,
          displayId: task.id,
        },
        overdue: true,
      });
    }
  }
  overdueBefore.sort(suggestedOrder);

  const dayOccurrences = occurrencesOnDay(live, selectedKey, timeZone);
  const toItem = (occurrence: TaskOccurrence): DayTaskItem => ({
    occurrence,
    overdue:
      occurrence.task.status !== "done" &&
      isToday &&
      occurrence.task.startsAt !== null &&
      Date.parse(occurrence.task.startsAt) < nowMs &&
      (occurrence.task.endsAt === null || Date.parse(occurrence.task.endsAt) <= nowMs),
  });
  const dayItems = dayOccurrences.map(toItem);
  const timed = dayItems
    .filter(
      (item) => item.occurrence.task.startsAt !== null && item.occurrence.task.status !== "done",
    )
    .sort((a, b) =>
      (a.occurrence.task.startsAt ?? "").localeCompare(b.occurrence.task.startsAt ?? ""),
    );
  const anytime = dayItems
    .filter(
      (item) => item.occurrence.task.startsAt === null && item.occurrence.task.status !== "done",
    )
    .sort(suggestedOrder);
  const done = dayItems.filter((item) => item.occurrence.task.status === "done");

  const queueMode = timed.length === 0;
  const queue = queueMode
    ? [...(isToday ? overdueBefore : []), ...anytime].sort(suggestedOrder)
    : [];

  // Timeline with the now marker between what passed and what
  // comes (today only); the free gap collapses into that line.
  const timeline: TimelineEntry[] = [];
  if (!queueMode) {
    let nowPlaced = false;
    for (const item of timed) {
      const startMs = Date.parse(item.occurrence.task.startsAt as string);
      if (isToday && !nowPlaced && startMs > nowMs) {
        timeline.push({ kind: "now", freeUntilIso: item.occurrence.task.startsAt });
        nowPlaced = true;
      }
      timeline.push({ kind: "task", item });
    }
    if (isToday && !nowPlaced) timeline.push({ kind: "now", freeUntilIso: null });
  }

  const nextTimed =
    timed.find(
      (item) =>
        item.occurrence.task.endsAt !== null && Date.parse(item.occurrence.task.endsAt) > nowMs,
    ) ?? timed[0];
  const hero: DayTaskItem | null = !isToday
    ? null
    : (overdueBefore[0] ?? timed.find((item) => item.overdue) ?? nextTimed ?? anytime[0] ?? null);

  // Week strip: Monday–Sunday of the selected day, real load.
  const monday = addDaysToDateKey(selectedKey, -((weekdayOfDateKey(selectedKey) + 6) % 7));
  const week: WeekDayLoad[] = Array.from({ length: 7 }, (_, index) => {
    const key = addDaysToDateKey(monday, index);
    return {
      key,
      pending: pendingCountOnDay(live, key, timeZone),
      hasOverdue: key === todayKey && overdueBefore.length > 0,
    };
  });
  const weekEndExclusive = addDaysToDateKey(monday, 7);

  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const tomorrowItems = occurrencesOnDay(live, tomorrowKey, timeZone)
    .filter((occurrence) => occurrence.task.status !== "done")
    .map((occurrence) => ({ occurrence, overdue: false }))
    .sort((a, b) => {
      const aTimed = a.occurrence.task.startsAt !== null;
      const bTimed = b.occurrence.task.startsAt !== null;
      if (aTimed !== bTimed) return aTimed ? -1 : 1;
      return suggestedOrder(a, b);
    });

  const noDate: DayTaskItem[] = live
    .filter((task) => task.seriesId === null && !task.recurrence && !task.startsAt && !task.dueAt)
    .map((task) => ({
      occurrence: {
        task,
        masterId: task.id,
        occurrenceKey: null,
        isOverride: false,
        isRecurring: false,
        displayId: task.id,
      },
      overdue: false,
    }))
    .sort((a, b) => {
      const aDone = a.occurrence.task.status === "done";
      const bDone = b.occurrence.task.status === "done";
      if (aDone !== bDone) return aDone ? 1 : -1;
      return suggestedOrder(a, b);
    });

  const afterWeek: DayTaskItem[] = live
    .filter((task) => {
      if (task.seriesId !== null || task.status === "done") return false;
      const instant = instantOf(task);
      return instant !== null && localDateKey(new Date(instant), timeZone) >= weekEndExclusive;
    })
    .map((task) => ({
      occurrence: {
        task,
        masterId: task.id,
        occurrenceKey: null,
        isOverride: false,
        isRecurring: task.recurrence !== null,
        displayId: task.id,
      },
      overdue: false,
    }))
    .sort(suggestedOrder);

  const pendingToday = isToday
    ? timed.length + anytime.length
    : pendingCountOnDay(live, todayKey, timeZone);
  const overdueTodayTimed = isToday ? timed.filter((item) => item.overdue).length : 0;

  return {
    todayKey,
    selectedKey,
    isToday,
    week,
    queueMode,
    hero,
    overdueBefore: isToday ? overdueBefore : [],
    anytime,
    queue,
    timeline,
    timedPending: timed.length,
    tomorrowPeek: isToday ? (tomorrowItems[0] ?? null) : null,
    tomorrowPending: tomorrowItems.length,
    done,
    noDate,
    afterWeek,
    pendingToday,
    overdueCount: overdueBefore.length + overdueTodayTimed,
  };
}

/**
 * Buscar C+ deep link: the detail item for one task id, opened
 * directly from search. A recurring master opens on its next
 * pending occurrence (the same one the day surface would show);
 * a plain/done task opens as itself. Null when the task is gone.
 */
export function dayTaskItemForTask(input: {
  tasks: readonly Task[];
  taskId: string;
  timeZone: string;
  nowMs: number;
}): DayTaskItem | null {
  const live = input.tasks.filter((task) => task.deletedAt === null);
  const task = live.find((entry) => entry.id === input.taskId);
  if (!task) return null;
  const todayKey = localDateKey(new Date(input.nowMs), input.timeZone);
  if (task.recurrence) {
    const key = nextPendingOccurrenceKey(live, task, input.timeZone, todayKey);
    if (key) {
      const occurrence = expandTaskOccurrences(
        live,
        key,
        addDaysToDateKey(key, 1),
        input.timeZone,
      ).find((entry) => entry.masterId === task.id && entry.occurrenceKey === key);
      if (occurrence) {
        const instant = instantOf(occurrence.task);
        return {
          occurrence,
          overdue:
            occurrence.task.status !== "done" &&
            instant !== null &&
            Date.parse(instant) < input.nowMs,
        };
      }
    }
  }
  const instant = instantOf(task);
  return {
    occurrence: {
      task,
      masterId: task.seriesId ?? task.id,
      occurrenceKey: task.occurrenceKey,
      isOverride: task.seriesId !== null,
      isRecurring: task.recurrence !== null,
      displayId: task.id,
    },
    overdue: task.status !== "done" && instant !== null && Date.parse(instant) < input.nowMs,
  };
}
