# Home layout — Gabriel's approved reference (2026-12-23)

Gabriel approved a reference Home mockup ("Gostei desse layout",
`workspace/user/files/1798046851515_0_psha.jpeg`). This pass adapts
it to real goStudy data and rules; nothing is sample data.

## Reference → app mapping

| Reference | goStudy |
| --- | --- |
| "Bom dia, Ana" | Time-of-day greeting + profile first name (`home-layout-logic.greetingPeriod/firstName`), pt-BR/en-US |
| "Vamos continuar de onde parou?" | Home headline when a continue/resume entry exists; "Vamos começar?" otherwise |
| Flame "12 dias" chip | Real study streak chip in the header (hidden at zero — no fake streak) |
| Gradient hero "Continuar Funções", module chip, "Faltam 3 questões…", progress bar + %, white pill CTA | The one emphasis-budget hero: eyebrow = subject · module, title = "Continuar {module}", subtitle = next lesson + honest near-milestone headline when it targets this module, progress = module lessons % + x/y, CTA "Continuar agora", 1 tap opens the player |
| "5 de 7 dias" card with week dots + weekly goal % | Flexible consistency (plan-kept days, rest counts) with Mon–Sun dots from `WeeklyConsistency.days` |
| "3h20min tempo de estudo", goal bar "Meta: 6h" | Real week study minutes; goal derived from the student's daily-goal minutes × planned days (never a fixed invented 6h) |
| "Continue aprendendo" rows: tinted icon, module, subject · x de y aulas, progress ring % | In-progress subjects first (recently opened, then furthest), then not-started; tap opens the subject's lessons anchored at the current lesson |
| "Disciplinas" 4 tinted tiles | Up to 4 subject tiles, same ordering, tap-to-lessons (zero marking) |
| Bottom island Início/Trilhas/Salvos/Perfil | Kept goStudy's 4 tabs Início/Estudar/Praticar/Progresso; island transparency intended |

## Preserved rules

- One gradient hero (emphasis budget); stat cards/rows/tiles are
  neutral + area tint.
- Featured never empty: first use keeps goal onboarding + hero;
  Primeira vitória session 1 keeps its single hero (new sections
  suppressed until the win); seeded/due flashcards stay featured
  below the new sections; daily questions, agenda and retention
  surfaces remain.
- The daily-goal strip was replaced by the two stat cards to avoid
  duplicating the same numbers; goal editing stays in Progresso.
- Themes (8, authentic), i18n parity, accessibility labels,
  large-font wrapping, refresh-rate press/entrance motion with
  reduced-motion and low-end degradation, hooks unconditional.

## Files

- `apps/mobile/src/home/home-layout-logic.ts` (+ tests): greeting,
  first name, study-time split, week-dot states, continue/tile
  ordering and empty states.
- `apps/mobile/src/components/home-layout-sections.tsx`: stat
  cards, continue rows with dotted progress ring, subject tiles.
- `apps/mobile/src/components/screen.tsx`: optional `eyebrow` and
  `headerChip` (other screens unchanged).
- `apps/mobile/app/(tabs)/index.tsx`: wiring, hero adaptation.
