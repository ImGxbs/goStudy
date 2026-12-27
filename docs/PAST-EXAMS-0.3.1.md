# Past exams (0.3.1) — coverage audit

Implemented 2026-12-26 at Gabriel's authorization: real previous
exams as a 0.3.1 feature. No APK build, push, or publication is
authorized by this document; Gabriel tests first.

## What shipped

- Entry card "Provas anteriores" in Praticar, below Simulado (the
  five approved modes are unchanged; this is not a sixth drawn mode).
- Two-screen catalog (Gabriel, 2026-12-27): screen 1 chooses the
  board — complete-booklet count, token search ("ETEC 2024" jumps
  straight to results), Continuar only with a real resumable
  session, grid of the fully-complete boards (every booklet
  complete; counts derived from the catalog, last used board
  first), and "Outras bancas" for partial boards, labeled amber.
  Tapping a board opens its page (screen 2): breadcrumb, year
  search, Completas/Todas/year chips, compact recent-first rows
  with real status (Continuar/Feita/Em andamento/Não iniciada
  from resume + exam history), an info sheet with coverage,
  annulled/missing numbers, timer kind and official source, and
  direct play. Back (on-screen, gesture, Android) unwinds one
  level and preserves the entry search. Partial is never
  disguised: rows and the info sheet state available/expected.
- Starting a booklet materializes its questions through the normal
  save path (dedup + provenance), creates a real exam record, and
  opens the existing simulado session: original order, timer with
  auto-finish, skip/back, question map with pending filter, pause,
  exact resume, figure prefetch, and the answer key only in the
  result/review. The session header shows the booklet title and
  each question's original number.
- Result states coverage honestly: complete booklet, or partial
  reconstruction with available/expected counts. "New session"
  from a past-exam result returns to the catalog, never to a
  random draw.

## Honesty rules (enforced in `past-exams-logic.ts`)

- Official provenance only. Unofficial banks (MMMLU/OAB/POSCOMP)
  never form a "real previous exam".
- Edition + original number come from the official external id
  (`expanded:etec-2024-1s-q008`, `official:etec-2027-2027/1-q48-…`),
  normalized so both providers merge into one edition.
- "Complete" requires a known format (ETEC 50 — 40 in 2023/1,
  the one edition exception — COTUCA 36 (24 in 2022), COTIL 48/40 in 2023,
  IFSC 28, IFSP 30, FAETEC 40, FUVEST 90, ENEM 90/day with
  day 2 starting at 91) **and** every slot present, annulled
  slots included (they occupy their original position).
- Holes are never filled with another exam, AI, or an unofficial
  bank. Missing original numbers are listed on the card.
- Timer: official duration only for a complete booklet with known
  duration; proportional (labeled) for partial known formats;
  3 min/question training pace (labeled) when the format/duration
  is unknown. Nothing invents an "official" time.
- Groups below 10 reconstructable questions stay in the question
  bank only; they are not listed as exams.
- Slots that fail materialization are dropped and downgrade a
  complete claim; they are never replaced.

## Exact audit of the embedded seed (2026-12-26)

Seed decoded locally: 15,852 rows (8,791 official).

- Official rows carrying edition + original number (including
  sub-items like `q002b`): 8,787 grouped slots in 470 edition
  groups. The app additionally excludes merged-question rows at
  decode, so an on-device catalog can be slightly smaller.
- Catalog listed (≥10 questions): **339 booklets, 8,039 questions**.
- **Complete booklets: 0.** Every known-format booklet is partial;
  quarantines (subject, figure, base text, formatting, extraction
  gates) removed slots from every edition.
- Known-format partial: 89. Unknown-format (coverage measured
  against the observed number span, never called complete): 250.
- Coverage buckets: ≥90% of span/format: 5; 70–90%: 25; 50–70%:
  97; <50%: 212.
- Best known-format coverage: COTIL 2017, 27/48 (56%); FUVEST 2006
  1ª fase, 49/100 (49%); COTUCA 2009, 18/36 (50%); ETEC 2019/1,
  24/50 (48%); ENEM 2019 dia 2 azul, 43/90 (48%).
- Largest reconstructions: UnB 2017 dia 2 (103 questions, numbers
  1–149, 46 missing in span), UnB 2019 dia 2 (100, 1–148),
  UnB 2024 conhecimentos 3 (89, 1–148).
- Catalog by board: UPE 44, EsPCEx 32, ENEM 27, PAS UnB 26, UnB
  22, ETEC 21, FUVEST 21, ENCCEJA 19, CEFET-MG 18, COTUCA 15,
  OBMEP 15, UNICAMP 15, IME 14, AFA 9, EPCAR 8, Escola Naval 7,
  OBF 7, COTIL 5, ITA 5, EFOMM 2, and 1 each of FEMPAR, IFES,
  IFFar, IFG, IFPA, IFPE, UERJ.

Conclusion at first delivery: partial reconstructions in
original order, honestly labeled; calling any booklet
"complete" would have been false.

## Priority booklets completed (2026-12-26)

Gabriel authorized completing the priority exams. ETEC
**2027/1, 2026/2, 2026/1 and 2025/1** were re-extracted from
the official cadernos + official gabaritos (curated manifest
URLs) and editorially recovered slot by slot: auto-extraction
passed 41/39/43/41 of 50; the remaining 36 slots were recovered
from the official PDF (figure crops hosted as WebP, shared base
texts attached to every dependent question, alternatives
repaired from the caderno text), and every subject was read
editorially (ETEC does not separate disciplines; EF disciplines
collapse to ciencias/portugues with the specific discipline as
secondary). Answer keys were validated against the official
gabaritos (no annulled questions in these four editions).

- Each booklet is now **50/50, complete**, original order,
  official 4h timer.
- The 75 partial seed rows of these editions were replaced by
  the complete 200; seed 15,852 -> **15,977** (official 8,916).
- Their 100 subject-quarantine ids were recovered; quarantine
  1,339 -> **1,239**.
- 32 figure references (25 new WebP crops in `figures/`,
  sha256-named, dimensions in the markdown). They render after
  the figures are pushed to the public repository — push still
  awaits Gabriel's test/approval, like the rest of 0.3.1.
- Staging + audit trail: `tools/priority-exams-2026-12-26/`
  (complete booklets as JSON) and
  `tools/apply-priority-exams-2026-12-26.mjs` (dry-run default,
  validates figures/dedup/counts before writing).
- Every other booklet remains a labeled partial reconstruction
  until the same per-edition recovery is authorized and done.

## Remaining ETEC booklets completed (2026-12-26)

Gabriel authorized resolving the other ETEC exams. The 21
remaining editions — **2025/2** (new: IDECAN, módulo 01, exact
CPS-hosted URLs added to the discovery manifest; the official
index does not list it), 2024/2, 2024/1, 2023/2, **2023/1
(40 questions, official 180 min — the only format exception)**,
2022/2, 2020/1, 2019/2, 2019/1, 2018/2, 2018/1, 2017/2,
2017/1, 2016/2, 2016/1, 2015/2, 2015/1, 2014/2, 2014/1,
2013/2, 2013/1 — were re-extracted from the official cadernos
+ gabaritos and editorially recovered slot by slot (staging +
audit trail in `tools/etec-remaining-2026-12-26/`, apply via
`tools/apply-etec-remaining-2026-12-26.mjs`, dry-run default).

- **All 25 ETEC editions are now complete** (24×50 + 40 =
  1,240 rows), original order, official timers (240 min;
  180 min for 2023/1).
- The 305 partial seed rows of the 20 seeded editions were
  replaced by 1,040 complete slots; seed 15,977 -> **16,712**
  (official 9,651, unofficial 7,061). Practice counts exclude
  the 3 annulled slots: 16,709 countable.
- Their 389 subject-quarantine ids were recovered; quarantine
  1,239 -> **850**.
- Dedup: 0 exact prompt+options collisions against the
  remaining seed and 0 within the new rows — no slot dropped.
  A question repeated across years still occupies its slot:
  catalog/session key off edition+number, and materialization
  falls back to the banked duplicate copy when dedup blocks
  the save.
- 358 figure references (45 in alternatives), 295 unique
  WebP crops in `figures/`, sha256-named with declared
  dimensions validated against the files. **None of the 295
  is hosted yet** — they render only after Gabriel approves
  pushing the figures to the public repository (plus the 25
  priority-booklet crops still awaiting the same push).
- Booklet emphasis recovered 2026-12-26 for all 25 editions:
  589/1,240 questions carry bold/italic/underline as printed
  (478/262/33 questions; 1,133/446/99 runs), plain text
  unchanged. Detail in `docs/QUESTION-FORMATTING.md`.

### Annulled policy (2020/1 Q23; 2017/2 Q30-Q31)

Officially annulled questions ship **with no gabarito**:
seed tuple payload `correctIndex: null` + field 20
`"annulled"` (decode rejects any flag/key mismatch), core
payload `correctIndex: number | null` with
`isAnnulledQuestion()` as the single source of truth
(persisted in the payload JSON, no DB migration).

- They occupy their catalog/session slot in original order,
  labeled "anulada" in the catalog card, the session, the
  result and the review (pt-BR + en-US). The booklet still
  reads complete with the official timer.
- They never enter drawn practice modes, fill, the virtual
  bank pool, or practice counts.
- Scoring: **excluded from the denominator** with an explicit
  result label — score-equivalent to crediting everyone,
  without a synthetic attempt polluting mastery/Elo/FSRS.
  Answering or leaving blank both just advance; no attempt
  is recorded. `gradeAnswer` returns ungraded (null) and
  `finishExam`/`sessionSummary` exclude annulled slots.
- Answer review shows "sem gabarito oficial", never a fake
  correct alternative.

## Limits

- Essay/redação slots are not reconstructed (objective questions
  only); the card does not claim them.
- Annulled questions outside the completed ETEC booklets are
  still excluded upstream and do not occupy slots; a booklet
  whose only gaps are annulled reads as partial until its
  annulment metadata is carried in the seed the same way.
- Runtime extraction of ETEC 2025/2 from the manifest: the
  gabarito also carries módulo 02 keys, so the parser
  conflict-excludes any number whose keys disagree (never
  guesses). The seed booklet was validated against the
  módulo 01 key editorially.
- `tools/audit-question-seed.mjs` (dry-run) still flags
  heuristic categories on the completed booklets (e.g.
  figure-as-base-text rows as "missing-base-text"); it was
  not applied — its quarantine would break booklet
  completeness. Runtime gates (merged/drawable) are the
  operative checks, and the seed ships 0 merged rows.
- Locally saved official questions merge into the catalog and win
  their slot over the seed copy; a student's own bank can only
  improve coverage, never fabricate it.
- Version bumped locally to 1.3.1 / versionCode 5
  (`app.json`, `package.json`, generated `android/app/build.gradle`).
  Build/push/publication await Gabriel's test and explicit approval.

## ENEM blue booklets completed (2026-12-26, local only)

Gabriel approved ETEC and set the process board by board: complete
one, he tests/approves, then the next. ENEM is implemented locally
and **stops here for his test/approval — no push, no build**.

- Scope: regular blue booklet, both days, **2009-2026**. Other
  colors, reaplicação/PPL, ledor/libras/adapted versions are not
  separate booklets in this delivery.
- Catalog model: 2009 has 2 booklets; 2010-2026 each day with a
  foreign-language choice becomes Inglês and Espanhol booklets
  sharing the 85 common slots (stored once) plus their own 5
  variant slots. Result: **53 complete ENEM booklets, 90/90 each**,
  from **3,325 printed ENEM rows** in the seed.
- Seed after ENEM: **19,337** rows (12,276 official, 7,061
  unofficial); practice-countable **19,322** after excluding 15
  annulled slots (3 ETEC + 12 ENEM). Seed counts index regenerated:
  19,322 questions / 859 buckets.
- Official timers by cover-verified era: 2009-2016 D1 270/D2 330;
  2017 D1 330/D2 270; 2018-2026 D1 330/D2 300 minutes.
- Annulled ENEM slots (12, no invented gabarito): 2009 D2 Q101;
  2018 D2 Q163; 2020 D2 Q135/Q157; 2021 D2 Q138; 2022 D2 Q157;
  2023 D2 Q164; 2024 D2 Q129; 2025 D2 Q123/Q132/Q174; 2026 D2 Q159.
- Sources: official INEP booklet/gabarito PDFs (Wayback captures of
  the official INEP URLs while download.inep.gov.br was unreachable
  from the VM). Two documented exceptions: ENEM 2010 gabarito PDF
  was not archived, so keys were cross-checked in two independent
  concordant transcriptions; ENEM 2026 D2 blue PDF was not archived,
  so content/figures come from the official yellow booklet,
  renumbered to blue by stem identity with blue+yellow gabaritos
  agreeing letter-for-letter.
- Figures: 1,909 ENEM figure references, 1,833 unique WebP crops,
  1,204 ENEM rows with at least one figure; every referenced file
  exists locally in `figures/`. **They do not render in Expo Go
  until Gabriel separately authorizes pushing only the referenced
  ENEM figures** (no code/seed push, no build implied).
- Formatting: 1,790/3,325 ENEM rows carry detected booklet emphasis
  (1,223 bold, 737 italic, 382 underline; overlaps allowed).
- Honest limits: extraction repairs were needed where PDF text
  layers interleave columns/formulas (967 logged repair records in
  the local pipeline report, including dataset-scaffold option
  repairs, option-region crops, 2021 broken-glyph repair and 5
  manual 2021 column repairs). 72 options in 30 rows are explicitly
  labeled figure alternatives. Subject inside each official area is
  preserved/classified restricted to that area; module/subtopic
  remain inferred at runtime, not stored. INEP license wording is
  not treated as settled; rows carry attribution/rights-of-the-board
  wording.
- Pipeline: `tools/enem-complete-2026-12-26/` (`extract.py`,
  `gabarito.py`, `audit.py`, `subject.py`, `assemble.py`,
  `apply.py`; dry-run by default except explicit `--write`).
- Verification: `question-seed-logic.test.ts` +
  `past-exams-logic.test.ts` pass (31 tests), including 53/53 ENEM
  complete, 0 merged seed rows, exact figure counts; `tsc --noEmit`
  passes. Device test by Gabriel is still the verdict.

## FUVEST 1ª fase booklets completed (2026-12-26, local only)

Gabriel approved ENEM and named the next board: FUVEST. It is
implemented locally and **stops here for his test/approval — no
push, no build, no next board**.

- Scope: 1ª fase objective booklets **2005-2027**, one canonical
  version per year (V 2005-2021, K 2022-2024, V1 2025-2027).
  Formats: 2005-2006 = 100 questions, 2007-2026 = 90, 2027 = 80;
  300 minutes throughout. The 2ª fase is discursive/essay and is
  not reconstructed by this objective feature.
- Result: **23 complete FUVEST booklets, 2,080 slots**. The 628
  partial rows were replaced; seed is now **20,789** rows
  (13,728 official, 7,061 unofficial), practice-countable
  **20,769** after excluding 20 annulled slots (3 ETEC + 12 ENEM
  + 5 FUVEST). Seed counts index regenerated: 20,769 / 851 buckets.
  FUVEST rows live in new seed chunks 11-12.
- Gabaritos: official per-version and correspondence tables were
  parsed independently and agree for all 23 years; the 617
  previously banked canonical slots agree with the official keys
  617/617. Annulled (no invented gabarito): 2014 Q51, 2016 Q43,
  2022 K Q90, 2026 V1 Q3, 2027 V1 Q23.
- Double-accepted answer: **2024 prova K Q9 accepts D and E** in
  the official gabarito. The payload gained `alsoCorrectIndices`
  (seed tuple field 21); grading accepts either, both highlight
  in feedback and both show in the answer key. It is not treated
  as annulled and neither letter was silently dropped.
- Sources: official FUVEST booklet/gabarito PDFs (manifest with
  URLs + SHA-256 in `tools/fuvest-complete-2026-12-26/`). Direct
  access from the VM had certificate/proxy failures, so downloads
  used an unverified TLS context, verified by PDF magic, exact
  official Content-Length and recorded SHA-256.
- Figures: 1,741 FUVEST figure references (787 in prompts, 705
  rows with a prompt figure), 1,689 unique WebP crops, every
  referenced file exists locally in `figures/`. **They do not
  render in Expo Go until Gabriel separately authorizes pushing
  only the referenced FUVEST figures** (no code/seed push, no
  build implied).
- Formatting: 1,149/2,080 FUVEST rows carry detected booklet
  emphasis (624 bold, 829 italic, 217 underline; overlaps
  allowed). Honest limits: 2006 emphasis is unrecoverable from
  its opaque Type3 fonts; 2021's text layer is garbled Type3, so
  its text comes from Portuguese OCR over the official pages
  (emphasis not recoverable there either); 2018 question numbers
  are digit images, taken from their 90 image clusters in booklet
  order. No emphasis was invented.
- Repairs: 666 logged repair records, including 581 explicitly
  labeled figure alternatives where the distinguishing content
  is graphical (option-region crops, visual assignment, distinct
  slice crops so no figure URL repeats within a row).
- Subject: official section headers in 2005/2006 (200 rows);
  English by stopword rule (113); otherwise a classifier trained
  on non-FUVEST seed labels (1,767), recorded per row in the
  provenance note — not an editorial read of every slot, and
  module/subtopic remain inferred at runtime. The 292 FUVEST
  subject-quarantine ids were recovered; 556 remain quarantined.
- Pipeline: `tools/fuvest-complete-2026-12-26/` (`manifest.json`,
  `extract.py`, `gabarito.py`, `subject.py`, `assemble.py`,
  `apply.py`, `audit.py`; dry-run by default except explicit
  `--write`).
- Verification: `past-exams-logic.test.ts` +
  `question-seed-logic.test.ts` + `seed-count-logic.test.ts`
  pass (36 tests), including 23/23 FUVEST complete, exact
  annulled/double-answer slots, 0 merged seed rows and exact
  figure counts; `tsc --noEmit` passes. Device test by Gabriel
  is still the verdict.

## COTUCA objective booklets completed (2026-12-26, local only)

Gabriel approved FUVEST and named the next board: COTUCA (chosen
as faster than UNICAMP). It is implemented locally and **stops
here for his test/approval — no push, no build, no next board**.

- Scope: objective booklets in the official COTUCA archive —
  2009-2020 (36 questions, 5 alternatives, 210 min), 2022
  (24 questions, 4 alternatives, 150 min — the format
  exception), 2023/2024/2025/2027 (36/4, 210 min). 2007/2008
  are discursive (expectativa de resposta), 2021 had no exam,
  and 2026 is absent from the official archive list. Redação
  is not reconstructed or claimed.
- Result: **17 complete COTUCA booklets, 600 slots**. The 225
  partial rows (190 slots + 35 sub-item 'b' duplicates) were
  replaced; seed is now **21,164** rows (14,103 official,
  7,061 unofficial), practice-countable **21,143** after
  excluding 21 annulled slots (3 ETEC + 12 ENEM + 5 FUVEST +
  1 COTUCA). Seed counts index regenerated: 21,143 / 823
  buckets. COTUCA rows live in new seed chunk 13.
- Gabaritos: the page-1 quadro of each official booklet; the
  190 previously banked slots agree 190/190 with the official
  keys. **2020 Q19 is officially annulled** (quadro '*') and
  ships with a null correctIndex + tuple field 20 "annulled".
- Figures: 609 COTUCA figure references, 543 unique WebP crops,
  every referenced file exists locally in `figures/`. **They do
  not render in Expo Go until Gabriel separately authorizes
  pushing only the referenced COTUCA figures** (no code/seed
  push, no build implied).
- Formatting: 318/600 COTUCA rows carry detected booklet
  emphasis (159 bold, 232 italic, 133 underline; overlaps
  allowed). Honest limits: equation-heavy alternatives whose
  text layer is fragmented/private-use glyphs ship as labeled
  figure crops of the official page (253 graphic alternatives,
  185 option-region crops + 53 visual assignments + 15 manual
  grid cells for the three marker-less graphic questions:
  2010 Q15, 2012 Q14/Q15, 2014 Q25); no alternative text was
  invented. Shared base texts attach to every dependent
  question (155 rows).
- Subject: structural booklet range (Português/Matemática/
  Ciências, 200 rows each; 2022 ranges are 1-8/9-16/17-24);
  no specific-discipline secondary is claimed from the old
  partial labels. Module/subtopic remain inferred at
  runtime. Runtime manifest (`official-archives.ts`) now pins
  the exact COTUCA format per era and lists 2009-2027 objective
  editions (17 entries).
- Pipeline: `tools/cotuca-complete-2026-12-26/`
  (`manifest.json` with official URLs + SHA-256, `extract.py`,
  `assemble.py`, `apply.py`, `audit.py`; dry-run by default
  except explicit `--write`).

## UNICAMP objective booklets completed (2026-12-26, local only)

- Scope: regular 1ª fase objective 2011-2027 (2011-2014: 48
  questions + Redação in the booklet, stripped; 2015-2020: 90;
  2021: two distinct 72-question exams, dia 1 humanas/exatas
  and dia 2 biológicas/saúde, 240 minutes; 2022-2027: 72,
  300 minutes) plus Vestibular Indígena 2019-2026 (8 editions
  × 50, Redação stripped). All 4 alternatives a-d. One
  canonical version per exam (Q-pair versions; pairs are the
  same questions permuted), preferring the version already in
  the seed. Indígena cover durations conflict with the
  resolução in some editions (covers 4h in 2021/2022, 5h in
  2019 and 2023-2026; 2024/2025 applied in 4h), so the
  catalog keeps Indígena duration null.
- Result: **26 complete UNICAMP booklets, 1,708 slots** (1,308
  regular + 400 Indígena). The 439 partial rows were replaced;
  seed is now **22,433** rows (15,372 official, 7,061
  unofficial), practice-countable **22,405** after excluding
  28 annulled slots (3 ETEC + 12 ENEM + 5 FUVEST + 1 COTUCA +
  7 UNICAMP). UNICAMP rows live in new seed chunk 14.
- Gabaritos: official COMVEST keys per version pair (2011-2014
  four-column tables, 2015-2023 one page per pair, 2024-2027
  one PDF per pair, Indígena single table; retified keys such
  as Indígena 2026 "33* C" are valid answers, "*" alone is
  annulled). The 339 previously banked same-version slots
  agree 339/339 with the official keys. **7 officially
  annulled slots**: regular 2019 Q60, 2021 dia 2 Q48, 2022
  Q42, 2023 Q23, 2025 Q53; Indígena 2019 Q23 and 2022 Q23 —
  each ships with a null correctIndex + tuple field 20
  "annulled". The 2018 gabarito PDF is image-only: its Q/X
  table was transcribed from the rendered official page and
  asserted against Portuguese OCR on every pipeline run (73
  of 90 letters OCR-read, all agreeing; the 17 unread cells
  are exactly the remaining "C"s).
- Figures: 1,234 UNICAMP figure references, 1,054 unique WebP
  crops, every referenced file exists locally in `figures/`.
  **They do not render in Expo Go until Gabriel separately
  authorizes pushing only the referenced UNICAMP figures**
  (no code/seed push, no build implied).
- Formatting: 931/1,708 UNICAMP rows carry detected booklet
  emphasis (393 bold, 671 italic, 126 underline; overlaps
  allowed). Honest limits: equation-heavy alternatives whose
  text layer is fragmented/private-use glyphs ship as labeled
  figure crops of the official page (140 graphic alternatives;
  61 duplicate-option crops, 38 option-region crops, 16
  visual assignments, 25 slice/text fallbacks); a few
  piecewise/matrix stems keep garbled glyph fragments next to
  their figure crop. No alternative text was invented. Shared
  base texts attach to every dependent question (155 rows).
- Subject: no fixed ranges assumed (UNICAMP booklets carry no
  reliable per-question section headers and mix
  interdisciplinary slots). Classifier trained on non-UNICAMP
  seed labels (1,619 rows), English stopword rule (70), old
  same-version label as auxiliary vote (19); agreement with
  the 439 old partial labels is ~71% and português is
  overpredicted on long base texts — recorded per row in the
  provenance note, not an editorial read. The 16 UNICAMP
  subject-quarantine ids were recovered (540 ids remain).
  Module/subtopic remain inferred at runtime.
- Pipeline: `tools/unicamp-complete-2026-12-26/`
  (`manifest.json` with exact official URLs + SHA-256 + bytes,
  `extract.py`, `gabarito.py`, `subject.py`, `assemble.py`,
  `apply.py`, `audit.py`; dry-run by default except explicit
  `--write`). COMVEST partial reproduction with citation
  "Comvest / Vestibular Unicamp {ano}" in every row.

## Booklets that did not open — redação contamination (2026-12-26)

Gabriel, after the memory root fix: "algumas provas simplesmente
não abrem, porém o app não crasha". Exact cause: 8 seed rows
whose last option swallowed the following booklet pages —
ENEM dia-1 Q45 (2017, 2018, 2020, 2021, 2022, 2023) carries the
**INSTRUÇÕES PARA A REDAÇÃO** section inside option E, UNICAMP
Indígena 2022 Q50 carries **PROPOSTA 1 REDAÇÃO** inside option D,
and the annulled ENEM 2021 dia-2 Q138 option E carries a garbled
duplicate stem layer. Those options run 2,606–6,730 chars,
violating the question schema (`optionText` max 2,000), so
`createQuestion` threw during materialization and the whole
booklet failed to open behind a generic error. ENEM 2021 Q45's
prompt had also swallowed its options + the redação section
(5,538 chars).

Fix, three layers:

- **Data**: `tools/repair-past-exam-contamination-2026-12-26.py`
  truncates the 9 contaminated fields at the exact marker (real
  option/stem text untouched, nothing invented), rewrites chunks
  9/10/14, seed count unchanged (22,433); indexes regenerated
  (22,405 countable, 15,372 slots). Whole-seed guard in the
  script: no prompt > 10,000, no option > 2,000 remains.
- **Decode/index gates**: `tupleToCandidate` and the index
  generator mirror the schema option limit, so a future
  contaminated row quarantines at decode and never enters the
  catalog/counts instead of killing materialization.
- **Isolation**: booklet materialization retries a failed
  subject batch item by item (`isolateBatchFailures`); a bad
  slot lands in `droppedNumbers` and the exam still opens.
  Start failures and dropped slots are logged to local
  diagnostics (`past_exam_start_failed` /
  `past_exam_slots_dropped`, booklet id only, no content)
  instead of vanishing into the generic error.

Regression tests: oversized-option decode quarantine, batch
isolation, and a whole-seed sweep asserting no schema-rejectable
option/prompt and no redação marker in any option, with the
repaired ENEM 2022/2021 and UNICAMP rows pinned exact.

## COTIL objective booklets completed (2026-12-26, local only)

Gabriel approved UNICAMP (after the crash/contamination fixes)
and named the next board: COTIL (chosen as faster than UPE). It
is implemented locally and **stops for his test/approval** — no
push of code/seed/figures, no build, no next board.

- Scope: objective booklets in the official COTIL archive
  (`cotil.unicamp.br/processo_seletivo/provas-anteriores`) —
  2016-2019 (50 questions, 180 min; 2016 with 5 alternatives,
  2017-2019 with 4), 2023 (40/4/180), 2024-2026 (48/4/210).
  2021/2022 were histórico-escolar selection (no exam); 2020 is
  absent from the official archive. Redação proposal and
  instructions are stripped; its base texts double as question
  base texts in 2024-2026 and attach to the dependent
  Português questions.
- Result: **8 complete COTIL booklets, 384 slots**. The 110
  partial rows were replaced; seed is now **22,707** rows
  (15,646 official, 7,061 unofficial), practice-countable
  **22,678** after excluding 29 annulled slots (3 ETEC + 12
  ENEM + 5 FUVEST + 1 COTUCA + 7 UNICAMP + 1 COTIL). COTIL
  rows live in new seed chunk 15, license append-only index 9.
  Counts index regenerated: 22,678 / 803 buckets; past-exam
  slot index: 15,646 slots, 16 chunks.
- Gabaritos: official sources per era — 2016-2019 the correct
  alternative printed in red in `prova_com_respostas` (resoluções
  never copied); 2023 filled bubbles on the official gabarito
  sheet, **Q23 officially annulled** (null correctIndex + tuple
  field 20 "annulled"); 2024/2025 image-only gabarito read
  visually and by geometric mark detection, both agreeing;
  2026 prova comentada "ALTERNATIVA CORRETA" letters only.
  **2018 Q36 officially accepts a and b** (`alsoCorrectIndices`).
  The 110 previously banked slots agree 110/110 with the
  official keys.
- Figures: 341 COTIL figure references in rows, 196 unique
  WebP crops, every referenced file exists locally in
  `figures/`. **They do not render in Expo Go until Gabriel
  separately authorizes pushing only the referenced COTIL
  figures** (no code/seed push, no build implied).
- Formatting: 182/384 COTIL rows carry detected booklet
  emphasis (129 bold, 65 italic, 96 underline; overlaps
  allowed). 21 graphic/equation alternatives ship as labeled
  figure crops of the official page; no alternative text was
  invented. Shared base texts attach to dependent questions
  (94 rows carry a base-text marker). Honest limits: two-column
  poem layout (2018 "Menor Abandonado") interleaves verses in
  reading order; some math glyphs from the PDF text layer are
  Indic-digit fragments next to their figure crops.
- Subject: structural ranges where the booklet is ordered
  (2016-2018: 15 Português / 15 Matemática / 15 Ciências / 5
  atualidades; 2023: 10/6/12/12 Português/Humanas/Matemática/
  Ciências; 2024-2026 declared 12/12/8/8/8). 2019 is
  thematic/interdisciplinary (urbanização) and 2016-2018
  atualidades are classified by content keywords, with the old
  partial row subject winning when present; specific
  disciplines ride as secondary (30 rows). The 3 COTIL
  subject-quarantine ids were recovered (537 ids remain).
  Module/subtopic remain inferred at runtime.
- Gate (Gabriel, 2026-12-26: "Não quero isso acontecendo mais,
  pode frustrar os usuários"): a gate test opens **every**
  catalog booklet by decode-by-ref and validates every slot
  against materialization rules before any banca delivery is
  reported; see `apps/mobile/src/practice/past-exams-gate.test.ts`
  (387 catalog booklets, 152 complete, 16,506 slots validated,
  0 failures on the COTIL seed).
- Pipeline: `tools/cotil-complete-2026-12-26/`
  (`manifest.json` with exact official URLs + SHA-256 + bytes,
  `gabarito.json`, `extract.py`, `assemble.py`, `apply.py`,
  `audit.py`; dry-run by default except explicit `--write`).

## EsPCEx complete booklets (2026-12-26, local only)

- Scope: every application year 2005-2026, 48 catalog
  booklets. Modern two-day format 44/56 (2012 ran 330
  min/day, else 270); 2015+ subjects separated, 2012-2014
  Física/Química and Geografia/História combined ranges split
  in halves; 2011 four subject booklets (30/30/40/45);
  2008-2010 two booklets (28/48, 270 min); 2006/2007
  Português + Matemática/Geografia/História (64 slots, 240
  min, no Física/Química/idioma booklet in the official
  archive); 2005 three booklets, Física/Química/Idioma as
  Inglês and Espanhol variants sharing common slots 1-28
  (stored once, variant groups carry 29-42).
- Rows: 835 partial rows replaced by 2,117 stored rows
  (2,145 catalog slots counting both 2005 language variants;
  2,103 slots per variant set). Seed is now 23,989 (official
  16,928 incl. 40 annulled, unofficial 7,061; 23,949
  countable). EsPCEx rows live in chunk 16, license index 10.
- Gabaritos: official keys for all 48 catalog booklets;
  11 annulled slots (2006 MGH Q4, 2008 FQGH Q43, 2012 dia1
  Q14, 2012 dia2 Q11, 2014 dia1 Q10, 2015 dia1 Q2, 2015
  dia2 Q2, 2020 dia2 Q39, 2025 dia1 Q2, 2026 dia1 Q31,
  2026 dia2 Q9), no double answers. The 836 previously
  banked slot checks agree 836/836 with the official keys.
- Figures: 1,327 EsPCEx figure references in rows, 1,110
  unique WebP crops, every referenced file exists locally in
  `figures/`. **They do not render in Expo Go until Gabriel
  separately authorizes pushing only the referenced EsPCEx
  figures** (no code/seed push, no build implied).
- Formatting: 898/2,117 EsPCEx rows carry detected booklet
  emphasis (566 bold, 198 italic, 431 underline; overlaps
  allowed). 598 graphic/equation alternatives ship as
  labeled figure crops of the official page; no alternative
  text was invented. Shared base texts attach to dependent
  questions (315 rows). Honest limits: 2023/2024 booklets are
  scanned image-only in every source obtained, so their text
  comes from OCR (RapidOCR, pt) with figure regions detected
  as ink clusters; emphasis is not recoverable there and was
  not invented, and equation fragments may ship as figure
  crops. Provenance: official booklets via Wayback snapshots
  of espcex.eb.mil.br where available; later years transported
  by mirror copies of the intact official booklet (Curso
  Maciel), recorded per-entry in the manifest; no prep-course
  resolution, commentary or classification was copied.
- Subject: structural ranges per era (combined ranges split
  in halves, validated against old rows); one old-row subject
  disagreement rides as secondary. Module/subtopic remain
  inferred at runtime.
- Gate: `past-exams-gate.test.ts` on the EsPCEx seed reports
  403 catalog booklets, 200 complete, 17,832 slots validated,
  0 failures.
- Pipeline: `tools/espcex-complete-2026-12-26/`
  (`manifest.json`, `gabarito.json`, `extract.py`,
  `ocr_extract.py`, `assemble.py`, `apply.py`, `audit.py`;
  dry-run by default except explicit `--write`).

## UPE complete booklets (2026-12-26, local only)

- Scope: SSA1/SSA2/SSA3, dia 1 and dia 2, processo/ingresso
  2013-2027 — 90 official booklets, 135 catalog booklets
  counting dia 1 Inglês/Espanhol variants (common slots stored
  once). Old discipline format: SSA1/2 44/46, SSA3 42 (+
  redação, not reconstructed) / 58; integrated format rolls out
  SSA1 from 2023, SSA2 from 2024, SSA3 from 2025 (45/45;
  SSA3 dia 2 = 50). Durations 240 min (SSA1/2) and 270 min
  (SSA3). The 2021 SSA2 dia 2 reaplicação booklet is not
  included.
- Rows: 855 partial rows replaced by 4,464 stored rows, then
  the retry of the 4 partial catalog entries (Gabriel,
  2026-12-26) added 20 rows, and the complete copy Gabriel
  supplied for 2022 SSA2 dia 2 added the last 9: 4,493 stored
  rows (6,153 catalog slots counting both dia 1 language
  variants). Seed is now 27,627 (official 20,566 incl. 166
  annulled, unofficial 7,061; 27,461 countable). UPE rows
  live in chunk 17, license index 11.
- Completeness: 135/135 catalog booklets complete. Retry:
  2026 SSA2 dia 2 completed 45/45 (Q27/Q35 by visual
  transcription of the official scan; contaminated neighbours
  Q26/Q34/Q28/Q36 repaired the same way, Q34 annulled,
  Q28 subject corrected to fisica) and 2025 SSA3 dia 1
  completed Inglês 45/45 and Espanhol 45/45 (11 missing slots
  recovered; shifted/contaminated neighbours Q10-Q14, Inglês
  Q18/Q20/Q22/Q23 and Espanhol Q18-Q20 repaired by visual
  transcription, every slot checked against the official
  definitive gabarito). 2022 SSA2 dia 2 completed 46/46:
  the official processo2022 PDF is truncated on the UPE
  server (pages 20-32 blank) and its text layer garbles
  Q1-30; text Q31-46 came from the official UPE mirror
  (ppgpeh.upe.br), and Gabriel supplied a complete
  re-typeset copy (33 pages, SHA-256 in the manifest)
  whose text matches the mirror token-for-token on Q31-46.
  Q1-30 were re-extracted clean from the copy (official
  figure crops kept), the 9 figure slots (32, 34, 35, 37,
  38, 40, 43, 44, 45) cropped from the copy, and Q44's
  command line transcribed from the rendered page. No slot
  was invented to fill it.
- Gabaritos: official definitive keys for all 90 booklets;
  126 annulled rows (170 catalog annulled slots counting
  common dia 1 slots in both variants), no invented key.
  Three double answers preserved: 2027 SSA1 dia 2 Q36 (A/B),
  2027 SSA2 dia 1 Q43 (C/E), 2027 SSA3 dia 1 Inglês Q20
  (D/E).
- Figures: 4,236 UPE figure references in rows (prompt +
  options), 3,911 unique WebP crops, every referenced file
  exists locally in
  `figures/`. **They do not render in Expo Go until Gabriel
  separately authorizes pushing only the referenced UPE
  figures** (no code/seed push, no build implied).
- Formatting: 3,391/4,493 UPE rows carry detected booklet
  emphasis (3,024 bold, 1,284 italic, 606 underline; overlaps
  allowed). Graphic/equation alternatives ship as labeled
  figure crops of the official page; no alternative text was
  invented. Shared base texts attach to dependent questions.
  Honest limits: most of 2025 SSA3 dia 1 and 2026 SSA2 dia 2
  still comes from OCR (RapidOCR) of image-only scans, with
  most accents and emphasis unrecoverable and not invented —
  only the retry-recovered slots and repaired neighbours
  (36 rows) are visual transcriptions with real accents and
  emphasis; 2025 SSA2 dia 2 mixes a text layer with image
  pages OCRed the same way. 2022 SSA2 dia 2 Q31-46 come
  from the official mirror's text layer and Q1-30 plus the
  9 figure crops from the complete copy Gabriel supplied,
  cross-checked against the mirror and the gabarito.
- Subject: by provenance wording, structural discipline
  ranges on 3,481 rows, area-restricted classifier on 986
  rows and editorial/retry reading on 17 rows — classifier
  and editorial subjects are inference, not editorial reading
  slot by slot. Secondary subject on 197 rows.
  Module/subtopic remain inferred at runtime.
- Gate: `past-exams-gate.test.ts` on the completed seed
  reports 494 catalog booklets, 335 complete, 23,251 slots
  validated, 0 failures.
- Pipeline: `tools/upe-complete-2026-12-26/`
  (`manifest.json` with exact official URLs + SHA-256 + bytes,
  `gabarito.json`, `extract.py`, `ocr_extract.py`,
  `assemble.py`, `apply.py`, `audit.py`,
  `retry-integrate-2026-12-26.py`,
  `complete-2022-ssa2-dia2-uploaded.py`; dry-run by default
  except explicit `--write`).
