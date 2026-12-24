/**
 * Zero-marking auto-track logic (Gabriel, 2026-12-22): the user
 * answers ONE question — "O que você quer conquistar?" — and the app
 * adds every subject/module of that track and assembles content
 * progressively. No subject/module checkboxes anywhere in the main
 * flow. Tapping a subject immediately offers its lessons to watch.
 *
 * This module is pure: priority queue ordering (first module of each
 * subject first, round-robin, then module order), resume/goal-change
 * decisions, subject progress and next-lesson/continue computation.
 * Effects (persistence, assembly batches) live in
 * auto-track-service.ts, which reuses the existing module-prep APIs
 * (targetsForSelection / runModulePreparation / completeModules)
 * as-is, respecting their per-run caps.
 */
import { normalizeSearchText, type Lesson, type Subject, type Topic } from "@study-platform/core";

import type { CatalogSubject, CatalogTrack } from "./catalog-data";
import { findExistingSubject, resolveCatalogSubject, trackSubjects } from "./catalog-logic";

/**
 * Modules assembled per batch. Mirrors the module-prep per-run cap
 * (MAX_MODULES_PER_RUN): one batch never exceeds what one
 * runModulePreparation call will actually populate, so nothing is
 * silently deferred inside a batch.
 */
export const AUTO_TRACK_BATCH_SIZE = 24;

/* Persisted state ---------------------------------------------------- */

export interface AutoTrackState {
  version: 1;
  /** Chosen goal track id (catalog), e.g. "enem". */
  trackId: string;
  chosenAt: string;
  /**
   * Remaining assembly queue: profile topic ids (modules) in
   * priority order. An ordering hint that survives app kills — the
   * service always re-derives which modules are still incomplete,
   * so a stale queue can never resurrect finished modules.
   */
  queueTopicIds: string[];
  /** Total modules in the track when last computed. */
  totalModules: number;
  updatedAt: string;
}

export function parseAutoTrackState(raw: string | null): AutoTrackState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AutoTrackState>;
    if (parsed.version !== 1 || typeof parsed.trackId !== "string" || !parsed.trackId) {
      return null;
    }
    return {
      version: 1,
      trackId: parsed.trackId,
      chosenAt: typeof parsed.chosenAt === "string" ? parsed.chosenAt : "",
      queueTopicIds: Array.isArray(parsed.queueTopicIds)
        ? parsed.queueTopicIds.filter((id): id is string => typeof id === "string")
        : [],
      totalModules: typeof parsed.totalModules === "number" ? parsed.totalModules : 0,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

/* Track auto-add plan -------------------------------------------------- */

export interface TrackModuleRef {
  catalogSubjectId: string;
  catalogModuleId: string;
  subjectIndex: number;
  moduleIndex: number;
}

/** Every module of the track, in catalog (subject, module) order. */
export function trackModuleRefs(track: CatalogTrack): TrackModuleRef[] {
  const refs: TrackModuleRef[] = [];
  trackSubjects(track).forEach((subject, subjectIndex) => {
    subject.modules.forEach((catalogModule, moduleIndex) => {
      refs.push({
        catalogSubjectId: subject.id,
        catalogModuleId: catalogModule.id,
        subjectIndex,
        moduleIndex,
      });
    });
  });
  return refs;
}

/* Priority queue ------------------------------------------------------- */

/**
 * Round-robin priority: the first module of every subject first (in
 * subject order), then the second module of every subject, and so
 * on — so every subject becomes watchable early instead of one
 * subject being finished while others stay empty. Input order is
 * preserved within each subject (callers pass catalog order).
 * With `focusSubjectKey`, that subject's modules (in order) go
 * first — tapping a subject prioritizes assembling its first
 * modules — followed by the round-robin of the rest.
 */
export function prioritizeQueue<T>(
  items: readonly T[],
  subjectKeyOf: (item: T) => string,
  focusSubjectKey?: string | null,
): T[] {
  const bySubject = new Map<string, T[]>();
  for (const item of items) {
    const key = subjectKeyOf(item);
    const queue = bySubject.get(key);
    if (queue) queue.push(item);
    else bySubject.set(key, [item]);
  }
  const ordered: T[] = [];
  if (focusSubjectKey && bySubject.has(focusSubjectKey)) {
    ordered.push(...(bySubject.get(focusSubjectKey) ?? []));
    bySubject.delete(focusSubjectKey);
  }
  const queues = [...bySubject.values()];
  const maxDepth = queues.reduce((max, queue) => Math.max(max, queue.length), 0);
  for (let depth = 0; depth < maxDepth; depth += 1) {
    for (const queue of queues) {
      const item = queue[depth];
      if (item !== undefined) ordered.push(item);
    }
  }
  return ordered;
}

/**
 * Merge the persisted queue with what is actually still incomplete:
 * persisted order wins for modules still incomplete (resume keeps
 * its place across app opens), newly incomplete modules (goal
 * change, later adds) follow in fresh priority order, finished
 * modules drop out.
 */
export function mergeQueue(
  persistedTopicIds: readonly string[],
  prioritizedIncompleteTopicIds: readonly string[],
): string[] {
  const incomplete = new Set(prioritizedIncompleteTopicIds);
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const topicId of persistedTopicIds) {
    if (incomplete.has(topicId) && !seen.has(topicId)) {
      merged.push(topicId);
      seen.add(topicId);
    }
  }
  for (const topicId of prioritizedIncompleteTopicIds) {
    if (!seen.has(topicId)) {
      merged.push(topicId);
      seen.add(topicId);
    }
  }
  return merged;
}

export type AssemblyDecision =
  | { action: "none"; reason: "no-track" | "complete" | "already-running" }
  | { action: "assemble"; batchTopicIds: string[]; remainingTopicIds: string[] };

/**
 * Decide whether mounting Estudar/Home should continue assembling,
 * and which batch (capped) runs now. Pure so resume, completion and
 * goal-change behavior are testable without the network.
 */
export function assemblyDecision(input: {
  trackId: string | null;
  /** Incomplete module topic ids, already priority-ordered/merged. */
  queueTopicIds: readonly string[];
  alreadyRunning: boolean;
  batchSize?: number;
}): AssemblyDecision {
  if (!input.trackId) return { action: "none", reason: "no-track" };
  if (input.alreadyRunning) return { action: "none", reason: "already-running" };
  if (input.queueTopicIds.length === 0) return { action: "none", reason: "complete" };
  const batchSize = Math.max(1, input.batchSize ?? AUTO_TRACK_BATCH_SIZE);
  return {
    action: "assemble",
    batchTopicIds: input.queueTopicIds.slice(0, batchSize),
    remainingTopicIds: input.queueTopicIds.slice(batchSize),
  };
}

/**
 * Goal change keeps all existing data: the new track is auto-added
 * (dedup/merge in the catalog planner) and only its still-incomplete
 * modules enter the queue. Returns the queue for the new goal.
 */
export function goalChangeQueue(input: {
  previousQueueTopicIds: readonly string[];
  prioritizedIncompleteTopicIds: readonly string[];
}): string[] {
  // Modules shared with the previous goal keep their queue place;
  // everything else follows in the new track's priority order.
  return mergeQueue(input.previousQueueTopicIds, input.prioritizedIncompleteTopicIds);
}

/* Subject ordering / catalog resolution -------------------------------- */

/**
 * Catalog subject for a profile subject, by normalized name in
 * either locale. When a track is chosen its subjects win, so e.g.
 * Ensino Fundamental "Matemática" does not resolve to the ENEM one.
 */
export function catalogSubjectForProfileSubject(
  profileSubjectName: string,
  track?: CatalogTrack | null,
  rootTopicNames: readonly string[] = [],
): CatalogSubject | null {
  return resolveCatalogSubject(profileSubjectName, rootTopicNames, track);
}

/**
 * Profile subjects in display order for Estudar: the chosen track's
 * subjects first, in track order (auto-populated), then any other
 * profile subjects (manually created / other tracks) by sortOrder.
 * Archived subjects are excluded.
 */
export function orderedTrackSubjects(
  track: CatalogTrack | null,
  subjects: readonly Subject[],
): Subject[] {
  const active = subjects.filter((subject) => subject.archivedAt === null);
  const ordered: Subject[] = [];
  const seen = new Set<string>();
  if (track) {
    for (const catalogSubject of trackSubjects(track)) {
      const existing = findExistingSubject(catalogSubject, [...active]);
      if (existing && !seen.has(existing.id)) {
        ordered.push(existing);
        seen.add(existing.id);
      }
    }
  }
  const rest = active
    .filter((subject) => !seen.has(subject.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return [...ordered, ...rest];
}

/**
 * A subject's modules (root topics) in catalog order when the
 * subject resolves to a catalog subject, else topic sortOrder.
 * Modules not in the catalog keep sortOrder after catalog modules.
 */
export function orderedModules(
  subject: Subject,
  topics: readonly Topic[],
  track?: CatalogTrack | null,
): Topic[] {
  const roots = topics.filter(
    (topic) => topic.subjectId === subject.id && topic.parentTopicId === null,
  );
  const catalogSubject = catalogSubjectForProfileSubject(
    subject.name,
    track,
    roots.map((topic) => topic.name),
  );
  const catalogIndex = (topic: Topic): number => {
    if (!catalogSubject) return Number.MAX_SAFE_INTEGER;
    const normalized = normalizeSearchText(topic.name);
    const index = catalogSubject.modules.findIndex(
      (catalogModule) =>
        normalizeSearchText(catalogModule.name["pt-BR"]) === normalized ||
        normalizeSearchText(catalogModule.name["en-US"]) === normalized,
    );
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...roots].sort(
    (a, b) =>
      catalogIndex(a) - catalogIndex(b) ||
      a.sortOrder - b.sortOrder ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/** Lessons of one module in learning-line order. */
export function orderedModuleLessons(topicId: string, lessons: readonly Lesson[]): Lesson[] {
  return lessons
    .filter((lesson) => lesson.topicId === topicId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

/* Subject progress / next lesson --------------------------------------- */

export interface SubjectModuleLine {
  topic: Topic;
  lessons: Lesson[];
}

export interface SubjectProgress {
  subjectId: string;
  modules: SubjectModuleLine[];
  lessonsTotal: number;
  lessonsWatched: number;
  /** 0..1 watched fraction (0 when no lessons yet). */
  fraction: number;
  /** First unwatched lesson in the learning line, or null. */
  nextLesson: Lesson | null;
  /** Module containing the next lesson (or the last module). */
  currentModule: Topic | null;
  /** True when every assembled lesson is watched and some exist. */
  allWatched: boolean;
}

export function subjectProgress(
  subject: Subject,
  topics: readonly Topic[],
  lessons: readonly Lesson[],
  track?: CatalogTrack | null,
): SubjectProgress {
  const modules = orderedModules(subject, topics, track).map((topic) => ({
    topic,
    lessons: orderedModuleLessons(topic.id, lessons),
  }));
  const line = modules.flatMap((entry) => entry.lessons);
  const watched = line.filter((lesson) => lesson.completedAt !== null).length;
  const nextLesson = line.find((lesson) => lesson.completedAt === null) ?? null;
  const currentModule =
    (nextLesson
      ? modules.find((entry) => entry.topic.id === nextLesson.topicId)?.topic
      : undefined) ??
    modules[modules.length - 1]?.topic ??
    null;
  return {
    subjectId: subject.id,
    modules,
    lessonsTotal: line.length,
    lessonsWatched: watched,
    fraction: line.length === 0 ? 0 : watched / line.length,
    nextLesson,
    currentModule,
    allWatched: line.length > 0 && watched === line.length,
  };
}

export interface ContinueWatching {
  subject: Subject;
  topic: Topic | null;
  lesson: Lesson;
}

/**
 * Exact next lesson for Home continue-watching:
 * 1. the most recently opened, still-unwatched lesson (resume it);
 * 2. else the next unwatched lesson in the subject of the most
 *    recently opened/completed lesson (continue that line);
 * 3. else the first unwatched lesson in Estudar subject order.
 * Null when nothing is assembled or everything is watched.
 */
export function continueWatching(
  subjects: readonly Subject[],
  topics: readonly Topic[],
  lessons: readonly Lesson[],
  track?: CatalogTrack | null,
): ContinueWatching | null {
  const ordered = orderedTrackSubjects(track ?? null, [...subjects]);
  const byId = new Map(ordered.map((subject) => [subject.id, subject]));
  const topicById = new Map(topics.map((topic) => [topic.id, topic]));
  const inLine = lessons.filter(
    (lesson) => lesson.subjectId !== null && byId.has(lesson.subjectId) && lesson.topicId !== null,
  );
  const wrap = (lesson: Lesson): ContinueWatching | null => {
    const subject = lesson.subjectId ? byId.get(lesson.subjectId) : undefined;
    if (!subject) return null;
    return {
      subject,
      topic: lesson.topicId ? (topicById.get(lesson.topicId) ?? null) : null,
      lesson,
    };
  };

  const recentlyOpened = inLine
    .filter((lesson) => lesson.lastOpenedAt !== null)
    .sort((a, b) => (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? ""));
  const resume = recentlyOpened.find((lesson) => lesson.completedAt === null);
  if (resume) return wrap(resume);

  const lastSubjectId = recentlyOpened[0]?.subjectId ?? null;
  if (lastSubjectId) {
    const subject = byId.get(lastSubjectId);
    if (subject) {
      const next = subjectProgress(subject, topics, lessons, track).nextLesson;
      if (next) return wrap(next);
    }
  }

  for (const subject of ordered) {
    const next = subjectProgress(subject, topics, lessons, track).nextLesson;
    if (next) return wrap(next);
  }
  return null;
}

/* Assembly progress (honest status) ------------------------------------ */

export interface AssemblyProgress {
  totalModules: number;
  /** Modules that already have lessons to watch. */
  watchableModules: number;
  /** Modules ready to study (lessons + questions; flashcards lazy). */
  readyModules: number;
  /** Modules still incomplete (queued or partial). */
  remainingModules: number;
  complete: boolean;
}

export function assemblyProgress(input: {
  totalModules: number;
  watchableModules: number;
  readyModules: number;
  remainingModules: number;
}): AssemblyProgress {
  return {
    ...input,
    complete: input.totalModules > 0 && input.remainingModules === 0,
  };
}

/** Split a duration for localized display ("12 min" / "1h 05min"). */
export function durationParts(durationSeconds: number | null): {
  hours: number;
  minutes: number;
} | null {
  if (!durationSeconds || durationSeconds <= 0) return null;
  const totalMinutes = Math.max(1, Math.round(durationSeconds / 60));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}
