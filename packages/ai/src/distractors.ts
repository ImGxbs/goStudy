/**
 * Distractor quality gate for AI-generated multiple choice
 * (Gabriel, 2026-12-23).
 *
 * Official banca questions work because each wrong alternative is
 * a named student error in disguise — the sign slip, the partial
 * truth, the keyword echo. AI questions without that design are
 * obvious by format: the correct option is the longest, the only
 * qualified one, the only one related to the stem. A student who
 * learns to spot the format aces the app and fails the real exam.
 *
 * So generation now declares, per wrong option, the common error
 * it models (`distractorNotes`), and this deterministic gate scores
 * the option set before anything is saved. Below-threshold sets
 * are rejected as `weak_distractors` and the caller regenerates /
 * repairs once through the same provider chain. Official-first
 * draw order and the 10% AI session cap are untouched: this only
 * raises the floor for the AI questions that do enter.
 */
import {
  normalizeSearchText,
  type DistractorErrorType,
  type DistractorNote,
} from "@study-platform/core";

export type { DistractorErrorType, DistractorNote };

export const DISTRACTOR_ERROR_TYPES: readonly DistractorErrorType[] = [
  "sign_error",
  "unit_mismatch",
  "magnitude_error",
  "concept_confusion",
  "partial_truth",
  "keyword_echo",
  "absolute_term",
  "negation_missed",
  "incomplete_step",
  "inverse_operation",
  "formula_misuse",
];

/** Minimum score (0-100) for an AI option set to be saved. */
export const DISTRACTOR_QUALITY_THRESHOLD = 60;

export type DistractorIssueCode =
  | "all_or_none_option"
  | "duplicate_meaning"
  | "correct_longest_outlier"
  | "correct_only_qualified"
  | "absolute_only_distractors"
  | "unrelated_distractors"
  | "formatting_cue"
  | "missing_distractor_notes"
  | "unnamed_distractor"
  | "repeated_error_type";

export interface DistractorQuality {
  score: number;
  passed: boolean;
  issues: DistractorIssueCode[];
}

/** Issues that fail the set no matter the score: pure format tells. */
const HARD_ISSUES: ReadonlySet<DistractorIssueCode> = new Set([
  "all_or_none_option",
  "duplicate_meaning",
]);

const ALL_OR_NONE =
  /^(todas|todos|nenhuma|nenhum|all|none)\b.*\b(anteriores|acima|alternativas|opcoes|above|these)\b|^(todas|nenhuma) as (anteriores|alternativas)$|^all of the above$|^none of the above$/;

const ABSOLUTE_TERMS = new Set([
  "sempre",
  "nunca",
  "jamais",
  "todos",
  "todas",
  "todo",
  "toda",
  "nenhum",
  "nenhuma",
  "qualquer",
  "somente",
  "apenas",
  "exclusivamente",
  "obrigatoriamente",
  "totalmente",
  "always",
  "never",
  "every",
  "none",
  "only",
  "exclusively",
  "entirely",
]);

/** Hedging/qualification that makes an option read "more correct". */
const QUALIFIER_TERMS = new Set([
  "geralmente",
  "normalmente",
  "principalmente",
  "principal",
  "especialmente",
  "sobretudo",
  "em geral",
  "na maioria",
  "geral",
  "maioria",
  "tipicamente",
  "geralmente",
  "usually",
  "generally",
  "mainly",
  "mostly",
  "especially",
  "typically",
]);

const STOPWORDS = new Set([
  "a",
  "o",
  "e",
  "de",
  "do",
  "da",
  "dos",
  "das",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "um",
  "uma",
  "que",
  "se",
  "por",
  "para",
  "com",
  "ao",
  "aos",
  "as",
  "os",
  "e",
  "sao",
  "foi",
  "ser",
  "the",
  "of",
  "in",
  "on",
  "is",
  "are",
  "to",
  "and",
  "or",
  "an",
  "by",
  "for",
  "with",
]);

function contentTokens(text: string): Set<string> {
  return new Set(
    normalizeSearchText(text)
      .split(" ")
      .filter((token) => token.length >= 4 && !STOPWORDS.has(token)),
  );
}

function hasTerm(text: string, terms: ReadonlySet<string>): boolean {
  const normalized = ` ${normalizeSearchText(text)} `;
  for (const term of terms) {
    if (normalized.includes(` ${term} `)) return true;
  }
  return false;
}

/** Leading numeric value (pt-BR decimal comma), or null. */
function numericValue(text: string): number | null {
  const match = /^\s*\$?\s*([+-]?\d+(?:[.,]\d+)?)/.exec(text);
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Score one AI multiple-choice option set. Deterministic and
 * offline; compares surface form (length, qualification, absolutes,
 * formatting, topical relatedness) plus the declared error notes.
 * Numeric sets are judged on value plausibility instead of wording:
 * distractors near the correct value (same magnitude, sign slip,
 * one step off) are exactly what a banca would print.
 */
export function scoreDistractorQuality(input: {
  prompt: string;
  options: readonly string[];
  correctIndex: number;
  distractorNotes?: readonly DistractorNote[] | null | undefined;
}): DistractorQuality {
  const { prompt, options, correctIndex } = input;
  const notes = input.distractorNotes ?? [];
  const issues: DistractorIssueCode[] = [];
  let score = 100;
  const deduct = (issue: DistractorIssueCode, points: number) => {
    if (!issues.includes(issue)) issues.push(issue);
    score -= points;
  };

  const correct = options[correctIndex] ?? "";
  const wrongIndexes = options.map((_, index) => index).filter((index) => index !== correctIndex);
  const wrongs = wrongIndexes.map((index) => options[index] as string);

  // "Todas/nenhuma das anteriores": a format giveaway, never a
  // designed distractor.
  if (options.some((option) => ALL_OR_NONE.test(normalizeSearchText(option)))) {
    deduct("all_or_none_option", 60);
  }

  // Duplicate meaning: two options a student cannot distinguish.
  const normalizedOptions = options.map((option) => normalizeSearchText(option));
  for (let i = 0; i < normalizedOptions.length; i++) {
    for (let j = i + 1; j < normalizedOptions.length; j++) {
      const a = normalizedOptions[i] as string;
      const b = normalizedOptions[j] as string;
      if (a && a === b) deduct("duplicate_meaning", 60);
      else if (a.length >= 12 && b.length >= 12) {
        const tokensA = contentTokens(a);
        const tokensB = contentTokens(b);
        if (tokensA.size >= 3 && tokensB.size >= 3) {
          const shared = [...tokensA].filter((token) => tokensB.has(token)).length;
          const jaccard = shared / new Set([...tokensA, ...tokensB]).size;
          if (jaccard >= 0.9) deduct("duplicate_meaning", 60);
        }
      }
    }
  }

  const correctNumeric = numericValue(correct);
  const wrongNumerics = wrongs.map(numericValue);
  const numericSet = correctNumeric !== null && wrongNumerics.every((value) => value !== null);

  if (numericSet) {
    // Plausible numeric distractors live near the correct value:
    // sign slip, magnitude slip, one operation step away. Values
    // orders of magnitude off are eliminable without knowing
    // anything.
    const far = wrongNumerics.filter((value) => {
      const v = value as number;
      if (correctNumeric === 0) return Math.abs(v) > 100;
      const ratio = Math.abs(v / correctNumeric);
      return ratio > 100 || (ratio < 0.01 && v !== 0);
    }).length;
    if (far === wrongs.length && wrongs.length > 0) deduct("unrelated_distractors", 45);
    else if (far > 0) deduct("unrelated_distractors", 15 * far);
  } else {
    // Correct option much longer than the typical distractor: the
    // classic AI tell (it explains itself, wrongs are stubs).
    const correctLength = normalizeSearchText(correct).length;
    const wrongMedian = median(wrongs.map((option) => normalizeSearchText(option).length));
    if (wrongMedian > 0 && correctLength > wrongMedian * 1.6 && correctLength - wrongMedian >= 25) {
      deduct("correct_longest_outlier", correctLength > wrongMedian * 2.2 ? 50 : 30);
    }

    // Only the correct option is hedged/qualified.
    if (
      hasTerm(correct, QUALIFIER_TERMS) &&
      !wrongs.some((option) => hasTerm(option, QUALIFIER_TERMS))
    ) {
      deduct("correct_only_qualified", 25);
    }

    // Every distractor carries an absolute term, correct does not:
    // eliminable by wording alone.
    if (
      wrongs.length > 0 &&
      wrongs.every((option) => hasTerm(option, ABSOLUTE_TERMS)) &&
      !hasTerm(correct, ABSOLUTE_TERMS)
    ) {
      deduct("absolute_only_distractors", 35);
    }

    // Topical relatedness: a distractor sharing no content word
    // with stem or correct option reads as filler. All filler =
    // absurd set; some filler still leaks by elimination.
    const stemTokens = contentTokens(prompt);
    const correctTokens = contentTokens(correct);
    const related = wrongs.map((option) => {
      const tokens = contentTokens(option);
      if (tokens.size === 0) return true; // short option, cannot judge
      return [...tokens].some((token) => stemTokens.has(token) || correctTokens.has(token));
    });
    const unrelatedCount = related.filter((value) => !value).length;
    if (unrelatedCount === wrongs.length && wrongs.length > 0) {
      deduct("unrelated_distractors", 45);
    } else if (unrelatedCount > 0) {
      deduct("unrelated_distractors", 12 * unrelatedCount);
    }
  }

  // Formatting cue: only the correct option ends with a period /
  // carries a unit suffix the others lack.
  const endsWithPeriod = options.map((option) => /\.\s*$/.test(option.trim()));
  if (endsWithPeriod[correctIndex] && wrongIndexes.every((index) => !endsWithPeriod[index])) {
    deduct("formatting_cue", 15);
  }

  // Declared error design: every wrong option should name the
  // student error it models, and the errors should differ (three
  // copies of the same trap is one distractor wearing costumes).
  if (notes.length === 0) {
    deduct("missing_distractor_notes", numericSet ? 10 : 25);
  } else {
    const named = new Set(notes.map((note) => note.optionIndex));
    const unnamed = wrongIndexes.filter((index) => !named.has(index)).length;
    if (unnamed > 0) deduct("unnamed_distractor", 12 * unnamed);
    const errorTypes = notes.map((note) => note.errorType);
    if (new Set(errorTypes).size < errorTypes.length) deduct("repeated_error_type", 10);
    const thinRationale = notes.some((note) => normalizeSearchText(note.rationale).length < 20);
    if (thinRationale) deduct("unnamed_distractor", 8);
  }

  score = Math.max(0, Math.min(100, score));
  const passed =
    score >= DISTRACTOR_QUALITY_THRESHOLD && !issues.some((issue) => HARD_ISSUES.has(issue));
  return { score, passed, issues };
}

/**
 * Deterministically rebalance the correct option's position across
 * batches: AI models park the answer at B/C. The target slot is a
 * hash of the stem, so positions spread evenly over many questions
 * while a single question is stable across re-validation. Options
 * and distractor notes are remapped together.
 */
export function balanceCorrectPosition<
  T extends {
    prompt: string;
    options: string[];
    correctIndex: number;
    distractorNotes?: DistractorNote[] | undefined;
  },
>(item: T): T {
  const count = item.options.length;
  if (count < 2) return item;
  let hash = 0x811c9dc5;
  const key = normalizeSearchText(item.prompt);
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const target = (hash >>> 0) % count;
  if (target === item.correctIndex) return item;
  const options = [...item.options];
  const tmp = options[target] as string;
  options[target] = options[item.correctIndex] as string;
  options[item.correctIndex] = tmp;
  const distractorNotes = item.distractorNotes?.map((note) => ({
    ...note,
    optionIndex:
      note.optionIndex === target
        ? item.correctIndex
        : note.optionIndex === item.correctIndex
          ? target
          : note.optionIndex,
  }));
  return { ...item, options, correctIndex: target, distractorNotes };
}
