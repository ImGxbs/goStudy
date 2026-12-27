# Theming and Visual Identity

Confirmed: fixed navigation/visual hierarchy; themes change **appearance only** (colors, typography, borders, corner radius, shadows, transparency, visual effects, compatible icons/decorations); themes must never change screen organization, information hierarchy, navigation, functional element position, or feature behavior; initial identity is dark, combining Material Design 3 and One UI references; future themes (One UI, Liquid Glass, Material Design 3, minimalist, others) without rebuilding screens; accessibility: font size adjustment, adequate contrast, legibility, OS accessibility compatibility, responsive interface.

## Design tokens — Proposed (D4)

All visual values come from semantic tokens in `packages/theme`. Components consume tokens, never raw hex values or magic numbers.

Token groups (**Proposed**):

- **Color:** `background`, `surface`, `surfaceElevated`, `onSurface`, `onSurfaceMuted`, `primary`, `onPrimary`, `secondary`, `success`, `warning`, `error`, `outline`, `divider`, plus subject-color palette tokens.
- **Typography:** font families, scale (`display`, `title`, `body`, `label`, `caption`), weights, line heights. Font scale multiplies sizes; layout must survive large accessibility font sizes.
- **Shape:** corner radii (`small`, `medium`, `large`, `full`) — One UI's large rounded cards vs. MD3 shapes are expressed here.
- **Spacing:** 4-pt scale tokens; consistent spacing is part of the initial identity.
- **Elevation/shadow:** levels 0–3 (shadow color/opacity/offset or border substitute for flat themes).
- **Effects:** transparency/blur levels for future Liquid Glass-style themes; must degrade gracefully where blur is expensive or unavailable.
- **Motion:** durations/easings for transitions (**Proposed**; respects OS reduce-motion).

A theme = a complete token set + metadata (`id`, name i18n key, dark/light). Adding a theme = adding a token set, zero screen changes. A test validates every theme provides every token (no missing keys).

## Styling approach — Proposed (D4)

**Proposed: token-driven `StyleSheet` via a theme context/hook** (React Native `StyleSheet.create` with token values, memoized per theme), shared token types for Windows CSS variables later.

- Rationale: no extra runtime dependency, predictable performance, direct mapping tokens → styles, works offline, themes swap by re-render with new token set.
- Alternatives: NativeWind/Tailwind (utility classes fight semantic token discipline; web reuse is tempting but class strings leak appearance into components), Tamagui (powerful cross-platform, large dependency and learning curve), React Native Paper (MD3 components ready-made, but imposes its component model and theming shape; One UI identity would fight it), styled-components (runtime cost, weaker RN story).
- Component library decision is coupled: **Proposed** build a small in-house component set (button, card, input, list row, chip, dialog, progress) on tokens, in `apps/mobile` first. It is more Stage 3 work but guarantees the fixed-hierarchy rule and One UI/MD3 blend. Revisit only if Stage 3 velocity proves it wrong.

## Initial identity: dark MD3 + One UI

Design direction for Stage 1 (foundation tokens) and Stage 3 (visual patterns):

- Dark background with elevated, large-radius cards (One UI) and MD3 color roles/typography scale.
- Clear hierarchy: large titles, muted secondary text, generous spacing, thumb-reachable primary actions.
- Bottom navigation for main areas (**Proposed** structure, finalized Stage 3): Dashboard, Content, Learn, Planning, Settings — labels via i18n.
- Subject colors from a curated palette with guaranteed contrast on dark surfaces.
- Light theme: not required by planning for v1 (initial identity is dark). **Proposed:** token architecture supports it from day one; shipping a light variant is a Stage 10 theme decision unless the user asks earlier.

## Accessibility

- Contrast: text/background token pairs must meet WCAG AA (4.5:1 body text, 3:1 large text/icons); validated by an automated token-pair check (**Proposed** script) for every theme.
- Font scaling: respect OS font size plus in-app adjustment (planning requirement); layouts use flexible containers, no fixed-height text clipping.
- Touch targets ≥ 48dp; accessibility labels/roles on all interactive elements (localized, see [I18N.md](I18N.md)).
- Color is never the only signal (correct/incorrect, due/overdue also use icon/text).
- Reduce-motion and transparency settings respected where the OS exposes them.

## Future themes (Stage 10)

One UI refined, Liquid Glass, Material Design 3, minimalist. Each is a token set (+ optional decorative assets) validated against: token completeness, contrast pairs, font-scale layout, and the fixed-hierarchy rule (screenshot comparison of structure across themes — **Proposed** quality gate in [QUALITY.md](QUALITY.md)).

## UI pass reference direction (2026-12-21, user-provided)

Gabriel supplied two references mid-UI-pass and asked to follow their
layout language:

- **Samsung One UI "Home Up"**: black background, large rounded
  colorful cards in a 2-column grid, icon top-left, bold white
  title, muted subtitle lines, generous padding and radius. Applied
  via per-area accent tokens (`theme.areas.home/study/practice/
  planning/settings/ai`: deep container + white title + muted
  subtitle + accent icon, all WCAG AA) and the `FeatureCard`
  component on home/hubs.
- **Floating pill "island" bottom menu**: detached from screen
  edges, rounded-full dark surface, icon tabs with a highlighted
  selected pill segment. Applied as the custom island tab bar with
  icon + visible label per tab (labels never hidden; selected state
  is pill + filled icon + accessibility state, never color alone).

Fixed hierarchy is unchanged: same 5 tabs, same routes and flows.


## Base visual style adopted from approved mockup (2026-12-22)

Gabriel approved the Praticar mockup's characterization — colors and
effects included — and directed adopting it as the base UI style.
This is presentation only: hierarchy, routes, functionality, data,
and the `.studyprofile` format are unchanged, and the defined
five-mode Praticar redesign was not implemented in this pass.

- **Palette:** pure black background; charcoal surfaces; vivid
  saturated diagonal gradients per area (home sky/blue, study
  emerald/green, practice pink/magenta, planning orange, settings
  teal, AI violet). Every gradient stop is unit-tested so white
  titles and soft muted subtitles keep WCAG AA contrast.
- **Cards:** extra-large radius, glass icon tile top-left
  (translucent white fill + hairline border), bold white title,
  muted subtitle anchored low, soft translucent circles and an
  oversized translucent icon bleeding off the lower-right edge.
  Decorations are plain views/icons — no blur stacks — so hub grids
  stay cheap on the Galaxy S24+.
- **Hero:** featured cards add an optional translucent badge and a
  white pill CTA with dark text, matching the mockup.
- **Island menu:** charcoal floating pill; selected segment is
  vivid violet (`#7C3AED`) with white icon + label; selection also
  uses filled icon and accessibility state, never color alone.
- **Components:** `GradientSurface`, `GlassIconTile`, `HeroCard`,
  rebuilt `FeatureCard`, area-aware `Card`, white `cta` button
  variant, vivid primary/selected states, larger screen headers
  (bold display title + muted subtitle).
- **Dependency:** `expo-linear-gradient` ~58.0.1 (resolved 58.0.4),
  included in Expo Go for SDK 58, used only for native gradient
  rendering; token colors remain the single source of truth.

## Motion system (animation pass, 2026-12-22)

Gabriel asked for fluid, satisfying animation based on app/system
motion languages. Presentation only; functionality, data, routes,
and the `.studyprofile` format are unchanged, and the defined
five-mode Praticar redesign was not implemented here.

**Bases adopted**

- **Samsung One UI** — motion shows depth and spatial structure;
  the old interface settles behind the new one. Basic path
  interpolator `cubic-bezier(0.22, 0.25, 0, 1)`: accelerate fast,
  settle gently. Minimum ~100ms, instant touch response, and
  transitions are interruptible — the next touch is never blocked.
- **Material Design 3** — emphasized easing
  `cubic-bezier(0.2, 0, 0, 1)`, decelerate entering / accelerate
  leaving, duration scale short 50–200ms / medium 250–400ms /
  long 450–600ms, stagger cascades of 30–60ms, shared-axis lateral
  tab movement, fade-through section changes, and spring physics
  (M3 Expressive) for pops and the island indicator.
- **Duolingo** — tactile press: depth collapses and the element
  shifts down on press-in, springs back with a controlled bounce;
  instant feedback as reward — celebratory bounce on correct,
  gentle shake on wrong, badge/streak pop.

**Tokens** live in `theme.motion` (curves, durations, springs,
stagger step + entrance cap, press scale/depth, entrance offset)
and are unit-tested against the ranges above. Implementation is
React Native `Animated` on the native driver — transform/opacity
only, no blur — in `apps/mobile/src/motion.tsx`
(`usePressMotion`, `Entrance`, `FeedbackPulse`, `FlipIn`, `Float`,
`useHaptics`, `useReducedMotion`). Reanimated was evaluated and
not adopted: the patterns above do not need a second animation
runtime, and built-in Animated keeps Expo Go SDK 58 reliability
maximal. `expo-haptics` ~58.0.1 (resolved 58.0.8, in Expo Go) adds
light/selection/success/error haptics.

**Where it applies**

- Press: buttons, chips, cards, feature/hero cards, list rows,
  answer options, FAB, back bar, section actions, island tabs,
  image fallback — instant scale/depth collapse, spring release.
- Island menu: one vivid indicator springs/slides between tabs;
  the newly selected icon pops.
- Entrances: hub/home card cascades (stagger capped at 8), hero
  scale-in, list/card fade+rise, image fade-in.
- Screen transitions (smooth-transition pass, 2026-12-22; tokens in
  `theme.motion.transition`): tabs use a custom overlapping
  crossfade + 30dp direction-aware slide + subtle scale over 320ms
  (stock `shift` dipped both scenes half-transparent = dry cut);
  hub↔section is two-phase — outgoing surface dims/slides away
  (130ms accelerate), incoming settles from the same opacity floor
  (340ms One UI curve), title included, card cascade suppressed
  during the transition; stack push/pop `ios_from_right` so the
  previous screen parallaxes behind (One UI depth); cold start
  fades/settles from black; in-screen swaps fade through. Reduced
  motion collapses all of these to short fades. Detail in
  `docs/UI-PASS-NOTES.md`.
- Feedback: correct-answer bounce + success haptic, wrong-answer
  gentle shake + error haptic, flashcard flip (perspective
  rotateY), Pomodoro phase/status pulse, progress bars animate,
  hero badge and module preparing/ready chips pop, empty-state
  icon gentle float.
- Native `Alert` dialogs keep the system entrance (not animatable
  from JS); there are no custom modals to animate.

**Reduced motion & haptics** — system reduce-motion
(`AccessibilityInfo`) and the in-app Settings → Movimento e
vibração toggles collapse travel to instant/short fade, remove
stagger/press scale/float, and snap the island indicator; haptics
have their own toggle. Toggles are session state in this pass
(persisting them would touch profile preferences/format, out of
scope for a presentation pass).

## Stage 10 themes (2026-12-22)

Eight themes + follow-system shipped: goStudy (default, vivid base),
One UI dark/light, Liquid Glass, Material 3 dark/light, minimalist
dark/light. Appearance only — spacing/motion tokens are shared by
construction and asserted identical by test; typography, shape,
elevation and effects carry personality. Every theme passes
programmatic WCAG AA on text pairs and both stops of every area
gradient. Picker shows a live mini-preview per theme; switching is
instant and persisted device + profile. Liquid Glass is layered
alpha + hairline highlights, deliberately no native blur (hub-grid
performance). Detail: [STAGE-10-NOTES.md](STAGE-10-NOTES.md).

## Theme authenticity pass (2026-12-22)

Gabriel reported Liquid Glass was not transparent and Material did
not look like Material. Both were right: Liquid Glass was opaque
blue cards, and Material was goStudy geometry with MD3-ish colors.
Fixed at the token + component level; hierarchy unchanged.

- **Liquid Glass = real translucency.** Surfaces are low-alpha rgba
  (alpha < 0.6, tested) over a colorful ambient gradient + blobs
  behind every screen, with specular top-edge highlights and bright
  hairlines. **Crash fix (2026-12-22):** the first implementation
  wrapped the app in one `BlurTargetView` with `BlurView`s inside it
  and crashed on Gabriel's S24+ (Dimezis forbids a BlurView inside
  its own target — recursive native rendering). Now each Screen
  mounts an ambient-only target as a sibling behind its content;
  native blur (`expo-blur` 58.0.7, `dimezisBlurViewSdk31Plus`) is
  opt-in for the header action + sticky bar only, behind an error
  boundary; cards/island/chips/buttons/tiles/fields are translucent
  fallback — see-through, not blurred, cannot crash. The error
  boundary offers one-tap return to the goStudy theme as a
  crash-loop escape. Detail: PROBLEM-SURVEY.md.
- **Material 3 = baseline tonal system.** Exact MD3 light/dark
  roles (primary `#6750A4`/`#D0BCFF`, surface-container ladder
  lowest..highest, outline/outlineVariant, tertiary, error),
  shape scale 4/8/12/16/28/full (card 16, chip 8), elevation
  0/1/3/6/8/12 tonal, state layers (hover 8%, pressed 10% overlay
  in buttons/chips/segments), MD3 type scale anchors, filled =
  primary / tonal = secondaryContainer / outlined = transparent +
  outline buttons, outlined chips selected in secondaryContainer,
  single-choice segmented button, floating island =
  surfaceContainer capsule with a full-segment
  secondaryContainer indicator covering icon + label. Flat tonal area cards, no gradients or
  decoration.
- **One UI:** squircle continuous corners (card 30, hero 38), soft
  wide shadows, pastel area cards, blue filled pill, white
  interaction cards on a soft gray viewing canvas (light).
- **Minimalist:** flat, no gradients/decoration/shadow, hairline
  borders, outlined chips/buttons, tight radii.
- **goStudy:** vivid mockup base preserved exactly (tested).
- Tokens extended: surface-container ladder, outlineVariant,
  tertiary/inverse/state-layer/specular colors, semantic
  filled/tonal/outlined button + chip surfaces, semantic shape
  radii (card/hero/chip/button/island/tile), elevation levels 4-5,
  blur intensity/tint, translucency + ambient + shadow + corner
  curve effects, and a `components` character group
  (cardStyle/navigationIndicator/segmentedStyle/chipStyle).
  Components consume tokens; no theme-id branches in screens.
- Proof: programmatic WCAG AA for every theme, compositing
  translucent surfaces over the background and every ambient stop
  (worst case), plus authenticity token tests (glass alpha < 0.6,
  blur > 0 only in Liquid Glass, exact MD3 palette/shape/elevation,
  minimalist flatness, goStudy preservation). Device retest pending after the crash fix: Liquid Glass
  stability + legibility on Gabriel's S24+.

## Authentic themes + dynamic system colors (2026-12-24)

Gabriel authorized authentic per-system themes. The default
goStudy print theme is untouched (geometry/colors byte-identical,
tested); the floating island + fixed Responder concept stays in
every theme, with per-system geometry from component tokens
(button/chip/island/screen-margin/card-padding/Responder heights,
label sizes/weights, switch style, state-layer flag).

- **Dynamic color** (`components.dynamicColor`, applied in
  `apps/mobile/src/dynamic-colors.ts` via RN core
  `PlatformColor`/`DynamicColorIOS` — both inside Expo Go, no
  native module; `@pchmn/expo-material3-theme` rejected because
  its native module is absent from Expo Go): Material themes
  follow the Android 12+ wallpaper palette (Material You, AOSP
  `system_accent1/2/3` + `system_neutral1/2` role map in the
  theme package); One UI follows the Samsung Color Palette accent
  (same dynamic palettes) with One UI neutrals kept (dark
  `#000000` canvas / `#171717` focus blocks, light `#F6F6F6` /
  white cards); Liquid Glass follows iOS system colors
  (`systemBlue` tint family). Every dynamic value carries the
  static token as fallback; Android < 31 / wrong platform / any
  error resolves to the static palette — never a crash.
- **System pseudo-theme** follows OS appearance + platform design
  language: iOS -> Liquid Glass light/dark pair (light variant is
  system-only, picker keeps the eight named themes), Android ->
  One UI pair.
- **Liquid Glass**: iOS 26 renders the real system material via
  `expo-glass-effect` `GlassView` (direct dependency `~58.0.6`,
  included in Expo Go), gated by `isLiquidGlassAvailable()` +
  `isGlassEffectAPIAvailable()` + error boundary. Android
  approximation: translucent tiers over the ambient background,
  specular top rim + dark refraction edge on every glass surface
  (island/cards/buttons/chips, zero extra views), native
  `expo-blur` only on opted-in static surfaces (~2-3 per screen —
  the blur budget from the 2026-12-22 crash/lag history; list
  cards never mount BlurViews). Reduce Transparency solidifies
  the material (opaque surfaces, no blur/ambient).
- **Material 3**: button 40dp + labelLarge 14/500, outlined chip
  32dp/8dp radius, segmented button 40dp, island 68dp symmetric
  capsule with full-segment indicator (icon + label), tonal
  cards, pressed state layer
  (10%) + Android ripple, MD3 elevation. Visual heights under
  48dp keep >=48dp touch targets via hitSlop (audited per theme).
- **Minimalist**: truly flat mono — semantic hues are gray steps
  (meaning carried by icon/label/seal), hairline borders, no
  gradient/shadow/dynamic color.
- **Switches**: toggle rows render the authentic switch per
  system (One UI pill, MD3 52x32 with check thumb, iOS green,
  minimalist flat); the print theme keeps its text-only row.

## Liquid Glass drawers + floating buttons (2026-12-27)

Gabriel approved the 0.3.1 APK, then corrected the scope: even at
Apple's standard, only the island followed it — drawers and some
buttons should too. Apple criterion applied (HIG Materials /
Liquid Glass): glass belongs to the floating functional layer
(tab bar, toolbar, sheet, popover, alert, floating controls);
content uses standard materials; regular variant for large
text-heavy surfaces (more opaque as elements grow), clear only
over rich media with dimming; one tinted prominent action per
view; no glass stacked on glass; Reduce Transparency solidifies.

- **Drawer shell (`GlassSheet`)**: question-map and past-exam
  details drawers share one shell — regular glass, native AGSL
  lens in a native build, grabber, top-only radius. Chips/cells/
  rows inside stay standard material.
- **Device correction (same day)**: Gabriel on the rebuilt APK:
  "Não está liquid glass, apenas o botão azul ficou". Root cause
  was structural, not tuning: the sheet lived in an RN `Modal`,
  a separate Android window, so the native backdrop capture drew
  only that window's dim layer over the erased background — a
  uniform near-black bitmap whose refraction is invisible — and
  the 0.92 near-opaque tint painted over the rest. Only the
  saturated prominent button read as glass. Fix: sheets portal
  to `GlassSheetHostProvider` at the app root, in the SAME window
  as the content behind them; `sheetSurface` is a frosted tint
  (0.68 dark / 0.74 light) over a strong 16dp backdrop blur
  (legibility from blur, not alpha), wider 2dp specular rim,
  lighter 0.38 dim (the dim is part of the captured backdrop),
  and the sheet close is a light regular-glass circle instead of
  the dark island fill. Expo Go / low-end have no backdrop blur,
  so there the tint alpha is boosted back to 0.92 — question
  text must not read through (the original drawer complaint).
- **Buttons on that layer**: sheet primary = glass-prominent
  tint (`AppButton glass="prominent"`, one per drawer), sheet
  close = regular glass circle (`IconButton glass`), FAB and
  return pill take the native lens like the island, figure
  expand/close over media = clear glass + dark dimming. In-flow
  buttons, scrolling header controls and content cards unchanged.
- **Native capture per window root**: sheets share the app root
  with the island, so large drawer captures are downscaled
  (0.25), slow (350ms; the dimmed backdrop is static while open)
  and exempt from degradation — a costly drawer capture can
  never kill the island's lens. Sticky bar keeps ambient blur
  (top bar + bottom island union would capture the whole screen).
- Limit: only a native build on the S24+ proves refraction,
  legibility and frame cost; Expo Go shows the regular-glass
  fallback. No build/push without Gabriel's explicit approval.

## Material 3 Expressive (2026-12-26)

Gabriel required Material at Google's own criterion: real Material 3
Expressive, researched first from design.google (expressive research),
m3.material.io (get-started, usability/applying, component specs) and
Android Developers (Compose Material 3, Typography/Shapes, R.color).
Expressive is an expansion of M3, not a new system. Research findings
that drive the implementation: 46 studies / 18k+ participants; color,
shape, size, motion and containment guide attention (key elements found
up to 4x faster); hero moments stay rare (1-2 per product); breaking
familiar patterns hurts usability.

Implemented token-first (`components.expressive`, only Material themes;
other themes keep prior tokens/motion):

- **Color:** semantic roles only, incl. fixed roles, onBackground and
  surfaceTint. Android 14+ uses the system's exact role resources
  (`system_primary_dark`, `system_surface_container_high_light`, fixed
  roles unsuffixed, user contrast included); Android 12-13 keeps the
  documented tonal-palette approximation. Area cards are dynamic
  container/on-container pairs (home/ai primary, study secondary,
  practice tertiary, planning/settings neutral surface containers —
  never error). Subject accents rotate primary/secondary/tertiary.
- **Type:** 15 baseline + 15 emphasized roles (same size/line-height,
  one weight step up, never 800), Roboto voice. Question reading scale
  unchanged (stem 16-18sp).
- **Shape:** none 0 / 4 / 8 / 12 / 16 / largeIncreased 20 / 28 /
  extraLargeIncreased 32 / extraExtraLarge 48 / full. Card 12, hero 32,
  filter chip 12 -> full when selected. The 35-shape library is not
  sprayed over reading surfaces.
- **Motion physics:** spatial fast/default/slow (zeta .6/.8/.8,
  stiffness 800/380/200, may overshoot) and effects fast/default/slow
  (zeta 1.0, stiffness 3800/1600/800, never overshoot), converted to RN
  spring damping coefficients at mass 1. No jelly/glow/squash in
  Material; shape morph + ripple/state layer carry press feedback
  (ripple is the state layer, no duplicate overlay).
- **Components:** buttons XS/S/M/L/XL 32/40/56/96/136, small default
  with 16dp padding, round/square + pressed/selected morph; Responder
  stays above the island as a filled medium 56dp button; chips
  outlineVariant + morph; connected segmented control with spatial-fast
  thumb; segmented lists (inner 4 / outer 16, selected
  primaryContainer); switch 52x32, handle 16 off / 24 on / 28 pressed;
  expressive filled text field (surfaceContainer, fully rounded, no
  active indicator, label onSurfaceVariant); progress 4dp,
  secondaryContainer track + stop indicator; standard icon buttons
  40dp container / 48dp target, square when selected, 8dp pressed.
- **Navigation adaptation (approved, not stock):** Gabriel's wide tonal
  island and full-segment indicator covering icon + label stay. Active
  label is emphasized in `secondary`, inactive label medium in
  onSurfaceVariant, filled active icon, spatial-fast indicator, ripple
  per tab.

Limits / device proof still required: Roboto resolution on the Galaxy
S24+ (One UI Sans must not silently win), exact dynamic roles and
wallpaper changes, light/dark, large font/TalkBack/reduced motion,
60/90/120Hz and a weak phone, question surfaces without regression.
Icons remain MaterialCommunityIcons, not variable Material Symbols.
No push/build without Gabriel's explicit approval.
