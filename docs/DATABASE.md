# Database (SQLite)

Confirmed: SQLite is the primary and only required data store; Expo SQLite on Android; SQLite on Windows (Tauri); migrations for safe evolution; transactions for important operations; database inside private app storage; no remote database.

## Data-access layer — Proposed (D5)

**Proposed: typed repositories over raw SQL, with a thin injected driver interface.**

- `packages/db` defines repositories (e.g. `SubjectsRepository`, `QuestionsRepository`) in TypeScript, SQL written by hand, rows validated/mapped through Zod schemas from `packages/core`.
- The driver is an interface (`exec`, `run`, `query`, `transaction`) implemented by Expo SQLite on Android and the Tauri SQLite plugin on Windows. `packages/db` imports no platform driver.
- Rationale: full control over migrations, FTS, and merge transactions; no ORM runtime in the bundle; identical SQL on both platforms; the schema is the contract, which suits a local-first app whose database file and profile format must stay stable for years.
- Alternative: Drizzle ORM (type-safe queries, migration tooling, Expo support). Costs: extra dependency and abstraction over exactly the parts (FTS5, custom merge SQL, pragma handling) where raw SQL is clearer; migration generation must still be reviewed by hand. Revisit if repository boilerplate becomes the bottleneck — the repository boundary makes that swap contained.
- Rejected: AsyncStorage/MMKV as primary store (no relations, no transactions, no FTS); WatermelonDB/Realm (sync-oriented or proprietary engine, conflicts with plain-SQLite portability).

## Schema planning

Tables follow [DATA_MODEL.md](DATA_MODEL.md), created per stage:

| Stage | Tables |
|---|---|
| 2 | `profile`, `preferences`, `device`, `schema_meta` (plus migration infrastructure) |
| 3 | (preferences expansion only; no new content tables expected) |
| 4 | `subject`, `topic`, `lesson`, `playlist`, `playlist_item`, `tag`, `tag_assignment`, `note` |
| 5 | `question`, `question_list`, `question_list_item`, `attempt`, `exam`, `exam_question`, `flashcard`, `flashcard_review` |
| 7 | `task`, `goal`, `study_session` |
| 8 | `daily_stats` (rebuildable cache), `achievement_unlock` |
| 6, 10, 11 | No new core tables expected (AI provenance columns exist from Stage 5; theme choice is a preference) |

Conventions (**Proposed**):

- Table names singular `snake_case`; columns `snake_case`; primary key `id TEXT`.
- Every user-data table has `created_at`, `updated_at`, `deleted_at`, `origin_device_id` (see [DATA_MODEL.md](DATA_MODEL.md)).
- JSON payloads (`question.payload`, `attempt.answer`, `exam.config`) stored as TEXT, validated by Zod on every read/write boundary. `CHECK (json_valid(payload))` constraints as a second line of defense.
- Booleans as INTEGER 0/1 with CHECK constraints. Enums as TEXT with CHECK constraints mirroring the Zod enums.
- Foreign keys on (`PRAGMA foreign_keys = ON` at every connection open — it is per-connection in SQLite).
- WAL journal mode (**Proposed**) for crash resilience and read/write concurrency; verify behavior on Expo SQLite and Tauri plugin in Stage 2.

## Indexes (planning level)

- Foreign-key indexes on every `*_id` column used in joins/filters.
- `topic(subject_id, parent_topic_id, sort_order)`, `lesson(topic_id, sort_order)`.
- `question(subject_id, topic_id, difficulty)`, `attempt(question_id, answered_at)`.
- `flashcard(due_at, state)` for the review queue; `flashcard_review(flashcard_id, reviewed_at)`.
- `task(status, due_at)`, `study_session(started_at)`, `exam(started_at)`.
- Partial indexes `WHERE deleted_at IS NULL` for hot list queries (**Proposed**, after measuring; not premature).
- Unique constraints: `tag(name)` among non-deleted rows (partial unique index), `playlist_item(playlist_id, lesson_id)`, `tag_assignment(tag_id, entity_type, entity_id)`.

## Global search (FTS) — Proposed

- SQLite FTS5 virtual table indexing subjects, topics, lessons, notes, questions (prompt), and flashcards (front/back), kept in sync by triggers or by repository writes inside the same transaction.
- Rationale: global search is a Stage 4 requirement; FTS5 is built into SQLite on both platforms, works offline, handles ranking. Diacritics-insensitive matching for pt-BR (`unicode61 remove_diacritics 2` tokenizer) is essential.
- Verify in Stage 2/4: FTS5 availability in Expo SQLite builds and Tauri SQLite; fallback is `LIKE` queries with normalized columns (worse ranking, acceptable degradation).

## Migrations

- Forward-only, numbered, append-only migration list in `packages/db`, applied in order, each in its own transaction, tracked by `PRAGMA user_version`.
- A migration, once shipped in any build the user installed, is immutable; fixes are new migrations.
- Before applying migrations on an existing database: automatic local backup copy of the DB file (**Proposed:** keep last pre-migration backup in private storage) so a failed migration is recoverable.
- Migrations must be tested against fixture databases from every previous schema version (see [QUALITY.md](QUALITY.md)).
- Downgrades are not supported; older app versions opening a newer database must fail with a clear, localized message instead of corrupting data.
- Schema version is independent from app version and `.studyprofile` format version; the profile manifest records all three.

## Transactions

Mandatory transaction boundaries:

- Profile import (merge or replace): all-or-nothing.
- Exam submission (attempts + exam status).
- Flashcard review (review record + card scheduling state).
- Playlist/list reordering.
- Cascade soft-deletes.
- Migration application (per migration).
- AI-generated content save (batch insert after preview).

## Integrity and maintenance

- `PRAGMA integrity_check` / `foreign_key_check` available in a diagnostics action (**Proposed:** settings → data → verify), and automatically after import.
- No hard deletes of user history except explicit full erase, which recreates a clean database.
- Database file location: private app storage only (Android app sandbox; Windows app data directory). Never on shared/external storage.
- The raw `.db` file is **not** the portability format — `.studyprofile` is (see [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md)). Copying DB files between platforms is unsupported even if it happens to work.
