/**
 * Theory package slices 4 + 8 (RETENTION-DESIGN-THEORIES.md):
 *
 * 4. Honest near milestones (goal gradient / endowed progress):
 *    "Faltam 3 acertos para fechar Funções", derived only from real
 *    module progress and the SAME explainable mastery thresholds
 *    moduleMastery() uses — never inflated, hidden when far away,
 *    not started, or already complete. The remaining count is the
 *    exact number of additional correct answers (on new questions)
 *    and/or lessons that would satisfy a mastery path, so the line
 *    is a true conditional, not a motivational estimate.
 *
 * 8. Peak-end closing: a session result ends on a real win (a
 *    corrected trap, a level-up, a strong area, the score itself)
 *    plus a one-line summary and a next step that is already
 *    decided. Celebration is reserved for real milestones; a poor
 *    result gets an honest headline and a concrete small next step,
 *    never fake praise. No guilt, no random reward.
 *
 * Pure logic, no React Native imports, unit-tested.
 */
import { moduleMastery, rootTopicId, type MasteryOverride } from "../refinement/refinement-logic";

/* Slice 4: honest near milestones -------------------------------------- */

/** A milestone only shows when this many real actions remain. */
export const NEAR_MILESTONE_MAX_REMAINING = 5;

export interface NearMilestoneInput {
  topicId: string;
  subjectId?: string | null;
  moduleName: string;
  subjectName?: string | null;
  lessonsTotal: number;
  lessonsCompleted: number;
  lessonsOpened: number;
  gradedAttempts: number;
  correctAttempts: number;
  distinctQuestionsAttempted: number;
  override?: MasteryOverride | null;
  consolidatedFraction?: number | null;
}

export type NearMilestonePath = "lessonsPractice" | "practice" | "consolidated";

export interface NearMilestone {
  topicId: string;
  subjectId: string | null;
  moduleName: string;
  subjectName: string | null;
  /** Lessons still to complete on the chosen mastery path. */
  lessonsNeeded: number;
  /** Additional correct answers (new questions) still needed. */
  correctNeeded: number;
  /** lessonsNeeded + correctNeeded; 1..NEAR_MILESTONE_MAX_REMAINING. */
  remaining: number;
  path: NearMilestonePath;
  /** Real credit so far (endowed progress, never inflated). */
  lessonsCompleted: number;
  lessonsTotal: number;
  gradedAttempts: number;
  correctAttempts: number;
  /** moduleMastery score 0..100, unchanged by this derivation. */
  score: number;
}

function nonNegInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * Smallest n >= 0 of additional correct answers on NEW questions so
 * graded+n >= minGraded, distinct+n >= minDistinct and accuracy
 * (correct+n)/(graded+n) >= minAccuracy. Null when unreachable in a
 * sane bound (accuracy can always be repaired eventually, but a
 * huge n is "far" and the milestone must hide, not promise).
 */
function correctAnswersNeeded(input: {
  graded: number;
  correct: number;
  distinct: number;
  minGraded: number;
  minDistinct: number;
  minAccuracy: number;
}): number | null {
  const floor = Math.max(0, input.minGraded - input.graded, input.minDistinct - input.distinct);
  // (correct+n) >= acc*(graded+n)  <=>  n*(1-acc) >= acc*graded-correct
  const deficit = input.minAccuracy * input.graded - input.correct;
  const byAccuracy = deficit <= 0 ? 0 : Math.ceil(deficit / (1 - input.minAccuracy) - 1e-9);
  const needed = Math.max(floor, byAccuracy);
  return needed <= 200 ? needed : null;
}

/**
 * The near milestone for one module, or null when it must hide:
 * already mastered (any path or override), not started (no real
 * action to credit yet), or more than NEAR_MILESTONE_MAX_REMAINING
 * real actions away on every mastery path.
 */
export function nearMilestoneForModule(raw: NearMilestoneInput): NearMilestone | null {
  const lessonsTotal = nonNegInt(raw.lessonsTotal);
  const lessonsCompleted = Math.min(
    nonNegInt(raw.lessonsCompleted),
    lessonsTotal || Number.MAX_SAFE_INTEGER,
  );
  const lessonsOpened = nonNegInt(raw.lessonsOpened);
  const graded = nonNegInt(raw.gradedAttempts);
  const correct = Math.min(nonNegInt(raw.correctAttempts), graded);
  const distinct = Math.min(nonNegInt(raw.distinctQuestionsAttempted), graded);
  const consolidatedFraction =
    raw.consolidatedFraction == null || !Number.isFinite(raw.consolidatedFraction)
      ? null
      : Math.min(1, Math.max(0, raw.consolidatedFraction));

  const mastery = moduleMastery({
    topicId: raw.topicId,
    lessonsTotal,
    lessonsCompleted,
    lessonsOpened,
    gradedAttempts: graded,
    correctAttempts: correct,
    distinctQuestionsAttempted: distinct,
    override: raw.override ?? null,
    consolidatedFraction,
  });
  // Complete (incl. manual override) or nothing real to credit yet.
  if (mastery.state === "mastered") return null;
  if (lessonsCompleted === 0 && graded === 0) return null;

  const paths: { path: NearMilestonePath; lessonsNeeded: number; correctNeeded: number }[] = [];

  // Path A: >=80% lessons + >=5 graded at >=80% accuracy.
  if (lessonsTotal > 0) {
    const lessonsNeeded = Math.max(0, Math.ceil(0.8 * lessonsTotal) - lessonsCompleted);
    const correctNeeded = correctAnswersNeeded({
      graded,
      correct,
      distinct,
      minGraded: 5,
      minDistinct: 0,
      minAccuracy: 0.8,
    });
    if (correctNeeded !== null) {
      paths.push({ path: "lessonsPractice", lessonsNeeded, correctNeeded });
    }
  }
  // Path B: >=10 graded over >=8 distinct questions at >=85%.
  const practiceNeeded = correctAnswersNeeded({
    graded,
    correct,
    distinct,
    minGraded: 10,
    minDistinct: 8,
    minAccuracy: 0.85,
  });
  if (practiceNeeded !== null) {
    paths.push({ path: "practice", lessonsNeeded: 0, correctNeeded: practiceNeeded });
  }
  // Path C: successive relearning already consolidated >=60% +
  // >=8 graded at >=75%. Only when consolidation is ALREADY real —
  // future consolidation is never promised.
  if ((consolidatedFraction ?? 0) >= 0.6) {
    const consolidatedNeeded = correctAnswersNeeded({
      graded,
      correct,
      distinct,
      minGraded: 8,
      minDistinct: 0,
      minAccuracy: 0.75,
    });
    if (consolidatedNeeded !== null) {
      paths.push({ path: "consolidated", lessonsNeeded: 0, correctNeeded: consolidatedNeeded });
    }
  }

  const best = paths
    .map((entry) => ({ ...entry, remaining: entry.lessonsNeeded + entry.correctNeeded }))
    .filter((entry) => entry.remaining >= 1 && entry.remaining <= NEAR_MILESTONE_MAX_REMAINING)
    .sort(
      (a, b) =>
        a.remaining - b.remaining ||
        a.correctNeeded - b.correctNeeded ||
        a.lessonsNeeded - b.lessonsNeeded,
    )[0];
  if (!best) return null;

  return {
    topicId: raw.topicId,
    subjectId: raw.subjectId ?? null,
    moduleName: raw.moduleName,
    subjectName: raw.subjectName ?? null,
    lessonsNeeded: best.lessonsNeeded,
    correctNeeded: best.correctNeeded,
    remaining: best.remaining,
    path: best.path,
    lessonsCompleted,
    lessonsTotal,
    gradedAttempts: graded,
    correctAttempts: correct,
    score: mastery.score,
  };
}

/** Closest honest milestone across modules (ties: higher score). */
export function pickNearMilestone(inputs: readonly NearMilestoneInput[]): NearMilestone | null {
  const candidates = inputs
    .map((input, index) => ({ milestone: nearMilestoneForModule(input), index }))
    .filter(
      (entry): entry is { milestone: NearMilestone; index: number } => entry.milestone !== null,
    )
    .sort(
      (a, b) =>
        a.milestone.remaining - b.milestone.remaining ||
        b.milestone.score - a.milestone.score ||
        a.index - b.index,
    );
  return candidates[0]?.milestone ?? null;
}

/* Candidate aggregation (same evidence rules as refinement-service) ---- */

export interface NearMilestoneSubjectRef {
  id: string;
  name: string;
}
export interface NearMilestoneTopicRef {
  id: string;
  subjectId: string;
  parentTopicId: string | null;
  name: string;
  sortOrder?: number;
}
export interface NearMilestoneLessonRef {
  topicId: string | null;
  completedAt: string | null;
  lastOpenedAt: string | null;
}
export interface NearMilestoneQuestionRef {
  id: string;
  topicId: string | null;
}
export interface NearMilestoneAttemptRef {
  questionId: string;
  isCorrect: boolean | null;
  deletedAt?: string | null;
  context?: string | null;
}

/**
 * Fraction of a module's attempted concepts consolidated across
 * spaced sessions (mirrors refinement-service), or null when no
 * concept of the module was attempted yet.
 */
export function consolidatedFractionForModule(
  moduleTopicId: string,
  topics: readonly NearMilestoneTopicRef[],
  consolidations: ReadonlyMap<string, { consolidated: boolean }>,
): number | null {
  const conceptIds = [
    moduleTopicId,
    ...topics.filter((entry) => entry.parentTopicId === moduleTopicId).map((entry) => entry.id),
  ];
  const attempted = conceptIds.filter((id) => consolidations.has(id));
  if (attempted.length === 0) return null;
  return attempted.filter((id) => consolidations.get(id)?.consolidated).length / attempted.length;
}

/**
 * Per-module inputs from raw profile data. Attempt evidence matches
 * module mastery exactly: graded attempts only, pretest excluded
 * (unscored diagnostic), deleted excluded, subtopics rolled up to
 * their root module. Answers are never read here.
 */
export function nearMilestoneCandidates(input: {
  subjects: readonly NearMilestoneSubjectRef[];
  topics: readonly NearMilestoneTopicRef[];
  lessons: readonly NearMilestoneLessonRef[];
  questions: readonly NearMilestoneQuestionRef[];
  attempts: readonly NearMilestoneAttemptRef[];
  overrides?: Readonly<Record<string, MasteryOverride>> | null;
  consolidations?: ReadonlyMap<string, { consolidated: boolean }> | null;
}): NearMilestoneInput[] {
  const topicsById = new Map(input.topics.map((topic) => [topic.id, topic]));
  const questionById = new Map(input.questions.map((question) => [question.id, question]));
  const stats = new Map<string, { graded: number; correct: number; distinct: Set<string> }>();
  for (const attempt of input.attempts) {
    if (attempt.deletedAt || attempt.isCorrect === null || attempt.context === "pretest") {
      continue;
    }
    const question = questionById.get(attempt.questionId);
    if (!question?.topicId) continue;
    const moduleId = rootTopicId(question.topicId, topicsById);
    if (!moduleId) continue;
    const entry = stats.get(moduleId) ?? { graded: 0, correct: 0, distinct: new Set<string>() };
    entry.graded += 1;
    if (attempt.isCorrect) entry.correct += 1;
    entry.distinct.add(attempt.questionId);
    stats.set(moduleId, entry);
  }

  const out: NearMilestoneInput[] = [];
  for (const subject of input.subjects) {
    const roots = input.topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    for (const topic of roots) {
      const moduleLessons = input.lessons.filter((lesson) => lesson.topicId === topic.id);
      const entry = stats.get(topic.id);
      out.push({
        topicId: topic.id,
        subjectId: subject.id,
        moduleName: topic.name,
        subjectName: subject.name,
        lessonsTotal: moduleLessons.length,
        lessonsCompleted: moduleLessons.filter((lesson) => lesson.completedAt).length,
        lessonsOpened: moduleLessons.filter((lesson) => lesson.lastOpenedAt).length,
        gradedAttempts: entry?.graded ?? 0,
        correctAttempts: entry?.correct ?? 0,
        distinctQuestionsAttempted: entry?.distinct.size ?? 0,
        override: input.overrides?.[topic.id] ?? null,
        consolidatedFraction: input.consolidations
          ? consolidatedFractionForModule(topic.id, input.topics, input.consolidations)
          : null,
      });
    }
  }
  return out;
}

/* Slice 8: peak-end closing --------------------------------------------- */

export type PeakEndTone = "celebration" | "win" | "honest" | "diagnostic" | "empty";

export type PeakEndWinKind =
  "milestone" | "trap" | "levelUp" | "corrected" | "strongest" | "score" | "none";

export interface PeakEndArea {
  label: string;
  correct: number;
  total: number;
}

export interface PeakEndInput {
  correct: number;
  total: number;
  /** Answers repaired on the retry after distractor feedback. */
  repairedCount?: number;
  /** Named trap the student corrected (e.g. "sign_error"), if known
   *  with confidence; generic/low-confidence traps stay unnamed. */
  correctedTrap?: string | null;
  /** Subject/area that really leveled up this session, if any. */
  leveledUpLabel?: string | null;
  /** Previously-wrong questions now answered correctly. */
  correctedCount?: number;
  strongest?: PeakEndArea | null;
  weakest?: PeakEndArea | null;
  /** Real milestone only (perfect/strong-long/streak boundary/new
   *  record) — the sole celebration gate besides a level-up. */
  milestone?: boolean;
  /** Diagnostic sessions (placement): summary + decided next step,
   *  never praise or blame for the score. */
  diagnostic?: boolean;
}

export interface PeakEndClosing {
  tone: PeakEndTone;
  winKind: PeakEndWinKind;
  /** True only for a real milestone / level-up. */
  celebrate: boolean;
  correct: number;
  total: number;
  wrong: number;
  /** 0..1, 0 when total is 0. */
  accuracy: number;
  repairedCount: number;
  correctedTrap: string | null;
  leveledUpLabel: string | null;
  correctedCount: number;
  strongest: PeakEndArea | null;
  weakest: PeakEndArea | null;
  /** The already-decided next step kind for the CTA. */
  nextKind: "reviewWrong" | "weakestArea" | "tomorrow" | "continue";
}

/** Below this accuracy a session is "poor": honest headline, and
 *  only a factual win (trap/level-up/corrected) may headline. */
export const PEAK_END_POOR_ACCURACY = 0.5;
/** A strongest area headlines only as a real, sizable win. */
export const PEAK_END_STRONGEST_MIN_TOTAL = 3;
export const PEAK_END_STRONGEST_MIN_ACCURACY = 0.8;
/** The score itself headlines as a win only from here up. */
export const PEAK_END_SCORE_WIN_ACCURACY = 0.6;

export function peakEndClosing(input: PeakEndInput): PeakEndClosing {
  const total = nonNegInt(input.total);
  const correct = Math.min(nonNegInt(input.correct), total);
  const wrong = total - correct;
  const accuracy = total > 0 ? correct / total : 0;
  const repairedCount = Math.min(nonNegInt(input.repairedCount ?? 0), total);
  const correctedCount = Math.min(nonNegInt(input.correctedCount ?? 0), total);
  const correctedTrap =
    repairedCount > 0 && input.correctedTrap && input.correctedTrap !== "generic"
      ? input.correctedTrap
      : null;
  const leveledUpLabel = input.leveledUpLabel?.trim() ? input.leveledUpLabel : null;
  const strongest =
    input.strongest && input.strongest.total >= PEAK_END_STRONGEST_MIN_TOTAL
      ? {
          label: input.strongest.label,
          correct: Math.min(nonNegInt(input.strongest.correct), input.strongest.total),
          total: nonNegInt(input.strongest.total),
        }
      : null;
  const weakest =
    input.weakest && input.weakest.total > 0 && input.weakest.correct < input.weakest.total
      ? {
          label: input.weakest.label,
          correct: Math.min(nonNegInt(input.weakest.correct), input.weakest.total),
          total: nonNegInt(input.weakest.total),
        }
      : null;
  const milestone = Boolean(input.milestone) && total > 0 && accuracy >= PEAK_END_POOR_ACCURACY;
  const celebrate = milestone || leveledUpLabel !== null;
  const poor = total > 0 && accuracy < PEAK_END_POOR_ACCURACY;

  let winKind: PeakEndWinKind = "none";
  if (total === 0) {
    winKind = "none";
  } else if (milestone) {
    winKind = "milestone";
  } else if (correctedTrap) {
    winKind = "trap";
  } else if (leveledUpLabel) {
    winKind = "levelUp";
  } else if (correctedCount > 0) {
    winKind = "corrected";
  } else if (
    !poor &&
    strongest &&
    strongest.correct >= PEAK_END_STRONGEST_MIN_TOTAL &&
    strongest.correct / strongest.total >= PEAK_END_STRONGEST_MIN_ACCURACY
  ) {
    winKind = "strongest";
  } else if (!poor && accuracy >= PEAK_END_SCORE_WIN_ACCURACY && correct > 0) {
    winKind = "score";
  }

  const tone: PeakEndTone =
    total === 0
      ? "empty"
      : input.diagnostic
        ? "diagnostic"
        : celebrate
          ? "celebration"
          : winKind !== "none" && !poor
            ? "win"
            : "honest";

  const nextKind: PeakEndClosing["nextKind"] =
    wrong > 0 ? (weakest ? "weakestArea" : "reviewWrong") : total > 0 ? "tomorrow" : "continue";

  return {
    tone,
    winKind,
    celebrate: tone === "celebration",
    correct,
    total,
    wrong,
    accuracy,
    repairedCount,
    correctedTrap,
    leveledUpLabel,
    correctedCount,
    strongest,
    weakest,
    nextKind,
  };
}
