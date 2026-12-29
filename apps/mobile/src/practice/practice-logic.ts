/**
 * Pure draw/selection logic for the five Praticar modes (Gabriel's
 * specification, 2026-12-22). No Expo/SQLite/React imports: the
 * service feeds plain pool entries and persists results; this module
 * decides WHICH questions a session gets, in which order, and the
 * daily/streak bookkeeping.
 *
 * Gabriel's rules encoded here:
 * - Fixação: user picks a subject; questions go easy -> hard and at
 *   most ONE question may be hard. Session size 10 (5 easy, 4 medium,
 *   1 hard) — Gabriel fixed the difficulty rule, not the count.
 * - Revisar conteúdos: varied questions from subjects already seen,
 *   at most 20 (his "max 15-20"); wrong-before questions return first
 *   (spaced return), subjects rotate for variety.
 * - Desafie-se: 5 or 10 HARD questions from a chosen module, timed
 *   40 min for 5 and 1h20 (80 min) for 10.
 * - Simulado: 40/50/60 questions from a chosen course/track (or a
 *   vestibulinho institution's fixed format), proportional mix
 *   across the track subjects, exam-like difficulty distribution
 *   (~30% easy, ~50% medium, ~20% hard). No repeats inside one
 *   simulado (id + stem dedup); unseen questions draw before
 *   already-seen ones, which refill oldest-first only when the
 *   fresh pool cannot fill the format.
 * - Questões do dia: 4 easy + 1 medium, deterministic per calendar
 *   day (same five all day, new set next day), streak persisted.
 *
 * Repetition (Gabriel, 2026-12-25, part A): every mode draws
 * unseen questions before seen ones inside a provenance tier
 * (official-first is never traded for novelty), and seen refill
 * is oldest-first. "Seen" is the union of attempt history and
 * the exposure registry below — a question shown in a prepared
 * session counts even when the student left without answering,
 * which attempt history alone never recorded. Intentional
 * returns (due wrong answers, discrimination/priority sets in
 * Revisar, today's planned Questões do dia) are exempt from
 * novelty replacement; the service owns that exemption list.
 *
 * Difficulty comes from the pool entry the service feeds: stored
 * difficulty re-tiered by the student's real attempts (empirical
 * local difficulty — ENEM banked as "medium" stops being
 * all-medium once attempted; never-attempted questions keep their
 * stored tier). Simulado pools keep stored difficulty. When a quota cannot be met from the pool, draws
 * substitute from the nearest easier difficulty first (never adding
 * extra hard questions to Fixação/Dia) and may return a partial
 * session — the service tries keyless fill before accepting partial.
 */
import { scoreDistractorQuality } from "@study-platform/ai";
import {
  areDuplicateQuestions,
  dedupeQuestions,
  normalizeQuestionStem,
  questionProvenanceTier,
  type Difficulty,
  type DistractorNote,
  type ProvenanceTier,
  type Question,
} from "@study-platform/core";

import { STARTER_AI_PROVIDER } from "../first-win/first-win-content";

import { FIGURE_QUARANTINE_IDS } from "./figure-quarantine-ids";
import { SUBJECT_QUARANTINE_IDS } from "./subject-quarantine-ids";

export type PracticeMode = "daily" | "fixation" | "review" | "challenge" | "simulado";

/** Minimal pool entry the draw logic needs (Question satisfies it). */
export interface PoolQuestion {
  id: string;
  subjectId: string;
  topicId: string | null;
  difficulty: Difficulty;
  /** Provenance; first-win warm-up content is excluded from
   * Desafie-se/Simulado draws (see drawChallenge/drawSimulado). */
  aiProvider?: string | null;
  /** Question source ("ai" | "imported" | "manual"); provenance rank. */
  source?: string | null;
  /** Explicit provenance tier (official/unofficial/own/ai). */
  provenanceTier?: ProvenanceTier | null;
  /** Preserved source name for "Não oficial · {source}" labeling. */
  sourceName?: string | null;
  banca?: string | null;
  /** Stem text, when available: simulado dedup keys on it, so the
   * same question banked twice under different ids (own + similar
   * pool, surplus cache, manual copy) never repeats in one exam. */
  prompt?: string;
  /** Question type/payload when available (legacy AI tier check). */
  type?: string;
  payload?: unknown;
  /** Saved provenance text; carries the last-resort relaxation note. */
  explanation?: string | null;
}

export const FIXATION_COUNT = 10;
export const FIXATION_QUOTA: Record<Difficulty, number> = { easy: 5, medium: 4, hard: 1 };
/**
 * Progresso A+C corrective hero (Gabriel approved the mix
 * 2026-12-27): "Treinar 5 questões" restricted to the weak
 * point. Same Fixação ladder shape, short form — easy->hard,
 * still at most one hard (the last). The Praticar Fixação mode
 * itself stays 10; only an explicit count=5 selection is short.
 */
export const FIXATION_SHORT_COUNT = 5;
export const FIXATION_SHORT_QUOTA: Record<Difficulty, number> = { easy: 3, medium: 1, hard: 1 };

export function fixationQuotaFor(count: number): Record<Difficulty, number> {
  return count === FIXATION_SHORT_COUNT ? FIXATION_SHORT_QUOTA : FIXATION_QUOTA;
}
export const REVIEW_MAX = 20;
export const REVIEW_MIN_TARGET = 15;
export const CHALLENGE_COUNTS = [5, 10] as const;
export const SIMULADO_COUNTS = [40, 50, 60] as const;
export const DAILY_QUOTA: Record<Difficulty, number> = { easy: 4, medium: 1, hard: 0 };

/** Gabriel's Desafie-se timing: 5 questions -> 40min, 10 -> 1h20. */
export function challengeTimeLimitSeconds(count: number): number {
  return count <= 5 ? 40 * 60 : 80 * 60;
}

/** Simulado pacing: 3 minutes per question (40 -> 2h, 60 -> 3h). */
export function simuladoTimeLimitSeconds(count: number): number {
  return count * 3 * 60;
}

export function targetCountFor(mode: PracticeMode, chosen?: number): number {
  switch (mode) {
    case "daily":
      return 5;
    case "fixation":
      return chosen === FIXATION_SHORT_COUNT ? FIXATION_SHORT_COUNT : FIXATION_COUNT;
    case "review":
      return REVIEW_MAX;
    case "challenge":
      return chosen === 10 ? 10 : 5;
    case "simulado":
      // Generic tracks offer 40/50/60; Slice 8 vestibulinho
      // formats fix their own count (20/30/36/40/48/50).
      return chosen !== undefined && Number.isInteger(chosen) && chosen >= 10 && chosen <= 60
        ? chosen
        : 40;
  }
}

/* Seeded randomness --------------------------------------------------- */

/** FNV-1a hash of a seed string (same family as shuffledOrder). */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic PRNG (mulberry32) from a string seed. */
export function seededRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates copy shuffled by the seeded PRNG; input untouched. */
export function shuffleSeeded<T>(items: readonly T[], seed: string): T[] {
  const random = seededRandom(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/**
 * Normalized stem identity (core question-dedup): diacritics/case/
 * punctuation/math-glyph insensitive, exam numbering and banca
 * header stripped, texto-base kept so siblings stay distinct.
 */
export function questionStemKey(prompt: string): string {
  return normalizeQuestionStem(prompt);
}

/** Short hash of the stem key (diagnostics/grouping; dedup itself
 * compares the full normalized text, so a hash collision can never
 * merge two different questions). */
export function questionStemHash(prompt: string): string {
  return hashSeed(questionStemKey(prompt)).toString(36);
}

const DIFFICULTY_RANK: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };

/* Provenance draw order + AI share cap (Gabriel, 2026-12-23) ------- */

/**
 * Draw-order rank by provenance tier (Gabriel, 2026-12-23):
 * official exam questions first, then unofficial-bank questions
 * (human-written with gabarito, always labeled "banco não
 * oficial"), then the student's own/manual bank, AI strictly
 * last and capped at 10% of the session. Own/manual sits after
 * unofficial because automatic draws should prefer vetted
 * human-written bank content over unvetted copies; the student's
 * own questions still outrank AI and remain fully available in
 * the bank/favorites. Rank is the primary sort inside
 * orderByBand (Fixação/Revisar/Desafie-se/Dia) and the simulado
 * priority.
 */
export function provenanceRank(question: PoolQuestion): 0 | 1 | 2 | 3 {
  switch (questionProvenanceTier(question)) {
    case "official":
      return 0;
    case "unofficial":
      return 1;
    case "own":
      return 2;
    case "ai":
      return 3;
  }
}

export function isAiQuestion(question: PoolQuestion): boolean {
  return provenanceRank(question) === 3;
}

export function isOfficialQuestion(question: PoolQuestion): boolean {
  return provenanceRank(question) === 0;
}

export function isUnofficialQuestion(question: PoolQuestion): boolean {
  return provenanceRank(question) === 1;
}

/**
 * Cross-source dedup of a draw pool: the same question banked
 * twice (official + unofficial/AI/manual copies) enters a session
 * once, keeping the best copy (official wins). Pool entries
 * without a prompt cannot be fingerprinted and pass through.
 */
export function dedupPool<T extends PoolQuestion>(
  pool: readonly T[],
): { pool: T[]; duplicatesRemoved: number; idRemap: ReadonlyMap<string, string> } {
  // Same id twice in one pool (seed + local merge, planned set,
  // group expansion) must never draw twice (audit 2026-12-24):
  // keep the best-provenance copy per id before fingerprint dedup.
  const byId = new Map<string, T>();
  let idDuplicatesRemoved = 0;
  for (const question of pool) {
    const existing = byId.get(question.id);
    if (!existing) {
      byId.set(question.id, question);
    } else {
      idDuplicatesRemoved += 1;
      if (provenanceRank(question) < provenanceRank(existing)) byId.set(question.id, question);
    }
  }
  const unique = [...byId.values()];
  const withPrompt = unique.filter((q) => q.prompt);
  const result = dedupeQuestions(withPrompt as (T & { prompt: string })[]);
  const keptIds = new Set(result.kept.map((q) => q.id));
  return {
    pool: unique.filter((q) => !q.prompt || keptIds.has(q.id)),
    duplicatesRemoved: result.duplicatesRemoved + idDuplicatesRemoved,
    // Removed copy id -> kept copy id, so wrong-before/recent
    // history recorded against a duplicate still applies.
    idRemap: new Map(result.removed.map((entry) => [entry.item.id, entry.kept.id])),
  };
}

/**
 * Structural drawable gate for automatic draws (audit 2026-12-24):
 * a banked/seed/imported row whose payload cannot be graded
 * fairly never enters a session — empty prompt, MC options
 * missing/empty/duplicated, correctIndex out of range, TF payload
 * not boolean, or an explicit broken figure reference (cleartext
 * http or .svg image, which the renderer cannot show) in the
 * prompt/options. Entries without prompt/payload (minimal pool
 * fixtures) pass: the gate only rejects what it can prove broken.
 * Figure *words* without an image are NOT rejected here — many
 * legitimate stems transcribe the table/graph data in text; the
 * provider gates own that judgment at ingestion.
 */
const BROKEN_IMAGE_REF =
  /!\[[^\]]*\]\(\s*<?(?:http:\/\/[^)\s>]+|https?:\/\/[^)\s>]+\.svg(?:[?#][^)\s>]*)?)>?\s*\)|\bhttp:\/\/[^\s<>"')\]]+\.(?:png|jpe?g|gif|webp|bmp|svg)(?:[?#][^\s<>"')\]]*)?|\bhttps?:\/\/[^\s<>"')\]]+\.svg(?:[?#][^\s<>"')\]]*)?/i;

/**
 * Support-text quarantine (Gabriel 2026-12-24): a banked row whose
 * stem points at a texto-base it does not carry ("De acordo com a
 * fábula," with no fable) never draws, whatever source saved it.
 * Mirrors the discovery missingContextReason base patterns; a
 * quoted passage in the stem is the base and exempts the row.
 */
const MISSING_BASE_REFERENCE =
  /\b(de acordo com|segundo|conforme|com base n[ao]s?|a partir d[ao]s?)\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|artigo|not[íi]cia|reportagem|entrevista|can[çc][aã]o|m[úu]sica|letra|narrativa|lenda|di[áa]logo|carta|passagem|excerto)\b|\b(desse|deste|nesse|neste|dessa|desta|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\b(aplica|aplique|refere|referem|relaciona|relacionam|interpreta|interpretem|analisa|analisem)\w*\s+(ao|a|o|do|da)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\binterpreta[çc][aã]o\s+(do|da|de)\s+(texto|trecho|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\bsobre\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto|poesia|resenha|obra)\b|\bainda sobre\b|\beu l[íi]rico\b|\b(primeiro|segundo|terceiro|[úu]ltimo)\s+(par[áa]grafo|verso|estrofe)\b|\b(verso|linha|estrofe)s?\s+\d+\b|\baccording to the (text|passage|author|poem|story|excerpt)\b|\b(in|from|of) the (text|passage)\b|\bmentioned in the text\b|\blines?\s+\d+\b|\bparagraphs?\s+\d+\b|\bsegún el texto\b|\bde acuerdo con el texto\b|\ben el texto\b|\bdans le texte\b|\bselon le texte\b|\ble texte\b|\bel autor\b|\btextos?\s+(acima|abaixo|desta prova|da prova)\b|\bqual dos textos\b|\b(palavras?|termos?|express[ãa]o|express[õo]es|trechos?|item|itens|voc[áa]bulos?)\s+(destacad\w+|sublinhad\w+|grifad\w+|em negrito)\b|\b(underlined|highlighted)\s+(words?|expressions?|terms?)\b|\b(o|a)\s+(autor|autora|narrador|narradora)\b|\bpersonagem (principal|central)\b|\b(t[íi]tulo|tema|assunto)\s+d[oa]\s+(texto|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|obra)\b|\b(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|passagem|excerto|poesia|resenha|obra)\s+(acima|abaixo)\b|\b(no|na|do|da|ao|esse|este|essa|esta|nesse|neste|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|passagem|excerto)\b/i;

export function hasMissingBaseText(prompt: string): boolean {
  if (/figura de linguagem/i.test(prompt)) return false;
  let quoted = 0;
  for (const match of prompt.matchAll(/[“"]([^“”"]{40,})[”"]/g)) {
    quoted += (match[1] ?? "").length;
    if (quoted >= 60) return false;
  }
  // "Texto 1/II" cited with no texto-base block in the stem.
  if (
    /\btextos?\s+(\d+|i{1,3}|iv|v|vi{1,3})\b/i.test(prompt) &&
    !/^\s*texto\s+(\d+|i{1,3}|iv|v)\s*[:.-]?\s*$/im.test(prompt)
  ) {
    return true;
  }
  if (prompt.length >= 350) return false;
  return MISSING_BASE_REFERENCE.test(prompt);
}

export function isDrawablePoolQuestion(question: PoolQuestion): boolean {
  if (question.prompt !== undefined && question.prompt.trim().length === 0) return false;
  if (question.prompt && hasMissingBaseText(question.prompt)) return false;
  // Exact figure quarantine (full-seed audit 2026-12-25): a saved
  // copy of a row whose required figure could not be rescued never
  // draws, even though the seed no longer ships it. The external id
  // travels in the saved explanation as `ref:<externalId>` (and in
  // virtual seed ids as `seed:<externalId>`). A renderable hosted
  // figure in the prompt exempts a later rescued copy.
  const externalId =
    question.explanation?.match(/(?:^|\n)ref:([^\n]+)/)?.[1]?.trim() ??
    (question.id.startsWith("seed:") ? question.id.slice("seed:".length) : null);
  if (externalId && SUBJECT_QUARANTINE_IDS.has(externalId)) return false;
  if (
    externalId &&
    FIGURE_QUARANTINE_IDS.has(externalId) &&
    !/https:\/\/[^\s"')\]]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^\s"')\]]*)?/i.test(
      question.prompt ?? "",
    )
  ) {
    return false;
  }
  const texts: string[] = question.prompt ? [question.prompt] : [];
  if (question.type === "multiple_choice" && question.payload) {
    const payload = question.payload as { options?: unknown; correctIndex?: unknown };
    if (!Array.isArray(payload.options)) return false;
    const options = payload.options;
    if (options.length < 2 || options.length > 10) return false;
    if (options.some((option) => typeof option !== "string" || option.trim().length === 0)) {
      return false;
    }
    if (
      !Number.isInteger(payload.correctIndex) ||
      (payload.correctIndex as number) < 0 ||
      (payload.correctIndex as number) >= options.length
    ) {
      return false;
    }
    const normalized = (options as string[]).map((option) => normalizeQuestionStem(option));
    const meaningful = normalized.filter((option) => option.length > 0);
    if (new Set(meaningful).size !== meaningful.length) return false;
    texts.push(...(options as string[]));
  }
  if (question.type === "true_false" && question.payload) {
    const payload = question.payload as { correct?: unknown };
    if (typeof payload.correct !== "boolean") return false;
  }
  return !texts.some((text) => BROKEN_IMAGE_REF.test(text));
}

/**
 * Final AI-share invariant for automatic Praticar sessions: at
 * most aiShareCap(target) AI questions, order preserved, excess
 * AI dropped (session starts partial/honest) instead of padding
 * beyond the cap when official fill could not replace them —
 * including already-banked AI and group-expansion arrivals.
 */
export function trimAiShare<T extends PoolQuestion>(
  questions: readonly T[],
  targetCount: number,
): T[] {
  const cap = aiShareCap(targetCount);
  let aiKept = 0;
  return questions.filter((question) => {
    if (!isAiQuestion(question)) return true;
    aiKept += 1;
    return aiKept <= cap;
  });
}

/**
 * Legacy AI questions banked before the distractor quality gate
 * (2026-12-23) that would fail it today draw after gate-passing
 * AI questions — deprioritized, never deleted: attempt history
 * and provenance stay, and a thin pool can still use them last.
 * Non-AI and non-MC questions are tier 0 (unaffected).
 */
export function weakAiDistractorTier(question: PoolQuestion): 0 | 1 {
  if (!isAiQuestion(question)) return 0;
  if (question.type !== "multiple_choice") return 0;
  const payload = question.payload as
    | { options?: string[]; correctIndex?: number | null; distractorNotes?: DistractorNote[] }
    | null
    | undefined;
  const options = payload?.options;
  const correctIndex = payload?.correctIndex;
  if (!options || correctIndex === undefined || correctIndex === null || !question.prompt) return 0;
  const quality = scoreDistractorQuality({
    prompt: question.prompt,
    options,
    correctIndex,
    distractorNotes: payload?.distractorNotes,
  });
  return quality.passed ? 0 : 1;
}

/**
 * Max AI-generated questions in one session: 10% of the target,
 * at least 1 (Dia 5→1, Fixação 10→1, Revisar 20→2, Simulado
 * 40→4 / 50→5 / 60→6). AI is a free plus and last resort, never
 * the bulk of a session; when official fill cannot replace the
 * excess, the session starts partial/honest instead of padding
 * with AI beyond the cap (new generation only — already-banked AI
 * beyond the cap triggers an official replacement fill).
 */
export function aiShareCap(targetCount: number): number {
  if (targetCount <= 0) return 0;
  return Math.max(1, Math.ceil(targetCount * 0.1));
}

/** How many NEW AI questions may still enter this session. */
export function aiFillAllowance(targetCount: number, aiAlreadyDrawn: number): number {
  return Math.max(0, aiShareCap(targetCount) - aiAlreadyDrawn);
}

export interface SessionComposition {
  officialCount: number;
  unofficialCount: number;
  aiCount: number;
  /** Own/manual bank questions. */
  otherCount: number;
  /** Official certo/errado (UnB/PAS UnB) inside officialCount. */
  certoErradoCount: number;
  /** Official questions admitted by a last-resort gate relaxation. */
  relaxedCount: number;
}

/** Official certo/errado item (UnB/PAS UnB true_false, capped fill). */
export function isCertoErradoQuestion(question: PoolQuestion): boolean {
  return (
    question.type === "true_false" &&
    provenanceRank(question) === 0 &&
    (question.banca === "UnB" ||
      question.banca === "PAS UnB" ||
      question.banca === "unb" ||
      question.banca === "pas_unb")
  );
}

/** Official question saved with the last-resort relaxation note. */
export function isRelaxedOfficialQuestion(question: PoolQuestion): boolean {
  return (
    provenanceRank(question) === 0 &&
    (question.explanation?.includes("incluída só como último recurso") ?? false)
  );
}

/**
 * Draw sub-rank inside the official tier: strict multiple-choice
 * first, then capped certo/errado, then last-resort relaxed rows —
 * all still official (before unofficial/own/AI), so a banked
 * certo/errado or relaxed question never displaces a strict
 * official multiple-choice question in a later local draw.
 */
export function officialSubRank(question: PoolQuestion): number {
  if (provenanceRank(question) !== 0) return 0;
  return (
    (isCertoErradoQuestion(question) ? 0.25 : 0) + (isRelaxedOfficialQuestion(question) ? 0.5 : 0)
  );
}

/** Honest provenance composition shown with the session. */
export function sessionComposition(questions: readonly PoolQuestion[]): SessionComposition {
  let officialCount = 0;
  let unofficialCount = 0;
  let aiCount = 0;
  let otherCount = 0;
  let certoErradoCount = 0;
  let relaxedCount = 0;
  for (const question of questions) {
    const rank = provenanceRank(question);
    if (rank === 0) officialCount += 1;
    else if (rank === 1) unofficialCount += 1;
    else if (rank === 3) aiCount += 1;
    else otherCount += 1;
    if (isCertoErradoQuestion(question)) certoErradoCount += 1;
    if (isRelaxedOfficialQuestion(question)) relaxedCount += 1;
  }
  return { officialCount, unofficialCount, aiCount, otherCount, certoErradoCount, relaxedCount };
}

function byDifficulty<T extends PoolQuestion>(pool: readonly T[]): Record<Difficulty, T[]> {
  return {
    easy: pool.filter((q) => q.difficulty === "easy"),
    medium: pool.filter((q) => q.difficulty === "medium"),
    hard: pool.filter((q) => q.difficulty === "hard"),
  };
}

/**
 * Take up to `quota` per difficulty from shuffled buckets. Shortfalls
 * substitute from the nearest easier bucket first, then harder —
 * except substitutions never exceed `hardCap` hard questions total
 * (Fixação/Dia guarantee). Returns picks grouped easy->hard.
 */
/** Slice 4 calibration: predicted success per question (Elo). */
export interface DrawCalibration<T extends PoolQuestion> {
  successScore?: ((question: T) => number) | undefined;
  /** Center of the mode's target success band. */
  bandCenter?: number | undefined;
  /**
   * Banca priority inside a provenance tier (vestibulinho Fixação:
   * 0 = institution's own, 1 = similar pool, 2 = other). Without
   * it the local redraw shuffled own and similar official
   * questions together, losing the fill assignment's own-first
   * order as soon as surplus was banked.
   */
  priorityOf?: ((question: T) => number) | undefined;
  /**
   * Attempt history (question id -> last answered-at epoch ms).
   * Unseen questions draw before seen ones inside a provenance
   * tier — fresh similar-pool questions beat repeating the thin
   * own pool, exactly as in the simulado draw — and seen ones
   * refill oldest-first. Seen questions are never excluded
   * outright: exclusion would break the fill guarantee on a
   * small bank, so they are the refill, not a dead end.
   */
  lastSeenAtById?: ReadonlyMap<string, number> | undefined;
}

/**
 * Order by provenance rank first (official before own-bank before
 * AI), then unseen-before-seen, banca priority (own before
 * similar), and closeness to the band center; seeded shuffle
 * breaks ties inside a rank so sessions still vary.
 */
function orderByBand<T extends PoolQuestion>(
  items: readonly T[],
  seed: string,
  calibration?: DrawCalibration<T>,
): T[] {
  const shuffled = shuffleSeeded(items, seed);
  const center = calibration?.bandCenter;
  const score = calibration?.successScore;
  const priorityOf = calibration?.priorityOf;
  const seenAtOf = (question: T): number | null =>
    calibration?.lastSeenAtById?.get(question.id) ?? null;
  return shuffled
    .map((question, index) => ({ question, index }))
    .sort((a, b) => {
      const rank =
        provenanceRank(a.question) +
        officialSubRank(a.question) -
        (provenanceRank(b.question) + officialSubRank(b.question));
      if (rank !== 0) return rank;
      const seenA = seenAtOf(a.question);
      const seenB = seenAtOf(b.question);
      const seenGroup = (seenA === null ? 0 : 1) - (seenB === null ? 0 : 1);
      if (seenGroup !== 0) return seenGroup;
      if (priorityOf) {
        const priority = priorityOf(a.question) - priorityOf(b.question);
        if (priority !== 0) return priority;
      }
      // Seen refill is oldest-first, never a reshuffle of the
      // most recent session — age beats band calibration here:
      // repeating yesterday's question at the perfect difficulty
      // is still repeating yesterday's question.
      if (seenA !== null && seenB !== null && seenA !== seenB) return seenA - seenB;
      const weakTier = weakAiDistractorTier(a.question) - weakAiDistractorTier(b.question);
      if (weakTier !== 0) return weakTier;
      if (score && center !== undefined) {
        const band = Math.abs(score(a.question) - center) - Math.abs(score(b.question) - center);
        if (band !== 0) return band;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.question);
}

/**
 * Re-key attempt/exposure history through dedupPool's id remap:
 * history recorded against a removed duplicate copy applies to
 * the kept copy, so dedup can never resurrect a seen question as
 * "fresh" under its surviving id. Newest timestamp wins.
 */
function remapLastSeenAt(
  idRemap: ReadonlyMap<string, string>,
  lastSeenAtById: ReadonlyMap<string, number> | undefined,
): ReadonlyMap<string, number> | undefined {
  if (!lastSeenAtById || idRemap.size === 0) return lastSeenAtById;
  const remapped = new Map<string, number>();
  for (const [id, seenAt] of lastSeenAtById) {
    const keptId = idRemap.get(id) ?? id;
    remapped.set(keptId, Math.max(remapped.get(keptId) ?? 0, seenAt));
  }
  return remapped;
}

function takeQuota<T extends PoolQuestion>(
  pool: readonly T[],
  quota: Record<Difficulty, number>,
  seed: string,
  hardCap: number,
  calibration?: DrawCalibration<T>,
): T[] {
  const buckets = byDifficulty(orderByBand(pool, seed, calibration));
  const taken = new Set<string>();
  const picks: Record<Difficulty, T[]> = { easy: [], medium: [], hard: [] };
  const order: Difficulty[] = ["easy", "medium", "hard"];
  for (const difficulty of order) {
    for (const question of buckets[difficulty]) {
      if (picks[difficulty].length >= quota[difficulty]) break;
      picks[difficulty].push(question);
      taken.add(question.id);
    }
  }
  // Substitute shortfalls, easiest available first, respecting hardCap.
  let total = picks.easy.length + picks.medium.length + picks.hard.length;
  const wanted = quota.easy + quota.medium + quota.hard;
  for (const difficulty of order) {
    if (total >= wanted) break;
    for (const question of buckets[difficulty]) {
      if (total >= wanted) break;
      if (taken.has(question.id)) continue;
      if (difficulty === "hard" && picks.hard.length >= hardCap) continue;
      picks[difficulty].push(question);
      taken.add(question.id);
      total += 1;
    }
  }
  return [...picks.easy, ...picks.medium, ...picks.hard];
}

/** Difficulty deficit of a draw vs a quota (for automatic fill). */
export function quotaDeficit<T extends { difficulty: Difficulty }>(
  drawn: readonly T[],
  quota: Record<Difficulty, number>,
): Record<Difficulty, number> {
  const have: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  for (const question of drawn) have[question.difficulty] += 1;
  return {
    easy: Math.max(0, quota.easy - have.easy),
    medium: Math.max(0, quota.medium - have.medium),
    hard: Math.max(0, quota.hard - have.hard),
  };
}

/* Mode draws ------------------------------------------------------------ */

/**
 * Fixação: one subject, easy->hard ladder, at most one hard question
 * (the last one). Partial when the subject pool is small.
 */
export interface FixationDrawOptions<T extends PoolQuestion> extends DrawCalibration<T> {
  /**
   * Slice 4 discrimination set (confusable types, alternating
   * order). Swapped in preserving the difficulty quota; never
   * first exposure — the caller only passes seen topics.
   */
  discriminationIds?: readonly string[] | undefined;
  /** Session size: 10 (mode) or 5 (Progresso corrective hero). */
  count?: number | undefined;
}

export function drawFixation<T extends PoolQuestion>(
  pool: readonly T[],
  subjectId: string,
  seed: string,
  options: FixationDrawOptions<T> = {},
): T[] {
  const deduped = dedupPool(pool.filter((q) => q.subjectId === subjectId));
  const scoped = deduped.pool;
  const picks = takeQuota(scoped, fixationQuotaFor(options.count ?? FIXATION_COUNT), seed, 1, {
    ...options,
    lastSeenAtById: remapLastSeenAt(deduped.idRemap, options.lastSeenAtById),
  });
  const discrimination = (options.discriminationIds ?? [])
    .map((id) => scoped.find((q) => q.id === id))
    .filter((q): q is T => Boolean(q));
  if (discrimination.length === 0) return picks;
  const discriminationSet = new Set(discrimination.map((q) => q.id));
  const result = [...picks];
  for (const question of discrimination.slice(0, 4)) {
    if (result.some((q) => q.id === question.id)) continue;
    // Replace a same-difficulty non-discrimination pick (from the
    // end) so Gabriel's quota + one-hard rule survive the swap.
    const index = [...result]
      .map((q, i) => ({ q, i }))
      .reverse()
      .find(({ q }) => q.difficulty === question.difficulty && !discriminationSet.has(q.id))?.i;
    if (index !== undefined) result[index] = question;
  }
  // Easy->hard ladder; discrimination items lead their difficulty
  // band in set order so confusable types sit side by side.
  const order = new Map(discrimination.map((q, i) => [q.id, i]));
  return result.sort(
    (a, b) =>
      DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty] ||
      (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99),
  );
}

export interface FixationTopUp<T extends PoolQuestion> {
  questions: T[];
  /** Extra hard questions admitted past Gabriel's one-hard rule. */
  difficultyRelaxedCount: number;
  /** Questions from adjacent subjects (labeled by subject name). */
  adjacentCount: number;
  /** Adjacent subject ids actually used, in adjacency order. */
  adjacentSubjectIds: string[];
}

/**
 * Final Fixação fill guarantee, applied ONLY after the extraction
 * chain (own banca -> similar official pool -> labeled AI last
 * resort) has run or cannot run (offline, data saver, budget
 * spent): a session that is still short tops up from the local
 * bank instead of starting partial while usable questions sit in
 * it. Order inside the top-up:
 * 1. same subject, difficulty relaxed — extra hard questions past
 *    the one-hard rule (the initial draw keeps that rule, so the
 *    fill chain still hunts easier official questions first;
 *    relaxation is the last resort, counted and labeled);
 * 2. adjacent subjects in the caller's adjacency order, easier
 *    difficulties first, deduped by id and stem against the
 *    session (a question banked under two subjects never repeats).
 * Partial remains possible only when subject + adjacent local
 * pools are genuinely exhausted. Pure; input untouched.
 */
export function topUpFixation<T extends PoolQuestion>(
  drawn: readonly T[],
  pool: readonly T[],
  subjectId: string,
  adjacentSubjectIds: readonly string[],
  seed: string,
  options: DrawCalibration<T> & { count?: number | undefined } = {},
): FixationTopUp<T> {
  const target = options.count === FIXATION_SHORT_COUNT ? FIXATION_SHORT_COUNT : FIXATION_COUNT;
  const questions = [...drawn].slice(0, target);
  let difficultyRelaxedCount = 0;
  let adjacentCount = 0;
  const usedAdjacent: string[] = [];
  if (questions.length >= target) {
    return { questions, difficultyRelaxedCount, adjacentCount, adjacentSubjectIds: usedAdjacent };
  }
  const takenIds = new Set(questions.map((q) => q.id));
  const takenStems = new Set(
    questions.map((q) => (q.prompt ? questionStemKey(q.prompt) : "")).filter(Boolean),
  );
  const isTaken = (q: T): boolean =>
    takenIds.has(q.id) || (q.prompt ? takenStems.has(questionStemKey(q.prompt)) : false);
  const take = (question: T) => {
    questions.push(question);
    takenIds.add(question.id);
    if (question.prompt) takenStems.add(questionStemKey(question.prompt));
  };

  // 1) Same subject, difficulty relaxed. Only hard questions can
  // remain here in practice (the quota draw substitutes easy/
  // medium freely), but take any difficulty the draw left behind
  // (e.g. group-expansion trimming) before reaching adjacency.
  const sameDeduped = dedupPool(pool.filter((q) => q.subjectId === subjectId));
  const sameSubject = sameDeduped.pool.filter((q) => !isTaken(q));
  const hardAlready = questions.filter((q) => q.difficulty === "hard").length;
  for (const question of orderByBand(sameSubject, `${seed}:topup-subject`, {
    ...options,
    lastSeenAtById: remapLastSeenAt(sameDeduped.idRemap, options.lastSeenAtById),
  })) {
    if (questions.length >= target) break;
    if (question.difficulty === "hard" && hardAlready + difficultyRelaxedCount >= 1) {
      difficultyRelaxedCount += 1;
    }
    take(question);
  }

  // 2) Adjacent subjects, nearest first; inside each, easier
  // difficulties lead so the ladder shape survives.
  for (const adjacentId of adjacentSubjectIds) {
    if (questions.length >= target) break;
    if (adjacentId === subjectId) continue;
    const adjacentDeduped = dedupPool(pool.filter((q) => q.subjectId === adjacentId));
    const adjacent = adjacentDeduped.pool.filter((q) => !isTaken(q));
    const adjacentSeen = remapLastSeenAt(adjacentDeduped.idRemap, options.lastSeenAtById);
    // Unseen adjacent questions before seen ones (oldest-seen
    // refill), easier difficulties first inside each group so the
    // ladder shape survives; the final sort re-ladders anyway.
    const ordered = orderByBand(adjacent, `${seed}:topup-${adjacentId}`, {
      ...options,
      lastSeenAtById: adjacentSeen,
    }).sort((a, b) => {
      const seenGroup = (adjacentSeen?.has(a.id) ? 1 : 0) - (adjacentSeen?.has(b.id) ? 1 : 0);
      return seenGroup || DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty];
    });
    let usedHere = 0;
    for (const question of ordered) {
      if (questions.length >= target) break;
      if (isTaken(question)) continue;
      take(question);
      adjacentCount += 1;
      usedHere += 1;
    }
    if (usedHere > 0) usedAdjacent.push(adjacentId);
  }

  // Easy->hard ladder over the completed session.
  questions.sort((a, b) => DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty]);
  return { questions, difficultyRelaxedCount, adjacentCount, adjacentSubjectIds: usedAdjacent };
}

/**
 * How many local questions a Fixação top-up could still add
 * (same-subject relaxed + adjacent), capped at the open slots.
 * The service checks this before the AI leg: when the local bank
 * can already complete the session, AI must not run at all.
 */
export function fixationTopUpAvailable<T extends PoolQuestion>(
  drawn: readonly T[],
  pool: readonly T[],
  subjectId: string,
  adjacentSubjectIds: readonly string[],
  count?: number,
): number {
  const target = count === FIXATION_SHORT_COUNT ? FIXATION_SHORT_COUNT : FIXATION_COUNT;
  const missing = Math.max(0, target - drawn.length);
  if (missing === 0) return 0;
  const probe = topUpFixation(drawn, pool, subjectId, adjacentSubjectIds, "topup-probe", {
    count: target,
  });
  return Math.min(missing, probe.questions.length - drawn.length);
}

export interface ReviewDrawOptions<
  T extends PoolQuestion = PoolQuestion,
> extends DrawCalibration<T> {
  /** Subjects the student has already seen (modules/attempts/etc.). */
  seenSubjectIds: ReadonlySet<string>;
  /** Question ids answered wrong before (spaced return priority). */
  wrongBeforeIds?: ReadonlySet<string>;
  /** Recently answered ids, deprioritized so review stays fresh. */
  recentIds?: ReadonlySet<string>;
  cap?: number;
  /** Max due wrong returns in one session (R1.3, default 6). */
  wrongCap?: number;
  /**
   * Slice 4 ordered priorities after wrong returns: pretest
   * variants due back + prerequisite-remediation easy questions.
   */
  priorityIds?: readonly string[] | undefined;
  /**
   * Slice 4 discrimination set (confusable types alternating).
   * Placed right after due wrong returns; seen topics only.
   */
  discriminationIds?: readonly string[] | undefined;
}

/**
 * Revisar conteúdos: only seen subjects, at most `cap` (20), varied
 * across subjects (round-robin). Inside each subject the tiers
 * are: due wrong returns (intentional spaced return), unseen
 * questions, seen-but-not-recent (oldest first), recent last.
 * Difficulty mix comes from interleaving easy/medium/hard inside
 * each tier, so a seen easy question never jumps ahead of an
 * unseen medium one just to keep the interleave shape.
 */
export function drawReview<T extends PoolQuestion>(
  pool: readonly T[],
  options: ReviewDrawOptions<T>,
  seed: string,
): T[] {
  const cap = Math.min(options.cap ?? REVIEW_MAX, REVIEW_MAX);
  const deduped = dedupPool(pool.filter((q) => options.seenSubjectIds.has(q.subjectId)));
  const remapIds = (ids: ReadonlySet<string> | undefined): ReadonlySet<string> =>
    new Set([...(ids ?? [])].map((id) => deduped.idRemap.get(id) ?? id));
  const wrong = remapIds(options.wrongBeforeIds);
  const recent = remapIds(options.recentIds);
  const scoped = deduped.pool;
  const lastSeenAtById = remapLastSeenAt(deduped.idRemap, options.lastSeenAtById);
  // Due wrong returns lead (spaced return is the point of the
  // mode); then unseen; then seen oldest-first; recent last.
  const priority = (q: T): number =>
    wrong.has(q.id) ? 0 : recent.has(q.id) ? 3 : lastSeenAtById?.has(q.id) ? 2 : 1;

  const bySubject = new Map<string, T[]>();
  for (const question of orderByBand(scoped, seed, { ...options, lastSeenAtById })) {
    const list = bySubject.get(question.subjectId) ?? [];
    list.push(question);
    bySubject.set(question.subjectId, list);
  }
  // Inside a subject: tier by tier, difficulty interleaved within
  // each tier so a subject does not dump only hards — and a seen
  // question never enters while an unseen one waits in the same
  // subject list.
  for (const [subjectId, list] of bySubject) {
    const interleaved: T[] = [];
    for (const tier of [0, 1, 2, 3]) {
      const tierItems = list.filter((q) => priority(q) === tier);
      const buckets = byDifficulty(tierItems);
      let added = true;
      while (added) {
        added = false;
        for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
          const next = buckets[difficulty].shift();
          if (next) {
            interleaved.push(next);
            added = true;
          }
        }
      }
    }
    bySubject.set(subjectId, interleaved);
  }

  const subjectOrder = shuffleSeeded([...bySubject.keys()], `${seed}:subjects`);
  const wrongCap = options.wrongCap ?? 6;
  const out: T[] = [];
  let wrongTaken = 0;
  let progressed = true;
  while (out.length < cap && progressed) {
    progressed = false;
    for (const subjectId of subjectOrder) {
      if (out.length >= cap) break;
      const list = bySubject.get(subjectId) ?? [];
      // Cap due wrong returns per session (R1.3): once the cap is
      // hit, skip remaining wrongs and take the next fresh question.
      const index = list.findIndex(
        (question) => !(wrong.has(question.id) && wrongTaken >= wrongCap),
      );
      if (index === -1) continue;
      const [next] = list.splice(index, 1);
      if (!next) continue;
      if (wrong.has(next.id)) wrongTaken += 1;
      out.push(next);
      progressed = true;
    }
  }
  // Slice 4: discrimination set + ordered priorities lead the
  // session after due wrong returns, replacing fresh picks so the
  // cap and wrong-return cap both survive.
  const injectIds = [
    ...(options.discriminationIds ?? []).slice(0, 6),
    ...(options.priorityIds ?? []).slice(0, 4),
  ].map((id) => deduped.idRemap.get(id) ?? id);
  if (injectIds.length === 0) return out;
  const scopedById = new Map(scoped.map((q) => [q.id, q]));
  const injected = injectIds
    .map((id) => scopedById.get(id))
    .filter((q): q is T => Boolean(q))
    .filter((q, index, list) => list.findIndex((entry) => entry.id === q.id) === index);
  if (injected.length === 0) return out;
  const injectedIds = new Set(injected.map((q) => q.id));
  const wrongPicks = out.filter((q) => wrong.has(q.id) && !injectedIds.has(q.id));
  const rest = out.filter((q) => !wrong.has(q.id) && !injectedIds.has(q.id));
  return [...wrongPicks, ...injected, ...rest].slice(0, cap);
}

/**
 * Desafie-se: hard questions only, restricted to the chosen module
 * (the module topic plus its subtopics, resolved by the caller).
 */
export function drawChallenge<T extends PoolQuestion>(
  pool: readonly T[],
  topicIds: ReadonlySet<string>,
  count: number,
  seed: string,
  calibration: DrawCalibration<T> = {},
): T[] {
  const deduped = dedupPool(
    pool.filter(
      (q) =>
        q.difficulty === "hard" &&
        q.topicId !== null &&
        topicIds.has(q.topicId) &&
        q.aiProvider !== STARTER_AI_PROVIDER,
    ),
  );
  return orderByBand(deduped.pool, seed, {
    ...calibration,
    lastSeenAtById: remapLastSeenAt(deduped.idRemap, calibration.lastSeenAtById),
  }).slice(0, count);
}

/** Exam-like difficulty quota for a simulado of `count` questions. */
export function simuladoQuota(count: number): Record<Difficulty, number> {
  const easy = Math.round(count * 0.3);
  const hard = Math.round(count * 0.2);
  return { easy, medium: count - easy - hard, hard };
}

/**
 * Simulado: proportional mix across the track subjects (equal share,
 * remainder to the earliest subjects in track order), exam-like
 * difficulty distribution overall. Subjects with small pools give
 * their unused share to the others so the total still fills when the
 * combined pool allows it.
 */
export interface SimuladoDrawOptions<T extends PoolQuestion> {
  /**
   * Slice 8 vestibulinho format: exact objective questions per
   * profile subject id (the institution's distribution). Subjects
   * missing from the map get no guaranteed share; unused share
   * still redistributes so the simulado fills when possible.
   */
  subjectCaps?: ReadonlyMap<string, number> | undefined;
  /**
   * Lower wins inside each subject (0 = institution's own banca,
   * 1 = similar pool, 2 = other). Seeded order breaks ties.
   */
  priorityOf?: ((question: T) => number) | undefined;
  /**
   * Attempt history: question id -> last answered-at (epoch ms).
   * Unseen questions draw first (own banca before similar pool);
   * already-seen ones are refill only, oldest-seen first, so a
   * repeat simulado does not reshuffle the same exam while fresh
   * questions exist anywhere in the pool. A seen stem marks every
   * banked copy of that stem as seen.
   */
  lastSeenAtById?: ReadonlyMap<string, number> | undefined;
}

/**
 * Draw without replacement, deterministic for a given seed:
 * 1. the pool is deduped by id AND normalized stem (best copy kept:
 *    unseen, then lowest priority tier, then seeded order), so no
 *    question repeats inside one simulado however it was banked;
 * 2. inside each subject the order is unseen own-banca, unseen
 *    similar, unseen other, then seen in the same tier order,
 *    oldest-seen first — fresh similar-pool questions (labeled as
 *    such by the caller) beat repeating the thin own pool;
 * 3. subject caps (vestibulinho distribution) fill round-robin,
 *    preferring under-quota difficulties inside the best tier;
 * 4. unused share redistributes in the same freshness/tier order,
 *    and seen questions refill only when unseen ones cannot fill
 *    the format — the exam still reaches its full count whenever
 *    the combined pool allows it.
 */
export function drawSimulado<T extends PoolQuestion>(
  pool: readonly T[],
  trackSubjectIds: readonly string[],
  count: number,
  seed: string,
  options: SimuladoDrawOptions<T> = {},
): T[] {
  const inTrack = new Set(trackSubjectIds);
  // Primeira vitória warm-up questions are not exam material:
  // they never enter a simulado, even as easy-quota filler.
  const scoped = dedupPool(
    pool.filter((q) => inTrack.has(q.subjectId) && q.aiProvider !== STARTER_AI_PROVIDER),
  ).pool;
  if (scoped.length === 0 || trackSubjectIds.length === 0 || count <= 0) return [];

  const priorityOf = options.priorityOf ?? (() => 0);
  const stemOf = (q: T): string | null => (q.prompt ? questionStemKey(q.prompt) || null : null);
  // Seen-ness is per stem, not per row: answering one banked copy
  // means the student has seen every copy of that question.
  const seenAtByStem = new Map<string, number>();
  for (const question of scoped) {
    const seenAt = options.lastSeenAtById?.get(question.id);
    const stem = stemOf(question);
    if (seenAt !== undefined && stem) {
      seenAtByStem.set(stem, Math.max(seenAtByStem.get(stem) ?? 0, seenAt));
    }
  }
  const seenAtOf = (q: T): number | null => {
    const byId = options.lastSeenAtById?.get(q.id);
    const stem = stemOf(q);
    const byStem = stem ? seenAtByStem.get(stem) : undefined;
    if (byId === undefined && byStem === undefined) return null;
    return Math.max(byId ?? 0, byStem ?? 0);
  };
  // Freshness group first, banca tier second, oldest-seen third.
  const rankOf = (q: T): [number, number, number] => {
    const seenAt = seenAtOf(q);
    return [seenAt === null ? 0 : 1, priorityOf(q), seenAt ?? 0];
  };
  const compareRank = (a: T, b: T): number => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2];
  };

  // Dedup by id + stem over the seeded order, keeping the best copy.
  const shuffled = shuffleSeeded(scoped, seed);
  const bestByKey = new Map<string, T>();
  for (const question of shuffled) {
    const keys = [`id:${question.id}`];
    const stem = stemOf(question);
    if (stem) keys.push(`stem:${stem}`);
    const existing = keys.map((key) => bestByKey.get(key)).find(Boolean);
    if (!existing) {
      for (const key of keys) bestByKey.set(key, question);
    } else if (existing !== question && compareRank(question, existing) < 0) {
      for (const [key, value] of bestByKey) {
        if (value === existing) bestByKey.set(key, question);
      }
      for (const key of keys) bestByKey.set(key, question);
    }
  }
  const kept = new Set(bestByKey.values());
  const emitted = new Set<T>();
  const deduped = shuffled.filter((q) => {
    if (!kept.has(q) || emitted.has(q)) return false;
    emitted.add(q);
    return true;
  });

  const quota = simuladoQuota(count);
  const bySubject = new Map<string, T[]>();
  for (const subjectId of trackSubjectIds) bySubject.set(subjectId, []);
  for (const question of deduped) bySubject.get(question.subjectId)?.push(question);
  for (const list of bySubject.values()) {
    // Stable sort: freshness/tier/age order, seeded order inside.
    list.sort(compareRank);
  }

  const share = Math.floor(count / trackSubjectIds.length);
  const remainder = count - share * trackSubjectIds.length;
  const caps = new Map<string, number>();
  trackSubjectIds.forEach((subjectId, index) => {
    caps.set(subjectId, options.subjectCaps?.get(subjectId) ?? share + (index < remainder ? 1 : 0));
  });

  const takenIds = new Set<string>();
  const takenStems = new Set<string>();
  const picks: T[] = [];
  const have: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const isTaken = (q: T): boolean => {
    const stem = stemOf(q);
    return takenIds.has(q.id) || (stem !== null && takenStems.has(stem));
  };
  const take = (question: T) => {
    takenIds.add(question.id);
    const stem = stemOf(question);
    if (stem) takenStems.add(stem);
    picks.push(question);
    have[question.difficulty] += 1;
  };
  /** Best freshness/tier group first; under-quota difficulty inside it. */
  const pickFrom = (candidates: readonly T[]): T | null => {
    const available = candidates.filter((q) => !isTaken(q));
    if (available.length === 0) return null;
    const best = rankOf(available[0]!);
    const tier = available.filter((q) => {
      const rank = rankOf(q);
      return rank[0] === best[0] && rank[1] === best[1];
    });
    return tier.find((q) => have[q.difficulty] < quota[q.difficulty]) ?? tier[0]!;
  };

  // Round-robin across subjects until every subject hits its cap.
  // Candidates are pre-sorted, so a subject reaches its seen refill
  // only after its unseen own/similar/other questions are used.
  let progressed = true;
  while (picks.length < count && progressed) {
    progressed = false;
    for (const subjectId of trackSubjectIds) {
      if (picks.length >= count) break;
      const subjectPicks = picks.filter((q) => q.subjectId === subjectId).length;
      if (subjectPicks >= (caps.get(subjectId) ?? 0)) continue;
      const preferred = pickFrom(bySubject.get(subjectId) ?? []);
      if (!preferred) continue;
      take(preferred);
      progressed = true;
    }
  }
  // Redistribute unused share from any track subject, same order.
  if (picks.length < count) {
    const rest = deduped.filter((q) => !isTaken(q)).sort(compareRank);
    while (picks.length < count) {
      const preferred = pickFrom(rest);
      if (!preferred) break;
      take(preferred);
    }
  }
  // Exam order: subjects interleaved as drawn is fine; keep stable.
  return picks;
}

/**
 * Final guard for a prepared simulado (e.g. after base-text group
 * expansion, which can pull in extra pool rows): drop repeats by
 * id and by cross-source fingerprint/near-duplicate, never exceed
 * the format count (ETEC stays 50). When a later copy is a better
 * tier (official over unofficial/AI), it replaces the kept copy
 * in place — official wins without changing the exam shape.
 * Pure; input untouched.
 */
export function dedupSimuladoQuestionsWithReport<T extends PoolQuestion>(
  questions: readonly T[],
  count: number,
): { questions: T[]; duplicatesRemoved: number } {
  const out: T[] = [];
  const seenIds = new Set<string>();
  let duplicatesRemoved = 0;
  for (const question of questions) {
    if (seenIds.has(question.id)) {
      duplicatesRemoved += 1;
      continue;
    }
    const prompt = question.prompt;
    const duplicateIndex = prompt
      ? out.findIndex(
          (kept) =>
            kept.prompt &&
            areDuplicateQuestions({ ...kept, prompt: kept.prompt }, { ...question, prompt })
              .duplicate,
        )
      : -1;
    if (duplicateIndex >= 0) {
      duplicatesRemoved += 1;
      const kept = out[duplicateIndex] as T;
      if (provenanceRank(question) < provenanceRank(kept)) {
        seenIds.delete(kept.id);
        seenIds.add(question.id);
        out[duplicateIndex] = question;
      }
      continue;
    }
    if (out.length >= count) continue;
    seenIds.add(question.id);
    out.push(question);
  }
  return { questions: out, duplicatesRemoved };
}

export function dedupSimuladoQuestions<T extends PoolQuestion>(
  questions: readonly T[],
  count: number,
): T[] {
  return dedupSimuladoQuestionsWithReport(questions, count).questions;
}

/* Questões do dia + streak ---------------------------------------------- */

/** Local calendar date key "YYYY-MM-DD" (device timezone). */
export function dateKeyOf(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Shift a date key by whole days (UTC-noon arithmetic, DST-safe). */
export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface DailyRecord {
  dateKey: string;
  questionIds: string[];
  completedAt: string | null;
  correct: number;
  total: number;
}

export type DailyRecords = Record<string, DailyRecord>;

/**
 * Questões do dia draw: 4 easy + 1 medium from seen subjects
 * (fallback subjects when nothing seen yet — caller decides),
 * deterministic for (profile, date): the same five all day, a new
 * set tomorrow. Subject variety preferred via round-robin buckets.
 */
export function drawDaily<T extends PoolQuestion>(
  pool: readonly T[],
  subjectIds: ReadonlySet<string>,
  dateKey: string,
  profileSeed: string,
  calibration: DrawCalibration<T> = {},
): T[] {
  const deduped = dedupPool(pool.filter((q) => subjectIds.has(q.subjectId)));
  const seed = `daily:${profileSeed}:${dateKey}`;
  const shuffled = orderByBand(deduped.pool, seed, {
    ...calibration,
    lastSeenAtById: remapLastSeenAt(deduped.idRemap, calibration.lastSeenAtById),
  });
  // Prefer subject variety: stable-sort by how many already picked
  // from that subject is complex; instead bucket-shuffle then take
  // quota with a variety pass first.
  const picks: T[] = [];
  const taken = new Set<string>();
  const quotaLeft = { ...DAILY_QUOTA };
  const usedSubjects = new Set<string>();
  for (const pass of [0, 1]) {
    for (const question of shuffled) {
      if (taken.has(question.id)) continue;
      if (quotaLeft[question.difficulty] <= 0) continue;
      if (pass === 0 && usedSubjects.has(question.subjectId)) continue;
      picks.push(question);
      taken.add(question.id);
      usedSubjects.add(question.subjectId);
      quotaLeft[question.difficulty] -= 1;
    }
  }
  if (picks.length < 5) {
    // Substitute missing slots (never hard): medium for easy or the
    // reverse, so the day still offers five when the pool allows.
    for (const question of shuffled) {
      if (picks.length >= 5) break;
      if (taken.has(question.id) || question.difficulty === "hard") continue;
      picks.push(question);
      taken.add(question.id);
    }
  }
  // Easy first, the medium last (warm-up shape of the day).
  return picks.sort((a, b) => DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty]);
}

/**
 * Current streak: consecutive completed days ending today, or ending
 * yesterday when today is not done yet (streak still alive).
 */
export function currentStreak(records: DailyRecords, todayKey: string): number {
  let cursor = records[todayKey]?.completedAt ? todayKey : shiftDateKey(todayKey, -1);
  let streak = 0;
  while (records[cursor]?.completedAt) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

/** Record today's completion (idempotent per day) and new streak. */
export function completeDaily(
  records: DailyRecords,
  input: { dateKey: string; questionIds: string[]; correct: number; completedAt: string },
): { records: DailyRecords; streak: number; alreadyDone: boolean } {
  const existing = records[input.dateKey];
  const alreadyDone = Boolean(existing?.completedAt);
  const next: DailyRecords = {
    ...records,
    [input.dateKey]: {
      dateKey: input.dateKey,
      questionIds: input.questionIds,
      completedAt: existing?.completedAt ?? input.completedAt,
      correct: alreadyDone ? (existing?.correct ?? input.correct) : input.correct,
      total: input.questionIds.length,
    },
  };
  return { records: next, streak: currentStreak(next, input.dateKey), alreadyDone };
}

/* Exposure registry (repetition fix, part A) ------------------------------
 * Attempt history only records questions the student ANSWERED.
 * A prepared session the student opened and left (or a simulado
 * abandoned mid-way) left no trace, so the next draw could serve
 * the same questions again as if fresh. The exposure registry
 * closes that hole: the service records every prepared session's
 * questions (all five modes) at hand-off time, and the draw
 * history is attempts ∪ exposures ∪ planned daily sets.
 *
 * Storage (service-owned): one JSON value per profile in the
 * existing device-local `schema_meta` table — no DB schema or
 * .studyprofile format change, never exported. Answered history
 * already travels in the profile as attempt entities, so an
 * imported profile keeps its answered-question novelty; only
 * shown-but-unanswered exposure is device-local, like the daily
 * streak records beside it.
 *
 * Entries are keyed by question id AND by a hash of the
 * normalized stem, so a duplicate copy banked later under a new
 * id (or the same seed question re-saved after deletion) is
 * still recognized as seen. A hash collision can only
 * deprioritize a fresh question into the oldest-first refill —
 * it can never exclude a question or leak an answer. */

export interface QuestionExposureRegistry {
  version: 1;
  /** Question id -> last exposed-at (epoch ms). */
  byQuestionId: Record<string, number>;
  /** Stem hash -> last exposed-at (epoch ms). */
  byStemHash: Record<string, number>;
}

export const EMPTY_EXPOSURE_REGISTRY: QuestionExposureRegistry = {
  version: 1,
  byQuestionId: {},
  byStemHash: {},
};

/**
 * Cap per map. Answered questions stay covered forever by attempt
 * history, so the registry only needs to remember recent
 * shown-but-unanswered exposure; oldest entries drop first.
 */
export const EXPOSURE_REGISTRY_CAP = 4000;

/** cyrb53-style double hash of an already-normalized stem key. */
export function stemExposureHash(stemKey: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < stemKey.length; i++) {
    const ch = stemKey.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}.${(h1 >>> 0).toString(36)}`;
}

/** Exposure hash for a raw prompt (normalized stem identity). */
export function questionStemExposureHash(prompt: string): string {
  return stemExposureHash(questionStemKey(prompt));
}

function validExposureMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key && typeof entry === "number" && Number.isFinite(entry) && entry > 0) {
      out[key] = entry;
    }
  }
  return out;
}

/** Parse a stored registry (JSON string or object); junk -> empty. */
export function parseQuestionExposureRegistry(raw: unknown): QuestionExposureRegistry {
  let value: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return { ...EMPTY_EXPOSURE_REGISTRY };
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return { ...EMPTY_EXPOSURE_REGISTRY };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...EMPTY_EXPOSURE_REGISTRY };
  }
  const record = value as Record<string, unknown>;
  return {
    version: 1,
    byQuestionId: validExposureMap(record.byQuestionId),
    byStemHash: validExposureMap(record.byStemHash),
  };
}

function trimExposureMap(map: Record<string, number>, cap: number): Record<string, number> {
  const entries = Object.entries(map);
  if (entries.length <= cap) return map;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, Math.max(0, cap)));
}

/**
 * Record one prepared session's questions as exposed at
 * `exposedAtMs`. Pure: returns a new registry, input untouched.
 * Re-exposure refreshes the timestamp (the question was seen
 * again, so it refills last, not first).
 */
export function recordQuestionExposures(
  registry: QuestionExposureRegistry,
  questions: readonly { id: string; prompt?: string }[],
  exposedAtMs: number,
  cap: number = EXPOSURE_REGISTRY_CAP,
): QuestionExposureRegistry {
  if (!Number.isFinite(exposedAtMs) || exposedAtMs <= 0 || questions.length === 0) {
    return registry;
  }
  const byQuestionId = { ...registry.byQuestionId };
  const byStemHash = { ...registry.byStemHash };
  for (const question of questions) {
    if (!question.id) continue;
    byQuestionId[question.id] = Math.max(byQuestionId[question.id] ?? 0, exposedAtMs);
    if (question.prompt) {
      const hash = questionStemExposureHash(question.prompt);
      byStemHash[hash] = Math.max(byStemHash[hash] ?? 0, exposedAtMs);
    }
  }
  return {
    version: 1,
    byQuestionId: trimExposureMap(byQuestionId, cap),
    byStemHash: trimExposureMap(byStemHash, cap),
  };
}

/**
 * Last-seen map for a pool from the registry alone: a question
 * counts as seen when its id was exposed OR any exposed stem
 * matches its normalized stem (duplicate copy under a new id).
 * `stemKeyOf` lets the service cache stem normalization across
 * loads instead of re-normalizing the whole bank every focus.
 */
export function exposureLastSeenAtById(
  registry: QuestionExposureRegistry,
  questions: readonly { id: string; prompt?: string }[],
  stemKeyOf: (question: { id: string; prompt?: string }) => string | null = (question) =>
    question.prompt ? questionStemKey(question.prompt) : null,
): Map<string, number> {
  const out = new Map<string, number>();
  const hasStemEntries = Object.keys(registry.byStemHash).length > 0;
  for (const question of questions) {
    let seenAt = registry.byQuestionId[question.id] ?? 0;
    if (hasStemEntries) {
      const stemKey = stemKeyOf(question);
      if (stemKey) {
        seenAt = Math.max(seenAt, registry.byStemHash[stemExposureHash(stemKey)] ?? 0);
      }
    }
    if (seenAt > 0) out.set(question.id, seenAt);
  }
  return out;
}

/** Union of last-seen sources; newest timestamp per question wins. */
export function mergeLastSeenAt(
  ...sources: readonly ReadonlyMap<string, number>[]
): Map<string, number> {
  const out = new Map<string, number>();
  for (const source of sources) {
    for (const [id, seenAt] of source) {
      if (Number.isFinite(seenAt) && seenAt > (out.get(id) ?? 0)) out.set(id, seenAt);
    }
  }
  return out;
}

/**
 * Drawn questions that repeat history without an intentional
 * reason: seen (answered or exposed) and not in `exemptIds`
 * (due wrong returns, discrimination/priority sets). A non-empty
 * result is the novelty fill trigger — the fill chain hunts
 * fresh replacements through the same official-first,
 * track-restricted sources as a shortfall fill, and the seen
 * questions remain the oldest-first refill when no fresh source
 * can replace them.
 */
export function noveltyRepeats<T extends { id: string }>(
  drawn: readonly T[],
  seenIds: ReadonlySet<string>,
  exemptIds: ReadonlySet<string> = new Set(),
): T[] {
  return drawn.filter((question) => seenIds.has(question.id) && !exemptIds.has(question.id));
}

/* Answer hiding / session feedback --------------------------------------- */

/**
 * What a session may render before answering: prompt + options only.
 * No correctIndex, no expected answer, no accepted answers, no
 * explanation — the gabarito exists only in the full Question, which
 * the UI reveals after the answer is confirmed (or, in Simulado,
 * after finishing). Matching right sides are shown scrambled by the
 * answer input; the pairing itself is the answer and stays hidden.
 */
export interface PublicQuestionView {
  id: string;
  subjectId: string;
  topicId: string | null;
  difficulty: Difficulty;
  type: Question["type"];
  prompt: string;
  options: string[];
}

export function publicQuestionView(question: Question): PublicQuestionView {
  const options =
    question.type === "multiple_choice"
      ? [...question.payload.options]
      : question.type === "matching"
        ? question.payload.pairs.map((pair) => pair.right)
        : [];
  return {
    id: question.id,
    subjectId: question.subjectId,
    topicId: question.topicId,
    difficulty: question.difficulty,
    type: question.type,
    prompt: question.prompt,
    options,
  };
}

/**
 * Feedback timing per mode (documented decision): immediate in
 * Fixação/Revisar/Desafie-se/Questões do dia; Simulado is exam-like —
 * feedback and gabarito only after finishing the whole session.
 */
export function feedbackTiming(mode: PracticeMode): "immediate" | "atEnd" {
  return mode === "simulado" ? "atEnd" : "immediate";
}

export function isFeedbackVisible(
  mode: PracticeMode,
  answered: boolean,
  finished: boolean,
): boolean {
  if (finished) return true;
  return answered && feedbackTiming(mode) === "immediate";
}

/* Results ------------------------------------------------------------------ */

export interface SessionAnswerResult {
  questionId: string;
  subjectId: string;
  topicId: string | null;
  isCorrect: boolean | null;
  score: number | null;
  /** Officially annulled slot: excluded from every denominator. */
  annulled?: boolean;
}

export interface WeakArea {
  subjectId: string;
  topicId: string | null;
  wrong: number;
  total: number;
}

/** Weakest subjects/modules of a session (most wrong first). */
export function weakAreas(results: readonly SessionAnswerResult[], cap = 3): WeakArea[] {
  const byKey = new Map<string, WeakArea>();
  for (const result of results) {
    if (result.annulled) continue;
    const key = `${result.subjectId}:${result.topicId ?? ""}`;
    const entry = byKey.get(key) ?? {
      subjectId: result.subjectId,
      topicId: result.topicId,
      wrong: 0,
      total: 0,
    };
    entry.total += 1;
    if (result.isCorrect !== true) entry.wrong += 1;
    byKey.set(key, entry);
  }
  return [...byKey.values()]
    .filter((entry) => entry.wrong > 0)
    .sort((a, b) => b.wrong - a.wrong || b.total - a.total)
    .slice(0, cap);
}

export function sessionSummary(results: readonly SessionAnswerResult[]): {
  total: number;
  correct: number;
  wrong: number;
  score: number;
} {
  // Annulled past-exam slots are excluded from the denominator
  // (explicitly labeled in the result): score-equivalent to
  // crediting everyone, without a synthetic attempt.
  const gradeable = results.filter((r) => !r.annulled);
  const total = gradeable.length;
  const correct = gradeable.filter((r) => r.isCorrect === true).length;
  const score = total === 0 ? 0 : gradeable.reduce((sum, r) => sum + (r.score ?? 0), 0) / total;
  return { total, correct, wrong: total - correct, score };
}

/**
 * Foto de questão B: "Praticar agora" starts the Fixação session
 * with the just-saved photo question. Pin it first without
 * growing the session: already drawn → moved to the front;
 * absent → inserted at the front and the tail drops so the
 * target count stays exact. An empty draw becomes just the
 * pinned question (partial, honest) instead of an empty state.
 */
export function pinQuestionFirst<T extends { id: string }>(
  questions: readonly T[],
  pinned: T,
  target: number,
): T[] {
  const rest = questions.filter((question) => question.id !== pinned.id);
  const cap = Math.max(1, target);
  return [pinned, ...rest].slice(0, cap);
}
