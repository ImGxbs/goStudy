# Primeira vitória — first opening that already teaches (2026-12-23)

Gabriel chose front 1 of `docs/NEXT-FRONT-PROPOSALS.md` ("Primeira
vitória") on 2026-12-23. Implemented in this pass; **not yet verified
on a device** — see the fresh-profile checklist at the end.

## Flow (decisions, taps, time)

Before: choose a track → land on a rich Home; the first "win" could
require a long external video. Now, for a **fresh** profile only:

1. **Goal choice (1 decision, unchanged).** Track cards now also name
   the track's first prebuilt lesson ("Primeira aula: …") and the
   picker states "Pode trocar de objetivo depois, sem perder nada."
   The escape is explicit: **"Não sei ainda — só explorar"**.
2. **Concept card (offline, <1 min read).** One short concept
   (~80–120 words) + worked example + the trap to avoid, in pt-BR and
   en-US, shipped in the app. No network, no video required.
3. **3 easy warm-up questions.** Original goStudy questions (labeled
   "Aquecimento goStudy", never banca material). Answers/explanations
   are hidden pre-attempt (`publicQuestionView`); explanation shows
   after answering. A miss offers one optional similar reserve
   question ("Tentar uma parecida") — never forced. Attempts record
   through `solveQuestion` with context `practice`, so Elo/mastery
   derive from real attempts; 3/3 is celebrated as "começou"
   (started/learning), never "mastered".
4. **Victory screen.** Endowed progress (day 1 of 7 pre-checked),
   tomorrow's exact lesson already decided (the continue-watching
   line's next lesson, named with subject/module), then a 1-tap
   morning/night intention (07:30 / 19:30 retention presets).
5. **Notification primer.** Only after the intention tap, the exact
   reminder is previewed verbatim (title, body naming tomorrow's
   lesson, date, time). Permission is requested **only** from the
   primer's "Ativar este lembrete" tap. Declining sends nothing and
   the plan stays in the app.

Total: ~5 minutes, 1 goal decision + 3 answers + 1 intention tap.
"Explorar o app agora" is visible on every session step; Android
back unwinds one level (questions → concept → leave with the armed
state kept for resume; victory → Home).

**Session-1 Home:** until the win, Home shows one hero CTA into the
session; the secondary row, daily-goal strip, daily/agenda cards and
retention card are suppressed. The seeded flashcards already fill
the Home carousel (front only), and Progresso leads with "Plano de
hoje" instead of a 0% empty state. After the win, the first-week
arc card rides Home (and Progresso) through day 7.

**First-week arc** (pure reading of `chosenAt` + starter progress;
creates no tasks, duplicates nothing): D0 first win → D1 review the
3 seeded flashcards → D3 short module session milestone → D7 recap
of the warm-up result.

## Starter packs (3 packs for 13 tracks)

| Tracks | First module | Pack |
| --- | --- | --- |
| ENEM, Vestibulares, Ensino Médio | Matemática · Matemática básica | Operações e expressões (order of operations) |
| Concursos | Português · Interpretação de texto | Ideia central (vs. detail/exaggeration) |
| Ensino Fundamental + 8 vestibulinhos | Português EF · Leitura e interpretação | Ideia principal e inferência (age-appropriate) |

Each pack (`src/first-win/first-win-content.ts`, authored for this
front, pt-BR + en-US): concept, worked example, trap, **6 easy
original questions** (3 day-0 + 3 reserve variants) and **3
flashcards**. Official/banca questions are never embedded (license
rule unchanged); question fill for modules stays runtime/background.

Seeding is idempotent (dedup by normalized prompt/front) via
`createQuestion`/`createFlashcard` with `source: "manual"`,
`aiProvider: "gostudy-starter"`, `aiModel: "first-win-v1"`, `banca:
null`. The bank labels them "Aquecimento goStudy" (origin chip).

**Exclusions (critical):** starter content never counts toward
module completeness or official fill — `existingIndex` in
module-prep keeps prompts/fronts for dedup but excludes starter
from question/flashcard counts, so `deriveStatus`/`isModuleIncomplete`
still require real bank questions and lazy flashcards still generate.
Starter questions never enter **Desafie-se** or **Simulado**
(draw logic + practice pool filter, including group expansion);
other modes may draw them as ordinary easy practice.

## Existing-profile safety (arming rule)

First win is armed **only at the moment of a fresh goal choice made
after this update**, inside `chooseGoal`. Eligibility is captured
*before* subjects are added (`canArmFirstWin`): no subjects yet, no
goal yet, and onboarding not already preparing/ready/done. A student
who chose "só explorar" with still nothing added is still fresh when
they later pick a goal. Existing profiles, goal changes,
"Completar minha trilha", and imported profiles (including imported
`preparing` with no local track) are **never armed retroactively**
and see no change. State is the versioned `firstWin` field inside
the portable onboarding preference (additive; older apps ignore it,
older files simply lack it). No schema migration, no
`.studyprofile` format change.

Note the Home ordering this required: `chooseGoal` runs before
`advanceOnboarding("choose-goal")`, otherwise the just-advanced
`preparing` step would look like a pre-existing profile and the
session would never arm. The transition preserves `firstWin`.

## Calibration (invisible diagnostic)

The 3 answers are never labeled a test and no score is shown as a
grade. They only choose tomorrow's pitch: 3/3 "steady" (next step
up), 2/3 "building", ≤1/3 "supported" (tomorrow starts with the
flashcard review, then the lesson). Difficulty itself is calibrated
by the existing Elo/mastery derivation from the recorded attempts.
Reserve variants double as the optional second chance after a miss.

## Reminder exactness

The activated reminder is stored verbatim (copy/date/time) in the
first-win state and scheduled under the single
`retention-<dateKey>` identifier, so the one-nudge-per-day budget
still holds. `syncRetentionNotification` keeps that exact reminder
instead of replacing it with the generic nudge; calendar
suppression, rest-day skipping and school-hours silence do not
rewrite a reminder the student previewed and explicitly activated.
Changing the intention afterwards shows a new preview; the old
reminder stays until the new preview is activated (same identifier,
so they never coexist). Delivery remains best-effort local
notification (Expo Go/Android limits unchanged).

## Funnel log (local only)

A capped, device-local event log rides the first-win state
(`armed → concept-done → first-action → won`, `skipped`,
`intention-chosen`, `reminder-activated`, `d1-return`, `d7-return`
when Home is opened on exactly those days). Nothing is sent
anywhere; export is a JSON share from **Configurações › Primeira
vitória**, only on explicit tap. No personal data or content in it.

## Settings replay (preview)

Configurações › Primeira vitória replays the session as a preview:
nothing is saved, no attempts are recorded, no content is seeded,
no permission is requested, and the armed/won state is untouched.

## Files

- `apps/mobile/src/first-win/first-win-content.ts` — 3 authored packs.
- `apps/mobile/src/first-win/first-win-logic.ts` — pure logic (pack
  mapping, arming gate, state parse, calibration, week arc, Home mode).
- `apps/mobile/src/first-win/first-win-service.ts` — arming/seeding,
  intention, reminder activation, funnel export.
- `apps/mobile/src/first-win/first-win-logic.test.ts` — 16 tests.
- `apps/mobile/app/first-win.tsx`,
  `src/components/first-win/first-win-session.tsx` — session screen.
- `src/components/first-win/first-win-week-card.tsx` — Home/Progresso arc.
- Wiring: `chooseGoal` (arm + `firstWinArmed`), Home session-1 hero,
  goal-picker first-lesson line, onboarding explore escape, starter
  exclusions (module-prep counts, practice draws/pool/counts, origin
  chip), retention sync exact-reminder override, Settings section,
  i18n `firstWin.*` (63 keys, pt-BR/en-US parity).

## Verification (this pass, computer-side)

- Typecheck: all 8 packages green. Lint: all 8 packages green.
- Tests: **1040 passed + 1 skipped** (1024 baseline + 16 new).
- `expo export --platform android`: succeeds, Hermes bundle 7.4 MB.
- No Git commit/push, no EAS, no APK, dev server untouched.
  Typed-route casts (`"/first-win" as never`) remain until the next
  dev-server start regenerates `.expo/types` with the new route.

## Fresh-profile device checklist (Gabriel)

Use a **new profile** (existing profiles must see no change):

1. Home shows the goal card; each track card names its first lesson;
   "Não sei ainda — só explorar" is visible.
2. Tap a track (try one of each pack: ENEM, Concursos, a
   vestibulinho) → lands directly in the concept card, offline
   (airplane mode is a good test).
3. Answer the 3 questions: no answer visible before answering;
   explanation after; miss one on purpose and try the similar
   question; back button unwinds one level; "Explorar o app agora"
   leaves and Home shows the session-1 hero to resume.
4. Victory: day 1 of 7, tomorrow's exact lesson named, pick
   manhã/noite, read the exact reminder preview, activate (or
   decline) — permission prompt appears only then.
5. Home now: week card visible, flashcards carousel seeded,
   Progresso leads with "Plano de hoje".
6. Settings › Primeira vitória: replay preview saves nothing;
   funnel export shares JSON only on tap.
7. Switch back to your existing profile: no session, no hero
   change, nothing re-seeded.

## Honest limits

- Not device-verified yet (visual/motion/notification delivery on
  the S24+ and on a low-end 60 Hz phone remain to be seen).
- Tomorrow's lesson is decided at arming time; if the student
  watches it before finishing the session, the victory screen still
  names it (the arc/Home continue line stays correct).
- D1/D7 funnel returns register only when Home is opened on exactly
  those days.
- Warm-up questions can appear in Questões do dia/Fixação/Revisar as
  easy practice (by design); only Desafie-se/Simulado exclude them.
- One pack per track group: a concursos student whose first module
  differs in a future catalog would need a new pack mapping.
