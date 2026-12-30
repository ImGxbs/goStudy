/**
 * Revisão rápida A "Sessão relâmpago" (Gabriel chose sketch A,
 * 2026-12-29): the app mounts a short checkpoint package from the
 * CURRENT module — due flashcards + a few module questions, recent
 * errors in the mix — and one tap starts reviewing. Automation-
 * first: the student mounts/marks/selects nothing.
 *
 * This is NOT a sixth Praticar mode: "Revisar conteúdos" there is
 * 15-20 varied questions from seen subjects; here the scope is the
 * module being learned now, born in Estudar, always short
 * (<=5 cards + <=5 questions, interleaved). Pure package assembly;
 * loading/persistence live in quick-review-service.ts and the
 * session UI in quick-review-section.tsx.
 *
 * Draw rules carried over from Praticar (Gabriel's standing rules):
 * official questions first, unseen first (shown-but-unanswered
 * counts as seen via lastSeenAtById), unofficial labeled by the UI
 * ("Não oficial · {source}"), AI last resort capped by aiShareCap,
 * duplicates filtered with the official copy winning (dedupPool).
 * Recent errors are the one deliberate repeat: up to 2 questions
 * whose LAST attempt was wrong inside the window lead the question
 * slots, so the checkpoint revisits what just slipped.
 */
import type { Attempt, Flashcard, Question } from "@study-platform/core";

import {
  aiShareCap,
  dedupPool,
  isAiQuestion,
  isDrawablePoolQuestion,
  provenanceRank,
  shuffleSeeded,
} from "../../practice/practice-logic";

/** Sketch A package caps: 5 due cards + 5 module questions. */
export const QUICK_REVIEW_MAX_CARDS = 5;
export const QUICK_REVIEW_MAX_QUESTIONS = 5;
/** Recent-error questions inside the question slots (never all). */
export const QUICK_REVIEW_MAX_ERROR_QUESTIONS = 2;
/** "Recent" = last attempt wrong within this many days. */
export const QUICK_REVIEW_ERROR_WINDOW_DAYS = 30;

export type QuickReviewItem =
  | { kind: "card"; card: Flashcard }
  | { kind: "question"; question: Question; fromRecentError: boolean };

export interface QuickReviewPackage {
  /** Interleaved session order (card, question, card, question...). */
  items: QuickReviewItem[];
  /** Due cards inside the package (<= QUICK_REVIEW_MAX_CARDS). */
  cardCount: number;
  /** Questions inside the package (<= QUICK_REVIEW_MAX_QUESTIONS). */
  questionCount: number;
  /** Package questions that came from recent errors. */
  errorQuestionCount: number;
  /** Real due cards in the module (may exceed the package cap). */
  dueCardTotal: number;
  /** Real flashcards in the module, due or not. */
  cardTotal: number;
  /** Distinct module questions whose last attempt was a recent error. */
  recentErrorTotal: number;
  /** Honest short estimate for the hero/bar (sketch: 5+5 -> ~6 min). */
  estimatedMinutes: number;
}

export interface QuickReviewInput {
  subjectId: string;
  /** Module topic + subtopics; null = whole subject (no module yet). */
  moduleTopicIds: ReadonlySet<string> | null;
  flashcards: readonly Flashcard[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
  /** Unified seen history (attempts + exposure); absent = unseen. */
  lastSeenAtById?: ReadonlyMap<string, number> | undefined;
  nowMs: number;
  /** Deterministic shuffle seed (date + module in the service). */
  seed: string;
}

const DIFFICULTY_RANK = { easy: 0, medium: 1, hard: 2 } as const;

function inScope(
  entry: { subjectId: string; topicId: string | null },
  subjectId: string,
  moduleTopicIds: ReadonlySet<string> | null,
): boolean {
  if (entry.subjectId !== subjectId) return false;
  if (moduleTopicIds === null) return true;
  return entry.topicId !== null && moduleTopicIds.has(entry.topicId);
}

/** Latest attempt per question id (epoch ms + correctness). */
function lastAttemptByQuestion(
  attempts: readonly Attempt[],
): Map<string, { answeredAtMs: number; isCorrect: boolean | null }> {
  const byId = new Map<string, { answeredAtMs: number; isCorrect: boolean | null }>();
  for (const attempt of attempts) {
    const answeredAtMs = Date.parse(attempt.answeredAt);
    if (!Number.isFinite(answeredAtMs)) continue;
    const existing = byId.get(attempt.questionId);
    if (!existing || answeredAtMs > existing.answeredAtMs) {
      byId.set(attempt.questionId, { answeredAtMs, isCorrect: attempt.isCorrect });
    }
  }
  return byId;
}

/**
 * Mount the relâmpago package. Empty items = nothing to review
 * right now (first use / everything in day); the screen turns that
 * into a useful state with a real action, never a dead end.
 */
export function buildQuickReviewPackage(input: QuickReviewInput): QuickReviewPackage {
  const { subjectId, moduleTopicIds, nowMs, seed } = input;
  const lastSeenAtById = input.lastSeenAtById ?? new Map<string, number>();

  /* Cards: module scope, due only, oldest due first. */
  const moduleCards = input.flashcards.filter((card) => inScope(card, subjectId, moduleTopicIds));
  const dueCards = moduleCards
    .filter((card) => Date.parse(card.dueAt) <= nowMs)
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.id.localeCompare(b.id));
  const pickedCards = dueCards.slice(0, QUICK_REVIEW_MAX_CARDS);

  /* Questions: module scope, drawable, deduped (official wins). */
  const scoped = input.questions.filter(
    (question) =>
      inScope(question, subjectId, moduleTopicIds) &&
      question.qualityFlaggedAt === null &&
      isDrawablePoolQuestion(question),
  );
  const pool = dedupPool(scoped).pool;
  const lastAttempts = lastAttemptByQuestion(input.attempts);
  const errorCutoff = nowMs - QUICK_REVIEW_ERROR_WINDOW_DAYS * 86_400_000;
  const isRecentError = (question: Question): boolean => {
    const last = lastAttempts.get(question.id);
    return last !== undefined && last.isCorrect === false && last.answeredAtMs >= errorCutoff;
  };
  const recentErrors = pool
    .filter(isRecentError)
    .sort(
      (a, b) =>
        (lastAttempts.get(b.id)?.answeredAtMs ?? 0) - (lastAttempts.get(a.id)?.answeredAtMs ?? 0) ||
        provenanceRank(a) - provenanceRank(b),
    );

  /* Fresh order: official first, unseen first, easy->hard inside a
     tier, objective before essay (checkpoint stays short); the
     seeded shuffle only breaks ties inside identical keys. */
  const freshOrder = (questions: readonly Question[]): Question[] =>
    shuffleSeeded(questions, seed).sort(
      (a, b) =>
        provenanceRank(a) - provenanceRank(b) ||
        DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty] ||
        Number(a.type === "essay") - Number(b.type === "essay"),
    );
  const unseen = freshOrder(
    pool.filter((question) => !lastSeenAtById.has(question.id) && !isRecentError(question)),
  );
  const seenRefill = pool
    .filter((question) => lastSeenAtById.has(question.id) && !isRecentError(question))
    .sort(
      (a, b) =>
        provenanceRank(a) - provenanceRank(b) ||
        (lastSeenAtById.get(a.id) ?? 0) - (lastSeenAtById.get(b.id) ?? 0),
    );

  const pickedQuestions: { question: Question; fromRecentError: boolean }[] = [];
  const pickedIds = new Set<string>();
  let aiPicked = 0;
  const aiCap = aiShareCap(QUICK_REVIEW_MAX_QUESTIONS);
  const take = (question: Question, fromRecentError: boolean): boolean => {
    if (pickedQuestions.length >= QUICK_REVIEW_MAX_QUESTIONS) return false;
    if (pickedIds.has(question.id)) return false;
    // AI is capped last resort: beyond the cap the package stays
    // honestly shorter instead of padding with AI.
    if (isAiQuestion(question) && aiPicked >= aiCap) return false;
    if (isAiQuestion(question)) aiPicked += 1;
    pickedIds.add(question.id);
    pickedQuestions.push({ question, fromRecentError });
    return true;
  };
  let errorPicked = 0;
  for (const question of recentErrors) {
    if (errorPicked >= QUICK_REVIEW_MAX_ERROR_QUESTIONS) break;
    if (take(question, true)) errorPicked += 1;
  }
  // Provenance band first (official before unofficial before own
  // before AI), unseen before seen inside each band — the same
  // ordering contract as the Praticar draws.
  for (const rank of [0, 1, 2, 3] as const) {
    for (const question of unseen) {
      if (provenanceRank(question) === rank) take(question, false);
    }
    for (const question of seenRefill) {
      if (provenanceRank(question) === rank) take(question, false);
    }
  }
  // Error questions beyond the error cap may still refill a thin
  // pool (they are real module questions), just not lead it.
  for (const question of recentErrors) take(question, true);

  /* Interleave card/question so the session feels mixed from the
     first tap; the longer side finishes in its own order. */
  const items: QuickReviewItem[] = [];
  const longest = Math.max(pickedCards.length, pickedQuestions.length);
  for (let index = 0; index < longest; index += 1) {
    const card = pickedCards[index];
    if (card) items.push({ kind: "card", card });
    const entry = pickedQuestions[index];
    if (entry) {
      items.push({
        kind: "question",
        question: entry.question,
        fromRecentError: entry.fromRecentError,
      });
    }
  }

  return {
    items,
    cardCount: pickedCards.length,
    questionCount: pickedQuestions.length,
    errorQuestionCount: pickedQuestions.filter((entry) => entry.fromRecentError).length,
    dueCardTotal: dueCards.length,
    cardTotal: moduleCards.length,
    recentErrorTotal: recentErrors.length,
    estimatedMinutes:
      items.length === 0
        ? 0
        : Math.max(1, Math.round(pickedCards.length * 0.4 + pickedQuestions.length * 0.8)),
  };
}

export type QuickReviewScreenKind = "ready" | "firstTime" | "inDay" | "preparing";

/**
 * Which face the screen shows. First time (no module activity and
 * an empty package) gets the sketch's first-lesson hero instead of
 * a wall of zeros; activity with an empty package is "em dia"
 * (guilt-free, with a real next action); no lessons yet is the
 * honest preparing state.
 */
export function quickReviewScreenKind(input: {
  packageItemCount: number;
  moduleLessonCount: number;
  hasModuleActivity: boolean;
}): QuickReviewScreenKind {
  if (input.packageItemCount > 0) return "ready";
  if (input.moduleLessonCount === 0) return "preparing";
  return input.hasModuleActivity ? "inDay" : "firstTime";
}
