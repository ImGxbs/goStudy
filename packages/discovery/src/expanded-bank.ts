/**
 * Expanded question bank: official Brazilian exam questions fetched
 * at runtime, keyless, from the public Hugging Face dataset
 * `bsvaz/banco-de-questoes` (config `texto`, ~62.8k questions from
 * 40 bancas: FUVEST, UNICAMP, ENEM, UERJ, IME, ITA, EsPCEx, ETEC,
 * OBMEP, ...). This is the source that keeps Praticar from resorting
 * to AI generation, rate limits, or API keys: one batch query stocks
 * the local bank, later sessions draw locally and offline.
 *
 * License posture (verified 2026-12-22, see
 * docs/QUESTION-BANK-NOTES.md): the questions/texts/images come from
 * official exams published by the bancas; rights belong to the
 * bancas/authors; the dataset is distributed as an index for study
 * and research, NON-COMMERCIAL use. Therefore this app:
 * - fetches at runtime only — questions are never bundled into the
 *   app, the repository, or any distributed zip;
 * - preserves attribution (banca + year), the dataset credit, and
 *   the official PDF link on every saved question;
 * - treats the bank as non-commercial study use. Commercial
 *   distribution would need a separate rights review.
 * There is NO public-service concurso (civil service) coverage in
 * the dataset; military entrance exams (EsPCEx, AFA, Escola Naval,
 * EFOMM, EPCAR) are the closest official objective exams and are
 * labeled as such — never presented as concursos civis.
 *
 * Access: datasets-server `/filter` endpoint, no token for public
 * datasets. The endpoint is SLOW (observed ~10-35s per query), so
 * the design minimizes queries: one batch of up to 100 rows per
 * need, at most 2 queries per search, generous 45s timeout, one
 * retry with backoff, polite pacing, and aggressive caching of
 * accepted questions into the local bank by the caller.
 *
 * Quality gates are mandatory because extracted text can carry OCR
 * errors, missing base texts, and truncated alternatives. A row is
 * accepted only when ALL of these hold (see evaluateExpandedRow):
 * official gabarito present and in the alternatives, multiple
 * choice (certo/errado only when cleanly mappable), not a duplicate,
 * text confidence >= 80, year >= minYear (default 2005), no
 * truncation flags, alternatives embedded in the text parse
 * completely (every letter, non-empty), statement non-trivial, and
 * no reference to a figure/table/base text that is not included.
 * Difficulty is an ESTIMATE from banca/nivel (never official).
 */
import { normalizeMathGlyphs, normalizeSearchText, type Difficulty } from "@study-platform/core";

import { abortableSleep, type Deadline } from "@study-platform/core";

import { DiscoveryError } from "./errors";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  attemptOptions,
  deadlineError,
  getJson,
  operationDeadline,
} from "./http";
import {
  clampResultCount,
  type DiscoveryCallOptions,
  type QuestionCandidate,
  type QuestionDiscoveryProvider,
  type QuestionSearchRequest,
  type QuestionSearchResult,
} from "./port";

export const EXPANDED_BANK_PROVIDER_ID = "expanded-bank";
export const EXPANDED_BANK_ATTRIBUTION = "Banco de Questões (bsvaz/banco-de-questoes)";
export const EXPANDED_BANK_LICENSE =
  "Banco de Questões (bsvaz) · prova oficial, direitos da banca · não comercial";
export const EXPANDED_BANK_DATASET_URL = "https://huggingface.co/datasets/bsvaz/banco-de-questoes";
/** The filter endpoint is slow; first fetch gets honest progress UI. */
export const EXPANDED_BANK_TIMEOUT_MS = 45_000;
/**
 * M4 total budget for one search across batches, variants,
 * retries and pacing. Without it: 3 batches × 2 attempts × 45s
 * ≈ 4.5 minutes. On expiry, candidates already accepted are
 * returned (partial kept); with none, a typed timeout surfaces.
 */
export const EXPANDED_BANK_TOTAL_TIMEOUT_MS = 100_000;
export const EXPANDED_BANK_MAX_RESULTS = 60;
export const EXPANDED_BANK_DEFAULT_MIN_YEAR = 2005;
export const EXPANDED_BANK_MIN_CONFIDENCE = 80;
/**
 * Last-resort gate floors (audit 2026-12-23, docs/BANK-EXPANSION-
 * AUDIT.md §8): a final fill leg for thin pools may relax ONE gate
 * at a time — year >= 2000 (confiança still >= 80) or confidence
 * >= 70 (year still >= 2005) — never both, never as the default,
 * and never below these floors. Duplicates, non-official gabarito,
 * year < 2000 and confidence < 70 are rejected unconditionally.
 * Relaxed rows carry a provenance note (see evaluateExpandedRow).
 */
export const EXPANDED_BANK_LAST_RESORT_MIN_YEAR = 2000;
export const EXPANDED_BANK_LAST_RESORT_MIN_CONFIDENCE = 70;

const FILTER_BASE = "https://datasets-server.huggingface.co/filter";
const BATCH_LENGTH = 100;
const PACING_MS = 400;
const RETRY_BACKOFF_MS = 1_000;

/* Banca catalog -------------------------------------------------------- */

export interface BancaInfo {
  code: string;
  /** Human name shown in chips ("FUVEST", "EsPCEx", ...). */
  nome: string;
  nivel: string;
  /** Estimated difficulty tier of the banca as a whole. */
  tier: Difficulty;
  /**
   * Approximate gated pool size observed live 2026-12-22. Used ONLY
   * to sample random batch offsets before the real total is known;
   * an empty batch teaches the true total and the next batch
   * recovers, so drift here is harmless.
   */
  approxGated: number;
  /**
   * Approximate gated certo/errado pool (live 2026-12-23), when the
   * banca has one worth sampling: UnB 2,220 + PAS UnB 2,439 = the
   * whole 4,659 server-gated certo/errado upper bound. Used only
   * for offset sampling of certo_errado queries, whose pool is far
   * larger than these bancas' multiple-choice pool.
   */
  approxGatedCertoErrado?: number;
}

/**
 * Bancas the app draws from, with the dataset codes verified live
 * (2026-12-22). Tier is the documented difficulty estimate basis:
 * ingresso técnico/ENCCEJA = easy; ENEM and most vestibulares =
 * medium; FUVEST/UNICAMP (2nd-phase style), IME/ITA, olympiads and
 * military superior = hard.
 */
export const EXPANDED_BANCAS: readonly BancaInfo[] = [
  { code: "enem_inep", nome: "ENEM", nivel: "enem", tier: "medium", approxGated: 3325 },
  { code: "encceja", nome: "ENCCEJA", nivel: "encceja", tier: "easy", approxGated: 1080 },
  { code: "fuvest", nome: "FUVEST", nivel: "vestibular", tier: "hard", approxGated: 2080 },
  { code: "unicamp", nome: "UNICAMP", nivel: "vestibular", tier: "hard", approxGated: 1708 },
  { code: "upe", nome: "UPE", nivel: "vestibular", tier: "medium", approxGated: 2761 },
  { code: "uerj", nome: "UERJ", nivel: "vestibular", tier: "medium", approxGated: 58 },
  {
    code: "unb",
    nome: "UnB",
    nivel: "vestibular",
    tier: "medium",
    approxGated: 87,
    approxGatedCertoErrado: 2220,
  },
  {
    code: "pas_unb",
    nome: "PAS UnB",
    nivel: "vestibular",
    tier: "medium",
    approxGated: 155,
    approxGatedCertoErrado: 2439,
  },
  { code: "ime", nome: "IME", nivel: "ime_ita", tier: "hard", approxGated: 786 },
  { code: "ita", nome: "ITA", nivel: "ime_ita", tier: "hard", approxGated: 453 },
  { code: "obmep", nome: "OBMEP", nivel: "olimpiada", tier: "medium", approxGated: 542 },
  { code: "obf", nome: "OBF", nivel: "olimpiada", tier: "hard", approxGated: 291 },
  { code: "espcex", nome: "EsPCEx", nivel: "militar_superior", tier: "medium", approxGated: 1411 },
  { code: "epcar", nome: "EPCAR", nivel: "militar_medio", tier: "medium", approxGated: 416 },
  { code: "afa", nome: "AFA", nivel: "militar_superior", tier: "hard", approxGated: 551 },
  {
    code: "escola_naval",
    nome: "Escola Naval",
    nivel: "militar_superior",
    tier: "hard",
    approxGated: 438,
  },
  { code: "efomm", nome: "EFOMM", nivel: "militar_superior", tier: "hard", approxGated: 54 },
  { code: "etec", nome: "ETEC", nivel: "ingresso_tecnico", tier: "easy", approxGated: 100 },
  { code: "ifes", nome: "IFES", nivel: "ingresso_tecnico", tier: "easy", approxGated: 40 },
  { code: "cotuca", nome: "COTUCA", nivel: "ingresso_tecnico", tier: "easy", approxGated: 518 },
  { code: "cotil", nome: "COTIL", nivel: "ingresso_tecnico", tier: "easy", approxGated: 316 },
  {
    code: "cp2",
    nome: "Colégio Pedro II",
    nivel: "ingresso_tecnico",
    tier: "easy",
    approxGated: 255,
  },
  /* Added 2026-12-23 (Gabriel: too many AI questions, esp. ETEC).
     Live gated counts that day: ingresso_tecnico total 2,401 while
     the pool above summed ~1,229 — CEFET-MG alone holds 991 gated
     questions and the other IFs 181 combined, all official with
     gabarito, previously never drawn. ETEC itself is capped
     upstream (539 rows, only 100 with gabarito), so the similar
     pool is what keeps vestibulinho sessions official. Per-IF
     approxGated splits the live group count (181) by upstream
     size; it only seeds offset sampling. */
  { code: "cefetmg", nome: "CEFET-MG", nivel: "ingresso_tecnico", tier: "easy", approxGated: 991 },
  { code: "ifsul", nome: "IFSul", nivel: "ingresso_tecnico", tier: "easy", approxGated: 0 },
  { code: "ifpe", nome: "IFPE", nivel: "ingresso_tecnico", tier: "easy", approxGated: 28 },
  { code: "ifg", nome: "IFG", nivel: "ingresso_tecnico", tier: "easy", approxGated: 32 },
  { code: "ifpa", nome: "IFPA", nivel: "ingresso_tecnico", tier: "easy", approxGated: 43 },
  { code: "iffar", nome: "IFFar", nivel: "ingresso_tecnico", tier: "easy", approxGated: 40 },
  { code: "ifsc", nome: "IFSC", nivel: "ingresso_tecnico", tier: "easy", approxGated: 38 },
  /* Vestibular remainder live 2026-12-23: gated vestibular total
     6,329; FEMPAR+UEG hold 88 of the ~96 not already drawn.
     approxGated seeds above/below were corrected to the audit's
     live counts that day (pas_unb 600->155, fempar 44->88,
     ueg/ifsul ->0, per-IF split 28/32/43/40/38): seeds only steer
     offset sampling, but stale seeds overshoot thin pools. */
  { code: "fempar", nome: "FEMPAR", nivel: "vestibular", tier: "medium", approxGated: 88 },
  { code: "ueg", nome: "UEG", nivel: "vestibular", tier: "medium", approxGated: 0 },
  /* UEM + UFSC added 2026-12-23 (bank-maximization audit): the
     only not-drawn bancas with gated multiple-choice that belong
     in a school/vestibular track — UEM 7 + UFSC 1 = +8 gated MC
     (vestibulares 6,321 -> 6,329; ensino-medio 9,404 -> 9,412).
     Honest but immaterial: their real pool is somatória
     (UEM 1,923 + UFSC 239 gated), which needs a new multi-select
     question type and is deferred, never faked as multiple
     choice. UFRJ Cálculo (68 gated, universitario) stays out. */
  { code: "uem", nome: "UEM", nivel: "vestibular", tier: "medium", approxGated: 7 },
  { code: "ufsc", nome: "UFSC", nivel: "vestibular", tier: "medium", approxGated: 1 },
];

const BANCA_BY_CODE = new Map(EXPANDED_BANCAS.map((banca) => [banca.code, banca]));

export function bancaInfo(code: string): BancaInfo | null {
  return BANCA_BY_CODE.get(code) ?? null;
}

const codesOfTier = (tier: Difficulty): string[] =>
  EXPANDED_BANCAS.filter((banca) => banca.tier === tier).map((banca) => banca.code);

/** Easy-estimated bancas: ingresso técnico + ENCCEJA. */
export const EASY_BANCAS: readonly string[] = codesOfTier("easy");
/** Medium-estimated bancas: ENEM + most vestibulares + EsPCEx/EPCAR/OBMEP. */
export const MEDIUM_BANCAS: readonly string[] = codesOfTier("medium");
/** Hard-estimated bancas: IME/ITA, FUVEST, UNICAMP, olympiads, military superior. */
export const HARD_BANCAS: readonly string[] = codesOfTier("hard");
/** Every banca the app draws from (single-query Fixação mix). */
export const ALL_PRACTICE_BANCAS: readonly string[] = EXPANDED_BANCAS.map((b) => b.code);

export function bancasForDifficulty(difficulty: Difficulty): readonly string[] {
  return difficulty === "easy" ? EASY_BANCAS : difficulty === "hard" ? HARD_BANCAS : MEDIUM_BANCAS;
}

/**
 * Banca set per catalog track. Concursos has no civil-service
 * coverage upstream; military entrance exams are the closest
 * official objective exams (documented limit, never relabeled).
 */
/**
 * Similar ingresso-técnico pool for vestibulinhos (own banca first
 * in TRACK_BANCAS, then this pool). Live gated 2026-12-23: 2,401
 * questions across these bancas (CEFET-MG 991 included) vs ~1,229
 * before CEFET-MG/IFs were wired.
 */
export const VESTIBULINHO_SIMILAR_BANCAS: readonly string[] = [
  "etec",
  "cotuca",
  "cotil",
  "cp2",
  "ifes",
  "cefetmg",
  "ifsul",
  "ifpe",
  "ifg",
  "ifpa",
  "iffar",
  "ifsc",
];

const ownFirst = (own: string): string[] => [
  own,
  ...VESTIBULINHO_SIMILAR_BANCAS.filter((code) => code !== own),
];

export const TRACK_BANCAS: Record<string, readonly string[]> = {
  enem: ["enem_inep"],
  vestibulares: [
    "fuvest",
    "unicamp",
    "upe",
    "uerj",
    "unb",
    "pas_unb",
    "fempar",
    "ueg",
    "uem",
    "ufsc",
  ],
  concursos: ["espcex", "afa", "escola_naval", "efomm", "epcar"],
  "ensino-medio": ["enem_inep", "fuvest", "unicamp", "upe", "uerj", "fempar", "ueg", "uem", "ufsc"],
  "ensino-fundamental": [...VESTIBULINHO_SIMILAR_BANCAS, "obmep", "encceja"],
  /* Slice 8 vestibulinhos: own banca first, then the similar
     ingresso-técnico pool. FAETEC/Colégio Militar/IFSP have no
     banca of their own upstream — the pool is similar questions,
     labeled as such in the app, never relabeled. ENEM/vestibular
     bancas never enter a vestibulinho draw (wrong school level). */
  "vestibulinho-etec": ownFirst("etec"),
  "vestibulinho-cotuca": ownFirst("cotuca"),
  "vestibulinho-cotil": ownFirst("cotil"),
  "vestibulinho-ifs": [...VESTIBULINHO_SIMILAR_BANCAS],
  "vestibulinho-pedro-ii": ownFirst("cp2"),
  "vestibulinho-militar": [...VESTIBULINHO_SIMILAR_BANCAS],
  "vestibulinho-faetec": [...VESTIBULINHO_SIMILAR_BANCAS],
  "vestibulinho-epcar": ["epcar", ...VESTIBULINHO_SIMILAR_BANCAS],
};

export function bancasForTrack(trackId: string): readonly string[] {
  return TRACK_BANCAS[trackId] ?? MEDIUM_BANCAS;
}

/**
 * Certo/errado bancas per track (audit 2026-12-23): the whole
 * gated certo/errado pool is UnB (2,220) + PAS UnB (2,439), so it
 * is honest only where those exams belong — vestibulares (both)
 * and ensino-medio (PAS UnB only: it is a seriado school exam;
 * the UnB vestibular itself is not ensino-medio material).
 * Concursos is deliberately absent: UnB/PAS items are vestibular
 * questions, never concursos civis/militares, and relabeling them
 * would be dishonest. Vestibulinho and ENEM are absent too (wrong
 * level / wrong format for the ENEM simulado core). The fill caps
 * certo/errado at 20% of a session; see fill-logic.
 */
export const CERTO_ERRADO_TRACK_BANCAS: Record<string, readonly string[]> = {
  vestibulares: ["unb", "pas_unb"],
  "ensino-medio": ["pas_unb"],
};

export function certoErradoBancasForTrack(trackId: string | null | undefined): readonly string[] {
  return (trackId && CERTO_ERRADO_TRACK_BANCAS[trackId]) || [];
}

/* Subject mapping ------------------------------------------------------ */

/**
 * Catalog subject id -> dataset `materias` values, best first.
 * Subjects with no objective-question coverage (redação, direito,
 * informática, administração, contabilidade) map to an empty list:
 * the expanded bank simply has nothing honest to offer them and the
 * fill falls through to ENEM/OpenTDB/AI.
 */
export const CATALOG_SUBJECT_MATERIAS: Record<string, readonly string[]> = {
  matematica: ["matematica"],
  fisica: ["fisica"],
  quimica: ["quimica"],
  biologia: ["biologia"],
  portugues: ["portugues"],
  literatura: ["literatura", "portugues"],
  redacao: [],
  historia: ["historia"],
  geografia: ["geografia"],
  filosofia: ["filosofia"],
  sociologia: ["sociologia"],
  ingles: ["ingles"],
  espanhol: ["espanhol"],
  artes: ["artes"],
  "raciocinio-logico": ["matematica"],
  informatica: [],
  "direito-constitucional": [],
  "direito-administrativo": [],
  "direito-penal": [],
  "direito-civil": [],
  atualidades: ["historia", "geografia"],
  administracao: [],
  contabilidade: [],
  "portugues-ef": ["portugues"],
  "matematica-ef": ["matematica"],
  "ciencias-ef": ["ciencias", "biologia", "fisica", "quimica"],
  "historia-ef": ["historia"],
  "geografia-ef": ["geografia"],
  "ingles-ef": ["ingles"],
  "redacao-ef": [],
};

export function materiasForCatalogSubject(catalogSubjectId: string | null): readonly string[] {
  if (!catalogSubjectId) return [];
  return CATALOG_SUBJECT_MATERIAS[catalogSubjectId] ?? [];
}

/** Primary dataset materia for a catalog subject, or null. */
export function materiaForCatalogSubject(catalogSubjectId: string | null): string | null {
  return materiasForCatalogSubject(catalogSubjectId)[0] ?? null;
}

/**
 * Topic keywords per materia, used only to classify rows whose
 * `materias` list is empty (common for vestibulares) and to filter
 * client-side when the server-side list filter is unavailable.
 * Conservative: a guess needs a clear keyword margin (see
 * guessMateria), otherwise the row stays unclassified.
 */
export const MATERIA_KEYWORDS: Record<string, readonly string[]> = {
  matematica: [
    "funcao",
    "equacao",
    "triangulo",
    "probabilidade",
    "logaritmo",
    "geometria",
    "polinomio",
    "matriz",
    "seno",
    "cosseno",
    "porcentagem",
    "progressao",
  ],
  fisica: [
    "velocidade",
    "aceleracao",
    "circuito",
    "tensao eletrica",
    "forca",
    "energia cinetica",
    "onda",
    "espelho",
    "lente",
    "gravidade",
    "atrito",
  ],
  quimica: [
    "mol",
    "reacao quimica",
    "acido",
    "tabela periodica",
    "eletron",
    "oxidacao",
    "solucao",
    "ph",
    "atomo",
    "ligacao quimica",
  ],
  biologia: [
    "celula",
    "dna",
    "fotossintese",
    "evolucao",
    "ecossistema",
    "proteina",
    "genetica",
    "mitose",
    "especie",
    "organismo",
  ],
  portugues: [
    "assinale a alternativa",
    "reescrita",
    "vocabulo",
    "excerto",
    "verbo",
    "sujeito",
    "predicado",
    "pronome",
    "concordancia",
    "sintaxe",
    "oracao",
    "substantivo",
    "adjetivo",
    "adverbio",
    "crase",
    "regencia",
    "pontuacao",
    "morfossintatica",
    "reescrita",
  ],
  literatura: [
    "romantismo",
    "modernismo",
    "realismo",
    "poema",
    "romance",
    "autor",
    "obra literaria",
    "parnasianismo",
  ],
  historia: [
    "imperio",
    "republica",
    "ditadura",
    "guerra mundial",
    "colonizacao",
    "escravidao",
    "revolucao",
    "seculo xix",
    "seculo xx",
  ],
  geografia: [
    "clima",
    "relevo",
    "urbanizacao",
    "populacao",
    "bacia hidrografica",
    "latitude",
    "territorio",
    "migracao",
  ],
  filosofia: ["etica", "platao", "aristoteles", "kant", "filosofia", "existencia", "razao"],
  sociologia: ["sociedade", "cultura", "desigualdade", "trabalho", "cidadania", "sociologia"],
  ingles: [
    "the",
    "which",
    "according to the text",
    "choose the correct",
    "mark the option",
    "which of the following",
    "passive voice",
  ],
  espanhol: ["segun el texto", "la respuesta", "en espanol", "es correcto"],
  artes: ["pintura", "escultura", "arte", "musica", "teatro", "renascimento"],
  ciencias: ["celula", "energia", "planeta", "ecossistema", "materia"],
};

/** Keyword score of a text for one materia (normalized matching). */
export function materiaKeywordScore(text: string, materia: string): number {
  const normalized = ` ${normalizeSearchText(text)} `;
  let score = 0;
  for (const keyword of MATERIA_KEYWORDS[materia] ?? []) {
    if (normalized.includes(` ${keyword} `) || normalized.includes(` ${keyword}`)) score += 1;
  }
  return score;
}

/**
 * Guess the materia of a row with empty `materias`. Returns null
 * unless one materia scores at least 2 and strictly beats the
 * runner-up — a wrong-subject question is worse than a dropped one.
 */
export function guessMateria(text: string): string | null {
  let best: string | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const materia of Object.keys(MATERIA_KEYWORDS)) {
    const score = materiaKeywordScore(text, materia);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = materia;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  return bestScore >= 2 && bestScore > secondScore ? best : null;
}

/**
 * Accented topic terms for server-side `texto LIKE` narrowing of
 * targeted materia fetches (LIKE on text columns is accepted by
 * the endpoint; list-column predicates are not). Fixed table only —
 * request values never reach the clause.
 */
export const MATERIA_LIKE_TERMS: Record<string, readonly string[]> = {
  matematica: [
    "função",
    "equação",
    "triângulo",
    "probabilidade",
    "logaritmo",
    "geometria",
    "ângulo",
    "fração",
  ],
  fisica: [
    "velocidade",
    "aceleração",
    "circuito",
    "tensão",
    "energia cinética",
    "atrito",
    "lente",
    "onda",
  ],
  quimica: [
    "reação química",
    "ácido",
    "tabela periódica",
    "elétron",
    "oxidação",
    "solução",
    "átomo",
    "mol",
  ],
  biologia: [
    "célula",
    "fotossíntese",
    "evolução",
    "ecossistema",
    "proteína",
    "genética",
    "mitose",
    "espécie",
  ],
  portugues: [
    "verbo",
    "sujeito",
    "predicado",
    "pronome",
    "concordância",
    "sintaxe",
    "oração",
    "substantivo",
  ],
  literatura: ["romantismo", "modernismo", "realismo", "poema", "romance", "parnasianismo", "obra"],
  historia: [
    "império",
    "república",
    "ditadura",
    "guerra mundial",
    "colonização",
    "escravidão",
    "revolução",
  ],
  geografia: [
    "clima",
    "relevo",
    "urbanização",
    "população",
    "bacia hidrográfica",
    "latitude",
    "migração",
  ],
  filosofia: ["ética", "Platão", "Aristóteles", "Kant", "filosofia", "existência"],
  sociologia: ["sociedade", "cultura", "desigualdade", "cidadania", "sociologia"],
  ingles: ["according to", "mark the option", "which of the following", "the text"],
  espanhol: ["según el texto", "es correcto", "la respuesta"],
  artes: ["pintura", "escultura", "música", "teatro", "renascimento", "arte"],
  ciencias: ["célula", "ecossistema", "planeta", "energia", "seres vivos"],
};

/* Alternatives parsing --------------------------------------------------- */

export interface ParsedAlternatives {
  statement: string;
  options: string[];
  letters: string[];
}

interface Marker {
  letter: string;
  /** Index where the marker itself starts. */
  start: number;
  /** Index where the option text starts. */
  contentStart: number;
}

const MIN_STATEMENT_CHARS = 20;
const MAX_STATEMENT_CHARS = 9_000;
const MAX_OPTION_CHARS = 1_900;
const MIN_OPTION_CHARS = 1;

function collectMarkers(text: string, pattern: RegExp): Marker[] {
  const markers: Marker[] = [];
  for (const match of text.matchAll(pattern)) {
    const letter = (match[1] ?? "").toLowerCase();
    if (!letter) continue;
    markers.push({
      letter,
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }
  return markers;
}

/**
 * Strip extraction prefixes from a statement: "Questão 01",
 * "18º QUESTÃO Valor: 0,25", "6. ", "14) ", "01\n". Only the
 * documented shapes; a statement that starts with real math or a
 * year is untouched.
 */
export function stripStatementPrefix(statement: string): string {
  return (
    statement
      .replace(/^quest[aã]o\s*\(?\s*\d{1,3}\s*\)?\s*\n/i, "")
      // Base text attached before the header leaves the own header
      // mid-statement ("<texto-base>\nQuestão 09\nDe acordo...").
      .replace(/\nquest[aã]o\s*\(?\s*\d{1,3}\s*\)?\s*\n/gi, "\n")
      .replace(/^\d{1,3}[ºªo°]?\s*quest[aã]o[^\n]*\n/i, "")
      .replace(/^\d{1,3}\s*\n/, "")
      .replace(/^\d{1,3}\s*[-–]\s+(?=[A-ZÀ-Þ])/, "")
      .replace(/^\d{1,3}[.)]\s+(?=[A-ZÀ-Þ])/, "")
      // "70 Uma solução aquosa..." (FUVEST numbering). Two/three
      // digits + capitalized word: exam numbering, not a quantity.
      .replace(/^\d{2,3}\s+(?=[A-ZÀ-Þ][a-zà-ÿ])/, "")
      .trim()
  );
}

/** Cut extraction junk appended after the last option. */
function cleanLastOption(option: string): string {
  const cutMarkers = [
    /\nO texto a seguir servirá de base[\s\S]*$/i,
    /\nTexto\s*\d+\s*[-–][\s\S]*$/,
    /\nQUEST[AÃ]O\s*\(?\s*\d+\s*\)?[\s\S]*$/i,
    // Next question swallowed after the last option: "6\nO ciclo..."
    /\n\d{1,3}\s*\n(?=[A-ZÀ-Þ])[\s\S]*$/,
    /\nQuest[aã]o\s*\(?\s*\d+\s*\)?[\s\S]*$/i,
    // Trailing section header: "\nMATEMÁTICA"
    /\n[A-ZÀ-Þ]{4,}(\s+[A-ZÀ-Þ]{2,})?\s*$/,
    /\n\d{1,3}\s*$/,
  ];
  let cleaned = option;
  for (const marker of cutMarkers) {
    // A two-line radical option ("4√5\n5", COTIL 2018) ends with
    // its denominator, not a swallowed page number: never cut it.
    if (marker.source.includes("\\d{1,3}\\s*$") && cleaned.includes("√")) continue;
    cleaned = cleaned.replace(marker, "");
  }
  return cleaned.trim();
}

function cleanSegment(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/^[-–—:;]\s+/, "")
    .trim();
}

function endsTruncated(text: string): boolean {
  return /(\.\.\.|…|\[\.\.\.\]|-)$/.test(text.trim());
}

/**
 * Clean PDF extraction artifacts that are never question content:
 * repeated caderno footers ("4 VESTIBULINHO 1o semestre | 2024"),
 * justified-spacing "=" glyphs before words ("=é =correto
 * =afirmar", ETEC 2024), and a header glued to its stem
 * ("Questão 09De acordo..."). Real equations keep their "=":
 * the spacing-glyph cleanup only fires when the pattern repeats.
 */
export function cleanExamExtractionArtifacts(text: string): string {
  let cleaned = text
    .replace(/\r\n?/g, "\n")
    .replace(/^[ \t]*\d{0,3}[ \t]*VESTIBULINHO[^\n]*(?:semestre|20\d\d)[^\n]*$/gim, "")
    .replace(/^[ \t]*o[ \t]+semestre[ \t]*\|[ \t]*20\d\d[^\n]*$/gim, "")
    .replace(/^[ \t]*o[ \t]*$/gim, "")
    .replace(/\b(Quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?)(?=[A-ZÀ-Þ])/gi, "$1\n");
  const spacingGlyphs = cleaned.match(/(?:^|[\s(])=(?=[A-Za-zÀ-ÿ(])/g) ?? [];
  if (spacingGlyphs.length >= 3) {
    cleaned = cleaned.replace(/(^|[\s(])=(?=[A-Za-zÀ-ÿ(])/g, "$1");
  }
  return cleaned.replace(/\n{3,}/g, "\n\n");
}

const EXAM_FOOTER = /\bVESTIBULINHO\b[\s\S]{0,60}?\b(?:semestre|20\d\d)\b/i;
const PAGE_FOOTER = /•\s*\d{1,3}\s*•|\bP[ÁA]G\.?\s*\d{1,3}\s*\/\s*\d{1,3}\b/i;
const OPTION_TAIL =
  /\n[ \t]*(?:TEXTO\s+(?:[IVX]+|\d+)|Texto para (?:as|a) quest|Folha de Respostas|COMANDO\b|DIRETORIA\b|F[ÍI]SICA\s*\n|QU[ÍI]MICA\s*\n|MATEM[ÁA]TICA\s*\n)/i;

/**
 * Why a prompt is really several exam questions merged into one
 * (Gabriel's 2026-12-24 simulado: ETEC Q05-Q14 in a single stem,
 * alternatives of Q14 at the end), or null when it reads as one
 * question. A long texto-base alone is NOT merged — the signals
 * are other questions' headers, an earlier complete alternatives
 * block inside the statement, caderno footers, or repeated
 * spacing-glyph corruption in an already-saved prompt.
 */
export function mergedQuestionReason(
  prompt: string,
  options?: readonly string[],
): "merged-questions" | "exam-footer" | "extraction-corruption" | null {
  const opts = options ?? [];
  // Callers feed cleaned text: the own header/alternative markers are
  // already stripped, so ONE neighbour signal is enough (seed audit
  // 2026-12-24: a single swallowed header/block used to pass).
  const statement = prompt
    // Own header, plain or CEFET parenthesized ("A questão (49)
    // refere-se ao seguinte mapa" — the figure gate judges that,
    // it is not a swallowed neighbour).
    .replace(/^\s*(?:a\s+)?quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\s*[-–—:.]?\s*/i, "")
    // Base-text instructions legitimately name the question range.
    .replace(/para responder [àa]s quest[õo]es[^.\n]*/gi, "")
    .replace(/quest[õo]es de n[úu]meros?\s*\d+\s*(?:a|e)\s*\d+/gi, "")
    // Legitimate cross-references inside a shared texto-base
    // (ETEC complete booklets, 2026-12-26): "Utilize a tabela
    // para responder à questão 35", "como descrito na questão
    // 07" name a slot, they do not swallow a neighbour header
    // (a header is never preceded by na/da).
    .replace(/para responder [àa] \*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    // EsPCEx base-text heading (2026-12-26): "Leia o texto
    // abaixo e responda à questão 28" names its own slot.
    .replace(/responda [àa] \*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    .replace(/\b(?:na|da|a)\s+\*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    .replace(/serv\w+ de base [àa] \*{0,2}quest[aã]o\s*0*\d{1,3}\*{0,2}/gi, "");
  if (/\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i.test(statement)) return "merged-questions";
  if (
    opts.some((option) =>
      /\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i.test(
        option
          .replace(/\b(?:na|da|a)\s+\*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
          .replace(/serv\w+ de base [àa] \*{0,2}quest[aã]o\s*0*\d{1,3}\*{0,2}/gi, ""),
      ),
    )
  )
    return "merged-questions";
  // One sequential alternatives run inside the statement, any marker
  // style: the own alternatives are never inside the statement.
  const markers = [...statement.matchAll(/(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.)[ \t]+/g)].map(
    (match) => match[1]!.toLowerCase(),
  );
  let run = 0;
  let expected = "a";
  for (const letter of markers) {
    if (letter === expected) {
      run++;
      expected = String.fromCharCode(expected.charCodeAt(0) + 1);
      if (run >= 4) return "merged-questions";
    } else if (letter === "a") {
      run = 1;
      expected = "b";
    }
  }
  const text = [prompt, ...opts].join("\n");
  if (EXAM_FOOTER.test(text) || PAGE_FOOTER.test(text)) return "exam-footer";
  if (opts.some((option) => OPTION_TAIL.test(option))) return "merged-questions";
  const spacingGlyphs = text.match(/(?:^|[\s(])=(?=[A-Za-zÀ-ÿ(])/g) ?? [];
  if (spacingGlyphs.length >= 3) return "extraction-corruption";
  if (prompt.length > 6_000 && markers.length >= 1) return "merged-questions";
  return null;
}

export function isMergedQuestion(prompt: string, options?: readonly string[]): boolean {
  return mergedQuestionReason(prompt, options) !== null;
}

/**
 * Try to segment `text` with the given markers into statement +
 * options for exactly `expectedLetters` (in order). The LAST viable
 * "a" start wins: real alternatives sit at the end of the extracted
 * text, while the statement may mention "a)" earlier. Every segment
 * must be non-trivial and within size bounds; anything ambiguous
 * returns null (the row is rejected, never guessed).
 */
function segmentWithMarkers(
  text: string,
  markers: Marker[],
  expectedLetters: readonly string[],
): ParsedAlternatives | null {
  const firstLetter = expectedLetters[0];
  const starts = markers.filter((marker) => marker.letter === firstLetter);
  for (let s = starts.length - 1; s >= 0; s--) {
    const chosen: Marker[] = [starts[s]!];
    let cursor = starts[s]!.contentStart;
    let complete = true;
    for (const letter of expectedLetters.slice(1)) {
      const next = markers.find((marker) => marker.letter === letter && marker.start >= cursor);
      if (!next) {
        complete = false;
        break;
      }
      chosen.push(next);
      cursor = next.contentStart;
    }
    if (!complete) continue;
    const statement = stripStatementPrefix(cleanSegment(text.slice(0, chosen[0]!.start)));
    if (statement.length < MIN_STATEMENT_CHARS || statement.length > MAX_STATEMENT_CHARS) {
      continue;
    }
    // The last-"a" strategy must not legitimize a merged exam:
    // earlier questions (headers / their own alternatives) inside
    // the statement mean this segmentation swallowed neighbours.
    if (mergedQuestionReason(statement)) continue;
    const options: string[] = [];
    let valid = true;
    for (let i = 0; i < chosen.length; i++) {
      const from = chosen[i]!.contentStart;
      const to = i + 1 < chosen.length ? chosen[i + 1]!.start : text.length;
      const rawOption = cleanSegment(text.slice(from, to));
      const option = i + 1 === chosen.length ? cleanLastOption(rawOption) : rawOption;
      if (
        option.length < MIN_OPTION_CHARS ||
        option.length > MAX_OPTION_CHARS ||
        endsTruncated(option)
      ) {
        valid = false;
        break;
      }
      options.push(option);
    }
    if (!valid) continue;
    // A line-start marker of an expected letter inside an option
    // means the segmentation swallowed a later alternatives block.
    const innerMarker = /(?:^|\n)[ \t]*\(?[a-eA-E](?:\)|\.)[ \t]+/;
    if (options.some((option) => innerMarker.test(option))) continue;
    if (mergedQuestionReason(statement, options)) continue;
    return { statement, options, letters: [...expectedLetters] };
  }
  return null;
}

/**
 * Parse alternatives embedded in the extracted text ("a) ... b) ..."
 * at line starts, "(A) ...", "a. ...", or inline). Returns null
 * unless every expected letter is found exactly in order with
 * non-empty option text and a non-trivial statement.
 */
export function parseEmbeddedAlternatives(
  texto: string,
  expectedLetters: readonly string[],
): ParsedAlternatives | null {
  const text = cleanExamExtractionArtifacts(texto).trim();
  if (!text || expectedLetters.length < 2) return null;
  const strategies: RegExp[] = [
    // Line-start markers: "a) ", "(a) ", "A. ", "A - " (ENCCEJA)
    /(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.|[ \t]-[ \t])[ \t]*/g,
    // Bracket markers, inline or line-start: "[A] 62°C [B] 40°C" (EsPCEx)
    /\[([a-eA-E])\][ \t]*/g,
    // Inline parenthesized: "(a) "
    /\(([a-eA-E])\)[ \t]+/g,
    // Inline bare: " a) "
    /[ \t]([a-eA-E])\)[ \t]+/g,
    // Bare uppercase letter at line start: "A Concentração..." (ENEM/UnB).
    // The lookahead requires the option to start uppercase/digit/quote,
    // so statement lines like "A atmosfera..." never match.
    /(?:^|\n)[ \t]*([A-E])[ \t]+(?=[A-ZÀ-Þ0-9"“'(])/g,
    // Bare lowercase letter at line start: "a texto da opção"
    // (COTIL com_respostas symbol-font markers fold to a/b/c/d).
    // Last strategy: the a->b->c->d sequence requirement in
    // segmentWithMarkers keeps prose lines starting with the
    // article "a" from segmenting a statement.
    /(?:^|\n)[ \t]*([a-e])[ \t]+(?=\S)/g,
  ];
  for (const pattern of strategies) {
    const parsed = segmentWithMarkers(text, collectMarkers(text, pattern), expectedLetters);
    if (parsed) return parsed;
  }
  return null;
}

/* Quality gates ---------------------------------------------------------- */

export type ExpandedRejectReason =
  | "no_gabarito"
  | "gabarito_not_official"
  | "format"
  | "duplicate"
  | "low_confidence"
  | "missing_year"
  | "too_old"
  | "flagged"
  | "gabarito_letter"
  | "alternatives"
  | "parse"
  | "figure_reference"
  | "base_text_missing"
  | "truncated"
  | "too_long"
  | "link"
  | "subject_mismatch";

/** Flags that mean the extraction is incomplete; row is rejected. */
export const REJECT_FLAGS: readonly string[] = ["fim_cortado", "bloco_curto"];

const FIGURE_WORDS =
  "(figuras?|imagens|imagem|graficos?|tabelas?|quadros?|mapas?|fotos?|fotografias?|ilustracoes|ilustracao|diagramas?|esquemas?|charges?|tirinhas?|cartuns?|cartum|desenhos?|gravuras?|vinhetas?|quadrinhos?|infograficos?|cartogramas?|histogramas?|heredogramas?|cladogramas?|circuitos?|anuncios?|propagandas?|cartazes|cartaz|posteres|poster|paineis|painel|capas?|telas?|capturas?|logotipos?|simbolos?|icones?|bandeiras?|brasoes|brasao|moedas?|cedulas?|selos?|pinturas?|esculturas?|fachadas?|paisagens?|retratos?|caricaturas?|memes?|partituras?|climogramas?|anamorfoses?|plantas?|croquis?|fluxogramas?|organogramas?|pictogramas?|rotulos?|etiquetas?|embalagens?|tweets?|postagens?|tabuleiros?|balancas?|termometros?|alvos?|dardos?)";
/** Data-bearing visuals: a deictic mention ("no mapa", "do gráfico",
 * "nessa figura", "nas imagens") almost always means the data lives
 * in the image, unlike a generic geometry mention whose measurements
 * are spelled out in the stem. Full-seed semantic audit 2026-12-25:
 * the old list caught only 18/436 truly-missing rows; histograma,
 * heredograma, cladograma, circuito, anúncio, rótulo and the
 * conforme/como/considerando forms were the systematic misses. */
const FIGURE_DATA_WORDS =
  "(mapas?|graficos?|charges?|tirinhas?|fotografias?|fotos?|infograficos?|cartogramas?|figuras?|imagens|imagem|esquemas?|diagramas?|desenhos?|ilustracoes|ilustracao|histogramas?|heredogramas?|cladogramas?|circuitos?|anuncios?|tabelas?|quadros?|partituras?|rotulos?)";
const FIGURE_REFERENCE = new RegExp(
  // Positional, both orders: "mapa abaixo" and the inverted CEFET
  // form "refere-se ao seguinte mapa" / "a seguir, o gráfico".
  `\\b${FIGURE_WORDS}\\b[^.]{0,60}\\b(abaixo|acima|ao lado|seguintes?|a seguir|anterior|precedente|arriba|abajo)\\b|` +
    `\\b(seguintes?|abaixo|acima|a seguir)\\b[^.]{0,40}\\b${FIGURE_WORDS}\\b|` +
    `\\b(observando|observe|analisando|analise|considere|considerando|veja|examine|examinando|leia|olhe)\\b[^.]{0,50}\\b${FIGURE_WORDS}\\b|` +
    `\\brefere[-\\s]se\\b[^.]{0,60}\\b${FIGURE_WORDS}\\b|` +
    `\\b(no|na|nos|nas|ao|aos|do|da|dos|das|pelo|pela|nesse|neste|nessa|nesta|desse|deste|dessa|desta)\\s+(a\\s+|o\\s+|as\\s+|os\\s+)?${FIGURE_DATA_WORDS}\\b|` +
    `\\b(de acordo com|com base n[ao]s?|a partir d[ao]s?|auxilio d[ao]s?|ajuda d[ao]s?|conforme|como|segundo)\\s+(a\\s+|o\\s+|as\\s+|os\\s+)?${FIGURE_WORDS}\\b|` +
    `\\b(figura|grafico|tabela|quadro|imagem|mapa|diagrama|esquema|histograma|heredograma|cladograma|circuito)\\s+(?:\\d+|i{1,3}|iv|v)\\b|` +
    `\\b${FIGURE_WORDS}\\b[^.]{0,50}\\b(observ\\w*|representad\\w*|mostr\\w*|apresent\\w*|indicad\\w*|ilustr\\w*|registr\\w*|retrat\\w*|esquematizad\\w*)\\b|` +
    `\\b(representad\\w*|mostrad\\w*|indicad\\w*|ilustrad\\w*|esquematizad\\w*)\\s+(n[ao]s?|pela|pelo|pelas|pelos)\\s+(a\\s+|o\\s+|as\\s+|os\\s+)?${FIGURE_WORDS}\\b|` +
    `\\bcomo\\s+(mostra|indica|representa|ilustra|apresenta)\\s+(a\\s+|o\\s+|as\\s+|os\\s+)?${FIGURE_WORDS}\\b|` +
    // Implicit diagrams/data with no visual noun (audit 2026-12-25):
    // malha, plano cartesiano, fórmula estrutural, shaded region,
    // positional informações/dados/expressão, tweets acima, curva B,
    // diagonais traçadas, exame de sangue, positional estrutura/
    // arranjo/disposição/configuração/montagem/mecanismo/aparelho/
    // dispositivo/experimento/situação/vista/corte/seção/projeção/
    // perfil/planta baixa.
    `\\b(malha quadriculada|plano cartesiano|reta numerica|formula estrutural|formulas estruturais|estrutura apresentada|estruturas apresentadas|regiao (sombreada|colorida|hachurada|destacada)|area (sombreada|colorida|hachurada|destacada)|parte (sombreada|colorida|hachurada|destacada))\\b[^.]{0,80}\\b(abaixo|acima|a seguir|seguinte|apresentad\\w*|mostrad\\w*|indicad\\w*|destacad\\w*)\\b|` +
    `\\b(informacoes|dados|valores|expressao|expressoes|equacoes|afirmativas|resultados)\\b[^.]{0,40}\\b(abaixo|acima|a seguir|seguintes?)\\b|` +
    `\\b(seguintes?|abaixo|acima|a seguir)\\b[^.]{0,40}\\b(informacoes|dados|valores|expressao|expressoes|equacoes|afirmativas|resultados)\\b|` +
    `\\b(tweets?|postagens?)\\s+(acima|abaixo)\\b|` +
    `\\b(formato da curva|curva [a-z]\\b|diagonais tracadas|analise do exame|resultado do exame|resultados do exame|exame de sangue)\\b|` +
    `\\b(estrutura|arranjo|disposicao|configuracao|montagem|mecanismo|aparelho|dispositivo|experimento|situacao|vista|corte|secao|projecao|perfil|planta baixa)\\b[^.]{0,50}\\b(abaixo|acima|a seguir|seguinte|representad\\w*|mostrad\\w*|indicad\\w*|ilustrad\\w*)\\b`,
);

/**
 * Strip figure-word phrases that are not a missing image (seed
 * figure audit 2026-12-24): "figura de linguagem", a generic
 * "tabela periódica" mention (but not hypothetical elements placed
 * in one), "desenho de experimentos", "quadro alérgico", a function
 * graph, truth/contingency tables, bitmap images.
 */
function stripFigureFalsePositives(normalized: string): string {
  let text = ` ${normalized} `;
  text = text
    .replace(/\bfiguras? de linguagem\b/g, " ")
    .replace(/\bimagem (plurissensorial|simbolica)\b/g, " ")
    .replace(/\bimagens bitmap\b/g, " ")
    .replace(/\btabelas? de (verdade|contingencia)\b/g, " ")
    .replace(/\bdesenhos? de experimentos?\b/g, " ")
    .replace(/\besquemas? de (criptografia|simulacao)\b/g, " ")
    .replace(/\besquema criminoso\b/g, " ")
    .replace(/\bquadro (alergico|clinico|eletrico|negro|de avisos|permanente|geral)\b/g, " ")
    .replace(/\bgraficos? (de|da|das|do) (funcao|funcoes|equacao)\b/g, " ")
    .replace(/\bgrafico dessa funcao\b/g, " ")
    .replace(/\bgraficos? dessas? funcoes?\b/g, " ")
    .replace(/\bgrafico de f\b/g, " ")
    .replace(/\bgrafico (original|resultante)\b/g, " ")
    .replace(/\bfiguras? (historicas?|do seculo)\b/g, " ")
    .replace(/\bqueimar o mapa\b/g, " ")
    // Audit 2026-12-25 false friends for the widened noun list.
    .replace(/\bestrutura (social|economica|politica|narrativa|textual|do texto|da frase)\b/g, " ")
    .replace(/\bsituacao (economica|politica|social|atual)\b/g, " ")
    .replace(
      /\baparelho (digestorio|respiratorio|circulatorio|reprodutor|urinario|locomotor)\b/g,
      " ",
    )
    .replace(/\bplanta (industrial|de producao|ornamental|medicinal)\b/g, " ")
    .replace(/\btela (de protecao|do celular|do computador)\b/g, " ")
    .replace(/\bcapa (de revista|do livro|de chuva)\b/g, " ");
  if (!/(hipotetic|representacao a seguir|parte superior da tabela)/.test(text)) {
    text = text.replace(/\btabela periodica\b/g, " ");
  }
  return text;
}

/**
 * The referenced visual's data is transcribed into the statement
 * itself: an explicit "descrição da figura/infográfico" (ledor
 * editions) or a data table/quadro with its values in the text.
 * Axis labels alone do not count — a graph whose curve is missing
 * stays rejected.
 */
export function hasTranscribedFigureData(statement: string): boolean {
  const normalized = normalizeSearchText(statement);
  if (
    /\bdescricao d[ao]s?\s+(figura|grafico|infografico|fotografias?|quadro|imagem|mapa|diagrama|esquema|histograma|heredograma|cladograma|circuito|charge|tirinha|anuncio)\b/.test(
      normalized,
    )
  ) {
    return true;
  }
  const numbers = statement.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return /\b(tabelas?|quadros?)\b/.test(normalized) && numbers.length >= 4;
}
/** Comics are never in the texto config; any mention is missing context. */
const COMIC_REFERENCE = /\b(tirinha|charge|vinheta|quadrinho|quadrinhos|cartum)\b/;
/**
 * Support-text (texto-base) reference, Gabriel 2026-12-24: a simulado
 * stem reading only "De acordo com a fábula," reached the student
 * with no fable attached. The old pattern knew neither the genre
 * noun "fábula" nor the feminine article, so it sailed through.
 * Genre nouns + deictic/positional references now count; a quoted
 * passage actually present in the statement exempts the row.
 */
const BASE_NOUN =
  "(texto|trecho|fragmento|poema|conto|cronica|fabula|artigo|noticia|reportagem|entrevista|cancao|musica|letra|narrativa|lenda|dialogo|carta|passagem|excerto|poesia|resenha|obra)";
const BASE_TEXT_REFERENCE = new RegExp(
  [
    `\\b${BASE_NOUN}\\s+(a seguir|abaixo|acima|anterior|precedente|1|2|3|i{1,3}|iv)\\b`,
    `\\b(leia|observe|analise|considere)\\s+(o|a|os|as)\\s+${BASE_NOUN}\\b`,
    `\\b(de acordo com|segundo|conforme|com base n[ao]s?|a partir d[ao]s?)\\s+(o|a|os|as)\\s+${BASE_NOUN}\\b`,
    `\\b(desse|deste|nesse|neste|dessa|desta|nessa|nesta)\\s+${BASE_NOUN}\\b`,
    `\\b(aplica|aplique|refere|referem|relaciona|relacionam|interpreta|interpretem|analisa|analisem)\\w*\\s+(ao|a|o|do|da)\\s+${BASE_NOUN}\\b`,
    `\\binterpretacao\\s+(do|da|de)\\s+${BASE_NOUN}\\b`,
    `\\bsobre\\s+(o|a)\\s+${BASE_NOUN}\\b`,
    `\\bautor(a)?\\s+(do|da)\\s+${BASE_NOUN}\\b`,
    "\\bainda sobre\\b",
    "\\beu lirico\\b",
    "\\b(primeiro|segundo|terceiro|ultimo)\\s+(paragrafo|verso|estrofe)\\b",
    "\\b(verso|linha|estrofe)\\s+\\d+\\b",
    "\\b(ideia central|tema central|narrador|trecho lido)\\b",
    // Full-seed classifier audit (2026-12-24): 817 rows pointed at a
    // support text absent from the stem — foreign-language deictics,
    // line/paragraph pointers, highlighted terms whose formatting
    // (and base) was lost, and author/narrator references.
    "\\baccording to the (text|passage|author|poem|story|excerpt)\\b",
    "\\b(in|from|of) the (text|passage)\\b",
    "\\bmentioned in the text\\b",
    "\\blines?\\s+\\d+\\b",
    "\\bparagraphs?\\s+\\d+\\b",
    "\\bsegun el texto\\b",
    "\\bde acuerdo con el texto\\b",
    "\\ben el texto\\b",
    "\\bdans le texte\\b",
    "\\bselon le texte\\b",
    "\\ble texte\\b",
    "\\bel autor\\b",
    "\\btextos?\\s+(acima|abaixo|desta prova|da prova)\\b",
    "\\bqual dos textos\\b",
    "\\b(palavras?|termos?|expressao|expressoes|trechos?|item|itens|vocabulos?)\\s+(destacad\\w+|sublinhad\\w+|grifad\\w+|em negrito)\\b",
    "\\b(underlined|highlighted)\\s+(words?|expressions?|terms?)\\b",
    "\\b(o|a)\\s+(autor|autora|narrador|narradora)\\b",
    "\\bpersonagem (principal|central)\\b",
    `\\b(titulo|tema|assunto)\\s+d[oa]\\s+${BASE_NOUN}\\b`,
    `\\b${BASE_NOUN}\\s+(acima|abaixo)\\b`,
  ].join("|"),
);
/** Below this, a referenced base text evidently was not included. */
const BASE_TEXT_MIN_CHARS = 350;

/** A quoted passage of this size in the stem is the base text. */
export function hasQuotedBasePassage(statement: string): boolean {
  let total = 0;
  for (const match of statement.matchAll(/[“"]([^“”"]{40,})[”"]/g)) {
    total += (match[1] ?? "").length;
    if (total >= 60) return true;
  }
  return false;
}

/**
 * Conservative missing-context heuristics on the normalized
 * statement. The texto config carries no images, so a question that
 * points at a figure/table (or at a base text that is not actually
 * in the statement) would be unanswerable and is rejected.
 */
/** Renderable hosted figure attached to the statement (rescue crop
 * at the goStudy repo root or any https raster): the figure is
 * present, so a figure reference is not missing context. http/SVG
 * never count — the device cannot render them. */
export function hasRenderableFigure(statement: string): boolean {
  return /https:\/\/[^\s"')\]]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^\s"')\]]*)?/i.test(statement);
}

export function missingContextReason(statement: string): ExpandedRejectReason | null {
  const normalized = normalizeSearchText(statement);
  // Figure windows are sentence-bounded, so keep the periods the
  // search normalization strips ("montando figuras. Nas etapas
  // seguintes..." is not a figure reference).
  const figureText = stripFigureFalsePositives(
    statement
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9.\s-]/g, " ")
      .replace(/\s+/g, " "),
  );
  if (
    FIGURE_REFERENCE.test(figureText) &&
    !hasTranscribedFigureData(statement) &&
    !hasRenderableFigure(statement)
  ) {
    return "figure_reference";
  }
  if (
    COMIC_REFERENCE.test(figureText) &&
    statement.length < BASE_TEXT_MIN_CHARS &&
    !hasRenderableFigure(statement)
  ) {
    return "figure_reference";
  }
  // "Texto 1/II" cited with no texto-base block in the stem: the
  // booklet texts were stripped at extraction, however long the
  // assertion stem itself is. A heading line or a quoted passage
  // means the base travelled with the question.
  if (
    /\btextos?\s+(\d+|i{1,3}|iv|v|vi{1,3})\b/.test(normalized) &&
    !/^\s*texto\s+(\d+|i{1,3}|iv|v)\s*[:.-]?\s*$/im.test(statement) &&
    !hasQuotedBasePassage(statement)
  ) {
    return "base_text_missing";
  }
  if (
    BASE_TEXT_REFERENCE.test(normalized) &&
    statement.length < BASE_TEXT_MIN_CHARS &&
    !hasQuotedBasePassage(statement) &&
    !/figura de linguagem/.test(normalized)
  ) {
    return "base_text_missing";
  }
  // Short statements pointing at "the text" whose base text was not
  // extracted (common in FUVEST/UPE português): "justifica-se, no
  // texto, pelo fato de que o filme..." is unanswerable standalone.
  if (
    statement.length < 400 &&
    /\b(no|na|do|da|ao|esse|este|essa|esta|nesse|neste|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cronica|fabula|cancao|musica|letra|passagem|excerto)\b/.test(
      normalized,
    ) &&
    !hasQuotedBasePassage(statement) &&
    !/figura de linguagem/.test(normalized)
  ) {
    return "base_text_missing";
  }
  return null;
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/[,;]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [];
}

export interface ExpandedRowOptions {
  minYear?: number;
  /** Minimum extraction confidence (default 80, hard floor 70). */
  minConfidence?: number;
  /** When set, declared materias must include it (or be empty). */
  materia?: string | null;
  /** Exact exam year filter (manual search). */
  year?: number | null;
}

export type ExpandedRowResult = { candidate: QuestionCandidate } | { reason: ExpandedRejectReason };

/**
 * Estimated difficulty (documented heuristic, never official):
 * banca tier first; nivel refines unknown bancas; certo/errado
 * items estimate one step easier; very recent FUVEST/UNICAMP stay
 * hard, pre-2010 vestibular items estimate medium.
 */
export function estimateDifficulty(input: {
  banca: string;
  nivel: string | null;
  formato: string;
  ano: number | null;
}): Difficulty {
  const info = bancaInfo(input.banca);
  let difficulty: Difficulty;
  if (info) {
    difficulty = info.tier;
  } else if (input.nivel === "ime_ita" || input.nivel === "olimpiada") {
    difficulty = "hard";
  } else if (input.nivel === "ingresso_tecnico" || input.nivel === "encceja") {
    difficulty = "easy";
  } else if (input.nivel === "militar_superior" || input.nivel === "militar_medio") {
    difficulty = "medium";
  } else {
    difficulty = "medium";
  }
  if (input.formato === "certo_errado" && difficulty === "hard") difficulty = "medium";
  if (
    difficulty === "hard" &&
    info?.nivel === "vestibular" &&
    input.ano !== null &&
    input.ano < 2010
  ) {
    difficulty = "medium";
  }
  return difficulty;
}

/**
 * Effective year floor: default 2005, an exact-year search may go
 * below it, an explicit last-resort fill may pass 2000 — but never
 * below 2000, whatever the caller asks.
 */
export function effectiveExpandedMinYear(input: {
  minYear?: number | null;
  year?: number | null;
}): number {
  const base =
    input.minYear ??
    (input.year != null
      ? Math.min(EXPANDED_BANK_DEFAULT_MIN_YEAR, input.year)
      : EXPANDED_BANK_DEFAULT_MIN_YEAR);
  return Math.max(EXPANDED_BANK_LAST_RESORT_MIN_YEAR, Math.trunc(base));
}

/** Effective confidence floor: default 80, hard floor 70. */
export function effectiveExpandedMinConfidence(minConfidence?: number | null): number {
  return Math.max(
    EXPANDED_BANK_LAST_RESORT_MIN_CONFIDENCE,
    Math.trunc(minConfidence ?? EXPANDED_BANK_MIN_CONFIDENCE),
  );
}

/**
 * Validate one dataset row against every quality gate and map it to
 * a QuestionCandidate with full provenance. Pure: unit-tested with
 * fixtures shaped like live rows.
 */
export function evaluateExpandedRow(
  rawRow: unknown,
  options: ExpandedRowOptions = {},
): ExpandedRowResult {
  const row = asRecord(rawRow);
  if (!row) return { reason: "parse" };
  const minYear = effectiveExpandedMinYear(options);
  const minConfidence = effectiveExpandedMinConfidence(options.minConfidence);

  if (!asBool(row.tem_gabarito)) return { reason: "no_gabarito" };
  if (asString(row.gabarito_situacao)?.toLowerCase() !== "oficial") {
    return { reason: "gabarito_not_official" };
  }
  const formato = asString(row.formato)?.toLowerCase() ?? "";
  // Somatória (2,196 gated rows: UEM 1,923 + UFSC 239 + 34 other)
  // is deliberately rejected here: no multi-select/sum question
  // type exists yet, and inventing sum options to fake it as
  // multiple choice would fabricate distractors and misrepresent
  // the official format. Deferred until a real type ships.
  if (formato !== "multipla_escolha" && formato !== "certo_errado") {
    return { reason: "format" };
  }
  const duplicata = row.duplicata_de;
  if (duplicata !== null && duplicata !== undefined && String(duplicata).trim() !== "") {
    return { reason: "duplicate" };
  }
  const confianca = asNumber(row.confianca_texto);
  if (confianca === null || confianca < minConfidence || confianca > 100) {
    return { reason: "low_confidence" };
  }
  const ano = asNumber(row.ano);
  if (ano === null || !Number.isInteger(ano) || ano > 2100) return { reason: "missing_year" };
  if (ano < minYear) return { reason: "too_old" };
  if (options.year != null && ano !== options.year) return { reason: "too_old" };
  const flags = asStringList(row.flags).map((flag) => normalizeSearchText(flag).replace(/ /g, "_"));
  if (flags.some((flag) => REJECT_FLAGS.includes(flag))) return { reason: "flagged" };

  const banca = asString(row.banca)?.toLowerCase() ?? "";
  // Official tier requires an identified banca; an anonymous row
  // cannot carry official provenance.
  if (!/^[a-z0-9_-]+$/.test(banca)) return { reason: "parse" };
  /* Short display name ("ETEC", "CEFET-MG"), NOT the dataset's long
     banca_nome ("Vestibulinho ETEC (Centro Paula Souza)"): the saved
     question's banca field feeds bancaPriority (own/similar/other)
     and the provenance chip, both keyed on the short name. Saving
     the long name made every vestibulinho question classify as
     "other" (found 2026-12-23). */
  const bancaNome = bancaInfo(banca)?.nome ?? asString(row.banca_nome) ?? banca.toUpperCase();
  const nivel = asString(row.nivel)?.toLowerCase() ?? null;
  const materias = asStringList(row.materias).map((materia) =>
    normalizeSearchText(materia).replace(/ /g, "_"),
  );
  if (options.materia && materias.length > 0 && !materias.includes(options.materia)) {
    return { reason: "subject_mismatch" };
  }

  // Equation-editor PDF layers map digits into Indic blocks
  // (COTIL 2018: "√ହ\nହ" for √5⁄5); normalize before parsing so
  // saved questions carry plain glyphs. The renderer normalizes
  // again, covering questions saved before this fix.
  const texto = typeof row.texto === "string" ? normalizeMathGlyphs(row.texto) : "";
  if (!texto.trim()) return { reason: "parse" };
  // A rescued hosted figure markdown is the one allowed link; any
  // other URL in the extracted text is still a link rejection.
  const textoSemFigura = texto.replace(
    /!\[[^\]]*\]\(https:\/\/[^)\s]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^)\s]*)?\)/gi,
    " ",
  );
  if (/https?:\/\//i.test(textoSemFigura)) return { reason: "link" };
  if (texto.includes("�")) return { reason: "parse" };
  // Discursive answer keys leaked into the extraction (UNICAMP 2nd
  // phase, COTUCA): the statement itself would reveal the answer.
  if (
    /resposta esperada|expectativa de resposta|gabarito comentado/i.test(texto) ||
    /(gabarito|resposta correta|alternativa correta)\s*[:-]\s*[a-e]\b/i.test(texto)
  ) {
    return { reason: "parse" };
  }
  // Confidence-relaxed rows (70-79) get one extra gate the audit
  // requires: formula-dense text is where OCR/extraction errors
  // bite hardest (roots, exponents, fractions, LaTeX), so those
  // rows stay rejected even in the last-resort leg.
  if (confianca < EXPANDED_BANK_MIN_CONFIDENCE && /[√^\\=]|\d\s*\/\s*\d/.test(texto)) {
    return { reason: "low_confidence" };
  }

  const gabarito = asString(row.gabarito)?.toLowerCase() ?? "";
  const alternativas = asStringList(row.alternativas).map((letter) => letter.trim().toLowerCase());

  let statement: string;
  let payload: QuestionCandidate["payload"];
  let type: QuestionCandidate["type"];

  if (formato === "certo_errado") {
    // Only cleanly mappable certo/errado items: gabarito C/E and a
    // statement that stands alone once the Certo/Errado tail is cut.
    if (gabarito !== "c" && gabarito !== "e") return { reason: "gabarito_letter" };
    const parsed = parseEmbeddedAlternatives(texto, ["c", "e"]);
    const tail = texto.replace(/\r\n?/g, "\n").trim();
    const tailIndex = tail.search(/(\(\s*\)\s*)?certo\b[\s\S]{0,40}\berrado\s*$/i);
    const stripped = tailIndex > 0 ? cleanSegment(tail.slice(0, tailIndex)) : "";
    // A bare statement (no embedded alternatives at all) is also a
    // clean mapping; embedded a)-e) markers mean it is not certo/errado.
    const bare =
      !parsed && !stripped && !/(?:^|\n)[ \t]*\(?[a-eA-E](?:\)|\.)[ \t]+/.test(tail)
        ? cleanSegment(tail)
        : "";
    const candidateStatement = stripStatementPrefix(parsed?.statement ?? (stripped || bare));
    // Cebraspe certo/errado items are usually fragments of a base
    // text ("13 campesino apareció en el umbral..."): require a
    // standalone assertion — capitalized start, sentence end,
    // non-trivial length — or the item is unanswerable.
    if (
      candidateStatement.length < 60 ||
      candidateStatement.length > MAX_STATEMENT_CHARS ||
      !/^[A-ZÀ-Þ0-9"“'(]/.test(candidateStatement) ||
      !/[.?:)]$/.test(candidateStatement)
    ) {
      return { reason: "parse" };
    }
    statement = candidateStatement;
    type = "true_false";
    payload = { correct: gabarito === "c" };
  } else {
    const expected = alternativas.length >= 2 ? alternativas : ["a", "b", "c", "d", "e"];
    const sequential = expected.every(
      (letter, index) => letter === String.fromCharCode("a".charCodeAt(0) + index),
    );
    if (!sequential || expected.length > 6) return { reason: "alternatives" };
    if (!expected.includes(gabarito)) return { reason: "gabarito_letter" };
    const parsed = parseEmbeddedAlternatives(texto, expected);
    if (!parsed) return { reason: "parse" };
    statement = parsed.statement;
    type = "multiple_choice";
    payload = {
      options: parsed.options,
      correctIndex: expected.indexOf(gabarito),
    };
  }

  if (type === "multiple_choice" && "options" in payload) {
    const seenOptions = new Set<string>();
    for (const option of payload.options) {
      const key = option
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ");
      if (!key || seenOptions.has(key)) return { reason: "alternatives" };
      seenOptions.add(key);
    }
    if (mergedQuestionReason(statement, payload.options)) return { reason: "parse" };
  } else if (mergedQuestionReason(statement)) return { reason: "parse" };
  if (endsTruncated(statement) || statement.includes("[...]")) return { reason: "truncated" };
  const missing = missingContextReason(statement);
  if (missing) return { reason: missing };

  const id = asString(row.id) ?? `${banca}-${ano}-${asString(row.numero) ?? "q"}`;
  const pdfUrl = asString(row.pdf_url);
  const area = asString(row.area);
  return {
    candidate: {
      providerId: EXPANDED_BANK_PROVIDER_ID,
      externalId: `expanded:${id}`,
      type,
      prompt: statement,
      explanation: null,
      difficulty: estimateDifficulty({ banca, nivel, formato, ano }),
      payload,
      category: materias[0] ?? area ?? nivel,
      attribution: `${bancaInfo(banca)?.nome ?? bancaNome} ${ano}`,
      license: EXPANDED_BANK_LICENSE,
      // Only https source PDFs are linked; anything else falls
      // back to the dataset page (never a cleartext/odd URL).
      sourceUrl: pdfUrl && /^https:\/\/[^\s]+$/i.test(pdfUrl) ? pdfUrl : EXPANDED_BANK_DATASET_URL,
      hasImages: hasRenderableFigure(statement),
      banca,
      bancaNome,
      year: ano,
      subjects: materias,
      area,
      provenanceTier: "official",
      sourceName: bancaNome,
      // Labeled relaxation: a row admitted only because a gate was
      // relaxed (pre-2005 year and/or confidence 70-79) says so in
      // its saved provenance. Default-gate rows carry no note.
      provenanceNote:
        ano < EXPANDED_BANK_DEFAULT_MIN_YEAR || confianca < EXPANDED_BANK_MIN_CONFIDENCE
          ? `Questão oficial incluída só como último recurso (${
              ano < EXPANDED_BANK_DEFAULT_MIN_YEAR
                ? `prova de ${ano}`
                : "extração com confiança reduzida"
            }); gabarito oficial da banca.`
          : null,
    },
  };
}

/* Where clause ----------------------------------------------------------- */

const SAFE_CODE = /^[a-z0-9_-]+$/;
const SAFE_LIKE_TERM = /^[a-zà-ÿ ]{3,40}$/i;

export interface ExpandedWhereOptions {
  /** Include the materia texto-LIKE narrowing group. */
  materiaLike?: boolean;
  /** Include the module keyword texto-LIKE narrowing. */
  keywordLike?: boolean;
}

function keywordLikeClause(keyword: string | null | undefined): string | null {
  if (!keyword) return null;
  const token = keyword
    .toLowerCase()
    .split(/[^a-zà-ÿ]+/i)
    .find((part) => part.length >= 4);
  if (!token || !SAFE_LIKE_TERM.test(token)) return null;
  const singular = token.endsWith("s") && token.length > 4 ? token.slice(0, -1) : null;
  const terms = singular && singular !== token ? [token, singular] : [token];
  return `(${terms.map((term) => `"texto" LIKE '%${term}%'`).join(" OR ")})`;
}

function materiaLikeClause(materia: string | null | undefined): string | null {
  if (!materia) return null;
  const terms = (MATERIA_LIKE_TERMS[materia] ?? []).filter((term) => SAFE_LIKE_TERM.test(term));
  if (terms.length === 0) return null;
  return `(${terms.map((term) => `"texto" LIKE '%${term}%'`).join(" OR ")})`;
}

/**
 * Server-side filter: quality gates the endpoint can evaluate (the
 * rest run client-side in evaluateExpandedRow). Verified live
 * 2026-12-22: the filter grammar accepts =, >=, IS NULL, AND,
 * parenthesized OR chains and LIKE on text columns, but rejects IN
 * lists and list-column predicates on `materias` (HTTP 422) — so
 * banca sets use OR chains, materia narrowing uses texto-LIKE topic
 * terms, and exact materia filtering is client-side. Values are
 * validated before interpolation; request fields never reach the
 * clause raw.
 */
export function buildExpandedBankWhere(
  request: QuestionSearchRequest,
  options: ExpandedWhereOptions = {},
): string {
  const minYear = effectiveExpandedMinYear(request);
  const minConfidence = effectiveExpandedMinConfidence(request.minConfidence);
  const clauses = [
    `"tem_gabarito" = true`,
    `"gabarito_situacao" = 'oficial'`,
    request.formato === "multipla_escolha" || request.formato === "certo_errado"
      ? `"formato" = '${request.formato}'`
      : `("formato" = 'multipla_escolha' OR "formato" = 'certo_errado')`,
    `"confianca_texto" >= ${minConfidence}`,
    `"duplicata_de" IS NULL`,
    `"ano" >= ${minYear}`,
  ];
  const bancas = (request.bancas ?? []).filter((code) => SAFE_CODE.test(code));
  if (bancas.length === 1) clauses.push(`"banca" = '${bancas[0]}'`);
  else if (bancas.length > 1) {
    clauses.push(`(${bancas.map((code) => `"banca" = '${code}'`).join(" OR ")})`);
  }
  if (request.nivel && SAFE_CODE.test(request.nivel)) {
    clauses.push(`"nivel" = '${request.nivel}'`);
  }
  if (request.area && SAFE_CODE.test(request.area)) {
    clauses.push(`"area" = '${request.area}'`);
  }
  if (request.year != null && Number.isInteger(request.year)) {
    clauses.push(`"ano" = ${request.year}`);
  }
  if (options.materiaLike !== false) {
    const clause = materiaLikeClause(request.materia);
    if (clause) clauses.push(clause);
  }
  if (options.keywordLike !== false) {
    const clause = keywordLikeClause(request.keyword);
    if (clause) clauses.push(clause);
  }
  return clauses.join(" AND ");
}

/**
 * Where-clause fallback chain, narrowest first: materia+keyword
 * LIKE, then materia LIKE only, then no LIKE narrowing. The search
 * walks the chain only while the accepted pool is still short, so
 * a narrow module keyword never starves the session.
 */
export function buildExpandedBankWhereVariants(request: QuestionSearchRequest): string[] {
  const variants = [
    buildExpandedBankWhere(request),
    buildExpandedBankWhere(request, { keywordLike: false }),
    buildExpandedBankWhere(request, { materiaLike: false, keywordLike: false }),
  ];
  return [...new Set(variants)];
}

/**
 * ENEM knowledge area per materia, for targeted ENEM fetches
 * (materias are not declared on ENEM rows; area is). Matemática
 * rows declare the materia directly (verified live).
 */
export const ENEM_AREA_FOR_MATERIA: Record<string, string> = {
  portugues: "linguagens",
  literatura: "linguagens",
  ingles: "linguagens",
  espanhol: "linguagens",
  artes: "linguagens",
  historia: "ciencias_humanas",
  geografia: "ciencias_humanas",
  filosofia: "ciencias_humanas",
  sociologia: "ciencias_humanas",
  fisica: "ciencias_natureza",
  quimica: "ciencias_natureza",
  biologia: "ciencias_natureza",
  ciencias: "ciencias_natureza",
};

/* Selection -------------------------------------------------------------- */

function hashString(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const DIFFICULTY_RANK: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };

function keywordScore(prompt: string, keyword: string | null | undefined): number {
  if (!keyword?.trim()) return 0;
  const normalizedPrompt = normalizeSearchText(prompt);
  const tokens = normalizeSearchText(keyword)
    .split(" ")
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return 0;
  return tokens.filter((token) => normalizedPrompt.includes(token)).length / tokens.length;
}

/**
 * Rank accepted candidates for a request: dedup by external id and
 * normalized statement, skip already-banked ids, keyword matches
 * first, then difficulty (exact, then nearest). With no difficulty
 * requested, returns a balanced easy/medium/hard round-robin so a
 * single batch can stock every quota. Seeded shuffle keeps sessions
 * varied and the daily set deterministic.
 */
export function selectExpandedCandidates(
  candidates: readonly QuestionCandidate[],
  request: QuestionSearchRequest,
  random: () => number = Math.random,
): QuestionCandidate[] {
  const excluded = new Set(request.excludeExternalIds ?? []);
  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  const unique: QuestionCandidate[] = [];
  for (const candidate of candidates) {
    const promptKey = normalizeSearchText(candidate.prompt);
    if (excluded.has(candidate.externalId) || seenIds.has(candidate.externalId)) continue;
    if (!promptKey || seenPrompts.has(promptKey)) continue;
    seenIds.add(candidate.externalId);
    seenPrompts.add(promptKey);
    unique.push(candidate);
  }

  const seed = request.seed ?? null;
  const shuffled = [...unique].sort((a, b) => {
    if (seed) return hashString(`${seed}:${a.externalId}`) - hashString(`${seed}:${b.externalId}`);
    return random() - 0.5;
  });
  const scored = shuffled.map((candidate) => ({
    candidate,
    keyword: keywordScore(candidate.prompt, request.keyword),
  }));
  const filtered =
    request.keywordStrict && request.keyword?.trim()
      ? scored.filter((entry) => entry.keyword > 0)
      : scored;
  // Stable sort: keyword score desc, preserving shuffled order inside.
  const byKeyword = [...filtered].sort((a, b) => b.keyword - a.keyword).map((e) => e.candidate);

  const count = clampResultCount(request.count, EXPANDED_BANK_MAX_RESULTS);
  if (request.difficulty) {
    const wanted = DIFFICULTY_RANK[request.difficulty];
    // Keyword relevance first (module restriction), then exact
    // difficulty, then nearest. Stable sort keeps seeded order
    // inside equal ranks.
    return [...filtered]
      .sort(
        (a, b) =>
          b.keyword - a.keyword ||
          Math.abs(DIFFICULTY_RANK[a.candidate.difficulty] - wanted) -
            Math.abs(DIFFICULTY_RANK[b.candidate.difficulty] - wanted),
      )
      .map((entry) => entry.candidate)
      .slice(0, count);
  }
  const buckets: Record<Difficulty, QuestionCandidate[]> = { easy: [], medium: [], hard: [] };
  for (const candidate of byKeyword) buckets[candidate.difficulty].push(candidate);
  const out: QuestionCandidate[] = [];
  let progressed = true;
  while (out.length < count && progressed) {
    progressed = false;
    for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
      if (out.length >= count) break;
      const next = buckets[difficulty].shift();
      if (next) {
        out.push(next);
        progressed = true;
      }
    }
  }
  return out;
}

/* Fetch ------------------------------------------------------------------ */

/** Gated pool sizes learned per where-clause (module-level cache). */
const totalCache = new Map<string, number>();

export function clearExpandedBankCache(): void {
  totalCache.clear();
}

/** Pacing/backoff sleep bounded by the operation deadline (M4). */
async function sleep(options: DiscoveryCallOptions, deadline: Deadline, ms: number): Promise<void> {
  const bounded = Math.min(ms, deadline.remainingMs());
  if (bounded <= 0) return;
  if (options.sleep) {
    // Injected pacing (tests); still abort-aware via the deadline.
    await Promise.race([
      options.sleep(bounded),
      abortableSleep(bounded, deadline.signal).catch(() => undefined),
    ]);
    return;
  }
  await abortableSleep(bounded, deadline.signal).catch(() => undefined);
}

interface BatchResult {
  rows: unknown[];
  total: number | null;
}

async function fetchBatch(
  where: string,
  offset: number,
  options: DiscoveryCallOptions,
  deadline: Deadline,
): Promise<BatchResult> {
  const params = new URLSearchParams({
    dataset: "bsvaz/banco-de-questoes",
    config: "texto",
    split: "train",
    where,
    offset: String(Math.max(0, Math.trunc(offset))),
    length: String(BATCH_LENGTH),
  });
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const body = asRecord(
        await getJson(
          `${FILTER_BASE}?${params}`,
          attemptOptions(options, deadline, EXPANDED_BANK_TIMEOUT_MS),
        ),
      );
      const rawRows = asArray(body?.rows);
      const rows = rawRows
        .map((entry) => asRecord(entry)?.row)
        .filter((row) => row !== undefined && row !== null);
      const total = asNumber(body?.num_rows_total);
      return { rows, total };
    } catch (error) {
      lastError = error;
      const code = error instanceof DiscoveryError ? error.code : null;
      const retryable =
        code === "timeout" || code === "network" || code === "unavailable" || code === "rate_limit";
      // M4: never retry past the total budget or after cancellation;
      // a retry needs enough remaining budget to plausibly answer.
      if (
        !retryable ||
        attempt === 1 ||
        deadline.signal.aborted ||
        deadline.remainingMs() < 8_000
      ) {
        throw deadline.signal.aborted ? deadlineError(deadline) : error;
      }
      const retryAfter = error instanceof DiscoveryError ? error.retryAfterSeconds : null;
      await sleep(
        options,
        deadline,
        Math.min(5_000, Math.max(RETRY_BACKOFF_MS, (retryAfter ?? 0) * 1000)),
      );
    }
  }
  throw lastError;
}

/** Approximate gated pool for offset sampling (see BancaInfo). */
function approxPoolSize(request: QuestionSearchRequest, variantIndex: number): number {
  const bancas = (request.bancas ?? [])
    .map((code) => {
      const info = bancaInfo(code);
      if (!info) return 0;
      // Certo/errado pools (UnB/PAS UnB) dwarf those bancas' MC
      // pools; sampling offsets from the MC seed would only ever
      // reach the first exam blocks of the certo/errado pool.
      return request.formato === "certo_errado"
        ? (info.approxGatedCertoErrado ?? info.approxGated)
        : info.approxGated;
    })
    .reduce((sum, value) => sum + value, 0);
  let approx = bancas > 0 ? bancas : 8_000;
  // LIKE narrowing shrinks the pool by roughly an order of
  // magnitude; undershooting offsets is safe, overshooting wastes
  // a batch (recovered via the learned total).
  const hasMateriaLike = Boolean(request.materia && MATERIA_LIKE_TERMS[request.materia]);
  const hasKeywordLike = Boolean(request.keyword?.trim());
  if (variantIndex === 0 && hasMateriaLike && hasKeywordLike) approx *= 0.05;
  else if (variantIndex <= 1 && hasMateriaLike) approx *= 0.2;
  return Math.max(120, Math.round(approx));
}

function sampleOffset(
  total: number | null,
  approx: number,
  seed: string | null,
  random: () => number,
  salt: number,
): number {
  const span = Math.max(0, (total ?? approx) - BATCH_LENGTH);
  if (span === 0) return 0;
  const fraction = seed
    ? (hashString(`${seed}:${salt}`) % 10_000) / 10_000
    : (random() + salt * 0.5) % 1;
  return Math.floor(fraction * span);
}

/** Client-side exact materia filter (declared, area, or classified). */
function filterByMateria(
  accepted: readonly QuestionCandidate[],
  materia: string | null | undefined,
): QuestionCandidate[] {
  if (!materia) return [...accepted];
  return accepted.filter((candidate) => {
    const declared = candidate.subjects ?? [];
    if (declared.length > 0) return declared.includes(materia);
    if (candidate.area && ENEM_AREA_FOR_MATERIA[materia] === candidate.area) {
      return materiaKeywordScore(candidate.prompt, materia) >= 1;
    }
    return (
      guessMateria(candidate.prompt) === materia ||
      materiaKeywordScore(candidate.prompt, materia) >= 2
    );
  });
}

const MAX_BATCHES_PER_SEARCH = 3;

async function searchQuestions(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const random = options.random ?? Math.random;
  const deadline = operationDeadline(options, EXPANDED_BANK_TOTAL_TIMEOUT_MS);
  try {
    return await searchQuestionsWithinDeadline(request, options, deadline, random);
  } finally {
    deadline.dispose();
  }
}

async function searchQuestionsWithinDeadline(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
  deadline: Deadline,
  random: () => number,
): Promise<QuestionSearchResult> {
  const count = clampResultCount(request.count, EXPANDED_BANK_MAX_RESULTS);
  // Fixação loading-loop fix (2026-12-23): `count` may include
  // cache surplus (45) far beyond what the session needs (<=10).
  // Fetching stops at `minCount` accepted candidates; surplus is
  // whatever the batches already fetched happened to contain, never
  // a reason to walk more slow batches on a thin pool.
  const minCount =
    request.minCount != null && Number.isFinite(request.minCount)
      ? Math.min(count, Math.max(1, Math.trunc(request.minCount)))
      : count;
  const variants = buildExpandedBankWhereVariants(request);
  const accepted: QuestionCandidate[] = [];
  let total: number | null = null;
  let batches = 0;

  const collect = (rows: unknown[]) => {
    for (const row of rows) {
      const result = evaluateExpandedRow(row, {
        minYear: effectiveExpandedMinYear(request),
        minConfidence: effectiveExpandedMinConfidence(request.minConfidence),
        materia: request.materia ?? null,
        year: request.year ?? null,
      });
      if ("candidate" in result) accepted.push(result.candidate);
    }
  };
  const selectedCount = () =>
    selectExpandedCandidates(
      filterByMateria(accepted, request.materia),
      { ...request, count },
      random,
    ).length;

  for (let variantIndex = 0; variantIndex < variants.length; variantIndex++) {
    if (batches >= MAX_BATCHES_PER_SEARCH || selectedCount() >= minCount) break;
    if (deadline.expired()) break;
    const where = variants[variantIndex]!;
    const knownTotal = totalCache.get(where) ?? null;
    // Rows are ordered by banca/exam, so one batch is one exam
    // block. Stratified parallel offsets (max 2 concurrent) mix
    // bancas/subjects/difficulties and double subject-hit odds for
    // targeted fetches; small searches stay single-query.
    const parallel =
      variantIndex === 0 &&
      (count >= 20 || Boolean(request.materia)) &&
      approxPoolSize(request, variantIndex) >= 1000
        ? 2
        : 1;
    const offsets = Array.from(
      { length: Math.min(parallel, MAX_BATCHES_PER_SEARCH - batches) },
      (_, salt) =>
        sampleOffset(
          knownTotal,
          approxPoolSize(request, variantIndex),
          request.seed ?? null,
          random,
          salt,
        ),
    );
    if (batches > 0) await sleep(options, deadline, PACING_MS);
    const settled = await Promise.allSettled(
      offsets.map((offset) => fetchBatch(where, offset, options, deadline)),
    );
    batches += offsets.length;
    let firstError: unknown = null;
    let emptyOvershoot = false;
    for (const [index, outcome] of settled.entries()) {
      if (outcome.status === "rejected") {
        firstError ??= outcome.reason;
        continue;
      }
      const batch = outcome.value;
      if (batch.total !== null) {
        total = batch.total;
        totalCache.set(where, batch.total);
      }
      if (
        batch.rows.length === 0 &&
        batch.total !== null &&
        batch.total > 0 &&
        offsets[index]! >= batch.total
      ) {
        emptyOvershoot = true;
      }
      collect(batch.rows);
    }
    if (deadline.reason() === "parent") throw deadlineError(deadline);
    if (firstError && accepted.length === 0 && variantIndex === variants.length - 1) {
      throw deadline.expired() ? deadlineError(deadline) : firstError;
    }
    // Offset overshot a LIKE-narrowed pool: one recovery batch at a
    // valid offset in the same variant before widening the filter.
    if (
      emptyOvershoot &&
      selectedCount() < minCount &&
      batches < MAX_BATCHES_PER_SEARCH &&
      total !== null
    ) {
      await sleep(options, deadline, PACING_MS);
      const offset = sampleOffset(total, total, request.seed ?? null, random, 7);
      try {
        const batch = await fetchBatch(where, offset, options, deadline);
        batches += 1;
        if (batch.total !== null) total = batch.total;
        collect(batch.rows);
      } catch (error) {
        // Partial kept: accepted candidates survive a failed
        // recovery batch; only cancellation propagates.
        if (deadline.reason() === "parent") throw deadlineError(deadline);
        if (accepted.length === 0) throw error;
      }
    }
  }

  // Still short after the variant chain (e.g. bulk pool with one
  // variant): sample further offsets in the widest variant.
  while (
    selectedCount() < minCount &&
    batches < MAX_BATCHES_PER_SEARCH &&
    !deadline.expired() &&
    (total === null || total > BATCH_LENGTH)
  ) {
    const where = variants[variants.length - 1]!;
    await sleep(options, deadline, PACING_MS);
    const offset = sampleOffset(
      totalCache.get(where) ?? total,
      approxPoolSize(request, variants.length - 1),
      request.seed ?? null,
      random,
      batches + 3,
    );
    let batch: BatchResult;
    try {
      batch = await fetchBatch(where, offset, options, deadline);
    } catch (error) {
      if (deadline.reason() === "parent") throw deadlineError(deadline);
      if (accepted.length === 0) throw error;
      break; // Partial kept.
    }
    batches += 1;
    if (batch.total !== null) {
      total = batch.total;
      totalCache.set(where, batch.total);
    }
    collect(batch.rows);
    if (batch.rows.length === 0) break;
  }

  if (accepted.length === 0 && deadline.expired()) throw deadlineError(deadline);
  return {
    providerId: EXPANDED_BANK_PROVIDER_ID,
    candidates: selectExpandedCandidates(
      filterByMateria(accepted, request.materia),
      { ...request, count },
      random,
    ),
    totalAvailable: total,
  };
}

export const expandedBankProvider: QuestionDiscoveryProvider = {
  id: EXPANDED_BANK_PROVIDER_ID,
  displayNameKey: "discovery.providerExpanded",
  requiresApiKey: false,
  attribution: EXPANDED_BANK_ATTRIBUTION,
  license: EXPANDED_BANK_LICENSE,
  searchQuestions,
};
