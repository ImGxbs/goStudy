# Stage 4 Notes — Content Organization

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (checklist
below). Stages 1 and 3 were device-verified; the Stage 2
import/export device retest remains deferred by the user — this
stage extends the format's collections but does not change its
mechanics.

## What was built

- **Entities** (`packages/core`, Zod schemas): `Category`, `Subject`,
  `Topic` (self-referencing tree, flexible depth, UI flattens to 4
  levels), `Lesson` (aula/material: video/article/document/link/
  other, URL, description, duration, thumbnail, provider/providerRef,
  favorite, last-opened, completed), `Playlist` + `PlaylistItem`,
  `Tag` + `TagAssignment` (polymorphic: subject/topic/lesson/note/
  playlist), `Note` (optional subject/topic/lesson links, favorite).
  All carry UUIDv7 id, timestamps, soft-delete tombstone,
  `origin_device_id`, and `profile_id` (scoped to the active
  profile), consistent with Stage 2.
- **Schema migration v2** (`packages/db`): tables `category`,
  `subject`, `topic`, `lesson`, `playlist`, `playlist_item`, `tag`,
  `tag_assignment`, `note` with FKs, CHECKs, FK/filter indexes,
  partial unique indexes (live tag name per profile, playlist item,
  tag assignment). Forward-only, transactional, tested from a v1
  fixture with existing data.
- **Repositories**: typed raw-SQL (D5) generic entity repository +
  per-entity classes; CRUD, soft delete, favorites, recently
  opened, topic tree listing, tag lookup by normalized name.
- **Global search**: diacritics-insensitive via a normalized
  `search_text` column per searchable table (`normalizeSearchText`
  in core: NFD + strip combining marks + lowercase), AND semantics
  across terms, profile-scoped. **Deviation from DATABASE.md:**
  normalized-column LIKE instead of FTS5 — FTS5 availability in
  Expo SQLite builds is not guaranteed across SDKs, while
  normalized columns behave identically on Android, Windows, and
  node:sqlite tests. Ranking is simple; revisit FTS5 only if
  content volume makes LIKE scans measurable.
- **Video lessons (D10)**: manual link registration is the baseline
  and works with no key and offline. `parseLessonUrl` (core, no
  network) recognizes YouTube watch/shorts/embed/live/youtu.be
  URLs, extracts the video id and the standard thumbnail URL;
  other links stay generic manual links; non-http(s) rejected.
  Opening records `last_opened_at` (access history) and opens the
  original platform via `Linking`. No hosting/downloading.
  **BYOK discovery deferred:** official-API search would need a
  user key in SecureStore; rather than pull SecureStore in early,
  Stage 4 ships the manual baseline plus the provider fields
  (`provider`/`provider_ref`) the discovery port will fill. No
  embedded key anywhere.
- **`.studyprofile`**: format version stays **1** — Stage 4
  collections are additive files (`subjects.json`, `topics.json`,
  `lessons.json`, `playlists.json`, `playlist_items.json`,
  `tags.json`, `tag_assignments.json`, `notes.json`,
  `categories.json`) with per-file SHA-256 in the manifest.
  Readers treat them as optional, so Stage 2/3 files still import
  (tested with a hand-built legacy file); when the manifest lists a
  collection, presence + checksum are mandatory. Compact and full
  both carry Stage 4 content (per spec table). Merge/replace/dedup
  apply per collection (newer `updated_at` wins, tombstones
  propagate), one transaction, FK checks deferred inside it.
  Import preview counts the new collections.
- **Study tab is real** (`app/(tabs)/study.tsx` +
  `src/services/content-service.ts`): search, categories, subjects
  (create/rename/favorite/archive/delete), selected-subject topic
  tree (add topic/subtopic/delete), lessons/materials (create with
  kind + link, open, favorite, complete, delete, recently opened),
  playlists (create, select, add/remove lessons, delete), notes
  (create/favorite/delete), tags (create/delete, tag selected
  lesson), favorites-only filter, real counts. No-profile state
  routes to Profiles. Token components, fixed hierarchy, i18n
  pt-BR/en-US parity, no hardcoded strings/colors, font scale
  respected, ≥48dp targets.
- **Dashboard**: shows real content counts (subjects/lessons/notes)
  and Stage 4 as current. No invented statistics.

## Verification performed

- `pnpm run typecheck` — green, 6/6 packages.
- `pnpm run lint` — green, 6/6 (incl. no-hardcoded-UI-strings).
- `pnpm run test` — green, 6/6 packages, **59 tests**: core 12
  (incl. search normalization + YouTube URL parsing), db 14
  (migration v1→v2 fixture, content CRUD/tree/playlist/tags/notes,
  diacritics search profile-scoped, snapshot round-trip, merge
  dedup/newer-wins, replace), profile 14 (content round-trip plain
  + encrypted, preview counts, legacy Stage 2 file import),
  i18n 6 (parity over new keys), theme 5, mobile 8.
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`,
  minSdkVersion 29.
- `expo export --platform android` — succeeded (4.0 MB Hermes
  bundle).
- No new dependencies. No Git/EAS operations.

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: Study tab flows, topic tree
  indentation, opening a YouTube link in the original app,
  search feel with real content, and layout at large font scale
  need the device checklist below.
- BYOK video discovery is deferred (see above); manual links are
  the shipped baseline, as D10 allows.
- Lesson editing is create/delete/favorite/complete; full edit
  forms (rename lesson, move between topics, reorder) are not in
  this stage's UI. Sort order fields exist; drag-reorder does not.
- Note body is plain text stored as-is; Markdown rendering is not
  implemented (stored text is Markdown-compatible).
- Stage 2 import/export device retest remains deferred by the
  user; content collections now ride the same format.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go:

1. Open **Estudar**: counts line, search box, sections for
   categories/subjects/lessons/playlists/notes/tags. If no profile
   is active, it asks to create one first.
2. Create a category, then a subject (e.g. "Matemática") with the
   category selected. Select the subject, add a topic
   ("Funções") and a subtopic ("Função quadrática").
3. Add a lesson with a YouTube link: it shows as Vídeo · YouTube.
   Tap **Abrir**: opens in YouTube/browser; back in the app it
   appears under "Abertas recentemente".
4. Favorite the lesson, mark it completed, toggle "Só favoritos".
5. Search `matematica` (no accent): finds the subject. Search
   `funcao quadratica`: finds the subtopic.
6. Create a playlist, select it, add the lesson to it, remove it.
7. Create a note and a tag; select the lesson and tag it; the tag
   name shows on the lesson card.
8. Close and reopen the app: everything persists. Dashboard shows
   the real counts and Stage 4 as current.
