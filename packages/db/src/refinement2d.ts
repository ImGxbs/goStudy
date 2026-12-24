/**
 * Refinement 2 Slice D persistence (migration v7):
 * - R2.16 agenda recurrence: `task.recurrence_json` (rule on the
 *   series master), `task.series_id` + `task.occurrence_key`
 *   (materialized occurrence overrides).
 * - R2.19 YouTube metadata refresh stamp: `lesson.metadata_refreshed_at`.
 * - R2.6 global search: profile-scoped search indexes. Substring
 *   LIKE cannot use a B-tree for the term itself, but the
 *   (profile_id, deleted_at) prefix keeps each query inside one
 *   profile's live rows and every query is LIMIT-paged — never an
 *   in-memory scan of the whole bank.
 * Additive only: new nullable columns + indexes; existing rows are
 * untouched (v6 databases upgrade in place, tested).
 */
import {
  normalizeSearchText,
  type DatabaseDriver,
  type Flashcard,
  type Lesson,
  type Note,
  type Subject,
  type Task,
  type Topic,
} from "@study-platform/core";

import { rowToLesson, rowToNote, rowToSubject, rowToTopic, type Row } from "./content";
import { rowToFlashcard } from "./learning";
import { rowToTask } from "./planning";

export const REFINEMENT2D_MIGRATION_SQL = `
  ALTER TABLE task ADD COLUMN recurrence_json TEXT
    CHECK (recurrence_json IS NULL OR json_valid(recurrence_json));
  ALTER TABLE task ADD COLUMN series_id TEXT;
  ALTER TABLE task ADD COLUMN occurrence_key TEXT;
  CREATE INDEX idx_task_series ON task (profile_id, series_id, occurrence_key, deleted_at);
  CREATE UNIQUE INDEX uq_task_occurrence_live
    ON task (series_id, occurrence_key)
    WHERE series_id IS NOT NULL AND deleted_at IS NULL;

  ALTER TABLE lesson ADD COLUMN metadata_refreshed_at TEXT;
  CREATE INDEX idx_lesson_metadata_refresh
    ON lesson (profile_id, provider, metadata_refreshed_at, deleted_at);

  CREATE INDEX idx_subject_search ON subject (profile_id, deleted_at, search_text);
  CREATE INDEX idx_topic_search ON topic (profile_id, deleted_at, search_text);
  CREATE INDEX idx_lesson_search ON lesson (profile_id, deleted_at, search_text);
  CREATE INDEX idx_note_search ON note (profile_id, deleted_at, search_text);
  CREATE INDEX idx_question_search ON question (profile_id, deleted_at, search_text);
  CREATE INDEX idx_flashcard_search ON flashcard (profile_id, deleted_at, search_text);
  CREATE INDEX idx_task_search ON task (profile_id, deleted_at, search_text);
`;

/* ------------------------------------------------------------------ */
/* R2.6 global search                                                  */
/* ------------------------------------------------------------------ */

/**
 * One question hit. Statement only by construction: the query
 * selects id/prompt/subject/topic and nothing else — payload
 * (options + answer key) and explanation never leave SQLite here,
 * so no snippet can leak an answer pre-attempt.
 */
export interface QuestionSearchHit {
  id: string;
  prompt: string;
  subjectId: string;
  topicId: string | null;
  difficulty: string;
  banca: string | null;
  examYear: number | null;
  /** Provenance for the "Não oficial · {fonte}" marking. */
  source: string;
  aiProvider: string | null;
  provenanceTier: string | null;
  sourceName: string | null;
}

export interface GlobalSearchResults {
  subjects: Subject[];
  /** Topics double as modules in the catalog structure. */
  modules: Topic[];
  lessons: Lesson[];
  notes: Note[];
  questions: QuestionSearchHit[];
  /** Fronts only are displayed; backs never appear in results. */
  flashcards: Flashcard[];
  tasks: Task[];
  /** Per-group "there is another page" (fetched limit+1 rows). */
  hasMore: Record<keyof Omit<GlobalSearchResults, "hasMore">, boolean>;
}

const emptyResults = (): GlobalSearchResults => ({
  subjects: [],
  modules: [],
  lessons: [],
  notes: [],
  questions: [],
  flashcards: [],
  tasks: [],
  hasMore: {
    subjects: false,
    modules: false,
    lessons: false,
    notes: false,
    questions: false,
    flashcards: false,
    tasks: false,
  },
});

const escapeLike = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Diacritics-insensitive global search within one profile across
 * subjects, modules (topics), lessons, notes, questions (statement
 * only), flashcards and tasks. Every term must match (AND). Each
 * group is paged with LIMIT/OFFSET (`limitPerType`, `offset`).
 *
 * Flashcard safety: `search_text` covers front+back, but a hit is
 * only returned when every term also matches the normalized FRONT —
 * searching a word that only exists on the back reveals nothing.
 * To keep the page full we over-fetch flashcards ×4 before that
 * verification (bounded, still a paged SQL query).
 */
export async function searchGlobal(
  db: DatabaseDriver,
  profileId: string,
  rawQuery: string,
  limitPerType = 10,
  offset = 0,
): Promise<GlobalSearchResults> {
  const terms = normalizeSearchText(rawQuery).split(" ").filter(Boolean);
  if (terms.length === 0) return emptyResults();
  const limit = Math.min(50, Math.max(1, limitPerType));
  const clause = terms.map(() => "search_text LIKE ? ESCAPE '\\'").join(" AND ");
  const params = terms.map((t) => `%${escapeLike(t)}%`);
  const run = async <T>(
    table: string,
    fromRow: (r: Row) => T,
    fetchLimit: number,
    extraWhere = "",
  ): Promise<{ rows: T[]; hasMore: boolean }> => {
    const rows = await db.query<Row>(
      `SELECT * FROM ${table}
       WHERE profile_id = ? AND deleted_at IS NULL AND ${clause} ${extraWhere}
       ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [profileId, ...params, fetchLimit + 1, offset],
    );
    return { rows: rows.slice(0, fetchLimit).map(fromRow), hasMore: rows.length > fetchLimit };
  };

  const [subjects, modules, lessons, notes, tasks, flashcardPage, questionRows] = await Promise.all(
    [
      run("subject", rowToSubject, limit, "AND archived_at IS NULL"),
      run("topic", rowToTopic, limit),
      run("lesson", rowToLesson, limit),
      run("note", rowToNote, limit),
      // Occurrence overrides are the same series to the user; the
      // master (or a plain task) is the searchable entry.
      run("task", rowToTask, limit, "AND series_id IS NULL"),
      run("flashcard", rowToFlashcard, limit * 4),
      db.query<Row>(
        `SELECT id, prompt, subject_id, topic_id, difficulty, banca, exam_year, source, ai_provider, provenance_tier, source_name
         FROM question
         WHERE profile_id = ? AND deleted_at IS NULL AND quality_flagged_at IS NULL AND ${clause}
         ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
        [profileId, ...params, limit + 1, offset],
      ),
    ],
  );

  const frontMatches = flashcardPage.rows.filter((card) => {
    const front = normalizeSearchText(card.front);
    return terms.every((term) => front.includes(term));
  });
  const questions = questionRows.slice(0, limit).map((r) => ({
    id: r.id as string,
    prompt: r.prompt as string,
    subjectId: r.subject_id as string,
    topicId: (r.topic_id as string | null) ?? null,
    difficulty: r.difficulty as string,
    banca: (r.banca as string | null) ?? null,
    examYear: (r.exam_year as number | null) ?? null,
    source: (r.source as string) ?? "manual",
    aiProvider: (r.ai_provider as string | null) ?? null,
    provenanceTier: (r.provenance_tier as string | null) ?? null,
    sourceName: (r.source_name as string | null) ?? null,
  }));

  return {
    subjects: subjects.rows,
    modules: modules.rows,
    lessons: lessons.rows,
    notes: notes.rows,
    questions,
    flashcards: frontMatches.slice(0, limit),
    tasks: tasks.rows,
    hasMore: {
      subjects: subjects.hasMore,
      modules: modules.hasMore,
      lessons: lessons.hasMore,
      notes: notes.hasMore,
      questions: questionRows.length > limit,
      flashcards: flashcardPage.hasMore || frontMatches.length > limit,
      tasks: tasks.hasMore,
    },
  };
}

/**
 * R2.19 candidate lessons: live YouTube lessons whose stored
 * metadata is older than `staleBeforeIso` (metadata_refreshed_at,
 * falling back to created_at for never-refreshed rows). Oldest
 * first, hard-capped — the per-session budget is enforced here in
 * SQL, not by loading everything and slicing in memory.
 */
export async function staleYouTubeLessons(
  db: DatabaseDriver,
  profileId: string,
  staleBeforeIso: string,
  cap: number,
): Promise<Lesson[]> {
  const rows = await db.query<Row>(
    `SELECT * FROM lesson
     WHERE profile_id = ? AND deleted_at IS NULL AND provider = 'youtube'
       AND provider_ref IS NOT NULL
       AND COALESCE(metadata_refreshed_at, created_at) < ?
     ORDER BY COALESCE(metadata_refreshed_at, created_at) ASC
     LIMIT ?`,
    [profileId, staleBeforeIso, Math.min(200, Math.max(0, cap))],
  );
  return rows.map(rowToLesson);
}
