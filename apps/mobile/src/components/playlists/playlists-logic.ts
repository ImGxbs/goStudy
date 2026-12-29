/**
 * Playlists A "Grade de capas" (Gabriel chose A with the C empty
 * state, 2026-12-29): pure plan behind the grade, the Continuar
 * hero, the queue detail and the ready-made empty suggestions.
 *
 * Decisions (no new table, no destructive migration):
 * - "Playlist mexida por último" is DERIVED: touchedAt is the max
 *   of playlist.updatedAt, its items' updatedAt and its lessons'
 *   lastOpenedAt/completedAt. Playing a lesson already stamps
 *   lastOpenedAt (markLessonOpened), so the hero follows real use
 *   without persisting a new pointer.
 * - Next lesson = first not-completed playable lesson in queue
 *   order (sort_order, then createdAt). Orphan items (lesson
 *   deleted) stay visible as unavailable rows so they can be
 *   removed, but never become the hero/next and never show a raw
 *   lessonId.
 * - Progress x/y counts completed playable lessons over ALL queue
 *   items (orphans included in y: the count stays honest about
 *   what is in the fila).
 * - Empty suggestions are honest queries over existing data,
 *   capped at 20 lessons, and a suggestion with 0 lessons is
 *   omitted (never a card pretending content):
 *   · Favoritas — lessons flagged isFavorite, most recently
 *     opened first;
 *   · Revisão da semana — lessons completed in the last 7 days,
 *     most recently completed first;
 *   · Matéria atual — pending (not completed) lessons of the
 *     current subject (the continue-watching subject), in module
 *     then lesson order;
 *   · Descobertas — lessons saved through Descobrir aulas
 *     (provider "youtube" without the ready-made path-meta header
 *     that seeded/planned lessons carry), most recently saved
 *     first.
 */
import {
  normalizeSearchText,
  type Lesson,
  type Playlist,
  type PlaylistItem,
  type Topic,
} from "@study-platform/core";

import { decodePathMeta } from "../../catalog/lesson-path-logic";

export const SUGGESTION_CAP = 20;
export const ADD_SEARCH_CAP = 30;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface QueueItem {
  item: PlaylistItem;
  /** Null = orphan (lesson deleted); row renders unavailable. */
  lesson: Lesson | null;
}

export interface PlaylistEntry {
  playlist: Playlist;
  queue: QueueItem[];
  total: number;
  completed: number;
  fraction: number;
  /** First not-completed playable lesson, or null. */
  next: QueueItem | null;
  /** First playable lesson (replay target when all completed). */
  firstPlayable: QueueItem | null;
  touchedAt: string;
}

function maxIso(values: (string | null | undefined)[]): string {
  let best = "";
  for (const value of values) {
    if (value && value > best) best = value;
  }
  return best;
}

export function sortQueueItems(items: readonly PlaylistItem[]): PlaylistItem[] {
  return [...items].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt),
  );
}

/** Grade entries, most recently touched first (hero agrees). */
export function buildPlaylistEntries(
  playlists: readonly Playlist[],
  items: readonly PlaylistItem[],
  lessons: readonly Lesson[],
): PlaylistEntry[] {
  const lessonById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const entries = playlists.map((playlist) => {
    const queue = sortQueueItems(items.filter((item) => item.playlistId === playlist.id)).map(
      (item) => ({ item, lesson: lessonById.get(item.lessonId) ?? null }),
    );
    const playable = queue.filter(
      (entry): entry is { item: PlaylistItem; lesson: Lesson } => entry.lesson !== null,
    );
    const completed = playable.filter((entry) => entry.lesson.completedAt !== null).length;
    const next = playable.find((entry) => entry.lesson.completedAt === null) ?? null;
    return {
      playlist,
      queue,
      total: queue.length,
      completed,
      fraction: queue.length > 0 ? completed / queue.length : 0,
      next,
      firstPlayable: playable[0] ?? null,
      touchedAt: maxIso([
        playlist.updatedAt,
        ...queue.map((entry) => entry.item.updatedAt),
        ...playable.flatMap((entry) => [entry.lesson.lastOpenedAt, entry.lesson.completedAt]),
      ]),
    };
  });
  return entries.sort(
    (a, b) =>
      b.touchedAt.localeCompare(a.touchedAt) || a.playlist.name.localeCompare(b.playlist.name),
  );
}

export interface ContinueTarget {
  entry: PlaylistEntry;
  lesson: Lesson;
  /** "next" = pending lesson; "replay" = fila finished, start over. */
  kind: "next" | "replay";
}

/**
 * Hero target: the most recently touched playlist that still has
 * a pending lesson; when every fila is finished, replay the most
 * recently touched one from its first lesson. Null when no
 * playlist has a playable lesson (empty filas get their own hero).
 */
export function continueTarget(entries: readonly PlaylistEntry[]): ContinueTarget | null {
  for (const entry of entries) {
    if (entry.next?.lesson) return { entry, lesson: entry.next.lesson, kind: "next" };
  }
  for (const entry of entries) {
    if (entry.firstPlayable?.lesson) {
      return { entry, lesson: entry.firstPlayable.lesson, kind: "replay" };
    }
  }
  return null;
}

/** Playable lesson ids of a fila, in queue order (player queue). */
export function queueLessonIds(entry: PlaylistEntry): string[] {
  return entry.queue.flatMap((queueItem) => (queueItem.lesson ? [queueItem.lesson.id] : []));
}

/** Next lesson id in the fila after the current one, or null. */
export function nextInQueue(lessonIds: readonly string[], currentId: string): string | null {
  const index = lessonIds.indexOf(currentId);
  if (index < 0) return null;
  return lessonIds[index + 1] ?? null;
}

/** Duplicate name check, diacritics/case-insensitive. */
export function isDuplicatePlaylistName(
  playlists: readonly Playlist[],
  name: string,
  excludeId?: string,
): boolean {
  const wanted = normalizeSearchText(name.trim());
  if (!wanted) return false;
  return playlists.some(
    (playlist) => playlist.id !== excludeId && normalizeSearchText(playlist.name) === wanted,
  );
}

/**
 * Move one queue item up/down (the reorder pattern: explicit
 * subir/descer in the item menu, never fighting scroll). Returns
 * the reordered items, or null when the move is impossible.
 */
export function moveQueueItem(
  queue: readonly QueueItem[],
  index: number,
  direction: -1 | 1,
): PlaylistItem[] | null {
  const target = index + direction;
  if (index < 0 || index >= queue.length || target < 0 || target >= queue.length) return null;
  const items = queue.map((entry) => entry.item);
  const [moved] = items.splice(index, 1);
  if (!moved) return null;
  items.splice(target, 0, moved);
  return items;
}

export type SuggestionId = "favorites" | "weekReview" | "currentSubject" | "discovered";

export interface PlaylistSuggestion {
  id: SuggestionId;
  lessonIds: string[];
}

const byRecencyDesc = (value: (lesson: Lesson) => string | null) => (a: Lesson, b: Lesson) =>
  (value(b) ?? "").localeCompare(value(a) ?? "") || b.createdAt.localeCompare(a.createdAt);

/** Ready-made empty-state suggestions; 0-lesson ones are omitted. */
export function playlistSuggestions(input: {
  lessons: readonly Lesson[];
  topics: readonly Topic[];
  currentSubjectId: string | null;
  nowMs: number;
}): PlaylistSuggestion[] {
  const { lessons, topics, currentSubjectId, nowMs } = input;
  const topicOrder = new Map(topics.map((topic) => [topic.id, topic.sortOrder]));

  const favorites = lessons
    .filter((lesson) => lesson.isFavorite)
    .sort(byRecencyDesc((lesson) => lesson.lastOpenedAt));
  const weekReview = lessons
    .filter(
      (lesson) => lesson.completedAt !== null && nowMs - Date.parse(lesson.completedAt) <= WEEK_MS,
    )
    .sort(byRecencyDesc((lesson) => lesson.completedAt));
  const currentSubject = currentSubjectId
    ? lessons
        .filter((lesson) => lesson.subjectId === currentSubjectId && lesson.completedAt === null)
        .sort(
          (a, b) =>
            (topicOrder.get(a.topicId ?? "") ?? 0) - (topicOrder.get(b.topicId ?? "") ?? 0) ||
            a.sortOrder - b.sortOrder ||
            a.createdAt.localeCompare(b.createdAt),
        )
    : [];
  const discovered = lessons
    .filter(
      (lesson) => lesson.provider === "youtube" && decodePathMeta(lesson.description) === null,
    )
    .sort(byRecencyDesc((lesson) => lesson.createdAt));

  const all: PlaylistSuggestion[] = [
    { id: "favorites", lessonIds: favorites.slice(0, SUGGESTION_CAP).map((l) => l.id) },
    { id: "weekReview", lessonIds: weekReview.slice(0, SUGGESTION_CAP).map((l) => l.id) },
    { id: "currentSubject", lessonIds: currentSubject.slice(0, SUGGESTION_CAP).map((l) => l.id) },
    { id: "discovered", lessonIds: discovered.slice(0, SUGGESTION_CAP).map((l) => l.id) },
  ];
  return all.filter((suggestion) => suggestion.lessonIds.length > 0);
}

/**
 * Add-lessons drawer search over saved lessons: diacritics-free
 * match on title/subject/module; empty query surfaces favorites
 * and recently opened first (automation-first, no hunting).
 */
export function searchSavedLessons(input: {
  lessons: readonly Lesson[];
  query: string;
  subjectName: (lesson: Lesson) => string | null;
  topicName: (lesson: Lesson) => string | null;
}): Lesson[] {
  const query = normalizeSearchText(input.query.trim());
  const matches = input.lessons.filter((lesson) => {
    if (!query) return true;
    const haystack = normalizeSearchText(
      [lesson.title, input.subjectName(lesson) ?? "", input.topicName(lesson) ?? ""].join(" "),
    );
    return query.split(/\s+/).every((word) => haystack.includes(word));
  });
  return matches.sort((a, b) => {
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    return (
      (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "") ||
      b.createdAt.localeCompare(a.createdAt)
    );
  });
}
