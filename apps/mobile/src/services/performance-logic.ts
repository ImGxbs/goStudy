/**
 * Stage 8 pure performance logic: dashboard aggregates, analytics
 * groupings, evolution buckets, weak-point detection, recommendations,
 * XP/levels, study streaks and achievements. Everything is derived
 * deterministically from real local records (attempts, exams,
 * flashcard reviews, study sessions, completed lessons, daily-question
 * completions) — no fake numbers, no manual analysis, no competition.
 * Kept free of Expo/SQLite/React imports so it is unit-testable; the
 * service layer resolves ids to names and owns persistence (only
 * achievement unlock timestamps are stored, device-local).
 */
import { addDaysToDateKey, localDateKey, weekdayOfDateKey } from "@study-platform/core";

/* Facts (resolved by the service from local records) ------------------ */

export interface AttemptFact8 {
  answeredAt: string;
  isCorrect: boolean | null;
  score: number | null;
  subjectId: string | null;
  /** Root module topic id (subtopics resolved to their module). */
  moduleId: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  /** Banca label without year ("FUVEST") or source key ("enem", "ai"...). */
  origin: string | null;
}

export interface ExamFact {
  finishedAt: string | null;
  score: number | null;
  correctCount: number | null;
  totalQuestions: number;
  name: string;
}

export interface ReviewFact {
  reviewedAt: string;
  grade: "again" | "hard" | "good" | "easy";
}

export interface SessionFact {
  startedAt: string;
  durationSeconds: number;
  kind: "manual" | "free" | "pomodoro";
  subjectId: string | null;
}

export interface LessonFact {
  completedAt: string | null;
  subjectId: string | null;
  moduleId: string | null;
}

export interface PerformanceFacts {
  attempts: readonly AttemptFact8[];
  exams: readonly ExamFact[];
  reviews: readonly ReviewFact[];
  sessions: readonly SessionFact[];
  lessons: readonly LessonFact[];
  /** Local date keys with Questões do dia completed. */
  dailyCompletedKeys: readonly string[];
  /** Modules with at least one lesson, for progress/completion. */
  modules: readonly ModuleFact[];
}

export interface ModuleFact {
  moduleId: string;
  subjectId: string;
  lessonsTotal: number;
  lessonsCompleted: number;
}

/* Accuracy groupings --------------------------------------------------- */

export interface AccuracyGroup {
  key: string;
  answered: number;
  graded: number;
  correct: number;
  /** correct / graded; null when nothing graded yet. */
  accuracy: number | null;
  /** Mean score over graded attempts; null when none. */
  averageScore: number | null;
  lastAnsweredAt: string | null;
}

function emptyGroup(key: string): AccuracyGroup & { scoreSum: number; scored: number } {
  return {
    key,
    answered: 0,
    graded: 0,
    correct: 0,
    accuracy: null,
    averageScore: null,
    lastAnsweredAt: null,
    scoreSum: 0,
    scored: 0,
  };
}

/** Group attempts by a key extractor; null keys are skipped. */
export function accuracyGroups(
  attempts: readonly AttemptFact8[],
  keyOf: (attempt: AttemptFact8) => string | null,
): AccuracyGroup[] {
  const groups = new Map<string, ReturnType<typeof emptyGroup>>();
  for (const attempt of attempts) {
    const key = keyOf(attempt);
    if (key === null) continue;
    let group = groups.get(key);
    if (!group) {
      group = emptyGroup(key);
      groups.set(key, group);
    }
    group.answered += 1;
    if (attempt.isCorrect !== null) {
      group.graded += 1;
      if (attempt.isCorrect) group.correct += 1;
    }
    if (attempt.score !== null && Number.isFinite(attempt.score)) {
      group.scoreSum += attempt.score;
      group.scored += 1;
    }
    if (!group.lastAnsweredAt || attempt.answeredAt > group.lastAnsweredAt) {
      group.lastAnsweredAt = attempt.answeredAt;
    }
  }
  return [...groups.values()]
    .map(({ scoreSum, scored, ...group }) => ({
      ...group,
      accuracy: group.graded > 0 ? group.correct / group.graded : null,
      averageScore: scored > 0 ? scoreSum / scored : null,
    }))
    .sort((a, b) => b.answered - a.answered || a.key.localeCompare(b.key));
}

export function overallAccuracy(attempts: readonly AttemptFact8[]): AccuracyGroup {
  const [group] = accuracyGroups(attempts, () => "all");
  return (
    group ?? {
      key: "all",
      answered: 0,
      graded: 0,
      correct: 0,
      accuracy: null,
      averageScore: null,
      lastAnsweredAt: null,
    }
  );
}

/* Evolution buckets ---------------------------------------------------- */

export interface EvolutionBucket {
  /** Local date key of the bucket's first day. */
  startKey: string;
  answered: number;
  correct: number;
  graded: number;
  accuracy: number | null;
  studyMinutes: number;
}

/**
 * Accuracy + study minutes over the last `days` local days, bucketed
 * for a bar chart: daily for 7, 3-day buckets for 30, weekly-ish for
 * 90. Buckets always cover the full window (empty buckets are honest
 * zeroes, so gaps in studying stay visible).
 */
export function evolutionBuckets(
  facts: Pick<PerformanceFacts, "attempts" | "sessions">,
  days: 7 | 30 | 90,
  now: Date,
  timeZone: string,
): EvolutionBucket[] {
  const bucketDays = days === 7 ? 1 : days === 30 ? 3 : 7;
  const bucketCount = Math.ceil(days / bucketDays);
  const todayKey = localDateKey(now, timeZone);
  const firstKey = addDaysToDateKey(todayKey, -(bucketCount * bucketDays - 1));
  const buckets: EvolutionBucket[] = Array.from({ length: bucketCount }, (_, index) => ({
    startKey: addDaysToDateKey(firstKey, index * bucketDays),
    answered: 0,
    correct: 0,
    graded: 0,
    accuracy: null,
    studyMinutes: 0,
  }));
  const bucketIndex = (iso: string): number => {
    const key = localDateKey(new Date(iso), timeZone);
    if (key < firstKey || key > todayKey) return -1;
    // Day distance via UTC-noon arithmetic on date keys.
    const toMs = (k: string) => {
      const [y, m, d] = k.split("-").map(Number);
      return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
    };
    return Math.floor((toMs(key) - toMs(firstKey)) / 86_400_000 / bucketDays);
  };
  for (const attempt of facts.attempts) {
    const index = bucketIndex(attempt.answeredAt);
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.answered += 1;
    if (attempt.isCorrect !== null) {
      bucket.graded += 1;
      if (attempt.isCorrect) bucket.correct += 1;
    }
  }
  for (const session of facts.sessions) {
    const index = bucketIndex(session.startedAt);
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.studyMinutes += session.durationSeconds / 60;
  }
  for (const bucket of buckets) {
    bucket.accuracy = bucket.graded > 0 ? bucket.correct / bucket.graded : null;
    bucket.studyMinutes = Math.floor(bucket.studyMinutes);
  }
  return buckets;
}

/** Accuracy in [fromDaysAgo, toDaysAgo) window; null when ungraded. */
export function windowAccuracy(
  attempts: readonly AttemptFact8[],
  now: Date,
  fromDaysAgo: number,
  toDaysAgo: number,
): { accuracy: number | null; graded: number } {
  const from = now.getTime() - fromDaysAgo * 86_400_000;
  const to = now.getTime() - toDaysAgo * 86_400_000;
  let graded = 0;
  let correct = 0;
  for (const attempt of attempts) {
    const at = Date.parse(attempt.answeredAt);
    if (at < from || at >= to || attempt.isCorrect === null) continue;
    graded += 1;
    if (attempt.isCorrect) correct += 1;
  }
  return { accuracy: graded > 0 ? correct / graded : null, graded };
}

/* Weak points + recommendations ---------------------------------------- */

export interface WeakPoint {
  key: string;
  kind: "subject" | "module";
  answered: number;
  accuracy: number;
  /** Ranking score: error rate weighted by volume and recency. */
  score: number;
  /** Accuracy delta (last 14d minus previous 14d); null if no data. */
  improvement: number | null;
  /** True when volume is too small to trust the signal fully. */
  lowEvidence: boolean;
}

export const WEAK_POINT_MIN_GRADED = 5;

/**
 * Rank weak subjects/modules from evidence: error rate, weighted by
 * log volume (more answers = more trust) and recency (stale weakness
 * matters less than current). Groups below the evidence floor are
 * still returned, flagged lowEvidence, after trusted ones.
 */
export function weakPoints(
  attempts: readonly AttemptFact8[],
  kind: "subject" | "module",
  now: Date,
  limit = 5,
): WeakPoint[] {
  const keyOf = (a: AttemptFact8) => (kind === "subject" ? a.subjectId : a.moduleId);
  const groups = accuracyGroups(attempts, keyOf).filter(
    (group) => group.accuracy !== null && group.graded > 0,
  );
  const points: WeakPoint[] = groups.map((group) => {
    const accuracy = group.accuracy ?? 0;
    const volumeWeight = Math.log2(1 + group.graded);
    const lastMs = group.lastAnsweredAt ? Date.parse(group.lastAnsweredAt) : 0;
    const ageDays = Math.max(0, (now.getTime() - lastMs) / 86_400_000);
    const recencyWeight = 1 / (1 + ageDays / 30);
    const scoped = attempts.filter((a) => keyOf(a) === group.key);
    const recent = windowAccuracy(scoped, now, 14, 0);
    const previous = windowAccuracy(scoped, now, 28, 14);
    const improvement =
      recent.accuracy !== null && previous.accuracy !== null
        ? recent.accuracy - previous.accuracy
        : null;
    return {
      key: group.key,
      kind,
      answered: group.answered,
      accuracy,
      score: (1 - accuracy) * volumeWeight * (0.5 + 0.5 * recencyWeight),
      improvement,
      lowEvidence: group.graded < WEAK_POINT_MIN_GRADED,
    };
  });
  return points
    .filter((point) => point.accuracy < 0.85)
    .sort((a, b) => {
      if (a.lowEvidence !== b.lowEvidence) return a.lowEvidence ? 1 : -1;
      return b.score - a.score;
    })
    .slice(0, limit);
}

export type RecommendationAction =
  "daily" | "flashcards" | "fixation" | "review" | "module" | "exam" | "catalog";

export interface Recommendation {
  action: RecommendationAction;
  /** Subject/module id the action targets, when applicable. */
  targetId: string | null;
  /** Evidence numbers for explainable copy. */
  accuracy: number | null;
  count: number;
  priority: number;
}

export interface RecommendationContext {
  dailyDoneToday: boolean;
  dueFlashcards: number;
  subjects: number;
  questionsAnswered: number;
  weakestSubject: WeakPoint | null;
  weakestModule: WeakPoint | null;
  /** Module with lessons started but not finished, if any. */
  unfinishedModuleId: string | null;
}

/**
 * Ranked, explainable next actions from real data. The Home featured
 * card rotates through the top recommendations across launches while
 * always surfacing the most urgent one first.
 */
export function recommendations(context: RecommendationContext): Recommendation[] {
  const list: Recommendation[] = [];
  if (context.subjects === 0) {
    list.push({ action: "catalog", targetId: null, accuracy: null, count: 0, priority: 100 });
    return list;
  }
  if (!context.dailyDoneToday) {
    list.push({ action: "daily", targetId: null, accuracy: null, count: 5, priority: 90 });
  }
  if (context.dueFlashcards > 0) {
    list.push({
      action: "flashcards",
      targetId: null,
      accuracy: null,
      count: context.dueFlashcards,
      priority: 80,
    });
  }
  if (context.weakestSubject && !context.weakestSubject.lowEvidence) {
    list.push({
      action: "fixation",
      targetId: context.weakestSubject.key,
      accuracy: context.weakestSubject.accuracy,
      count: context.weakestSubject.answered,
      priority: 70,
    });
  }
  if (context.weakestModule && !context.weakestModule.lowEvidence) {
    list.push({
      action: "module",
      targetId: context.weakestModule.key,
      accuracy: context.weakestModule.accuracy,
      count: context.weakestModule.answered,
      priority: 65,
    });
  }
  if (context.unfinishedModuleId) {
    list.push({
      action: "module",
      targetId: context.unfinishedModuleId,
      accuracy: null,
      count: 0,
      priority: 60,
    });
  }
  if (context.questionsAnswered >= 20) {
    list.push({ action: "exam", targetId: null, accuracy: null, count: 0, priority: 50 });
  }
  list.push({ action: "review", targetId: null, accuracy: null, count: 0, priority: 40 });
  return list.sort((a, b) => b.priority - a.priority);
}

/**
 * Featured recommendation for a launch: rotation through the ranked
 * list, with the top recommendation in every other slot (same feel as
 * the previous Home rotation, now grounded in performance data).
 */
export function pickRecommendation(
  list: readonly Recommendation[],
  launchCount: number,
): Recommendation | null {
  if (list.length === 0) return null;
  const top = list[0] as Recommendation;
  const rest = list.slice(1);
  const slots: Recommendation[] = [];
  rest.forEach((item) => {
    slots.push(top, item);
  });
  if (slots.length === 0) slots.push(top);
  const count = Number.isFinite(launchCount) && launchCount > 0 ? Math.floor(launchCount) : 0;
  return slots[count % slots.length] as Recommendation;
}

/* Desempenho A+ period summary (Gabriel approved 2026-12-27) ---------- */

/**
 * One period of the Desempenho summary: the 7/30/90-day selector
 * drives the whole screen, so every accuracy number on it (hero,
 * weak-point action, ranking tabs) comes from attempts inside the
 * window — never an all-time number wearing a period label. The
 * trend compares against the previous equal-length window and is
 * only reported when both sides carry enough graded evidence;
 * otherwise it is null and the UI says nothing instead of
 * inventing a direction from two answers.
 */
export interface PerformancePeriod {
  days: 7 | 30 | 90;
  overall: AccuracyGroup;
  /** Accuracy delta vs the previous equal window; null w/o evidence. */
  trend: number | null;
  bySubject: AccuracyGroup[];
  byModule: AccuracyGroup[];
  byOrigin: AccuracyGroup[];
  byDifficulty: AccuracyGroup[];
  weakSubjects: WeakPoint[];
  weakModules: WeakPoint[];
  /** Exams finished inside the window (trend vs earlier in-window). */
  examTrend: ExamTrend;
  /** Flashcard reviews inside the window. */
  retention: RetentionStats;
}

export function performancePeriod(
  attempts: readonly AttemptFact8[],
  now: Date,
  days: 7 | 30 | 90,
  extras?: { exams?: readonly ExamFact[]; reviews?: readonly ReviewFact[] },
): PerformancePeriod {
  const windowMs = days * 86_400_000;
  const inWindow = (attempt: AttemptFact8, fromMs: number, toMs: number) => {
    const at = Date.parse(attempt.answeredAt);
    return Number.isFinite(at) && at >= fromMs && at < toMs;
  };
  const current = attempts.filter((attempt) =>
    inWindow(attempt, now.getTime() - windowMs, now.getTime() + 1),
  );
  const previous = attempts.filter((attempt) =>
    inWindow(attempt, now.getTime() - 2 * windowMs, now.getTime() - windowMs),
  );
  const overall = overallAccuracy(current);
  const previousOverall = overallAccuracy(previous);
  const trend =
    overall.accuracy !== null &&
    previousOverall.accuracy !== null &&
    overall.graded >= WEAK_POINT_MIN_GRADED &&
    previousOverall.graded >= WEAK_POINT_MIN_GRADED
      ? overall.accuracy - previousOverall.accuracy
      : null;
  return {
    days,
    overall,
    trend,
    bySubject: accuracyGroups(current, (a) => a.subjectId),
    byModule: accuracyGroups(current, (a) => a.moduleId),
    byOrigin: accuracyGroups(current, (a) => a.origin),
    byDifficulty: accuracyGroups(current, (a) => a.difficulty),
    weakSubjects: weakPoints(current, "subject", now),
    weakModules: weakPoints(current, "module", now),
    examTrend: examTrend(
      (extras?.exams ?? []).filter(
        (exam) =>
          exam.finishedAt !== null &&
          inWindow(
            { answeredAt: exam.finishedAt } as AttemptFact8,
            now.getTime() - windowMs,
            now.getTime() + 1,
          ),
      ),
    ),
    retention: retentionStats(
      (extras?.reviews ?? []).filter((review) =>
        inWindow(
          { answeredAt: review.reviewedAt } as AttemptFact8,
          now.getTime() - windowMs,
          now.getTime() + 1,
        ),
      ),
    ),
  };
}

/**
 * "Onde erro mais" ranking: trusted groups (enough graded
 * evidence) most urgent first — error rate weighted by log
 * volume and recency, the same urgency idea as weakPoints but
 * without dropping strong groups, so the ranking still answers
 * when nothing is weak. Low-evidence groups stay out of the
 * ranking entirely and are returned separately for the honest
 * "ainda sem evidência" block.
 */
export function rankAccuracyGroups<T extends AccuracyGroup>(
  groups: readonly T[],
  now: Date,
): { ranked: T[]; lowEvidence: T[] } {
  const withAccuracy = groups.filter((group) => group.accuracy !== null && group.graded > 0);
  const urgency = (group: T) => {
    const lastMs = group.lastAnsweredAt ? Date.parse(group.lastAnsweredAt) : 0;
    const ageDays = Math.max(0, (now.getTime() - lastMs) / 86_400_000);
    const recencyWeight = 1 / (1 + ageDays / 30);
    return (1 - (group.accuracy ?? 0)) * Math.log2(1 + group.graded) * (0.5 + 0.5 * recencyWeight);
  };
  return {
    ranked: withAccuracy
      .filter((group) => group.graded >= WEAK_POINT_MIN_GRADED)
      .sort((a, b) => urgency(b) - urgency(a) || a.key.localeCompare(b.key)),
    lowEvidence: withAccuracy
      .filter((group) => group.graded < WEAK_POINT_MIN_GRADED)
      .sort((a, b) => b.graded - a.graded || a.key.localeCompare(b.key)),
  };
}

/**
 * One-line reading of the period ("Português puxa pra cima;
 * Matemática segura"): the strongest and weakest subjects with
 * enough evidence. Null sides when the evidence is not there —
 * the UI omits the phrase instead of naming a subject from a
 * handful of answers.
 */
export function subjectReading<T extends AccuracyGroup>(
  groups: readonly T[],
): {
  strongest: T | null;
  weakest: T | null;
} {
  const trusted = groups.filter(
    (group) => group.accuracy !== null && group.graded >= WEAK_POINT_MIN_GRADED,
  );
  if (trusted.length === 0) return { strongest: null, weakest: null };
  const byAccuracy = [...trusted].sort(
    (a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0) || b.graded - a.graded,
  );
  const strongest = byAccuracy[0] as T;
  const weakestCandidate = byAccuracy[byAccuracy.length - 1] as T;
  return {
    strongest,
    weakest: weakestCandidate.key === strongest.key ? null : weakestCandidate,
  };
}

/** Module coverage counts for the "Matérias e módulos" card/page. */
export function moduleCoverage(
  modules: readonly { lessonsTotal: number; lessonsCompleted: number }[],
): { total: number; started: number; completed: number; inProgress: number; notStarted: number } {
  const withLessons = modules.filter((module) => module.lessonsTotal > 0);
  const completed = withLessons.filter(
    (module) => module.lessonsCompleted >= module.lessonsTotal,
  ).length;
  const inProgress = withLessons.filter(
    (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
  ).length;
  return {
    total: withLessons.length,
    started: completed + inProgress,
    completed,
    inProgress,
    notStarted: withLessons.length - completed - inProgress,
  };
}

/* XP, levels, streaks ---------------------------------------------------- */

export const XP_RULES = {
  correctAnswer: 10,
  attemptedAnswer: 2,
  lessonCompleted: 15,
  flashcardReview: 3,
  flashcardAgain: 1,
  /** 1 XP per full 5 studied minutes in a session. */
  sessionMinutesPerXp: 5,
  examFinished: 50,
  dailyCompleted: 25,
} as const;

export interface XpBreakdown {
  total: number;
  fromAnswers: number;
  fromLessons: number;
  fromReviews: number;
  fromSessions: number;
  fromExams: number;
  fromDaily: number;
}

/** Deterministic XP from records; each record counts exactly once. */
export function computeXp(facts: PerformanceFacts): XpBreakdown {
  let fromAnswers = 0;
  for (const attempt of facts.attempts) {
    fromAnswers += attempt.isCorrect ? XP_RULES.correctAnswer : XP_RULES.attemptedAnswer;
  }
  const fromLessons =
    facts.lessons.filter((lesson) => lesson.completedAt !== null).length * XP_RULES.lessonCompleted;
  let fromReviews = 0;
  for (const review of facts.reviews) {
    fromReviews += review.grade === "again" ? XP_RULES.flashcardAgain : XP_RULES.flashcardReview;
  }
  let fromSessions = 0;
  for (const session of facts.sessions) {
    fromSessions += Math.floor(session.durationSeconds / 60 / XP_RULES.sessionMinutesPerXp);
  }
  let fromExams = 0;
  for (const exam of facts.exams) {
    if (exam.finishedAt !== null) {
      fromExams += XP_RULES.examFinished + Math.round((exam.score ?? 0) * 50);
    }
  }
  const fromDaily = new Set(facts.dailyCompletedKeys).size * XP_RULES.dailyCompleted;
  return {
    total: fromAnswers + fromLessons + fromReviews + fromSessions + fromExams + fromDaily,
    fromAnswers,
    fromLessons,
    fromReviews,
    fromSessions,
    fromExams,
    fromDaily,
  };
}

/** Cumulative XP required to reach a level (level 1 = 0 XP). */
export function xpForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level));
  return 50 * (n - 1) * n;
}

export interface LevelState {
  level: number;
  xp: number;
  /** XP earned inside the current level. */
  xpInLevel: number;
  /** XP needed to finish the current level. */
  xpForNextLevel: number;
  /** 0..1 progress to the next level. */
  progress: number;
}

export function levelState(xp: number): LevelState {
  const total = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  let level = 1;
  while (xpForLevel(level + 1) <= total) level += 1;
  const floor = xpForLevel(level);
  const ceiling = xpForLevel(level + 1);
  return {
    level,
    xp: total,
    xpInLevel: total - floor,
    xpForNextLevel: ceiling - floor,
    progress: ceiling > floor ? (total - floor) / (ceiling - floor) : 0,
  };
}

/** Local date keys with any study activity. */
export function activeDayKeys(facts: PerformanceFacts, timeZone: string): Set<string> {
  const days = new Set<string>(facts.dailyCompletedKeys);
  const add = (iso: string | null) => {
    if (iso) days.add(localDateKey(new Date(iso), timeZone));
  };
  for (const attempt of facts.attempts) add(attempt.answeredAt);
  for (const review of facts.reviews) add(review.reviewedAt);
  for (const session of facts.sessions) add(session.startedAt);
  for (const lesson of facts.lessons) add(lesson.completedAt);
  for (const exam of facts.exams) add(exam.finishedAt);
  return days;
}

function weekKeyOf(dateKey: string): string {
  // Monday-anchored week identity for the freeze allowance.
  const weekday = weekdayOfDateKey(dateKey); // 0=Sunday per core helper
  const sinceMonday = (weekday + 6) % 7;
  return addDaysToDateKey(dateKey, -sinceMonday);
}

export interface StreakState {
  current: number;
  longest: number;
  activeToday: boolean;
  /** Freeze days consumed inside the current streak. */
  freezesUsed: number;
}

/**
 * Study-day streak with one freeze day per calendar week: a single
 * missed day never breaks the streak (no punishment), a second miss
 * in the same week does. Today not yet active keeps yesterday's
 * streak alive.
 */
export function studyStreak(activeDays: ReadonlySet<string>, todayKey: string): StreakState {
  const activeToday = activeDays.has(todayKey);
  let cursor = activeToday ? todayKey : addDaysToDateKey(todayKey, -1);
  let current = 0;
  let freezesUsed = 0;
  const frozenWeeks = new Set<string>();
  // Walk back at most ~3 years to stay bounded on corrupt data.
  for (let step = 0; step < 1100; step += 1) {
    if (activeDays.has(cursor)) {
      current += 1;
      cursor = addDaysToDateKey(cursor, -1);
      continue;
    }
    const week = weekKeyOf(cursor);
    // A freeze only bridges to an active day before the gap, and only
    // once per week; the frozen day itself does not count as studied.
    if (current > 0 && !frozenWeeks.has(week) && activeDays.has(addDaysToDateKey(cursor, -1))) {
      frozenWeeks.add(week);
      freezesUsed += 1;
      cursor = addDaysToDateKey(cursor, -1);
      continue;
    }
    break;
  }

  let longest = 0;
  const sorted = [...activeDays].sort();
  let run = 0;
  let previous: string | null = null;
  const runFrozenWeeks = new Set<string>();
  for (const key of sorted) {
    if (previous === null) {
      run = 1;
    } else {
      const gap = daysBetween(previous, key);
      if (gap === 1) {
        run += 1;
      } else if (gap === 2) {
        const missed = addDaysToDateKey(previous, 1);
        const week = weekKeyOf(missed);
        if (!runFrozenWeeks.has(week)) {
          runFrozenWeeks.add(week);
          run += 1;
        } else {
          run = 1;
          runFrozenWeeks.clear();
        }
      } else {
        run = 1;
        runFrozenWeeks.clear();
      }
    }
    longest = Math.max(longest, run);
    previous = key;
  }
  return { current, longest: Math.max(longest, current), activeToday, freezesUsed };
}

function daysBetween(fromKey: string, toKey: string): number {
  const toMs = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
  };
  return Math.round((toMs(toKey) - toMs(fromKey)) / 86_400_000);
}

/* Achievements ----------------------------------------------------------- */

export type AchievementId =
  | "first-question"
  | "questions-100"
  | "questions-500"
  | "questions-1000"
  | "correct-50"
  | "correct-250"
  | "accuracy-80"
  | "first-exam"
  | "exams-5"
  | "exam-80"
  | "streak-3"
  | "streak-7"
  | "streak-30"
  | "lessons-10"
  | "lessons-50"
  | "reviews-100"
  | "module-completed"
  | "daily-7"
  | "study-10h"
  | "level-5"
  | "level-10";

export interface AchievementState {
  id: AchievementId;
  unlocked: boolean;
  progress: number;
  target: number;
}

export function achievements(
  facts: PerformanceFacts,
  streak: StreakState,
  level: LevelState,
): AchievementState[] {
  const answered = facts.attempts.length;
  const correct = facts.attempts.filter((a) => a.isCorrect).length;
  const overall = overallAccuracy(facts.attempts);
  const finishedExams = facts.exams.filter((exam) => exam.finishedAt !== null);
  const bestExam = finishedExams.reduce((best, exam) => Math.max(best, exam.score ?? 0), 0);
  const lessonsDone = facts.lessons.filter((lesson) => lesson.completedAt !== null).length;
  const studyMinutes = Math.floor(
    facts.sessions.reduce((sum, session) => sum + session.durationSeconds, 0) / 60,
  );
  const modulesCompleted = facts.modules.filter(
    (module) => module.lessonsTotal >= 3 && module.lessonsCompleted >= module.lessonsTotal,
  ).length;
  const dailyDone = new Set(facts.dailyCompletedKeys).size;
  const accuracyProgress =
    overall.graded >= 50 && overall.accuracy !== null
      ? Math.min(80, Math.round(overall.accuracy * 100))
      : 0;

  const defs: { id: AchievementId; progress: number; target: number }[] = [
    { id: "first-question", progress: answered, target: 1 },
    { id: "questions-100", progress: answered, target: 100 },
    { id: "questions-500", progress: answered, target: 500 },
    { id: "questions-1000", progress: answered, target: 1000 },
    { id: "correct-50", progress: correct, target: 50 },
    { id: "correct-250", progress: correct, target: 250 },
    { id: "accuracy-80", progress: accuracyProgress, target: 80 },
    { id: "first-exam", progress: finishedExams.length, target: 1 },
    { id: "exams-5", progress: finishedExams.length, target: 5 },
    { id: "exam-80", progress: Math.round(bestExam * 100), target: 80 },
    { id: "streak-3", progress: Math.max(streak.current, streak.longest), target: 3 },
    { id: "streak-7", progress: Math.max(streak.current, streak.longest), target: 7 },
    { id: "streak-30", progress: Math.max(streak.current, streak.longest), target: 30 },
    { id: "lessons-10", progress: lessonsDone, target: 10 },
    { id: "lessons-50", progress: lessonsDone, target: 50 },
    { id: "reviews-100", progress: facts.reviews.length, target: 100 },
    { id: "module-completed", progress: modulesCompleted, target: 1 },
    { id: "daily-7", progress: dailyDone, target: 7 },
    { id: "study-10h", progress: studyMinutes, target: 600 },
    { id: "level-5", progress: level.level, target: 5 },
    { id: "level-10", progress: level.level, target: 10 },
  ];
  return defs.map((def) => ({
    ...def,
    progress: Math.min(def.progress, def.target),
    unlocked: def.progress >= def.target,
  }));
}

/**
 * Diff current achievement states against stored unlock timestamps.
 * Returns the merged map to persist and the ids unlocked since the
 * last sync (celebrate those; never re-celebrate, never revoke).
 */
export function syncAchievements(
  states: readonly AchievementState[],
  stored: Readonly<Record<string, string>>,
  nowIso: string,
): { merged: Record<string, string>; newlyUnlocked: AchievementId[] } {
  const merged: Record<string, string> = { ...stored };
  const newlyUnlocked: AchievementId[] = [];
  for (const state of states) {
    if (state.unlocked && !merged[state.id]) {
      merged[state.id] = nowIso;
      newlyUnlocked.push(state.id);
    }
  }
  return { merged, newlyUnlocked };
}

/* Flashcard retention + exam trend --------------------------------------- */

export interface RetentionStats {
  reviews: number;
  /** Share of reviews graded good/easy; null when no reviews. */
  retention: number | null;
  againRate: number | null;
}

export function retentionStats(reviews: readonly ReviewFact[]): RetentionStats {
  if (reviews.length === 0) return { reviews: 0, retention: null, againRate: null };
  const retained = reviews.filter((r) => r.grade === "good" || r.grade === "easy").length;
  const again = reviews.filter((r) => r.grade === "again").length;
  return {
    reviews: reviews.length,
    retention: retained / reviews.length,
    againRate: again / reviews.length,
  };
}

export interface ExamTrend {
  finished: number;
  averageScore: number | null;
  bestScore: number | null;
  /** Mean of last 3 minus mean of previous 3; null with <2 exams. */
  trend: number | null;
  /** Finished exams oldest→newest for charting. */
  history: { finishedAt: string; score: number; name: string }[];
}

export function examTrend(exams: readonly ExamFact[]): ExamTrend {
  const history = exams
    .filter((exam) => exam.finishedAt !== null && exam.score !== null)
    .map((exam) => ({
      finishedAt: exam.finishedAt as string,
      score: exam.score as number,
      name: exam.name,
    }))
    .sort((a, b) => a.finishedAt.localeCompare(b.finishedAt));
  if (history.length === 0) {
    return { finished: 0, averageScore: null, bestScore: null, trend: null, history };
  }
  const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;
  const scores = history.map((entry) => entry.score);
  let trend: number | null = null;
  if (history.length >= 2) {
    const recent = scores.slice(-3);
    const previous = scores.slice(-6, -3);
    trend = previous.length > 0 ? mean(recent) - mean(previous) : null;
  }
  return {
    finished: history.length,
    averageScore: mean(scores),
    bestScore: Math.max(...scores),
    trend,
    history,
  };
}
