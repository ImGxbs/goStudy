# Fechar os loops de aprendizagem — 2026-12-23

Gabriel chose front 2 from `NEXT-FRONT-PROPOSALS.md` after approving
Primeira vitória. Three pure-logic slices
(`apps/mobile/src/learning-loops/`) integrated into Praticar, the
shared QuestionRunner and the error notebook. Automation-first,
offline, answers hidden pre-attempt, keyless AI untouched (optional
gabarito-free prompt builder exists in the logic; the shipped path
is deterministic and offline).

## 1. Worked-example fading ladder

Evidence: worked examples g≈0.48; expertise reversal d≈+0.51 novice
/ −0.43 advanced — scaffolding must fade by demonstrated mastery.

- Before a Fixação session, when mastery for the subject is novice
  or intermediate and the local pool has a question with a real
  multi-step explanation, the student sees: resolved example
  (answer + worked steps, teaching on purpose) → completion
  problem (first steps shown, final step hidden, gabarito scrubbed
  from shown steps) → the session itself as the independent step.
- Advanced students (consolidated, or ≥8 attempts, ≥85%, ≥4
  distinct correct) skip straight to practice. Thin pools degrade
  honestly: no fabricated explanations, scaffold marked
  unavailable, practice never blocked; skip button always present.
- Completion attempts are not recorded as Attempts (scaffold, not
  evidence); mastery evidence excludes pretest, hintLevel ≥ 2 and
  likely guesses. Each ladder step uses a distinct question so the
  resolved answer is never the tested answer.

## 2. Distractor feedback + repair retry

Evidence: elaborated feedback 0.49 vs answer-only 0.32 vs
right/wrong 0.05.

- Immediate modes (Questões do dia, Fixação, Revisar) and the
  shared runner (error notebook, guided session, retention): first
  wrong MC/TF pick is NOT recorded or revealed. The student gets
  trap-specific feedback ("Você escolheu B — essa é a armadilha
  porque…") classified deterministically (sign, unit, magnitude,
  absolute term, missed negation, partial truth, keyword echo,
  honest generic fallback) plus a hint, then exactly one retry
  with the wrong option marked/disabled. A repaired question
  records BOTH attempts — the first wrong pick, then the hinted
  correct (hintLevel ≥ 1) — so the error enters spaced return and
  the question keeps returning (1d → 3d → 7d) until answered
  correctly WITHOUT a hint in spaced sessions; the immediate
  repair retry alone never retires it. Repaired answers show a
  repair notice (partial-credit signal).
- Leak guard: feedback payload structurally cannot carry the
  correct option/index/explanation; `buildRepairReveal` throws
  before the session ends. Giving up records the original wrong
  answer and reveals.
- Desafie-se stays timed-pressure and Simulado stays exam-like
  (feedback only in the result review, where distractor feedback
  now also appears post-answer). Pretest stays a clean diagnostic;
  placement stays feedback-free. TF repair is a forced choice and
  flagged as such in the logic.

## 3. Calibration loop

Evidence: monitoring interventions g≈0.25; hypercorrection makes
high-confidence errors the most correctable.

- Simulado setup offers an optional score prediction (40/60/80%
  buckets or skip; never blocking, never changes the draw —
  `reallocateQueue` rejects simulado mode at runtime and a test
  proves `drawSimulado` output is untouched).
- Result screen compares predicted vs actual (guilt-free framing),
  shows history calibration (score only from 3 predictions,
  shrinkage on small samples) and focus areas, naming
  confident-but-weak areas first. Predictions persist device-local
  per profile in schema_meta (never exported, cap 50, corrupt JSON
  degrades to empty).
- Queue reallocation: Revisar priority ids now include calibration
  reallocation (confident-weak first, per-area/subject caps,
  interleaved, wrong-before boosted, recent damped). Error
  notebook groups sort due → high-confidence errors → wrong count,
  and re-practice inherits the repair retry. Low-confidence errors
  get shorter return intervals and well-calibrated strong areas
  longer ones in the logic (`returnIntervalMultiplierForFact`);
  scheduling call sites keep existing intervals until a dedicated
  pass rewires dueAt computation.

## Verification

Typecheck/lint/test/expo export results recorded in the delivery
report. New logic tests: worked-example 21, distractor-feedback
30, calibration 18, prediction-store 2. Hooks remain unconditional
(regression guard green). Device verification pending Gabriel's
S24+ checklist: Fixação in a weak subject (ladder), wrong answer in
Fixação/Revisar (feedback + retry, no gabarito), simulado with and
without prediction (compare card), error notebook re-practice.

## Honest limits

- Ladder quality depends on stored explanations: one-sentence or
  missing explanations yield independent-only, by design.
- Trap classification is textual heuristics; conceptual distractors
  fall back to generic feedback rather than invented diagnosis.
- Calibration weights/thresholds are documented heuristics, not
  fitted on real usage data; confidence signal is binary
  (chutei/certeza).
- Return-interval multipliers are logic-ready but not yet wired
  into dueAt scheduling; queue reallocation and group ordering are
  the shipped reallocation paths.
