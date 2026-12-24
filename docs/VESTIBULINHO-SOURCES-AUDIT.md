# Vestibulinho official sources audit (Slice 1)

Date: 2026-12-23 (America/Sao_Paulo). Research + extraction-feasibility only.
No app code was changed for this audit. Sample PDFs were downloaded to
`/tmp/vest-audit/` on the dev VM and parsed with `pdftotext`; **no question
text is stored in this repo** — counts and hashes only.

Standing rules applied throughout (from `QUESTION-BANK-NOTES.md`,
`BANK-EXPANSION-AUDIT.md`, `OFFLINE-QUESTION-PACK.md`, `UNOFFICIAL-DEDUP.md`):

- Runtime/device download from exact allowlisted official URLs only; never
  bundle/embed question text; no third-party mirrors/aggregators as providers
  (Qconcursos, cursinhos, Scribd, Gabaru, Klass, SPES, Passei Direto, etc.
  are discovery hints at most, never provider/gabarito authority).
- **Dedup before extraction** (Gabriel, 2026-12-23): "Extraia somente as
  questões que não estão no banco de questões, então confira se a questão não
  está lá antes de a extrair." Every candidate is fingerprinted
  (`packages/core/src/question-dedup.ts`: normalized stem + alternatives set,
  near-duplicate Jaccard ≥ 0.82 + shingle ≥ 0.5, containment path) and checked
  against the existing bank **before** it is extracted/saved. Already-official
  duplicates are skipped (never re-extracted); an official copy wins over an
  unofficial/own/AI duplicate and replaces it in place
  (`planIncomingDedup`, winner order official > own > unofficial > AI).
- Definitive/retificado gabarito only; annulled questions excluded; answers
  and resolutions never shown before an attempt (combined gabarito/comentada
  files are an answer-leak risk and must be stripped at extraction).
- `pdftotext` yield below is an **upper bound** for a future pure-JS
  on-device extractor (the app has no PDF text extractor today; native
  extractors needing a dev build are out of scope for Expo Go).

## Current bank baseline (2026-12-23)

Official pool = public Hugging Face dataset `bsvaz/banco-de-questoes`
(config `texto`), runtime fetch only, non-commercial study/research posture,
banca + year attribution, official PDF link preserved. Gated vestibulinho
similar pool = **2,401** (ETEC 100, COTUCA 518, COTIL 316, Colégio Pedro II
`cp2` 255, IFES 40, CEFET-MG 991, IFPE 28, IFG 32, IFPA 43, IFFar 40,
IFSC 38, IFSul 0); EPCAR 416 own-banca. **FAETEC, Colégio Militar and IFSP
have no own banca upstream** — similar pool only, labeled honestly, never
relabeled as their own. ETEC upstream is capped (539 rows, 100 with
gabarito); the official CPS archive is the long-term fix.

Code gaps this audit confirms (doc only, no code change here):
`packages/discovery/src/official-archives.ts` has verified archive URLs only
for ETEC and COTUCA; IFSP/FAETEC/Colégio Militar/EPCAR are `archiveUrl: null`;
**COTIL, Pedro II and CEFET/IFs are absent from `OFFICIAL_ARCHIVES`**;
`isAllowlistedPdfUrl` (https + exact host + `.pdf` suffix) would reject
IFSC extensionless document URLs and CEFET-MG slug endpoints;
`parseOfficialExamText` splits only on line-start `Questão NN`, which
undercounts cadernos numbered `1.` / `01` / `QUESTÃO 01` (see yield table).

## Allowlist map (official archives)

| Institution | Official archive / entry point | PDF hosts to allowlist | Years verified | Format (last verified edition) | Gabarito |
|---|---|---|---|---|---|
| ETEC / Centro Paula Souza | `https://vestibulinho.etec.sp.gov.br/provas-gabaritos/` (index 2017–2027, no 2021; per-edition pages e.g. `…/provas-gabaritos/2027-1sem.asp?m=1`); CPS open-data page `https://dados.cps.sp.gov.br/provas-e-gabaritos-para-os-cursos-tecnicos/` | `vestibulinho.etec.sp.gov.br`, `fatweb.s3.amazonaws.com`, `dados.cps.sp.gov.br` | 2017–2027 on index (2021 absent); CPS page claims 2009–2026 | 50 MC, 5 alternatives (A–E), 240 min, no essay; single caderno | Separate PDF; may be retificado; annulments possible |
| COTUCA (Unicamp) | `https://exame.cotuca.unicamp.br/provas_anteriores` | `exame.cotuca.unicamp.br` | PDF hrefs 2007–2025 + 2027 (2026 absent from href list — verify; 2021 no exam, histórico) | 36 MC + redação, **4 alternatives (a–d)** in 2025 caderno, 210 min | Combined: gabarito quadro on first page of each file (strip before any display) |
| COTIL (Unicamp) | `https://www.cotil.unicamp.br/processo_seletivo/provas-anteriores/` | `www.cotil.unicamp.br` (`/wp-content/uploads/…`, robots explicitly allows uploads) | 2016–2019, 2023–2026 listed (2021/2022 no exam; 2020 absent); 2027 gabarito also published | 48 MC + short essay, 4 alternatives (a–d), 210 min | Separate PDF; 2016–2019 "gabarito" = `prova_YYYY_com_respostas.pdf` (combined, leak risk); 2026 prova comentada |
| IFSP | No single archive. Per-edital documents on `processoseletivo.ifsp.edu.br` (opaque hashed media URLs, e.g. `…/cursos-tecnicos-2027-1/todos-documentos/`) + news on `ifsp.edu.br` | `processoseletivo.ifsp.edu.br`, `ifsp.edu.br` | Per edital; 2025/1 caderno and 2024.2 gabarito sampled; 2027/1 integrado exam 22/11/2026 | 30 MC, **4 alternatives** (2025/1 caderno), 180 min, no essay; Prova A/B (tipo) cadernos | Separate; preliminar → definitivo (2027/1: Q29 annulled in definitivo) |
| Colégio Pedro II (CPII) | `#PARTIU CP2` `https://blog.cp2.g12.br/cp2digital/provas/` (video-corrected questions 2014–2025, split 6º ano vs 1ª série EM/integrado; "PROVAS, GABARITOS E SIMULADOS" download link target not captured) + per-edital files on `dhui.cp2.g12.br` | `blog.cp2.g12.br`, `dhui.cp2.g12.br`, `www.cp2.g12.br` | 2014–2025 material; per-course integrado cadernos (regular ≠ integrado ≠ course-specific) | 20 MC, 4 alternatives (A–D), 180 min, scored essay | Separate; `#`/ANULADA marks annulments; gabarito per course/variant |
| Colégio Militar (SCMB, 15 schools) | **No central official archive found.** Each Colégio Militar publishes its own processo seletivo documents; edital requires next-day caderno + gabarito disclosure per school | Per-school `*.eb.mil.br` hosts only, curated per edital (none verified yet) | Per school/per edital | 40 objective (20 Matemática + 20 Língua Portuguesa), 5 alternatives, redação/produção textual; entry mainly 6º ano, few 1º ano EM places | Separate, per school; annulments marked ANULADA |
| FAETEC (RJ) | Archive lives with the edital organizer, which rotates. Current: COSEAC/UFF `https://portal.coseac.uff.br/faetec-2025-provas/` (also `faetec-2025-2-provas/`, `faetec-2026-2-provas/`); FAETEC site itself has no past-provas archive | `portal.coseac.uff.br` (current organizer; new host per organizer change), `www.faetec.rj.gov.br` | 2025.1, 2025.2, 2026.2 COSEAC pages verified | 40 MC, 4 alternatives (A–D), 210 min, no essay (técnico integrado/concomitante/subsequente edital only; exclude fundamental/especialização/superior editais) | Separate: Caderno \| Gabarito Definitivo \| Justificativas (justificativas = leak risk, never pre-answer) |
| EPCAR / EA CPCAR (FAB) | `https://www.fab.mil.br/ingresso/provas.html` ("PROVAS ANTERIORES", EA CPCAR 2018–2026, Prova Aplicada + Gabarito Oficial per year; same page lists AFA EA CFOAV/INT/INF — exclude, post-EM) | `www.fab.mil.br` | 2018–2026 table (page crawl 2026-03-19; re-verify currency) | 48 objective (16 English + 16 Math + 16 Portuguese), 4 alternatives, redação; versão A/B cadernos; numbering restarts per subject | Separate official gabarito; must match versão |
| CEFET-MG | `https://copeve.cefetmg.br/processosanteriores` | `copeve.cefetmg.br` (extensionless slug endpoints, e.g. `…/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026`) | Técnico provas + gabaritos 2005–2026 (2021 sorteio, no prova) | Recent: 50 MC, 4 alternatives (15 PT/Literatura + 15 Math + 8 Ciências + 6 Geografia + 6 História), `QUESTÃO 01` headers | Separate per edital |
| IFSC | `https://www.ifsc.edu.br/provas-e-gabaritos` + older `https://ifsc.edu.br/en/provas-e-gabaritos-antigos` | `www.ifsc.edu.br`, `ifsc.edu.br` (extensionless document URLs, e.g. `…/documents/d/ingresso/2026-1-ec-int-prova-ifsc`) | 2022.2–2027.1 on main page; older page back to ≥2017.1 | Recent integrado: 28 MC, 5 alternatives (A–E), 7 per area (PT/Math/Geo-Hist/Ciências); separate integrado/subsequente/vestibular | Separate: preliminar / respostas aos recursos / **definitivo** (use definitivo only) |
| IFES + other IFs / CEFET-RJ | Per-edital PDFs (IFES on `ifes.edu.br`); IFPE/IFG/IFPA/IFFar/IFSul not individually mapped; CEFET-RJ via organizer Selecon (`anexos.cdn.selecao.net.br`) | Per institution/organizer, curated manifest only | Per edital | IFES recent 40 MC A–E (older 50q); CEFET-RJ recent 30q integrado, gabarito per course code | Separate, definitivo only |

## Terms / robots notes

- No source verified an open license permitting embedding/redistribution of
  question text. The CPS open-data page is the strongest signal (purpose is
  to publicize provas/gabaritos, semiannual updates, content explicitly
  **not secret/restricted**), but its CKAN license fields are blank and CPS
  rights are reserved — do not claim CC-BY. This audit is not legal advice.
- Defensible posture everywhere: runtime/device download from exact
  allowlisted official URLs, non-commercial study, banca + institution +
  year attribution, official source link preserved, definitive/retificado
  gabarito only, annulled questions excluded, answers hidden until attempt,
  removal on rights-holder request. Commercial distribution needs a separate
  rights review.
- Robots (fetched 2026-12-23): no relevant disallow on
  `dados.cps.sp.gov.br` (`Allow: /`), `exame.cotuca.unicamp.br`,
  `www.cotil.unicamp.br` (explicit `Allow: /wp-content/uploads/`),
  `portal.coseac.uff.br`, `www.faetec.rj.gov.br`, `www.ifsc.edu.br`,
  `ifes.edu.br`; `processoseletivo.ifsp.edu.br/robots.txt` → 404 (no file).
- Several official hosts block/timeout from this VM's egress:
  `vestibulinho.etec.sp.gov.br` and `www.fab.mil.br` return Cloudflare 403
  challenges, `blog.cp2.g12.br`/`dhui.cp2.g12.br` and `copeve.cefetmg.br`
  empty-reply/timeout, IFSP news returned HTTP 202 with 0 bytes. That is
  **not proof** they block a student device, but runtime fetch must handle
  bot-challenge/403 honestly and fall back to opening the official PDF /
  user-picked import. Do not bypass challenges. Note the ETEC PDFs
  themselves live on `fatweb.s3.amazonaws.com` and downloaded cleanly once
  the exact URLs were known — a curated manifest avoids the challenged
  index pages at runtime.

## Sample extraction yield (one edition per institution, `pdftotext`)

Naive sequential-header parser per source numbering pattern; "complete" =
all alternatives detected in the segment. Figure/table-flagged questions
need image/context handling or rejection by the existing missing-context
gate — they are not automatically usable.

| Sample | Prova | Detected | Complete alternatives | Gabarito parsed | Notes |
|---|---|---|---|---|---|
| ETEC 2027/1 (Ensino Técnico) | 24 pp, 71,344 chars (layout) | 49/50 (`Questão NN`) | 49/49 (5 alts) | 50/50 separate PDF, clean two-column table | 7 figure/table-flagged. Q14 header missed by naive pattern. Exclude especialização/remanescentes/certificação cadernos from the pool |
| COTUCA 2025 | 23 pp, 64,316 chars | 36/36 (`N.`) | 36/36 (4 alts) | 36/36 combined quadro on p.1 | 8 figure/table-flagged. Older years (2008) discursive — gate per edition. **2026 edition absent from archive hrefs — verify** |
| COTIL 2025 | 19 pp, 49,083 chars | 48/48 (`N.`) | 48/48 (4 alts) | **0 — gabarito PDF is image-only** (1 p, 0 chars) | 13 figure/table-flagged. Gabarito needs OCR, or use prova comentada (2026: 30 pp, 83,745 chars, resolutions must be stripped) / another year's text gabarito. Never guess letters. Equation-editor symbol-font digit encoding already folded by dedup normalization |
| FAETEC 2025.1 Edital 4 (COSEAC) | 12 pp, 31,281 chars | 27/40 naive (`NN` two-column) | 25/40 | 40/40 definitivo, clean `NN – X` table | Two-column layout interleaves under both layout and reading-order extraction; **column-aware (x-coordinate) extraction required**. Yield above is the naive-parser floor, not the source ceiling |
| IFSC 2026.1 integrado | 24 pp, 55,642 chars | 28/28 (`QUESTÃO NN`) | 28/28 (5 alts) | 28/28 definitivo, clean table | 11 figure/table-flagged. Best-structured IF archive. Extensionless URLs vs current `.pdf` allowlist check |
| IFSP 2025/1 Prova A | 15 pp, 63,323 chars | 13/30 naive (bare-number headers, two-column) | 12/30 | 30/30 (2024.2 gabarito final sampled separately, A–D) | Two-column + numbering-style change mid-caderno; column-aware extraction required. Tipo A/B matching mandatory; only integrado is vestibulinho-relevant |
| IFES PS 53/2024 | gabarito only sampled | — | — | 40/40 A–E, clean 3-column table | No caderno sample yet |
| Pedro II | not downloadable from VM (empty reply) | — | — | format verified via search extracts (20q A–D, ANULADA marks) | Yield not measurable from VM; device verification required |
| EPCAR | PDF URLs behind FAB table not captured; host Cloudflare-403 from VM | — | — | separate official gabarito per year/versão | Yield not measurable from VM; segment by subject blocks (numbering restarts), match versão A/B |
| CEFET-MG | archive/caderno endpoints empty-reply from VM | — | — | separate per edital | Yield not measurable from VM. Already 991 gated upstream — archive value is completion/new years |
| Colégio Militar | no official sample obtainable (mirrors only, rejected) | — | — | per-school separate | Weakest source: per-school/per-edital manifest, school + year attribution, never a generic scrape |

Discrepancies to fix/verify in app data (not changed here):
`vestibulinho-logic.ts` says COTUCA 5 alternatives — 2025 caderno says
**4**; IFSP code says 4 and the 2025/1 caderno confirms **4** (a
simple-language edital summary claiming 5 appears wrong — verify against
the 2027 edital primário). CPS open-data page HTML contains the literal
unrendered shortcode `[vestibulinho_embed]` and no prova links in static
HTML — a runtime fetcher cannot rely on it; use the vestibulinho index /
curated S3 manifest instead.

## Dedup-before-extraction accounting (sample editions)

Method: each detected sample question was fingerprinted (normalized token
set of stem + alternatives segment) and checked against the existing
official bank (bsvaz rows for that banca, sample year ± 1, retrieved via
datasets-server `/filter`, polite pacing; token-Jaccard ≥ 0.35 against the
upstream `texto` field — matches observed were 0.77–1.0, non-matches ~0)
**before** counting it as extractable. Unofficial providers (MMMLU PT_BR,
The Trivia API, OAB/FGV, POSCOMP, OpenTDB) cover no vestibulinho
institution, so unofficial duplicates would only be legacy/manual copies in
a local bank. The local device bank is not accessible from the repo/VM:
runtime extraction **must** run `planIncomingDedup` against the profile's
local bank on device (official replaces unofficial/own/AI in place;
already-official is skipped). Numbers below are therefore "vs upstream
official bank"; the local check is a required implementation gate, not a
measured number. No extracted text was saved — counts only.

| Institution / sample | Checked | Already present (official → skip, do not re-extract) | Already present (unofficial → official replaces) | Newly extractable |
|---|---|---|---|---|
| ETEC 2027/1 | 49 | 0 (upstream has 0 rows for ano 2027) | 0 measured (local gate at runtime) | **49** |
| COTUCA 2025 | 36 | 35 | 0 measured | **1** (Q28) |
| COTIL 2025 | 48 | 48 (all oficial upstream) | 0 measured | **0** |
| IFSC 2026.1 | 28 | 0 (upstream has 0 rows for ano 2026) | 0 measured | **28** |
| FAETEC 2025.1 E4 | 27 detected (40 in caderno) | 0 — no FAETEC banca upstream | 0 measured | **27 detected** (40 once column-aware parsing lands) |
| IFSP 2025/1 A | 13 detected (30 in caderno) | 0 — no IFSP banca upstream | 0 measured | **13 detected** (30 once column-aware parsing lands) |
| Pedro II / EPCAR / CEFET-MG / Colégio Militar | 0 (no sample obtainable from VM) | — | — | not measurable yet; expect high already-present for CP2/EPCAR/CEFET-MG years already upstream, mostly-new for Colégio Militar |

Takeaway: dedup-first is not a formality — for COTIL 2025 it correctly
blocks 48/48 re-extractions and for COTUCA 2025 blocks 35/36, while recent
editions (ETEC 2027/1, IFSC 2026.1) and no-banca institutions (FAETEC,
IFSP) are almost entirely new value.

## Parse strategy per source

Common pipeline: curated manifest of exact official URLs (prova +
definitive gabarito, edition/tipo/versão pinned) → device download →
pure-JS text extraction spike (existing `fflate`, ToUnicode CMaps,
`Tf`/`Tj`/`TJ`) → per-source segmenter → existing gates (official gabarito
letter present, complete alternatives, no missing context, annulled
excluded) → **dedup check (`planIncomingDedup`) before save** → save only
new questions, official replacing unofficial in place. Fallback when fetch
is challenged/blocked: open official PDF / user-picked import. No runtime
archive scraping.

- **ETEC**: manifest per semester from vestibulinho index (S3 PDF URLs);
  `Questão NN` headers, `(A)`–`(E)` alternatives; gabarito table
  `NNN X Cn`; exclude especialização/remanescentes/certificação; use
  retificado gabarito when published. Highest value (own pool capped at
  100 gated upstream; 2017–2027 ≈ 19 semesters × 50q).
- **COTUCA**: single-column, `N.` headers, `a)`–`d)`; strip p.1 gabarito
  quadro into the answer map, never display it; restrict to
  objective-format years; verify missing 2026.
- **COTIL**: single-column, `N.` headers, `a)`–`d)`; gabarito may be
  image-only → OCR or prova comentada/com_respostas with resolutions
  stripped; texto-base (TEXTO I–V) attachment required.
- **FAETEC (COSEAC)**: two-column caderno → column-aware extraction by
  x-coordinate; `NN` headers, `(A)`–`(D)`; definitivo gabarito `NN – X`;
  manifest per semester/edital, técnico edital only; organizer change =
  new allowlist host.
- **IFSP**: two-column, bare-number headers, `( A )`–`( D )`; column-aware
  extraction; Prova A/B tipo matching; preliminar vs definitivo (annulled
  excluded); manifest per edital (hashed media URLs cannot be guessed).
- **IFSC**: `QUESTÃO NN`, `(A)`–`(E)`; definitivo gabarito only; integrado
  vs subsequente vs vestibular separation; allowlist must accept
  extensionless document URLs on the exact host.
- **Pedro II**: `QUESTÃO N`, `(A)`–`(D)` inline alternatives; per-course
  caderno/gabarito pairing; 6º ano material excluded (below EM level) or
  labeled separately; texto-base heavy.
- **EPCAR**: segment by subject blocks (numbering restarts), `01 -` style;
  versão A/B gabarito matching; manifest from FAB table once PDF URLs are
  captured from a device/browser that passes the challenge.
- **CEFET-MG / IFs**: `QUESTÃO NN` (CEFET-MG recent); extensionless slug
  endpoints; dedup will skip most CEFET-MG (991 already gated) — prioritize
  new years and thin IFs (IFSul 0, IFPE 28, IFG 32).
- **Colégio Militar**: last priority. Per-school manifest only, school +
  year attribution; 6º ano vs 1º ano EM separation; no generic scrape.

## Blockers / open questions

1. Cloudflare/empty-reply hosts (ETEC index, FAB/EPCAR, CEFET-MG, CP2,
   IFSP news) — unverified from a real student device/residential network;
   needs device verification, not assumption. Curated manifests of exact
   PDF URLs (ETEC S3 pattern) sidestep challenged index pages.
2. Exact target of CP2 "PROVAS, GABARITOS E SIMULADOS" link; exact EPCAR
   PDF URLs behind the FAB table; any official Colégio Militar per-school
   archive exemplar.
3. COTUCA 2026 absence and 2027 alternatives count; IFSP 2027 alternatives
   (4 confirmed for 2025/1); ETEC 2021 gap.
4. COTIL image-only gabaritos (OCR decision) and two-column extraction
   (FAETEC/IFSP) are the two parser investments that unlock the most
   newly-extractable questions.
5. Allowlist code must learn extensionless official document URLs
   (IFSC/CEFET-MG) and the missing institutions (COTIL/CP2/CEFET/IFs)
   before any runtime fetch — separate authorized slice.

## Ranked recommendation

1. **ETEC manifest** (S3 PDFs, clean yield 49–50/edition, almost all new) —
   biggest own-banca gap.
2. **IFSC + COTUCA/COTIL manifests** (clean single-column yield; dedup
   skips already-upstream years, new editions are pure gain; COTIL needs
   gabarito OCR/comentada path).
3. **FAETEC-COSEAC + IFSP** (no upstream banca — all new — but need
   column-aware extraction first).
4. **Pedro II / EPCAR / CEFET-MG** curated manifests after device-side URL
   capture/verification.
5. **Colégio Militar** per-school, last.
