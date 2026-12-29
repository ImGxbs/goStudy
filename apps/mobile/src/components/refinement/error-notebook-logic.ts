/**
 * Caderno de erros A (Gabriel, 2026-12-28): pure composition for
 * the "Dominar hoje" screen. The motor (wrongReturnStates /
 * dueWrongReturns / errorNotebookGroups) is untouched — this file
 * only derives what the sketch shows from its real output:
 * the hero's due split by subject, today's cross-group session in
 * motor order, the almost-mastering queue behind the pinned bar
 * and the next return date when nothing came back today.
 */
import {
  dueWrongReturns,
  type ErrorNotebookEntry,
  type ErrorNotebookGroup,
  type WrongReturnState,
} from "../../refinement/refinement-logic";

/**
 * Session size for every re-practice started from this screen:
 * today's cross-group session, one group, or the almost-mastering
 * queue. Reuses the long-standing group slice(0, 20); the rest
 * stays in the notebook for the next round.
 */
export const ERROR_SESSION_CAP = 20;

export interface DueSubjectSplit {
  /** Top subjects by real dueCount, at most 3. */
  top: { subjectId: string; count: number }[];
  /** Due questions in every subject past the top 3. */
  restCount: number;
  total: number;
}

/**
 * Hero split: dueCount aggregated per subject (a subject can own
 * several groups — "Português" + "Português · Leitura" sum here),
 * top 3 + rest, so the line fits however many subjects returned.
 */
export function dueSplitBySubject(groups: readonly ErrorNotebookGroup[]): DueSubjectSplit {
  const bySubject = new Map<string, number>();
  for (const group of groups) {
    if (group.dueCount <= 0) continue;
    bySubject.set(group.subjectId, (bySubject.get(group.subjectId) ?? 0) + group.dueCount);
  }
  const sorted = [...bySubject.entries()]
    .map(([subjectId, count]) => ({ subjectId, count }))
    .sort((a, b) => b.count - a.count || a.subjectId.localeCompare(b.subjectId));
  const top = sorted.slice(0, 3);
  const total = sorted.reduce((sum, entry) => sum + entry.count, 0);
  return { top, restCount: total - top.reduce((sum, entry) => sum + entry.count, 0), total };
}

/**
 * Group rows order (unchanged from the previous screen): most
 * returned today first, then most confident errors, then most
 * errors overall.
 */
export function sortNotebookGroups(groups: readonly ErrorNotebookGroup[]): ErrorNotebookGroup[] {
  const confident = (group: ErrorNotebookGroup) =>
    group.entries.filter((entry) => entry.highConfidenceError).length;
  const wrongTotal = (group: ErrorNotebookGroup) =>
    group.entries.reduce((sum, entry) => sum + entry.wrongCount, 0);
  return [...groups].sort(
    (a, b) =>
      b.dueCount - a.dueCount ||
      confident(b) - confident(a) ||
      wrongTotal(b) - wrongTotal(a) ||
      a.key.localeCompare(b.key),
  );
}

/**
 * "Refazer as de hoje": every due return across groups, in the
 * motor's own order (confident error first, then real errors by
 * due date, then confirm-mastery), capped per round. Ids with no
 * question on this device are dropped before the cap so a missing
 * question never eats a slot.
 */
export function todaySessionQuestionIds(
  states: ReadonlyMap<string, WrongReturnState>,
  availableIds: ReadonlySet<string>,
  nowIso: string,
  cap: number = ERROR_SESSION_CAP,
): string[] {
  return dueWrongReturns(states, nowIso, Number.MAX_SAFE_INTEGER)
    .map((state) => state.questionId)
    .filter((id) => availableIds.has(id))
    .slice(0, Math.max(0, cap));
}

/**
 * Almost mastering (pinned bar + its drawer): questions that
 * already earned at least one spaced, hint-free correct session.
 * Due ones first, then by next return, so the queue reads in the
 * order the student can actually finish them.
 */
export function almostMasteringEntries(
  groups: readonly ErrorNotebookGroup[],
): ErrorNotebookEntry[] {
  return groups
    .flatMap((group) => group.entries)
    .filter((entry) => entry.spacedCorrectSessions >= 1)
    .sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") ||
        b.spacedCorrectSessions - a.spacedCorrectSessions ||
        b.wrongCount - a.wrongCount ||
        a.questionId.localeCompare(b.questionId),
    );
}

/** Soonest future return across the notebook, or null if none. */
export function nextReturnAt(groups: readonly ErrorNotebookGroup[], nowIso: string): string | null {
  let next: string | null = null;
  for (const group of groups) {
    for (const entry of group.entries) {
      if (entry.dueAt && entry.dueAt > nowIso && (next === null || entry.dueAt < next)) {
        next = entry.dueAt;
      }
    }
  }
  return next;
}

/**
 * Progress dots inside the group drawer (sketch C mix-in): filled
 * = spaced correct sessions already earned, capped at the 2 the
 * motor's consolidated path asks for. The label next to the dots
 * carries the real count ("acertos espaçados"), so a third
 * session still owed never reads as "done".
 */
export function spacedDots(entry: Pick<ErrorNotebookEntry, "spacedCorrectSessions">): {
  filled: number;
  total: number;
} {
  return { filled: Math.min(Math.max(entry.spacedCorrectSessions, 0), 2), total: 2 };
}
