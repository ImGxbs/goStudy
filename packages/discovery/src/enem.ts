/**
 * ENEM question discovery via the community ENEM API
 * (api.enem.dev/v1, open source, no key). Data: official ENEM exam
 * questions (INEP, public data). The API project is GPL-2.0; its
 * documentation states the data is public and usable without credit
 * attribution, respecting the GPL-2.0 license. We still preserve
 * attribution on every saved question.
 *
 * Shape (verified Dec 2026): GET /v1/exams/{year}/questions?limit&offset
 * returns { metadata: { limit, offset, total, hasMore }, questions: [...] }
 * with title/index/discipline/language/year/context/files/
 * correctAlternative/alternativesIntroduction/alternatives[]
 * ({ letter, text, file, isCorrect }). Parsing is tolerant of minor
 * shape drift; anything unusable is skipped, never guessed.
 *
 * ENEM exams are ordered by knowledge area (45 questions each):
 * linguagens 1-45, ciencias-humanas 46-90, ciencias-natureza
 * 91-135, matematica 136-180. One page fetch per search targets the
 * discipline block directly — no paging storm against a free
 * community API (rate limit ~1 request/second).
 */
import { normalizeSearchText } from "@study-platform/core";

import { DiscoveryError } from "./errors";
import { missingContextReason } from "./expanded-bank";
import { asArray, asNumber, asRecord, asString, getJson } from "./http";
import {
  clampResultCount,
  MAX_QUESTION_RESULTS,
  type DiscoveryCallOptions,
  type EnemDiscipline,
  type QuestionCandidate,
  type QuestionDiscoveryProvider,
  type QuestionSearchRequest,
  type QuestionSearchResult,
} from "./port";

export const ENEM_PROVIDER_ID = "enem";
export const ENEM_ATTRIBUTION = "ENEM (INEP) via ENEM API (api.enem.dev)";
export const ENEM_LICENSE = "GPL-2.0 (API) / public exam data (INEP)";
export const ENEM_YEARS: readonly number[] = [
  2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014, 2013, 2012, 2011, 2010, 2009,
];

const API_BASE = "https://api.enem.dev/v1";
const BLOCK_SIZE = 45;
// Live-verified 2026-12-24: the API offset is the 1-based first
// question index, so 45/90/135 each spill the previous
// discipline's last question into the block. Discipline blocks
// are Q1-45 / 46-90 / 91-135 / 136-180.
const DISCIPLINE_OFFSET: Record<EnemDiscipline, number> = {
  linguagens: 1,
  "ciencias-humanas": 46,
  "ciencias-natureza": 91,
  matematica: 136,
};

/* ------------------------------------------------------------------ */
/* Figure gate (2026-12-24): figures are hosted externally and load   */
/* on demand in the app, so only figures RN can actually render may  */
/* enter a candidate. Cleartext http:// (blocked on device), .svg    */
/* (no RN-core decoder) and the upstream broken-image placeholder    */
/* are stripped from context/files/alternatives; a question whose    */
/* text references the stripped figure is dropped entirely instead   */
/* of shipping unanswerable.                                         */
/* ------------------------------------------------------------------ */

const ENEM_IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|bmp)(?:[?#].*)?$/i;

/** True when an ENEM figure URL is renderable on device. */
export function isUsableEnemImageUrl(raw: string): boolean {
  const url = raw.trim();
  if (!/^https:\/\//i.test(url)) return false;
  if (/broken-image/i.test(url)) return false;
  if (/\.svg(?:[?#].*)?$/i.test(url)) return false;
  return ENEM_IMAGE_EXTENSION.test(url);
}

const ENEM_MARKDOWN_IMAGE = /!\[[^\]]*\]\(\s*<?(https?:\/\/[^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const ENEM_BARE_IMAGE_URL = /https?:\/\/[^\s<>"')\]]+/g;

export interface StrippedEnemImages {
  text: string;
  /** How many unusable figure references were removed. */
  stripped: number;
}

/**
 * Remove unusable figure references (markdown or bare URL) from a
 * text, keeping usable figures and non-image links untouched.
 */
export function stripUnusableEnemImages(input: string): StrippedEnemImages {
  let stripped = 0;
  let text = input.replace(ENEM_MARKDOWN_IMAGE, (whole, url: string) => {
    if (isUsableEnemImageUrl(url)) return whole;
    stripped += 1;
    return "";
  });
  text = text.replace(ENEM_BARE_IMAGE_URL, (raw) => {
    const url = raw.replace(/[.,;:!?]+$/, "");
    const looksLikeImage =
      /\.(?:png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i.test(url) || /broken-image/i.test(url);
    if (!looksLikeImage || isUsableEnemImageUrl(url)) return raw;
    stripped += 1;
    return raw.slice(url.length);
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), stripped };
}

/** Text that points at a figure the student must see to answer.
 * Plurals and comics included ("observe os gráficos", "a tirinha"):
 * a singular-only detector shipped those unanswerable. */
const FIGURE_REFERENCE =
  /\b(figuras?|gr[aá]ficos?|imagens|imagem|ilustra[cç][oõ]es|ilustra[cç][aã]o|charges?|tirinhas?|cartuns?|mapas?|fotos?(?:grafias?)?|fotografias?|diagramas?|esquemas?|quadros?|tabelas?|infogr[aá]ficos?|cartogramas?)\b/i;

export function referencesFigure(text: string | null | undefined): boolean {
  return Boolean(text && FIGURE_REFERENCE.test(text));
}

/** Accurate hasImages: a usable figure survives in the final texts. */
function hasUsableEnemImage(texts: readonly string[]): boolean {
  return texts.some((text) => {
    for (const match of text.matchAll(ENEM_MARKDOWN_IMAGE)) {
      if (match[1] && isUsableEnemImageUrl(match[1])) return true;
    }
    for (const match of text.matchAll(ENEM_BARE_IMAGE_URL)) {
      const url = match[0].replace(/[.,;:!?]+$/, "");
      if (isUsableEnemImageUrl(url)) return true;
    }
    return false;
  });
}

/**
 * Keep markdown image syntax intact: the app renders embedded images
 * inline (and still understands bare URLs from older imports).
 */
function cleanContext(raw: string): string {
  return raw.replace(/\n{3,}/g, "\n\n").trim();
}

function parseQuestion(
  raw: unknown,
  year: number,
  discipline: EnemDiscipline,
): QuestionCandidate | null {
  const item = asRecord(raw);
  if (!item) return null;
  const index = asNumber(item.index);
  const correctAlternative = asString(item.correctAlternative)?.toUpperCase();
  // Figure gate: strip unusable figures anywhere in the question;
  // an alternative that was only a stripped figure makes the whole
  // candidate unanswerable.
  let alternativeFigureLost = false;
  const alternatives = asArray(item.alternatives)
    .map((entry) => {
      const alt = asRecord(entry);
      if (!alt) return null;
      const letter = asString(alt.letter)?.toUpperCase();
      if (!letter) return null;
      const rawText = asString(alt.text);
      const cleanedText = rawText ? stripUnusableEnemImages(rawText) : null;
      const text = cleanedText && cleanedText.text.length > 0 ? cleanedText.text : null;
      const rawFile = asString(alt.file);
      let file: string | null = null;
      if (rawFile && rawFile.trim().length > 0) {
        if (isUsableEnemImageUrl(rawFile)) {
          file = rawFile.trim();
        }
      }
      const optionText =
        text && file
          ? `${text}\n![${letter}](${file})`
          : (text ?? (file ? `![${letter}](${file})` : null));
      if (optionText === null && (cleanedText?.stripped ?? 0) + (rawFile && !file ? 1 : 0) > 0) {
        alternativeFigureLost = true;
      }
      return { letter, text: optionText, isCorrect: alt.isCorrect === true };
    })
    .filter(
      (alt): alt is { letter: string; text: string; isCorrect: boolean } =>
        alt !== null && alt.text !== null,
    )
    .sort((a, b) => a.letter.localeCompare(b.letter));
  // Answer-correctness integrity (audit 2026-12-24): every raw
  // alternative must survive with text/figure, letters must be
  // the contiguous A.. sequence (no duplicates/gaps), and the
  // gabarito letter and isCorrect flags must agree exactly — a
  // conflict or a dropped alternative means the graded answer
  // could silently shift, so the candidate is rejected whole.
  const rawAlternatives = asArray(item.alternatives);
  if (
    alternativeFigureLost ||
    alternatives.length < 2 ||
    alternatives.length !== rawAlternatives.length ||
    alternatives.some((alt, i) => alt.letter !== String.fromCharCode(65 + i))
  ) {
    return null;
  }
  const flaggedCorrect = alternatives.filter((alt) => alt.isCorrect);
  let correctIndex: number;
  if (correctAlternative) {
    correctIndex = alternatives.findIndex((alt) => alt.letter === correctAlternative);
    if (correctIndex < 0) return null;
    if (
      flaggedCorrect.length > 0 &&
      (flaggedCorrect.length !== 1 || !alternatives[correctIndex]?.isCorrect)
    ) {
      return null;
    }
  } else {
    if (flaggedCorrect.length !== 1) return null;
    correctIndex = alternatives.findIndex((alt) => alt.isCorrect);
  }
  // Duplicate option texts (figure-only options carry distinct
  // image markdown) make grading arbitrary: reject.
  const optionKeys = alternatives.map((alt) =>
    alt.text
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""),
  );
  if (new Set(optionKeys).size !== optionKeys.length) return null;

  const rawFiles = asArray(item.files).filter(
    (file): file is string => typeof file === "string" && file.trim().length > 0,
  );
  const files = rawFiles.filter((file) => isUsableEnemImageUrl(file));

  const rawContext = asString(item.context);
  const cleanedContext = rawContext ? stripUnusableEnemImages(cleanContext(rawContext)) : null;
  const context = cleanedContext && cleanedContext.text.length > 0 ? cleanedContext.text : null;
  const rawIntroduction = asString(item.alternativesIntroduction);
  const cleanedIntroduction = rawIntroduction ? stripUnusableEnemImages(rawIntroduction) : null;
  const introduction =
    cleanedIntroduction && cleanedIntroduction.text.length > 0 ? cleanedIntroduction.text : null;
  const title = asString(item.title) ?? `ENEM ${year}`;
  // Append exam files not already embedded in the context so no
  // image is lost; markdown keeps them renderable and export-safe.
  const missingFiles = files.filter((file) => !(context ?? "").includes(file.trim()));
  const filesMarkdown = missingFiles.map((file) => `![](${file.trim()})`).join("\n\n");
  const promptParts = [context, filesMarkdown || null, introduction].filter(
    (part): part is string => part !== null && part.length > 0,
  );
  const prompt = promptParts.length > 0 ? promptParts.join("\n\n") : title;
  // Never slice a stem/option into a different question: over
  // the core limits the candidate is rejected, not truncated.
  if (!prompt.trim() || prompt.length > 10_000) return null;
  if (alternatives.some((alt) => alt.text.length > 2000)) return null;

  const options = alternatives.map((alt) => alt.text);
  const hasImages = hasUsableEnemImage([prompt, ...options]);
  // A figure reference with NO usable figure is unanswerable whether
  // the figure was stripped as unusable or never arrived upstream
  // (files/context empty). A redundant broken placeholder beside a
  // surviving usable figure does not sink the question, and
  // transcribed ledor descriptions stay: the text carries the data.
  const figureText = [rawContext, rawIntroduction, ...alternatives.map((alt) => alt.text)]
    .filter(Boolean)
    .join("\n");
  const transcribed =
    /descri[cç][aã]o d[ao]s?\s+(figura|gr[aá]fico|infogr[aá]fico|fotografias?|quadro|imagem|mapa)/i.test(
      figureText,
    ) ||
    // Data table transcribed into the context (values present), and
    // "figura de linguagem" is a concept, not a missing image.
    (/\b(tabelas?|quadros?)\b/i.test(figureText) &&
      (figureText.match(/\d+(?:[.,]\d+)?/g) ?? []).length >= 4) ||
    /^[^.]*\bfiguras? de linguagem\b[^.]*$/i.test(figureText.trim());
  if (!hasImages && !transcribed && referencesFigure(figureText)) {
    return null;
  }
  // Support text gate (Gabriel 2026-12-24): context is the texto-base;
  // when upstream drops it, the introduction alone ("De acordo com o
  // texto…") is unanswerable and must not enter the bank.
  if (missingContextReason(prompt) === "base_text_missing") {
    return null;
  }

  return {
    providerId: ENEM_PROVIDER_ID,
    externalId: `enem-${year}-${index ?? title}`,
    type: "multiple_choice",
    prompt,
    explanation: null,
    // ENEM carries no per-question difficulty upstream; medium is the
    // neutral default and the preview lets the user keep or drop it.
    difficulty: "medium",
    payload: {
      options,
      correctIndex,
    },
    // Block position is the discipline truth: upstream labels
    // misclassify live questions (2023 math Q148/149/153/154
    // arrive as ciencias-humanas).
    category: discipline,
    // R2.14 structured metadata the source actually declares.
    banca: "ENEM",
    bancaNome: "ENEM",
    year,
    area: discipline,
    provenanceTier: "official",
    sourceName: "ENEM (INEP)",
    attribution: `${ENEM_ATTRIBUTION} — ${title}`,
    license: ENEM_LICENSE,
    sourceUrl: "https://enem.dev",
    hasImages,
  };
}

async function searchQuestions(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const year = request.year ?? ENEM_YEARS[0] ?? 2023;
  if (!Number.isInteger(year) || year < 2009 || year > 2100) {
    throw new DiscoveryError("invalid_request", "Invalid ENEM exam year.");
  }
  const discipline = request.discipline ?? "linguagens";
  const blockOffset = DISCIPLINE_OFFSET[discipline];
  const withinBlock = Math.min(BLOCK_SIZE - 1, Math.max(0, Math.trunc(request.offset ?? 0) || 0));
  const params = new URLSearchParams({
    limit: String(BLOCK_SIZE),
    offset: String(blockOffset + withinBlock),
  });
  const body = asRecord(await getJson(`${API_BASE}/exams/${year}/questions?${params}`, options));
  const rawQuestions = Array.isArray(body?.questions)
    ? body.questions
    : Array.isArray(body)
      ? body
      : null;
  if (!rawQuestions) {
    throw new DiscoveryError("invalid_response", "ENEM API response had no questions list.");
  }
  let candidates = rawQuestions
    .map((raw) => parseQuestion(raw, year, discipline))
    .filter((candidate): candidate is QuestionCandidate => candidate !== null);
  const keyword = request.keyword?.trim();
  if (keyword) {
    const wanted = normalizeSearchText(keyword);
    candidates = candidates.filter((candidate) =>
      normalizeSearchText(candidate.prompt).includes(wanted),
    );
  }
  return {
    providerId: ENEM_PROVIDER_ID,
    candidates: candidates.slice(0, clampResultCount(request.count, MAX_QUESTION_RESULTS)),
  };
}

export const enemProvider: QuestionDiscoveryProvider = {
  id: ENEM_PROVIDER_ID,
  displayNameKey: "discovery.providerEnem",
  requiresApiKey: false,
  attribution: ENEM_ATTRIBUTION,
  license: ENEM_LICENSE,
  searchQuestions,
};
