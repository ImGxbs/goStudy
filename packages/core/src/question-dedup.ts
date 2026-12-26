/**
 * Cross-source question deduplication (Gabriel, 2026-12-23): the
 * same question arriving from an official exam bank and from an
 * unofficial bank (or AI, or a manual copy) must exist ONCE in the
 * database, and the official copy wins.
 *
 * Identity is a fingerprint of the normalized stem plus the set of
 * alternatives, so copies that differ only in diacritics, case,
 * punctuation, whitespace, math glyphs (√5⁄5 vs sqrt(5)/5, x² vs
 * x^2, Indic-block digits from PDF text layers), markdown image
 * links, exam numbering ("Questão 12") or a leading "(FUVEST
 * 2023)" header key identically. Near-duplicates (OCR variation)
 * are caught by token + shingle Jaccard with hard guards against
 * false positives:
 *
 * - short stems (< 8 tokens) only ever match exactly — "Qual é a
 *   capital da França?" is never a near-duplicate of "...Espanha?";
 * - the numeric tokens must match for a near match, so the same
 *   stem re-asked with different values/years stays distinct;
 * - when both copies carry alternatives, the alternatives must
 *   substantially agree — same stem with different alternatives
 *   is a different question, however similar the stem;
 * - texto-base siblings (shared base text, different ask) stay
 *   distinct because the full stem is fingerprinted and the
 *   alternatives must agree; a copy that dropped the base text
 *   only merges via the containment path, which requires the
 *   alternatives to match almost exactly.
 *
 * Winner order when copies collide: official > own > unofficial >
 * AI. Official always wins (Gabriel's rule); the student's own
 * copy beats an unofficial bank copy (it may carry their edits —
 * and at save time replacement preserves id/bookmark/note/attempts
 * anyway); an unofficial human-written copy beats an AI copy.
 * This is the DEDUP winner order; the DRAW order is official >
 * unofficial > own > AI (see practice-logic provenanceRank).
 */
import { questionProvenanceTier, type ProvenanceTier } from "./learning";

/** Structural minimum the dedup logic reads (Question/candidate). */
export interface DedupQuestionLike {
  prompt: string;
  type?: string | null;
  payload?: unknown;
  source?: string | null;
  aiProvider?: string | null;
  provenanceTier?: ProvenanceTier | null;
  sourceName?: string | null;
  banca?: string | null;
  explanation?: string | null;
}

/* Normalization ------------------------------------------------------ */

const GLYPH_WORDS: Record<string, string> = {
  "√": " sqrt ",
  π: " pi ",
  θ: " theta ",
  α: " alpha ",
  β: " beta ",
  γ: " gamma ",
  Δ: " delta ",
  δ: " delta ",
  λ: " lambda ",
  μ: " mu ",
  "∞": " infinito ",
  "≤": " le ",
  "≥": " ge ",
  "≠": " ne ",
  "≈": " aprox ",
  "×": " x ",
  "✕": " x ",
  "·": " x ",
  "•": " ",
  "÷": " / ",
  "−": "-",
  "–": "-",
  "—": "-",
  º: "o",
  ª: "a",
  "°": "",
  "⁄": "/",
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅕": "1/5",
  "⅖": "2/5",
  "⅗": "3/5",
  "⅘": "4/5",
  "⅙": "1/6",
  "⅚": "5/6",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};

const LATEX_COMMANDS: Record<string, string> = {
  sqrt: " sqrt ",
  cdot: " x ",
  times: " x ",
  div: " / ",
  le: " le ",
  leq: " le ",
  ge: " ge ",
  geq: " ge ",
  neq: " ne ",
  approx: " aprox ",
  pi: " pi ",
  theta: " theta ",
  alpha: " alpha ",
  beta: " beta ",
  gamma: " gamma ",
  delta: " delta ",
  lambda: " lambda ",
  mu: " mu ",
  infty: " infinito ",
  pm: " pm ",
};

/** Fold Indic/fullwidth/math-alphanumeric digits and script digits. */
function foldDigitsAndScripts(value: string): string {
  let out = "";
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    const script = "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(ch);
    const sub = "₀₁₂₃₄₅₆₇₈₉".indexOf(ch);
    if (script >= 0) {
      out += String(script);
      continue;
    }
    if (sub >= 0) {
      out += String(sub);
      continue;
    }
    // Equation-editor symbol-font encoding (COTIL PDFs): ASCII
    // digits on Oriya letters U+0B34-U+0B3D.
    if (cp >= 0x0b34 && cp <= 0x0b3d) {
      out += String(cp - 0x0b34);
      continue;
    }
    // Mathematical alphanumeric + fullwidth fold per character.
    if ((cp >= 0x1d400 && cp <= 0x1d7ff) || (cp >= 0xff01 && cp <= 0xff5e)) {
      out += ch.normalize("NFKC");
      continue;
    }
    // Common Unicode decimal-digit blocks (positional 0-9 runs).
    const digitZero = [
      0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66,
      0x0e50, 0x1040, 0x17e0, 0x1810, 0xff10,
    ].find((zero) => cp >= zero && cp <= zero + 9);
    out += digitZero !== undefined ? String(cp - digitZero) : ch;
  }
  return out;
}

/**
 * Normalized stem identity text: diacritics/case/punctuation/
 * whitespace/math-glyph insensitive, markdown images and bare URLs
 * dropped (the same figure is hosted at different URLs per source),
 * LaTeX folded to the plain form, exam numbering and a leading
 * "(BANCA ANO)" header stripped. The texto-base is KEPT: siblings
 * sharing it ask different things and must stay distinct.
 */
export function normalizeQuestionStem(prompt: string): string {
  let text = foldDigitsAndScripts(prompt ?? "");
  // Exam numbering / banca-year header, stripped on the ORIGINAL
  // text (case and punctuation still present) so a stem that
  // genuinely starts with a quantity or a year ("2023 foi o ano
  // em que...") is never truncated into a false duplicate.
  text = text
    .replace(/^\s*(?:quest[aã]o|pergunta|item)\s+\d+\s*[-–—:.)]?\s*/i, "")
    .replace(/^\s*\d{1,3}\s*[.)]\s+/, "")
    .replace(/^\s*[[(][^\])]{0,40}\b(?:19|20)\d{2}\b[^\])]{0,20}[\])]\s*[-–—:]?\s*/, "")
    .replace(/^\s*[A-Z][A-Z0-9]{1,}(?:\s+[A-Z][A-Za-zÀ-ÿ]+){0,2}\s+(?:19|20)\d{2}\s*[-–—:]\s*/, "");
  text = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ") // markdown image: URL is source-specific
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown link keeps its text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/<[^>]+>/g, " ");
  // LaTeX: \frac{a}{b} -> a/b (iteratively for nesting), commands
  // to words, math delimiters and braces dropped, ^/_ folded so
  // x^2, x² and x2 key identically.
  for (let pass = 0; pass < 4; pass++) {
    const next = text
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, " sqrt $1 ")
      .replace(/\\[dt]?frac\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, "$1/$2");
    if (next === text) break;
    text = next;
  }
  text = text
    .replace(/\\([a-zA-Z]+)/g, (_match, name: string) => LATEX_COMMANDS[name] ?? " ")
    .replace(/[$\\()[\]]/g, " ")
    // Braces/caret/underscore fold WITHOUT a space: x^{2}, x^2,
    // x² and x2 all key as "x2"; H_2O keys as "h2o".
    .replace(/[{}^_]/g, "");
  text = [...text].map((ch) => GLYPH_WORDS[ch] ?? ch).join("");
  // Sign/inequality/decimal are meaning, not punctuation (audit
  // 2026-12-24): "-2" must never key as "2", "x < -1" never as
  // "x 1", "1,5" never as "1 5" — sign-blind keys merged distinct
  // math questions and let one copy replace/block the other. Only
  // an attached minus counts ("-2", "= -3"); spaced subtraction
  // ("3 - 2") and word hyphens keep folding away.
  text = text
    .replace(/</g, " lt ")
    .replace(/>/g, " gt ")
    .replace(/(^|[\s(=<>+*/,:;])-(\d)/g, "$1 neg $2")
    .replace(/(\d)[.,](\d)/g, "$1p$2");
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return normalized;
}

/** Normalized alternatives (MC options / matching sides), label-free. */
export function questionAlternatives(question: DedupQuestionLike): string[] {
  const payload = question.payload as { options?: unknown; pairs?: unknown } | null | undefined;
  const stripLabel = (value: string) =>
    normalizeQuestionStem(value.replace(/^\s*(?:\(?[a-eA-E]\)|[a-eA-E][).:-])\s+/, ""));
  if (Array.isArray(payload?.options)) {
    return payload.options
      .filter((option): option is string => typeof option === "string")
      .map(stripLabel)
      .filter(Boolean);
  }
  if (Array.isArray(payload?.pairs)) {
    return payload.pairs
      .flatMap((pair) => {
        const entry = pair as { left?: unknown; right?: unknown };
        return [entry.left, entry.right].filter((side): side is string => typeof side === "string");
      })
      .map(stripLabel)
      .filter(Boolean);
  }
  if (question.type === "true_false") return ["falso", "verdadeiro"];
  return [];
}

function fnv1a(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Stable fingerprint: normalized stem + sorted alternatives set.
 * Two independent FNV-1a passes keep accidental collisions
 * negligible; duplicate DECISIONS never rely on the hash alone —
 * they compare the normalized text (see areDuplicateQuestions).
 */
export function questionFingerprint(question: DedupQuestionLike): string {
  const stem = normalizeQuestionStem(question.prompt);
  const alternatives = [...new Set(questionAlternatives(question))].sort().join("|");
  const material = `${stem}::${alternatives}`;
  return `${fnv1a(material, 0x811c9dc5)}-${fnv1a(material, 0x01000193)}`;
}

/* Duplicate decision --------------------------------------------------- */

export type DuplicateReason = "exact" | "near" | "containment";

export interface DuplicateVerdict {
  duplicate: boolean;
  reason: DuplicateReason | null;
  /** Token Jaccard of the normalized stems (0-1). */
  stemSimilarity: number;
  /** Alternatives-set Jaccard; null when a side has none. */
  alternativesSimilarity: number | null;
}

/** Near-duplicate thresholds (tested; see question-dedup.test.ts). */
export const NEAR_DUPLICATE = {
  /** Short stems never near-match: exact identity only. */
  minStemTokens: 8,
  // Stem similarity is fuzzy-token Jaccard (OCR word errors pair
  // up), so 3 OCR errors in a 30-token stem score ~0.97 stem /
  // ~0.54 shingle; the numeric-token and alternatives guards
  // carry the false-positive protection.
  stemJaccard: 0.82,
  shingleJaccard: 0.5,
  /** Alternatives must substantially agree when both sides have them. */
  alternativesJaccard: 0.5,
  alternativesTokenJaccard: 0.7,
  /** Base-text-dropped copy: shorter stem almost fully contained. */
  containment: 0.95,
  containmentAlternativesJaccard: 0.8,
  containmentMaxRatio: 3,
} as const;

interface Prepared {
  stem: string;
  tokens: string[];
  tokenSet: Set<string>;
  shingles: Set<string>;
  numbers: string[];
  alternatives: string[];
  alternativeSet: Set<string>;
  alternativeTokens: Set<string>;
}

/**
 * Prepared dedup views cached by object identity: materializing a
 * past-exam booklet saves group-by-group against one bank snapshot,
 * and re-normalizing/tokenizing the whole bank per group was the
 * visible delay before the first question (2026-12-26). Question
 * rows are immutable snapshots in the app; a mutated prompt needs
 * a new object (every save path already creates one).
 */
const preparedCache = new WeakMap<DedupQuestionLike, Prepared>();

function prepare(question: DedupQuestionLike): Prepared {
  const cached = preparedCache.get(question);
  if (cached) return cached;
  const prepared = prepareUncached(question);
  preparedCache.set(question, prepared);
  return prepared;
}

function prepareUncached(question: DedupQuestionLike): Prepared {
  const stem = normalizeQuestionStem(question.prompt);
  const tokens = stem ? stem.split(" ") : [];
  const shingles = new Set<string>();
  for (let i = 0; i + 2 < tokens.length; i++) {
    shingles.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  const alternatives = questionAlternatives(question);
  return {
    stem,
    tokens,
    tokenSet: new Set(tokens),
    shingles,
    numbers: tokens.filter((token) => /^\d+$/.test(token)).sort(),
    alternatives,
    alternativeSet: new Set(alternatives),
    alternativeTokens: new Set(alternatives.flatMap((alt) => (alt ? alt.split(" ") : []))),
  };
}

const jaccard = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const value of a) if (b.has(value)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
};

/** Bounded Levenshtein (OCR word errors are 1-2 edits). */
function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let previous = Array.from({ length: b.length + 1 }, (_v, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? cap + 1;
}

/**
 * Token Jaccard where an OCR-mangled word ("percorro" for
 * "percorre") still counts as the same token: unmatched tokens
 * pair up when within 1 edit (2 for long words). Distinct words
 * never pair, so the false-positive guards keep their teeth.
 */
function fuzzyTokenJaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let matched = 0;
  const unmatchedB = new Set<string>();
  for (const token of b) {
    if (a.has(token)) matched += 1;
    else unmatchedB.add(token);
  }
  for (const token of a) {
    if (b.has(token) || token.length < 5) continue;
    for (const candidate of unmatchedB) {
      const cap = token.length >= 8 ? 2 : 1;
      if (editDistance(token, candidate, cap) <= cap) {
        matched += 1;
        unmatchedB.delete(candidate);
        break;
      }
    }
  }
  return matched / (a.size + b.size - matched);
}

const sameMultiset = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

const isSubMultiset = (small: readonly string[], big: readonly string[]): boolean => {
  const counts = new Map<string, number>();
  for (const value of big) counts.set(value, (counts.get(value) ?? 0) + 1);
  for (const value of small) {
    const left = counts.get(value) ?? 0;
    if (left === 0) return false;
    counts.set(value, left - 1);
  }
  return true;
};

function verdict(a: Prepared, b: Prepared): DuplicateVerdict {
  // Cheap exact-token Jaccard first; the fuzzy (OCR) pass only
  // runs when the pair is already plausibly the same question, so
  // bank-sized pairwise scans stay fast.
  const cheapSimilarity = jaccard(a.tokenSet, b.tokenSet);
  const stemSimilarity =
    cheapSimilarity >= 0.65 ? fuzzyTokenJaccard(a.tokenSet, b.tokenSet) : cheapSimilarity;
  const bothAlternatives = a.alternativeSet.size > 0 && b.alternativeSet.size > 0;
  const alternativesSimilarity = bothAlternatives
    ? jaccard(a.alternativeSet, b.alternativeSet)
    : null;
  const alternativesAgree =
    !bothAlternatives ||
    (alternativesSimilarity ?? 0) >= NEAR_DUPLICATE.alternativesJaccard ||
    jaccard(a.alternativeTokens, b.alternativeTokens) >= NEAR_DUPLICATE.alternativesTokenJaccard;
  const no = (reason: DuplicateReason | null = null): DuplicateVerdict => ({
    duplicate: false,
    reason,
    stemSimilarity,
    alternativesSimilarity,
  });
  if (!a.stem || !b.stem) return no();

  // Exact stem: duplicate unless the alternatives clearly differ
  // (same generic stem, different alternatives = different item).
  if (a.stem === b.stem) {
    return alternativesAgree
      ? { duplicate: true, reason: "exact", stemSimilarity: 1, alternativesSimilarity }
      : no();
  }

  const minTokens = Math.min(a.tokens.length, b.tokens.length);
  if (minTokens < NEAR_DUPLICATE.minStemTokens) return no();

  // Containment: one copy dropped the texto-base (or vice versa).
  // Alternatives must match almost exactly, or texto-base siblings
  // with a similar ask would merge.
  const [shorter, longer] = a.tokens.length <= b.tokens.length ? [a, b] : [b, a];
  if (
    bothAlternatives &&
    (alternativesSimilarity ?? 0) >= NEAR_DUPLICATE.containmentAlternativesJaccard &&
    longer.tokens.length <= shorter.tokens.length * NEAR_DUPLICATE.containmentMaxRatio &&
    isSubMultiset(shorter.numbers, longer.numbers)
  ) {
    let contained = 0;
    for (const token of shorter.tokenSet) if (longer.tokenSet.has(token)) contained += 1;
    if (contained / Math.max(1, shorter.tokenSet.size) >= NEAR_DUPLICATE.containment) {
      return { duplicate: true, reason: "containment", stemSimilarity, alternativesSimilarity };
    }
  }

  // Near-duplicate (OCR variation): high stem + shingle overlap,
  // identical numeric tokens (different values/year = different
  // question), alternatives in agreement.
  if (
    alternativesAgree &&
    sameMultiset(a.numbers, b.numbers) &&
    stemSimilarity >= NEAR_DUPLICATE.stemJaccard &&
    jaccard(a.shingles, b.shingles) >= NEAR_DUPLICATE.shingleJaccard
  ) {
    return { duplicate: true, reason: "near", stemSimilarity, alternativesSimilarity };
  }
  return no();
}

/** Are these two copies the same question (exact/near/containment)? */
export function areDuplicateQuestions(
  a: DedupQuestionLike,
  b: DedupQuestionLike,
): DuplicateVerdict {
  return verdict(prepare(a), prepare(b));
}

/* Winner order + batch dedup ------------------------------------------- */

/** Dedup winner rank (lower wins): official > own > unofficial > AI. */
export function dedupWinnerRank(question: DedupQuestionLike): 0 | 1 | 2 | 3 {
  switch (questionProvenanceTier(question)) {
    case "official":
      return 0;
    case "own":
      return 1;
    case "unofficial":
      return 2;
    case "ai":
      return 3;
  }
}

export interface RemovedDuplicate<T> {
  item: T;
  /** The copy that was kept instead. */
  kept: T;
  reason: DuplicateReason;
}

export interface DedupResult<T> {
  kept: T[];
  removed: RemovedDuplicate<T>[];
  duplicatesRemoved: number;
}

const completeness = (question: DedupQuestionLike): number =>
  (question.explanation ? 1 : 0) + (question.banca ? 1 : 0) + (question.sourceName ? 1 : 0);

/**
 * Dedupe a batch keeping the best copy of each question (official
 * wins). Greedy against kept representatives only — no transitive
 * chaining, so A~B and B~C can never merge A with C sight unseen.
 * Candidate pairs come from a token inverted index (common tokens
 * skipped), so bank-sized pools stay fast. Kept order is the
 * original order of the surviving copies.
 */
export function dedupeQuestions<T extends DedupQuestionLike>(items: readonly T[]): DedupResult<T> {
  const prepared = items.map(prepare);
  // Best copies claim their slot first.
  const claimOrder = items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        dedupWinnerRank(a.item) - dedupWinnerRank(b.item) ||
        completeness(b.item) - completeness(a.item) ||
        a.index - b.index,
    );
  const keptIndexes: number[] = [];
  const keptByToken = new Map<string, number[]>();
  const removed: RemovedDuplicate<T>[] = [];
  const maxDocumentFrequency = Math.max(50, Math.floor(items.length / 10));
  const documentFrequency = new Map<string, number>();
  for (const entry of prepared) {
    for (const token of entry.tokenSet) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  const indexableTokens = (entry: Prepared): string[] =>
    [...entry.tokenSet].filter(
      (token) => (documentFrequency.get(token) ?? 0) <= maxDocumentFrequency,
    );

  for (const { item, index } of claimOrder) {
    const entry = prepared[index] as Prepared;
    const candidates = new Set<number>();
    for (const token of indexableTokens(entry)) {
      for (const keptIndex of keptByToken.get(token) ?? []) candidates.add(keptIndex);
    }
    // Exact-stem copies always compare, even if every token is common.
    let duplicateOf: { keptIndex: number; reason: DuplicateReason } | null = null;
    const toCheck = candidates.size > 0 ? [...candidates] : keptIndexes;
    for (const keptIndex of toCheck) {
      const result = verdict(entry, prepared[keptIndex] as Prepared);
      if (result.duplicate && result.reason) {
        duplicateOf = { keptIndex, reason: result.reason };
        break;
      }
    }
    if (duplicateOf) {
      removed.push({
        item,
        kept: items[duplicateOf.keptIndex] as T,
        reason: duplicateOf.reason,
      });
    } else {
      keptIndexes.push(index);
      for (const token of indexableTokens(entry)) {
        const list = keptByToken.get(token) ?? [];
        list.push(index);
        keptByToken.set(token, list);
      }
    }
  }
  const kept = [...keptIndexes].sort((a, b) => a - b).map((index) => items[index] as T);
  return { kept, removed, duplicatesRemoved: removed.length };
}

/* Incoming-vs-existing plan (save / import / fill) ---------------------- */

export type IncomingDedupAction<TIncoming, TExisting> =
  | { kind: "save"; item: TIncoming }
  | { kind: "replace"; item: TIncoming; existing: TExisting; reason: DuplicateReason }
  | {
      kind: "block";
      item: TIncoming;
      /** Existing copy that blocks it; null when blocked inside the batch. */
      existing: TExisting | null;
      /** Kept batch copy when blocked inside the batch. */
      keptItem?: TIncoming;
      reason: DuplicateReason;
    };

export interface IncomingDedupPlan<TIncoming, TExisting> {
  actions: IncomingDedupAction<TIncoming, TExisting>[];
  /** Incoming items blocked as duplicates (batch + existing). */
  duplicatesRemoved: number;
  /** Existing copies an incoming better-tier copy replaces. */
  replaced: number;
  blocked: number;
  saved: number;
}

/**
 * Plan saving `incoming` against the `existing` bank: duplicates
 * inside the batch collapse to the best copy; a duplicate of an
 * existing question is blocked, UNLESS the incoming copy is a
 * better tier (official over unofficial/own/AI, own over
 * unofficial/AI, unofficial over AI), in which case it replaces
 * the existing row in place — the caller preserves the existing
 * id, bookmark, note and attempt history. Equal tier never
 * replaces: the banked copy (and its history) stays.
 */
export function planIncomingDedup<
  TIncoming extends DedupQuestionLike,
  TExisting extends DedupQuestionLike,
>(
  incoming: readonly TIncoming[],
  existing: readonly TExisting[],
): IncomingDedupPlan<TIncoming, TExisting> {
  const batch = dedupeQuestions(incoming);
  const actions: IncomingDedupAction<TIncoming, TExisting>[] = batch.removed.map((entry) => ({
    kind: "block" as const,
    item: entry.item,
    existing: null,
    keptItem: entry.kept,
    reason: entry.reason,
  }));
  const existingPrepared = existing.map(prepare);
  // Token inverted index over the bank: an incoming question only
  // compares against banked copies sharing at least one stem
  // token (exact/near/containment duplicates always share many).
  const existingByToken = new Map<string, number[]>();
  existingPrepared.forEach((entry, index) => {
    for (const token of entry.tokenSet) {
      const list = existingByToken.get(token) ?? [];
      list.push(index);
      existingByToken.set(token, list);
    }
  });
  let replaced = 0;
  let blocked = batch.removed.length;
  let saved = 0;
  for (const item of batch.kept) {
    const entry = prepare(item);
    let match: { existing: TExisting; reason: DuplicateReason } | null = null;
    const candidateIndexes = new Set<number>();
    for (const token of entry.tokenSet) {
      for (const index of existingByToken.get(token) ?? []) candidateIndexes.add(index);
    }
    const toCheck = candidateIndexes.size > 0 ? [...candidateIndexes] : existing.map((_e, i) => i);
    for (const i of toCheck) {
      const result = verdict(entry, existingPrepared[i] as Prepared);
      if (result.duplicate && result.reason) {
        match = { existing: existing[i] as TExisting, reason: result.reason };
        break;
      }
    }
    if (!match) {
      actions.push({ kind: "save", item });
      saved += 1;
    } else if (dedupWinnerRank(item) < dedupWinnerRank(match.existing)) {
      actions.push({ kind: "replace", item, existing: match.existing, reason: match.reason });
      replaced += 1;
    } else {
      actions.push({ kind: "block", item, existing: match.existing, reason: match.reason });
      blocked += 1;
    }
  }
  return { actions, duplicatesRemoved: blocked, replaced, blocked, saved };
}
