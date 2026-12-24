/**
 * Ready-made module preparation: pure logic + injectable pipeline.
 *
 * Adding a catalog subject/module/track must arrive READY to study:
 * lessons, questions and flashcards are fetched/generated and saved
 * automatically — no preview, no confirmation wall. The user only
 * chooses to add or not. Quality is therefore enforced here, in
 * code: relevance scoring, duration sanity, compilation/live/shorts
 * rejection, dedup, caps, and the existing Zod validation gate for
 * AI/ENEM payloads (deps return already-validated drafts).
 *
 * V3 (prebuilt-first): lessons come from the shipped prebuilt
 * knowledge (prebuilt-logic.ts) instantly and offline; live lesson
 * search is only the fallback/refresh path. Questions are fetched
 * at runtime by recipe (expanded bank + ENEM in parallel).
 * Flashcards are decoupled: lazy AI for near-use modules only,
 * never blocking lessons/questions/module-ready/queue completion.
 *
 * Rate-limit honesty: keyless AI allows roughly one generation per
 * ~45s, so one run performs at most MAX_AI_CALLS_PER_RUN AI calls
 * (serialized by the service) and populates at most
 * MAX_MODULES_PER_RUN modules with lessons/questions, with bounded
 * parallelism (modules x4, lesson searches x4 here, x6 globally
 * in the service). Partial success never blocks studying what
 * already arrived.
 */
import {
  areDuplicateQuestions,
  normalizeQuestionStem,
  normalizeSearchText,
  type DedupQuestionLike,
} from "@study-platform/core";
import type { LessonCandidate, QuestionCandidate } from "@study-platform/discovery";
import type { FlashcardDraft, QuestionDraft } from "@study-platform/ai";
import { mapWithConcurrency } from "./concurrency";
import {
  assembleLessonPathWithAssessment,
  classifyRole,
  decodePathMeta,
  encodePathMeta,
  initialLessonQueriesFor,
  ROLE_ORDER,
  type LessonRole,
  type PlannedLesson,
  LESSON_QUALITY_BAR,
  type AdaptiveSignals,
  type StudyLevel,
} from "./lesson-path-logic";
import { retryQueriesFor } from "./lesson-identification";
import { hasPrebuiltLine, prebuiltLine } from "./prebuilt-logic";

export type { AdaptiveSignals, LessonRole, PlannedLesson, StudyLevel };

/* Caps -------------------------------------------------------------- */

export const LESSONS_PER_MODULE = 7;
export const QUESTIONS_PER_MODULE = 5;
export const FLASHCARDS_PER_MODULE = 6;
/**
 * Modules that receive lesson/question fetching in one run. V3:
 * lessons are prebuilt (instant) and questions fetch in parallel,
 * so a run covers a whole subject several times over; the
 * auto-track loop simply runs batches back-to-back.
 */
export const MAX_MODULES_PER_RUN = 24;
/** Modules assembled concurrently within one run. */
export const MODULE_CONCURRENCY = 4;
/** Lesson searches concurrent within one module (fallback path). */
export const LESSON_SEARCH_CONCURRENCY = 4;
/** Keyless AI budget per run (~1 generation / 45s per IP). */
export const MAX_AI_CALLS_PER_RUN = 2;
/** Lesson search page size before quality filtering (retries). */
export const LESSON_SEARCH_COUNT = 15;
/** Broad initial queries ask for more candidates in one request. */
export const LESSON_INITIAL_SEARCH_COUNT = 25;
/**
 * Polite cap on lesson searches per module, initial targeted
 * queries + quality-driven retries combined (results are cached
 * device-locally by the service, so retries are usually free).
 */
export const MAX_LESSON_SEARCHES_PER_MODULE = 10;
/** Widened-query retry rounds when assembly quality is below bar. */
export const MAX_LESSON_RETRY_ROUNDS = 2;

export type ModulePrepStatus = "preparing" | "ready" | "partial";

export interface ModulePrepRecord {
  status: ModulePrepStatus;
  catalogSubjectId: string | null;
  catalogModuleId: string | null;
  lessons: number;
  questions: number;
  flashcards: number;
  updatedAt: string;
  /** Assembly self-check 0..100 from the identification engine. */
  lessonQuality?: number;
  /** Submodules with an identified lesson / total submodules. */
  lessonCoverage?: { covered: number; total: number };
  /**
   * Flashcards are decoupled (v3): true while this module's cards
   * are still deferred/lazy. Tracked separately — never part of
   * ready status or queue incompleteness.
   */
  flashcardsPending?: boolean;
}

/** A module (root topic) to populate, resolved against the profile. */
export interface ModuleTarget {
  catalogSubjectId: string | null;
  catalogModuleId: string | null;
  subjectName: string;
  moduleName: string;
  subtopics: string[];
  enemDiscipline: string | null;
  level?: StudyLevel;
  /** Local learning signals for lesson ranking (optional). */
  adaptiveSignals?: AdaptiveSignals;
  profileSubjectId: string;
  profileTopicId: string;
  /** Content already present (dedup + missing-part detection). */
  existing: {
    lessonExternalIds: ReadonlySet<string>;
    lessonTitles: ReadonlySet<string>;
    questionPrompts: ReadonlySet<string>;
    flashcardFronts: ReadonlySet<string>;
    lessons: number;
    questions: number;
    flashcards: number;
    /** Existing lessons for reassembly ordering (progress preserved). */
    lessonDetails?: ExistingLesson[];
  };
}

export interface ExistingLesson {
  id: string;
  title: string;
  description: string | null;
  completedAt: string | null;
  sortOrder: number;
  /** Opened-but-not-completed is the local "skipped" signal. */
  lastOpenedAt?: string | null;
  /** Channel when known (device-local meta; not in the profile). */
  channelTitle?: string | null;
  providerRef?: string | null;
}

export interface ModulePrepOutcome {
  target: ModuleTarget;
  status: ModulePrepStatus;
  lessonsAdded: number;
  questionsAdded: number;
  flashcardsAdded: number;
  /**
   * Blocking parts still missing after this run. Flashcards are
   * decoupled and never listed here (see flashcardsDeferred).
   */
  missing: ("lessons" | "questions")[];
  /** Flashcards still deferred to a later near-use fill. */
  flashcardsDeferred?: boolean;
  /**
   * Background flashcard generation for this module, when scheduled
   * (resolves with cards added, never rejects). The run does not
   * await it unless explicit-complete mode was requested.
   */
  flashcardsTask?: Promise<number>;
  /** Identification-engine self-check for the assembled lessons. */
  lessonQuality?: number;
  lessonCoverage?: { covered: number; total: number };
  /** Lesson searches spent (initial + retries, capped). */
  lessonSearches?: number;
}

export interface ModulePrepProgress {
  phase: "lessons" | "questions" | "flashcards";
  moduleName: string;
  done: number;
  total: number;
}

/**
 * Injected effects. The service supplies real discovery/AI/save
 * implementations; tests supply mocks. Every fetch returns
 * already-validated candidates/drafts; every save persists through
 * the existing repositories with provenance.
 */
export interface ModulePrepDeps {
  searchLessons(query: string, count: number, signal?: AbortSignal): Promise<LessonCandidate[]>;
  saveLessons(target: ModuleTarget, lessons: PlannedLesson[]): Promise<number>;
  /** Reorder existing lessons into the learning line (optional). */
  reorderLessons?(
    target: ModuleTarget,
    ordered: { id: string; sortOrder: number; description: string | null }[],
  ): Promise<void>;
  /**
   * Expanded official bank questions for the module subject,
   * keyword-ranked by module. Optional for older test doubles;
   * the real service always provides it. Tried before ENEM/AI.
   */
  searchExpandedQuestions?(
    target: ModuleTarget,
    count: number,
    signal?: AbortSignal,
  ): Promise<QuestionCandidate[]>;
  saveExpandedQuestions?(target: ModuleTarget, questions: QuestionCandidate[]): Promise<number>;
  /** ENEM questions for a discipline, keyword-filtered by module. */
  searchEnemQuestions(
    discipline: string,
    keyword: string,
    count: number,
    signal?: AbortSignal,
  ): Promise<QuestionCandidate[]>;
  saveEnemQuestions(target: ModuleTarget, questions: QuestionCandidate[]): Promise<number>;
  generateQuestions(
    target: ModuleTarget,
    count: number,
    signal?: AbortSignal,
  ): Promise<QuestionDraft[]>;
  saveAiQuestions(target: ModuleTarget, drafts: QuestionDraft[]): Promise<number>;
  generateFlashcards(
    target: ModuleTarget,
    count: number,
    signal?: AbortSignal,
  ): Promise<FlashcardDraft[]>;
  saveFlashcards(target: ModuleTarget, drafts: FlashcardDraft[]): Promise<number>;
  /**
   * Local learning signals per target (completed/skipped channels
   * and roles, accuracy). Optional; target.adaptiveSignals wins.
   */
  adaptiveSignals?(
    target: ModuleTarget,
  ): AdaptiveSignals | undefined | Promise<AdaptiveSignals | undefined>;
  onProgress?(progress: ModulePrepProgress): void;
  /** M12: meaningful best-effort failures (diagnostics). */
  onError?(code: string, error: unknown): void;
  /** Persist status as soon as it changes (background-safe). */
  onStatus?(topicId: string, record: ModulePrepRecord): void | Promise<void>;
  now?(): string;
}

/* Lesson quality filter ---------------------------------------------- */

const REJECT_TITLE_PATTERNS = [
  /\bcompilad[oa]\b/,
  /\bcompilation\b/,
  /\bao vivo\b/,
  /\baovivo\b/,
  /\blive\b/,
  /\bshorts?\b/,
  /#shorts/,
  /\bmaratona\b/,
  /\brevisao (completa|geral|final)\b/,
  /\bcurso completo\b/,
  /\bplaylist\b/,
  /\bpodcast\b/,
  /\btrailer\b/,
  /\bteaser\b/,
  /\blyrics?\b/,
  /\bletra da musica\b/,
];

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
  "aos",
  "um",
  "uma",
  "the",
  "of",
  "and",
  "to",
  "in",
  "for",
]);

export function significantTokens(text: string): string[] {
  return normalizeSearchText(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/** 0..1 share of wanted tokens present in the candidate title. */
export function relevanceScore(title: string, wantedTokens: readonly string[]): number {
  if (wantedTokens.length === 0) return 0;
  const titleTokens = new Set(significantTokens(title));
  const hits = wantedTokens.filter((token) => titleTokens.has(token)).length;
  return hits / wantedTokens.length;
}

export interface LessonFilterOptions {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
  existingExternalIds?: ReadonlySet<string>;
  existingTitles?: ReadonlySet<string>;
  cap?: number;
}

/**
 * Rank + filter lesson candidates for a module. Rejects:
 * compilations/lives/shorts/marathons (title patterns), duration
 * outside 3min..2h30 when known (shorts/clips and marathon dumps),
 * duplicates by video id and normalized title, and titles with no
 * relevance to subject/module/subtopics. Prefers module-token
 * relevance, then a sane lesson length (8–45min sweet spot).
 */
export function filterLessonsForModule(
  candidates: readonly LessonCandidate[],
  options: LessonFilterOptions,
): LessonCandidate[] {
  const cap = options.cap ?? LESSONS_PER_MODULE;
  const moduleTokens = significantTokens(options.moduleName);
  const subjectTokens = significantTokens(options.subjectName);
  const subtopicTokens = (options.subtopics ?? []).flatMap(significantTokens);
  const seenIds = new Set(options.existingExternalIds ?? []);
  const seenTitles = new Set(options.existingTitles ?? []);

  const scored: { candidate: LessonCandidate; score: number }[] = [];
  for (const candidate of candidates) {
    const normalizedTitle = normalizeSearchText(candidate.title);
    if (!normalizedTitle || seenIds.has(candidate.externalId) || seenTitles.has(normalizedTitle)) {
      continue;
    }
    if (REJECT_TITLE_PATTERNS.some((pattern) => pattern.test(normalizedTitle))) continue;
    const duration = candidate.durationSeconds;
    if (duration !== null && (duration < 180 || duration > 9000)) continue;

    const moduleScore = relevanceScore(candidate.title, moduleTokens);
    const subtopicScore = relevanceScore(candidate.title, subtopicTokens);
    const subjectScore = relevanceScore(candidate.title, subjectTokens);
    // Must touch the module (or a subtopic); subject-only is too vague
    // unless the module name itself is a single generic token.
    if (moduleScore === 0 && subtopicScore === 0) continue;

    let score = moduleScore * 3 + subtopicScore * 2 + subjectScore;
    if (duration !== null) {
      if (duration >= 480 && duration <= 2700) score += 0.5;
      else if (duration > 5400) score -= 0.5;
    }
    if (candidate.thumbnailUrl) score += 0.1;
    scored.push({ candidate, score });
    seenIds.add(candidate.externalId);
    seenTitles.add(normalizedTitle);
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, cap)
    .map((entry) => entry.candidate);
}

/** Search query for a module: subject + module, lesson-flavored. */
export function lessonQueryFor(target: Pick<ModuleTarget, "subjectName" | "moduleName">): string {
  return `${target.subjectName} ${target.moduleName} aula`;
}

/* Question / flashcard dedup ------------------------------------------ */

/**
 * Fill-time dedup (cross-source, Gabriel 2026-12-23): fingerprint
 * stem normalization (diacritics/math glyphs/numbering) plus
 * near-duplicate detection against the banked prompts and within
 * the batch, so an unofficial/AI copy of a banked question never
 * enters twice. The save path (discovery-service/ai-service)
 * re-checks against the full bank with tier-aware official-wins
 * replacement; this gate keeps fill quotas honest before saving.
 */
export function dedupQuestions<
  T extends { prompt: string; externalId?: string } & Partial<DedupQuestionLike>,
>(
  items: readonly T[],
  existingPrompts: ReadonlySet<string>,
  cap: number,
  existingExternalIds?: ReadonlySet<string>,
): T[] {
  const seenStems = new Set([...existingPrompts].map((prompt) => normalizeQuestionStem(prompt)));
  const seenIds = new Set(existingExternalIds ?? []);
  const kept: T[] = [];
  for (const item of items) {
    const stem = normalizeQuestionStem(item.prompt);
    if (!stem || seenStems.has(stem)) continue;
    if (item.externalId && seenIds.has(item.externalId)) continue;
    if (kept.some((entry) => areDuplicateQuestions(entry, item).duplicate)) continue;
    seenStems.add(stem);
    if (item.externalId) seenIds.add(item.externalId);
    kept.push(item);
    if (kept.length >= cap) break;
  }
  return kept;
}

export function dedupFlashcards(
  drafts: readonly FlashcardDraft[],
  existingFronts: ReadonlySet<string>,
  cap: number,
): FlashcardDraft[] {
  const seen = new Set(existingFronts);
  const out: FlashcardDraft[] = [];
  for (const draft of drafts) {
    const key = normalizeSearchText(draft.front);
    if (!key || !draft.back.trim() || seen.has(key)) continue;
    seen.add(key);
    out.push(draft);
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Difficulty spread for AI questions: request a mix instead of one
 * level. The pipeline asks for medium and the validator keeps what
 * passes; this helper orders saved drafts easy→hard for study flow.
 */
export function sortByDifficulty<T extends { difficulty: string }>(items: readonly T[]): T[] {
  const rank: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
  return [...items].sort((a, b) => (rank[a.difficulty] ?? 1) - (rank[b.difficulty] ?? 1));
}

/* Status / progress ----------------------------------------------------- */

/**
 * Ready = lessons + questions present (v3). Flashcards are tracked
 * separately in the record and never block readiness — a module
 * with a learning line and practice questions is ready to study
 * while its cards are still lazy-generated.
 */
export function deriveStatus(counts: {
  lessons: number;
  questions: number;
  flashcards: number;
}): ModulePrepStatus {
  return counts.lessons > 0 && counts.questions > 0 ? "ready" : "partial";
}

/**
 * Queue incompleteness (v3): a module still needs assembly when it
 * has no lessons, or fewer than a full line without a prebuilt
 * line to offer, or no questions. Flashcards are excluded (lazy);
 * explicit-complete mode also counts missing flashcards.
 */
export function isModuleIncomplete(
  target: Pick<ModuleTarget, "catalogSubjectId" | "catalogModuleId" | "existing">,
  options?: { explicit?: boolean },
): boolean {
  const { lessons, questions, flashcards } = target.existing;
  if (questions === 0) return true;
  if (lessons === 0) return true;
  if (
    lessons < LESSONS_PER_MODULE &&
    !hasPrebuiltLine(target.catalogSubjectId, target.catalogModuleId)
  ) {
    return true;
  }
  if (options?.explicit && flashcards === 0) return true;
  return false;
}

export interface ModuleProgress {
  lessonsTotal: number;
  lessonsCompleted: number;
  questions: number;
  flashcardsDue: number;
  flashcardsTotal: number;
  /** 0..1 — lesson completion weighted with practice presence. */
  fraction: number;
}

export function moduleProgress(input: {
  lessons: readonly { completedAt: string | null }[];
  questions: number;
  flashcards: readonly { dueAt: string }[];
  nowIso: string;
}): ModuleProgress {
  const lessonsTotal = input.lessons.length;
  const lessonsCompleted = input.lessons.filter((lesson) => lesson.completedAt !== null).length;
  const flashcardsDue = input.flashcards.filter((card) => card.dueAt <= input.nowIso).length;
  const lessonFraction = lessonsTotal === 0 ? 0 : lessonsCompleted / lessonsTotal;
  const fraction = Math.min(
    1,
    lessonFraction * 0.7 +
      (input.questions > 0 ? 0.15 : 0) +
      (input.flashcards.length > 0 ? 0.15 : 0),
  );
  return {
    lessonsTotal,
    lessonsCompleted,
    questions: input.questions,
    flashcardsDue,
    flashcardsTotal: input.flashcards.length,
    fraction,
  };
}

/**
 * Next module by progress: first module (in order) that is not
 * fully completed; falls back to the first module.
 */
export function nextModuleByProgress<T extends { progress: ModuleProgress }>(
  modules: readonly T[],
): T | null {
  if (modules.length === 0) return null;
  return (
    modules.find(
      (entry) =>
        entry.progress.lessonsTotal === 0 ||
        entry.progress.lessonsCompleted < entry.progress.lessonsTotal,
    ) ?? modules[0]!
  );
}

/* Answer hiding ---------------------------------------------------------- */

/**
 * Options for a question preview WITHOUT any correct-answer signal:
 * plain option texts, in order. Previews must render this (plus a
 * spoiler toggle, default off) — never the payload's correctIndex.
 */
export function previewOptions(payload: unknown): string[] {
  if (
    payload !== null &&
    typeof payload === "object" &&
    "options" in payload &&
    Array.isArray((payload as { options: unknown }).options)
  ) {
    return ((payload as { options: unknown[] }).options ?? []).filter(
      (option): option is string => typeof option === "string",
    );
  }
  return [];
}

/* Learning-line merge (reassembly) -------------------------------------- */

/**
 * Merge existing lessons with newly planned ones into one ordered
 * line. Existing lessons keep id/completion; only sortOrder and
 * the path-meta header change. Role/submodule for existing lessons
 * come from stored meta when present, else title inference.
 */
export function mergeLearningLine(
  existing: readonly ExistingLesson[],
  planned: readonly PlannedLesson[],
  subtopics: readonly string[],
): {
  existingOrder: { id: string; sortOrder: number; description: string | null }[];
  stepByExternalId: Map<string, number>;
} {
  interface Entry {
    role: LessonRole;
    submoduleIndex: number;
    tiebreak: number;
    existing?: ExistingLesson;
    planned?: PlannedLesson;
  }
  const entries: Entry[] = [];
  for (const lesson of existing) {
    const meta = decodePathMeta(lesson.description);
    const submoduleIndex = meta?.submoduleName
      ? subtopics.findIndex(
          (sub) => normalizeSearchText(sub) === normalizeSearchText(meta.submoduleName!),
        )
      : -1;
    entries.push({
      role: meta?.role ?? classifyRole(lesson.title),
      submoduleIndex,
      tiebreak: lesson.sortOrder,
      existing: lesson,
    });
  }
  for (const entry of planned) {
    entries.push({
      role: entry.role,
      submoduleIndex: entry.submoduleIndex,
      tiebreak: entry.step,
      planned: entry,
    });
  }
  entries.sort((a, b) => {
    const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
    if (roleDiff !== 0) return roleDiff;
    if (a.role === "theory" && a.submoduleIndex !== b.submoduleIndex) {
      return (
        (a.submoduleIndex < 0 ? 99 : a.submoduleIndex) -
        (b.submoduleIndex < 0 ? 99 : b.submoduleIndex)
      );
    }
    return a.tiebreak - b.tiebreak;
  });
  const existingOrder: { id: string; sortOrder: number; description: string | null }[] = [];
  const stepByExternalId = new Map<string, number>();
  entries.forEach((entry, index) => {
    const step = index + 1;
    if (entry.planned) stepByExternalId.set(entry.planned.candidate.externalId, step);
    if (entry.existing) {
      const meta = encodePathMeta({
        candidate: entry.planned?.candidate ?? ({} as LessonCandidate),
        role: entry.role,
        submoduleIndex: entry.submoduleIndex,
        submoduleName: entry.submoduleIndex >= 0 ? (subtopics[entry.submoduleIndex] ?? null) : null,
        step,
        score: 0,
      });
      const rest = (entry.existing.description ?? "")
        .replace(/\[goStudy:path[^\]]*\]\s*/g, "")
        .trim();
      existingOrder.push({
        id: entry.existing.id,
        sortOrder: step,
        description: rest ? `${meta}\n${rest}` : meta,
      });
    }
  });
  return { existingOrder, stepByExternalId };
}

/* Pipeline ----------------------------------------------------------------- */

function recordFor(
  target: ModuleTarget,
  status: ModulePrepStatus,
  counts: { lessons: number; questions: number; flashcards: number },
  now: string,
  lessonAssessment?: { quality: number; covered: number; total: number },
  flashcardsPending?: boolean,
): ModulePrepRecord {
  return {
    status,
    catalogSubjectId: target.catalogSubjectId,
    catalogModuleId: target.catalogModuleId,
    lessons: counts.lessons,
    questions: counts.questions,
    flashcards: counts.flashcards,
    updatedAt: now,
    ...(lessonAssessment
      ? {
          lessonQuality: lessonAssessment.quality,
          lessonCoverage: {
            covered: lessonAssessment.covered,
            total: lessonAssessment.total,
          },
        }
      : {}),
    ...(flashcardsPending !== undefined ? { flashcardsPending } : {}),
  };
}

export interface PrepareModulesOptions {
  /**
   * Subject the user just tapped: its modules get flashcard
   * priority (near-use) in this run.
   */
  focusSubjectId?: string | null;
  /**
   * Explicit "Completar" for a module: flashcards are generated
   * for every target and awaited, and live lesson search may top
   * up a short prebuilt line (dead-video refresh path).
   */
  explicit?: boolean;
  /**
   * M4 operation signal (total deadline + profile switch + exit).
   * When it aborts, in-flight fetches cancel and unstarted
   * modules finish as honest partial outcomes — content already
   * saved is kept and the queue resumes on a later mount.
   */
  signal?: AbortSignal;
}

interface ModuleRunState {
  target: ModuleTarget;
  index: number;
  counts: { lessons: number; questions: number; flashcards: number };
  added: { lessons: number; questions: number; flashcards: number };
  missing: ModulePrepOutcome["missing"];
  lessonAssessment?: { quality: number; covered: number; total: number; searches: number };
}

/**
 * Populate modules automatically (v3, bounded-parallel).
 *
 * Per module, lessons and questions run concurrently:
 * - lessons from the shipped prebuilt line (instant, offline);
 *   live search only as fallback (no prebuilt) or explicit refresh,
 *   with broad initial queries + quality-driven retries, searches
 *   concurrent within the module and capped per module;
 * - questions by recipe: expanded bank + ENEM raced in parallel
 *   (expanded picks preferred, ENEM tops up), AI only when both
 *   produce nothing and within the per-run AI budget.
 * Modules run MODULE_CONCURRENCY at a time; outcomes keep target
 * order. Flashcards are decoupled: after lessons/questions, the
 * remaining AI budget generates cards in the background for
 * near-use modules only (first module per subject in this run,
 * focused subject first); the rest stay deferred for later
 * opens/approach and never block readiness or queue completion.
 * Explicit mode awaits flashcards for its targets.
 */
export async function prepareModules(
  targets: readonly ModuleTarget[],
  deps: ModulePrepDeps,
  options: PrepareModulesOptions = {},
): Promise<ModulePrepOutcome[]> {
  const now = deps.now ?? (() => new Date().toISOString());
  let aiCalls = 0;
  /** Reserve one AI call synchronously (parallel-safe budget). */
  const reserveAiCall = (): boolean => {
    if (aiCalls >= MAX_AI_CALLS_PER_RUN) return false;
    aiCalls += 1;
    return true;
  };
  const inRun = targets.slice(0, MAX_MODULES_PER_RUN);
  const deferred = targets.slice(MAX_MODULES_PER_RUN);
  let completed = 0;

  const prepareLessons = async (state: ModuleRunState): Promise<void> => {
    const { target, counts, added } = state;
    if (options.signal?.aborted) {
      if (counts.lessons === 0) state.missing.push("lessons");
      return;
    }
    const existingDetails = target.existing.lessonDetails ?? [];
    const needsReorder =
      existingDetails.length > 0 &&
      existingDetails.some((lesson) => decodePathMeta(lesson.description) === null);
    if (counts.lessons >= LESSONS_PER_MODULE && !needsReorder) return;
    deps.onProgress?.({
      phase: "lessons",
      moduleName: target.moduleName,
      done: completed,
      total: inRun.length,
    });

    const savePlanned = async (planned: PlannedLesson[]): Promise<void> => {
      const merged = mergeLearningLine(existingDetails, planned, target.subtopics);
      if (planned.length > 0) {
        const plannedWithSteps = planned.map((entry) => ({
          ...entry,
          step: merged.stepByExternalId.get(entry.candidate.externalId) ?? entry.step,
        }));
        added.lessons += await deps.saveLessons(target, plannedWithSteps);
        counts.lessons = target.existing.lessons + added.lessons;
      }
      if (deps.reorderLessons && merged.existingOrder.length > 0) {
        await deps.reorderLessons(target, merged.existingOrder);
      }
    };

    try {
      /* Prebuilt-first: the shipped line is the offer. No live
         search unless this is an explicit refresh/top-up. */
      const prebuilt = prebuiltLine(
        target.catalogSubjectId,
        target.catalogModuleId,
        target.subtopics,
      );
      if (prebuilt) {
        const planned = prebuilt.lessons
          .filter(
            (entry) =>
              !target.existing.lessonExternalIds.has(entry.candidate.externalId) &&
              !target.existing.lessonTitles.has(normalizeSearchText(entry.candidate.title)),
          )
          .slice(0, Math.max(0, LESSONS_PER_MODULE - counts.lessons));
        state.lessonAssessment = {
          quality: prebuilt.quality,
          covered: prebuilt.coverage.covered,
          total: prebuilt.coverage.total,
          searches: 0,
        };
        await savePlanned(planned);
        if (!options.explicit || counts.lessons >= LESSONS_PER_MODULE) {
          if (counts.lessons === 0) state.missing.push("lessons");
          return;
        }
        /* Explicit refresh: fall through to live top-up below. */
      }

      /* Live fallback/refresh: broad initial queries concurrently,
         then quality-driven retry rounds (bar/coverage/exercises
         unchanged, per-module search cap unchanged). */
      const pool: LessonCandidate[] = [];
      const seenPool = new Set<string>();
      const triedQueries: string[] = [];
      let searches = 0;
      const searchBatch = async (queries: readonly string[], count: number) => {
        const fresh = queries.filter(
          (query) => !triedQueries.includes(query) && searches < MAX_LESSON_SEARCHES_PER_MODULE,
        );
        const allowed = fresh.slice(0, MAX_LESSON_SEARCHES_PER_MODULE - searches);
        searches += allowed.length;
        triedQueries.push(...allowed);
        const batches = await mapWithConcurrency(
          allowed,
          LESSON_SEARCH_CONCURRENCY,
          async (query) => {
            try {
              return await deps.searchLessons(query, count, options.signal);
            } catch (error) {
              deps.onError?.("module_prep_lesson_search_failed", error);
              return [] as LessonCandidate[];
            }
          },
        );
        for (const batch of batches) {
          for (const candidate of batch) {
            if (seenPool.has(candidate.externalId)) continue;
            seenPool.add(candidate.externalId);
            pool.push(candidate);
          }
        }
      };
      let adaptiveSignals = target.adaptiveSignals;
      if (!adaptiveSignals && deps.adaptiveSignals) {
        try {
          adaptiveSignals = await deps.adaptiveSignals(target);
        } catch (error) {
          deps.onError?.("module_prep_adaptive_signals_failed", error);
          adaptiveSignals = undefined;
        }
      }
      const assemble = () =>
        assembleLessonPathWithAssessment(pool, {
          subjectName: target.subjectName,
          moduleName: target.moduleName,
          subtopics: target.subtopics,
          level: target.level ?? null,
          existingExternalIds: target.existing.lessonExternalIds,
          existingTitles: target.existing.lessonTitles,
          cap: Math.max(0, LESSONS_PER_MODULE - counts.lessons),
          ...(adaptiveSignals ? { adaptiveSignals } : {}),
        });
      await searchBatch(initialLessonQueriesFor(target), LESSON_INITIAL_SEARCH_COUNT);
      let best = assemble();
      for (let round = 0; round < MAX_LESSON_RETRY_ROUNDS; round += 1) {
        if (options.signal?.aborted) break;
        const { assessment } = best;
        const belowBar = assessment.score < LESSON_QUALITY_BAR;
        const uncovered = assessment.coverage.uncoveredIndices.length > 0;
        const missingPractice = assessment.missingRoles.includes("exercises");
        if (!belowBar && !uncovered && !missingPractice) break;
        if (searches >= MAX_LESSON_SEARCHES_PER_MODULE) break;
        const retryQueries = retryQueriesFor(
          {
            subjectName: target.subjectName,
            moduleName: target.moduleName,
            subtopics: target.subtopics,
            level: target.level ?? null,
          },
          assessment,
          triedQueries,
          Math.min(3, MAX_LESSON_SEARCHES_PER_MODULE - searches),
        );
        if (retryQueries.length === 0) break;
        const poolBefore = pool.length;
        await searchBatch(retryQueries, LESSON_SEARCH_COUNT);
        if (pool.length === poolBefore) break;
        const next = assemble();
        if (
          next.assessment.score > best.assessment.score ||
          (next.assessment.score === best.assessment.score &&
            next.lessons.length > best.lessons.length)
        ) {
          best = next;
        }
      }
      if (!state.lessonAssessment || best.lessons.length > 0) {
        state.lessonAssessment = {
          quality: best.assessment.score,
          covered: best.assessment.coverage.coveredIndices.length,
          total: best.assessment.coverage.total,
          searches,
        };
      }
      await savePlanned(best.lessons);
    } catch (error) {
      deps.onError?.("module_prep_lessons_failed", error);
      /* best-effort: missing below */
    }
    if (counts.lessons === 0) state.missing.push("lessons");
  };

  const prepareQuestions = async (state: ModuleRunState): Promise<void> => {
    const { target, counts, added } = state;
    if (counts.questions >= QUESTIONS_PER_MODULE) return;
    if (options.signal?.aborted) {
      if (counts.questions === 0) state.missing.push("questions");
      return;
    }
    deps.onProgress?.({
      phase: "questions",
      moduleName: target.moduleName,
      done: completed,
      total: inRun.length,
    });
    const wanted = QUESTIONS_PER_MODULE - counts.questions;
    const fetchCount = Math.min(20, wanted * 3);
    /* Expanded bank + ENEM raced in parallel (independent sources);
       expanded picks win, ENEM tops up after dedup. One larger
       fetch each instead of sequential small ones. */
    const [expandedResult, enemResult] = await Promise.allSettled([
      deps.searchExpandedQuestions && deps.saveExpandedQuestions
        ? deps.searchExpandedQuestions(target, fetchCount, options.signal)
        : Promise.resolve([] as QuestionCandidate[]),
      // Redação has no objective ENEM discipline: filling it with
      // Linguagens interpretation questions mislabels them as
      // essay practice (2026-12-22 audit). AI/writing only.
      target.enemDiscipline && !(target.catalogSubjectId ?? "").startsWith("redacao")
        ? deps.searchEnemQuestions(
            target.enemDiscipline,
            target.moduleName,
            fetchCount,
            options.signal,
          )
        : Promise.resolve([] as QuestionCandidate[]),
    ]);
    const expandedCandidates = expandedResult.status === "fulfilled" ? expandedResult.value : [];
    const enemCandidates = enemResult.status === "fulfilled" ? enemResult.value : [];
    const seenPrompts = new Set(target.existing.questionPrompts);
    try {
      if (expandedCandidates.length > 0 && deps.saveExpandedQuestions) {
        const picked = dedupQuestions(expandedCandidates, seenPrompts, wanted);
        for (const question of picked) seenPrompts.add(normalizeSearchText(question.prompt));
        if (picked.length > 0) {
          const saved = await deps.saveExpandedQuestions(target, picked);
          added.questions += saved;
          counts.questions += saved;
        }
      }
      if (counts.questions < QUESTIONS_PER_MODULE && enemCandidates.length > 0) {
        const remaining = QUESTIONS_PER_MODULE - counts.questions;
        const picked = dedupQuestions(enemCandidates, seenPrompts, remaining);
        if (picked.length > 0) {
          const saved = await deps.saveEnemQuestions(target, picked);
          added.questions += saved;
          counts.questions += saved;
        }
      }
    } catch (error) {
      deps.onError?.("module_prep_questions_bank_failed", error);
      /* fall through to AI below when still empty */
    }
    // AI only when both banks produced nothing — topping up a
    // partial result would burn the scarce keyless AI budget.
    if (counts.questions === 0 && !options.signal?.aborted && reserveAiCall()) {
      try {
        const drafts = await deps.generateQuestions(
          target,
          QUESTIONS_PER_MODULE - counts.questions,
          options.signal,
        );
        const picked = sortByDifficulty(
          dedupQuestions(drafts, target.existing.questionPrompts, QUESTIONS_PER_MODULE),
        );
        if (picked.length > 0) {
          const saved = await deps.saveAiQuestions(target, picked);
          added.questions += saved;
          counts.questions += saved;
        }
      } catch (error) {
        deps.onError?.("module_prep_questions_ai_failed", error);
        /* best-effort */
      }
    }
    if (counts.questions === 0) state.missing.push("questions");
  };

  const states = await mapWithConcurrency(
    inRun,
    MODULE_CONCURRENCY,
    async (target, index): Promise<ModuleRunState> => {
      const state: ModuleRunState = {
        target,
        index,
        counts: {
          lessons: target.existing.lessons,
          questions: target.existing.questions,
          flashcards: target.existing.flashcards,
        },
        added: { lessons: 0, questions: 0, flashcards: 0 },
        missing: [],
      };
      await deps.onStatus?.(
        target.profileTopicId,
        recordFor(target, "preparing", state.counts, now()),
      );
      /* Lessons + questions pipeline stages in parallel. */
      await Promise.all([prepareLessons(state), prepareQuestions(state)]);
      completed += 1;
      return state;
    },
  );

  /* Flashcards (decoupled): remaining AI budget, near-use first.
     Ready status is published before/without cards; generation
     runs in the background unless explicit-complete. */
  const firstIndexBySubject = new Map<string, number>();
  for (const state of states) {
    const subjectId = state.target.profileSubjectId;
    if (!firstIndexBySubject.has(subjectId)) {
      firstIndexBySubject.set(subjectId, state.index);
    }
  }
  const flashcardCandidates = states
    .filter((state) => state.counts.flashcards < FLASHCARDS_PER_MODULE)
    .sort((a, b) => {
      const focusRank = (state: ModuleRunState) =>
        options.focusSubjectId && state.target.profileSubjectId === options.focusSubjectId ? 0 : 1;
      const nearRank = (state: ModuleRunState) =>
        firstIndexBySubject.get(state.target.profileSubjectId) === state.index ? 0 : 1;
      return focusRank(a) - focusRank(b) || nearRank(a) - nearRank(b) || a.index - b.index;
    });
  const flashcardTasks = new Map<number, Promise<number>>();
  for (const state of flashcardCandidates) {
    if (options.signal?.aborted) break;
    const nearUse =
      options.explicit ||
      (options.focusSubjectId !== null &&
        options.focusSubjectId !== undefined &&
        state.target.profileSubjectId === options.focusSubjectId) ||
      firstIndexBySubject.get(state.target.profileSubjectId) === state.index;
    if (!nearUse) continue;
    if (!reserveAiCall()) break;
    deps.onProgress?.({
      phase: "flashcards",
      moduleName: state.target.moduleName,
      done: completed,
      total: inRun.length,
    });
    const task = (async (): Promise<number> => {
      try {
        const drafts = await deps.generateFlashcards(
          state.target,
          FLASHCARDS_PER_MODULE - state.counts.flashcards,
          options.signal,
        );
        const picked = dedupFlashcards(
          drafts,
          state.target.existing.flashcardFronts,
          FLASHCARDS_PER_MODULE,
        );
        if (picked.length > 0) {
          const saved = await deps.saveFlashcards(state.target, picked);
          state.added.flashcards += saved;
          state.counts.flashcards += saved;
        }
      } catch (error) {
        deps.onError?.("module_prep_flashcards_failed", error);
        /* best-effort; stays deferred for a later fill */
      }
      await deps.onStatus?.(
        state.target.profileTopicId,
        recordFor(
          state.target,
          deriveStatus(state.counts),
          state.counts,
          now(),
          state.lessonAssessment,
          state.counts.flashcards === 0,
        ),
      );
      return state.added.flashcards;
    })();
    flashcardTasks.set(state.index, task);
  }
  if (options.explicit) {
    await Promise.all(flashcardTasks.values());
  }

  const outcomes: ModulePrepOutcome[] = [];
  for (const state of states) {
    const status = deriveStatus(state.counts);
    const flashcardsDeferred = state.counts.flashcards === 0;
    await deps.onStatus?.(
      state.target.profileTopicId,
      recordFor(
        state.target,
        status,
        state.counts,
        now(),
        state.lessonAssessment,
        flashcardsDeferred,
      ),
    );
    const task = flashcardTasks.get(state.index);
    outcomes.push({
      target: state.target,
      status,
      lessonsAdded: state.added.lessons,
      questionsAdded: state.added.questions,
      flashcardsAdded: state.added.flashcards,
      missing: state.missing,
      flashcardsDeferred,
      ...(task && !options.explicit ? { flashcardsTask: task } : {}),
      ...(state.lessonAssessment
        ? {
            lessonQuality: state.lessonAssessment.quality,
            lessonCoverage: {
              covered: state.lessonAssessment.covered,
              total: state.lessonAssessment.total,
            },
            lessonSearches: state.lessonAssessment.searches,
          }
        : {}),
    });
  }

  /* Deferred modules (per-run cap): structure + prebuilt line
     exist, questions fill in a later batch. */
  for (const target of deferred) {
    const counts = {
      lessons: target.existing.lessons,
      questions: target.existing.questions,
      flashcards: target.existing.flashcards,
    };
    const status = deriveStatus(counts);
    await deps.onStatus?.(
      target.profileTopicId,
      recordFor(target, status, counts, now(), undefined, counts.flashcards === 0),
    );
    outcomes.push({
      target,
      status,
      lessonsAdded: 0,
      questionsAdded: 0,
      flashcardsAdded: 0,
      missing: [
        ...(counts.lessons === 0 ? (["lessons"] as const) : []),
        ...(counts.questions === 0 ? (["questions"] as const) : []),
      ],
      flashcardsDeferred: counts.flashcards === 0,
    });
  }
  return outcomes;
}
