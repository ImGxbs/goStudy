/**
 * Gerenciar matérias A+ pure logic (Gabriel improved A, approved
 * A+, 2026-12-29): favorites first and vivid, the rest tonal in
 * goal order; real module/lesson counts per subject; goal
 * membership derived from the chosen track so the adjust drawer
 * can say "do seu objetivo" and warn harder before deleting a
 * ready-made subject. Archived subjects are a separate list with
 * restore — archiving is no longer one-way.
 */
import type { Lesson, Subject, Topic } from "@study-platform/core";

import { findExistingSubject, trackSubjects } from "../../catalog/catalog-logic";
import type { CatalogTrack } from "../../catalog/catalog-data";

export type ManageFilter = "all" | "favorites";

export interface ManageEntry {
  subject: Subject;
  /** Root topics = ready-made modules. */
  moduleCount: number;
  lessonCount: number;
  /** Subject belongs to the chosen goal track. */
  fromGoal: boolean;
}

/** Ids of profile subjects that belong to the chosen goal track. */
export function goalSubjectIds(
  track: CatalogTrack | null,
  subjects: readonly Subject[],
): ReadonlySet<string> {
  if (!track) return new Set();
  const ids = new Set<string>();
  for (const catalogSubject of trackSubjects(track)) {
    const existing = findExistingSubject(catalogSubject, [...subjects]);
    if (existing) ids.add(existing.id);
  }
  return ids;
}

export function manageEntries(input: {
  /** Active subjects in display (goal) order. */
  subjects: readonly Subject[];
  topics: readonly Topic[];
  lessons: readonly Lesson[];
  track: CatalogTrack | null;
  filter: ManageFilter;
}): ManageEntry[] {
  const goalIds = goalSubjectIds(input.track, input.subjects);
  const entries = input.subjects
    .filter((subject) => subject.archivedAt === null)
    .filter((subject) => input.filter === "all" || subject.isFavorite)
    .map((subject) => ({
      subject,
      moduleCount: input.topics.filter(
        (topic) => topic.subjectId === subject.id && topic.parentTopicId === null,
      ).length,
      lessonCount: input.lessons.filter((lesson) => lesson.subjectId === subject.id).length,
      fromGoal: goalIds.has(subject.id),
    }));
  // Favorites first (sketch A+); stable inside each group so the
  // goal order still reads for the rest.
  return [
    ...entries.filter((entry) => entry.subject.isFavorite),
    ...entries.filter((entry) => !entry.subject.isFavorite),
  ];
}

export interface ManageCounts {
  total: number;
  favorites: number;
  archived: number;
  lessons: number;
}

export function manageCounts(input: {
  subjects: readonly Subject[];
  archivedSubjects: readonly Subject[];
  lessons: readonly Lesson[];
}): ManageCounts {
  const active = input.subjects.filter((subject) => subject.archivedAt === null);
  const activeIds = new Set(active.map((subject) => subject.id));
  return {
    total: active.length,
    favorites: active.filter((subject) => subject.isFavorite).length,
    archived: input.archivedSubjects.length,
    lessons: input.lessons.filter(
      (lesson) => lesson.subjectId !== null && activeIds.has(lesson.subjectId),
    ).length,
  };
}

/** Flatten a topic tree depth-first with indentation levels. */
export function flattenSubjectTopics(
  topics: readonly Topic[],
  subjectId: string,
): { topic: Topic; depth: number }[] {
  const children = new Map<string | null, Topic[]>();
  for (const topic of topics.filter((entry) => entry.subjectId === subjectId)) {
    const key = topic.parentTopicId;
    children.set(key, [...(children.get(key) ?? []), topic]);
  }
  const out: { topic: Topic; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const topic of children.get(parentId) ?? []) {
      out.push({ topic, depth });
      if (depth < 4) walk(topic.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
