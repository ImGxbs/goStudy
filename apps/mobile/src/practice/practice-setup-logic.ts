/**
 * Setup B (Gabriel, 2026-12-28): the Fixação / Desafie-se /
 * Simulado setup follows the tab language — a direct question,
 * search, a 2-column grid of colorful tiles with the recommended
 * choice pre-selected, "ver todas" for the long tail, and a fixed
 * summary bar above the island. These pure helpers decide the
 * pre-selection, the tile order (viable choices first, thin ones
 * last with an honest count) and the visible window, so the
 * component only renders.
 */
import { normalizeSearchText } from "@study-platform/core";

/** Tiles shown before "ver todas" (3 rows of 2, as sketched). */
export const SETUP_GRID_LIMIT = 6;

/** A subject/module/track is "thin" below one full session. */
export const FIXATION_SESSION_SIZE = 10;
export const CHALLENGE_MIN_HARD = 5;
export const SIMULADO_MIN_QUESTIONS = 40;

export interface SetupAttemptFact {
  subjectId: string;
  topicId: string | null;
  answeredAt: string;
}

function latestAttemptSubjectId(
  attempts: readonly SetupAttemptFact[],
  validSubjectIds: ReadonlySet<string>,
): string | null {
  let best: SetupAttemptFact | null = null;
  let bestAt = Number.NEGATIVE_INFINITY;
  for (const attempt of attempts) {
    if (!validSubjectIds.has(attempt.subjectId)) continue;
    const at = Date.parse(attempt.answeredAt);
    if (Number.isFinite(at) && at > bestAt) {
      best = attempt;
      bestAt = at;
    }
  }
  return best?.subjectId ?? null;
}

/**
 * Fixação pre-selection: the subject practiced most recently,
 * else the first subject (profile/track order) that can fill a
 * session, else the first with any questions, else the first.
 * Null only when there are no subjects at all.
 */
export function recommendedFixationSubjectId(
  subjects: readonly { id: string }[],
  counts: Readonly<Record<string, number>>,
  attempts: readonly SetupAttemptFact[],
): string | null {
  if (subjects.length === 0) return null;
  const recent = latestAttemptSubjectId(attempts, new Set(subjects.map((s) => s.id)));
  if (recent) return recent;
  const viable = subjects.find((s) => (counts[s.id] ?? 0) >= FIXATION_SESSION_SIZE);
  if (viable) return viable.id;
  const any = subjects.find((s) => (counts[s.id] ?? 0) > 0);
  return (any ?? subjects[0])!.id;
}

export interface SetupModuleFact {
  subjectId: string;
  topicId: string;
  hardCount: number;
}

/**
 * Desafie-se pre-selection: the module of the most recent attempt
 * (walking subtopics up to their root module), else the first
 * module that can fill a 5-hard session, else the first module.
 */
export function recommendedChallengeTopicId(
  modules: readonly SetupModuleFact[],
  attempts: readonly SetupAttemptFact[],
  parentByTopicId: ReadonlyMap<string, string | null>,
): string | null {
  if (modules.length === 0) return null;
  const moduleIds = new Set(modules.map((m) => m.topicId));
  let bestTopic: string | null = null;
  let bestAt = Number.NEGATIVE_INFINITY;
  for (const attempt of attempts) {
    if (!attempt.topicId) continue;
    const at = Date.parse(attempt.answeredAt);
    if (!Number.isFinite(at) || at <= bestAt) continue;
    let cursor: string | null = attempt.topicId;
    const seen = new Set<string>();
    while (cursor && !moduleIds.has(cursor) && !seen.has(cursor)) {
      seen.add(cursor);
      cursor = parentByTopicId.get(cursor) ?? null;
    }
    if (cursor && moduleIds.has(cursor)) {
      bestTopic = cursor;
      bestAt = at;
    }
  }
  if (bestTopic) return bestTopic;
  const viable = modules.find((m) => m.hardCount >= CHALLENGE_MIN_HARD);
  return (viable ?? modules[0])!.topicId;
}

/**
 * Simulado pre-selection: the goal track when it is offered,
 * else the first regular track, else the first track.
 */
export function recommendedSimuladoTrackId(
  tracks: readonly { id: string; group: string }[],
  goalTrackId: string | null,
): string | null {
  if (tracks.length === 0) return null;
  if (goalTrackId && tracks.some((track) => track.id === goalTrackId)) return goalTrackId;
  const regular = tracks.find((track) => track.group !== "vestibulinhos");
  return (regular ?? tracks[0])!.id;
}

/**
 * Tile order: the pre-selected/recommended tile first (it is the
 * confirmation the screen opens on, as sketched), then viable
 * tiles in their original order, then thin tiles — a subject with
 * 3 questions never poses as an equal of one with 917.
 */
export function orderSetupTiles<T>(
  items: readonly T[],
  options: {
    idOf: (item: T) => string;
    countOf: (item: T) => number;
    thinBelow: number;
    firstId: string | null;
  },
): T[] {
  const first = options.firstId
    ? items.filter((item) => options.idOf(item) === options.firstId)
    : [];
  const rest = items.filter((item) => options.idOf(item) !== options.firstId);
  const viable = rest.filter((item) => options.countOf(item) >= options.thinBelow);
  const thin = rest.filter((item) => options.countOf(item) < options.thinBelow);
  return [...first, ...viable, ...thin];
}

export interface SetupGridWindow<T> {
  visible: T[];
  /** Matching tiles hidden behind "ver todas" (0 while searching). */
  hiddenCount: number;
  /** Tiles matching the search (all tiles when not searching). */
  matchCount: number;
  searching: boolean;
}

/**
 * Visible window of the tile grid. Searching shows every match
 * (accent-insensitive, every token must hit); otherwise the
 * first `limit` tiles show until expanded — with the selected
 * tile always inside the window, so collapsing never hides the
 * current choice.
 */
export function setupGridWindow<T>(
  items: readonly T[],
  options: {
    search: string;
    expanded: boolean;
    selectedId: string | null;
    idOf: (item: T) => string;
    searchTextOf: (item: T) => string;
    limit?: number;
  },
): SetupGridWindow<T> {
  const limit = options.limit ?? SETUP_GRID_LIMIT;
  const query = normalizeSearchText(options.search).trim();
  const tokens = query ? query.split(/\s+/) : [];
  const searching = tokens.length > 0;
  const matches = searching
    ? items.filter((item) => {
        const haystack = normalizeSearchText(options.searchTextOf(item));
        return tokens.every((token) => haystack.includes(token));
      })
    : [...items];
  if (searching || options.expanded || matches.length <= limit) {
    return { visible: matches, hiddenCount: 0, matchCount: matches.length, searching };
  }
  const visible = matches.slice(0, limit);
  const selectedIndex = options.selectedId
    ? matches.findIndex((item) => options.idOf(item) === options.selectedId)
    : -1;
  if (selectedIndex >= limit) {
    visible[limit - 1] = matches[selectedIndex]!;
  }
  return {
    visible,
    hiddenCount: matches.length - limit,
    matchCount: matches.length,
    searching,
  };
}
