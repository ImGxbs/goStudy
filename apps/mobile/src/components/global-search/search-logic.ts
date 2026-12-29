/**
 * Buscar C+ (Gabriel chose C, approved C+, 2026-12-29) — pure
 * logic for the type grade: hero choice by the simple rule
 * (current module > subject > matching module, no new ranking),
 * grade/quiet partition (empty types never occupy a dead card),
 * recents, empty-state suggestions, page merging and the pinned
 * bar state. The engine (searchGlobal) keeps its semantics:
 * accent-insensitive AND terms, 10 per type per page, question
 * statement only, flashcard front only.
 */
import { normalizeSearchText } from "@study-platform/core";
import type { GlobalSearchResults, GlobalSearchType } from "@study-platform/db";

export type SearchType = GlobalSearchType;
export type SearchFilter = SearchType | "all";

/** Grade order: what a student usually wants first. */
export const SEARCH_TYPE_ORDER: readonly SearchType[] = [
  "lessons",
  "questions",
  "modules",
  "subjects",
  "notes",
  "flashcards",
  "tasks",
];

export const SEARCH_PAGE_SIZE = 10;
export const SEARCH_RECENTS_CAP = 6;

export interface CurrentStudyContext {
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
}

export type SearchHero =
  | { kind: "currentModule"; subjectId: string; subjectName: string; topicName: string }
  | { kind: "subject"; subjectId: string; subjectName: string }
  | { kind: "module"; subjectId: string; subjectName: string | null; topicName: string };

const termsOf = (query: string): string[] => normalizeSearchText(query).split(" ").filter(Boolean);

const nameMatches = (name: string, terms: readonly string[]): boolean => {
  const normalized = normalizeSearchText(name);
  return terms.every((term) => normalized.includes(term));
};

/**
 * "Comece por aqui": with a term, the most likely destination in
 * 1 tap — the current module when it matches, else the first
 * matching subject, else the first matching module. Without a
 * term the hero is simply the current module (continue), or null
 * when there is none (grade + recents carry the start; the hero
 * area is never a dead card).
 */
export function selectSearchHero(input: {
  query: string;
  current: CurrentStudyContext | null;
  results: Pick<GlobalSearchResults, "subjects" | "modules" | "subjectNames"> | null;
}): SearchHero | null {
  const { query, current, results } = input;
  const terms = termsOf(query);
  if (current?.topicName) {
    if (terms.length === 0 || nameMatches(current.topicName, terms)) {
      return {
        kind: "currentModule",
        subjectId: current.subjectId,
        subjectName: current.subjectName,
        topicName: current.topicName,
      };
    }
  }
  if (terms.length === 0 || !results) return null;
  const subject = results.subjects[0];
  if (subject) return { kind: "subject", subjectId: subject.id, subjectName: subject.name };
  const module = results.modules[0];
  if (module) {
    return {
      kind: "module",
      subjectId: module.subjectId,
      subjectName: results.subjectNames[module.subjectId] ?? null,
      topicName: module.name,
    };
  }
  return null;
}

/** Non-empty types become grade cards; empty ones quiet lines. */
export function partitionSearchTypes(counts: Record<SearchType, number>): {
  cards: SearchType[];
  quiet: SearchType[];
} {
  const cards: SearchType[] = [];
  const quiet: SearchType[] = [];
  for (const type of SEARCH_TYPE_ORDER) {
    (counts[type] > 0 ? cards : quiet).push(type);
  }
  return { cards, quiet };
}

export const totalSearchCount = (counts: Record<SearchType, number>): number =>
  SEARCH_TYPE_ORDER.reduce((sum, type) => sum + counts[type], 0);

/** Parse persisted recents (untrusted preference JSON). */
export function parseSearchRecents(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const recents: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const term = entry.trim().replace(/\s+/g, " ").slice(0, 80);
    const key = normalizeSearchText(term);
    if (!term || !key || seen.has(key)) continue;
    seen.add(key);
    recents.push(term);
    if (recents.length >= SEARCH_RECENTS_CAP) break;
  }
  return recents;
}

/** Newest first, accent-insensitive dedupe, capped. */
export function pushSearchRecent(recents: readonly string[], term: string): string[] {
  const clean = term.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean || !normalizeSearchText(clean)) return [...recents];
  return parseSearchRecents([clean, ...recents]);
}

/**
 * Useful empty state: clickable terms the student plausibly
 * meant — current module/subject first, then recents — never the
 * term that just found nothing.
 */
export function searchSuggestions(input: {
  query: string;
  current: CurrentStudyContext | null;
  recents: readonly string[];
}): string[] {
  const queryKey = normalizeSearchText(input.query);
  const candidates = [
    input.current?.topicName ?? null,
    input.current?.subjectName ?? null,
    ...input.recents,
  ];
  const seen = new Set<string>([queryKey]);
  const suggestions: string[] = [];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const key = normalizeSearchText(candidate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    suggestions.push(candidate);
    if (suggestions.length >= 4) break;
  }
  return suggestions;
}

const appendUnique = <T extends { id: string }>(previous: T[], page: T[]): T[] => {
  const seen = new Set(previous.map((item) => item.id));
  return [...previous, ...page.filter((item) => !seen.has(item.id))];
};

/**
 * Merge a "Mostrar mais" page. Filtered paging appends only that
 * type and keeps the totals from the full search (the engine's
 * onlyType page carries no meaningful counts for other types);
 * "all" paging appends every type. Names always merge so rows
 * from later pages keep their subject/module metadata.
 */
export function mergeSearchPage(
  previous: GlobalSearchResults,
  page: GlobalSearchResults,
  filter: SearchFilter,
): GlobalSearchResults {
  const merged: GlobalSearchResults = {
    ...previous,
    subjectNames: { ...previous.subjectNames, ...page.subjectNames },
    topicNames: { ...previous.topicNames, ...page.topicNames },
  };
  if (filter === "all") {
    for (const type of SEARCH_TYPE_ORDER) {
      merged[type] = appendUnique(
        previous[type] as { id: string }[],
        page[type] as { id: string }[],
      ) as never;
    }
    merged.hasMore = { ...page.hasMore };
    merged.counts = { ...page.counts };
    return merged;
  }
  merged[filter] = appendUnique(
    previous[filter] as { id: string }[],
    page[filter] as { id: string }[],
  ) as never;
  merged.hasMore = { ...previous.hasMore, [filter]: page.hasMore[filter] };
  return merged;
}

export type SearchBarAction = "viewAll" | "clear" | "backToGrade";

/**
 * Pinned bar above the island: on the grade it offers "Ver tudo"
 * (grouped list); in a filtered/all list with a term it offers
 * "Limpar" (back to the useful start); filtered without a term
 * it returns to the grade. Totals ride in the summary text.
 */
export function searchBarAction(input: {
  filter: SearchFilter | null;
  hasQuery: boolean;
}): SearchBarAction {
  if (input.filter === null) return "viewAll";
  return input.hasQuery ? "clear" : "backToGrade";
}
