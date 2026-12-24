# Roadmap — Stages 0–12

Stages are independent, sequential, and explicitly authorized one at a time. A stage starts only after the previous stage's acceptance criteria pass and the user authorizes it. Scope below follows the product planning ([PRODUCT_PLAN.md](PRODUCT_PLAN.md)); acceptance criteria and out-of-scope lists are Stage 0 proposals to be confirmed at each stage gate.

## Stage 0 — Planning and documentation

**Status: complete — recommendations approved by the user on 2026-12-21 ([DECISIONS.md](DECISIONS.md)); D14 (app name/package id) remains to be chosen.**

- Objective: establish the full conceptual and technical base.
- Scope: complete scope definition; general architecture; repository organization; technology definition; preliminary data structure; database planning; i18n planning; theme system planning; AI planning; `.studyprofile` planning; risks/dependencies; quality criteria.
- Out of scope: any application code, repository scaffolding, Git operations.
- Acceptance: documentation set complete and internally consistent; open decisions listed with recommendations; user approves/changes/defers each decision; Stage 1 scope explicitly authorized before Stage 1 begins.
- Dependencies: none.

## Stage 1 — Technical foundation

**Status: implemented and device-verified on Galaxy S24+ (Expo Go SDK 58, 2026-12-21, all checklist items passed); first real build (EAS/local) still pending (see [STAGE-1-NOTES.md](STAGE-1-NOTES.md)).**

- Objective: initial Android app infrastructure.
- Scope: React Native/Expo environment; TypeScript; initial project structure; shared modules/packages organization; quality tooling; initial navigation; i18n structure; theme system foundation; test setup; Android build preparation.
- Out of scope: database content features, study modules, AI, settings beyond foundation needs.
- Acceptance: app builds and runs on Galaxy S24+; navigation shell with placeholder-free structure (real screens may be minimal but functional); pt-BR/en-US switching works; theme tokens applied; typecheck/lint/tests green; EAS/local build path proven at least once.
- Dependencies: Stage 0 decisions D1–D4, D11, D13–D15.

## Stage 2 — Database and profiles

**Status: implemented — typecheck/lint/tests and Android bundle green in the build environment; device verification (persistence, export/import round-trip, encryption timing) pending on Galaxy S24+ (see [STAGE-2-NOTES.md](STAGE-2-NOTES.md)).**

- Objective: local storage and portability.
- Scope: SQLite; initial table structure; relationships and indexes; migrations; data-access layer; transactions; export system; import system; `.studyprofile` format; full backup; file validation and integrity.
- Out of scope: content/learning features (their tables arrive with their stages, joining the format then).
- Acceptance: database persists across restarts; migrations tested from fixtures; compact export and full backup round-trip on device; import preview/merge/replace/dedup proven by tests; corrupted/wrong-password files rejected safely; encryption benchmarked on device if adopted (D8).
- Dependencies: Stage 1; decisions D5–D8.

## Stage 3 — Structure and navigation

**Status: implemented and device-verified on Galaxy S24+ (2026-12-21, user confirmed everything works; see [STAGE-3-NOTES.md](STAGE-3-NOTES.md)). Stage 2 import/export device retest remains deferred by the user.**

- Objective: main platform structure.
- Scope: main navigation; initial dashboard; screen structure; reusable components; settings system; database integration; initial visual patterns; language switching; preference persistence.
- Out of scope: content organization logic, learning features, full dashboard intelligence (Stage 8).
- Acceptance: navigable, coherent structure; settings (language, theme, font scale) persist and apply without restart; components follow tokens and fixed hierarchy; accessibility basics verified.
- Dependencies: Stages 1–2; D4 component approach.

## Stage 4 — Content organization

**Status: implemented and device-verified on Galaxy S24+ (2026-12-21, user confirmed; see [STAGE-4-NOTES.md](STAGE-4-NOTES.md)). Manual video links shipped as the D10 baseline; BYOK discovery shipped later in the pre-Stage 8 discovery step (see DISCOVERY-NOTES.md).**

- Objective: study material organization system.
- Scope: subjects; topics/subtopics; lessons; materials; playlists; favorites; notes; tags; categories; global search; video lesson registration/organization; official video-discovery API integration.
- Out of scope: exercises/flashcards (Stage 5); AI generation (Stage 6).
- Acceptance: full offline CRUD for organization entities; global search finds content with diacritics-insensitive matching; manual video links work with no API key; discovery (if BYOK adopted, D10) degrades gracefully offline/without key; new entities export/import correctly.
- Dependencies: Stage 3; D10.

## Stage 5 — Learning system

**Status: implemented and device-verified on Galaxy S24+ (2026-12-21; see [STAGE-5-NOTES.md](STAGE-5-NOTES.md)). Spaced repetition (D9) shipped as an SM-2 variant with FSRS fields reserved.**

- Objective: core learning tools.
- Scope: exercise bank; question types (multiple choice, true/false, essay, matching, fill-in-blank); solving and correction; answer keys/explanations; attempt history; mock exams; custom exams; flashcards; spaced repetition; review history; initial learning statistics.
- Out of scope: AI generation (Stage 6); planning/productivity (Stage 7); full performance intelligence (Stage 8).
- Acceptance: complete cycle study → practice → exam → review works offline; correction correct per question type; scheduling algorithm (D9) unit-tested; history persists and exports/imports.
- Dependencies: Stage 4; D9.

## Stage 6 — Online AI

**Status: implemented and device-verified on Galaxy S24+ (2026-12-21, AI generation confirmed; see [STAGE-6-NOTES.md](STAGE-6-NOTES.md)). Both Gemini and OpenRouter BYOK adapters shipped (D12); defaults `gemini-3.5-flash-lite` / `openrouter/free`, model configurable in-app.**

- Objective: AI-assisted content generation.
- Scope: provider architecture; own-key configuration; online provider integration; exercise generation; explanation generation; flashcard generation; subject/difficulty selection; response validation; preview and editing; error and usage-limit handling.
- Out of scope: local AI (Stage 11); any mandatory AI dependency; embedded keys.
- Acceptance: BYOK generation end-to-end with validation + preview/edit before save; invalid/quota/offline errors localized and recoverable; keys only in SecureStore, absent from exports/logs; app fully functional with no key configured.
- Dependencies: Stage 5 (content targets); D12.

## Stage 7 — Planning and productivity

**Status: implemented — typecheck/lint/tests and Android bundle green in the build environment; device verification pending on Galaxy S24+ (see [STAGE-7-NOTES.md](STAGE-7-NOTES.md)). One Task entity with optional time block serves agenda + tasks; recurrence deferred (documented). Local notifications only (push unavailable in Expo Go since SDK 53).**

- Objective: study routine organization.
- Scope: agenda; calendar; goals; task list; study planning; Pomodoro; timer; session records; reminders; notifications; productivity history.
- Out of scope: performance intelligence/gamification (Stage 8).
- Acceptance: planning entities CRUD offline; timer/session records correct across backgrounding and app restart; notifications best-effort verified on Galaxy S24+ with battery optimization; data exports/imports.
- Dependencies: Stage 3 (structure), Stage 5 data for session context.

## Online discovery/indexing (pre-Stage 8 step)

**Status: implemented 2026-12-21 at the user's request (learn a
subject, not only review it); device verification pending (see
[DISCOVERY-NOTES.md](DISCOVERY-NOTES.md)). D10 resolved.**

- Objective: make the app less manual — find lessons and questions
  online instead of registering everything by hand.
- Scope: YouTube lesson search via official Data API v3 with the
  user's own key (BYOK, SecureStore), preview/edit/select before
  saving as Lessons; question search from licensed sources (ENEM
  API — INEP public data, GPL-2.0 API; Open Trivia DB — CC BY-SA
  4.0, English) with preview/edit/select before saving into the
  question bank with attribution/license provenance; Home shortcuts
  + featured rotation; Settings card for the YouTube key.
- Out of scope: Stage 8 dashboard/gamification; scraping;
  embedded keys; schema/format changes (none needed).
- Acceptance: typed quota/auth/rate-limit/network errors localized;
  duplicates deselected; keys absent from exports/logs; app fully
  functional with no key/offline; tests mock all network.
- Dependencies: Stages 4–6 entities and BYOK pattern; D10.

## Keyless-by-default online (pre-Stage 8 step)

**Status: implemented 2026-12-21 at the user's request (no API-key
pasting; YouTube lesson search non-negotiable); device verification
pending (see [KEYLESS-NOTES.md](KEYLESS-NOTES.md)).**

- Objective: every online feature works with zero keys and no
  server; BYOK becomes optional advanced (own quota/quality).
- Scope: keyless YouTube lesson search — InnerTube search-only
  adapter (original implementation, N-Zik-inspired direction) with
  Invidious/Piped community-instance fallback (30 instances,
  live-verified ordering, last-good caching), official BYOK as
  selectable source; free keyless AI provider (Pollinations
  Classic) as default with strict validation/preview; Settings and
  copy reframed (keys optional); ENEM/OpenTDB already keyless.
- Out of scope: server/proxy; embedded keys; playback/stream
  extraction; Stage 8; schema/format changes (none needed).
- Acceptance: fresh state with no keys can search lessons, generate
  with AI, and import questions; all-sources-down degrades to clear
  guidance + manual links; tests mock all network.

## Curated catalog + automation-first setup (pre-Stage 8 step)

**Status: implemented 2026-12-21 at the user's request (subjects
ready-made in modules, like course platforms; avoid manual setup);
device verification pending (see [CATALOG-NOTES.md](CATALOG-NOTES.md)).**

- Objective: user picks a track/subject and gets a ready module
  structure; tabs become useful immediately after adding.
- Scope: built-in versioned catalog (5 tracks — ENEM, Vestibulares,
  Concursos, Ensino Médio, Ensino Fundamental; 29 subjects, 125
  modules with subtopics, BNCC/ENEM-matrix aligned, original
  structure, bilingual names); browse/search/add track, subject or
  selected modules with dedup/merge into Subject/Topic entities;
  "Montar meu estudo" optional setup (prefilled lesson discovery,
  ENEM questions, AI flashcards — preview-before-save kept — and
  starter agenda/goal from module order); next-module suggestions
  in Praticar/Planejamento; Home catalog shortcut + featured.
- Out of scope: Stage 8; server; copied proprietary syllabus;
  schema/format changes (none needed).

## Ready-made modules (pre-Stage 8 step)

**Status: implemented 2026-12-21 at the user's direction (modules
ready-made, add-or-not only, no manual review/confirmation, answers
never visible before answering); device verification pending (see
[READY-MODULES-NOTES.md](READY-MODULES-NOTES.md)).**

- Objective: adding a catalog track/subject/module arrives ready
  to study — lessons, questions and flashcards already inside.
- Scope: auto-populate pipeline (keyless lesson discovery with
  quality filters, ENEM/AI questions, AI flashcards; caps and
  keyless rate-limit budget; partial success + "Completar
  módulos"; persisted per-module status); module study home
  (lessons + completion, progress, practice/review entry points,
  next module by progress); answer hiding in every preview/list
  (spoiler toggle, default off); cascade delete of module content.
- Out of scope: Stage 8; server; embedded keys; schema/format
  changes (none needed — status is device-local schema_meta).

## Module assembly deepening (pre-Refinement step)

**Status: implemented 2026-12-22 at the user's direction ("vamos a
fundo nessa parte antes de começar o refinamento"); device
verification pending (see
[MODULE-ASSEMBLY-NOTES.md](MODULE-ASSEMBLY-NOTES.md)).**
Ready-made modules now assemble an ordered learning line (intro ->
theory per submodule -> examples -> exercises -> review, cap 7)
from targeted per-submodule keyless searches, with series/channel
coherence, a curated channel quality map, verified InnerTube
signals (exact views, channel id, chapters), role chips, practice
checkpoints, estimated time, and progress-preserving reassembly.
No schema/format change; Refinement 1 not started.

### Module assembly v2 — identification engine + zero-marking

**Status: implemented 2026-12-22 at the user's direction ("monte
um sistema próprio do aplicativo que identifica as aulas corretas,
não quero que o usuário fique tendo que marcar quais matérias ele
quer adicionar"; "o usuário apenas clique na matéria e o app
ofereça as aulas para ele assistir"); device verification pending
(see [MODULE-ASSEMBLY-NOTES.md](MODULE-ASSEMBLY-NOTES.md)).**
The app now owns a lesson-identification engine (concept graph
with pt-BR aliases/homonym traps/prerequisites, per-submodule
confidence, one-slot assignment without redundancy, mega-lesson
penalty, 0–100 assembly quality score with widened-query retry,
local adaptive signals). Entry is zero-marking: one goal question
auto-adds the whole track and assembles it progressively
(round-robin priority queue, resumes across opens); Estudar shows
track subjects as large cards and tapping a subject immediately
offers its lessons to watch in learning-line order, with
continue-watching on Home. No schema/format change; Refinement 1
still not started.

## Base visual style from approved mockup (pre-Stage 8 step)

**Status: implemented 2026-12-22 at the user's direction; device
verification pending (see [UI-PASS-NOTES.md](UI-PASS-NOTES.md)).**
Presentation only: vivid saturated gradient cards, glass icon
tiles, decorative translucent shapes, hero card with white pill
CTA, and vivid-violet island selection adopted across existing
screens. No functionality/data/format changes; the defined
five-mode Praticar redesign and Refinement implementation were not
started in this pass.

## Praticar five modes (pre-Stage 8 step)

**Status: implemented 2026-12-22 at the user's explicit direction;
device verification pending (see
[PRATICAR-NOTES.md](PRATICAR-NOTES.md)).**

- Objective: Praticar is for practicing — the app draws sessions
  automatically from the content being learned; the student never
  reviews or chooses individual questions; answers never visible
  before answering; AI creation is a free plus, never a paywall.
- Scope: Questões do dia hero (4 easy + 1 medium, deterministic per
  day, streak), Fixação (subject, easy-to-hard, at most 1 hard),
  Revisar conteúdos (seen subjects, max 15-20, wrong-before
  return), Desafie-se (module, 5/10 hard, 40min/1h20), Simulado
  (track, 40/50/60, proportional mix, exam-like feedback at the
  end); automatic keyless fill (ENEM/OpenTDB/AI, capped, partial
  sessions honest); previous tools behind a Ferramentas card.
- Out of scope: Stage 8; other Refinement items; schema/format
  changes (none needed — daily state is device-local schema_meta,
  attempts/exams reuse Stage 5 machinery).

## Expanded official question bank (pre-Stage 8 step)

**Status: implemented 2026-12-22 at the user's explicit direction;
device verification pending (see
[QUESTION-BANK-NOTES.md](QUESTION-BANK-NOTES.md)).**

- Objective: the app must not resort to AI generation, rate limits,
  or API keys for practice questions — official exam questions are
  fetched keylessly at runtime and cached into the local bank.
- Scope: expanded-bank provider (bsvaz/banco-de-questoes, runtime
  fetch only, never bundled; non-commercial study use; banca+year
  attribution and official PDF provenance); mandatory quality
  gates; banca-per-track and subject mapping; difficulty estimate
  (never official); Praticar/ready-made-module fill order local →
  expanded → ENEM/OpenTDB → AI last; search filters
  (banca/year/subject); Settings credits. No concursos civis
  coverage (military entrance exams are the closest official
  objective source, labeled honestly).
- Out of scope: Stage 8; Refinement implementation; schema/format
  changes (none needed — provenance rides existing fields).

## Refinement Stage (scope approved; Refinement 1 and 2 implemented)

**Status: scope approved by the user 2026-12-22 as proposed;
Refinement 1 authorized and implemented 2026-12-22 (see
[REFINEMENT1-NOTES.md](REFINEMENT1-NOTES.md)); Refinement 2
authorized and implemented 2026-12-22 (see
[REFINEMENT2-NOTES.md](REFINEMENT2-NOTES.md)); parked items not
authorized (see [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md)).**

- Objective: improve and round out what exists, per
  the user's direction — guided daily learning loop (Refinement 1,
  11 items) and depth/polish/retention (Refinement 2, 20 items),
  with 11 parked candidates recorded. Ideas gathered 2026-12-21/22
  (including from Descomplica/Gran/Duolingo/Khan/Quizlet/Anki/
  Photomath), deduplicated against work already delivered
  (Praticar five modes, expanded question bank, base UI style and
  animations — done as separate pre-Stage 8 steps).
- Out of scope: Stage 8 dashboard/analytics, Stage 9 release/D14,
  Stage 10 themes, Stage 11 local AI (superseded 2026-12-22 by keyless AI), servers/accounts/paywalls,
  deferred items (profile import/export retest, math-notation
  failing cases) unless the user returns to them.
- Gate: the user approves the scope (open decisions Q1–Q8 in the
  scope doc), then separately authorizes starting each part.
  Approving the scope is not authorization to build.

## Stage 8 — Dashboard and performance intelligence

**Status: implemented 2026-12-22 at the user's authorization;
device verification pending (see [STAGE-8-NOTES.md](STAGE-8-NOTES.md)).
Home dashboard (today overview, data-driven featured recommendation),
Performance section in Planejamento (evolution, accuracy by
subject/module/banca/difficulty, weak points, exam trend, retention,
planned vs studied, module progress), non-competitive gamification
(derived XP/levels, study streak with weekly freeze day, 21
achievements; unlock timestamps device-local, no schema/format
change). Refinement scope remains proposed/not authorized and is
not part of Stage 8.**

- Objective: turn recorded data into useful information.
- Scope: complete dashboard; statistics by subject/topic; grade evolution; study time; performance history; difficulty identification; review recommendations; goals and consistency; gamification; achievements and indicators.
- Out of scope: new data-collection features; themes beyond initial identity.
- Acceptance: statistics recompute correctly from history, including after profile import; recommendations explainable from local data; gamification derived from records; dashboard clear without overload.
- Dependencies: Stages 5 and 7 data.

## Stage 9 — Quality and first Android version

**Status: implemented 2026-12-22 at the user's authorization; D14 resolved (goStudy, `app.gostudy`, 1.0.0); signed local release APK built and inspected; device validation of the installed APK pending (see [STAGE-9-NOTES.md](STAGE-9-NOTES.md)).**

- Objective: consolidate the first usable platform version.
- Scope: general tests; database tests; import/export tests; offline tests; performance tests; bug fixing; interface optimization; accessibility verification; Android device tests; APK generation; practical validation on Galaxy S24+.
- Out of scope: new features (fixes and polish only); Windows; local AI; advanced themes.
- Acceptance: stable installable APK validated on Galaxy S24+; quality gates in [QUALITY.md](QUALITY.md) pass; signing keystore and backup procedure documented; known limitations listed; user approves v1.
- Dependencies: Stages 1–8. Note: online AI (Stage 6) is included in this first version, per planning.


## Tab decluttering (pre-Refinement, implemented 2026-12-22)

**Status: implemented at the user's approval of the mockups;
device verification pending (see [UI-PASS-NOTES.md](UI-PASS-NOTES.md)).**
Four island tabs (Início, Estudar, Praticar, Progresso), settings as
gear/stack screen, Home only today, Estudar 5 buttons, Progresso
unifies planning and performance, featured surfaces never empty.
Presentation/navigation only; no functionality, schema or format
change. Approved by Gabriel ("Gostei de como ficou"); Refinement 1
started after this.

## Refinement 1 — Guided learning loop (implemented 2026-12-22)

**Status: implemented at the user's authorization; device
verification pending (see [REFINEMENT1-NOTES.md](REFINEMENT1-NOTES.md)).
All 11 items: Estudar agora, exact resume, spaced wrong returns,
automatic error notebook, module mastery (suggests, never gates) +
placement test, goal/cutoff estimate, reverse schedule, AI lesson
summary, AI ENEM essay correction C1-C5, AI tutor + explain-like-I'm-12
+ answer-free hint, photo question step-by-step (keyless vision
verified unavailable; transcription path + optional BYOK vision).
Migration v5 essays + additive format collection; 510 tests.**

## Refinement 2 — Depth, polish, and retention (implemented 2026-12-22)

**Status: implemented at the user's authorization; device
verification pending (see [REFINEMENT2-NOTES.md](REFINEMENT2-NOTES.md),
slices A–D in REFINEMENT2A/B/C/D-NOTES.md). All 20 items: real
ENEM mock (180q, 2-day) + quick mock + user-entered SISU simulator
with labeled TRI estimate, in-app official-embed lesson playback,
device read-aloud, total focus mode, automatic local backup +
stale reminder, global search (answers structurally hidden),
share subject/module file, preserved section state, guided first
opening (≤3 decisions, zero marking), edit question/flashcard
(exam snapshots frozen), unified streak with weekly freeze +
daily-goal ring, annotation/bookmarks, commented questions with
labeled origin (official/AI/yours), Gran-style filter remainder,
match game, agenda recurrence, FSRS-5 migration, tags on
questions/flashcards, YouTube 30-day metadata refresh, persisted
motion/haptics toggles. Migrations v6+v7 additive, `.studyprofile`
format v1 unchanged; 620 tests + 1 skipped; 4-tab declutter
intact; no parked items, no Stage 10 themes.**

## Stage 10 — Visual evolution and advanced themes

**Status: implemented 2026-12-22 at the user's authorization (see
[STAGE-10-NOTES.md](STAGE-10-NOTES.md)). Eight themes + follow-system
(goStudy default, One UI dark/light, Liquid Glass, Material 3
dark/light, minimalist dark/light), appearance only, AA contrast
tested per theme.**

- Objective: expand visual customization.
- Scope: theme system refinement; improved One UI theme; Liquid Glass theme; Material Design 3 theme; minimalist themes; typography adjustments; visual effects; appearance settings; cross-theme consistency tests.
- Out of scope: hierarchy/navigation changes (prohibited); new functional features.
- Acceptance: each theme passes token completeness, contrast, font-scale, and identical-structure checks; switching themes changes appearance only.
- Dependencies: Stage 9.

## Maximum UX refinement (implemented 2026-12-22)

**Status: implemented at the user's authorization; device
verification pending (see [UX-REFINEMENT.md](UX-REFINEMENT.md)).
Research-based (fundamentals, reference apps, user feedback,
internal audit): Home = today ≤~950dp with one hero + one
secondary row, 1-tap lesson/daily/flashcards starts, subject
screen anchored at the current lesson with collapsed
completed/future modules, sticky header + return pill, state
chips, Matérias sorted in-progress first, compact neutral
secondaries (vivid ≤4/hub), Ferramentas grouped, end-of-lesson
chain. 654 tests. Next per the user: the milestone APK after
device verification.**

## Stage 11 — Free keyless AI (replaces Local AI)

**Status: implemented 2026-12-22 at Gabriel's direction — local AI
superseded ("IA local ia deixar o app muito exigente"); device
verification pending (see [KEYLESS-AI-NOTES.md](KEYLESS-AI-NOTES.md)).**

- Objective: robust free AI with no API key, no account, no
  embedded secret, no server/proxy — instead of on-device models.
- Scope: resilient keyless provider chain (Kilo Gateway free →
  OVHcloud AI Endpoints anonymous → Pollinations Classic) behind
  the Stage 6 provider port; queue, total deadline, rate-limit
  cooldown, validation fallback, session cache, honest UI states;
  all AI features keyless by default; BYOK Gemini/OpenRouter
  optional advanced only.
- Out of scope: local/on-device models (parked, possible future
  option only if Gabriel reopens it); mandatory AI; paywalls.
- Acceptance: every AI feature works with no key configured;
  failure/rate-limit of one provider falls through automatically;
  validation/preview gate unchanged; honest limits documented.
- Dependencies: Stage 6 abstraction; Stage 9 stable base.

## Stage 12 — Windows application

- Objective: expand to Windows computers.
- Scope: Tauri 2 setup; desktop-adapted interface; SQLite integration; shared package reuse; `.studyprofile` compatibility; cross-platform import/export; online and local AI integration; performance tests; compatibility tests; Windows installer generation.
- Out of scope: Windows-only features that break profile compatibility; cloud sync.
- Acceptance: functional Windows build; Android↔Windows `.studyprofile` round-trip (compact and full, encrypted and plain); shared domain/db/profile/i18n/theme packages reused without forking logic; installer produced.
- Dependencies: Stages 1–11 architecture discipline; especially package boundaries from Stage 1 and format stability from Stage 2.

## Dependency chain (summary)

0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12, with the hard constraints: format/merge design (0/2) constrains every later entity; AI abstraction (6) constrains local AI (11); package boundaries (1) constrain Windows reuse (12); first Android version (9) includes Stages 1–8, including online AI.

## Post-roadmap requirement — UX and accessibility polish

Recorded 2026-12-21 at the user's request after Stage 4 device
verification. The user later pulled a dedicated UI/UX +
accessibility pass forward to before Stage 8 (One UI Home Up
colorful card grid + floating island tab bar references); a final
polish pass still remains after all stages are complete: run a dedicated pass to
make the application more intuitive and accessible (navigation clarity,
discoverability, labels, touch targets, contrast, font scaling,
screen-reader support, fewer steps for common flows). This does not
replace per-stage accessibility basics or the Stage 9 accessibility
verification; it is a final polish stage on top of them.
