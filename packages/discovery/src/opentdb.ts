/**
 * Open Trivia Database question discovery (opentdb.com): free JSON
 * API, no key, data under Creative Commons Attribution-ShareAlike
 * 4.0 International (attribution + share-alike preserved on save and
 * shown in preview). Questions are in English — documented honestly
 * in the UI; pt-BR coverage comes from ENEM + AI generation.
 *
 * Limits (official API page): one request per IP every 5 seconds
 * (HTTP 429 / response_code 5 beyond that), max 50 questions per
 * call, one category per call. We request encode=url3986 and decode,
 * so HTML entities never reach the UI.
 */
import { DiscoveryError } from "./errors";
import { missingContextReason } from "./expanded-bank";
import { asArray, asNumber, asRecord, asString, getJson } from "./http";
import {
  clampResultCount,
  MAX_QUESTION_RESULTS,
  type DiscoveryCallOptions,
  type QuestionCandidate,
  type QuestionDiscoveryProvider,
  type QuestionSearchRequest,
  type QuestionSearchResult,
} from "./port";

export const OPENTDB_PROVIDER_ID = "opentdb";
export const OPENTDB_ATTRIBUTION = "Open Trivia DB (opentdb.com)";
export const OPENTDB_LICENSE = "CC BY-SA 4.0";

/** Study-relevant subset of OpenTDB categories (ids are upstream). */
export const OPENTDB_CATEGORIES: readonly { id: number; nameKey: string }[] = [
  { id: 9, nameKey: "discovery.categoryGeneral" },
  { id: 10, nameKey: "discovery.categoryBooks" },
  { id: 11, nameKey: "discovery.categoryFilm" },
  { id: 12, nameKey: "discovery.categoryMusic" },
  { id: 17, nameKey: "discovery.categoryScience" },
  { id: 18, nameKey: "discovery.categoryComputers" },
  { id: 19, nameKey: "discovery.categoryMath" },
  { id: 20, nameKey: "discovery.categoryMythology" },
  { id: 21, nameKey: "discovery.categorySports" },
  { id: 22, nameKey: "discovery.categoryGeography" },
  { id: 23, nameKey: "discovery.categoryHistory" },
  { id: 24, nameKey: "discovery.categoryPolitics" },
  { id: 25, nameKey: "discovery.categoryArt" },
  { id: 27, nameKey: "discovery.categoryAnimals" },
];

const API_BASE = "https://opentdb.com/api.php";

function decode(value: unknown): string | null {
  const raw = asString(value);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).trim() || null;
  } catch {
    return raw;
  }
}

/** Fisher-Yates with injected randomness; returns shuffled copy + index map. */
export function shuffleOptions(
  options: readonly string[],
  correctIndex: number,
  random: () => number,
): { options: string[]; correctIndex: number } {
  const order = options.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    const tmp = order[i] as number;
    order[i] = order[j] as number;
    order[j] = tmp;
  }
  return {
    options: order.map((index) => options[index] as string),
    correctIndex: order.indexOf(correctIndex),
  };
}

function parseQuestion(raw: unknown, random: () => number): QuestionCandidate | null {
  const item = asRecord(raw);
  if (!item) return null;
  const prompt = decode(item.question);
  const correct = decode(item.correct_answer);
  const category = decode(item.category);
  const difficultyRaw = asString(item.difficulty);
  const difficulty =
    difficultyRaw === "easy" || difficultyRaw === "hard" ? difficultyRaw : "medium";
  if (!prompt || !correct) return null;
  // No passage/figure ever ships with an OpenTDB row: a stem pointing
  // at one ("According to the passage…", "De acordo com a fábula…")
  // is unanswerable standalone (Gabriel 2026-12-24).
  if (
    missingContextReason(prompt) ||
    /\b(according to|in|from) the (passage|text|excerpt|poem|story)\b/i.test(prompt)
  ) {
    return null;
  }
  // Never slice a stem/option into a different question.
  if (prompt.length > 10_000 || correct.length > 2000) return null;
  // Hash the full prompt+answer: an 80-char prefix collides for
  // shared stems and dedup-by-external-id would drop a distinct
  // question (audit 2026-12-24).
  let hash = 0x811c9dc5;
  for (const ch of `${prompt}\u0000${correct}`) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  const externalId = `opentdb-${(hash >>> 0).toString(16)}-${prompt.slice(0, 40)}`;
  if (item.type === "boolean") {
    if (correct !== "True" && correct !== "False") return null;
    const incorrect = asArray(item.incorrect_answers).map((entry) => decode(entry));
    if (incorrect.length !== 1 || incorrect[0] !== (correct === "True" ? "False" : "True")) {
      return null;
    }
    return {
      providerId: OPENTDB_PROVIDER_ID,
      externalId,
      type: "true_false",
      prompt,
      explanation: null,
      difficulty,
      payload: { correct: correct === "True" },
      category,
      // Unofficial community bank: labeled "banco não oficial".
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
      attribution: OPENTDB_ATTRIBUTION,
      license: OPENTDB_LICENSE,
      sourceUrl: "https://opentdb.com",
      hasImages: false,
    };
  }
  if (item.type !== "multiple") return null;
  const incorrectRaw = asArray(item.incorrect_answers).map((entry) => decode(entry));
  if (incorrectRaw.some((entry) => entry === null)) return null;
  const incorrect = incorrectRaw as string[];
  if (incorrect.length < 1 || incorrect.length > 9) return null;
  if (incorrect.some((entry) => entry.length > 2000)) return null;
  // Duplicate options — above all a distractor equal to the
  // correct answer — make grading arbitrary: reject whole.
  const optionKeys = [correct, ...incorrect].map((entry) =>
    entry
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""),
  );
  if (new Set(optionKeys).size !== optionKeys.length) return null;
  const shuffled = shuffleOptions([correct, ...incorrect], 0, random);
  return {
    providerId: OPENTDB_PROVIDER_ID,
    externalId,
    type: "multiple_choice",
    prompt,
    explanation: null,
    difficulty,
    payload: {
      options: shuffled.options,
      correctIndex: shuffled.correctIndex,
    },
    category,
    provenanceTier: "unofficial",
    sourceName: "Open Trivia DB",
    attribution: OPENTDB_ATTRIBUTION,
    license: OPENTDB_LICENSE,
    sourceUrl: "https://opentdb.com",
    hasImages: false,
  };
}

async function searchQuestions(
  request: QuestionSearchRequest,
  options: DiscoveryCallOptions,
): Promise<QuestionSearchResult> {
  const params = new URLSearchParams({
    amount: String(clampResultCount(request.count, MAX_QUESTION_RESULTS)),
    encode: "url3986",
  });
  if (request.categoryId) params.set("category", String(request.categoryId));
  if (request.difficulty) params.set("difficulty", request.difficulty);
  if (request.questionType === "multiple_choice") params.set("type", "multiple");
  if (request.questionType === "true_false") params.set("type", "boolean");
  const body = asRecord(await getJson(`${API_BASE}?${params}`, options));
  if (!body) {
    throw new DiscoveryError("invalid_response", "OpenTDB response was not an object.");
  }
  const responseCode = asNumber(body.response_code);
  if (responseCode === 5) {
    throw new DiscoveryError("rate_limit", "OpenTDB allows one request every 5 seconds.", {
      retryAfterSeconds: 5,
    });
  }
  if (responseCode === 1 || (responseCode === 0 && asArray(body.results).length === 0)) {
    return { providerId: OPENTDB_PROVIDER_ID, candidates: [] };
  }
  if (responseCode !== 0 || !Array.isArray(body.results)) {
    throw new DiscoveryError("invalid_response", "OpenTDB returned an unexpected response code.");
  }
  const random = options.random ?? Math.random;
  const candidates = body.results
    .map((raw) => parseQuestion(raw, random))
    .filter((candidate): candidate is QuestionCandidate => candidate !== null);
  return { providerId: OPENTDB_PROVIDER_ID, candidates };
}

export const openTdbProvider: QuestionDiscoveryProvider = {
  id: OPENTDB_PROVIDER_ID,
  displayNameKey: "discovery.providerOpenTdb",
  requiresApiKey: false,
  attribution: OPENTDB_ATTRIBUTION,
  license: OPENTDB_LICENSE,
  searchQuestions,
};
