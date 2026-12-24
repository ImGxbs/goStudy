/**
 * Automatic AI service: one learning tap in, study material saved
 * and ready out. Provider/model/prompt/difficulty/count are all
 * decided by the app (keyless chain by default); generated items
 * are validated by the shared AI gate, de-duplicated against the
 * bank, and saved immediately with AI provenance — no preview, no
 * review, no manual save. Answers stay hidden until attempted in
 * the session the student is taken to.
 */
import { findDuplicateIndexes } from "@study-platform/ai";
import type { Locale } from "@study-platform/core";

import {
  generateAiFlashcards,
  generateAiQuestions,
  loadAiSettings,
  saveFlashcardDrafts,
  saveQuestionDrafts,
} from "./ai-service";
import type { AutomaticAiAction } from "./automatic-ai-logic";
import { loadPracticeData } from "./learning-service";
import { assertProfileTokenCurrent, captureProfileToken } from "./profile-guard";

export interface AutomaticAiOutcome {
  savedCount: number;
  subjectId: string;
  kind: "questions" | "flashcards";
}

export async function runAutomaticAiAction(
  action: AutomaticAiAction,
  locale: Locale,
  signal?: AbortSignal,
): Promise<AutomaticAiOutcome> {
  const token = captureProfileToken();
  const [settings, data] = await Promise.all([loadAiSettings(), loadPracticeData()]);
  const providerId = settings.providerId;
  const model = settings.models[providerId] ?? "";
  const request = {
    kind: action.kind,
    subjectName: action.subjectName,
    topicName: action.topicName,
    difficulty: action.difficulty,
    count: action.count,
    questionTypes: ["multiple_choice", "true_false"] as const,
    locale,
    sourceText: action.sourceText,
  };
  const target = {
    subjectId: action.subjectId,
    subjectName: action.subjectName,
    topicId: action.topicId,
    topicName: action.topicName,
  };

  if (action.kind === "questions") {
    const outcome = await generateAiQuestions(providerId, model, request, signal);
    const duplicates = findDuplicateIndexes(
      outcome.result.valid.map((draft) => draft.prompt),
      (data?.questions ?? []).map((question) => question.prompt),
    );
    const fresh = outcome.result.valid.filter((_, index) => !duplicates.has(index));
    assertProfileTokenCurrent(token);
    const savedCount =
      fresh.length > 0
        ? await saveQuestionDrafts(fresh, target, {
            providerId: outcome.providerId,
            model: outcome.model,
          })
        : 0;
    return { savedCount, subjectId: action.subjectId, kind: action.kind };
  }

  const outcome = await generateAiFlashcards(providerId, model, request, signal);
  const duplicates = findDuplicateIndexes(
    outcome.result.valid.map((draft) => draft.front),
    (data?.flashcards ?? []).map((card) => card.front),
  );
  const fresh = outcome.result.valid.filter((_, index) => !duplicates.has(index));
  const savedCount =
    fresh.length > 0
      ? await saveFlashcardDrafts(fresh, target, {
          providerId: outcome.providerId,
          model: outcome.model,
        })
      : 0;
  return { savedCount, subjectId: action.subjectId, kind: action.kind };
}
