/**
 * Pre-APK Slice 4 pure logic: learning science + AI guardrails.
 * No Expo/SQLite/React imports — services feed plain records,
 * components render. Everything here is derived on-device from
 * attempt/question/topic history (keyless, offline, recomputes
 * identically after a .studyprofile import).
 *
 * Items: confidence/hypercorrection ordering, guess detector,
 * successive-relearning concept consolidation, pre-test draw +
 * variant return, confusable-type discrimination sets, banca
 * priors + local per-subject Elo with mode success bands,
 * prerequisite remediation, official-bank incidence prioritization,
 * recall-before-summary omissions, hint-ladder/tutor guardrails.
 *
 * Standing rules: automation-first (app decides, student studies),
 * answers hidden pre-attempt, no guilt/paywall, pretest unscored
 * and never gating, remediation is a suggestion never a lock-out,
 * incidence is labeled bank frequency (not official exam weight).
 */
import {
  normalizeSearchText,
  type Attempt,
  type Difficulty,
  type Question,
} from "@study-platform/core";

/* Shared facts ------------------------------------------------------- */

export interface QuestionFact {
  id: string;
  subjectId: string;
  topicId: string | null;
  difficulty: Difficulty;
  banca?: string | null;
  source?: string;
  aiProvider?: string | null;
  provenanceTier?: string | null;
  qualityFlaggedAt?: string | null;
}

export interface TopicFact {
  id: string;
  subjectId: string;
  parentTopicId: string | null;
  name: string;
  sortOrder?: number;
}

/** Attempt enriched with its question's taxonomy/difficulty/banca. */
export interface AttemptFact4 {
  questionId: string;
  subjectId: string | null;
  topicId: string | null;
  difficulty: Difficulty | null;
  banca: string | null;
  isCorrect: boolean | null;
  score: number | null;
  answeredAt: string;
  durationMs: number | null;
  confidence: "guess" | "sure" | null;
  context: "practice" | "pretest" | "placement" | "exam";
  hintLevel: number;
  examId: string | null;
  deletedAt?: string | null;
}

export function enrichAttempts(
  attempts: readonly Attempt[],
  questions: readonly QuestionFact[],
): AttemptFact4[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return attempts.map((attempt) => {
    const question = byId.get(attempt.questionId);
    return {
      questionId: attempt.questionId,
      subjectId: question?.subjectId ?? null,
      topicId: question?.topicId ?? null,
      difficulty: question?.difficulty ?? null,
      banca: question?.banca ?? null,
      isCorrect: attempt.isCorrect,
      score: attempt.score,
      answeredAt: attempt.answeredAt,
      durationMs: attempt.durationMs,
      confidence: attempt.confidence ?? null,
      context: attempt.context ?? "practice",
      hintLevel: attempt.hintLevel ?? 0,
      examId: attempt.examId,
      deletedAt: attempt.deletedAt,
    };
  });
}

/** Scored evidence: graded, live, and not an unscored pretest. */
export function isScoredFact(fact: AttemptFact4): boolean {
  return !fact.deletedAt && fact.context !== "pretest" && fact.isCorrect !== null;
}

const DAY_MS = 86_400_000;
/** UTC date key of an ISO timestamp (session-day approximation). */
export const sessionDayOf = (iso: string): string => iso.slice(0, 10);
export const addDaysIso4 = (iso: string, days: number): string =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString();
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Root ancestor (module) of a topic, cycle-safe. */
export function rootTopicId4(
  topicId: string | null,
  topicsById: ReadonlyMap<string, TopicFact>,
): string | null {
  if (!topicId) return null;
  let current = topicsById.get(topicId) ?? null;
  if (!current) return topicId;
  const seen = new Set<string>();
  while (current.parentTopicId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = topicsById.get(current.parentTopicId);
    if (!parent) break;
    current = parent;
  }
  return current.id;
}

/** Concept key: submodule/module topic, else the subject. */
export function conceptKeyOf(fact: Pick<AttemptFact4, "topicId" | "subjectId">): string | null {
  return fact.topicId ?? (fact.subjectId ? `subject:${fact.subjectId}` : null);
}

/* Confidence + hypercorrection --------------------------------------- */

export type CalibrationKind =
  | "hypercorrection" // sure + wrong: most correctable error
  | "luckyGuess" // guess + correct: confirm later
  | "calibratedSure" // sure + correct
  | "knownGap" // guess + wrong: expected, teach normally
  | "none";

export function calibrationKind(
  confidence: "guess" | "sure" | null,
  isCorrect: boolean | null,
): CalibrationKind {
  if (!confidence || isCorrect === null) return "none";
  if (confidence === "sure") return isCorrect ? "calibratedSure" : "hypercorrection";
  return isCorrect ? "luckyGuess" : "knownGap";
}

/**
 * Return-interval multiplier for one attempt's calibration kind:
 * <1 brings the spaced return sooner (known-gap errors most,
 * then confident-wrong hypercorrection, then lucky guesses that
 * still owe a confirmation), >1 spaces a well-calibrated strong
 * answer later. Single source of truth: learning-loops area
 * calibration layers its per-area multiplier on top of "none",
 * and refinement's wrongReturnStates applies the result to
 * dueAt. Automation-first: derived from the attempt itself,
 * never configured by the student.
 */
export function returnIntervalMultiplierForKind(kind: CalibrationKind): number {
  switch (kind) {
    case "knownGap":
      return 0.6;
    case "hypercorrection":
      return 0.75;
    case "luckyGuess":
      return 0.85;
    case "calibratedSure":
      return 1.4;
    case "none":
      return 1;
  }
}

/**
 * Apply a multiplier to a base return interval in days (e.g. one
 * of WRONG_RETURN_INTERVALS_DAYS [1, 3, 7]). Never below 1 day —
 * returns stay spaced, never same-day debt, so a first error
 * always returns next day and the multiplier bites from the
 * 3-day stage on — and never above 3x the base, so strong areas
 * still come back eventually.
 */
export function adjustedReturnIntervalDays(baseDays: number, multiplier: number): number {
  if (!Number.isFinite(baseDays) || baseDays <= 0) return 1;
  const safeMultiplier = Number.isFinite(multiplier) ? Math.min(3, Math.max(0.4, multiplier)) : 1;
  return Math.max(1, Math.round(baseDays * safeMultiplier));
}

/* Guess detector ------------------------------------------------------- */

/**
 * Fast + hard + correct is probably a lucky guess, not mastery:
 * a hard question answered correctly in under 10s (reading alone
 * usually takes longer) enters spaced return as "confirmar
 * domínio". A self-reported "Tenho certeza" exempts it (fluent
 * experts exist); a self-reported "Chutei" on a hard correct item
 * counts even when a little slower (<20s).
 */
export const GUESS_FAST_MS = 10_000;
export const GUESS_DECLARED_MS = 20_000;

export function isLikelyGuess(fact: {
  isCorrect: boolean | null;
  difficulty: Difficulty | null;
  durationMs: number | null;
  confidence: "guess" | "sure" | null;
}): boolean {
  if (fact.isCorrect !== true || fact.difficulty !== "hard") return false;
  if (fact.confidence === "sure") return false;
  if (fact.durationMs === null) return fact.confidence === "guess";
  const limit = fact.confidence === "guess" ? GUESS_DECLARED_MS : GUESS_FAST_MS;
  return fact.durationMs < limit;
}

/* Successive relearning: concept consolidation ------------------------- */

export interface ConceptConsolidation {
  conceptKey: string;
  topicId: string | null;
  subjectId: string | null;
  /** Distinct days with a qualifying correct answer. */
  sessions: number;
  /** >=2 distinct questions answered correctly (a variant). */
  hasVariant: boolean;
  /** A qualifying correct in a mixed-concept session day. */
  hasInterleaved: boolean;
  consolidated: boolean;
  /** 0..1 progress toward the criterion (for mastery display). */
  progress: number;
  lastCorrectAt: string | null;
}

export const CONSOLIDATION_SESSIONS = 3;

/**
 * A concept is consolidated after successive relearning: correct
 * answers in >=3 spaced sessions (distinct days), including a
 * variant (a different question of the same concept) and an
 * interleaved occurrence (correct on a day that also touched
 * another concept). Assisted correct answers (any hint, incl. the
 * repair retry) and pretest attempts are not evidence — the AI
 * must never substitute the attempt that proves learning, and a
 * wrong question only retires on hint-free spaced corrects.
 */
export function conceptConsolidations(
  facts: readonly AttemptFact4[],
): Map<string, ConceptConsolidation> {
  const scored = facts.filter(isScoredFact);
  // Concepts touched per session day (for interleaving evidence).
  const conceptsByDay = new Map<string, Set<string>>();
  for (const fact of scored) {
    const key = conceptKeyOf(fact);
    if (!key) continue;
    const day = sessionDayOf(fact.answeredAt);
    const set = conceptsByDay.get(day) ?? new Set<string>();
    set.add(key);
    conceptsByDay.set(day, set);
  }
  const byConcept = new Map<
    string,
    {
      days: Set<string>;
      questions: Set<string>;
      interleaved: boolean;
      last: string | null;
      topicId: string | null;
      subjectId: string | null;
    }
  >();
  for (const fact of scored) {
    if (fact.isCorrect !== true || fact.hintLevel >= 1) continue;
    const key = conceptKeyOf(fact);
    if (!key) continue;
    const entry = byConcept.get(key) ?? {
      days: new Set<string>(),
      questions: new Set<string>(),
      interleaved: false,
      last: null,
      topicId: fact.topicId,
      subjectId: fact.subjectId,
    };
    const day = sessionDayOf(fact.answeredAt);
    entry.days.add(day);
    entry.questions.add(fact.questionId);
    if ((conceptsByDay.get(day)?.size ?? 0) >= 2) entry.interleaved = true;
    if (!entry.last || fact.answeredAt > entry.last) entry.last = fact.answeredAt;
    byConcept.set(key, entry);
  }
  const out = new Map<string, ConceptConsolidation>();
  for (const [key, entry] of byConcept) {
    const sessions = entry.days.size;
    const hasVariant = entry.questions.size >= 2;
    const consolidated = sessions >= CONSOLIDATION_SESSIONS && hasVariant && entry.interleaved;
    const progress =
      (Math.min(1, sessions / CONSOLIDATION_SESSIONS) +
        (hasVariant ? 1 : 0) +
        (entry.interleaved ? 1 : 0)) /
      3;
    out.set(key, {
      conceptKey: key,
      topicId: entry.topicId,
      subjectId: entry.subjectId,
      sessions,
      hasVariant,
      hasInterleaved: entry.interleaved,
      consolidated,
      progress,
      lastCorrectAt: entry.last,
    });
  }
  return out;
}

/** Question ids whose concept is consolidated (retirement gate). */
export function consolidatedQuestionIds(
  facts: readonly AttemptFact4[],
  questions: readonly QuestionFact[],
): Set<string> {
  const consolidations = conceptConsolidations(facts);
  const out = new Set<string>();
  for (const question of questions) {
    const key = conceptKeyOf(question);
    if (key && consolidations.get(key)?.consolidated) out.add(question.id);
  }
  return out;
}

/* Pre-test before theory ------------------------------------------------- */

export const PRETEST_COUNT = 3;

/**
 * Draw 2-3 unscored "chute sem medo" items for a new module:
 * unseen objective questions from the module (subtopics varied),
 * easy/medium first — the point is priming, not measuring.
 * Returns fewer (even zero) when the bank is thin; the UI then
 * simply does not show a pretest. Never gates the lessons.
 */
export function drawPretest<T extends QuestionFact & { type?: string }>(
  pool: readonly T[],
  input: {
    topicIds: ReadonlySet<string>;
    attemptedQuestionIds: ReadonlySet<string>;
    count?: number;
    seed: string;
  },
): T[] {
  const count = Math.min(PRETEST_COUNT, Math.max(0, input.count ?? PRETEST_COUNT));
  const scoped = pool.filter(
    (q) =>
      q.topicId !== null &&
      input.topicIds.has(q.topicId) &&
      !input.attemptedQuestionIds.has(q.id) &&
      !q.qualityFlaggedAt &&
      q.type !== "essay",
  );
  const rank = (q: T) => (q.difficulty === "easy" ? 0 : q.difficulty === "medium" ? 1 : 2);
  const hash = (value: string) => {
    let h = 0x811c9dc5;
    const text = `${input.seed}:${value}`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  const ordered = [...scoped].sort((a, b) => rank(a) - rank(b) || hash(a.id) - hash(b.id));
  const picks: T[] = [];
  const usedTopics = new Set<string>();
  for (const pass of [0, 1]) {
    for (const question of ordered) {
      if (picks.length >= count) break;
      if (picks.includes(question)) continue;
      if (pass === 0 && question.topicId && usedTopics.has(question.topicId)) continue;
      picks.push(question);
      if (question.topicId) usedTopics.add(question.topicId);
    }
  }
  return picks;
}

export interface PretestState {
  /** Module topic ids with at least one pretest attempt. */
  doneModuleIds: Set<string>;
  /**
   * Variant questions due back: different questions from pretested
   * concepts, once the student has had a chance to learn (a later
   * day, or a scored attempt in the concept already happened) and
   * the concept is not consolidated yet. Feeds Revisar/Estudar
   * agora as spaced return; capped by the caller.
   */
  variantDueQuestionIds: string[];
}

export function pretestState(input: {
  facts: readonly AttemptFact4[];
  questions: readonly QuestionFact[];
  topics: readonly TopicFact[];
  nowIso: string;
}): PretestState {
  const topicsById = new Map(input.topics.map((topic) => [topic.id, topic]));
  const pretests = input.facts.filter((fact) => !fact.deletedAt && fact.context === "pretest");
  const doneModuleIds = new Set<string>();
  const pretestByConcept = new Map<string, { at: string; questionIds: Set<string> }>();
  for (const fact of pretests) {
    const moduleId = rootTopicId4(fact.topicId, topicsById);
    if (moduleId) doneModuleIds.add(moduleId);
    const key = conceptKeyOf(fact);
    if (!key) continue;
    const entry = pretestByConcept.get(key) ?? { at: fact.answeredAt, questionIds: new Set() };
    if (fact.answeredAt < entry.at) entry.at = fact.answeredAt;
    entry.questionIds.add(fact.questionId);
    pretestByConcept.set(key, entry);
  }
  const consolidations = conceptConsolidations(input.facts);
  const scoredByConcept = new Map<string, AttemptFact4[]>();
  for (const fact of input.facts.filter(isScoredFact)) {
    const key = conceptKeyOf(fact);
    if (!key) continue;
    const list = scoredByConcept.get(key) ?? [];
    list.push(fact);
    scoredByConcept.set(key, list);
  }
  const variantDueQuestionIds: string[] = [];
  for (const [key, pretest] of pretestByConcept) {
    if (consolidations.get(key)?.consolidated) continue;
    const scored = scoredByConcept.get(key) ?? [];
    // A scored correct variant after the pretest already re-asked it.
    const reasked = scored.some(
      (fact) => fact.answeredAt > pretest.at && !pretest.questionIds.has(fact.questionId),
    );
    if (reasked) continue;
    const laterDay = sessionDayOf(input.nowIso) > sessionDayOf(pretest.at);
    const studiedSince = scored.some((fact) => fact.answeredAt > pretest.at);
    if (!laterDay && !studiedSince) continue;
    const variant = input.questions.find(
      (q) => conceptKeyOf(q) === key && !pretest.questionIds.has(q.id) && !q.qualityFlaggedAt,
    );
    if (variant) variantDueQuestionIds.push(variant.id);
  }
  return { doneModuleIds, variantDueQuestionIds };
}

/* Interleaving confusable types (discrimination sets) -------------------- */

const STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "a",
  "o",
  "as",
  "os",
  "para",
  "com",
  "por",
  "ao",
  "um",
  "uma",
  "the",
  "of",
  "and",
  "to",
  "in",
  "for",
]);

export function significantTokens4(text: string): string[] {
  return normalizeSearchText(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

export interface ConfusablePair {
  topicA: string;
  topicB: string;
  /** Why they are confusable: shared taxonomy tokens and/or errors. */
  reason: "taxonomy" | "errors" | "both";
  strength: number;
}

/**
 * Confusable topic pairs inside one subject: sibling subtopics
 * sharing distinctive name tokens (taxonomy), or topics the
 * student keeps missing in the same period (error co-occurrence).
 * Only topics already attempted qualify — discrimination practice
 * is never first exposure.
 */
export function confusablePairs(input: {
  topics: readonly TopicFact[];
  facts: readonly AttemptFact4[];
  subjectId?: string | null;
}): ConfusablePair[] {
  const attemptedTopics = new Set<string>();
  const wrongTopics = new Map<string, number>();
  for (const fact of input.facts.filter(isScoredFact)) {
    if (!fact.topicId) continue;
    attemptedTopics.add(fact.topicId);
    if (fact.isCorrect === false) {
      wrongTopics.set(fact.topicId, (wrongTopics.get(fact.topicId) ?? 0) + 1);
    }
  }
  const topics = input.topics.filter(
    (topic) =>
      attemptedTopics.has(topic.id) && (!input.subjectId || topic.subjectId === input.subjectId),
  );
  const pairs: ConfusablePair[] = [];
  for (let i = 0; i < topics.length; i++) {
    for (let j = i + 1; j < topics.length; j++) {
      const a = topics[i]!;
      const b = topics[j]!;
      if (a.subjectId !== b.subjectId) continue;
      const siblings = a.parentTopicId !== null && a.parentTopicId === b.parentTopicId;
      const tokensA = new Set(significantTokens4(a.name));
      const shared = significantTokens4(b.name).filter((token) => tokensA.has(token));
      const taxonomy = siblings && shared.length > 0;
      const errors = (wrongTopics.get(a.id) ?? 0) >= 1 && (wrongTopics.get(b.id) ?? 0) >= 1;
      if (!taxonomy && !errors) continue;
      pairs.push({
        topicA: a.id,
        topicB: b.id,
        reason: taxonomy && errors ? "both" : taxonomy ? "taxonomy" : "errors",
        strength: shared.length + Math.min(wrongTopics.get(a.id) ?? 0, wrongTopics.get(b.id) ?? 0),
      });
    }
  }
  return pairs.sort((x, y) => y.strength - x.strength);
}

/**
 * Ordered discrimination set: questions alternating between the
 * two sides of the strongest confusable pairs (A B A B), so the
 * student must tell the types apart instead of repeating one.
 * Excludes quality-flagged and (optionally) recently answered ids.
 */
export function discriminationSet<T extends QuestionFact>(
  pool: readonly T[],
  input: {
    pairs: readonly ConfusablePair[];
    excludeIds?: ReadonlySet<string>;
    cap?: number;
    seed: string;
  },
): T[] {
  const cap = input.cap ?? 6;
  const exclude = input.excludeIds ?? new Set<string>();
  const hash = (value: string) => {
    let h = 0x811c9dc5;
    const text = `${input.seed}:${value}`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  const byTopic = new Map<string, T[]>();
  for (const question of pool) {
    if (!question.topicId || exclude.has(question.id) || question.qualityFlaggedAt) continue;
    const list = byTopic.get(question.topicId) ?? [];
    list.push(question);
    byTopic.set(question.topicId, list);
  }
  for (const list of byTopic.values()) list.sort((a, b) => hash(a.id) - hash(b.id));
  const out: T[] = [];
  const taken = new Set<string>();
  for (const pair of input.pairs) {
    if (out.length >= cap) break;
    const sides = [byTopic.get(pair.topicA) ?? [], byTopic.get(pair.topicB) ?? []];
    if (sides[0]!.length === 0 || sides[1]!.length === 0) continue;
    // Up to 2 rounds per pair (A B A B), then the next pair.
    for (let round = 0; round < 2 && out.length < cap; round++) {
      for (const side of sides) {
        if (out.length >= cap) break;
        const next = side.find((q) => !taken.has(q.id));
        if (next) {
          out.push(next);
          taken.add(next.id);
        }
      }
    }
  }
  return out;
}

/* Difficulty calibration: banca priors + local Elo ----------------------- */

/**
 * Heuristic banca difficulty offsets (Elo points) used only as a
 * starting prior for question rating. INEP TRI item parameters
 * (a/b/c) exist in INEP microdata, but they are not legitimately
 * available offline/keyless inside the app today: the microdata
 * are large external downloads, item matching needs year/area/
 * position joins against the bank's provenance, and bundling them
 * needs a license/attribution review. Until that is done honestly,
 * banca priors + the student's local Elo are the calibration —
 * labeled estimates, never TRI scores.
 */
export const BANCA_PRIOR_OFFSETS: Record<string, number> = {
  ita: 220,
  ime: 220,
  fuvest: 150,
  unicamp: 140,
  unesp: 90,
  uerj: 80,
  ufmg: 90,
  ufrgs: 90,
  ufpr: 80,
  cebraspe: 80,
  cespe: 80,
  fgv: 60,
  fcc: 40,
  vunesp: 20,
  enem: 0,
  obmep: 60,
  obm: 120,
  quadrix: 20,
  ibade: 0,
  fundatec: 20,
  aocp: 0,
  idecan: 0,
  consulplan: 0,
};

export const ELO_START = 1500;
const DIFFICULTY_RATING: Record<Difficulty, number> = {
  easy: 1300,
  medium: 1500,
  hard: 1700,
};

export function bancaPriorOffset(banca: string | null | undefined): number {
  if (!banca) return 0;
  const key = normalizeSearchText(banca).split(" ")[0] ?? "";
  return BANCA_PRIOR_OFFSETS[key] ?? 0;
}

/** Prior rating of a question from difficulty + banca. */
export function questionPriorRating(question: {
  difficulty: Difficulty;
  banca?: string | null;
}): number {
  return DIFFICULTY_RATING[question.difficulty] + bancaPriorOffset(question.banca);
}

export function eloExpected(studentRating: number, questionRating: number): number {
  return 1 / (1 + Math.pow(10, (questionRating - studentRating) / 400));
}

export interface SubjectElo {
  subjectId: string;
  rating: number;
  attempts: number;
}

/**
 * Local per-subject Elo from scored history (chronological).
 * K decays with evidence; assisted (hint>=2) and likely-guess
 * correct answers move the rating half as much; pretest excluded.
 * Question rating blends the banca/difficulty prior with this
 * student's own history on that exact question (shrinkage).
 */
export function computeSubjectElo(facts: readonly AttemptFact4[]): Map<string, SubjectElo> {
  const ordered = facts
    .filter((fact) => isScoredFact(fact) && fact.subjectId && fact.difficulty)
    .sort((a, b) => a.answeredAt.localeCompare(b.answeredAt));
  const ratings = new Map<string, SubjectElo>();
  const questionHistory = new Map<string, { correct: number; total: number }>();
  for (const fact of ordered) {
    const subjectId = fact.subjectId!;
    const entry = ratings.get(subjectId) ?? {
      subjectId,
      rating: ELO_START,
      attempts: 0,
    };
    let questionRating = questionPriorRating({
      difficulty: fact.difficulty!,
      banca: fact.banca,
    });
    const history = questionHistory.get(fact.questionId);
    if (history && history.total >= 2) {
      // Empirical adjustment: a question this student keeps missing
      // is harder for them than its label says (and vice versa).
      const empirical = ELO_START + (0.5 - history.correct / history.total) * 400;
      const weight = Math.min(0.5, history.total / 10);
      questionRating = questionRating * (1 - weight) + empirical * weight;
    }
    const expected = eloExpected(entry.rating, questionRating);
    const actual = fact.isCorrect ? 1 : clamp01(fact.score ?? 0);
    const k = 32 / (1 + entry.attempts / 60);
    const evidenceWeight = fact.hintLevel >= 2 || isLikelyGuess(fact) ? 0.5 : 1;
    entry.rating += k * evidenceWeight * (actual - expected);
    entry.attempts += 1;
    ratings.set(subjectId, entry);
    const nextHistory = history ?? { correct: 0, total: 0 };
    nextHistory.total += 1;
    if (fact.isCorrect) nextHistory.correct += 1;
    questionHistory.set(fact.questionId, nextHistory);
  }
  return ratings;
}

/** Predicted success probability for this student on a question. */
export function expectedSuccess(
  ratings: ReadonlyMap<string, SubjectElo>,
  question: QuestionFact,
): number {
  const rating = ratings.get(question.subjectId)?.rating ?? ELO_START;
  return eloExpected(rating, questionPriorRating(question));
}

export type SuccessBand = { low: number; high: number; center: number };

/**
 * Target success bands per mode (desirable difficulty): friendly
 * daily warm-up, fixation in the learning zone, review slightly
 * harder, challenge deliberately hard. Simulado keeps the exam
 * distribution instead of a band.
 */
export function modeSuccessBand(
  mode: "daily" | "fixation" | "review" | "challenge" | "simulado" | "guided",
): SuccessBand | null {
  switch (mode) {
    case "daily":
      return { low: 0.8, high: 0.95, center: 0.87 };
    case "fixation":
      return { low: 0.7, high: 0.85, center: 0.77 };
    case "review":
      return { low: 0.65, high: 0.85, center: 0.75 };
    case "guided":
      return { low: 0.7, high: 0.85, center: 0.77 };
    case "challenge":
      return { low: 0.3, high: 0.6, center: 0.45 };
    case "simulado":
      return null;
  }
}

/**
 * Difficulty-adjusted exam fraction: performance on a harder set
 * implies higher ability. Converts the raw fraction to implied
 * ability against the set's mean question rating, then predicts
 * the fraction on a reference (1500) set. Labeled estimate only.
 */
export function difficultyAdjustedFraction(
  fraction: number,
  meanQuestionRating: number | null,
): number {
  if (meanQuestionRating === null || !Number.isFinite(meanQuestionRating)) {
    return clamp01(fraction);
  }
  const f = Math.min(0.99, Math.max(0.01, fraction));
  const ability = meanQuestionRating + 400 * Math.log10(f / (1 - f));
  return clamp01(eloExpected(ability, ELO_START));
}

/* Prerequisite remediation ------------------------------------------------ */

export interface RemediationSuggestion {
  subjectId: string;
  /** Submodule/module where errors repeat. */
  topicId: string;
  topicName: string;
  wrongCount: number;
  gradedCount: number;
  /** Prerequisite topic to revisit (previous sibling/module). */
  prerequisiteTopicId: string;
  prerequisiteTopicName: string;
  /** First incomplete lesson of the prerequisite, when known. */
  lessonId: string | null;
  lessonTitle: string | null;
  /** Easy questions from the prerequisite to re-enter gently. */
  easyQuestionIds: string[];
}

export interface LessonFact {
  id: string;
  topicId: string | null;
  title: string;
  completedAt: string | null;
  sortOrder?: number;
}

/**
 * Repeated errors in a submodule auto-insert its prerequisite:
 * >=3 wrong with accuracy <50% over >=4 scored attempts triggers
 * a suggestion (previous sibling submodule, else previous module,
 * else the parent module) with its next lesson + easy questions.
 * Suggestion only — nothing locks, the current module stays open.
 */
export function prerequisiteRemediation(input: {
  facts: readonly AttemptFact4[];
  topics: readonly TopicFact[];
  lessons: readonly LessonFact[];
  questions: readonly QuestionFact[];
  cap?: number;
}): RemediationSuggestion[] {
  const topicsById = new Map(input.topics.map((topic) => [topic.id, topic]));
  const byTopic = new Map<string, { wrong: number; graded: number; subjectId: string }>();
  for (const fact of input.facts.filter(isScoredFact)) {
    if (!fact.topicId || !fact.subjectId) continue;
    const entry = byTopic.get(fact.topicId) ?? {
      wrong: 0,
      graded: 0,
      subjectId: fact.subjectId,
    };
    entry.graded += 1;
    if (fact.isCorrect === false) entry.wrong += 1;
    byTopic.set(fact.topicId, entry);
  }
  const siblingsOf = (topic: TopicFact): TopicFact[] =>
    input.topics
      .filter(
        (entry) =>
          entry.subjectId === topic.subjectId && entry.parentTopicId === topic.parentTopicId,
      )
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
  const suggestions: RemediationSuggestion[] = [];
  for (const [topicId, stats] of byTopic) {
    if (stats.wrong < 3 || stats.graded < 4) continue;
    if (stats.wrong / stats.graded < 0.5) continue;
    const topic = topicsById.get(topicId);
    if (!topic) continue;
    const siblings = siblingsOf(topic);
    const index = siblings.findIndex((entry) => entry.id === topicId);
    let prerequisite: TopicFact | null = index > 0 ? (siblings[index - 1] ?? null) : null;
    if (!prerequisite && topic.parentTopicId) {
      prerequisite = topicsById.get(topic.parentTopicId) ?? null;
    }
    if (!prerequisite || prerequisite.id === topicId) continue;
    const prerequisiteIds = new Set<string>([
      prerequisite.id,
      ...input.topics
        .filter((entry) => entry.parentTopicId === prerequisite!.id)
        .map((entry) => entry.id),
    ]);
    const lesson =
      input.lessons
        .filter((entry) => entry.topicId && prerequisiteIds.has(entry.topicId))
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .find((entry) => !entry.completedAt) ?? null;
    const easyQuestionIds = input.questions
      .filter(
        (q) =>
          q.topicId !== null &&
          prerequisiteIds.has(q.topicId) &&
          q.difficulty === "easy" &&
          !q.qualityFlaggedAt,
      )
      .slice(0, 3)
      .map((q) => q.id);
    suggestions.push({
      subjectId: stats.subjectId,
      topicId,
      topicName: topic.name,
      wrongCount: stats.wrong,
      gradedCount: stats.graded,
      prerequisiteTopicId: prerequisite.id,
      prerequisiteTopicName: prerequisite.name,
      lessonId: lesson?.id ?? null,
      lessonTitle: lesson?.title ?? null,
      easyQuestionIds,
    });
  }
  return suggestions.sort((a, b) => b.wrongCount - a.wrongCount).slice(0, input.cap ?? 3);
}

/* Incidence prioritization (official bank frequency x weakness) ---------- */

export interface TopicIncidence {
  topicId: string;
  subjectId: string;
  /** Official-bank questions of this topic on the device. */
  bankCount: number;
  /** Official-bank questions of the subject on the device. */
  bankTotal: number;
  /** bankCount / bankTotal — bank frequency, not exam weight. */
  share: number;
  /** 0..1 weakness (shrunk error rate; unseen = 0.5). */
  weakness: number;
  gradedAttempts: number;
  /** share x weakness: what to study first. */
  priority: number;
}

// Unofficial banks (opentdb, mmmlu, trivia-api, oab, poscomp) are
// never official incidence, even when they carry a banca label.
const OFFICIAL_PROVIDERS = new Set(["expanded-bank", "enem"]);
const UNOFFICIAL_PROVIDERS = new Set(["opentdb", "mmmlu", "trivia-api", "oab", "poscomp"]);

/**
 * Topic frequency computed from the on-device official bank
 * (imported questions with banca/provenance) multiplied by the
 * student's weakness in the topic. This is bank frequency — the
 * UI labels it as such; it is not an official exam incidence
 * table and must never be presented as one.
 */
export function topicIncidence(input: {
  questions: readonly QuestionFact[];
  facts: readonly AttemptFact4[];
  topics: readonly TopicFact[];
}): Map<string, TopicIncidence> {
  const topicsById = new Map(input.topics.map((topic) => [topic.id, topic]));
  const bankByTopic = new Map<string, number>();
  const bankBySubject = new Map<string, number>();
  for (const question of input.questions) {
    const official =
      question.source === "imported" &&
      question.provenanceTier !== "unofficial" &&
      (question.provenanceTier === "official" ||
        question.banca != null ||
        (question.aiProvider != null && OFFICIAL_PROVIDERS.has(question.aiProvider))) &&
      !(question.aiProvider != null && UNOFFICIAL_PROVIDERS.has(question.aiProvider));
    if (!official || question.qualityFlaggedAt) continue;
    bankBySubject.set(question.subjectId, (bankBySubject.get(question.subjectId) ?? 0) + 1);
    const moduleId = rootTopicId4(question.topicId, topicsById);
    if (moduleId) bankByTopic.set(moduleId, (bankByTopic.get(moduleId) ?? 0) + 1);
    if (question.topicId && question.topicId !== moduleId) {
      bankByTopic.set(question.topicId, (bankByTopic.get(question.topicId) ?? 0) + 1);
    }
  }
  const statsByTopic = new Map<string, { wrong: number; graded: number }>();
  for (const fact of input.facts.filter(isScoredFact)) {
    if (!fact.topicId) continue;
    for (const key of new Set([fact.topicId, rootTopicId4(fact.topicId, topicsById)])) {
      if (!key) continue;
      const entry = statsByTopic.get(key) ?? { wrong: 0, graded: 0 };
      entry.graded += 1;
      if (fact.isCorrect === false) entry.wrong += 1;
      statsByTopic.set(key, entry);
    }
  }
  const out = new Map<string, TopicIncidence>();
  for (const topic of input.topics) {
    const bankCount = bankByTopic.get(topic.id) ?? 0;
    const bankTotal = bankBySubject.get(topic.subjectId) ?? 0;
    const share = bankTotal > 0 ? bankCount / bankTotal : 0;
    const stats = statsByTopic.get(topic.id) ?? { wrong: 0, graded: 0 };
    // Shrinkage: unseen topics are neutral (0.5), evidence pulls away.
    const weakness = (stats.wrong + 2) / (stats.graded + 4);
    out.set(topic.id, {
      topicId: topic.id,
      subjectId: topic.subjectId,
      bankCount,
      bankTotal,
      share,
      weakness,
      gradedAttempts: stats.graded,
      priority: share * weakness,
    });
  }
  return out;
}

/* AI guardrails: hint ladder, tutor, recall-before-summary --------------- */

export { HINT_LADDER_MAX, hintLadderInstruction } from "@study-platform/ai";

/** The tutor explains only after an attempt — never substitutes it. */
export function canShowTutor(attempt: { isCorrect: boolean | null } | null): boolean {
  return attempt !== null;
}

/**
 * Recall-before-summary omissions: summary key points whose
 * content words barely appear in what the student recalled first.
 * Deterministic local comparison (the recall text never leaves
 * the device); labeled as a simple automatic comparison in UI.
 */
export function recallOmissions(recall: string, keyPoints: readonly string[]): string[] {
  const recalled = new Set(significantTokens4(recall));
  if (recalled.size === 0) return [];
  return keyPoints.filter((point) => {
    const tokens = significantTokens4(point);
    if (tokens.length === 0) return false;
    const hits = tokens.filter((token) => recalled.has(token)).length;
    return hits / tokens.length < 0.25;
  });
}

/** Question type guard for pretest/runner reuse. */
export function isObjectiveQuestion(question: Question): boolean {
  return question.type !== "essay";
}
