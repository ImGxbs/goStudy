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
const DISCIPLINE_OFFSET: Record<EnemDiscipline, number> = {
  linguagens: 0,
  "ciencias-humanas": 45,
  "ciencias-natureza": 90,
  matematica: 135,
};

/**
 * Keep markdown image syntax intact: the app renders embedded images
 * inline (and still understands bare URLs from older imports).
 */
function cleanContext(raw: string): string {
  return raw.replace(/\n{3,}/g, "\n\n").trim();
}

function parseQuestion(raw: unknown, year: number): QuestionCandidate | null {
  const item = asRecord(raw);
  if (!item) return null;
  const index = asNumber(item.index);
  const correctAlternative = asString(item.correctAlternative)?.toUpperCase();
  const alternatives = asArray(item.alternatives)
    .map((entry) => {
      const alt = asRecord(entry);
      if (!alt) return null;
      const letter = asString(alt.letter)?.toUpperCase();
      const text = asString(alt.text);
      const file = asString(alt.file);
      if (!letter) return null;
      const optionText =
        text && file
          ? `${text}\n![${letter}](${file})`
          : (text ?? (file ? `![${letter}](${file})` : null));
      return { letter, text: optionText, isCorrect: alt.isCorrect === true };
    })
    .filter(
      (alt): alt is { letter: string; text: string; isCorrect: boolean } =>
        alt !== null && alt.text !== null,
    )
    .sort((a, b) => a.letter.localeCompare(b.letter));
  if (alternatives.length < 2) return null;
  let correctIndex = alternatives.findIndex((alt) => alt.letter === correctAlternative);
  if (correctIndex < 0) correctIndex = alternatives.findIndex((alt) => alt.isCorrect);
  if (correctIndex < 0) return null;

  const files = asArray(item.files).filter(
    (file): file is string => typeof file === "string" && file.trim().length > 0,
  );
  const context = asString(item.context) ? cleanContext(String(item.context)) : null;
  const introduction = asString(item.alternativesIntroduction);
  const title = asString(item.title) ?? `ENEM ${year}`;
  // Append exam files not already embedded in the context so no
  // image is lost; markdown keeps them renderable and export-safe.
  const missingFiles = files.filter((file) => !(context ?? "").includes(file));
  const filesMarkdown = missingFiles.map((file) => `![](${file})`).join("\n\n");
  const promptParts = [context, filesMarkdown || null, introduction].filter(
    (part): part is string => part !== null && part.length > 0,
  );
  const prompt = (promptParts.length > 0 ? promptParts.join("\n\n") : title).slice(0, 10_000);
  if (!prompt.trim()) return null;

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
      options: alternatives.map((alt) => alt.text.slice(0, 2000)),
      correctIndex,
    },
    category: asString(item.discipline),
    // R2.14 structured metadata the source actually declares.
    banca: "ENEM",
    bancaNome: "ENEM",
    year,
    area: asString(item.discipline),
    provenanceTier: "official",
    sourceName: "ENEM (INEP)",
    attribution: `${ENEM_ATTRIBUTION} — ${title}`,
    license: ENEM_LICENSE,
    sourceUrl: "https://enem.dev",
    hasImages: files.length > 0 || /!\[/.test(String(item.context ?? "")),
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
    .map((raw) => parseQuestion(raw, year))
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
