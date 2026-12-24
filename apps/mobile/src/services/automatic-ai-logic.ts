/**
 * Automatic AI (Gabriel, 2026-12-22): AI is invisible
 * infrastructure. The app derives topic, difficulty, quantity and
 * prompt grounding from study context — current module (latest
 * attempt), weakest subject (accuracy), and recent errors — so the
 * student only taps a learning action. Pure logic, unit-tested.
 */
import type { Attempt, Difficulty, Question, Subject, Topic } from "@study-platform/core";

export type AutomaticAiActionId =
  | "questions-current"
  | "flashcards-errors"
  | "questions-weak"
  | "flashcards-current"
  | "flashcards-lesson"
  | "flashcards-capture";

export interface AutomaticAiAction {
  id: AutomaticAiActionId;
  kind: "questions" | "flashcards";
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  difficulty: Difficulty;
  count: number;
  /** Grounding built by the app (e.g. recent wrong prompts). */
  sourceText: string | null;
  /** Recent wrong answers feeding this action (0 when none). */
  errorCount: number;
}

export interface AutomaticAiContext {
  subjects: readonly Subject[];
  topics: readonly Topic[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
  accuracyBySubject: readonly {
    subjectId: string;
    accuracy: number | null;
    answered: number;
  }[];
}

/** Difficulty follows mastery: struggling → easy, strong → hard. */
export function difficultyForAccuracy(accuracy: number | null): Difficulty {
  if (accuracy === null) return "medium";
  if (accuracy < 0.5) return "easy";
  if (accuracy < 0.75) return "medium";
  return "hard";
}

function latestAttemptQuestion(context: AutomaticAiContext): Question | null {
  const byId = new Map(context.questions.map((question) => [question.id, question]));
  const sorted = [...context.attempts].sort((a, b) => b.answeredAt.localeCompare(a.answeredAt));
  for (const attempt of sorted) {
    const question = byId.get(attempt.questionId);
    if (question) return question;
  }
  return null;
}

/** Recent wrong questions, newest first, de-duplicated. */
export function recentWrongQuestions(context: AutomaticAiContext, limit = 8): Question[] {
  const byId = new Map(context.questions.map((question) => [question.id, question]));
  const seen = new Set<string>();
  const wrong: Question[] = [];
  const sorted = [...context.attempts].sort((a, b) => b.answeredAt.localeCompare(a.answeredAt));
  for (const attempt of sorted) {
    if (attempt.isCorrect !== false || seen.has(attempt.questionId)) continue;
    const question = byId.get(attempt.questionId);
    if (!question) continue;
    seen.add(attempt.questionId);
    wrong.push(question);
    if (wrong.length >= limit) break;
  }
  return wrong;
}

function weakestSubjectId(context: AutomaticAiContext): string | null {
  const ranked = context.accuracyBySubject
    .filter((entry) => entry.accuracy !== null && entry.answered >= 3)
    .sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1));
  return ranked[0]?.subjectId ?? null;
}

/**
 * The automatic actions for the reinforcement screen, derived
 * entirely from context. Empty when the student has no subject yet
 * (the screen then points to Estudar, never to a form).
 */
export function automaticAiActions(context: AutomaticAiContext): AutomaticAiAction[] {
  if (context.subjects.length === 0) return [];
  const subjectById = new Map(context.subjects.map((subject) => [subject.id, subject]));
  const topicById = new Map(context.topics.map((topic) => [topic.id, topic]));
  const accuracyOf = (subjectId: string) =>
    context.accuracyBySubject.find((entry) => entry.subjectId === subjectId)?.accuracy ?? null;

  const currentQuestion = latestAttemptQuestion(context);
  const currentSubject =
    (currentQuestion ? subjectById.get(currentQuestion.subjectId) : undefined) ??
    context.subjects[0]!;
  const currentTopic = currentQuestion?.topicId
    ? (topicById.get(currentQuestion.topicId) ?? null)
    : (context.topics.find((topic) => topic.subjectId === currentSubject.id) ?? null);

  const wrong = recentWrongQuestions(context);
  const errorSubject =
    (wrong[0] ? subjectById.get(wrong[0].subjectId) : undefined) ?? currentSubject;
  const errorTopic = wrong[0]?.topicId ? (topicById.get(wrong[0].topicId) ?? null) : currentTopic;

  const weakId = weakestSubjectId(context);
  const weakSubject = (weakId ? subjectById.get(weakId) : undefined) ?? errorSubject;
  const weakTopic = context.topics.find((topic) => topic.subjectId === weakSubject.id) ?? null;

  return [
    {
      id: "questions-current",
      kind: "questions",
      subjectId: currentSubject.id,
      subjectName: currentSubject.name,
      topicId: currentTopic?.id ?? null,
      topicName: currentTopic?.name ?? null,
      difficulty: difficultyForAccuracy(accuracyOf(currentSubject.id)),
      count: 5,
      sourceText: null,
      errorCount: wrong.length,
    },
    {
      id: "flashcards-errors",
      kind: "flashcards",
      subjectId: errorSubject.id,
      subjectName: errorSubject.name,
      topicId: errorTopic?.id ?? null,
      topicName: errorTopic?.name ?? null,
      difficulty: "easy",
      count: 8,
      sourceText:
        wrong.length > 0
          ? wrong
              .map((question) => question.prompt)
              .join("\n\n")
              .slice(0, 4000)
          : null,
      errorCount: wrong.length,
    },
    {
      id: "questions-weak",
      kind: "questions",
      subjectId: weakSubject.id,
      subjectName: weakSubject.name,
      topicId: weakTopic?.id ?? null,
      topicName: weakTopic?.name ?? null,
      difficulty: difficultyForAccuracy(accuracyOf(weakSubject.id)),
      count: 5,
      sourceText: null,
      errorCount: wrong.length,
    },
  ];
}
