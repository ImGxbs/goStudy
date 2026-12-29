/**
 * Praticar five-mode application service: loads the pool, draws a
 * session with the pure logic, and — when the local bank cannot fill
 * the mode's quota — fills automatically in this order: expanded
 * official question bank (keyless, right banca for the track or
 * subject; accepted surplus is cached into the local bank), ENEM
 * API, the unofficial banks (MMMLU/OAB/POSCOMP/Trivia API, labeled
 * "banco não oficial", never vestibulinho or ENEM-simulado core),
 * Open Trivia DB where relevant, and keyless AI only as the
 * last resort. No preview, no confirmation, answers never shown
 * during filling: the student asked to practice, the app prepares
 * and starts. A normal session therefore never needs AI, rate
 * limits, or API keys.
 *
 * Caps (rate-limit honesty): at most one expanded-bank batch query
 * (the endpoint is slow; the provider may sample a second batch
 * internally), MAX_ENEM_CALLS ENEM searches and MAX_AI_CALLS AI
 * generations per session preparation. When sources cannot
 * complete the quota, the session starts partial and says so —
 * never a dead end.
 *
 * Persistence: answers go through the existing attempt/exam
 * machinery (solveQuestion / exam slots for Simulado), so stats,
 * history and most-missed keep working. Daily plan/completion/streak
 * live device-locally in schema_meta (never exported; no schema or
 * .studyprofile format change).
 *
 * Repetition (Gabriel, 2026-12-25, part A): draw history for ALL
 * modes is attempts ∪ exposure registry ∪ planned daily sets.
 * The exposure registry (one schema_meta JSON value per profile,
 * same device-local pattern as the daily records) records every
 * prepared session's questions at hand-off, so shown-but-
 * unanswered questions stop repeating as if fresh. A drawn repeat
 * without an intentional reason (due wrong return, discrimination/
 * priority set, today's planned daily set) triggers the same
 * official-first, track-restricted fill chain as a shortfall, in
 * every mode — previously only Simulado did. Seen questions are
 * never excluded: they refill oldest-first when fresh sources
 * cannot replace them.
 */
import {
  normalizeSearchText,
  PREFERENCE_KEYS,
  type Difficulty,
  type Locale,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
} from "@study-platform/db";

import { CATALOG_TRACKS, type CatalogTrack } from "../catalog/catalog-data";
import {
  catalogName,
  findExistingSubject,
  resolveCatalogSubject,
  subjectById,
  trackById,
} from "../catalog/catalog-logic";
import { parseAutoTrackState } from "../catalog/auto-track-logic";
import {
  bancaPriority,
  institutionForTrack,
  isVestibulinhoTrack,
  type VestibulinhoInstitution,
} from "../catalog/vestibulinho-logic";
import { dedupQuestions } from "../catalog/module-prep-logic";
import { isStarterContent } from "../first-win/first-win-logic";
import { generateAiQuestions, loadAiSettings, saveQuestionDrafts } from "../services/ai-service";
import { loadStudyData } from "../services/content-service";
import { existingExternalIds } from "../services/discovery-logic";
import {
  saveQuestionCandidatesWithReport,
  searchQuestionsOnline,
} from "../services/discovery-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  consumeReplacementQueue,
  loadFlaggedDedupKeys,
  loadPracticeData,
  loadReplacementQueue,
  type PracticeData,
  type ReplacementNeed,
} from "../services/learning-service";
import { isNetworkFillBlocked } from "../services/data-saver-service";
import {
  NETWORK_BUDGETS,
  raceWithOperation,
  startNetworkOperation,
} from "../services/network-deadline";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  isProfileTokenCurrent,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { applyExtraTime } from "../product/slice7-logic";
import { getAppDatabase } from "../services/profile-service";
import { useUiStore } from "../store/ui-store";
import {
  computeSubjectElo,
  conceptConsolidations,
  confusablePairs,
  consolidatedQuestionIds,
  discriminationSet,
  enrichAttempts,
  expectedSuccess,
  modeSuccessBand,
  prerequisiteRemediation,
  pretestState,
  type ConfusablePair,
  type SubjectElo,
} from "../learning-science/slice4-logic";
import {
  areaCalibrations,
  reallocateQueue,
  returnIntervalMultiplierForFact,
  type AreaCalibration,
  type CompletedPrediction,
} from "../learning-loops/calibration-logic";
import { loadPredictions } from "../learning-loops/prediction-store";
import {
  masteryFactsFromAttemptFacts,
  type LadderMasteryFacts,
} from "../learning-loops/worked-example-logic";
import {
  dueWrongReturns,
  wrongReturnStates,
  WRONG_RETURN_SESSION_CAP,
  type MasteryOverride,
} from "../refinement/refinement-logic";
import {
  nearMilestoneCandidates,
  pickNearMilestone,
  type NearMilestone,
} from "../retention/honest-milestones-logic";
import {
  expandDrawToGroups,
  filterByLanguageChoice,
  simuladoEssaySlot,
  type ForeignLanguage,
  type SimuladoEssaySlot,
} from "../content/slice6-logic";
import {
  applyEmpiricalDifficulty,
  empiricalDifficultyByQuestion,
  type EmpiricalDifficulty,
} from "./empirical-difficulty-logic";
import {
  adjacentCatalogSubjects,
  assignExpandedCandidates,
  bankFirstReport,
  groupNoveltyReplacements,
  type BankFirstReport,
  planCertoErradoQuery,
  planExpandedQueries,
  planUnofficialFill,
  planLastResortExpandedQueries,
  planFixationNeeds,
  selectSeedCandidates,
  selectUnofficialSeedCandidates,
  shouldSkipFixationAi,
  FIXATION_AI_CAP_MS,
  FIXATION_AI_MAX_CALLS,
  FIXATION_EXPANDED_CAP_MS,
  FIXATION_PREPARE_BUDGET_MS,
  type FillNeed,
} from "./fill-logic";
import {
  aiFillAllowance,
  aiShareCap,
  challengeTimeLimitSeconds,
  completeDaily,
  currentStreak,
  dateKeyOf,
  drawChallenge,
  drawDaily,
  drawFixation,
  drawReview,
  dedupSimuladoQuestions,
  drawSimulado,
  dedupPool,
  fixationTopUpAvailable,
  topUpFixation,
  exposureLastSeenAtById,
  isAiQuestion,
  isCertoErradoQuestion,
  isDrawablePoolQuestion,
  isUnofficialQuestion,
  mergeLastSeenAt,
  noveltyRepeats,
  parseQuestionExposureRegistry,
  pinQuestionFirst,
  questionStemExposureHash,
  recordQuestionExposures,
  trimAiShare,
  type QuestionExposureRegistry,
  officialSubRank,
  provenanceRank,
  weakAiDistractorTier,
  questionStemKey,
  sessionComposition,
  type SessionComposition,
  quotaDeficit,
  simuladoQuota,
  simuladoTimeLimitSeconds,
  targetCountFor,
  DAILY_QUOTA,
  REVIEW_MAX,
  type DailyRecords,
  type PracticeMode,
} from "./practice-logic";
import {
  ALL_PRACTICE_BANCAS,
  bancasForTrack,
  isMergedQuestion,
  materiasForCatalogSubject,
} from "@study-platform/discovery";

import {
  loadQuestionSeedCandidates,
  releaseQuestionSeedMemory,
  seedCandidateToCandidate,
} from "./question-seed-logic";
import { mergeSeedCountBuckets } from "./content-pack-logic";
import { loadActiveContentPacks, loadContentPackCounts } from "./content-pack-store";
import { seedCountKey, type SeedCountBucket } from "./seed-count-logic";
import { deviceRegistryFromExposureState } from "./question-exposure-logic";
import { loadQuestionExposureState, recordShownQuestions } from "./question-exposure-service";

export type { PracticeMode };

const MAX_ENEM_CALLS = 6;
const MAX_OPENTDB_CALLS = 2;
const MAX_UNOFFICIAL_CALLS = 4;
const MAX_AI_CALLS = 2;
const ENEM_YEARS = [2023, 2022, 2021, 2020, 2019, 2018];

/**
 * Embedded-seed candidates mapped for fill. Retained only while
 * Praticar is in use: releaseSeedFillMemory() (leaving Praticar /
 * opening Provas anteriores) drops this plus the decoded seed, so
 * the ~32M chars of seed text never ride along for the whole app
 * run (OOM crash, Gabriel 2026-12-26).
 */
let seedCandidatesCache: ReturnType<typeof seedCandidateToCandidate>[] | null = null;
let seedFillGeneration = 0;
async function loadSeedFillCandidates() {
  if (!seedCandidatesCache) {
    const generation = seedFillGeneration;
    // Annulled past-exam slots never fill drawn practice modes.
    const mapped = (await loadQuestionSeedCandidates())
      .filter((candidate) => !candidate.annulled)
      .map(seedCandidateToCandidate);
    if (generation === seedFillGeneration) seedCandidatesCache = mapped;
    return mapped;
  }
  return seedCandidatesCache;
}

export function releaseSeedFillMemory(): void {
  seedFillGeneration += 1;
  seedCandidatesCache = null;
  releaseQuestionSeedMemory();
}

/**
 * Seed setup counts (perf, Gabriel 2026-12-25): precomputed at
 * build time in question-seed-counts.ts and adjusted for locally
 * saved duplicates through a compact hash index. The Praticar hub
 * no longer decodes all embedded questions just to show counts —
 * decisive on low-end phones (A04 class), where the cold decode
 * dominated first entry. Full decode is reserved for bank/session
 * fill and background warmup. Regenerate after seed changes with
 * node tools/build-question-seed-counts.mjs.
 */
let seedCountBucketsCache: { key: string; buckets: SeedCountBucket[] } | null = null;
let seedCountIndexLoad: Promise<typeof import("./question-seed-counts")> | null = null;

async function loadSeedCountBuckets(
  localQuestions: readonly Question[],
): Promise<SeedCountBucket[]> {
  const activePacks = loadActiveContentPacks();
  const key =
    localQuestions.map((q) => `${q.id}@${q.updatedAt}`).join("|") +
    `::packs:${activePacks?.version ?? 0}`;
  if (seedCountBucketsCache?.key === key) return seedCountBucketsCache.buckets;
  // The generated index is a separate lazy module: importing it in
  // parallel with the profile/database loads keeps its parse off
  // the Praticar module-evaluation path.
  seedCountIndexLoad ??= import("./question-seed-counts");
  try {
    const module = await seedCountIndexLoad;
    const packCounts = activePacks
      ? await Promise.all(activePacks.packs.map((pack) => loadContentPackCounts(pack)))
      : [];
    const buckets = mergeSeedCountBuckets({
      embedded: {
        buckets: module.QUESTION_SEED_COUNT_BUCKETS,
        rowBuckets: module.QUESTION_SEED_ROW_BUCKETS,
        externalIndex: module.QUESTION_SEED_EXTERNAL_COUNT_INDEX,
        promptIndex: module.QUESTION_SEED_PROMPT_COUNT_INDEX,
      },
      packCounts,
      tombstones: (activePacks?.packs ?? []).flatMap((pack) => pack.tombstones),
      localQuestions,
    });
    seedCountBucketsCache = { key, buckets };
    return buckets;
  } catch (error) {
    seedCountIndexLoad = null;
    logBestEffortFailure("practice_seed_counts_failed", error);
    return [];
  }
}

/* Loaded state ---------------------------------------------------------- */

export interface ModuleOption {
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicName: string;
  questionCount: number;
  hardCount: number;
}

export interface TrackOption {
  track: CatalogTrack;
  /** Profile subjects matched to the track, in track order. */
  profileSubjectIds: string[];
  /** Catalog subject id -> profile subject id (Slice 8 formats). */
  profileSubjectIdByCatalogId: Record<string, string>;
  /** Catalog subjects of the track not yet in the profile. */
  missingSubjectNames: string[];
  questionCount: number;
}

export interface PracticeModesData {
  practice: PracticeData;
  seenSubjectIds: ReadonlySet<string>;
  /** Due spaced wrong returns only (R1.3), capped in the draw. */
  wrongBeforeIds: ReadonlySet<string>;
  dueWrongCount: number;
  recentIds: ReadonlySet<string>;
  /**
   * Empirical local difficulty per question (Slice 3): re-tiered
   * from the student's real attempts, so ENEM questions banked as
   * "medium" stop being all-medium in Fixação/Dia quotas. Only
   * questions with graded attempts appear; Simulado ignores it.
   */
  empiricalDifficultyByQuestionId: ReadonlyMap<string, EmpiricalDifficulty>;
  /**
   * Unified draw history: question id -> last seen-at (epoch ms),
   * expanded by stem so duplicate copies share history. Union of
   * attempt history (all attempts, not a capped window), the
   * exposure registry (shown-but-unanswered) and planned daily
   * sets. Every mode draws unseen first inside a provenance tier
   * and refills oldest-seen only when the fresh pool is too thin.
   */
  lastSeenAtByQuestionId: ReadonlyMap<string, number>;
  /** Raw exposure registry (seed-candidate novelty filtering). */
  exposureRegistry: QuestionExposureRegistry;
  modules: ModuleOption[];
  tracks: TrackOption[];
  /**
   * Fixação subject counts: local bank + embedded seed pool the
   * fill can actually draw for the goal track (vestibulinho =
   * official ingresso-técnico pool only), deduped against local
   * rows and excluding merged/corrupt extractions. The setup
   * screen used to count local rows only (26/24/61...), hiding
   * the seed bank that ships in the app.
   */
  subjectQuestionCounts: Record<string, number>;
  dailyRecords: DailyRecords;
  /** Chosen goal track id (auto-track), for fill restriction. */
  goalTrackId: string | null;
  todayKey: string;
  streak: number;
  dailyDoneToday: boolean;
  /* Slice 4 learning-science signals (derived on-device). */
  eloRatings: Map<string, SubjectElo>;
  confusablePairs: ConfusablePair[];
  /** Discrimination set ids for Revisar (confusable types). */
  discriminationIds: string[];
  /** Pretest variants due + prerequisite-remediation easy ids. */
  priorityIds: string[];
  /* Learning loops (2026-12-23): calibration areas, prediction
   * history and per-subject ladder mastery, derived on-device. */
  calibrationAreas: Map<string, AreaCalibration>;
  predictions: CompletedPrediction[];
  ladderMasteryBySubject: Map<string, LadderMasteryFacts>;
  /** Theory slice 4: closest honest near milestone, if any. */
  nearMilestone: NearMilestone | null;
}

function catalogSubjectForProfile(
  subject: Subject,
  topics: readonly Topic[] = [],
  goalTrackId: string | null = null,
) {
  // Slice 8: name alone is ambiguous across school levels
  // ("Matemática" EF vs médio); the chosen goal track and the
  // subject's module names resolve the right catalog subject, so
  // vestibulinho fills never resolve to ENEM subjects.
  const roots = topics
    .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
    .map((topic) => topic.name);
  return resolveCatalogSubject(subject.name, roots, goalTrackId ? trackById(goalTrackId) : null);
}

/** Chosen goal track id from device-local auto-track state. */
async function loadGoalTrackId(token?: ProfileToken): Promise<string | null> {
  try {
    const ctx = await resolveProfileContext(getAppDatabase, token);
    if (!ctx) return null;
    const raw = await new MetaRepository(ctx.driver).get(
      `${META_KEYS.autoTrackPrefix}${ctx.profileId}`,
    );
    return parseAutoTrackState(raw)?.trackId ?? null;
  } catch (error) {
    logBestEffortFailure("practice_goal_track_read_failed", error);
    return null;
  }
}

async function dailyKey(token: ProfileToken = captureProfileToken()): Promise<{
  meta: MetaRepository;
  key: string;
  profileId: string;
} | null> {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return {
    meta: new MetaRepository(ctx.driver),
    key: `${META_KEYS.practiceDailyPrefix}${ctx.profileId}`,
    profileId: ctx.profileId,
  };
}

export async function loadDailyRecords(token?: ProfileToken): Promise<DailyRecords> {
  try {
    const ctx = await dailyKey(token);
    if (!ctx) return {};
    const raw = await ctx.meta.get(ctx.key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DailyRecords;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    logBestEffortFailure("practice_daily_read_failed", error);
    return {};
  }
}

async function saveDailyRecords(
  records: DailyRecords,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await dailyKey(token);
  if (!ctx) return;
  // Keep roughly a year of streak history; older days are dropped.
  const keys = Object.keys(records).sort().slice(-370);
  const trimmed: DailyRecords = {};
  for (const key of keys) trimmed[key] = records[key]!;
  await ctx.meta.set(ctx.key, JSON.stringify(trimmed));
}

/**
 * Exposure registry key in the existing device-local schema_meta
 * table, suffixed per profile like the daily records
 * (`practice_daily_<profileId>`). Kept as a service-local constant
 * so part A needs no DB schema or profile-format change; writes
 * go through the profile-guarded driver resolved from the
 * caller's token, and the key always carries that profile's id.
 */
const EXPOSURE_META_PREFIX = "practice_exposure_";

/**
 * Stem-key cache (id@updatedAt -> normalized stem): expanding
 * history by stem must not re-normalize the whole local bank on
 * every Praticar focus (lag audit, Gabriel 2026-12-24).
 */
const stemKeyCache = new Map<string, string>();
function cachedStemKey(question: Question): string {
  const cacheKey = `${question.id}@${question.updatedAt}`;
  const cached = stemKeyCache.get(cacheKey);
  if (cached !== undefined) return cached;
  if (stemKeyCache.size > 30_000) stemKeyCache.clear();
  const stemKey = questionStemKey(question.prompt);
  stemKeyCache.set(cacheKey, stemKey);
  return stemKey;
}

function mergeExposureRegistries(
  a: QuestionExposureRegistry,
  b: QuestionExposureRegistry,
): QuestionExposureRegistry {
  const mergeMap = (
    left: Record<string, number>,
    right: Record<string, number>,
  ): Record<string, number> => {
    const out = { ...left };
    for (const [key, seenAt] of Object.entries(right)) {
      out[key] = Math.max(out[key] ?? 0, seenAt);
    }
    return out;
  };
  return {
    version: 1,
    byQuestionId: mergeMap(a.byQuestionId, b.byQuestionId),
    byStemHash: mergeMap(a.byStemHash, b.byStemHash),
  };
}

async function loadExposureRegistry(
  driver: Awaited<ReturnType<typeof getAppDatabase>>,
  profileId: string,
  token?: ProfileToken,
): Promise<QuestionExposureRegistry> {
  try {
    const raw = await new MetaRepository(driver).get(`${EXPOSURE_META_PREFIX}${profileId}`);
    const deviceRegistry = parseQuestionExposureRegistry(raw);
    /* Part C portable registry (preference + schema_meta mirror,
       question-exposure-service.ts): exposures recorded on
       another device / imported with the profile count here too,
       converted to this shape (stem hashes convert 1:1). The
       portable loader captures the CURRENT profile token, so it
       only runs when the caller's token is current — a stale
       load must never pull another profile's registry in. */
    if (token && !isProfileTokenCurrent(token)) return deviceRegistry;
    const portable = deviceRegistryFromExposureState(await loadQuestionExposureState());
    return mergeExposureRegistries(deviceRegistry, portable);
  } catch (error) {
    logBestEffortFailure("practice_exposure_read_failed", error);
    return parseQuestionExposureRegistry(null);
  }
}

/**
 * Record a prepared session's questions as exposed (all modes).
 * Best-effort: a registry write failure must never block the
 * session the student asked for; attempt history still covers
 * answered questions. Read-merge-write just before saving keeps
 * concurrent preparations from clobbering each other.
 */
async function recordSessionExposure(
  questions: readonly Question[],
  token: ProfileToken,
): Promise<void> {
  if (questions.length === 0) return;
  try {
    const ctx = await resolveProfileContext(getAppDatabase, token);
    if (!ctx) return;
    const meta = new MetaRepository(ctx.driver);
    const key = `${EXPOSURE_META_PREFIX}${ctx.profileId}`;
    const current = parseQuestionExposureRegistry(await meta.get(key));
    const next = recordQuestionExposures(current, questions, Date.now());
    assertProfileTokenCurrent(token);
    await meta.set(key, JSON.stringify(next));
    /* Part C portable registry: same showing, recorded under
       external-id + stem keys so it follows the profile across
       devices. Guarded by the same token check (its service
       captures the current token, so only record while ours is
       still current); best-effort inside that service too. */
    if (isProfileTokenCurrent(token)) {
      await recordShownQuestions(questions);
    }
  } catch (error) {
    logBestEffortFailure("practice_exposure_write_failed", error);
  }
}

/** Everything the Praticar home + mode setups render. */
export async function loadPracticeModesData(
  locale: Locale,
  token?: ProfileToken,
  options?: { practice?: PracticeData },
): Promise<PracticeModesData | null> {
  // Perf: the Praticar screen already loaded PracticeData for its
  // hub; reloading all 13 tables here doubled every focus cycle.
  // Cold-start parallelism: counts index, goal track and
  // predictions do not depend on the derivations below, so they
  // run beside the database loads instead of after them. When the
  // hub already supplied PracticeData, counts start immediately.
  const seedBucketsPromise = options?.practice
    ? loadSeedCountBuckets(options.practice.questions)
    : null;
  const goalTrackPromise = loadGoalTrackId(token);
  const predictionsPromise = loadPredictions(token);
  const [practice, study] = await Promise.all([
    options?.practice ?? loadPracticeData(),
    loadStudyData(),
  ]);
  if (!practice) return null;
  const countsPromise = seedBucketsPromise ?? loadSeedCountBuckets(practice.questions);
  const driver = await getAppDatabase();
  const [attempts, dailyRecords, exposureRegistry] = await Promise.all([
    new AttemptRepository(driver).history(practice.profileId, { limit: 5000 }),
    loadDailyRecords(token),
    loadExposureRegistry(driver, practice.profileId, token),
  ]);

  const questionById = new Map(practice.questions.map((q) => [q.id, q]));
  const seen = new Set<string>();
  for (const topic of practice.topics) {
    if (topic.parentTopicId === null) seen.add(topic.subjectId);
  }
  for (const card of practice.flashcards) seen.add(card.subjectId);
  for (const lesson of study?.lessons ?? []) {
    if (lesson.subjectId && lesson.completedAt) seen.add(lesson.subjectId);
  }
  for (const attempt of attempts) {
    const question = questionById.get(attempt.questionId);
    if (question) seen.add(question.subjectId);
  }
  /* Unified draw history (repetition fix, part A): attempts ∪
     exposure registry ∪ planned daily sets, expanded by stem.
     Attempts come from the full practice.attempts list already in
     memory (the 5,000-row history window above feeds the Slice 4
     derivations; novelty must not forget older answers). */
  const attemptSeenAt = new Map<string, number>();
  for (const attempt of [...attempts, ...practice.attempts]) {
    const answeredAt = Date.parse(attempt.answeredAt);
    if (!Number.isFinite(answeredAt)) continue;
    if (answeredAt > (attemptSeenAt.get(attempt.questionId) ?? 0)) {
      attemptSeenAt.set(attempt.questionId, answeredAt);
    }
  }
  const dailySeenAt = new Map<string, number>();
  for (const record of Object.values(dailyRecords)) {
    // Planned-set exposure at UTC noon of its date key; a
    // completed set's real timestamp wins when present.
    const plannedAt = Date.parse(`${record.dateKey}T12:00:00.000Z`);
    const completedAt = record.completedAt ? Date.parse(record.completedAt) : NaN;
    const seenAt = Math.max(
      Number.isFinite(plannedAt) ? plannedAt : 0,
      Number.isFinite(completedAt) ? completedAt : 0,
    );
    if (seenAt <= 0) continue;
    for (const questionId of record.questionIds) {
      if (seenAt > (dailySeenAt.get(questionId) ?? 0)) dailySeenAt.set(questionId, seenAt);
    }
  }
  const baseSeenAt = mergeLastSeenAt(
    attemptSeenAt,
    dailySeenAt,
    exposureLastSeenAtById(exposureRegistry, practice.questions, (question) => {
      const full = questionById.get(question.id);
      return full ? cachedStemKey(full) : null;
    }),
  );
  // Stem expansion: answering/exposing one banked copy marks
  // every copy of that stem as seen (newest timestamp wins), so
  // dedup keeping a different copy cannot resurrect a repeat.
  const seenAtByStem = new Map<string, number>();
  for (const question of practice.questions) {
    const seenAt = baseSeenAt.get(question.id);
    if (seenAt === undefined) continue;
    const stemKey = cachedStemKey(question);
    if (stemKey && seenAt > (seenAtByStem.get(stemKey) ?? 0)) {
      seenAtByStem.set(stemKey, seenAt);
    }
  }
  const lastSeenAtByQuestionId = new Map(baseSeenAt);
  if (seenAtByStem.size > 0) {
    for (const question of practice.questions) {
      const stemSeenAt = seenAtByStem.get(cachedStemKey(question));
      if (stemSeenAt !== undefined && stemSeenAt > (lastSeenAtByQuestionId.get(question.id) ?? 0)) {
        lastSeenAtByQuestionId.set(question.id, stemSeenAt);
      }
    }
  }
  // Recent = seen (answered OR merely exposed) within 7 days:
  // Revisar deprioritizes it, discrimination sets exclude it.
  const recentCutoff = Date.now() - 7 * 86_400_000;
  const recent = new Set<string>();
  for (const [questionId, seenAt] of lastSeenAtByQuestionId) {
    if (seenAt >= recentCutoff) recent.add(questionId);
  }
  // Slice 4: enriched facts drive successive-relearning
  // retirement, hypercorrection ordering, guess confirmation,
  // Elo calibration, discrimination sets, pretest variants and
  // prerequisite remediation — all derived on-device.
  const facts = enrichAttempts(attempts, practice.questions);
  const empiricalDifficulty = empiricalDifficultyByQuestion(practice.questions, attempts);
  // Learning-loops calibration areas also scale wrong-return
  // dueAt below (confident-wrong sooner, strong later).
  const calibrationAreas = areaCalibrations(facts);
  const dueWrong = dueWrongReturns(
    wrongReturnStates(facts, {
      consolidatedQuestionIds: consolidatedQuestionIds(facts, practice.questions),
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
    }),
    new Date().toISOString(),
    Number.MAX_SAFE_INTEGER,
  );
  const wrongBefore = new Set(dueWrong.map((state) => state.questionId));
  const eloRatings = computeSubjectElo(facts);
  const pairs = confusablePairs({ topics: practice.topics, facts });
  const todaySeed = dateKeyOf(new Date());
  const discriminationIds = discriminationSet(practice.questions, {
    pairs,
    excludeIds: new Set([...recent, ...wrongBefore]),
    seed: `discrimination:${todaySeed}`,
  }).map((q) => q.id);
  const pretest = pretestState({
    facts,
    questions: practice.questions,
    topics: practice.topics,
    nowIso: new Date().toISOString(),
  });
  const remediation = prerequisiteRemediation({
    facts,
    topics: practice.topics,
    lessons: study?.lessons ?? [],
    questions: practice.questions,
  });
  const priorityIds = [
    ...pretest.variantDueQuestionIds,
    ...remediation.flatMap((entry) => entry.easyQuestionIds),
  ].filter((id, index, list) => list.indexOf(id) === index && !wrongBefore.has(id));

  // Learning loops calibration: confident-but-weak areas steer the
  // next Revisar queue (capped, interleaved) via priority ids; the
  // simulado draw is never touched by calibration.
  const predictions = await predictionsPromise;
  const reviewPool = practice.questions.filter(
    (q) => seen.has(q.subjectId) && !isStarterContent(q),
  );
  const reallocation = reallocateQueue(reviewPool, {
    facts,
    predictions,
    count: REVIEW_MAX,
    seed: `calibration:${todaySeed}`,
    mode: "review",
    wrongBeforeIds: wrongBefore,
    recentIds: recent,
  });
  for (const id of reallocation.priorityIds.slice(0, 6)) {
    if (!priorityIds.includes(id) && !wrongBefore.has(id)) priorityIds.push(id);
  }
  const ladderMasteryBySubject = new Map<string, LadderMasteryFacts>();
  for (const subject of practice.subjects) {
    ladderMasteryBySubject.set(
      subject.id,
      masteryFactsFromAttemptFacts(facts, { subjectId: subject.id }),
    );
  }

  const modules: ModuleOption[] = [];
  for (const subject of practice.subjects) {
    const roots = practice.topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    for (const topic of roots) {
      const topicIds = moduleTopicIds(practice.topics, topic.id);
      const scoped = practice.questions.filter(
        (q) => q.topicId !== null && topicIds.has(q.topicId) && !isStarterContent(q),
      );
      modules.push({
        subjectId: subject.id,
        subjectName: subject.name,
        topicId: topic.id,
        topicName: topic.name,
        questionCount: scoped.length,
        hardCount: scoped.filter((q) => q.difficulty === "hard").length,
      });
    }
  }

  const [goalTrackId, seedBuckets] = await Promise.all([goalTrackPromise, countsPromise]);
  const localUsable = practice.questions.filter(
    (question) =>
      !isMergedQuestion(
        question.prompt,
        question.type === "multiple_choice" ? question.payload.options : undefined,
      ),
  );
  const localCountBySubject = new Map<string, number>();
  for (const question of localUsable) {
    localCountBySubject.set(
      question.subjectId,
      (localCountBySubject.get(question.subjectId) ?? 0) + 1,
    );
  }
  const vestibulinhoPool = isVestibulinhoTrack(goalTrackId)
    ? new Set(bancasForTrack(goalTrackId ?? ""))
    : null;
  const allPracticeBancas = new Set(ALL_PRACTICE_BANCAS);
  const subjectQuestionCounts: Record<string, number> = {};
  for (const subject of practice.subjects) {
    const catalogSubject = catalogSubjectForProfile(subject, practice.topics, goalTrackId);
    const materias = new Set(materiasForCatalogSubject(catalogSubject?.id ?? null));
    let seedCount = 0;
    for (const bucket of seedBuckets) {
      const materiaMatch = bucket.materias.some((materia) => materias.has(materia));
      if (vestibulinhoPool) {
        if (
          bucket.tier === "official" &&
          bucket.type === "multiple_choice" &&
          bucket.banca != null &&
          vestibulinhoPool.has(bucket.banca) &&
          materiaMatch
        ) {
          seedCount += bucket.count;
        }
      } else if (bucket.tier === "official") {
        if (
          bucket.type === "multiple_choice" &&
          bucket.banca != null &&
          allPracticeBancas.has(bucket.banca) &&
          materiaMatch
        ) {
          seedCount += bucket.count;
        }
      } else if (bucket.catalogSubjectId === catalogSubject?.id || materiaMatch) {
        seedCount += bucket.count;
      }
    }
    subjectQuestionCounts[subject.id] = (localCountBySubject.get(subject.id) ?? 0) + seedCount;
  }

  const tracks: TrackOption[] = CATALOG_TRACKS.map((track) => {
    const profileSubjectIds: string[] = [];
    const profileSubjectIdByCatalogId: Record<string, string> = {};
    const missingSubjectNames: string[] = [];
    for (const catalogId of track.subjectIds) {
      const catalogSubject = subjectById(catalogId);
      if (!catalogSubject) continue;
      const existing = findExistingSubject(catalogSubject, practice.subjects);
      if (existing) {
        profileSubjectIds.push(existing.id);
        profileSubjectIdByCatalogId[catalogId] = existing.id;
      } else missingSubjectNames.push(catalogName(catalogSubject.name, locale));
    }
    const inTrack = new Set(profileSubjectIds);
    const trackBancas = new Set(bancasForTrack(track.id));
    const trackMaterias = new Set(
      track.subjectIds.flatMap((catalogId) => materiasForCatalogSubject(catalogId)),
    );
    let seedCount = 0;
    for (const bucket of seedBuckets) {
      if (
        bucket.tier === "official" &&
        bucket.type === "multiple_choice" &&
        bucket.banca != null &&
        trackBancas.has(bucket.banca) &&
        bucket.materias.some((materia) => trackMaterias.has(materia))
      ) {
        seedCount += bucket.count;
      }
    }
    return {
      track,
      profileSubjectIds,
      profileSubjectIdByCatalogId,
      missingSubjectNames,
      questionCount:
        localUsable.filter((q) => inTrack.has(q.subjectId) && !isStarterContent(q)).length +
        seedCount,
    };
  });

  // Theory slice 4: honest near milestone for the Praticar hero
  // area, from the same mastery evidence as refinement-service.
  const masteryOverrides: Record<string, MasteryOverride> = {};
  try {
    const preferences = await new PreferencesRepository(driver).listForProfile(practice.profileId);
    const raw = preferences.find(
      (entry) => entry.key === PREFERENCE_KEYS.moduleMasteryOverrides,
    )?.value;
    if (raw && typeof raw === "object") {
      for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (entry === "mastered" || entry === "learning" || entry === "not_started") {
          masteryOverrides[key] = entry;
        }
      }
    }
  } catch (error) {
    logBestEffortFailure("practice_mastery_overrides_read_failed", error);
  }
  const nearMilestone = pickNearMilestone(
    nearMilestoneCandidates({
      subjects: practice.subjects,
      topics: practice.topics,
      lessons: study?.lessons ?? [],
      questions: practice.questions,
      attempts,
      overrides: masteryOverrides,
      consolidations: conceptConsolidations(facts),
    }),
  );
  const todayKey = dateKeyOf(new Date());
  return {
    practice,
    seenSubjectIds: seen,
    wrongBeforeIds: wrongBefore,
    empiricalDifficultyByQuestionId: empiricalDifficulty,
    dueWrongCount: Math.min(dueWrong.length, WRONG_RETURN_SESSION_CAP),
    recentIds: recent,
    lastSeenAtByQuestionId,
    exposureRegistry,
    modules,
    tracks,
    subjectQuestionCounts,
    dailyRecords,
    goalTrackId,
    todayKey,
    streak: currentStreak(dailyRecords, todayKey),
    dailyDoneToday: Boolean(dailyRecords[todayKey]?.completedAt),
    eloRatings,
    confusablePairs: pairs,
    discriminationIds,
    priorityIds,
    calibrationAreas,
    predictions,
    ladderMasteryBySubject,
    nearMilestone,
  };
}

/** Module topic + its direct subtopics (Desafie-se restriction). */
export function moduleTopicIds(topics: readonly Topic[], moduleTopicId: string): Set<string> {
  const ids = new Set<string>([moduleTopicId]);
  for (const topic of topics) {
    if (topic.parentTopicId === moduleTopicId) ids.add(topic.id);
  }
  return ids;
}

/* Session preparation ----------------------------------------------------- */

export interface ModeSelection {
  subjectId?: string;
  topicId?: string;
  trackId?: string;
  count?: number;
  /** Teia concept practice: targeted fill keyword (module/subtopic). */
  keyword?: string;
  /** Slice 6: língua estrangeira choice (ENEM inglês/espanhol). */
  language?: ForeignLanguage | null;
  /** Slice 6: include the essay slot in a generic simulado. */
  includeEssay?: boolean;
  /** Learning loops: optional pre-simulado score prediction
   * (predicted correct count). Null/absent = student skipped;
   * never affects the draw. */
  predictedCorrect?: number | null;
  /** 0.3.1 past exam identity, persisted in resume selection. */
  pastExam?: PreparedSession["pastExam"];
  /** Foto de questão B: banked question that must open the
   * Fixação session ("Praticar agora" right after saving).
   * Multiple-choice only; anything else draws normally. */
  pinnedQuestionId?: string;
}

export interface PreparedSession {
  mode: PracticeMode;
  questions: Question[];
  /** Slice 4 discrimination-set question ids inside this session. */
  discriminationIds?: string[];
  targetCount: number;
  /** True when sources could not complete the quota. */
  partial: boolean;
  /** Questions fetched/generated during preparation. */
  filledCount: number;
  timeLimitSeconds: number | null;
  /** Daily date key (daily mode only). */
  dateKey: string | null;
  /** Slice 6: essay slot (generic simulado, when chosen). */
  essaySlot?: SimuladoEssaySlot | null;
  /**
   * Slice 8 vestibulinho composition, honest counts: own-bank
   * questions, similar-pool questions, and anything else
   * (AI/manual) that had to fill. Set for vestibulinho simulados
   * and for Fixação under a vestibulinho goal; null otherwise.
   */
  vestibulinho?: {
    trackId: string;
    ownCount: number;
    similarCount: number;
    otherCount: number;
  } | null;
  /** Provenance composition (official / unofficial / AI / own), shown honestly. */
  composition?: SessionComposition;
  /**
   * Fixação fill guarantee outcome: difficulty-relaxed and
   * adjacent-subject questions admitted by the final local
   * top-up (both labeled in the session notice; adjacent
   * questions also carry their own subject name). Null outside
   * Fixação.
   */
  fixationFill?: {
    difficultyRelaxedCount: number;
    adjacentCount: number;
    adjacentSubjectNames: string[];
  } | null;
  /** 0.3.1 past exam: real booklet identity + original numbers. */
  pastExam?: {
    title: string;
    originalNumbers: string[];
    available: number;
    expected: number | null;
    complete: boolean;
    /** Original numbers officially annulled (excluded from score). */
    annulledNumbers?: string[];
  } | null;
  /**
   * Bank-first check for Fixação (Gabriel, 2026-12-23): local
   * bank checked/present before extraction, only the missing
   * extracted, new questions reported per institution (banca).
   * Null outside Fixação.
   */
  bankFirst?: BankFirstReport | null;
}

export type PreparePhase = "pool" | "expanded" | "enem" | "unofficial" | "opentdb" | "ai" | "ready";
export interface PrepareProgress {
  phase: PreparePhase;
  have: number;
  target: number;
}

/**
 * Local pool eligible for a mode draw (language choice +
 * unofficial-bank track guards). Shared by the draw and the
 * Fixação final top-up so adjacency can never smuggle in a
 * question the draw itself would have excluded.
 */
function eligiblePool(
  data: PracticeModesData,
  mode: PracticeMode,
  selection: ModeSelection,
): Question[] {
  // Slice 6: língua estrangeira choice filters the other language out.
  const subjectName = new Map(data.practice.subjects.map((s) => [s.id, s.name]));
  const topicName = new Map(data.practice.topics.map((t) => [t.id, t.name]));
  // Unofficial-bank track guards on the local pool too: banked
  // MMMLU/Trivia/OAB/POSCOMP questions never enter vestibulinho
  // practice (goal or institution simulado) or ENEM-simulado core,
  // even if the student saved them manually under a subject.
  const unofficialPoolBlocked =
    isVestibulinhoTrack(data.goalTrackId) ||
    (mode === "simulado" &&
      (institutionForTrack(selection.trackId) !== null || selection.trackId === "enem"));
  const pool = filterByLanguageChoice(
    // Empirical re-tiering feeds the Fixação/Dia/Revisar/Desafie-se
    // quotas; Simulado keeps stored difficulty (exam-like mix).
    (mode === "simulado"
      ? data.practice.questions
      : applyEmpiricalDifficulty(data.practice.questions, data.empiricalDifficultyByQuestionId)
    )
      // Quarantine merged/corrupt extractions already saved on
      // the device (ETEC Q05-Q14 mega-question): never drawn again.
      .filter(
        (q) =>
          !isMergedQuestion(q.prompt, q.type === "multiple_choice" ? q.payload.options : undefined),
      )
      // Primeira vitória warm-up is not exam material: Desafie-se
      // and Simulado draw (and group-expand) without it. Other
      // modes may still draw it as ordinary easy practice.
      .filter((q) => (mode === "challenge" || mode === "simulado" ? !isStarterContent(q) : true))
      // By reconciled tier, not a provider list (audit
      // 2026-12-24): OpenTDB and any unknown unofficial bank are
      // blocked too, whatever tier the row claims.
      .filter((q) => !unofficialPoolBlocked || !isUnofficialQuestion(q))
      // Structurally ungradeable / broken-figure rows never draw.
      .filter((q) => isDrawablePoolQuestion(q))
      .map((q) => ({
        ...q,
        subjectName: subjectName.get(q.subjectId) ?? null,
        topicName: q.topicId ? (topicName.get(q.topicId) ?? null) : null,
      })),
    selection.language ?? null,
  ) as Question[];
  return pool;
}

function drawForMode(
  data: PracticeModesData,
  mode: PracticeMode,
  selection: ModeSelection,
  seed: string,
): { questions: Question[]; discriminationIds: string[] } {
  const pool = eligiblePool(data, mode, selection);
  // Slice 4 difficulty calibration: order draws toward the mode's
  // target success band for this student (banca priors + Elo).
  const band = modeSuccessBand(mode);
  const calibration = band
    ? {
        successScore: (question: Question) => expectedSuccess(data.eloRatings, question),
        bandCenter: band.center,
      }
    : {};
  switch (mode) {
    case "fixation": {
      if (!selection.subjectId) return { questions: [], discriminationIds: [] };
      const discriminationIds = discriminationSet(pool, {
        pairs: data.confusablePairs.filter((pair) =>
          pool.some((q) => q.subjectId === selection.subjectId && q.topicId === pair.topicA),
        ),
        excludeIds: data.recentIds,
        seed,
      }).map((q) => q.id);
      // Vestibulinho Fixação: own banca before similar pool and
      // unseen before seen inside the local draw too (the fill
      // assignment already ordered candidates that way; the
      // redraw used to shuffle it away).
      const institution = institutionForTrack(selection.trackId ?? data.goalTrackId);
      const scopedPool = selection.topicId
        ? pool.filter((q) =>
            moduleTopicIds(data.practice.topics, selection.topicId!).has(q.topicId ?? ""),
          )
        : pool;
      const questions = expandDrawToGroups(
        drawFixation(scopedPool, selection.subjectId, seed, {
          count: targetCountFor(mode, selection.count),
          ...calibration,
          discriminationIds,
          priorityOf: institution
            ? (question) => bancaPriority(institution, question.banca)
            : undefined,
          lastSeenAtById: data.lastSeenAtByQuestionId,
        }),
        scopedPool,
        targetCountFor(mode, selection.count),
      );
      return {
        questions,
        discriminationIds: questions
          .map((q) => q.id)
          .filter((id) => discriminationIds.includes(id)),
      };
    }
    case "review": {
      const questions = expandDrawToGroups(
        drawReview(
          pool,
          {
            seenSubjectIds: data.seenSubjectIds,
            wrongBeforeIds: data.wrongBeforeIds,
            recentIds: data.recentIds,
            priorityIds: data.priorityIds,
            discriminationIds: data.discriminationIds,
            ...calibration,
            // Unified history: unseen before seen-not-recent,
            // due wrong returns still lead (intentional return).
            lastSeenAtById: data.lastSeenAtByQuestionId,
          },
          seed,
        ),
        pool,
        REVIEW_MAX,
      );
      return {
        questions,
        discriminationIds: questions
          .map((q) => q.id)
          .filter((id) => data.discriminationIds.includes(id)),
      };
    }
    case "challenge": {
      if (!selection.topicId) return { questions: [], discriminationIds: [] };
      const topicIds = moduleTopicIds(data.practice.topics, selection.topicId);
      return {
        questions: drawChallenge(pool, topicIds, targetCountFor(mode, selection.count), seed, {
          ...calibration,
          lastSeenAtById: data.lastSeenAtByQuestionId,
        }),
        discriminationIds: [],
      };
    }
    case "simulado": {
      const track = data.tracks.find((entry) => entry.track.id === selection.trackId);
      if (!track) return { questions: [], discriminationIds: [] };
      const institution = institutionForTrack(selection.trackId);
      const count = institution
        ? institution.format.questions
        : targetCountFor(mode, selection.count);
      // Slice 8: the institution's per-subject distribution and
      // own-banca-first priority restrict the draw; redação has no
      // objective questions and never enters the pool draw.
      const subjectCaps = institution
        ? new Map(
            Object.entries(institution.format.distribution)
              .map(
                ([catalogId, cap]) => [track.profileSubjectIdByCatalogId[catalogId], cap] as const,
              )
              .filter((entry): entry is [string, number] => Boolean(entry[0])),
          )
        : undefined;
      return {
        // Group expansion can pull extra pool rows in; the final
        // dedup guarantees no id/stem repeat and the exact format
        // count (ETEC 50) whatever expansion added.
        questions: dedupSimuladoQuestions(
          expandDrawToGroups(
            drawSimulado(
              pool.filter((q) => q.type !== "essay"),
              track.profileSubjectIds,
              count,
              seed,
              institution
                ? {
                    subjectCaps,
                    // Own banca, then similar pool, then other;
                    // inside each tier official before AI.
                    priorityOf: (question) =>
                      bancaPriority(institution, question.banca) * 4 +
                      provenanceRank(question) +
                      weakAiDistractorTier(question) * 0.5,
                    lastSeenAtById: data.lastSeenAtByQuestionId,
                  }
                : {
                    priorityOf: (question) =>
                      provenanceRank(question) +
                      officialSubRank(question) +
                      weakAiDistractorTier(question) * 0.5,
                    lastSeenAtById: data.lastSeenAtByQuestionId,
                  },
            ),
            pool,
            count,
          ),
          count,
        ),
        discriminationIds: [],
      };
    }
    case "daily": {
      const subjectIds =
        data.seenSubjectIds.size > 0
          ? data.seenSubjectIds
          : new Set(data.practice.subjects.map((subject) => subject.id));
      return {
        questions: drawDaily(pool, subjectIds, data.todayKey, data.practice.profileId, {
          ...calibration,
          // Yesterday's five (and any older exposure) draw after
          // unseen questions; today's planned set is served
          // unchanged by the caller, never redrawn against itself.
          lastSeenAtById: data.lastSeenAtByQuestionId,
        }),
        discriminationIds: [],
      };
    }
  }
}

function needFor(
  data: PracticeModesData,
  subjectId: string,
  difficulty: Difficulty | "any",
  count: number,
  topicId: string | null = null,
  keyword: string | null = null,
): FillNeed | null {
  const subject = data.practice.subjects.find((entry) => entry.id === subjectId);
  if (!subject || count <= 0) return null;
  const catalogSubject = catalogSubjectForProfile(subject, data.practice.topics, data.goalTrackId);
  const topic = topicId
    ? (data.practice.topics.find((entry) => entry.id === topicId) ?? null)
    : null;
  return {
    subjectId,
    subjectName: subject.name,
    topicId,
    topicName: topic?.name ?? null,
    difficulty,
    count,
    enemDiscipline: catalogSubject?.enemDiscipline ?? null,
    catalogSubjectId: catalogSubject?.id ?? null,
    keyword,
  };
}

/**
 * Questions the student has already seen (answered, exposed in a
 * prepared session, or in a planned daily set; stem-expanded at
 * load time, so duplicate copies share history). A drawn repeat
 * means the fresh local pool could not fill the mode: preparation
 * fetches new questions instead of reshuffling repeats, and only
 * refills with seen ones when sources cannot supply fresh ones.
 */
function seenQuestionIds(data: PracticeModesData): ReadonlySet<string> {
  return new Set(data.lastSeenAtByQuestionId.keys());
}

/**
 * Intentional returns exempt from novelty replacement: due wrong
 * answers and the Slice 4 discrimination/priority sets in
 * Revisar (spaced return is their purpose), and the
 * discrimination items swapped into Fixação. Today's planned
 * Questões do dia never reaches the fill trigger (served
 * unchanged), so daily needs no exemption here.
 */
function noveltyExemptIds(
  data: PracticeModesData,
  mode: PracticeMode,
  discriminationIds: readonly string[],
): ReadonlySet<string> {
  switch (mode) {
    case "review":
      return new Set([...data.wrongBeforeIds, ...data.priorityIds, ...data.discriminationIds]);
    case "fixation":
      return new Set(discriminationIds);
    default:
      return new Set();
  }
}

/**
 * Profile subject ids adjacent to the chosen Fixação subject
 * (catalog adjacency resolved against the profile's subjects,
 * same goal-track disambiguation as fill needs).
 */
function adjacentProfileSubjectIds(data: PracticeModesData, subjectId: string): string[] {
  const subject = data.practice.subjects.find((entry) => entry.id === subjectId);
  if (!subject) return [];
  const catalog = catalogSubjectForProfile(subject, data.practice.topics, data.goalTrackId);
  const adjacentCatalog = new Set(adjacentCatalogSubjects(catalog?.id ?? null));
  if (adjacentCatalog.size === 0) return [];
  return data.practice.subjects
    .filter((entry) => entry.id !== subjectId)
    .filter((entry) => {
      const entryCatalog = catalogSubjectForProfile(entry, data.practice.topics, data.goalTrackId);
      return entryCatalog !== null && adjacentCatalog.has(entryCatalog.id);
    })
    .map((entry) => entry.id);
}

/**
 * What is missing, expressed as fill needs per subject/difficulty.
 * Novelty (part A): only fresh-or-exempt drawn questions count as
 * "have" in every mode, so a full-but-repeating session asks the
 * sources for replacements exactly like a short session asks for
 * completions. Needs then flow through the unchanged official-
 * first, track-restricted fill chain.
 */
function fillNeeds(
  data: PracticeModesData,
  mode: PracticeMode,
  selection: ModeSelection,
  drawn: Question[],
  exemptIds: ReadonlySet<string> = new Set(),
): FillNeed[] {
  const needs: FillNeed[] = [];
  const push = (need: FillNeed | null) => {
    if (need) needs.push(need);
  };
  const seenIds = seenQuestionIds(data);
  const repeats = noveltyRepeats(drawn, seenIds, exemptIds);
  const repeatIds = new Set(repeats.map((q) => q.id));
  const fresh = drawn.filter((q) => !repeatIds.has(q.id));
  switch (mode) {
    case "fixation": {
      if (!selection.subjectId) break;
      // Needs are capped at the open slots (quota deficit alone
      // overstates them after easy substitution) and the hard slot
      // relaxes to medium for vestibulinho goals, whose official
      // pool is easy-tier and can never satisfy 5/4/1. Planning
      // from the fresh subset makes repeats open replacement
      // slots on top of any shortfall.
      const relaxHard = isVestibulinhoTrack(selection.trackId ?? data.goalTrackId);
      for (const planned of planFixationNeeds(fresh, { relaxHard, count: selection.count })) {
        push(
          needFor(
            data,
            selection.subjectId,
            planned.difficulty,
            planned.count,
            selection.topicId ?? null,
            selection.keyword ?? null,
          ),
        );
      }
      break;
    }
    case "daily": {
      // Fresh-only deficit: a repeat opens a replacement slot in
      // its own subject/difficulty (variety shape preserved);
      // pure shortfall rotates across seen subjects as before.
      const deficit = quotaDeficit(fresh, DAILY_QUOTA);
      const subjects = [...data.seenSubjectIds];
      const fallback = data.practice.subjects.map((subject) => subject.id);
      const rotation = subjects.length > 0 ? subjects : fallback;
      const repeatSubjectsByDifficulty: Record<Difficulty, string[]> = {
        easy: [],
        medium: [],
        hard: [],
      };
      for (const repeat of repeats) {
        repeatSubjectsByDifficulty[repeat.difficulty].push(repeat.subjectId);
      }
      let index = 0;
      for (const difficulty of ["easy", "medium"] as Difficulty[]) {
        for (let i = 0; i < deficit[difficulty] && rotation.length > 0; i++) {
          const subjectId =
            repeatSubjectsByDifficulty[difficulty].shift() ?? rotation[index % rotation.length]!;
          push(needFor(data, subjectId, difficulty, 1));
          index += 1;
        }
      }
      break;
    }
    case "challenge": {
      const module = data.modules.find((entry) => entry.topicId === selection.topicId);
      if (!module) break;
      // Fresh-only count: repeats open replacement slots inside
      // the same module (topic restriction unchanged).
      const missing = targetCountFor(mode, selection.count) - fresh.length;
      push(needFor(data, module.subjectId, "hard", missing, module.topicId, module.topicName));
      break;
    }
    case "review": {
      const subjects = [...data.seenSubjectIds];
      if (subjects.length === 0) break;
      // Replacement needs match each repeat's subject/difficulty;
      // a genuinely short draw (below the 15-question floor the
      // session accepts as-is) adds the usual distributed
      // shortfall needs on top.
      for (const group of groupNoveltyReplacements(repeats)) {
        push(needFor(data, group.subjectId, group.difficulty, group.count));
      }
      const shortfall = drawn.length >= 15 ? 0 : REVIEW_MAX - drawn.length;
      if (shortfall > 0) {
        const perSubject = Math.ceil(shortfall / subjects.length);
        for (const subjectId of subjects) {
          push(needFor(data, subjectId, "any", perSubject));
        }
      }
      break;
    }
    case "simulado": {
      const track = data.tracks.find((entry) => entry.track.id === selection.trackId);
      if (!track) break;
      const institution = institutionForTrack(selection.trackId);
      const count = institution
        ? institution.format.questions
        : targetCountFor(mode, selection.count);
      const quota = simuladoQuota(count);
      const deficit = quotaDeficit(fresh, quota);
      // Largest difficulty deficit drives AI; ENEM fills "any/medium".
      const subjects = track.profileSubjectIds;
      if (subjects.length === 0) break;
      const share = Math.ceil(count / subjects.length);
      // Fresh-fill needs: only unseen drawn questions count as
      // "have", so a full-but-repeating simulado still asks the
      // sources for new questions per subject (own banca first,
      // similar pool labeled in the composition counts).
      for (const subjectId of subjects) {
        const have = drawn.filter((q) => q.subjectId === subjectId && !seenIds.has(q.id)).length;
        // Slice 8: fill needs follow the institution distribution
        // (redação needs no objective fill), not an equal share.
        const catalogId = Object.entries(track.profileSubjectIdByCatalogId).find(
          ([, profileId]) => profileId === subjectId,
        )?.[0];
        const wanted = institution
          ? catalogId
            ? (institution.format.distribution[catalogId] ?? 0)
            : 0
          : share;
        const missing = Math.max(0, wanted - have);
        if (missing === 0) continue;
        const need = needFor(data, subjectId, "any", missing);
        if (need) {
          need.aiDifficulty =
            deficit.hard > 0 && deficit.hard >= deficit.easy
              ? "hard"
              : deficit.easy > deficit.medium
                ? "easy"
                : "medium";
        }
        push(need);
      }
      break;
    }
  }
  return needs;
}

/** OpenTDB category per catalog subject (English questions). */
const OPENTDB_CATEGORY: Record<string, number> = {
  matematica: 19,
  "matematica-ef": 19,
  fisica: 17,
  quimica: 17,
  biologia: 17,
  "ciencias-ef": 17,
  historia: 23,
  "historia-ef": 23,
  geografia: 22,
  "geografia-ef": 22,
  informatica: 18,
  artes: 25,
  portugues: 10,
  literatura: 10,
};

function isEnglishSubject(need: FillNeed): boolean {
  return (
    need.catalogSubjectId === "ingles" ||
    need.catalogSubjectId === "ingles-ef" ||
    normalizeSearchText(need.subjectName).includes("ingles") ||
    normalizeSearchText(need.subjectName).includes("english")
  );
}

/**
 * Prepare a session: draw from the bank, fill keylessly when short,
 * redraw. Progress is reported honestly ("Preparando suas
 * questões..."); partial sessions start with what exists.
 */
export async function prepareSession(
  mode: PracticeMode,
  selection: ModeSelection,
  locale: Locale,
  onProgress?: (progress: PrepareProgress) => void,
  options?: { signal?: AbortSignal; totalTimeoutMs?: number },
): Promise<PreparedSession> {
  const token = captureProfileToken();
  // M4: one total budget + profile-switch/exit cancellation for
  // the whole fill chain (expanded → ENEM → OpenTDB → AI). On
  // expiry the session starts partial with what was banked;
  // cancellation throws typed `cancelled` for the UI to go home.
  const operation = startNetworkOperation({
    // Fixação is a 10-question session: its watchdog is tighter
    // than the generic prepare budget so a thin pool (ETEC
    // vestibulinho) ends in questions/partial/empty quickly
    // instead of spinning through every source leg.
    totalMs:
      options?.totalTimeoutMs ??
      (mode === "fixation" ? FIXATION_PREPARE_BUDGET_MS : NETWORK_BUDGETS.practicePrepare),
    token,
    parentSignal: options?.signal,
  });
  try {
    return await prepareSessionWithinBudget(mode, selection, locale, onProgress, operation);
  } finally {
    operation.dispose();
  }
}

async function prepareSessionWithinBudget(
  mode: PracticeMode,
  selection: ModeSelection,
  locale: Locale,
  onProgress: ((progress: PrepareProgress) => void) | undefined,
  operation: ReturnType<typeof startNetworkOperation>,
): Promise<PreparedSession> {
  const token = operation.token;
  const throwIfCancelled = () => {
    if (operation.deadline.reason() === "parent") {
      const error = new Error("Session preparation cancelled");
      (error as { code?: string }).code = "cancelled";
      throw error;
    }
  };
  let target = targetCountFor(mode, selection.count);
  const seed = `${mode}:${Date.now()}`;
  let data = await loadPracticeModesData(locale, token);
  throwIfCancelled();
  if (!data) {
    return {
      mode,
      questions: [],
      targetCount: target,
      partial: true,
      filledCount: 0,
      timeLimitSeconds: null,
      dateKey: null,
    };
  }

  // Questões do dia: a planned set for today wins, so the same five
  // stay all day even if the pool grows later.
  if (mode === "daily") {
    const planned = data.dailyRecords[data.todayKey]?.questionIds ?? [];
    // Planned ids re-validate through the same eligibility +
    // dedup + AI-cap gates as a fresh draw (audit 2026-12-24): a
    // question merged/flagged/reclassified since planning, a
    // duplicate id, or an AI-heavy set must not bypass them. A
    // still-valid set is served unchanged (same five all day).
    const eligibleById = new Map(eligiblePool(data, mode, selection).map((q) => [q.id, q]));
    const plannedQuestions = trimAiShare(
      dedupPool(planned.map((id) => eligibleById.get(id)).filter((q): q is Question => Boolean(q)))
        .pool,
      target,
    );
    if (plannedQuestions.length >= Math.min(5, planned.length) && planned.length > 0) {
      // Same five all day is intentional, never a novelty-fill
      // trigger; still record the exposure so tomorrow's draw
      // treats them as seen yesterday.
      await recordSessionExposure(plannedQuestions, token);
      throwIfCancelled();
      return {
        mode,
        questions: plannedQuestions,
        composition: sessionComposition(plannedQuestions),
        targetCount: target,
        partial: plannedQuestions.length < target,
        filledCount: 0,
        timeLimitSeconds: null,
        dateKey: data.todayKey,
      };
    }
  }

  // Slice 8: a vestibulinho simulado always uses the
  // institution's real format count, whatever the UI passed.
  const institution: VestibulinhoInstitution | null =
    mode === "simulado" ? institutionForTrack(selection.trackId) : null;
  if (institution) target = institution.format.questions;
  // Fill restriction follows the simulado track, else the chosen
  // goal: a vestibulinho student's Fixação/Dia/Revisar/Desafie-se
  // fills stay at fundamental level too.
  const effectiveTrackId = selection.trackId ?? data.goalTrackId;
  const vestibulinhoFill = isVestibulinhoTrack(effectiveTrackId);

  let drawResult = drawForMode(data, mode, selection, seed);
  let drawn = drawResult.questions;
  const effectiveTarget = mode === "review" && drawn.length >= 15 ? drawn.length : target;
  onProgress?.({ phase: "pool", have: drawn.length, target: effectiveTarget });
  let filledCount = 0;
  /* Bank-first check (Gabriel, 2026-12-23): snapshot the local
     bank for the Fixação subject BEFORE any extraction —
     checked (all banked under the subject), present (usable:
     eligible + deduped), missing (open slots extraction may
     fill). Only the missing are extracted below, and every
     created question is recorded for the per-institution
     checked/present/new report on the prepared session. */
  const fixationSubjectId = mode === "fixation" ? (selection.subjectId ?? null) : null;
  const bankChecked = fixationSubjectId
    ? data.practice.questions.filter((q) => q.subjectId === fixationSubjectId).length
    : 0;
  const bankPresent = fixationSubjectId
    ? dedupPool(
        eligiblePool(data, mode, selection).filter((q) => q.subjectId === fixationSubjectId),
      ).pool
    : [];
  // Missing counts novelty replacement slots too: a full session
  // of repeats still extracts the fresh questions it lacks.
  const exemptIds = noveltyExemptIds(data, mode, drawResult.discriminationIds);
  const drawnRepeats = noveltyRepeats(drawn, seenQuestionIds(data), exemptIds);
  const bankMissing = fixationSubjectId
    ? Math.max(0, target - (drawn.length - drawnRepeats.length))
    : 0;
  const bankAdded: { banca: string | null }[] = [];
  const recordCreated = (questions: readonly Question[], replaced: number) => {
    // Replaced copies keep a banked id: they are not new. Which
    // saved rows were replacements is not reported per row, so
    // trim that many from the tail — the total stays exact and
    // per-institution attribution is off by at most the (rare)
    // replacement count.
    const created = questions.slice(0, Math.max(0, questions.length - replaced));
    for (const question of created) bankAdded.push({ banca: question.banca ?? null });
  };

  // Reported-question replacements queue into the same fill.
  const replacementQueue = await loadReplacementQueue();
  // Slice 3 data saver: Wi-Fi-only fills skip the network chain;
  // the embedded-seed leg below still fills offline (Gabriel,
  // 2026-12-24: the bank ships in the app, Praticar must see it).
  const fillBlocked = await isNetworkFillBlocked();
  // Novelty fill trigger, every mode (part A; previously
  // simulado-only): a session built from already-seen questions
  // is not "ready" — fetch fresh ones (seed/expanded sources
  // exclude everything banked, so arrivals are unseen) and
  // redraw. Intentional returns are exempt (exemptIds above).
  // Seen questions refill oldest-first only if the sources cannot
  // supply fresh ones, and offline/data-saver starts from the
  // local oldest-seen refill after the embedded-seed leg.
  const noveltyRepeatCount = drawnRepeats.length;
  /* AI share cap: banked AI beyond the cap also triggers the
     official fill (replacement needs below), even when the quota
     is already full — otherwise a full AI-heavy local bank would
     never fetch official questions and AI share would only grow. */
  const aiExcess = Math.max(
    0,
    drawn.filter((q) => isAiQuestion(q)).length - aiShareCap(effectiveTarget),
  );
  if (
    drawn.length < effectiveTarget ||
    replacementQueue.length > 0 ||
    noveltyRepeatCount > 0 ||
    aiExcess > 0
  ) {
    const needs = fillNeeds(data, mode, selection, drawn, exemptIds);
    if (aiExcess > 0) {
      const excessAi = drawn.filter((q) => isAiQuestion(q)).slice(-aiExcess);
      for (const question of excessAi) {
        const need = needFor(data, question.subjectId, question.difficulty, 1, question.topicId);
        if (need) needs.push(need);
      }
    }
    const queueNeeds: { need: FillNeed; entry: ReplacementNeed }[] = [];
    for (const entry of replacementQueue.slice(0, 3)) {
      const need = needFor(data, entry.subjectId, entry.difficulty, 1, entry.topicId);
      if (need) {
        needs.push(need);
        queueNeeds.push({ need, entry });
      }
    }
    const flagged = await loadFlaggedDedupKeys();
    const existingPrompts = new Set([
      ...data.practice.questions.map((q) => normalizeSearchText(q.prompt)),
      ...flagged.prompts,
    ]);
    // Seed selection compares compact prompt hashes (the seed no
    // longer retains a normalized copy of every stem).
    const existingPromptHashes = new Set([...existingPrompts].map(seedCountKey));
    const noteExistingPrompt = (item: { prompt: string; promptHash?: string }) => {
      const normalized = normalizeSearchText(item.prompt);
      existingPrompts.add(normalized);
      existingPromptHashes.add(item.promptHash ?? seedCountKey(normalized));
    };
    const bankedExternalIds = new Set([
      ...existingExternalIds(data.practice.questions),
      ...flagged.externalIds,
    ]);

    /* Bank-first dedup accounting: a need closes only by the
       questions ACTUALLY saved. The save path blocks duplicates
       of banked questions (near-duplicates the fill-time
       exact-stem gate cannot see); decrementing by candidates
       sent used to close needs falsely, skip the remaining legs,
       and redraw a short session. */
    const saveIntoNeed = async (
      need: FillNeed,
      candidates: ReturnType<typeof seedCandidateToCandidate>[],
    ): Promise<void> => {
      if (candidates.length === 0) return;
      assertProfileTokenCurrent(token);
      const report = await saveQuestionCandidatesWithReport(candidates, {
        subjectId: need.subjectId,
        subjectName: need.subjectName,
        topicId: need.topicId,
        topicName: need.topicName,
      });
      filledCount += report.questions.length;
      recordCreated(report.questions, report.replaced);
      need.count = Math.max(0, need.count - report.questions.length);
      for (const candidate of candidates) {
        noteExistingPrompt(candidate);
        bankedExternalIds.add(candidate.externalId);
      }
    };
    const saveAssignment = async (
      assignment: ReturnType<typeof assignExpandedCandidates>,
      cacheSurplus: boolean,
    ): Promise<void> => {
      for (const [needIndex, candidates] of assignment.perNeed) {
        await saveIntoNeed(needs[needIndex]!, candidates);
      }
      if (mode === "fixation") {
        /* Only the missing are extracted: surplus is a dedup
           reserve, saved solely into needs still open after the
           assigned saves; the rest is dropped, never banked as
           cache surplus. */
        const reserve = assignment.surplus.flatMap((surplus) => surplus.candidates);
        let cursor = 0;
        for (const need of needs) {
          while (need.count > 0 && cursor < reserve.length) {
            const slice = reserve.slice(cursor, cursor + need.count);
            cursor += slice.length;
            await saveIntoNeed(need, slice);
          }
        }
      } else if (cacheSurplus) {
        for (const surplus of assignment.surplus) {
          const need = needs[surplus.needIndex]!;
          if (surplus.candidates.length === 0) continue;
          // Cache under the subject (never the module topic), so
          // repeat sessions draw locally and offline.
          assertProfileTokenCurrent(token);
          const report = await saveQuestionCandidatesWithReport(surplus.candidates, {
            subjectId: need.subjectId,
            subjectName: need.subjectName,
            topicId: null,
            topicName: null,
          });
          filledCount += report.questions.length;
          recordCreated(report.questions, report.replaced);
          for (const candidate of surplus.candidates) {
            noteExistingPrompt(candidate);
            bankedExternalIds.add(candidate.externalId);
          }
        }
      }
    };

    /* Novelty: a seed candidate whose stem was already exposed
       (e.g. practiced, then deleted from the bank) is not fresh
       and must not close a replacement need as if new. Banked
       copies are already excluded by external id/prompt above. */
    const exposedStemHashes = new Set(Object.keys(data.exposureRegistry.byStemHash));
    const dropExposedCandidates = <T extends { prompt: string }>(candidates: T[]): T[] =>
      exposedStemHashes.size === 0
        ? candidates
        : candidates.filter(
            (candidate) => !exposedStemHashes.has(questionStemExposureHash(candidate.prompt)),
          );

    /* Embedded-seed leg (Gabriel, 2026-12-24): the gated bank
       ships in the app, so official seed questions fill BEFORE
       any network leg — same plan (banca pool, materia, formato),
       same assignment, same save path. Offline/data-saver safe;
       only assigned questions are saved, never surplus, so the
       local bank grows by what the student actually practices. */
    const runSeedPlan = async (plan: ReturnType<typeof planExpandedQueries>[number]) => {
      throwIfCancelled();
      onProgress?.({ phase: "expanded", have: drawn.length + filledCount, target });
      try {
        const candidates = dropExposedCandidates(
          selectSeedCandidates(await loadSeedFillCandidates(), needs, plan, {
            excludeExternalIds: bankedExternalIds,
            excludePromptHashes: existingPromptHashes,
            normalizePrompt: normalizeSearchText,
          }),
        );
        if (candidates.length === 0) return;
        await saveAssignment(assignExpandedCandidates(candidates, needs, plan), false);
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure("practice_fill_seed_failed", error);
        /* best-effort: network legs / partial below */
      }
    };

    /* Expanded-bank leg runner, shared by the strict MC leg, the
       capped certo/errado fill and the last-resort relaxed legs:
       one provider search per plan, dedup against the bank +
       flagged, assignment to open needs, surplus cached only when
       the plan allows it (certo/errado and relaxed plans set
       surplusCap 0 so they cannot flood later local draws). */
    const runExpandedPlan = async (plan: ReturnType<typeof planExpandedQueries>[number]) => {
      if (operation.expired()) return;
      onProgress?.({ phase: "expanded", have: drawn.length + filledCount, target });
      try {
        const result = await raceWithOperation(
          searchQuestionsOnline(
            "expanded-bank",
            {
              count: plan.count,
              minCount: plan.minCount ?? null,
              bancas: plan.bancas,
              materia: plan.materia,
              keyword: plan.keyword,
              difficulty: plan.difficulty,
              formato: plan.formato,
              minYear: plan.minYear ?? null,
              minConfidence: plan.minConfidence ?? null,
              seed: plan.seed,
              excludeExternalIds: [...bankedExternalIds],
            },
            operation.signal,
            {
              totalTimeoutMs: Math.min(
                operation.remainingMs(),
                mode === "fixation" ? FIXATION_EXPANDED_CAP_MS : 100_000,
              ),
            },
          ),
          operation,
          mode === "fixation" ? FIXATION_EXPANDED_CAP_MS : 100_000,
        );
        const fresh = dedupQuestions(
          result.candidates,
          existingPrompts,
          plan.count,
          bankedExternalIds,
        );
        await saveAssignment(assignExpandedCandidates(fresh, needs, plan), true);
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure("practice_fill_expanded_failed", error);
        /* best-effort: next legs / partial below */
      }
    };
    const fillSeed = mode === "daily" ? `daily:${data.practice.profileId}:${data.todayKey}` : seed;

    /* 1) Expanded official bank, strict multiple-choice gates
       (keyless, widest pool). Fixação plans one targeted query
       per mapped materia (Ciências EF classification adjacency);
       stop as soon as needs close so a filled subject never pays
       for the sibling-materia queries. */
    const expandedPlans = planExpandedQueries(mode, needs, {
      trackId: effectiveTrackId,
      seed: fillSeed,
    });
    for (const plan of expandedPlans) {
      if (!needs.some((need) => need.count > 0)) break;
      await runSeedPlan(plan);
    }
    if (!fillBlocked) {
      for (const plan of expandedPlans) {
        if (!needs.some((need) => need.count > 0)) break;
        await runExpandedPlan(plan);
      }
    }

    /* 1b) Certo/errado capped fill (audit 2026-12-23): only when
       the strict MC leg left needs open, only vestibulares
       (UnB+PAS UnB) / ensino-medio (PAS UnB seriado only), at most
       20% of the session counting certo/errado already drawn.
       Never vestibulinho, ENEM simulado core or concursos. */
    if (needs.some((need) => need.count > 0)) {
      const certoPlan = planCertoErradoQuery(mode, needs, {
        trackId: effectiveTrackId,
        seed: fillSeed,
        targetCount: effectiveTarget,
        alreadyDrawnCertoErrado: drawn.filter((q) => isCertoErradoQuestion(q)).length,
      });
      if (certoPlan) {
        await runSeedPlan(certoPlan);
        if (!fillBlocked && needs.some((need) => need.count > 0)) {
          await runExpandedPlan(certoPlan);
        }
      }
    }

    /* 2) ENEM (official, keyless) for medium/any needs still open.
       Slice 8: never for vestibulinho fills — ENEM is ensino-médio
       level; the expanded vestibulinho pool + AI last resort are
       the honest sources at fundamental level. */
    const enemNeeds =
      vestibulinhoFill || fillBlocked
        ? []
        : needs.filter(
            (need) =>
              need.count > 0 &&
              need.enemDiscipline &&
              (need.difficulty === "medium" || need.difficulty === "any"),
          );
    const disciplines = [...new Set(enemNeeds.map((need) => need.enemDiscipline!))];
    let enemCalls = 0;
    for (const discipline of disciplines) {
      if (enemCalls >= MAX_ENEM_CALLS || operation.expired()) break;
      const disciplineNeeds = enemNeeds.filter((need) => need.enemDiscipline === discipline);
      const wanted = disciplineNeeds.reduce((sum, need) => sum + need.count, 0);
      onProgress?.({ phase: "enem", have: drawn.length + filledCount, target });
      try {
        const keyword = disciplineNeeds.find((need) => need.keyword)?.keyword ?? null;
        const year =
          ENEM_YEARS[
            Math.abs(
              [...`${discipline}:${data.todayKey}`].reduce(
                (hash, char) => (hash * 31 + char.charCodeAt(0)) | 0,
                0,
              ),
            ) % ENEM_YEARS.length
          ]!;
        let candidates: Awaited<ReturnType<typeof searchQuestionsOnline>>["candidates"] = [];
        const attempts: (string | null)[] = keyword ? [keyword, null] : [null];
        for (const attempt of attempts) {
          if (enemCalls >= MAX_ENEM_CALLS) break;
          enemCalls += 1;
          const result = await raceWithOperation(
            searchQuestionsOnline(
              "enem",
              {
                count: Math.min(20, Math.max(wanted * 2, wanted)),
                year,
                discipline,
                keyword: attempt,
              },
              operation.signal,
              { totalTimeoutMs: Math.min(operation.remainingMs(), 30_000) },
            ),
            operation,
            30_000,
          );
          candidates = result.candidates;
          if (candidates.length > 0) break;
        }
        const picked = dedupQuestions(candidates, existingPrompts, wanted, bankedExternalIds);
        for (const candidate of picked) {
          noteExistingPrompt(candidate);
        }
        // Distribute across the discipline's needs in order.
        let cursor = 0;
        for (const need of disciplineNeeds) {
          const slice = picked.slice(cursor, cursor + need.count);
          cursor += slice.length;
          if (slice.length === 0) continue;
          assertProfileTokenCurrent(token);
          const report = await saveQuestionCandidatesWithReport(slice, {
            subjectId: need.subjectId,
            subjectName: need.subjectName,
            topicId: need.topicId,
            topicName: need.topicName,
          });
          filledCount += report.questions.length;
          recordCreated(report.questions, report.replaced);
          // Only actually-saved questions close the need (dedup
          // can block candidates already in the bank).
          need.count = Math.max(0, need.count - report.questions.length);
        }
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure("practice_fill_enem_failed", error);
        /* best-effort: AI/partial below */
      }
    }

    /* 2b) Last-resort gate relaxation (audit 2026-12-23): final
       official legs before unofficial/OpenTDB/AI, only while needs
       remain after strict MC + certo/errado cap + ENEM. Year
       >=2000 first (confidence still >=80), then confidence >=70
       (year still >=2005) — one gate at a time, never the default,
       every admitted row provenance-labeled, no surplus cached. */
    for (const plan of fillBlocked
      ? []
      : planLastResortExpandedQueries(mode, needs, {
          trackId: effectiveTrackId,
          seed: fillSeed,
        })) {
      if (!needs.some((need) => need.count > 0)) break;
      await runExpandedPlan(plan);
    }

    /* 3) Unofficial banks (Gabriel, 2026-12-23): MMMLU (MIT),
       OAB/FGV and POSCOMP (Tier B, rights stay with the banca),
       The Trivia API (CC BY-NC, inglês/atualidades only). After
       every official leg, before OpenTDB/AI; labeled "Não oficial
       · {source}" everywhere; dedup vs official in the save path
       (official copy wins). planUnofficialFill enforces the track
       guards: never vestibulinho, never ENEM-simulado core. */
    const unofficialPlans = planUnofficialFill(mode, needs, { trackId: effectiveTrackId });
    let unofficialCalls = 0;
    for (const plan of unofficialPlans) {
      const planNeeds = plan.needIndexes
        .map((index) => needs[index]!)
        .filter((need) => need.count > 0);
      const wanted = planNeeds.reduce((sum, need) => sum + need.count, 0);
      if (wanted <= 0) continue;
      /* Unofficial seed first (offline-safe, labeled, never
         vestibulinho/ENEM core — planUnofficialFill guards);
         only assigned questions are saved, no surplus. */
      throwIfCancelled();
      onProgress?.({ phase: "unofficial", have: drawn.length + filledCount, target });
      try {
        const seedPicked = dropExposedCandidates(
          selectUnofficialSeedCandidates(await loadSeedFillCandidates(), plan, {
            excludeExternalIds: bankedExternalIds,
            excludePromptHashes: existingPromptHashes,
            normalizePrompt: normalizeSearchText,
            seed,
          }),
        );
        const rankedSeed = [...seedPicked].sort((a, b) => {
          const rank = (candidate: (typeof seedPicked)[number]) =>
            planNeeds.some(
              (need) => need.difficulty === "any" || need.difficulty === candidate.difficulty,
            )
              ? 0
              : 1;
          return rank(a) - rank(b);
        });
        let seedCursor = 0;
        for (const need of planNeeds) {
          const slice = rankedSeed.slice(seedCursor, seedCursor + need.count);
          seedCursor += slice.length;
          await saveIntoNeed(need, slice);
        }
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure("practice_fill_seed_unofficial_failed", error);
      }
      if (fillBlocked || unofficialCalls >= MAX_UNOFFICIAL_CALLS || operation.expired()) {
        continue;
      }
      const wantedAfterSeed = planNeeds.reduce((sum, need) => sum + Math.max(0, need.count), 0);
      if (wantedAfterSeed <= 0) continue;
      onProgress?.({ phase: "unofficial", have: drawn.length + filledCount, target });
      try {
        unofficialCalls += 1;
        const legCapMs = mode === "fixation" ? 25_000 : 45_000;
        const result = await raceWithOperation(
          searchQuestionsOnline(
            plan.providerId,
            {
              // Surplus stocks the local bank under the subject so
              // repeat sessions draw locally/offline (gap subjects
              // especially: informática, direito, administração).
              count: Math.min(40, wantedAfterSeed + 10),
              minCount: wantedAfterSeed,
              catalogSubjectId: plan.catalogSubjectId,
              difficulty: plan.difficulty,
              keyword: plan.keyword,
              seed,
              excludeExternalIds: [...bankedExternalIds],
            },
            operation.signal,
            { totalTimeoutMs: Math.min(operation.remainingMs(), legCapMs) },
          ),
          operation,
          legCapMs,
        );
        const picked = dedupQuestions(
          result.candidates,
          existingPrompts,
          wantedAfterSeed + 10,
          bankedExternalIds,
        );
        // Exact difficulty fills quotas first; the rest is surplus.
        const ranked = [...picked].sort((a, b) => {
          const rank = (candidate: (typeof picked)[number]) =>
            planNeeds.some(
              (need) => need.difficulty === "any" || need.difficulty === candidate.difficulty,
            )
              ? 0
              : 1;
          return rank(a) - rank(b);
        });
        let cursor = 0;
        for (const need of planNeeds) {
          const slice = ranked.slice(cursor, cursor + need.count);
          cursor += slice.length;
          if (slice.length === 0) continue;
          assertProfileTokenCurrent(token);
          const report = await saveQuestionCandidatesWithReport(slice, {
            subjectId: need.subjectId,
            subjectName: need.subjectName,
            topicId: need.topicId,
            topicName: need.topicName,
          });
          filledCount += report.questions.length;
          recordCreated(report.questions, report.replaced);
          // Only actually-saved questions close the need (dedup
          // can block candidates already in the bank).
          need.count = Math.max(0, need.count - report.questions.length);
          for (const candidate of slice) {
            noteExistingPrompt(candidate);
            bankedExternalIds.add(candidate.externalId);
          }
        }
        /* Bank-first: Fixação surplus is a dedup reserve for
           still-open needs only; other modes cache it locally. */
        const openCount = planNeeds.reduce((sum, need) => sum + Math.max(0, need.count), 0);
        const surplus = ranked.slice(cursor, cursor + (mode === "fixation" ? openCount : 10));
        if (surplus.length > 0 && planNeeds[0]) {
          assertProfileTokenCurrent(token);
          const report = await saveQuestionCandidatesWithReport(surplus, {
            subjectId: planNeeds[0].subjectId,
            subjectName: planNeeds[0].subjectName,
            topicId: null,
            topicName: null,
          });
          filledCount += report.questions.length;
          recordCreated(report.questions, report.replaced);
          if (mode === "fixation") {
            let savedLeft = report.questions.length;
            for (const need of planNeeds) {
              const close = Math.min(Math.max(0, need.count), savedLeft);
              need.count -= close;
              savedLeft -= close;
            }
          }
          for (const candidate of surplus) {
            noteExistingPrompt(candidate);
            bankedExternalIds.add(candidate.externalId);
          }
        }
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure(`practice_fill_${plan.providerId}_failed`, error);
        /* best-effort: OpenTDB/AI/partial below */
      }
    }

    /* 4) Open Trivia DB where relevant (English subject or en-US).
       Skipped for vestibulinho fills (English trivia is not
       EPCAR-style reading comprehension). */
    const tdbNeeds =
      vestibulinhoFill || fillBlocked
        ? []
        : needs.filter(
            (need) =>
              need.count > 0 &&
              (isEnglishSubject(need) ||
                (locale === "en-US" &&
                  need.topicId === null &&
                  need.catalogSubjectId !== null &&
                  OPENTDB_CATEGORY[need.catalogSubjectId] !== undefined)),
          );
    let tdbCalls = 0;
    for (const need of tdbNeeds) {
      if (tdbCalls >= MAX_OPENTDB_CALLS || operation.expired()) break;
      onProgress?.({ phase: "opentdb", have: drawn.length + filledCount, target });
      try {
        tdbCalls += 1;
        const result = await raceWithOperation(
          searchQuestionsOnline(
            "opentdb",
            {
              count: Math.min(20, need.count * 2),
              categoryId: need.catalogSubjectId
                ? (OPENTDB_CATEGORY[need.catalogSubjectId] ?? null)
                : null,
              difficulty: need.difficulty === "any" ? null : need.difficulty,
              questionType: "multiple_choice",
            },
            operation.signal,
            { totalTimeoutMs: Math.min(operation.remainingMs(), 20_000) },
          ),
          operation,
          20_000,
        );
        const picked = dedupQuestions(
          result.candidates,
          existingPrompts,
          need.count,
          bankedExternalIds,
        );
        for (const candidate of picked) {
          noteExistingPrompt(candidate);
        }
        if (picked.length > 0) {
          assertProfileTokenCurrent(token);
          const report = await saveQuestionCandidatesWithReport(picked, {
            subjectId: need.subjectId,
            subjectName: need.subjectName,
            topicId: need.topicId,
            topicName: need.topicName,
          });
          filledCount += report.questions.length;
          recordCreated(report.questions, report.replaced);
          need.count = Math.max(0, need.count - report.questions.length);
        }
      } catch (error) {
        throwIfCancelled();
        logBestEffortFailure("practice_fill_opentdb_failed", error);
        /* best-effort */
      }
    }

    /* 5) Keyless AI as a free plus, LAST resort only. Fixação:
       one capped generation, skipped when a usable partial exists
       that AI cannot complete, and skipped when the local bank's
       final top-up (difficulty-relaxed same subject, then
       adjacent subjects) can already complete the session —
       local official questions outrank generated ones. It DOES
       run at 9 in hand, where the single capped AI question is
       exactly the missing tenth. */
    const aiNeeds = needs.filter((need) => need.count > 0).sort((a, b) => b.count - a.count);
    /* AI share cap (10% of target): new AI generation may only top
       up to the cap counting AI already drawn; beyond that the
       session stays partial/honest instead of padding with AI. */
    let aiAllowance = aiFillAllowance(effectiveTarget, drawn.filter((q) => isAiQuestion(q)).length);
    const localTopUpCompletes =
      mode === "fixation" &&
      fixationSubjectId !== null &&
      drawn.length +
        fixationTopUpAvailable(
          drawn,
          eligiblePool(data, mode, selection),
          fixationSubjectId,
          adjacentProfileSubjectIds(data, fixationSubjectId),
          target,
        ) >=
        target;
    const fixationAiSkip =
      mode === "fixation" &&
      (localTopUpCompletes ||
        shouldSkipFixationAi(Math.min(target, drawn.length + filledCount), aiAllowance, target));
    /* Novelty-only fill of an already-full session never burns
       the AI chain: AI is the last resort for COMPLETING a
       session, not a novelty substitute for a seen official
       question (official-first ordering would keep the seen
       official question ahead of a fresh AI one anyway). The
       seed/official/unofficial legs above already hunted fresh
       replacements; repeats refill oldest-first. */
    const noveltyOnlyFill =
      drawn.length >= effectiveTarget && replacementQueue.length === 0 && aiExcess === 0;
    if (
      !fillBlocked &&
      aiNeeds.length > 0 &&
      !fixationAiSkip &&
      !noveltyOnlyFill &&
      aiAllowance > 0
    ) {
      const settings = await loadAiSettings();
      throwIfCancelled();
      const providerId = settings.providerId;
      const model = settings.models[providerId] ?? "";
      const maxAiCalls = mode === "fixation" ? FIXATION_AI_MAX_CALLS : MAX_AI_CALLS;
      let aiCalls = 0;
      for (const need of aiNeeds) {
        if (aiCalls >= maxAiCalls || operation.expired() || aiAllowance <= 0) break;
        if (!needs.some((entry) => entry.count > 0)) break;
        onProgress?.({ phase: "ai", have: drawn.length + filledCount, target });
        aiCalls += 1;
        try {
          const aiCapMs =
            mode === "fixation"
              ? Math.min(operation.remainingMs(), FIXATION_AI_CAP_MS)
              : operation.remainingMs();
          const outcome = await raceWithOperation(
            generateAiQuestions(
              providerId,
              model,
              {
                kind: "questions",
                subjectName: need.subjectName,
                topicName: need.topicName,
                difficulty:
                  need.difficulty === "any" ? (need.aiDifficulty ?? "medium") : need.difficulty,
                count: Math.min(10, need.count, aiAllowance),
                questionTypes: ["multiple_choice", "true_false"],
                locale,
              },
              operation.signal,
              { totalTimeoutMs: aiCapMs },
            ),
            operation,
            aiCapMs,
          );
          const picked = dedupQuestions(
            outcome.result.valid,
            existingPrompts,
            Math.min(10, aiAllowance),
          );
          for (const draft of picked) {
            noteExistingPrompt(draft);
          }
          if (picked.length > 0) {
            assertProfileTokenCurrent(token);
            const savedAi = await saveQuestionDrafts(
              picked,
              {
                subjectId: need.subjectId,
                subjectName: need.subjectName,
                topicId: need.topicId,
                topicName: need.topicName,
              },
              { providerId: outcome.providerId, model: outcome.model },
            );
            filledCount += savedAi;
            for (let i = 0; i < savedAi; i++) bankAdded.push({ banca: null });
            need.count = Math.max(0, need.count - savedAi);
            aiAllowance -= savedAi;
          }
        } catch (error) {
          throwIfCancelled();
          logBestEffortFailure("practice_fill_ai_failed", error);
          /* best-effort: partial session below */
        }
      }
    }

    const fulfilled = queueNeeds.filter(({ need }) => need.count <= 0).map(({ entry }) => entry);
    if (fulfilled.length > 0) {
      await consumeReplacementQueue(fulfilled).catch((error) =>
        logBestEffortFailure("quality_queue_consume_failed", error),
      );
    }
    if (filledCount > 0) {
      data = (await loadPracticeModesData(locale, token)) ?? data;
      drawResult = drawForMode(data, mode, selection, seed);
      drawn = drawResult.questions;
    }
  }

  /* Fixação fill guarantee, final local top-up: extraction has
     run (or was blocked offline/data-saver, or the budget spent
     itself — timeout is not cancellation, and the local bank
     needs no network). Difficulty-relaxed same-subject questions
     first, then adjacent subjects, both labeled; partial only
     when subject + adjacent pools are genuinely exhausted.
     Parent cancellation still throws and starts nothing. */
  throwIfCancelled();
  let fixationFill: PreparedSession["fixationFill"] = null;
  if (mode === "fixation" && fixationSubjectId) {
    if (drawn.length < target) {
      const institution = institutionForTrack(effectiveTrackId);
      const topUpPool = selection.topicId
        ? eligiblePool(data, mode, selection).filter((q) =>
            moduleTopicIds(data.practice.topics, selection.topicId!).has(q.topicId ?? ""),
          )
        : eligiblePool(data, mode, selection);
      const topUp = topUpFixation(
        drawn,
        topUpPool,
        fixationSubjectId,
        selection.topicId ? [] : adjacentProfileSubjectIds(data, fixationSubjectId),
        seed,
        {
          count: target,
          priorityOf: institution
            ? (question) => bancaPriority(institution, question.banca)
            : undefined,
          lastSeenAtById: data.lastSeenAtByQuestionId,
        },
      );
      drawn = topUp.questions;
      fixationFill = {
        difficultyRelaxedCount: topUp.difficultyRelaxedCount,
        adjacentCount: topUp.adjacentCount,
        adjacentSubjectNames: topUp.adjacentSubjectIds.map(
          (id) => data.practice.subjects.find((subject) => subject.id === id)?.name ?? id,
        ),
      };
    } else {
      fixationFill = { difficultyRelaxedCount: 0, adjacentCount: 0, adjacentSubjectNames: [] };
    }
  }

  // Final session invariants (audit 2026-12-24): no duplicate
  // id/stem and AI share within cap, whatever fill/group
  // expansion/top-up added. Excess AI drops to a partial/honest
  // session instead of padding beyond Gabriel's 10% cap.
  drawn = trimAiShare(dedupPool(drawn).pool, effectiveTarget);

  // Foto de questão B: the just-saved photo question opens the
  // session (explicit user tap, so it stands even past the AI
  // share cap; composition below recounts honestly). Pinned
  // after every fill/dedup gate, before exposure recording, so
  // the recorded session is the exact one handed to the UI.
  if (mode === "fixation" && selection.pinnedQuestionId) {
    const pinned = data.practice.questions.find(
      (question) =>
        question.id === selection.pinnedQuestionId && question.type === "multiple_choice",
    );
    if (pinned) drawn = pinQuestionFirst(drawn, pinned, effectiveTarget);
  }

  onProgress?.({ phase: "ready", have: drawn.length, target });

  // Persist today's planned daily set (same five all day).
  let dateKey: string | null = null;
  if (mode === "daily" && drawn.length > 0) {
    dateKey = data.todayKey;
    const existing = data.dailyRecords[dateKey];
    if (!existing) {
      await saveDailyRecords(
        {
          ...data.dailyRecords,
          [dateKey]: {
            dateKey,
            questionIds: drawn.map((q) => q.id),
            completedAt: null,
            correct: 0,
            total: drawn.length,
          },
        },
        token,
      );
    }
  }

  assertProfileTokenCurrent(token);
  /* Exposure registry (part A): record the exact session being
     handed to the UI, all modes, so shown-but-unanswered
     questions count as seen in the next draw. Best-effort inside;
     cancellation after this point still throws and starts
     nothing, at the cost of deprioritizing a set the student may
     not have seen — never a repeat. */
  await recordSessionExposure(drawn, token);
  throwIfCancelled();
  const discriminationInSession = drawResult.discriminationIds;
  // Slice 8: institutions with redação always carry the essay
  // slot (theme drawn, writing in the Redação section); its time
  // is already inside the format minutes, so extraMinutes is 0.
  const essaySlot =
    mode === "simulado"
      ? institution
        ? institution.format.essay !== "none"
          ? (() => {
              const slot = simuladoEssaySlot(seed, true);
              return slot ? { ...slot, extraMinutes: 0 } : null;
            })()
          : null
        : simuladoEssaySlot(seed, selection.includeEssay === true)
      : null;
  // Honest composition for vestibulinho sessions: simulado (own
  // format) and Fixação under a vestibulinho goal, where the thin
  // own pool (ETEC ~100) is topped up from the similar pool — the
  // student sees that split instead of assuming every question is
  // the institution's own.
  const compositionInstitution =
    institution ?? (mode === "fixation" ? institutionForTrack(effectiveTrackId) : null);
  const vestibulinho = compositionInstitution
    ? {
        trackId: compositionInstitution.trackId,
        ownCount: drawn.filter((q) => bancaPriority(compositionInstitution, q.banca) === 0).length,
        similarCount: drawn.filter((q) => bancaPriority(compositionInstitution, q.banca) === 1)
          .length,
        otherCount: drawn.filter((q) => bancaPriority(compositionInstitution, q.banca) === 2)
          .length,
      }
    : null;
  return {
    essaySlot,
    vestibulinho,
    fixationFill,
    bankFirst: fixationSubjectId
      ? bankFirstReport({
          target,
          checked: bankChecked,
          present: bankPresent,
          added: bankAdded,
          missing: bankMissing,
        })
      : null,
    composition: sessionComposition(drawn),
    mode,
    questions: drawn,
    discriminationIds: discriminationInSession,
    targetCount: target,
    partial: drawn.length < effectiveTarget,
    filledCount,
    timeLimitSeconds:
      mode === "challenge"
        ? challengeTimeLimitSeconds(target)
        : mode === "simulado"
          ? // Slice 7 tempo extra preset (accessibility) on the base
            // pacing; the essay slot keeps its own +60 min. Slice 8:
            // vestibulinho pacing is the institution's real duration
            // (essay already included in the format minutes).
            applyExtraTime(
              institution
                ? institution.format.minutes * 60
                : simuladoTimeLimitSeconds(drawn.length || target),
              useUiStore.getState().extraTimePercent,
            ) + (essaySlot ? essaySlot.extraMinutes * 60 : 0)
          : null,
    dateKey,
  };
}

/** Mark Questões do dia complete; returns the updated streak. */
export async function completeDailySession(input: {
  dateKey: string;
  questionIds: string[];
  correct: number;
}): Promise<{ streak: number; alreadyDone: boolean }> {
  const token = captureProfileToken();
  const records = await loadDailyRecords(token);
  const result = completeDaily(records, {
    ...input,
    completedAt: new Date().toISOString(),
  });
  await saveDailyRecords(result.records, token);
  return { streak: result.streak, alreadyDone: result.alreadyDone };
}

/**
 * Simulado persistence through the existing exam machinery: create an
 * exam whose slots are exactly the drawn questions (config records
 * the track subjects/count/time), so history/stats/review reuse the
 * Stage 5 paths. Implemented in learning-service (createExamWithQuestions).
 */
export { createExamWithQuestions } from "../services/learning-service";
