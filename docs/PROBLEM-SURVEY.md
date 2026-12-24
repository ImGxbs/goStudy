# Problem survey + fixes (2026-12-22)

Gabriel reported: Android back went straight Home; themes did not
behave as they should (Liquid Glass not transparent, Material not
Material). He asked for a survey beyond those. Four parallel audits
(navigation, themes, screens/a11y, edge/performance) + three fix
passes. APK only after Gabriel approves.

## 1. Navigation / back (P1, fixed)

Root cause, three layers: (1) Tabs had no `backBehavior`, defaulting
to `firstRoute` = Início; (2) sections are a `?section` param mutated
via `setParams`, creating no history, single param no parent stack;
(3) deeper state (subject, catalog, sessions, focus) is local state
with zero `BackHandler` anywhere. Only the lesson player modal was
correct.

Fixes: `backBehavior="history"`; central priority back registry
(`src/navigation/`, focus-aware, unit-tested); per-pathname section
parent stack (open pushes, close/back pops one level, aux params
cleared, stale `start=1` auto-restart bug fixed); handlers for
practice/ENEM sessions (quit confirmation, preparing consumes back),
flashcards/exams/guided, question bank layers, subject, catalog
track/subject, manage deselect, focus overlay exit, settings
sections, AI abort/discard confirm, profiles import cancel;
`unstable_settings` anchor for cold deep links. Hierarchical back
(section -> hub). Back now unwinds one level at a time everywhere.

## 2. Theme authenticity (P1, fixed)

Liquid Glass: real blur via `expo-blur ~58.0.7` (SDK 58 bundled,
included in Expo Go) on island/cards/hero/chips, low-alpha
translucent surfaces, specular borders, ambient color blobs behind
so content shows through; fallback translucency if blur unavailable.
Material 3: authentic MD3 baseline tonal palette, surface containers
lowest..highest, outline/outlineVariant, shape scale 4/8/12/16/28,
tonal elevation, state layers, typography scale, filled/tonal/
outlined buttons, navigation indicator pill. One UI: squircle,
soft shadows, pastel light. Minimalist: flat, no gradients/
decoration, hairlines. goStudy vivid preserved. Contrast AA
programmatic in all themes; authenticity token tests (glass alpha,
blur, MD3 palette/shape).

## 3. Screens/flows/edge/performance (fixed P1/P2)

P1 fixed: answer spoiler leak across preview/search batches;
resume/guided write races and corrupt-JSON crash healing; question
bank/flashcards rendering thousands of cards (now incremental);
profile switch stale settings/state leak; simulado/ENEM finish
failure lying + retry dead-end; essay draft session-only loss.
P2 fixed: HTTP timeout stopping at headers (stalled body hang);
confirm advancing on save failure; ENEM resume drafts blank/wrong
part; load-more resetting selections; double-tap duplicate saves;
infinite loading / error conflated with no-profile; goal removal
leaving reverse schedule; backup password global vs per-profile;
profiles dead ends; AI stale form/per-keystroke persistence; planning
stale form; silent failures surfaced; lesson player offline hang;
read-aloud ownership; rich image stale state; annotation draft loss;
a11y chip/button/textfield/option/list-row fixes.

## Remaining / blocked (documented)

- P2: full-data loaders on mount/refresh need versioned cache design.
- P2: generic mock-exam session not in resume pointer (slot
  ownership product decision).
- P3: keyboard covering FAB/bottom fields on some devices; profiles
  import card below fold; matching disabled chips 36dp; subject
  lessons render all at once (bounded); ~92 best-effort catch sites.
- Device verification pending for back matrix, blur performance,
  fullscreen video back, predictive back gesture.

## Verification

Typecheck 8/8, lint 8/8, 682 tests green + 1 skipped (654 before),
expo config goStudy/app.gostudy/SDK 58, expo export Android OK.

## Liquid Glass crash (2026-12-22, Gabriel on S24+/Expo Go)

- **Root cause:** the authenticity pass wrapped the whole app in one
  `BlurTargetView` and mounted a `BlurView` for nearly every surface
  (cards, chips, buttons, tiles, often nested) INSIDE that target.
  Dimezis BlurView forbids this — "The BlurTarget may not contain a
  BlurView that targets the same BlurTarget" — recursive native
  rendering crashes the app. Not a version problem: expo-blur
  58.0.7 is the SDK 58 bundled version.
- **Fix:** no app-wide target. Each Screen mounts an ambient-only
  `BlurTargetView` as a sibling behind its content; native blur is
  opt-in for at most two static surfaces per screen (header action,
  sticky bar) behind an error boundary that latches to fallback.
  All other glass surfaces (cards, island, chips, buttons, tiles,
  fields) are translucent fallback — low-alpha + specular over the
  ambient background, genuinely see-through, zero native blur.
  Workaround included for expo-blur 58.0.7 static-intensity radius
  bug (expo/expo#55859): blurReductionFactor nudge after mount.
- **Recovery:** the app error boundary now offers one-tap "Usar
  tema goStudy" (persisted) whenever a non-default theme is active,
  so a theme crash loop always has an escape.
- Regression policy tests in `glass-logic.test.ts`.
