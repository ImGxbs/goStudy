# Unofficial question banks — implemented (2026-12-23)

Gabriel's direction: unofficial sources enter marked **"banco não
oficial"**, deduplicated against the official bank, official copy
wins. Audit: `docs/UNOFFICIAL-BANK-AUDIT.md`; marking/dedup
plumbing: `docs/UNOFFICIAL-DEDUP.md`. No Git/APK/dev server/zip;
device verification pending. `expanded-bank.ts` and offline-pack
files were not edited.

## Fill order

Local bank → expanded official bank → ENEM → official last-resort
relaxations → **unofficial (MMMLU → OAB → POSCOMP → Trivia API)**
→ Open Trivia DB → AI last resort. The **AI 10% session cap is
unchanged**. Unofficial candidates declare
`provenanceTier: "unofficial"` + `sourceName`, so the existing
"Não oficial · {source}" pill, bank Origem filter, composition
note and preview chip apply unchanged. Dedup runs in the single
save path (`saveQuestionCandidatesWithReport`): external-id ref +
fingerprint/near-dup vs the local bank; an official copy later
replaces a banked unofficial one in place. Answers stay hidden
(preview spoiler opt-in unchanged; explanations carry attribution
and only show after answering/spoiler).

Track guards (`planUnofficialFill` in fill-logic + pool filter in
practice-service): unofficial fill never runs for vestibulinho
tracks/goals and never for ENEM-simulado core; banked unofficial
questions are also excluded from those draws even if saved
manually. MMMLU/Trivia are supplements elsewhere (Fixação,
Questões do dia, Revisar, Desafie-se, non-ENEM simulados).

Manual search ("Buscar questões") gained the four sources with
per-source subject chips and the unofficial note; Settings →
Fontes e créditos gained one entry per source (pt-BR/en-US).

## Sources

### MMMLU PT_BR — MIT, chip "Não oficial · MMMLU"

`packages/discovery/src/unofficial-bank.ts` (`mmmluProvider`).
Keyless datasets-server `filter` on `openai/MMMLU` config
`PT_BR`, one subject batch (≤100 rows) per search, second batch
only if still short; deadlines/cancel/pacing/retry-once shared
with the other unofficial providers.

- Subject allowlist only (31 subjects): ensino-médio core
  (matemática/física/química/biologia/história/geografia/
  filosofia/sociologia/estatística/astronomia/pré-história),
  gap-fill informática (HS/college CS, computer security, machine
  learning), administração (management, marketing, business
  ethics, micro/macroeconomia), contabilidade (professional
  accounting), raciocínio lógico (formal logic, logical
  fallacies), hard/college (college bio/chem/physics/math,
  anatomy). **Excluded:** professional law (US law — never
  direito brasileiro), moral scenarios/disputes, miscellaneous,
  psychology, US history/government/foreign policy,
  clinical/professional medicine, virology, international law,
  jurisprudence, etc.
- Catalog mapping per subject (`MMMLU_SUBJECTS`); difficulty
  estimated from level (elementary easy, ensino-médio medium,
  college/professional hard), labeled as estimate in the
  explanation. Plain-text math (`sqrt(2)`, `x^5`, `Z_5`) passes
  through the existing notation renderer; unbalanced `sqrt(` and
  unrenderable LaTeX are gated out.
- Attribution + MIT notice in every saved explanation and in
  Settings credits. MIT allows commercial use with attribution.

### The Trivia API — CC BY-NC 4.0, chip "Não oficial · The Trivia API"

English supplement for **inglês/atualidades only**
(`triviaCategoriesForCatalog`); relevant categories science,
geography, history, arts & literature, general knowledge, society
& culture; `types=text_choice`, `contentFilter=family`, niche
questions gated out, explanation preserved with CC BY-NC
attribution. **Commercial use needs the provider's paid plan** —
stated in credits and in each saved explanation.

### OAB/FGV — Tier B, chip "Não oficial · OAB/FGV" + year

`russ7/oab_exams_2011_2025_combined`, runtime fetch only, never
bundled. The uploader's MIT tag does not transfer the banca's
rights: rights remain OAB/FGV, non-commercial study, banca + year
on every question, removal-on-request note in explanation,
credits and here. Nullified rows filtered; gabarito must be inside
complete alternatives.

Live schema (2026-12-23) differs from the audit guess in a good
way: `question_type` is a subject label (English/pt-BR variants
or `"nan"` unclassified), `answerKey` is a ClassLabel served as
0–3, `exam_year` is a string, `nullified` is bool (0 true in a
600-row sample; `"nullified"=true` filter total 0). Catalog
direito subjects map from typed rows; other typed subjects
(ética, trabalho, tributário, processo…) are **not** relabeled
into a catalog subject. Unclassified (`nan`) rows enter only via
keyword classification with a clear margin (best ≥2 and strictly
above runner-up). Never presented as concurso civil.

### POSCOMP — Tier B, chip "Não oficial · POSCOMP" + year

`maritaca-ai/poscomp`, informática top-up, runtime only, rights
remain with the exam organizers, non-commercial, removal note as
above. Image rows and missing-gabarito rows gated out; letter
prefixes stripped; math-alphanumeric glyphs normalized. Note:
the datasets-server bool filter (`has_associated_images=false`)
answers HTTP 503 live, so the provider uses the `rows` endpoint
and gates images client-side.

## Live counts and gated estimates (2026-12-23)

Method: datasets-server `info`/`filter` totals + spread samples
run through the same gate rules; Trivia via `/v2/metadata`.
Estimates are labeled as such; the local bank is the only dedup
universe (full datasets are not on device).

| Source | Live total | Gated estimate | Basis |
| --- | ---: | ---: | --- |
| MMMLU PT_BR allowlist | 5,980 (of 14,042) | ~5.5–5.7k | Per-subject filter totals sum to exactly 5,980; 620-row spread sample 100% complete alternatives/gabarito, ~4.7% broad missing-context regex (provider gate is narrower) |
| The Trivia API | 15,480 approved; 8,917 text_choice | ~5k | Relevant categories 9,640 all types × text_choice share 57.6% ≈ 5.5k, minus niche/family gates (share unmeasured) |
| OAB/FGV | 5,605 | ~1.65k catalog direito | Typed catalog rows live: constitucional 428, administrativo 296, penal 348, civil 521 = 1,593; `nan` total 1,850 with 6/100 sample passing clear-margin keyword classification ≈ +110 |
| POSCOMP | 140 (2022–2023) | ~128 | 130 without images, 138 with complete alternatives + gabarito (2 answer-null) |

Live provider samples (implemented code, 2026-12-23): MMMLU
informática 5/5, MMMLU contabilidade 5/5, Trivia atualidades
5/5, OAB direito-civil 5/5, POSCOMP informática 5/5 — all
`provenanceTier: "unofficial"` with the source names above.

## Quality gates (all sources)

Complete distinct alternatives (4–5), gabarito inside them,
stem length bounds, no broken text/markdown images, no
figure/table/passage reference without the referenced material,
no unrenderable LaTeX, balanced plain-text `sqrt(`, external-id
+ normalized-stem dedup inside the batch, already-banked external
ids excluded, keyword ranking (strict only when asked),
exact-difficulty first. Keyless, total deadline 60s per provider
search (fill leg capped 25s Fixação / 45s otherwise, max 4
unofficial calls per preparation), polite pacing between
batches, partial results kept on deadline expiry, cancellation
typed.

## Files

- `packages/discovery/src/unofficial-bank.ts` — four providers,
  allowlists/mappings, gates, classification.
- `packages/discovery/src/port.ts` — `catalogSubjectId` on
  request + candidate. `index.ts` — exports + provider order
  (expanded, ENEM, MMMLU, OAB, POSCOMP, Trivia, OpenTDB).
- `apps/mobile/src/practice/fill-logic.ts` —
  `planUnofficialFill`/`unofficialProvidersForCatalog`, FILL_ORDER.
- `apps/mobile/src/practice/practice-service.ts` — unofficial leg
  after official/ENEM, before OpenTDB/AI; surplus cached under
  the subject; pool guard for vestibulinho/ENEM simulado.
- `apps/mobile/src/components/discovery/discovery-sections.tsx`
  — manual-search sources + subject chips + notes.
- `apps/mobile/app/settings.tsx` + i18n pt-BR/en-US — Fontes e
  créditos entries, provider labels, preparing phase, origins.
- `apps/mobile/src/learning-science/slice4-logic.ts` — unofficial
  providers no longer count as official topic incidence (OpenTDB
  included).

## Tests

- `packages/discovery/test/unofficial-bank.test.ts` (18):
  allowlist/exclusions, mapping, parsing, gates, nullified,
  clear-margin classification, provider order, search wiring with
  mocked fetch.
- `apps/mobile/src/practice/fill-logic.test.ts`: FILL_ORDER,
  provider mapping, grouping, vestibulinho/ENEM-simulado guards.
- Discovery + mobile typecheck clean at delivery.

## Honest limits

- Difficulty for MMMLU/OAB/POSCOMP is an estimate by source
  level, never official; MMLU label noise exists and MMMLU has
  no explanations.
- OAB catalog coverage is ~1.65k, not the full 5,605: most rows
  are non-catalog subjects (ética/processo/trabalho/tributário)
  or unclassified without a clear keyword margin. Adding catalog
  subjects for those areas would unlock more, but was not in
  scope.
- Trivia API and Tier B sources are non-commercial; a commercial
  release needs a rights review (Trivia paid plan, banca rights).
- Dedup vs official runs against the local bank only; a later
  official save replaces the unofficial copy in place.
- Device verification pending (Galaxy S24+): unofficial pill in
  a Fixação for informática/direito, composition note, manual
  search per source, credits entries.
