/**
 * Ready-made module preparation service (v3 prebuilt-first):
 * resolves catalog modules (or already-added profile modules) to
 * targets, seeds shipped prebuilt learning lines in bulk (instant,
 * offline), and runs the auto-populate pipeline for questions
 * (runtime recipe fetch) + lazy flashcards, with live lesson
 * search only as fallback/refresh. Per-module status persists
 * device-locally (schema_meta, never exported — content travels
 * as normal entities). No preview, no confirmation: adding is the
 * only user decision.
 *
 * Politeness: a shared global limiter caps lesson searches at 6
 * concurrent InnerTube requests across all runs, AI generation is
 * serialized (max 1 concurrent), and status/channel writes are
 * serialized so parallel modules cannot lose each other's records.
 */
import { normalizeSearchText, type Locale } from "@study-platform/core";
import { LessonRepository, MetaRepository, META_KEYS } from "@study-platform/db";
import type { EnemDiscipline } from "@study-platform/discovery";

import {
  generateAiFlashcards,
  generateAiQuestions,
  loadAiSettings,
  saveFlashcardDrafts,
  saveQuestionDrafts,
} from "../services/ai-service";
import { isStarterContent } from "../first-win/first-win-logic";
import { deleteLesson, loadStudyData, updateLessonOrder } from "../services/content-service";
import {
  savePlannedLessons,
  savePlannedLessonsBulk,
  saveQuestionCandidates,
  searchLessonsOnline,
  searchQuestionsOnline,
} from "../services/discovery-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { loadFlaggedDedupKeys, loadPracticeData } from "../services/learning-service";
import { isNetworkFillBlocked } from "../services/data-saver-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "../services/network-deadline";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";
import {
  catalogName,
  findExistingSubject,
  resolveCatalogSubject,
  subjectById,
  type CatalogSelection,
} from "./catalog-logic";
import {
  classifyRole,
  decodePathMeta,
  type AdaptiveSignals,
  type LessonRole,
} from "./lesson-path-logic";
import { createLimiter } from "./concurrency";
import {
  deriveStatus,
  isModuleIncomplete,
  prepareModules,
  significantTokens,
  type ExistingLesson,
  type PrepareModulesOptions,
  type StudyLevel,
  type ModulePrepOutcome,
  type ModulePrepProgress,
  type ModulePrepRecord,
  type ModuleTarget,
} from "./module-prep-logic";
import {
  prebuiltLine,
  questionRecipeFor,
  PREBUILT_CATALOG_VERSION,
  PREBUILT_VERSION,
} from "./prebuilt-logic";
import { planLessonLineRepair } from "./profile-repair-logic";

export type { PrepareModulesOptions };

export type { ModulePrepOutcome, ModulePrepProgress, ModulePrepRecord };

/* Persisted status ----------------------------------------------------- */

async function statusKey(
  token: ProfileToken = captureProfileToken(),
): Promise<{ meta: MetaRepository; key: string } | null> {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return {
    meta: new MetaRepository(ctx.driver),
    key: `${META_KEYS.modulePrepPrefix}${ctx.profileId}`,
  };
}

export async function loadModulePrepStatuses(
  token?: ProfileToken,
): Promise<Record<string, ModulePrepRecord>> {
  try {
    const ctx = await statusKey(token);
    if (!ctx) return {};
    const raw = await ctx.meta.get(ctx.key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ModulePrepRecord>;
    // A module left "preparing" by an app kill is really partial.
    for (const record of Object.values(parsed)) {
      if (record.status === "preparing") record.status = "partial";
    }
    return parsed;
  } catch (error) {
    logBestEffortFailure("module_prep_status_read_failed", error);
    return {};
  }
}

/* Parallel modules must not lose each other's status records:
   read-modify-write is serialized through a promise chain. */
let statusWriteChain: Promise<void> = Promise.resolve();
function saveStatus(
  topicId: string,
  record: ModulePrepRecord,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const write = async () => {
    const ctx = await statusKey(token);
    if (!ctx) return;
    const raw = await ctx.meta.get(ctx.key);
    const all = raw ? (JSON.parse(raw) as Record<string, ModulePrepRecord>) : {};
    all[topicId] = record;
    await ctx.meta.set(ctx.key, JSON.stringify(all));
  };
  statusWriteChain = statusWriteChain.then(write, write);
  return statusWriteChain;
}

/* Target resolution ------------------------------------------------------ */

const CONCURSO_SUBJECTS = new Set([
  "direito-constitucional",
  "direito-administrativo",
  "direito-penal",
  "direito-civil",
  "raciocinio-logico",
  "informatica",
  "administracao",
  "contabilidade",
  "atualidades",
]);

export function levelForCatalogSubject(catalogSubjectId: string | null): StudyLevel {
  if (!catalogSubjectId) return null;
  if (catalogSubjectId.endsWith("-ef")) return "fundamental";
  if (CONCURSO_SUBJECTS.has(catalogSubjectId)) return "concurso";
  return "medio";
}

interface ExistingIndex {
  lessonsByTopic: Map<
    string,
    { externalIds: Set<string>; titles: Set<string>; count: number; details: ExistingLesson[] }
  >;
  questionsByTopic: Map<string, { prompts: Set<string>; count: number }>;
  flashcardsByTopic: Map<string, { fronts: Set<string>; count: number }>;
}

async function existingIndex(): Promise<ExistingIndex | null> {
  const [study, practice, flagged] = await Promise.all([
    loadStudyData(),
    loadPracticeData(),
    loadFlaggedDedupKeys(),
  ]);
  if (!study || !practice) return null;
  const index: ExistingIndex = {
    lessonsByTopic: new Map(),
    questionsByTopic: new Map(),
    flashcardsByTopic: new Map(),
  };
  for (const lesson of study.lessons) {
    if (!lesson.topicId) continue;
    const entry = index.lessonsByTopic.get(lesson.topicId) ?? {
      externalIds: new Set<string>(),
      titles: new Set<string>(),
      count: 0,
      details: [],
    };
    if (lesson.providerRef) entry.externalIds.add(lesson.providerRef);
    entry.titles.add(normalizeSearchText(lesson.title));
    entry.count += 1;
    entry.details.push({
      id: lesson.id,
      title: lesson.title,
      description: lesson.description,
      completedAt: lesson.completedAt,
      sortOrder: lesson.sortOrder,
      lastOpenedAt: lesson.lastOpenedAt,
      providerRef: lesson.providerRef,
    });
    index.lessonsByTopic.set(lesson.topicId, entry);
  }
  for (const question of practice.questions) {
    if (!question.topicId) continue;
    const entry = index.questionsByTopic.get(question.topicId) ?? {
      prompts: new Set<string>(),
      count: 0,
    };
    entry.prompts.add(normalizeSearchText(question.prompt));
    /* Primeira vitória warm-up questions never count toward module
       completeness/official fill (they are goStudy starter content,
       not bank questions) — the prompt stays in dedup only. */
    if (!isStarterContent(question)) entry.count += 1;
    index.questionsByTopic.set(question.topicId, entry);
  }
  // Reported questions stay in dedup: never re-fetch the same
  // broken item into the module as a fresh copy.
  for (const entry of flagged.byTopic) {
    if (!entry.topicId) continue;
    const existing = index.questionsByTopic.get(entry.topicId) ?? {
      prompts: new Set<string>(),
      count: 0,
    };
    existing.prompts.add(entry.prompt);
    index.questionsByTopic.set(entry.topicId, existing);
  }
  for (const card of practice.flashcards) {
    if (!card.topicId) continue;
    const entry = index.flashcardsByTopic.get(card.topicId) ?? {
      fronts: new Set<string>(),
      count: 0,
    };
    entry.fronts.add(normalizeSearchText(card.front));
    /* Starter flashcards seed the Home carousel; they do not mark
       the module's flashcards complete (lazy generation still runs). */
    if (!isStarterContent(card)) entry.count += 1;
    index.flashcardsByTopic.set(card.topicId, entry);
  }
  return index;
}

function existingFor(index: ExistingIndex, topicId: string): ModuleTarget["existing"] {
  const lessons = index.lessonsByTopic.get(topicId);
  const questions = index.questionsByTopic.get(topicId);
  const flashcards = index.flashcardsByTopic.get(topicId);
  return {
    lessonExternalIds: lessons?.externalIds ?? new Set(),
    lessonTitles: lessons?.titles ?? new Set(),
    questionPrompts: questions?.prompts ?? new Set(),
    flashcardFronts: flashcards?.fronts ?? new Set(),
    lessons: lessons?.count ?? 0,
    lessonDetails: lessons?.details ?? [],
    questions: questions?.count ?? 0,
    flashcards: flashcards?.count ?? 0,
  };
}

/**
 * Targets for a catalog selection AFTER its structure was added:
 * each selected module resolved to its profile subject/topic.
 * Modules not found in the profile are skipped.
 */
export async function targetsForSelection(
  selection: CatalogSelection,
  locale: Locale,
): Promise<ModuleTarget[]> {
  const [study, index] = await Promise.all([loadStudyData(), existingIndex()]);
  if (!study || !index) return [];
  const targets: ModuleTarget[] = [];
  for (const [subjectId, moduleSelection] of selection) {
    const subject = subjectById(subjectId);
    if (!subject) continue;
    const existingSubject = findExistingSubject(subject, study.subjects);
    if (!existingSubject) continue;
    const modules =
      moduleSelection === "all"
        ? subject.modules
        : subject.modules.filter((catalogModule) => moduleSelection.has(catalogModule.id));
    for (const catalogModule of modules) {
      const topic = study.topics.find(
        (entry) =>
          entry.subjectId === existingSubject.id &&
          entry.parentTopicId === null &&
          (normalizeSearchText(entry.name) === normalizeSearchText(catalogModule.name["pt-BR"]) ||
            normalizeSearchText(entry.name) === normalizeSearchText(catalogModule.name["en-US"])),
      );
      if (!topic) continue;
      targets.push({
        catalogSubjectId: subject.id,
        catalogModuleId: catalogModule.id,
        subjectName: catalogName(subject.name, locale),
        moduleName: catalogName(catalogModule.name, locale),
        subtopics: catalogModule.subtopics.map((sub) => catalogName(sub.name, locale)),
        enemDiscipline: subject.enemDiscipline,
        level: levelForCatalogSubject(subject.id),
        profileSubjectId: existingSubject.id,
        profileTopicId: topic.id,
        existing: existingFor(index, topic.id),
      });
    }
  }
  return targets;
}

/**
 * Targets for modules already in the profile (added before
 * ready-made modules, or left partial): every root topic of a
 * catalog-matched subject that is missing lessons, questions or
 * flashcards. Optionally restricted to one profile subject/topic.
 */
export async function incompleteModuleTargets(
  locale: Locale,
  filter?: { subjectId?: string; topicId?: string },
): Promise<ModuleTarget[]> {
  const [study, index] = await Promise.all([loadStudyData(), existingIndex()]);
  if (!study || !index) return [];
  const targets: ModuleTarget[] = [];
  for (const subject of study.subjects) {
    if (filter?.subjectId && subject.id !== filter.subjectId) continue;
    const roots = study.topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    // Slice 8: name alone is ambiguous across school levels;
    // module-name overlap resolves EF vs médio correctly.
    const catalogSubject = resolveCatalogSubject(
      subject.name,
      roots.map((topic) => topic.name),
    );
    for (const topic of roots) {
      if (filter?.topicId && topic.id !== filter.topicId) continue;
      const existing = existingFor(index, topic.id);
      const catalogModule =
        catalogSubject?.modules.find(
          (entry) =>
            normalizeSearchText(entry.name["pt-BR"]) === normalizeSearchText(topic.name) ||
            normalizeSearchText(entry.name["en-US"]) === normalizeSearchText(topic.name),
        ) ?? null;
      /* V3: flashcards never make a module incomplete for the
         queue; only an explicit single-module complete counts
         them. A short prebuilt line is the known offer, not a
         reason to live-search on every open. */
      if (
        !isModuleIncomplete(
          {
            catalogSubjectId: catalogSubject?.id ?? null,
            catalogModuleId: catalogModule?.id ?? null,
            existing,
          },
          { explicit: Boolean(filter?.topicId) },
        )
      ) {
        continue;
      }
      targets.push({
        catalogSubjectId: catalogSubject?.id ?? null,
        catalogModuleId: catalogModule?.id ?? null,
        subjectName: subject.name,
        moduleName: topic.name,
        subtopics: catalogModule
          ? catalogModule.subtopics.map((sub) => catalogName(sub.name, locale))
          : study.topics
              .filter((entry) => entry.parentTopicId === topic.id)
              .map((entry) => entry.name),
        enemDiscipline: catalogSubject?.enemDiscipline ?? null,
        level: levelForCatalogSubject(catalogSubject?.id ?? null),
        profileSubjectId: subject.id,
        profileTopicId: topic.id,
        existing,
      });
    }
  }
  return targets;
}

/* Lesson search cache (device-local, polite to keyless sources) ------- */

const SEARCH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const memoryCache = new Map<string, { at: number; candidates: unknown[] }>();
/**
 * Negative cache (session): empty/failed queries are remembered
 * briefly so parallel modules and retries never re-spend the same
 * dead query. Failures are never persisted for 7 days.
 */
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const negativeCache = new Map<string, number>();

/** Global politeness: at most 6 concurrent InnerTube searches. */
const lessonSearchLimiter = createLimiter(6);
/** Keyless AI is ~1 generation/45s: serialize all AI calls. */
const aiLimiter = createLimiter(1);

async function cachedLessonSearch(
  query: string,
  locale: Locale,
  count: number,
  signal?: AbortSignal,
  totalTimeoutMs?: number,
) {
  const key = `${locale}:${count}:${normalizeSearchText(query)}`;
  const hit = memoryCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL_MS) {
    return hit.candidates as Awaited<ReturnType<typeof searchLessonsOnline>>["candidates"];
  }
  const negativeAt = negativeCache.get(key);
  if (negativeAt && Date.now() - negativeAt < NEGATIVE_CACHE_TTL_MS) {
    return [];
  }
  try {
    const driver = await getAppDatabase();
    const meta = new MetaRepository(driver);
    const raw = await meta.get(`lesson_search_cache:${key}`);
    if (raw) {
      const parsed = JSON.parse(raw) as { at: number; candidates: unknown[] };
      if (Date.now() - parsed.at < SEARCH_CACHE_TTL_MS && parsed.candidates.length > 0) {
        memoryCache.set(key, parsed);
        return parsed.candidates as Awaited<ReturnType<typeof searchLessonsOnline>>["candidates"];
      }
    }
  } catch (error) {
    logBestEffortFailure("lesson_search_cache_read_failed", error);
    /* fall through to the network */
  }
  // Slice 3 data saver: cache hits above stay free; a network
  // search is a fill and waits for Wi-Fi when the toggle is on.
  // Never negative-cached — it is not a dead query.
  if (await isNetworkFillBlocked()) return [];
  try {
    if (signal?.aborted) return [];
    const result = await lessonSearchLimiter.run(() =>
      searchLessonsOnline(query, locale, count, null, signal, undefined, {
        ...(totalTimeoutMs !== undefined ? { totalTimeoutMs } : {}),
      }),
    );
    if (result.candidates.length === 0) {
      negativeCache.set(key, Date.now());
      return result.candidates;
    }
    const entry = { at: Date.now(), candidates: result.candidates as unknown[] };
    memoryCache.set(key, entry);
    try {
      const driver = await getAppDatabase();
      const meta = new MetaRepository(driver);
      const serialized = JSON.stringify(entry);
      if (serialized.length < 200_000) {
        await meta
          .set(`lesson_search_cache:${key}`, serialized)
          .catch((error) => logBestEffortFailure("lesson_search_cache_write_failed", error));
      }
    } catch (error) {
      logBestEffortFailure("lesson_search_cache_persist_failed", error);
    }
    return result.candidates;
  } catch (error) {
    logBestEffortFailure("lesson_search_failed", error);
    // Cancellation/deadline is not a dead query: never negative-cache it.
    const code = (error as { code?: unknown })?.code;
    if (code !== "cancelled" && code !== "timeout") {
      negativeCache.set(key, Date.now());
    }
    return [];
  }
}

/* Adaptive signals (local learning, no schema change) ------------------ */

/**
 * Channel titles are not stored on Lesson entities (profile format
 * stays untouched), so the service remembers videoId -> channel in
 * device-local schema_meta when it saves planned lessons. Combined
 * with completion/open state and subject accuracy, that yields the
 * bounded ranking signals the identification engine consumes.
 * Everything is best-effort: no signals, no behavior change.
 */
async function channelMeta(
  token: ProfileToken = captureProfileToken(),
): Promise<{ meta: MetaRepository; key: string } | null> {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { meta: new MetaRepository(ctx.driver), key: `lesson_channels:${ctx.profileId}` };
}

async function loadChannelMap(token?: ProfileToken): Promise<Record<string, string>> {
  try {
    const ctx = await channelMeta(token);
    if (!ctx) return {};
    const raw = await ctx.meta.get(ctx.key);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch (error) {
    logBestEffortFailure("lesson_channel_read_failed", error);
    return {};
  }
}

let channelWriteChain: Promise<void> = Promise.resolve();
function rememberChannels(
  lessons: readonly { candidate: { externalId: string; channelTitle: string | null } }[],
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const write = async () => {
    try {
      const ctx = await channelMeta(token);
      if (!ctx) return;
      const map = await loadChannelMap(token);
      for (const lesson of lessons) {
        if (lesson.candidate.channelTitle) {
          map[lesson.candidate.externalId] = lesson.candidate.channelTitle;
        }
      }
      const entries = Object.entries(map).slice(-500);
      await ctx.meta.set(ctx.key, JSON.stringify(Object.fromEntries(entries)));
    } catch (error) {
      logBestEffortFailure("lesson_channel_memory_failed", error);
    }
  };
  channelWriteChain = channelWriteChain.then(write, write);
  return channelWriteChain;
}

interface AdaptiveBase {
  completedChannels: Record<string, number>;
  skippedChannels: Record<string, number>;
  completedRoles: Partial<Record<LessonRole, number>>;
  skippedRoles: Partial<Record<LessonRole, number>>;
  accuracyBySubjectId: Map<string, number>;
}

async function computeAdaptiveBase(token: ProfileToken): Promise<AdaptiveBase | null> {
  try {
    const [study, practice, channelMap] = await Promise.all([
      loadStudyData(),
      loadPracticeData(),
      loadChannelMap(token),
    ]);
    if (!study || study.profileId !== token.profileId) return null;
    const base: AdaptiveBase = {
      completedChannels: {},
      skippedChannels: {},
      completedRoles: {},
      skippedRoles: {},
      accuracyBySubjectId: new Map(),
    };
    const bump = (record: Record<string, number>, key: string) => {
      record[key] = (record[key] ?? 0) + 1;
    };
    for (const lesson of study.lessons) {
      const role = decodePathMeta(lesson.description)?.role ?? classifyRole(lesson.title);
      const channel = lesson.providerRef ? channelMap[lesson.providerRef] : undefined;
      if (lesson.completedAt) {
        bump(base.completedRoles as Record<string, number>, role);
        if (channel) bump(base.completedChannels, normalizeSearchText(channel));
      } else if (lesson.lastOpenedAt) {
        // Opened but never completed: the honest local "skipped".
        bump(base.skippedRoles as Record<string, number>, role);
        if (channel) bump(base.skippedChannels, normalizeSearchText(channel));
      }
    }
    for (const entry of practice?.accuracyBySubject ?? []) {
      if (entry.accuracy !== null && entry.graded >= 5) {
        base.accuracyBySubjectId.set(entry.subjectId, entry.accuracy);
      }
    }
    return base;
  } catch (error) {
    logBestEffortFailure("adaptive_signals_failed", error);
    return null;
  }
}

function signalsForTarget(
  base: AdaptiveBase | null,
  target: ModuleTarget,
): AdaptiveSignals | undefined {
  if (!base) return undefined;
  const subjectAccuracy = base.accuracyBySubjectId.get(target.profileSubjectId);
  return {
    completedChannels: base.completedChannels,
    skippedChannels: base.skippedChannels,
    completedRoles: base.completedRoles,
    skippedRoles: base.skippedRoles,
    ...(subjectAccuracy !== undefined ? { subjectAccuracy } : {}),
  };
}

/* Pipeline wiring --------------------------------------------------------- */

const ENEM_YEARS = [2023, 2022, 2021, 2020, 2019, 2018];

/** Stable per-module ENEM year so modules don't all draw the same block. */
/**
 * Alignment context for AI questions/flashcards filling a module:
 * subtopics + level + the shipped lesson titles, so generation
 * matches what the student actually watches (2026-12-22 audit).
 */
function moduleContextFor(target: ModuleTarget) {
  const line = prebuiltLine(target.catalogSubjectId, target.catalogModuleId, target.subtopics);
  return {
    subtopics: target.subtopics,
    level: target.level ?? null,
    lessonTitles: line?.lessons.map((lesson) => lesson.candidate.title) ?? [],
  };
}

function enemYearFor(target: ModuleTarget): number {
  const seed = `${target.subjectName}:${target.moduleName}`;
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ENEM_YEARS[hash % ENEM_YEARS.length] ?? 2023;
}

export async function runModulePreparation(
  targets: readonly ModuleTarget[],
  locale: Locale,
  onProgress?: (progress: ModulePrepProgress) => void,
  options: PrepareModulesOptions & {
    trackId?: string | null;
    totalTimeoutMs?: number;
  } = {},
): Promise<ModulePrepOutcome[]> {
  if (targets.length === 0) return [];
  const token = captureProfileToken();
  // M4: one total budget for the run + profile-switch/exit abort.
  // Background assembly is resumable: expiry leaves honest partial
  // modules in the queue, saved content kept.
  const operation = startNetworkOperation({
    totalMs: options.totalTimeoutMs ?? NETWORK_BUDGETS.modulePrepRun,
    token,
    parentSignal: options.signal,
  });
  try {
    return await runModulePreparationWithinBudget(targets, locale, onProgress, options, operation);
  } finally {
    operation.dispose();
  }
}

async function runModulePreparationWithinBudget(
  targets: readonly ModuleTarget[],
  locale: Locale,
  onProgress: ((progress: ModulePrepProgress) => void) | undefined,
  options: PrepareModulesOptions & { trackId?: string | null },
  operation: ReturnType<typeof startNetworkOperation>,
): Promise<ModulePrepOutcome[]> {
  const token = operation.token;
  const settings = await loadAiSettings();
  const providerId = settings.providerId;
  const model = settings.models[providerId] ?? "";
  // Actual chain provenance of the last AI generation, for honest
  // saved-item attribution (fallback may answer, not the request).
  let lastAiProvenance = { providerId, model };
  const saveTarget = (target: ModuleTarget) => ({
    subjectId: target.profileSubjectId,
    subjectName: target.subjectName,
    topicId: target.profileTopicId,
    topicName: target.moduleName,
  });

  const adaptiveBase = await computeAdaptiveBase(token);
  return prepareModules(
    targets,
    {
      ...(onProgress ? { onProgress } : {}),
      onStatus: (topicId, record) => saveStatus(topicId, record, token),
      onError: (code, error) => logBestEffortFailure(code, error),
      adaptiveSignals: (target) => signalsForTarget(adaptiveBase, target),
      searchLessons: async (query, count, signal) =>
        cachedLessonSearch(
          query,
          locale,
          count,
          signal ?? operation.signal,
          Math.min(operation.remainingMs(), NETWORK_BUDGETS.search),
        ),
      saveLessons: async (target, lessons) => {
        assertProfileTokenCurrent(token);
        const saved = await savePlannedLessons(lessons, {
          subjectId: target.profileSubjectId,
          topicId: target.profileTopicId,
          playlistId: null,
        });
        await rememberChannels(lessons, token);
        return saved;
      },
      reorderLessons: async (target, ordered) => {
        assertProfileTokenCurrent(token);
        const study = await loadStudyData();
        if (!study) return;
        const byId = new Map(study.lessons.map((lesson) => [lesson.id, lesson]));
        for (const entry of ordered) {
          const lesson = byId.get(entry.id);
          if (!lesson || lesson.topicId !== target.profileTopicId) continue;
          if (lesson.sortOrder === entry.sortOrder && lesson.description === entry.description)
            continue;
          await updateLessonOrder(lesson, entry.sortOrder, entry.description);
        }
      },
      searchEnemQuestions: async (discipline, keyword, count, signal) => {
        if (await isNetworkFillBlocked()) return [];
        const base = {
          count,
          year: enemYearFor({ subjectName: "", moduleName: keyword } as ModuleTarget),
          discipline: discipline as EnemDiscipline,
        };
        // Exact module phrase first, then a significant token, then the
        // discipline block itself — module relevance when available,
        // subject relevance always, never an empty module.
        const attempts: (string | null)[] = [keyword, significantTokens(keyword)[0] ?? null, null];
        for (const attempt of attempts) {
          if (operation.expired()) break;
          const result = await searchQuestionsOnline(
            "enem",
            { ...base, keyword: attempt },
            signal ?? operation.signal,
            { totalTimeoutMs: Math.min(operation.remainingMs(), 30_000) },
          );
          if (result.candidates.length > 0) return result.candidates;
        }
        return [];
      },
      searchExpandedQuestions: async (target, count, signal) => {
        /* Precomputed selection recipe: one targeted runtime fetch
           (question content itself never ships in the app). */
        const recipe = questionRecipeFor({
          catalogSubjectId: target.catalogSubjectId,
          subjectName: target.subjectName,
          moduleName: target.moduleName,
          subtopics: target.subtopics,
          enemDiscipline: target.enemDiscipline,
          trackId: options.trackId ?? null,
          wanted: count,
        });
        if (!recipe.materia || (await isNetworkFillBlocked())) return [];
        const result = await searchQuestionsOnline(
          "expanded-bank",
          {
            count,
            bancas: recipe.bancas,
            materia: recipe.materia,
            keyword: recipe.keyword,
            formato: "multipla_escolha",
            seed: recipe.seed,
          },
          signal ?? operation.signal,
          { totalTimeoutMs: Math.min(operation.remainingMs(), 100_000) },
        );
        return result.candidates;
      },
      saveExpandedQuestions: (target, questions) => {
        assertProfileTokenCurrent(token);
        return saveQuestionCandidates(questions, saveTarget(target));
      },
      saveEnemQuestions: (target, questions) => {
        assertProfileTokenCurrent(token);
        return saveQuestionCandidates(questions, saveTarget(target));
      },
      generateQuestions: (target, count, signal) =>
        aiLimiter.run(async () => {
          if (await isNetworkFillBlocked()) return [];
          const outcome = await generateAiQuestions(
            providerId,
            model,
            {
              kind: "questions",
              subjectName: target.subjectName,
              topicName: target.moduleName,
              moduleContext: moduleContextFor(target),
              difficulty: "medium",
              count,
              questionTypes: ["multiple_choice", "true_false"],
              locale,
            },
            signal ?? operation.signal,
            { totalTimeoutMs: operation.remainingMs() },
          );
          lastAiProvenance = { providerId: outcome.providerId, model: outcome.model };
          return outcome.result.valid;
        }),
      saveAiQuestions: (target, drafts) => {
        assertProfileTokenCurrent(token);
        return saveQuestionDrafts(drafts, saveTarget(target), lastAiProvenance);
      },
      generateFlashcards: (target, count, signal) =>
        aiLimiter.run(async () => {
          if (await isNetworkFillBlocked()) return [];
          const outcome = await generateAiFlashcards(
            providerId,
            model,
            {
              kind: "flashcards",
              subjectName: target.subjectName,
              topicName: target.moduleName,
              moduleContext: moduleContextFor(target),
              difficulty: "medium",
              count,
              locale,
            },
            signal ?? operation.signal,
            { totalTimeoutMs: operation.remainingMs() },
          );
          lastAiProvenance = { providerId: outcome.providerId, model: outcome.model };
          return outcome.result.valid;
        }),
      saveFlashcards: (target, drafts) => {
        assertProfileTokenCurrent(token);
        return saveFlashcardDrafts(drafts, saveTarget(target), lastAiProvenance);
      },
    },
    { ...options, signal: operation.signal },
  );
}

/**
 * Instant prebuilt seeding: every target module with no lessons
 * yet gets its shipped learning line in ONE bulk transaction —
 * choosing a goal makes all subjects watchable immediately, with
 * zero network. Modules that already have lessons are untouched
 * (their line/progress is theirs). Returns lessons seeded.
 */
export async function seedPrebuiltLessons(targets: readonly ModuleTarget[]): Promise<number> {
  const token = captureProfileToken();
  const entries: {
    target: ModuleTarget;
    planned: ReturnType<typeof prebuiltLine>;
  }[] = [];
  for (const target of targets) {
    if (target.existing.lessons > 0) continue;
    const line = prebuiltLine(target.catalogSubjectId, target.catalogModuleId, target.subtopics);
    if (line) entries.push({ target, planned: line });
  }
  if (entries.length === 0) return 0;
  assertProfileTokenCurrent(token);
  const seeded = await savePlannedLessonsBulk(
    entries.map(({ target, planned }) => ({
      planned: planned!.lessons,
      target: {
        subjectId: target.profileSubjectId,
        topicId: target.profileTopicId,
        playlistId: null,
      },
    })),
  );
  await rememberChannels(
    entries.flatMap(({ planned }) => planned!.lessons),
    token,
  );
  const now = new Date().toISOString();
  for (const { target, planned } of entries) {
    const counts = {
      lessons: planned!.lessons.length,
      questions: target.existing.questions,
      flashcards: target.existing.flashcards,
    };
    await saveStatus(
      target.profileTopicId,
      {
        status: deriveStatus(counts),
        catalogSubjectId: target.catalogSubjectId,
        catalogModuleId: target.catalogModuleId,
        ...counts,
        updatedAt: now,
        lessonQuality: planned!.quality,
        lessonCoverage: planned!.coverage,
        flashcardsPending: counts.flashcards === 0,
      },
      token,
    );
  }
  return seeded;
}

/**
 * "Completar módulos": fill missing content of existing modules.
 * A single-module filter is the explicit-complete path: flashcards
 * are generated and awaited, and live search may refresh/top up
 * the prebuilt line (dead videos). Subject-wide completion seeds
 * prebuilt lines first so lessons are instant.
 */
export async function completeModules(
  locale: Locale,
  onProgress?: (progress: ModulePrepProgress) => void,
  filter?: { subjectId?: string; topicId?: string },
  options?: { signal?: AbortSignal },
): Promise<ModulePrepOutcome[]> {
  const token = captureProfileToken();
  const targets = await incompleteModuleTargets(locale, filter);
  assertProfileTokenCurrent(token);
  if (!filter?.topicId) {
    await seedPrebuiltLessons(targets).catch((error) => {
      logBestEffortFailure("prebuilt_seed_failed", error);
      return 0;
    });
    assertProfileTokenCurrent(token);
    const refreshed = await incompleteModuleTargets(locale, filter);
    return runModulePreparation(refreshed, locale, onProgress, {
      focusSubjectId: filter?.subjectId ?? null,
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  }
  return runModulePreparation(targets, locale, onProgress, {
    explicit: true,
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

/* Profile repair: repaired lesson lines for existing profiles -------- */

export interface LessonLineRepairSummary {
  modulesChecked: number;
  modulesRepaired: number;
  lessonsInserted: number;
  lessonsRemoved: number;
  lessonsReordered: number;
  /** True when this profile already ran the repair for this catalog. */
  alreadyDone: boolean;
}

let repairInFlight: Promise<LessonLineRepairSummary> | null = null;

/**
 * APK 0.1: profiles seeded before the lesson-quality audit keep
 * pre-audit learning lines, because seeding never re-seeds a module
 * that already has lessons. This brings every catalog module in the
 * active profile up to the shipped repaired line (catalog v3,
 * 138 modules / 962 lessons), replacing only unstarted seeded
 * lessons and preserving completed/opened/favorited/referenced
 * lessons, manual lessons, questions, flashcards and attempts
 * (see profile-repair-logic for the exact rules).
 *
 * Runs once per profile per prebuilt catalog version (device-local
 * meta flag, set only after every module succeeded); the planner is
 * idempotent, so a partial run simply re-runs. Best-effort caller:
 * failures log and retry on the next foreground.
 */
export function repairExistingLessonLines(locale: Locale): Promise<LessonLineRepairSummary> {
  if (!repairInFlight) {
    repairInFlight = runLessonLineRepair(locale).finally(() => {
      repairInFlight = null;
    });
  }
  return repairInFlight;
}

async function runLessonLineRepair(locale: Locale): Promise<LessonLineRepairSummary> {
  const summary: LessonLineRepairSummary = {
    modulesChecked: 0,
    modulesRepaired: 0,
    lessonsInserted: 0,
    lessonsRemoved: 0,
    lessonsReordered: 0,
    alreadyDone: false,
  };
  const token = captureProfileToken();
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return summary;
  const meta = new MetaRepository(ctx.driver);
  const flagKey = `prebuilt_line_repair:${ctx.profileId}`;
  const flagValue = `${PREBUILT_CATALOG_VERSION}:${PREBUILT_VERSION}`;
  if ((await meta.get(flagKey)) === flagValue) {
    summary.alreadyDone = true;
    return summary;
  }

  const [study, statuses, allLessons] = await Promise.all([
    loadStudyData(),
    loadModulePrepStatuses(token),
    new LessonRepository(ctx.driver).list(ctx.profileId, true),
  ]);
  if (!study || study.profileId !== ctx.profileId) return summary;
  assertProfileTokenCurrent(token);

  const referencedLessonIds = new Set<string>();
  for (const note of study.notes) if (note.lessonId) referencedLessonIds.add(note.lessonId);
  for (const item of study.playlistItems) referencedLessonIds.add(item.lessonId);
  for (const assignment of study.tagAssignments) {
    if (assignment.entityType === "lesson") referencedLessonIds.add(assignment.entityId);
  }
  const deletedRefsByTopic = new Map<string, Set<string>>();
  for (const lesson of allLessons) {
    if (!lesson.deletedAt || !lesson.topicId || !lesson.providerRef) continue;
    const refs = deletedRefsByTopic.get(lesson.topicId) ?? new Set<string>();
    refs.add(lesson.providerRef);
    deletedRefsByTopic.set(lesson.topicId, refs);
  }
  const lessonsByTopic = new Map<string, typeof study.lessons>();
  for (const lesson of study.lessons) {
    if (!lesson.topicId) continue;
    const list = lessonsByTopic.get(lesson.topicId) ?? [];
    list.push(lesson);
    lessonsByTopic.set(lesson.topicId, list);
  }

  for (const subject of study.subjects) {
    const roots = study.topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const catalogSubject = resolveCatalogSubject(
      subject.name,
      roots.map((topic) => topic.name),
    );
    for (const topic of roots) {
      /* The persisted prep status knows the exact catalog ids even
         if the student renamed subject/module; name matching is
         the fallback for profiles without a status record. */
      const status: ModulePrepRecord | undefined = statuses[topic.id];
      const catalogSubjectId: string | null =
        status?.catalogSubjectId ?? catalogSubject?.id ?? null;
      const statusSubject = catalogSubjectId ? subjectById(catalogSubjectId) : null;
      let catalogModule =
        status?.catalogModuleId && statusSubject
          ? (statusSubject.modules.find((entry) => entry.id === status.catalogModuleId) ?? null)
          : null;
      if (!catalogModule && catalogSubject) {
        catalogModule =
          catalogSubject.modules.find(
            (entry) =>
              normalizeSearchText(entry.name["pt-BR"]) === normalizeSearchText(topic.name) ||
              normalizeSearchText(entry.name["en-US"]) === normalizeSearchText(topic.name),
          ) ?? null;
      }
      if (!catalogSubjectId || !catalogModule) continue;
      const line = prebuiltLine(
        catalogSubjectId,
        catalogModule.id,
        catalogModule.subtopics.map((sub) => catalogName(sub.name, locale)),
      );
      if (!line) continue;
      summary.modulesChecked += 1;

      const existing = lessonsByTopic.get(topic.id) ?? [];
      const plan = planLessonLineRepair({
        existing,
        planned: line.lessons,
        referencedLessonIds,
        deletedProviderRefs: deletedRefsByTopic.get(topic.id) ?? new Set(),
      });
      if (!plan.changed) continue;
      assertProfileTokenCurrent(token);

      /* Inserts and reorders first, deletes last: a failure midway
         leaves the old line intact and the flag unset, and the
         idempotent planner finishes the job on the next run. */
      if (plan.insert.length > 0) {
        summary.lessonsInserted += await savePlannedLessons(plan.insert, {
          subjectId: subject.id,
          topicId: topic.id,
          playlistId: null,
        });
        await rememberChannels(plan.insert, token);
      }
      const byId = new Map(existing.map((lesson) => [lesson.id, lesson]));
      for (const entry of plan.reorder) {
        const lesson = byId.get(entry.id);
        if (!lesson) continue;
        assertProfileTokenCurrent(token);
        await updateLessonOrder(lesson, entry.sortOrder, entry.description);
        summary.lessonsReordered += 1;
      }
      for (const id of plan.deleteIds) {
        assertProfileTokenCurrent(token);
        await deleteLesson(id);
        summary.lessonsRemoved += 1;
      }
      summary.modulesRepaired += 1;

      if (status) {
        const lessons = existing.length + plan.insert.length - plan.deleteIds.length;
        await saveStatus(
          topic.id,
          {
            ...status,
            status: deriveStatus({
              lessons,
              questions: status.questions,
              flashcards: status.flashcards,
            }),
            lessons,
            lessonQuality: line.quality,
            lessonCoverage: line.coverage,
            updatedAt: new Date().toISOString(),
          },
          token,
        );
      }
    }
  }

  assertProfileTokenCurrent(token);
  await meta.set(flagKey, flagValue);
  return summary;
}
