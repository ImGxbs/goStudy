# Theory package 4 + 8 — honest near milestones + peak-end closing (2026-12-23)

From `RETENTION-DESIGN-THEORIES.md` items 4 and 8 only (1/2/3/10 are
separate slices). Pure logic in
`apps/mobile/src/retention/honest-milestones-logic.ts` (+16 tests),
surfaces in `apps/mobile/src/components/retention/honest-milestones.tsx`.
No schema/format change, no new persistence, answers stay hidden
pre-attempt, no guilt/random reward, neutral surfaces (gradient
stays "do now"), icon+text, pt-BR/en-US, no added animation
(daily-frequency surfaces stay subtle).

## 4. Honest near milestones

"Faltam 3 acertos para fechar Funções" — derived from the exact
`moduleMastery` evidence and thresholds (lessons+practice,
practice-only with distinct questions, already-consolidated
relearning). The remaining count is the true conditional: that many
additional correct answers on new questions and/or lessons really
flip the module to mastered (tested by applying the promise).
Accuracy repair is counted, not just attempt floors. Credit line
shows only real actions ("Já feito de verdade: 8/10 aulas · 3
acertos em 4 questões"); the mastery score is never inflated.
Hidden when far (>5 real actions), not started, or already
complete (including manual override). Wording says "acertos", not
"questões oficiais", because mastery evidence counts every graded
attempt — claiming official-only would be dishonest.

Shown: Home under the hero/secondary row, Praticar hero area
(under Questões do dia), module cards (ModuleHome) and the
mastery/placement module cards. Data: `RefinementData.nearMilestone`
(+ per-topic map, ModuleInfo now carries the exact evidence),
`PracticeModesData.nearMilestone`, candidate aggregation mirroring
mastery evidence (pretest/deleted excluded, subtopics roll up).

## 8. Peak-end closing

Session results end on a real win + one-line summary + an
already-decided next step CTA. Win priority: real milestone >
corrected named trap (sign error, unit swap…; only when the
distractor classifier was confident, generic stays unnamed) >
level-up > corrected notebook questions > strong area (≥3 at
≥80%) > score (≥60%). Celebration tone only for a real milestone
(perfect/strong-long/streak boundary/new best) or a level-up.
Poor results (<50%) get an honest headline ("Sessão difícil: 1 de
5") and a concrete next step; a factual repaired trap may still
headline, without praise tone. Diagnostic (placement) never
praises/blames.

Wired into every result screen: Praticar 5 modes (next = review
wrong / tomorrow daily / another session), guided session,
error-notebook re-practice (new closing view), flashcards review
(real grades), ENEM/quick mock result, retention micro-session,
match game (celebration only on new best), lei-seca session, and
placement (just-finished only). Primeira vitória already closed
peak-end with tomorrow decided and was left untouched; pretest
stays an unscored diagnostic with its return variant as the next
step. `QuestionRunner.onFinish` now also reports repaired ids +
confident trap names.

## Verification

New logic tests 16; relevant suites (hooks-order, practice-logic,
refinement-logic, session-viva) 86 tests green; i18n package 6
tests + typecheck; mobile `tsc --noEmit` green; eslint clean on
touched files. Device verification pending Gabriel's checklist:
near line on Home/Praticar/module when close to closing a module;
finish a Fixação with a repaired sign error, a poor session, a
perfect session, flashcards review, and error-notebook re-practice.
