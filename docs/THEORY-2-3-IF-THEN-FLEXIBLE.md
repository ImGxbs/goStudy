# Theory items 2+3 — if–then plan + flexible consistency (2026-12-23)

Implements items 2 and 3 of `docs/RETENTION-DESIGN-THEORIES.md`.
Items 1, 4, 8, 10 are separate slices and untouched here.

## 2. Plano se–então (implementation intentions)

- Three ready one-tap plans, each anchored to an existing routine
  cue with the same small action, plus one shared contingency:
  - Depois do almoço → 5 questões (13:00)
  - Depois da escola/trabalho → 5 questões (18:00)
  - Depois do jantar → 5 questões (19:30)
  - Contingency, always shown with the plan: "Se perder o
    horário: 1 questão à noite já mantém o plano."
- End of Primeira vitória: the victory screen offers the 3 plans
  (replacing the morning/night chips); the existing exact-reminder
  primer then previews tomorrow's reminder at the plan's cue time,
  and permission is still requested only from its activate tap.
  Legacy stored "wake" choices still parse.
- Persisted per profile in the portable `retentionSettings`
  preference (additive fields `ifThenPlanId`,
  `ifThenOfferDismissed`, `restDateKeys`; no schema migration, no
  `.studyprofile` format change; older apps ignore them).
- Shown on Home (compact chosen line in the retention card) and
  on Progresso › Agenda (plan + contingency + today's rest).
  Editable in one tap in Configurações › Plano se–então and in
  Progresso (including clearing the plan).
- Existing users get the offer once on Home, dismissible
  ("Agora não"); choosing, clearing, or dismissing ends the offer
  for good. Settings can always re-pick.
- Notification tie-in reuses the existing single budgeted nudge:
  choosing a plan syncs the intention preset to its cue, and the
  nudge copy restates the student's own plan + contingency
  (invitation only). No new permission ask outside the first-win
  primer / intention presets, and the contingency never gets a
  second nudge.

## 3. Consistência flexível (above the streak)

- Hero metric on Home (greeting subtitle + retention card) and
  Progresso: "5 de 7 dias" = plan-kept days of the rolling last 7
  (studied days + planned-rest days), plus total study days.
  Weekly target / completed weeks are secondary captions;
  streak/freeze live below in Progresso with rest-aware,
  guilt-free copy (freeze availability shown there).
- Planned rest counts as plan kept: weekly rest weekdays and
  specifically marked dates both count in the hero metric and
  silence that day's nudge. "Hoje é dia de descanso" marks today
  in one tap (Home/Progresso retention card and Settings), with
  one-tap undo. Studying on a rest day counts once, never double.
- Logic is pure and tested (`weeklyConsistency` in
  `src/retention/slice5-logic.ts`): last-7 plan-kept/rest, total
  active days (future days never count), today rest/plan-kept,
  marked-rest notification skipping, bounded rest-date storage
  (most recent 60).

## Guardrails kept

Zero marking for subjects, automation-first (ready plans, no
forms), no guilt/paywall/ranking, answers hidden untouched,
themes/i18n (pt-BR + en-US parity)/accessibility/font scale via
existing tokens and components, hooks unconditional
(`hooks-order.test.ts` green).

## Verification (this pass, computer-side)

- `vitest`: slice5-logic (43) + first-win-logic (16) +
  hooks-order (1) — 60 passed, including 7 new theory 2+3 tests.
- ESLint on touched files: clean (variant/busy identifiers added
  to the jsx-no-literals allowlist).
- Prettier: touched files formatted.
- Typecheck: mobile `tsc` currently reports errors only in
  parallel slices' in-progress files (`gradient-surface.tsx`,
  `flashcards-section.tsx`, `session-viva.tsx`) — none in this
  slice's files.
- Not device-verified; no Git/EAS/APK, dev server untouched.
