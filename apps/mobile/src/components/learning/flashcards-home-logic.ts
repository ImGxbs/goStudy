/**
 * Flashcards A (Gabriel, 2026-12-28): "Revisar primeiro" home.
 * Pure helpers for the single review hero — real due counts split
 * by subject (top 3 + "+N" so many subjects still fit) and a
 * display-only cleanup of the raw YouTube lesson title (hashtags
 * out of the UI; the original title keeps feeding generation).
 */

export interface DueSubjectSplit {
  /** Top subjects by due count, descending. */
  top: { subjectId: string; count: number }[];
  /** Due cards in subjects beyond the top list. */
  restCount: number;
  /** Total due cards counted. */
  total: number;
}

export function dueSplitBySubject(
  cards: readonly { subjectId: string; dueAt: string }[],
  nowIso: string,
  topLimit = 3,
): DueSubjectSplit {
  const counts = new Map<string, number>();
  let total = 0;
  for (const card of cards) {
    if (card.dueAt > nowIso) continue;
    total += 1;
    counts.set(card.subjectId, (counts.get(card.subjectId) ?? 0) + 1);
  }
  const sorted = [...counts.entries()]
    .map(([subjectId, count]) => ({ subjectId, count }))
    .sort((a, b) => b.count - a.count || a.subjectId.localeCompare(b.subjectId));
  const top = sorted.slice(0, Math.max(0, topLimit));
  const restCount = sorted.slice(top.length).reduce((sum, entry) => sum + entry.count, 0);
  return { top, restCount, total };
}

/**
 * Display-only lesson title: strips hashtags (and the separators
 * they leave behind) so "Geometria - Introdução #matematica
 * #videoaula" reads as a lesson, not a YouTube description.
 * Falls back to the trimmed original when nothing else remains.
 */
export function cleanLessonTitle(title: string): string {
  const cleaned = title
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s\-–—|·:;,]+$/u, "")
    .trim();
  return cleaned.length > 0 ? cleaned : title.trim();
}
