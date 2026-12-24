# AI distractor design — 2026-12-23

Gabriel: official questions have human-designed distractors; AI
questions were too obvious, with no plausible wrong alternative.
When no banca question exists, AI questions MUST have real
distractors. Official-first draw order and the 10% AI session cap
are unchanged — this raises the floor for AI questions that enter.

## Design

- **Generation prompt/schema** (`packages/ai/src/prompts.ts`):
  multiple-choice generation now carries mandatory distractor
  design rules. Each wrong alternative is designed first as one
  specific common student error and declared in `distractorNotes`
  (`optionIndex`, `errorType`, `rationale`), a different error per
  option: sign_error, unit_mismatch, magnitude_error,
  concept_confusion, partial_truth, keyword_echo, absolute_term,
  negation_missed, incomplete_step, inverse_operation,
  formula_misuse. Same topic/format/length/precision as the
  correct option; numeric distractors are the values the named
  errors actually produce; no all/none-of-the-above; correct
  option not longest/only-qualified/only-with-unit; varied
  correct position.
- **Persistence**: `distractorNotes` is an additive optional field
  on the core multiple-choice payload (JSON column + profile
  format carry it; older files/apps unaffected). Notes must name
  distinct wrong options (schema refine).
- **Quality gate** (`packages/ai/src/distractors.ts`, enforced in
  shared `validateQuestions`, so Reforço automático, module fill,
  practice fill and own-material generation all pass it):
  deterministic 0–100 score, threshold 60. Rejects as
  `weak_distractors`: all/none options and duplicate meaning
  (hard), correct-longest outlier, correct-only-qualified,
  absolute-only distractors, unrelated/filler distractors
  (including far-away numeric values), formatting cues, missing /
  unnamed / repeated error design. Numeric near-miss sets pass on
  value plausibility.
- **Repair**: `generateQuestions` regenerates ONCE through the
  same provider chain with the gate failure reasons spelled out
  when the batch came up short, topping up deduped by stem.
  Repair failure keeps the honest partial batch. A zero-valid
  batch makes the keyless chain fall through to the next provider.
- **Position balance**: correct-option slot is a deterministic
  hash of the stem (options + notes remapped together), so AI
  answers stop parking at B/C across a bank.
- **Feedback**: distractor feedback uses the declared named error
  first (confidence high, type only — rationale never leaves the
  gabarito pre-reveal, leak guard unchanged). Four new trap types
  with pt-BR/en-US copy: concept_confusion, incomplete_step,
  inverse_operation, formula_misuse. Post-answer explanation gains
  "Por que as outras alternativas enganam:" with each rationale.
- **Legacy AI questions**: banked AI MC questions that would fail
  today's gate draw after gate-passing AI (`weakAiDistractorTier`
  in practice draw + simulado priority) — deprioritized, never
  deleted; history/provenance intact; thin pools can still use
  them last. Photo-derived questions keep the student's original
  alternatives untouched (not AI-invented).

## Live evidence (keyless chain, pt-BR, 2026-12-23)

Kilo `reflection/beam-contributor`, Matemática/Porcentagem,
gate score 100, no issues:

- "Calcule 15% de R$ 240,00." Correct R$ 36,00; distractors
  R$ 24,00 (incomplete_step: stops at 10%), R$ 360,00
  (formula_misuse: forgets /100), R$ 48,00 (magnitude_error:
  uses 20%).
- "Produto de R$ 200,00 com aumento de 20%." Correct R$ 240,00;
  R$ 160,00 (sign_error: applies discount), R$ 220,00
  (concept_confusion: adds R$ 20 flat), R$ 40,00
  (incomplete_step: increase value only).

Before style (rejected by the gate, score < 60): correct option
a long self-explaining sentence, wrongs like "Nadar", "Voar
sempre", "Nunca fazer nada" — eliminable by format alone.

Honest live limits: two of four live attempts failed at the
provider layer (invalid JSON once, Pollinations HTTP 402 quota
once) before succeeding; a Biologia batch passed the gate while
containing a factually wrong gabarito and incoherent rationales.
The gate judges distractor DESIGN and format tells, not factual
truth — official-first + 10% cap remain the real protection, and
the report-question flag remains the student's escape hatch.

Reproduce: `LIVE_DISTRACTORS=1 pnpm --filter @study-platform/ai
exec vitest run test/live-distractors.live.test.ts`
(`LIVE_SUBJECT`/`LIVE_TOPIC` override the topic).

## Verification

Typecheck 8/8, lint 8/8, 1160 tests passing + 2 skipped
(1145 + 15 new: gate/prompt/validation/repair 11, named feedback
+ legacy tier 4; profile Argon2 flake under parallel load passes
isolated), expo export Android OK (Hermes 7.6 MB). No Git/EAS/APK;
Expo Go until the next-version MVP, per Gabriel.
