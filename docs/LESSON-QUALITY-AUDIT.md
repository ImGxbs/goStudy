# Lesson/Module Quality Audit — 2026-12-22

Gabriel chose "Qualidade das aulas e módulos" before the milestone APK.
Four parallel read-only audits read every prebuilt learning line
title-by-title (134 modules / 928 lessons), plus a quantitative pass and a
live oEmbed check of all 883 unique video ids. Verdicts: exatas/natureza
46 modules (ok 2, weak 31, bad 13), humanas/linguagens 59 (ok 8, weak 39,
bad 12), concursos/técnicas 29 (ok 4, weak 17, bad 8), plus a catalog
structure/alignment audit. Titles/channels/durations were judged; videos
were not watched.

## Defect list (severity / fix status)

### Critical — wrong content shipped as the module
1. **Direito Civil taught with Direito Penal/Administrativo**
   (`dciv-responsabilidade`, q92): only the intro was civil; theory was
   "Culpabilidade" (142 min), "Fato típico", "Excludentes de ilicitude",
   "Responsabilidade civil do Estado"; CC arts. 186/927 never taught.
   FIXED: cross-discipline traps + subtopic renamed to "Pressupostos,
   dano e nexo causal"; line regenerated, all civil.
2. **Espanhol filled with English/Portuguese** (`esp-leitura`,
   `esp-gramatica`): English-reading lesson inside Espanhol, generic
   reading pair shared with Inglês, Noslen Portuguese grammar as
   module-wide theory. FIXED: foreign-language guard (title must name
   the target language) + cross-language traps; regenerated clean
   (4–5 lessons — honest thinness over contaminated fullness).
3. **Inglês grammar starting at Present Perfect** (`ing-gramatica`)
   with Portuguese grammar module-wide. FIXED: regenerated.
4. **Dead/embed-disabled videos shipped** (7 ids, oEmbed 401):
   dp-crimes, esp-leitura, his-medieval, ing-gramatica, mef-geometria
   (+avancada), mat-estatistica, qui-ambiental. FIXED: generator now
   oEmbed-verifies chosen lessons and re-assembles without dead ids;
   final check 946/946 ids HTTP 200.
5. **Redação filled with Linguagens interpretation questions**
   (`redacao` enemDiscipline=linguagens, no materia): objective
   interpretation questions labeled as essay practice. FIXED: ENEM
   objective fill skipped for redação subjects.
6. **Atualidades frozen in time** (`atu-brasil`, `atu-mundo`):
   "notícias da semana", PMAP/PMCE-2025, ENCCEJA 2025, FUVEST review.
   FIXED: perishable-title penalty + regenerated.
7. **Edital/cargo-specific recortes in general modules** (Escrevente
   TJSP as general servidores, OAB 2ª fase 159 min, prova oral PC SP,
   Cebraspe/SEDES-DF in redação, IBGE/BB/Guarda Municipal). FIXED:
   reject/penalty patterns + regenerated worst modules.

### High — coherence and coverage
8. **Hard 7-lesson cap distorted lines**: 5-subtopic modules got zero
   practice (`fis-cinematica` itttttt); 2-subtopic modules padded with
   duplicates (Sistema Solar ×4, Ecossistema ×4, Hess ×3). FIXED:
   cap scales with subtopics (7–9).
9. **Module-wide theory slot was a junk drawer** and outranked the
   practice tail (68 modules no examples, 51 no review, 13 no
   exercises). FIXED: slot order intro → theory/submodule → examples →
   exercises → review → module-wide theory.
10. **Coverage counted exercises-only submodules as covered**
    (fis-ondulatoria claimed 2/3 with theory missing). FIXED: coverage
    requires intro/theory/examples.
11. **Cross-module duplicate videos** (43 ids in >1 module, EF↔EM
    recycling, 140-min dp-teoria intro repeated in dp-crimes).
    FIXED for regenerated modules (generator excludes ids used
    elsewhere): 43 → 16, remaining mostly same-topic EF↔EM pairs in
    modules not regenerated.
12. **Role misclassification**: "Aulão/intensivo" as theory, single
    "ENEM 2019 Questão" as theory, "Aula 20/26" intros, "Parte 1 …
    Aula 06" parsed as lesson 1, "Matemática do Zero" branding as
    intro. FIXED in classifier/sequence parser.
13. **Marathon lessons** (56 > 60 min, 18 > 90 min, intros up to
    2h03). FIXED: duration penalties scale past 60 min, intro > 45 min
    extra, hard reject > 130 min.
14. **Missing high-incidence topics**: matrizes/determinantes/
    sistemas/polinômios, estática, bioquímica, Revoluções/séc. XIX
    absent; nox/oxirredução, geometria molecular, conjuntos/
    inequações, funções trigonométricas, competências ENEM da redação,
    concordância/regência/crase + termos da oração (EF), sistemas de
    equações (EF), média/mediana/moda (EF), hereditariedade (EF)
    missing as subtopics. FIXED: 4 new modules + 11 appended
    subtopics (index-safe), CATALOG_VERSION 3, 138 modules.
15. **Questions/flashcards misaligned**: recipe keyword was the module
    name only (generic first tokens made the filter decorative);
    flashcard/AI-question prompts got only subject+module at fixed
    medium difficulty, no subtopics/level/lesson titles. FIXED:
    keyword = subtopics + module; `moduleContext` (subtopics, level,
    shipped lesson titles) flows into generation prompts.

### Medium — residual, documented, not fully fixed
16. q score remains an engine self-check over title/channel/duration,
    not human review; scoring was recalibrated (marathon/channel/
    truncated-series penalties), so stored q mixes old (untouched
    modules) and new (regenerated) scales.
17. Some regenerated lines are still imperfect: his-contemporanea
    intro is Globalização and exercises are séc. XIX (WWII theory
    still thin); fis-optica teaches Lentes II before I; red-temas
    exercises cite ENEM 2019. Language modules are short (esp-leitura
    4, ief-leitura 3 lessons).
18. Catalog structure left for a v3 pass: EM×EF subject name
    collisions, uniform 5 questions/6 flashcards per module regardless
    of width, concursos depth below edital (honest base, not edital
    coverage), IFs track subjects vs IFSP format mismatch, Colégio
    Militar entry level, lit-obras vagueness, qui-organica/fis-
    eletricidade splits.

## Repairs applied

- Engine (`lesson-identification.ts`, `concept-graph.ts`): cross-language
  and cross-discipline traps, foreign-language guard, role patterns,
  duration/sequence/edital/perishable/infantil/ENCCEJA penalties,
  practice-tail slot order, honest coverage, assessment penalties
  (marathons, channel sprawl, truncated Parte 1).
- Catalog (`catalog-data.ts`, v3): 4 new modules (mat-matrizes,
  fis-estatica, bio-bioquimica, his-revolucoes), 11 appended subtopics,
  dciv-responsabilidade subtopic renamed.
- Generator: seeds from shipped chunks (targeted redo preserves the
  rest), `PREBUILT_REDO_MODULES`, `PREBUILT_FORCE_ACCEPT` for
  known-contaminated lines, cross-module duplicate exclusion, cap by
  subtopic count, oEmbed dead-video exclusion.
- Regenerated 70 modules (33 bad-verdict + q<90 + dead-video +
  contaminated + subtopic-changed + 4 new). Existing user progress is
  untouched: seeded lessons are normal profile entities; modules that
  already have lessons are never re-seeded, so only new profiles (or
  newly added modules) receive the repaired lines.
- Alignment: question recipe keyword, AI moduleContext, redação fill
  guard.

## Before / after

| Metric | Before | After |
|---|---|---|
| Modules / lessons | 134 / 928 | 138 / 962 |
| q min / median / mean | 77 / 92 / 91.4 | 75 / 92 / 91.0 (recalibrated; force-accepted clean lines) |
| q < 85 | 7 | 15 (new scale penalizes marathons/sprawl) |
| Dead videos (oEmbed) | 7 | 0 (946/946 HTTP 200) |
| Video ids in >1 module | 43 | 16 |
| Roles i/t/e/x/r | 132/489/67/141/99 | 129/505/62/147/119 |
| Lessons > 90 min | 18 | 12 |
| Bad-verdict modules | 33 | 0 shipped as-is (all regenerated) |

Bad → good examples: dciv-responsabilidade penal→civil;
esp-leitura English/PT→Spanish-only; mat-funcoes intro "Função
Exponencial Aula 06"→"Funções: Noções Básicas (Aula 1)"; dp-crimes
140-min repeated intro + dead exercises→crimes em espécie line;
mat-geometria-plana intro "Circunferência Aula 20"→triângulos intro
with áreas/Tales/circunferência theory.

## Verification

998 tests passed + 1 skipped (992 + 6 new engine tests), typecheck and
lint 8/8, expo config goStudy/app.gostudy/SDK 58, expo export Hermes
7.5 MB. No Git/EAS/APK, no dev server.
