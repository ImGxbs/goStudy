/**
 * Pre-APK report-question quality flag — pure logic.
 *
 * One post-attempt tap flags a question: it is hidden from every
 * draw/bank/search (repository-enforced via qualityFlaggedAt) and
 * a replacement need is queued here. The next practice preparation
 * fills the need from the keyless sources (expanded bank → ENEM →
 * OpenTDB → AI last resort) exactly like any other deficit, so
 * the student never reviews, chooses or confirms anything.
 * Attempt history and provenance stay untouched.
 */
import type { Difficulty, Question } from "@study-platform/core";

export interface ReplacementNeed {
  subjectId: string;
  topicId: string | null;
  difficulty: Difficulty;
  queuedAt: string;
}

/** Queue cap: a burst of reports cannot create unbounded fill work. */
export const REPLACEMENT_QUEUE_CAP = 20;

export function parseReplacementQueue(raw: string | null): ReplacementNeed[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ReplacementNeed =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as ReplacementNeed).subjectId === "string" &&
        ((entry as ReplacementNeed).topicId === null ||
          typeof (entry as ReplacementNeed).topicId === "string") &&
        ["easy", "medium", "hard"].includes((entry as ReplacementNeed).difficulty) &&
        typeof (entry as ReplacementNeed).queuedAt === "string",
    );
  } catch {
    return [];
  }
}

/** Append a need; identical subject/topic/difficulty needs merge. */
export function enqueueReplacement(
  queue: readonly ReplacementNeed[],
  need: ReplacementNeed,
): ReplacementNeed[] {
  const exists = queue.some(
    (entry) =>
      entry.subjectId === need.subjectId &&
      entry.topicId === need.topicId &&
      entry.difficulty === need.difficulty,
  );
  if (exists) return [...queue];
  return [...queue, need].slice(-REPLACEMENT_QUEUE_CAP);
}

/** Remove fulfilled needs (by identity of subject/topic/difficulty). */
export function consumeReplacements(
  queue: readonly ReplacementNeed[],
  fulfilled: readonly ReplacementNeed[],
): ReplacementNeed[] {
  return queue.filter(
    (entry) =>
      !fulfilled.some(
        (done) =>
          done.subjectId === entry.subjectId &&
          done.topicId === entry.topicId &&
          done.difficulty === entry.difficulty,
      ),
  );
}

/** The replacement need a reported question creates. */
export function replacementNeedFor(question: Question, nowIso: string): ReplacementNeed {
  return {
    subjectId: question.subjectId,
    topicId: question.topicId,
    difficulty: question.difficulty,
    queuedAt: nowIso,
  };
}

/** Flagged questions are hidden; everything else draws normally. */
export function isQualityFlagged(question: Question): boolean {
  return question.qualityFlaggedAt !== null;
}

export function withoutQualityFlagged<T extends Question>(questions: readonly T[]): T[] {
  return questions.filter((question) => !isQualityFlagged(question));
}
