# Refinement 2 — Slice D notes (R2.5, R2.6, R2.7, R2.16, R2.17, R2.19)

Final Refinement 2 slice, authorized by Gabriel. Scope is exactly the six
items below; no other R2/parked items, no themes, no new tab (the 4-tab
declutter stands), no Git/EAS/APK/dev-server/zip work.

## Dependency verdicts (no new dependencies)

Everything ships on packages already installed and bundled in Expo Go
SDK 58 (versions match `expo/bundledNativeModules.json`):

- `expo-file-system ~58.0.18` — SDK 58 `Directory.pickDirectoryAsync()`
  is the Android Storage Access Framework folder picker; files are
  created/listed/deleted inside the user-chosen folder only.
- `expo-sharing ~58.0.24` — share sheet for the shared-module file.
- `expo-document-picker ~58.0.5` — existing import picker (unchanged).
- `expo-notifications ~58.1.12` — existing best-effort local reminders.
- No FSRS/search library: FSRS-5 formulas and the SQL search are
  implemented in-repo (core/db), keeping the offline-first, auditable
  posture and zero new supply-chain surface.

## Schema / format (additive only)

- **DB migration v7** (`packages/db/src/refinement2d.ts`): `task`
  gains `recurrence_json`, `series_id`, `occurrence_key` (+ series and
  unique-live-occurrence indexes); `lesson` gains
  `metadata_refreshed_at` (+ staleness index); `search_text` indexes on
  subject/topic/lesson/note/question/flashcard/task. v6 databases
  upgrade in place (tested); nothing is dropped or rewritten.
- **`.studyprofile` format stays v1.** The manifest gains an optional
  `share: { kind: "module", subjectName, topicName }` marker. Older
  files lack it; older apps strip/ignore it. Task recurrence/series
  fields and lesson `metadataRefreshedAt` default on import, so older
  backups still load. The scheduling preference (algorithm + FSRS
  retention) is a new portable preference key; backup folder/config is
  device-local (SAF URIs do not travel) and the backup password lives
  only in SecureStore.

## R2.5 Automatic local backup + stale reminder

- Settings → Dados e backup: choose a folder (SAF), enable/disable,
  interval (1/3/7/14/30 days), retention (keep last 3/5/10/20),
  "backup now", optional encryption reusing Stage 2 (AES-256-GCM +
  Argon2id, password in SecureStore), restore entry point to the
  existing Profiles import. Full `.studyprofile` backups named
  `gostudy-backup-YYYYMMDD-HHmmss.studyprofile`; retention deletes
  only files matching that exact pattern.
- **Foreground-only, stated in the UI**: Expo Go cannot guarantee
  closed-app background work, so a due backup runs once when the app
  opens/returns to foreground. No silent upload/cloud ever; the file
  goes only to the folder the user picked.
- Gentle stale reminder on Home (once, dismissible for 30 days) when
  the profile has data and no backup is recent; deep-links to the
  backup settings.

## R2.6 Global search

- One search over subjects, modules/topics, lessons, notes, questions,
  flashcards and tasks; diacritics-insensitive AND-term matching over
  normalized `search_text`, grouped results with per-group paging
  ("show more") and deep links. Discreet entry on Home and in Estudar;
  no new tab. Fully local.
- **Answers can never leak**: the question query selects only
  id/prompt/subject/topic/difficulty/banca/year — payload, explanation
  and personal notes never leave SQLite. Flashcards match and display
  the front only; a term that exists only on the back returns nothing
  (both covered by tests). Task series appear once (overrides hidden).
- Honest index note: substring `LIKE %term%` cannot use a B-tree for
  the term itself; the profile/deleted index prefix plus SQL
  `LIMIT/OFFSET` paging keep it off in-memory full-bank scans.

## R2.7 Share subject/module

- "Compartilhar matéria/módulo" on the subject and module screens
  exports a `.studyprofile` subset (topics + descendants, lessons,
  questions, flashcards, tags) and opens the system share sheet.
  Sender profile, preferences, notes, attempts, reviews and sessions
  are excluded; personal state (favorites, completion, bookmarks,
  personal notes, flashcard scheduling) is stripped at export and
  again at import. Official attribution (banca/year) and AI provenance
  labels travel verbatim.
- Import (Profiles → import) detects the share marker before the
  normal profile flow, previews counts + provenance chips (no answers
  shown), and merges into the active profile with content dedup
  (subject/topic path, lesson providerRef/URL, question statement,
  flashcard front+back, tags), fresh ids, and a 10,000-entity safety
  cap. All existing malicious-file validation is reused (ZIP entry
  allowlist, size caps, checksums, schema validation).

## R2.16 Agenda recurrence

- Daily / weekly (weekday chips) / custom (every N days/weeks) rules
  with optional end date or occurrence count, edited in the task form.
  The series master stores the rule; occurrences expand virtually on
  local date keys (DST-safe: same wall-clock time across transitions,
  tested for America/New_York spring-forward). Completing/editing one
  occurrence materializes an override; deleting one adds an exception;
  edit/delete prompts ask "esta ocorrência ou a série?". Plain
  recurring tasks complete their next pending occurrence from the
  list. The R1.7 reverse schedule now also creates a weekly Sunday
  review series until the exam date.
- Notifications stay best-effort: upcoming occurrences (14-day
  horizon, cap 20, deterministic ids) are resynced with the existing
  reminder flow; Samsung battery limits can still delay them.

## R2.17 FSRS migration

- FSRS-5 with the published default parameters, implemented in core;
  the reserved `stability`/`difficultyState` columns are now used.
  Retention target setting (80/85/90/95%) in Settings and on the
  flashcards screen; interval previews on the grade buttons follow
  the active algorithm. Match-game wrong pairs, guided sessions, the
  review queue and error-return flashcards all grade through the same
  path, so they inherit FSRS automatically.
- Migration is one-way with a backup-first prompt: review history is
  replayed through FSRS (interval/ease-derived fallback when there is
  no history; new cards initialize on first grade). Due dates and
  intervals do not move. The whole deck is validated before any write;
  on failure nothing is written and SM-2 stays active. No per-user
  parameter optimizer (defaults only) — stated honestly.

## R2.19 YouTube 30-day metadata auto-refresh

- On app open/foreground (once per session, budget 20 lessons,
  oldest first, silent offline) stored YouTube lessons older than
  30 days get title/duration/thumbnail refreshed — metadata only, no
  playback/download. Keyless first (YouTube oEmbed identification
  re-check; community Invidious/Piped instances only as fallback for
  duration), and the official `videos.list` batch is used only when
  the user already chose the BYOK source with their own key.
  Description (which may carry module-path metadata), progress and
  organization are never touched. A deleted/private video keeps its
  stored metadata and is stamped so it is not retried every session.
  Settings shows the last refresh summary and a manual refresh button.

## Verification

- Tests: **620 passed + 1 skipped** (live-network), up from 583 —
  37 new: core 13 (recurrence expansion/exceptions/count/until, FSRS
  scheduling/migration/validation), db 5 (v6→v7 upgrade, recurrence
  round-trip + unique occurrence, global search groups/diacritics/
  answer-hiding/back-only-term/paging, stale-lesson selection),
  profile 2 (share marker + Slice D fields round-trip), discovery 5
  (metadata parsers, keyless-first, unavailable, instance fallback,
  official batch), mobile 12 (backup due/reminder/retention, share
  build/import dedup + privacy stripping, occurrence expansion +
  DST, notifications horizon, FSRS settings, metadata merge).
- TypeScript clean (mobile + all packages), ESLint clean, Prettier
  applied to touched files, i18n parity (94 new keys per locale),
  Metro Android export bundles cleanly. No dev server, no APK/EAS.

## Honest limits / device checklist (Galaxy S24+, Expo Go)

Not device-verified yet. In order:

1. Settings → Dados e backup → choose folder → backup now; confirm
   the `.studyprofile` appears in the chosen folder; reopen the app
   after the interval to see the foreground backup; check retention
   pruning and (optionally) an encrypted backup + restore via Perfis.
2. Home search entry → search with/without accents; confirm grouped
   results, question statements only, flashcard fronts only, deep
   links land correctly.
3. Estudar → subject → share subject (and a single module) via the
   share sheet; import the file in Perfis; confirm counts, dedup on
   second import, attribution/AI labels, no personal notes/bookmarks.
4. Progresso → agenda: create a weekly recurring block; complete one
   occurrence; edit/delete with "esta ocorrência" vs "a série";
   confirm reminders arrive (best-effort) and times stay put.
5. Flashcards → migrate to FSRS (backup prompt first); grade cards
   and compare preview intervals; play the match game and miss a pair
   to confirm it reschedules under FSRS.
6. Leave a YouTube lesson >30 days (or use Settings manual refresh);
   confirm title/duration update silently, offline opening shows no
   error, and lesson progress/description are untouched.
