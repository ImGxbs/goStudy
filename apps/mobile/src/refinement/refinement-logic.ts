/**
 * Refinement 1 (R1.1-R1.7) pure logic: guided daily session
 * composition, continue-where-I-left resume state, spaced
 * wrong-question return, automatic error notebook grouping, module
 * mastery + placement, goal/cutoff estimation and the reverse
 * schedule. No Expo/SQLite/React imports — services feed plain
 * records and persist results, components render.
 *
 * Standing rules encoded here:
 * - Automation-first: the app composes/decides; the user only sets a
 *   goal/exam date and answers placement questions.
 * - Answers stay hidden pre-answer: composition/resume carry ids and
 *   the student's own drafts only, never gabaritos.
 * - Mastery suggests, never gates; placement is bank questions only
 *   (selection here, fill in the service — never AI).
 * - Estimates are ranges with confidence, never false precision.
 * - Reverse schedule warns on unrealistic dates and re-plans without
 *   guilt copy (copy lives in i18n; levels live here).
 */
import type { Difficulty } from "@study-platform/core";

import {
  adjustedReturnIntervalDays,
  calibrationKind,
  difficultyAdjustedFraction,
  isLikelyGuess,
  returnIntervalMultiplierForKind,
  sessionDayOf,
} from "../learning-science/slice4-logic";

/* Shared helpers ------------------------------------------------------- */

const DAY_MS = 86_400_000;

export function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

/** Whole days from dateKey a to dateKey b (b - a), DST-safe. */
export function dateKeyDiff(a: string, b: string): number {
  const parse = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
  };
  return Math.round((parse(b) - parse(a)) / DAY_MS);
}

export function shiftKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 0=Sunday .. 6=Saturday for a date key. */
export function weekdayOfKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12)).getUTCDay();
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/* R1.3 Wrong questions return spaced ----------------------------------- */

/**
 * Return intervals after each scheduled attempt: next day, 3 days,
 * 7 days (then 7 again). Slice 4 successive relearning replaced
 * the old "two correct retire" rule: a question retires only after
 * correct answers in spaced sessions (distinct days) AND its
 * concept is consolidated (see conceptConsolidations: >=3 spaced
 * sessions incl. a variant and an interleaved occurrence), with a
 * fallback of 3 spaced correct sessions on the question itself
 * when the bank has no variant to consolidate with — otherwise a
 * thin bank would create a permanent debt wall. A new wrong answer
 * reactivates it. High-confidence errors ("Tenho certeza" + wrong)
 * are prioritized in every return queue (hypercorrection), and a
 * fast hard correct answer returns once as "confirmar domínio"
 * (guess detector). Pretest attempts never enter this system.
 * Derived entirely from attempt history; recomputes identically
 * after a .studyprofile import.
 *
 * Calibration shapes dueAt (slice 2): every scheduled interval is
 * the stage base (1/3/7, confirm 3) scaled by the attempt's
 * return-interval multiplier — confident-wrong and known-gap
 * errors return sooner, well-calibrated strong answers later
 * (returnIntervalMultiplierForKind; services may layer the
 * per-area calibration multiplier via WrongReturnOptions).
 * adjustedReturnIntervalDays floors at 1 day, so the first return
 * is always next day and the multiplier bites from the 3-day
 * stage on; it caps at 3x so strong areas still return.
 */
export const WRONG_RETURN_INTERVALS_DAYS = [1, 3, 7] as const;
/** Spaced correct sessions needed with concept consolidation. */
export const WRONG_RETIRE_SPACED_SESSIONS = 2;
/** Fallback spaced correct sessions without a consolidated concept. */
export const WRONG_RETIRE_FALLBACK_SESSIONS = 3;
/** Days until a likely-guess correct returns to confirm mastery. */
export const CONFIRM_RETURN_DAYS = 3;
/** Cap of due returns inside one session (Revisar / Estudar agora). */
export const WRONG_RETURN_SESSION_CAP = 6;
export const WRONG_RETURN_GUIDED_CAP = 3;

export interface AttemptFactR {
  questionId: string;
  isCorrect: boolean | null;
  score: number | null;
  answeredAt: string;
  deletedAt?: string | null;
  /* Slice 4 enrichment (optional; absent on legacy callers). */
  confidence?: "guess" | "sure" | null;
  context?: "practice" | "pretest" | "placement" | "exam";
  durationMs?: number | null;
  difficulty?: Difficulty | null;
  hintLevel?: number;
  /* Taxonomy for per-area calibration (AttemptFact4 carries it). */
  subjectId?: string | null;
  topicId?: string | null;
}

export type WrongReturnReason = "error" | "confirm";

export interface WrongReturnState {
  questionId: string;
  /** True while the question still owes spaced returns. */
  active: boolean;
  /** Why it returns: a real error, or confirming a likely guess. */
  reason: WrongReturnReason | null;
  /** Last wrong was high-confidence ("Tenho certeza") — hypercorrection. */
  highConfidenceError: boolean;
  /** Consecutive correct answers while active. */
  correctStreak: number;
  /** Distinct days with a correct answer since the last wrong. */
  spacedCorrectSessions: number;
  /** Index into WRONG_RETURN_INTERVALS_DAYS for the next return. */
  stage: number;
  /** When it should return next; null when retired/never wrong. */
  dueAt: string | null;
  /**
   * Calibration multiplier that produced dueAt (<1 sooner:
   * confident-wrong/known-gap; >1 later: strong). Null when
   * retired/never scheduled. Evidence, never shown as a grade.
   */
  returnIntervalMultiplier: number | null;
  /** Adjusted interval in days that produced dueAt; null if none. */
  returnIntervalDays: number | null;
  wrongCount: number;
  gradedCount: number;
  lastWrongAt: string | null;
  lastAnsweredAt: string | null;
}

const isWrongAttempt = (attempt: AttemptFactR): boolean =>
  attempt.isCorrect === false ||
  (attempt.isCorrect === null && attempt.score !== null && attempt.score < 1);
const isCorrectAttempt = (attempt: AttemptFactR): boolean => attempt.isCorrect === true;

export interface WrongReturnOptions {
  /** Questions whose concept is consolidated (successive relearning). */
  consolidatedQuestionIds?: ReadonlySet<string>;
  /**
   * Per-attempt return-interval multiplier (learning-loops
   * returnIntervalMultiplierForFact over areaCalibrations): the
   * attempt arrives with isCorrect resolved to a boolean (partial
   * scores count as wrong). Defaults to the attempt's own
   * calibration kind, so confident-wrong returns sooner and
   * calibrated-sure later even without area data.
   */
  returnIntervalMultiplierForAttempt?: (attempt: AttemptFactR & { isCorrect: boolean }) => number;
}

/** Derive per-question spaced-return state from attempt history. */
export function wrongReturnStates(
  attempts: readonly AttemptFactR[],
  options: WrongReturnOptions = {},
): Map<string, WrongReturnState> {
  const consolidated = options.consolidatedQuestionIds ?? new Set<string>();
  const byQuestion = new Map<string, AttemptFactR[]>();
  for (const attempt of attempts) {
    if (attempt.deletedAt) continue;
    if (attempt.context === "pretest") continue;
    if (!isWrongAttempt(attempt) && !isCorrectAttempt(attempt)) continue;
    const list = byQuestion.get(attempt.questionId) ?? [];
    list.push(attempt);
    byQuestion.set(attempt.questionId, list);
  }
  const states = new Map<string, WrongReturnState>();
  for (const [questionId, list] of byQuestion) {
    // Same-instant pairs are the repair-retry record (first wrong +
    // hinted correct): the wrong attempt must fold first regardless
    // of history order (repository returns most-recent-first).
    const ordered = [...list].sort(
      (a, b) =>
        a.answeredAt.localeCompare(b.answeredAt) ||
        Number(isWrongAttempt(b)) - Number(isWrongAttempt(a)),
    );
    const state: WrongReturnState = {
      questionId,
      active: false,
      reason: null,
      highConfidenceError: false,
      correctStreak: 0,
      spacedCorrectSessions: 0,
      stage: 0,
      dueAt: null,
      returnIntervalMultiplier: null,
      returnIntervalDays: null,
      wrongCount: 0,
      gradedCount: 0,
      lastWrongAt: null,
      lastAnsweredAt: null,
    };
    const spacedDays = new Set<string>();
    let confirmDay: string | null = null;
    const retire = () => {
      state.active = false;
      state.reason = null;
      state.highConfidenceError = false;
      state.dueAt = null;
      state.returnIntervalMultiplier = null;
      state.returnIntervalDays = null;
      state.stage = 0;
      state.correctStreak = 0;
      state.spacedCorrectSessions = 0;
      spacedDays.clear();
      confirmDay = null;
    };
    // Calibration-scaled scheduling: base stage interval x the
    // attempt's return multiplier (confident-wrong sooner,
    // strong later), floored/capped by adjustedReturnIntervalDays.
    const scheduleReturn = (attempt: AttemptFactR, baseDays: number) => {
      const isCorrect = isCorrectAttempt(attempt);
      const raw =
        options.returnIntervalMultiplierForAttempt?.({ ...attempt, isCorrect }) ??
        returnIntervalMultiplierForKind(calibrationKind(attempt.confidence ?? null, isCorrect));
      const multiplier = Number.isFinite(raw) ? Math.min(3, Math.max(0.4, raw)) : 1;
      const days = adjustedReturnIntervalDays(baseDays, multiplier);
      state.returnIntervalMultiplier = multiplier;
      state.returnIntervalDays = days;
      state.dueAt = addDaysIso(attempt.answeredAt, days);
    };
    for (const attempt of ordered) {
      state.gradedCount += 1;
      state.lastAnsweredAt = attempt.answeredAt;
      if (isWrongAttempt(attempt)) {
        state.wrongCount += 1;
        state.lastWrongAt = attempt.answeredAt;
        state.correctStreak = 0;
        state.spacedCorrectSessions = 0;
        spacedDays.clear();
        confirmDay = null;
        state.highConfidenceError = attempt.confidence === "sure";
        if (state.active && state.reason === "error") {
          // Missed again on a return: space it further (1 -> 3 -> 7).
          state.stage = Math.min(WRONG_RETURN_INTERVALS_DAYS.length - 1, state.stage + 1);
        } else {
          state.stage = 0;
        }
        state.active = true;
        state.reason = "error";
        scheduleReturn(attempt, WRONG_RETURN_INTERVALS_DAYS[state.stage] ?? 1);
      } else if (state.active && state.reason === "confirm") {
        // Confirm-mastery: one spaced, non-guess, hint-free correct
        // retires it; another fast guess or a hinted correct just
        // re-schedules the confirmation.
        if (
          (attempt.hintLevel ?? 0) === 0 &&
          sessionDayOf(attempt.answeredAt) !== confirmDay &&
          !isLikelyGuess({
            isCorrect: true,
            difficulty: attempt.difficulty ?? null,
            durationMs: attempt.durationMs ?? null,
            confidence: attempt.confidence ?? null,
          })
        ) {
          retire();
        } else {
          confirmDay = sessionDayOf(attempt.answeredAt);
          scheduleReturn(attempt, CONFIRM_RETURN_DAYS);
        }
      } else if (state.active) {
        const day = sessionDayOf(attempt.answeredAt);
        const lastWrongDay = state.lastWrongAt ? sessionDayOf(state.lastWrongAt) : null;
        const hinted = (attempt.hintLevel ?? 0) >= 1;
        if (hinted) {
          // Correct WITH a hint (AI ladder or repair retry) is not
          // relearning evidence: the question keeps returning spaced
          // until answered correctly without a hint. Same-day repair
          // keeps the wrong attempt's next-day due date; a hinted
          // correct on a later return re-spaces to the next interval
          // instead of retiring or bouncing back immediately.
          state.correctStreak = 0;
          if (day !== lastWrongDay) {
            state.stage = Math.min(WRONG_RETURN_INTERVALS_DAYS.length - 1, state.stage + 1);
            scheduleReturn(attempt, WRONG_RETURN_INTERVALS_DAYS[state.stage] ?? 3);
          }
        } else {
          state.correctStreak += 1;
          // Only spaced, hint-free sessions count: a same-day retry
          // right after seeing the gabarito is not evidence either.
          if (day !== lastWrongDay && !spacedDays.has(day)) {
            spacedDays.add(day);
            state.spacedCorrectSessions = spacedDays.size;
          }
          const conceptDone = consolidated.has(questionId);
          if (
            (conceptDone && state.spacedCorrectSessions >= WRONG_RETIRE_SPACED_SESSIONS) ||
            state.spacedCorrectSessions >= WRONG_RETIRE_FALLBACK_SESSIONS
          ) {
            retire();
          } else if (spacedDays.has(day)) {
            state.stage = Math.min(WRONG_RETURN_INTERVALS_DAYS.length - 1, state.stage + 1);
            scheduleReturn(attempt, WRONG_RETURN_INTERVALS_DAYS[state.stage] ?? 3);
          }
        }
      } else if (
        isLikelyGuess({
          isCorrect: true,
          difficulty: attempt.difficulty ?? null,
          durationMs: attempt.durationMs ?? null,
          confidence: attempt.confidence ?? null,
        })
      ) {
        // Fast + hard + correct: spaced return to confirm mastery,
        // labeled as such — never presented as an error.
        state.active = true;
        state.reason = "confirm";
        state.highConfidenceError = false;
        confirmDay = sessionDayOf(attempt.answeredAt);
        scheduleReturn(attempt, CONFIRM_RETURN_DAYS);
      }
    }
    states.set(questionId, state);
  }
  return states;
}

/**
 * Due returns now, capped per session. Hypercorrection first
 * (high-confidence errors are the most correctable), then real
 * errors by due date, then confirm-mastery returns.
 */
export function dueWrongReturns(
  states: ReadonlyMap<string, WrongReturnState>,
  nowIso: string,
  cap: number = WRONG_RETURN_SESSION_CAP,
): WrongReturnState[] {
  const tier = (state: WrongReturnState): number =>
    state.highConfidenceError ? 0 : state.reason === "confirm" ? 2 : 1;
  return [...states.values()]
    .filter((state) => state.active && state.dueAt !== null && state.dueAt <= nowIso)
    .sort((a, b) => tier(a) - tier(b) || (a.dueAt ?? "").localeCompare(b.dueAt ?? ""))
    .slice(0, Math.max(0, cap));
}

/* R1.4 Automatic error notebook ---------------------------------------- */

export interface NotebookQuestionRef {
  id: string;
  subjectId: string;
  topicId: string | null;
}

export interface NotebookTopicRef {
  id: string;
  subjectId: string;
  parentTopicId: string | null;
  name: string;
}

export interface ErrorNotebookEntry {
  questionId: string;
  subjectId: string;
  /** Root topic (module) id, or null when the question has no topic. */
  moduleTopicId: string | null;
  topicId: string | null;
  wrongCount: number;
  correctStreak: number;
  /** Slice 4: error vs confirm-mastery, hypercorrection priority. */
  reason: WrongReturnReason | null;
  highConfidenceError: boolean;
  spacedCorrectSessions: number;
  dueAt: string | null;
  due: boolean;
  lastWrongAt: string | null;
}

export interface ErrorNotebookGroup {
  key: string;
  subjectId: string;
  moduleTopicId: string | null;
  topicId: string | null;
  entries: ErrorNotebookEntry[];
  dueCount: number;
  lastWrongAt: string | null;
}

/** Root ancestor of a topic (its module), cycle-safe. */
export function rootTopicId(
  topicId: string | null,
  topicsById: ReadonlyMap<string, NotebookTopicRef>,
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

/**
 * Group every still-active wrong question by subject / module /
 * topic. Retired (mastered) questions leave the notebook on their
 * own. Post-answer context: the UI may show the correct answer and
 * explanation here because the student already answered.
 */
export function errorNotebookGroups(input: {
  questions: readonly NotebookQuestionRef[];
  topics: readonly NotebookTopicRef[];
  states: ReadonlyMap<string, WrongReturnState>;
  nowIso: string;
}): ErrorNotebookGroup[] {
  const topicsById = new Map(input.topics.map((topic) => [topic.id, topic]));
  const groups = new Map<string, ErrorNotebookGroup>();
  for (const question of input.questions) {
    const state = input.states.get(question.id);
    if (!state?.active) continue;
    const moduleTopicId = rootTopicId(question.topicId, topicsById);
    const key = `${question.subjectId}:${moduleTopicId ?? ""}:${question.topicId ?? ""}`;
    const entry: ErrorNotebookEntry = {
      questionId: question.id,
      subjectId: question.subjectId,
      moduleTopicId,
      topicId: question.topicId,
      wrongCount: state.wrongCount,
      correctStreak: state.correctStreak,
      reason: state.reason,
      highConfidenceError: state.highConfidenceError,
      spacedCorrectSessions: state.spacedCorrectSessions,
      dueAt: state.dueAt,
      due: state.dueAt !== null && state.dueAt <= input.nowIso,
      lastWrongAt: state.lastWrongAt,
    };
    const group = groups.get(key) ?? {
      key,
      subjectId: question.subjectId,
      moduleTopicId,
      topicId: question.topicId,
      entries: [],
      dueCount: 0,
      lastWrongAt: null,
    };
    group.entries.push(entry);
    if (entry.due) group.dueCount += 1;
    if (entry.lastWrongAt && (!group.lastWrongAt || entry.lastWrongAt > group.lastWrongAt)) {
      group.lastWrongAt = entry.lastWrongAt;
    }
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.entries.sort(
      (a, b) =>
        Number(b.highConfidenceError) - Number(a.highConfidenceError) ||
        Number(b.due) - Number(a.due) ||
        (a.dueAt ?? "").localeCompare(b.dueAt ?? "") ||
        b.wrongCount - a.wrongCount,
    );
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.dueCount - a.dueCount ||
      b.entries.length - a.entries.length ||
      (b.lastWrongAt ?? "").localeCompare(a.lastWrongAt ?? ""),
  );
}

/* R1.5 Module mastery + placement -------------------------------------- */

export type MasteryState = "not_started" | "learning" | "mastered";
export type MasteryOverride = MasteryState;

export interface ModuleMasteryInput {
  topicId: string;
  lessonsTotal: number;
  lessonsCompleted: number;
  lessonsOpened: number;
  gradedAttempts: number;
  correctAttempts: number;
  distinctQuestionsAttempted: number;
  override?: MasteryOverride | null;
  /**
   * Slice 4 successive relearning: fraction of the module's
   * concepts consolidated across spaced sessions (0..1), when the
   * caller computed it. Feeds score + an explainable mastered path.
   */
  consolidatedFraction?: number | null;
}

export interface ModuleMastery {
  topicId: string;
  state: MasteryState;
  /** 0..100 explainable score (lessons 40 + practice 60). */
  score: number;
  accuracy: number | null;
  lessonFraction: number;
  overridden: boolean;
}

/**
 * Explainable mastery thresholds (shown in the UI):
 * mastered = override, OR >=80% lessons done + >=5 graded at >=80%,
 * OR >=10 graded over >=8 distinct questions at >=85%.
 * learning = any lesson completed/opened or any graded attempt.
 * Suggestion only — nothing here locks a module.
 */
export function moduleMastery(input: ModuleMasteryInput): ModuleMastery {
  const lessonFraction =
    input.lessonsTotal > 0 ? clamp01(input.lessonsCompleted / input.lessonsTotal) : 0;
  const accuracy =
    input.gradedAttempts > 0 ? clamp01(input.correctAttempts / input.gradedAttempts) : null;
  const practiceConfidence = clamp01(input.gradedAttempts / 10);
  const consolidatedFraction =
    input.consolidatedFraction == null ? null : clamp01(input.consolidatedFraction);
  const practiceScore = Math.max((accuracy ?? 0) * practiceConfidence, consolidatedFraction ?? 0);
  const score = Math.round(lessonFraction * 40 + practiceScore * 60);
  if (input.override) {
    return {
      topicId: input.topicId,
      state: input.override,
      score: input.override === "mastered" ? Math.max(score, 100) : score,
      accuracy,
      lessonFraction,
      overridden: true,
    };
  }
  const mastered =
    (lessonFraction >= 0.8 && input.gradedAttempts >= 5 && (accuracy ?? 0) >= 0.8) ||
    (input.gradedAttempts >= 10 &&
      input.distinctQuestionsAttempted >= 8 &&
      (accuracy ?? 0) >= 0.85) ||
    // Successive relearning: most concepts consolidated across
    // spaced sessions with solid accuracy is mastery even when
    // lessons were skipped (placement-style learners).
    ((consolidatedFraction ?? 0) >= 0.6 && input.gradedAttempts >= 8 && (accuracy ?? 0) >= 0.75);
  const learning =
    input.lessonsCompleted > 0 || input.lessonsOpened > 0 || input.gradedAttempts > 0;
  return {
    topicId: input.topicId,
    state: mastered ? "mastered" : learning ? "learning" : "not_started",
    score,
    accuracy,
    lessonFraction,
    overridden: false,
  };
}

/** First module not yet mastered — the suggestion, never a gate. */
export function suggestedModuleIndex(masteries: readonly ModuleMastery[]): number {
  const index = masteries.findIndex((entry) => entry.state !== "mastered");
  return index === -1 ? Math.max(0, masteries.length - 1) : index;
}

export const PLACEMENT_TARGET = 12;
export const PLACEMENT_MIN = 10;
export const PLACEMENT_MAX = 15;

export interface PlacementPoolQuestion {
  id: string;
  subjectId: string;
  topicId: string | null;
  difficulty: Difficulty;
  type: string;
}

/**
 * Placement draw: 10-15 bank questions for one subject, spread
 * round-robin across its modules (root topics + subtopics resolved
 * by the caller into moduleTopicId per question) with a difficulty
 * mix. Objective types only (essay has no auto-grade). Deterministic
 * per seed so a resumed test keeps its set.
 */
export function drawPlacement<T extends PlacementPoolQuestion & { moduleTopicId: string | null }>(
  pool: readonly T[],
  input: { subjectId: string; moduleTopicIds: readonly string[]; seed: string; target?: number },
): T[] {
  const target = Math.min(PLACEMENT_MAX, Math.max(PLACEMENT_MIN, input.target ?? PLACEMENT_TARGET));
  const scoped = pool.filter((q) => q.subjectId === input.subjectId && q.type !== "essay");
  // Stable pseudo-shuffle by seed hash so repeats vary but a given
  // seed always draws the same test.
  const hash = (value: string) => {
    let h = 0x811c9dc5;
    const text = `${input.seed}:${value}`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  const byModule = new Map<string, T[]>();
  for (const question of scoped) {
    const key = question.moduleTopicId ?? "";
    const list = byModule.get(key) ?? [];
    list.push(question);
    byModule.set(key, list);
  }
  for (const list of byModule.values()) {
    // Difficulty interleave inside a module: easy, medium, hard, ...
    const buckets: Record<Difficulty, T[]> = { easy: [], medium: [], hard: [] };
    for (const q of [...list].sort((a, b) => hash(a.id) - hash(b.id)))
      buckets[q.difficulty].push(q);
    const interleaved: T[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
        const next = buckets[difficulty].shift();
        if (next) {
          interleaved.push(next);
          added = true;
        }
      }
    }
    list.length = 0;
    list.push(...interleaved);
  }
  const moduleOrder = [
    ...input.moduleTopicIds.filter((id) => byModule.has(id)),
    ...[...byModule.keys()].filter((id) => id !== "" && !input.moduleTopicIds.includes(id)),
    ...(byModule.has("") ? [""] : []),
  ];
  const picks: T[] = [];
  const taken = new Set<string>();
  let progressed = true;
  while (picks.length < target && progressed) {
    progressed = false;
    for (const moduleId of moduleOrder) {
      if (picks.length >= target) break;
      const next = (byModule.get(moduleId) ?? []).find((q) => !taken.has(q.id));
      if (next) {
        picks.push(next);
        taken.add(next.id);
        progressed = true;
      }
    }
  }
  return picks;
}

export interface PlacementModuleResult {
  topicId: string;
  correct: number;
  total: number;
  /** Proven known: all correct, or >=2 questions at >=70%. */
  proven: boolean;
}

export interface PlacementResult {
  subjectId: string;
  correct: number;
  total: number;
  accuracy: number;
  modules: PlacementModuleResult[];
  /** Index (in module order) where study should start. */
  suggestedStartIndex: number;
  /** Modules before the start that placement marks as mastered. */
  masteredTopicIds: string[];
  takenAt: string;
}

export function placementResult(input: {
  subjectId: string;
  moduleTopicIds: readonly string[];
  answers: readonly { moduleTopicId: string | null; isCorrect: boolean }[];
  takenAt: string;
}): PlacementResult {
  const modules: PlacementModuleResult[] = input.moduleTopicIds.map((topicId) => {
    const own = input.answers.filter((answer) => answer.moduleTopicId === topicId);
    const correct = own.filter((answer) => answer.isCorrect).length;
    const proven =
      own.length > 0 &&
      (correct === own.length || (own.length >= 2 && correct / own.length >= 0.7));
    return { topicId, correct, total: own.length, proven };
  });
  let start = modules.findIndex((entry) => !entry.proven);
  if (start === -1) start = Math.max(0, modules.length - 1);
  const correct = input.answers.filter((answer) => answer.isCorrect).length;
  return {
    subjectId: input.subjectId,
    correct,
    total: input.answers.length,
    accuracy: input.answers.length > 0 ? correct / input.answers.length : 0,
    modules,
    suggestedStartIndex: start,
    masteredTopicIds: modules
      .slice(0, start)
      .filter((entry) => entry.proven)
      .map((entry) => entry.topicId),
    takenAt: input.takenAt,
  };
}

/**
 * Overrides for a user-chosen start module (placement override):
 * modules before it are marked mastered, the start module and later
 * ones lose any placement mark (manual overrides elsewhere kept by
 * the caller merging).
 */
export function overridesForStart(
  moduleTopicIds: readonly string[],
  startIndex: number,
): Record<string, MasteryOverride> {
  const out: Record<string, MasteryOverride> = {};
  moduleTopicIds.forEach((topicId, index) => {
    if (index < startIndex) out[topicId] = "mastered";
  });
  return out;
}

/* R1.6 Goal + cutoff score ---------------------------------------------- */

export interface StudyGoal {
  /** Target course/exam name, user-typed (e.g. "Medicina — USP"). */
  targetName: string;
  examName: string;
  cutoffScore: number;
  maxScore: number;
  /** Local date key YYYY-MM-DD. */
  examDateKey: string;
  updatedAt: string;
}

export function parseStudyGoal(value: unknown): StudyGoal | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const targetName = typeof raw.targetName === "string" ? raw.targetName.trim() : "";
  const examName = typeof raw.examName === "string" ? raw.examName.trim() : "";
  const cutoffScore = typeof raw.cutoffScore === "number" ? raw.cutoffScore : NaN;
  const maxScore = typeof raw.maxScore === "number" ? raw.maxScore : NaN;
  const examDateKey = typeof raw.examDateKey === "string" ? raw.examDateKey : "";
  if (!targetName || !/^\d{4}-\d{2}-\d{2}$/.test(examDateKey)) return null;
  if (!Number.isFinite(cutoffScore) || !Number.isFinite(maxScore)) return null;
  if (maxScore <= 0 || cutoffScore < 0 || cutoffScore > maxScore) return null;
  return {
    targetName,
    examName,
    cutoffScore,
    maxScore,
    examDateKey,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

export interface ExamFactR {
  score: number | null;
  totalQuestions: number;
  finishedAt: string | null;
  status: string;
  /**
   * Slice 4: mean prior rating (banca + difficulty) of the exam's
   * questions, when known. The estimate adjusts for set difficulty
   * and stays labeled an estimate — never a TRI score.
   */
  meanQuestionRating?: number | null;
}

export type EstimateConfidence = "none" | "low" | "medium" | "high";

export interface ScoreEstimate {
  /** Estimated score on the goal scale; null with no evidence. */
  estimate: number | null;
  low: number | null;
  high: number | null;
  confidence: EstimateConfidence;
  /** cutoff - estimate; positive = still missing, negative = above. */
  gap: number | null;
  daysRemaining: number;
  examCount: number;
  practiceCount: number;
  /** True when banca/difficulty priors adjusted the estimate. */
  difficultyAdjusted: boolean;
}

/**
 * Estimate from finished simulados (weighted by size + recency,
 * 70%) blended with recent practice accuracy (30% when >=20 graded
 * in 90 days). Range width shrinks with evidence; confidence is
 * labeled, never hidden. Mixed bancas make this rough by design.
 */
export function estimateScore(input: {
  goal: StudyGoal;
  exams: readonly ExamFactR[];
  attempts: readonly AttemptFactR[];
  nowIso: string;
  todayKey: string;
}): ScoreEstimate {
  const nowMs = Date.parse(input.nowIso);
  const exams = input.exams
    .filter(
      (exam) =>
        exam.status === "finished" &&
        exam.score !== null &&
        exam.totalQuestions >= 10 &&
        exam.finishedAt !== null,
    )
    .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""))
    .slice(0, 5);
  let examMean: number | null = null;
  let examWeight = 0;
  if (exams.length > 0) {
    let weighted = 0;
    for (const exam of exams) {
      const ageDays = Math.max(0, (nowMs - Date.parse(exam.finishedAt ?? input.nowIso)) / DAY_MS);
      const recency = Math.pow(0.5, ageDays / 45);
      const weight = exam.totalQuestions * recency;
      weighted +=
        difficultyAdjustedFraction(clamp01(exam.score ?? 0), exam.meanQuestionRating ?? null) *
        weight;
      examWeight += weight;
    }
    examMean = examWeight > 0 ? weighted / examWeight : null;
  }
  const practiceCutoff = nowMs - 90 * DAY_MS;
  const practice = input.attempts.filter(
    (attempt) =>
      !attempt.deletedAt &&
      attempt.context !== "pretest" &&
      attempt.score !== null &&
      Date.parse(attempt.answeredAt) >= practiceCutoff,
  );
  const practiceMean =
    practice.length > 0
      ? practice.reduce((sum, attempt) => sum + clamp01(attempt.score ?? 0), 0) / practice.length
      : null;

  let fraction: number | null = null;
  if (examMean !== null && practiceMean !== null && practice.length >= 20) {
    fraction = examMean * 0.7 + practiceMean * 0.3;
  } else if (examMean !== null) {
    fraction = examMean;
  } else if (practiceMean !== null && practice.length >= 10) {
    fraction = practiceMean;
  }

  const evidence = examWeight + practice.length / 4;
  const confidence: EstimateConfidence =
    fraction === null ? "none" : evidence >= 120 ? "high" : evidence >= 50 ? "medium" : "low";
  const halfWidthFraction = confidence === "high" ? 0.05 : confidence === "medium" ? 0.08 : 0.12;
  const max = input.goal.maxScore;
  const estimate = fraction === null ? null : Math.round(fraction * max);
  return {
    estimate,
    low: estimate === null ? null : Math.max(0, Math.round(estimate - halfWidthFraction * max)),
    high: estimate === null ? null : Math.min(max, Math.round(estimate + halfWidthFraction * max)),
    confidence,
    gap: estimate === null ? null : input.goal.cutoffScore - estimate,
    daysRemaining: dateKeyDiff(input.todayKey, input.goal.examDateKey),
    examCount: exams.length,
    practiceCount: practice.length,
    difficultyAdjusted: exams.some(
      (exam) => exam.meanQuestionRating != null && Math.abs(exam.meanQuestionRating - 1500) >= 25,
    ),
  };
}

/* R1.7 Reverse schedule from exam date ---------------------------------- */

export interface ReverseModuleRef {
  subjectId: string;
  subjectName: string;
  topicId: string;
  moduleName: string;
  mastered: boolean;
  /**
   * Slice 4 incidence priority (official-bank frequency x
   * weakness). Higher studies earlier within its subject queue;
   * subjects still interleave round-robin.
   */
  priority?: number;
}

export type ReverseWarning = "none" | "tight" | "unrealistic" | "past";

export interface ReverseAssignment {
  subjectId: string;
  subjectName: string;
  topicId: string;
  moduleName: string;
  dateKey: string;
  /** 0-based slot within the day (sequential agenda blocks). */
  slot: number;
  minutes: number;
}

export interface ReversePlan {
  assignments: ReverseAssignment[];
  studyDays: number;
  weeks: number;
  modulesTotal: number;
  modulesPerWeek: number;
  minutesPerDay: number;
  warning: ReverseWarning;
  /** Last days kept free of new modules for review. */
  reserveDays: number;
}

export const REVERSE_MODULE_MINUTES = 40;

/**
 * Distribute not-yet-mastered modules backwards from the exam date:
 * weekdays only (Mon-Fri), subjects interleaved round-robin keeping
 * each subject's module order, final days reserved for review when
 * there is room. Warns instead of silently producing an impossible
 * plan: >80 min/day is tight, >120 min/day is unrealistic.
 */
export function reverseSchedule(input: {
  modules: readonly ReverseModuleRef[];
  todayKey: string;
  examDateKey: string;
  minutesPerModule?: number;
}): ReversePlan {
  const minutes = input.minutesPerModule ?? REVERSE_MODULE_MINUTES;
  const pending = input.modules.filter((module) => !module.mastered);
  const daysRemaining = dateKeyDiff(input.todayKey, input.examDateKey);
  if (daysRemaining <= 0) {
    return {
      assignments: [],
      studyDays: 0,
      weeks: 0,
      modulesTotal: pending.length,
      modulesPerWeek: 0,
      minutesPerDay: 0,
      warning: "past",
      reserveDays: 0,
    };
  }
  const reserveDays = daysRemaining >= 21 ? 3 : daysRemaining >= 10 ? 1 : 0;
  const studyDayKeys: string[] = [];
  for (let offset = 1; offset < daysRemaining - reserveDays; offset++) {
    const key = shiftKey(input.todayKey, offset);
    const weekday = weekdayOfKey(key);
    if (weekday >= 1 && weekday <= 5) studyDayKeys.push(key);
  }
  // Very short runway: use every remaining day before the exam.
  if (studyDayKeys.length === 0) {
    for (let offset = 1; offset < daysRemaining; offset++) {
      studyDayKeys.push(shiftKey(input.todayKey, offset));
    }
  }
  // Interleave subjects round-robin, preserving module order inside
  // each subject.
  const queues = new Map<string, ReverseModuleRef[]>();
  for (const module of pending) {
    const list = queues.get(module.subjectId) ?? [];
    list.push(module);
    queues.set(module.subjectId, list);
  }
  // Incidence prioritization: frequent-in-bank + weak modules move
  // earlier inside their subject (stable for equal priority, so
  // the pedagogical order survives when there is no bank signal).
  for (const queue of queues.values()) {
    queue
      .map((module, index) => ({ module, index }))
      .sort((a, b) => (b.module.priority ?? 0) - (a.module.priority ?? 0) || a.index - b.index)
      .forEach((entry, index) => {
        queue[index] = entry.module;
      });
  }
  const ordered: ReverseModuleRef[] = [];
  let progressed = true;
  while (ordered.length < pending.length && progressed) {
    progressed = false;
    for (const queue of queues.values()) {
      const next = queue.shift();
      if (next) {
        ordered.push(next);
        progressed = true;
      }
    }
  }
  const assignments: ReverseAssignment[] = [];
  if (studyDayKeys.length > 0) {
    ordered.forEach((module, index) => {
      // Even spread: module i lands on day floor(i * days / total).
      const dayIndex = Math.min(
        studyDayKeys.length - 1,
        Math.floor((index * studyDayKeys.length) / Math.max(1, ordered.length)),
      );
      const dateKey = studyDayKeys[dayIndex] ?? input.examDateKey;
      const slot = assignments.filter((entry) => entry.dateKey === dateKey).length;
      assignments.push({
        subjectId: module.subjectId,
        subjectName: module.subjectName,
        topicId: module.topicId,
        moduleName: module.moduleName,
        dateKey,
        slot,
        minutes,
      });
    });
  }
  const studyDays = studyDayKeys.length;
  const weeks = Math.max(1, Math.ceil(daysRemaining / 7));
  const perDay = studyDays > 0 ? pending.length / studyDays : pending.length;
  const minutesPerDay = Math.round(perDay * minutes);
  return {
    assignments,
    studyDays,
    weeks,
    modulesTotal: pending.length,
    modulesPerWeek: Math.ceil(pending.length / weeks),
    minutesPerDay,
    warning: minutesPerDay > 120 ? "unrealistic" : minutesPerDay > 80 ? "tight" : "none",
    reserveDays,
  };
}

/** Behind = generated tasks scheduled before today still pending. */
export function reverseBehindCount(
  tasks: readonly { id: string; startsAt: string | null; status: string }[],
  generatedTaskIds: ReadonlySet<string>,
  todayKey: string,
  timeZoneDateKey: (iso: string) => string,
): number {
  return tasks.filter(
    (task) =>
      generatedTaskIds.has(task.id) &&
      task.status !== "done" &&
      task.startsAt !== null &&
      timeZoneDateKey(task.startsAt) < todayKey,
  ).length;
}

/* R1.1 Estudar agora (guided daily session) ------------------------------ */

export type GuidedBlockKind = "flashcards" | "lesson" | "practice" | "wrong";
export type GuidedBlockStatus = "pending" | "done" | "skipped";

export interface GuidedBlock {
  kind: GuidedBlockKind;
  status: GuidedBlockStatus;
  flashcardIds: string[];
  lessonId: string | null;
  subjectId: string | null;
  topicId: string | null;
  questionIds: string[];
  /** Exact resume inside the block. */
  index: number;
  revealed: boolean;
  /** Student's own in-progress drafts by question id (no gabarito). */
  drafts: Record<string, unknown>;
  attemptIds: Record<string, string>;
  estimatedMinutes: number;
}

export interface GuidedSession {
  version: 1;
  id: string;
  dateKey: string;
  createdAt: string;
  updatedAt: string;
  blocks: GuidedBlock[];
  currentBlock: number;
  completedAt: string | null;
  /** Study-session record written once on completion. */
  recordedSessionId: string | null;
}

export interface GuidedCompositionInput {
  dueFlashcardIds: readonly string[];
  lesson: {
    id: string;
    subjectId: string | null;
    topicId: string | null;
    durationSeconds: number | null;
  } | null;
  practiceQuestionIds: readonly string[];
  wrongQuestionIds: readonly string[];
}

/**
 * Compose today's session (~25-40 min): due flashcards -> next
 * lesson -> short practice -> wrong returns. Counts adapt to the
 * lesson length so the total stays honest; empty blocks are omitted
 * (the app decides, zero choices). Returns null when there is
 * nothing to study yet (caller guides to the catalog/goal picker).
 */
export function composeGuidedBlocks(input: GuidedCompositionInput): GuidedBlock[] {
  const lessonMinutes = input.lesson
    ? Math.max(5, Math.round((input.lesson.durationSeconds ?? 12 * 60) / 60))
    : 0;
  const budget = 35;
  const remaining = Math.max(6, budget - lessonMinutes);
  const flashcardCap = lessonMinutes >= 25 ? 4 : 8;
  const wrongCap = Math.min(WRONG_RETURN_GUIDED_CAP, Math.max(0, Math.floor(remaining / 8)));
  const practiceCap = Math.max(3, Math.min(6, Math.floor((remaining - wrongCap * 2) / 2)));
  const blocks: GuidedBlock[] = [];
  const flashcards = input.dueFlashcardIds.slice(0, flashcardCap);
  if (flashcards.length > 0) {
    blocks.push({
      kind: "flashcards",
      status: "pending",
      flashcardIds: [...flashcards],
      lessonId: null,
      subjectId: null,
      topicId: null,
      questionIds: [],
      index: 0,
      revealed: false,
      drafts: {},
      attemptIds: {},
      estimatedMinutes: Math.max(2, Math.round(flashcards.length * 0.5)),
    });
  }
  if (input.lesson) {
    blocks.push({
      kind: "lesson",
      status: "pending",
      flashcardIds: [],
      lessonId: input.lesson.id,
      subjectId: input.lesson.subjectId,
      topicId: input.lesson.topicId,
      questionIds: [],
      index: 0,
      revealed: false,
      drafts: {},
      attemptIds: {},
      estimatedMinutes: lessonMinutes,
    });
  }
  const wrongIds = input.wrongQuestionIds.slice(0, wrongCap);
  const practiceIds = input.practiceQuestionIds
    .filter((id) => !wrongIds.includes(id))
    .slice(0, practiceCap);
  if (practiceIds.length > 0) {
    blocks.push({
      kind: "practice",
      status: "pending",
      flashcardIds: [],
      lessonId: null,
      subjectId: input.lesson?.subjectId ?? null,
      topicId: input.lesson?.topicId ?? null,
      questionIds: [...practiceIds],
      index: 0,
      revealed: false,
      drafts: {},
      attemptIds: {},
      estimatedMinutes: practiceIds.length * 2,
    });
  }
  if (wrongIds.length > 0) {
    blocks.push({
      kind: "wrong",
      status: "pending",
      flashcardIds: [],
      lessonId: null,
      subjectId: null,
      topicId: null,
      questionIds: [...wrongIds],
      index: 0,
      revealed: false,
      drafts: {},
      attemptIds: {},
      estimatedMinutes: wrongIds.length * 2,
    });
  }
  return blocks;
}

export function guidedEstimatedMinutes(session: GuidedSession): number {
  return session.blocks.reduce((sum, block) => sum + block.estimatedMinutes, 0);
}

export function guidedProgress(session: GuidedSession): { done: number; total: number } {
  return {
    done: session.blocks.filter((block) => block.status !== "pending").length,
    total: session.blocks.length,
  };
}

/** Advance after a block finishes/skips; completes the session. */
export function advanceGuided(
  session: GuidedSession,
  status: Exclude<GuidedBlockStatus, "pending">,
  nowIso: string,
): GuidedSession {
  const blocks = session.blocks.map((block, index) =>
    index === session.currentBlock ? { ...block, status } : block,
  );
  const next = blocks.findIndex(
    (block, index) => index > session.currentBlock && block.status === "pending",
  );
  const completed = next === -1;
  return {
    ...session,
    blocks,
    currentBlock: completed ? session.currentBlock : next,
    completedAt: completed ? (session.completedAt ?? nowIso) : session.completedAt,
    updatedAt: nowIso,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");
const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");
const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/**
 * Strict shape check: this JSON lives in device meta and can be
 * truncated/corrupted (kill mid-write, restore from another build).
 * A shallow cast here used to crash heal* (.filter on a non-array),
 * which surfaced as endless loading spinners in every section that
 * loads refinement data. Corrupt state must degrade to "no resume".
 */
export function parseGuidedSession(raw: string | null): GuidedSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.blocks)) return null;
    if (typeof parsed.id !== "string" || typeof parsed.dateKey !== "string") return null;
    if (!isNonNegativeInt(parsed.currentBlock)) return null;
    for (const block of parsed.blocks) {
      if (!isRecord(block)) return null;
      if (!["flashcards", "lesson", "practice", "wrong"].includes(String(block.kind))) return null;
      if (!["pending", "done", "skipped"].includes(String(block.status))) return null;
      if (!isStringArray(block.flashcardIds) || !isStringArray(block.questionIds)) return null;
      if (!isNonNegativeInt(block.index) || !isRecord(block.drafts)) return null;
      if (!isStringRecord(block.attemptIds)) return null;
    }
    return parsed as unknown as GuidedSession;
  } catch {
    return null;
  }
}

/**
 * Self-heal a stored guided session against live data: blocks whose
 * lesson/questions/cards were deleted shrink or drop; a session
 * with nothing left (or from a previous day, unfinished) is stale.
 * Same-day finished sessions stay so Home can show "done today".
 */
export function healGuidedSession(
  session: GuidedSession | null,
  live: {
    flashcardIds: ReadonlySet<string>;
    lessonIds: ReadonlySet<string>;
    questionIds: ReadonlySet<string>;
  },
  todayKey: string,
): GuidedSession | null {
  if (!session) return null;
  if (session.dateKey !== todayKey) return null;
  const blocks = session.blocks
    .map((block) => ({
      ...block,
      flashcardIds: block.flashcardIds.filter((id) => live.flashcardIds.has(id)),
      questionIds: block.questionIds.filter((id) => live.questionIds.has(id)),
      lessonId: block.lessonId && live.lessonIds.has(block.lessonId) ? block.lessonId : null,
    }))
    .filter((block) => {
      if (block.status !== "pending") return true;
      if (block.kind === "flashcards") return block.flashcardIds.length > 0;
      if (block.kind === "lesson") return block.lessonId !== null;
      return block.questionIds.length > 0;
    })
    .map((block) => ({
      ...block,
      index: Math.min(
        Math.max(0, block.index),
        Math.max(
          0,
          (block.kind === "flashcards" ? block.flashcardIds.length : block.questionIds.length) - 1,
        ),
      ),
    }));
  if (blocks.length === 0) return null;
  const currentBlock = Math.min(Math.max(0, session.currentBlock), blocks.length - 1);
  const firstPending = blocks.findIndex((block) => block.status === "pending");
  return {
    ...session,
    blocks,
    currentBlock:
      blocks[currentBlock]?.status === "pending" || firstPending === -1
        ? currentBlock
        : firstPending,
  };
}

/* R1.2 Continuar de onde parei (resume) ---------------------------------- */

export type ResumeState =
  | {
      kind: "lesson";
      subjectId: string;
      topicId: string | null;
      lessonId: string;
      title: string;
      updatedAt: string;
    }
  | {
      kind: "practice";
      /** Praticar mode or a refinement runner context. */
      mode: string;
      selection: Record<string, unknown>;
      questionIds: string[];
      index: number;
      drafts: Record<string, unknown>;
      attemptIds: Record<string, string>;
      examId: string | null;
      startedAt: string;
      timeLimitSeconds: number | null;
      partial: boolean;
      targetCount: number;
      dateKey: string | null;
      updatedAt: string;
    }
  | {
      kind: "flashcards";
      queueIds: string[];
      index: number;
      revealed: boolean;
      updatedAt: string;
    }
  | { kind: "guided"; sessionId: string; updatedAt: string }
  | {
      kind: "question";
      questionId: string;
      subjectId: string;
      topicId: string | null;
      draft: unknown;
      updatedAt: string;
    };

export function parseResumeState(raw: string | null): ResumeState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || typeof parsed.kind !== "string") return null;
    switch (parsed.kind) {
      case "lesson":
        return typeof parsed.subjectId === "string" &&
          typeof parsed.lessonId === "string" &&
          typeof parsed.title === "string"
          ? (parsed as unknown as ResumeState)
          : null;
      case "practice":
        return typeof parsed.mode === "string" &&
          isRecord(parsed.selection) &&
          isStringArray(parsed.questionIds) &&
          isNonNegativeInt(parsed.index) &&
          isRecord(parsed.drafts) &&
          isStringRecord(parsed.attemptIds) &&
          typeof parsed.startedAt === "string" &&
          Number.isFinite(Date.parse(parsed.startedAt)) &&
          (parsed.timeLimitSeconds === null ||
            (typeof parsed.timeLimitSeconds === "number" &&
              Number.isFinite(parsed.timeLimitSeconds) &&
              parsed.timeLimitSeconds > 0)) &&
          typeof parsed.targetCount === "number" &&
          Number.isFinite(parsed.targetCount)
          ? (parsed as unknown as ResumeState)
          : null;
      case "flashcards":
        return isStringArray(parsed.queueIds) &&
          isNonNegativeInt(parsed.index) &&
          typeof parsed.revealed === "boolean"
          ? (parsed as unknown as ResumeState)
          : null;
      case "guided":
        return typeof parsed.sessionId === "string" ? (parsed as unknown as ResumeState) : null;
      case "question":
        return typeof parsed.questionId === "string" && typeof parsed.subjectId === "string"
          ? (parsed as unknown as ResumeState)
          : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/**
 * Self-heal resume against live ids: deleted lesson/question/cards
 * drop out; an emptied or fully-answered practice/flashcard resume
 * clears instead of resurrecting a dead session.
 */
export function healResumeState(
  resume: ResumeState | null,
  live: {
    lessonIds: ReadonlySet<string>;
    subjectIds: ReadonlySet<string>;
    questionIds: ReadonlySet<string>;
    flashcardIds: ReadonlySet<string>;
    guidedSessionId: string | null;
  },
): ResumeState | null {
  if (!resume) return null;
  switch (resume.kind) {
    case "lesson":
      return live.lessonIds.has(resume.lessonId) && live.subjectIds.has(resume.subjectId)
        ? resume
        : null;
    case "question":
      return live.questionIds.has(resume.questionId) ? resume : null;
    case "guided":
      return live.guidedSessionId === resume.sessionId ? resume : null;
    case "flashcards": {
      const queueIds = resume.queueIds.filter((id) => live.flashcardIds.has(id));
      if (queueIds.length === 0 || resume.index >= queueIds.length) return null;
      return { ...resume, queueIds };
    }
    case "practice": {
      const questionIds = resume.questionIds.filter((id) => live.questionIds.has(id));
      if (questionIds.length === 0) return null;
      const answered = questionIds.filter((id) => resume.attemptIds[id]).length;
      // Exam-like sessions stay resumable until explicitly finished,
      // even with every question answered (review before finishing).
      const examLike = ["simulado", "enem-mock", "quick-mock"].includes(resume.mode);
      if (answered >= questionIds.length && !examLike) return null;
      return {
        ...resume,
        questionIds,
        index: Math.min(Math.max(0, resume.index), questionIds.length - 1),
      };
    }
  }
}
