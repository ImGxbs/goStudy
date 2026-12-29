/**
 * Etiquetas A+ (Gabriel chose A improved + the dedicated empty
 * sketch, 2026-12-29): pure plan behind the grade, the action
 * hero, the grouped detail and the mark-items view.
 *
 * Decisions (no new table; colorToken already existed unused):
 * - Counts come from tagAssignments (already loaded in StudyData);
 *   assignments of a deleted tag and duplicate marks of the same
 *   item never inflate a count.
 * - Grade order is most-used first; the hero is that same tag as
 *   an ACTION (practice its questions), and it stays in the grade
 *   as the only vivid card — the rest are tonal with their color.
 * - A tag with 0 items leaves the grade and becomes a quiet row,
 *   so an empty tag never looks like a dead card.
 * - Empty state suggestions only create the NAME; nothing is
 *   marked by itself (no batch marking from sketch C).
 */
import {
  normalizeSearchText,
  type Tag,
  type TagAssignment,
  type TaggableEntityType,
} from "@study-platform/core";

/** Color tokens stored in Tag.colorToken, mapped to areas in UI. */
export const TAG_COLOR_TOKENS = ["pink", "violet", "orange", "teal", "green", "blue"] as const;
export type TagColorToken = (typeof TAG_COLOR_TOKENS)[number];

export function tagColorToken(tag: Tag, fallbackIndex: number): TagColorToken {
  const stored = TAG_COLOR_TOKENS.find((token) => token === tag.colorToken);
  return stored ?? TAG_COLOR_TOKENS[fallbackIndex % TAG_COLOR_TOKENS.length] ?? "pink";
}

/** Detail group order: study items first, containers last. */
export const TAG_TYPE_ORDER: readonly TaggableEntityType[] = [
  "lesson",
  "question",
  "flashcard",
  "note",
  "subject",
  "topic",
  "playlist",
];

export interface TagEntry {
  tag: Tag;
  /** Deduped assignments of this tag, newest mark first. */
  assignments: TagAssignment[];
  total: number;
  byType: Record<TaggableEntityType, number>;
  questionCount: number;
}

function emptyByType(): Record<TaggableEntityType, number> {
  return { subject: 0, topic: 0, lesson: 0, note: 0, playlist: 0, question: 0, flashcard: 0 };
}

export function buildTagEntries(
  tags: readonly Tag[],
  assignments: readonly TagAssignment[],
): TagEntry[] {
  const entries = tags.map((tag) => {
    const seen = new Set<string>();
    const own = assignments
      .filter((assignment) => assignment.tagId === tag.id)
      .filter((assignment) => {
        const key = `${assignment.entityType}|${assignment.entityId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const byType = emptyByType();
    for (const assignment of own) byType[assignment.entityType] += 1;
    return {
      tag,
      assignments: own,
      total: own.length,
      byType,
      questionCount: byType.question,
    };
  });
  return entries.sort((a, b) => b.total - a.total || a.tag.name.localeCompare(b.tag.name));
}

/** Most-used tag with items — the hero action target. */
export function heroTagEntry(entries: readonly TagEntry[]): TagEntry | null {
  return entries.find((entry) => entry.total > 0) ?? null;
}

export function isDuplicateTagName(
  tags: readonly Tag[],
  name: string,
  excludeId?: string,
): boolean {
  const normalized = normalizeSearchText(name.trim());
  if (!normalized) return false;
  return tags.some((tag) => tag.id !== excludeId && normalizeSearchText(tag.name) === normalized);
}

export type TagSuggestionId = "hard" | "review" | "pastExam" | "essay";

export interface TagSuggestion {
  id: TagSuggestionId;
  colorToken: TagColorToken;
}

/** Ready-made names (the examples the question editor already
 * suggests); 1 tap creates the name and opens marking. */
export const TAG_SUGGESTIONS: readonly TagSuggestion[] = [
  { id: "hard", colorToken: "pink" },
  { id: "review", colorToken: "violet" },
  { id: "pastExam", colorToken: "orange" },
  { id: "essay", colorToken: "teal" },
];

export const MARK_SEARCH_CAP = 30;

export interface MarkableItem {
  entityType: TaggableEntityType;
  entityId: string;
  title: string;
  meta: string;
}

/** Accent-insensitive search over markable items, capped. */
export function searchMarkableItems(
  items: readonly MarkableItem[],
  query: string,
  cap: number = MARK_SEARCH_CAP,
): MarkableItem[] {
  const normalized = normalizeSearchText(query.trim());
  const matched = normalized
    ? items.filter((item) => normalizeSearchText(`${item.title} ${item.meta}`).includes(normalized))
    : [...items];
  return matched.slice(0, cap);
}

export function groupAssignments(
  entry: TagEntry,
): { entityType: TaggableEntityType; assignments: TagAssignment[] }[] {
  return TAG_TYPE_ORDER.map((entityType) => ({
    entityType,
    assignments: entry.assignments.filter((assignment) => assignment.entityType === entityType),
  })).filter((group) => group.assignments.length > 0);
}
