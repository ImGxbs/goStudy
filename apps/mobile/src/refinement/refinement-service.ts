/**
 * Refinement 1 application service (R1.1-R1.7): loads the active
 * profile once, derives wrong-return/notebook/mastery/estimate/plan
 * from existing records, and persists only:
 * - portable JSON preferences (goal, mastery overrides, placement
 *   results, reverse-schedule metadata) — additive .studyprofile
 *   keys, older files simply lack them;
 * - device-local schema_meta (guided session + resume pointer);
 * - normal agenda Task / weekly Goal entities for the reverse
 *   schedule (editable in Progresso like any other task/goal).
 * No schema or format-version change. Placement fill uses the
 * expanded official bank then ENEM API only — never AI (R1.5).
 */
import * as Crypto from "expo-crypto";

import {
  localDateKey,
  questionProvenanceTier,
  normalizeSearchText,
  nowIso,
  PREFERENCE_KEYS,
  uuidv7,
  zonedTimeToUtc,
  type Attempt,
  type Exam,
  type Flashcard,
  type Goal,
  type Lesson,
  type Question,
  type Subject,
  type Task,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  ExamRepository,
  FlashcardRepository,
  FlashcardReviewRepository,
  GoalRepository,
  LessonRepository,
  PreferencesRepository,
  QuestionRepository,
  StudySessionRepository,
  SubjectRepository,
  TaskRepository,
  TopicRepository,
} from "@study-platform/db";

import {
  catalogSubjectForProfileSubject,
  continueWatching,
  orderedModules,
  orderedTrackSubjects,
} from "../catalog/auto-track-logic";
import { loadAutoTrackState } from "../catalog/auto-track-service";
import { trackById } from "../catalog/catalog-logic";
import { dedupQuestions } from "../catalog/module-prep-logic";
import { planExpandedQueries, type FillNeed } from "../practice/fill-logic";
import { dedupPool, isDrawablePoolQuestion } from "../practice/practice-logic";
import { isMergedQuestion } from "@study-platform/discovery";
import { existingExternalIds } from "../services/discovery-logic";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { saveQuestionCandidates, searchQuestionsOnline } from "../services/discovery-service";
import { loadFlaggedDedupKeys } from "../services/learning-service";
import { isNetworkFillBlocked } from "../services/data-saver-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "../services/network-deadline";
import { deviceTimeZone } from "../services/planning-logic";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import {
  conceptConsolidations,
  consolidatedQuestionIds,
  enrichAttempts,
  prerequisiteRemediation,
  pretestState,
  questionPriorRating,
  topicIncidence,
  type ConceptConsolidation,
  type RemediationSuggestion,
  type TopicIncidence,
} from "../learning-science/slice4-logic";
import {
  areaCalibrations,
  returnIntervalMultiplierForFact,
} from "../learning-loops/calibration-logic";
import { rescopeAssignments } from "../product/slice7-logic";
import { loadSlice7Settings } from "../product/slice7-service";
import { weeklyReviewRule } from "./refinement2d-logic";
import { loadBudget, returnMode } from "../retention/slice5-logic";
import {
  nearMilestoneForModule,
  pickNearMilestone,
  type NearMilestone,
  type NearMilestoneInput,
} from "../retention/honest-milestones-logic";
import { latestFinishedEnemMock, parseEnemMocks, type EnemMockRecord } from "./refinement2b-logic";
import {
  loadGuidedSessionRaw,
  loadResumeStateRaw,
  saveGuidedSession,
  saveResumeState,
} from "./resume-store";
import {
  composeGuidedBlocks,
  drawPlacement,
  dueWrongReturns,
  errorNotebookGroups,
  estimateScore,
  healGuidedSession,
  healResumeState,
  moduleMastery,
  overridesForStart,
  parseStudyGoal,
  placementResult,
  reverseBehindCount,
  reverseSchedule,
  rootTopicId,
  wrongReturnStates,
  PLACEMENT_MIN,
  type ErrorNotebookGroup,
  type GuidedSession,
  type MasteryOverride,
  type ModuleMastery,
  type PlacementResult,
  type ResumeState,
  type ReverseModuleRef,
  type ReversePlan,
  type ScoreEstimate,
  type StudyGoal,
  type WrongReturnState,
} from "./refinement-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

export interface ModuleInfo {
  subject: Subject;
  topic: Topic;
  mastery: ModuleMastery;
  lessonsTotal: number;
  lessonsCompleted: number;
  /* Theory slice 4: exact mastery evidence behind the near line. */
  lessonsOpened: number;
  gradedAttempts: number;
  correctAttempts: number;
  distinctQuestionsAttempted: number;
  consolidatedFraction: number | null;
  override: MasteryOverride | null;
}

export interface ReverseScheduleMeta {
  examDateKey: string;
  generatedTaskIds: string[];
  generatedGoalId: string | null;
  generatedAt: string;
}

export interface RefinementData {
  profileId: string;
  timeZone: string;
  todayKey: string;
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  questions: Question[];
  flashcards: Flashcard[];
  exams: Exam[];
  tasks: Task[];
  goals: Goal[];
  modulesBySubject: Record<string, ModuleInfo[]>;
  overrides: Record<string, MasteryOverride>;
  placements: Record<string, PlacementResult>;
  goal: StudyGoal | null;
  /** Chosen goal track id (auto-track), Slice 8 vestibulinho aware. */
  goalTrackId: string | null;
  estimate: ScoreEstimate | null;
  /** R2.1: latest finished ENEM mock (TRI estimate feeds the goal). */
  latestEnemMock: EnemMockRecord | null;
  reversePlan: ReversePlan | null;
  reverseMeta: ReverseScheduleMeta | null;
  reverseBehind: number;
  notebookGroups: ErrorNotebookGroup[];
  notebookCount: number;
  dueWrong: WrongReturnState[];
  wrongStates: Map<string, WrongReturnState>;
  /* Slice 4 learning-science signals (derived on-device). */
  consolidations: Map<string, ConceptConsolidation>;
  incidenceByTopic: Map<string, TopicIncidence>;
  remediation: RemediationSuggestion[];
  pretestVariantDueIds: string[];
  /** Latest scored attempt per question (notebook tutor context). */
  latestAttemptByQuestion: Map<string, Attempt>;
  guided: GuidedSession | null;
  resume: ResumeState | null;
  /* Theory slice 4: closest honest near milestone + per-module. */
  nearMilestone: NearMilestone | null;
  nearMilestoneByTopic: Map<string, NearMilestone>;
  /** Slice 5: local active day keys (attempts/reviews/sessions/lessons). */
  activeDayKeys: string[];
}

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

function parseOverrides(value: unknown): Record<string, MasteryOverride> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, MasteryOverride> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry === "mastered" || entry === "learning" || entry === "not_started") {
      out[key] = entry;
    }
  }
  return out;
}

function parsePlacements(value: unknown): Record<string, PlacementResult> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, PlacementResult> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const raw = entry as Partial<PlacementResult> | null;
    if (
      raw &&
      typeof raw.subjectId === "string" &&
      typeof raw.total === "number" &&
      Array.isArray(raw.modules) &&
      Array.isArray(raw.masteredTopicIds)
    ) {
      out[key] = raw as PlacementResult;
    }
  }
  return out;
}

function parseReverseMeta(value: unknown): ReverseScheduleMeta | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.examDateKey !== "string" || !Array.isArray(raw.generatedTaskIds)) return null;
  return {
    examDateKey: raw.examDateKey,
    generatedTaskIds: raw.generatedTaskIds.filter((id): id is string => typeof id === "string"),
    generatedGoalId: typeof raw.generatedGoalId === "string" ? raw.generatedGoalId : null,
    generatedAt: typeof raw.generatedAt === "string" ? raw.generatedAt : "",
  };
}

async function setPreference(
  key: string,
  value: unknown,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await context(token);
  if (!ctx) return;
  await new PreferencesRepository(ctx.driver).set({
    profileId: ctx.profileId,
    key,
    value,
    updatedAt: nowIso(),
    originDeviceId: ctx.deviceId,
  });
}

/** Lightweight mastery overrides (near-milestone surfaces that do
 *  not load the full refinement data). Empty on any failure. */
export async function loadMasteryOverrides(
  token?: ProfileToken,
): Promise<Record<string, MasteryOverride>> {
  try {
    const ctx = await context(token);
    if (!ctx) return {};
    const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
    return parseOverrides(
      preferences.find((entry) => entry.key === PREFERENCE_KEYS.moduleMasteryOverrides)?.value,
    );
  } catch (error) {
    logBestEffortFailure("mastery_overrides_read_failed", error);
    return {};
  }
}

export interface ExamGoalSummary {
  examName: string;
  targetName: string;
  cutoffScore: number;
  estimate: number | null;
  gap: number | null;
  daysRemaining: number;
}

/**
 * Light exam-goal summary for the Metas A+ strip: same estimate
 * computation as the full refinement load (difficulty-adjusted,
 * same numbers as "Meta e nota de corte"), but reading only
 * preferences, exams, attempts and questions. Null when no exam
 * goal is defined or anything fails — the strip then stays a
 * quiet optional line, never a broken hero.
 */
export async function loadExamGoalSummary(token?: ProfileToken): Promise<ExamGoalSummary | null> {
  try {
    const ctx = await context(token);
    if (!ctx) return null;
    const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
    const goal = parseStudyGoal(
      preferences.find((entry) => entry.key === PREFERENCE_KEYS.studyGoal)?.value,
    );
    if (!goal) return null;
    const [exams, attempts, questions] = await Promise.all([
      new ExamRepository(ctx.driver).history(ctx.profileId, 50),
      new AttemptRepository(ctx.driver).list(ctx.profileId),
      new QuestionRepository(ctx.driver).listFiltered(ctx.profileId),
    ]);
    const questionById = new Map(questions.map((question) => [question.id, question]));
    const examRatings = new Map<string, { sum: number; count: number }>();
    for (const attempt of attempts) {
      if (!attempt.examId || attempt.deletedAt) continue;
      const question = questionById.get(attempt.questionId);
      if (!question) continue;
      const entry = examRatings.get(attempt.examId) ?? { sum: 0, count: 0 };
      entry.sum += questionPriorRating(question);
      entry.count += 1;
      examRatings.set(attempt.examId, entry);
    }
    const estimate = estimateScore({
      goal,
      exams: exams.map((exam) => {
        const rating = examRatings.get(exam.id);
        return {
          ...exam,
          meanQuestionRating: rating && rating.count > 0 ? rating.sum / rating.count : null,
        };
      }),
      attempts: enrichAttempts(attempts, questions),
      nowIso: nowIso(),
      todayKey: localDateKey(new Date(), deviceTimeZone()),
    });
    return {
      examName: goal.examName || goal.targetName,
      targetName: goal.targetName,
      cutoffScore: goal.cutoffScore,
      estimate: estimate.estimate,
      gap: estimate.gap,
      daysRemaining: estimate.daysRemaining,
    };
  } catch (error) {
    logBestEffortFailure("exam_goal_summary_read_failed", error);
    return null;
  }
}

export interface ErrorNotebookSummary {
  total: number;
  due: number;
}

/**
 * Light error-notebook summary for the Ferramentas A hero/tile:
 * same wrong-return derivation as the full refinement load (same
 * numbers as Caderno de erros), but reading only attempts,
 * questions and topics. Null on any failure — the hub then shows
 * the honest generic line, never an invented count.
 */
export async function loadErrorNotebookSummary(
  token?: ProfileToken,
): Promise<ErrorNotebookSummary | null> {
  try {
    const ctx = await context(token);
    if (!ctx) return null;
    const [attempts, questions, topics] = await Promise.all([
      new AttemptRepository(ctx.driver).list(ctx.profileId),
      new QuestionRepository(ctx.driver).listFiltered(ctx.profileId),
      new TopicRepository(ctx.driver).list(ctx.profileId),
    ]);
    const facts = enrichAttempts(attempts, questions);
    const calibrationAreas = areaCalibrations(facts);
    const wrongStates = wrongReturnStates(facts, {
      consolidatedQuestionIds: consolidatedQuestionIds(facts, questions),
      returnIntervalMultiplierForAttempt: (attempt) =>
        returnIntervalMultiplierForFact(
          {
            confidence: attempt.confidence ?? null,
            isCorrect: attempt.isCorrect,
            topicId: attempt.topicId ?? null,
            subjectId: attempt.subjectId ?? null,
          },
          calibrationAreas,
        ),
    });
    const groups = errorNotebookGroups({
      questions,
      topics,
      states: wrongStates,
      nowIso: nowIso(),
    });
    return {
      total: groups.reduce((sum, group) => sum + group.entries.length, 0),
      due: groups.reduce((sum, group) => sum + group.dueCount, 0),
    };
  } catch (error) {
    logBestEffortFailure("error_notebook_summary_read_failed", error);
    return null;
  }
}

export async function loadRefinementData(token?: ProfileToken): Promise<RefinementData | null> {
  const ctx = await context(token);
  if (!ctx) return null;
  const { driver, profileId } = ctx;
  const timeZone = deviceTimeZone();
  const todayKey = localDateKey(new Date(), timeZone);
  const now = nowIso();
  const [
    subjects,
    topics,
    lessons,
    questions,
    attempts,
    flashcards,
    exams,
    tasks,
    goals,
    preferences,
    autoState,
    guidedRaw,
    resumeRaw,
    reviews,
    studySessions,
  ] = await Promise.all([
    new SubjectRepository(driver).listActive(profileId),
    new TopicRepository(driver).list(profileId),
    new LessonRepository(driver).list(profileId),
    new QuestionRepository(driver).listFiltered(profileId),
    new AttemptRepository(driver).list(profileId),
    new FlashcardRepository(driver).listFiltered(profileId),
    new ExamRepository(driver).history(profileId, 50),
    new TaskRepository(driver).listForProfile(profileId),
    new GoalRepository(driver).list(profileId),
    new PreferencesRepository(driver).listForProfile(profileId),
    loadAutoTrackState().catch((error) => {
      logBestEffortFailure("refinement_auto_track_read_failed", error);
      return null;
    }),
    loadGuidedSessionRaw(ctx.token),
    loadResumeStateRaw(ctx.token),
    new FlashcardReviewRepository(driver).list(profileId),
    new StudySessionRepository(driver).listForProfile(profileId, 5000),
  ]);
  const pref = (key: string) => preferences.find((entry) => entry.key === key)?.value;
  const overrides = parseOverrides(pref(PREFERENCE_KEYS.moduleMasteryOverrides));
  const placements = parsePlacements(pref(PREFERENCE_KEYS.placementResults));
  const goal = parseStudyGoal(pref(PREFERENCE_KEYS.studyGoal));
  const reverseMeta = parseReverseMeta(pref(PREFERENCE_KEYS.reverseSchedule));
  const track = autoState ? trackById(autoState.trackId) : null;

  const topicsById = new Map(topics.map((topic) => [topic.id, topic]));
  const questionById = new Map(questions.map((question) => [question.id, question]));
  // Slice 4 derived signals (successive relearning, incidence,
  // remediation, pretest variants) from enriched attempt facts.
  const facts = enrichAttempts(attempts, questions);
  const consolidations = conceptConsolidations(facts);
  const incidenceByTopic = topicIncidence({ questions, facts, topics });
  const remediation = prerequisiteRemediation({ facts, topics, lessons, questions });
  const pretest = pretestState({ facts, questions, topics, nowIso: now });
  const moduleAttempts = new Map<
    string,
    { graded: number; correct: number; distinct: Set<string> }
  >();
  for (const attempt of attempts) {
    // Pretest is unscored: never mastery evidence.
    if (attempt.deletedAt || attempt.isCorrect === null || attempt.context === "pretest") {
      continue;
    }
    const question = questionById.get(attempt.questionId);
    if (!question?.topicId) continue;
    const moduleId = rootTopicId(question.topicId, topicsById);
    if (!moduleId) continue;
    const entry = moduleAttempts.get(moduleId) ?? {
      graded: 0,
      correct: 0,
      distinct: new Set<string>(),
    };
    entry.graded += 1;
    if (attempt.isCorrect) entry.correct += 1;
    entry.distinct.add(attempt.questionId);
    moduleAttempts.set(moduleId, entry);
  }

  const modulesBySubject: Record<string, ModuleInfo[]> = {};
  for (const subject of orderedTrackSubjects(track, subjects)) {
    modulesBySubject[subject.id] = orderedModules(subject, topics, track).map((topic) => {
      const moduleLessons = lessons.filter((lesson) => lesson.topicId === topic.id);
      const stats = moduleAttempts.get(topic.id);
      const conceptIds = [
        topic.id,
        ...topics.filter((entry) => entry.parentTopicId === topic.id).map((entry) => entry.id),
      ];
      const attemptedConcepts = conceptIds.filter((id) => consolidations.has(id));
      const consolidatedFraction =
        attemptedConcepts.length > 0
          ? attemptedConcepts.filter((id) => consolidations.get(id)?.consolidated).length /
            attemptedConcepts.length
          : null;
      return {
        subject,
        topic,
        lessonsTotal: moduleLessons.length,
        lessonsCompleted: moduleLessons.filter((lesson) => lesson.completedAt).length,
        lessonsOpened: moduleLessons.filter((lesson) => lesson.lastOpenedAt).length,
        gradedAttempts: stats?.graded ?? 0,
        correctAttempts: stats?.correct ?? 0,
        distinctQuestionsAttempted: stats?.distinct.size ?? 0,
        consolidatedFraction,
        override: overrides[topic.id] ?? null,
        mastery: moduleMastery({
          topicId: topic.id,
          lessonsTotal: moduleLessons.length,
          lessonsCompleted: moduleLessons.filter((lesson) => lesson.completedAt).length,
          lessonsOpened: moduleLessons.filter((lesson) => lesson.lastOpenedAt).length,
          gradedAttempts: stats?.graded ?? 0,
          correctAttempts: stats?.correct ?? 0,
          distinctQuestionsAttempted: stats?.distinct.size ?? 0,
          override: overrides[topic.id] ?? null,
          consolidatedFraction,
        }),
      };
    });
  }

  const calibrationAreas = areaCalibrations(facts);
  const wrongStates = wrongReturnStates(facts, {
    consolidatedQuestionIds: consolidatedQuestionIds(facts, questions),
    // Calibration scales dueAt: confident-wrong sooner, strong later.
    returnIntervalMultiplierForAttempt: (attempt) =>
      returnIntervalMultiplierForFact(
        {
          confidence: attempt.confidence ?? null,
          isCorrect: attempt.isCorrect,
          topicId: attempt.topicId ?? null,
          subjectId: attempt.subjectId ?? null,
        },
        calibrationAreas,
      ),
  });
  const notebookGroups = errorNotebookGroups({
    questions,
    topics,
    states: wrongStates,
    nowIso: now,
  });
  const examRatings = new Map<string, { sum: number; count: number }>();
  for (const attempt of attempts) {
    if (!attempt.examId || attempt.deletedAt) continue;
    const question = questionById.get(attempt.questionId);
    if (!question) continue;
    const entry = examRatings.get(attempt.examId) ?? { sum: 0, count: 0 };
    entry.sum += questionPriorRating(question);
    entry.count += 1;
    examRatings.set(attempt.examId, entry);
  }
  const estimate = goal
    ? estimateScore({
        goal,
        exams: exams.map((exam) => {
          const rating = examRatings.get(exam.id);
          return {
            ...exam,
            meanQuestionRating: rating && rating.count > 0 ? rating.sum / rating.count : null,
          };
        }),
        attempts: facts,
        nowIso: now,
        todayKey,
      })
    : null;
  const latestEnemMock = latestFinishedEnemMock(parseEnemMocks(pref(PREFERENCE_KEYS.enemMocks)));
  const reverseModules: ReverseModuleRef[] = orderedTrackSubjects(track, subjects).flatMap(
    (subject) =>
      (modulesBySubject[subject.id] ?? []).map((module) => ({
        subjectId: subject.id,
        subjectName: subject.name,
        topicId: module.topic.id,
        moduleName: module.topic.name,
        mastered: module.mastery.state === "mastered",
        priority: incidenceByTopic.get(module.topic.id)?.priority ?? 0,
      })),
  );
  const reversePlan = goal
    ? reverseSchedule({ modules: reverseModules, todayKey, examDateKey: goal.examDateKey })
    : null;
  const reverseBehind = reverseMeta
    ? reverseBehindCount(tasks, new Set(reverseMeta.generatedTaskIds), todayKey, (iso) =>
        localDateKey(new Date(iso), timeZone),
      )
    : 0;

  const guided = healGuidedSession(
    guidedRaw,
    {
      flashcardIds: new Set(flashcards.map((card) => card.id)),
      lessonIds: new Set(lessons.map((lesson) => lesson.id)),
      questionIds: new Set(questions.map((question) => question.id)),
    },
    todayKey,
  );
  if (guidedRaw && JSON.stringify(guided) !== JSON.stringify(guidedRaw)) {
    await saveGuidedSession(guided, ctx.token).catch((error) =>
      logBestEffortFailure("guided_session_persist_failed", error),
    );
  }
  const resume = healResumeState(resumeRaw, {
    lessonIds: new Set(lessons.map((lesson) => lesson.id)),
    subjectIds: new Set(subjects.map((subject) => subject.id)),
    questionIds: new Set(questions.map((question) => question.id)),
    flashcardIds: new Set(flashcards.map((card) => card.id)),
    guidedSessionId: guided && !guided.completedAt ? guided.id : null,
  });
  if (resumeRaw && JSON.stringify(resume) !== JSON.stringify(resumeRaw)) {
    await saveResumeState(resume, ctx.token).catch((error) =>
      logBestEffortFailure("resume_state_persist_failed", error),
    );
  }

  const activeDayKeySet = new Set<string>();
  const addActive = (iso: string | null) => {
    if (iso) activeDayKeySet.add(localDateKey(new Date(iso), timeZone));
  };
  for (const attempt of attempts) if (!attempt.deletedAt) addActive(attempt.answeredAt);
  for (const review of reviews) if (!review.deletedAt) addActive(review.reviewedAt);
  for (const session of studySessions) if (!session.deletedAt) addActive(session.startedAt);
  for (const lesson of lessons) addActive(lesson.completedAt);
  for (const exam of exams) addActive(exam.finishedAt);

  // Theory slice 4: honest near milestones from the exact mastery
  // evidence above (hidden when far/complete, never inflated).
  const nearInputs: NearMilestoneInput[] = Object.values(modulesBySubject)
    .flat()
    .map((module) => ({
      topicId: module.topic.id,
      subjectId: module.subject.id,
      moduleName: module.topic.name,
      subjectName: module.subject.name,
      lessonsTotal: module.lessonsTotal,
      lessonsCompleted: module.lessonsCompleted,
      lessonsOpened: module.lessonsOpened,
      gradedAttempts: module.gradedAttempts,
      correctAttempts: module.correctAttempts,
      distinctQuestionsAttempted: module.distinctQuestionsAttempted,
      override: module.override,
      consolidatedFraction: module.consolidatedFraction,
    }));
  const nearMilestoneByTopic = new Map<string, NearMilestone>();
  for (const input of nearInputs) {
    const milestone = nearMilestoneForModule(input);
    if (milestone) nearMilestoneByTopic.set(input.topicId, milestone);
  }

  return {
    profileId,
    timeZone,
    todayKey,
    subjects,
    topics,
    lessons,
    questions,
    flashcards,
    exams,
    tasks,
    goals,
    modulesBySubject,
    overrides,
    placements,
    goal,
    goalTrackId: autoState?.trackId ?? null,
    estimate,
    latestEnemMock,
    reversePlan,
    reverseMeta,
    reverseBehind,
    notebookGroups,
    notebookCount: notebookGroups.reduce((sum, group) => sum + group.entries.length, 0),
    dueWrong: dueWrongReturns(wrongStates, now),
    wrongStates,
    consolidations,
    incidenceByTopic,
    remediation,
    pretestVariantDueIds: pretest.variantDueQuestionIds,
    latestAttemptByQuestion: (() => {
      const map = new Map<string, Attempt>();
      for (const attempt of attempts) {
        if (attempt.deletedAt || attempt.context === "pretest") continue;
        const existing = map.get(attempt.questionId);
        if (!existing || attempt.answeredAt > existing.answeredAt) {
          map.set(attempt.questionId, attempt);
        }
      }
      return map;
    })(),
    guided,
    resume,
    nearMilestone: pickNearMilestone(nearInputs),
    nearMilestoneByTopic,
    activeDayKeys: [...activeDayKeySet].sort(),
  };
}

/* R1.6 goal -------------------------------------------------------------- */

export async function saveStudyGoal(goal: StudyGoal | null): Promise<void> {
  const token = captureProfileToken();
  await setPreference(PREFERENCE_KEYS.studyGoal, goal, token);
  if (goal !== null) return;
  // Removing the goal also removes its generated reverse schedule:
  // pending generated tasks/weekly goal must not linger in the
  // agenda pointing at an exam the user no longer targets. Done
  // generated tasks stay as history (same rule as regenerating).
  const ctx = await context(token);
  if (!ctx) return;
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  const meta = parseReverseMeta(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.reverseSchedule)?.value,
  );
  if (!meta) return;
  const now = nowIso();
  const taskRepo = new TaskRepository(ctx.driver);
  const tasks = await taskRepo.listForProfile(ctx.profileId);
  for (const taskId of meta.generatedTaskIds) {
    const existing = tasks.find((task) => task.id === taskId);
    if (existing && existing.status !== "done") {
      await taskRepo.softDelete(taskId, now);
    }
  }
  if (meta.generatedGoalId) {
    await new GoalRepository(ctx.driver).softDelete(meta.generatedGoalId, now);
  }
  await setPreference(PREFERENCE_KEYS.reverseSchedule, null, token);
}

/* R1.5 mastery override + placement -------------------------------------- */

export async function setMasteryOverride(
  topicId: string,
  override: MasteryOverride | null,
): Promise<void> {
  const token = captureProfileToken();
  const data = await loadRefinementData(token);
  if (!data) return;
  const next = { ...data.overrides };
  if (override) next[topicId] = override;
  else delete next[topicId];
  await setPreference(PREFERENCE_KEYS.moduleMasteryOverrides, next, token);
}

export interface PreparedPlacement {
  subject: Subject;
  modules: ModuleInfo[];
  questions: Question[];
  /** True when bank sources could not reach the 10-question floor. */
  partial: boolean;
  filledCount: number;
}

function placementPool(data: RefinementData, subjectId: string) {
  const topicsById = new Map(data.topics.map((topic) => [topic.id, topic]));
  // "Bank questions only, never AI/OpenTDB" enforced on the local
  // pool too (audit 2026-12-24): official/own tier, drawable,
  // not merged, deduped by id/stem.
  return dedupPool(
    data.questions.filter(
      (question) =>
        question.subjectId === subjectId &&
        ["official", "own"].includes(questionProvenanceTier(question)) &&
        isDrawablePoolQuestion(question) &&
        !isMergedQuestion(
          question.prompt,
          question.type === "multiple_choice" ? question.payload.options : undefined,
        ),
    ),
  ).pool.map((question) => ({
    ...question,
    moduleTopicId: rootTopicId(question.topicId, topicsById),
  }));
}

/** Best module guess for a fetched candidate, by name tokens. */
function moduleForPrompt(
  prompt: string,
  modules: readonly ModuleInfo[],
  topics: readonly Topic[],
): string | null {
  const normalized = normalizeSearchText(prompt);
  let best: { topicId: string; score: number } | null = null;
  for (const module of modules) {
    const names = [
      module.topic.name,
      ...topics
        .filter((topic) => topic.parentTopicId === module.topic.id)
        .map((topic) => topic.name),
    ];
    let score = 0;
    for (const name of names) {
      for (const token of normalizeSearchText(name).split(/\s+/)) {
        if (token.length >= 5 && normalized.includes(token)) score += 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) best = { topicId: module.topic.id, score };
  }
  return best?.topicId ?? null;
}

/**
 * Prepare a placement test: local bank first, then expanded official
 * bank, then ENEM API — bank questions only, never AI/OpenTDB.
 * Below the 10-question floor the result is honestly partial and
 * the UI does not start a fake test.
 */
export async function preparePlacement(
  subjectId: string,
  options?: { signal?: AbortSignal },
): Promise<PreparedPlacement | null> {
  const token = captureProfileToken();
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.placementPrepare,
    token,
    parentSignal: options?.signal,
  });
  try {
    return await preparePlacementWithinBudget(subjectId, operation);
  } finally {
    operation.dispose();
  }
}

async function preparePlacementWithinBudget(
  subjectId: string,
  operation: ReturnType<typeof startNetworkOperation>,
): Promise<PreparedPlacement | null> {
  const token = operation.token;
  let data = await loadRefinementData(token);
  if (!data) return null;
  const subject = data.subjects.find((entry) => entry.id === subjectId);
  if (!subject) return null;
  const modules = data.modulesBySubject[subjectId] ?? [];
  const moduleIds = modules.map((module) => module.topic.id);
  const seed = `placement:${data.profileId}:${subjectId}:${data.todayKey}`;
  const draw = (current: RefinementData) =>
    drawPlacement(placementPool(current, subjectId), {
      subjectId,
      moduleTopicIds: moduleIds,
      seed,
    });
  let drawn = draw(data);
  let filledCount = 0;

  // Slice 3 data saver: Wi-Fi-only fills keep the local draw.
  if (drawn.length < PLACEMENT_MIN && !(await isNetworkFillBlocked())) {
    const catalogSubject = catalogSubjectForProfileSubject(
      subject.name,
      data.goalTrackId ? trackById(data.goalTrackId) : null,
      modules.map((module) => module.topic.name),
    );
    const need: FillNeed = {
      subjectId,
      subjectName: subject.name,
      topicId: null,
      topicName: null,
      difficulty: "any",
      count: PLACEMENT_MIN - drawn.length + 6,
      enemDiscipline: catalogSubject?.enemDiscipline ?? null,
      catalogSubjectId: catalogSubject?.id ?? null,
      keyword: null,
    };
    const flagged = await loadFlaggedDedupKeys();
    const existingPrompts = new Set([
      ...data.questions.map((q) => normalizeSearchText(q.prompt)),
      ...flagged.prompts,
    ]);
    const bankedExternalIds = new Set([
      ...existingExternalIds(data.questions),
      ...flagged.externalIds,
    ]);
    const saveCandidates = async (
      candidates: Awaited<ReturnType<typeof searchQuestionsOnline>>["candidates"],
    ) => {
      const fresh = dedupQuestions(candidates, existingPrompts, 30, bankedExternalIds);
      for (const candidate of fresh) {
        // M1: a profile switch during the fill aborts the save.
        assertProfileTokenCurrent(token);
        const topicId = moduleForPrompt(candidate.prompt, modules, data!.topics);
        filledCount += await saveQuestionCandidates([candidate], {
          subjectId,
          subjectName: subject.name,
          topicId,
          topicName: modules.find((module) => module.topic.id === topicId)?.topic.name ?? null,
        });
        existingPrompts.add(normalizeSearchText(candidate.prompt));
        bankedExternalIds.add(candidate.externalId);
      }
    };
    // 1) Expanded official bank (keyless). Fixação plans one
    // query per mapped materia (Ciências EF adjacency); stop
    // once the missing count is banked — only extract missing.
    for (const plan of planExpandedQueries("fixation", [need], {
      seed,
      trackId: data.goalTrackId,
    })) {
      if (operation.expired() || filledCount >= need.count) break;
      try {
        const result = await searchQuestionsOnline(
          "expanded-bank",
          {
            count: plan.count,
            bancas: plan.bancas,
            materia: plan.materia,
            keyword: plan.keyword,
            difficulty: plan.difficulty,
            formato: plan.formato,
            seed: plan.seed,
            excludeExternalIds: [...bankedExternalIds],
          },
          operation.signal,
          { totalTimeoutMs: Math.min(operation.remainingMs(), 100_000) },
        );
        await saveCandidates(result.candidates);
      } catch (error) {
        if (operation.deadline.reason() === "parent") throw error;
        logBestEffortFailure("placement_fill_expanded_failed", error);
        /* best-effort: ENEM / partial below */
      }
    }
    data = (await loadRefinementData(token)) ?? data;
    drawn = draw(data);
    // 2) ENEM API (official, keyless) when the subject maps.
    // Slice 8: never for a vestibulinho goal (wrong school level);
    // EF subjects no longer map to an ENEM discipline either.
    if (
      drawn.length < PLACEMENT_MIN &&
      need.enemDiscipline &&
      !(data.goalTrackId ?? "").startsWith("vestibulinho-") &&
      !operation.expired()
    ) {
      try {
        const result = await searchQuestionsOnline(
          "enem",
          {
            count: 20,
            year: 2023,
            discipline: need.enemDiscipline,
            keyword: null,
          },
          operation.signal,
          { totalTimeoutMs: Math.min(operation.remainingMs(), 30_000) },
        );
        await saveCandidates(result.candidates);
      } catch (error) {
        if (operation.deadline.reason() === "parent") throw error;
        logBestEffortFailure("placement_fill_enem_failed", error);
        /* partial below */
      }
      data = (await loadRefinementData(token)) ?? data;
      drawn = draw(data);
    }
  }
  return {
    subject,
    modules: data.modulesBySubject[subjectId] ?? modules,
    questions: drawn,
    partial: drawn.length < PLACEMENT_MIN,
    filledCount,
  };
}

/** Save a finished placement and mark its proven prefix mastered. */
export async function applyPlacement(result: PlacementResult, startIndex: number): Promise<void> {
  const token = captureProfileToken();
  const data = await loadRefinementData(token);
  if (!data) return;
  const modules = data.modulesBySubject[result.subjectId] ?? [];
  const moduleIds = modules.map((module) => module.topic.id);
  const nextOverrides = { ...data.overrides };
  // Clear previous placement marks for this subject, then apply the
  // (possibly user-adjusted) start.
  for (const topicId of moduleIds) {
    if (nextOverrides[topicId] === "mastered") delete nextOverrides[topicId];
  }
  Object.assign(nextOverrides, overridesForStart(moduleIds, startIndex));
  await setPreference(PREFERENCE_KEYS.moduleMasteryOverrides, nextOverrides, token);
  await setPreference(
    PREFERENCE_KEYS.placementResults,
    {
      ...data.placements,
      [result.subjectId]: { ...result, suggestedStartIndex: startIndex },
    },
    token,
  );
}

export async function clearPlacement(subjectId: string): Promise<void> {
  const token = captureProfileToken();
  const data = await loadRefinementData(token);
  if (!data) return;
  const modules = data.modulesBySubject[subjectId] ?? [];
  const nextOverrides = { ...data.overrides };
  for (const module of modules) delete nextOverrides[module.topic.id];
  const nextPlacements = { ...data.placements };
  delete nextPlacements[subjectId];
  await setPreference(PREFERENCE_KEYS.moduleMasteryOverrides, nextOverrides, token);
  await setPreference(PREFERENCE_KEYS.placementResults, nextPlacements, token);
}

export { placementResult };

/* R1.1 guided session ------------------------------------------------------ */

function seededOrder<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  const hash = (value: string) => {
    let h = 0x811c9dc5;
    const text = `${seed}:${value}`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  return [...items].sort((a, b) => hash(a.id) - hash(b.id));
}

/**
 * Start (or resume) today's Estudar agora session. Composition is
 * fully automatic from local data (offline-safe): due flashcards,
 * exact next lesson, short practice from that module/subject, due
 * wrong returns. Returns null when the profile has nothing yet —
 * the UI guides to the goal picker/catalog instead of a dead end.
 */
export async function startGuidedSession(options?: {
  forceNew?: boolean;
}): Promise<GuidedSession | null> {
  const ctx = await context();
  if (!ctx) return null;
  const data = await loadRefinementData(ctx.token);
  if (!data) return null;
  if (data.guided && !options?.forceNew) {
    if (!data.guided.completedAt) {
      await saveResumeState(
        {
          kind: "guided",
          sessionId: data.guided.id,
          updatedAt: nowIso(),
        },
        ctx.token,
      );
    }
    return data.guided;
  }
  const autoState = await loadAutoTrackState().catch((error) => {
    logBestEffortFailure("placement_auto_track_read_failed", error);
    return null;
  });
  const track = autoState ? trackById(autoState.trackId) : null;
  const next = continueWatching(data.subjects, data.topics, data.lessons, track);
  const dueCards = data.flashcards
    .filter((card) => card.dueAt <= nowIso())
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const wrongIds = [
    ...data.dueWrong.map((state) => state.questionId),
    ...data.pretestVariantDueIds.filter(
      (id) => !data.dueWrong.some((state) => state.questionId === id),
    ),
  ];
  const recentCutoff = Date.now() - 3 * 86_400_000;
  const wrongStates = data.wrongStates;
  const practicePool = seededOrder(
    data.questions.filter((question) => {
      if (question.type === "essay") return false;
      if (wrongIds.includes(question.id)) return false;
      const state = wrongStates.get(question.id);
      if (state?.active) return false;
      if (state?.lastAnsweredAt && Date.parse(state.lastAnsweredAt) >= recentCutoff) return false;
      return true;
    }),
    `guided:${data.profileId}:${data.todayKey}`,
  );
  const topicsById = new Map(data.topics.map((topic) => [topic.id, topic]));
  const lessonModuleId = next ? rootTopicId(next.lesson.topicId, topicsById) : null;
  // Slice 4: prerequisite-remediation easy questions enter first
  // (suggestion inside the automatic session, never a lock-out),
  // then incidence prioritization (bank frequency x weakness)
  // orders the pool inside each preference tier.
  const remediationIds = data.remediation.flatMap((entry) => entry.easyQuestionIds);
  const incidencePriority = (question: Question): number =>
    (question.topicId ? data.incidenceByTopic.get(question.topicId)?.priority : undefined) ??
    (lessonModuleId ? (data.incidenceByTopic.get(lessonModuleId)?.priority ?? 0) : 0);
  const byIncidence = (list: Question[]): Question[] =>
    [...list].sort(
      (a, b) =>
        incidencePriority(b) - incidencePriority(a) ||
        (a.difficulty === "hard" ? 1 : 0) - (b.difficulty === "hard" ? 1 : 0),
    );
  const practiceIds = [
    ...remediationIds
      .map((id) => practicePool.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q)),
    ...byIncidence(
      practicePool.filter(
        (q) => lessonModuleId && rootTopicId(q.topicId, topicsById) === lessonModuleId,
      ),
    ),
    ...byIncidence(practicePool.filter((q) => next && q.subjectId === next.subject.id)),
    ...byIncidence(practicePool),
  ]
    .filter((q, index, list) => list.findIndex((entry) => entry.id === q.id) === index)
    .map((q) => q.id);
  // Slice 5 load budget + return mode: reviews are capped, new
  // content pauses while the backlog is high, and the first
  // session after an absence is light (no debt wall, no guilt).
  const budget = loadBudget({ dueCards: dueCards.length, dueWrong: data.dueWrong.length });
  const returning = returnMode(new Set(data.activeDayKeys), data.todayKey, {
    studiedToday: data.activeDayKeys.includes(data.todayKey),
  });
  const light = returning.lightFirstSession;
  const lessonAllowed =
    next !== null &&
    !budget.pauseNewContent &&
    (!light || (next.lesson.durationSeconds ?? 0) <= 10 * 60);
  const blocks = composeGuidedBlocks({
    dueFlashcardIds: dueCards.slice(0, light ? 3 : budget.reviewCardCap).map((card) => card.id),
    lesson:
      next && lessonAllowed
        ? {
            id: next.lesson.id,
            subjectId: next.subject.id,
            topicId: next.lesson.topicId,
            durationSeconds: next.lesson.durationSeconds,
          }
        : null,
    practiceQuestionIds: budget.pauseNewContent
      ? []
      : light
        ? practiceIds.slice(0, 2)
        : practiceIds,
    wrongQuestionIds: wrongIds.slice(0, light ? 1 : budget.reviewWrongCap),
  });
  if (blocks.length === 0) return null;
  assertProfileTokenCurrent(ctx.token);
  const now = nowIso();
  const session: GuidedSession = {
    version: 1,
    id: newId(),
    dateKey: data.todayKey,
    createdAt: now,
    updatedAt: now,
    blocks,
    currentBlock: 0,
    completedAt: null,
    recordedSessionId: null,
  };
  await saveGuidedSession(session, ctx.token);
  await saveResumeState({ kind: "guided", sessionId: session.id, updatedAt: now }, ctx.token);
  return session;
}

/**
 * Record completion once as a study session (feeds streak/XP/planned
 * vs studied). Attempts/reviews/lesson completion already recorded
 * during the blocks; this only adds the session envelope.
 */
export async function completeGuidedSession(session: GuidedSession): Promise<GuidedSession> {
  if (!session.completedAt || session.recordedSessionId) return session;
  const ctx = await context();
  if (!ctx) return session;
  assertProfileTokenCurrent(ctx.token);
  const lessonBlock = session.blocks.find((block) => block.kind === "lesson");
  // Estimated active minutes (pauses do not inflate study time).
  const durationSeconds = Math.min(
    4 * 3600,
    Math.max(60, session.blocks.reduce((sum, block) => sum + block.estimatedMinutes, 0) * 60),
  );
  const recordId = newId();
  const now = nowIso();
  await new StudySessionRepository(ctx.driver).upsert({
    id: recordId,
    profileId: ctx.profileId,
    subjectId: lessonBlock?.subjectId ?? null,
    topicId: lessonBlock?.topicId ?? null,
    startedAt: session.createdAt,
    endedAt: session.completedAt,
    durationSeconds,
    kind: "free",
    notes: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  });
  const next = { ...session, recordedSessionId: recordId, updatedAt: now };
  await saveGuidedSession(next, ctx.token);
  await saveResumeState(null, ctx.token);
  return next;
}

/* R1.7 reverse schedule generation ----------------------------------------- */

export interface ReverseGenerateResult {
  tasksCreated: number;
  weeklyGoalCreated: boolean;
  plan: ReversePlan;
}

/**
 * Materialize the reverse plan as normal agenda tasks (19:00 local,
 * sequential slots) + one weekly goal, replacing previously
 * generated pending tasks/goal. Done generated tasks are kept.
 * Everything created is editable in Progresso (Agenda/Metas).
 */
export async function generateReverseSchedule(input: {
  titleFor: (subjectName: string, moduleName: string) => string;
  description: string;
  /** R2.16 weekly review series title; omit to skip the series. */
  weeklyReviewTitle?: string;
}): Promise<ReverseGenerateResult | null> {
  const ctx = await context();
  if (!ctx) return null;
  const data = await loadRefinementData(ctx.token);
  if (!data?.goal || !data.reversePlan) return null;
  const plan = data.reversePlan;
  if (plan.warning === "past" || plan.assignments.length === 0) {
    return { tasksCreated: 0, weeklyGoalCreated: false, plan };
  }
  // Slice 7 capacity-aware re-scope: when the student declared
  // hours/day and the full plan does not fit, generate only the
  // prioritized modules that honestly fit (deferred, not debt).
  const slice7 = await loadSlice7Settings().catch(() => null);
  const assignments =
    slice7?.hoursPerDay != null
      ? rescopeAssignments(plan.assignments, Math.round(slice7.hoursPerDay * 60)).kept
      : plan.assignments;
  const now = nowIso();
  const base = {
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  };
  const taskRepo = new TaskRepository(ctx.driver);
  const goalRepo = new GoalRepository(ctx.driver);
  // Replace previously generated pending work; keep done history.
  if (data.reverseMeta) {
    for (const taskId of data.reverseMeta.generatedTaskIds) {
      const existing = data.tasks.find((task) => task.id === taskId);
      if (existing && existing.status !== "done") {
        await taskRepo.softDelete(taskId, now);
      }
    }
    if (data.reverseMeta.generatedGoalId) {
      await goalRepo.softDelete(data.reverseMeta.generatedGoalId, now);
    }
  }
  const generatedTaskIds: string[] = [];
  for (const assignment of assignments) {
    const sameDay = assignments.filter((entry) => entry.dateKey === assignment.dateKey).length;
    const firstStart = sameDay > 4 ? 8 * 60 : sameDay > 2 ? 16 * 60 : 19 * 60;
    const startMinutes = firstStart + assignment.slot * (assignment.minutes + 5);
    const startsAt = zonedTimeToUtc(
      assignment.dateKey,
      Math.floor(startMinutes / 60) % 24,
      startMinutes % 60,
      data.timeZone,
    );
    const endsAt = new Date(startsAt.getTime() + assignment.minutes * 60_000);
    const task: Task = {
      ...base,
      id: newId(),
      profileId: ctx.profileId,
      title: input.titleFor(assignment.subjectName, assignment.moduleName),
      description: input.description,
      subjectId: assignment.subjectId,
      topicId: assignment.topicId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      dueAt: null,
      reminderAt: null,
      priority: "normal",
      status: "pending",
      completedAt: null,
      recurrence: null,
      seriesId: null,
      occurrenceKey: null,
    };
    await taskRepo.upsert(task);
    generatedTaskIds.push(task.id);
  }
  // R2.16: the reverse schedule also creates ONE weekly Sunday
  // review series (recurring task) until the exam date, instead of
  // materializing every review block as a separate task. It is a
  // normal editable series in Progresso; regenerating replaces it
  // with the other generated pending tasks.
  if (input.weeklyReviewTitle && data.goal.examDateKey > data.todayKey) {
    const firstSunday = (() => {
      let key = data.todayKey;
      for (let i = 0; i < 7; i++) {
        const weekday = new Date(`${key}T12:00:00Z`).getUTCDay();
        if (weekday === 0 && key > data.todayKey) return key;
        const next = new Date(`${key}T12:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        key = next.toISOString().slice(0, 10);
      }
      return key;
    })();
    if (firstSunday <= data.goal.examDateKey) {
      const startsAt = zonedTimeToUtc(firstSunday, 10, 0, data.timeZone);
      const reviewTask: Task = {
        ...base,
        id: newId(),
        profileId: ctx.profileId,
        title: input.weeklyReviewTitle,
        description: input.description,
        subjectId: null,
        topicId: null,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 60 * 60_000).toISOString(),
        dueAt: null,
        reminderAt: null,
        priority: "normal",
        status: "pending",
        completedAt: null,
        recurrence: weeklyReviewRule(data.goal.examDateKey),
        seriesId: null,
        occurrenceKey: null,
      };
      await taskRepo.upsert(reviewTask);
      generatedTaskIds.push(reviewTask.id);
    }
  }
  const modulesPerWeek = Math.ceil(assignments.length / Math.max(1, plan.weeks));
  const weeklyMinutes = Math.max(40, Math.min(7 * 240, modulesPerWeek * 40));
  const goal: Goal = {
    ...base,
    id: newId(),
    profileId: ctx.profileId,
    kind: "weekly",
    targetMinutes: weeklyMinutes,
    targetSessions: Math.min(7, Math.max(1, Math.ceil(modulesPerWeek / 2))),
    targetQuestions: Math.max(5, modulesPerWeek * 5),
    subjectId: null,
    startsOn: data.todayKey,
    endsOn: data.goal.examDateKey,
  };
  await goalRepo.upsert(goal);
  await setPreference(
    PREFERENCE_KEYS.reverseSchedule,
    {
      examDateKey: data.goal.examDateKey,
      generatedTaskIds,
      generatedGoalId: goal.id,
      generatedAt: now,
    } satisfies ReverseScheduleMeta,
    ctx.token,
  );
  return { tasksCreated: generatedTaskIds.length, weeklyGoalCreated: true, plan };
}

/** Attempt records by id (exact practice resume feedback). */
export async function loadAttemptsByIds(
  ids: readonly string[],
): Promise<Record<string, import("@study-platform/core").Attempt>> {
  const ctx = await context();
  if (!ctx || ids.length === 0) return {};
  const repo = new AttemptRepository(ctx.driver);
  const entries = await Promise.all(ids.map(async (id) => [id, await repo.get(id)] as const));
  const out: Record<string, import("@study-platform/core").Attempt> = {};
  for (const [id, attempt] of entries) {
    if (attempt && attempt.profileId === ctx.profileId) out[attempt.questionId] = attempt;
    void id;
  }
  return out;
}

/**
 * UX refinement: module (root topic) ids of one subject that owe
 * review — active wrong-return questions from practice errors.
 * Lightweight (questions + attempts + topics only) for the subject
 * screen's "revisar" state chips.
 */
export async function loadReviewTopicIds(subjectId: string): Promise<ReadonlySet<string>> {
  const ctx = await context();
  if (!ctx) return new Set();
  const { driver, profileId } = ctx;
  const [topics, questions, attempts] = await Promise.all([
    new TopicRepository(driver).list(profileId),
    new QuestionRepository(driver).listFiltered(profileId),
    new AttemptRepository(driver).list(profileId),
  ]);
  const topicsById = new Map(topics.map((topic) => [topic.id, topic]));
  const facts = enrichAttempts(attempts, questions);
  const calibrationAreas = areaCalibrations(facts);
  const wrong = wrongReturnStates(facts, {
    consolidatedQuestionIds: consolidatedQuestionIds(facts, questions),
    returnIntervalMultiplierForAttempt: (attempt) =>
      returnIntervalMultiplierForFact(
        {
          confidence: attempt.confidence ?? null,
          isCorrect: attempt.isCorrect,
          topicId: attempt.topicId ?? null,
          subjectId: attempt.subjectId ?? null,
        },
        calibrationAreas,
      ),
  });
  const out = new Set<string>();
  for (const question of questions) {
    if (question.subjectId !== subjectId || !question.topicId) continue;
    if (!wrong.get(question.id)?.active) continue;
    const root = rootTopicId(question.topicId, topicsById);
    if (root) out.add(root);
  }
  return out;
}
