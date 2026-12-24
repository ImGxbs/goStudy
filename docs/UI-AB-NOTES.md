# UI A+B — Cor e ritmo + Sessão viva (2026-12-23)

Gabriel chose "A+B juntos" from `UI-IMPROVEMENT-PROPOSALS.md`.
Implemented in parallel slices (A shared components/hubs, B session/island),
integrated and verified. Expo Go until next-version MVP; no APK.

## A. Cor e ritmo
- Compact cards, SectionHeader and ListRow tint badge/icon/meta with
  `area.accent` (wash + hairline, no new gradient — budget intact, AA
  verified in all 8 themes).
- Spacing hierarchy: neutral Card padding 16 (hero 24), section gap 32,
  header glued to content (8), screen margin 16.
- Navigation grouped in 56dp ListRows (Configurações fully converted;
  Estudar nav rows grouped); subtitle XOR meta on compact cards.
- Chip diet: question meta is one caption line (subject · topic · origin ·
  difficulty dot + word, never color alone) in stem, bank, solve panel,
  practice, runners, ENEM mock, error notebook; statistics are big-number
  StatTiles with tabular numbers.
- Deep-section headers: title = section, back integrated in title row,
  no hub subtitle (Praticar 25 sections, Estudar, Progresso,
  Configurações, IA, Perfis).
- Icon registry (meaning, outline/filled, 18/22/28, conflict test),
  typographic roles (section 17/800, card 15/700, meta 12/600).
- Lesson rows: reserved 16:9 thumb + progress strip + tinted fallback,
  meta caption line.
- Static exact-geometry hub/section skeletons; inline Notice + retry in
  hubs; informational Notice demoted to caption; Alert only destructive
  in converted areas.

## B. Sessão viva (detail: `SESSAO-VIVA.md`)
- Correct celebrates more than error punishes: drawn check, bounce, green
  glow sweep, progress spring with luminous head, success haptic; error =
  damped shake, soft amber, correct pulses once, warning haptic.
- Verify→Continue one morphing pill, tappable same frame; question swap
  exit rotation / enter stagger ≤4; progress + pill persist.
- Universal press token (cards .97, pills .94, hero .985), elastic
  rebound, glass glow following finger; reduced motion collapses,
  low-end timing/no glow; native-driver interruptible 60–144Hz.
- Island morphing indicator (spring + jelly, 8px fade-through), adaptive
  area tint behind glass (transparency preserved, never opaque).
  Timed session (Simulado/Desafie-se) morphs island into Now Bar
  (live dot, label, tabular timer, progress, pause/resume; pause freezes
  clock and locks answers), back to 4 tabs after.
- Progress 3 layers: micro session bar, meso today ring (Home),
  macro module % (Progresso, lesson fraction).
- Result skill delta (Começando/Firmando/Dominado), per-area hits,
  automatic next step, "Revisar o que errou" CTA; celebration only at
  milestones, contained and dismissible; skeleton only after ~250ms.
- Feedback sound setting persisted, off by default, 4 earcons + silent
  logic ready; playback module not yet bundled (no expo-audio in Expo Go
  bundle — honest limit, setting is inert until audio pass).

## Preserved
Island transparency (intended Liquid Glass), gradient budget, question
reading typography, answers hidden pre-attempt (feedback only after
recorded attempt; simulado/placement pass none), zero marking, 4 tabs,
8 authentic themes, refresh-rate animations degrading on weak devices,
reduced motion, hooks unconditional (guard green), i18n pt-BR/en-US,
accessibility/font scale.

## Verification
Typecheck 8/8, lint 8/8. Tests: mobile 802+1 skipped, core 81, db 60,
ai 74+1 skipped, discovery 100, theme 28, i18n 6, profile 37 —
**1188 passing + 2 skipped** (profile Argon2 flake under parallel load,
green isolated, known). Expo export Android: see delivery report.

## Honest limits
Nothing device-verified yet (motion feel, Now Bar, spacing 32/margin 16,
compact subtitle 12/600 need Gabriel's eye on S24+). Sound inert until
audio module. Now Bar pause not preserved across quit/resume. Adaptive
tint is per-area, not pixel sampling. Lesson thumbs remote with fallback
(data-saver gating is a follow-up). Non-destructive Alert remains in some
deep sections.
