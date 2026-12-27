/**
 * Stage 8 application service: dashboard + performance intelligence
 * scoped to the active profile. Loads real local records once,
 * resolves them into facts for performance-logic, and syncs
 * achievement unlock timestamps (device-local schema_meta; XP,
 * levels, streaks and achievements are derived, so they recompute
 * correctly after a profile import). No schema/format change.
 */
import { dedupeInflight } from "./inflight";
import { logBestEffortFailure } from "./diagnostics-service";
import {
  agendaInWindow,
  dayWindow,
  goalProgress,
  localDateKey,
  nowIso,
  plannedVsStudied,
  PREFERENCE_KEYS,
  weekWindow,
  type Goal,
  type GoalProgress,
  type Subject,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  ExamRepository,
  FlashcardRepository,
  FlashcardReviewRepository,
  GoalRepository,
  LessonRepository,
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
  QuestionRepository,
  StudySessionRepository,
  SubjectRepository,
  TaskRepository,
  TopicRepository,
} from "@study-platform/db";

import { loadDailyRecords } from "../practice/practice-service";
import { currentStreak } from "../practice/practice-logic";
import { NoActiveProfileError } from "./content-service";
import { expandedOriginLabel, questionOriginKey } from "./discovery-logic";
import {
  accuracyGroups,
  achievements,
  activeDayKeys,
  computeXp,
  evolutionBuckets,
  examTrend,
  levelState,
  overallAccuracy,
  performancePeriod,
  recommendations,
  retentionStats,
  studyStreak,
  syncAchievements,
  weakPoints,
  type AccuracyGroup,
  type AchievementId,
  type AchievementState,
  type EvolutionBucket,
  type ExamTrend,
  type LevelState,
  type PerformanceFacts,
  type Recommendation,
  type RetentionStats,
  type StreakState,
  type WeakPoint,
  type XpBreakdown,
} from "./performance-logic";
import { deviceTimeZone } from "./planning-logic";
import { freezeAvailableThisWeek } from "../refinement/refinement2c-logic";
import {
  parseRetentionSettings,
  presenceState,
  returnMode,
  usualStudyAnchor,
  weeklyConsistency,
  type PresenceState,
  type RetentionSettings,
  type ReturnMode,
  type WeeklyConsistency,
} from "../retention/slice5-logic";
import { resolveProfileContext } from "./profile-guard";
import { getAppDatabase } from "./profile-service";

export interface NamedGroup extends AccuracyGroup {
  name: string;
}

/** Module accuracy group with its owning subject (Train-5 target). */
export interface ModuleGroup extends NamedGroup {
  subjectId: string;
  subjectName: string;
}

/**
 * Desempenho A+ period slice (7/30/90 days): every accuracy
 * number on the summary and its ranking page comes from here,
 * so the period selector never relabels all-time numbers.
 */
export interface PerformancePeriodData {
  days: 7 | 30 | 90;
  overall: AccuracyGroup;
  trend: number | null;
  bySubject: NamedGroup[];
  byModule: ModuleGroup[];
  byOrigin: NamedGroup[];
  byDifficulty: NamedGroup[];
  weakSubjects: (WeakPoint & { name: string })[];
  weakModules: (WeakPoint & { name: string; subjectName: string; subjectId: string })[];
  examTrend: ExamTrend;
  retention: RetentionStats;
}

export interface ModuleProgress {
  moduleId: string;
  moduleName: string;
  subjectId: string;
  subjectName: string;
  lessonsTotal: number;
  lessonsCompleted: number;
  answered: number;
  accuracy: number | null;
}

export interface GoalSummary {
  goal: Goal;
  progress: GoalProgress;
}

/** Slice 5 retention headline, derived from the same local records. */
export interface RetentionSummary {
  /** Presence-minimum today, separate from the daily goal. */
  presence: PresenceState;
  /**
   * Flexible consistency — the headline metric (theory item 3):
   * plan-kept days of the last 7 (study + planned rest) and total
   * study days lead; streak/freeze stay secondary.
   */
  weekly: WeeklyConsistency;
  settings: RetentionSettings;
  returnMode: ReturnMode;
  /** Median study anchor (clamped to waking, non-late hours). */
  usualAnchor: { hour: number; minute: number };
  /** Recent active day keys (last 35 days), for notification decay. */
  recentActiveKeys: string[];
  lessonsCompletedTotal: number;
  questionsAnsweredTotal: number;
}

export interface PerformanceData {
  profileId: string;
  timeZone: string;
  subjects: Subject[];
  topics: Topic[];
  /** Today */
  dailyDoneToday: boolean;
  dailyStreak: number;
  agendaToday: number;
  dueFlashcards: number;
  minutesToday: number;
  answeredToday: number;
  /** Headline */
  overall: AccuracyGroup;
  totalStudyMinutes: number;
  weekMinutes: number;
  goals: GoalSummary[];
  /** Analytics */
  bySubject: NamedGroup[];
  byModule: NamedGroup[];
  byOrigin: NamedGroup[];
  byDifficulty: NamedGroup[];
  evolution: Record<7 | 30 | 90, EvolutionBucket[]>;
  /** Desempenho A+: period-filtered accuracy slices. */
  periods: Record<7 | 30 | 90, PerformancePeriodData>;
  weakSubjects: (WeakPoint & { name: string })[];
  weakModules: (WeakPoint & { name: string; subjectName: string; subjectId: string })[];
  examTrend: ExamTrend;
  retention: RetentionStats;
  plannedVsStudiedWeek: { subjectName: string; plannedMinutes: number; studiedMinutes: number }[];
  moduleProgress: ModuleProgress[];
  recommendations: Recommendation[];
  /** R2.11: local today key + this week's freeze allowance. */
  todayKey: string;
  freezeAvailable: boolean;
  /** Gamification */
  xp: XpBreakdown;
  level: LevelState;
  streak: StreakState;
  achievementStates: (AchievementState & { unlockedAt: string | null })[];
  newlyUnlocked: AchievementId[];
  hasAnyData: boolean;
  /** Slice 5: presence + weekly consistency + return mode. */
  retentionSummary: RetentionSummary;
}

function rootModuleId(topicsById: Map<string, Topic>, topicId: string | null): string | null {
  let current = topicId ? topicsById.get(topicId) : undefined;
  const seen = new Set<string>();
  while (current?.parentTopicId && !seen.has(current.id)) {
    seen.add(current.id);
    current = topicsById.get(current.parentTopicId);
  }
  return current?.id ?? null;
}

/** Everything Home dashboard + Performance section render; null w/o profile. */
async function loadPerformanceDataUncached(): Promise<PerformanceData | null> {
  const ctx = await resolveProfileContext(getAppDatabase);
  if (!ctx) return null;
  const { driver, profileId } = ctx;
  const meta = new MetaRepository(driver);

  const now = new Date();
  const timeZone = deviceTimeZone();
  const todayKey = localDateKey(now, timeZone);

  const [
    subjects,
    topics,
    lessons,
    questions,
    attempts,
    exams,
    flashcards,
    reviews,
    sessions,
    tasks,
    goals,
    dailyRecords,
    preferences,
  ] = await Promise.all([
    new SubjectRepository(driver).listActive(profileId),
    new TopicRepository(driver).list(profileId),
    new LessonRepository(driver).listForProfile(profileId),
    // Include tombstones so attempts on deleted questions still count.
    new QuestionRepository(driver).list(profileId, true),
    new AttemptRepository(driver).list(profileId),
    new ExamRepository(driver).list(profileId),
    new FlashcardRepository(driver).listFiltered(profileId),
    new FlashcardReviewRepository(driver).list(profileId),
    new StudySessionRepository(driver).listForProfile(profileId, 5000),
    new TaskRepository(driver).listForProfile(profileId),
    new GoalRepository(driver).list(profileId),
    loadDailyRecords(),
    new PreferencesRepository(driver).listForProfile(profileId),
  ]);

  const topicsById = new Map(topics.map((topic) => [topic.id, topic]));
  const subjectName = new Map(subjects.map((subject) => [subject.id, subject.name]));
  const questionById = new Map(questions.map((question) => [question.id, question]));

  const attemptFacts = attempts
    .filter((attempt) => attempt.deletedAt === null)
    .map((attempt) => {
      const question = questionById.get(attempt.questionId);
      const originLabel = question ? expandedOriginLabel(question) : null;
      return {
        answeredAt: attempt.answeredAt,
        isCorrect: attempt.isCorrect,
        score: attempt.score,
        subjectId: question?.subjectId ?? null,
        moduleId: question ? rootModuleId(topicsById, question.topicId) : null,
        difficulty: question?.difficulty ?? null,
        origin: question
          ? (originLabel?.replace(/\s+\d{4}$/, "") ??
            questionOriginKey(question).replace("practice.modes.", ""))
          : null,
      };
    });

  const lessonFacts = lessons.map((lesson) => ({
    completedAt: lesson.completedAt,
    subjectId: lesson.subjectId,
    moduleId: rootModuleId(topicsById, lesson.topicId),
  }));

  const rootTopics = topics.filter((topic) => topic.parentTopicId === null);
  const moduleFacts = rootTopics.map((topic) => {
    const scoped = lessonFacts.filter((lesson) => lesson.moduleId === topic.id);
    return {
      moduleId: topic.id,
      subjectId: topic.subjectId,
      lessonsTotal: scoped.length,
      lessonsCompleted: scoped.filter((lesson) => lesson.completedAt !== null).length,
    };
  });

  const facts: PerformanceFacts = {
    attempts: attemptFacts,
    exams: exams
      .filter((exam) => exam.deletedAt === null)
      .map((exam) => ({
        finishedAt: exam.finishedAt,
        score: exam.score,
        correctCount: exam.correctCount,
        totalQuestions: exam.totalQuestions,
        name: exam.name,
      })),
    reviews: reviews
      .filter((review) => review.deletedAt === null)
      .map((review) => ({ reviewedAt: review.reviewedAt, grade: review.grade })),
    sessions: sessions
      .filter((session) => session.deletedAt === null)
      .map((session) => ({
        startedAt: session.startedAt,
        durationSeconds: session.durationSeconds,
        kind: session.kind,
        subjectId: session.subjectId,
      })),
    lessons: lessonFacts,
    dailyCompletedKeys: Object.values(dailyRecords)
      .filter((record) => record.completedAt !== null)
      .map((record) => record.dateKey),
    modules: moduleFacts,
  };

  const xp = computeXp(facts);
  const level = levelState(xp.total);
  const activeDays = activeDayKeys(facts, timeZone);
  const streak = studyStreak(activeDays, todayKey);
  const states = achievements(facts, streak, level);

  // Persist unlock timestamps once; celebrate only what is new.
  const achievementsKey = `${META_KEYS.achievementsPrefix}${profileId}`;
  let stored: Record<string, string> = {};
  try {
    const raw = await meta.get(achievementsKey);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") stored = parsed as Record<string, string>;
    }
  } catch {
    stored = {};
  }
  const { merged, newlyUnlocked } = syncAchievements(states, stored, nowIso(now));
  if (newlyUnlocked.length > 0) {
    await meta
      .set(achievementsKey, JSON.stringify(merged))
      .catch((error) => logBestEffortFailure("achievements_write_failed", error));
  }

  const named = (groups: AccuracyGroup[], nameOf: (key: string) => string): NamedGroup[] =>
    groups.map((group) => ({ ...group, name: nameOf(group.key) }));

  const bySubject = named(
    accuracyGroups(attemptFacts, (a) => a.subjectId),
    (key) => subjectName.get(key) ?? key,
  );
  const byModule = named(
    accuracyGroups(attemptFacts, (a) => a.moduleId),
    (key) => topicsById.get(key)?.name ?? key,
  );
  const byOrigin = named(
    accuracyGroups(attemptFacts, (a) => a.origin),
    (key) => key,
  );
  const byDifficulty = named(
    accuracyGroups(attemptFacts, (a) => a.difficulty),
    (key) => key,
  );

  const weakSubjectPoints = weakPoints(attemptFacts, "subject", now);
  const weakModulePoints = weakPoints(attemptFacts, "module", now);

  const periodData = (days: 7 | 30 | 90): PerformancePeriodData => {
    const period = performancePeriod(attemptFacts, now, days, {
      exams: facts.exams,
      reviews: facts.reviews,
    });
    return {
      days,
      overall: period.overall,
      trend: period.trend,
      bySubject: named(period.bySubject, (key) => subjectName.get(key) ?? key),
      byModule: period.byModule.map((group) => ({
        ...group,
        name: topicsById.get(group.key)?.name ?? group.key,
        subjectId: topicsById.get(group.key)?.subjectId ?? "",
        subjectName: subjectName.get(topicsById.get(group.key)?.subjectId ?? "") ?? "",
      })),
      byOrigin: named(period.byOrigin, (key) => key),
      byDifficulty: named(period.byDifficulty, (key) => key),
      weakSubjects: period.weakSubjects.map((point) => ({
        ...point,
        name: subjectName.get(point.key) ?? point.key,
      })),
      weakModules: period.weakModules.map((point) => ({
        ...point,
        name: topicsById.get(point.key)?.name ?? point.key,
        subjectName: subjectName.get(topicsById.get(point.key)?.subjectId ?? "") ?? "",
        subjectId: topicsById.get(point.key)?.subjectId ?? "",
      })),
      examTrend: period.examTrend,
      retention: period.retention,
    };
  };

  const moduleProgress: ModuleProgress[] = moduleFacts
    .map((module) => {
      const group = byModule.find((entry) => entry.key === module.moduleId);
      return {
        moduleId: module.moduleId,
        moduleName: topicsById.get(module.moduleId)?.name ?? module.moduleId,
        subjectId: module.subjectId,
        subjectName: subjectName.get(module.subjectId) ?? "",
        lessonsTotal: module.lessonsTotal,
        lessonsCompleted: module.lessonsCompleted,
        answered: group?.answered ?? 0,
        accuracy: group?.accuracy ?? null,
      };
    })
    .filter((module) => module.lessonsTotal > 0 || module.answered > 0)
    .sort(
      (a, b) =>
        b.lessonsCompleted / Math.max(1, b.lessonsTotal) -
        a.lessonsCompleted / Math.max(1, a.lessonsTotal),
    );

  const unfinishedModule = moduleProgress.find(
    (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
  );

  const dueFlashcards = flashcards.filter(
    (card) => card.deletedAt === null && card.dueAt <= now.toISOString(),
  ).length;
  const dailyDoneToday = Boolean(dailyRecords[todayKey]?.completedAt);

  const attemptGoalFacts = attemptFacts.map((attempt) => ({
    answeredAt: attempt.answeredAt,
    deletedAt: null,
    subjectId: attempt.subjectId,
  }));
  const goalSummaries = goals
    .filter((goal) => goal.deletedAt === null)
    .map((goal) => ({
      goal,
      progress: goalProgress(goal, sessions, attemptGoalFacts, now, timeZone),
    }))
    .filter((entry) => !entry.progress.ended && !entry.progress.notStarted);

  const week = weekWindow(todayKey, timeZone);
  const inWeek = (iso: string) => iso >= week.start.toISOString() && iso < week.end.toISOString();

  // Slice 5 retention headline: presence-minimum (separate from the
  // daily goal), weekly consistency, return-after-absence and the
  // student's usual study anchor — all derived, nothing new stored
  // except the portable retention settings preference.
  const retentionSettings = parseRetentionSettings(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.retentionSettings)?.value,
  );
  const isToday = (iso: string | null) =>
    iso !== null && localDateKey(new Date(iso), timeZone) === todayKey;
  const minutesTodayValue = Math.floor(
    facts.sessions
      .filter((session) => isToday(session.startedAt))
      .reduce((sum, session) => sum + session.durationSeconds, 0) / 60,
  );
  const presence = presenceState({
    questions: attemptFacts.filter((attempt) => isToday(attempt.answeredAt)).length,
    cards: facts.reviews.filter((review) => isToday(review.reviewedAt)).length,
    lessons: lessonFacts.filter((lesson) => isToday(lesson.completedAt)).length,
    minutes: minutesTodayValue,
  });
  const hourFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  });
  const recentCutoffMs = now.getTime() - 28 * 86_400_000;
  const studyHours = [
    ...attemptFacts.map((attempt) => attempt.answeredAt),
    ...facts.reviews.map((review) => review.reviewedAt),
    ...facts.sessions.map((session) => session.startedAt),
  ]
    .filter((iso) => Date.parse(iso) >= recentCutoffMs)
    .map((iso) => Number(hourFormatter.format(new Date(iso))));
  const retention: RetentionSummary = {
    presence,
    weekly: weeklyConsistency(activeDays, todayKey, {
      targetDays: retentionSettings.weeklyTargetDays,
      restWeekdays: retentionSettings.restWeekdays,
      restDateKeys: retentionSettings.restDateKeys,
    }),
    settings: retentionSettings,
    returnMode: returnMode(activeDays, todayKey, { studiedToday: presence.kept }),
    usualAnchor: usualStudyAnchor(studyHours),
    recentActiveKeys: [...activeDays]
      .filter((key) => key <= todayKey)
      .sort()
      .slice(-35),
    lessonsCompletedTotal: lessonFacts.filter((lesson) => lesson.completedAt !== null).length,
    questionsAnsweredTotal: attemptFacts.length,
  };

  return {
    profileId,
    timeZone,
    subjects,
    topics,
    dailyDoneToday,
    dailyStreak: currentStreak(dailyRecords, todayKey),
    agendaToday: agendaInWindow(tasks, dayWindow(todayKey, timeZone)).length,
    dueFlashcards,
    minutesToday: minutesTodayValue,
    answeredToday: attemptFacts.filter(
      (attempt) => localDateKey(new Date(attempt.answeredAt), timeZone) === todayKey,
    ).length,
    overall: overallAccuracy(attemptFacts),
    totalStudyMinutes: Math.floor(
      facts.sessions.reduce((sum, session) => sum + session.durationSeconds, 0) / 60,
    ),
    weekMinutes: Math.floor(
      facts.sessions
        .filter((session) => inWeek(session.startedAt))
        .reduce((sum, session) => sum + session.durationSeconds, 0) / 60,
    ),
    goals: goalSummaries,
    bySubject,
    byModule,
    byOrigin,
    byDifficulty,
    evolution: {
      7: evolutionBuckets(facts, 7, now, timeZone),
      30: evolutionBuckets(facts, 30, now, timeZone),
      90: evolutionBuckets(facts, 90, now, timeZone),
    },
    periods: { 7: periodData(7), 30: periodData(30), 90: periodData(90) },
    weakSubjects: weakSubjectPoints.map((point) => ({
      ...point,
      name: subjectName.get(point.key) ?? point.key,
    })),
    weakModules: weakModulePoints.map((point) => ({
      ...point,
      name: topicsById.get(point.key)?.name ?? point.key,
      subjectName: subjectName.get(topicsById.get(point.key)?.subjectId ?? "") ?? "",
      subjectId: topicsById.get(point.key)?.subjectId ?? "",
    })),
    examTrend: examTrend(facts.exams),
    retention: retentionStats(facts.reviews),
    plannedVsStudiedWeek: plannedVsStudied(tasks, sessions, week).map((row) => ({
      subjectName: row.subjectId ? (subjectName.get(row.subjectId) ?? row.subjectId) : "",
      plannedMinutes: row.plannedMinutes,
      studiedMinutes: row.studiedMinutes,
    })),
    moduleProgress,
    recommendations: recommendations({
      dailyDoneToday,
      dueFlashcards,
      subjects: subjects.length,
      questionsAnswered: attemptFacts.length,
      weakestSubject: weakSubjectPoints[0] ?? null,
      weakestModule: weakModulePoints[0] ?? null,
      unfinishedModuleId: unfinishedModule?.moduleId ?? null,
    }),
    todayKey,
    freezeAvailable: freezeAvailableThisWeek(activeDays, todayKey),
    xp,
    level,
    streak,
    achievementStates: states.map((state) => ({
      ...state,
      unlockedAt: merged[state.id] ?? null,
    })),
    newlyUnlocked,
    hasAnyData:
      attemptFacts.length > 0 ||
      facts.sessions.length > 0 ||
      facts.reviews.length > 0 ||
      lessonFacts.some((lesson) => lesson.completedAt !== null),
    retentionSummary: retention,
  };
}

export { NoActiveProfileError };

/** Perf: concurrent composed loaders share one load (see inflight). */
export function loadPerformanceData(): Promise<PerformanceData | null> {
  return dedupeInflight("performance-data", loadPerformanceDataUncached);
}
