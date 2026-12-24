/**
 * Empirical local difficulty re-tiering (Slice 3 learning/content).
 *
 * Sources without a real per-question difficulty (ENEM above all)
 * are banked as "medium", so Fixação's 5 easy / 4 medium / 1 hard
 * quota used to treat every ENEM question as medium forever, and
 * extracted vestibulinho questions (banked "easy") likewise. The
 * student's own real attempts are the only honest local signal:
 * this module re-tiers a question from its attempt history with
 * Bayesian shrinkage toward the stored difficulty as a prior, so
 * one lucky/unlucky answer never flips a tier but consistent
 * evidence does (two correct ENEM-mediums -> easy for this student,
 * two wrong -> hard). No manual marking, no server, no invented
 * difficulty for never-attempted questions (prior stands).
 *
 * Evidence weighting:
 * - graded attempts only (pretest/deleted/ungraded excluded);
 * - wrong = 1 attempt, 0 credit; correct without hint = 1/1;
 * - correct with any hint (incl. repair-retry) = 1 attempt, 0.5
 *   credit — hinted success is partial evidence, not mastery;
 * - partial scores use the score as credit.
 * Prior: 3 pseudo-attempts at the stored tier's expected rate
 * (easy 0.80, medium 0.55, hard 0.30). Posterior rate >= 0.70
 * re-tiers easy, <= 0.40 hard, otherwise medium.
 *
 * Applied to the practice pool for Fixação/Dia/Revisar/Desafie-se
 * quotas (practice-service eligiblePool); Simulado keeps the stored
 * difficulty so its exam-like distribution is not personalized.
 * The stored row is never rewritten — re-tiering is derived, so it
 * recomputes identically after a .studyprofile import.
 */
import type { Difficulty } from "@study-platform/core";

export interface EmpiricalAttemptFact {
  questionId: string;
  isCorrect: boolean | null;
  score: number | null;
  hintLevel?: number | null;
  context?: string | null;
  deletedAt?: string | null;
}

export interface EmpiricalDifficulty {
  /** Effective tier for quota draws (stored prior + evidence). */
  difficulty: Difficulty;
  /** Stored tier the prior came from. */
  storedDifficulty: Difficulty;
  /** Graded attempts that counted as evidence. */
  attempts: number;
  /** Posterior correct rate (prior + evidence), 0..1. */
  correctRate: number;
  /** True when evidence moved the question off its stored tier. */
  retiered: boolean;
}

export const EMPIRICAL_PRIOR_WEIGHT = 3;
export const EMPIRICAL_PRIOR_RATE: Record<Difficulty, number> = {
  easy: 0.8,
  medium: 0.55,
  hard: 0.3,
};
export const EMPIRICAL_EASY_RATE = 0.7;
export const EMPIRICAL_HARD_RATE = 0.4;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function evidenceCredit(fact: EmpiricalAttemptFact): number | null {
  if (fact.deletedAt || fact.context === "pretest") return null;
  if (fact.isCorrect === null && fact.score === null) return null;
  const credit =
    fact.score !== null && Number.isFinite(fact.score)
      ? clamp01(fact.score)
      : fact.isCorrect
        ? 1
        : 0;
  // Hinted success (AI hint ladder or repair retry) is half credit.
  if (credit > 0 && (fact.hintLevel ?? 0) >= 1) return credit * 0.5;
  return credit;
}

/** Re-tier one question from its own attempts (any order). */
export function empiricalDifficulty(
  storedDifficulty: Difficulty,
  facts: readonly EmpiricalAttemptFact[],
): EmpiricalDifficulty {
  let attempts = 0;
  let credit = 0;
  for (const fact of facts) {
    const value = evidenceCredit(fact);
    if (value === null) continue;
    attempts += 1;
    credit += value;
  }
  const correctRate =
    (EMPIRICAL_PRIOR_RATE[storedDifficulty] * EMPIRICAL_PRIOR_WEIGHT + credit) /
    (EMPIRICAL_PRIOR_WEIGHT + attempts);
  // Epsilon: exact-boundary posteriors (easy prior + 3 wrong = 0.40)
  // must land on the hard side despite float representation.
  const difficulty: Difficulty =
    correctRate >= EMPIRICAL_EASY_RATE - 1e-9
      ? "easy"
      : correctRate <= EMPIRICAL_HARD_RATE + 1e-9
        ? "hard"
        : "medium";
  return {
    difficulty,
    storedDifficulty,
    attempts,
    correctRate,
    retiered: difficulty !== storedDifficulty,
  };
}

/**
 * Effective difficulty per question id, only for questions with at
 * least one graded attempt (others keep their stored tier and need
 * no entry). Questions absent from `questions` are ignored.
 */
export function empiricalDifficultyByQuestion(
  questions: readonly { id: string; difficulty: Difficulty }[],
  attempts: readonly EmpiricalAttemptFact[],
): Map<string, EmpiricalDifficulty> {
  const storedById = new Map(questions.map((q) => [q.id, q.difficulty]));
  const factsById = new Map<string, EmpiricalAttemptFact[]>();
  for (const attempt of attempts) {
    if (!storedById.has(attempt.questionId)) continue;
    const list = factsById.get(attempt.questionId) ?? [];
    list.push(attempt);
    factsById.set(attempt.questionId, list);
  }
  const out = new Map<string, EmpiricalDifficulty>();
  for (const [questionId, facts] of factsById) {
    const result = empiricalDifficulty(storedById.get(questionId) ?? "medium", facts);
    if (result.attempts > 0) out.set(questionId, result);
  }
  return out;
}

/**
 * Pool copy with empirical tiers applied (stored tier preserved on
 * `storedDifficulty` for honest labeling). Untouched questions pass
 * through unchanged.
 */
export function applyEmpiricalDifficulty<T extends { id: string; difficulty: Difficulty }>(
  pool: readonly T[],
  empirical: ReadonlyMap<string, EmpiricalDifficulty>,
): (T & { storedDifficulty?: Difficulty })[] {
  return pool.map((question) => {
    const result = empirical.get(question.id);
    if (!result || !result.retiered) return question;
    return { ...question, difficulty: result.difficulty, storedDifficulty: question.difficulty };
  });
}
