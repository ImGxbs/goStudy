/**
 * Online discovery port: find lessons and questions on the internet
 * so learning a subject is not fully manual. Platform-independent
 * (fetch is injected); the app owns secure key storage and all UI.
 * Candidates are previewed/edited by the user and only then saved
 * into the existing Lesson/Question entities — discovery itself
 * persists nothing.
 */
import type {
  Deadline,
  Difficulty,
  Locale,
  ProvenanceTier,
  QuestionPayload,
  QuestionType,
} from "@study-platform/core";

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | undefined;
    signal?: AbortSignal | undefined;
  },
) => Promise<FetchResponseLike>;

export interface DiscoveryCallOptions {
  /** User's own key (BYOK) when the provider requires one. */
  apiKey?: string | null | undefined;
  fetchFn?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
  /** Per-request timeout cap. */
  timeoutMs?: number | undefined;
  /**
   * Pre-APK M4: TOTAL wall-clock budget for the whole operation
   * across every request it makes (instance fallback, batches,
   * retries, pacing sleeps). Each attempt gets at most the
   * remaining budget; expiry surfaces as a typed `timeout` (or
   * partial results where the provider can keep them), never as
   * an unbounded hang. Defaults are per provider.
   */
  totalTimeoutMs?: number | undefined;
  /** Internal: operation deadline set by attemptOptions (M4). */
  deadline?: Deadline | undefined;
  /** Injected randomness for option shuffling (tests pin it). */
  random?: (() => number) | undefined;
  /**
   * Keyless multi-instance providers only: base URL of the instance
   * that last worked (cached by the app), tried before the built-in
   * ordered list. Ignored when it is not a known instance.
   */
  preferredInstance?: string | null | undefined;
  /**
   * Keyless multi-instance providers only: called with the base URL
   * of the instance that served a non-empty result, so the app can
   * cache it as the next `preferredInstance`.
   */
  onInstanceSuccess?: ((baseUrl: string) => void) | undefined;
  /** Injected pacing/backoff sleep (tests pin it to instant). */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

export const DEFAULT_TIMEOUT_MS = 30_000;
export const MAX_LESSON_RESULTS = 25;
export const MAX_QUESTION_RESULTS = 20;

export function clampResultCount(count: number, max: number): number {
  if (!Number.isFinite(count)) return 10;
  return Math.min(max, Math.max(1, Math.trunc(count)));
}

/* Lessons ------------------------------------------------------------ */

export interface LessonSearchRequest {
  /** Search text (subject/topic name or free text). Sent to provider. */
  query: string;
  locale: Locale;
  count: number;
  /** Provider page token for "load more", when supported. */
  pageToken?: string | null;
}

export interface LessonCandidate {
  providerId: string;
  /** Provider-native id (YouTube video id) — duplicate detection key. */
  externalId: string;
  title: string;
  description: string | null;
  channelTitle: string | null;
  /** Canonical watch URL on the original platform. */
  url: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  publishedAt: string | null;
  /** Human-readable source attribution shown in the UI. */
  attribution: string;
  /** Exact view count when the source exposes it (quality signal). */
  viewCount?: number | null;
  /** Stable channel id/handle when exposed (series coherence). */
  channelId?: string | null;
  /** Chapter titles when exposed (submodule coverage signal). */
  chapterTitles?: string[];
  verifiedChannel?: boolean;
}

export interface LessonSearchResult {
  providerId: string;
  candidates: LessonCandidate[];
  nextPageToken: string | null;
}

export interface LessonDiscoveryProvider {
  id: string;
  displayNameKey: string;
  requiresApiKey: boolean;
  attribution: string;
  searchLessons(
    request: LessonSearchRequest,
    options: DiscoveryCallOptions,
  ): Promise<LessonSearchResult>;
  /** Cheap authenticated call proving the key works. Throws typed. */
  testConnection(options: DiscoveryCallOptions): Promise<void>;
}

/* Questions ---------------------------------------------------------- */

export type EnemDiscipline = "linguagens" | "ciencias-humanas" | "ciencias-natureza" | "matematica";

export interface QuestionSearchRequest {
  count: number;
  /**
   * Expanded bank only: stop fetching further batches once this
   * many accepted candidates are in hand, even when `count` (the
   * return cap, which may include cache surplus) is not reached.
   * Without it, a thin pool (e.g. ETEC vestibulinho Fixação) burns
   * every slow batch chasing surplus the session does not need.
   * Defaults to `count`.
   */
  minCount?: number | null;
  /** ENEM: exam year. Expanded bank: exact exam year when set. */
  year?: number | null;
  /** ENEM: knowledge area. OpenTDB: ignored. */
  discipline?: EnemDiscipline | null;
  /**
   * Keyword matched client-side within the fetched batch. Expanded
   * bank: matches rank first and non-matches still fill the batch,
   * unless `keywordStrict` is set (manual search UI).
   */
  keyword?: string | null;
  keywordStrict?: boolean | null;
  /** OpenTDB: numeric category id. ENEM: ignored. */
  categoryId?: number | null;
  /**
   * OpenTDB difficulty; ENEM carries none upstream. Expanded bank:
   * estimated difficulty (banca/nivel heuristic, never official);
   * exact matches rank first, nearest difficulty fills the rest.
   * Null returns a balanced easy/medium/hard mix.
   */
  difficulty?: Difficulty | null;
  /** OpenTDB type filter ("multiple" | "boolean"); ENEM is always MC. */
  questionType?: "multiple_choice" | "true_false" | null;
  /** ENEM: start index within the discipline block ("load more"). */
  offset?: number | null;
  /* Expanded bank only (ignored by ENEM/OpenTDB) --------------------- */
  /** Banca codes to draw from (e.g. ["fuvest", "unicamp"]). */
  bancas?: readonly string[] | null;
  /** Dataset nivel (vestibular, enem, olimpiada, militar, ...). */
  nivel?: string | null;
  /**
   * Dataset materia value (matematica, fisica, portugues, ...).
   * Filtered client-side: the endpoint rejects list-column
   * predicates (verified live 2026-12-22).
   */
  materia?: string | null;
  /** Dataset area value (ENEM: linguagens, ciencias_natureza, ...). */
  area?: string | null;
  /**
   * Oldest exam year accepted (default 2005 for practice).
   * Expanded bank hard floor is 2000: values below it are clamped
   * up, so a last-resort fill can relax to 2000 but never older.
   */
  minYear?: number | null;
  /**
   * Expanded bank only: minimum text-extraction confidence
   * (default 80). Hard floor is 70: values below it are clamped
   * up. Only an explicit last-resort fill may pass 70; the
   * default search never relaxes.
   */
  minConfidence?: number | null;
  /** Deterministic sampling seed (daily set, tests). */
  seed?: string | null;
  /** External ids already in the local bank; skipped when possible. */
  excludeExternalIds?: readonly string[] | null;
  /** Expanded bank: restrict to one formato (default both). */
  formato?: "multipla_escolha" | "certo_errado" | null;
  /**
   * Unofficial banks only: catalog subject id the fill/search is
   * for (informatica, direito-civil, atualidades, ...). Each
   * unofficial provider maps it to its own subjects/categories and
   * returns nothing honest for subjects it does not cover.
   */
  catalogSubjectId?: string | null;
}

export interface QuestionCandidate {
  providerId: string;
  externalId: string;
  type: QuestionType;
  prompt: string;
  /** Null when the source has no explanation (both sources today). */
  explanation: string | null;
  difficulty: Difficulty;
  payload: QuestionPayload;
  /** Source category/discipline label, when known. */
  category: string | null;
  /** Attribution + license, preserved on save and shown in preview. */
  attribution: string;
  license: string;
  sourceUrl: string | null;
  /** True when the original question references images (ENEM). */
  hasImages: boolean;
  /**
   * Officially annulled booklet slot (past exams, 2026-12-26):
   * payload.correctIndex is null, there is no gabarito. Only the
   * past-exam path may save/draw it (in its original slot);
   * fill/bank pools must exclude it.
   */
  annulled?: boolean;
  /* Expanded bank provenance (null/absent for other providers) ------- */
  /** Banca code (fuvest, unicamp, espcex, ...). */
  banca?: string | null;
  /** Human banca name as published by the dataset (FUVEST, ...). */
  bancaNome?: string | null;
  /** Exam year. */
  year?: number | null;
  /** Dataset materias declared for the question (may be empty). */
  subjects?: readonly string[];
  /** Dataset area (ENEM knowledge area), when declared. */
  area?: string | null;
  /**
   * Concurso órgão/cargo (R2.14) — only when a source actually
   * declares them. No current keyless source does (expanded bank is
   * vestibular/military/ENEM), so these stay null today and the
   * filters only appear where metadata exists; never invented.
   */
  orgao?: string | null;
  cargo?: string | null;
  /**
   * Explicit provenance tier (Gabriel, 2026-12-23): official exam
   * sources declare "official"; third-party banks declare
   * "unofficial" and are labeled "banco não oficial" in preview,
   * bank, session and review. Absent = derived from providerId at
   * save time (expanded-bank/enem official, anything else
   * unofficial until declared).
   */
  provenanceTier?: ProvenanceTier | null;
  /** Human source name preserved on save for labeling. */
  sourceName?: string | null;
  /**
   * Honest provenance caveat preserved on save (e.g. an official
   * question admitted only by a last-resort gate relaxation:
   * pre-2005 year or reduced extraction confidence). Null for
   * questions that pass the default gates.
   */
  provenanceNote?: string | null;
  /** Catalog subject this candidate belongs to (unofficial banks). */
  catalogSubjectId?: string | null;
  /**
   * Restricted surface (idea 8 recovery, 2026-12-25): only the
   * exam area / macro part is proven, the discipline is a
   * low-confidence guess recorded in provenanceNote. Such rows
   * ship in the seed and the bank (banca/area surfaces) but never
   * enter subject pools — Fixação, subject assignment, subject
   * counts or per-subject stats — so the guess cannot pollute
   * them. Absent/false = ordinary subject-classified candidate.
   */
  restrictedSurface?: boolean | null;
}

export interface QuestionSearchResult {
  providerId: string;
  candidates: QuestionCandidate[];
  /** Expanded bank: gated pool size upstream, when known. */
  totalAvailable?: number | null;
}

export interface QuestionDiscoveryProvider {
  id: string;
  displayNameKey: string;
  requiresApiKey: boolean;
  attribution: string;
  license: string;
  searchQuestions(
    request: QuestionSearchRequest,
    options: DiscoveryCallOptions,
  ): Promise<QuestionSearchResult>;
}
