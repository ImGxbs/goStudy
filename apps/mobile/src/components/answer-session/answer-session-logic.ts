/**
 * Responder questão A+C+B (Gabriel approved the pilot 2026-12-30;
 * answering is one of the 3 most important experiences in goStudy).
 * Pure decisions for the unified answer shell — no React/Expo:
 * exam-map states, blank naming, verdict context, you×correct
 * letters, confidence visibility and the incomplete reason.
 * Copy stays in i18n (`answerSessionUi`); this module returns keys.
 */
import { isAnnulledQuestion, type Attempt, type Question } from "@study-platform/core";

import type { AnswerDraft } from "../../services/learning-logic";
import { draftFromAnswer, emptyDraft, isDraftComplete } from "../../services/learning-logic";

export type ConfidenceValue = "guess" | "sure" | null;

/* ------------------------------------------------------------------ */
/* Exam map                                                           */
/* ------------------------------------------------------------------ */

export type ExamCellState = "current" | "answered" | "blank" | "marked" | "annulled";

export interface ExamCell {
  index: number;
  /** Display number (original booklet number when known). */
  display: string;
  state: ExamCellState;
  answered: boolean;
  marked: boolean;
  annulled: boolean;
  current: boolean;
}

export function examCells(input: {
  total: number;
  currentIndex: number;
  answeredIndexes: ReadonlySet<number>;
  markedIndexes?: ReadonlySet<number> | undefined;
  annulledIndexes?: ReadonlySet<number> | undefined;
  displayNumbers?: readonly (string | number)[] | undefined;
  pendingOnly?: boolean | undefined;
}): ExamCell[] {
  const cells: ExamCell[] = [];
  for (let index = 0; index < input.total; index += 1) {
    const annulled = input.annulledIndexes?.has(index) ?? false;
    const answered = !annulled && (input.answeredIndexes.has(index) ?? false);
    const marked = input.markedIndexes?.has(index) ?? false;
    const current = index === input.currentIndex;
    const state: ExamCellState = current
      ? "current"
      : annulled
        ? "annulled"
        : marked
          ? "marked"
          : answered
            ? "answered"
            : "blank";
    const cell: ExamCell = {
      index,
      display: String(input.displayNumbers?.[index] ?? index + 1),
      state,
      answered,
      marked,
      annulled,
      current,
    };
    // Pendentes = still needs the student: blank or marked, never
    // annulled (no gabarito, nothing to do) — current always shows
    // so the student never loses where they are.
    if (input.pendingOnly && !current && (annulled || (answered && !marked))) continue;
    cells.push(cell);
  }
  return cells;
}

/** 0-based indexes still blank (annulled never counts as blank). */
export function blankIndexes(input: {
  total: number;
  answeredIndexes: ReadonlySet<number>;
  annulledIndexes?: ReadonlySet<number> | undefined;
}): number[] {
  const blanks: number[] = [];
  for (let index = 0; index < input.total; index += 1) {
    if (input.annulledIndexes?.has(index)) continue;
    if (!input.answeredIndexes.has(index)) blanks.push(index);
  }
  return blanks;
}

/* ------------------------------------------------------------------ */
/* Confidence + incomplete                                            */
/* ------------------------------------------------------------------ */

/** Named confidence only in immediate feedback, never exam/annulled. */
export function showConfidence(input: {
  examMode: boolean;
  question: Question;
  alreadyAnswered: boolean;
}): boolean {
  return !input.examMode && !input.alreadyAnswered && !isAnnulledQuestion(input.question);
}

/** Why Responder cannot record yet (explainable incomplete state). */
export function incompleteReasonKey(question: Question, draft: AnswerDraft): string | null {
  if (isAnnulledQuestion(question)) return null;
  if (isDraftComplete(question, draft)) return null;
  return question.type === "multiple_choice" || question.type === "true_false"
    ? "answerSessionUi.incompleteChoose"
    : "answerSessionUi.incompleteFill";
}

/* ------------------------------------------------------------------ */
/* Feedback cascade                                                   */
/* ------------------------------------------------------------------ */

export function verdictKey(input: {
  isCorrect: boolean | null;
  score: number | null;
  confidence: ConfidenceValue;
}): string | null {
  if (input.isCorrect === true) {
    return input.confidence === "sure"
      ? "answerSessionUi.verdictCorrectSure"
      : input.confidence === "guess"
        ? "answerSessionUi.verdictCorrectGuess"
        : "answerSessionUi.verdictCorrect";
  }
  if (input.score !== null && input.score > 0) return "answerSessionUi.verdictPartial";
  if (input.isCorrect === false) {
    return input.confidence === "sure"
      ? "answerSessionUi.verdictWrongSure"
      : input.confidence === "guess"
        ? "answerSessionUi.verdictWrongGuess"
        : "answerSessionUi.verdictWrong";
  }
  return null;
}

const letter = (index: number) => String.fromCharCode(65 + index);

/**
 * "Você marcou B · correta é A" for MC/TF; null for other types
 * (their per-item feedback carries it) and for annulled slots
 * (never invent a correct letter). Double official answer lists
 * both letters.
 */
export function youVsCorrect(
  question: Question,
  attempt: Attempt | null,
  labels: { trueLabel: string; falseLabel: string },
): { marked: string | null; correct: string } | null {
  if (isAnnulledQuestion(question)) return null;
  if (question.type === "multiple_choice") {
    if (question.payload.correctIndex === null) return null;
    const correct = [question.payload.correctIndex, ...(question.payload.alsoCorrectIndices ?? [])]
      .map(letter)
      .join(" / ");
    const marked =
      attempt?.answer.type === "multiple_choice" ? letter(attempt.answer.selectedIndex) : null;
    return { marked, correct };
  }
  if (question.type === "true_false") {
    return {
      marked:
        attempt?.answer.type === "true_false"
          ? attempt.answer.value
            ? labels.trueLabel
            : labels.falseLabel
          : null,
      correct: question.payload.correct ? labels.trueLabel : labels.falseLabel,
    };
  }
  return null;
}

/** Rebuild the student's draft from a recorded attempt (review). */
export function draftFromAttempt(question: Question, attempt: Attempt | null): AnswerDraft {
  return attempt ? draftFromAnswer(question, attempt.answer) : emptyDraft(question);
}

/** Per-item correctness for matching/fill-blank post-answer feedback. */
export function itemFeedback(
  question: Question,
  draft: AnswerDraft,
): { kind: "matching" | "fill_blank"; items: boolean[] } | null {
  if (question.type === "matching") {
    return {
      kind: "matching",
      items: question.payload.pairs.map((_, leftIndex) => draft.matching[leftIndex] === leftIndex),
    };
  }
  if (question.type === "fill_blank") {
    const normalize = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();
    return {
      kind: "fill_blank",
      items: question.payload.answers.map((accepted, index) =>
        accepted.some((option) => normalize(option) === normalize(draft.fillValues[index] ?? "")),
      ),
    };
  }
  return null;
}
