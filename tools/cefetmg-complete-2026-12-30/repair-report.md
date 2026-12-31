# CEFET-MG formatting repair — report

Input: `rows.jsonl` (660 seed tuples). Output: `rows-repaired.jsonl` written by `repair.py`. `content/`, figures and app code untouched; no push/build.

## Notation decision

Reassembled fractions use `\frac{num}{den}`: the app renderer (`math-logic.ts`) stacks `\frac/\dfrac/\tfrac` with a horizontal bar (school notation) and also stacks simple `a/b` in math context. The encoded seed chunks expose no readable fraction examples, so the renderer is the authority. Units/dates/URLs/prose slashes (`km/h`, `m/s`, `graxa/gordura`) were not converted. Exponents use Unicode superscripts (`x²`, `m³`, `10⁻³`); sets use `ℝ/ℕ/ℤ/ℚ`.

## Detector before/after (questions affected, classes overlap)

Own calibrated detector in `repair.py`, mirroring the audit classes. Audit headline was 318/660 with a defect, 117/660 grave; audit `n n`/`a/b`/`IR` counts include thousands separators, axis/table numbers, units, dates and URLs, which this detector excludes.

| Class | Before | After |
|---|---:|---:|
| Alternative internal line break | 128 | 0 |
| Fraction dismantled into lines | 41 | 0 |
| Fraction as 'number space number' (math/science) | 8 | 0 |
| Inline slash fraction a/b (math, excl. units/dates/URLs) | 1 | 0 |
| Mid-sentence line break (lowercase continuation) | 40 | 3 |
| Empty/punctuation-only emphasis | 70 | 0 |
| Fragmented adjacent emphasis spans | 49 | 0 |
| Space before punctuation | 57 | 0 |
| Prompt starts with lowercase fragment | 38 | 7 |
| Header/footer/page number leaked (2026) | 49 | 0 |
| Reals/naturals as IR/LR | 6 | 0 |
| Figure labels leaked as lone lines | 11 | 1 |
| Empty graphic alternative placeholder | 7 | 6 |
| Unbalanced italic | 5 | 0 |
| Unbalanced bold | 4 | 0 |
| Glued words (safe list) | 5 | 0 |
| Required table dismantled (2014Q16/2024Q24) | 2 | 0 |
| Line-break hyphen retained | 2 | 0 |
| Unit exponent glued (m3/cm 2) | 2 | 0 |
| ? used as quote/dash/minus/root (2026) | 17 | 0 |
| Flattened variable exponent | 1 | 0 |
| Grave (any of fraction/graphic/labels/header/table) | 91 | 7 |

Rows changed: 287/660 (prompt changed 235, options changed 145).

## Preservation checks (asserted in repair.py)

- 660 rows in/out, same order and tuple lengths.
- externalIds unchanged; keys unchanged; annulled (6) and double-answer (1) extras unchanged.
- Years/subjects unchanged (including 2022 math stored as portugues).
- Figure markdown multiset unchanged per row; 249 refs total.
- No empty prompt/option.

## Math validation

- Geometry inventory: PyMuPDF drawing scan; candidate fraction bars by year: {2014: 106, 2015: 245, 2016: 130, 2017: 123, 2018: 98, 2019: 280, 2020: 169, 2022: 80, 2023: 110, 2024: 300, 2025: 106}. Periodic-table grids/table rules are known false positives and were excluded from rewrites.
- Question-level math overrides: 56 questions; 45 of them contain candidate bars in the geometry inventory: 2014Q16, 2014Q19, 2014Q20, 2014Q27, 2015Q18, 2015Q20, 2015Q21, 2015Q22, 2015Q28, 2015Q40, 2016Q16, 2016Q22, 2016Q29, 2016Q30, 2017Q16, 2017Q17, 2017Q21, 2017Q25, 2017Q26, 2017Q39, 2018Q17, 2018Q20, 2018Q22, 2018Q23, 2018Q28, 2018Q29, 2018Q30, 2019Q16, 2019Q19, 2019Q20, 2019Q23, 2019Q25, 2020Q16, 2020Q26, 2020Q29, 2022Q31, 2022Q38, 2022Q39, 2023Q21, 2023Q25, 2023Q27, 2024Q17, 2024Q18, 2024Q24, 2025Q21.
- Remaining overrides were validated against PDF text layer and page renders (small bars below the width threshold, e.g. 2016Q30 system; 2026 scanned copy has no drawings).
- 2026 first-line restoration: PDF text layer alignment (35 prefixes); hardcoded prefixes used as fallback. Only deterministically aligned prefixes were prepended.
- Questions gaining a `\frac{...}` they did not have: 50 (2014Q16, 2014Q19, 2014Q20, 2014Q27, 2015Q18, 2015Q20, 2015Q21, 2015Q22, 2015Q28, 2015Q40, 2016Q16, 2016Q23, 2016Q27, 2016Q29, 2016Q30, 2017Q16, 2017Q17, 2017Q21, 2017Q26, 2017Q29, 2017Q39, 2018Q17, 2018Q20, 2018Q22, 2018Q23, 2018Q28, 2018Q30, 2019Q16, 2019Q19, 2019Q20, 2019Q23, 2019Q25, 2019Q27, 2019Q30, 2020Q16, 2020Q26, 2020Q27, 2023Q21, 2023Q25, 2023Q40, 2024Q17, 2024Q18, 2025Q19, 2025Q21, 2025Q28, 2026Q17, 2026Q20, 2026Q26, 2026Q29, 2026Q30).

## Residual uncertain cases (explicit)

- Graphic alternatives with no recoverable text/figure (placeholder kept): 2016Q37-D (the key), 2017Q31-A/C, 2019Q24-A/C, 2019Q35-A/C/D, 2026Q44-B, 2026Q45-B. Figures were not touched, per scope.
- 2026 has no figure markdown at all in the seed: figure-dependent stems (Q15 charge, Q18/Q19/Q21/Q26/Q27/Q28/Q29/Q30 geometry/graphs, Q31, Q33, Q35-Q44) keep their leaked label/data lines where removing them would destroy the only representation; they need figure crops in a later pack.
- 2026 source booklet itself has blank/truncated glyphs: Q19 function definition ('Se ² – 7x + 10, é igual a'), Q41-C ('cidades.'), Q44-B/Q45-B blank, Q45-C truncated, Q15-D truncated, Q36/Q37/Q40 option A/C truncated at page breaks. Not invented.
- 2015Q26: vertices A-H leak and the figure was never cropped; labels kept, figure missing.
- 2015Q34 mirror scheme labels, 2019Q24/Q35 graphic options partially as text, 2023Q35 incomplete-by-design table (blanks are intentional), 2019Q42/2024Q36/2024Q44/2024Q46/2015Q49/2016Q14/2022Q33 table-like blocks beyond the two required tables: cleaned only where safe, not reconstructed as markdown.
- Base-text tail fragments at prompt start (2014Q50, 2016Q57, 2018Q12/Q54, 2022Q20, 2024Q56/Q59) and 2026Q4/Q5/Q6/Q8 stem first lines that do not align deterministically against the PDF text layer: preserved, not capitalized/invented.
- 2019Q20 angle glyphs kept as q/α as extracted (PDF text layer agrees; image check for theta was inconclusive). 2019Q27 missing relation symbol in 'AB CD' kept as-is. 2022Q38 A/B read as (R ∓ r)√2 by consistency with C/D.
- Markdown tables: no table renderer was found in rich-text-logic.ts, so pipes may display literally until the app learns tables; required tables were still written as markdown per task scope.
- Verse/dialogue line breaks and list breaks are intentionally preserved; the mid-sentence detector may still flag some of them.
- Audit count discrepancies are definitional: audit 'n n' (80), a/b (24) and IR (15) include thousands separators, axis/table numbers, units, dates, URLs and prose slashes; the calibrated detector here excludes those, so before-counts differ from the audit while the true cases are repaired.

Detector residuals after repair (first 25 per class):

- Mid-sentence line break (lowercase continuation): 3 — 2016Q24, 2022Q35, 2026Q4
- Prompt starts with lowercase fragment: 7 — 2014Q50, 2016Q57, 2018Q12, 2018Q54, 2022Q20, 2024Q56, 2024Q59
- Figure labels leaked as lone lines: 1 — 2015Q26
- Empty graphic alternative placeholder: 6 — 2016Q37, 2017Q31, 2019Q24, 2019Q35, 2026Q44, 2026Q45
- Grave (any of fraction/graphic/labels/header/table): 7 — 2015Q26, 2016Q37, 2017Q31, 2019Q24, 2019Q35, 2026Q44, 2026Q45

## Reproduce

```
~/workspace/study-platform/.venv-pdf/bin/python tools/cefetmg-complete-2026-12-30/repair.py
```
