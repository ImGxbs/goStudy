# Module Assembly — Learning-Line Lessons

Gabriel directed (2026-12-22), before Refinement 1: modules must
contain lessons that make sense and follow a learning line, and to
go deep on this first. This pass replaces "top 4 scored videos"
with an assembled, ordered learning path per module.

## Research basis

- **Descomplica**: calendar/plan-first; recorded base lessons +
  live classes; "teoria dada é exercício feito" — theory and
  exercises paired the same day; order re-weighted by exam
  incidence as the exam approaches.
- **Estratégia Concursos**: edital-first; theory (PDF/video) →
  commented questions by banca → statistical review cycles.
- **Gran Cursos**: video-first blocks, self-sufficient PDFs,
  weighted study cycles with spaced review.
- **Khan Academy**: prerequisite skill tree, short concept videos
  (5–12 min) followed by practice, mastery levels that mixed
  quizzes can demote; concept nodes, not a flat video pile.
- **Ferretto / Professor Noslen / pt-BR YouTube series model**:
  complete numbered/topic playlists by one teacher; consistent
  didactics across a module beat isolated videos.
- **BNCC**: Ensino Médio organized by areas/competencies, not a
  rigid year sequence; catalog order encodes prerequisites.
- **Learning science**: prerequisite ordering, worked examples
  before unaided problem solving (effect ~0.4–0.6 for novices),
  retrieval practice interleaved with lessons, spaced review.

Sources consulted 2026-12-22 include descomplica.com.br,
concursos.estrategia.com, blog.grancursosonline.com.br,
en.khanacademy.org (mastery learning), alvoenem.com channel
guides, BNCC/ENEM matrix explainers, and worked-example /
retrieval-practice reviews. Full research file was working
material; the design below is original.

## Verified keyless signals (InnerTube, live 2026-12-22)

44/44 videoRenderers exposed: videoId, title, channel name,
channel browseId + handle, duration, **exact view count**,
relative publish text, verified badge (25/44), **chapter titles**
(26/44, distinguished from AI summaries sharing the slot),
description via `detailedMetadataSnippets` (the previously read
`descriptionSnippet` field is absent — fixed). No playlist
renderers, likes, or exact dates. Identical queries can return
different result sets; nothing assumes determinism.

## New assembly logic (`lesson-path-logic.ts`)

- **Slots in order**: intro (module-wide or first submodule) →
  theory per submodule in catalog order → examples → exercises →
  review; cap **7 lessons/module**. Leftovers fill uncovered
  submodules first.
- **Targeted searches**: module intro query, one query per
  submodule, one exercises query (max 6, sequential, cached
  device-locally 7 days in `schema_meta` + memory).
- **Roles from title signals** (introdução/o que é, exemplos/
  passo a passo, exercícios/resolução, revisão/resumo; default
  theory), shown as chips with step number and submodule name.
- **Series coherence**: anchor channel (by stable channelId)
  bonus; numbered titles ("Aula 2", "parte 3", "#4", "2/5",
  roman) keep numeric order and score higher.
- **Curated channel map** (`channel-map.ts`, original curation):
  Tier S sequenced specialists (Ferretto, Boaro, Noslen, Samuel
  Cunha, Débora Aladim, Estratégia, Gran…) +2; A +1.2; B
  supplement/revision +0.4 (halved for first-exposure theory).
  Never a hard filter.
- **Quality signals**: log-scaled view count, verified badge,
  chapter titles matching submodules, role-specific duration
  sweet spots, low-view/short penalties, recency mild bonus.
- **Relevance tightening**: pt-BR synonym map + stemming,
  homonym rejection (Excel "função", games, football…), explicit
  wrong-level rejection (fundamental vs médio/ENEM), compilations/
  lives/shorts/marathons rejected as before.
- **Persistence**: step → `sortOrder` (previously every lesson
  saved with sortOrder 0 — order was creation date only);
  role/submodule in a description header, stripped before display.
  No schema/format change.
- **Reassembly**: "Completar / reorganizar aulas" tops modules up
  to 7 lessons and reorders existing lessons into the line,
  preserving ids and completion progress; nothing is deleted.
- **Module home**: learning path with Aula N, role chip,
  submodule, estimated total lesson time, prerequisite hint
  (previous module), practice checkpoint chips interleaved after
  theory blocks and exercise lessons.

## Catalog audit (125 modules)

Identity in the profile is the **name string**, so renames/splits
are migrations (duplicate empty modules, orphaned progress);
additions/reorders are safe. This pass applied only safe changes:
Citologia submodule reorder (membrana before organelas), added
submodules Vetores e grandezas (Cinemática, first), Equações do
1º e 2º grau (Matemática básica), Calor/processos (Termoquímica,
before Hess), Radioatividade (Química geral). Known structural
issues documented for a future catalog v2 with aliases/catalogId:
EM vs EF duplicate subject names colliding in name matching,
uneven granularity, incidence-blind order (no weight/prerequisite
metadata yet).

## Live verification (2026-12-22, keyless, real search)

Six modules assembled end-to-end; sequences read as courses:

- **Matemática/Funções**: intro função afim → Gis com Giz afim
  Aula 1 → gráfico afim Aula 5 → quadrática Aula 1 → exponencial
  Boaro → gráficos Dicasdemat → exemplos quadrática.
- **Física/Cinemática**: introdução Proenem → Boaro conceitos
  iniciais Aula 1 → MUV parte 2 → MUV Aula 6 → queda livre →
  circular → passo a passo (Boaro anchor series).
- **Química/Estequiometria**: o que é mol → mol/massa molar →
  cálculos estequiométricos → soluções → Química Simples resumo
  → exemplos → exercícios Gabriel Cabral.
- **Português/Interpretação**: o que é inferência → ideia
  principal → gêneros textuais Noslen → charge/cartum Noslen →
  compreensão × interpretação Noslen → prática → exercícios
  Noslen.
- **História/Brasil República**: intro → República Velha
  Parabólica → revoltas → Era Vargas → ditadura Parabólica →
  redemocratização → lista de questões Parabólica. (Intro lesson
  is República Populista — era mismatch the title signals cannot
  fully prevent; documented limit.)
- **Biologia/Citologia**: introdução Samuel Cunha → organelas
  Kennedy Ramos → membrana Samuel Cunha → transporte passivo →
  fotossíntese → exercícios → mapa mental revisão.

## Honest limits

- Sequencing derives from title/channel/duration/views/chapters
  only; no transcript or playlist membership keyless.
- Role/era misclassification can still occur (see História).
- Channel map is curation, not truth; unlisted channels remain
  eligible and can anchor via series coherence.
- First assembly does up to 6 searches/module (cached after);
  whole-track adds still cap at 8 modules/run.

## V2 — App-owned identification engine + zero-marking (2026-12-22)

Gabriel directed going further: build the app's own system that
identifies the correct lessons, the user must not mark which
subjects to add, and the central flow is "tap the subject and the
app offers the lessons to watch". Refinement 1 remains after this.

### Identification engine (`concept-graph.ts`, `lesson-identification.ts`)

- **Knowledge base in code**: concept nodes derived from the
  catalog (every subject/module/submodule, prerequisite = previous
  submodule/module) plus a curated pt-BR dictionary (~170 entries):
  synonyms/abbreviations/title variants with weights (função afim =
  função do 1º grau, MRU/MUV/MCU, PA/PG, "sorvete", Bhaskara,
  crase, controle difuso, artigo 5…), per-concept homonym traps
  (Excel "função", funções orgânicas in Matemática, statistics
  charts in Funções), global traps, level markers
  (fundamental/médio/ENEM/vestibular/concurso) and banca/course
  markers (FUVEST, Cebraspe, FGV…).
- **Candidate understanding**: title/description/chapters/channel
  parsed into per-submodule confidence 0..1 (alias phrases dominate,
  distinctive tokens count, generic shared tokens count little;
  chapters/description corroborate), role, format
  (teoria/resolução/revisão/live/corte/compilação), series position,
  channel identity/tier, levels/bancas, duration fit, quality
  (log views, verified, chapters naming concepts), explainable
  pt-BR reasons, hard rejects below confidence 0.35.
- **Assignment**: each lesson to exactly one submodule slot;
  coverage-first filling (intro → theory per submodule in catalog
  order → examples → exercises → review); no redundant theory per
  submodule (numbered same-channel series continuations excepted);
  mega-lessons (≥2 submodules ≥0.55) penalized and credited only to
  their slot; anchor-channel coherence with monotonic series order.
- **Self-check + retry**: assembly quality 0..100 (coverage 40,
  role completeness 20, redundancy 15, coherence 10, mean
  confidence 10, sequence validity 5). Below the bar (75), with an
  uncovered submodule, or without an exercises lesson, the pipeline
  retries up to 2 rounds of widened alias queries for uncovered
  submodules/missing roles, hard cap 10 searches/module (7-day
  cache makes retries usually free); best assembly wins, weak
  results stay honest partial, never padded with redundancy.
  Quality/coverage/searches persist in the device-local prep record.
- **Local learning**: bounded explainable bonuses from completed vs
  opened-not-completed lesson roles/channels and subject accuracy
  (low accuracy boosts theory/examples, high boosts practice);
  device-local only, no schema/format change.

### Zero-marking + tap-subject-to-watch (`auto-track-*`, `subject-lessons.tsx`)

- **One question**: "O que você quer conquistar?" with the five
  track cards. One tap auto-adds ALL subjects/modules of the track,
  creates the starter plan, persists goal + queue per profile in
  `schema_meta` (never exported) and starts assembling. Existing
  users get one-tap "Completar minha trilha"; changing goal adds the
  new track automatically and keeps all data. No subject/module
  checkboxes anywhere in the main flow; catalog is exploration
  (read-only browse, manual single-subject add only as advanced
  secondary action).
- **Progressive assembly**: round-robin priority queue (first module
  of every subject first), batches of 8 respecting keyless/AI caps,
  queue persisted before each batch so an app kill resumes in place,
  automatic non-blocking resume on Estudar/Home/Catalog mount,
  honest "Preparando X de Y módulos" status. Tapping a subject
  focuses its modules first.
- **Subject-tap hero flow**: Estudar shows track subjects as large
  cards (current module, next lesson, watched/total). Tap →
  lessons offered immediately: learning line across modules in
  catalog order, module sections, numbered lessons with
  role/submodule/duration chips, watched state, "Continuar daqui"
  highlighted, one tap opens the lesson on the original platform
  (in-app playback stays Refinement 2). Assembling modules show
  inline state; ready lessons are instant. Practice/flashcards are
  secondary actions. Home has a continue-watching card deep-linking
  to the exact next lesson.

### Live verification v2 (2026-12-22, keyless InnerTube, real engine)

Quality/coverage after assembly (no retry needed in these runs;
retry path is unit-tested):

- **Matemática/Funções** quality 90: Ferretto intro função afim →
  Gis afim Aula 1 → Gis quadrática vértice → logaritmos → gráficos
  → exponencial → exemplos quadrática. (Statistics-chart trap added
  after this run exposed "gráfico de setores" in the gráficos slot.)
- **Física/Cinemática** quality 90: Boaro anchor series — conceitos
  iniciais → vetores Aula 1 → MU Aula 4 → MUV Aula 7 → queda livre →
  circular Aula 15 → aulão ENEM.
- **Química/Estequiometria** quality 96: o que é mol → mol/massa
  molar → cálculo estequiométrico → soluções → resumo → exemplos →
  exercícios (Gabriel Cabral anchor).
- **Português/Interpretação** quality 95: ideia principal → gêneros
  Noslen → charge/cartum Noslen → compreensão × interpretação →
  exemplos → exercícios Noslen → revisão Noslen.
- **História/Brasil República** quality 83, coverage 4/4,
  Parabólica anchor: intro (era mismatch, known limit) → República
  Velha → Era Vargas → Ditadura → Nova República → aulão →
  lista de questões.
- **Biologia/Citologia** quality 96: Samuel Cunha anchor — intro →
  membrana → organelas → fotossíntese → como cai no ENEM →
  questões → mapa mental revisão.

### Honest limits (v2)

- Identification is title/chapter/channel/duration/views only; no
  transcript or playlist membership keyless. Confidence/quality
  surface uncertainty instead of hiding it.
- Full-track assembly (~90 ENEM modules) takes many batches by
  design (keyless/AI caps); ready lessons are watchable from the
  first batch and status shows real progress. Partial modules retry
  on later opens.
- Accuracy signal is subject-level; "skipped" is an
  opened-not-completed proxy; channel history accumulates from this
  version onward.
- Not device-verified yet; Expo Go delivery per agreed workflow.

## V3 — Prebuilt knowledge: the app already knows what it offers (2026-12-22)

Gabriel directed the inversion: instead of assembling lessons live
on the student's phone, precompute the learning line for **every**
catalog module now (5 tracks, 29 subjects, 125 modules) with the
v2 identification engine, ship it as compact versioned data, and
make tapping a subject offer lessons instantly with zero live
search. Live assembly remains only as fallback/refresh.

### Precompute (build-time, resumable)

- Generator: `prebuilt-generator.live.test.ts`, run explicitly
  with `PREBUILT_GENERATE=1` (normal test runs skip it). It drives
  the same engine as the app (`assembleLessonPathWithAssessment`,
  quality bar 75, retry queries for uncovered submodules/missing
  roles), with a global search limiter (5 concurrent InnerTube
  requests, cap 6), a disk search cache and an incremental
  progress file, so a killed run resumes where it stopped and
  empty results are never persisted as done.
- First full run: **125/125 modules in 100s wall** (658 network
  searches + 12 cache hits; 701 targeted searches total across
  modules, cap 16/module), 4 modules in parallel. An extra
  improvement pass then re-assembled every module below 86 with a
  higher search cap (24) and the bar raised to 86, keeping the
  best line per module.
- Regenerate at APK milestones (videos die, channels move):
  `PREBUILT_GENERATE=1 PREBUILT_CACHE_DIR=<dir> pnpm --filter
  @study-platform/mobile exec vitest run
  src/catalog/prebuilt-generator.live.test.ts`, optionally
  `PREBUILT_REDO_BELOW=<q>` for an improvement pass. Bump
  `PREBUILT_VERSION` in the generator when the format changes;
  `PREBUILT_CATALOG_VERSION` must match `CATALOG_VERSION` (tested).

### Shipped data (`src/catalog/prebuilt/`, generated)

- One chunk per subject (29) + index; compact tuples
  `[videoId, title, channelIndex, durationSeconds, roleCode,
  submoduleIndex]`, channel dictionary per subject, URL/thumbnail
  derived from the id. **108,456 bytes raw, 41,345 bytes gzip**
  for 866 lessons; the exported Android Hermes bundle is
  5,866,089 bytes total, so prebuilt knowledge is ~1.8% of it
  (titles are the bulk; no descriptions, no question content).
- Quality distribution (engine self-check, bar 75): **min 77,
  p25 89, median 92, mean 91.3, max 98; 0 modules below bar**,
  1 in 75–79, 5 in 80–84, 28 in 85–89, 65 in 90–94, 26 at 95+.
  118/125 modules have a full 7-lesson line (5 have 6, 2 have 5),
  124/125 cover every submodule, 113/125 include an exercises
  lesson. Roles shipped: 123 intro, 456 theory, 59 examples,
  132 exercises, 96 review.
- Weakest modules (all above bar, full coverage unless noted):
  Direito Penal/Crimes em espécie 77, Química/Cinética e
  equilíbrio 81, Direito Civil/Pessoas e bens 82, Física/
  Gravitação 83, História/Brasil República 83 (known intro era
  mismatch), Biologia/Evolução 84, Inglês/Gramática 85, Física/
  Ondulatória 86 (only partial coverage, 2/3 submodules).
- Integrity is test-enforced (`prebuilt-logic.test.ts`): every
  catalog module has a line, no orphan chunks, valid 11-char
  video ids, no duplicates inside a module, role order
  intro → theory (submodule order) → examples → exercises →
  review never goes backwards, version/catalog match.

### Instant flow (zero live search for lessons)

- Choosing a goal seeds **every** module of the track in one bulk
  transaction (`seedPrebuiltLessons`, dedup-guarded) and returns
  as soon as lessons are watchable; question fill continues in
  continuous background batches. Subject tap prioritizes that
  subject and the UI refreshes as batches land (throttled
  progress). Manual single-subject add (advanced) seeds first too.
- Modules that already have lessons are never touched by seeding;
  their line and progress are theirs. Seeded lessons are normal
  profile entities (export as before, no schema/format change),
  with role/step/submodule in the existing path-meta header.
- Queue incompleteness is now lessons + questions only: a short
  prebuilt line is the known offer (not a reason to live-search
  on every open) and flashcards never keep a module queued.
  Ready = lessons + questions.

### What stays live, and why

- **Questions**: expanded-bank content is non-commercial runtime
  fetch, so no question content ships. Only the selection recipe
  is precomputed (`questionRecipeFor`: materia, bancas for the
  track, module keyword, ENEM discipline, deterministic seed,
  fetch count); one targeted fetch per module (expanded bank +
  ENEM raced in parallel, expanded picks preferred) fills
  questions in the background after the goal is chosen, then they
  are cached in the profile as normal questions. AI questions
  remain last resort within the keyless budget.
- **Flashcards**: lazy AI, decoupled. Generating 125 modules of
  cards ahead would take hours at keyless rates (~1 generation/
  45s) with no quality gate, so cards generate near use (first
  module per subject, focused subject first, explicit "Completar"
  awaited) and never block lessons, questions, ready status or
  queue completion.
- **Live lesson search**: fallback for custom/non-catalog modules
  and explicit refresh/top-up ("Completar módulo" on a short line
  live-searches toward a full line — the dead-video path), with
  broad initial queries (intro + 2 largest submodules +
  exercises, larger page) and quality-driven retries, cap 10
  searches/module, 7-day device cache, global limiter 6.

### Speed work kept from the profiling pass

Measured during this pass: a module's targeted searches took
**~5.7s sequential vs ~1.8s with bounded parallel searches**
(same queries, same politeness caps). Applied everywhere it
helps: lesson searches concurrent within a module (×4, global
limiter ×6 in the service), modules concurrent within a run (×4),
lessons and questions pipeline stages in parallel per module,
expanded bank + ENEM raced, per-run cap raised 8 → 24 modules
(batch size mirrors it), continuous background batches until the
queue empties or a batch makes no progress, AI calls serialized
(×1) with a synchronous parallel-safe budget reservation, status
and channel-map writes serialized so parallel modules cannot lose
each other's records, and a session negative cache so dead
queries are never re-spent. Whole-track question fill is still
bounded by the sources (bank/ENEM/AI), but lessons no longer wait
for any of it.

### Honest limits (v3)

- Prebuilt lines age: videos can be removed/privatized between
  regenerations. The explicit "Completar módulo" refresh is the
  repair path; nothing auto-detects dead videos yet.
- Quality is the engine's self-check over title/channel/duration/
  views/chapters, not human review; the weakest lines above read
  sensibly on inspection but era/role misclassification can still
  occur (História intro).
- Titles ship as published (pt-BR sources) in both locales;
  submodule names localize, lesson titles do not.
- Not device-verified yet; Expo Go delivery per agreed workflow.

### Slice 8 addendum (2026-12-22)

Catalog v2 (13 tracks incl. 8 vestibulinho institutions, 30
subjects, 134 modules). The 9 new EF/redação-ef module lines
were generated live with this generator (existing 125 lines
seeded from shipped chunks and preserved byte-for-byte in
content): quality 82–97, 928 lessons total, median 92, zero
below the 75 bar. `PREBUILT_CATALOG_VERSION = 2`.
