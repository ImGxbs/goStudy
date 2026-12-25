# Question figure-dependency audit — 2026-12-25

Gabriel: find every question that truly needs an attached image, by
keywords and context, checking the internet/source when needed;
distinguish data already transcribed in text; rescue official
figures and prepare hosting; quarantine what cannot be resolved;
make sure attached figures actually enter Praticar.

## Result in one line

Seed **17,041 → 16,582** (official 9,978 → **9,521**, unofficial
7,063 → **7,061**). Of **506** missing/uncertain rows, **47 were
rescued** with a QA-passed official figure and **459 were
quarantined out of the drawable seed**. Imaged rows **150 → 197**,
image refs **166 → 217**, unique hosted figures **163 → 214**.
Nothing was pushed or uploaded: hosting is prepared locally and
needs Gabriel's explicit permission (test first, then push).

## Method

1. Decoded all 9 seed chunks (17,041 rows).
2. Broad candidate search over prompt **and alternatives**:
   Portuguese/English visual nouns (figura, imagem, gráfico,
   tabela, quadro, mapa, foto, ilustração, diagrama, esquema,
   charge, tirinha, cartum, desenho, gravura, vinheta, quadrinhos,
   infográfico, cartograma, planta, croqui, fluxograma,
   organograma, histograma, pictograma, painel, pôster, cartaz,
   anúncio, propaganda, capa, tela, captura, logotipo, símbolo,
   ícone, bandeira, brasão, moeda, cédula, selo, pintura,
   escultura, fachada, paisagem, retrato, caricatura, meme,
   print/screenshot and English equivalents), positional/deictic
   forms ("abaixo", "a seguir", "nesse gráfico", "de acordo com a
   figura"), observation verbs, visual labels ("Figura 1",
   "gráfico I"), narration ("a figura mostra/ilustra"), comics,
   spatial/shaded/colored regions, implicit diagrams (circuito,
   malha quadriculada, plano cartesiano, reta numérica,
   heredograma, fórmula estrutural, tabuleiro, balança,
   termômetro), source credits and broken-image markers.
   → 2,453 candidates (150 already imaged).
3. Hidden-pattern pass over rows with no visual noun (ilustrado,
   conforme representado/mostrado/indicado, representação deictic,
   climograma, anamorfose, legenda, escala gráfica, perfil
   topográfico, positional shape/circuit/region, shaded exact,
   curve/axis/legend, Roman-option + data/source/label).
   → +166 candidates.
4. Residual audit: a stratified sample of 300 rows was read from
   the 14,422 rows matching nothing above (no_visual 214,
   missing_required 28, uncertain 19, visual_optional 23,
   visual_transcribed 16). Many residual "missing" cases were
   base-text absence, not image absence. Image-specific systematic
   misses found: cladograma, tweets/postagens acima, curva B /
   formato da curva, informações/dados/expressão abaixo,
   partitura/pauta/melodia, alvo/dardo, balança/escala fragments,
   diagonais traçadas with polygon absent, corpo/força diagram,
   termo destacado/sublinhado with emphasis lost, positional
   estrutura/arranjo/disposição/configuração/montagem/mecanismo/
   aparelho/dispositivo/experimento/situação, positional
   vista/corte/seção/projeção/perfil/planta baixa.
   → +396 expanded candidates, then +115 second-residual
   candidates (exam results, musical score, fragment geometry,
   undefined stimulus).
5. Every candidate (3,130 rows) was semantically classified
   reading prompt + alternatives:
   - `attached` — renderable image already present;
   - `missing_required` — unseen visual information is necessary
     and not recoverable from prompt + alternatives;
   - `visual_transcribed` — the visual/data is sufficiently
     represented by text, table values, labels, measurements,
     topology, or alternatives describing graphs;
   - `visual_optional` — an original visual/context likely exists,
     but the question is fully answerable without it;
   - `no_visual` — false-positive concept/idiom/generic mention;
   - `uncertain` — context genuinely insufficient; source
     verification needed.
6. Rescue: `tools/extract-question-figures.py` gained an exact
   `--ids-file` mode so extraction follows the reviewed
   missing/uncertain list, not a regex pool. Official-PDF crops
   come only from the exact recorded `sourceUrl`, with question
   header location, prompt-overlap verification, crops bounded
   before alternatives, and rejection of crops containing
   alternatives/gabarito/answer-leak wording. ENEM used the
   api.enem.dev fallback (INEP PDF host closes connections from
   the VM), prompt-overlap verified, prompt files only.
7. Every new crop was visually QA'd on contact sheets
   (69 figure-question pairs). 13 questions were QA-rejected
   (wrong/fragment/logo-only/truncated crops: COTIL 2025 Q22,
   COTUCA 2011 Q23, COTUCA 2022 Q9b, IFSC 2022 Q10, OBF 2025
   Q17, OBMEP 2006 Q12/Q13, UNICAMP 2015 Q21, UNICAMP 2017 Q53,
   UPE 2016 Q12, UPE 2017 Q16, UPE 2023 Q9, ETEC 2026 Q45) and
   5 ENEM alternative-expression/label files were pruned
   (2018 Q128 A/B labels, 2018 Q179 expression files) while
   keeping those questions' real figures.
8. `tools/apply-figure-audit.py` applied rescue + quarantine in
   one change and prepared the hosting bundle locally.

Honest limit: 13,911 rows matched no broad/hidden/residual visual
pattern and were not each semantically read; the 300-row residual
sample + two residual pattern passes are the evidence for them,
not a per-row verdict. Residual base-text/context defects exist
separately from image defects and were not folded into the image
counts.

## Exact classification counts (3,130 candidates of 17,041)

| Class | Count | % of seed |
|---|---:|---:|
| attached | 150 | 0.88 |
| missing_required | 436 | 2.56 |
| uncertain | 70 | 0.41 |
| visual_transcribed | 419 | 2.46 |
| visual_optional | 248 | 1.46 |
| no_visual | 1,807 | 10.60 |
| **classified** | **3,130** | 18.37 |
| no visual pattern (residual) | 13,911 | 81.63 |

Transcribed (419) and optional (248) rows stay in the seed: their
data is in the text/options or the question is answerable without
the original visual. Quarantining them merely for a visual noun
would have thrown away 667 answerable questions. No-visual
(1,807) is mostly figura de linguagem, tabela-verdade, curva de
oferta, generic photos/cameras, institutional image, etc.

### missing_required (436) by banca / subject

Banca: PAS UnB 63, FUVEST 62, UnB 49, ENEM 46, ENCCEJA 26,
OBMEP 26, EsPCEx 24, UPE 23, CEFET-MG 18, ETEC 17, COTUCA 14,
UNICAMP 14, OBF 13, IME 11, AFA 7, Colégio Pedro II 7, COTIL 4,
Escola Naval 3, EPCAR 2, UERJ 2, IFSC 2, no banca 1, IFES 1,
IFG 1. Tier: 435 official, 1 unofficial. All 436 carry a
recorded `sourceUrl`.

Subject: Matemática 162, Física 81, Química 38, Português 36,
Biologia 31, Ciências 22, Geografia 16, Artes 12, História 10,
Inglês 9, Sociologia 7, Literatura 4, Espanhol 4, Filosofia 2,
Francês 2.

### uncertain (70) by banca / subject

Banca: UnB 20, PAS UnB 19, UPE 7, ETEC 7, FUVEST 3, EsPCEx 3,
IME 3, ITA 1, OBF 1, no banca 1, COTIL 1, AFA 1, UERJ 1,
Escola Naval 1, UNICAMP 1. Tier: 69 official, 1 unofficial.

Subject: Matemática 15, Física 10, Química 9, Inglês 7, Português
5, Artes 5, História 4, Literatura 4, Ciências 4, Sociologia 2,
Geografia 2, Contabilidade 1, Espanhol 1, Biologia 1.

### attached before audit (150)

ENEM 90, ETEC 25, UPE 10, COTUCA 8, OBMEP 6, UNICAMP 4, OBF 4,
UERJ 2, COTIL 1. Subjects: Matemática 89, Física 22, Biologia
10, Química 8, Português 7, História 6, Ciências 4, Geografia 3,
Filosofia 1. 166 refs, 163 unique URLs.

## Rescue result

Pool: 506 (436 missing_required + 70 uncertain).

- Official-PDF extraction: 34 OK / 472 FAIL over the pool
  (480 first pass: 32 OK; +26 second-residual rows: 2 OK).
- ENEM API fallback: 26 OK / 20 FAIL of 46 ENEM rows
  (16 HTTP 404 for 2024/2025, 4 prompt-mismatch).
- Visual QA rejected 13 rescued questions and pruned 5
  alternative-expression/label files.
- **Final rescued: 47 questions** (ENEM 26, UPE 8, COTIL 3,
  ETEC 3, UNICAMP 2, COTUCA 1, IFSC 1, OBF 1, OBMEP 1, UERJ 1;
  45 missing_required + 2 uncertain). Exact ids in
  `tools/figure-quarantine-2026-12-25.json` (`rescuedIds`).
- Manifest: 168 → **219 figures** after QA pruning
  (237 extracted, 18 pruned pairs/figures), all content-addressed
  WebP in `figures/`, hashes verified against filenames.
  Seed-referenced unique figures: **214**.

## Quarantine result

**459 rows removed from the drawable seed**
(390 missing_required + 69 uncertain), exact list with class,
banca, year, subject, visual type, semantic reason, source URL
and extraction failure in
`tools/figure-quarantine-2026-12-25.json`.

By banca: PAS UnB 82, UnB 69, FUVEST 65, EsPCEx 27, ENCCEJA 26,
OBMEP 25, UPE 22, ETEC 21, ENEM 20, CEFET-MG 18, IME 14,
COTUCA 13, OBF 13, UNICAMP 13, AFA 8, Colégio Pedro II 7,
Escola Naval 4, COTIL 2, EPCAR 2, UERJ 2, no banca 2, IFES 1,
IFG 1, IFSC 1, ITA 1.

Extraction-failure reasons (exact, grouped): header-not-found
178 (Cebraspe PAS UnB/UnB ciphered text layer — headers
unverifiable), download-failed curl-exit-52 131 (INEP
ENEM/ENCCEJA, FUVEST, CEFET-MG/COPEVE hosts close the
connection), no-figure-ink-found 28, RAR archive source 26
(EsPCEx/IME bundles), prompt-mismatch 23, ENEM API HTTP 404 16,
QA-rejected crop 13, download-not-pdf 10,
extended-figure-after-alternatives 8,
extended-crop-contains-alternative-marker 6, ENEM API
prompt-mismatch 4, crop-contains-alternatives 3,
crop-is-texto-base-box 3, crop-is-banner-or-stem-strip 3,
dataset-page source 2, and 4 single crop-guard rejections.

These rows are quarantined, not deleted from history: the JSON
keeps everything needed to reinstate a row when its official PDF
becomes reachable (e.g. fetched from a network the banca accepts)
and a crop passes QA.

## Hosting (prepared, not published)

- New crops copied to `figures/<sha256>.webp` (219 total) and
  the merged manifest to `tools/figure-rescue-manifest.json`.
- Seed markdown uses the canonical root URL
  `![figura|WxH](https://raw.githubusercontent.com/ImGxbs/goStudy/main/<sha>.webp)`;
  the app already falls back to the jsDelivr mirror and to
  `figures/<sha>.webp.b64.txt`, decoding and caching the real
  WebP permanently on device.
- Prepared locally, **not uploaded/pushed** (Gabriel's rule:
  test first, explicit permission before any push):
  `~/workspace/gostudy-figures-2026-12-25-root.zip` (214
  referenced WebP at zip root + manifest, 3.5 MB) and
  `~/workspace/gostudy-figures-2026-12-25-b64/` (214
  `<sha>.webp.b64.txt` text copies). Until Gabriel authorizes
  hosting the 51 new figures, rescued questions show the
  reserved aspect-ratio placeholder / retry on device, exactly
  like the 134 figures before their 2026-12-24 hosting.

## Praticar inclusion

- Attached/rescued seed questions flow through the normal seed
  fill; `seedCandidateToCandidate` sets `hasImages` from a
  renderable https raster in prompt/options (http/SVG never
  count), and the image cache downloads on demand with mirror +
  base64 fallback and permanent cache.
- No figure quota/bonus was implemented: Gabriel approved fixing
  repetition only, not a quota. Natural frequency after this
  audit is 197 imaged rows of 16,582 (1.19%), so figures remain
  rare in a random session unless a quota is approved later.
- Saved copies of quarantined rows never draw:
  `isDrawablePoolQuestion` checks the exact 459-id list in
  `apps/mobile/src/practice/figure-quarantine-ids.ts` against
  the saved `ref:<externalId>` / virtual `seed:<externalId>`,
  exempting a later rescued copy that carries a renderable
  hosted figure.

## Gate hardening

`packages/discovery/src/expanded-bank.ts` `missingContextReason`
was narrower than this audit — it caught only 18/436
missing-required rows. It now also knows histograma, heredograma,
cladograma, circuito, anúncio, rótulo and the other widened
visual nouns, conforme/como/segundo + visual, considerando/
examinando forms, nessa/nas deictics, "como mostra a figura",
representado/mostrado na figura, malha quadriculada, plano
cartesiano, reta numérica, fórmula estrutural, shaded/colored
region, positional informações/dados/expressão/equações,
tweets/postagens acima, curva B / formato da curva, diagonais
traçadas, exame de sangue, and positional estrutura/arranjo/
disposição/configuração/montagem/mecanismo/aparelho/dispositivo/
experimento/situação/vista/corte/seção/projeção/perfil/planta
baixa — with false-friend stripping (estrutura social, situação
econômica, aparelho digestório, planta industrial, tela do
celular, capa do livro, …) and the transcribed-table/description
exemptions preserved. A regex gate still cannot make the
semantic transcribed-vs-missing judgment (the widened detector
hits 44.5% of missing-required and also flags transcribed/
optional rows), which is why the seed itself was fixed by the
semantic audit + exact quarantine list, and the gate is the
ingestion safety net, not the verdict.

## Evening rescue (Gabriel authorized, 2026-12-25)

Gabriel authorized rescuing the 459 quarantined rows one by one and
hosting the figures. Six banca groups exhausted official PDFs,
official mirrors and the bsvaz dataset's per-question official-PDF
crops (`com_imagem`, figure region only, never whole alternatives),
with AnySearch/web where needed and visual QA on every crop.

- **458/459 rescued and reintegrated** (PAS UnB/UnB 151,
  FUVEST/UNICAMP/UERJ 80, ENEM/ENCCEJA/CEFET-MG 64, military 56,
  OBMEP/OBF/UPE 60, vestibulinho/MMMLU 47): official figure crops,
  restored base texts, emphasis and exact prompt repairs.
- **1 remains out**: `expanded:ifes-2023-q017`, officially annulled
  in the definitive IFES gabarito (PS 95/2023) — it must not draw.
- Seed **16,582 → 17,040** (official 9,977, unofficial 7,063);
  imaged rows 197 → **540**, prompt figure refs 217 → **580**,
  unique figures 214 → **547** (552 incl. option figures).
  Vestibulinho pool 1,749 → **1,812**, ETEC-own 832 → **853**.
- Hosting: all 552 referenced figures are in the public repo as
  `figures/<sha256>.webp.b64.txt` (80 earlier + 338 new, commits
  `37223a8` and `1e41a78`…`0147c4e`); the app downloads on demand
  with jsDelivr mirror + base64 decode + permanent cache.
  No app code was pushed — hosting only, as authorized.
- Integration: `tools/apply-figure-rescue-2026-12-25.py` over the
  six staging `results.json` files; seed test 7/7, typecheck clean.

## Prior-audit figure discards (Gabriel, 2026-12-25 evening)

Gabriel asked for the same one-by-one rescue on the other no-image
discards from earlier audits. Inventory of exact quarantine lists:
`FIGURE_QUARANTINE` / docs/FIGURE-QUARANTINE.md listed 186 rows
(177 figure-reference-missing, 6 merged, 3 missing-context);
35 were reinstated 2026-12-24, leaving **151 absent** from the seed
(FUVEST 41, OBMEP 19, ETEC 16, PAS UnB 13, UnB 13, CEFET-MG 12,
ENEM 10, others 27). The other exact lists are not image discards
(base-text 434 in tools/base-text-quarantine.json, subject-ambiguous
225 in tools/subject-quarantine.json) and were not folded in. The
2026-12-24 formatting audit also quarantined 328 figure-reference
rows before the classified 186 list existed; no exact ID list for
those 328 was retained in the repo, so they are not claimed here.

Rescue: **151/151 returned, 0 remaining, 0 annulled** (FUVEST/ENEM
51, OBMEP/OBF/UPE/UNICAMP 28, vestibulinho/CEFET 32,
PAS/UnB/military/other 40), official figure crops / exact prompt
repairs, every crop visually QA'd, exact question + official key
verified. Seed **17,040 → 17,191** (official 10,128, unofficial
7,063; imaged rows 540 → **684**, prompt refs 580 → **732**, unique
696; vestibulinho pool 1,845, ETEC-own 869). **149 new figures**
hosted as `figures/<sha256>.webp.b64.txt` in the public repo
(commits 75c9618, 5b1f7cc, 0383247, aa0ff2b; hosting authorized by
Gabriel), download on demand with permanent cache. Integration:
tools/apply-figure-rescue-prior-audits.py; staging + inventory in
tools/figure-rescue-prior-audits/. Seed test 7/7. No app code pushed
— hosting only; Gabriel tests first, then push.
