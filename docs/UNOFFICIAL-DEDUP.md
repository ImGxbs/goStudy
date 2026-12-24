# Unofficial-bank marking + cross-source dedup foundations

Implemented 2026-12-23 at Gabriel's direction: unofficial sources
are marked "banco não oficial" everywhere, duplicates between
official and unofficial sources are filtered so the database holds
no duplicates, and the official copy wins. No Git/EAS/APK/dev
server; device verification pending. Boundaries respected:
`packages/discovery/src/expanded-bank.ts` and the offline-pack
files were not edited (expanded candidates get their tier derived
at save time).

## Provenance tier (explicit)

Every question carries an explicit tier — `official`,
`unofficial`, `own`, `ai` — plus a preserved human `sourceName`:

- Core model: `Question.provenanceTier` / `Question.sourceName`
  (additive, default null; older `.studyprofile` files import
  unchanged, older apps strip them). `ProvenanceTierSchema`,
  `questionProvenanceTier`, `isUnofficialQuestion`,
  `questionSourceName` in `packages/core/src/learning.ts`.
- Candidate: `QuestionCandidate.provenanceTier/sourceName`
  (discovery port). ENEM declares `official` / "ENEM (INEP)";
  Open Trivia DB declares `unofficial` / "Open Trivia DB";
  expanded-bank candidates (untouched file) derive `official`
  with the banca as source name at save time
  (`candidateProvenance` in discovery-logic).
- Saved question: `createQuestion` stores the tier explicitly on
  every save (derived from source/provider when the caller does
  not declare it), so manual = own, AI = ai, imported banks are
  official/unofficial as declared.
- Legacy rows (null tier) derive conservatively: only known
  official providers (`expanded-bank`, `enem`, `official-archive`,
  `official-pdf-*`) count as official; `opentdb` and any other
  imported provider are **unofficial** until declared otherwise;
  manual/Anki/own-material/starter = own; AI source = ai. Open
  Trivia DB is no longer treated as an official provider anywhere
  (edited-copy label, commentary origin).
- Persistence: additive migration **v10**
  (`packages/db/src/unofficial-dedup.ts`): `provenance_tier` +
  `source_name` columns and an index; no backfill rewrites user
  data. `QuestionRepository.listFiltered` accepts
  `provenanceTier`, with `PROVENANCE_TIER_SQL` mirroring the core
  derivation for legacy rows.

## Draw order + composition

Draw order is **official > unofficial > own > AI**
(`provenanceRank` 0/1/2/3 in practice-logic). Justification:
unofficial-bank questions are still human-written with a gabarito,
so in automatic draws they outrank unvetted own/manual copies;
own/manual still outranks AI and remains fully available in the
bank, favorites and bank sessions. The **AI 10% session cap is
unchanged** (min 1). Fill order is unchanged too: expanded
official → ENEM → Open Trivia DB (unofficial) → AI last resort.

Session composition now counts
`officialCount / unofficialCount / aiCount / otherCount` (own) and
the composition note reads e.g. "Origem das questões: 8 de provas
oficiais · 2 de banco não oficial · 0 criadas com IA · 0 do seu
banco." (pt-BR/en-US).

## Marking everywhere

- Question meta (bank rows, practice session, result/review,
  solve panel, error notebook, runners, ENEM mock — all through
  `QuestionMeta`): unofficial questions render a distinct warning
  pill **"Não oficial · {source}"** / "Unofficial · {source}"
  (`UnofficialBadge` in meta-line.tsx; warning container + border
  + bold text, meaning in the words, never color alone) instead
  of quiet caption text.
- Search preview: unofficial candidates carry a warning chip
  "Não oficial · {source}" before saving; the source picker
  labels Open Trivia DB "(banco não oficial)"; answers stay
  behind the existing spoiler opt-in (unchanged).
- Bank filter: new "Origem" dimension (Provas oficiais / Banco
  não oficial / Seu banco / Criadas com IA) with faceted counts,
  removable chip, empty-state diagnosis and preset persistence
  (old presets/filters without the key parse to null).
- Performance by-origin grouping and Settings credits label Open
  Trivia DB as unofficial; attached commentary from an unofficial
  bank is "Comentário de banco não oficial" (warning chip), never
  official and never the student's own.

## Dedup fingerprint + near-duplicate detection

Core `packages/core/src/question-dedup.ts` (pure, tested):

- **Fingerprint**: normalized stem + sorted alternatives set.
  Normalization folds diacritics, case, punctuation, whitespace,
  math glyphs (√5⁄5 ≡ sqrt(5)/5, x² ≡ x^2 ≡ x^{2}, ½, ≤, π,
  Indic/Oriya-block digits, mathematical alphanumeric), LaTeX
  (`\frac{\sqrt{5}}{5}`), markdown images/links and bare URLs
  (figure URLs differ per source), exam numbering ("Questão 12")
  and a leading "(FUVEST 2023)" header — stripped on the original
  text so stems genuinely starting with a year/quantity are never
  truncated. The texto-base is kept in the fingerprint.
- **Exact duplicate**: same normalized stem and alternatives that
  do not clearly differ.
- **Near duplicate** (OCR variation): fuzzy-token Jaccard ≥ 0.82
  (OCR-mangled words pair by edit distance) + 3-gram shingle
  Jaccard ≥ 0.5. Guards: stems under 8 tokens only match exactly;
  numeric tokens must match (different values/year = different
  question); alternatives must substantially agree when both
  sides have them (same stem + different alternatives = different
  item).
- **Containment**: a copy that dropped the texto-base merges only
  when the shorter stem is ≥95% contained and alternatives match
  almost exactly (≥0.8) — texto-base siblings with a different ask
  stay distinct (tested).
- **Winner order** (dedup): official > own > unofficial > AI.
  Official always wins; the student's own copy beats an
  unofficial bank copy; unofficial beats AI. Batch dedup is
  greedy against kept representatives (no transitive chaining)
  with a token inverted index, so bank-sized pools stay fast.
- `planIncomingDedup(incoming, existing)` returns
  save/replace/block actions plus `duplicatesRemoved / replaced /
  blocked / saved` counts. Equal tier never replaces the banked
  copy (its history stays).

## Where dedup is applied

- **Save/fill**: `saveQuestionCandidatesWithReport` is the single
  candidate save path (manual search, Praticar fill, module prep,
  offline pack via the Returning variant). Duplicates are blocked;
  a better-tier incoming copy **replaces the banked row in place**
  (`replaceQuestionContent`: same id, subject/topic, bookmark,
  personal note, tags, list membership and attempt history
  preserved; quality flag/edited mark cleared). Same external-id
  ref always blocks. AI drafts (`saveQuestionDrafts`) are blocked
  when they duplicate anything banked. Fill-time `dedupQuestions`
  uses the same fingerprint/near-dup gate before quotas are spent.
- **Preview**: `duplicateQuestionIndexes` uses the plan, so an
  official candidate duplicating an unofficial banked copy is
  selectable (it will replace), while the reverse is marked
  duplicate.
- **Import**: `applyImport` (merge and replace) dedups imported
  questions per profile, remaps attempts/exam slots/list items/
  tag assignments to the kept copy, drops natural-key collisions
  created by remapping, and reports `duplicatesRemoved`. An
  imported official copy replaces an unofficial banked copy in
  place (bookmark/note preserved); tombstones pass through.
- **Draw/simulado**: every mode draw dedups its pool first
  (official copy kept; wrong-before/recent history remapped to
  the kept copy in Revisar). Simulado keeps its seen/banca-tier
  logic on the deduped pool, and `dedupSimuladoQuestions` is a
  fingerprint/near-dup final guard where a later official copy
  replaces an unofficial one in place
  (`dedupSimuladoQuestionsWithReport` counts removals).

## Tests

- `packages/core/test/question-dedup.test.ts`: tier derivation +
  source-name preservation; fingerprint folding (diacritics,
  numbering, banca header, math glyphs, LaTeX, Indic digits);
  exact dup across sources; near dup with OCR variation;
  texto-base containment + sibling guard; false-positive guards
  (short stems, different values, different alternatives,
  different year); batch official-wins; incoming plan
  replace/block/equal-tier/batch counts.
- `packages/db/test/unofficial-dedup.test.ts`: v10 migration
  (fresh + v9 fixture), tier/sourceName round-trip, SQL tier
  filter incl. legacy derivation, import official-replaces-
  unofficial preserving id/bookmark/note/attempts, unofficial
  import dropped against official.
- Mobile: practice-logic (rank order, composition counts, pool
  dedup + simulado guard), discovery-logic (candidate provenance,
  official-not-blocked vs unofficial-blocked), refinement2a bank
  filter by tier.

## Honest limits

- Existing duplicate rows already in a bank are not merged in
  place by a migration (no destructive backfill); draws, simulado
  and future saves/imports treat them as one question with the
  official copy winning, and the next official save/import
  replaces the unofficial row. A one-tap "merge duplicates"
  cleanup was not in scope.
- Near-duplicate thresholds are tuned on synthetic OCR variation;
  heavily reworded copies of the same question (different stem
  wording, same alternatives) may still slip through, and the
  numeric-token guard intentionally keeps value-changed variants
  distinct.
- Unofficial sources beyond Open Trivia DB do not exist yet; the
  tier/sourceName plumbing is ready for the bank-expansion agent
  to declare them on candidates.
- Device verification pending (Galaxy S24+): bank filter Origem,
  unofficial pill in session/result, composition note, and an
  Open Trivia DB search/save showing the marking end to end.
