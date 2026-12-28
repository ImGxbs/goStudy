/**
 * Player A+B (Cinema + trilha × Folha de estudo): pure layout
 * decisions for the redesigned lesson player. The segmented only
 * carries tabs that can actually render — no diagram match means
 * no Apoio tab (never an empty tab or placeholder), and Praticar /
 * Cartões exist only when the caller wired the normal flow entry.
 * Initial tab is Apoio when a diagram matched, else Praticar,
 * else Cartões (the proposal Gabriel approved).
 */
export type LessonPlayerTab = "support" | "practice" | "cards";

export function lessonPlayerTabs(input: {
  hasSupportDiagram: boolean;
  hasPractice: boolean;
  hasCards: boolean;
}): LessonPlayerTab[] {
  const tabs: LessonPlayerTab[] = [];
  if (input.hasSupportDiagram) tabs.push("support");
  if (input.hasPractice) tabs.push("practice");
  if (input.hasCards) tabs.push("cards");
  return tabs;
}

export function initialLessonPlayerTab(tabs: readonly LessonPlayerTab[]): LessonPlayerTab | null {
  return tabs[0] ?? null;
}

/**
 * "Faltam ~12 min" only with real data: a known duration and a
 * measured fraction strictly inside the lesson. Unknown duration,
 * not started, or finished render nothing — never an invented
 * remaining time.
 */
export function remainingMinutes(input: {
  durationSeconds: number | null | undefined;
  fraction: number | null | undefined;
}): number | null {
  const { durationSeconds, fraction } = input;
  if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return null;
  if (fraction <= 0 || fraction >= 1) return null;
  const remaining = Math.ceil((durationSeconds * (1 - fraction)) / 60);
  return remaining > 0 ? remaining : null;
}

/**
 * Due cards that belong to this lesson's module: same subject, and
 * same topic when the lesson has one. The Cartões tab shows the
 * first front only — the back never enters this selection.
 */
export function moduleDueCards<T extends { subjectId: string; topicId: string | null }>(
  due: readonly T[],
  lesson: { subjectId: string | null; topicId: string | null },
): T[] {
  if (!lesson.subjectId) return [];
  return due.filter(
    (card) =>
      card.subjectId === lesson.subjectId &&
      (lesson.topicId === null || card.topicId === lesson.topicId),
  );
}
