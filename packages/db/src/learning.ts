/**
 * Learning system persistence (Stage 5): question bank, question
 * lists, attempts, exams, flashcards + spaced-repetition reviews,
 * and initial learning statistics.
 *
 * Typed raw-SQL repositories over the injected driver (D5), scoped
 * to the active profile, soft delete with tombstones, merge-ready
 * fields identical to Stage 2/4 entities. Correction and scheduling
 * come from @study-platform/core (pure); this layer only persists.
 *
 * History tables (`attempt`, `flashcard_review`) are append-only:
 * repositories expose `record*`/`upsert` for import, never an edit.
 */
import {
  AnswerSchema,
  AttemptSchema,
  ExamConfigSchema,
  ExamQuestionSchema,
  ExamSchema,
  FlashcardReviewSchema,
  FlashcardSchema,
  isAnnulledQuestion,
  normalizeSearchText,
  parseQuestionPayload,
  QuestionListItemSchema,
  QuestionListSchema,
  QuestionSchema,
  resolveGrade,
  scheduleFlashcardWith,
  type SchedulingOptions,
  uuidv7,
  type AnswerInput,
  type Attempt,
  type AttemptConfidence,
  type AttemptContext,
  type DatabaseDriver,
  type Difficulty,
  type Exam,
  type ExamConfigInput,
  type ExamQuestion,
  type Flashcard,
  type FlashcardGrade,
  type FlashcardReview,
  type Question,
  type QuestionList,
  type QuestionListItem,
  type QuestionType,
  type SqlValue,
} from "@study-platform/core";

import { EntityRepository, MERGE_COLS, mergeParams, type Row } from "./content";
import { PROVENANCE_TIER_SQL } from "./unofficial-dedup";

export const LEARNING_MIGRATION_SQL = `
  CREATE TABLE question (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT NOT NULL REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    type TEXT NOT NULL CHECK (type IN ('multiple_choice','true_false','essay','matching','fill_blank')),
    prompt TEXT NOT NULL,
    explanation TEXT,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy','medium','hard')),
    source TEXT NOT NULL CHECK (source IN ('manual','ai','imported')),
    ai_provider TEXT, ai_model TEXT,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_question_profile ON question (profile_id, deleted_at, sort_order);
  CREATE INDEX idx_question_filter ON question (profile_id, subject_id, topic_id, difficulty, deleted_at);
  CREATE INDEX idx_question_type ON question (profile_id, type, deleted_at);

  CREATE TABLE question_list (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    name TEXT NOT NULL, description TEXT,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_question_list_profile ON question_list (profile_id, deleted_at, created_at);

  CREATE TABLE question_list_item (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    list_id TEXT NOT NULL REFERENCES question_list(id),
    question_id TEXT NOT NULL REFERENCES question(id),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_question_list_item_list ON question_list_item (list_id, deleted_at, sort_order);
  CREATE INDEX idx_question_list_item_question ON question_list_item (question_id, deleted_at);
  CREATE UNIQUE INDEX uq_question_list_item_live
    ON question_list_item (list_id, question_id) WHERE deleted_at IS NULL;

  CREATE TABLE exam (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    name TEXT NOT NULL,
    config TEXT NOT NULL CHECK (json_valid(config)),
    status TEXT NOT NULL CHECK (status IN ('in_progress','finished','abandoned')),
    started_at TEXT, finished_at TEXT,
    time_limit_seconds INTEGER CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0),
    total_questions INTEGER NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
    correct_count INTEGER CHECK (correct_count IS NULL OR correct_count >= 0),
    score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_exam_profile ON exam (profile_id, deleted_at, started_at);
  CREATE INDEX idx_exam_status ON exam (profile_id, status, deleted_at);

  CREATE TABLE attempt (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    question_id TEXT NOT NULL REFERENCES question(id),
    exam_id TEXT REFERENCES exam(id),
    answer TEXT NOT NULL CHECK (json_valid(answer)),
    is_correct INTEGER CHECK (is_correct IS NULL OR is_correct IN (0,1)),
    score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
    answered_at TEXT NOT NULL,
    duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_attempt_profile ON attempt (profile_id, deleted_at, answered_at);
  CREATE INDEX idx_attempt_question ON attempt (question_id, deleted_at, answered_at);
  CREATE INDEX idx_attempt_exam ON attempt (exam_id, deleted_at);

  CREATE TABLE exam_question (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    exam_id TEXT NOT NULL REFERENCES exam(id),
    question_id TEXT NOT NULL REFERENCES question(id),
    attempt_id TEXT REFERENCES attempt(id),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_exam_question_exam ON exam_question (exam_id, deleted_at, sort_order);
  CREATE INDEX idx_exam_question_question ON exam_question (question_id, deleted_at);
  CREATE UNIQUE INDEX uq_exam_question_live
    ON exam_question (exam_id, question_id) WHERE deleted_at IS NULL;

  CREATE TABLE flashcard (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT NOT NULL REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    front TEXT NOT NULL, back TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('manual','ai','imported')),
    ai_provider TEXT, ai_model TEXT,
    state TEXT NOT NULL CHECK (state IN ('new','learning','review','relearning')),
    due_at TEXT NOT NULL,
    interval_days REAL NOT NULL DEFAULT 0 CHECK (interval_days >= 0),
    ease_factor REAL NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3 AND ease_factor <= 2.8),
    repetitions INTEGER NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
    lapses INTEGER NOT NULL DEFAULT 0 CHECK (lapses >= 0),
    last_reviewed_at TEXT,
    stability REAL CHECK (stability IS NULL OR stability > 0),
    difficulty_state REAL CHECK (difficulty_state IS NULL OR (difficulty_state >= 1 AND difficulty_state <= 10)),
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_flashcard_due ON flashcard (profile_id, deleted_at, due_at, state);
  CREATE INDEX idx_flashcard_subject ON flashcard (profile_id, subject_id, topic_id, deleted_at);

  CREATE TABLE flashcard_review (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    flashcard_id TEXT NOT NULL REFERENCES flashcard(id),
    grade TEXT NOT NULL CHECK (grade IN ('again','hard','good','easy')),
    reviewed_at TEXT NOT NULL,
    previous_interval_days REAL NOT NULL CHECK (previous_interval_days >= 0),
    next_interval_days REAL NOT NULL CHECK (next_interval_days >= 0),
    previous_state TEXT NOT NULL CHECK (previous_state IN ('new','learning','review','relearning')),
    next_state TEXT NOT NULL CHECK (next_state IN ('new','learning','review','relearning')),
    ease_factor REAL NOT NULL CHECK (ease_factor >= 1.3 AND ease_factor <= 2.8),
    duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_flashcard_review_card ON flashcard_review (flashcard_id, deleted_at, reviewed_at);
  CREATE INDEX idx_flashcard_review_profile ON flashcard_review (profile_id, deleted_at, reviewed_at);
`;

/* Row mapping ------------------------------------------------------ */

const base = (r: Row) => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  deletedAt: r.deleted_at as string | null,
  originDeviceId: r.origin_device_id as string,
});

export const rowToQuestion = (r: Row): Question =>
  QuestionSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    type: r.type,
    prompt: r.prompt,
    explanation: r.explanation,
    difficulty: r.difficulty,
    source: r.source,
    aiProvider: r.ai_provider,
    aiModel: r.ai_model,
    payload: parseQuestionPayload(
      r.type as QuestionType,
      JSON.parse(r.payload as string) as unknown,
    ),
    sortOrder: r.sort_order,
    // Refinement 2 Slice A columns (v6). `??` defaults keep rows
    // read through pre-v6 fixtures/test doubles parseable.
    bookmarked: (r.bookmarked ?? 0) === 1,
    personalNote: r.personal_note ?? null,
    editedAt: r.edited_at ?? null,
    banca: r.banca ?? null,
    examYear: r.exam_year ?? null,
    orgao: r.orgao ?? null,
    cargo: r.cargo ?? null,
    area: r.area ?? null,
    // Pre-APK Slice 2 column (v8).
    qualityFlaggedAt: r.quality_flagged_at ?? null,
    // Unofficial-marking columns (v10); null on legacy rows.
    provenanceTier: r.provenance_tier ?? null,
    sourceName: r.source_name ?? null,
  });

export const rowToQuestionList = (r: Row): QuestionList =>
  QuestionListSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    name: r.name,
    description: r.description,
  });

export const rowToQuestionListItem = (r: Row): QuestionListItem =>
  QuestionListItemSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    listId: r.list_id,
    questionId: r.question_id,
    sortOrder: r.sort_order,
  });

export const rowToAttempt = (r: Row): Attempt =>
  AttemptSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    questionId: r.question_id,
    examId: r.exam_id,
    answer: AnswerSchema.parse(JSON.parse(r.answer as string) as unknown),
    isCorrect: r.is_correct === null ? null : r.is_correct === 1,
    score: r.score,
    answeredAt: r.answered_at,
    durationMs: r.duration_ms,
    // Slice 4 columns (v9); `??` defaults keep pre-v9 fixtures parseable.
    confidence: r.confidence ?? null,
    context: r.context ?? "practice",
    hintLevel: r.hint_level ?? 0,
  });

export const rowToExam = (r: Row): Exam =>
  ExamSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    name: r.name,
    config: ExamConfigSchema.parse(JSON.parse(r.config as string) as unknown),
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    timeLimitSeconds: r.time_limit_seconds,
    totalQuestions: r.total_questions,
    correctCount: r.correct_count,
    score: r.score,
  });

export const rowToExamQuestion = (r: Row): ExamQuestion =>
  ExamQuestionSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    examId: r.exam_id,
    questionId: r.question_id,
    sortOrder: r.sort_order,
    attemptId: r.attempt_id,
    // R2.10 frozen snapshot; null on pre-v6 exams (live fallback).
    questionSnapshot:
      typeof r.question_snapshot === "string"
        ? QuestionSchema.parse(JSON.parse(r.question_snapshot) as unknown)
        : null,
  });

export const rowToFlashcard = (r: Row): Flashcard =>
  FlashcardSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    front: r.front,
    back: r.back,
    source: r.source,
    aiProvider: r.ai_provider,
    aiModel: r.ai_model,
    state: r.state,
    dueAt: r.due_at,
    intervalDays: r.interval_days,
    easeFactor: r.ease_factor,
    repetitions: r.repetitions,
    lapses: r.lapses,
    lastReviewedAt: r.last_reviewed_at,
    stability: r.stability,
    difficultyState: r.difficulty_state,
  });

export const rowToFlashcardReview = (r: Row): FlashcardReview =>
  FlashcardReviewSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    flashcardId: r.flashcard_id,
    grade: r.grade,
    reviewedAt: r.reviewed_at,
    previousIntervalDays: r.previous_interval_days,
    nextIntervalDays: r.next_interval_days,
    previousState: r.previous_state,
    nextState: r.next_state,
    easeFactor: r.ease_factor,
    durationMs: r.duration_ms,
  });

/* Repositories ----------------------------------------------------- */

export interface QuestionFilters {
  subjectId?: string;
  topicId?: string;
  difficulty?: Difficulty;
  type?: QuestionType;
  /** Diacritics-insensitive substring search over the prompt. */
  search?: string;
  /* Refinement 2 Slice A (R2.12/R2.14/R2.18) ----------------------- */
  bookmarked?: boolean;
  banca?: string;
  /** Provenance tier (official/unofficial/own/ai), derived for legacy rows. */
  provenanceTier?: "official" | "unofficial" | "own" | "ai";
  examYear?: number;
  orgao?: string;
  cargo?: string;
  area?: string;
  /** Only questions carrying this tag (R2.18). */
  tagId?: string;
  /**
   * Include quality-flagged (reported) questions. Default false:
   * a reported question is hidden from every draw, bank list and
   * search. Only explicit audit/undo surfaces opt in.
   */
  includeQualityFlagged?: boolean;
}

const escapeLike = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

export class QuestionRepository extends EntityRepository<Question> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "question",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "topic_id",
        "type",
        "prompt",
        "explanation",
        "difficulty",
        "source",
        "ai_provider",
        "ai_model",
        "payload",
        "sort_order",
        "bookmarked",
        "personal_note",
        "edited_at",
        "banca",
        "exam_year",
        "orgao",
        "cargo",
        "area",
        "quality_flagged_at",
        "provenance_tier",
        "source_name",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.topicId,
        e.type,
        e.prompt,
        e.explanation,
        e.difficulty,
        e.source,
        e.aiProvider,
        e.aiModel,
        JSON.stringify(e.payload),
        e.sortOrder,
        e.bookmarked ? 1 : 0,
        e.personalNote,
        e.editedAt,
        e.banca,
        e.examYear,
        e.orgao,
        e.cargo,
        e.area,
        e.qualityFlaggedAt,
        e.provenanceTier ?? null,
        e.sourceName ?? null,
        ...mergeParams(e),
      ],
      fromRow: rowToQuestion,
      parse: (e) => QuestionSchema.parse(e),
      searchText: (e) => e.prompt,
    });
  }

  /** Live questions in a profile, optionally filtered. */
  async listFiltered(profileId: string, filters: QuestionFilters = {}): Promise<Question[]> {
    const clauses = ["profile_id = ?", "deleted_at IS NULL"];
    if (!filters.includeQualityFlagged) clauses.push("quality_flagged_at IS NULL");
    const params: SqlValue[] = [profileId];
    if (filters.subjectId) {
      clauses.push("subject_id = ?");
      params.push(filters.subjectId);
    }
    if (filters.topicId) {
      clauses.push("topic_id = ?");
      params.push(filters.topicId);
    }
    if (filters.difficulty) {
      clauses.push("difficulty = ?");
      params.push(filters.difficulty);
    }
    if (filters.type) {
      clauses.push("type = ?");
      params.push(filters.type);
    }
    if (filters.bookmarked !== undefined) {
      clauses.push("bookmarked = ?");
      params.push(filters.bookmarked ? 1 : 0);
    }
    for (const [column, value] of [
      ["banca", filters.banca],
      ["orgao", filters.orgao],
      ["cargo", filters.cargo],
      ["area", filters.area],
    ] as const) {
      if (value) {
        clauses.push(`${column} = ?`);
        params.push(value);
      }
    }
    if (filters.provenanceTier) {
      clauses.push(`(${PROVENANCE_TIER_SQL}) = ?`);
      params.push(filters.provenanceTier);
    }
    if (filters.examYear !== undefined) {
      clauses.push("exam_year = ?");
      params.push(filters.examYear);
    }
    if (filters.tagId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM tag_assignment ta
                 WHERE ta.entity_type = 'question' AND ta.entity_id = question.id
                   AND ta.tag_id = ? AND ta.deleted_at IS NULL)`,
      );
      params.push(filters.tagId);
    }
    for (const term of normalizeSearchText(filters.search ?? "")
      .split(" ")
      .filter(Boolean)) {
      clauses.push("search_text LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(term)}%`);
    }
    const rows = await this.db.query<Row>(
      `SELECT * FROM question WHERE ${clauses.join(" AND ")} ORDER BY sort_order ASC, created_at ASC`,
      params,
    );
    return rows.map(rowToQuestion);
  }

  async countForProfile(profileId: string): Promise<number> {
    const rows = await this.db.query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM question WHERE profile_id = ? AND deleted_at IS NULL AND quality_flagged_at IS NULL",
      [profileId],
    );
    return rows[0]?.n ?? 0;
  }
}

export class QuestionListRepository extends EntityRepository<QuestionList> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "question_list",
      columns: ["id", "profile_id", "name", "description", ...MERGE_COLS],
      toParams: (e) => [e.id, e.profileId, e.name, e.description, ...mergeParams(e)],
      fromRow: rowToQuestionList,
      parse: (e) => QuestionListSchema.parse(e),
      searchText: (e) => `${e.name} ${e.description ?? ""}`,
    });
  }
}

export class QuestionListItemRepository extends EntityRepository<QuestionListItem> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "question_list_item",
      columns: ["id", "profile_id", "list_id", "question_id", "sort_order", ...MERGE_COLS],
      toParams: (e) => [e.id, e.profileId, e.listId, e.questionId, e.sortOrder, ...mergeParams(e)],
      fromRow: rowToQuestionListItem,
      parse: (e) => QuestionListItemSchema.parse(e),
    });
  }

  async listForList(listId: string): Promise<QuestionListItem[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM question_list_item WHERE list_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [listId],
    );
    return rows.map(rowToQuestionListItem);
  }

  /** Live questions of a list, in list order (deleted questions skipped). */
  async listQuestions(listId: string): Promise<Question[]> {
    const rows = await this.db.query<Row>(
      `SELECT q.* FROM question_list_item i JOIN question q ON q.id = i.question_id
       WHERE i.list_id = ? AND i.deleted_at IS NULL AND q.deleted_at IS NULL
         AND q.quality_flagged_at IS NULL
       ORDER BY i.sort_order ASC, i.created_at ASC`,
      [listId],
    );
    return rows.map(rowToQuestion);
  }
}

/**
 * Add a question to a list at the end. Idempotent: if a live item
 * already links them, it is returned unchanged.
 */
export async function addQuestionToList(
  db: DatabaseDriver,
  input: {
    profileId: string;
    listId: string;
    questionId: string;
    originDeviceId: string;
    now?: Date;
  },
): Promise<QuestionListItem> {
  const items = new QuestionListItemRepository(db);
  const existing = (await items.listForList(input.listId)).find(
    (item) => item.questionId === input.questionId,
  );
  if (existing) return existing;
  const rows = await db.query<{ max_order: number | null }>(
    "SELECT MAX(sort_order) AS max_order FROM question_list_item WHERE list_id = ? AND deleted_at IS NULL",
    [input.listId],
  );
  const now = (input.now ?? new Date()).toISOString();
  const item: QuestionListItem = {
    id: uuidv7(),
    profileId: input.profileId,
    listId: input.listId,
    questionId: input.questionId,
    sortOrder: (rows[0]?.max_order ?? -1) + 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: input.originDeviceId,
  };
  await items.upsert(item);
  return item;
}

/** Remove a question from a list (soft delete; tombstone propagates). */
export async function removeQuestionFromList(
  db: DatabaseDriver,
  listId: string,
  questionId: string,
  now: Date = new Date(),
): Promise<void> {
  // M1: a scoped driver only ever tombstones its own profile's items.
  const scope = db.profileScopeId;
  await db.run(
    `UPDATE question_list_item SET deleted_at = ?, updated_at = ?
     WHERE list_id = ? AND question_id = ? AND deleted_at IS NULL
     ${scope ? "AND profile_id = ?" : ""}`,
    [now.toISOString(), now.toISOString(), listId, questionId, ...(scope ? [scope] : [])],
  );
}

export class AttemptRepository extends EntityRepository<Attempt> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "attempt",
      columns: [
        "id",
        "profile_id",
        "question_id",
        "exam_id",
        "answer",
        "is_correct",
        "score",
        "answered_at",
        "duration_ms",
        "confidence",
        "context",
        "hint_level",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.questionId,
        e.examId,
        JSON.stringify(e.answer),
        e.isCorrect === null ? null : e.isCorrect ? 1 : 0,
        e.score,
        e.answeredAt,
        e.durationMs,
        e.confidence,
        e.context,
        e.hintLevel,
        ...mergeParams(e),
      ],
      fromRow: rowToAttempt,
      parse: (e) => AttemptSchema.parse(e),
    });
  }

  /** Most recent attempts first; filter by question and/or exam. */
  async history(
    profileId: string,
    options: { questionId?: string; examId?: string; limit?: number } = {},
  ): Promise<Attempt[]> {
    const clauses = ["profile_id = ?", "deleted_at IS NULL"];
    const params: SqlValue[] = [profileId];
    if (options.questionId) {
      clauses.push("question_id = ?");
      params.push(options.questionId);
    }
    if (options.examId) {
      clauses.push("exam_id = ?");
      params.push(options.examId);
    }
    params.push(options.limit ?? 100);
    const rows = await this.db.query<Row>(
      `SELECT * FROM attempt WHERE ${clauses.join(" AND ")}
       ORDER BY answered_at DESC, created_at DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToAttempt);
  }
}

export interface RecordAttemptInput {
  profileId: string;
  question: Question;
  answer: AnswerInput;
  examId?: string | null;
  durationMs?: number | null;
  originDeviceId: string;
  now?: Date;
  /** Slice 4: one-tap confidence ("Chutei / Tenho certeza"). */
  confidence?: AttemptConfidence | null;
  /** Slice 4: practice/pretest/placement/exam (default practice). */
  context?: AttemptContext;
  /** Slice 4: highest AI hint-ladder level used (0 = unaided). */
  hintLevel?: number;
}

/**
 * Grade (core `resolveGrade`: automatic, or essay self-assessment)
 * and persist one attempt. Throws if the answer is invalid for the
 * question. Returns the stored attempt with its grade.
 */
export async function recordAttempt(
  db: DatabaseDriver,
  input: RecordAttemptInput,
): Promise<Attempt> {
  const now = (input.now ?? new Date()).toISOString();
  const grade = resolveGrade(input.question, input.answer);
  const attempt: Attempt = {
    id: uuidv7(),
    profileId: input.profileId,
    questionId: input.question.id,
    examId: input.examId ?? null,
    answer: AnswerSchema.parse(input.answer),
    isCorrect: grade.isCorrect,
    score: grade.score,
    answeredAt: now,
    durationMs: input.durationMs ?? null,
    confidence: input.confidence ?? null,
    context: input.context ?? (input.examId ? "exam" : "practice"),
    hintLevel: Math.min(3, Math.max(0, Math.round(input.hintLevel ?? 0))),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: input.originDeviceId,
  };
  await new AttemptRepository(db).upsert(attempt);
  return attempt;
}

export class ExamRepository extends EntityRepository<Exam> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "exam",
      columns: [
        "id",
        "profile_id",
        "name",
        "config",
        "status",
        "started_at",
        "finished_at",
        "time_limit_seconds",
        "total_questions",
        "correct_count",
        "score",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.name,
        JSON.stringify(e.config),
        e.status,
        e.startedAt,
        e.finishedAt,
        e.timeLimitSeconds,
        e.totalQuestions,
        e.correctCount,
        e.score,
        ...mergeParams(e),
      ],
      fromRow: rowToExam,
      parse: (e) => ExamSchema.parse(e),
    });
  }

  /** Exam history, most recently started first. */
  async history(profileId: string, limit = 50): Promise<Exam[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM exam WHERE profile_id = ? AND deleted_at IS NULL
       ORDER BY started_at DESC, created_at DESC LIMIT ?`,
      [profileId, limit],
    );
    return rows.map(rowToExam);
  }
}

export class ExamQuestionRepository extends EntityRepository<ExamQuestion> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "exam_question",
      columns: [
        "id",
        "profile_id",
        "exam_id",
        "question_id",
        "attempt_id",
        "sort_order",
        "question_snapshot",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.examId,
        e.questionId,
        e.attemptId,
        e.sortOrder,
        e.questionSnapshot ? JSON.stringify(e.questionSnapshot) : null,
        ...mergeParams(e),
      ],
      fromRow: rowToExamQuestion,
      parse: (e) => ExamQuestionSchema.parse(e),
    });
  }

  async listForExam(examId: string): Promise<ExamQuestion[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM exam_question WHERE exam_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [examId],
    );
    return rows.map(rowToExamQuestion);
  }
}

export interface ExamQuestionEntry {
  examQuestion: ExamQuestion;
  question: Question;
  attempt: Attempt | null;
}

/** An exam's questions in order, with the current attempt per slot. */
export async function getExamQuestions(
  db: DatabaseDriver,
  examId: string,
): Promise<ExamQuestionEntry[]> {
  const slots = await new ExamQuestionRepository(db).listForExam(examId);
  const questions = new QuestionRepository(db);
  const attempts = new AttemptRepository(db);
  const entries: ExamQuestionEntry[] = [];
  for (const examQuestion of slots) {
    // R2.10: the frozen snapshot wins, so later edits/deletion of
    // the bank question never rewrite exam history. Pre-v6 exams
    // (null snapshot) fall back to the live question as before.
    const question =
      examQuestion.questionSnapshot ?? (await questions.get(examQuestion.questionId));
    if (!question) continue;
    const attempt = examQuestion.attemptId ? await attempts.get(examQuestion.attemptId) : null;
    entries.push({ examQuestion, question, attempt });
  }
  return entries;
}

/* Exams: selection, creation, answering, finishing ----------------- */

/**
 * Select live questions matching an exam config. Candidates are
 * ordered deterministically (sort_order, created_at, id) and, when
 * `config.shuffle` is set, shuffled with Fisher–Yates using the
 * injected `random` (tests inject a seeded function; the app uses
 * Math.random). Returns at most `config.count` questions — fewer
 * when not enough match. Empty filter arrays match everything.
 */
export async function selectExamQuestions(
  db: DatabaseDriver,
  profileId: string,
  config: ExamConfigInput,
  random: () => number = Math.random,
): Promise<Question[]> {
  const parsed = ExamConfigSchema.parse(config);
  // Reported (quality-flagged) questions never enter an exam draw.
  const clauses = ["q.profile_id = ?", "q.deleted_at IS NULL", "q.quality_flagged_at IS NULL"];
  const params: SqlValue[] = [profileId];
  const inClause = (column: string, values: readonly string[]) => {
    if (values.length === 0) return;
    clauses.push(`${column} IN (${values.map(() => "?").join(", ")})`);
    params.push(...values);
  };
  inClause("q.subject_id", parsed.subjectIds);
  inClause("q.topic_id", parsed.topicIds);
  inClause("q.difficulty", parsed.difficulties);
  inClause("q.type", parsed.types);
  let join = "";
  if (parsed.questionListId) {
    join =
      "JOIN question_list_item i ON i.question_id = q.id AND i.list_id = ? AND i.deleted_at IS NULL";
    params.unshift(parsed.questionListId);
  }
  // Perf: draw on light ids first; only the chosen questions pay
  // payload JSON+Zod parsing (a 40-60 simulado used to parse the
  // whole bank). Order/shuffle semantics identical.
  const idRows = await db.query<{ id: string }>(
    `SELECT q.id FROM question q ${join} WHERE ${clauses.join(" AND ")}
     ORDER BY q.sort_order ASC, q.created_at ASC, q.id ASC`,
    params,
  );
  const ids = idRows.map((row) => row.id);
  if (parsed.shuffle) {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = ids[i]!;
      ids[i] = ids[j]!;
      ids[j] = tmp;
    }
  }
  const chosen = ids.slice(0, parsed.count);
  if (chosen.length === 0) return [];
  const rows = await db.query<Row>(
    `SELECT * FROM question WHERE id IN (${chosen.map(() => "?").join(", ")})`,
    chosen,
  );
  const byId = new Map(rows.map((row) => [row.id as string, rowToQuestion(row)]));
  return chosen.flatMap((id) => {
    const question = byId.get(id);
    return question ? [question] : [];
  });
}

export interface CreateExamInput {
  profileId: string;
  name: string;
  config: ExamConfigInput;
  originDeviceId: string;
  now?: Date;
  random?: () => number;
}

export interface CreatedExam {
  exam: Exam;
  questions: Question[];
}

/**
 * Create and start an exam: select questions by config and persist
 * the exam + its question slots in one transaction. Throws when no
 * question matches the filters (the UI should widen them).
 * `exam.totalQuestions` is the number actually selected.
 */
export async function createExam(db: DatabaseDriver, input: CreateExamInput): Promise<CreatedExam> {
  const config = ExamConfigSchema.parse(input.config);
  const questions = await selectExamQuestions(
    db,
    input.profileId,
    config,
    input.random ?? Math.random,
  );
  if (questions.length === 0) {
    throw new Error("No questions match the exam filters");
  }
  const now = (input.now ?? new Date()).toISOString();
  const exam: Exam = {
    id: uuidv7(),
    profileId: input.profileId,
    name: input.name,
    config,
    status: "in_progress",
    startedAt: now,
    finishedAt: null,
    timeLimitSeconds: config.timeLimitSeconds,
    totalQuestions: questions.length,
    correctCount: null,
    score: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: input.originDeviceId,
  };
  await db.transaction(async (tx) => {
    await new ExamRepository(tx).upsert(exam);
    const slots = new ExamQuestionRepository(tx);
    for (const [index, question] of questions.entries()) {
      await slots.upsert({
        id: uuidv7(),
        profileId: input.profileId,
        examId: exam.id,
        questionId: question.id,
        sortOrder: index,
        attemptId: null,
        // R2.10: freeze the question exactly as drawn.
        questionSnapshot: question,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        originDeviceId: input.originDeviceId,
      });
    }
  });
  return { exam, questions };
}

export interface CreateExamFromQuestionsInput {
  profileId: string;
  name: string;
  config: ExamConfigInput;
  /** Exact questions (already drawn by the caller), in exam order. */
  questionIds: readonly string[];
  originDeviceId: string;
  now?: Date;
}

/**
 * Create and start an exam from an exact, caller-drawn question set
 * (Praticar Simulado: proportional track draw + automatic fill happen
 * before this call). Same persistence as createExam — exam + slots in
 * one transaction — so history, answering, finishing and review are
 * the Stage 5 paths unchanged. Throws on an empty question set.
 */
export async function createExamFromQuestions(
  db: DatabaseDriver,
  input: CreateExamFromQuestionsInput,
): Promise<CreatedExam> {
  const config = ExamConfigSchema.parse(input.config);
  if (input.questionIds.length === 0) {
    throw new Error("No questions match the exam filters");
  }
  const questionsRepo = new QuestionRepository(db);
  const questions: Question[] = [];
  for (const questionId of input.questionIds) {
    const question = await questionsRepo.get(questionId);
    if (question && !question.deletedAt) questions.push(question);
  }
  if (questions.length === 0) {
    throw new Error("No questions match the exam filters");
  }
  const now = (input.now ?? new Date()).toISOString();
  const exam: Exam = {
    id: uuidv7(),
    profileId: input.profileId,
    name: input.name,
    config,
    status: "in_progress",
    startedAt: now,
    finishedAt: null,
    timeLimitSeconds: config.timeLimitSeconds,
    totalQuestions: questions.length,
    correctCount: null,
    score: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: input.originDeviceId,
  };
  await db.transaction(async (tx) => {
    await new ExamRepository(tx).upsert(exam);
    const slots = new ExamQuestionRepository(tx);
    for (const [index, question] of questions.entries()) {
      await slots.upsert({
        id: uuidv7(),
        profileId: input.profileId,
        examId: exam.id,
        questionId: question.id,
        sortOrder: index,
        attemptId: null,
        // R2.10: freeze the question exactly as drawn.
        questionSnapshot: question,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        originDeviceId: input.originDeviceId,
      });
    }
  });
  return { exam, questions };
}

/**
 * Answer one exam question: records the attempt and links it to the
 * exam slot in one transaction. Re-answering before finishing is
 * allowed — a new attempt is recorded (history is append-only) and
 * the slot relinks to it. Throws if the exam is not in progress or
 * the question is not part of it.
 */
export async function recordExamAttempt(
  db: DatabaseDriver,
  input: RecordAttemptInput & { examId: string },
): Promise<Attempt> {
  return db.transaction(async (tx) => {
    const exam = await new ExamRepository(tx).get(input.examId);
    if (!exam || exam.deletedAt) throw new Error("Exam not found");
    if (exam.status !== "in_progress") throw new Error("Exam is not in progress");
    const slots = await new ExamQuestionRepository(tx).listForExam(input.examId);
    const slot = slots.find((s) => s.questionId === input.question.id);
    if (!slot) throw new Error("Question is not part of this exam");
    const attempt = await recordAttempt(tx, input);
    await new ExamQuestionRepository(tx).upsert({
      ...slot,
      attemptId: attempt.id,
      updatedAt: attempt.answeredAt,
    });
    return attempt;
  });
}

export interface ExamResult {
  exam: Exam;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  /** Mean score over all questions; unanswered/ungraded count as 0. */
  score: number;
}

/**
 * Finish an exam and compute its score from the linked attempts, in
 * one transaction. Idempotent: finishing an already-finished exam
 * returns its stored result unchanged. Throws for abandoned exams.
 */
export async function finishExam(
  db: DatabaseDriver,
  examId: string,
  now: Date = new Date(),
): Promise<ExamResult> {
  return db.transaction(async (tx) => {
    const exams = new ExamRepository(tx);
    const exam = await exams.get(examId);
    if (!exam || exam.deletedAt) throw new Error("Exam not found");
    if (exam.status === "abandoned") throw new Error("Exam was abandoned");
    const entries = await getExamQuestions(tx, examId);
    const answered = entries.filter((e) => e.attempt !== null);
    const correctCount = answered.filter((e) => e.attempt?.isCorrect === true).length;
    // Annulled booklet slots (past exams) are excluded from the
    // denominator: score-equivalent to crediting everyone, with
    // no synthetic attempt. totalQuestions on the exam row keeps
    // the booklet size; the result denominator is gradeable only.
    const gradeable = entries.filter((e) => !isAnnulledQuestion(e.question));
    const totalQuestions = gradeable.length;
    const score =
      totalQuestions === 0
        ? 0
        : gradeable.reduce((sum, e) => sum + (e.attempt?.score ?? 0), 0) / totalQuestions;
    if (exam.status === "finished") {
      return { exam, totalQuestions, answeredCount: answered.length, correctCount, score };
    }
    const finished: Exam = {
      ...exam,
      status: "finished",
      finishedAt: now.toISOString(),
      totalQuestions: entries.length,
      correctCount,
      score,
      updatedAt: now.toISOString(),
    };
    await exams.upsert(finished);
    return { exam: finished, totalQuestions, answeredCount: answered.length, correctCount, score };
  });
}

/** Abandon an in-progress exam (kept in history, no score). */
export async function abandonExam(
  db: DatabaseDriver,
  examId: string,
  now: Date = new Date(),
): Promise<Exam> {
  const exams = new ExamRepository(db);
  const exam = await exams.get(examId);
  if (!exam || exam.deletedAt) throw new Error("Exam not found");
  if (exam.status !== "in_progress") return exam;
  const abandoned: Exam = {
    ...exam,
    status: "abandoned",
    finishedAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await exams.upsert(abandoned);
  return abandoned;
}

/* Flashcards -------------------------------------------------------- */

export interface FlashcardFilters {
  subjectId?: string;
  topicId?: string;
  search?: string;
  /** Only flashcards carrying this tag (R2.18). */
  tagId?: string;
}

export class FlashcardRepository extends EntityRepository<Flashcard> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "flashcard",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "topic_id",
        "front",
        "back",
        "source",
        "ai_provider",
        "ai_model",
        "state",
        "due_at",
        "interval_days",
        "ease_factor",
        "repetitions",
        "lapses",
        "last_reviewed_at",
        "stability",
        "difficulty_state",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.topicId,
        e.front,
        e.back,
        e.source,
        e.aiProvider,
        e.aiModel,
        e.state,
        e.dueAt,
        e.intervalDays,
        e.easeFactor,
        e.repetitions,
        e.lapses,
        e.lastReviewedAt,
        e.stability,
        e.difficultyState,
        ...mergeParams(e),
      ],
      fromRow: rowToFlashcard,
      parse: (e) => FlashcardSchema.parse(e),
      searchText: (e) => `${e.front} ${e.back}`,
    });
  }

  async listFiltered(profileId: string, filters: FlashcardFilters = {}): Promise<Flashcard[]> {
    const clauses = ["profile_id = ?", "deleted_at IS NULL"];
    const params: SqlValue[] = [profileId];
    if (filters.subjectId) {
      clauses.push("subject_id = ?");
      params.push(filters.subjectId);
    }
    if (filters.topicId) {
      clauses.push("topic_id = ?");
      params.push(filters.topicId);
    }
    if (filters.tagId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM tag_assignment ta
                 WHERE ta.entity_type = 'flashcard' AND ta.entity_id = flashcard.id
                   AND ta.tag_id = ? AND ta.deleted_at IS NULL)`,
      );
      params.push(filters.tagId);
    }
    for (const term of normalizeSearchText(filters.search ?? "")
      .split(" ")
      .filter(Boolean)) {
      clauses.push("search_text LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(term)}%`);
    }
    const rows = await this.db.query<Row>(
      `SELECT * FROM flashcard WHERE ${clauses.join(" AND ")} ORDER BY due_at ASC, created_at ASC`,
      params,
    );
    return rows.map(rowToFlashcard);
  }

  /** Cards due at `now`, oldest due first (the review queue). */
  async dueQueue(profileId: string, now: Date = new Date(), limit = 100): Promise<Flashcard[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM flashcard
       WHERE profile_id = ? AND deleted_at IS NULL AND due_at <= ?
       ORDER BY due_at ASC, created_at ASC LIMIT ?`,
      [profileId, now.toISOString(), limit],
    );
    return rows.map(rowToFlashcard);
  }

  async countDue(profileId: string, now: Date = new Date()): Promise<number> {
    const rows = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM flashcard
       WHERE profile_id = ? AND deleted_at IS NULL AND due_at <= ?`,
      [profileId, now.toISOString()],
    );
    return rows[0]?.n ?? 0;
  }
}

export class FlashcardReviewRepository extends EntityRepository<FlashcardReview> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "flashcard_review",
      columns: [
        "id",
        "profile_id",
        "flashcard_id",
        "grade",
        "reviewed_at",
        "previous_interval_days",
        "next_interval_days",
        "previous_state",
        "next_state",
        "ease_factor",
        "duration_ms",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.flashcardId,
        e.grade,
        e.reviewedAt,
        e.previousIntervalDays,
        e.nextIntervalDays,
        e.previousState,
        e.nextState,
        e.easeFactor,
        e.durationMs,
        ...mergeParams(e),
      ],
      fromRow: rowToFlashcardReview,
      parse: (e) => FlashcardReviewSchema.parse(e),
    });
  }

  async historyForCard(flashcardId: string, limit = 100): Promise<FlashcardReview[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM flashcard_review WHERE flashcard_id = ? AND deleted_at IS NULL
       ORDER BY reviewed_at DESC, created_at DESC LIMIT ?`,
      [flashcardId, limit],
    );
    return rows.map(rowToFlashcardReview);
  }
}

export interface ReviewFlashcardInput {
  flashcardId: string;
  grade: FlashcardGrade;
  durationMs?: number | null;
  originDeviceId: string;
  now?: Date;
  /** R2.17: active algorithm (default SM-2) + FSRS retention. */
  scheduling?: SchedulingOptions;
}

export interface ReviewFlashcardResult {
  flashcard: Flashcard;
  review: FlashcardReview;
}

/**
 * Review a flashcard: apply the core SM-2 scheduler and persist the
 * card's new scheduling state plus the append-only review record in
 * one transaction (docs/DATABASE.md transaction boundary).
 */
export async function reviewFlashcard(
  db: DatabaseDriver,
  input: ReviewFlashcardInput,
): Promise<ReviewFlashcardResult> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const cards = new FlashcardRepository(tx);
    const card = await cards.get(input.flashcardId);
    if (!card || card.deletedAt) throw new Error("Flashcard not found");
    const { scheduling, review: fields } = scheduleFlashcardWith(
      card,
      input.grade,
      now,
      input.scheduling ?? {},
    );
    const updated: Flashcard = { ...card, ...scheduling, updatedAt: now.toISOString() };
    await cards.upsert(updated);
    const review: FlashcardReview = {
      id: uuidv7(),
      profileId: card.profileId,
      flashcardId: card.id,
      ...fields,
      durationMs: input.durationMs ?? null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      deletedAt: null,
      originDeviceId: input.originDeviceId,
    };
    await new FlashcardReviewRepository(tx).upsert(review);
    return { flashcard: updated, review };
  });
}

/* Initial learning statistics (Stage 5; Stage 8 builds on these) --- */

export interface AccuracyStats {
  /** Attempts recorded (including ungraded essays). */
  answered: number;
  /** Attempts with a correctness verdict. */
  graded: number;
  correct: number;
  incorrect: number;
  ungraded: number;
  /** correct / graded; null when nothing graded yet. */
  accuracy: number | null;
  /** Mean of non-null scores (partial credit included); null if none. */
  averageScore: number | null;
}

interface AccuracyRow {
  answered: number;
  graded: number;
  correct: number;
  avg_score: number | null;
  [key: string]: SqlValue;
}

const toAccuracy = (row: AccuracyRow | undefined): AccuracyStats => {
  const answered = row?.answered ?? 0;
  const graded = row?.graded ?? 0;
  const correct = row?.correct ?? 0;
  return {
    answered,
    graded,
    correct,
    incorrect: graded - correct,
    ungraded: answered - graded,
    accuracy: graded === 0 ? null : correct / graded,
    averageScore: row?.avg_score ?? null,
  };
};

const ACCURACY_SELECT = `
  COUNT(*) AS answered,
  COALESCE(SUM(CASE WHEN a.is_correct IS NOT NULL THEN 1 ELSE 0 END), 0) AS graded,
  COALESCE(SUM(CASE WHEN a.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct,
  AVG(a.score) AS avg_score`;

/** Accuracy over a profile's attempts, optionally per subject/since. */
export async function accuracyStats(
  db: DatabaseDriver,
  profileId: string,
  options: { subjectId?: string; since?: Date } = {},
): Promise<AccuracyStats> {
  const clauses = ["a.profile_id = ?", "a.deleted_at IS NULL", "a.context != 'pretest'"];
  const params: SqlValue[] = [profileId];
  let join = "";
  if (options.subjectId) {
    join = "JOIN question q ON q.id = a.question_id";
    clauses.push("q.subject_id = ?");
    params.push(options.subjectId);
  }
  if (options.since) {
    clauses.push("a.answered_at >= ?");
    params.push(options.since.toISOString());
  }
  const rows = await db.query<AccuracyRow>(
    `SELECT ${ACCURACY_SELECT} FROM attempt a ${join} WHERE ${clauses.join(" AND ")}`,
    params,
  );
  return toAccuracy(rows[0]);
}

export interface SubjectAccuracy extends AccuracyStats {
  subjectId: string;
}

/** Accuracy grouped by the attempted questions' subjects. */
export async function accuracyBySubject(
  db: DatabaseDriver,
  profileId: string,
): Promise<SubjectAccuracy[]> {
  const rows = await db.query<AccuracyRow & { subject_id: string }>(
    `SELECT q.subject_id AS subject_id, ${ACCURACY_SELECT}
     FROM attempt a JOIN question q ON q.id = a.question_id
     WHERE a.profile_id = ? AND a.deleted_at IS NULL AND a.context != 'pretest'
     GROUP BY q.subject_id ORDER BY answered DESC`,
    [profileId],
  );
  return rows.map((row) => ({ subjectId: row.subject_id, ...toAccuracy(row) }));
}

export interface MostMissedQuestion {
  question: Question;
  attempts: number;
  correct: number;
  incorrect: number;
  /** incorrect / graded attempts for this question. */
  missRate: number;
}

/** Questions with the most incorrect graded attempts, worst first. */
export async function mostMissedQuestions(
  db: DatabaseDriver,
  profileId: string,
  limit = 10,
): Promise<MostMissedQuestion[]> {
  const rows = await db.query<{
    question_id: string;
    attempts: number;
    correct: number;
    incorrect: number;
    [key: string]: SqlValue;
  }>(
    `SELECT a.question_id AS question_id,
       COUNT(*) AS attempts,
       COALESCE(SUM(CASE WHEN a.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct,
       COALESCE(SUM(CASE WHEN a.is_correct = 0 THEN 1 ELSE 0 END), 0) AS incorrect
     FROM attempt a
     WHERE a.profile_id = ? AND a.deleted_at IS NULL AND a.is_correct IS NOT NULL
       AND a.context != 'pretest'
     GROUP BY a.question_id
     HAVING incorrect > 0
     ORDER BY incorrect DESC, (CAST(incorrect AS REAL) / COUNT(*)) DESC, attempts DESC
     LIMIT ?`,
    [profileId, limit],
  );
  const questions = new QuestionRepository(db);
  const result: MostMissedQuestion[] = [];
  for (const row of rows) {
    const question = await questions.get(row.question_id);
    // Reported questions are hidden everywhere, incl. most-missed.
    if (!question || question.qualityFlaggedAt) continue;
    result.push({
      question,
      attempts: row.attempts,
      correct: row.correct,
      incorrect: row.incorrect,
      missRate: row.attempts === 0 ? 0 : row.incorrect / row.attempts,
    });
  }
  return result;
}

export interface LearningStats {
  questions: number;
  questionLists: number;
  flashcards: number;
  newFlashcards: number;
  dueFlashcards: number;
  attempts: AccuracyStats;
  examsFinished: number;
  examsInProgress: number;
  /** Mean score of finished exams; null when none finished. */
  averageExamScore: number | null;
  reviewsTotal: number;
  /** Reviews since UTC midnight of `now` (display may refine later). */
  reviewsToday: number;
}

/** Headline learning numbers for the dashboard/practice screens. */
export async function learningStats(
  db: DatabaseDriver,
  profileId: string,
  now: Date = new Date(),
): Promise<LearningStats> {
  const count = async (sql: string, params: SqlValue[]) => {
    const rows = await db.query<{ n: number }>(sql, params);
    return rows[0]?.n ?? 0;
  };
  const live = (table: string) =>
    count(`SELECT COUNT(*) AS n FROM ${table} WHERE profile_id = ? AND deleted_at IS NULL`, [
      profileId,
    ]);
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
  const [
    questions,
    questionLists,
    flashcards,
    newFlashcards,
    dueFlashcards,
    attempts,
    examRows,
    reviewsTotal,
    reviewsToday,
  ] = await Promise.all([
    live("question"),
    live("question_list"),
    live("flashcard"),
    count(
      "SELECT COUNT(*) AS n FROM flashcard WHERE profile_id = ? AND deleted_at IS NULL AND state = 'new'",
      [profileId],
    ),
    new FlashcardRepository(db).countDue(profileId, now),
    accuracyStats(db, profileId),
    db.query<{ finished: number; in_progress: number; avg_score: number | null }>(
      `SELECT
           COALESCE(SUM(CASE WHEN status = 'finished' THEN 1 ELSE 0 END), 0) AS finished,
           COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) AS in_progress,
           AVG(CASE WHEN status = 'finished' THEN score END) AS avg_score
         FROM exam WHERE profile_id = ? AND deleted_at IS NULL`,
      [profileId],
    ),
    live("flashcard_review"),
    count(
      `SELECT COUNT(*) AS n FROM flashcard_review
         WHERE profile_id = ? AND deleted_at IS NULL AND reviewed_at >= ?`,
      [profileId, dayStart],
    ),
  ]);
  return {
    questions,
    questionLists,
    flashcards,
    newFlashcards,
    dueFlashcards,
    attempts,
    examsFinished: examRows[0]?.finished ?? 0,
    examsInProgress: examRows[0]?.in_progress ?? 0,
    averageExamScore: examRows[0]?.avg_score ?? null,
    reviewsTotal,
    reviewsToday,
  };
}

/**
 * Dedup keys of quality-flagged (reported) questions: prompt +
 * provenance ref. Fill paths must treat a reported question as
 * already-banked, or the same broken official question would be
 * re-fetched and saved as a fresh unflagged copy. Lightweight
 * projection — never loads payloads.
 */
export async function qualityFlaggedDedupKeys(
  db: DatabaseDriver,
  profileId: string,
): Promise<{
  prompts: string[];
  externalIds: string[];
  byTopic: { topicId: string | null; prompt: string }[];
}> {
  const rows = await db.query<{
    prompt: string;
    explanation: string | null;
    topic_id: string | null;
  }>(
    `SELECT prompt, explanation, topic_id FROM question
     WHERE profile_id = ? AND deleted_at IS NULL AND quality_flagged_at IS NOT NULL`,
    [profileId],
  );
  const externalIds: string[] = [];
  for (const row of rows) {
    const match = row.explanation?.match(/^ref:(.+)$/m);
    if (match?.[1]) externalIds.push(match[1].trim());
  }
  return {
    prompts: rows.map((row) => row.prompt),
    externalIds,
    byTopic: rows.map((row) => ({ topicId: row.topic_id, prompt: row.prompt })),
  };
}
