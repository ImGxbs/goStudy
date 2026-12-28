/**
 * Pure logic for the Descobrir aulas A+B+C mix (Gabriel approved
 * 2026-12-28): context entry opens the ready drawer (C+A hero),
 * "ver mais" expands to the B grade, generic entry opens straight
 * in the grade. Free of Expo/React imports so it is unit-testable;
 * the section component owns state, search and saving.
 */
import type { Lesson } from "@study-platform/core";
import type { LessonCandidate } from "@study-platform/discovery";

export type LessonDiscoveryMode = "sheet" | "grade";

/** How many best non-duplicates arrive pre-selected in the grade. */
export const PRESELECT_LIMIT = 3;

/** Compact "other options" rows shown under the sheet hero. */
export const SHEET_OTHER_LIMIT = 4;

/**
 * Initial presentation: a catalog deep-link that matched a real
 * subject/topic opens the drawer over the page; anything else
 * (generic shortcut, unmatched params) opens the grade directly.
 */
export function initialLessonDiscoveryMode(context: {
  matchedSubject: boolean;
  matchedTopic: boolean;
}): LessonDiscoveryMode {
  return context.matchedSubject || context.matchedTopic ? "sheet" : "grade";
}

/**
 * Honest recommendation: the first non-duplicate that carries both
 * channel and duration (the metadata the hero shows), else the
 * first non-duplicate with either, else the first non-duplicate.
 * -1 when there is nothing new to recommend (empty/all duplicates).
 */
export function recommendedLessonIndex(
  candidates: readonly LessonCandidate[],
  duplicates: ReadonlySet<number>,
): number {
  let firstNew = -1;
  let firstWithMeta = -1;
  for (let index = 0; index < candidates.length; index++) {
    if (duplicates.has(index)) continue;
    const candidate = candidates[index]!;
    if (firstNew === -1) firstNew = index;
    const hasChannel = Boolean(candidate.channelTitle?.trim());
    const hasDuration = candidate.durationSeconds !== null && candidate.durationSeconds > 0;
    if (hasChannel && hasDuration) return index;
    if ((hasChannel || hasDuration) && firstWithMeta === -1) firstWithMeta = index;
  }
  return firstWithMeta !== -1 ? firstWithMeta : firstNew;
}

/**
 * Grade pre-selection: only the best (first) `limit` non-duplicates
 * start checked — the old select-all made "Adicionar" save the
 * whole page. Duplicates ("já tem") are never pre-selected.
 */
export function preselectedLessonIndexes(
  count: number,
  duplicates: ReadonlySet<number>,
  limit: number = PRESELECT_LIMIT,
): Set<number> {
  const selected = new Set<number>();
  for (let index = 0; index < count && selected.size < limit; index++) {
    if (!duplicates.has(index)) selected.add(index);
  }
  return selected;
}

/**
 * Selection after "load more": the user's existing choices are kept
 * exactly (deselections included); new items only top the selection
 * back up to `limit` when the user had fewer than that checked.
 */
export function loadMoreSelection(
  previous: ReadonlySet<number>,
  previousCount: number,
  totalCount: number,
  duplicates: ReadonlySet<number>,
  limit: number = PRESELECT_LIMIT,
): Set<number> {
  const selected = new Set([...previous].filter((index) => index < previousCount));
  for (let index = previousCount; index < totalCount && selected.size < limit; index++) {
    if (!duplicates.has(index)) selected.add(index);
  }
  return selected;
}

/**
 * Intent chip query: append the intent ("Revisão", "Exercícios",
 * module name) to the current query, replacing a previously applied
 * known intent instead of stacking them, and never duplicating an
 * intent the query already carries.
 */
export function intentQuery(
  query: string,
  intent: string,
  knownIntents: readonly string[] = [],
): string {
  const trimmedIntent = intent.trim();
  let base = query.trim();
  if (!trimmedIntent) return base;
  for (const known of knownIntents) {
    const knownTrimmed = known.trim();
    if (!knownTrimmed || knownTrimmed.toLowerCase() === trimmedIntent.toLowerCase()) continue;
    if (base.toLowerCase().endsWith(` ${knownTrimmed.toLowerCase()}`)) {
      base = base.slice(0, base.length - knownTrimmed.length).trim();
    }
  }
  if (!base) return trimmedIntent;
  if (base.toLowerCase().includes(trimmedIntent.toLowerCase())) return base;
  return `${base} ${trimmedIntent}`;
}

/**
 * Destination label for the summary bar / hero reason:
 * "Matemática · Funções", playlist appended when chosen. Null when
 * nothing is inferred yet (the UI falls back to a generic line).
 */
export function destinationLabel(destination: {
  subjectName?: string | null | undefined;
  topicName?: string | null | undefined;
  playlistName?: string | null | undefined;
}): string | null {
  const parts = [destination.subjectName, destination.topicName, destination.playlistName]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Compact sheet rows: candidates after the recommended hero, in
 * search order, capped. Duplicates stay visible (marked "já tem")
 * instead of silently vanishing.
 */
export function sheetOtherIndexes(
  count: number,
  recommendedIndex: number,
  limit: number = SHEET_OTHER_LIMIT,
): number[] {
  const indexes: number[] = [];
  for (let index = 0; index < count && indexes.length < limit; index++) {
    if (index !== recommendedIndex) indexes.push(index);
  }
  return indexes;
}

/**
 * The saved lesson matching a candidate (same YouTube ref or URL),
 * for watch-without-saving and "Assistir a primeira" after refresh.
 */
export function findSavedLesson(
  candidate: Pick<LessonCandidate, "externalId" | "url">,
  lessons: readonly Lesson[],
): Lesson | null {
  return (
    lessons.find(
      (lesson) =>
        (lesson.provider === "youtube" && lesson.providerRef === candidate.externalId) ||
        (lesson.url !== null && lesson.url === candidate.url),
    ) ?? null
  );
}
