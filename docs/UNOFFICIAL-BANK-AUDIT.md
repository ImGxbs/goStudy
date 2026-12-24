# Unofficial question sources — audit (2026-12-23)

Research only; nothing implemented. Gabriel's direction: unofficial
sources may enter, marked **"banco não oficial"**, deduplicated
against the official bank (`bsvaz/banco-de-questoes`, see
`QUESTION-BANK-NOTES.md`). Criteria: legitimate, keyless at runtime
in Expo Go, no new native dependency, license/terms verified on the
primary page, live counts where an API/dataset-server exists.

Headline: there is **no clean, licensed, pt-BR community bank of
vestibular/vestibulinho/concurso questions** waiting to be plugged
in. What exists cleanly is (1) a large MIT pt-BR benchmark bank,
(2) English trivia APIs, and (3) OER textbook material without a
question API. The big pt-BR exam datasets are republications of
official exams whose uploader license tag does not transfer the
banca's rights — usable, if at all, only in the same posture as the
official bank (runtime fetch, non-commercial study, attribution,
removal on request), explicitly marked unofficial. Concursos civis
remain the uncovered gap: no legitimate keyless source found.

## Tier A — clean license, implementable now (JSON over HTTPS)

### 1. openai/MMMLU, config `PT_BR` — best new source

- **What:** professional human pt-BR translation of the MMLU test
  set. Live via datasets-server `info`/`first-rows` 2026-12-23:
  **14,042** questions, 57 subjects, 4 alternatives, answer letter,
  fields `Question/A/B/C/D/Answer/Subject`. Same keyless
  datasets-server `filter` endpoint the official bank already uses
  (`config=PT_BR&split=test&where="Subject"='...'`, max 100 rows).
- **License:** MIT on the dataset card (OpenAI). Commercial use
  allowed; keep the MIT notice/attribution. This is a genuine
  rights-holder license, unlike Tier B tags.
- **Gated count (subject allowlist, counts per subject live from
  the identical MMLU test split):** ~**5,980** before text gates,
  est. **5.2–5.7k** after gates (stem/alternatives complete,
  no missing-passage reference, dedup):
  - Core ensino médio/fundamental **3,351**: elementary mathematics
    378, high-school mathematics 270, biology 310, chemistry 203,
    physics 151, geography 198, world history 237, European
    history 165, conceptual physics 235, astronomy 152, philosophy
    311, sociology 201, prehistory 324, statistics 216.
  - Gap-fill for concursos **2,048**: informática 412 (HS/college
    CS, computer security, machine learning), administração/
    economia 1,065 (management, marketing, business ethics,
    micro/macroeconomics), contabilidade 282 (professional
    accounting), raciocínio lógico 289 (formal logic, logical
    fallacies). These are exactly the catalog subjects with no
    official coverage today.
  - Hard/college **581**: college biology/chemistry/physics/
    mathematics, anatomy.
  - **Excluded:** professional law 1,534 (US law — never present as
    direito brasileiro), moral scenarios 895, miscellaneous 783,
    professional/HS psychology, US history/government/foreign
    policy, clinical/professional medicine, virology, etc.
- **Quality:** human-translated, alternatives always complete, no
  images; math is plain-text notation (`sqrt(2)`, `x^5`, `Z_5`) —
  needs the existing notation rendering or a gate. Known MMLU
  label noise exists; no explanations. Difficulty must be
  estimated from subject level (elementary = easy, HS = medium,
  college/professional = hard), never presented as official.
- **Overlap vs official:** ~zero exact overlap (translated US
  exams); stem-hash dedup still mandatory.
- **Fit:** ensino médio, vestibulares (supplement only), concursos
  gap subjects, Desafie-se hard pool. **Exclude from vestibulinho**
  (wrong level/context) and from ENEM simulado core (not ENEM
  style). Chip: `Banco não oficial · MMMLU`.

### 2. The Trivia API — English supplement

- **What:** keyless `GET https://the-trivia-api.com/v2/questions`
  (verified live; `contentFilter=family`, category/difficulty
  filters, hint + explanation on most questions). Live
  `/v2/metadata` 2026-12-23: **15,480 approved**, of which
  `text_choice` **8,917** (rest text-input/image, paid tiers);
  difficulty easy 3,056 / medium 7,637 / hard 4,787.
- **License:** CC BY-NC 4.0 on the provider's pricing page;
  attribution requested, **commercial use needs a paid plan**.
- **Gated count:** relevant categories (science 1,995, geography
  2,107, history 1,674, arts & literature 1,531, general knowledge
  616, society & culture 1,717 = 9,640 all types); text-choice
  share implies est. **~5.5k** gated. English only keyless —
  translations require key/paid plan.
- **Fit:** inglês/atualidades/general practice only, marked
  unofficial; never vestibular/vestibulinho/concurso core.
  Dedup against OpenTDB (both trivia; some conceptual overlap).

### 3. Open Trivia DB — already implemented (baseline)

5,299 verified questions live (`api_count_global.php`), CC BY-SA
4.0, keyless, 1 req/5s/IP. Not new; listed so Tier A totals are
not double-counted.

## Tier B — conditional: uploader tag, banca rights underneath

A license tag on a republication of official exams does not make
the questions MIT/CC — the banca/author rights remain, exactly as
the `bsvaz` LICENSE honestly states. These are only defensible in
the official bank's existing posture: runtime fetch only, never
bundled, non-commercial study, banca + year + dataset attribution,
removal on request, chip `Banco não oficial` next to banca/year.
Gabriel should explicitly accept that posture per source; none is
a "clean license".

| Source | Live count | Tag | Value / problem |
| --- | ---: | --- | --- |
| `russ7/oab_exams_2011_2025_combined` | 5,605 | MIT | Only real **direito brasileiro** pool found (OAB/FGV 2011–2025, alternatives + gabarito, `nullified` field — filter returned the full total, verify values at implementation; gated est. ~5.3k). No subject column: direito constitucional/administrativo/penal/civil mapping needs keyword classification with clear-margin rule. |
| `maritaca-ai/poscomp` | 140 (130 no image) | CC BY 4.0 | POSCOMP computing, subject field present; small informática top-up for concursos. |
| `HenriqueGodoy/Alvorada-bench` | 4,515 | MIT | ENEM/FUVEST/UNICAMP/ITA/IME 1981–2025 with subject/year. Overlap with official bank is high; residual after dedup is unmeasured and expected small — only worth it if a residual count is measured first. (Card contains agent-directed text; ignored.) |
| `portuguese-benchmark-datasets/BLUEX` | 1,422 (812 no image) | none (`nicholasKluge` copy: other, 724) | FUVEST/UNICAMP overlap; `Tropic-AI/BLUEX-v2` (919, CC BY tag) is discursive, not MCQ. Skip. |
| `maritaca-ai/enem` | 540 (2022–2024) | Apache-2.0 | INEP portal content is CC BY-ND 3.0 (verbatim + attribution, no derivatives; third-party texts/images inside keep their rights). 100% overlap with official ENEM — no gain. |
| `IFSP-HTO/BancoFisica` (GitHub) | 907 `.Rnw` files | GPL-3.0 | Authorial pt-BR physics bank by IFSP-Hortolândia teachers (R/exams). Sample of 60: schoice 32, cloze 14, num 12, mchoice 1, string 1; 38/60 stems contain R `\Sexpr` randomization, 18/60 images. Static schoice/no-image gated subset est. **100–250**, but needs an R/LaTeX-subset parser and raw-GitHub fetching (unauthenticated API tree = 60 req/h/IP). GPL copyleft on adapted questions + the README's public showcase deliberately does not expose the full bank — ask the authors / Gabriel decision before use. |

## Tier C — legitimate OER, not runtime-feasible now

- **LibreTexts ADAPT:** 240k+ openly licensed elements claimed on
  the primary site, per-item license (often CC BY 4.0), English.
  Quiz-bank access needs a verified instructor account; no
  documented keyless public question API found. Future spike only.
- **OpenStax:** books CC BY-NC-SA (some CC BY), attribution +
  share-alike, non-commercial; Exercises API is OAuth, test banks
  need an educator account, English textbook MCQs would need
  parsing. Future curation, not a provider now.
- **Khan Academy:** exercises CC BY-NC-SA with required attribution
  wording, non-commercial — but **no public API** (primary help
  page) and scraping is prohibited. Reject as runtime source.
- **CK-12:** CC BY-NC content, no public API/bulk download,
  English. Reject as runtime source.
- **Siyavula:** unbranded ePub CC BY / branded CC BY-ND,
  English/Afrikaans maths/science textbooks, mostly open-ended
  exercises in PDF/ePub. Future curation only.
- **Livro Aberto de Matemática (IMPA/OBMEP):** per-book CC
  BY-NC-SA (some CC BY-SA), pt-BR, exercises with solutions in
  PDF, open-ended, no MCQ alternatives, no API. Future maths
  curation with a PDF path; not a question provider now.
- **Aprenda Mais (MEC/Rede Federal):** authorial course questions
  are CC BY-NC-SA by edital (≥20 closed questions/module), but
  they live inside Moodle courses with no public keyless API.
  Future partnership/export route.
- **Wikiversidade/Wikilivros:** CC BY-SA, MediaWiki API keyless,
  but no structured pt-BR MCQ bank found. Reject now.
- **`questoesmedpro/gabaritos-revalida-enamed-enare`:** CC BY 4.0,
  2,650 rows — gabarito/tema/assunto only, **no enunciado or
  alternatives**; the linked question pages are their site (no
  scraping license). Not a bank; could pair with official
  INEP/EBSERH PDFs in the official-archive path.

## Rejected, with reason

- **No/unclear license:** `CEIA-POSITIVO/vestibular-gen_qa` 15,717
  (no license; generated QA derived from vestibular questions,
  provenance unclear), `eliasjacob/simulados_enem` 7,357 (none),
  `eduagarcia/enem_challenge` 1,432 and `eduagarcia/oab_exams`
  2,210 (none), `AndreMitri/*` ENEM/Unicamp (none),
  `northern-64bit/ENADE...` 483 (unknown), medicine-entrance
  dataset (unknown), `Portuguese-MMLU/*` (none),
  `CEIA-GAIA-EDU/gaia-edu-enem` 815 (`other`, LAI claim, ENEM
  overlap), GitHub ENEM/UEA banks with no license or code-only
  MIT (license covers code, not banca questions).
- **Gated/private:** `Fazzioni/concursos_2.3M_with_gpt-oss`
  (401, no license) — the only large concursos-civis dataset
  found, and it is not usable. `LucasGiraldi/concursos-publicos-
  brasil` is CC BY 4.0 but contains editais, not questions.
- **AI-generated, unverified gabarito:**
  `celsowm/oab_gemini` 6,957 (Apache tag; Gemini-generated OAB
  questions, no subject field) — worse than the app's capped,
  gated AI last resort. Reject.
- **Superseded:** `FreedomIntelligence/MMLU_Portuguese` (MIT,
  GPT-3.5 machine translation) — MMMLU human translation replaces
  it; never ingest both (near-total duplication).
- **Aggregators/scraping:** Qconcursos (terms updated 2025-10-31
  prohibit reproducing/copying/exploiting the service and reserve
  IP in its bank organization), Gran, Aprova, TecConcursos and
  similar concurso/vestibular aggregators, Brainly (user content,
  no reuse license for a bank), Scribd/Passei Direto/cursinho
  apostilas (pirated or unlicensed). No scraping any of these.

## Dedup and labeling design (for whoever implements)

- Provenance rank everywhere: official expanded/ENEM/archive >
  Tier A unofficial > Tier B unofficial (if accepted) > own
  bank/imported > AI last (existing 10% AI cap unchanged).
  Unofficial fills only after official, before AI.
- Dedup keys: namespaced external id (`mmmlu:PT_BR:<row>`,
  `triviaapi:<id>`, `oab:<exam>:<number>`), normalized stem hash
  (lowercase, strip accents/punctuation/whitespace), and
  alternatives-set hash; near-duplicate check (token Jaccard
  ≥ 0.9 within same subject) for Tier B vs official.
- Honest limit: dedup vs the official bank can only run against
  questions already in the local bank (the full 62,823-row dataset
  is not on device). Fill official first, then unofficial with
  hash checks; when an official question later arrives that
  duplicates a banked unofficial one, replace/upgrade provenance
  instead of keeping both.
- Labeling: chip `Banco não oficial · <source>` on session,
  result, bank and preview surfaces; Tier B also keeps banca +
  year. Attribution + license + source link stored in the
  explanation (survives export), as the official bank does.
  Settings → Fontes e créditos gains each source with its license
  essence and commercial limit (Trivia API/BancoFísica/Tier B are
  non-commercial or copyleft-constrained; MMMLU MIT is not).
- Track guards: no MMMLU/Trivia in vestibulinho or ENEM simulado
  core; MMMLU gap subjects only where the catalog subject matches
  (informática/administração/contabilidade/raciocínio/direito
  never from US-law subjects); OAB only for direito subjects,
  never presented as concurso civil.

## Ranked recommendation

1. **MMMLU PT_BR** — implement first: clean MIT, ~5.2–5.7k gated
   pt-BR, fills informática/administração/contabilidade/
   raciocínio gaps, same datasets-server machinery, zero overlap.
2. **The Trivia API** — small English/atualidades supplement,
   CC BY-NC, ~5.5k gated, hints/explanations included.
3. **OAB dataset (Tier B)** — only with Gabriel's explicit
   acceptance of the bsvaz-style posture; ~5.3k direito questions
   is the largest pt-BR gap-fill available anywhere legitimate-
   adjacent. POSCOMP (130) can ride along for informática.
4. **BancoFísica** — after asking authors / accepting GPL +
   parser cost; 100–250 authorial physics questions.
5. Everything else: skip (overlap, discursive, no license, or
   no runtime path). Concursos civis still have no legitimate
   keyless source; the honest label stays.
