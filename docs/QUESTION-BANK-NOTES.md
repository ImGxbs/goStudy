# Expanded question bank — official exams, keyless (pre-Stage 8 step)

Implemented 2026-12-22 at Gabriel's explicit direction: expand the
question bank so the app does not resort to AI generation, rate
limits, or API keys. Device verification pending. No Stage 8, no
Refinement scope, no schema or `.studyprofile` format change, no
new dependency.

## Source and license verdict

Source: the public Hugging Face dataset
[`bsvaz/banco-de-questoes`](https://huggingface.co/datasets/bsvaz/banco-de-questoes)
(config `texto`), 62,823 official Brazilian exam questions from 40
bancas, 33,377 with official gabarito. Access is the keyless
datasets-server filter endpoint
(`https://datasets-server.huggingface.co/filter?dataset=bsvaz/banco-de-questoes&config=texto&split=train&where=...&offset=...&length=...`,
max 100 rows per query, no token for public datasets).

License evidence (verified live 2026-12-22): the dataset LICENSE
states that the questions, texts, and images come from official
exams published by the bancas on their sites; rights belong to the
bancas/authors; the dataset is distributed as an index for study
and research, **non-commercial** use, with removal requests via the
dataset Community discussion (`license: other`,
`license_name: provas-oficiais`). The README describes public
documents, each question linking its official `pdf_url`, with
attribution to the banca.

Verdict implemented:

- **Runtime fetch only.** Questions are never bundled into the app,
  the repository, or any distributed zip.
- **Attribution preserved** on every saved question: banca + year
  chip in the UI, attribution + dataset credit + official PDF link
  + external-id ref in the stored explanation (survives export).
- **Non-commercial study use.** Commercial distribution would need
  a separate rights review; this is flagged in Settings → Fontes e
  créditos and here.
- **No concursos civis coverage.** The dataset has no public-service
  (civil) concurso questions. The Concursos track draws from
  military entrance exams (EsPCEx, AFA, Escola Naval, EFOMM, EPCAR)
  as the closest official objective exams, labeled honestly —
  never presented as concursos civis.

## Coverage observed live (2026-12-22)

Gated pool = official gabarito + multiple choice + text confidence
≥ 80 + not a duplicate + year ≥ 2005, counted live through the
filter endpoint (`num_rows_total`):

| Banca | Gated | Banca | Gated |
| --- | ---: | --- | ---: |
| ENEM (enem_inep) | 3,325 | EsPCEx | 1,411 |
| UPE | 2,761 | ENCCEJA | 1,080 |
| FUVEST | 2,059 | IME | 786 |
| UNICAMP | 1,113 | AFA | 551 |
| OBMEP | 542 | COTUCA | 518 |
| ITA | 453 | Escola Naval | 438 |
| EPCAR | 416 | COTIL | 316 |
| OBF | 291 | Colégio Pedro II (cp2) | 255 |
| PAS UnB | 155 | ETEC | 100 |
| UnB | 87 | UERJ | 58 |
| EFOMM | 54 | IFES | 40 |

About 16.8k gated multiple-choice questions across the 22 bancas
the app draws from, plus ~4.7k gated certo/errado items (mostly
Cebraspe; strict fragment gates reject most, manual search only).
Bancas with no official gabarito upstream (UFRGS, UEL, UFPR,
Unifesp, CEFET-MG, OBQ) contribute zero gated questions and are not
drawn from. Endpoint behavior verified live: the filter grammar
accepts `=`, `>=`, `IS NULL`, `AND`, parenthesized `OR` chains, and
`LIKE` on text columns; it rejects `IN` lists and list-column
predicates on `materias` (HTTP 422). Latency varies from <1s to
~35s per query, with occasional timeouts/502s.

## Engine (`packages/discovery/src/expanded-bank.ts`)

- Keyless provider behind the existing `QuestionDiscoveryProvider`
  port, extended request fields (bancas, nivel, materia, area,
  minYear, seed, excludeExternalIds, formato) and candidate
  provenance (banca, bancaNome, year, subjects, area).
- **Query minimization** (slow endpoint): at most 3 batch queries
  per search, batch length 100, stratified parallel offsets (max 2
  concurrent) because rows are ordered by banca/exam — one batch
  is one exam block. 45s timeout, one retry with backoff, polite
  pacing, typed errors. Where-clause fallback chain narrows by
  materia/keyword `texto LIKE` topic terms, then widens so a narrow
  module keyword never starves the session. Random/seeded offset
  sampling varies sessions; the daily seed is deterministic.
- **Quality gates** (all mandatory, reject reasons typed):
  official gabarito present and in the alternatives; multiple
  choice (certo/errado only when cleanly mappable and standalone);
  not a duplicate; confidence ≥ 80; year ≥ 2005 (configurable);
  no `fim_cortado`/`bloco_curto` flags; alternatives embedded in
  the text parse completely (every letter, non-empty — formats
  `a)`, `(A)`, `[A]`, `A -`, bare `A ...`); statement non-trivial;
  no figure/table/comic/base-text reference whose context is not
  included (conservative heuristics); no leaked discursive answer
  keys ("Resposta Esperada"); no raw links or replacement chars.
- **Subject mapping**: catalog subjects → dataset `materias`;
  where `materias` is empty (many vestibular/military rows), ENEM
  `area` + keyword classification with a clear-margin rule places
  the question, otherwise it stays unassigned rather than polluting
  the wrong subject. Redação, direito, informática, administração,
  and contabilidade have no honest objective coverage and fall
  through to ENEM/OpenTDB/AI.
- **Banca per track**: ENEM → enem_inep; Vestibulares → FUVEST,
  UNICAMP, UPE, UERJ, UnB, PAS UnB; Concursos → military entrance
  (above); Ensino Médio → ENEM + vestibulares; Ensino Fundamental
  → ingresso técnico (ETEC, COTUCA, COTIL, IFES, Pedro II) + OBMEP
  + ENCCEJA.
- **Difficulty is an estimate, never official**: banca tier
  (ingresso técnico/ENCCEJA easy; ENEM and most vestibulares
  medium; FUVEST/UNICAMP, IME/ITA, olympiads, military superior
  hard), refined by nivel/formato/year. Desafie-se draws the hard
  bancas.
- **Cache**: accepted questions are saved into the local bank via
  the existing repositories with provenance; surplus beyond the
  session quota is cached under its subject (never the module
  topic), so repeat draws are local and offline. Dedup by external
  id (provenance ref) and normalized statement.

## Integration

Draw order everywhere: **local bank → expanded bank → ENEM API →
Open Trivia DB → AI last resort only**.

- **Praticar**: one expanded batch plan per mode (Fixação targeted
  subject batch with difficulty balance; Desafie-se hard bancas +
  module keyword; Questões do dia/Revisar/Simulado bulk assignment
  by materia/area). Simulado 40–60 fills from the track bancas plus
  ENEM top-up; honest progress phase ("Buscando questões
  oficiais... pode levar alguns segundos na primeira vez");
  partial only when truly starved. Answers hidden pre-answer
  everywhere, including previews (spoiler default off).
- **Ready-made modules**: expanded bank fills module questions
  before ENEM/AI (module keyword ranked).
- **Search questions tool**: expanded source first, with banca,
  materia, year, difficulty, and keyword filters; preview shows
  banca + year attribution and license, gabarito behind the
  default-off spoiler.
- **Attribution UI**: banca + year chip on session/result/bank/
  solve surfaces; Settings → Fontes e créditos lists the expanded
  bank (license essence, banca rights, no concursos civis), ENEM
  API, Open Trivia DB, YouTube, and free AI, in pt-BR and en-US.

## Honest limits

- First fetch from an empty bank can take tens of seconds (slow
  endpoint, occasional timeouts); progress is shown and later
  sessions draw locally.
- Batch landing is variance-prone: rows are exam blocks, so a
  session's difficulty/subject mix varies; quotas substitute and
  ENEM/AI top up only what is missing. Desafie-se with 10 from an
  empty bank may start partial or use one AI top-up; with a stocked
  bank it draws locally.
- Extracted text can still carry OCR/formula errors despite gates;
  the official PDF link is preserved on every question.
- No concursos civis, redação, direito, informática, administração,
  or contabilidade coverage; those needs fall through honestly.
- Non-commercial study use only (see license verdict).

## Device checklist (Galaxy S24+)

1. Praticar → Simulado → Vestibulares → 40: preparing shows the
   official-questions phase, session starts full or honestly
   partial, chips show banca + year (e.g. FUVEST 2023), no gabarito
   before submitting.
2. Fixação in Matemática from a fresh subject: easy-to-hard ladder,
   at most 1 hard, origin chips visible.
3. Desafie-se in a module: hard official questions, timer intact.
4. Questões do dia: 4 easy + 1 medium; same set on re-entry.
5. Add a ready-made module: questions arrive from official exams
   without AI delay; answers hidden in previews.
6. Ferramentas → Buscar questões → Provas oficiais: filter by
   banca FUVEST + matéria Matemática, preview hides gabarito until
   the spoiler toggle, save selected, chip shows FUVEST + year in
   the bank.
7. Configurações → Fontes e créditos: expanded bank, ENEM,
   Open Trivia DB, YouTube, and AI credits readable in pt-BR/en-US.
8. Airplane mode after step 1: repeat a mode — draws from the local
   bank offline.

## Slice 8 vestibulinho wiring (2026-12-22)

Per-institution `TRACK_BANCAS`: own banca first (`etec` ~100
gated, `cotuca` ~518, `cotil` ~316, `cp2` ~255, `epcar` ~416),
then the similar ingresso-técnico pool (`etec/cotuca/cotil/cp2/
ifes`). FAETEC, Colégio Militar and IFSP have no own banca
upstream — similar pool only, labeled in UI, never presented as
the institution's own questions. Vestibulinho goals restrict
every Praticar fill to that pool (Desafie-se adds OBMEP, never
IME/ITA); ENEM/OpenTDB are skipped, AI is last resort. EsPCEx
stays concursos-only (post-ensino-médio). Detail:
`docs/PRE-APK-PACKAGE.md` Slice 8.

## Fixação loading-loop fix (2026-12-23, external ETEC user)

An external ETEC vestibulinho user sat on the Fixação spinner.
Root causes, all in the fill chain (local draw itself was fine):
the Fixação expanded plan requested 45 candidates (cache surplus)
and the provider walked all 3 slow batches chasing that surplus on
the thin ingresso-técnico pool; difficulty needs came from raw
quota deficit, which overstates open slots after easy substitution
(8 easy drawn => needs for 5 more, 2 slots open); the 5/4/1 ladder
is unsatisfiable from the all-easy-tier vestibulinho pool, pushing
the remainder into the slow keyless-AI chain; the whole preparation
shared the generic 150s budget, and a source ignoring its abort
signal could hold the spinner past it; cancel only aborted, leaving
the preparing view up until the chain settled.

Fix: `minCount` on the expanded request/plan (fetching stops at
session need + 2 dedup buffer; surplus is whatever the first batch
brought); Fixação needs capped at open slots with the hard slot
relaxed to medium for vestibulinho goals (assignment already
relaxed difficulty, now tested with an all-easy similar pool);
Fixação watchdog 75s total with per-leg caps (expanded 40s, AI one
generation ≤30s, skipped entirely once ≥5 questions are in hand so
a usable partial starts instead); `raceWithOperation` watchdog so
every source leg settles at its cap even if it ignores abort;
cancel/back leaves the spinner immediately with a generation guard
against late settles; Fixação under a vestibulinho goal now shows
the own/similar/other composition like the simulado. Preparation
always ends with questions, an honest partial, or the recoverable
empty state. Regression tests: thin/empty/slow expanded pool,
need capping + relaxation, watchdog cancel/profile-switch/cap.
Simulado draw/dedup and bank expansion untouched.

## Expansion + AI share cap (2026-12-23)

Gabriel: too many AI questions; search more, especially ETEC
vestibulinho. Live counts that day (datasets-server filter,
gated = official gabarito + multiple choice + confidence ≥ 80 +
non-duplicate + year ≥ 2005):

- ETEC upstream is capped: 539 rows, only **100 with gabarito**
  (all 100 gated). No legitimate keyless dataset with more ETEC
  questions was found; the official CPS archive (below) is the
  long-term source.
- `ingresso_tecnico` gated total **2,401**, but the similar pool
  the app drew from summed only ~1,229 (etec 100 + cotuca 518 +
  cotil 316 + cp2 255 + ifes 40). **CEFET-MG holds 991 gated** and
  IFSul/IFPE/IFG/IFPA/IFFar/IFSC **181 combined** — official,
  gabarito-backed, previously never drawn (the earlier note that
  CEFET-MG had zero gated questions was wrong/stale).
- Vestibular gated total 6,329; FEMPAR+UEG hold 88 of the ~96 not
  drawn. UEM only 7 gated multiple-choice (mostly somatória),
  Colégio Naval 0 gated (militar_medio gated = EPCAR's 416),
  OBQ 0 (olimpiada gated 833 = OBMEP 542 + OBF 291): skipped.

Implemented: CEFET-MG + 6 IFs join every vestibulinho similar
pool (own banca still first) and Ensino Fundamental; FEMPAR/UEG
join Vestibulares/Ensino Médio. Similar pool: ~1,229 → **2,401**
gated official questions. Same runtime-fetch, attribution and
non-commercial posture as the rest of the expanded bank.

Why AI share was high despite official-first fill: (1) the local
draw had no provenance preference, so banked AI competed equally
forever; (2) fill only ran when the quota was unfilled, so a full
AI-heavy local bank never fetched official questions; (3) AI
generation had a call cap (2) but no share cap — up to 20 AI
questions per session, overshooting the need. Also found:
saved `banca` was the dataset's long name ("Vestibulinho ETEC
(Centro Paula Souza)"), so `bancaPriority` classified every
vestibulinho question as "other"; candidates now carry the short
name and priority matching accepts legacy long names.

Draw order + cap now: provenance rank (official expanded/ENEM/
archive → own bank/imported → AI last) is primary in every mode
draw; AI generation is capped at **10% of the session target**
(min 1: Dia/Fixação 1, Revisar 2, Simulado 40→4/50→5/60→6)
counting AI already drawn; banked AI beyond the cap triggers an
official replacement fill even when the quota is full; the
session shows its official/AI/other composition, and each
question keeps its banca+year or AI chip.

### Official archives researched (terms verified live 2026-12-23)

- **ETEC/Centro Paula Souza** — Plano de Dados Abertos page
  `dados.cps.sp.gov.br/provas-e-gabaritos-para-os-cursos-tecnicos/`:
  provas+gabaritos 2009–2026 listed, semiannual updates, content
  explicitly non-restricted, purpose is to publicize the exams.
  Rights remain CPS's: study use with attribution, no commercial
  redistribution. Allowlisted in `official-archives.ts`.
- **COTUCA/Unicamp** — `exame.cotuca.unicamp.br/provas_anteriores`:
  past exams with gabarito on the first page of each file
  (2002–2027 listed; 2021 had no exam). Allowlisted.
- **IFSP, FAETEC, Colégio Militar, EPCAR** — official caderno +
  gabarito per edition (IFSP 30q 15+15; FAETEC 40q 20+20 via the
  organizing banca; each Colégio Militar on its own site, edital
  requires next-day disclosure; FAB historical archive EA CPCAR
  2018–2026), but no single archive URL was verified live, so the
  registry records `archiveUrl: null` instead of fabricating one.
- **Rejected**: third-party mirrors/aggregators (cursinhos,
  Qconcursos, Scribd, Gabaru, Klass, SPES, Passei Direto) — no
  license to redistribute; other HF ENEM datasets — ENEM already
  covered officially and licenses unclear/duplicative.

Honest limit: the app has no PDF text extractor and no new
dependency was added, so archives are not scraped at runtime and
no question text is bundled. `official-archives.ts` is the
allowlist (exact archive URLs, PDF host allowlist) plus parser
gates (`parseOfficialExamText`: official gabarito required,
complete alternatives, missing-context rejection, stem-hash
dedup, banca+year attribution) that any future runtime fetch
must pass. Wiring ETEC archive extraction needs a PDF-text path
decision from Gabriel.

## Official bank maximization (2026-12-23, audit-driven)

Implemented from `docs/BANK-EXPANSION-AUDIT.md` (live counts that
day; server-gated = official gabarito + confidence ≥ 80 +
non-duplicate + year ≥ 2005, an upper bound — client standalone/
parser/subject gates accept less). Draw order is now: local bank
(strict official MC first, then official certo/errado, then
official last-resort-relaxed, then unofficial/own, AI last) →
strict expanded MC → capped certo/errado → ENEM → last-resort
relaxed official legs → OpenTDB/unofficial → AI capped last.

### Counts before/after (server-gated upper bounds)

| Pool | Before | After |
| --- | ---: | ---: |
| vestibulares MC | 6,321 | 6,329 (+8: UEM 7 + UFSC 1) |
| ensino-medio MC | 9,404 | 9,412 (+8) |
| All catalog bancas MC | 18,069 | 18,077 (33 bancas) |
| vestibulares certo/errado fill | 0 (manual only) | +4,659 upper bound (UnB 2,220 + PAS UnB 2,439), capped ≤20%/session |
| ensino-medio certo/errado fill | 0 | +2,439 upper bound (PAS UnB seriado only), capped ≤20%/session |
| concursos / vestibulinho / ENEM certo/errado | 0 | 0 (deliberate, see below) |
| Last-resort year ≥2000 MC | — | +261 aggregate (concursos +171, ensino-fundamental +90, vestibulares/ensino-medio/vestibulinho +0) |
| Last-resort confidence ≥70 MC | — | +246 aggregate (vestibulares +43, concursos +95, ensino-medio +59, vestibulinho +10, ensino-fundamental +48; pools overlap) |

- **UEM/UFSC + seed corrections**: UEM (7 gated MC) and UFSC (1)
  join vestibulares and ensino-medio — honest but immaterial
  (+0.13%/+0.09%). Stale `approxGated` seeds corrected to live
  counts (pas_unb 600→155, fempar 44→88, ueg/ifsul→0, ifpe 28,
  ifg 32, ifpa 43, iffar 40, ifsc 38). UFRJ Cálculo (68 gated,
  universitário) and the zero-gated bancas (UEL, UFRGS, UFPR,
  Unifesp, Colégio Naval, OBQ) stay out.
- **Certo/errado capped fill**: only after the strict MC leg
  leaves needs open, at most 20% of the session target counting
  certo/errado already drawn (5→1, 10→2, 20→4, 40→8, 60→12),
  assignment hard-capped, surplus never cached (banked surplus
  would break the cap in later local draws; banked certo/errado
  also draws after strict official MC). Existing standalone/
  missing-context gates unchanged — accepted yield will be far
  below 4,659. Vestibulares draws UnB+PAS UnB; ensino-medio
  draws PAS UnB only (seriado school exam). **Concursos is
  excluded**: UnB/PAS items are vestibular questions, and
  relabeling them as concursos civis/militares would be
  dishonest. Never vestibulinho (wrong level), never ENEM
  simulado core (wrong format), never Desafie-se. The provider
  requests `formato: "certo_errado"` batches explicitly with
  certo/errado pool sizes for offset sampling, `minCount`
  stop-early, dedup, and explicit official provenance tier.
  Session composition reports the certo/errado subset.
- **Last-resort relaxation, labeled**: final official legs before
  unofficial/AI, only while needs remain after strict MC +
  certo/errado cap + ENEM: (1) year ≥2000 with confidence ≥80,
  then (2) confidence ≥70 with year ≥2005 — one gate at a time,
  never both, never the default, never Desafie-se/ENEM core,
  surplus never cached. Hard floors in the provider clamp any
  caller: year <2000, confidence <70, duplicates and
  non-official gabarito are always rejected; confidence-relaxed
  formula-dense rows (roots/exponents/fractions/equations) stay
  rejected. Every admitted row carries a saved provenance note
  ("incluída só como último recurso…"), draws after strict
  official questions, and is counted in the session composition.
- **Somatória deferred, not faked**: 2,196 gated rows (UEM 1,923
  + UFSC 239 + UFRJ Cálculo 4 + 30 catalog) need a real
  multi-select/sum question type with proposition parsing,
  subset-sum gabarito validation, UI and scoring. Inventing sum
  options as multiple choice would fabricate distractors, so
  `evaluateExpandedRow` keeps rejecting `somatoria` until that
  type is explicitly authorized.
- **`com_imagem` unproven, not wired**: the audit's filtered
  requests against the `com_imagem` config returned HTTP 503
  (2026-12-23); payload shape and reliability remain unverified,
  so no figure-rescue provider was wired. Figure-reference rows
  keep being rejected; the official PDF link is preserved.
- Module preparation and the offline pack remain strict
  multiple-choice; certo/errado and relaxed legs are Praticar
  fill only. Answers stay hidden pre-attempt everywhere.
