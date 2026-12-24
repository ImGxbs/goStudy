/**
 * Learning-loops calibration logic (front 2, "Fechar os loops de
 * aprendizagem", 2026-12-23): predict -> compare -> the app itself
 * reallocates the practice queue toward overconfident-weak areas.
 * Pure logic, no Expo/SQLite/React imports: services feed plain
 * records (AttemptFact4 from slice 4, PoolQuestion from practice),
 * components render. Everything is derived on-device from attempt
 * and prediction history (offline, recomputes identically after a
 * .studyprofile import).
 *
 * Standing rules encoded here:
 * - Automation-first: the student only makes one optional prediction
 *   tap/count before a simulado/session; reallocation, caps and
 *   spacing adjustments are decided here, never configured manually.
 * - Guilt-free: bias kinds are neutral measurements ("predicted
 *   more/less than scored"), never judgments; copy lives in i18n.
 * - Answers hidden pre-attempt: nothing here carries gabaritos,
 *   only ids, taxonomy and the student's own numbers.
 * - Simulado stays exam-like: calibration NEVER reorders, weights
 *   or filters a simulado draw. reallocateQueue rejects mode
 *   "simulado" at runtime; post-simulado reallocation applies only
 *   to subsequent Revisar/Fixação/error-notebook practice.
 * - Honest small samples: shrinkage everywhere, calibration score
 *   is null until there is enough prediction history, and area
 *   kinds stay "insufficientData" until graded evidence exists —
 *   while a single hypercorrection error still nudges priority,
 *   because those are the most correctable errors (slice 4).
 */
import {
  calibrationKind,
  conceptKeyOf,
  isScoredFact,
  type AttemptFact4,
} from "../learning-science/slice4-logic";
import { hashSeed, type PoolQuestion } from "../practice/practice-logic";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const clamp01 = (value: number) => clamp(value, 0, 1);
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/* 1. Prediction capture: predict before, compare after ----------------- */

export type PredictionContext = "simulado" | "session";

/**
 * One prediction captured before a simulado/session starts: "how
 * many of these do you think you'll get right?" Optional and
 * non-blocking, like the confidence chips — a session without a
 * prediction simply produces no calibration signal.
 */
export interface ScorePrediction {
  id: string;
  context: PredictionContext;
  /** Predicted correct count, 0..totalQuestions. */
  predictedCorrect: number;
  totalQuestions: number;
  predictedAt: string;
  /** Simulado/exam id when context is "simulado", else null. */
  examId: string | null;
  /** Subject scope for single-subject sessions (Fixação), else null. */
  subjectId: string | null;
}

export interface CompletedPrediction extends ScorePrediction {
  actualCorrect: number;
  completedAt: string;
}

/**
 * Validate + normalize a raw prediction. Returns null when the
 * capture is unusable (no questions, non-finite numbers) so the
 * caller just skips persisting; the predicted count is clamped
 * into range instead of rejecting a fat-fingered tap.
 */
export function createPrediction(input: {
  id: string;
  context: PredictionContext;
  predictedCorrect: number;
  totalQuestions: number;
  predictedAt: string;
  examId?: string | null;
  subjectId?: string | null;
}): ScorePrediction | null {
  if (!Number.isFinite(input.predictedCorrect) || !Number.isFinite(input.totalQuestions)) {
    return null;
  }
  const totalQuestions = Math.floor(input.totalQuestions);
  if (totalQuestions <= 0) return null;
  return {
    id: input.id,
    context: input.context,
    predictedCorrect: clamp(Math.round(input.predictedCorrect), 0, totalQuestions),
    totalQuestions,
    predictedAt: input.predictedAt,
    examId: input.examId ?? null,
    subjectId: input.subjectId ?? null,
  };
}

/** Close a prediction with the real result (clamped to the total). */
export function completePrediction(
  prediction: ScorePrediction,
  actualCorrect: number,
  completedAt: string,
): CompletedPrediction {
  return {
    ...prediction,
    actualCorrect: Number.isFinite(actualCorrect)
      ? clamp(Math.round(actualCorrect), 0, prediction.totalQuestions)
      : 0,
    completedAt,
  };
}

export type PredictionBiasKind =
  | "predictedMore" // overconfident: predicted above the score
  | "predictedLess" // underconfident: predicted below the score
  | "wellCalibrated"
  | "insufficientData";

/** Single predict -> compare outcome (the post-simulado screen). */
export interface PredictionComparison {
  predictedCorrect: number;
  actualCorrect: number;
  totalQuestions: number;
  /** predicted - actual, in questions. Positive = predicted more. */
  deltaCount: number;
  /** predicted fraction - actual fraction, -1..1. */
  deltaFraction: number;
  kind: Exclude<PredictionBiasKind, "insufficientData">;
}

/**
 * Compare one prediction with its result. "Close" tolerance is the
 * larger of one question or 10% of the total, so a 40-question
 * simulado predicted within 4 counts as well calibrated — the
 * screen celebrates the estimate, it does not grade it.
 */
export function comparePrediction(completed: CompletedPrediction): PredictionComparison {
  const total = Math.max(1, completed.totalQuestions);
  const deltaCount = completed.predictedCorrect - completed.actualCorrect;
  const tolerance = Math.max(1, Math.round(total * 0.1));
  return {
    predictedCorrect: completed.predictedCorrect,
    actualCorrect: completed.actualCorrect,
    totalQuestions: completed.totalQuestions,
    deltaCount,
    deltaFraction: round4(deltaCount / total),
    kind:
      Math.abs(deltaCount) <= tolerance
        ? "wellCalibrated"
        : deltaCount > 0
          ? "predictedMore"
          : "predictedLess",
  };
}

/** Predictions needed before a calibration score is shown at all. */
export const MIN_PREDICTIONS_FOR_SCORE = 3;
/** Only the most recent predictions shape the current bias. */
export const PREDICTION_HISTORY_WINDOW = 12;
/** Shrunk |bias| above this (fraction) reads as a real tendency. */
export const BIAS_KIND_THRESHOLD = 0.08;

export interface PredictionCalibration {
  /** Completed predictions considered (windowed, most recent). */
  sampleSize: number;
  totalQuestions: number;
  meanPredictedFraction: number | null;
  meanActualFraction: number | null;
  /** Raw mean (predicted - actual) fraction; null with no history. */
  bias: number | null;
  /**
   * Bias shrunk toward 0 by sample size (n / (n + 2)): one wild
   * simulado must not label the student overconfident.
   */
  shrunkBias: number | null;
  meanAbsoluteError: number | null;
  /**
   * 0..1, 1 = predictions land on the score. Null until
   * MIN_PREDICTIONS_FOR_SCORE — honest absence over false precision.
   */
  calibrationScore: number | null;
  kind: PredictionBiasKind;
  evidence: "none" | "low" | "moderate" | "high";
}

/**
 * Aggregate calibration over prediction history. Deterministic:
 * windowed to the most recent PREDICTION_HISTORY_WINDOW by
 * completedAt (id breaks ties), equal weight per prediction —
 * fractions, not raw counts, so a 60-question simulado and a
 * 10-question session compare fairly.
 */
export function predictionCalibration(
  history: readonly CompletedPrediction[],
): PredictionCalibration {
  const usable = history.filter(
    (entry) =>
      entry.totalQuestions > 0 &&
      Number.isFinite(entry.predictedCorrect) &&
      Number.isFinite(entry.actualCorrect),
  );
  const windowed = [...usable]
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt) || b.id.localeCompare(a.id))
    .slice(0, PREDICTION_HISTORY_WINDOW);
  const n = windowed.length;
  if (n === 0) {
    return {
      sampleSize: 0,
      totalQuestions: 0,
      meanPredictedFraction: null,
      meanActualFraction: null,
      bias: null,
      shrunkBias: null,
      meanAbsoluteError: null,
      calibrationScore: null,
      kind: "insufficientData",
      evidence: "none",
    };
  }
  let predictedSum = 0;
  let actualSum = 0;
  let absoluteSum = 0;
  let totalQuestions = 0;
  for (const entry of windowed) {
    const predicted = clamp01(entry.predictedCorrect / entry.totalQuestions);
    const actual = clamp01(entry.actualCorrect / entry.totalQuestions);
    predictedSum += predicted;
    actualSum += actual;
    absoluteSum += Math.abs(predicted - actual);
    totalQuestions += entry.totalQuestions;
  }
  const bias = (predictedSum - actualSum) / n;
  const shrunkBias = bias * (n / (n + 2));
  const meanAbsoluteError = absoluteSum / n;
  const enough = n >= MIN_PREDICTIONS_FOR_SCORE;
  return {
    sampleSize: n,
    totalQuestions,
    meanPredictedFraction: round4(predictedSum / n),
    meanActualFraction: round4(actualSum / n),
    bias: round4(bias),
    shrunkBias: round4(shrunkBias),
    meanAbsoluteError: round4(meanAbsoluteError),
    calibrationScore: enough ? round4(clamp01(1 - meanAbsoluteError)) : null,
    kind: !enough
      ? "insufficientData"
      : shrunkBias > BIAS_KIND_THRESHOLD
        ? "predictedMore"
        : shrunkBias < -BIAS_KIND_THRESHOLD
          ? "predictedLess"
          : "wellCalibrated",
    evidence: n >= 8 ? "high" : n >= 5 ? "moderate" : "low",
  };
}

/* 2. Per-area calibration from attempt facts --------------------------- */

/** Graded attempts before an area kind is asserted. */
export const MIN_AREA_GRADED = 4;

export type AreaCalibrationKind =
  /** Confident but weak: hypercorrection priority, queue first. */
  | "confidentWeak"
  /** Weak and knows it (guess errors): teach + spaced returns. */
  | "knownWeak"
  /** Strong but hesitant (lucky guesses): confirm, don't drill. */
  | "underconfidentStrong"
  /** Strong and knows it: deprioritize, space returns out. */
  | "wellCalibratedStrong"
  | "developing"
  | "insufficientData";

export interface AreaCalibration {
  /** conceptKeyOf(fact): topicId, or `subject:<id>` fallback. */
  areaKey: string;
  subjectId: string | null;
  topicId: string | null;
  graded: number;
  correct: number;
  /** Shrunk accuracy (correct+2)/(graded+4); unseen areas = 0.5. */
  accuracy: number;
  rawAccuracy: number | null;
  /** Attempts carrying a confidence tap (guess/sure). */
  confidenceSample: number;
  sureCount: number;
  sureCorrect: number;
  guessCount: number;
  guessCorrect: number;
  /** sure + wrong (slice 4 hypercorrection). */
  hypercorrectionCount: number;
  /** guess + wrong (known gap). */
  knownGapCount: number;
  /** guess + correct (lucky guess). */
  luckyGuessCount: number;
  /** sure + correct. */
  calibratedSureCount: number;
  /** Shrunk share of "sure" answers that were wrong; null if none. */
  sureErrorRate: number | null;
  kind: AreaCalibrationKind;
  /**
   * Queue weight multiplier around 1 (0.35..3). Confident-weak
   * areas weigh most; well-calibrated strong areas least. Usable
   * even under insufficientData — it only nudges, never asserts.
   */
  priority: number;
  /**
   * Multiplier for error-notebook return intervals
   * (WRONG_RETURN_INTERVALS_DAYS): <1 returns sooner/more often
   * (low-confidence errors, hypercorrection), >1 spaces out
   * (well-calibrated strong). See adjustedReturnIntervalDays.
   */
  returnIntervalMultiplier: number;
  evidence: "none" | "low" | "moderate" | "high";
}

function areaKindOf(stats: {
  graded: number;
  accuracy: number;
  hypercorrectionCount: number;
  sureErrorRate: number | null;
  sureCount: number;
  sureCorrect: number;
  guessCount: number;
  guessCorrect: number;
}): AreaCalibrationKind {
  if (stats.graded < MIN_AREA_GRADED) return "insufficientData";
  const sureAccuracy = stats.sureCount > 0 ? (stats.sureCorrect + 1) / (stats.sureCount + 2) : null;
  if (
    stats.accuracy < 0.6 &&
    stats.hypercorrectionCount >= 2 &&
    (stats.sureErrorRate ?? 0) >= 0.35
  ) {
    return "confidentWeak";
  }
  if (stats.accuracy < 0.6) return "knownWeak";
  if (stats.accuracy >= 0.78) {
    // Strong: hesitant when most correct answers were declared
    // guesses; well calibrated when "sure" answers hold up (or no
    // confidence data but a long strong record speaks for itself).
    const hesitant =
      stats.guessCount >= 3 && stats.guessCorrect / Math.max(1, stats.guessCount) >= 0.6;
    if (hesitant && (sureAccuracy === null || sureAccuracy < 0.8)) {
      return "underconfidentStrong";
    }
    if (
      sureAccuracy === null ? stats.graded >= 8 && stats.accuracy >= 0.85 : sureAccuracy >= 0.75
    ) {
      return "wellCalibratedStrong";
    }
  }
  return "developing";
}

function areaPriorityOf(stats: {
  accuracy: number;
  hypercorrectionCount: number;
  knownGapCount: number;
  luckyGuessCount: number;
  kind: AreaCalibrationKind;
}): number {
  let priority = 1 + (1 - stats.accuracy) * 1.2;
  // Hypercorrection first: confident errors are the most
  // correctable, so each one outweighs a known-gap error.
  priority += Math.min(1.2, stats.hypercorrectionCount * 0.35);
  priority += Math.min(0.5, stats.knownGapCount * 0.12);
  // Lucky guesses ask for one confirmation return, not drilling.
  priority += Math.min(0.3, stats.luckyGuessCount * 0.08);
  if (stats.kind === "wellCalibratedStrong") priority -= 0.45;
  if (stats.kind === "underconfidentStrong") priority -= 0.2;
  return round4(clamp(priority, 0.35, 3));
}

function returnMultiplierOf(stats: {
  kind: AreaCalibrationKind;
  hypercorrectionCount: number;
  knownGapCount: number;
  graded: number;
}): number {
  // Low-confidence errors get more spaced returns: shorter
  // intervals bring the concept back sooner and more often.
  if (stats.kind === "knownWeak") return 0.6;
  if (stats.kind === "confidentWeak") return 0.75;
  if (stats.kind === "wellCalibratedStrong") return 1.5;
  if (stats.kind === "underconfidentStrong") return 0.85;
  if (stats.graded > 0 && stats.knownGapCount >= 2) return 0.7;
  if (stats.hypercorrectionCount >= 1) return 0.8;
  return 1;
}

/**
 * Per-area calibration from attempt facts. Level "topic" (default)
 * keys areas by conceptKeyOf (topic, subject fallback); level
 * "subject" rolls everything up per subject. Only scored facts
 * count (isScoredFact: graded, live, not pretest) — exam-context
 * facts included, so a finished simulado feeds the reallocation
 * of subsequent practice without ever touching its own draw.
 */
export function areaCalibrations(
  facts: readonly AttemptFact4[],
  options: { level?: "topic" | "subject" } = {},
): Map<string, AreaCalibration> {
  const level = options.level ?? "topic";
  interface Acc {
    subjectId: string | null;
    topicId: string | null;
    graded: number;
    correct: number;
    sureCount: number;
    sureCorrect: number;
    guessCount: number;
    guessCorrect: number;
    hypercorrectionCount: number;
    knownGapCount: number;
    luckyGuessCount: number;
    calibratedSureCount: number;
  }
  const byArea = new Map<string, Acc>();
  for (const fact of facts) {
    if (!isScoredFact(fact)) continue;
    const areaKey =
      level === "subject"
        ? fact.subjectId
          ? `subject:${fact.subjectId}`
          : null
        : conceptKeyOf(fact);
    if (!areaKey) continue;
    const entry =
      byArea.get(areaKey) ??
      ({
        subjectId: fact.subjectId,
        topicId: level === "subject" ? null : fact.topicId,
        graded: 0,
        correct: 0,
        sureCount: 0,
        sureCorrect: 0,
        guessCount: 0,
        guessCorrect: 0,
        hypercorrectionCount: 0,
        knownGapCount: 0,
        luckyGuessCount: 0,
        calibratedSureCount: 0,
      } satisfies Acc);
    entry.graded += 1;
    if (fact.isCorrect === true) entry.correct += 1;
    if (fact.confidence === "sure") {
      entry.sureCount += 1;
      if (fact.isCorrect === true) entry.sureCorrect += 1;
    } else if (fact.confidence === "guess") {
      entry.guessCount += 1;
      if (fact.isCorrect === true) entry.guessCorrect += 1;
    }
    switch (calibrationKind(fact.confidence, fact.isCorrect)) {
      case "hypercorrection":
        entry.hypercorrectionCount += 1;
        break;
      case "knownGap":
        entry.knownGapCount += 1;
        break;
      case "luckyGuess":
        entry.luckyGuessCount += 1;
        break;
      case "calibratedSure":
        entry.calibratedSureCount += 1;
        break;
      case "none":
        break;
    }
    byArea.set(areaKey, entry);
  }

  const out = new Map<string, AreaCalibration>();
  for (const [areaKey, entry] of byArea) {
    const accuracy = (entry.correct + 2) / (entry.graded + 4);
    const sureErrorRate =
      entry.sureCount > 0 ? round4((entry.hypercorrectionCount + 1) / (entry.sureCount + 2)) : null;
    const kind = areaKindOf({
      graded: entry.graded,
      accuracy,
      hypercorrectionCount: entry.hypercorrectionCount,
      sureErrorRate,
      sureCount: entry.sureCount,
      sureCorrect: entry.sureCorrect,
      guessCount: entry.guessCount,
      guessCorrect: entry.guessCorrect,
    });
    out.set(areaKey, {
      areaKey,
      subjectId: entry.subjectId,
      topicId: entry.topicId,
      graded: entry.graded,
      correct: entry.correct,
      accuracy: round4(accuracy),
      rawAccuracy: entry.graded > 0 ? round4(entry.correct / entry.graded) : null,
      confidenceSample: entry.sureCount + entry.guessCount,
      sureCount: entry.sureCount,
      sureCorrect: entry.sureCorrect,
      guessCount: entry.guessCount,
      guessCorrect: entry.guessCorrect,
      hypercorrectionCount: entry.hypercorrectionCount,
      knownGapCount: entry.knownGapCount,
      luckyGuessCount: entry.luckyGuessCount,
      calibratedSureCount: entry.calibratedSureCount,
      sureErrorRate,
      kind,
      priority: areaPriorityOf({
        accuracy,
        hypercorrectionCount: entry.hypercorrectionCount,
        knownGapCount: entry.knownGapCount,
        luckyGuessCount: entry.luckyGuessCount,
        kind,
      }),
      returnIntervalMultiplier: returnMultiplierOf({
        kind,
        hypercorrectionCount: entry.hypercorrectionCount,
        knownGapCount: entry.knownGapCount,
        graded: entry.graded,
      }),
      evidence:
        entry.graded >= 12
          ? "high"
          : entry.graded >= 8
            ? "moderate"
            : entry.graded > 0
              ? "low"
              : "none",
    });
  }
  return out;
}

/** Areas sorted for attention: priority desc, areaKey breaks ties. */
export function rankedAreas(areas: ReadonlyMap<string, AreaCalibration>): AreaCalibration[] {
  return [...areas.values()].sort(
    (a, b) => b.priority - a.priority || a.areaKey.localeCompare(b.areaKey),
  );
}

/**
 * Return-interval multiplier for one attempt, for the error
 * notebook: the attempt's own confidence kind wins over the area
 * average (a known-gap error returns sooner even inside a strong
 * area); without a confidence tap the area multiplier applies.
 */
export function returnIntervalMultiplierForFact(
  fact: Pick<AttemptFact4, "confidence" | "isCorrect" | "topicId" | "subjectId">,
  areas: ReadonlyMap<string, AreaCalibration>,
): number {
  switch (calibrationKind(fact.confidence, fact.isCorrect)) {
    case "knownGap":
      return 0.6;
    case "hypercorrection":
      return 0.75;
    case "luckyGuess":
      return 0.85;
    case "calibratedSure":
      return 1.4;
    case "none": {
      const key = conceptKeyOf(fact);
      return (key ? areas.get(key)?.returnIntervalMultiplier : undefined) ?? 1;
    }
  }
}

/**
 * Apply a multiplier to a base return interval in days (e.g. one
 * of WRONG_RETURN_INTERVALS_DAYS [1, 3, 7]). Never below 1 day —
 * returns stay spaced, never same-day debt — and never above
 * 3x the base, so strong areas still come back eventually.
 */
export function adjustedReturnIntervalDays(baseDays: number, multiplier: number): number {
  if (!Number.isFinite(baseDays) || baseDays <= 0) return 1;
  const safeMultiplier = Number.isFinite(multiplier) ? clamp(multiplier, 0.4, 3) : 1;
  return Math.max(1, Math.round(baseDays * safeMultiplier));
}

/* 3. Queue reallocation (never the simulado draw) ---------------------- */

export type ReallocationMode = "review" | "fixation" | "errorNotebook";

export type ReallocationReason =
  | "confidentWeak"
  | "knownWeak"
  | "confirmGuess"
  | "wrongBefore"
  | "wellCalibratedStrong"
  | "neutral";

export interface ReallocatedEntry<T extends PoolQuestion> {
  question: T;
  areaKey: string;
  /** Final per-question weight that ranked this pick. */
  weight: number;
  reason: ReallocationReason;
}

export interface QueueReallocation<T extends PoolQuestion> {
  /** Prioritized session picks, areas interleaved (top area first). */
  picks: T[];
  entries: ReallocatedEntry<T>[];
  /** Ordered ids for ReviewDrawOptions.priorityIds-style hooks. */
  priorityIds: string[];
  /** Per-question weights for the whole pool (integrator sorting). */
  weightsByQuestionId: Map<string, number>;
  areas: Map<string, AreaCalibration>;
  prediction: PredictionCalibration;
  /** Picks taken per areaKey (cap evidence). */
  areaCounts: Map<string, number>;
  /** Areas whose cap actually bound during selection. */
  cappedAreaKeys: string[];
}

export interface ReallocationInput {
  facts: readonly AttemptFact4[];
  predictions?: readonly CompletedPrediction[];
  count: number;
  seed: string;
  mode: ReallocationMode;
  /**
   * Max share of the session one area may take while alternatives
   * exist (default 0.4). Caps relax only to fill the session when
   * the pool has nothing else — a thin bank never starves a session.
   */
  maxSharePerArea?: number;
  /**
   * Absolute per-area cap; overrides maxSharePerArea when smaller.
   * Hard cap: never relaxed to fill the session (the session may
   * come back shorter), unlike the share caps above.
   */
  maxPerArea?: number;
  /**
   * Max share per subject (default 0.6 for review/errorNotebook;
   * none for fixation, which is single-subject by design).
   */
  maxSharePerSubject?: number;
  excludeIds?: ReadonlySet<string>;
  /** Due wrong returns: boosted, hypercorrection areas most. */
  wrongBeforeIds?: ReadonlySet<string>;
  /** Recently answered: deprioritized so practice stays fresh. */
  recentIds?: ReadonlySet<string>;
}

/**
 * Prediction history modulates area weights, modestly: a student
 * who tends to predict more than they score gets confident-weak
 * areas amplified; predicting less than scored slightly lifts
 * strong areas back in (they can handle them). No history or
 * insufficient data = no modulation (factor 1).
 */
function predictionFactor(
  prediction: PredictionCalibration,
  area: AreaCalibration | undefined,
): number {
  if (!area || prediction.shrunkBias === null) return 1;
  if (prediction.kind === "predictedMore" && area.kind === "confidentWeak") {
    return 1 + Math.min(0.5, prediction.shrunkBias * 2);
  }
  if (
    prediction.kind === "predictedLess" &&
    (area.kind === "wellCalibratedStrong" || area.kind === "underconfidentStrong")
  ) {
    return 1 + Math.min(0.3, Math.abs(prediction.shrunkBias) * 1.5);
  }
  return 1;
}

function reasonOf(area: AreaCalibration | undefined, wrongBefore: boolean): ReallocationReason {
  if (area?.kind === "confidentWeak") return "confidentWeak";
  if (area?.kind === "knownWeak") return "knownWeak";
  if (wrongBefore) return "wrongBefore";
  if (area && area.luckyGuessCount >= 2) return "confirmGuess";
  if (area?.kind === "wellCalibratedStrong") return "wellCalibratedStrong";
  return "neutral";
}

/**
 * Deterministic prioritized ordering/weights the integrator can
 * apply to Revisar/Fixação/error-notebook draws:
 * - pass `priorityIds` (sliced) to drawReview's priorityIds hook,
 *   or sort a scoped pool by `weightsByQuestionId` before drawing;
 * - or use `picks` directly as the session.
 * Selection is greedy by weight under per-area/per-subject caps,
 * then interleaved across areas so the session opens with the
 * top-priority area but never blocks one area back-to-back while
 * others wait. Same pool + facts + seed => identical result;
 * input pool order does not matter (seeded hash + id tiebreaks).
 *
 * Mode "simulado" is rejected: calibration must not distort the
 * exam-like draw. Use postSimuladoReallocation after finishing.
 */
export function reallocateQueue<T extends PoolQuestion>(
  pool: readonly T[],
  input: ReallocationInput,
): QueueReallocation<T> {
  if ((input.mode as string) === "simulado") {
    throw new Error(
      "calibration must not distort the simulado draw; use postSimuladoReallocation for subsequent practice",
    );
  }
  const count = Math.max(0, Math.floor(input.count));
  const areas = areaCalibrations(input.facts);
  const prediction = predictionCalibration(input.predictions ?? []);
  const exclude = input.excludeIds ?? new Set<string>();
  const wrongBefore = input.wrongBeforeIds ?? new Set<string>();
  const recent = input.recentIds ?? new Set<string>();

  const weightsByQuestionId = new Map<string, number>();
  interface Candidate {
    question: T;
    areaKey: string;
    weight: number;
    reason: ReallocationReason;
    tiebreak: number;
  }
  const candidates: Candidate[] = [];
  for (const question of pool) {
    const areaKey = conceptKeyOf(question) ?? `subject:${question.subjectId}`;
    const area = areas.get(areaKey);
    let weight = (area?.priority ?? 1) * predictionFactor(prediction, area);
    if (wrongBefore.has(question.id)) {
      // Due returns lead; inside a confident-weak area they lead most.
      weight *= area?.kind === "confidentWeak" ? 2 : 1.6;
    }
    if (recent.has(question.id)) weight *= 0.5;
    weight = round4(weight);
    weightsByQuestionId.set(question.id, weight);
    if (exclude.has(question.id)) continue;
    candidates.push({
      question,
      areaKey,
      weight,
      reason: reasonOf(area, wrongBefore.has(question.id)),
      tiebreak: hashSeed(`${input.seed}:${question.id}`),
    });
  }
  candidates.sort(
    (a, b) =>
      b.weight - a.weight || a.tiebreak - b.tiebreak || a.question.id.localeCompare(b.question.id),
  );

  const maxSharePerArea = clamp(input.maxSharePerArea ?? 0.4, 0.05, 1);
  const shareCap = Math.max(1, Math.ceil(count * maxSharePerArea));
  const areaCap =
    input.maxPerArea !== undefined
      ? Math.max(1, Math.min(shareCap, Math.floor(input.maxPerArea)))
      : shareCap;
  const subjectCap =
    input.mode === "fixation"
      ? Number.POSITIVE_INFINITY
      : Math.max(1, Math.ceil(count * clamp(input.maxSharePerSubject ?? 0.6, 0.05, 1)));

  const chosen: Candidate[] = [];
  const chosenIds = new Set<string>();
  const areaCounts = new Map<string, number>();
  const subjectCounts = new Map<string, number>();
  const cappedAreaKeys = new Set<string>();
  const take = (candidate: Candidate) => {
    chosen.push(candidate);
    chosenIds.add(candidate.question.id);
    areaCounts.set(candidate.areaKey, (areaCounts.get(candidate.areaKey) ?? 0) + 1);
    subjectCounts.set(
      candidate.question.subjectId,
      (subjectCounts.get(candidate.question.subjectId) ?? 0) + 1,
    );
  };
  // Pass 1: caps enforced. Pass 2: caps relax only to fill count.
  for (const pass of [0, 1]) {
    for (const candidate of candidates) {
      if (chosen.length >= count) break;
      if (chosenIds.has(candidate.question.id)) continue;
      if (pass === 0) {
        if ((areaCounts.get(candidate.areaKey) ?? 0) >= areaCap) {
          cappedAreaKeys.add(candidate.areaKey);
          continue;
        }
        if ((subjectCounts.get(candidate.question.subjectId) ?? 0) >= subjectCap) {
          continue;
        }
      } else if (
        input.maxPerArea !== undefined &&
        (areaCounts.get(candidate.areaKey) ?? 0) >= Math.max(1, Math.floor(input.maxPerArea))
      ) {
        continue;
      }
      take(candidate);
    }
  }

  // Interleave areas: round-robin in area-priority order, best
  // remaining question per area each round. First pick is always
  // the highest-weight question overall.
  const byArea = new Map<string, Candidate[]>();
  for (const candidate of chosen) {
    const list = byArea.get(candidate.areaKey) ?? [];
    list.push(candidate);
    byArea.set(candidate.areaKey, list);
  }
  const areaOrder = [...byArea.entries()]
    .sort((a, b) => (b[1][0]?.weight ?? 0) - (a[1][0]?.weight ?? 0) || a[0].localeCompare(b[0]))
    .map(([areaKey]) => areaKey);
  const entries: ReallocatedEntry<T>[] = [];
  let progressed = true;
  while (entries.length < chosen.length && progressed) {
    progressed = false;
    for (const areaKey of areaOrder) {
      const next = byArea.get(areaKey)?.shift();
      if (!next) continue;
      progressed = true;
      entries.push({
        question: next.question,
        areaKey: next.areaKey,
        weight: next.weight,
        reason: next.reason,
      });
    }
  }

  return {
    picks: entries.map((entry) => entry.question),
    entries,
    priorityIds: entries.map((entry) => entry.question.id),
    weightsByQuestionId,
    areas,
    prediction,
    areaCounts,
    cappedAreaKeys: [...cappedAreaKeys].sort(),
  };
}

/**
 * Post-simulado reallocation: after the exam-like draw has run
 * untouched and the student finished, the simulado's own attempt
 * facts (context "exam", scored) plus the prediction history steer
 * the NEXT practice queue (Revisar by default). This is the only
 * calibration entry point a simulado flow should call, and only
 * after finishing — never to compose the simulado itself.
 */
export function postSimuladoReallocation<T extends PoolQuestion>(
  pool: readonly T[],
  input: Omit<ReallocationInput, "mode"> & { mode?: ReallocationMode },
): QueueReallocation<T> {
  return reallocateQueue(pool, { ...input, mode: input.mode ?? "review" });
}

/* 4. i18n-ready summary (keys + params, no hardcoded strings) ---------- */

/**
 * Keys the integrator adds under `learningLoops.calibration` in
 * pt-BR/en-US. Copy guidance (guilt-free): name the estimate and
 * what the app will do next ("o app já separou mais prática de
 * {{area}}"), never grade the student for mispredicting.
 */
export const CALIBRATION_I18N_KEYS = {
  predictTitle: "learningLoops.calibration.predictTitle",
  predictPrompt: "learningLoops.calibration.predictPrompt",
  predictSkip: "learningLoops.calibration.predictSkip",
  comparePredictedMore: "learningLoops.calibration.comparePredictedMore",
  comparePredictedLess: "learningLoops.calibration.comparePredictedLess",
  compareWellCalibrated: "learningLoops.calibration.compareWellCalibrated",
  compareScore: "learningLoops.calibration.compareScore",
  historyInsufficient: "learningLoops.calibration.historyInsufficient",
  historySummary: "learningLoops.calibration.historySummary",
  focusArea: "learningLoops.calibration.focusArea",
  focusAreaConfidentWeak: "learningLoops.calibration.focusAreaConfidentWeak",
  returnsSooner: "learningLoops.calibration.returnsSooner",
  strongAreaSpaced: "learningLoops.calibration.strongAreaSpaced",
  queueAdjusted: "learningLoops.calibration.queueAdjusted",
} as const;

export interface CalibrationSummaryItem {
  key: string;
  params: Record<string, string | number>;
}

const percent = (fraction: number) => Math.round(clamp01(fraction) * 100);

/**
 * Predict -> compare screen content as ordered i18n items:
 * the comparison line, the honest history line (or the
 * insufficient-data line), then up to `maxFocusAreas` focus areas
 * the queue was reallocated toward. Area display names are the
 * integrator's to resolve: pass areaLabels, else the areaKey is
 * carried in params for lookup (subjectId/topicId included).
 */
export function predictionCompareSummary(input: {
  completed: CompletedPrediction;
  history?: readonly CompletedPrediction[];
  areas?: ReadonlyMap<string, AreaCalibration>;
  areaLabels?: ReadonlyMap<string, string>;
  maxFocusAreas?: number;
}): CalibrationSummaryItem[] {
  const comparison = comparePrediction(input.completed);
  const items: CalibrationSummaryItem[] = [
    {
      key:
        comparison.kind === "predictedMore"
          ? CALIBRATION_I18N_KEYS.comparePredictedMore
          : comparison.kind === "predictedLess"
            ? CALIBRATION_I18N_KEYS.comparePredictedLess
            : CALIBRATION_I18N_KEYS.compareWellCalibrated,
      params: {
        predicted: comparison.predictedCorrect,
        actual: comparison.actualCorrect,
        total: comparison.totalQuestions,
        delta: Math.abs(comparison.deltaCount),
      },
    },
  ];

  const history = predictionCalibration(input.history ?? [input.completed]);
  if (history.calibrationScore === null) {
    items.push({
      key: CALIBRATION_I18N_KEYS.historyInsufficient,
      params: {
        sampleSize: history.sampleSize,
        needed: MIN_PREDICTIONS_FOR_SCORE,
      },
    });
  } else {
    items.push({
      key: CALIBRATION_I18N_KEYS.historySummary,
      params: {
        sampleSize: history.sampleSize,
        scorePercent: percent(history.calibrationScore),
        predictedPercent: percent(history.meanPredictedFraction ?? 0),
        actualPercent: percent(history.meanActualFraction ?? 0),
      },
    });
  }

  if (input.areas) {
    const focus = rankedAreas(input.areas)
      .filter((area) => area.kind === "confidentWeak" || area.kind === "knownWeak")
      .slice(0, Math.max(0, input.maxFocusAreas ?? 2));
    for (const area of focus) {
      items.push({
        key:
          area.kind === "confidentWeak"
            ? CALIBRATION_I18N_KEYS.focusAreaConfidentWeak
            : CALIBRATION_I18N_KEYS.focusArea,
        params: {
          area: input.areaLabels?.get(area.areaKey) ?? area.areaKey,
          areaKey: area.areaKey,
          subjectId: area.subjectId ?? "",
          topicId: area.topicId ?? "",
          accuracyPercent: percent(area.accuracy),
          graded: area.graded,
        },
      });
      if (area.returnIntervalMultiplier < 1) {
        items.push({
          key: CALIBRATION_I18N_KEYS.returnsSooner,
          params: {
            area: input.areaLabels?.get(area.areaKey) ?? area.areaKey,
            areaKey: area.areaKey,
          },
        });
      }
    }
    if (focus.length > 0) {
      items.push({
        key: CALIBRATION_I18N_KEYS.queueAdjusted,
        params: { focusAreas: focus.length },
      });
    }
  }
  return items;
}
