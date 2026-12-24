# UI improvement proposals — 2026-12-23

**Status: PROPOSAL ONLY.** Gabriel chose "Pesquisa e propõe melhorias de
interface" after confirming everything works (external ETEC user testing,
Expo Go until next-version MVP). Nothing implemented or authorized.
Four parallel research passes: reference apps (Duolingo/Khan/Descomplica/
Gran/Spotify/One UI 7-8/iOS Liquid Glass), internal screen-by-screen code
critique, accessibility/low-end, delight/motion/haptics/sound.

Consensus: goStudy already speaks the two dominant 2025–2026 languages
(Liquid Glass, Material 3 Expressive) and the visual audit made everything
legible. The remaining gains are **differentiation, rhythm, session feel
and calm** — not another redesign. Expressiveness belongs on the 1–2 main
actions per screen (validates the gradient budget).

Sketches: `~/workspace/imagine_media/ui-improvement-a-cor-e-ritmo.webp`,
`ui-improvement-b-sessao-viva.webp`, `ui-improvement-c-modo-calmo.webp`.

## What NOT to change

- Floating island transparency over content — intended Liquid Glass
  (Gabriel corrected this explicitly 2026-12-23); tint may adapt, the
  glass stays.
- Gradient = "do now" budget (≤4 vivid/hub, hero first).
- Question reading typography 16–18sp on neutral card; answers hidden
  pre-attempt; automation-first zero marking; 4 tabs; 8 themes
  appearance-only; refresh-rate-adaptive interruptible animation;
  guilt-free (no lives/paywall/leagues/mascot/loot).

---

# Ranked directions

## A. Cor e ritmo — differentiation in shared components ⭐ recommended first
**Impact: high · Effort: S (one pass, shared components)**

Internal critique: after the visual audit everything is legible but
everything looks alike. Compact cards ignore their `area` color (~19
identical charcoal cards in Praticar Ferramentas, 10 in Configurações);
spacing rhythm is flat (24+24dp double padding, uniform 16dp gaps);
chips became the default for everything (270 uses); deep sections stack
a triple header (~120dp before content says where you are).

Concrete scope:
1. Tint compact card badge/icon/meta with `area.accent` (no gradient,
   budget intact); same for SectionHeader/ListRow badges.
2. Spacing hierarchy: neutral Card padding 16 (hero keeps 24), section
   gap 32, header glued to its content (8). More usable width, grouping
   by proximity.
3. List density: navigation = grouped ListRow 56dp, compact card only
   where live meta exists; subtitle XOR meta, never both.
4. Chip diet: chip only for selectable filter/state; question meta
   becomes one caption line (`Matemática · Funções · COTIL 2018` +
   difficulty dot); statistics become big-number tiles.
5. Deep-section header: title = section name, no hub subtitle, back
   integrated in the title row. One more content row above the fold.
6. Icon registry (icon → meaning, outline default, filled = active,
   sizes 18/22/28, test barring conflicting reuse); typographic roles
   (section 17/800, card title 15/700, meta 12/600) + tabular numbers
   in stats/timers; lesson rows with 16:9 thumb + progress bar.
7. Loading/error consistency: skeleton per hub/section (static, exact
   geometry), inline Notice + retry, native Alert only for destructive
   confirmation; demote informational Notice to caption.

## B. Sessão viva — feedback, press and the morphing island
**Impact: high · Effort: S–M**

The most repeated moment in the app is answering. Reference + motion
research converge: correct celebrates more than error punishes, every
animation interruptible, haptics paired and rare.

Concrete scope:
1. Correct/error choreography in 3 channels: select = scale spring +
   subject-gradient border + selection haptic; correct = stroke-drawn
   check, short bounce, green glow sweep, progress bar spring with
   luminous head, success haptic; error = damped shake, soft amber,
   correct alternative pulses once, warning haptic (never harsh error).
   Verify→Continue is one morphing pill; next tap never waits.
2. Universal press token: cards 0.97, pills 0.94, glass tiles glow
   following the finger (fast up, slow down, freeze on release),
   elastic rebound. One token, whole app feels alive.
3. Island morphing indicator: pill slides with spring + jelly stretch,
   content fade-through with 8px shared-axis shift; during
   simulado/focus the island morphs into a Now-Bar pill (timer +
   progress + pause), back to 4 tabs after. Adaptive tint when a
   gradient card passes behind (iOS 26.1 lesson), glass only on
   navigation, never on content.
4. Progress in 3 layers, fixed places: micro = session bar, meso =
   today ring on Home, macro = module/track % in Progresso. Session
   result sheet shows skill delta ("Matemática: Firmando → Dominado"),
   per-area hits, one CTA "Revisar o que errou".
5. Between questions: answered card exits with slight rotation, next
   enters with ≤4-item stagger, progress bar + action pill persist.
   Mastery states named in pt-BR (Começando/Firmando/Dominado) +
   automatic "Próximo passo" card; incidence chip on modules
   ("Cai muito no ETEC") without expert filters.
6. Optional feedback sound (off by default, 4 earcons, respects
   silent mode); celebration only at milestones/records, contained,
   skippable. Skeleton only after ~250ms, static on weak devices.

## C. Modo calmo + leitura ajustável — accessibility as preset
**Impact: high for TDAH/TEA/low-end · Effort: M**

TDAH+TEA = 58% of ENEM specialized attendance (+191% 2022→2025);
predictability and low stimulus are the core cognitive-accessibility
ask. Foundation already strong (AA matrix, ≥48dp, labels).

Concrete scope:
1. One "Modo calmo" switch (offered in onboarding without clinical
   language): solid desaturated colors, no decorative shapes/blur
   (reuses low-end degradation path), opaque island by user choice,
   no decorative motion/carousel/shimmer/confetti, one highlight per
   screen via border/weight, streak/badges hideable, literal labels,
   progress always explicit text. A layer over the 8 themes, not a 9th.
2. Reading text presets (Padrão/Grande/Muito grande) + comfortable
   spacing toggle (line-height ~1.5, paragraph/letter spacing), live
   preview on a sample question; audit layouts at 200% font.
3. Color independence: meaning never by color alone (✓/✗ + text,
   "Continuar" seal, % beside bars); grayscale screenshot regression
   test per key screen.
4. Wait explained with offline exit: instant press feedback <100ms,
   no indicator <1s, static skeleton for full screen, local spinner +
   text for one block, %/MB + cancel for downloads, timeout ~8–10s
   with honest message + offline action; stale content stays visible;
   reserved image aspect ratios.
5. Offline scoped, not global banner: indicator where it affects the
   task, "Disponível offline" seal, MB cost before spending data,
   data-saver preference. Focus ring ≥3:1 never hidden behind island;
   status announcements via live region. Hideable simulado clock +
   configurable extra time (+60min like ENEM); gesture alternatives
   for everything essential.

## Later / bigger

- Bento only where size = importance (Home/Progresso), linear calm in
  Praticar/question; horizontal rails with peek, capped, no infinite feed.
- Visual trail inside module (nodes done/current) with jump shortcut and
  weak-review — never hard-locked, choice preserved.
- Shared-element feel in 2 hero flows only (subject card → module hero;
  Home flashcard → center card, joining the existing card stack).
- Android widget "Continuar + anel do dia" (native shell is APK work).
- Canvas in 3 near-black steps + subject color flooding only the module
  header, fading to black (Spotify pattern), formalized across themes.

## Explicitly reject

Duolingo energy/hearts/paywall mid-lesson, passive-aggressive mascot,
leagues, locked trail without choice; Khan badge inflation and complex
tree; Descomplica/Gran manual personalization and expert filters;
Spotify feed density/infinite discovery/tiny type; glass over content,
transparency without tint over busy backgrounds, controls that move on
their own; dyslexia-font marketing; shimmer/particles on weak devices.

## Recommendation

**A first** (shared components, transforms every hub, lowest risk),
**B next** (session feel Gabriel will see in video), **C** as the
accessibility front (can merge with Brasil real). A+B together are one
coherent "interface viva e legível" pass; C is a preset layer that can
land independently. Gabriel may merge the best parts, as with the
question-bank options.

Options to present: Cor e ritmo (A) · Sessão viva (B) · Modo calmo (C) ·
A+B juntos.
