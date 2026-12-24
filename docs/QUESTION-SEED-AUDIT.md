# Question seed formatting audit — 2026-12-24

Gabriel reported enunciado formatting problems and alternatives
containing another question's enunciado. Four parallel audits
(official expanded bank, unofficial MMMLU/OAB/POSCOMP, ETEC
official archive, runtime gates) plus a web-rescue pass confirmed
it. Tool: `tools/audit-question-seed.mjs` (dry-run report by
default; `--write` rewrites the seed chunks; `--rescue <file>`
reinstates web-verified rows). Nothing was invented: repairs are
deterministic and key-preserving, unrepairable rows were
quarantined (removed from the seed), and rescued rows were
verified exact-question + exact-key against a source with the
provenance recorded in the row note.

## Headline counts (exact, tool detectors)

- Seed before: **19,299** (official 12,189 · unofficial 7,110 · ETEC-own 966)
- Rows with ≥1 detected defect: **4,946**
- Rows repaired and kept: **4,458** unique rows
- Web-rescued exact matches reinstated: **11**
- Quarantined/removed: **863**
- Seed after: **18,436** (official 11,367 · unofficial 7,069 · ETEC-own 899 · vestibulinho pool 1,968)

## Found by category (rows; a row can hit several)

| Category | Found |
|---|---:|
| Leading item number / own `Questão NN` header in prompt | 1,935 |
| Space before punctuation | 467 |
| Decimal point in numeric MMMLU option (`4.0`) | 418 |
| Figure reference (403; 100 kept with transcribed data) | 403 |
| Alternative contaminated with next question/base/footer | 378 |
| Options embedded verbatim in prompt (mostly OAB) | 299 |
| Whitespace noise (NBSP/double space/zero-width) | 277 |
| Glyph/ligature damage (`fi gura`, `¬`, `\x1F`, watermark) | 276 |
| Flattened unit exponent (`m2`, `cm3`) | 275 |
| Page footer (`• NN •`, `PAG NN/NN`, datetime) | 214 |
| Missing base text reference (short prompt) | 202 |
| Checkbox `( )` option prefix (ITA) | 167 |
| `VESTIBULINHO` footer residue | 133 |
| Exotic/private-use glyphs | 77 |
| Duplicate alternatives | 77 |
| Option ends in comma/semicolon | 66 |
| Fragment alternative (`.`, `cm`, `( )`) | 64 |
| Merged alternatives block inside prompt | 54 |
| `Enunciado N \|` assertions | 49 |
| Scrambled equation (standalone `=`) | 17 |
| `Questão NN` header inside an alternative | 11 |
| Answer leak (`Alternativa Correta: x`) | 8 |
| Watermark garbage token | 7 |
| Option letter prefix duplicated | 3 |

Structural integrity was clean throughout: `correctIndex` out of
range 0, empty alternatives 0. The risk was never the index — it
was prompt/options belonging to different questions.

## Repaired (rows kept, by repair)

| Repair | Rows |
|---|---:|
| Leading number/header stripped | 1,992 |
| Whitespace/punctuation normalized | 900 |
| Decimal point → comma in numeric options | 414 |
| Alternative contamination truncated at next-content marker | 387 |
| Hard-wrapped option lines joined | 382 |
| Embedded options cut from prompt | 289 |
| Glyph/ligature damage fixed | 234 |
| Checkbox prefix stripped | 149 |
| Page footer stripped | 146 |
| "Note e adote" moved from alternative to prompt | 52 |
| `Enunciado N \|` → line breaks | 49 |
| Web-rescued exact match | 11 |
| Embedded 5th alternative split out | 6 |
| Option letter prefix stripped | 3 |
| Displaced ETEC texto-base reattached to following questions | 3 |

## Quarantined (removed, by reason)

| Reason | Rows |
|---|---:|
| Figure reference without figure/data | 328 |
| Missing base text | 200 |
| Duplicate alternatives | 73 |
| Exotic/private glyphs distinguishing options | 63 |
| Merged alternatives block in prompt | 50 |
| Fragment alternative | 42 |
| Option truncated mid-content | 41 |
| Exact duplicate row | 23 |
| Scrambled equation | 16 |
| Answer leak (commented-solution rows) | 8 |
| Alternative spliced with `(D)`/`(E)` label of neighbour | 8 |
| Merged `Questão NN` header remaining in prompt | 5 |
| `Questão NN` header inside alternative | 5 |
| Annulled question (OAB 2022 Q50, no correct alternative) | 1 |
| **Total** | **863** |

## Web rescue (11 reinstated, exact question + key verified)

CEFET-MG 2008 Q31, 2011 Q17/Q19, 2018 Q20, 2023 Q21, 2024 Q23;
COTUCA 2011 Q26, 2019 Q18/Q23; OAB 2022 Q47 (structured options
belonged to another question), OAB 2012 Q61. Sources need not be
official (Gabriel), but every rescue verified the exact stem,
options and key, and the source is recorded in the row's
provenance note. Two CEFET rescues describe graphs in words
(marked as such). Not rescued: COTUCA 2013 Q21 (distractor
radicals exist only in the official PDF image layer — not
invented) and OAB 2022 Q50 (annulled; quarantined).

## Remaining after repair (validated, kept deliberately)

- Figure reference with transcribed data in prompt: 100
- Options quoted verbatim inside base text (legitimate): 10
- Option ends in comma/semicolon (continuation stems): 20
- Space before punctuation / glyph / whitespace residue: 9 / 2 / 2

## Root cause and gate hardening

Extraction windows slide across page/column boundaries: the next
question's texto-base/section/footer appends to the last
alternative, or the prompt holds one question while the payload
holds the next one's alternatives. `mergedQuestionReason` was
calibrated for raw merged text (≥2 headers/blocks) while every
caller feeds cleaned text, so a single swallowed neighbour passed
ingestion, save and quarantine alike. Hardened 2026-12-24:

- `mergedQuestionReason`: one header in any alternative, one
  header remaining in the statement (range instructions exempt),
  one sequential alternatives run in the statement (any marker
  style), next-content tail in an alternative, page footers,
  `=` spacing glyphs ≥3.
- Duplicate-alternative gate in `evaluateExpandedRow`; merged
  gate inside unofficial `validOptions`; seed fill selection now
  skips `merged` candidates (it previously banked them).
- Range texto-base attach no longer copies the first question's
  stem+alternatives into the rest of the range.
- Seed test asserts `merged === 0`, zero duplicate alternatives,
  zero `Questão NN` inside alternatives.

Known remaining gap: two-column interleave without any regex
signature (ETEC manual sample ~24% of 2013–2020 rows had visible
splicing, most caught by the detectors above; the rest needs
column-aware re-extraction). Already-saved local rows are
quarantined by the same hardened detector on draw/count/bank
surfaces; in-progress exam snapshots are not rewritten.
