/**
 * Revisão rápida A data loading: the local bank rows for the
 * current module (flashcards/questions/attempts from the shared
 * PracticeData load) plus the unified seen history (attempts +
 * exposure registry, so shown-but-unanswered counts as seen —
 * Gabriel's repetition rule) feeding the pure package assembly.
 * No network, no AI generation, no API key: the checkpoint is
 * mounted from what is already on the device (offline, keyless).
 */
import type { Topic } from "@study-platform/core";

import { moduleTopicIds } from "../../practice/practice-service";
import { exposureForQuestion } from "../../practice/question-exposure-logic";
import {
  loadQuestionExposureState,
  recordShownQuestions,
} from "../../practice/question-exposure-service";
import { loadPracticeData } from "../../services/learning-service";
import { buildQuickReviewPackage, type QuickReviewPackage } from "./quick-review-logic";

/**
 * Mount the relâmpago package for one subject/module. Null when
 * there is no active profile (the screen then points at creating
 * one instead of dead-ending).
 */
export async function loadQuickReviewPackage(input: {
  subjectId: string;
  /** Module root topic id; null = whole subject. */
  moduleTopicId: string | null;
  topics: readonly Topic[];
  nowMs?: number;
}): Promise<QuickReviewPackage | null> {
  const nowMs = input.nowMs ?? Date.now();
  const [practice, exposure] = await Promise.all([
    loadPracticeData(),
    loadQuestionExposureState(nowMs),
  ]);
  if (!practice) return null;

  const lastSeenAtById = new Map<string, number>();
  for (const attempt of practice.attempts) {
    const answeredAtMs = Date.parse(attempt.answeredAt);
    if (!Number.isFinite(answeredAtMs)) continue;
    if (answeredAtMs > (lastSeenAtById.get(attempt.questionId) ?? 0)) {
      lastSeenAtById.set(attempt.questionId, answeredAtMs);
    }
  }
  for (const question of practice.questions) {
    const seen = exposureForQuestion(exposure, question);
    if (seen && seen.lastSeenAt > (lastSeenAtById.get(question.id) ?? 0)) {
      lastSeenAtById.set(question.id, seen.lastSeenAt);
    }
  }

  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  return buildQuickReviewPackage({
    subjectId: input.subjectId,
    moduleTopicIds: input.moduleTopicId ? moduleTopicIds(input.topics, input.moduleTopicId) : null,
    flashcards: practice.flashcards,
    questions: practice.questions,
    attempts: practice.attempts,
    lastSeenAtById,
    nowMs,
    seed: `quick-review:${dayKey}:${input.subjectId}:${input.moduleTopicId ?? "subject"}`,
  });
}

/**
 * Questions presented in the session count as seen even when the
 * student leaves without answering (same exposure registry the
 * Praticar draws read). Best-effort inside the service.
 */
export function recordQuickReviewShown(
  questions: readonly { id: string; prompt: string; explanation: string | null }[],
): void {
  if (questions.length === 0) return;
  void recordShownQuestions(questions);
}
