/**
 * Online discovery (pre-Stage 8 step, decision D10 resolved):
 * provider port + YouTube lesson search (keyless by default:
 * InnerTube web-client endpoint first, community Invidious/Piped
 * instances as fallback; official API with the user's own key as
 * an optional alternative) + ENEM/OpenTDB
 * question search (no key, licensed sources). Platform-independent;
 * the app owns secure key storage, preview/edit, and saving into
 * the existing Lesson/Question entities.
 */
import { enemProvider } from "./enem";
import { expandedBankProvider } from "./expanded-bank";
import { keylessYoutubeProvider } from "./keyless-youtube";
import { openTdbProvider } from "./opentdb";
import { UNOFFICIAL_PROVIDERS } from "./unofficial-bank";
import type { LessonDiscoveryProvider, QuestionDiscoveryProvider } from "./port";
import { youtubeProvider } from "./youtube";

export * from "./errors";
export * from "./port";
export {
  keylessYoutubeProvider,
  KEYLESS_SEARCH_TOTAL_TIMEOUT_MS,
  KEYLESS_YOUTUBE_PROVIDER_ID,
  KEYLESS_YOUTUBE_ATTRIBUTION,
  KEYLESS_INSTANCES,
  encodeKeylessPageToken,
  parseKeylessPageToken,
  parseLengthText,
  type KeylessInstance,
  type KeylessInstanceFamily,
  type KeylessMethod,
  type KeylessPageToken,
} from "./keyless-youtube";
export {
  youtubeProvider,
  YOUTUBE_PROVIDER_ID,
  YOUTUBE_ATTRIBUTION,
  parseIso8601Duration,
} from "./youtube";
export {
  fetchKeylessVideoMetadata,
  fetchOfficialVideoMetadata,
  probeVideoAvailability,
  VIDEO_METADATA_TOTAL_TIMEOUT_MS,
  OFFICIAL_METADATA_TOTAL_TIMEOUT_MS,
  type VideoAvailability,
  parseOembed,
  parseInvidiousVideo,
  parsePipedStreams,
  parseOfficialVideos,
  type VideoMetadata,
} from "./video-metadata";
export { enemProvider, ENEM_PROVIDER_ID, ENEM_ATTRIBUTION, ENEM_LICENSE, ENEM_YEARS } from "./enem";
export {
  expandedBankProvider,
  EXPANDED_BANK_PROVIDER_ID,
  EXPANDED_BANK_ATTRIBUTION,
  EXPANDED_BANK_LICENSE,
  EXPANDED_BANK_DATASET_URL,
  EXPANDED_BANK_TIMEOUT_MS,
  EXPANDED_BANK_TOTAL_TIMEOUT_MS,
  EXPANDED_BANK_MAX_RESULTS,
  EXPANDED_BANK_DEFAULT_MIN_YEAR,
  EXPANDED_BANK_MIN_CONFIDENCE,
  EXPANDED_BANK_LAST_RESORT_MIN_YEAR,
  EXPANDED_BANK_LAST_RESORT_MIN_CONFIDENCE,
  CERTO_ERRADO_TRACK_BANCAS,
  certoErradoBancasForTrack,
  effectiveExpandedMinYear,
  effectiveExpandedMinConfidence,
  EXPANDED_BANCAS,
  EASY_BANCAS,
  MEDIUM_BANCAS,
  HARD_BANCAS,
  ALL_PRACTICE_BANCAS,
  TRACK_BANCAS,
  VESTIBULINHO_SIMILAR_BANCAS,
  CATALOG_SUBJECT_MATERIAS,
  bancaInfo,
  bancasForDifficulty,
  bancasForTrack,
  materiasForCatalogSubject,
  materiaForCatalogSubject,
  materiaKeywordScore,
  guessMateria,
  parseEmbeddedAlternatives,
  cleanExamExtractionArtifacts,
  mergedQuestionReason,
  isMergedQuestion,
  evaluateExpandedRow,
  estimateDifficulty,
  missingContextReason,
  buildExpandedBankWhere,
  ENEM_AREA_FOR_MATERIA,
  stripStatementPrefix,
  selectExpandedCandidates,
  clearExpandedBankCache,
  type BancaInfo,
  type ExpandedRejectReason,
  type ParsedAlternatives,
} from "./expanded-bank";
export {
  OFFICIAL_ARCHIVES,
  OFFICIAL_ARCHIVE_PROVIDER_ID,
  VESTIBULINHO_MANIFEST,
  classifyOfficialMateria,
  extractOfficialEdition,
  fetchOfficialPdfBytes,
  isAllowlistedPdfUrl,
  officialArchiveFor,
  officialStemHash,
  parseCombinedGabaritoQuadro,
  parseComentadaGabarito,
  parseOfficialExamText,
  parseOfficialExamTextWithReport,
  parseOfficialGabarito,
  splitOfficialExamBlocks,
  vestibulinhoManifestFor,
  type OfficialArchive,
  type OfficialExamMeta,
  type OfficialExamParseReport,
  type OfficialExtractionReport,
  type OfficialExtractionResult,
  type OfficialGabarito,
  type OfficialGabaritoKind,
  type OfficialMateriaClassification,
  type OfficialPdfFetch,
  type VestibulinhoManifestEntry,
} from "./official-archives";
export {
  mmmluProvider,
  triviaApiProvider,
  oabProvider,
  poscompProvider,
  UNOFFICIAL_PROVIDERS,
  UNOFFICIAL_PROVIDER_IDS,
  MMMLU_PROVIDER_ID,
  TRIVIA_API_PROVIDER_ID,
  OAB_PROVIDER_ID,
  POSCOMP_PROVIDER_ID,
  MMMLU_ATTRIBUTION,
  MMMLU_LICENSE,
  MMMLU_DATASET_URL,
  TRIVIA_API_ATTRIBUTION,
  TRIVIA_API_LICENSE,
  OAB_ATTRIBUTION,
  OAB_LICENSE,
  OAB_DATASET_URL,
  POSCOMP_ATTRIBUTION,
  POSCOMP_LICENSE,
  POSCOMP_DATASET_URL,
  UNOFFICIAL_TIMEOUT_MS,
  UNOFFICIAL_TOTAL_TIMEOUT_MS,
  UNOFFICIAL_MAX_RESULTS,
  MMMLU_SUBJECTS,
  mmmluSubjectsForCatalog,
  catalogForMmmluSubject,
  evaluateMmmluRow,
  TRIVIA_CATEGORIES,
  triviaCategoriesForCatalog,
  parseTriviaQuestion,
  OAB_TYPES_BY_CATALOG,
  OAB_KEYWORDS,
  classifyOabSubject,
  oabCatalogSubject,
  evaluateOabRow,
  evaluatePoscompRow,
  unofficialGateReason,
  type MmmluSubjectInfo,
} from "./unofficial-bank";
export {
  openTdbProvider,
  OPENTDB_PROVIDER_ID,
  OPENTDB_ATTRIBUTION,
  OPENTDB_LICENSE,
  OPENTDB_CATEGORIES,
  shuffleOptions,
} from "./opentdb";

/** Keyless first: it is the default; BYOK YouTube stays optional. */
export const LESSON_PROVIDERS: readonly LessonDiscoveryProvider[] = [
  keylessYoutubeProvider,
  youtubeProvider,
];
/**
 * Official first (expanded bank, ENEM), then the unofficial banks
 * (MMMLU/OAB/POSCOMP pt-BR, Trivia API English — all labeled
 * "banco não oficial"), then Open Trivia DB. AI is not a discovery
 * provider; it stays the capped last resort in the fill chain.
 */
export const QUESTION_PROVIDERS: readonly QuestionDiscoveryProvider[] = [
  expandedBankProvider,
  enemProvider,
  ...UNOFFICIAL_PROVIDERS,
  openTdbProvider,
];

export function getLessonProvider(id: string): LessonDiscoveryProvider | null {
  return LESSON_PROVIDERS.find((provider) => provider.id === id) ?? null;
}

export function getQuestionProvider(id: string): QuestionDiscoveryProvider | null {
  return QUESTION_PROVIDERS.find((provider) => provider.id === id) ?? null;
}
