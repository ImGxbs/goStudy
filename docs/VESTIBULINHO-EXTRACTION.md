# Vestibulinho official extraction (Slice 3)

Implemented 2026-12-24. Runtime-download extraction of official
vestibulinho cadernos into the local bank, based on
`docs/VESTIBULINHO-SOURCES-AUDIT.md`. No question text is bundled:
PDFs are downloaded on the device from exact allowlisted official
URLs, parsed on-device, dedup-checked against the whole bank
before saving, and saved with banca/year/official-link provenance.
Device (Expo Go) verification is still pending — numbers below are
from the Node runtime-code harness against the live official PDFs.

## How it works

- **Manifest** (`VESTIBULINHO_MANIFEST`, 50 editions): ETEC 24
  (2013/1–2027/1; index editions on fatweb S3, 2013–2016 in the
  CPS uploads archive, each pair downloaded and self-identifying
  as official), COTUCA 11 (2015–2027 excl. 2021/2026),
  COTIL 8 (2016–2019 com_respostas, 2023–2026), IFSC 5
  (2025/1–2027/1 extensionless), FAETEC 1 (2025.1 Edital 4), IFSP 1
  (2027/1). Exact URLs only; nothing guessed.
- **Allowlist** (`OFFICIAL_ARCHIVES`): https + exact host + `.pdf`,
  or extensionless only on explicitly listed hosts (IFSC/CEFET-MG).
- **PDF extractor** (`packages/core/src/pdf-text.ts`, shared with
  material ingestion/concursos): own inflate, object streams,
  ToUnicode CMaps (incl. identity), CID fonts, Form XObjects,
  positioned runs, Tm-scaled Td advances, two-column reading order.
- **Parser**: headers `Questão NN` / `QUESTÃO NN` / `N.` / bare
  `NN` / spaced `quest Ã o NN` (IFSP); sequential guard; instruction
  lists that claim Q1 are discarded when the real Q1 arrives;
  trailing texto-base reattached to the next question.
- **Gabarito**: definitive/retificado only — ETEC criterion table,
  FAETEC dash table, IFSC pairs, IFSP discipline rows with
  `ANULADA`, COTUCA combined quadro (stripped from question text),
  COTIL comentada explicit `ALTERNATIVA CORRETA é X` markers.
  Annulled/missing letters are excluded, never guessed.
- **Quality gates**: complete alternatives for the edition's count,
  standalone stem (missing figure/base-text rejected), answer-leak
  rejection, duplicate stem/alternatives rejection, math-glyph
  normalization (incl. symbol-font PUA a–d markers), subject from
  gabarito discipline → section header → banca-scoped EF classifier
  (`classifyOfficialMateria`: weighted lexicons + structural signals
  + composition priors inside the banca's declared subject set;
  manifest range is a strong bonus clear content can override).
  ETEC cadernos interleave the 4 BNCC areas with no ranges, so
  content classification is the only honest path; COTIL's current
  48-question format (12 Português / 12 Matemática / 8 Ciências /
  8 História / 8 Geografia, official seleção page) carries ranges
  on the 2024–2026 entries, while 2023 (40 questions, verified in
  the caderno instructions) and 2016–2019 classify by content.
  Official questions are therefore grouped instead of discarded
  unclassified; provenance stays exact, only grouping is inferred,
  and the report counts any residual `unclassified`.
- **Dedup before save** (Gabriel's rule): every candidate is
  fingerprinted (`planIncomingDedup`) against official + unofficial
  + own + AI bank before anything is saved. Already-official
  duplicates are skipped; an official copy replaces an
  unofficial/own/AI duplicate in place (id/history preserved by the
  existing save path, which re-runs dedup as a second guard).
  Accounting reports checked / already-present / newly-extractable
  per edition and is persisted in pack state (`lastExtraction`).
- **Offline pack**: vestibulinho tracks extract one edition per
  chunk (newest first) before expanded-bank similar-pool chunks,
  under the same Wi-Fi/manual-consent, foreground, profile, pause
  and cap rules. Extracted questions count as pack-usable official
  (`official-archive` provider) and are clearable while untouched.
  Tried editions are recorded (`extractedEditionKeys`); transient
  blockers (fetch failure, gabarito not published yet) retry on a
  later run, never loop inside one run. Candidates are saved
  grouped under their classified subject; any residual unlabeled
  candidate is skipped (counted as `unclassified` in the report)
  rather than dumped under a wrong subject.
- **Formats corrected**: COTUCA 4 alternatives (was 5). IFSP
  2027/1 has **5** alternatives (a–e) in the official caderno —
  2025/1 had 4; the registry now says 5 with the variant noted.
  Extracted FAETEC/IFSP/IFSC questions rank as own-banca for their
  track in draws (`bancaPriority`).

## Live yield (2026-12-24, runtime code path, empty bank)

Checked = question blocks detected; present = already in bank
(second pass against the extracted set proves dedup: present =
newly-extractable, new = 0 in every row). Against a real device
bank, present will be higher (upstream official duplicates).

| Institution / edition | Checked | New | Rejected (main reasons) |
|---|---|---|---|
| ETEC 2025/1 (50 q) | 50 | 26 | alternatives-incomplete 15, base_text_missing 7, figure 2 |
| ETEC 2017/1 (50 q) | 47 | 22 | alternatives-incomplete 16, figure 6 |
| COTUCA 2025 (36 q) | 35 | 26 | figure 5, duplicate-alternatives 2 |
| COTIL 2026 comentada (48 q) | 48 | 27 | figure 7, alternatives-incomplete 6, no-gabarito 3, answer-leak 3 |
| FAETEC 2025.1 Edital 4 (40 q) | 37 | 15 | alternatives-incomplete 17, figure 2, annulled Q11 |
| IFSC 2026/1 (28 q) | 28 | 8 | base_text_missing 14, figure 6 |
| IFSC 2027/1 (28 q) | 25 | 2 | figure 8, alternatives-incomplete 7, annulled Q7 |
| IFSP 2027/1 (30 q) | 29 | 10 | alternatives-incomplete 14, figure 3 |

Subject classification was the weak spot for ETEC/COTIL (most
extracted candidates unclassified → skipped by the pack leg). The
banca-scoped classifier above now labels every ETEC/COTIL candidate
inside the declared subject set; live re-measurement of the yield
table with classification counts is still pending (device/VM
harness), and multidisciplinary ETEC questions get their best
single grouping label, which can differ from a teacher's area call.

## Honest blockers / gaps

- **ETEC semesters missing**: index lists 2017–2027 excl. 2021, but
  the index challenges automated fetch from the dev VM and exact
  fatweb ids for 2020, 2022, 2025/2, 2026, 2027/1 are unverified.
  They enter only through verified ids — never guessed URLs.
- **COTIL 2024 + 2025**: gabarito PDFs are image-only (no text
  layer, verified). No OCR in Expo Go; editions are skipped with
  reason instead of guessing letters.
- **COTIL 2016–2019 com_respostas**: only ~17/48 explicit
  `Alternativa correta é X` markers; the rest mark answers by
  formatting our extractor does not track. Blocker
  `comentada-gabarito-not-found`, retried on later runs.
- **COTUCA 2027**: archive caderno has no gabarito quadro yet
  (`combined-gabarito-not-found`, transient/retry).
- **Pedro II / EPCAR / CEFET-MG / Colégio Militar**: no verified
  exact official PDF URLs (host challenges / no central archive);
  similar pool only. CEFET-MG already has 991 gated upstream.
- **FAETEC/IFSP two-column yield** is partial (15/40, 10/30):
  column ordering works, but many alternatives still fail to parse
  complete. Rejected blocks are counted, never guessed.
- Extraction is foreground-chunked (~0.2–6 s/edition on the VM;
  phone will be slower). No background claim.

## Terms posture

Runtime device download from the banca's own site, non-commercial
study, banca/institution/year attribution + official link on every
question, definitive gabarito only, answers hidden until attempt,
no redistribution/bundling, removal on rights-holder request.
Third-party mirrors are never providers.


## ETEC seed expansion (Gabriel, 2026-12-24 — 800–900 target)

ETEC-own seed questions went from **32 to 966**. The official index
(2017–2027) alone caps at 790 raw questions, so the expansion also
captured the 8 older official cadernos (2013/1–2016/2) from the CPS
uploads archive. Build-time extraction ran the same parser/gates
over three text modes (runtime extractor, pdftotext layout, plain)
and unioned per question number, preferring runtime/plain text
(layout interleaves two columns); 947 unique gated questions, 13
already in the seed (dedup checked first, existing official copy
wins), **934 new** embedded as seed chunk-8 (provider
`official-archive`). Subjects classified by content: Matemática
250, Ciências 237 (+ Química 35, Biologia 9), Português 171,
Geografia 125, História 107. Parser fixes behind the yield:
explicit-header cadernos ignore dotted instruction lists (was
losing ~15 questions/edition), range texto-base attaches to every
question in the range, preamble texto-base before Questão 01 is
kept, out-of-order two-column headers sort by number.

New questions embedded per edition:

| Edition | New |
|---|---|
| 2027/1 | 45 |
| 2026/2 | 43 |
| 2026/1 | 45 |
| 2025/1 | 40 |
| 2024/2 | 41 |
| 2024/1 | 35 |
| 2023/2 | 35 |
| 2023/1 | 35 |
| 2022/2 | 42 |
| 2020/1 | 41 |
| 2019/2 | 44 |
| 2019/1 | 41 |
| 2018/2 | 44 |
| 2018/1 | 32 |
| 2017/2 | 33 |
| 2017/1 | 35 |
| 2016/2 | 38 |
| 2016/1 | 40 |
| 2015/2 | 40 |
| 2015/1 | 31 |
| 2014/2 | 38 |
| 2014/1 | 38 |
| 2013/2 | 36 |
| 2013/1 | 42 |

Remaining rejections are mostly figure-reference (~5/edition),
alternatives-incomplete in two-column math, and annulled/no-gabarito.
Figure rescue design (researched 2026-12-24): build-time page crops
(WebP, ~70 unique, ~2–3 MB, inside the ≤100 preinstalled budget)
referenced as `gostudy-figure://` markdown — not yet implemented;
figure questions stay gated out rather than admitted broken, and
the official PDF link on each question is the on-demand path.
