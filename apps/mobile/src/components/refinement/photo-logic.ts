/**
 * Foto de questão B · Trazer p/ o banco (Gabriel chose B,
 * 2026-12-29): pure composition for the destination-first photo
 * flow — the photo is raw material for the bank, the solution
 * never renders here (it opens in practice, after the attempt,
 * like any bank question), and every state keeps a fixed bar
 * with a way out. No picking, solving, saving or rendering here;
 * the keyless vision chain and the automatic bank save are
 * untouched.
 */

import { PHOTO_SOURCE_NAME } from "../../refinement/ai-tools-logic";

export { PHOTO_SOURCE_NAME };

export interface PhotoBankQuestionLike {
  id: string;
  prompt: string;
  source: string;
  sourceName?: string | null;
  subjectId: string;
  topicId: string | null;
  type: string;
  createdAt: string;
  deletedAt?: string | null;
}

/** True only for questions this flow saved (marker + AI source). */
export function isPhotoBankQuestion(question: PhotoBankQuestionLike): boolean {
  return (
    !question.deletedAt &&
    question.source === "ai" &&
    (question.sourceName ?? "").trim() === PHOTO_SOURCE_NAME
  );
}

/**
 * Photo questions in the bank, newest first (history order).
 * Deduped by id: the history rows are keyed by question id, so
 * a duplicated upstream row must never reach the list (React
 * duplicate-key warning, 2026-12-29) or inflate the count.
 */
export function photoBankHistory<T extends PhotoBankQuestionLike>(questions: readonly T[]): T[] {
  const seen = new Set<string>();
  return questions
    .filter(isPhotoBankQuestion)
    .filter((question) => {
      if (seen.has(question.id)) return false;
      seen.add(question.id);
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export type PhotoBarKind =
  "ready" | "processing" | "result" | "error" | "offline" | "permission" | "save-error";

/**
 * Fixed-bar state, most urgent first: processing (cancel) wins,
 * then a save that failed (the reading exists, retry saves it),
 * permission (real alternative door), offline (practice door),
 * generic error (retry same photo / paste), result (practice),
 * ready (photograph).
 */
export function photoBarKind(input: {
  busy: boolean;
  hasResult: boolean;
  errorKind: "permission" | "pick" | "ai" | "save" | null;
  offline: boolean;
}): PhotoBarKind {
  if (input.busy) return "processing";
  if (input.errorKind === "save") return "save-error";
  if (input.errorKind === "permission") return "permission";
  if (input.offline && !input.hasResult) return "offline";
  if (input.errorKind !== null) return "error";
  if (input.hasResult) return "result";
  return "ready";
}

/**
 * One-line preview of the read question for the confirmation
 * hero: whitespace collapsed, rich-text markers stripped, capped
 * with an ellipsis. Never includes alternatives or the answer.
 */
export function photoPreview(prompt: string, maxChars = 90): string {
  const plain = prompt
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxChars) return plain;
  const cut = plain.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Transcription fallback gate (same minimum as before B). */
export function transcribedReady(text: string): boolean {
  return text.trim().length >= 10;
}
