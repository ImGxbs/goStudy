/**
 * Flashcard creation redesign (Gabriel, 2026-12-22): creation was
 * "muito complexa, assim como as questões estavam". Same combined
 * pattern as the question bank: centered on what the student is
 * studying, presets first, manual form reduced to front/back/save
 * with subject/topic inferred from context, everything else behind
 * one "Mais opções" disclosure. Pure logic, unit-tested.
 */
import type { Subject, Topic } from "@study-platform/core";

import {
  difficultyForAccuracy,
  recentWrongQuestions,
  type AutomaticAiAction,
  type AutomaticAiContext,
} from "../services/automatic-ai-logic";

export type FlashcardPresetId = "module" | "errors" | "lesson";

export interface FlashcardStudyContext {
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  lessonId: string | null;
  lessonTitle: string | null;
}

export interface FlashcardPreset {
  id: FlashcardPresetId;
  /** Live count the student can recognize (errors, cards in module…). */
  count: number;
  action: AutomaticAiAction;
}

/**
 * Current-study context for the hero + manual-form inference:
 * continue-watching wins; otherwise the subject of the latest
 * attempt; otherwise the first subject. Null only with no subject
 * (screen then points to Estudar, never to a form).
 */
export function flashcardStudyContext(input: {
  subjects: readonly Subject[];
  topics: readonly Topic[];
  continueWatching: {
    subject: Subject;
    topic: Topic | null;
    lesson: { id: string; title: string };
  } | null;
  latestAttemptSubjectId: string | null;
}): FlashcardStudyContext | null {
  if (input.continueWatching) {
    const { subject, topic, lesson } = input.continueWatching;
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      topicId: topic?.id ?? null,
      topicName: topic?.name ?? null,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
    };
  }
  const subject =
    input.subjects.find((entry) => entry.id === input.latestAttemptSubjectId) ??
    input.subjects[0] ??
    null;
  if (!subject) return null;
  const topic = input.topics.find((entry) => entry.subjectId === subject.id) ?? null;
  return {
    subjectId: subject.id,
    subjectName: subject.name,
    topicId: topic?.id ?? null,
    topicName: topic?.name ?? null,
    lessonId: null,
    lessonTitle: null,
  };
}

/**
 * One-tap presets: Do meu módulo / Dos meus erros / Da aula atual.
 * Each carries a ready AutomaticAiAction (kind flashcards) so the
 * existing keyless chain generates, validates, dedupes and saves —
 * the student never sees a prompt, provider, count or preview.
 */
export function flashcardPresets(input: {
  context: FlashcardStudyContext;
  data: AutomaticAiContext;
  cardsInModule: number;
}): FlashcardPreset[] {
  const { context, data } = input;
  const accuracy =
    data.accuracyBySubject.find((entry) => entry.subjectId === context.subjectId)?.accuracy ?? null;
  const wrong = recentWrongQuestions(data);
  const errorSubject = data.subjects.find((subject) => subject.id === wrong[0]?.subjectId) ?? null;
  const errorTopic = wrong[0]?.topicId
    ? (data.topics.find((topic) => topic.id === wrong[0]?.topicId) ?? null)
    : null;

  const base = {
    kind: "flashcards" as const,
    difficulty: difficultyForAccuracy(accuracy),
    count: 8,
    sourceText: null,
    errorCount: wrong.length,
  };
  const presets: FlashcardPreset[] = [
    {
      id: "module",
      count: input.cardsInModule,
      action: {
        ...base,
        id: "flashcards-current",
        subjectId: context.subjectId,
        subjectName: context.subjectName,
        topicId: context.topicId,
        topicName: context.topicName,
      },
    },
    {
      id: "errors",
      count: wrong.length,
      action: {
        ...base,
        id: "flashcards-errors",
        difficulty: "easy",
        subjectId: errorSubject?.id ?? context.subjectId,
        subjectName: errorSubject?.name ?? context.subjectName,
        topicId: errorTopic?.id ?? context.topicId,
        topicName: errorTopic?.name ?? context.topicName,
        sourceText:
          wrong.length > 0
            ? wrong
                .map((question) => question.prompt)
                .join("\n\n")
                .slice(0, 4000)
            : null,
      },
    },
  ];
  if (context.lessonTitle) {
    presets.push({
      id: "lesson",
      count: 0,
      action: {
        ...base,
        id: "flashcards-lesson",
        subjectId: context.subjectId,
        subjectName: context.subjectName,
        topicId: context.topicId,
        topicName: context.topicName,
        // Lesson title grounds generation; summary preset in the UI
        // goes through summarizeWithAi instead when available.
        sourceText: context.lessonTitle,
      },
    });
  }
  return presets;
}

/**
 * Manual target inference: editing keeps the card's own
 * subject/topic; a new card inherits the study context. The form
 * only shows subject/topic chips inside "Mais opções".
 */
export function inferManualTarget(input: {
  context: FlashcardStudyContext | null;
  editing: { subjectId: string; topicId: string | null } | null;
  overrideSubjectId: string | null;
  overrideTopicId: string | null;
  overrideTouched: boolean;
}): { subjectId: string | null; topicId: string | null } {
  if (input.overrideTouched && input.overrideSubjectId) {
    return { subjectId: input.overrideSubjectId, topicId: input.overrideTopicId };
  }
  if (input.editing) return { subjectId: input.editing.subjectId, topicId: input.editing.topicId };
  if (input.context) return { subjectId: input.context.subjectId, topicId: input.context.topicId };
  return { subjectId: input.overrideSubjectId, topicId: input.overrideTopicId };
}

export interface QuickCaptureDraft {
  front: string;
  back: string;
}

const PAIR_SEPARATORS = ["::", "\t", " — ", " – ", " - "] as const;

/**
 * Quick capture, structured path: lines like "frente :: verso"
 * (also tab / dash) become cards locally, no AI, no network.
 * Returns null when the text is prose — the caller then sends it
 * to the keyless chain as sourceText instead of asking the
 * student to format anything.
 */
export function parseQuickCapture(text: string): QuickCaptureDraft[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return null;
  const drafts: QuickCaptureDraft[] = [];
  for (const line of lines) {
    let pair: QuickCaptureDraft | null = null;
    for (const separator of PAIR_SEPARATORS) {
      const index = line.indexOf(separator);
      if (index > 0) {
        const front = line.slice(0, index).trim();
        const back = line.slice(index + separator.length).trim();
        if (front && back) pair = { front, back };
        break;
      }
    }
    if (!pair) return null;
    drafts.push(pair);
  }
  return drafts.length > 0 ? drafts.slice(0, 30) : null;
}

/**
 * Cloze helper behind "Mais opções": the student marks the answer
 * with ==term== in the front; we store the engine syntax
 * {{c1::term}}. No syntax to memorize in the main flow.
 */
export function applyClozeMarks(front: string): string {
  let index = 0;
  return front.replace(/==([^=]+?)==/g, (_match, term: string) => {
    index += 1;
    return `{{c${index}::${term.trim()}}}`;
  });
}

export function hasClozeMarks(front: string): boolean {
  return /==[^=]+?==/.test(front) || /\{\{c\d+::/.test(front);
}
