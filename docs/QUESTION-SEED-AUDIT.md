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

## Figure quarantine pass (2026-12-24, later)

Gabriel: question images are hosted externally and download on
demand, never preinstalled. The figure detectors (expanded bank
`missingContextReason`, unofficial shared gate, this audit tool)
were strengthened together: inverted positional pattern
("seguinte mapa", "abaixo, o gráfico"), "refere-se ao mapa"
(CEFET-MG 2011 Q49 / 2018 Q54 shape), plural figure words
("analise os mapas" — CEFET-MG 2008 Q54), deictic data visuals
("no mapa/gráfico/charge/infográfico"), strong "na figura",
parenthesized `Questão (NN)` headers in the merged detector, and
false-positive guards ("figura de linguagem", generic "tabela
periódica" — hypothetical placed elements still reject —,
"desenho de experimentos", "quadro alérgico", function graphs)
plus a transcribed-data exemption (explicit "descrição da
figura/infográfico", or a data table/quadro whose values are in
the text; axis labels alone do not count).

Every seed row flagged by the strengthened detector (392) was read
and classified; the full export is `docs/FIGURE-QUARANTINE.md`:

- Quarantined/removed: 186 (figure-reference-missing 177,
  merged-questions 6, missing-context 3). By banca: FUVEST 41,
  ENEM 26, OBMEP 23, ETEC 16, PAS UnB 13, UnB 13, CEFET-MG 12,
  UPE 8, UNICAMP 7, COTUCA 5, OBF 5, AFA 3, COTIL 3, EsPCEx 3,
  IME 3, EPCAR 2, EFOMM 1, ENCCEJA 1, IFES 1.
- Kept as transcribed/answerable: 211 classified rows (166 still
  match the detector and report as
  `figure-reference-transcribed-kept`; zero unhandled
  `figure-reference` remains).
- Dead plain-http image citations stripped, rows kept:
  `official:etec-2014-2014/2-q48-1cs3inu` (escolamaxima) and
  `official:etec-2014-2014/2-q31-xtnvol` (sbcoaching).
- Seed 18,436 → 18,250 (official 11,367 → 11,181, unofficial
  7,069 unchanged, ETEC 899 → 883, vestibulinho pool
  1,968 → 1,931).

Reinstatement: when the figure-rescue pipeline produces
`tools/figure-rescue-manifest.json` with hosted crops, the audit
tool exempts listed rows from the figure quarantine (merged /
missing-context rows stay out). The manifest did not exist at
this pass, so the quarantine list was exported for the rescue
pipeline instead.

Known remaining gap: present-tense figure narration without a
positional/deictic marker ("a figura ilustra/representa...") and
deictic "na tabela/no quadro" were sampled but not added to the
generic detector — most such rows are text-complete geometry or
transcribed tables, and flagging them wholesale would quarantine
answerable questions. Missing texto-base rows (e.g. UPE "Textos
7 a 10") are a separate base-text gap, not a figure gap.

## Support-text (texto-base) audit — 2026-12-24

Gabriel's simulado showed a stem reading only "De acordo com a
fábula," (ETEC 2022/2 Q49, Ping/O Pote Vazio) with no fable
attached. That seed row actually carries the full resenha; the
drawn copy had lost it upstream, and no gate anywhere could see
the loss: the missing-context detector knew neither the genre
noun "fábula" nor the feminine article.

Fix, all layers:

- Detector v2 (`missingContextReason`, audit tool mirror,
  `hasMissingBaseText` draw quarantine): genre nouns (fábula,
  poema, conto, crônica, canção, letra, narrativa, lenda,
  diálogo, carta, passagem, excerto…), deictic forms ("desse
  poema"), "aplica-se ao poema", "interpretação do conto",
  "ainda sobre", eu lírico, paragraph/verse pointers. A quoted
  passage ≥60 chars in the stem, or a stem ≥350 chars carrying
  the passage, exempts the row; "figura de linguagem" and the
  lyric metaphor "queimar o mapa" are guarded.
- Range texto-base sharing in the seed audit: a head row with
  "Leia … para responder às questões de 21 a 24" (wrapped
  instruction included) shares its passage with every covered
  sibling — 5 rows reattached (incl. ETEC 2026/1 Q23/Q24, whose
  Passaredo lyrics only Q21/Q22 carried).
- Official-exam rescue: 5 COTUCA rows got their base text
  transcribed from the official exam PDFs
  (`tools/base-text-rescue.json`): 2014 Q2/Q3 (Adélia Prado,
  "Casamento"), 2014 Q7 ("A atualidade de Crusoé"), 2019 Q1/Q2
  ("Triste, louca ou má" lyrics).
- Quarantined unresolvable, first pass: 112 rows whose support
  text is not in the seed, a sibling, or an accessible official
  exam (PAS UnB 50, UnB 18, FUVEST 7, EsPCEx 5, ETEC 5,
  CEFET-MG 5, COTUCA 4 remaining, others ≤3).
- Full-seed classifier audit (same day): 3,531 candidate rows
  classified — 817 truly missing their support text (4.5% of the
  seed; PAS UnB 209, UPE 117, UnB 110, FUVEST 72, EsPCEx 62,
  AFA 59, EPCAR 52), 1,953 base present, 454 self-contained,
  307 uncertain. The detector grew the missing patterns
  (foreign-language deictics "according to the text"/"el autor"/
  "le texte", line/paragraph pointers, highlighted/underlined
  terms whose formatting was lost, author/narrator references,
  "Texto 1/II" booklet citations with no base block at any stem
  length), and 434 implicit rows (booklet assertions) are
  quarantined by explicit list in
  `tools/base-text-quarantine.json`. Second pass quarantined
  900 more rows (PAS UnB 207, UPE 123, UnB 108, EsPCEx 93,
  FUVEST 80, AFA 65, EPCAR 61, ETEC 7, others ≤32), including
  766 of the 777 classifier rows still present (11 kept with
  the base demonstrably attached) plus 134 pattern-only rows
  quarantined conservatively. Never drawable; reinstate only
  with the base text attached from the official exam.
- Runtime gates: expanded-bank and official-archives extraction
  (wrapped/reversed/enumerated range instructions, genre-noun
  unlabelled-base trigger), unofficial banks no longer discard
  `base_text_missing`, ENEM rejects a dropped context, OpenTDB
  and AI validation reject passage references without the
  passage embedded. Saved local rows are quarantined at draw
  time by `isDrawablePoolQuestion`.
- Seed 18,278 → 17,266 (official 11,209 → 10,203, unofficial
  7,069 → 7,063, ETEC-own 883 → 871, vestibulinho pool
  1,935 → 1,855). Audit re-run is idempotent; zero
  `missing-base-text` remains in the kept seed. Implicit
  references with no keyword (foreign-language PAS/UnB
  assertions) and the 307 uncertain rows remain a known
  residual risk, sampled but not quarantined wholesale.

## Figure-dependency audit (2026-12-25)

Full-seed semantic audit (docs/QUESTION-FIGURE-AUDIT-2026-12-25.md):
3,130 candidates classified — attached 150, missing-required 436,
uncertain 70, visual-transcribed 419, visual-optional 248,
no-visual 1,807; 13,911 rows matched no visual pattern (300-row
residual sample read). Rescue: 47/506 missing/uncertain rows got a
QA-passed official figure; 459 quarantined by exact list
(tools/figure-quarantine-2026-12-25.json), saved copies blocked at
draw time by figure-quarantine-ids.ts. Seed 17,041 → 16,582
(official 9,521, unofficial 7,061; 197 imaged rows, 217 refs, 214
unique figures). New figures prepared locally, not hosted/pushed.
