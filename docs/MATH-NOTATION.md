# Math notation — COTIL 2018 glyph fix (2026-12-23)

Gabriel's screenshot (`60173_12_f5qn.jpg`): COTIL 2018 Matemática
alternatives rendered as mirrored/tofu glyphs. The Liquid Glass
island transparency in the same screenshot is by design and was
not changed.

## Root cause (verified against the live dataset row)

The official bank row `cotil-2018-q022` stores alternatives as
`√ହ\nହ`, `ଶ√ହ\nହ`, `√ହ\nଵ଴`, `ସ√ହ\nହ`. The equation-editor
symbol font in the source PDF maps ASCII digits onto Oriya letters
U+0B34–U+0B3D (଴=0 … ହ=5 … ଽ=9), and the fraction bar is lost,
leaving only a newline between numerator and denominator. Other
rows flatten exponent position (`𝑥ସ` for x⁴, `𝑐𝑚ଶ` for cm²) and use
mathematical alphanumeric letters.

## Fix (three layers)

1. `normalizeMathGlyphs` (core): Indic digit blocks, the Oriya-letter
   digit encoding, mathematical alphanumeric/fullwidth forms,
   vulgar fractions, fraction slash, superscript/subscript digits.
   Prose, accents and ordinals (1ª/2º) untouched.
2. Ingestion: expanded-bank rows are normalized before parsing, so
   newly saved questions carry plain glyphs; the last-option
   page-number cut no longer eats a radical option's denominator.
3. Renderer (`math-logic`): normalization on parse (already-saved
   questions fix themselves, no reimport), two-line math segment =
   stacked fraction, radical fractions (`2√5/5`, `√5/√2`, `1/√2`),
   sqrt over fraction, flattened scripts (`x4`→x⁴, `cm2`→cm²,
   `H2O`→H₂O) with prose-label guards.

Exact case now renders: A √5⁄5, B 2√5⁄5 (gabarito), C √5⁄10,
D 4√5⁄5 — stacked fractions with radical overline, spoken form
included. Applies everywhere RichText renders: stem, alternatives,
explanation, flashcards, bank rows.

## Limits

Heavily garbled equation extractions (mixed Indic letters beyond
digits, e.g. COTIL 2018 q23's trailing expression) still cannot be
reconstructed; digits normalize, the rest stays as extracted.
