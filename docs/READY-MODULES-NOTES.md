# Ready-made modules — notes

Implemented 2026-12-21 at Gabriel's explicit direction: modules
must come ready-made with lessons, questions and flashcards; the
user only chooses to add or not; nobody should review/confirm
content item by item; and question answers must never be visible
before the user answers. Stage 8 was not touched.

## Auto-populate pipeline

Adding a catalog track, subject, or selected modules now:

1. Creates/merges the Subject/Topic structure (dedup, as before).
2. Automatically populates each module, sequentially, with a
   progress indicator ("Preparando módulo… buscando aulas /
   questões / gerando flashcards"). No preview, no confirmation.
3. Reports ready vs partial with real counts. Partial modules are
   finished later with **Completar módulos** (catalog home, subject
   detail, module home, suggestion card), which only fills what is
   missing. Modules added before this change are completed the
   same way.

Per module, in order:

- **Lessons** — keyless YouTube search (InnerTube chain with
  community-instance fallback; official BYOK if the user selected
  it), query `"<subject> <module> aula"`, 15 candidates fetched,
  quality-filtered (below), top **4** saved as normal Lessons in
  the module topic.
- **Questions** — ENEM (official INEP questions via ENEM API) when
  the catalog subject maps to an ENEM area: exact module phrase,
  then a significant token, then the discipline block; year varies
  per module so modules don't draw the same block. AI generation
  (keyless default provider) only when ENEM produced nothing or
  the subject has no ENEM mapping. Cap **5** per module.
- **Flashcards** — keyless AI generation, validated by the same
  Zod gate as manual generation. Cap **6** per module.

### Caps and rate-limit behavior

Keyless AI allows roughly one generation per ~45s per IP, so one
add/complete run performs at most **2 AI calls** and populates at
most **8 modules** with lessons/questions; the rest stay partial
(structure present, content pending) for the next
"Completar módulos". ENEM questions don't consume AI budget, so
ENEM-mapped subjects fill questions for all 8 modules; flashcards
typically land on the first modules of a run and complete over
subsequent runs. Every part is best-effort: a network/rate-limit
failure marks that part missing and the pipeline moves on — the
module is always studyable with what arrived.

### Quality filters (no user review, so code reviews)

Lessons (`filterLessonsForModule`, unit-tested):

- Rejects compilations, lives, shorts, marathons, full-course
  dumps, playlists, podcasts, trailers, lyric videos (title
  patterns, diacritics-insensitive).
- Duration sanity when known: 3min–2h30; 8–45min preferred.
- Relevance: title must match module or subtopic tokens
  (diacritics-insensitive); subject-only matches are too vague.
- Dedup by video id and normalized title, against the module's
  existing lessons too.
- Ranking: module relevance > subtopic > subject, duration sweet
  spot, thumbnail presence.

Questions/flashcards: existing Zod validation gate (invalid AI
items rejected, never saved), dedup by normalized prompt/front
against existing module content, caps above, AI questions ordered
easy→hard. Provenance preserved (ENEM attribution/license, AI
provider/model) exactly as in the manual flows.

### Status persistence

Per-module status (`preparing` / `ready` / `partial` + counts) is
stored device-locally in `schema_meta`
(`module_prep_<profileId>`, never exported; the content itself
travels in `.studyprofile` as normal entities). Status is written
before and after each module, so leaving the screen or killing
the app mid-run leaves a truthful partial state ("preparing" is
read back as partial). No schema or format change.

### Undo

Deleting a subject or a module/topic now cascade-soft-deletes its
topics/subtopics, lessons, questions and flashcards (tombstones,
one transaction), so removing a ready-made module removes its
auto-added content and merges propagate the removal.

## Module study home

In Estudar → subject, each module is a study home: lessons in
order with open + mark-completed, progress bar (lesson completion
weighted with practice presence), counts, **Praticar questões**
(deep-links to the bank pre-filtered to the module), **Revisar
flashcards** with due count, preparation status, **Completar
módulo** when partial, and a next-module suggestion **by
progress** (first module whose lessons aren't all completed). The
Praticar/Planejamento suggestion card uses the same
progress-based next module and links into its ready content.

## Answer-hiding audit

Answers are hidden everywhere before the user answers:

- **Question import preview (ENEM/OpenTDB)** — options render
  plain with no correct marking; gabarito + explanation editor sit
  behind a "Mostrar gabarito (spoiler)" toggle, default off.
- **AI generation preview** — multiple-choice options plain;
  answer key + explanation, and flashcard backs, behind the same
  spoiler toggle, default off.
- **Flashcard list** — backs hidden until explicitly revealed per
  card (review session reveal unchanged).
- **Question bank list/detail** — prompt + meta only; the gabarito
  (`AnswerKeyView`) renders only after an attempt is graded, and
  exam review only after finishing. Verified, unchanged.
- **Manual question creation** — the author marks the correct
  option; that is authoring, not a preview leak.
- **AI explanation kind** — the user explicitly asked for an
  explanation of a target; showing it is the feature.

Catalog add has no preview at all, so nothing can leak there.

## Privacy

One plain line in the catalog add UI: adding sends the subject
and module name to the free lesson/question/AI sources to build
the content. Nothing from the profile (history, answers, notes)
is sent. Keys remain optional BYOK in SecureStore, never exported.

## Verification

- Typecheck 8/8, lint 8/8 (incl. no-hardcoded-strings; allowlist
  extended only with icon identifiers).
- **241 tests green** (230 before + 11 new): lesson quality
  filter (rejections, relevance, dedup, caps), pipeline with
  mocked discovery/AI/ENEM (ready path, partial failure, AI-call
  budget, already-present skip, per-run module cap), answer-hiding
  preview logic, module progress + next-by-progress.
- `expo config` SDK 58.0.0 / `app.studyplatform`;
  `expo export --platform android` succeeded (5.3 MB Hermes
  bundle). No schema/format change; no new dependencies.

## Limits

- Not device-verified yet. A whole-track add populates the first
  8 modules and up to 2 AI calls; the rest complete over
  "Completar módulos" runs — deliberate rate-limit behavior, but
  it means a fresh track is not 100% filled in one tap.
- Flashcards depend on the keyless AI budget; ENEM questions may
  fall back to discipline-level (not module-specific) when no
  keyword matches in the fetched block.
- Lesson quality is heuristic (title/duration signals only; no
  view counts in keyless results) — better than unfiltered, not a
  human curator. Manual discovery/AI/import flows remain as
  advanced options.
- Module status is device-local; importing a profile on another
  device shows content without status until completed there.

## Device checklist (S24+, Expo Go, no keys)

1. Catálogo → ENEM → Matemática → adicionar matéria: progress
   shows, no preview/confirmation; summary reports
   aulas/questões/flashcards; module rows show status + counts.
2. Estudar → Matemática: module homes with lessons in order,
   progress bars, counts; open a lesson, mark completed, progress
   moves; next-module suggestion follows progress.
3. Praticar questões from a module: bank opens pre-filtered;
   answer a question — gabarito appears only after answering.
4. Buscar questões (manual) and Gerar com IA: previews show
   options with NO correct marking; spoiler toggle reveals.
5. Flashcards list: backs hidden until revealed; review session
   unchanged.
6. Adicionar trilha inteira: first modules ready, rest partial;
   "Completar módulos" fills more each run; kill the app mid-add
   and reopen — status is truthful partial, nothing corrupted.
7. Apagar um módulo/matéria: its lessons/questions/flashcards go
   with it. Export `.studyprofile`: content travels, status does
   not need to.

## Addendum — question images render inline (2026-12-21)

Device bug: ENEM question images showed as raw links. Root cause:
the ENEM adapter stripped markdown image syntax down to a bare URL
in the prompt, and every surface rendered prompts as plain text.

Fix: a `RichText` renderer (`apps/mobile/src/components/rich-text.tsx`
+ pure parser in `src/services/rich-text-logic.ts`) parses markdown
images and bare image URLs — so already-saved questions display
correctly with no data migration — and renders images inline with
measured aspect ratio, loading placeholder, and a tappable
open-link fallback when offline/broken. Applied to: solve flow,
question bank cards, exam taking + review, answer key/explanation,
matching/fill-blank bodies, MC options (selectable rows), import
preview (answers still hidden), AI preview, and flashcard
front/back (list + review). List rows and confirmations use
plain text with image references removed.

Future ENEM imports keep markdown image syntax, append exam files
not embedded in the context, and store alternative files as
markdown images in the option text — structured enough, no schema
or `.studyprofile` format change. Images remain remote (RN Image
cache); offline shows the fallback, never raw URLs in the reading
flow. Parser unit tests cover markdown, bare URLs, multiple
images, image-only options, malformed markdown, and non-image
URLs staying as text.

## Addendum — school-style math rendering (2026-12-21)

Gabriel's direction: equation numbers/symbols must look like school
notation, not text adaptations. `RichText` gained a math layer
(pure parser `src/services/math-logic.ts` + native renderer in
`rich-text.tsx`, no WebView/KaTeX): stacked fractions with horizontal
bar, raised exponents, lowered subscripts, radical with overline
(and index), Greek letters, ≤ ≥ ≠ ± × ÷ · ∞ °, arrows, sets/intervals
basics, absolute-value bars. Math glyphs render in Android "serif"
(Noto Serif — Greek/math coverage, textbook italic variables) with
per-glyph system fallback; no bundled font needed in Expo Go.

Parser handles LaTeX inline ($...$, \(...\), \frac, \sqrt, ^, _,
\pi...), plain adaptations (x^2, x^(n+1), x_1, sqrt(...), a/b,
<=, >=, !=, +-, 2*3, 2pi) and already-unicode math (x², H₂O, √2).
Conservative non-mangling, unit-tested: prose, dates (21/12/2026,
"dia 21/12"), URLs, file paths and snake_case identifiers pass
through untouched; a bare d/m in prose without math context stays
prose. Applied everywhere RichText is used (solve, bank, exam +
review, previews with answers still hidden, flashcards, options).
Math segments carry a spoken-form accessibility label in pt-BR/en-US
("x ao quadrado", "raiz quadrada de 2", "um meio"). AI prompts now
request LaTeX inline math so generated content arrives renderable;
ENEM content is preserved as-is and parsed at render time, so
already-saved questions display correctly with no migration.
