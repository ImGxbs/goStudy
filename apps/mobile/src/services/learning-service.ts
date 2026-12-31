/**
 * Stage 5 application service: learning system scoped to the active
 * profile — question bank, custom lists, attempts, mock exams,
 * flashcards with SM-2 spaced repetition, and initial statistics.
 * Screens call this; they never touch SQLite. Correction and
 * scheduling live in @study-platform/core, persistence in
 * @study-platform/db; this layer only wires them to the active
 * profile, following content-service patterns.
 */
import * as Crypto from "expo-crypto";

import {
  capLeechesInQueue,
  initialScheduling,
  questionProvenanceTier,
  questionSourceName,
  normalizeSearchText,
  nowIso,
  uuidv7,
  type AnswerInput,
  type Attempt,
  type Difficulty,
  type Exam,
  type ExamConfigInput,
  type Flashcard,
  type FlashcardGrade,
  type Question,
  type QuestionList,
  type QuestionListItem,
  type ProvenanceTier,
  type QuestionPayload,
  type QuestionType,
  type Subject,
  type Tag,
  type TagAssignment,
  type Topic,
} from "@study-platform/core";
import {
  accuracyBySubject,
  addQuestionToList,
  AttemptRepository,
  abandonExam,
  createExam,
  createExamFromQuestions,
  ExamRepository,
  finishExam,
  FlashcardRepository,
  getExamQuestions,
  learningStats,
  MetaRepository,
  META_KEYS,
  mostMissedQuestions,
  qualityFlaggedDedupKeys,
  QuestionListItemRepository,
  QuestionListRepository,
  QuestionRepository,
  recordAttempt,
  recordExamAttempt,
  removeQuestionFromList,
  reviewFlashcard,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
  type CreatedExam,
  type ExamQuestionEntry,
  type ExamResult,
  type LearningStats,
  type MostMissedQuestion,
  type QuestionFilters,
  type ReviewFlashcardResult,
  type SubjectAccuracy,
} from "@study-platform/db";

import { editedExplanation } from "../refinement/refinement2a-logic";
import { leechCardIds, loadSchedulingSettings } from "../refinement/refinement2d-service";
import { NoActiveProfileError } from "./content-service";
import { logBestEffortFailure } from "./diagnostics-service";
import { cancelRetentionNotifications } from "./notifications-service";
import {
  consumeReplacements,
  enqueueReplacement,
  parseReplacementQueue,
  replacementNeedFor,
  type ReplacementNeed,
} from "./quality-flag-logic";
import { dedupeInflight } from "./inflight";
import { requireProfileContext } from "./profile-guard";
import { getAppDatabase, getThisDeviceId } from "./profile-service";

export { NoActiveProfileError };

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

async function context() {
  const { driver, profileId, token } = await requireProfileContext(getAppDatabase);
  const now = nowIso();
  return {
    driver,
    profileId,
    token,
    now,
    deviceId: getThisDeviceId() ?? "unknown-device",
    base: {
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      originDeviceId: getThisDeviceId() ?? "unknown-device",
    },
  };
}

/* Loading ----------------------------------------------------------- */

export interface PracticeData {
  profileId: string;
  subjects: Subject[];
  topics: Topic[];
  questions: Question[];
  questionLists: QuestionList[];
  questionListItems: QuestionListItem[];
  exams: Exam[];
  flashcards: Flashcard[];
  stats: LearningStats;
  mostMissed: MostMissedQuestion[];
  accuracyBySubject: SubjectAccuracy[];
  /** R2.14: attempt history for answered/wrong bank state filters. */
  attempts: Attempt[];
  /** R2.18: tags + assignments for question/flashcard tagging. */
  tags: Tag[];
  tagAssignments: TagAssignment[];
}

/** Everything the Practice tab renders; null when no profile is active. */
async function loadPracticeDataUncached(): Promise<PracticeData | null> {
  let ctx;
  try {
    ctx = await context();
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
  const { driver, profileId } = ctx;
  const [
    subjects,
    topics,
    questions,
    questionLists,
    questionListItems,
    exams,
    flashcards,
    stats,
    missed,
    bySubject,
    attempts,
    tags,
    tagAssignments,
  ] = await Promise.all([
    new SubjectRepository(driver).listActive(profileId),
    new TopicRepository(driver).list(profileId),
    new QuestionRepository(driver).listFiltered(profileId),
    new QuestionListRepository(driver).list(profileId),
    new QuestionListItemRepository(driver).list(profileId),
    new ExamRepository(driver).history(profileId),
    new FlashcardRepository(driver).listFiltered(profileId),
    learningStats(driver, profileId),
    mostMissedQuestions(driver, profileId, 5),
    accuracyBySubject(driver, profileId),
    new AttemptRepository(driver).list(profileId),
    new TagRepository(driver).list(profileId),
    new TagAssignmentRepository(driver).list(profileId),
  ]);
  return {
    profileId,
    subjects,
    topics,
    questions,
    questionLists,
    questionListItems,
    exams,
    flashcards,
    stats,
    mostMissed: missed,
    accuracyBySubject: bySubject,
    attempts,
    tags,
    tagAssignments,
  };
}

/** Headline learning stats for the dashboard; null without a profile. */
export async function getLearningStats(): Promise<LearningStats | null> {
  try {
    const { driver, profileId } = await context();
    return await learningStats(driver, profileId);
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
}

/** Filtered question-bank query (subject/topic/difficulty/type/search). */
export async function listQuestions(filters: QuestionFilters = {}): Promise<Question[]> {
  const { driver, profileId } = await context();
  return new QuestionRepository(driver).listFiltered(profileId, filters);
}

/* Questions ---------------------------------------------------------- */

export interface QuestionInput {
  subjectId: string;
  topicId: string | null;
  type: QuestionType;
  prompt: string;
  explanation: string;
  difficulty: Difficulty;
  payload: QuestionPayload;
  /** Provenance (Stage 6 AI preview-save); defaults to manual. */
  source?: "manual" | "ai" | "imported";
  aiProvider?: string | null;
  aiModel?: string | null;
  /** R2.14 structured exam metadata, only where the source declares it. */
  banca?: string | null;
  examYear?: number | null;
  orgao?: string | null;
  cargo?: string | null;
  area?: string | null;
  /**
   * Explicit provenance tier + preserved source name. When absent
   * they are derived from source/aiProvider at save time, so every
   * newly saved question carries its tier explicitly (unofficial
   * banks are labeled "banco não oficial" everywhere).
   */
  provenanceTier?: ProvenanceTier | null;
  sourceName?: string | null;
}

export async function createQuestion(input: QuestionInput): Promise<Question> {
  const { driver, profileId, base } = await context();
  const question = {
    id: newId(),
    profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    type: input.type,
    prompt: input.prompt.trim(),
    explanation: input.explanation.trim() || null,
    difficulty: input.difficulty,
    source: input.source ?? ("manual" as const),
    aiProvider: input.aiProvider ?? null,
    aiModel: input.aiModel ?? null,
    payload: input.payload,
    sortOrder: 0,
    qualityFlaggedAt: null,
    bookmarked: false,
    personalNote: null,
    editedAt: null,
    banca: input.banca ?? null,
    examYear: input.examYear ?? null,
    orgao: input.orgao ?? null,
    cargo: input.cargo ?? null,
    area: input.area ?? null,
    // Reconciled, never trusted as claimed (audit 2026-12-24).
    provenanceTier: questionProvenanceTier({
      source: input.source ?? "manual",
      aiProvider: input.aiProvider ?? null,
      provenanceTier: input.provenanceTier ?? null,
    }),
    sourceName:
      input.sourceName ??
      questionSourceName({ aiProvider: input.aiProvider ?? null, banca: input.banca ?? null }),
    ...base,
  } as Question;
  // Repository upsert parses with QuestionSchema, so an invalid
  // payload for the type is rejected before anything is stored.
  await new QuestionRepository(driver).upsert(question);
  return question;
}

/**
 * Cross-source dedup replacement (official wins): overwrite a
 * banked duplicate's content/provenance with the better-tier copy
 * IN PLACE. Same id, so attempts, bookmark (favorite), personal
 * note, tags, list membership, subject/topic and sort order are
 * preserved; the quality flag and edited-copy mark clear because
 * the content is new. Exam slots keep their frozen snapshot.
 */
export async function replaceQuestionContent(
  id: string,
  input: QuestionInput,
  options?: {
    /**
     * Pack-row refresh (2026-12-31): also move the row to the
     * corrected subject (topic cleared — it belonged to the old
     * subject). Dedup replacement keeps the banked subject.
     */
    subjectId?: string;
  },
): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  const moveSubject = options?.subjectId !== undefined && options.subjectId !== existing.subjectId;
  const updated = {
    ...existing,
    ...(moveSubject ? { subjectId: options.subjectId, topicId: null } : {}),
    type: input.type,
    prompt: input.prompt.trim(),
    explanation: input.explanation.trim() || null,
    difficulty: input.difficulty,
    payload: input.payload,
    source: input.source ?? existing.source,
    aiProvider: input.aiProvider ?? null,
    aiModel: input.aiModel ?? null,
    banca: input.banca ?? null,
    examYear: input.examYear ?? null,
    orgao: input.orgao ?? null,
    cargo: input.cargo ?? null,
    area: input.area ?? null,
    provenanceTier: questionProvenanceTier({
      source: input.source ?? existing.source,
      aiProvider: input.aiProvider ?? null,
      provenanceTier: input.provenanceTier ?? null,
    }),
    sourceName:
      input.sourceName ??
      questionSourceName({ aiProvider: input.aiProvider ?? null, banca: input.banca ?? null }),
    editedAt: null,
    qualityFlaggedAt: null,
    updatedAt: now,
  } as Question;
  await repo.upsert(updated);
  return updated;
}

export async function deleteQuestion(id: string): Promise<void> {
  const { driver, now } = await context();
  await new QuestionRepository(driver).softDelete(id, now);
}

/**
 * R2.10 full edit of a question (statement, options/answer via
 * payload, subject/topic, difficulty, explanation, even type).
 * Same id, so attempt history, bookmarks, notes, tags and list
 * membership are preserved; exam slots keep their frozen snapshot
 * (R2.10) and are never rewritten. Provenance (source/aiProvider/
 * aiModel/metadata) is carried over untouched, the attribution
 * block cannot be edited away, and `editedAt` marks official
 * questions as edited copies.
 */
export async function updateQuestion(id: string, input: QuestionInput): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  const updated = {
    ...existing,
    subjectId: input.subjectId,
    topicId: input.topicId,
    type: input.type,
    prompt: input.prompt.trim(),
    explanation: editedExplanation(existing, input.explanation),
    difficulty: input.difficulty,
    payload: input.payload,
    editedAt: now,
    updatedAt: now,
  } as Question;
  await repo.upsert(updated);
  return updated;
}

/** R2.12 bookmark toggle; preserves everything else on the question. */
export async function setQuestionBookmarked(id: string, bookmarked: boolean): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  const updated = { ...existing, bookmarked, updatedAt: now } as Question;
  await repo.upsert(updated);
  return updated;
}

/** R2.12 personal annotation (null/empty clears it). */
export async function setQuestionNote(id: string, note: string | null): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  const trimmed = note?.trim() ? note.trim().slice(0, 5000) : null;
  const updated = { ...existing, personalNote: trimmed, updatedAt: now } as Question;
  await repo.upsert(updated);
  return updated;
}

/* Report-question quality flag (pre-APK) ------------------------------ */

export type { ReplacementNeed };

async function replacementQueueKey() {
  const { driver, profileId } = await context();
  return {
    meta: new MetaRepository(driver),
    key: `${META_KEYS.qualityReplacementPrefix}${profileId}`,
  };
}

export async function loadReplacementQueue(): Promise<ReplacementNeed[]> {
  try {
    const { meta, key } = await replacementQueueKey();
    return parseReplacementQueue(await meta.get(key));
  } catch (error) {
    logBestEffortFailure("quality_queue_read_failed", error);
    return [];
  }
}

async function saveReplacementQueue(queue: readonly ReplacementNeed[]): Promise<void> {
  const { meta, key } = await replacementQueueKey();
  await meta.set(key, JSON.stringify(queue));
}

/** Mark fulfilled replacement needs consumed (practice fill). */
export async function consumeReplacementQueue(
  fulfilled: readonly ReplacementNeed[],
): Promise<void> {
  if (fulfilled.length === 0) return;
  const queue = await loadReplacementQueue();
  await saveReplacementQueue(consumeReplacements(queue, fulfilled));
}

/**
 * One-tap post-attempt report: flag the question (hidden from
 * every draw/bank/search from now on) and queue a same
 * subject/topic/difficulty replacement for the next automatic
 * fill. Idempotent; attempt history is preserved. Returns the
 * flagged question.
 */
export async function reportQuestionQuality(id: string): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  if (existing.qualityFlaggedAt) return existing;
  const updated = { ...existing, qualityFlaggedAt: now, updatedAt: now } as Question;
  await repo.upsert(updated);
  try {
    const queue = await loadReplacementQueue();
    await saveReplacementQueue(enqueueReplacement(queue, replacementNeedFor(existing, now)));
  } catch (error) {
    // The flag itself landed (item hidden); a lost queue entry
    // only means the deficit fill tops up naturally next session.
    logBestEffortFailure("quality_queue_write_failed", error);
  }
  return updated;
}

/** Undo a report (accidental tap): question draws again. */
export async function unreportQuestionQuality(id: string): Promise<Question> {
  const { driver, now } = await context();
  const repo = new QuestionRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Question not found");
  const updated = { ...existing, qualityFlaggedAt: null, updatedAt: now } as Question;
  await repo.upsert(updated);
  return updated;
}

/**
 * Dedup keys of reported questions (normalized prompts + external
 * refs) so automatic fills never re-fetch the same broken item.
 */
export async function loadFlaggedDedupKeys(): Promise<{
  prompts: Set<string>;
  externalIds: Set<string>;
  byTopic: { topicId: string | null; prompt: string }[];
}> {
  try {
    const { driver, profileId } = await context();
    const keys = await qualityFlaggedDedupKeys(driver, profileId);
    return {
      prompts: new Set(keys.prompts.map((prompt) => normalizeSearchText(prompt))),
      externalIds: new Set(keys.externalIds),
      byTopic: keys.byTopic.map((entry) => ({
        topicId: entry.topicId,
        prompt: normalizeSearchText(entry.prompt),
      })),
    };
  } catch (error) {
    logBestEffortFailure("quality_dedup_read_failed", error);
    return { prompts: new Set(), externalIds: new Set(), byTopic: [] };
  }
}

/* Custom question lists ---------------------------------------------- */

export async function createQuestionList(name: string): Promise<void> {
  const { driver, profileId, base } = await context();
  await new QuestionListRepository(driver).upsert({
    id: newId(),
    profileId,
    name: name.trim(),
    description: null,
    ...base,
  });
}

export async function deleteQuestionList(id: string): Promise<void> {
  const { driver, now } = await context();
  await new QuestionListRepository(driver).softDelete(id, now);
}

export async function addToQuestionList(listId: string, questionId: string): Promise<void> {
  const { driver, profileId, deviceId } = await context();
  await addQuestionToList(driver, {
    profileId,
    listId,
    questionId,
    originDeviceId: deviceId,
  });
}

export async function removeFromQuestionList(listId: string, questionId: string): Promise<void> {
  const { driver } = await context();
  await removeQuestionFromList(driver, listId, questionId);
}

/* Solving / attempts --------------------------------------------------- */

/** Slice 4 attempt metadata (confidence/context/hint ladder). */
export interface SolveOptions {
  confidence?: "guess" | "sure" | null;
  context?: "practice" | "pretest" | "placement" | "exam";
  hintLevel?: number;
}

/** Grade + persist one practice attempt; returns it with its grade. */
export async function solveQuestion(
  question: Question,
  answer: AnswerInput,
  durationMs?: number,
  options: SolveOptions = {},
): Promise<Attempt> {
  const { driver, profileId, deviceId } = await context();
  const attempt = await recordAttempt(driver, {
    profileId,
    question,
    answer,
    durationMs: durationMs ?? null,
    originDeviceId: deviceId,
    confidence: options.confidence ?? null,
    context: options.context ?? "practice",
    hintLevel: options.hintLevel ?? 0,
  });
  // Slice 5: presence kept today — cancel today's retention nudge.
  void cancelRetentionNotifications();
  return attempt;
}

export async function questionAttemptHistory(questionId: string): Promise<Attempt[]> {
  const { driver, profileId } = await context();
  return new AttemptRepository(driver).history(profileId, { questionId, limit: 10 });
}

/* Exams ---------------------------------------------------------------- */

export interface ExamInput {
  name: string;
  subjectId: string | null;
  difficulty: Difficulty | null;
  questionListId: string | null;
  count: number;
  /** Null = no time limit. */
  timeLimitMinutes: number | null;
}

/**
 * Create and start an exam from the UI filters. Throws
 * "No questions match the exam filters" when nothing matches.
 */
export async function startExam(input: ExamInput): Promise<CreatedExam> {
  const { driver, profileId, deviceId } = await context();
  const config: ExamConfigInput = {
    subjectIds: input.subjectId ? [input.subjectId] : [],
    difficulties: input.difficulty ? [input.difficulty] : [],
    questionListId: input.questionListId,
    count: input.count,
    timeLimitSeconds: input.timeLimitMinutes === null ? null : input.timeLimitMinutes * 60,
    shuffle: true,
  };
  return createExam(driver, {
    profileId,
    name: input.name.trim(),
    config,
    originDeviceId: deviceId,
  });
}

/**
 * Start a Simulado exam from an exact drawn question set (Praticar
 * five modes). Same exam machinery as startExam; the draw/fill logic
 * lives in src/practice.
 */
export async function createExamWithQuestions(input: {
  name: string;
  subjectIds: string[];
  questionIds: string[];
  timeLimitSeconds: number | null;
}): Promise<CreatedExam> {
  const { driver, profileId, deviceId } = await context();
  return createExamFromQuestions(driver, {
    profileId,
    name: input.name.trim(),
    config: {
      subjectIds: input.subjectIds,
      count: input.questionIds.length,
      timeLimitSeconds: input.timeLimitSeconds,
      shuffle: false,
    },
    questionIds: input.questionIds,
    originDeviceId: deviceId,
  });
}

export async function examEntries(examId: string): Promise<ExamQuestionEntry[]> {
  const { driver } = await context();
  return getExamQuestions(driver, examId);
}

/** Record (or re-record, before finishing) one exam answer. */
export async function answerExamQuestion(
  examId: string,
  question: Question,
  answer: AnswerInput,
  options: SolveOptions = {},
): Promise<Attempt> {
  const { driver, profileId, deviceId } = await context();
  const attempt = await recordExamAttempt(driver, {
    profileId,
    examId,
    question,
    answer,
    originDeviceId: deviceId,
    confidence: options.confidence ?? null,
    context: "exam",
    hintLevel: 0,
  });
  void cancelRetentionNotifications();
  return attempt;
}

export async function finishExamById(examId: string): Promise<ExamResult> {
  const { driver } = await context();
  return finishExam(driver, examId);
}

export async function abandonExamById(examId: string): Promise<Exam> {
  const { driver } = await context();
  return abandonExam(driver, examId);
}

/**
 * Simulados B: start from an exact caller-drawn set (unseen-first
 * draw + honest pool count happen in the section, which already
 * holds the bank/attempts) while keeping the full format in the
 * saved config, so history/repeat-format stay truthful. The
 * requested count is preserved even when the pool was smaller —
 * the section confirms that smaller count before calling.
 */
export async function startExamWithQuestions(input: {
  name: string;
  subjectId: string | null;
  difficulty: Difficulty | null;
  questionListId: string | null;
  requestedCount: number;
  timeLimitMinutes: number | null;
  questionIds: string[];
}): Promise<CreatedExam> {
  const { driver, profileId, deviceId } = await context();
  return createExamFromQuestions(driver, {
    profileId,
    name: input.name.trim(),
    config: {
      subjectIds: input.subjectId ? [input.subjectId] : [],
      difficulties: input.difficulty ? [input.difficulty] : [],
      questionListId: input.questionListId,
      count: input.requestedCount,
      timeLimitSeconds: input.timeLimitMinutes === null ? null : input.timeLimitMinutes * 60,
      shuffle: true,
    },
    questionIds: input.questionIds,
    originDeviceId: deviceId,
  });
}

/** Delete an abandoned exam from history (soft delete; slots and
 * attempts stay in the DB, the exam leaves every list). */
export async function deleteExamById(examId: string): Promise<void> {
  const { driver, now } = await context();
  await new ExamRepository(driver).softDelete(examId, now);
}

/* Flashcards ------------------------------------------------------------ */

export interface FlashcardInput {
  subjectId: string;
  topicId: string | null;
  front: string;
  back: string;
  /** Provenance (Stage 6 AI preview-save); defaults to manual. */
  source?: "manual" | "ai" | "imported";
  aiProvider?: string | null;
  aiModel?: string | null;
}

export async function createFlashcard(input: FlashcardInput): Promise<Flashcard> {
  const { driver, profileId, base } = await context();
  const card: Flashcard = {
    id: newId(),
    profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    front: input.front.trim(),
    back: input.back.trim(),
    source: input.source ?? "manual",
    aiProvider: input.aiProvider ?? null,
    aiModel: input.aiModel ?? null,
    ...initialScheduling(),
    ...base,
  };
  await new FlashcardRepository(driver).upsert(card);
  return card;
}

export async function deleteFlashcard(id: string): Promise<void> {
  const { driver, now } = await context();
  await new FlashcardRepository(driver).softDelete(id, now);
}

/**
 * R2.10 full edit of a flashcard (front/back, subject/topic).
 * Scheduling state, provenance and the append-only review history
 * are preserved untouched — editing text never resets SM-2.
 */
export async function updateFlashcard(id: string, input: FlashcardInput): Promise<Flashcard> {
  const { driver, now } = await context();
  const repo = new FlashcardRepository(driver);
  const existing = await repo.get(id);
  if (!existing || existing.deletedAt) throw new Error("Flashcard not found");
  const updated: Flashcard = {
    ...existing,
    subjectId: input.subjectId,
    topicId: input.topicId,
    front: input.front.trim(),
    back: input.back.trim(),
    updatedAt: now,
  };
  await repo.upsert(updated);
  return updated;
}

/** Due queue for a review session, oldest due first. */
export async function dueFlashcards(limit = 100): Promise<Flashcard[]> {
  const { driver, profileId } = await context();
  const queue = await new FlashcardRepository(driver).dueQueue(profileId, new Date(), limit);
  // Slice 6 leech handling: cap repeatedly-forgotten cards per
  // session (guilt-free; deferred cards stay due for later).
  const leeches = await leechCardIds().catch((error) => {
    logBestEffortFailure("leech_lookup_failed", error);
    return new Set<string>();
  });
  return capLeechesInQueue(queue, leeches).session;
}

/**
 * Grade one card and persist scheduling + review record. Uses the
 * active algorithm (SM-2, or FSRS after the R2.17 migration) — the
 * review queue, guided session, match-game wrong pairs and error
 * returns all grade through here, so they stay consistent.
 */
export async function gradeFlashcard(
  flashcardId: string,
  grade: FlashcardGrade,
  durationMs?: number,
): Promise<ReviewFlashcardResult> {
  const { driver, deviceId } = await context();
  const scheduling = await loadSchedulingSettings().catch((error) => {
    logBestEffortFailure("scheduling_settings_read_failed", error);
    return null;
  });
  const result = await reviewFlashcard(driver, {
    flashcardId,
    grade,
    durationMs: durationMs ?? null,
    originDeviceId: deviceId,
    ...(scheduling
      ? {
          scheduling: {
            algorithm: scheduling.algorithm,
            retention: scheduling.retention,
            ...(scheduling.fittedParameters ? { parameters: scheduling.fittedParameters } : {}),
          },
        }
      : {}),
  });
  void cancelRetentionNotifications();
  return result;
}

/**
 * Replace a question's explanation (Stage 6: applying an AI-generated
 * explanation the user previewed/edited). Keeps provenance fields as
 * they were unless the caller passes AI provenance for a question
 * that had none.
 */
export async function updateQuestionExplanation(
  question: Question,
  explanation: string,
  provenance?: { aiProvider: string; aiModel: string },
): Promise<Question> {
  const { driver, now } = await context();
  const updated = {
    ...question,
    explanation: explanation.trim() || null,
    updatedAt: now,
    ...(provenance && question.source === "manual"
      ? { aiProvider: provenance.aiProvider, aiModel: provenance.aiModel }
      : {}),
  } as Question;
  await new QuestionRepository(driver).upsert(updated);
  return updated;
}

/** Perf: concurrent composed loaders share one full-table load. */
export function loadPracticeData(): Promise<PracticeData | null> {
  return dedupeInflight("practice-data", loadPracticeDataUncached);
}
