import type { Lesson, Subject, Topic } from "@study-platform/core";

import { subjectProgress } from "../catalog/auto-track-logic";
import type { WeekDayState } from "../retention/slice5-logic";

/**
 * Pure derivations for Gabriel's approved Home reference layout
 * (2026-12-23): time-of-day greeting, two stat cards, "Continue
 * aprendendo" rows and "Disciplinas" tiles — all from real local
 * records, never sample data. Kept logic-only so ordering and
 * empty states are unit-tested without rendering.
 */

export type GreetingPeriod = "morning" | "afternoon" | "evening";

/** Local hour → greeting period (5–11 / 12–17 / otherwise). */
export function greetingPeriod(hour: number): GreetingPeriod {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

/** First name only for the greeting; full name stays in profile. */
export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

export interface StudyTimeParts {
  hours: number;
  minutes: number;
}

export function studyTimeParts(totalMinutes: number): StudyTimeParts {
  const safe = Math.max(0, Math.floor(totalMinutes));
  return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

export type WeekDotState = "done" | "rest" | "today" | "future" | "missed";

/** Reference week dots: check = plan kept, rest counts as kept. */
export function weekDotState(day: WeekDayState): WeekDotState {
  if (day.active) return "done";
  if (day.isRest && !day.isFuture) return "rest";
  if (day.isToday) return "today";
  if (day.isFuture) return "future";
  return "missed";
}

export interface HomeSubjectRow {
  subject: Subject;
  /** Current module (next lesson's module, else last module). */
  moduleName: string | null;
  lessonsWatched: number;
  lessonsTotal: number;
  fraction: number;
  inProgress: boolean;
  allWatched: boolean;
  /** Most recent lesson open in this subject (recency ordering). */
  lastOpenedAt: string | null;
}

function subjectRows(
  subjects: readonly Subject[],
  topics: readonly Topic[],
  lessons: readonly Lesson[],
): HomeSubjectRow[] {
  return subjects
    .map((subject) => {
      const progress = subjectProgress(subject, topics, lessons);
      const lastOpenedAt =
        lessons
          .filter((lesson) => lesson.subjectId === subject.id && lesson.lastOpenedAt)
          .map((lesson) => lesson.lastOpenedAt as string)
          .sort()
          .at(-1) ?? null;
      return {
        subject,
        moduleName: progress.currentModule?.name ?? null,
        lessonsWatched: progress.lessonsWatched,
        lessonsTotal: progress.lessonsTotal,
        fraction: progress.fraction,
        inProgress: progress.lessonsWatched > 0 && !progress.allWatched,
        allWatched: progress.allWatched,
        lastOpenedAt,
      };
    })
    .filter((row) => row.lessonsTotal > 0);
}

/**
 * "Continue aprendendo": in-progress subjects first (most recently
 * opened, then furthest along), then not-started in track order.
 * Fully watched subjects only appear when nothing else exists, so
 * the section is never a dead end after finishing a subject.
 */
export function continueLearningRows(
  subjects: readonly Subject[],
  topics: readonly Topic[],
  lessons: readonly Lesson[],
  limit = 3,
): HomeSubjectRow[] {
  const rows = subjectRows(subjects, topics, lessons);
  const inProgress = rows
    .filter((row) => row.inProgress)
    .sort(
      (a, b) =>
        (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "") || b.fraction - a.fraction,
    );
  const notStarted = rows.filter((row) => !row.inProgress && !row.allWatched);
  const watched = rows.filter((row) => row.allWatched);
  const ordered = [...inProgress, ...notStarted];
  return (ordered.length > 0 ? ordered : watched).slice(0, limit);
}

/**
 * "Disciplinas" tiles: same ordering as continue rows (what the
 * student is actually studying first), up to four, tap opens the
 * subject's lessons directly — no marking/selection step.
 */
export function subjectTiles(
  subjects: readonly Subject[],
  topics: readonly Topic[],
  lessons: readonly Lesson[],
  limit = 4,
): HomeSubjectRow[] {
  const rows = subjectRows(subjects, topics, lessons);
  const inProgress = rows
    .filter((row) => row.inProgress)
    .sort(
      (a, b) =>
        (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "") || b.fraction - a.fraction,
    );
  const rest = rows.filter((row) => !row.inProgress);
  return [...inProgress, ...rest].slice(0, limit);
}
