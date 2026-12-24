# Seed audit — 18,250 rows (formatting/rendering/math/alternatives/provenance/subject/difficulty/drawable)

2026-12-24. Scope: the embedded seed after the formatting audit
(19,299 → 18,436) and figure quarantine (→ 18,250), plus Gabriel's
rescue-over-quarantine direction: extract the figure from the
respective official exam whenever the official PDF is accessible,
QA with no alternatives/gabarito in the crop, host at the GitHub
repo ROOT (`<sha256>.webp`, app downloads on demand, root-layout
zip prepared when binary upload is limited), quarantine only what
cannot be rescued. No push/APK in this pass.

Coordination note: a parallel extraction run was actively adding
crops to `~/workspace/gostudy-figures/figures/` while this audit
ran (30 → 56 files during the audit window; manifest not yet
rewritten), and app/discovery/image-cache files were being edited
in parallel. This pass therefore changed only
`tools/audit-question-seed.mjs` (gates/repairs, dry-run verified)
and this doc; it did **not** rewrite seed chunks, the extractor,
the manifest, or app code, so the extraction/integration pass can
apply `node tools/audit-question-seed.mjs --write` together with
the figure markdown and count updates in one step.

## Composition (exact)

- Providers: expanded 10,326 · MMMLU 5,777 · OAB 1,183 ·
  official-archive (ETEC) 855 · POSCOMP 109.
- Tier: official 11,181 · unofficial 7,069 (every unofficial row
  carries `sourceName`: MMMLU 5,777 / OAB-FGV 1,183 / POSCOMP 109).
- Type: multiple-choice 15,070 (4 options 9,034 · 5 options 6,036)
  · true/false 3,180 (correct 1,667 · incorrect 1,513).
- Difficulty (estimate, never official): easy 2,663 · medium
  10,923 · hard 4,664. By construction it is a banca-tier estimate
  (ENEM all medium, ETEC/CEFET-MG all easy, IME/ITA/OAB/POSCOMP
  all hard); empirical re-tiering exists at draw time. No
  out-of-range difficulty values.
- Subjects: 23 keys, zero `geral`/unknown, catalog id always
  equals subject when present. Largest: matematica 3,515, fisica
  1,667, historia 1,589, portugues 1,447. 2,994 rows carry the
  "Matéria classificada automaticamente" provenance note
  (grouping label only, ~79% holdout — expect roughly 600
  misgrouped, never provenance). Vestibulinho pool subjects are
  all in the ingresso-técnico set plus small sociologia/artes/
  filosofia tails (23/14/6).
- Provenance: attribution empty 0 · sourceUrl null/invalid 0 ·
  sourceUrl plain-http 149 (IFG/ETEC citations; not image URLs) ·
  official banca null 0 · year null 5,777 (exactly the MMMLU rows)
  · year range 2005–2027 · provider↔license↔tier consistent on
  every row. Unofficial rows with a banca name: 1,292 (OAB/POSCOMP,
  marked unofficial by tier + sourceName + attribution).
- Structural: tuple length ≠17: 0 · duplicate externalId: 0 ·
  correctIndex out of range: 0 · empty alternatives: 0 ·
  duplicate alternatives (normalized): 0 · `Questão NN` inside an
  alternative: 0 · leading item number/header: 0 · checkbox/letter
  prefixes: 0 (before this pass's `?`-bullet find, below).
- Near-duplicate prompts: 131 groups / 336 rows, mostly generic
  stems ("The author concludes that") with different base text;
  41 groups share the full option set (UNICAMP QZ/RY/SX variants).
  Draw-time dedup (`dedupPool`) already collapses these; bank
  count includes them.
- Longest alternative is the key in 3,724/15,070 MC rows (24.7%,
  no exploitable bias). correctIndex distribution 3,076 / 3,502 /
  3,619 / 3,704 / 1,169 (E only exists on 5-option rows).

## New defects found (exact) and disposition

Deterministic repairs + quarantine implemented in
`tools/audit-question-seed.mjs` and dry-run verified (seed not
rewritten in this pass, see coordination note):

| Defect | Rows | Disposition |
|---|---:|---|
| IME prompt is only `Valor: 0,x` (stem lost, unanswerable) | 7 | **Quarantine** `valor-only-prompt-missing-stem` |
| Literal `\t/1` texto-base marker in prompt (PAS/UnB) | 12 | Repair: strip marker |
| ETEC 2014/1 alternatives prefixed `?` (bullet glyph) | 18 | Repair: strip `?` |
| Next-section tail in last alternative (`PARA AS QUESTÕES…`, `Utilize a tabela…`) | 9 found, 7 repaired, 2 in quarantined Valor rows | Repair: truncate at marker |
| Cyrillic `у` for `≈` (FUVEST 2014 q15) | 1 | Repair: `≈` |
| C1 control `\x85` ellipsis (MMMLU management) | 1 | Repair: `…`; C1 range added to control detector |
| `fl uxo` ligature split (ETEC 2023) | 1 | Repair: `fluxo` |
| LaTeX commands renderer drops backslash on (`\texttt{}`, `\texto{}`, `\top`, `\nabla`, `\oplus`, `\lceil/\rceil`, `\ell`, `\star`, `\dotsb`) | 8 rows repaired under glyph category | Repair: fold to school glyph/content |
| Space-before-punctuation / whitespace residue | 19 found | 12 repaired; 2 remain (fraction option, ellipsis), rest false positives from image markdown |

Dry-run result with the new gates: found-unique 251 rows,
repaired-unique 47+, quarantined 7, **total 18,250 → 18,243**
(official 11,181 → 11,174, unofficial 7,069, ETEC 883,
vestibulinho 1,931). Remaining detector hits are the known
deliberate keeps: figure-reference-transcribed-kept 166,
options-embedded-in-prompt 10 (quoted in base text),
option-ends-comma/semicolon 21 (continuation stems),
space-before-punctuation 2, glyph 1 (`fl oz`, legitimate).

## Rendering / math (counts; renderer-side items flagged)

- Image rows: 30, all root-hosted markdown
  `![figura|WxH](https://raw.githubusercontent.com/ImGxbs/goStudy/main/<sha>.webp)`;
  zero `figures/` URLs in seed. Verified live 2026-12-24: root URL
  200, `figures/` path 404 — files must be uploaded to the repo
  root, not `figures/`. Manifest (30 figures / 30 questions /
  1,026,876 bytes) hashes match `figures/` on disk; its
  `repoPath`/`file` fields still say `figures/<sha>.webp` and must
  be corrected to root layout at integration (the parallel
  extractor already emits root `file` fields).
- Malformed image markdown 0 · SVG URLs 0 · http image URLs 0 ·
  images inside alternatives 0 · HTML entities 0 · mojibake 0 ·
  control/PUA 0 after repairs. "HTML tag" hits (456) are `<url>`
  citations and inequalities; "answer leak" hits (23) are
  "assinale a alternativa correta:" with no letter — false
  positives, no gabarito leak in seed.
- Math: `$…$` rows 545 · `\frac` 54 rows / `\sqrt` 16 / `√` 114 ·
  caret/underscore 601 · standalone-`=` scrambled equations 10
  rows (AFA/IME/UNICAMP systems; options are scrambled equation
  fragments — figure crop of the equation block is the rescue,
  otherwise quarantine candidates) · flattened unit exponents 10 ·
  unbalanced braces 11 · unbalanced prompt parens 180 (mostly
  legitimate citations/math).
- **Renderer risk (not seed-fixable):** 347 rows contain `R$`,
  207 with ≥2 `R$` in one field. The math parser's `$…$` pairing
  can treat text between two currency amounts as LaTeX
  (`R$3,00 e R$4,00`). Gate belongs in `math-logic` (exclude `$`
  preceded by `R`), with a regression test; do not mangle seed
  currency text.
- Unknown-LaTeX remainder after seed folds: `\binom/\dbinom`,
  `\norm`, `\overline`, `\underline`, `\hphantom`, translated
  MMMLU commands (`\grande`, `\recebe`, `\em` for ∈) — renderer
  gate or per-row rescue, not deterministic seed repair.
- Prompt length p50 213 / p95 1,139 / p99 1,951 / max 7,933 chars;
  4 prompts >4,000; 39 alternatives >600 chars; 99 rows with a
  >50-char token (mostly image URLs, which render as images).

## Drawable / figure rescue state

- Seed strong figure-reference candidates without an image: 398
  (ENEM 115, FUVEST 49, ENCCEJA 48, ETEC 29, PAS UnB 25, CEFET-MG
  22, OBMEP 19, UnB 16, UPE 14, EsPCEx 9, IME 9, UNICAMP 9,
  MMMLU 9, OBF 7, OAB 6, …). Broad noun pool: 737. Unofficial
  rows (MMMLU/OAB/POSCOMP, 89 broad) have no official PDF in
  `sourceUrl` — not rescuable from the respective exam; they stay
  as-is (transcribed/answerable) or quarantine if unanswerable.
- Quarantined figure-missing: 177 (FUVEST 41, ENEM 26, OBMEP 23,
  ETEC 16, PAS UnB 13, UnB 13, CEFET-MG 12, UPE 8, UNICAMP 7,
  COTUCA 5, OBF 5, AFA 3, COTIL 3, EsPCEx 3, IME 3, EPCAR 2,
  EFOMM 1, ENCCEJA 1, IFES 1) + 6 merged + 3 missing-context
  (not figure rescues). All 170 expanded-bank quarantined rows
  were verified recoverable exact from the upstream
  `bsvaz/banco-de-questoes` texto parquet (official gabarito,
  confidence ≥85, `paginas` present) — reinstatement needs the
  crop + tuple rebuild, not invented text. The 16 ETEC
  official-archive rows need the official-archive parser path.
- Known inaccessible official PDFs: CEFET-MG/COPEVE (connection
  closed, curl 52) and INEP download host for ENEM/ENCCEJA —
  those rows stay quarantined (or ENEM-API figure files with
  prompt-overlap verification) until fetched from an accepted
  network; never guessed URLs.
- QA of the 30 shipped crops (contact sheets): no alternatives,
  no gabarito. Minor: ETEC 2018 q5 table left header clipped
  (`AMPO`), ETEC 2026 q27 chart title/source clipped, ETEC 2014
  q35 crop includes Q36 stem text, COTUCA 2014 q10 top line
  clipped — data still readable.
- QA of the first 15 new parallel-run crops (hash prefixes):
  **reject** `b2929289` (alternatives b/c/d visible),
  `a9790628` (alternative (E) text visible), `af7be419`
  ("Adote sen/cos" box only, not the figure); clipped axis labels
  `fbecd395`, `480f5dfe`, `7e4b7390`, `b2a4f694`; partial globe
  `1fa3885f`. Rest clean. These need QA_REJECT entries by
  externalId once the manifest lands.

## Gates / regression

- `tools/audit-question-seed.mjs`: new detectors
  (`valor-only-prompt`, `literal-tab-marker`,
  `option-question-bullet`), C1 controls + Cyrillic in glyph
  detectors, next-section contamination markers, deterministic
  repairs above, Valor quarantine. Dry-run is the gate: it must
  report quarantined = only the intended rows and remaining =
  deliberate keeps before `--write`.
- Seed test (`question-seed-logic.test.ts`) already asserts
  merged = 0, duplicate alternatives = 0, no `Questão NN` in
  alternatives, unofficial sourceName present, vestibulinho pool
  counts. At integration add: image-markdown rows all root-hosted
  https webp with declared dimensions, manifest questions ⊆ seed,
  no `Valor:`-only prompt, no literal `\t/`, no `?`-bullet
  alternative — and update `QUESTION_SEED_COUNT` /
  official / vestibulinho counts to the post-rescue totals in the
  same change as the chunk rewrite.
- Runtime gates already hardened 2026-12-24
  (`mergedQuestionReason`, `missingContextReason`, duplicate
  alternatives) remain the ingestion mirror of this audit.

## Final integration (2026-12-24, after figure rescue)

Applied on the rescued seed (18,285) with
`node tools/audit-question-seed.mjs --write`, after fixing one
repair bug found by diffing rows before/after: the
space-before-punctuation cosmetic glued image markdown to the
preceding word (`de![figura…]`, 59 rows); the detector and the
repair now exclude `![`. Verified by row diff: only the 7 IME
`Valor:`-only rows removed, 55 rows repaired, correctIndex /
option count / image URLs / provenance metadata changed on 0
rows, and a second dry-run repairs/quarantines 0 (idempotent;
remaining hits are the deliberate keeps above).

Final exact counts: **18,278 total = 11,209 official + 7,069
unofficial**; ETEC-own 883; vestibulinho pool 1,935; IME 348.
Figure refs: 150 imaged rows, 166 refs, 163 unique root URLs,
0 duplicate refs within a row, 0 exact-duplicate rows, 0
duplicate externalIds (shared texto-base figures across rows:
2 URLs). Constants and seed tests updated in the same change
(`QUESTION_SEED_COUNT` 18,278 / official 11,209 / unofficial
7,069; root-hosted dimensioned WebP, no `Valor:`-only, no
literal `\t/`, no `?`-bullet assertions).

Renderer risk closed: `math-logic` no longer treats a `$` after a
letter (`R$`, `US$`) as a math delimiter, so the 207 rows with
two currency amounts in one field keep both amounts as prose;
regression tests cover `R$3,00 e R$4,50`, `US$`, real math next
to currency, and `$R$` as a variable.
