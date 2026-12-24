# Refinement 2 Slice A — section state, edit, annotation, filters, tags, motion persistence

Implemented 2026-12-22 after Gabriel authorized Refinement 2.
Scope: [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md) R2.8, R2.10,
R2.12, R2.14, R2.18, R2.20 only. No other R2 items, no parked
items, no themes. The decluttered 4-tab structure
(Início / Estudar / Praticar / Progresso) is preserved; no new tab
and no Home shortcut grid. Automation-first, answers hidden
pre-attempt, keyless/no paywall and offline-first are unchanged.

## What shipped, item by item

1. **Preserve section state (R2.8)** — a bounded session store
   (`src/store/section-state-logic.ts`: LRU cap 120 entries, 30 min
   TTL from last write) + `usePreservedState` hook. The `Screen`
   shell saves/restores scroll offset per tab+section (restored
   without animation once content is tall enough). Filters, search
   text and in-progress drafts survive tab/section switches in:
   question bank (all filters, list draft/selection, open
   form/edit/solve), question form draft (keyed per question/new,
   cleared after a successful save), flashcards (draft, tag
   filter, editing), exam setup, lesson/question discovery
   (filters, candidates, selection, spoiler reveals, offset),
   catalog search, practice mode setup, essay draft, error
   notebook expansion. Session-only by design: persisted data is
   unchanged and an app restart starts fresh (R1.2 resume is the
   durable counterpart).
2. **Edit question/flashcard (R2.10)** — full edit in the bank
   (statement, options/answer, type, subject/topic, difficulty,
   explanation) and flashcards (front/back, subject/topic), same
   id: attempt history, bookmarks, notes, tags, list membership,
   SM-2 scheduling and review history are preserved. Provenance
   (source/provider/license/metadata) is carried over untouched;
   the attribution block cannot be edited away (re-appended on
   save); edited official questions show a "Cópia editada" chip
   next to the retained banca/origin chip. Exam slots now freeze a
   `questionSnapshot` at creation, so editing or deleting a bank
   question never rewrites exam history/review or the meaning of
   recorded answers (pre-v6 exams fall back to the live question).
3. **Question annotation + bookmarks (R2.12)** — bookmark any
   question and attach a personal note from the bank, solve panel,
   practice runners/modes (including simulado), result review,
   exam review and the error notebook. The note renders only
   post-answer or behind an explicit tap in the bank, so it can
   never reveal an answer early. Bank filters by bookmarked;
   bookmark/note export in `.studyprofile` (compact and full).
4. **Gran-style filters remainder (R2.14)** — bank filters beyond
   banca/year/subject: órgão/cargo/área rows appear only where
   metadata actually exists in the local bank (structured fields
   populated on save from the expanded bank banca/year/area and
   ENEM year/area; legacy expanded questions fall back to the
   attribution line; órgão/cargo stay empty until a source
   declares them — never invented), difficulty, answered/
   unanswered/wrong state (derived from attempts), bookmarked,
   has-commentary (explanation beyond provenance lines; R2.13
   widens this later), and tag. Filters combine with AND
   semantics; an empty result names the exact filter that emptied
   it and offers one-tap clear.
5. **Tags on questions/flashcards (R2.18)** — `tag_assignment`
   entity types extended additively (migration v6 rebuild copies
   every existing assignment verbatim). Tag editor on question and
   flashcard cards (comma-separated, find-or-create by normalized
   name, removals soft-delete so they merge), filter bank and
   flashcards by tag, export/import keeps tags.
6. **Persist motion/haptics toggles (R2.20)** — reduced-motion and
   haptics settings now dual-write like other settings: device
   `schema_meta` fallback + active profile preferences (exported),
   profile wins per key, invalid values fall through to defaults.
   System reduced-motion still overrides (OR semantics in
   `useReducedMotion`).

## Schema / format (additive only)

- **Migration v6** (`packages/db/src/refinement2a.ts`): question
  columns `bookmarked`, `personal_note`, `edited_at`, `banca`,
  `exam_year`, `orgao`, `cargo`, `area` (nullable/defaulted) +
  indexes; `exam_question.question_snapshot` (nullable JSON);
  `tag_assignment` rebuild widening the entity_type CHECK to
  include `question`/`flashcard`, preserving all rows. Tested
  from a v5 fixture with live data.
- **Core schemas**: new question fields and exam snapshot carry
  defaults, so older `.studyprofile` files import unchanged;
  older apps strip the unknown fields. `TaggableEntityType`
  extended; preference keys `reduceMotion`/`hapticsEnabled` added.
- **`.studyprofile` format v1 unchanged**: bookmark/note/metadata
  ride in `questions.json`, tags in `tag_assignments.json`,
  snapshots in `exam_questions.json` (full backups), motion
  preferences in `profile.json`. Round-trip + legacy-file tests.

## Honest limits

- Órgão/cargo filters exist but stay hidden until a source
  declares that metadata; no current keyless source does
  (concursos civis coverage remains absent upstream).
- Has-commentary is explanation presence only until R2.13.
- Section state is session-only (30 min TTL, LRU-capped); it does
  not survive an app restart, by design.
- Editing a question's type keeps old attempts as recorded
  history; they are never re-graded.
- Not device-verified yet: checklist below.

## Device checklist (Galaxy S24+, Expo Go)

1. Praticar → Ferramentas → Banco de questões: set banca + estado
   filters and a search term, scroll down, switch tab and section,
   return — filters, search and scroll are intact. Combine filters
   until empty — the message names the filter that emptied it.
2. Bookmark a question, add a note (bank: note only after tapping
   "Ver minha anotação"); filter "Só marcadas"; answer it wrong in
   Praticar and see bookmark + note in Caderno de erros.
3. Edit an official (FUVEST/ENEM) question's statement/options —
   it gains the "Cópia editada" chip, attribution stays, and an
   earlier simulado review still shows the original question.
4. Edit a flashcard's front/back — due date/state unchanged.
5. Tag a question and a flashcard; filter both lists by the tag;
   export/import the profile and confirm bookmark, note and tags
   survive.
6. Configurações → Movimento e vibração: turn both off, kill the
   app, reopen — settings retained; enable system reduced motion
   and confirm animations still reduce.
