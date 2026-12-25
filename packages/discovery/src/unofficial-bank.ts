/**
 * Unofficial question banks (Gabriel, 2026-12-23): third-party
 * sources that fill only AFTER the official bank (expanded + ENEM)
 * and before AI, always declared `provenanceTier: "unofficial"`
 * with a preserved `sourceName`, so every surface labels them
 * "Não oficial · {source}". Cross-source dedup (fingerprint +
 * external id) runs in the single save path; an official copy
 * always replaces an unofficial one. See docs/UNOFFICIAL-BANK.md
 * and docs/UNOFFICIAL-BANK-AUDIT.md for the audit behind this.
 *
 * Sources (all keyless, runtime fetch only, never bundled):
 * - MMMLU PT_BR (openai/MMMLU, MIT): professional pt-BR translation
 *   of MMLU. Subject allowlist only (~5,980 rows live 2026-12-23);
 *   US law / moral scenarios / US subjects are excluded and never
 *   presented as direito brasileiro. Difficulty is estimated from
 *   subject level, never official.
 * - The Trivia API (CC BY-NC 4.0): English supplement for
 *   inglês/atualidades only; commercial use needs a paid plan.
 * - OAB (russ7/oab_exams_2011_2025_combined, Tier B): real
 *   Exame de Ordem questions (OAB/FGV). The uploader's MIT tag does
 *   not transfer the banca's rights — same posture as the official
 *   bank: runtime only, non-commercial study, banca + year
 *   attribution, removal on request, marked unofficial.
 * - POSCOMP (maritaca-ai/poscomp, Tier B): computing entrance
 *   exam top-up for informática, same Tier B posture.
 *
 * Track guards live in the fill planner (fill-logic): MMMLU/Trivia
 * never fill vestibulinho or ENEM-simulado core. Providers here
 * only answer for catalog subjects they honestly cover.
 */
import {
  abortableSleep,
  normalizeMathGlyphs,
  normalizeSearchText,
  type Deadline,
  type Difficulty,
} from "@study-platform/core";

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
  hasTranscribedFigureData,
  mergedQuestionReason,
  missingContextReason,
} from "./expanded-bank";
import { shuffleOptions } from "./opentdb";
import {
  clampResultCount,
  type DiscoveryCallOptions,
  type QuestionCandidate,
  type QuestionDiscoveryProvider,
  type QuestionSearchRequest,
  type QuestionSearchResult,
} from "./port";

export const MMMLU_PROVIDER_ID = "mmmlu";
export const TRIVIA_API_PROVIDER_ID = "trivia-api";
export const OAB_PROVIDER_ID = "oab";
export const POSCOMP_PROVIDER_ID = "poscomp";
export const UNOFFICIAL_PROVIDER_IDS: readonly string[] = [
  MMMLU_PROVIDER_ID,
  TRIVIA_API_PROVIDER_ID,
  OAB_PROVIDER_ID,
  POSCOMP_PROVIDER_ID,
];

export const MMMLU_ATTRIBUTION = "MMMLU PT_BR (OpenAI) — banco não oficial";
export const MMMLU_LICENSE = "MIT (OpenAI)";
export const MMMLU_DATASET_URL = "https://huggingface.co/datasets/openai/MMMLU";
export const TRIVIA_API_ATTRIBUTION = "The Trivia API (the-trivia-api.com) — banco não oficial";
export const TRIVIA_API_LICENSE = "CC BY-NC 4.0 (uso não comercial)";
export const OAB_ATTRIBUTION =
  "Exame de Ordem OAB/FGV via russ7/oab_exams_2011_2025_combined — banco não oficial";
export const OAB_LICENSE = "Direitos da banca (OAB/FGV) · estudo não comercial";
export const OAB_DATASET_URL = "https://huggingface.co/datasets/russ7/oab_exams_2011_2025_combined";
export const POSCOMP_ATTRIBUTION = "POSCOMP via maritaca-ai/poscomp — banco não oficial";
export const POSCOMP_LICENSE = "Direitos dos organizadores (POSCOMP) · estudo não comercial";
export const POSCOMP_DATASET_URL = "https://huggingface.co/datasets/maritaca-ai/poscomp";

/** Per-request cap; datasets-server filter can be slow cold. */
export const UNOFFICIAL_TIMEOUT_MS = 30_000;
/** Total budget across batches/retries/pacing for one search. */
export const UNOFFICIAL_TOTAL_TIMEOUT_MS = 60_000;
export const UNOFFICIAL_MAX_RESULTS = 40;

const FILTER_BASE = "https://datasets-server.huggingface.co/filter";
const ROWS_BASE = "https://datasets-server.huggingface.co/rows";
const BATCH_LENGTH = 100;
const PACING_MS = 400;
const RETRY_BACKOFF_MS = 1_000;
const MAX_BATCHES = 2;

/* Shared quality gates ----------------------------------------------- */

/** English figure references; pt-BR goes through the expanded
 * bank's missing-context gate (inverted "seguinte mapa",
 * "refere-se ao mapa", plurals, deictic "no gráfico", guards for
 * "figura de linguagem"/generic "tabela periódica", transcribed
 * table exemption). */
const FIGURE_REFERENCE_EN =
  /\b(figure|image|graph|table|diagram|chart|map)\b[^.]{0,60}\b(above|below|following)\b|\b(above|below|following)\b[^.]{0,40}\b(figure|image|graph|table|diagram|chart|map)\b/;
/** Alternatives that describe a figure the row does not carry
 * ("Na figura, observam-se dois quiasmas..."). */
const OPTION_FIGURE_REFERENCE =
  /\b(na|no|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|grafico|mapa|charge|tirinha|diagrama|esquema)\b/;
const PASSAGE_REFERENCE =
  /\b(texto|trecho|passagem|passage|excerpt|poema|conto|cronica|fabula|cancao|musica|letra|narrativa|lenda|dialogo|carta|fragmento|artigo|noticia|reportagem|entrevista|excerto)\s+(acima|abaixo|a seguir|above|below)\b|\b(de acordo com|segundo|conforme|according to)\s+(o|a|the)\s+(texto|trecho|passagem|passage|text|excerpt|poema|conto|cronica|fabula|cancao|musica|letra|narrativa|lenda|dialogo|carta|fragmento|artigo|noticia|reportagem|entrevista|excerto)\b|\b(tirinha|charge|quadrinhos)\b|\baccording to the (passage|text|excerpt|author)\b/;
/** LaTeX the renderer cannot show as school notation. */
const UNRENDERABLE_LATEX = /\\(begin|end|includegraphics|ref|label|hline|multicolumn)\b/;

/**
 * Missing-context / unrenderable gate shared by every unofficial
 * source (none of them ships images or base texts with the row, so
 * a stem pointing at one is unanswerable). Returns a reason or null.
 */
export function unofficialGateReason(prompt: string, options: readonly string[]): string | null {
  const normalized = normalizeSearchText(prompt);
  if (prompt.trim().length < 8) return "stem_too_short";
  if (prompt.length > 8_000) return "stem_too_long";
  if (prompt.includes("�") || /!\[/.test(prompt)) return "broken_text";
  const missingContext = missingContextReason(prompt);
  if (missingContext) return missingContext;
  if (FIGURE_REFERENCE_EN.test(normalized) && !hasTranscribedFigureData(prompt)) {
    return "figure_reference";
  }
  const optionFigureMatches = options.filter((option) =>
    OPTION_FIGURE_REFERENCE.test(normalizeSearchText(option)),
  );
  if (
    (optionFigureMatches.length >= 2 ||
      optionFigureMatches.some((option) =>
        /^\s*(na|no|da|do|pela|pelo)\s+(a\s+|o\s+)?(figura|imagem|grafico|mapa|charge|tirinha|diagrama|esquema)\b/.test(
          normalizeSearchText(option),
        ),
      )) &&
    !hasTranscribedFigureData(prompt)
  ) {
    return "figure_reference";
  }
  if (PASSAGE_REFERENCE.test(normalized) && prompt.length < 600) return "base_text_missing";
  const all = [prompt, ...options].join("\n");
  if (UNRENDERABLE_LATEX.test(all)) return "unrenderable_latex";
  // Plain-text math (sqrt(2), x^5, Z_5) renders via the existing
  // notation parser; unbalanced sqrt( would not, so gate it.
  const opens = (all.match(/sqrt\s*\(/gi) ?? []).length;
  if (opens > 0) {
    let depth = 0;
    for (const ch of all) {
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      if (depth < 0) return "unbalanced_math";
    }
    if (depth !== 0) return "unbalanced_math";
  }
  return null;
}

function cleanText(value: unknown): string | null {
  const raw = asString(value);
  if (!raw) return null;
  const cleaned = normalizeMathGlyphs(raw).replace(/\s+\n/g, "\n").trim();
  return cleaned || null;
}

/**
 * Validate a multiple-choice payload: complete alternatives, the
 * gabarito inside them, no duplicates, gates above. Null = reject.
 */
function validOptions(
  prompt: string,
  options: readonly (string | null)[],
  correctIndex: number,
  minOptions = 4,
): string[] | null {
  if (options.length < minOptions || options.length > 5) return null;
  if (correctIndex < 0 || correctIndex >= options.length) return null;
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const option of options) {
    if (!option || option.length > 2_000) return null;
    const key = normalizeSearchText(option);
    if (!key || seen.has(key)) return null;
    seen.add(key);
    cleaned.push(option);
  }
  if (unofficialGateReason(prompt, cleaned)) return null;
  if (mergedQuestionReason(prompt, cleaned)) return null;
  return cleaned;
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/** Pacing/backoff sleep bounded by the operation deadline. */
async function sleep(options: DiscoveryCallOptions, deadline: Deadline, ms: number): Promise<void> {
  const bounded = Math.min(ms, deadline.remainingMs());
  if (bounded <= 0) return;
  if (options.sleep) {
    await Promise.race([
      options.sleep(bounded),
      abortableSleep(bounded, deadline.signal).catch(() => undefined),
    ]);
    return;
  }
  await abortableSleep(bounded, deadline.signal).catch(() => undefined);
}

interface DatasetBatch {
  rows: { rowIdx: number | null; row: Record<string, unknown> }[];
  total: number | null;
}

async function fetchDatasetBatch(
  params: {
    dataset: string;
    config: string;
    split: string;
    where?: string | null;
    offset: number;
    length?: number;
  },
  options: DiscoveryCallOptions,
  deadline: Deadline,
): Promise<DatasetBatch> {
  const search = new URLSearchParams({
    dataset: params.dataset,
    config: params.config,
    split: params.split,
    offset: String(Math.max(0, Math.trunc(params.offset))),
    length: String(params.length ?? BATCH_LENGTH),
  });
  if (params.where) search.set("where", params.where);
  const base = params.where ? FILTER_BASE : ROWS_BASE;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const body = asRecord(
        await getJson(
          `${base}?${search}`,
          attemptOptions(options, deadline, UNOFFICIAL_TIMEOUT_MS),
        ),
      );
      if (!body || !Array.isArray(body.rows)) {
        throw new DiscoveryError("invalid_response", "Dataset response had no rows list.");
      }
      const rows = asArray(body.rows)
        .map((entry) => {
          const record = asRecord(entry);
          const row = asRecord(record?.row);
          return row ? { rowIdx: asNumber(record?.row_idx), row } : null;
        })
        .filter((entry): entry is DatasetBatch["rows"][number] => entry !== null);
      return { rows, total: asNumber(body.num_rows_total) };
    } catch (error) {
      lastError = error;
      const code = error instanceof DiscoveryError ? error.code : null;
      const retryable =
        code === "timeout" || code === "network" || code === "unavailable" || code === "rate_limit";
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

/** Random-ish batch offset inside a pool of `approx` rows. */
function sampleOffset(
  approx: number,
  seed: string | null | undefined,
  random: () => number,
  salt: number,
): number {
  const span = Math.max(0, approx - BATCH_LENGTH);
  if (span === 0) return 0;
  const fraction = seed
    ? (hashString(`${seed}:${salt}`) % 10_000) / 10_000
    : (random() + salt * 0.5) % 1;
  return Math.floor(fraction * span);
}

interface CollectSpec {
  request: QuestionSearchRequest;
  options: DiscoveryCallOptions;
  deadline: Deadline;
  /** Fetch batch `salt` (0-based); null stops collecting. */
  fetchBatch: (salt: number) => Promise<DatasetBatch | null>;
  parse: (entry: DatasetBatch["rows"][number]) => QuestionCandidate | null;
}

/**
 * Shared collect loop: up to MAX_BATCHES polite batches, dedup by
 * external id + normalized stem, exclude already-banked ids,
 * keyword matches first (strict only when asked), partial results
 * kept when the deadline expires after some candidates arrived.
 */
async function collectCandidates(spec: CollectSpec): Promise<QuestionCandidate[]> {
  const { request, options, deadline } = spec;
  const wanted = clampResultCount(request.count, UNOFFICIAL_MAX_RESULTS);
  const exclude = new Set(request.excludeExternalIds ?? []);
  const seenIds = new Set<string>();
  const seenStems = new Set<string>();
  const accepted: QuestionCandidate[] = [];
  for (let salt = 0; salt < MAX_BATCHES; salt++) {
    if (accepted.length >= wanted) break;
    if (salt > 0) await sleep(options, deadline, PACING_MS);
    let batch: DatasetBatch | null;
    try {
      batch = await spec.fetchBatch(salt);
    } catch (error) {
      if (accepted.length > 0 && !(error instanceof DiscoveryError && error.code === "cancelled")) {
        break; // partial kept; the fill chain moves on
      }
      throw error;
    }
    if (!batch || batch.rows.length === 0) break;
    for (const entry of batch.rows) {
      const candidate = spec.parse(entry);
      if (!candidate) continue;
      if (exclude.has(candidate.externalId) || seenIds.has(candidate.externalId)) continue;
      const stemKey = normalizeSearchText(candidate.prompt);
      if (seenStems.has(stemKey)) continue;
      seenIds.add(candidate.externalId);
      seenStems.add(stemKey);
      accepted.push(candidate);
    }
  }
  const keyword = request.keyword?.trim();
  let ranked = accepted;
  if (keyword) {
    const wantedText = normalizeSearchText(keyword);
    const matches = accepted.filter((candidate) =>
      normalizeSearchText(candidate.prompt).includes(wantedText),
    );
    ranked = request.keywordStrict
      ? matches
      : [...matches, ...accepted.filter((c) => !matches.includes(c))];
  }
  // Exact-difficulty candidates first; nearest difficulty fills.
  if (request.difficulty) {
    const rank = (candidate: QuestionCandidate) =>
      candidate.difficulty === request.difficulty ? 0 : 1;
    ranked = [...ranked].sort((a, b) => rank(a) - rank(b));
  }
  return ranked.slice(0, wanted);
}

/* MMMLU PT_BR (MIT) --------------------------------------------------- */

export interface MmmluSubjectInfo {
  subject: string;
  /** Human label shown as the candidate category. */
  label: string;
  catalogSubjectId: string;
  /** Estimated from subject level; never an official difficulty. */
  difficulty: Difficulty;
  /** Live PT_BR row count 2026-12-23; offset sampling only. */
  approx: number;
}

/**
 * Subject allowlist (audit 2026-12-23, live total 5,980). Excluded
 * on purpose: professional_law (US law — never direito brasileiro),
 * moral_scenarios/moral_disputes, miscellaneous, psychology,
 * US history/government/foreign policy, clinical/professional
 * medicine, virology, international_law, jurisprudence and the
 * rest of the 57 MMLU subjects not listed here.
 */
export const MMMLU_SUBJECTS: readonly MmmluSubjectInfo[] = [
  {
    subject: "elementary_mathematics",
    label: "Matemática elementar (MMMLU)",
    catalogSubjectId: "matematica",
    difficulty: "easy",
    approx: 378,
  },
  {
    subject: "high_school_mathematics",
    label: "Matemática do ensino médio (MMMLU)",
    catalogSubjectId: "matematica",
    difficulty: "medium",
    approx: 270,
  },
  {
    subject: "high_school_statistics",
    label: "Estatística (MMMLU)",
    catalogSubjectId: "matematica",
    difficulty: "medium",
    approx: 216,
  },
  {
    subject: "college_mathematics",
    label: "Matemática superior (MMMLU)",
    catalogSubjectId: "matematica",
    difficulty: "hard",
    approx: 100,
  },
  {
    subject: "high_school_physics",
    label: "Física do ensino médio (MMMLU)",
    catalogSubjectId: "fisica",
    difficulty: "medium",
    approx: 151,
  },
  {
    subject: "conceptual_physics",
    label: "Física conceitual (MMMLU)",
    catalogSubjectId: "fisica",
    difficulty: "medium",
    approx: 235,
  },
  {
    subject: "astronomy",
    label: "Astronomia (MMMLU)",
    catalogSubjectId: "fisica",
    difficulty: "medium",
    approx: 152,
  },
  {
    subject: "college_physics",
    label: "Física superior (MMMLU)",
    catalogSubjectId: "fisica",
    difficulty: "hard",
    approx: 102,
  },
  {
    subject: "high_school_chemistry",
    label: "Química do ensino médio (MMMLU)",
    catalogSubjectId: "quimica",
    difficulty: "medium",
    approx: 203,
  },
  {
    subject: "college_chemistry",
    label: "Química superior (MMMLU)",
    catalogSubjectId: "quimica",
    difficulty: "hard",
    approx: 100,
  },
  {
    subject: "high_school_biology",
    label: "Biologia do ensino médio (MMMLU)",
    catalogSubjectId: "biologia",
    difficulty: "medium",
    approx: 310,
  },
  {
    subject: "college_biology",
    label: "Biologia superior (MMMLU)",
    catalogSubjectId: "biologia",
    difficulty: "hard",
    approx: 144,
  },
  {
    subject: "anatomy",
    label: "Anatomia (MMMLU)",
    catalogSubjectId: "biologia",
    difficulty: "hard",
    approx: 135,
  },
  {
    subject: "high_school_geography",
    label: "Geografia (MMMLU)",
    catalogSubjectId: "geografia",
    difficulty: "medium",
    approx: 198,
  },
  {
    subject: "high_school_world_history",
    label: "História mundial (MMMLU)",
    catalogSubjectId: "historia",
    difficulty: "medium",
    approx: 237,
  },
  {
    subject: "high_school_european_history",
    label: "História europeia (MMMLU)",
    catalogSubjectId: "historia",
    difficulty: "medium",
    approx: 165,
  },
  {
    subject: "prehistory",
    label: "Pré-história (MMMLU)",
    catalogSubjectId: "historia",
    difficulty: "medium",
    approx: 324,
  },
  {
    subject: "philosophy",
    label: "Filosofia (MMMLU)",
    catalogSubjectId: "filosofia",
    difficulty: "medium",
    approx: 311,
  },
  {
    subject: "sociology",
    label: "Sociologia (MMMLU)",
    catalogSubjectId: "sociologia",
    difficulty: "medium",
    approx: 201,
  },
  {
    subject: "high_school_computer_science",
    label: "Informática (MMMLU)",
    catalogSubjectId: "informatica",
    difficulty: "medium",
    approx: 100,
  },
  {
    subject: "college_computer_science",
    label: "Ciência da computação (MMMLU)",
    catalogSubjectId: "informatica",
    difficulty: "hard",
    approx: 100,
  },
  {
    subject: "computer_security",
    label: "Segurança da informação (MMMLU)",
    catalogSubjectId: "informatica",
    difficulty: "hard",
    approx: 100,
  },
  {
    subject: "machine_learning",
    label: "Aprendizado de máquina (MMMLU)",
    catalogSubjectId: "informatica",
    difficulty: "hard",
    approx: 112,
  },
  {
    subject: "management",
    label: "Administração (MMMLU)",
    catalogSubjectId: "administracao",
    difficulty: "medium",
    approx: 103,
  },
  {
    subject: "marketing",
    label: "Marketing (MMMLU)",
    catalogSubjectId: "administracao",
    difficulty: "medium",
    approx: 234,
  },
  {
    subject: "business_ethics",
    label: "Ética nos negócios (MMMLU)",
    catalogSubjectId: "administracao",
    difficulty: "medium",
    approx: 100,
  },
  {
    subject: "high_school_microeconomics",
    label: "Microeconomia (MMMLU)",
    // Economia is its own label: Administração's catalog modules
    // contain no economics (subject audit, Gabriel 2026-12-24).
    catalogSubjectId: "economia",
    difficulty: "medium",
    approx: 238,
  },
  {
    subject: "high_school_macroeconomics",
    label: "Macroeconomia (MMMLU)",
    catalogSubjectId: "economia",
    difficulty: "medium",
    approx: 390,
  },
  {
    subject: "professional_accounting",
    label: "Contabilidade (MMMLU)",
    catalogSubjectId: "contabilidade",
    difficulty: "hard",
    approx: 282,
  },
  {
    subject: "formal_logic",
    label: "Lógica formal (MMMLU)",
    catalogSubjectId: "raciocinio-logico",
    difficulty: "medium",
    approx: 126,
  },
  {
    subject: "logical_fallacies",
    label: "Falácias lógicas (MMMLU)",
    catalogSubjectId: "raciocinio-logico",
    difficulty: "medium",
    approx: 163,
  },
];

const MMMLU_BY_SUBJECT = new Map(MMMLU_SUBJECTS.map((info) => [info.subject, info]));

/** Allowlisted MMMLU subjects for a catalog subject (EF math reuses elementary). */
export function mmmluSubjectsForCatalog(
  catalogSubjectId: string | null | undefined,
): MmmluSubjectInfo[] {
  if (!catalogSubjectId) return [...MMMLU_SUBJECTS];
  if (catalogSubjectId === "matematica-ef") {
    return MMMLU_SUBJECTS.filter((info) => info.subject === "elementary_mathematics");
  }
  return MMMLU_SUBJECTS.filter((info) => info.catalogSubjectId === catalogSubjectId);
}

export function catalogForMmmluSubject(subject: string): string | null {
  return MMMLU_BY_SUBJECT.get(subject)?.catalogSubjectId ?? null;
}

/** Parse one MMMLU row; null when gated out or not allowlisted. */
export function evaluateMmmluRow(
  row: Record<string, unknown>,
  rowIdx: number | null,
): QuestionCandidate | null {
  const subject = asString(row.Subject);
  const info = subject ? MMMLU_BY_SUBJECT.get(subject) : undefined;
  if (!info) return null; // allowlist: US law/moral/US subjects never enter
  const prompt = cleanText(row.Question);
  const answer = asString(row.Answer)?.toUpperCase();
  if (!prompt || !answer || !"ABCD".includes(answer)) return null;
  const correctIndex = "ABCD".indexOf(answer);
  const options = validOptions(
    prompt,
    [cleanText(row.A), cleanText(row.B), cleanText(row.C), cleanText(row.D)],
    correctIndex,
  );
  if (!options) return null;
  return {
    providerId: MMMLU_PROVIDER_ID,
    externalId: `mmmlu:PT_BR:${info.subject}:${rowIdx ?? normalizeSearchText(prompt).slice(0, 60)}`,
    type: "multiple_choice",
    prompt: prompt.slice(0, 10_000),
    explanation:
      "Banco não oficial: questão do MMMLU PT_BR (OpenAI), tradução profissional do MMLU para português. " +
      "Licença MIT — © OpenAI; uso permitido com esta atribuição. Dificuldade estimada pelo nível do assunto.",
    difficulty: info.difficulty,
    payload: { options, correctIndex },
    category: info.label,
    attribution: MMMLU_ATTRIBUTION,
    license: MMMLU_LICENSE,
    sourceUrl: MMMLU_DATASET_URL,
    hasImages: false,
    subjects: [info.catalogSubjectId],
    catalogSubjectId: info.catalogSubjectId,
    provenanceTier: "unofficial",
    sourceName: "MMMLU",
  };
}

async function searchMmmlu(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const deadline = operationDeadline(options, UNOFFICIAL_TOTAL_TIMEOUT_MS);
  const random = options.random ?? Math.random;
  const pool = mmmluSubjectsForCatalog(request.catalogSubjectId);
  if (pool.length === 0) return { providerId: MMMLU_PROVIDER_ID, candidates: [] };
  const exact = request.difficulty
    ? pool.filter((info) => info.difficulty === request.difficulty)
    : pool;
  const subjects = exact.length > 0 ? exact : pool;
  const start = request.seed
    ? hashString(request.seed) % subjects.length
    : Math.floor(random() * subjects.length) % subjects.length;
  const candidates = await collectCandidates({
    request,
    options,
    deadline,
    fetchBatch: async (salt) => {
      const info = subjects[(start + salt) % subjects.length]!;
      const offset =
        request.offset != null && salt === 0
          ? Math.max(0, Math.trunc(request.offset))
          : sampleOffset(info.approx, request.seed, random, salt);
      return fetchDatasetBatch(
        {
          dataset: "openai/MMMLU",
          config: "PT_BR",
          split: "test",
          where: `"Subject"='${info.subject}'`,
          offset,
        },
        options,
        deadline,
      );
    },
    parse: (entry) => evaluateMmmluRow(entry.row, entry.rowIdx),
  });
  return { providerId: MMMLU_PROVIDER_ID, candidates };
}

export const mmmluProvider: QuestionDiscoveryProvider = {
  id: MMMLU_PROVIDER_ID,
  displayNameKey: "discovery.providerMmmlu",
  requiresApiKey: false,
  attribution: MMMLU_ATTRIBUTION,
  license: MMMLU_LICENSE,
  searchQuestions: searchMmmlu,
};

/* The Trivia API (CC BY-NC) ------------------------------------------- */

/**
 * Relevant categories only (live metadata 2026-12-23: 15,480
 * approved, 8,917 text_choice). English/atualidades supplement —
 * never vestibular/vestibulinho/concurso core.
 */
export const TRIVIA_CATEGORIES: readonly string[] = [
  "science",
  "geography",
  "history",
  "arts_and_literature",
  "general_knowledge",
  "society_and_culture",
];

const TRIVIA_BY_CATALOG: Record<string, readonly string[]> = {
  ingles: TRIVIA_CATEGORIES,
  "ingles-ef": ["general_knowledge", "geography", "science", "history"],
  atualidades: ["society_and_culture", "general_knowledge", "geography", "history", "science"],
};

export function triviaCategoriesForCatalog(
  catalogSubjectId: string | null | undefined,
): readonly string[] {
  if (!catalogSubjectId) return TRIVIA_CATEGORIES;
  return TRIVIA_BY_CATALOG[catalogSubjectId] ?? [];
}

/** Parse one Trivia API question; null when gated out. */
export function parseTriviaQuestion(
  raw: unknown,
  random: () => number,
  catalogSubjectId: string | null,
): QuestionCandidate | null {
  const item = asRecord(raw);
  if (!item) return null;
  if (item.type !== "text_choice") return null;
  if (item.isNiche === true) return null; // obscure trivia is not study material
  const category = asString(item.category);
  if (!category || !TRIVIA_CATEGORIES.includes(category)) return null;
  const id = asString(item.id);
  const prompt = cleanText(asRecord(item.question)?.text);
  const correct = cleanText(item.correctAnswer);
  const incorrect = asArray(item.incorrectAnswers)
    .map((entry) => cleanText(entry))
    .filter((entry): entry is string => entry !== null);
  if (!id || !prompt || !correct || incorrect.length < 3) return null;
  const difficultyRaw = asString(item.difficulty);
  const difficulty: Difficulty =
    difficultyRaw === "easy" || difficultyRaw === "hard" ? difficultyRaw : "medium";
  // Gate on the unshuffled set first (complete, distinct, context).
  if (!validOptions(prompt, [correct, ...incorrect.slice(0, 3)], 0)) return null;
  const shuffled = shuffleOptions([correct, ...incorrect.slice(0, 3)], 0, random);
  const explanation = cleanText(item.explanation);
  return {
    providerId: TRIVIA_API_PROVIDER_ID,
    externalId: `triviaapi:${id}`,
    type: "multiple_choice",
    prompt: prompt.slice(0, 10_000),
    explanation:
      `${explanation ? `${explanation}\n\n` : ""}` +
      "Banco não oficial: The Trivia API (the-trivia-api.com), licença CC BY-NC 4.0 — " +
      "atribuição obrigatória, uso não comercial.",
    difficulty,
    payload: { options: shuffled.options, correctIndex: shuffled.correctIndex },
    category,
    attribution: TRIVIA_API_ATTRIBUTION,
    license: TRIVIA_API_LICENSE,
    sourceUrl: "https://the-trivia-api.com",
    hasImages: false,
    subjects: catalogSubjectId ? [catalogSubjectId] : [],
    catalogSubjectId,
    provenanceTier: "unofficial",
    sourceName: "The Trivia API",
  };
}

async function searchTrivia(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const deadline = operationDeadline(options, UNOFFICIAL_TOTAL_TIMEOUT_MS);
  const categories = triviaCategoriesForCatalog(request.catalogSubjectId);
  if (categories.length === 0) return { providerId: TRIVIA_API_PROVIDER_ID, candidates: [] };
  const wanted = clampResultCount(request.count, UNOFFICIAL_MAX_RESULTS);
  const params = new URLSearchParams({
    limit: String(Math.min(50, Math.max(wanted * 2, 10))),
    categories: categories.join(","),
    types: "text_choice",
    contentFilter: "family",
  });
  if (request.difficulty) params.set("difficulties", request.difficulty);
  const body = await getJson(
    `https://the-trivia-api.com/v2/questions?${params}`,
    attemptOptions(options, deadline, UNOFFICIAL_TIMEOUT_MS),
  );
  if (!Array.isArray(body)) {
    throw new DiscoveryError("invalid_response", "Trivia API response was not a list.");
  }
  const random = options.random ?? Math.random;
  const exclude = new Set(request.excludeExternalIds ?? []);
  const seen = new Set<string>();
  const candidates: QuestionCandidate[] = [];
  for (const raw of body) {
    const candidate = parseTriviaQuestion(raw, random, request.catalogSubjectId ?? null);
    if (!candidate || exclude.has(candidate.externalId) || seen.has(candidate.externalId)) continue;
    const stemKey = normalizeSearchText(candidate.prompt);
    if (seen.has(stemKey)) continue;
    seen.add(candidate.externalId);
    seen.add(stemKey);
    candidates.push(candidate);
  }
  const keyword = request.keyword?.trim();
  let ranked = candidates;
  if (keyword) {
    const wantedText = normalizeSearchText(keyword);
    const matches = candidates.filter((candidate) =>
      normalizeSearchText(candidate.prompt).includes(wantedText),
    );
    ranked = request.keywordStrict
      ? matches
      : [...matches, ...candidates.filter((c) => !matches.includes(c))];
  }
  return { providerId: TRIVIA_API_PROVIDER_ID, candidates: ranked.slice(0, wanted) };
}

export const triviaApiProvider: QuestionDiscoveryProvider = {
  id: TRIVIA_API_PROVIDER_ID,
  displayNameKey: "discovery.providerTriviaApi",
  requiresApiKey: false,
  attribution: TRIVIA_API_ATTRIBUTION,
  license: TRIVIA_API_LICENSE,
  searchQuestions: searchTrivia,
};

/* OAB / FGV (Tier B) --------------------------------------------------- */

/**
 * Live schema 2026-12-23 (5,605 rows): id, question_number,
 * exam_id, exam_year (string), question_type (subject label —
 * English or pt-BR variants, or "nan" when unclassified),
 * nullified (bool), question, choices {label[], text[]},
 * answerKey (ClassLabel A-D, served as 0-3 index).
 * Catalog-typed rows live: constitucional 428, administrativo 296,
 * penal 348, civil 521. Other typed subjects (ética, trabalho,
 * tributário, processo...) have no catalog subject and are not
 * relabeled into one; unclassified ("nan") rows enter only via
 * clear-margin keyword classification below.
 */
export const OAB_TYPES_BY_CATALOG: Record<string, readonly string[]> = {
  "direito-constitucional": ["CONSTITUTIONAL", "DIREITO CONSTITUCIONAL"],
  "direito-administrativo": ["ADMINISTRATIVE", "DIREITO ADMINISTRATIVO"],
  "direito-penal": ["CRIMINAL", "DIREITO PENAL"],
  "direito-civil": ["CIVIL", "DIREITO CIVIL"],
};

const OAB_CATALOG_BY_TYPE = new Map<string, string>(
  Object.entries(OAB_TYPES_BY_CATALOG).flatMap(([catalog, types]) =>
    types.map((type) => [type, catalog] as const),
  ),
);

export const OAB_APPROX_BY_CATALOG: Record<string, number> = {
  "direito-constitucional": 428,
  "direito-administrativo": 296,
  "direito-penal": 348,
  "direito-civil": 521,
};

/** Keyword sets for unclassified rows; normalized matching. */
export const OAB_KEYWORDS: Record<string, readonly string[]> = {
  "direito-constitucional": [
    "constituicao federal",
    "direitos fundamentais",
    "controle de constitucionalidade",
    "acao direta de inconstitucionalidade",
    "habeas corpus",
    "mandado de seguranca",
    "separacao dos poderes",
    "poder constituinte",
    "emenda constitucional",
    "direitos e garantias",
    "supremo tribunal federal",
    "competencia legislativa",
  ],
  "direito-administrativo": [
    "ato administrativo",
    "licitacao",
    "administracao publica",
    "servidor publico",
    "improbidade administrativa",
    "poder de policia",
    "concessao de servico publico",
    "responsabilidade civil do estado",
    "principio da legalidade administrativa",
    "autarquia",
    "desapropriacao",
    "contrato administrativo",
  ],
  "direito-penal": [
    "codigo penal",
    "crime de",
    "pena de reclusao",
    "pena de detencao",
    "tipicidade",
    "ilicitude",
    "culpabilidade",
    "legitima defesa",
    "extincao da punibilidade",
    "prescricao penal",
    "furto",
    "homicidio",
    "estelionato",
  ],
  "direito-civil": [
    "codigo civil",
    "responsabilidade civil",
    "contrato de compra e venda",
    "obrigacao de dar",
    "capacidade civil",
    "prescricao civil",
    "usucapiao",
    "direito de familia",
    "sucessao",
    "heranca",
    "dano moral",
    "personalidade juridica",
  ],
};

/**
 * Classify an unclassified OAB stem into a catalog direito subject.
 * Clear-margin rule (same posture as guessMateria): best score at
 * least 2 and strictly above the runner-up, else null — a
 * wrong-subject question is worse than a dropped one.
 */
export function classifyOabSubject(text: string): string | null {
  const normalized = ` ${normalizeSearchText(text)} `;
  let best: string | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const [catalog, keywords] of Object.entries(OAB_KEYWORDS)) {
    let score = 0;
    for (const keyword of keywords) {
      if (normalized.includes(keyword)) score += 1;
    }
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = catalog;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  return bestScore >= 2 && bestScore > secondScore ? best : null;
}

/** Catalog direito subject for an OAB row, or null (not covered). */
export function oabCatalogSubject(row: Record<string, unknown>): string | null {
  const type = asString(row.question_type)?.toUpperCase();
  if (!type) return null;
  const typed = OAB_CATALOG_BY_TYPE.get(type);
  if (typed) return typed;
  if (type === "NAN") {
    const prompt = asString(row.question);
    return prompt ? classifyOabSubject(prompt) : null;
  }
  return null; // typed non-catalog subject: never relabeled
}

/** Parse one OAB row; null when gated out / nullified / uncovered. */
export function evaluateOabRow(
  row: Record<string, unknown>,
  wantedCatalog: string | null,
): QuestionCandidate | null {
  // Annulled in any truthy shape (bool/string/number drift).
  if (row.nullified === true || row.nullified === 1 || row.nullified === "true") return null;
  const catalogSubjectId = oabCatalogSubject(row);
  if (!catalogSubjectId) return null;
  if (wantedCatalog && catalogSubjectId !== wantedCatalog) return null;
  const prompt = cleanText(row.question);
  const choices = asRecord(row.choices);
  const labels = asArray(choices?.label).map((entry) => asString(entry)?.toUpperCase() ?? "");
  const texts = asArray(choices?.text).map((entry) => cleanText(entry));
  if (!prompt || labels.length !== texts.length || labels.length < 4) return null;
  // Numeric answerKey is only meaningful when labels are the
  // exact A.. sequence (live-verified A-D); shuffled/mislabeled
  // choices would silently point the gabarito at the wrong text.
  if (labels.some((label, index) => label !== String.fromCharCode(65 + index))) return null;
  const answerRaw = row.answerKey;
  let correctIndex = -1;
  if (typeof answerRaw === "number" && Number.isInteger(answerRaw)) correctIndex = answerRaw;
  else if (typeof answerRaw === "string" && /^[A-D]$/i.test(answerRaw.trim())) {
    correctIndex = labels.indexOf(answerRaw.trim().toUpperCase());
  }
  if (correctIndex < 0 || correctIndex >= texts.length) return null;
  const options = validOptions(prompt, texts, correctIndex);
  if (!options) return null;
  const yearRaw =
    asString(row.exam_year) ?? (asNumber(row.exam_year) ? String(row.exam_year) : null);
  const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;
  const examId = asString(row.exam_id) ?? (year ? String(year) : "oab");
  const number = asNumber(row.question_number);
  const rowId = asString(row.id);
  return {
    providerId: OAB_PROVIDER_ID,
    externalId: `oab:${rowId ?? `${examId}:${number ?? normalizeSearchText(prompt).slice(0, 40)}`}`,
    type: "multiple_choice",
    prompt: prompt.slice(0, 10_000),
    explanation:
      `Banco não oficial: questão do Exame de Ordem (OAB/FGV)${year ? ` de ${year}` : ""}, ` +
      "via conjunto público russ7/oab_exams_2011_2025_combined, buscada em tempo real. " +
      "Os direitos são da banca (OAB/FGV); uso não comercial para estudo, com remoção mediante " +
      "solicitação do titular. Não é questão de concurso civil.",
    // Exame de Ordem is a professional licensing exam: hard tier.
    difficulty: "hard",
    payload: { options, correctIndex },
    category: catalogSubjectId,
    attribution: `${OAB_ATTRIBUTION}${year ? ` — OAB/FGV ${year}` : ""}`,
    license: OAB_LICENSE,
    sourceUrl: OAB_DATASET_URL,
    hasImages: false,
    banca: "oab",
    bancaNome: "OAB/FGV",
    year: year && year >= 2000 && year <= 2100 ? year : null,
    subjects: [catalogSubjectId],
    catalogSubjectId,
    provenanceTier: "unofficial",
    sourceName: "OAB/FGV",
  };
}

async function searchOab(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const deadline = operationDeadline(options, UNOFFICIAL_TOTAL_TIMEOUT_MS);
  const random = options.random ?? Math.random;
  const wantedCatalog =
    request.catalogSubjectId && OAB_TYPES_BY_CATALOG[request.catalogSubjectId]
      ? request.catalogSubjectId
      : null;
  if (request.catalogSubjectId && !wantedCatalog) {
    return { providerId: OAB_PROVIDER_ID, candidates: [] };
  }
  const catalogs = wantedCatalog ? [wantedCatalog] : Object.keys(OAB_TYPES_BY_CATALOG);
  const candidates = await collectCandidates({
    request,
    options,
    deadline,
    fetchBatch: async (salt) => {
      // Batch 0: subject-typed rows for the wanted catalog subject
      // (OR of the English/pt-BR label variants). Batch 1 (only if
      // still short): unclassified rows, keyword-classified with a
      // clear margin inside evaluateOabRow.
      if (salt === 0) {
        const catalog =
          catalogs[
            request.seed
              ? hashString(request.seed) % catalogs.length
              : Math.floor(random() * catalogs.length) % catalogs.length
          ]!;
        const types = OAB_TYPES_BY_CATALOG[catalog]!;
        const where = types.map((type) => `"question_type"='${type}'`).join(" OR ");
        return fetchDatasetBatch(
          {
            dataset: "russ7/oab_exams_2011_2025_combined",
            config: "default",
            split: "train",
            where,
            offset: sampleOffset(OAB_APPROX_BY_CATALOG[catalog] ?? 400, request.seed, random, salt),
          },
          options,
          deadline,
        );
      }
      return fetchDatasetBatch(
        {
          dataset: "russ7/oab_exams_2011_2025_combined",
          config: "default",
          split: "train",
          where: `"question_type"='nan'`,
          offset: sampleOffset(1_700, request.seed, random, salt),
        },
        options,
        deadline,
      );
    },
    parse: (entry) => evaluateOabRow(entry.row, wantedCatalog),
  });
  return { providerId: OAB_PROVIDER_ID, candidates };
}

export const oabProvider: QuestionDiscoveryProvider = {
  id: OAB_PROVIDER_ID,
  displayNameKey: "discovery.providerOab",
  requiresApiKey: false,
  attribution: OAB_ATTRIBUTION,
  license: OAB_LICENSE,
  searchQuestions: searchOab,
};

/* POSCOMP (Tier B) ----------------------------------------------------- */

/**
 * Live schema 2026-12-23 (140 rows, 2022-2023): question, number,
 * id (POSCOMP_2023_56), alternatives[] ("A) ..." prefixed),
 * associated_images, answer (letter, null on 2 rows),
 * has_associated_images (130 false), alternatives_type, subject[].
 * Informática top-up only.
 */
export function evaluatePoscompRow(row: Record<string, unknown>): QuestionCandidate | null {
  if (
    row.has_associated_images === true ||
    row.has_associated_images === 1 ||
    row.has_associated_images === "true"
  ) {
    return null;
  }
  if (asArray(row.associated_images).length > 0) return null;
  const prompt = cleanText(row.question);
  const answer = asString(row.answer)?.toUpperCase();
  const rawAlternatives = asArray(row.alternatives);
  if (!prompt || !answer || !/^[A-E]$/.test(answer) || rawAlternatives.length < 4) return null;
  // Each alternative's declared prefix must match its position;
  // a shuffled/mislabeled list would point the answer letter at
  // the wrong text (audit 2026-12-24).
  const texts = rawAlternatives.map((entry, index) => {
    const text = cleanText(entry);
    if (!text) return null;
    const prefix = text.match(/^([A-E])\)\s*/);
    if (prefix && prefix[1] !== String.fromCharCode(65 + index)) return null;
    return text.replace(/^[A-E]\)\s*/, "").trim() || null;
  });
  if (texts.some((text) => text === null)) return null;
  const correctIndex = "ABCDE".indexOf(answer);
  const options = validOptions(prompt, texts, correctIndex);
  if (!options) return null;
  const id =
    asString(row.id) ??
    `poscomp-${asNumber(row.number) ?? normalizeSearchText(prompt).slice(0, 40)}`;
  const yearMatch = id.match(/(20\d{2})/);
  const year = yearMatch ? Number.parseInt(yearMatch[1]!, 10) : null;
  const subjects = asArray(row.subject)
    .map((entry) => asString(entry))
    .filter((entry): entry is string => entry !== null);
  return {
    providerId: POSCOMP_PROVIDER_ID,
    externalId: `poscomp:${id}`,
    type: "multiple_choice",
    prompt: prompt.slice(0, 10_000),
    explanation:
      `Banco não oficial: questão do POSCOMP${year ? ` de ${year}` : ""} via conjunto público ` +
      "maritaca-ai/poscomp, buscada em tempo real. Os direitos são dos organizadores do exame; " +
      "uso não comercial para estudo, com remoção mediante solicitação do titular.",
    // Graduate-admission computing exam: hard tier.
    difficulty: "hard",
    payload: { options, correctIndex },
    category: subjects.join(", ") || "POSCOMP",
    attribution: `${POSCOMP_ATTRIBUTION}${year ? ` — POSCOMP ${year}` : ""}`,
    license: POSCOMP_LICENSE,
    sourceUrl: POSCOMP_DATASET_URL,
    hasImages: false,
    banca: "poscomp",
    bancaNome: "POSCOMP",
    year,
    subjects: ["informatica"],
    catalogSubjectId: "informatica",
    provenanceTier: "unofficial",
    sourceName: "POSCOMP",
  };
}

async function searchPoscomp(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const deadline = operationDeadline(options, UNOFFICIAL_TOTAL_TIMEOUT_MS);
  const random = options.random ?? Math.random;
  if (request.catalogSubjectId && request.catalogSubjectId !== "informatica") {
    return { providerId: POSCOMP_PROVIDER_ID, candidates: [] };
  }
  const candidates = await collectCandidates({
    request,
    options,
    deadline,
    fetchBatch: async (salt) =>
      fetchDatasetBatch(
        {
          dataset: "maritaca-ai/poscomp",
          config: "default",
          split: "train",
          // No where-clause: the bool filter answers 503 live
          // (verified 2026-12-23); image rows are gated client-side.
          // 140 rows total, 130 without images; batch covers most.
          offset: sampleOffset(140, request.seed, random, salt),
        },
        options,
        deadline,
      ),
    parse: (entry) => evaluatePoscompRow(entry.row),
  });
  return { providerId: POSCOMP_PROVIDER_ID, candidates };
}

export const poscompProvider: QuestionDiscoveryProvider = {
  id: POSCOMP_PROVIDER_ID,
  displayNameKey: "discovery.providerPoscomp",
  requiresApiKey: false,
  attribution: POSCOMP_ATTRIBUTION,
  license: POSCOMP_LICENSE,
  searchQuestions: searchPoscomp,
};

/** Unofficial providers in fill order (pt-BR first, English last). */
export const UNOFFICIAL_PROVIDERS: readonly QuestionDiscoveryProvider[] = [
  mmmluProvider,
  oabProvider,
  poscompProvider,
  triviaApiProvider,
];
