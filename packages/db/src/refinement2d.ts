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

export type GlobalSearchType =
  "subjects" | "modules" | "lessons" | "notes" | "questions" | "flashcards" | "tasks";

export const GLOBAL_SEARCH_TYPES: readonly GlobalSearchType[] = [
  "subjects",
  "modules",
  "lessons",
  "notes",
  "questions",
  "flashcards",
  "tasks",
];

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
  hasMore: Record<GlobalSearchType, boolean>;
  /**
   * Real per-type totals for the term (COUNT with the exact same
   * clause/filters as the page query; flashcards count only
   * front-verified hits, so a back-only word counts 0). With an
   * empty query these are the whole-profile totals (Buscar C+
   * initial grade). When `onlyType` pages one group, only that
   * group's count/hasMore are meaningful; the caller keeps the
   * totals from the full search.
   */
  counts: Record<GlobalSearchType, number>;
  /**
   * Subject/topic display names for the rows on this page,
   * resolved by id in SQL (Buscar C+ metadata: a module/lesson/
   * question row names its subject even when that subject is not
   * itself a hit — the old UI looked inside the hits and almost
   * never found it).
   */
  subjectNames: Record<string, string>;
  topicNames: Record<string, string>;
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
  counts: {
    subjects: 0,
    modules: 0,
    lessons: 0,
    notes: 0,
    questions: 0,
    flashcards: 0,
    tasks: 0,
  },
  subjectNames: {},
  topicNames: {},
});

const escapeLike = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Diacritics-insensitive global search within one profile across
 * subjects, modules (topics), lessons, notes, questions (statement
 * only), flashcards and tasks. Every term must match (AND). Each
 * group is paged with LIMIT/OFFSET (`limitPerType`, `offset`) and
 * carries its real total (`counts`, same clause in a COUNT query).
 * An empty query is the profile overview: first page of every
 * type + whole-profile counts (Buscar C+ never-empty start).
 * `onlyType` pages a single group (filtered "Mostrar mais")
 * without re-scanning the other six.
 *
 * Flashcard safety: `search_text` covers front+back, but a hit is
 * only returned (and counted) when every term also matches the
 * normalized FRONT — searching a word that only exists on the
 * back reveals nothing, not even in the count. With a term we
 * read id+front of the LIKE matches (personal deck scale, fronts
 * only — backs never leave SQLite), verify, then fetch the full
 * rows of just the requested page, so paging and the count
 * reconcile exactly.
 */
export async function searchGlobal(
  db: DatabaseDriver,
  profileId: string,
  rawQuery: string,
  limitPerType = 10,
  offset = 0,
  onlyType?: GlobalSearchType,
): Promise<GlobalSearchResults> {
  const terms = normalizeSearchText(rawQuery).split(" ").filter(Boolean);
  const limit = Math.min(50, Math.max(1, limitPerType));
  const clause =
    terms.length === 0 ? "1 = 1" : terms.map(() => "search_text LIKE ? ESCAPE '\\'").join(" AND ");
  const params = terms.map((t) => `%${escapeLike(t)}%`);
  const wanted = (type: GlobalSearchType) => onlyType === undefined || onlyType === type;
  const emptyPage = { rows: [] as never[], hasMore: false, count: 0 };

  const run = async <T>(
    type: GlobalSearchType,
    table: string,
    fromRow: (r: Row) => T,
    extraWhere = "",
  ): Promise<{ rows: T[]; hasMore: boolean; count: number }> => {
    if (!wanted(type)) return emptyPage;
    const where = `profile_id = ? AND deleted_at IS NULL AND ${clause} ${extraWhere}`;
    const [rows, countRows] = await Promise.all([
      db.query<Row>(
        `SELECT * FROM ${table} WHERE ${where}
         ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
        [profileId, ...params, limit + 1, offset],
      ),
      db.query<Row>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, [profileId, ...params]),
    ]);
    return {
      rows: rows.slice(0, limit).map(fromRow),
      hasMore: rows.length > limit,
      count: Number(countRows[0]?.n ?? 0),
    };
  };

  const runQuestions = async (): Promise<{
    rows: QuestionSearchHit[];
    hasMore: boolean;
    count: number;
  }> => {
    if (!wanted("questions")) return emptyPage;
    const where = `profile_id = ? AND deleted_at IS NULL AND quality_flagged_at IS NULL AND ${clause}`;
    const [rows, countRows] = await Promise.all([
      db.query<Row>(
        `SELECT id, prompt, subject_id, topic_id, difficulty, banca, exam_year, source, ai_provider, provenance_tier, source_name
         FROM question WHERE ${where}
         ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
        [profileId, ...params, limit + 1, offset],
      ),
      db.query<Row>(`SELECT COUNT(*) AS n FROM question WHERE ${where}`, [profileId, ...params]),
    ]);
    return {
      rows: rows.slice(0, limit).map((r) => ({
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
      })),
      hasMore: rows.length > limit,
      count: Number(countRows[0]?.n ?? 0),
    };
  };

  const runFlashcards = async (): Promise<{
    rows: Flashcard[];
    hasMore: boolean;
    count: number;
  }> => {
    if (!wanted("flashcards")) return emptyPage;
    if (terms.length === 0) return run("flashcards", "flashcard", rowToFlashcard);
    const candidates = await db.query<Row>(
      `SELECT id, front FROM flashcard
       WHERE profile_id = ? AND deleted_at IS NULL AND ${clause}
       ORDER BY updated_at DESC`,
      [profileId, ...params],
    );
    const verifiedIds = candidates
      .filter((r) => {
        const front = normalizeSearchText(r.front as string);
        return terms.every((term) => front.includes(term));
      })
      .map((r) => r.id as string);
    const pageIds = verifiedIds.slice(offset, offset + limit);
    let rows: Flashcard[] = [];
    if (pageIds.length > 0) {
      const fetched = await db.query<Row>(
        `SELECT * FROM flashcard WHERE profile_id = ? AND id IN (${pageIds.map(() => "?").join(", ")})`,
        [profileId, ...pageIds],
      );
      const byId = new Map(fetched.map((r) => [r.id as string, rowToFlashcard(r)]));
      rows = pageIds
        .map((id) => byId.get(id))
        .filter((card): card is Flashcard => card !== undefined);
    }
    return { rows, hasMore: offset + limit < verifiedIds.length, count: verifiedIds.length };
  };

  const [subjects, modules, lessons, notes, tasks, flashcards, questions] = await Promise.all([
    run("subjects", "subject", rowToSubject, "AND archived_at IS NULL"),
    run("modules", "topic", rowToTopic),
    run("lessons", "lesson", rowToLesson),
    run("notes", "note", rowToNote),
    // Occurrence overrides are the same series to the user; the
    // master (or a plain task) is the searchable entry.
    run("tasks", "task", rowToTask, "AND series_id IS NULL"),
    runFlashcards(),
    runQuestions(),
  ]);

  // Resolve display names for this page's subject/topic ids.
  const subjectIds = new Set<string>();
  const topicIds = new Set<string>();
  for (const subject of subjects.rows) subjectIds.add(subject.id);
  for (const topic of modules.rows) subjectIds.add(topic.subjectId);
  for (const lesson of lessons.rows) {
    if (lesson.subjectId) subjectIds.add(lesson.subjectId);
    if (lesson.topicId) topicIds.add(lesson.topicId);
  }
  for (const note of notes.rows) {
    if (note.subjectId) subjectIds.add(note.subjectId);
    if (note.topicId) topicIds.add(note.topicId);
  }
  for (const question of questions.rows) {
    subjectIds.add(question.subjectId);
    if (question.topicId) topicIds.add(question.topicId);
  }
  for (const card of flashcards.rows) {
    subjectIds.add(card.subjectId);
    if (card.topicId) topicIds.add(card.topicId);
  }
  for (const task of tasks.rows) {
    if (task.subjectId) subjectIds.add(task.subjectId);
    if (task.topicId) topicIds.add(task.topicId);
  }
  const namesFor = async (table: string, ids: Set<string>): Promise<Record<string, string>> => {
    if (ids.size === 0) return {};
    const list = [...ids];
    const rows = await db.query<Row>(
      `SELECT id, name FROM ${table}
       WHERE profile_id = ? AND id IN (${list.map(() => "?").join(", ")})`,
      [profileId, ...list],
    );
    return Object.fromEntries(rows.map((r) => [r.id as string, r.name as string]));
  };
  const [subjectNames, topicNames] = await Promise.all([
    namesFor("subject", subjectIds),
    namesFor("topic", topicIds),
  ]);

  const results = emptyResults();
  results.subjects = subjects.rows;
  results.modules = modules.rows;
  results.lessons = lessons.rows;
  results.notes = notes.rows;
  results.questions = questions.rows;
  results.flashcards = flashcards.rows;
  results.tasks = tasks.rows;
  results.hasMore = {
    subjects: subjects.hasMore,
    modules: modules.hasMore,
    lessons: lessons.hasMore,
    notes: notes.hasMore,
    questions: questions.hasMore,
    flashcards: flashcards.hasMore,
    tasks: tasks.hasMore,
  };
  results.counts = {
    subjects: subjects.count,
    modules: modules.count,
    lessons: lessons.count,
    notes: notes.count,
    questions: questions.count,
    flashcards: flashcards.count,
    tasks: tasks.count,
  };
  results.subjectNames = subjectNames;
  results.topicNames = topicNames;
  return results;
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
