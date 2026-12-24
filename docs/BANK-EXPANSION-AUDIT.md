# Question-bank expansion audit — legitimate sources

Audit date: 2026-12-23 (America/Sao_Paulo). Research/audit only; no
implementation is authorized by this document.

## Executive verdict

1. **Adding the bancas the app does not draw from is almost exhausted.**
   Under the current server-evaluable gates, all 40 bancas in
   `bsvaz/banco-de-questoes` hold **18,145** gated multiple-choice rows.
   The 31 bancas in `EXPANDED_BANCAS` hold **18,069**; the 9 bancas not
   in the catalog hold only **76** (0.42%): UFRJ Cálculo 68, UEM 7,
   UFSC 1, and zero each for Colégio Naval, UEL, Unifesp, UFRGS, OBQ and
   UFPR. Of those 76, only UEM + UFSC (**8**) belong in a school/
   vestibular track. UFRJ Cálculo is `universitario` and must not be
   relabeled as ensino médio/vestibular filler.
2. **The real in-dataset headroom is format, not banca.** Server-gated
   upper bounds are **4,659 certo/errado** rows (UnB 2,220 + PAS UnB
   2,439; the 9 not-drawn bancas add zero) and **2,196 somatória**
   rows, of which **2,162** are UEM (1,923) + UFSC (239), the two
   not-drawn vestibular bancas. The remaining somatória rows are
   UFRJ Cálculo 4 (wrong level) plus 30 across catalog bancas.
   Certo/errado already maps to the existing `true_false` type but is
   currently excluded from Praticar/module/offline fills, which request
   `formato: "multipla_escolha"` explicitly. Somatória does **not** map
   honestly to the current payload; it needs a new multi-select/sum
   question type, UI, scoring, persistence and export handling.
3. **Gate relaxation is small.** Year ≥2000 adds 261 MC rows (+1.44%),
   year ≥1990 adds 414 (+2.28%), confidence ≥70 adds 246 (+1.36%).
   None justifies weakening the default. At most, year ≥2000 and/or
   confidence ≥70 can be a clearly labeled last-resort fill for thin
   pools after the current gates fail. Allowing duplicates would add
   3,630 rows (+20.01%) and is rejected: they are repeats, not coverage.
4. **The next legitimate coverage jump is official archives on the
   device**, especially CPS ETEC/Fatec and COTUCA, then curated
   official-PDF manifests for IFSP/FAETEC/Colégio Militar/EPCAR/
   Colégio Naval and, separately, concursos civis (Cebraspe/FGV/
   Vunesp; OAB/FGV for direito). This is feasible in Expo Go with the
   dependencies already present in the workspace (`expo-file-system`,
   `expo-document-picker`, pure-JS `fflate`; wiring `fflate` into the
   discovery/mobile package is JS-only, not a native dependency) if PDF text extraction is
   treated as a gated spike with an official-PDF fallback. No new
   native dependency is required for the first slice.
5. **No embedding and no commercial redistribution** for bsvaz or for
   official exam PDFs without a separate rights review. Runtime fetch
   or device download for non-commercial study, with banca + year
   attribution and the official source link preserved, remains the
   defensible posture. Aggregators/cursinhos/mirrors without a clear
   redistribution license are rejected as providers.

## Method and counting caveat

Live verification was done on 2026-12-23 against the Hugging Face
datasets-server for `bsvaz/banco-de-questoes`:

- Dataset/config discovery via the Hugging Face API and datasets-server
  `/info`, `/splits` and one `/statistics` request for `texto/train`.
- Counts via `/filter`, `config=texto`, `split=train`, `length=1`,
  reading only `num_rows_total`, except for two 20-row format samples
  whose question text was not saved and the `com_imagem` filter
  attempts described below, which returned HTTP 503.
- Polite pacing: maximum 2 concurrent requests, request starts at
  least 0.35s apart, bounded retries with backoff. The endpoint is
  slow and variable; do not turn this audit into a recurring hammer.
- Dataset snapshot observed: public, not gated, last modified
  2026-12-10T20:50:23Z, SHA
  `f926c3e754f16850d5c9eb0c49eece2eaa427a9b`, license metadata
  `license: other`, `license_name: provas-oficiais`.

Configs: both configs have split `train` with **62,823 rows**.

| Config | Rows | Contents | Audit use |
| --- | ---: | --- | --- |
| `texto` | 62,823 | All columns except the image crop; about 22.5 MB download size reported by `/info` | Current app source; all counts below unless stated |
| `com_imagem` | 62,823 | Same rows/columns plus `imagem` WebP crop; about 3.7 GB total | Potential figure-rescue path only; never bulk-download |

**Server-gated is an upper bound, not accepted yield.** In this audit,
“gated” means only the gates the server can evaluate:

```text
tem_gabarito = true
AND gabarito_situacao = 'oficial'
AND formato = 'multipla_escolha'   (unless another formato is named)
AND confianca_texto >= 80
AND duplicata_de IS NULL
AND ano >= 2005                    (unless another year is named)
```

The app then applies client gates in `evaluateExpandedRow`: reject
`fim_cortado`/`bloco_curto`, gabarito letter must be among the
alternatives, alternatives embedded in `texto` must parse completely
and in order, statement must be non-trivial/not truncated, missing
figure/table/comic/base-text context is rejected, leaked discursive
answer keys/raw links/replacement characters are rejected, and subject
mapping must not place a question in the wrong subject. Accepted
yield will be lower, especially for certo/errado fragments and for
figure-heavy vestibular rows.

Dataset totals from `/statistics` (`texto/train`, 62,823 rows):
33,377 `gabarito_situacao='oficial'`, 399 `anulada`, 29,047
`sem_gabarito`. Formats: 35,654 `multipla_escolha`, 5,276
`certo_errado`, 5,441 `somatoria`, 5,949 `discursiva`, 7,740
`discursiva_com_itens`, 2,739 `desconhecido`, 24 `redacao`.

## Current draw structure

`EXPANDED_BANCAS` contains 31 bancas. `TRACK_BANCAS` assigns 28 of
them to a catalog track. IME, ITA and OBF are not in any
`TRACK_BANCAS` entry, but they are still drawn through
`ALL_PRACTICE_BANCAS` (manual search / non-vestibulinho practice) and
`HARD_BANCAS` (Desafie-se), so they are not “undrawn” in the product
sense. Their gated MC total is 786 + 453 + 291 = **1,530**.

Current track pools, server-gated MC:

| Pool | Bancas | Gated MC |
| --- | --- | ---: |
| `enem` | `enem_inep` | 3,325 |
| `vestibulares` | `fuvest`, `unicamp`, `upe`, `uerj`, `unb`, `pas_unb`, `fempar`, `ueg` | 6,321 |
| `concursos` | `espcex`, `afa`, `escola_naval`, `efomm`, `epcar` | 2,870 |
| `ensino-medio` | `enem_inep`, `fuvest`, `unicamp`, `upe`, `uerj`, `fempar`, `ueg` | 9,404 |
| Vestibulinho similar pool | `etec`, `cotuca`, `cotil`, `cp2`, `ifes`, `cefetmg`, `ifsul`, `ifpe`, `ifg`, `ifpa`, `iffar`, `ifsc` | 2,401 |
| `ensino-fundamental` | similar pool + `obmep`, `encceja` | 4,023 |
| Catalog/difficulty/manual only | `ime`, `ita`, `obf` | 1,530 |
| All catalog bancas | 31 bancas | 18,069 |
| Not in catalog | 9 bancas below | 76 |
| **All bancas** | **40 bancas** | **18,145** |

Two catalog bancas currently contribute zero gated MC despite being
in tracks: `ueg` (56 rows, 0 gated) and `ifsul` (70 rows, 0 gated).
Keeping them costs no gated rows today—the server filter returns only
gated rows—but their `approxGated` seeds are stale and should be
corrected so offset sampling is honest if upstream later adds
gabaritos.

Stale `approxGated` corrections observed live:

| Banca | Code seed | Live gated MC |
| --- | ---: | ---: |
| `pas_unb` | 600 | 155 |
| `fempar` | 44 | 88 |
| `ueg` | 44 | 0 |
| `ifsul` | 35 | 0 |
| `ifpe` | 30 | 28 |
| `ifg` | 30 | 32 |
| `ifpa` | 25 | 43 |
| `iffar` | 20 | 40 |
| `ifsc` | 20 | 38 |

The six IFs added on 2026-12-23 still sum to 181 gated MC
(0 + 28 + 32 + 43 + 40 + 38); only the per-IF split was approximate.

## Every banca: total vs gated MC

Sorted by gated MC descending. “Track” means present in
`TRACK_BANCAS`; “catalog/difficulty/manual” means in
`EXPANDED_BANCAS`/`ALL_PRACTICE_BANCAS`/`HARD_BANCAS` but not assigned
to a catalog track; “not drawn” means absent from `EXPANDED_BANCAS`.

| Code | Banca | Nivel | Total rows | Gated MC | Gated share | Current status |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `enem_inep` | ENEM (INEP) | enem | 4,602 | 3,325 | 72.3% | track |
| `upe` | UPE — SSA e Vestibular | vestibular | 3,051 | 2,761 | 90.5% | track |
| `fuvest` | Fuvest (USP) | vestibular | 9,582 | 2,059 | 21.5% | track |
| `espcex` | EsPCEx | militar_superior | 1,833 | 1,411 | 77.0% | track |
| `unicamp` | Unicamp — Vestibular (Comvest) | vestibular | 6,259 | 1,113 | 17.8% | track |
| `encceja` | ENCCEJA (INEP) | encceja | 1,498 | 1,080 | 72.1% | track |
| `cefetmg` | CEFET-MG | ingresso_tecnico | 1,139 | 991 | 87.0% | track |
| `ime` | IME | ime_ita | 2,675 | 786 | 29.4% | catalog/difficulty/manual |
| `afa` | AFA | militar_superior | 575 | 551 | 95.8% | track |
| `obmep` | OBMEP | olimpiada | 3,548 | 542 | 15.3% | track |
| `cotuca` | COTUCA | ingresso_tecnico | 723 | 518 | 71.6% | track |
| `ita` | ITA | ime_ita | 496 | 453 | 91.3% | catalog/difficulty/manual |
| `escola_naval` | Escola Naval | militar_superior | 548 | 438 | 79.9% | track |
| `epcar` | EPCAR | militar_medio | 431 | 416 | 96.5% | track |
| `cotil` | COTIL | ingresso_tecnico | 416 | 316 | 76.0% | track |
| `obf` | OBF | olimpiada | 1,764 | 291 | 16.5% | catalog/difficulty/manual |
| `cp2` | Colégio Pedro II | ingresso_tecnico | 277 | 255 | 92.1% | track |
| `pas_unb` | PAS UnB — Programa de Avaliação Seriada (Cebraspe) | vestibular | 3,000 | 155 | 5.2% | track |
| `etec` | Vestibulinho ETEC (Centro Paula Souza) | ingresso_tecnico | 539 | 100 | 18.6% | track |
| `fempar` | FEMPAR | vestibular | 90 | 88 | 97.8% | track |
| `unb` | UnB — Vestibular (Cebraspe) | vestibular | 2,552 | 87 | 3.4% | track |
| `ufrj_calculo` | UFRJ — Cálculo I a IV | universitario | 1,608 | 68 | 4.2% | not drawn |
| `uerj` | UERJ — Exame de Qualificação | vestibular | 385 | 58 | 15.1% | track |
| `efomm` | EFOMM | militar_superior | 201 | 54 | 26.9% | track |
| `ifpa` | IFPA | ingresso_tecnico | 45 | 43 | 95.6% | track |
| `iffar` | IFFar | ingresso_tecnico | 40 | 40 | 100.0% | track |
| `ifes` | IFES | ingresso_tecnico | 937 | 40 | 4.3% | track |
| `ifsc` | IFSC | ingresso_tecnico | 40 | 38 | 95.0% | track |
| `ifg` | IFG | ingresso_tecnico | 58 | 32 | 55.2% | track |
| `ifpe` | IFPE | ingresso_tecnico | 60 | 28 | 46.7% | track |
| `uem` | UEM (CVU) | vestibular | 3,754 | 7 | 0.2% | not drawn |
| `ufsc` | UFSC — Vestibular (Coperve) | vestibular | 2,788 | 1 | 0.0% | not drawn |
| `colegio_naval` | Colégio Naval | militar_medio | 113 | 0 | 0.0% | not drawn |
| `ifsul` | IFSul | ingresso_tecnico | 70 | 0 | 0.0% | track |
| `obq` | OBQ | olimpiada | 301 | 0 | 0.0% | not drawn |
| `ueg` | UEG | vestibular | 56 | 0 | 0.0% | track |
| `uel` | UEL (COPS) | vestibular | 2,860 | 0 | 0.0% | not drawn |
| `ufpr` | UFPR — Processo Seletivo (NC) | vestibular | 687 | 0 | 0.0% | not drawn |
| `ufrgs` | UFRGS — Concurso Vestibular | vestibular | 3,097 | 0 | 0.0% | not drawn |
| `unifesp` | Unifesp — Vestibular | vestibular | 125 | 0 | 0.0% | not drawn |

### Bancas not drawn by the catalog

| Code | Total | Gated MC | Correct placement if added | Verdict |
| --- | ---: | ---: | --- | --- |
| `ufrj_calculo` | 1,608 | 68 | Only a future university calculus pool | Do not add to school/vestibular tracks |
| `uem` | 3,754 | 7 | `vestibulares`, optionally `ensino-medio` | Add only as part of somatória work or as a trivial +7 |
| `ufsc` | 2,788 | 1 | `vestibulares`, optionally `ensino-medio` | Add only as part of somatória work or as a trivial +1 |
| `colegio_naval` | 113 | 0 | Vestibulinho militar similar pool, if gabarito appears | No MC gain today; official archive is the route |
| `uel` | 2,860 | 0 | `vestibulares` if gabarito appears | No MC gain today |
| `unifesp` | 125 | 0 | `vestibulares` if gabarito appears | No MC gain today |
| `ufrgs` | 3,097 | 0 | `vestibulares` if gabarito appears | No MC gain today |
| `obq` | 301 | 0 | Olympiad/desafio only, if gabarito appears | No MC gain today; official archive is the route |
| `ufpr` | 687 | 0 | `vestibulares` if MC gabarito appears | No MC gain today; check somatória below |

Before/after if only UEM + UFSC MC are added:

| Pool | Before | After | Delta |
| --- | ---: | ---: | ---: |
| `vestibulares` | 6,321 | 6,329 | +8 (+0.13%) |
| `ensino-medio` (if also added there) | 9,404 | 9,412 | +8 (+0.09%) |
| All catalog bancas | 18,069 | 18,077 | +8 |
| Remaining not drawn | 76 | 68 | UFRJ Cálculo only |

This is honest but immaterial. It should not be sold as a bank
expansion.

## Gate relaxations and format headroom

Aggregate server-gated counts, same gates except the named change:

| Variant | Count | Delta vs current MC | Quality / product risk | Recommendation |
| --- | ---: | ---: | --- | --- |
| Current MC gates | 18,145 | — | Baseline | Keep as default |
| MC, year ≥2000 | 18,406 | +261 (+1.44%) | Low extraction risk; moderate relevance risk: older curriculum, orthography, law/current-affairs drift | Last-resort fill only, year chip visible |
| MC, year ≥1990 | 18,559 | +414 (+2.28%) | Higher relevance/orthography/curriculum risk; only +153 beyond year ≥2000 | Manual-search opt-in at most; not Praticar default |
| MC, year ≥1970 | 19,371 | +1,226 (+6.76%) | High relevance risk | Reject for practice pools |
| MC, confidence ≥70 | 18,391 | +246 (+1.36%) | OCR/formula/alternative-boundary errors become more likely | Last-resort only with all client gates; never for formula-dense rows without extra checks |
| MC, confidence ≥60 | 18,471 | +326 (+1.80%) | Same risk, worse; only +80 beyond ≥70 | Reject |
| Certo/errado, current gates | 4,659 | Separate format | Many Cebraspe items are base-text fragments; clean standalone yield will be far below the server upper bound | Capped fill after MC, existing strict standalone gates |
| Certo/errado, year ≥2000 | 4,659 | +0 vs certo ≥2005 | No gain | Do not relax year for certo/errado |
| Somatória, current gates | 2,196 | Separate format | Needs new type/UI/scoring; figure/context rejects still apply | Implement only as an explicit multi-select/sum type |
| Somatória, year ≥2000 + confidence ≥70 | 2,214 | +18 vs somatória current | Tiny gain for two relaxations | Keep current gates for somatória |
| Discursiva, current gates | 780 | Separate format | No objective grading; answer-key leak risk | Reject for objective Praticar |
| Discursiva com itens, current gates | 1,452 | Separate format | Same, plus multi-item context | Reject for objective Praticar |
| Desconhecido, current gates | 23 | Separate format | Unknown format cannot be mapped honestly | Reject |
| MC without requiring official gabarito situation | 18,145 | +0 | No gain; weaker provenance | Reject |
| MC allowing duplicates | 21,775 | +3,630 (+20.01%) | Repeats inflate the bank and sessions | Reject |

### Format headroom by banca

The second live batch (2026-12-23) split the two objective-format
upper bounds by the bancas that actually hold them:

| Format | Server-gated upper bound | Where it sits | Product meaning |
| --- | ---: | --- | --- |
| Certo/errado | 4,659 | `unb` 2,220 + `pas_unb` 2,439 = 4,659; all 9 not-drawn bancas = 0 | Already inside the `vestibulares` track; no new banca is needed, only capped Praticar wiring |
| Somatória | 2,196 | `uem` 1,923 + `ufsc` 239 + `ufrj_calculo` 4 + 30 across catalog bancas (derived by subtraction) | Almost all value requires adding UEM/UFSC **and** a new somatória type; UFRJ Cálculo stays excluded by level |

Not-drawn bancas under the same gates, by format:

| Code | Gated MC | Gated certo/errado | Gated somatória | Verdict |
| --- | ---: | ---: | ---: | --- |
| `uem` | 7 | 0 | 1,923 | Main somatória source |
| `ufsc` | 1 | 0 | 239 | Secondary somatória source |
| `ufrj_calculo` | 68 | 0 | 4 | University level; exclude from school tracks |
| `colegio_naval` | 0 | 0 | 0 | Official archive only |
| `uel` | 0 | 0 | 0 | Official archive only |
| `unifesp` | 0 | 0 | 0 | Official archive only |
| `ufrgs` | 0 | 0 | 0 | Official archive only |
| `obq` | 0 | 0 | 0 | Official archive only |
| `ufpr` | 0 | 0 | 0 | Official archive only |
| **Total not drawn** | **76** | **0** | **2,166** | School/vestibular somatória subset = 2,162 |

Relaxing gates does not rescue the not-drawn MC pool: year ≥2000
still totals 76 (+0), and confidence ≥70 totals 78 (+2, both UFRJ
Cálculo; UEM stays 7 and UFSC stays 1).

Two first-20-row convenience samples were inspected in aggregate
only (question text was not saved). They are **not random samples**
and must not be used to estimate yield percentages; they are quality
signals only:

- Somatória sample: bancas were UEM 6, CEFET-MG 5, EsPCEx 4, AFA 2,
  COTIL 1, EPCAR 1, IME 1. Gabaritos were numeric sums in 6/20 rows
  and letters A–E in 14/20; the `alternativas` list was empty in
  20/20; line-start numbered propositions were detected in only
  2/20; 10/20 mentioned a base text/figure/table/graphic/charge/
  comic; flags included `bloco_longo` 3, `fim_cortado` 1 and
  `texto_ocr` 1. Interpretation: the upstream `somatoria` label is
  heterogeneous. A somatória parser must require a numeric
  subset-sum gabarito and completely parsed numbered propositions,
  and reject letter-gabarito rows for this type instead of guessing.
- Certo/errado sample (UnB/PAS UnB filter; first 20 were all PAS
  UnB): gabaritos C 14 / E 6; `alternativas` empty in 20/20; 8/20
  mentioned a base text/figure/table/graphic/charge/comic; flags
  included `bloco_longo` 3, `fim_cortado` 2 and `texto_ocr` 9; text
  lengths included very large blocks (30,916, 12,462 and 8,175
  chars). Interpretation: clean standalone yield will be materially
  below 4,659 and must be measured from accepted rows.

### Track-level relaxation counts

Same MC gates, one relaxation at a time. Pools overlap, so track
deltas must not be summed across rows.

| Pool | Current gated MC | Year ≥2000 | Delta | Confidence ≥70 | Delta |
| --- | ---: | ---: | ---: | ---: | ---: |
| `vestibulares` | 6,321 | 6,321 | +0 | 6,364 | +43 |
| `concursos` | 2,870 | 3,041 | +171 | 2,965 | +95 |
| `ensino-medio` | 9,404 | 9,404 | +0 | 9,463 | +59 |
| Vestibulinho similar pool | 2,401 | 2,401 | +0 | 2,411 | +10 |
| `ensino-fundamental` | 4,023 | 4,113 | +90 | 4,071 | +48 |

The aggregate year ≥2000 gain (+261) is exactly concursos +171 and
ensino-fundamental +90; vestibulares, ensino-médio and the
vestibulinho similar pool gain nothing. That makes year relaxation a
thin-pool last resort for concursos/ensino-fundamental, not a general
bank expansion. Confidence ≥70 gains are small everywhere and carry
the OCR/formula risk above.

### Newer ENEM rows and the `com_imagem` config

bsvaz already contains newer ENEM rows beyond `api.enem.dev`
(2009–2023): gated ENEM MC with `ano >= 2024` totals **469**, and
with `ano >= 2025` totals **180**. Prefer bsvaz/official INEP for
newer years; do not add another ENEM mirror for freshness.

For `com_imagem`, `/info` and `/splits` verified the config exists
with 62,823 rows and the same columns plus the `imagem` crop.
However, datasets-server `/filter` attempts against `com_imagem`
on 2026-12-23 returned **HTTP 503** after bounded retries (aggregate
gated count, one figure-reference sample, and one later single
retry of the sample). Therefore the gated count for `com_imagem`
is inferred to match `texto` only because it is the same row set
plus an image column; it was **not** independently filter-verified,
and the filtered image payload shape remains unverified. Runtime
figure rescue is a spike to prove, not a promised provider, until
the endpoint or another official Hugging Face file route is verified
with small batches.


### Certo/errado: mappable, but only clean standalone items

The app already has a `true_false` question type and
`evaluateExpandedRow` already maps clean certo/errado rows: gabarito
must be `c`/`e`, the Certo/Errado tail is stripped or the statement is
bare, embedded a)–e) alternatives disqualify the row, and the statement
must be standalone (60+ chars, capitalized start, sentence end) before
the missing-context gates run. The blocker is product wiring, not the
payload: Praticar, module preparation and offline packs explicitly
request `formato: "multipla_escolha"`, so certo/errado is effectively
manual-search/default-search only today.

Safe expansion shape:

- Use certo/errado only as a capped fill after MC, for example at most
  20% of a session (1/5, 2/10, 8/40), and only where the banca/track
  match is honest: `vestibulares` first (UnB/PAS UnB are already in
  that track); optionally PAS UnB certo/errado in `ensino-medio`
  because PAS is a seriado school exam. Do not put UnB/PAS items in
  vestibulinho pools, and do not relabel them as concursos civis.
- Keep every existing standalone/missing-context gate. A fragment that
  needs a base text is not a question.
- Preserve banca + year attribution and the official PDF link; the
  answer stays hidden until the student answers, as today.
- Measure accepted yield before promising counts: the 4,659 figure is
  a server upper bound, not a session-ready pool.

### Somatória: valuable, but a new question type

Somatória rows are proposition sets numbered 01, 02, 04, 08, 16, 32,
64; the official gabarito is the sum of the correct propositions.
UFSC-style scoring can also grant partial credit, which is
banca-specific. Converting somatória into ordinary multiple choice by
inventing sum options would fabricate distractors and misrepresent
the official format. Splitting each proposition into an independent
true/false item would duplicate the stem, lose the official scoring
model, and inflate counts.

Honest implementation, if authorized:

- New type, for example `multi_select` / `somatoria`, with payload
  `{ propositions: [{ value, text }], correctValues, correctSum }`.
- Parser gates: every numbered proposition parses in order with a
  power-of-two value, the gabarito sum is exactly a subset sum of the
  parsed values, statement/propositions pass missing-context,
  truncation, link and leaked-answer gates, and subject mapping is
  explicit.
- UI: toggle propositions, show the running sum, submit once; reveal
  correct propositions only after answering. Grade exact-set by
  default; implement UFSC partial-credit formula only if the product
  explicitly wants banca-specific scoring and labels it as such.
- Persistence/export/profile compatibility must be designed before
  shipping; this is not a config-only change. It is still pure
  TypeScript/React Native and feasible in Expo Go with no new native
  dependency.

### Discursiva and desconhecido

Discursiva (780) and discursiva com itens (1,452) server-gated rows
are not objective practice material: there is no automatic grading,
and extracted text can leak the expected answer. They could only
become a separate self-check/flashcard feature with the answer hidden
behind an explicit reveal, which is a different product decision.
`desconhecido` (23) cannot be mapped honestly and should stay
rejected.

## Other legitimate keyless sources

License/terms below were checked on primary pages on 2026-12-23.
“Runtime fetch” means the app fetches at use time and caches accepted
questions on the device with attribution. “Device download” means the
app downloads an official PDF/file to the device at use time, extracts
locally through gates, and keeps the official link. “Embed” means
bundling question text/files into the app, repository or distributed
zip. This audit is not legal advice; commercial distribution needs a
separate rights review for every source except where an explicit open
license clearly covers the exact material.

| Source | Primary evidence | Coverage / value | Runtime fetch | Device download | Embed | Attribution / limits |
| --- | --- | --- | --- | --- | --- | --- |
| `bsvaz/banco-de-questoes` (`texto`, `com_imagem`) | Dataset page and LICENSE: questions/texts/images come from official exams published by bancas; rights belong to bancas/cited authors; distributed as an index for study/research, non-commercial; removal via Community discussion. https://huggingface.co/datasets/bsvaz/banco-de-questoes and https://huggingface.co/datasets/bsvaz/banco-de-questoes/raw/main/LICENSE | 62,823 rows, 40 bancas, 33,377 official gabarito; current gated MC 18,145 | Yes, current posture | Cache accepted rows/images on device only | **No** | Banca + year, dataset credit, official PDF link; non-commercial study/research only |
| INEP ENEM/ENCCEJA official archives + `api.enem.dev` | INEP ENCCEJA provas/gabaritos page; INEP portal footer observed as CC BY-ND 3.0 for site content; Decreto 8.777/2016 open-data principles with third-party rights caveat. https://www.gov.br/inep/pt-br/areas-de-atuacao/avaliacao-e-exames-educacionais/encceja/provas-e-gabaritos and https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2016/decreto/d8777.htm . `api.enem.dev` says 2,700+ ENEM questions, 2009–2023, non-affiliated community non-profit project, and claims public-domain data under Lei 9.610/1998 art. 8. https://enem.dev/ | ENEM fallback already implemented; ENCCEJA already in bsvaz. Newer ENEM years should come from bsvaz/official INEP if present, not from a stale mirror | Yes | Yes, official PDFs/files | No adapted collection; do not rely on a blanket public-domain claim for base texts/images | INEP + exam/year; verbatim presentation; third-party base texts/images remain a caveat |
| CPS ETEC (cursos técnicos) | Plano de Dados Abertos page: purpose is to publicize ETEC vestibulinho provas/gabaritos; semiannual updates; content not secret/restricted. https://dados.cps.sp.gov.br/provas-e-gabaritos-para-os-cursos-tecnicos/ | Long-term ETEC source; bsvaz ETEC is capped at 539 rows / 100 gated MC, while CPS publishes editions | Fetch archive/manifest only through allowlist | **Yes, preferred** | No; CKAN license fields were blank and CPS footer reserves rights, so do not claim CC-BY | Centro Paula Souza/ETEC + year; official PDF link; definitive gabarito; annulments excluded |
| CPS Fatec (cursos tecnológicos) | Plano de Dados Abertos page: purpose is to publicize Fatec vestibular provas/gabaritos; semiannual updates; content not secret/restricted. https://dados.cps.sp.gov.br/provas-e-gabaritos-para-os-cursos-tecnologicos/ | New banca not in bsvaz; ensino-médio/vestibular tecnológico coverage | Fetch archive/manifest only through allowlist | **Yes, preferred** | No, same CPS caveat as ETEC | Centro Paula Souza/Fatec + year; official PDF link; definitive gabarito |
| COTUCA | Official provas anteriores page lists vestibulinho exams with gabarito on the first page of each file; 2021 had no exam. https://exame.cotuca.unicamp.br/provas_anteriores | Already 518 gated MC in bsvaz; archive can complete years and verify gabaritos | Fetch archive/manifest only through allowlist | **Yes** | No open license found | COTUCA/Unicamp + year; gabarito is in the same file, so extraction must never surface it before answering |
| IFSP and other IFs | Official processo seletivo portal publishes caderno/gabarito documents per edital; example documents page observed. https://processoseletivo.ifsp.edu.br/cursos-tecnicos-2027-1/todos-documentos/ . Other IFs are partly in bsvaz ingresso-técnico. Federal open-data posture may apply, but exact archive/license must be verified per institution before implementation | IFSP is a real vestibulinho gap; other IFs can complete thin pools | Curated manifest only; no invented archive URL | **Yes, after exact URLs are verified** | No | Institution + edital/year; definitive gabarito; caderno version matching |
| FAETEC, Colégio Militar, EPCAR | Existing `official-archives.ts` correctly keeps `archiveUrl: null` where no single archive URL was verified live. Do not fabricate one | Vestibulinho gaps | Curated manifest only after primary verification | Yes, after exact URLs are verified | No | Institution/banca + year; official link; definitive gabarito |
| Colégio Naval (Marinha/SSPM) | Official SSPM gabaritos page lists Colégio Naval gabaritos for 2021–2026. https://www.marinha.mil.br/sspm/node/254 | bsvaz Colégio Naval has 113 rows but 0 gated MC; official archive is the only honest route | Curated manifest only; provas and gabaritos must be paired from official pages | **Yes, after pairing is verified** | No | Marinha/SSPM Colégio Naval + year; caderno/model matching; definitive gabarito |
| OBMEP | Official provas/soluções page lists editions 2005–2025. https://www.obmep.org.br/provas.htm | Already 542 gated MC in bsvaz; archive is completion/verification, not a new pool | Curated manifest only | Yes | No CC license found on primary pages checked; do not claim one | IMPA/OBMEP + year/level; solutions must stay hidden until after answering |
| OBF | SBF/OBF official pages publish olimpíadas anteriores and official gabarito PDFs; no open license found in prior primary check | Already 291 gated MC in bsvaz | Curated manifest only | Yes | No | SBF/OBF + year/level; definitive gabarito |
| OBQ | Official OBQ page publishes final gabaritos after recursos for Modalidades A/B. https://obquimica.org/noticias/divulgacao-dos-recursos-e-gabaritos-finais-obq-2025 | bsvaz OBQ has 301 rows but 0 gated MC; olympiad/desafio only | Curated manifest only | Yes, after pairing provas/gabaritos | No | OBQ/PNOQ + year/modalidade; final gabarito only |
| Official vestibular archives for zero-gated bancas (UFRGS, UEL, UFPR, UEM, UFSC, Unifesp) | Official pages/PDFs observed for UFRGS gabaritos, UEM definitive gabaritos and UFPR provas/gabaritos definitivos; UEL/COPS official downloads observed; UFSC/Unifesp exact archive URLs still need primary verification before a manifest. Examples: https://vestibular.ufrgs.br/cv2027/gabaritos , https://www.vestibular.uem.br/provas/in25/gabdef.pdf , https://servicos.nc.ufpr.br/documentos/PS2021/provas1fase/ | These bancas are large upstream (UFRGS 3,097 rows, UEL 2,860, UFSC 2,788, UEM 3,754) but gated MC is 0–7 because gabarito/format coverage is missing in bsvaz; official archives are the only honest way to unlock them beyond somatória | Curated manifest only | **Yes, after exact pairing is verified** | No | University/banca + year; definitive gabarito; annulments/retificações excluded or applied; caderno/model matching |
| Cebraspe / FGV / Vunesp concursos civis | Official per-concurso pages/PDFs exist; examples show gabarito preliminar vs definitivo, annulled items and modelo/caderno matching. Cebraspe example: https://www.cebraspe.org.br/concursos/AGEPAR_PR_26 . No open redistribution license was found; rights may belong to banca and/or contracting órgão, and base texts may have third-party rights | Only honest route to concursos civis and direito/informática/administração/contabilidade objective coverage | Curated manifest of exact official URLs only; no scraping, no aggregator | **Yes, device download** | **No** | Banca + órgão + concurso + year; definitive gabarito only; annulments excluded; caderno/tipo matching; non-commercial study posture |
| OAB/FGV | Official OAB/FGV exam pages publish 1ª fase cadernos/gabaritos; the objective phase is the cleanest direito candidate, with multiple caderno types containing the same questions in different order | Direito coverage; per-edition objective pool is finite and curated | Curated manifest only | **Yes, device download** | **No** | OAB/FGV + exam edition + caderno tipo; definitive gabarito; annulled questions excluded |
| Open Trivia DB | Official API page: free JSON API, no key, all API data under CC BY-SA 4.0, max 50/call, one category/call, one request per IP every 5 seconds. https://opentdb.com/api_config.php . Live global count observed earlier: 5,299 verified questions | English trivia fallback only; not Brazilian exam coverage | Yes, current posture | Cache accepted rows on device | Legally possible only with attribution and share-alike for adaptations; **not recommended** | Open Trivia DB attribution + CC BY-SA 4.0; keep rate limit |
| Other Hugging Face datasets | Checked examples: `maritaca-ai/enem` (Apache-2.0 card claim, duplicative ENEM subset), `CEIA-GAIA-EDU/gaia-edu-enem` (license `other`, inferred materia), `CEIA-GAIA-EDU/gaia-edu-obmep` (material metadata, not a question bank), `LucasGiraldi/concursos-publicos-brasil` (CC BY 4.0 but concurso notices metadata, not questions), `Fazzioni/concursos_2.3M_with_gpt-oss` (gated/manual, no clear license), `maritaca-ai/oab-bench` (discursive legal-writing benchmark, not objective bank) | No unique, clearly licensed objective pool found that beats bsvaz + official archives | Only if unique coverage and provenance/license are proven | Only under same proof | No, unless the exact material is clearly open-licensed by the rights holder | A dataset card license cannot license underlying banca/INEP/third-party rights beyond what the dataset author holds |

Rejected as providers: Qconcursos, cursinhos, Scribd, Gabaru, Klass,
SPES, Passei Direto, Treinamento101 and similar mirrors/aggregators,
unless they provide a clear redistribution license for the exact
question text. They may be used only as discovery hints to locate the
official source, never as the provider and never as the gabarito
authority.

## Expo Go feasibility

Feasible without a new native dependency:

- **Banca/gate/format wiring in bsvaz**: pure TypeScript/config.
  Adding UEM/UFSC, correcting `approxGated`, capped certo/errado fill,
  and last-resort year/confidence variants need no native code.
- **Somatória type**: pure TypeScript/React Native UI plus schema,
  persistence, export/import and grading changes. No native dependency,
  but it is a real product/schema slice, not a provider tweak.
- **`com_imagem` rescue**: fetch small filtered batches, display the
  crop with the question, cache on device with a size cap. Must verify
  payload shape, image URL stability, bandwidth and that the crop does
  not reveal the gabarito.
- **Official PDF device download**: `expo-file-system` and
  `expo-document-picker` are already dependencies. A pure-JS PDF text
  extraction spike can inflate FlateDecode streams with the existing
  `fflate`, parse ToUnicode CMaps (`beginbfchar`/`beginbfrange`) and
  `Tf`/`Tj`/`TJ` operators, reconstruct lines by position where
  possible, and pass text through `parseOfficialExamText` gates.
  Fallback is opening the official PDF or importing a user-picked PDF.
  Risks: scanned PDFs, equation-editor fonts, missing ToUnicode,
  multi-column layout, figure questions, gabarito-table parsing and
  caderno-version matching. Native PDF extractors that require a dev
  build are out of scope for Expo Go; PDF.js is pure JS but large and
  worker/React Native integration is a risk, so it is not first choice.

Automation-first constraint: none of these expansions may make the
student mark subjects, review/confirm contents, paste API keys, write
prompts, or see answers before attempting. Official questions remain
first; AI remains a capped last resort.

## Ranked implementation recommendations

### 1. Correct the catalog seeds; add UEM/UFSC only as a trivial completion

Exact change: update `approxGated` to live values (`pas_unb` 155,
`fempar` 88, `ueg` 0, `ifsul` 0, `ifpe` 28, `ifg` 32, `ifpa` 43,
`iffar` 40, `ifsc` 38). Optionally add `uem` (approxGated 7, medium)
and `ufsc` (approxGated 1, medium) to `vestibulares`, and to
`ensino-medio` only if the product wants every vestibular banca there.

Expected server-gated MC: `vestibulares` 6,321 → 6,329;
`ensino-medio` 9,404 → 9,412 if added there; catalog 18,069 → 18,077.
Do not add `ufrj_calculo`, `colegio_naval`, `uel`, `unifesp`, `ufrgs`,
`obq` or `ufpr` as MC bancas today: they add 68 wrong-level rows or
zero rows.

### 2. Capped clean certo/errado fill for vestibulares

Exact change: add a fill variant that requests
`formato: "certo_errado"` only after the MC quota is short or as a
capped share (≤20%) in `vestibulares`; keep `evaluateExpandedRow`
standalone gates unchanged; label banca/year as today. Consider PAS
UnB certo/errado for `ensino-medio` only as a separate, capped,
honestly labeled seriado pool. Never vestibulinho, never ENEM track,
never relabeled concursos civis.

Expected count: server upper bound 4,659 certo/errado rows, all
inside `vestibulares` (`unb` 2,220 + `pas_unb` 2,439), so that
track would go from 6,321 gated MC to 6,321 MC + 4,659 certo/errado
upper-bound rows kept as a separate capped format. If PAS UnB
certo/errado is also allowed in `ensino-medio`, that pool would be
9,404 MC + 2,439 certo/errado upper-bound rows. Session-ready yield
must be measured from accepted rows, not promised from the server
count. This is the largest no-new-type expansion.

### 3. Somatória as an explicit multi-select/sum type

Exact change: new question type/payload/UI/scoring/persistence/export
as described above; parser requires a numeric subset-sum gabarito,
validates proposition values and rejects letter-gabarito rows for
this type; add `uem` and `ufsc` to `vestibulares` (and to
`ensino-medio` only if that track should carry somatória) with
medium/hard difficulty by banca. Keep current year/confidence
gates; relaxing both adds only 18 rows.

Expected count: server upper bound 2,196 somatória rows overall,
but the school/vestibular subset is UEM 1,923 + UFSC 239 = 2,162.
With UEM/UFSC MC also added, `vestibulares` would go from 6,321
gated MC to 6,329 MC + 2,162 somatória upper-bound rows;
`ensino-medio`, if included, from 9,404 MC to 9,412 MC + 2,162
somatória upper-bound rows. Accepted yield will be lower after
parser/missing-context/subject gates, and the heterogeneous sample
above is why the numeric-gabarito gate is mandatory.
This is the largest vestibular-format expansion, but only if Gabriel
explicitly authorizes a new question type.

### 4. `com_imagem` figure rescue, measured before promised

Exact change: first prove the route. On 2026-12-23, `com_imagem`
`/filter` returned HTTP 503 after bounded retries, so payload shape
and runtime reliability are unverified. If a later small-batch spike
succeeds, then when a `texto` row is rejected only for
`figure_reference` (or when prefiltering figure-reference rows),
fetch the same gated row from `com_imagem` in small batches, display
the crop above the alternatives, cache it on device with attribution
and a storage cap, and keep the official PDF link. Reject crops that
include a gabarito, are unreadable at phone size, or duplicate the
statement/alternatives in a way that breaks accessibility.

Expected count: unknown until reject-rate and payload shape are
measured. Do not bulk-download the 3.7 GB config and do not embed
crops.

### 5. Official-archive provider: CPS ETEC/Fatec + COTUCA first

Exact change: curated manifest of exact official PDF URLs plus
definitive gabarito metadata; device download via `expo-file-system`;
pure-JS extraction spike with `fflate`; `parseOfficialExamText` gates;
stem-hash dedup against bsvaz/local bank; banca + year attribution;
official link preserved; fallback to opening the official PDF or
user-picked import via `expo-document-picker`. Add Fatec as a new
banca for ensino-médio/vestibular tecnológico. ETEC archive work is
the long-term fix for the 100-gated upstream cap.

Expected count: per-edition, not a server total. Promise only
accepted questions after extraction gates on real PDFs; report
extraction yield per archive before widening.

### 6. Curated manifests for zero-gated vestibulares and vestibulinho gaps

Exact change: verify exact official archive/manifest URLs on primary
pages first; pair caderno + definitive gabarito; match caderno/model;
exclude annulments; device download only. Colégio Naval and OBQ are
archive-only today because bsvaz gated MC is zero. UFRGS/UEL/UFPR/
UFSC/UEM/Unifesp should be curated only where caderno + definitive
gabarito pairing is exact; otherwise somatória in bsvaz is safer.
IFSP is the highest-value vestibulinho gap in this group.

Expected count: per-edition accepted yield only. No invented archive
URLs, no scraping, no embedding.

### 7. Concursos civis curated manifest, OAB/FGV direito first

Exact change: manifest entries keyed by banca + órgão + concurso +
year + caderno/tipo, with exact official caderno and definitive
gabarito URLs, subject mapping, annulment list and version matching.
Device download and local extraction through the same gates. Start
with OAB/FGV 1ª fase for direito; add Cebraspe/Vunesp/FGV concursos
only where curation can keep definitive gabarito and version matching
correct.

Expected count: finite per curated edition (for example, one OAB 1ª
fase edition is one objective exam, minus annulments and extraction
rejects). This is curation-heavy and ranks below bsvaz format work
and CPS/COTUCA archives.

### 8. Last-resort gate variants, not defaults

Exact change: if a thin pool still cannot fill after current gates,
certo/errado cap and official sources, allow a final fill variant with
`ano >= 2000` and/or `confianca_texto >= 70`, with all client gates
unchanged and year/banca chips visible. Do not use year ≥1990,
confidence ≥60, duplicates, non-official gabarito, discursiva or
desconhecido for objective practice.

Expected count: aggregate MC upper bounds +261 for year ≥2000
(concursos +171, ensino-fundamental +90, and +0 for vestibulares,
ensino-médio and the vestibulinho similar pool) and +246 for
confidence ≥70 (vestibulares +43, concursos +95, ensino-médio +59,
vestibulinho similar +10, ensino-fundamental +48; pools overlap).
These gains must not be presented as new coverage.

### 9. Keep ENEM/OpenTDB in their current roles

Keep `api.enem.dev` as ENEM fallback (2009–2023) and OpenTDB as
English trivia fallback under CC BY-SA 4.0 with its 5-second rate
limit. Prefer bsvaz/official INEP for newer ENEM years when present.
Do not add duplicative Hugging Face ENEM/OAB/concurso datasets unless
unique coverage, provenance and license are proven on primary pages.

## Honest limits

- Server-gated counts are upper bounds. Accepted yield after client
  parser, missing-context, flag, truncation and subject gates will be
  lower and must be measured per banca/format before user-facing
  promises. The two 20-row format samples were first-row convenience
  samples, not random yield estimates.
- `com_imagem` exists with 62,823 rows, but its `/filter` endpoint
  returned HTTP 503 in this audit; figure rescue remains unproven
  until payload shape and reliability are verified in a small spike.
- The dataset has no concursos civis, redação, direito, informática,
  administração or contabilidade objective coverage. Military entrance
  exams in the Concursos track must stay labeled honestly.
- ETEC upstream is capped at 100 gated MC. The similar pool keeps
  vestibulinho sessions official today; CPS archive extraction is the
  durable ETEC fix.
- Official PDF extraction will reject some real questions. That is
  correct behavior: reject, never guess a gabarito, never invent
  alternatives, never show an answer before the student attempts.
- Non-commercial study posture is a hard boundary for bsvaz and
  official exam PDFs in this audit. Commercial distribution, embedding
  question banks, or redistributing extracted collections needs a
  separate rights review.

## Sources checked

- `docs/QUESTION-BANK-NOTES.md`
- `packages/discovery/src/expanded-bank.ts`
- `packages/discovery/src/official-archives.ts`
- `packages/discovery/src/enem.ts`
- `packages/discovery/src/opentdb.ts`
- Hugging Face dataset and LICENSE for `bsvaz/banco-de-questoes`
- Datasets-server `/info`, `/splits`, `/statistics`, `/filter`
  (2026-12-23, polite pacing above)
- Primary pages linked in the source table above
