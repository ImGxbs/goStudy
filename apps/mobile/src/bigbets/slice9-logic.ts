/**
 * Pre-APK Slice 9 — big bets, pure logic (no React/Expo/network).
 *
 * 1. Own-material ingestion: chunking for the keyless AI chain plus a
 *    deterministic on-device fallback (summary/flashcards/questions)
 *    so a picked PDF/text/photo always becomes a ready module, even
 *    offline. Answers are data here; every surface keeps them hidden
 *    until attempted.
 * 2. Civil concursos: metadata index of official banca portals +
 *    runtime parser for official Cebraspe/FGV/Vunesp exam text with
 *    quality gates and attribution. No aggregator scraping: the host
 *    allowlist is the three official bancas only.
 * 3. Worked-example fading ladders per concept (entry rung from
 *    mastery, expertise-reversal aware).
 * 4. Offline packs: own cache + lei seca + original summaries in a
 *    shareable file with a per-item license manifest. OER is NOT
 *    bundled by default (non-commercial decision not taken).
 * 5. Interactive manipulatives: function graph + fraction bars with
 *    text equivalents.
 * 6. Regionalization: UF vestibular data structure + Brasília-time
 *    conversion.
 */
import {
  extractPdfText as extractPdfTextCore,
  inflateRaw as inflateRawCore,
  normalizeSearchText,
  pdfContentStreamText as pdfContentStreamTextCore,
  type Difficulty,
} from "@study-platform/core";

/* ------------------------------------------------------------------ */
/* Settings (portable preference `slice9Settings`)                     */
/* ------------------------------------------------------------------ */

export interface Slice9Settings {
  /** Chosen UF code (e.g. "SP") or null. */
  uf: string | null;
  /** Fading-ladder rung per concept key (topic/subject id), 0-3. */
  ladderRungs: Record<string, number>;
}

export function parseSlice9Settings(raw: unknown): Slice9Settings {
  const fallback: Slice9Settings = { uf: null, ladderRungs: {} };
  if (!raw || typeof raw !== "object") return fallback;
  const value = raw as Record<string, unknown>;
  const uf = typeof value.uf === "string" && /^[A-Z]{2}$/.test(value.uf) ? value.uf : null;
  const ladderRungs: Record<string, number> = {};
  if (value.ladderRungs && typeof value.ladderRungs === "object") {
    for (const [key, rung] of Object.entries(value.ladderRungs as Record<string, unknown>)) {
      if (typeof rung === "number" && Number.isFinite(rung)) {
        ladderRungs[key.slice(0, 120)] = Math.min(3, Math.max(0, Math.trunc(rung)));
      }
    }
  }
  return { uf, ladderRungs };
}

/* ------------------------------------------------------------------ */
/* 1. Own-material ingestion                                           */
/* ------------------------------------------------------------------ */

/** Per-chunk cap sent to the keyless AI chain (sourceText cap is 20k). */
export const MATERIAL_CHUNK_CHARS = 5_000;
/** Chunks processed per ingestion (honest limit, reported in UI). */
export const MATERIAL_MAX_CHUNKS = 6;
export const MATERIAL_MIN_CHARS = 200;

export function normalizeMaterialText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Title from the first heading/short line, else the file name. */
export function materialTitle(text: string, fileName?: string | null): string {
  for (const line of normalizeMaterialText(text).split("\n").slice(0, 8)) {
    const clean = line.replace(/^#+\s*/, "").trim();
    if (clean.length >= 4 && clean.length <= 90 && !/[.!?]$/.test(clean)) return clean;
  }
  const fromFile = (fileName ?? "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return fromFile.length >= 3 ? fromFile.slice(0, 90) : "Meu material";
}

export interface MaterialPlan {
  chunks: string[];
  totalChars: number;
  processedChars: number;
  /** True when the material exceeded the chunk budget. */
  truncated: boolean;
}

/** Split on paragraph/sentence boundaries into AI-sized chunks. */
export function planMaterialChunks(
  rawText: string,
  maxChars = MATERIAL_CHUNK_CHARS,
  maxChunks = MATERIAL_MAX_CHUNKS,
): MaterialPlan {
  const text = normalizeMaterialText(rawText);
  const paragraphs = text.split(/\n\n+/).filter((part) => part.trim().length > 0);
  const pieces: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      pieces.push(paragraph);
      continue;
    }
    // Long paragraph: split by sentences, hard-split as last resort.
    let current = "";
    for (const sentence of paragraph.split(/(?<=[.!?])\s+/)) {
      if (sentence.length > maxChars) {
        if (current) pieces.push(current);
        for (let i = 0; i < sentence.length; i += maxChars) {
          pieces.push(sentence.slice(i, i + maxChars));
        }
        current = "";
      } else if ((current + " " + sentence).length > maxChars) {
        pieces.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) pieces.push(current);
  }
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + 2 + piece.length > maxChars) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  const kept = chunks.slice(0, maxChunks);
  return {
    chunks: kept,
    totalChars: text.length,
    processedChars: kept.reduce((sum, chunk) => sum + chunk.length, 0),
    truncated: chunks.length > maxChunks,
  };
}

export interface MaterialQuality {
  chars: number;
  words: number;
  /** Share of replacement/control glyphs — OCR/PDF garble signal. */
  garbledRatio: number;
  usable: boolean;
}

export function assessMaterialText(rawText: string): MaterialQuality {
  const text = normalizeMaterialText(rawText);
  // eslint-disable-next-line no-control-regex -- garble detection needs control ranges
  const garbled = (text.match(/[�\u0000-\u0008\u000e-\u001f]/g) ?? []).length;
  const words = text.split(/\s+/).filter(Boolean).length;
  const garbledRatio = text.length === 0 ? 1 : garbled / text.length;
  return {
    chars: text.length,
    words,
    garbledRatio,
    usable: text.length >= MATERIAL_MIN_CHARS && words >= 30 && garbledRatio < 0.02,
  };
}

const STOPWORDS = new Set(
  "a o e de do da dos das em no na nos nas um uma uns umas que com por para pelo pela pelos pelas se ao aos as os é são foi ser como mais muito já também quando onde entre sobre após antes durante esse essa isso este esta seu sua seus suas lhe lhes ou mas nem sem sob até desde contra".split(
    " ",
  ),
);

function sentencesOf(text: string): string[] {
  return normalizeMaterialText(text)
    .replace(/^#+\s*/gm, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 25 && sentence.length <= 400);
}

export interface MaterialDefinition {
  term: string;
  definition: string;
  sentence: string;
}

/** Definition patterns students actually write: "X é ...", "X: ...". */
export function extractDefinitions(text: string): MaterialDefinition[] {
  const found: MaterialDefinition[] = [];
  const seen = new Set<string>();
  const push = (term: string, definition: string, sentence: string) => {
    const cleanTerm = term.replace(/[*_`#]/g, "").trim();
    const key = normalizeSearchText(cleanTerm);
    if (
      cleanTerm.length < 3 ||
      cleanTerm.length > 60 ||
      definition.trim().length < 15 ||
      seen.has(key) ||
      STOPWORDS.has(key)
    ) {
      return;
    }
    seen.add(key);
    found.push({ term: cleanTerm, definition: definition.trim(), sentence: sentence.trim() });
  };
  for (const line of normalizeMaterialText(text).split("\n")) {
    const colon = line.match(/^\s*(?:[-*•]\s*)?\*{0,2}([^:.;]{3,60})\*{0,2}\s*:\s+(.{15,})$/);
    if (colon?.[1] && colon[2]) push(colon[1], colon[2], line.trim());
  }
  for (const sentence of sentencesOf(text)) {
    const match = sentence.match(
      /^([A-ZÀ-Ú][^.;:]{2,59}?)\s+(?:é|são|significa|consiste em|refere-se a)\s+(.{15,})$/i,
    );
    if (match?.[1] && match[2]) push(match[1], match[2], sentence);
  }
  return found.slice(0, 24);
}

/** Key sentences by term frequency (extractive summary, offline). */
export function keySentences(text: string, count = 6): string[] {
  const sentences = sentencesOf(text);
  const freq = new Map<string, number>();
  for (const word of normalizeSearchText(text).split(" ")) {
    if (word.length >= 4 && !STOPWORDS.has(word)) freq.set(word, (freq.get(word) ?? 0) + 1);
  }
  return sentences
    .map((sentence, index) => {
      const words = normalizeSearchText(sentence).split(" ");
      const score =
        words.reduce((sum, word) => sum + (freq.get(word) ?? 0), 0) / Math.max(6, words.length);
      return { sentence, index, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.sentence);
}

export interface DeterministicCard {
  front: string;
  back: string;
}
export interface DeterministicQuestion {
  type: "multiple_choice" | "fill_blank";
  prompt: string;
  explanation: string;
  difficulty: Difficulty;
  options?: string[];
  correctIndex?: number;
  fillText?: string;
  fillAnswers?: string[][];
}
export interface DeterministicModule {
  summaryMarkdown: string;
  flashcards: DeterministicCard[];
  questions: DeterministicQuestion[];
  definitions: number;
}

function shuffled<T>(items: readonly T[], seedText: string): T[] {
  const result = [...items];
  let seed = 0;
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  for (let i = result.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const j = seed % (i + 1);
    const tmp = result[i] as T;
    result[i] = result[j] as T;
    result[j] = tmp;
  }
  return result;
}

/**
 * Offline ready-module from the student's own text: extractive
 * summary, definition flashcards and questions (answers are data for
 * the bank; surfaces never preview them). AI generation, when online,
 * tops this up — it never replaces the guarantee.
 */
export function deterministicModule(rawText: string, title: string): DeterministicModule {
  const text = normalizeMaterialText(rawText);
  const definitions = extractDefinitions(text);
  const keys = keySentences(text, 6);
  const summaryLines = [`# ${title}`, "", ...keys.map((sentence) => `- ${sentence}`)];
  if (definitions.length > 0) {
    summaryLines.push("", "## Termos do material");
    for (const def of definitions.slice(0, 12)) {
      summaryLines.push(`- **${def.term}**: ${def.definition}`);
    }
  }

  const flashcards: DeterministicCard[] = definitions.slice(0, 12).map((def) => ({
    front: `O que é ${def.term}?`,
    back: def.sentence,
  }));
  if (flashcards.length < 4) {
    for (const sentence of keys) {
      if (flashcards.length >= 8) break;
      const front = `Explique com suas palavras: “${sentence.slice(0, 90)}…”`;
      if (!flashcards.some((card) => card.front === front)) {
        flashcards.push({ front, back: sentence });
      }
    }
  }

  const questions: DeterministicQuestion[] = [];
  if (definitions.length >= 4) {
    for (const def of definitions.slice(0, 8)) {
      const distractors = shuffled(
        definitions.filter((other) => other.term !== def.term),
        def.term,
      )
        .slice(0, 3)
        .map((other) => other.definition.slice(0, 240));
      const options = shuffled([def.definition.slice(0, 240), ...distractors], `q:${def.term}`);
      questions.push({
        type: "multiple_choice",
        prompt: `Segundo o seu material, o que é ${def.term}?`,
        explanation: def.sentence,
        difficulty: "easy",
        options,
        correctIndex: options.indexOf(def.definition.slice(0, 240)),
      });
    }
  } else {
    for (const def of definitions.slice(0, 6)) {
      questions.push({
        type: "fill_blank",
        prompt: "Complete com o termo do seu material.",
        explanation: def.sentence,
        difficulty: "easy",
        fillText: `___: ${def.definition}`,
        fillAnswers: [[def.term]],
      });
    }
  }
  return {
    summaryMarkdown: summaryLines.join("\n"),
    flashcards,
    questions,
    definitions: definitions.length,
  };
}

/* ------------------------------------------------------------------ */
/* On-device PDF text extraction                                       */
/*                                                                     */
/* Slice 3 moved the extractor to @study-platform/core (pdf-text):   */
/* own inflate, ToUnicode/CID fonts, Form XObjects, positioned runs  */
/* with two-column reading order — shared by material ingestion,     */
/* concursos parsing and vestibulinho official extraction. This     */
/* wrapper keeps the Slice 9 return shape (quality gate included).   */
/* Scanned/image PDFs yield no text and fail the quality gate        */
/* honestly — the UI then offers the photo/text path.                */
/* ------------------------------------------------------------------ */

export const inflateRaw = inflateRawCore;
export const pdfContentStreamText = pdfContentStreamTextCore;

export interface PdfExtraction {
  text: string;
  streams: number;
  decodedStreams: number;
  quality: MaterialQuality;
}

/** Extract text from a whole PDF file's bytes (core extractor). */
export function extractPdfText(bytes: Uint8Array): PdfExtraction {
  const extraction = extractPdfTextCore(bytes);
  const text = normalizeMaterialText(extraction.text);
  return {
    text,
    streams: extraction.pages,
    decodedStreams: extraction.decodedStreams,
    quality: assessMaterialText(text),
  };
}

/* ------------------------------------------------------------------ */
/* 2. Civil concursos — official-PDF index + runtime parser            */
/*                                                                     */
/* Only metadata ships. Question PDFs are downloaded at runtime from */
/* the official banca hosts (allowlist below) and parsed on-device   */
/* with quality gates + attribution. Aggregators (Qconcursos, Tec,   */
/* Gran, Estratégia...) are never scraped — they are not on the      */
/* allowlist, by construction.                                       */
/* ------------------------------------------------------------------ */

export const OFFICIAL_BANCA_HOSTS = ["cebraspe.org.br", "fgv.br", "vunesp.com.br"] as const;

export function isOfficialBancaUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return OFFICIAL_BANCA_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export interface ConcursosIndexEntry {
  id: "cebraspe" | "fgv" | "vunesp";
  banca: string;
  /** Official portal (home/concursos area). Deep PDF links are NOT
   * shipped: they were not verified stable, so runtime discovery /
   * a pasted official link is used instead of a fabricated URL. */
  portalUrl: string;
  formatNote: string;
  /** Typical alternatives per question for this banca. */
  alternatives: 4 | 5 | "certo-errado";
  status: "portal-only-no-verified-deep-link";
}

export const CONCURSOS_INDEX: readonly ConcursosIndexEntry[] = [
  {
    id: "cebraspe",
    banca: "Cebraspe",
    portalUrl: "https://www.cebraspe.org.br",
    formatNote: "Muitas provas são Certo/Errado; outras, múltipla escolha de 5 alternativas.",
    alternatives: "certo-errado",
    status: "portal-only-no-verified-deep-link",
  },
  {
    id: "fgv",
    banca: "FGV",
    portalUrl: "https://conhecimento.fgv.br/concursos",
    formatNote: "Múltipla escolha, geralmente 5 alternativas (A-E).",
    alternatives: 5,
    status: "portal-only-no-verified-deep-link",
  },
  {
    id: "vunesp",
    banca: "Vunesp",
    portalUrl: "https://www.vunesp.com.br",
    formatNote: "Múltipla escolha, geralmente 5 alternativas (A-E).",
    alternatives: 5,
    status: "portal-only-no-verified-deep-link",
  },
];

/** Official PDF links discoverable in a portal page's HTML. */
export function discoverOfficialPdfLinks(html: string, baseUrl: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = match[1] as string;
    let resolved: string;
    try {
      resolved = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    if (!/\.pdf($|[?#])/i.test(resolved)) continue;
    if (!isOfficialBancaUrl(resolved) || seen.has(resolved)) continue;
    seen.add(resolved);
    links.push(resolved);
    if (links.length >= 20) break;
  }
  return links;
}

/** Parse a gabarito text: "1 - A", "Questão 2: B", "3 C" tables. */
export function parseGabarito(text: string): Map<number, string> {
  const answers = new Map<number, string>();
  const normalized = normalizeMaterialText(text);
  for (const match of normalized.matchAll(
    /(?:quest[ãa]o\s*)?(\d{1,3})\s*[-–—.:)]\s*([A-Ea-e])\b/g,
  )) {
    const number = Number(match[1]);
    if (number >= 1 && number <= 300) answers.set(number, (match[2] as string).toUpperCase());
  }
  // Cebraspe certo/errado gabaritos: "1 - C", "2 - E" handled above
  // (C/E are inside A-E); annulled items are dropped by the caller.
  for (const match of normalized.matchAll(/(\d{1,3})\s*[-–—.:)]\s*(anulada|annulled)/gi)) {
    answers.delete(Number(match[1]));
  }
  return answers;
}

export interface OfficialExamMeta {
  banca: string;
  orgao?: string | null;
  cargo?: string | null;
  examYear?: number | null;
  sourceUrl: string;
}

export interface ParsedOfficialQuestion {
  number: number;
  type: "multiple_choice" | "true_false";
  prompt: string;
  options: string[];
  correctIndex: number | null;
  correctBoolean: boolean | null;
  attribution: string;
}

export interface OfficialParseResult {
  questions: ParsedOfficialQuestion[];
  detected: number;
  rejected: number;
  rejectReasons: Record<string, number>;
  /** Share of detected questions with a gabarito answer. */
  answerCoverage: number;
  /** Quality gate: enough questions + answers to trust the parse. */
  gatePassed: boolean;
}

const QUESTION_START = /^\s*(?:quest[ãa]o\s+)?(\d{1,3})\s*[.)\-–—]\s+(.{10,})$/i;
const OPTION_START = /^\s*\(?([A-E])\s*[.)\-–—]\s+(.+)$/;

/**
 * Parse official exam text (already extracted from the PDF) into
 * questions. Conservative by design: a question is kept only with a
 * plausible prompt, 4-5 sequential unique alternatives (or a
 * Certo/Errado gabarito) and a gabarito answer. Everything else is
 * counted as rejected — partial garbage is never saved.
 */
export function parseOfficialExamText(
  rawText: string,
  meta: OfficialExamMeta,
  gabaritoText?: string | null,
): OfficialParseResult {
  const answers = parseGabarito(gabaritoText ?? rawText);
  const lines = normalizeMaterialText(rawText).split("\n");
  interface Draft {
    number: number;
    promptLines: string[];
    options: string[];
  }
  const drafts: Draft[] = [];
  let current: Draft | null = null;
  let expectedOption = 0;
  for (const line of lines) {
    const questionMatch = line.match(QUESTION_START);
    const optionMatch = line.match(OPTION_START);
    if (
      optionMatch &&
      current &&
      (optionMatch[1] as string).charCodeAt(0) - 65 === expectedOption &&
      expectedOption < 5
    ) {
      current.options.push((optionMatch[2] as string).trim());
      expectedOption++;
      continue;
    }
    if (questionMatch) {
      const number = Number(questionMatch[1]);
      // Question numbers ascend; a repeat/lower number is body text
      // (e.g. article references), not a new question.
      const last = drafts[drafts.length - 1];
      if (number >= 1 && (!last || number > last.number)) {
        current = { number, promptLines: [(questionMatch[2] as string).trim()], options: [] };
        drafts.push(current);
        expectedOption = 0;
        continue;
      }
    }
    if (current && line.trim().length > 0) {
      if (current.options.length > 0) {
        current.options[current.options.length - 1] =
          `${current.options[current.options.length - 1]} ${line.trim()}`;
      } else {
        current.promptLines.push(line.trim());
      }
    }
  }

  const attribution = [
    meta.banca,
    meta.orgao,
    meta.cargo,
    meta.examYear ? String(meta.examYear) : null,
    `fonte oficial: ${meta.sourceUrl}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const questions: ParsedOfficialQuestion[] = [];
  const rejectReasons: Record<string, number> = {};
  const reject = (reason: string) => {
    rejectReasons[reason] = (rejectReasons[reason] ?? 0) + 1;
  };
  let withAnswer = 0;
  for (const draft of drafts) {
    const prompt = draft.promptLines.join(" ").replace(/\s+/g, " ").trim();
    const answer = answers.get(draft.number) ?? null;
    if (answer) withAnswer++;
    if (prompt.length < 20 || prompt.length > 6000) {
      reject("prompt");
      continue;
    }
    if (!answer) {
      reject("no-gabarito");
      continue;
    }
    if (draft.options.length === 0 && (answer === "C" || answer === "E")) {
      // Cebraspe certo/errado item.
      questions.push({
        number: draft.number,
        type: "true_false",
        prompt,
        options: [],
        correctIndex: null,
        correctBoolean: answer === "C",
        attribution,
      });
      continue;
    }
    if (draft.options.length < 4 || draft.options.length > 5) {
      reject("options-count");
      continue;
    }
    const cleanOptions = draft.options.map((option) => option.replace(/\s+/g, " ").trim());
    if (cleanOptions.some((option) => option.length < 1 || option.length > 2000)) {
      reject("option-size");
      continue;
    }
    if (new Set(cleanOptions.map(normalizeSearchText)).size !== cleanOptions.length) {
      reject("duplicate-options");
      continue;
    }
    const correctIndex = answer.charCodeAt(0) - 65;
    if (correctIndex < 0 || correctIndex >= cleanOptions.length) {
      reject("answer-out-of-range");
      continue;
    }
    questions.push({
      number: draft.number,
      type: "multiple_choice",
      prompt,
      options: cleanOptions,
      correctIndex,
      correctBoolean: null,
      attribution,
    });
  }
  const detected = drafts.length;
  const answerCoverage = detected === 0 ? 0 : withAnswer / detected;
  return {
    questions,
    detected,
    rejected: detected - questions.length,
    rejectReasons,
    answerCoverage,
    gatePassed: questions.length >= 5 && answerCoverage >= 0.8,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Worked-example fading ladders                                    */
/*                                                                     */
/* Rung 0: full worked example. 1: last step hidden. 2: half hidden. */
/* 3: independent (prompt only). Entry rung comes from mastery so    */
/* advanced students are not hindered by full examples (expertise    */
/* reversal). Hidden steps are attempted before any reveal.          */
/* ------------------------------------------------------------------ */

export const FADING_MAX_RUNG = 3;

export function fadingEntryRung(mastery: {
  graded: number;
  accuracy: number | null;
  consolidated?: boolean;
}): number {
  if (mastery.consolidated) return 3;
  if (mastery.graded < 3 || mastery.accuracy === null) return 0;
  if (mastery.accuracy >= 0.85 && mastery.graded >= 8) return 3;
  if (mastery.accuracy >= 0.7) return 2;
  if (mastery.accuracy >= 0.45) return 1;
  return 0;
}

export function fadingNextRung(current: number, success: boolean): number {
  const rung = Math.min(FADING_MAX_RUNG, Math.max(0, Math.trunc(current)));
  return success ? Math.min(FADING_MAX_RUNG, rung + 1) : Math.max(0, rung - 1);
}

export interface FadingLadder {
  rung: number;
  prompt: string;
  /** Steps shown (worked part). */
  visibleSteps: string[];
  /** Steps the student must produce before reveal. */
  hiddenSteps: string[];
  answerText: string;
}

function explanationSteps(explanation: string, answerText: string): string[] {
  const sentences = explanation
    .split(/(?<=[.!?])\s+|\n+/)
    .map((step) => step.trim())
    .filter((step) => step.length >= 8)
    .slice(0, 6);
  if (sentences.length >= 2) return sentences;
  if (sentences.length === 1 && answerText)
    return [sentences[0] as string, `Resposta: ${answerText}`];
  return answerText ? [`Resposta: ${answerText}`] : sentences;
}

export function buildFadingLadder(
  input: { prompt: string; explanation: string | null; answerText: string },
  rung: number,
): FadingLadder | null {
  const steps = explanationSteps(input.explanation ?? "", input.answerText);
  if (steps.length === 0 || !input.prompt.trim()) return null;
  const safeRung = Math.min(FADING_MAX_RUNG, Math.max(0, Math.trunc(rung)));
  const visibleCount =
    safeRung === 0
      ? steps.length
      : safeRung === 1
        ? Math.max(0, steps.length - 1)
        : safeRung === 2
          ? Math.ceil(steps.length / 2)
          : 0;
  return {
    rung: safeRung,
    prompt: input.prompt,
    visibleSteps: steps.slice(0, visibleCount),
    hiddenSteps: steps.slice(visibleCount),
    answerText: input.answerText,
  };
}

/** Lenient check of the student's attempt at the hidden part. */
export function checkFadingAttempt(attempt: string, ladder: FadingLadder): boolean {
  const target = normalizeSearchText(
    ladder.rung >= 3 ? ladder.answerText : ladder.hiddenSteps.join(" "),
  );
  const given = normalizeSearchText(attempt);
  if (!given || !target) return false;
  if (target.includes(given) && given.length >= 3) return true;
  // Exact short/numeric answer ("5", "x=2" normalized) counts.
  if (target.split(" ").includes(given)) return true;
  const targetWords = new Set(target.split(" ").filter((word) => word.length >= 3));
  const givenWords = given.split(" ").filter((word) => word.length >= 3);
  if (givenWords.length === 0) return false;
  const hits = givenWords.filter((word) => targetWords.has(word)).length;
  return hits / givenWords.length >= 0.6;
}

/** Weakest concept first (most graded errors), for automatic choice. */
export function pickFadingConcept<T extends { graded: number; wrong: number }>(
  concepts: readonly T[],
): T | null {
  const eligible = concepts.filter((concept) => concept.graded > 0);
  if (eligible.length === 0) return concepts[0] ?? null;
  return [...eligible].sort((a, b) => b.wrong - a.wrong || b.graded - a.graded)[0] as T;
}

/* ------------------------------------------------------------------ */
/* 4. Offline packs                                                    */
/*                                                                     */
/* Shareable .gostudypack.json: own summaries/flashcards/questions   */
/* + lei seca excerpts, each with a license-manifest entry. OER      */
/* (Khan CC BY-NC-SA, OpenStax, MEC RED) is excluded by default:     */
/* the non-commercial decision was not taken, so packs stay          */
/* own/original + official legal text only. Import validates the     */
/* manifest and drops anything without an allowed license.           */
/* ------------------------------------------------------------------ */

export const OER_LICENSE_DECISION = "not-accepted-default-own-original" as const;

export type PackLicense = "own" | "original" | "lei-seca-official" | "oer-cc-by-nc-sa";
export const ALLOWED_PACK_LICENSES: readonly PackLicense[] = [
  "own",
  "original",
  "lei-seca-official",
];

export interface PackNote {
  title: string;
  body: string;
  license: PackLicense;
}
export interface PackCard {
  front: string;
  back: string;
  license: PackLicense;
}
export interface PackQuestion {
  type: "multiple_choice" | "true_false";
  prompt: string;
  options: string[];
  correctIndex: number | null;
  correctBoolean: boolean | null;
  explanation: string | null;
  license: PackLicense;
  attribution: string | null;
}
export interface OfflinePack {
  format: "gostudy-offline-pack";
  version: 1;
  title: string;
  exportedAt: string;
  oerDecision: typeof OER_LICENSE_DECISION;
  manifest: Record<PackLicense, number>;
  notes: PackNote[];
  flashcards: PackCard[];
  questions: PackQuestion[];
}

export const PACK_CAPS = { notes: 100, flashcards: 500, questions: 500 } as const;

export function buildOfflinePack(input: {
  title: string;
  exportedAt: string;
  notes: readonly PackNote[];
  flashcards: readonly PackCard[];
  questions: readonly PackQuestion[];
}): { pack: OfflinePack; excludedOer: number } {
  let excludedOer = 0;
  const keep = <T extends { license: PackLicense }>(items: readonly T[], cap: number): T[] =>
    items
      .filter((item) => {
        if (!ALLOWED_PACK_LICENSES.includes(item.license)) {
          excludedOer++;
          return false;
        }
        return true;
      })
      .slice(0, cap);
  const notes = keep(input.notes, PACK_CAPS.notes);
  const flashcards = keep(input.flashcards, PACK_CAPS.flashcards);
  const questions = keep(input.questions, PACK_CAPS.questions);
  const manifest: Record<PackLicense, number> = {
    own: 0,
    original: 0,
    "lei-seca-official": 0,
    "oer-cc-by-nc-sa": 0,
  };
  for (const item of [...notes, ...flashcards, ...questions]) manifest[item.license]++;
  return {
    pack: {
      format: "gostudy-offline-pack",
      version: 1,
      title: input.title.slice(0, 120) || "Pacote offline",
      exportedAt: input.exportedAt,
      oerDecision: OER_LICENSE_DECISION,
      manifest,
      notes,
      flashcards,
      questions,
    },
    excludedOer,
  };
}

export interface ParsedPack {
  pack: OfflinePack;
  /** Items dropped for missing/disallowed license or bad shape. */
  dropped: number;
}

export function parseOfflinePack(rawJson: string): ParsedPack | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.format !== "gostudy-offline-pack" || value.version !== 1) return null;
  let dropped = 0;
  const licenseOf = (item: Record<string, unknown>): PackLicense | null => {
    const license = item.license;
    return typeof license === "string" &&
      (ALLOWED_PACK_LICENSES as readonly string[]).includes(license)
      ? (license as PackLicense)
      : null;
  };
  const asArray = (field: unknown): Record<string, unknown>[] =>
    Array.isArray(field)
      ? field.filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      : [];
  const notes: PackNote[] = [];
  for (const item of asArray(value.notes).slice(0, PACK_CAPS.notes)) {
    const license = licenseOf(item);
    if (!license || typeof item.title !== "string" || typeof item.body !== "string") {
      dropped++;
      continue;
    }
    notes.push({ title: item.title.slice(0, 200), body: item.body.slice(0, 100_000), license });
  }
  const flashcards: PackCard[] = [];
  for (const item of asArray(value.flashcards).slice(0, PACK_CAPS.flashcards)) {
    const license = licenseOf(item);
    if (!license || typeof item.front !== "string" || typeof item.back !== "string") {
      dropped++;
      continue;
    }
    flashcards.push({
      front: item.front.slice(0, 4000),
      back: item.back.slice(0, 8000),
      license,
    });
  }
  const questions: PackQuestion[] = [];
  for (const item of asArray(value.questions).slice(0, PACK_CAPS.questions)) {
    const license = licenseOf(item);
    const options = Array.isArray(item.options)
      ? item.options.filter((option): option is string => typeof option === "string")
      : [];
    const correctIndex =
      typeof item.correctIndex === "number" && Number.isInteger(item.correctIndex)
        ? item.correctIndex
        : null;
    const correctBoolean = typeof item.correctBoolean === "boolean" ? item.correctBoolean : null;
    const validMc =
      item.type === "multiple_choice" &&
      options.length >= 2 &&
      correctIndex !== null &&
      correctIndex >= 0 &&
      correctIndex < options.length;
    const validTf = item.type === "true_false" && correctBoolean !== null;
    if (!license || typeof item.prompt !== "string" || (!validMc && !validTf)) {
      dropped++;
      continue;
    }
    questions.push({
      type: validMc ? "multiple_choice" : "true_false",
      prompt: item.prompt.slice(0, 10_000),
      options: validMc ? options.slice(0, 10) : [],
      correctIndex: validMc ? correctIndex : null,
      correctBoolean: validTf ? correctBoolean : null,
      explanation: typeof item.explanation === "string" ? item.explanation.slice(0, 20_000) : null,
      license,
      attribution: typeof item.attribution === "string" ? item.attribution.slice(0, 500) : null,
    });
  }
  const { pack } = buildOfflinePack({
    title: typeof value.title === "string" ? value.title : "Pacote offline",
    exportedAt: typeof value.exportedAt === "string" ? value.exportedAt : "",
    notes,
    flashcards,
    questions,
  });
  return { pack, dropped };
}

/* ------------------------------------------------------------------ */
/* 5. Interactive manipulatives                                        */
/* ------------------------------------------------------------------ */

export type FunctionKind = "linear" | "quadratic" | "sine";
export interface FunctionParams {
  a: number;
  b: number;
  c: number;
}

export function evaluateFunction(kind: FunctionKind, params: FunctionParams, x: number): number {
  if (kind === "linear") return params.a * x + params.b;
  if (kind === "sine") return params.a * Math.sin(params.b * x) + params.c;
  return params.a * x * x + params.b * x + params.c;
}

export interface GraphPoint {
  x: number;
  y: number;
  /** Normalized 0-1 plot coordinates (y flipped for screen). */
  px: number;
  py: number;
}

export function sampleFunction(
  kind: FunctionKind,
  params: FunctionParams,
  domain: { min: number; max: number } = { min: -5, max: 5 },
  steps = 41,
): { points: GraphPoint[]; yMin: number; yMax: number; table: { x: number; y: number }[] } {
  const raw: { x: number; y: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const x = domain.min + ((domain.max - domain.min) * i) / (steps - 1);
    raw.push({ x, y: evaluateFunction(kind, params, x) });
  }
  const ys = raw.map((point) => point.y);
  let yMin = Math.min(...ys, 0);
  let yMax = Math.max(...ys, 0);
  if (yMax - yMin < 1) {
    yMax += 0.5;
    yMin -= 0.5;
  }
  const points = raw.map((point) => ({
    ...point,
    px: (point.x - domain.min) / (domain.max - domain.min),
    py: 1 - (point.y - yMin) / (yMax - yMin),
  }));
  const table = [-4, -2, -1, 0, 1, 2, 4].map((x) => ({
    x,
    y: Math.round(evaluateFunction(kind, params, x) * 100) / 100,
  }));
  return { points, yMin, yMax, table };
}

/** Text equivalent of the graph (accessibility + study). */
export function describeFunction(kind: FunctionKind, params: FunctionParams): string {
  const { a, b, c } = params;
  if (kind === "linear") {
    const direction = a > 0 ? "crescente" : a < 0 ? "decrescente" : "constante";
    const root = a !== 0 ? ` Raiz em x = ${Math.round((-b / a) * 100) / 100}.` : "";
    return `Reta ${direction}, inclinação ${a}, corta o eixo y em ${b}.${root}`;
  }
  if (kind === "sine") {
    return `Senoide com amplitude ${Math.abs(a)}, frequência ${b} e deslocamento vertical ${c}.`;
  }
  const opening =
    a > 0 ? "para cima (mínimo)" : a < 0 ? "para baixo (máximo)" : "degenerada em reta";
  const vertex =
    a !== 0
      ? ` Vértice em (${Math.round((-b / (2 * a)) * 100) / 100}, ${Math.round(evaluateFunction(kind, params, -b / (2 * a)) * 100) / 100}).`
      : "";
  const discriminant = b * b - 4 * a * c;
  const roots =
    a === 0
      ? ""
      : discriminant > 0
        ? " Duas raízes reais."
        : discriminant === 0
          ? " Uma raiz real (dupla)."
          : " Sem raízes reais.";
  return `Parábola com abertura ${opening}, corta o eixo y em ${c}.${vertex}${roots}`;
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x || 1;
}

export interface FractionModel {
  numerator: number;
  denominator: number;
  simplified: { numerator: number; denominator: number };
  decimal: number;
  percent: number;
  /** Bar segments: filled of total (capped for rendering). */
  segments: { filled: number; total: number };
  wholeBars: number;
  remainder: number;
}

export function fractionModel(numerator: number, denominator: number): FractionModel {
  const den = Math.min(24, Math.max(1, Math.trunc(denominator) || 1));
  const num = Math.min(48, Math.max(0, Math.trunc(numerator) || 0));
  const divisor = gcd(num, den);
  return {
    numerator: num,
    denominator: den,
    simplified: { numerator: num / divisor, denominator: den / divisor },
    decimal: Math.round((num / den) * 1000) / 1000,
    percent: Math.round((num / den) * 1000) / 10,
    segments: { filled: Math.min(num, den), total: den },
    wholeBars: Math.floor(num / den),
    remainder: num % den,
  };
}

export function compareFractions(
  a: { numerator: number; denominator: number },
  b: { numerator: number; denominator: number },
): -1 | 0 | 1 {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  return left < right ? -1 : left > right ? 1 : 0;
}

/* ------------------------------------------------------------------ */
/* 6. Regionalization                                                  */
/* ------------------------------------------------------------------ */

export interface UfVestibular {
  name: string;
  note: string;
  /** True only where Slice 6 verified the exam in official sources. */
  verified: boolean;
}
export interface UfInfo {
  uf: string;
  name: string;
  /** Main IANA time zone of the UF (capitals; some UFs span two). */
  timeZone: string;
  vestibulares: UfVestibular[];
}

const ref = (name: string, note: string): UfVestibular => ({ name, note, verified: false });
const ver = (name: string, note: string): UfVestibular => ({ name, note, verified: true });
const ENEM_ONLY = "Ingresso principalmente via ENEM/Sisu — confira o edital da instituição.";

/**
 * All 27 UFs. Only SP/RJ/PE entries are verified (Slice 6 calendar,
 * official sources); the rest are well-known flagship references
 * labeled unverified in UI with "confira no edital" — never invented
 * dates, and ENEM/Sisu-only UFs say so instead of faking a vestibular.
 */
export const UF_REGISTRY: readonly UfInfo[] = [
  {
    uf: "AC",
    name: "Acre",
    timeZone: "America/Rio_Branco",
    vestibulares: [ref("UFAC", ENEM_ONLY)],
  },
  {
    uf: "AL",
    name: "Alagoas",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFAL", ENEM_ONLY)],
  },
  {
    uf: "AM",
    name: "Amazonas",
    timeZone: "America/Manaus",
    vestibulares: [ref("UEA (vestibular + SIS)", "Processo próprio da UEA; confira o edital.")],
  },
  { uf: "AP", name: "Amapá", timeZone: "America/Belem", vestibulares: [ref("UNIFAP", ENEM_ONLY)] },
  {
    uf: "BA",
    name: "Bahia",
    timeZone: "America/Sao_Paulo",
    vestibulares: [
      ref("UFBA", ENEM_ONLY),
      ref("UNEB", "Vestibular próprio em alguns cursos; confira o edital."),
    ],
  },
  {
    uf: "CE",
    name: "Ceará",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UECE", "Vestibular próprio da UECE; confira o edital.")],
  },
  {
    uf: "DF",
    name: "Distrito Federal",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UnB (PAS + vestibular)", "Programas próprios da UnB; confira o edital.")],
  },
  {
    uf: "ES",
    name: "Espírito Santo",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFES", ENEM_ONLY)],
  },
  {
    uf: "GO",
    name: "Goiás",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UEG", "Vestibular próprio da UEG; confira o edital.")],
  },
  {
    uf: "MA",
    name: "Maranhão",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UEMA (PAES)", "Processo próprio da UEMA; confira o edital.")],
  },
  {
    uf: "MG",
    name: "Minas Gerais",
    timeZone: "America/Sao_Paulo",
    vestibulares: [
      ref("UEMG", "Vestibular próprio da UEMG; confira o edital."),
      ref("UFMG", ENEM_ONLY),
    ],
  },
  {
    uf: "MS",
    name: "Mato Grosso do Sul",
    timeZone: "America/Campo_Grande",
    vestibulares: [ref("UEMS", "Processo próprio/Sisu; confira o edital.")],
  },
  {
    uf: "MT",
    name: "Mato Grosso",
    timeZone: "America/Cuiaba",
    vestibulares: [ref("UNEMAT", "Vestibular próprio da UNEMAT; confira o edital.")],
  },
  {
    uf: "PA",
    name: "Pará",
    timeZone: "America/Belem",
    vestibulares: [ref("UEPA", "Processo próprio/ENEM; confira o edital.")],
  },
  {
    uf: "PB",
    name: "Paraíba",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UEPB", "Processo próprio/ENEM; confira o edital.")],
  },
  {
    uf: "PE",
    name: "Pernambuco",
    timeZone: "America/Sao_Paulo",
    vestibulares: [
      ver(
        "UPE (SSA + vestibular)",
        "Verificado no calendário oficial (Slice 6); confira o edital.",
      ),
    ],
  },
  {
    uf: "PI",
    name: "Piauí",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UESPI", "Processo próprio/ENEM; confira o edital.")],
  },
  {
    uf: "PR",
    name: "Paraná",
    timeZone: "America/Sao_Paulo",
    vestibulares: [
      ref("UFPR", "Vestibular próprio da UFPR; confira o edital."),
      ref("UEL", "Vestibular próprio da UEL; confira o edital."),
    ],
  },
  {
    uf: "RJ",
    name: "Rio de Janeiro",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ver("UERJ", "Verificado no calendário oficial (Slice 6); confira o edital.")],
  },
  {
    uf: "RN",
    name: "Rio Grande do Norte",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFRN", ENEM_ONLY)],
  },
  {
    uf: "RO",
    name: "Rondônia",
    timeZone: "America/Porto_Velho",
    vestibulares: [ref("UNIR", ENEM_ONLY)],
  },
  {
    uf: "RR",
    name: "Roraima",
    timeZone: "America/Boa_Vista",
    vestibulares: [ref("UERR", "Vestibular próprio da UERR; confira o edital.")],
  },
  {
    uf: "RS",
    name: "Rio Grande do Sul",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFRGS", "Vestibular próprio da UFRGS; confira o edital.")],
  },
  {
    uf: "SC",
    name: "Santa Catarina",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFSC", "Vestibular próprio da UFSC; confira o edital.")],
  },
  {
    uf: "SP",
    name: "São Paulo",
    timeZone: "America/Sao_Paulo",
    vestibulares: [
      ver("Fuvest (USP)", "Verificado no calendário oficial (Slice 6); confira o edital."),
      ver("Unicamp", "Verificado no calendário oficial (Slice 6); confira o edital."),
      ver("Unesp", "Verificado no calendário oficial (Slice 6); confira o edital."),
    ],
  },
  {
    uf: "SE",
    name: "Sergipe",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFS", ENEM_ONLY)],
  },
  {
    uf: "TO",
    name: "Tocantins",
    timeZone: "America/Sao_Paulo",
    vestibulares: [ref("UFT", "Processo próprio/ENEM; confira o edital.")],
  },
];

export function ufInfo(uf: string | null | undefined): UfInfo | null {
  return UF_REGISTRY.find((entry) => entry.uf === uf) ?? null;
}

export const BRASILIA_TIME_ZONE = "America/Sao_Paulo";

function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** UTC instant for a wall-clock date/time in a time zone (Intl-based). */
export function zonedTimeToUtc(dateKey: string, time: string, timeZone: string): Date | null {
  const dateMatch = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;
  const guess = Date.UTC(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
  );
  let instant = guess - timeZoneOffsetMs(new Date(guess), timeZone);
  // One refinement pass settles DST-boundary guesses.
  instant = guess - timeZoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

export interface BrasiliaConversion {
  instantIso: string;
  brasiliaTime: string;
  targetTime: string;
  targetDateKey: string;
  /** Target minus Brasília, in minutes (negative = earlier there). */
  offsetMinutes: number;
  dayShift: -1 | 0 | 1;
}

function formatInZone(instant: Date, timeZone: string): { dateKey: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${String(Number(get("hour")) % 24).padStart(2, "0")}:${get("minute")}`,
  };
}

/**
 * "Prova às 13h (horário de Brasília)" -> the student's local time.
 * Editais publish Brasília time; students in AC/AM/RO/RR/MT/MS/AP/PA
 * must convert — this is that conversion, DST-safe via Intl.
 */
export function convertBrasiliaTime(
  dateKey: string,
  time: string,
  targetTimeZone: string,
): BrasiliaConversion | null {
  const instant = zonedTimeToUtc(dateKey, time, BRASILIA_TIME_ZONE);
  if (!instant) return null;
  const brasilia = formatInZone(instant, BRASILIA_TIME_ZONE);
  const target = formatInZone(instant, targetTimeZone);
  const offsetMinutes = Math.round(
    (timeZoneOffsetMs(instant, targetTimeZone) - timeZoneOffsetMs(instant, BRASILIA_TIME_ZONE)) /
      60_000,
  );
  const dayShift = (
    target.dateKey < brasilia.dateKey ? -1 : target.dateKey > brasilia.dateKey ? 1 : 0
  ) as -1 | 0 | 1;
  return {
    instantIso: instant.toISOString(),
    brasiliaTime: brasilia.time,
    targetTime: target.time,
    targetDateKey: target.dateKey,
    offsetMinutes,
    dayShift,
  };
}
