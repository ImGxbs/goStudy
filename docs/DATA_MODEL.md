# Data Model

Planning-level model for the full platform. Tables are created stage by stage (see [DATABASE.md](DATABASE.md)); the entity design is done now so early stages do not paint later stages into a corner — especially profile merge/dedup (Stage 2) and statistics (Stage 8).

## Identity, timestamps, and merge-ready fields — Proposed (D6)

Every user-data entity carries these fields:

| Field | Type | Purpose |
|---|---|---|
| `id` | TEXT (UUIDv7, proposed) | Globally unique without coordination; safe across devices |
| `created_at` | TEXT (ISO 8601 UTC) | Creation time |
| `updated_at` | TEXT (ISO 8601 UTC) | Last modification; drives merge conflict resolution |
| `deleted_at` | TEXT nullable | Soft delete (tombstone) so deletions propagate through merge instead of resurrecting |
| `origin_device_id` | TEXT | Device/profile instance that created the record; debugging and merge provenance |

**Proposed ID format: UUIDv7.** Rationale: globally unique (merge-safe), time-ordered (good SQLite index locality, natural chronological ordering), standard (RFC 9562), 36-char text form works identically in Expo and Tauri. Alternatives: ULID (similar properties, less standard tooling), UUIDv4 (unique but random — worse index locality), auto-increment integers (breaks cross-device merge; rejected).

Rules:

- IDs are generated in `packages/core`, never by the database.
- Timestamps are UTC ISO 8601 strings; display formatting is locale-aware (see [I18N.md](I18N.md)). Device clock skew is a known merge risk — see conflict rules in [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md).
- Soft delete is the default for user content. Hard delete happens only in explicit "erase everything" flows and after tombstone retention policy (**Proposed:** tombstones kept indefinitely in full backups; they are small).
- History records (attempts, reviews, sessions) are append-only: never edited, only soft-deleted with their parent or by full erase.

## Entities by area

### Profile and preferences (Stage 2–3)

- **Profile**: `id`, `display_name`, `created_at`, `updated_at`. One active profile per install in v1 (**Proposed**; multi-profile switching is not in the planning — the `.studyprofile` file is the portability unit).
- **Preferences**: key/value or typed columns: `locale` (`pt-BR`/`en-US`), `theme_id`, `font_scale`, notification settings, Pomodoro durations, daily goal defaults. Stored locally; included in profile export.
- **Device**: `id`, `label`, `platform`, `first_seen_at`. Identifies `origin_device_id` values after merges.

### Content organization (Stage 4)

- **Subject** (disciplina): `name`, `color_token`, `icon`, `sort_order`, `archived_at`.
- **Topic** (tópico/subtópico): `subject_id`, `parent_topic_id` (nullable, self-referencing tree), `name`, `sort_order`. Depth is flexible per planning; **Proposed** soft limit in UI (e.g. 4 levels) to keep navigation sane, no hard DB limit.
- **Lesson** (aula/material): `topic_id` (nullable), `title`, `kind` (`video`, `article`, `document`, `link`, `other`), `url`, `description`, `duration_seconds`, `thumbnail_url`, `provider` (e.g. `youtube`, `manual`), `provider_ref` (e.g. YouTube video ID), `is_favorite`, `last_opened_at`, `completed_at`, `sort_order`.
- **Playlist**: `name`, `description`. **PlaylistItem**: `playlist_id`, `lesson_id`, `sort_order`.
- **Tag**: `name`, `color_token`. **TagAssignment**: `tag_id`, `entity_type`, `entity_id` (polymorphic tagging for lessons, questions, flashcards, notes).
- **Note**: `title`, `body` (plain text/Markdown — **Proposed:** Markdown stored, rendered safely), optional links: `subject_id`, `topic_id`, `lesson_id` (all nullable), `is_favorite`.
- **Bookmark/Favorite**: modeled as `is_favorite` flags plus tag assignments, not a separate entity (**Proposed**), unless cross-entity favorite ordering is required later.

### Learning system (Stage 5)

- **Question**: `subject_id`, `topic_id` (nullable), `type` (`multiple_choice`, `true_false`, `essay`, `matching`, `fill_blank`), `prompt`, `explanation`, `difficulty` (`easy`/`medium`/`hard` — **Proposed** 3-level; numeric 1–5 is the alternative), `source` (`manual`, `ai`, `imported`), `ai_provider`/`ai_model` (nullable, provenance), `sort_order`.
  - Type-specific payload in a validated JSON column `payload` (Zod schema per type in `core`): options+correct index (multiple choice), correct boolean (true/false), expected answer/rubric (essay), pairs (matching), text with blanks+answers (fill-in). Rationale: five rigid table sets would complicate merge/export; one table + strict Zod validation keeps integrity. Alternative: separate option tables — better for SQL analytics, worse for portability. **Proposed:** JSON payload + generated columns only if a query proves it needs one.
- **QuestionList**: `name`, `description`. **QuestionListItem**: `list_id`, `question_id`, `sort_order`.
- **Attempt**: `question_id`, `exam_id` (nullable), `answer` (JSON, shape per question type), `is_correct` (nullable for essay/manual grading), `score` (0–1, nullable), `answered_at`, `duration_ms`.
- **Exam** (simulado): `name`, `config` (JSON: subject/topic filters, count, difficulty, time limit), `started_at`, `finished_at`, `time_limit_seconds`, `status` (`in_progress`, `finished`, `abandoned`). **ExamQuestion**: `exam_id`, `question_id`, `sort_order`, `attempt_id` (nullable).
- **Flashcard**: `subject_id`, `topic_id` (nullable), `front`, `back`, `source` (`manual`, `ai`, `imported`), scheduling state: `due_at`, `interval_days`, `ease`/`stability`, `difficulty_state`, `repetitions`, `lapses`, `last_reviewed_at`, `state` (`new`, `learning`, `review`, `relearning`). Exact scheduling fields depend on D9 (SM-2 vs FSRS); the columns above cover both.
- **FlashcardReview**: `flashcard_id`, `grade` (again/hard/good/easy or 0–5, per D9), `reviewed_at`, `previous_interval_days`, `next_interval_days`, `duration_ms`.

### Planning and productivity (Stage 7)

- **Task**: `title`, `description`, `subject_id` (nullable), `due_at`, `priority`, `status` (`pending`, `done`), `completed_at`, `recurrence` (JSON, nullable — **Proposed** simple rules first: daily/weekly).
- **Goal**: `kind` (`daily`, `weekly`, `monthly`), `target_minutes` and/or `target_questions`, `subject_id` (nullable), `starts_on`, `ends_on`.
- **StudySession**: `subject_id` (nullable), `topic_id` (nullable), `started_at`, `ended_at`, `duration_seconds`, `kind` (`free`, `pomodoro`, `exam`, `review`), `notes`.
- **AgendaEvent** (**Proposed** merge with Task?): planning lists agenda/calendar separately from tasks. **Proposed:** one `Task` entity with optional time block (`starts_at`/`ends_at`) shown in calendar views, avoiding two competing systems. Decision needed before Stage 7, not blocking earlier stages.

### Statistics inputs (Stage 8)

No separate "statistics" entity is the source of truth. Statistics derive from: `Attempt`, `Exam`, `FlashcardReview`, `StudySession`, `Goal`, lesson completion. **Proposed:** optional daily aggregate cache table `daily_stats` (date, minutes, questions, correct, reviews) recomputed from history; it must always be rebuildable and is excluded from merge conflicts (recompute after import).

### Gamification (Stage 8)

- **Achievement**: definition in code (i18n keys), unlock record `achievement_id`, `unlocked_at`. Points/streaks computed from sessions/attempts, not stored as mutable counters (**Proposed**), so merge cannot corrupt them.

## Relationships summary

- Subject 1—N Topic (tree), Question, Flashcard, Note, Task, StudySession.
- Topic 1—N Lesson, Question, Flashcard, Note; Topic N—1 Topic (parent).
- Playlist N—N Lesson (ordered). QuestionList N—N Question (ordered).
- Question 1—N Attempt; Exam 1—N ExamQuestion N—1 Question; ExamQuestion 1—0/1 Attempt.
- Flashcard 1—N FlashcardReview.
- Tag N—N (Lesson, Question, Flashcard, Note) via assignments.

## Referential behavior

- Deleting a Subject/Topic soft-deletes it; children keep their foreign keys (they become "orphaned but recoverable" and are hidden by default queries). **Proposed:** UI offers cascade soft-delete of children with explicit confirmation; the database never hard-cascades user history.
- Attempts/reviews/sessions survive deletion of their question/flashcard/subject (history integrity for statistics), displayed as belonging to a deleted item.
- Foreign keys enforced (`PRAGMA foreign_keys = ON`) with `ON DELETE RESTRICT` semantics at the SQL level, since hard deletes are exceptional.
