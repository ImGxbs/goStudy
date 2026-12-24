# Emphasis budget + motion tokens (theory items 1 + 10, 2026-12-23)

Implemented from `RETENTION-DESIGN-THEORIES.md` items 1 and 10.
Guardrails preserved: island transparency intended (never budgeted),
gradient = do now, reading typography untouched, answers hidden,
8 themes, 60-144Hz native-driver motion degrading on weak devices,
hooks unconditional, i18n/accessibility.

## 1. Orçamento de ênfase

Audit of hub screens (vivid gradient surfaces co-rendering):

| Hub                  | Before                                                       | After                                               |
| -------------------- | ------------------------------------------------------------ | --------------------------------------------------- |
| Início               | hero + every due-flashcard carousel card vivid               | hero vivid; carousel demotes to neutral + area tint |
| Estudar              | hero + Matérias + Revisão rápida vivid (FeatureCard default) | hero vivid; both compact                            |
| Matérias             | 1 vivid subject                                              | unchanged (the screen's hero)                       |
| Praticar             | daily hero + compact modes                                   | unchanged                                           |
| Progresso            | Desempenho hero + compact                                    | unchanged                                           |
| IA                   | 2 vivid actions, no hero                                     | first action vivid, rest compact                    |
| Configurações/Perfis | none / active profile area card                              | unchanged (claims slot)                             |
| Expanded flashcard   | top card + pile peeks all gradient                           | top vivid; peeks neutral + tint                     |

Mechanism (shared components only, no per-screen bookkeeping):

- `EmphasisBudgetProvider` mounted by `Screen` (one per surface;
  expanded flashcard mounts a fresh one as its own screen).
- `HeroCard` / vivid `FeatureCard` / area `Card` / bare
  `GradientSurface` claim the slot (hero > feature > surface, then
  mount order — `components/emphasis-logic.ts`). Losers demote:
  FeatureCard renders compact; HeroCard/GradientSurface render
  neutral surface + area-accent tint wash + hairline, neutral text
  tokens, no decoration. `emphasis="supporting"` never claims.
- `FeatureCard` default variant is now `compact`: vivid is opt-in,
  so a new card cannot silently spend the budget.
- Type: hub content in 3 tiers (hero / content section+card / meta)
  and 3 contrast levels (primary, muted, accent). Shared outliers
  (vivid title 19, label 14 in section header/list value/hero
  eyebrow+badge) moved onto `typeRoles` tiers.
- Guard: `components/emphasis.test.ts` (claim logic, hub
  compositions, source audit of vivid opt-ins + direct
  GradientSurface sites, demoted AA contrast in all 8 themes).

## 10. Motion tokens + frequency rule

- Theme `motion.intent`: press 100ms / selection 180 / card 300 /
  celebration 520 / feedback 300 / shake 250 / flip 320 /
  entrance 300 / transition 320 / ambient 1600, each with curve,
  spring, frequency (repeated/occasional/rare), max scale
  deviation, reduced-motion variant, haptic token.
- Frequency rule: repeated = subtle (≤3% squash — island/chip/
  option pops and the correct-answer bounce were toned down to
  token amplitude; drawn check + glow carry the celebration),
  rare = expressive (milestone celebration only).
- Reduced-motion variant per animation: press→opacity-only,
  selection/card/flip/transition→crossfade, entrance→fade,
  feedback/celebration→static seal, shake→static warning border,
  ambient→static. Expanded-flashcard flip now crossfades instead
  of hard-swapping; FeedbackPulse wrong shows the border overlay.
- 4-token haptic palette: tap / select / success / warning
  (`motion.haptic`); legacy names map in, "error" retires to
  warning. No other buzz exists.
- Migrated main animations to tokens: press, entrance, feedback,
  float, flip-in, drawn check, glow sweep, morph pill, question
  swap, milestone banner, island pop/indicator/Now-Bar pulse,
  chip pop, progress bar, option select/correct/wrong/reveal,
  expanded-flashcard entrance/throw/return/spring-back/flip.
  No hardcoded duration/spring remains in app/src tsx (screen/tab
  transitions keep their named transition tokens).
- Guards: motion-logic tests (bands, frequency, variants,
  palette) + theme test intent assertions.

## Honest limits

Not device-verified: demoted carousel/hero look, subtler pops,
crossfade flip and the static-border shake need Gabriel's eye on
the S24+ (and a 60Hz/low-end check). Claim registration is a
layout effect (pre-paint); a hero mounting after a vivid feature
card steals the slot and the feature demotes in the same commit.
