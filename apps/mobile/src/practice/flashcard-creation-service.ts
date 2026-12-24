/**
 * Flashcard creation service: presets, quick capture (paste text /
 * photo / lesson summary) — all automatic. Structured paste saves
 * locally with no AI; prose/photo go through the keyless chain;
 * lesson preset reuses the summary tool whose flashcards already
 * save themselves. No prompt, provider, preview or manual save is
 * ever shown to the student.
 */
import type { Locale } from "@study-platform/core";

import {
  saveSummaryFlashcards,
  solvePhotoWithAi,
  summarizeWithAi,
} from "../refinement/ai-tools-service";
import { runAutomaticAiAction } from "../services/automatic-ai-service";
import type { AutomaticAiAction } from "../services/automatic-ai-logic";
import { createFlashcard } from "../services/learning-service";
import { assertProfileTokenCurrent, captureProfileToken } from "../services/profile-guard";
import {
  parseQuickCapture,
  type FlashcardPreset,
  type FlashcardStudyContext,
} from "./flashcard-creation-logic";

export interface FlashcardCreationOutcome {
  savedCount: number;
  subjectId: string;
}

export async function runFlashcardPreset(
  preset: FlashcardPreset,
  context: FlashcardStudyContext,
  locale: Locale,
  signal?: AbortSignal,
): Promise<FlashcardCreationOutcome> {
  if (preset.id === "lesson" && context.lessonId && context.lessonTitle) {
    const summary = await summarizeWithAi({
      scope: "lesson",
      id: context.lessonId,
      subjectName: context.subjectName,
      topicName: context.topicName,
      title: context.lessonTitle,
      submoduleNames: [],
      lessonTitles: [context.lessonTitle],
      description: null,
      locale,
      ...(signal ? { signal } : {}),
    });
    const savedCount = await saveSummaryFlashcards(
      summary.result,
      {
        subjectId: context.subjectId,
        subjectName: context.subjectName,
        topicId: context.topicId,
        topicName: context.topicName,
      },
      { providerId: summary.providerId, model: summary.model },
    );
    return { savedCount, subjectId: context.subjectId };
  }
  const outcome = await runAutomaticAiAction(preset.action, locale, signal);
  return { savedCount: outcome.savedCount, subjectId: outcome.subjectId };
}

function captureAction(context: FlashcardStudyContext, sourceText: string): AutomaticAiAction {
  return {
    id: "flashcards-capture",
    kind: "flashcards",
    subjectId: context.subjectId,
    subjectName: context.subjectName,
    topicId: context.topicId,
    topicName: context.topicName,
    difficulty: "medium",
    count: 10,
    sourceText: sourceText.slice(0, 6000),
    errorCount: 0,
  };
}

/**
 * Paste text → flashcards. "frente :: verso" lines save locally
 * instantly (offline, no AI); prose goes to the keyless chain as
 * grounding. Either way the student only pastes and taps once.
 */
export async function createFlashcardsFromText(
  text: string,
  context: FlashcardStudyContext,
  locale: Locale,
  signal?: AbortSignal,
): Promise<FlashcardCreationOutcome> {
  const structured = parseQuickCapture(text);
  if (structured) {
    const token = captureProfileToken();
    for (const draft of structured) {
      assertProfileTokenCurrent(token);
      await createFlashcard({
        subjectId: context.subjectId,
        topicId: context.topicId,
        front: draft.front,
        back: draft.back,
        source: "manual",
      });
    }
    return { savedCount: structured.length, subjectId: context.subjectId };
  }
  const outcome = await runAutomaticAiAction(captureAction(context, text), locale, signal);
  return { savedCount: outcome.savedCount, subjectId: outcome.subjectId };
}

/**
 * Photo → flashcards: vision link extracts the content, then the
 * keyless chain turns it into cards. Image is never stored.
 * Throws on vision failure so the UI can offer the paste-text
 * fallback (transcription) instead of a form.
 */
export async function createFlashcardsFromPhoto(
  imageDataUrl: string,
  context: FlashcardStudyContext,
  locale: Locale,
  signal?: AbortSignal,
): Promise<FlashcardCreationOutcome> {
  const photo = await solvePhotoWithAi({
    ...(signal ? { signal } : {}),
    imageDataUrl,
    transcribedText: null,
    subjectName: context.subjectName,
    locale,
  });
  const source = [photo.result.extractedText, ...photo.result.steps, photo.result.finalAnswer]
    .filter(Boolean)
    .join("\n");
  const outcome = await runAutomaticAiAction(captureAction(context, source), locale, signal);
  return { savedCount: outcome.savedCount, subjectId: outcome.subjectId };
}
