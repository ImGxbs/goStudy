# Maestro smoke flows (local only — slice 5)

Prepared YAML flows, **not run in CI and never on Maestro Cloud**
(no API key, no cloud upload, no `curl | bash` install — Gabriel's
rule). Run them locally against a device/emulator with the
standalone/dev build installed (`appId: app.gostudy`):

```bash
maestro test .maestro/onboarding-goal.yaml
maestro test .maestro/          # all flows
```

Expo Go note: inside Expo Go the host app id is
`host.exp.exponent`, so these flows target the installed goStudy
build (APK/dev build), not the Expo Go shell.

Flows are adaptive: onboarding steps only run when the onboarding
card is visible (fresh profile); on an already-set-up profile they
assert the island tabs instead. Session preparation can fetch
official questions on first use, so waits are generous (120s).

| Flow                    | Invariant                                                           |
| ----------------------- | ------------------------------------------------------------------- |
| `onboarding-goal.yaml`  | Fresh profile: goal choice seeds everything (1 tap, no marking)     |
| `praticar-modes.yaml`   | Praticar shows exactly the 5 modes                                  |
| `answer-hidden.yaml`    | No correct-answer seal before attempting; seal only after Responder |
| `flashcard-expand.yaml` | Flashcard preview expands, flips, closes (when a card is on screen) |
| `fixation-fills.yaml`   | Fixação fills 1 de 10; Responder visible above the island          |
| `simulado-session.yaml` | Simulado counter + navigator; answering advances to Q2, no gabarito |
| `knowledge-web.yaml`    | Teia do Conhecimento opens from Estudar                             |
| `question-bank-scroll.yaml` | Banco search mounts FlashList rows and scrolls, rows stay rendered |
| `anki-grades.yaml`      | De novo/Difícil/Bom/Fácil all visible after flip (when in review)  |

Simulado no-repeat/no-mega-question dedup is proven by unit tests
(`dedupSimuladoQuestions`, `src/practice/practice-logic.test.ts`);
Maestro cannot compare stems across screens, so the flow proves
the session surface/advance and screenshots Q1/Q2 instead.

## Running (Gabriel's PC / CI with a device)

Prerequisites: Java 17+, Android SDK `adb` on PATH, a device or
emulator with the goStudy build installed (`appId: app.gostudy`;
Expo Go's host id is `host.exp.exponent`, so Expo Go alone does
not satisfy these flows). Install Maestro from the official
GitHub release zip (mobile-dev-inc/Maestro) — never `curl | bash`,
never Maestro Cloud:

```bash
adb devices                      # device must be listed
cd apps/mobile
maestro test .maestro/           # all flows
maestro test .maestro/fixation-fills.yaml
```

testID inventory (added slice 5, no behavior change):
`tab-index|study|practice|progress`, `practice-mode-daily|fixation|review|challenge|simulado`,
`onboarding-goal-<trackId>`, `question-option-<index>|true|false`,
`answer-hidden-note`, `answer-pill`, `flashcard-preview`,
`flashcard-expanded-card`, `flashcard-flip|next|previous|close`,
`profile-import-password`, `practice-tools`,
`fixation-subject-<index>`, `simulado-track-<index>`,
`practice-mode-start`, `session-counter`, `session-navigator`,
`study-knowledge-web`, `tools-question-bank`, `tools-flashcards`,
`bank-search`, `bank-results-count`,
`flashcard-grade-again|hard|good|easy`.
