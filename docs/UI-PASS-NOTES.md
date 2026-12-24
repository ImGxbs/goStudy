# UI/UX + Accessibility Pass — Notes

Status: **implemented; verification green in build environment;
device verification pending on Galaxy S24+.** Presentation/flow only:
no functionality, data model, schema, `.studyprofile` format, or
logic changes. Every existing flow remains reachable. Requested by
Gabriel on 2026-12-21 ("the UI deserves major attention") and pulled
forward to before Stage 8; the final post-roadmap polish pass still
remains (see ROADMAP).

## Reference direction (user-provided)

1. **Samsung One UI "Home Up"**: black background, large rounded
   colorful cards in a 2-column grid, icon top-left, bold white
   title, muted subtitle lines, generous padding/radius.
2. **Floating pill "island" bottom menu**: detached from screen
   edges, rounded-full dark surface, icon tabs with a highlighted
   selected pill segment.

Applied as: per-area accent tokens (`theme.areas.home/study/
practice/planning/settings/ai` — deep container, white title, muted
subtitle, accent icon, all WCAG AA ≥ 4.5:1, unit-tested), the
`FeatureCard` component, and a custom island tab bar (icon + visible
label per tab, selected = filled pill + filled icon + accessibility
state). Fixed 5-tab hierarchy and all routes unchanged.

## Design system changes

- New dependency: `@expo/vector-icons` 15.1.1 (MaterialCommunityIcons,
  Expo Go compatible) — the only new dependency.
- Theme tokens extended: primary/secondary/success/warning/error
  containers + on-container pairs, surfaceVariant, per-area accents,
  black background. Contrast pairs unit-tested (AA).
- Components rebuilt/added in `apps/mobile/src/components/`:
  `Icon`, `AppButton` (primary/tonal/secondary/danger/ghost, icon,
  busy spinner), `Chip` (selected = filled + check + state),
  `Segmented`, `TextField` (visible label, helper/error live region,
  icon), `Card` (pressable, area background), `FeatureCard`,
  `EmptyState` (icon badge + CTA), `ListRow` (icon badge, subtitle,
  chevron), `SectionHeader` (icon + action), `ProgressBar`
  (progressbar role), `Screen` (keyboard-safe, island-clearing
  bottom padding, extended FAB), `IslandTabBar`.
- ESLint `jsx-no-literals` allowlist extended with icon names,
  variants, and accessibility roles (identifiers, not UI text); the
  no-hardcoded-strings rule itself is unchanged and green.

## Per-screen improvements

- **Home (Início)**: greeting with active profile, "Today" card
  (due-flashcard chip + review CTA, minutes/agenda chips, goal
  progress bar), 2-column colorful area-card grid (Study, Practice,
  Planning, AI, Profiles, Settings) with real counts, preferences
  summary rows with icons.
- **Study**: study-area hero card with prominent search, favorites
  segmented filter, FAB "add subject", subjects as colorful Home Up
  cards (favorite star, count chips, selected chip, secondary
  actions behind show-more), indented topic tree with icons, lesson
  cards (kind icon, YouTube/completed/favorite/tag chips, primary
  Open), playlists/notes/tags grouped with icon headers, guided
  forms, empty states with icon + CTA, destructive confirms.
- **Practice**: 2×2 colorful quick-action cards (flashcards due,
  question bank, exams, AI), stats chips + accuracy bar; question
  bank with type/difficulty chips and most-missed indicator; solve
  flow focused card with large selectable answer rows, feedback
  banners (icon + text), gabarito card; exams with progress/timer
  chips, navigation chips, score hero card; flashcards large review
  card, 2×2 grade grid (color + label + interval).
- **Planning**: Pomodoro hero card (big timer, phase chips, progress
  bar, cycle dots), agenda day/week with status chips, tasks with
  priority/due chips, goals with progress bars, planned-vs-studied
  bars, FAB new task, reminder permission status.
- **AI generation**: step-grouped flow (what → content → generate),
  privacy card always visible, preview selectable cards with
  duplicate/invalid warnings, save-selected primary.
- **Settings**: grouped colorful area cards, selected = check badge,
  font-size live preview.
- **Profiles**: create hero card, active profile highlighted with
  success chip, export/import grouped with clear hierarchy,
  merge (primary choice card) vs replace (danger choice card +
  warning), destructive confirms. Import/export logic untouched.

## Accessibility measures

- Touch targets ≥48dp (buttons 52dp, tabs 56dp, chips 48dp when
  interactive, rows ≥56dp).
- Icons always paired with text labels; selected/correct/due states
  use icon + text + accessibilityState, never color alone.
- WCAG AA contrast for text pairs incl. area cards (unit-tested).
- Font-scale setting respected everywhere; layouts use flexible
  containers (verify at 1.3× + OS scaling on device).
- Roles/labels/hints on interactive elements; error/helper text via
  live regions; progress bars expose value to assistive tech.
- Destructive actions: danger styling + confirmation; primary
  action visually dominant per screen; busy spinners on async work.

## Verification (real)

- Typecheck green 7/7 packages; lint green 7/7 (incl.
  no-hardcoded-strings); **162 tests green** (all pre-existing tests
  still passing; theme contrast tests extended).
- `expo config`: SDK 58.0.0, `app.studyplatform`, minSdk 29.
- `expo export --platform android`: succeeded (4.8 MB Hermes bundle).
- Self-review: zero hardcoded hex colors in app/components.
- pnpm 9.15.4 via npx; lockfile regenerated in /tmp and copied back
  (known EPERM chown quirk), frozen install.

## Limits / known gaps

- Not yet device-verified (checklist below).
- Hub quick actions (Practice/Planning FAB) trigger flows below the
  fold without scrolling — `Screen` has no scroll-anchor API yet.
- Some chip labels carry full sentences and wrap; shorter labels
  would need more i18n keys (suggestions recorded by screen groups).
- Tab labels at 1.3× font scale + large OS scaling may truncate to
  one line in the island (accessibility label remains full).
- Stage 2 import/export device retest still deferred by user.

## Device checklist (Galaxy S24+, Expo Go) — before/after focus

1. Island tab bar: floating pill, icons + labels, selected segment
   highlighted; all 5 tabs reachable one-handed.
2. Home: greeting, Today card, colorful 2-column area grid; tap each
   card lands in the right area; due-flashcard CTA works.
3. Study: search prominent, subject cards colorful, FAB adds subject,
   lesson Open/favorite/complete obvious, delete asks confirmation.
4. Practice: quick-action cards, solve a question (selected answer
   clear, feedback banner), exam progress/timer, flashcard review
   grade grid readable.
5. Planning: Pomodoro hero timer readable at arm's length, agenda
   status chips, goal progress bars, FAB new task.
6. AI: step flow clear, preview select/edit/save obvious.
7. Settings: font extra-large — nothing clips, island labels still
   readable; switch English, parity holds.
8. Profiles: active profile obvious, merge vs replace choice clear.
9. Overall: primary action obvious on every screen; nothing requires
   guessing; contrast comfortable in a dark room and daylight.

---

# UI pass 2 — Home shortcuts + per-tab card hubs (2026-12-21)

Gabriel's device feedback after pass 1: Home should contain only
shortcut cards to functionalities (not the tabs/areas) plus one
featured recommendation that changes each time the app opens; each
tab's functionalities should be cards so nothing requires scrolling
to find. Presentation/navigation only — no functionality, data,
schema, or `.studyprofile` changes. Shared mechanism:
`src/components/hub.tsx` (`useSectionParam`, `SectionBack`,
`CardRow`); a tab with no `section` route param renders its card
hub, with a param it renders only that functionality plus a back
bar. Home shortcuts deep-link with the same param.

## Home

Minimal greeting, ONE large featured card, then a 2-column grid of
12 functionality shortcuts (review flashcards, new mock exam,
generate with AI, Pomodoro, my subjects, search content, today's
agenda, new task, goals, question bank, notes, profiles/backup)
with area colors, icons, and real-count subtitles. No area/tab
cards, no dashboard blocks. No-profile empty state preserved.

Featured rotation rule: candidates are flashcards, Pomodoro, AI,
exam, subjects, agenda, goals, search. Context priorities (no
subjects yet, flashcards due, agenda today) are interleaved into
every other slot; the pick is `launchCount % candidates.length`,
so it provably changes on every cold start. Launch count persists
device-locally in `schema_meta` (`home_launch_count`, never
exported), increments once per runtime, and the pick is frozen for
the launch. Pure logic + tests in `src/services/home-logic.ts`.

## Per-tab card hubs

- **Study** (`subjects, search, playlists, notes, tags`):
  categories and lessons live inside subjects (category selection
  feeds subject creation); FAB add-subject in the subjects view.
- **Practice** (`flashcards, bank, exams, stats`) + AI card:
  creation/review entry points remain inside each section; stats is
  its own view.
- **Planning** (`timer, agenda, tasks, goals, sessions,
  reminders`): sessions groups history, manual session, and
  planned-vs-studied by subject; FAB new task in tasks/agenda.
- **Settings** (`language, theme, font, profile, ai`): each card
  opens only that setting; persistence untouched.

## Verification (pass 2)

Typecheck 7/7, lint 7/7, **174 tests green** (12 new home-logic
rotation tests), `expo config` SDK 58.0.0, `expo export
--platform android` succeeded.

## Limits (pass 2)

- Not yet device-verified.
- Leaving a section unmounts it: in-progress local UI state (open
  form, review session) resets on return; persisted data is
  unaffected.
- Cross-section selections in Study (playlist→add lesson,
  lesson→tag, subject→new note) require visiting sections in order;
  preserved from pass 1, worth device-checking.
- Old `dashboard.*` i18n keys are now unused (kept for now).

## Device checklist (pass 2)

1. Open the app several times: featured card changes each cold
   start; tapping it lands in that functionality.
2. Home has only shortcuts; each of the 12 lands directly in the
   right functionality (not just the tab).
3. Every tab opens as a card hub — no scrolling to find a
   functionality; back bar returns to the hub.
4. Study cross-section paths; Practice create/review inside
   sections; Planning timer/agenda/task edit; Settings each card.
5. Font extra-large + English: hubs remain readable, parity holds.


---

# Base style from approved Praticar mockup (2026-12-22)

Gabriel approved the mockup image's visual characterization —
colors and effects — and directed adopting it as the base UI.
Presentation only: no functionality, data, schema, format, route,
or hierarchy changes. The defined five-button Praticar redesign
(Questões do dia / Fixação / Revisar conteúdos / Desafie-se /
Simulado) was **not** implemented here; existing Practice hub cards
were only restyled to the mockup palette. Stage 8 and Refinement
implementation remain unauthorized.

## Palette / gradient system

Black background, charcoal neutral surfaces, vivid saturated
diagonal area gradients: home `#075985→#1E3A8A`, study
`#047857→#065F46`, practice `#BE185D→#831843`, planning
`#C2410C→#7C2D12`, settings `#0F766E→#134E4A`, AI
`#6D28D9→#4C1D95`. White titles and soft tinted subtitles are
unit-tested at WCAG AA (≥4.5:1) on **both** stops of every
gradient, plus white CTA and vivid-violet island-selected pairs.
New tokens: area `gradient`/`glassSurface`/`glassBorder`/
`decorative`, color `glass*`/`cta*`/`island*`/`badge*`, shape
`extraLarge`, and effect opacities. Gradients render with
`expo-linear-gradient` ~58.0.1 (resolved 58.0.4; included in Expo
Go on SDK 58) — the only new dependency, justified because native
gradients cannot be approximated with flat token colors.

## Components changed

- New `GradientSurface` (gradient + translucent circles +
  oversized bleeding icon, no blur), `GlassIconTile`, and
  `HeroCard` (badge + white pill CTA).
- `FeatureCard` rebuilt to the mockup: glass tile, title/subtitle
  anchored low, decorative icon, extra-large radius.
- `Card` is area-aware: legacy area-container backgrounds resolve
  to that area's gradient; neutral cards are charcoal with hairline
  border and extra-large radius.
- `AppButton` gains white `cta` variant; primary is vivid violet;
  island tab bar selected segment is vivid violet with white
  icon/label and target icon for Praticar; screen headers are
  larger/bolder; chips, list rows, empty states, section headers,
  text fields, progress bars, segmented selection, and hub back
  pill aligned to the same tokens.

## Screens restyled

Home (featured recommendation is now a mockup-style hero with
white pill CTA; shortcut grid uses gradient cards), Study hub and
sections, Practice hub and learning sections, Planning hub/timer/
agenda/goals, Settings hub and sections, AI generation and AI
settings, discovery/catalog/module/suggestion cards, and Profiles.
Section hero icons sit in glass tiles. Existing flows, labels, and
answer-hiding behavior are untouched.

## Accessibility / performance

AA contrast tested on both gradient stops; targets remain ≥48dp
(cards ≥176dp, hero ≥248dp, tabs 60dp, buttons 56dp); icons always
paired with text; selected state uses filled segment/icon +
accessibility state; font scale still flows through typography
tokens and flexible containers. Decorative layers are two plain
circles and one icon per card — no blur — to avoid scroll jank.

## Verification

Typecheck 8/8, lint 8/8 (no-hardcoded-strings green; `cta` added
to the identifier allowlist), **255 tests green** (theme contrast
extended to both gradient stops, CTA, and island pairs).
`expo config` reports SDK 58.0.0 / `app.studyplatform` / minSdk 29;
`expo export --platform android` succeeded (5.3 MB Hermes bundle).
Lockfile regenerated in /tmp and copied back (known EPERM chown
quirk); frozen install linked `expo-linear-gradient` 58.0.4 before
the known final-metadata EPERM.

## Limits

Not yet device-verified. Long titles/subtitles at 1.3× in-app font
scale plus large OS scaling still need the S24+ check below;
decorative icons sit behind text but are translucent and cropped.
The mockup's streak badge is supported by `HeroCard` but no streak
feature was invented for this presentation pass.

## Device checklist (Galaxy S24+, Expo Go)

1. Home: hero matches mockup language (gradient, glass tile,
   white pill CTA, bleeding icon); shortcut grid vivid and even.
2. Every tab hub: gradient cards, no scrolling to find functions,
   island selected segment vivid violet with readable label.
3. Study/Practice/Planning/Settings/AI/Profiles sections: hero
   cards and glass tiles consistent; primary action obvious.
4. Font extra-large + English: no clipping in cards/island.
5. Scroll hubs and long lists: no visible jank from gradients.
6. Daylight and dark room: white/muted text on gradients readable.

## Animation pass (2026-12-22)

Fluid/satisfying motion from One UI + Material 3 + Duolingo bases
(see THEMING.md "Motion system" for curves, durations, springs,
and where each animation applies). Built-in Animated, native
driver, transform/opacity only; `expo-haptics` 58.0.8 added.
Reduced motion honors the system setting plus in-app toggles
(Settings → Movimento e vibração; session-only in this pass).
Native alerts keep system entrances. No functionality, data,
schema, format, or Praticar-mode changes.

Verification: typecheck 8/8, lint 8/8, **259 tests green**
(255 + 3 motion-logic + 1 theme motion-token test). `expo config`
SDK 58.0.0 / `app.studyplatform`; `expo export --platform android`
succeeded. Lockfile regenerated in /tmp (known EPERM), frozen
install linked `expo-haptics` before the final-metadata EPERM.

Limits: not device-verified yet; 60fps claim rests on native-driver
transform/opacity design, to confirm on the S24+ checklist below.
Entrance cascade uses mount order capped at 8; very long lists
animate only the first screenful. Motion/haptics toggles reset on
app restart in this pass.

Device checklist (Galaxy S24+, Expo Go):

1. Press cards/buttons/chips: instant depth collapse, spring back;
   island indicator slides between tabs, icon pops, light haptic.
2. Home/hubs: cards cascade in; hero scales in; hub→section slides
   forward, back reverses; tab switch moves laterally.
3. Answer a question right (bounce + success haptic) and wrong
   (gentle shake + error haptic); flip a flashcard; Pomodoro phase
   change pulses; progress bars glide.
4. Add/complete a module: preparing chip pulses per phase, ready
   message pops; empty state icon floats gently.
5. Settings → Movimento e vibração: reduce animations on (travel
   gone, still responsive), haptics off; also test with Android
   remove-animations accessibility setting.
6. Scroll long lists (questions/flashcards): no jank; font
   extra-large + English: no clipping from animated transforms.

## White-flash fix (2026-12-22)

Gabriel device-tested the animation pass ("ficou bom") and reported
a white blink when moving between screens. Root cause: the app
never provided a React Navigation theme, so the navigators painted
their own scene/container backgrounds from the light DefaultTheme
(background rgb(242,242,242), card white). Every screen itself was
black, but tab "shift" transitions, stack slide_from_right, and
first mounts revealed that light layer underneath. The hub→section
fade also started from full transparency over it.

Fixes, layer by layer (presentation only):

- Root layout provides a navigation ThemeProvider (DarkTheme mapped
  onto the app theme: background/card/text/border/primary/
  notification) around the Stack, plus a black root View and a
  black SafeAreaProvider style painted before stored settings
  resolve.
- Stack screenOptions keep the black contentStyle and now also pin
  headerStyle/headerTintColor, statusBarStyle,
  statusBarBackgroundColor, and navigationBarColor.
- Tabs screenOptions pin sceneStyle and tabBarStyle (incl. border
  and elevation) to the app background, so the shift animation
  crossfades/moves scenes over black.
- Screen shell: SafeArea, KeyboardAvoidingView, ScrollView, and
  its content container all paint the app background explicitly;
  the hub↔section transition crossfades from an opacity floor
  (0.35) instead of full transparency (One UI overlap).
- Segmented chip row ScrollView paints the app background; image
  frames/placeholders already used surfaceVariant (audited, no
  default-white surfaces, no modals/WebViews in the app).
- app.json: backgroundColor, splash backgroundColor, adaptive-icon
  backgroundColor, androidStatusBar, and androidNavigationBar all
  black with light-content bars; userInterfaceStyle stays dark.
  expo-system-ui was not added: it is not installed, and the root
  view + navigation theme + app.json cover the window background
  without a new dependency (in Expo Go the host window is Expo
  Go's own, so the JS layers above are what matter there).
  expo-status-bar on SDK 58 (edge-to-edge) no longer accepts
  backgroundColor/translucent props, so the bar style is set and
  its background comes from the black root view / app.json.

Verification: typecheck 8/8, lint 8/8, 259 tests green.
`expo config` SDK 58.0.0 / `app.studyplatform` with the dark
backgrounds resolved; `expo export --platform android` succeeded
(5.3 MB Hermes bundle). Package regenerated as
`study-platform-ui-pass.zip`.

Device checklist (Galaxy S24+, Expo Go): switch every tab back and
forth (incl. first visit to each), hub→section and back in each
tab, Home shortcut deep-links, push/pop to AI and Profiles, cold
start from Expo Go — no white frame anywhere; status/navigation
bars stay dark throughout.

## Smooth screen transitions (2026-12-22)

Gabriel device-tested the white-flash fix and reported the remaining
problem: "a transição seca de uma tela para outra" (the dry/abrupt
cut between screens). Presentation only; no functionality, data,
schema, or format changes.

What was dry, per path, and the fix:

- **Tab switches** used React Navigation's stock `shift` preset:
  150ms ease-in-out, both scenes fading fully, so mid-transition
  both were half-transparent over black (an alpha dip) with a 50dp
  slide. Now a custom `sceneStyleInterpolator` + `transitionSpec`
  (verified against the installed expo-router 58 bottom-tabs code):
  320ms One UI curve, overlapping crossfade whose opacity ranges
  keep combined alpha near 1 throughout (unit-tested no-dip
  property in `motion-logic`), short 30dp direction-aware slide
  (shared-axis X by tab order), subtle 0.985 scale for depth. The
  previous scene stays attached underneath; rapid tapping retargets
  the same animated values (interruptible, never queues).
- **Hub <-> section** swapped the `section` param immediately, so
  the outgoing section unmounted in the same commit (no overlap
  possible), the title/subtitle swapped instantly outside the
  animated area, and the card stagger cascade replayed on top of
  the surface transition (double motion). Now two-phase
  (`useSectionParam` + ephemeral `sectionExit` UI state): the
  outgoing surface dims to 0.25 opacity, slides 18dp in the travel
  direction and scales to 0.992 over 130ms accelerate-out; then the
  param swaps and the incoming surface settles from that same
  opacity floor, 40dp direction-aware offset and 0.985 scale over
  340ms One UI curve. Title/subtitle/content move as one surface.
  Card cascade is suppressed during section transitions and
  deep-link arrivals (`EntranceCascadeProvider`), kept for a hub's
  first arrival. Rapid taps replace the pending swap (latest wins);
  switching tabs mid-exit cancels it instead of applying a section
  param to the wrong tab. A true two-surface overlap (keeping the
  old section mounted as an overlay) was rejected: it would mount a
  duplicate interactive tree with its own effects/queries.
- **Stack push/pop** (AI, Profiles) used `slide_from_right`: both
  screens slide full-width like a carousel. Now `ios_from_right`
  (verified in installed react-native-screens Android sources):
  incoming slides over while the previous parallaxes back 30%
  (One UI depth), native fragment animation; `animationDuration`
  380ms and full-screen gesture options set (iOS-facing in
  react-native-screens; Android uses its native animation and
  system back gesture). Reduced motion: plain `fade`.
- **Home shortcut deep-links** (tab + section at once) stacked tab
  crossfade + section transition + card cascade. Cascade is now
  suppressed on deep-link arrival and tab/section durations match
  (320/340ms), so it reads as one motion.
- **Cold start** popped from splash to content. The root now fades
  and settles (0.995 -> 1 scale) over 450ms decelerate from black,
  resolving the system reduce-motion setting first so reduced
  cold starts are a short fade. Runs once on mount only.
- **In-screen swaps**: new `FadeThrough` (220ms, opacity floor
  0.35, short rise) applied to the agenda day/week + date
  navigation content; chips pop with a spring when they become
  selected, so filter/mode changes read as one motion with their
  content. First mounts render settled.
- **Reduced motion** everywhere: tabs short crossfade without
  travel, section swap immediate with an 80ms floor fade, stack
  fade, no cascade suppression side effects, still no white/dry
  flash. Performance: transform/opacity on the native driver only;
  long lists unaffected (entrances capped as before).

Tokens: `theme.motion.transition` (tab 320ms, section enter 340ms,
section exit 130ms, fade-through 220ms, cold start 450ms, slide
distances, scale-from, opacity floors), unit-tested in the theme
package; pure transition logic (direction, tab ranges, cascade
suppression) unit-tested in `motion-logic.test.ts`.

Verification: typecheck 8/8, lint 8/8, **263 tests green**
(259 + 4 transition-logic). `expo config` SDK 58.0.0 /
`app.studyplatform`; `expo export --platform android` succeeded.
Package regenerated as `study-platform-ui-pass.zip`. Not
device-verified yet.

Device checklist (Galaxy S24+, Expo Go):

1. Switch tabs rapidly back and forth (incl. first visit to each):
   continuous overlap, no dip to black, no queue/glitch.
2. Hub -> section and back in every tab: outgoing dims/slides away,
   incoming settles in; title moves with the surface; no card
   re-cascade on return.
3. Push/pop AI and Profiles (incl. system back gesture): previous
   screen parallaxes behind, no carousel slide.
4. Home shortcut deep-links into sections: one continuous motion.
5. Cold start from Expo Go: gentle fade from black, no pop.
6. Agenda day/week and date arrows: content fade-through; filter
   chips pop when selected.
7. Reduced motion on (in-app toggle and Android remove-animations):
   short fades only, still responsive, no white/dry flash.

## Tab decluttering (2026-12-22, Gabriel approved mockups)

Four island tabs — Início, Estudar, Praticar, Progresso — one job
each. Configurações left the island: gear top-right on Home (and a
card inside Progresso > Mais) opens the existing settings screen as
a stack screen (`/settings`, section params preserved, back returns
to the caller; deep-linked with no history it lands on Início).

- **Home = only today.** Greeting + streak + gear; featured hero
  Continuar assistindo (exact next lesson); due-flashcards carousel
  (front only, tap flips, never a back before tap); Questões do dia
  and Agenda de hoje compact cards. Shortcut grid, overview card and
  rotating featured removed; Stage 8 data condensed into these
  cards (streak, daily done/streak, agenda count, assembly chip,
  achievement row).
- **Estudar = 5 buttons mirroring Praticar.** Hero Continuar
  assistindo; Matérias (tap subject -> prebuilt lessons instantly),
  Revisão rápida (current module lessons + practice/flashcard
  checkpoints, no fabricated AI summary), Minhas anotações,
  Descobrir aulas. Catalog/search/playlists/tags/manage-subjects
  behind a discreet Mais; manual subject add only inside manage.
- **Praticar unchanged** (5 modes, Ferramentas discreet).
- **Progresso = Planejamento + Desempenho.** Desempenho hero first,
  then Agenda/Pomodoro/Metas/Tarefas; Sessões, Lembretes, next-module
  suggestion and Configurações behind Mais. All section params and
  logic preserved (`/progress?section=...`).
- **Featured never empty.** Three states: first use (goal question
  -> track seeds prebuilt everything -> first recommended lesson,
  first flashcards, daily questions day one), normal use
  (continue/due/recommendations), all-done (celebrate + next
  module/simulado suggestion). Pure state logic in
  `home-logic.ts` / `study-hub-logic.ts`, unit-tested.
- One address per function; deep links updated (`/planning` gone,
  `/settings` is stack); base UI style, animations, transitions,
  island indicator (4 tabs), accessibility and i18n parity kept.

Verification: typecheck 8/8, lint 8/8, tests green (see delivery
report), `expo config` goStudy/`app.gostudy`/SDK 58.0.0,
`expo export --platform android` succeeded. Package
`gostudy-declutter.zip`. Not device-verified yet.

Device checklist (Galaxy S24+, Expo Go): island shows 4 tabs;
Home shows only today (hero, flashcards carousel flip, daily +
agenda); gear opens settings and back returns; Estudar 5 buttons,
Matérias tap -> lessons; Progresso hierarchy + Mais; first-use
profile sees goal question, never a dead screen.

---

# Maximum UX refinement (2026-12-22, research-based)

Gabriel: tabs too complex, scrolls hunting the current lesson.
Full research synthesis, options debated, chosen design and
metrics in [UX-REFINEMENT.md](UX-REFINEMENT.md). Presentation/flow
only; no functionality, data, schema or format changes; no APK.

- **Home = today ≤~950dp** (was ~1700dp/2.4 screens): one hero
  (exact resume > continue lesson > first-use > all-done) + one
  secondary row (Estudar agora / continue), Meta do dia compact
  strip (streak once, in the greeting), shorter flashcards
  carousel (header/second tap starts review), Questões do dia
  compact card starting the session in 1 tap + Agenda compact,
  done states as one-line rows. Busca/Foco/Meta-exam/backup moved
  to Estudar › Mais / Progresso › Pomodoro / Progresso › Mais.
- **Lesson access**: hero tap (Home + Estudar) opens the player
  directly; subject screen opens anchored at the current lesson
  (~35% viewport), only current module expanded, completed modules
  one-line summaries, future collapsed headers (never locked),
  completed lessons compact rows, sticky current-module header,
  floating "Voltar à aula atual" pill, state chips (não iniciado /
  em andamento / concluído / revisar from practice errors), x/y
  progress bars on subject/module/hero, Matérias in-progress first
  with completed demoted neutral compact, per-subject scroll keys,
  hubs always land on the hero.
- **Hierarchy**: compact neutral card variant (~112dp), vivid
  gradient reserved for hero+primaries (≤4/hub; Praticar 5 modes
  unchanged per Gabriel's spec), Ferramentas grouped
  Revisar/Criar/Simular/Ver, one address per function (Estudar
  agora only on Home, Configurações only via gear), subject
  flashcards scoped+renamed, end-of-lesson chain (Próxima aula
  primary, Praticar/Revisar secondary), global search escape
  hatch kept in Estudar › Mais.
- Pure logic + 29 tests in `src/ux/ux-logic.ts` (hero selection,
  done compression, collapse/anchoring, sorting, scroll policy,
  chain, Home budget). Verification: typecheck 8/8, lint 8/8,
  **654 tests green** (625 + 29), `expo config` goStudy/
  `app.gostudy`/SDK 58.0.0, `expo export --platform android`
  succeeded. Package `gostudy-ux-refinement.zip`. Not
  device-verified yet.

Device checklist (Galaxy S24+, Expo Go): Home fits ~1.3 screens,
hero tap plays the lesson, Questões do dia starts in 1 tap,
flashcards header starts review; open a subject mid-track —
lands on the current lesson, completed modules collapsed, scroll
away and the pill returns you, sticky module header appears;
Matérias in-progress first; finish a lesson — Próxima aula chain;
hubs land on hero after scrolling a section; font extra-large +
English + a light theme: compact cards/pill/sticky readable.

## Automatic AI (2026-12-22)

AI is invisible infrastructure: no prompt fields, generation
forms, provider/model choices, previews or manual saves in any
learning flow. Reforço automático (Ferramentas) is three one-tap,
context-derived actions that land the student directly in a
Fixação session or flashcard review. Summary auto-saves its
flashcards/note; photo solves on pick (transcription only as
vision fallback); provider/model/BYOK hide behind Settings →
"Avançado (opcional)". See docs/KEYLESS-AI-NOTES.md.
