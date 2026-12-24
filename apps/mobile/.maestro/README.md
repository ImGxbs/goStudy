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

testID inventory (added slice 5, no behavior change):
`tab-index|study|practice|progress`, `practice-mode-daily|fixation|review|challenge|simulado`,
`onboarding-goal-<trackId>`, `question-option-<index>|true|false`,
`answer-hidden-note`, `answer-pill`, `flashcard-preview`,
`flashcard-expanded-card`, `flashcard-flip|next|previous|close`,
`profile-import-password`.
