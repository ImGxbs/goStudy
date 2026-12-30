/**
 * Pure logic for the Refinement 1 AI study tools (R1.8-R1.11):
 * local AI cache keys/pruning, tutor/hint context building from a
 * question + attempt, readable answer text, and essay stats.
 * No Expo/SQLite/React imports, so it is unit-testable.
 *
 * Answer-hiding invariants live here too: the hint context carries
 * only the prompt and options (never the gabarito), and a returned
 * hint is discarded when the leak guard fires.
 */
import { hintLeaksAnswer, type HintContext, type TutorContext } from "@study-platform/ai";
import type { Answer, Attempt, Question } from "@study-platform/core";

import { richTextPlain } from "../services/rich-text-logic";

/* Local AI cache ------------------------------------------------------- */

export type AiCacheKind = "summary" | "tutor" | "hint";

export interface CachedAiEntry<T = unknown> {
  kind: AiCacheKind;
  createdAt: string;
  providerId: string;
  model: string;
  payload: T;
}

export type AiCache = Record<string, CachedAiEntry>;

/** Cache cap per profile; oldest entries are pruned first. */
export const AI_CACHE_MAX_ENTRIES = 200;

/** Small stable hash for cache keys (not a security primitive). */
export function simpleHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index++) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

export function summaryCacheKey(scope: "lesson" | "module", id: string, locale: string): string {
  return `summary:${scope}:${id}:${locale}`;
}

export function tutorCacheKey(
  questionId: string,
  mode: "explain_error" | "simple",
  chosenAnswer: string | null,
  locale: string,
): string {
  const chosen = mode === "explain_error" && chosenAnswer ? simpleHash(chosenAnswer) : "-";
  return `tutor:${questionId}:${mode}:${chosen}:${locale}`;
}

export function hintCacheKey(questionId: string, locale: string, level: number = 1): string {
  return `hint:${questionId}:${locale}:l${Math.min(3, Math.max(1, Math.round(level)))}`;
}

/** Tolerant parse of the device-local cache JSON; junk yields {}. */
export function parseAiCache(raw: string | null): AiCache {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const cache: AiCache = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "object" || value === null) continue;
      const entry = value as Partial<CachedAiEntry>;
      if (
        (entry.kind === "summary" || entry.kind === "tutor" || entry.kind === "hint") &&
        typeof entry.createdAt === "string" &&
        typeof entry.providerId === "string" &&
        typeof entry.model === "string" &&
        "payload" in entry
      ) {
        cache[key] = entry as CachedAiEntry;
      }
    }
    return cache;
  } catch {
    return {};
  }
}

/** Insert/replace one entry, pruning oldest beyond the cap. */
export function upsertAiCache(
  cache: AiCache,
  key: string,
  entry: CachedAiEntry,
  maxEntries: number = AI_CACHE_MAX_ENTRIES,
): AiCache {
  const next: AiCache = { ...cache, [key]: entry };
  const keys = Object.keys(next);
  if (keys.length <= maxEntries) return next;
  const oldestFirst = keys.sort((a, b) =>
    (next[a]?.createdAt ?? "").localeCompare(next[b]?.createdAt ?? ""),
  );
  for (const stale of oldestFirst.slice(0, keys.length - maxEntries)) {
    delete next[stale];
  }
  return next;
}

/* Readable answer text -------------------------------------------------- */

export interface AnswerLabels {
  trueLabel: string;
  falseLabel: string;
}

const optionLetter = (index: number) => String.fromCharCode(65 + index);

/** The correct answer as readable text (post-answer surfaces only). */
export function correctAnswerText(question: Question, labels: AnswerLabels): string {
  switch (question.type) {
    case "multiple_choice": {
      if (question.payload.correctIndex === null) return ""; // annulled: no gabarito
      const option = question.payload.options[question.payload.correctIndex] ?? "";
      return `${optionLetter(question.payload.correctIndex)}) ${richTextPlain(option)}`;
    }
    case "true_false":
      return question.payload.correct ? labels.trueLabel : labels.falseLabel;
    case "essay":
      return richTextPlain(question.payload.expectedAnswer);
    case "matching":
      return question.payload.pairs
        .map((pair) => `${richTextPlain(pair.left)} = ${richTextPlain(pair.right)}`)
        .join("; ");
    case "fill_blank":
      return question.payload.answers.map((answers) => richTextPlain(answers[0] ?? "")).join("; ");
  }
}

/** What the student chose, as readable text; null when unknown. */
export function chosenAnswerText(
  question: Question,
  answer: Answer | null | undefined,
  labels: AnswerLabels,
): string | null {
  if (!answer || answer.type !== question.type) return null;
  switch (question.type) {
    case "multiple_choice": {
      if (answer.type !== "multiple_choice") return null;
      const option = question.payload.options[answer.selectedIndex];
      return option ? `${optionLetter(answer.selectedIndex)}) ${richTextPlain(option)}` : null;
    }
    case "true_false":
      return answer.type === "true_false"
        ? answer.value
          ? labels.trueLabel
          : labels.falseLabel
        : null;
    case "essay":
      return answer.type === "essay" && answer.text.trim()
        ? richTextPlain(answer.text).slice(0, 2000)
        : null;
    case "matching": {
      if (answer.type !== "matching") return null;
      const parts = answer.matches
        .map((match) => {
          const left = question.payload.pairs[match.leftIndex]?.left;
          const right = question.payload.pairs[match.rightIndex]?.right;
          return left && right ? `${richTextPlain(left)} = ${richTextPlain(right)}` : null;
        })
        .filter(Boolean);
      return parts.length > 0 ? parts.join("; ") : null;
    }
    case "fill_blank":
      return answer.type === "fill_blank" && answer.values.some((value) => value.trim())
        ? answer.values.map((value) => richTextPlain(value)).join("; ")
        : null;
  }
}

/* Tutor / hint contexts -------------------------------------------------- */

/** Post-answer tutor context: chosen vs correct, plain and explicit. */
export function tutorContextFor(
  question: Question,
  attempt: Attempt | null,
  mode: "explain_error" | "simple",
  labels: AnswerLabels,
): TutorContext {
  return {
    mode,
    questionPrompt: richTextPlain(question.prompt),
    options:
      question.type === "multiple_choice"
        ? question.payload.options.map((option) => richTextPlain(option))
        : null,
    chosenAnswer: chosenAnswerText(question, attempt?.answer, labels),
    correctAnswer: correctAnswerText(question, labels),
    explanation: question.explanation ? richTextPlain(question.explanation) : null,
    isCorrect: attempt?.isCorrect ?? null,
    confidence: attempt?.confidence ?? null,
  };
}

/**
 * Pre-answer hint context. Only the prompt and the options leave
 * the device — the gabarito is never part of this object.
 */
export function hintContextFor(question: Question, level: 1 | 2 | 3 = 1): HintContext {
  return {
    questionPrompt: richTextPlain(question.prompt),
    options:
      question.type === "multiple_choice"
        ? question.payload.options.map((option) => richTextPlain(option))
        : null,
    level,
  };
}

/**
 * A hint is safe to show only when it does not reveal the correct
 * answer. For multiple choice the distinctive correct option text
 * is checked; announcing phrasing is always a leak.
 */
export function isHintSafe(hintText: string, question: Question, labels: AnswerLabels): boolean {
  const correctText =
    question.type === "multiple_choice" && question.payload.correctIndex !== null
      ? richTextPlain(question.payload.options[question.payload.correctIndex] ?? "")
      : question.type === "fill_blank"
        ? richTextPlain(question.payload.answers[0]?.[0] ?? "")
        : null;
  void labels;
  return !hintLeaksAnswer(hintText, correctText);
}

/**
 * Fidelity contract (Gabriel, 2026-12-30): a generated resolution
 * must resolve THIS question and arrive at the official key. When
 * the text explicitly concludes a different alternative letter
 * ("resposta correta é a B", "alternativa C", "letra D") than the
 * key (double official answer accepts both), it contradicts the
 * gabarito and must never be shown or cached. No explicit letter
 * conclusion = no contradiction detected (honest limit).
 */
export function resolutionContradictsKey(text: string, question: Question): boolean {
  if (question.type !== "multiple_choice" || question.payload.correctIndex === null) return false;
  const correct = new Set(
    [question.payload.correctIndex, ...(question.payload.alsoCorrectIndices ?? [])].map(
      optionLetter,
    ),
  );
  // Letter must be uppercase in the text (the article "a" in
  // "resposta é a B" is not alternative A).
  const pattern =
    /(?:[Rr]esposta(?:\s+correta)?|[Aa]lternativa(?:\s+correta)?|[Ll]etra|[Gg]abarito|[Cc]orrect answer|[Aa]nswer is|[Oo]ption)\s*(?:é|e|is|:|=)?\s*(?:a|o|the)?\s*\(?([A-E])\b/g;
  for (const match of text.matchAll(pattern)) {
    const letter = (match[1] ?? "").toUpperCase();
    if (letter && !correct.has(letter)) return true;
  }
  return false;
}

/* Essay stats ------------------------------------------------------------- */

export interface EssayStats {
  chars: number;
  words: number;
  paragraphs: number;
}

export function essayStats(text: string): EssayStats {
  const trimmed = text.trim();
  return {
    chars: trimmed.length,
    words: trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0,
    paragraphs: trimmed
      ? trimmed.split(/\n\s*\n/).filter((paragraph) => paragraph.trim()).length
      : 0,
  };
}

/** Below this the text cannot be a meaningful ENEM essay yet. */
export const ESSAY_MIN_CHARS = 300;

export function essayReadyToCorrect(text: string): boolean {
  return text.trim().length >= ESSAY_MIN_CHARS;
}

/* Photo save mapping ------------------------------------------------------ */

/**
 * How a photo solution can enter the bank: a real multiple-choice
 * question only when options + a trustworthy correct index exist,
 * otherwise an essay-type question with the solution as gabarito.
 */
export function photoSaveKind(draft: {
  options: readonly string[];
  correctIndex: number | null;
}): "multiple_choice" | "essay" {
  return draft.options.length >= 2 && draft.correctIndex !== null ? "multiple_choice" : "essay";
}

/**
 * Foto de questão B: provenance marker (sourceName) stamped on
 * every question the photo flow saves, so its history/hub count
 * can tell photo questions apart from other AI questions.
 * Questions saved before B carry no marker and stay uncounted.
 */
export const PHOTO_SOURCE_NAME = "Foto de questão";
