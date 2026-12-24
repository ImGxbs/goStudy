# Sessão viva (UI direction B) — implemented 2026-12-23

Gabriel authorized A+B on 2026-12-23. This note covers **B only**
(answer/session choreography, press token, island indicator/Now
Bar, progress layers, result delta, sound setting). Direction A
(compact-card tint/spacing/chip diet) was implemented in parallel
by another pass; B deliberately avoided those surfaces.

Sketch: `~/workspace/imagine_media/ui-improvement-b-sessao-viva.webp`.
Proposal: `docs/UI-IMPROVEMENT-PROPOSALS.md` §B.

## What shipped

- **Answer choreography** (`learning/shared.tsx` OptionRow,
  `learning/answer-input.tsx`, `session/session-viva.tsx`):
  select = spring pop + gradient border (border only, gradient
  budget intact; flat themes keep solid primary) + selection
  haptic. Correct = stroke-drawn check (two segments), bounce,
  green glow sweep, progress spring with luminous head, success
  haptic, "Resposta correta" seal. Error = damped shake
  (5,-5,3,-2,0), soft amber (warning tokens, never harsh red),
  correct alternative pulses once with "É esta aqui" seal, warning
  haptic (never the error buzz). Feedback is passed to AnswerInput
  **only after the attempt is recorded** — simulado/placement pass
  nothing, answers stay hidden pre-attempt.
- **Verify → Continue morphing pill**: one pill instance in the
  practice session, solve panel and shared runner whose
  label/icon/action swap in place with a spring settle. It is
  pressable in the same frame feedback lands; the next tap never
  waits for animation.
- **Universal press token** (`motion.tsx`): cards 0.97, pills 0.94,
  heroes 0.985, elastic spring rebound, finger-following glass
  glow (fast up, slow down, frozen on release) on AppButton,
  island tabs, option rows and the Now Bar pause. Reduced motion
  collapses scale; low-end gets timing return and no glow.
- **Island**: indicator slides with spring + jelly stretch (widest
  mid-flight), tab content fade-through with 8px shift, adaptive
  tint of the current area's accent behind the glass (≤0.14
  opacity — transparency is intended, never opaque-ified). During
  timed sessions (Simulado/Desafie-se) the island morphs into a
  **Now Bar**: live dot, session label, timer (tabular numbers),
  progress, pause/resume; back to 4 tabs when the session ends.
  Pausing freezes the clock (deadline shifts on resume) and locks
  answers until resumed. Focus mode keeps its deliberate-exit
  overlay and gains phase progress + its existing pause (Now Bar
  language inside the overlay).
- **Progress in 3 layers, fixed places**: micro = session bar
  (spring + luminous head), meso = today ring on the Home strip,
  macro = module % (lessons fraction) in Progresso.
- **Result sheet**: skill delta per subject ("Matemática: Firmando
  → Dominado") from pre-session ladder evidence + this session
  only, per-area hits, automatic "Próximo passo", and one CTA
  "Revisar o que errou" filtering the review to misses. Mastery
  names Começando/Firmando/Dominado reuse the ladder evidence bar.
- **Between questions**: answered card exits with slight rotation
  as a non-interactive overlay while the next enters with a
  ≤4-item stagger; progress bar and action pill persist outside
  the swap.
- **Celebration** only at milestones (perfect session ≥5, ≥90% on
  ≥20, streak 7/30): one contained banner with drawn check,
  skippable, no confetti.
- **Skeleton** only after ~250ms, static, in session preparation
  and practice loading (direction A's hub skeleton is separate
  geometry).
- **Feedback sound setting**: off by default, persisted (profile
  preference + device meta, like haptics), with 4 earcon specs and
  silent-mode logic in `session/session-viva-logic.ts`.

## Honest limits

- **Sound does not play yet.** The app bundles no expo-audio/expo-av
  and adding a native dependency mid-Expo-Go-testing was out of
  scope. The setting + earcon/silent logic ship now; a future pass
  with a bundled audio module plays the specs and must respect the
  device silent switch (`shouldPlayFeedbackSound` already encodes
  unknown-silent = do not play).
- **Now Bar pause is in-session only.** Quitting while paused and
  resuming later does not preserve the paused span (the resume
  pointer keeps the original start), matching previous quit/resume
  timer behavior.
- **Adaptive tint is per-area, not per-pixel.** It tints by the
  current tab/session area instead of sampling the card scrolling
  behind the glass; the glass itself stays translucent.
- **First-win onboarding options** keep their custom rows (press
  token via AppButton only); the full choreography covers Praticar
  modes, solve panel and shared runners.
- Chip/segmented/list-row press scale stays the card token (0.97);
  direction A owns those components — switching them to the pill
  token (0.94) is a one-line follow-up per component.
- Motion is verified by tests/typecheck here, **not on device**.
  Gabriel's phone (120Hz) plus a 60Hz/low-end check remain the
  verdict, per staged delivery.

## Device checklist (Gabriel)

1. Questões do dia: select an alternative (spring + gradient
   border + haptic), answer right (drawn check, glow, progress
   head), answer wrong (soft amber, damped shake, correct pulses
   once), tap Continuar immediately — it must never wait.
2. Simulado: island becomes Now Bar with timer/progress; pause
   freezes the clock and locks answers; resume continues; finish
   returns to the 4 tabs.
3. Result: delta lines, per-area hits, "Revisar o que errou"
   filters the review; perfect session shows the milestone banner
   and it dismisses.
4. Home strip shows the today ring; Progresso module rows show %.
5. Reduced motion on: no shake/bounce/jelly, feedback still clear
   by icon + text + seal.
