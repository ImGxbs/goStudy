# CEFET-MG pack v3 — repair report

Input: `rows-v2.jsonl` (660 tuples). Output: `rows-v3.jsonl` written by `repair-v3.py`. No push, no pack build, `content/` and figures untouched.

## Sources checked

- 2014/2016/2018/2022/2025: mirror PDFs in `tools/figure-rescue-2026-12-25-enem-encceja-cefet/pdfs/` (text layer; page numbers in the per-question notes; extension: 2016 pp.18-19/35, 2022 pp.36-37, 2025 p.18).
- 2024: `pdfs/prova-2024.pdf` (text layer, pp.42-43/66/71).
- 2026: local `pdfs/prova-2026.pdf` is a reconstructed copy (PDF title says so); its text layer *and* page renders (pp.9/22/26/44-46/49-51/54/55 rendered and inspected) have the blanks/truncations, so they are not extraction losses. The missing text was recovered from the other copy of the same booklet found by web search: Scribd document 945637141 ('Caderno de Provas Ensino Tecnico 2026'), whose text layer contains every truncated item in full. The official Copeve download page for the same booklet exists (copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026); the recovered text was verified against the official key already in the rows (Q19 computed below; Q36-D/Q40-D/Q44-B are the keyed options and now read as complete statements). Extension: 2026Q5 stem/option-C first lines and option-B opening quote recovered the same way (key B unchanged; recovered C is a complete distractor statement); 2026Q42 duplicated fragment checked against local p.51, where the sentence occurs once. Nothing invented.

## Changes per question

Rows changed: 34/660 (2014Q50, 2016Q14, 2016Q24, 2016Q30, 2016Q57, 2017Q25, 2018Q12, 2018Q22, 2018Q29, 2018Q54, 2022Q20, 2022Q30, 2022Q31, 2022Q35, 2022Q39, 2023Q27, 2024Q18, 2024Q34, 2024Q56, 2024Q59, 2025Q10, 2025Q21, 2026Q4, 2026Q5, 2026Q15, 2026Q19, 2026Q30, 2026Q36, 2026Q37, 2026Q40, 2026Q41, 2026Q42, 2026Q44, 2026Q45).

- 2014Q50 (prompt): mirror PDF p.44: Fonte line + stem start restored.
- 2016Q57 (prompt): mirror PDF p.65: 'Observe a charge:' + caption start restored (spelling Anílbal as printed).
- 2018Q12 (prompt): mirror PDF p.17: illustration credit restored.
- 2018Q54 (prompt): mirror PDF p.60: stem start + Fonte/URL start restored.
- 2022Q20 (prompt): mirror PDF p.26: source URL start restored.
- 2022Q20 (option D): section header leaked into option D, removed (mirror PDF p.26 option D is just 'desconfiança.').
- 2024Q56 (prompt): prova-2024.pdf p.66: Texto I heading + caption/URL start restored.
- 2024Q56 (prompt): date line break joined.
- 2024Q59 (prompt): prova-2024.pdf p.71: source URL start restored.
- 2016Q24 (prompt): mirror PDF p.29: period + source URL start restored.
- 2022Q35 (prompt): mirror PDF p.42 chart labels/values as a list (same data; axis scale 0-35 dropped, 'terrritorial' as printed).
- 2026Q4 (prompt): 2026 copy p.9 / Scribd: stem first line restored.
- 2026Q4 (option A): closing quote was '?' in the reconstructed copy.
- 2026Q4 (option C): opening quote was a dash in the reconstructed copy.
- 2026Q4 (option D): page number 9 leaked into option D, removed.
- 2026Q15 (option D): Scribd copy Q15-D complete (local render truncates at page foot).
- 2026Q19 (prompt): Scribd copy Q19 formula; verified vs key C: intersections x=2 (A, y=0) and x=4 (B, y=-2).
- 2026Q36 (prompt): Scribd copy Q36 stem middle restored.
- 2026Q36 (prompt): Scribd copy Q36 question sentence (was missing entirely).
- 2026Q36 (option C): Scribd copy Q36-C start restored.
- 2026Q36 (option D): Scribd copy Q36-D start restored (key D).
- 2026Q37 (option D): Scribd copy Q37-D start restored.
- 2026Q40 (prompt): Scribd copy Q40 access line restored; URL slug itself is truncated in every copy found, left as-is (not invented).
- 2026Q40 (option A): Scribd copy Q40-A start restored.
- 2026Q40 (option D): Scribd copy Q40-D start restored (key D).
- 2026Q41 (option C): Scribd copy Q41-C complete.
- 2026Q44 (option B): Scribd copy Q44-B (blank in local copy; this is the key, B).
- 2026Q45 (prompt): Scribd copy Q45 ellipsis as printed.
- 2026Q45 (option B): Scribd copy Q45-B (blank in local copy).
- 2026Q45 (option C): Scribd copy Q45-C complete.
- 2016Q30 (prompt): mirror PDF p.35: comma closes the system (printed mid-height between the two equations); attached to the second equation instead of standing after a blank line.
- 2016Q14 (prompt): mirror PDF p.18: column-1 title tail 'mais saber' was interleaved into the column-2 fragment.
- 2016Q14 (prompt): mirror PDF p.18: hyphenated title 'Os tempos mu-daram' de-interleaved from the fragment.
- 2016Q14 (prompt): mirror PDF p.18: hyphenated title 'Um rapaz chama-do Ismael' and fragment 'tranqui-lo' de-interleaved.
- 2016Q14 (prompt): mirror PDF p.19: hyphenated title 'A chuva nos te-lhados antigos' de-interleaved from the fragment.
- 2016Q14 (prompt): mirror PDF p.19: hyphenated title 'Bichinho engra-çado' de-interleaved from the fragment.
- 2024Q34 (prompt): prova-2024.pdf p.42: 'ob-servado da Terra durante aproximadamente 30 dias.' (completion was missing; stem continues on p.43).
- 2025Q10 (prompt): 2025 mirror PDF p.18: printed '***' suppression in 'convento de ***'; asterisk-operator glyphs so the markdown renderer shows literal asterisks instead of unbalanced bold.
- 2026Q42 (prompt): local prova-2026.pdf p.51 / Scribd copy: sentence occurs once; duplicated fragment '...evidente a limi' + restart removed.
- 2026Q5 (prompt): Scribd copy Q5 stem first line restored (local copy p.10 truncates it).
- 2026Q5 (option B): Scribd copy Q5-B opening quote restored (key B, text otherwise unchanged).
- 2026Q5 (option C): Scribd copy Q5-C first line restored.
- 2022Q30 (option D): section header leaked into option D, removed (mirror PDF pp.36-37: option D is just 'Z ≤ X ≤ Y'; 'Parte II' heads Q31 on p.37).
- Broken `\frac` escape: 20 occurrences of newline+`rac{` restored to literal `\frac{` in 2017Q25 (x1), 2018Q22 (x1), 2018Q29 (x1), 2022Q31 (x1), 2022Q39 (x1), 2023Q27 (x9), 2024Q18 (x1), 2025Q21 (x1), 2026Q30 (x4). (In `rows-repaired.jsonl` these were formfeed+`rac{`; the v2 step turned the formfeed into a newline. The app renderer only stacks a real `\frac{...}{...}`.)
- 2026Q19 verification: f(x)=-x+2, g(x)=x²-7x+10 intersect where x²-6x+8=0, x=2 (point A, y=0, matches figure) and x=4 (point B, y=-2); key is C (-2). Consistent.
- 2026Q5 verification: recovered stem ('Nas narrativas da obra Contos Selecionados, é comum o diálogo...') and option C ('Ao acionar o mesmo narrador, Juca, os contos "Frederico Paciência" e "Vestida de preto"...') match the Scribd copy verbatim; key B is unchanged apart from its restored opening quote and remains the only statement about French constructions with different intentionalities in 'Atrás da catedral de Ruão'/'Brasília'. Consistent.

## Unrecoverable / left as-is (documented, not invented)

- 2026Q40 source URL slug: truncated (`.../2025/08/mexico-desbanca-eua-etado)`) in the local copy, hidden behind a link placeholder in the Scribd copy, and a web search for the Folha article did not return the exact URL. Left truncated; only the access line was restored.
- 2026Q15 charge figure and source line: the row still has no figure markdown and no source credit (local copy shows only the fragment '-brigas Acesso em: 30 jul. 2025'). Out of the listed scope (only Q15-D was); needs a figure crop like Q18/Q19/Q41/Q44 got in v2.
- 2026Q36 graph: axis/legend labels remain as leaked text lines in the prompt (no figure crop in the row); kept as the only representation, as in v2.
- Graphic-alternative placeholders in other years (2016Q37-D the key, 2017Q31, 2019Q24, 2019Q35) were not in the listed scope and are unchanged; the calibrated detector no longer counts them because v2 figure patches gave those rows figure markdown in the prompt.
- The previously documented remaining defects are fixed in this extension: 2016Q30 space before punctuation, 2016Q14/2024Q34 hyphen breaks, 2025Q10 unbalanced bold (printed '***' suppression), 2026Q42 duplicated fragment, 2026Q5 stem/option-C first lines, 2022Q30 option-D '**Parte II**' leak. 2016Q14 keeps the printed two-column order (title, then its column-2 fragment) and the printed '**Coluna 1 Coluna 1**' header; only the interleaved title tails were moved back to their titles.

## externalIds / tombstones

Kept stable for all 660 rows (asserted). The hash suffix was computed in `assemble.py` as sha256(prompt+options)[:8] at assembly time; `repair.py` then changed 287 rows while asserting externalIds unchanged, so the suffix already does not match content and is an opaque id, not a content hash the pack builder recomputes. v3 follows that precedent: recomputing would orphan progress/allow-severe entries keyed by externalId. `tombstones.txt` has 252 lines (not 660): the old `expanded:cefetmg-...` ids this pack replaces; no new tombstones needed. `allow-severe.txt` still lists 2026Q44/Q45, which are no longer severe after B recovery; the entries are now inert and can be cleared by the parent when building the pack.

## Preservation asserts (in repair-v3.py)

- 660 rows in/out, same order, same tuple lengths, externalIds unchanged.
- Keys unchanged; annulled 6 (2016Q14, 2017Q33, 2018Q18, 2018Q45, 2019Q31, 2024Q11) and double-answer 1 (2019Q21) extras unchanged.
- All non-text fields unchanged; figure markdown multiset unchanged per row; no empty prompt/option.

## Detector calibration

Calibrated in both `repair.py` (`detect`) and `audit-formatting.py` (the gate): URLs (bare/`<...>`/www) stripped before analysis; units (km/h, m/s), dates (dd/mm[/yyyy], month/year), verse/dialogue short lines, list/chart labels ('a partir de...', roman/numbered items), display-math lines and numeric-option sequences (thousands separators, decimals, axis numbers) no longer count as mid-sentence breaks, 'n n' fractions or a/b fractions; 'n n'/a/b only fire in math/science rows (2022/2023 Q>=21 as math); empty-emphasis no longer matches adjacent italic spans; unbalanced-italic ignores ℕ*/ℝ*/(*); glued-words ignores chemical formulas and TikTok; the v2 middle-dot table (2014Q16) is not a dismantled table. New severe class `broken_frac_escape`. Sanity: on the original `rows.jsonl` the calibrated gate still flags 241/660 with a defect and 72 severe, so calibration removes false positives, not signal. Before calibration the gate reported on v2: mid-sentence 51, 'n n' 44, a/b 24, empty-emphasis 10, unbalanced-italic 5, glued 5, any-defect 139/660.

## Real residual count before/after (calibrated `repair.py` detector, questions affected, classes overlap)

| Class | v2 | v3 |
|---|---:|---:|
| Mid-sentence line break (lowercase continuation) | 2 | 0 |
| Prompt starts with lowercase fragment | 7 | 0 |
| Empty graphic alternative placeholder | 2 | 0 |
| Broken \frac escape (newline/formfeed + rac{) | 9 | 0 |
| Grave (any of fraction/graphic/labels/header/table) | 11 | 0 |
| Any defect (excl. grave union) | 20 | 0 |

Residuals after v3, by class:

Audit gate (`audit-formatting.py`, calibrated) before/after:

| Gate class | v2 | v3 |
|---|---:|---:|
| Quebra de linha no meio da frase (`mid_sentence_break`) | 2 | 0 |
| Espaço antes de pontuação (`space_before_punct`) | 1 | 0 |
| Enunciado começa com fragmento minúsculo (`stem_lowercase`) | 7 | 0 |
| Alternativa gráfica vazia (`empty_graphic_alt`) | 2 | 0 |
| Palavras coladas (`glued_words`) | 1 | 0 |
| Negrito desbalanceado (`unbalanced_bold`) | 1 | 0 |
| Hífen de quebra de linha mantido (`hyphen_break`) | 2 | 0 |
| Escape \frac quebrado (\nrac{) (`broken_frac_escape`) | 9 | 0 |
| Any defect | 25 | 0 |
| Severe | 11 | 0 |

Gate check: `python3 audit-formatting.py rows-v3.jsonl` reports any=0, graves=0, exit 0 (allow-severe no longer needed).

## Reproduce

```
python3 tools/cefetmg-complete-2026-12-30/repair-v3.py
python3 tools/cefetmg-complete-2026-12-30/audit-formatting.py tools/cefetmg-complete-2026-12-30/rows-v3.jsonl
```
