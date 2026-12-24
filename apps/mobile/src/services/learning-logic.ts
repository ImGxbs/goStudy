/**
 * Pure Practice-tab logic (Stage 5): exam timer math, interval
 * labels, fill-blank parsing, matching display order, and answer
 * draft conversion. Kept free of Expo/SQLite/React imports so it is
 * unit-testable like settings-logic.ts; screens and components feed
 * it plain values.
 */
import type { AnswerInput, Flashcard, Question } from "@study-platform/core";

/* Exam timer -------------------------------------------------------- */

/** Seconds left in a timed exam; null when there is no time limit. */
export function examRemainingSeconds(
  startedAtIso: string | null,
  timeLimitSeconds: number | null,
  nowMs: number,
): number | null {
  if (!startedAtIso || timeLimitSeconds === null) return null;
  const startedMs = Date.parse(startedAtIso);
  if (Number.isNaN(startedMs)) return null;
  const elapsed = Math.floor((nowMs - startedMs) / 1000);
  return Math.max(0, timeLimitSeconds - elapsed);
}

export function isExamExpired(
  startedAtIso: string | null,
  timeLimitSeconds: number | null,
  nowMs: number,
): boolean {
  const remaining = examRemainingSeconds(startedAtIso, timeLimitSeconds, nowMs);
  return remaining !== null && remaining <= 0;
}

/** "07:05" under an hour, "1:07:05" above; never negative. */
export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Parse a positive whole number from a form field; null if invalid. */
export function parsePositiveInt(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= max ? value : null;
}

/* Flashcard interval labels ----------------------------------------- */

export type IntervalLabel = { kind: "minutes"; count: number } | { kind: "days"; count: number };

/**
 * Label for a scheduling preview: sub-day intervals (the 10-minute
 * "again" delay) read as minutes, everything else as whole days.
 */
export function intervalLabel(intervalDays: number): IntervalLabel {
  if (intervalDays < 1) {
    return { kind: "minutes", count: Math.max(1, Math.round(intervalDays * 24 * 60)) };
  }
  return { kind: "days", count: Math.round(intervalDays) };
}

/** The preview interval in days implied by a due date (for "again"). */
export function intervalDaysUntil(dueAtIso: string, nowMs: number): number {
  return Math.max(0, (Date.parse(dueAtIso) - nowMs) / 86_400_000);
}

/**
 * A card the student keeps forgetting: repeated lapses, or an ease
 * factor driven near the SM-2 floor (1.3). New cards are never
 * "difficult" — there is no evidence yet.
 */
export function isDifficultCard(card: Pick<Flashcard, "state" | "lapses" | "easeFactor">): boolean {
  if (card.state === "new") return false;
  return card.lapses >= 2 || card.easeFactor <= 1.6;
}

/* Fill-in-the-blank -------------------------------------------------- */

/** Number of `___` placeholders (three or more underscores). */
export function countBlanks(text: string): number {
  return (text.match(/_{3,}/g) ?? []).length;
}

/** Split fill-blank text into the segments around its placeholders. */
export function fillBlankSegments(text: string): string[] {
  return text.split(/_{3,}/);
}

/**
 * Parse one blank's accepted answers from a form field: alternatives
 * separated by semicolons, blanks dropped, duplicates removed
 * (case- and diacritics-insensitive). Empty result means the field is invalid.
 */
export function parseAcceptedAnswers(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(";")) {
    const value = part.trim();
    if (!value) continue;
    const key = value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/* Matching display order -------------------------------------------- */

/**
 * Deterministic shuffle of [0, length) seeded by a string (the
 * question id), so matching right sides appear scrambled but stable
 * across re-renders and revisits within an exam. FNV-1a + mulberry32.
 */
export function shuffledOrder(length: number, seed: string): number[] {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let state = hash >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length }, (_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = order[i] as number;
    order[i] = order[j] as number;
    order[j] = tmp;
  }
  return order;
}

/* Answer drafts ------------------------------------------------------ */

/**
 * In-progress answer for any question type, as edited by the shared
 * answer-input component (solve flow and exams). Only the fields for
 * the question's type are meaningful.
 */
export interface AnswerDraft {
  mcIndex: number | null;
  tfValue: boolean | null;
  essayText: string;
  /** matching[leftIndex] = chosen rightIndex, or null. */
  matching: (number | null)[];
  fillValues: string[];
}

export function emptyDraft(question: Question): AnswerDraft {
  return {
    mcIndex: null,
    tfValue: null,
    essayText: "",
    matching: question.type === "matching" ? question.payload.pairs.map(() => null) : [],
    fillValues: question.type === "fill_blank" ? question.payload.answers.map(() => "") : [],
  };
}

/** Rebuild an editable draft from a recorded answer (exam resume). */
export function draftFromAnswer(question: Question, answer: AnswerInput): AnswerDraft {
  const draft = emptyDraft(question);
  if (answer.type === "multiple_choice") draft.mcIndex = answer.selectedIndex;
  if (answer.type === "true_false") draft.tfValue = answer.value;
  if (answer.type === "essay") draft.essayText = answer.text;
  if (answer.type === "matching") {
    for (const match of answer.matches) {
      if (match.leftIndex < draft.matching.length) {
        draft.matching[match.leftIndex] = match.rightIndex;
      }
    }
  }
  if (answer.type === "fill_blank") {
    draft.fillValues = draft.fillValues.map((_, index) => answer.values[index] ?? "");
  }
  return draft;
}

/**
 * Whether the draft can be submitted: every part answered. Essay
 * requires non-empty text (self-assessment happens after reveal).
 */
/**
 * Slice 4 attempt-first guardrail: any own draft counts as an
 * attempt (even a guess / partial matching), unlocking the hint
 * ladder. Completeness is only required to confirm the answer.
 */
export function hasDraftAttempt(draft: AnswerDraft): boolean {
  return (
    draft.mcIndex !== null ||
    draft.tfValue !== null ||
    draft.essayText.trim().length > 0 ||
    draft.matching.some((value) => value !== null) ||
    draft.fillValues.some((value) => value.trim().length > 0)
  );
}

export function isDraftComplete(question: Question, draft: AnswerDraft): boolean {
  switch (question.type) {
    case "multiple_choice":
      return draft.mcIndex !== null;
    case "true_false":
      return draft.tfValue !== null;
    case "essay":
      return draft.essayText.trim().length > 0;
    case "matching":
      return draft.matching.every((value) => value !== null);
    case "fill_blank":
      return draft.fillValues.every((value) => value.trim().length > 0);
  }
}

/**
 * Convert a complete draft to the core Answer shape. Essay
 * self-assessment is attached by the caller after reveal; pass
 * `essaySelfCorrect` when the student has judged their answer.
 * Throws on an incomplete draft — check isDraftComplete first.
 */
export function draftToAnswer(
  question: Question,
  draft: AnswerDraft,
  essaySelfCorrect?: boolean,
): AnswerInput {
  if (!isDraftComplete(question, draft)) {
    throw new Error("Answer draft is incomplete");
  }
  switch (question.type) {
    case "multiple_choice":
      return { type: "multiple_choice", selectedIndex: draft.mcIndex as number };
    case "true_false":
      return { type: "true_false", value: draft.tfValue as boolean };
    case "essay":
      return {
        type: "essay",
        text: draft.essayText.trim(),
        selfScore: essaySelfCorrect === undefined ? null : essaySelfCorrect ? 1 : 0,
        selfCorrect: essaySelfCorrect ?? null,
      };
    case "matching":
      return {
        type: "matching",
        matches: draft.matching.map((rightIndex, leftIndex) => ({
          leftIndex,
          rightIndex: rightIndex as number,
        })),
      };
    case "fill_blank":
      return {
        type: "fill_blank",
        values: draft.fillValues.map((value) => value.trim()),
      };
  }
}

/**
 * Assign a matching pair, clearing that right side from any other
 * left side (a right side can be used once). Returns a new array.
 */
export function assignMatch(
  matching: readonly (number | null)[],
  leftIndex: number,
  rightIndex: number,
): (number | null)[] {
  return matching.map((value, index) => {
    if (index === leftIndex) return rightIndex;
    return value === rightIndex ? null : value;
  });
}
