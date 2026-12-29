/**
 * Simulados B "Continuar e evoluir" (Gabriel chose B, 2026-12-29:
 * it encourages the student to improve). Pure logic for the
 * evolution hero, ready presets, honest pool count and the
 * unseen-first draw. No React/Expo/SQLite: the section feeds it
 * the real exams/questions/attempts it already receives.
 *
 * Encouraging, never shaming: evolution reports average, last
 * score and the delta against the previous exam as information
 * to act on ("subiu X pontos" / "cada simulado conta"), never
 * as a verdict. Numbers are always the student's real ones.
 */
import type { Difficulty, Exam, Question, QuestionListItem } from "@study-platform/core";

/** One ready-made / repeated exam format. Null filter = mixed. */
export interface ExamFormat {
  subjectId: string | null;
  difficulty: Difficulty | null;
  questionListId: string | null;
  count: number;
  /** Null = no time limit. */
  minutes: number | null;
}

/** Ready presets (proposal B/common: 2 min per question). */
export const QUICK_FORMAT: ExamFormat = {
  subjectId: null,
  difficulty: null,
  questionListId: null,
  count: 10,
  minutes: 20,
};
export const MIXED_FORMAT: ExamFormat = {
  subjectId: null,
  difficulty: null,
  questionListId: null,
  count: 20,
  minutes: 40,
};
export const reinforceFormat = (subjectId: string): ExamFormat => ({
  subjectId,
  difficulty: null,
  questionListId: null,
  count: 10,
  minutes: 20,
});

/** Minimum graded answers before a subject may be called weak. */
export const WEAK_SUBJECT_MIN_GRADED = 5;

export interface WeakSubject {
  subjectId: string;
  accuracy: number;
  graded: number;
  answered: number;
}

/**
 * Subjects to reinforce, lowest accuracy first, only with a real
 * sample (never invent weakness from 2 answers). Subjects with
 * no questions left in the pool are dropped by the caller when
 * it builds the preset; here the sample rule lives.
 */
export function weakSubjects(
  entries: readonly {
    subjectId: string;
    accuracy: number | null;
    graded: number;
    answered: number;
  }[],
  limit = 5,
): WeakSubject[] {
  return entries
    .filter(
      (entry): entry is WeakSubject =>
        entry.accuracy !== null && entry.graded >= WEAK_SUBJECT_MIN_GRADED,
    )
    .sort((a, b) => a.accuracy - b.accuracy || b.graded - a.graded)
    .slice(0, limit);
}

/* Evolution -------------------------------------------------------- */

export interface EvolutionBar {
  examId: string;
  score: number;
  totalQuestions: number;
  correctCount: number;
  /** Epoch ms the exam finished (or started, legacy rows). */
  atMs: number;
}

export interface ExamEvolution {
  finishedCount: number;
  /** Mean score (0..1) over finished exams; null when none. */
  average: number | null;
  last: EvolutionBar | null;
  /** Last score minus the previous one (0..1 points); null <2. */
  deltaVsPrevious: number | null;
  /** Best score so far (0..1); null when none. */
  best: number | null;
  /** Up to 7 most recent finished exams, oldest first (bars). */
  bars: EvolutionBar[];
}

const examTimeMs = (exam: Exam): number => {
  const iso = exam.finishedAt ?? exam.startedAt ?? exam.createdAt;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
};

/** Finished exams with a score, most recent first. */
export function finishedExams(exams: readonly Exam[]): Exam[] {
  return exams
    .filter((exam) => exam.status === "finished" && exam.score !== null)
    .sort((a, b) => examTimeMs(b) - examTimeMs(a));
}

export function examEvolution(exams: readonly Exam[]): ExamEvolution {
  const finished = finishedExams(exams);
  const barsAll: EvolutionBar[] = finished.map((exam) => ({
    examId: exam.id,
    score: exam.score ?? 0,
    totalQuestions: exam.totalQuestions,
    correctCount: exam.correctCount ?? 0,
    atMs: examTimeMs(exam),
  }));
  const average =
    barsAll.length === 0 ? null : barsAll.reduce((sum, bar) => sum + bar.score, 0) / barsAll.length;
  return {
    finishedCount: barsAll.length,
    average,
    last: barsAll[0] ?? null,
    deltaVsPrevious:
      barsAll.length >= 2 ? (barsAll[0]?.score ?? 0) - (barsAll[1]?.score ?? 0) : null,
    best: barsAll.length === 0 ? null : Math.max(...barsAll.map((bar) => bar.score)),
    bars: barsAll.slice(0, 7).reverse(),
  };
}

/** Most recent exam still open (the highlighted continue line). */
export function openExam(exams: readonly Exam[]): Exam | null {
  return (
    exams
      .filter((exam) => exam.status === "in_progress")
      .sort((a, b) => examTimeMs(b) - examTimeMs(a))[0] ?? null
  );
}

/**
 * The format of an existing exam, for "repetir formato / refazer
 * parecido": same subject (when it was a single one), difficulty
 * (when single), list, requested count and time. Multi-subject
 * track exams repeat as mixed — said honestly by the caller.
 */
export function formatFromExam(exam: Exam): ExamFormat {
  const { config } = exam;
  return {
    subjectId: config.subjectIds.length === 1 ? (config.subjectIds[0] ?? null) : null,
    difficulty: config.difficulties.length === 1 ? (config.difficulties[0] ?? null) : null,
    questionListId: config.questionListId,
    count: Math.max(1, config.count),
    minutes:
      config.timeLimitSeconds === null
        ? null
        : Math.max(1, Math.round(config.timeLimitSeconds / 60)),
  };
}

/* Pool + unseen-first draw ----------------------------------------- */

export type PoolQuestion = Pick<Question, "id" | "subjectId" | "difficulty">;

/** Questions matching a format, from the already-loaded bank. */
export function examPool<T extends PoolQuestion>(
  questions: readonly T[],
  listItems: readonly Pick<QuestionListItem, "listId" | "questionId" | "deletedAt">[],
  format: Pick<ExamFormat, "subjectId" | "difficulty" | "questionListId">,
): T[] {
  const inList =
    format.questionListId === null
      ? null
      : new Set(
          listItems
            .filter((item) => item.listId === format.questionListId && item.deletedAt === null)
            .map((item) => item.questionId),
        );
  return questions.filter(
    (question) =>
      (format.subjectId === null || question.subjectId === format.subjectId) &&
      (format.difficulty === null || question.difficulty === format.difficulty) &&
      (inList === null || inList.has(question.id)),
  );
}

export interface ExamDraw<T> {
  questions: T[];
  /** How many of the drawn questions the student had never seen. */
  unseenCount: number;
  /** Pool size before drawing (the honest "bolo"). */
  poolCount: number;
  /** Unseen questions available in the pool. */
  unseenPoolCount: number;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Unseen-first draw (same rule Gabriel approved for Praticar):
 * never-seen questions fill the exam first; seen ones only
 * refill when the unseen pool cannot, oldest-seen first so the
 * most recent repeats come last. "Seen" is attempts ∪ exposure
 * registry (shown-but-unanswered counts), resolved by the caller
 * into `lastSeenAtById`.
 */
export function drawExamQuestions<T extends { id: string }>(
  pool: readonly T[],
  lastSeenAtById: ReadonlyMap<string, number>,
  count: number,
  random: () => number = Math.random,
): ExamDraw<T> {
  const unseen = pool.filter((question) => !lastSeenAtById.has(question.id));
  const seen = pool
    .filter((question) => lastSeenAtById.has(question.id))
    .sort((a, b) => (lastSeenAtById.get(a.id) ?? 0) - (lastSeenAtById.get(b.id) ?? 0));
  const ordered = [...shuffled(unseen, random), ...seen];
  const questions = ordered.slice(0, Math.max(0, count));
  return {
    questions,
    unseenCount: questions.filter((question) => !lastSeenAtById.has(question.id)).length,
    poolCount: pool.length,
    unseenPoolCount: unseen.length,
  };
}

/* Review breakdown --------------------------------------------------- */

export interface SubjectBreakdown {
  subjectId: string;
  total: number;
  answered: number;
  correct: number;
}

/** Per-subject result of a finished exam, weakest first. */
export function reviewBreakdown(
  entries: readonly {
    question: Pick<Question, "subjectId">;
    attempt: { isCorrect: boolean | null } | null;
  }[],
): SubjectBreakdown[] {
  const bySubject = new Map<string, SubjectBreakdown>();
  for (const entry of entries) {
    const row = bySubject.get(entry.question.subjectId) ?? {
      subjectId: entry.question.subjectId,
      total: 0,
      answered: 0,
      correct: 0,
    };
    row.total += 1;
    if (entry.attempt) {
      row.answered += 1;
      if (entry.attempt.isCorrect === true) row.correct += 1;
    }
    bySubject.set(entry.question.subjectId, row);
  }
  return [...bySubject.values()].sort(
    (a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total,
  );
}
