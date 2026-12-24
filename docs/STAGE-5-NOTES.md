# Stage 5 Notes — Learning System

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (checklist
below). Stage 4 was device-verified on 2026-12-21. The Stage 2
import/export device retest remains deferred by the user — this
stage extends the format's collections but does not change its
mechanics. No AI (Stage 6), planning (Stage 7), or gamification
(Stage 8) was built.

## What was built

- **Domain** (`packages/core/src/learning.ts`): `Question` as a
  discriminated union over five types — `multiple_choice`,
  `true_false`, `essay`, `matching`, `fill_blank` — each with a
  validated payload (options+correctIndex; correct boolean; expected
  answer + optional rubric; unique left/right pairs; `___` text with
  accepted answers per blank, alternatives allowed). `gradeAnswer` /
  `resolveGrade` correct per type: exact for MC/TF, partial credit
  for matching/fill-blank (fill-blank comparison is diacritics- and
  case-insensitive, trailing punctuation ignored), essay never
  auto-graded — the student's self-assessment (`selfScore`/
  `selfCorrect`) is the grade. Also `QuestionList`/`QuestionListItem`,
  append-only `Attempt`, `Exam`/`ExamQuestion` with `ExamConfig`
  (subject/topic/difficulty/type/list filters, count, time limit,
  shuffle), `Flashcard` + `FlashcardReview`. All entities carry
  UUIDv7 id, timestamps, soft-delete tombstone, `origin_device_id`,
  and `profile_id`, consistent with Stages 2/4. `source`
  (`manual`/`ai`/`imported`) and `ai_provider`/`ai_model` fields are
  ready for Stage 6; everything created now is `manual`.
- **Schema migration v3** (`packages/db/src/learning.ts`): tables
  `question`, `question_list`, `question_list_item`, `attempt`,
  `exam`, `exam_question`, `flashcard`, `flashcard_review` with FKs,
  CHECKs, filter/due/history indexes, a partial unique index for
  live list items, and normalized `search_text` on questions, lists,
  and flashcards (same LIKE approach as Stage 4). Forward-only,
  transactional, tested from earlier-version fixtures.
- **Repositories + operations** (`packages/db`): typed raw-SQL (D5)
  repositories; `QuestionRepository.listFiltered`
  (subject/topic/difficulty/type/search), list add/remove
  (idempotent add, soft-delete remove), `recordAttempt` (grades via
  core and persists), exam selection/creation
  (`selectExamQuestions`/`createExam`, Fisher–Yates shuffle,
  throws when nothing matches), `recordExamAttempt` (re-answering
  before finishing relinks the slot; history stays append-only),
  `finishExam` (idempotent; unanswered/ungraded count as 0),
  `abandonExam`, `FlashcardRepository.dueQueue`/`countDue`,
  `reviewFlashcard` (scheduling + review record in one transaction),
  and initial statistics: `accuracyStats`, `accuracyBySubject`,
  `mostMissedQuestions`, `learningStats`.
- **`.studyprofile`**: format version stays **1** — Stage 5
  collections are additive files (`questions.json`,
  `question_lists.json`, `question_list_items.json`,
  `attempts.json`, `exams.json`, `exam_questions.json`,
  `flashcards.json`, `flashcard_reviews.json`) with per-file SHA-256
  in the manifest. Readers treat them as optional, so Stage 2/3/4
  files still import (tested). **Compact** exports carry questions,
  lists, and flashcards with their scheduling state, and strip
  history (attempts, exams, exam questions, flashcard reviews);
  **full** backups carry everything. Merge/replace/dedup apply per
  collection (newer `updated_at` wins, tombstones propagate), one
  transaction. Import preview counts the new collections.
- **Practice tab is real** (`app/(tabs)/practice.tsx` +
  `src/services/learning-service.ts` +
  `src/components/learning/*`): stats header (questions answered,
  accuracy, flashcards due, exams finished + average score, bank
  counts, reviews today — real data, honest empty states); question
  bank with subject/topic/difficulty/type/search filters,
  most-missed list, manual creation for all five types (MC options
  with correct marking, TF, essay expected answer + rubric, matching
  pairs, fill-blank `___` text with per-blank answers and `;`
  alternatives), subject/topic pickers from Stage 4 data, delete;
  custom lists (create/select/delete, add/remove questions, members
  listed); solve flow per type (shared answer-input component) →
  correction result + gabarito/explanation → attempt recorded,
  repeat allowed, previous attempts listed, essay reveal +
  self-assess; mock exams (name, subject/difficulty/list filters,
  count, optional time limit in minutes; one question at a time with
  numbered jump buttons, answers saved on navigation, countdown
  timer with auto-finish at the limit, finish → score + per-question
  review with gabaritos, history with resume/abandon/review, weak
  subjects from `accuracyBySubject`); flashcards (create with
  subject/topic, list with state/due date/lapses/ease and
  difficult-card indication, review session over the due queue:
  front → reveal → again/hard/good/easy with interval preview
  labels; "again" cards return at the end of the session). The same
  answer-input component serves solve and exams. No-profile state
  routes to Profiles; no-subject state points to the Study tab.
  Token components, fixed hierarchy, i18n pt-BR/en-US parity (~160
  new `practice.*` keys plus dashboard keys), no hardcoded
  strings/colors (lint-enforced), font scale respected, ≥48dp
  targets, accessibility labels/state on interactive elements.
- **Dashboard**: real learning counts (flashcards due · questions
  answered), Stage 4 shown done, Stage 5 current, quick link to
  Practice.

## Spaced repetition choice (D9): SM-2 variant

FSRS was evaluated and **not** adopted in this stage: a correct FSRS
needs its full parameter set and retrievability model, and its
parameter optimization needs review history this app does not have
yet. An **SM-2 variant** is implemented in core
(`scheduleFlashcard`/`previewSchedule`/`initialScheduling`), pure
and deterministic (no fuzz, no overdue bonus). The schema reserves
nullable `stability`/`difficulty_state` fields so a later FSRS
migration can populate them without a format break; the SM-2 review
history (grade + intervals + ease) is exactly the input an FSRS
migration/optimizer would consume.

Scheduling behavior, exactly:

- Grades map to SM-2 quality: again=1, hard=3, good=4, easy=5.
  `again` is a lapse/failure; the rest pass. New cards are due
  immediately, ease starts at 2.5.
- Ease is clamped to [1.3, 2.8] and updated with the classic SM-2
  formula `EF += 0.1 − (5−q)·(0.08 + (5−q)·0.02)` (again −0.54,
  hard −0.14, good ±0, easy +0.10) — but only when the card was in
  `review` state, so learning steps cannot drive a new card into
  "ease hell" before it graduates.
- Failure (`again`): repetitions reset to 0, interval 0, due again
  in 10 minutes. State: new→learning, learning→learning,
  review→relearning (`lapses` increments only here),
  relearning→relearning.
- Pass: repetitions increments, state becomes `review`. Interval by
  new repetition count: 1st pass → 1 day (4 days if graded `easy`,
  the graduating bonus), 2nd pass → 6 days, later passes → previous
  interval grown by a grade factor, rounded to whole days, minimum
  1: hard ×1.2, good ×ease, easy ×ease×1.3 (ease after this review's
  update). After a lapse, relearning restarts the 1d → 6d →
  ease-multiplied progression.
- `dueAt` is `now + interval` exactly (time of day preserved);
  `lastReviewedAt` is `now`. Difficult cards in the UI are those
  with ≥2 lapses or ease ≤ 1.6 (never new cards).

## Verification performed

- `pnpm run typecheck` — green, 6/6 packages.
- `pnpm run lint` — green, 6/6 (incl. no-hardcoded-UI-strings).
- `pnpm run test` — green, 6/6 packages, **103 tests**: core 27
  (correction per type, SM-2 scheduling/preview), db 23 (migration
  v3, repositories, exam lifecycle, due queue, statistics, snapshot
  round-trip), profile 19 (learning collections round-trip plain +
  encrypted, compact strips history / full carries it, legacy
  import), i18n 6 (parity over the new keys), theme 5, mobile 23
  (incl. 15 new `learning-logic` tests: exam timer/clock parsing,
  interval labels, difficult-card rule, fill-blank parsing, matching
  shuffle/assignment, answer-draft conversion/resume).
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`.
- `expo export --platform android` — succeeded (4.2 MB Hermes
  bundle, 1377 modules).
- No new dependencies. No Git/EAS operations.

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: Practice tab flows, exam timer
  feel/auto-finish, flashcard review session, and layout at large
  font scale need the device checklist below.
- **Tag assignments do not cover questions/flashcards yet**:
  `TaggableEntityType` is still subject/topic/lesson/note/playlist
  (Stage 4). Tagging questions/flashcards needs a schema/format
  extension; it was not silently widened in this stage.
- Question/flashcard **editing** is create/delete only (no edit
  form); sort order fields exist, drag-reorder does not. The bank
  loads all questions and filters in memory (the service also
  exposes the repository's filtered query); revisit if banks grow
  to thousands.
- Exam answers save on navigation/finish; an essay answer that was
  written but not self-assessed when time expires (or the app is
  closed mid-exam before navigating) is not recorded and counts as
  unanswered. In-progress exams can be resumed from history;
  recorded answers are restored.
- Weak-subject names come from active subjects; a subject archived
  after being answered shows its id there until unarchived.
- Statistics are the Stage 5 initial set; full performance
  intelligence, recommendations, and gamification are Stage 8.
- Stage 2 import/export device retest remains deferred by the user;
  learning collections now ride the same format.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go.
You need at least one subject (aba **Estudar**) — e.g. "Matemática"
with a topic.

1. Open **Praticar**: stats header (zeros/empty state at first),
   sections for banco de questões, questões que você mais erra,
   listas, simulados, flashcards.
2. **Nova questão** → Múltipla escolha: pick the subject, write the
   prompt, fill the alternatives, mark the correct one, save. It
   appears in the bank; try the subject/difficulty/type filters and
   search without accents.
3. **Resolver** it and answer **right**: "Correto!", gabarito +
   explanation, attempt recorded. **Tentar de novo** and answer
   **wrong**: "Incorreto.", and it shows up under "Questões que você
   mais erra" with the miss count. Previous attempts are listed in
   the solve panel.
4. Create a **Dissertativa** question with an expected answer,
   resolve it, write an answer, **Ver resposta esperada**, then
   **Acertei** (repeat with **Errei** if you like).
5. Create an **Associação** question (3 pairs) and resolve it —
   match each item to its pair; try one wrong match to see partial
   credit. Create a **Completar lacunas** question using `___` in
   the text (e.g. "A capital do Brasil é ___."), resolve it typing
   the answer without accents — it should still count as correct.
   Also try a **Verdadeiro ou falso** question.
6. Create a **lista**, select it, add two questions from the bank,
   check the members, remove one.
7. **Simulados**: create one with a name, count 3, and a short time
   limit (1 minute) to see the countdown; answer questions with
   Próxima/Anterior and the numbered buttons; let the time expire
   (or Finalizar) and check the score, answered count, and
   per-question review with gabaritos. It appears in the history;
   **Ver resultado** reopens the review. "Disciplinas para reforçar"
   shows your accuracy per subject.
8. **Flashcards**: create one (front/back, subject). The due count
   in the stats header and on the dashboard goes up. **Revisar
   vencidos**: front shows, **Mostrar resposta**, grade each button
   shows its interval (De novo · 10 min, Bom · 1 d, Fácil · 4 d for
   a new card). Grade **Bom**: the card leaves the due queue and the
   list shows its state/next due date. Create another and grade
   **De novo**: it returns at the end of the session.
9. Check the stats header updated (answered, accuracy, due,
   exams finished + average, reviews today) and the dashboard
   learning counts + Stage 5 as current.
10. Close and reopen the app: questions, attempts, exam history,
    flashcards, and scheduling all persist. Switch language to
    English in Configurações and confirm the Practice tab is fully
    translated.
