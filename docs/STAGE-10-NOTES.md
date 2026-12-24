# Stage 10 Notes — Visual Evolution and Advanced Themes

Implemented 2026-12-22 at Gabriel's authorization. Appearance only:
hierarchy, navigation, element placement and behavior are identical
in every theme. No UX-refinement pass and no APK in this stage
(Gabriel's order: Stage 10, then maximum UX refinement, then the
milestone APK).

## Themes shipped (8 + system)

| id | Character |
| --- | --- |
| `initial-dark` (goStudy, default) | Approved mockup base: vivid black, saturated gradients, glass tiles, violet island |
| `one-ui-dark` | Samsung-inspired calm gray, soft blue, very round corners, quiet decoration |
| `one-ui-light` | Soft gray canvas, white cards, calm blue, pastel area cards with dark text |
| `liquid-glass` | Deep blue-black, translucent layered surfaces, strong glass borders/highlights, largest rounding |
| `material-dark` | MD3 dark baseline tonal surfaces, MD3 shape scale |
| `material-light` | MD3 light baseline tonal surfaces |
| `minimalist-dark` | Near-monochrome black/white, zero decoration, tight rounding, max contrast |
| `minimalist-light` | Paper white/ink black, zero decoration |
| `system` (pseudo) | Follows OS light/dark live via the One UI pair |

The default keeps its historical id `initial-dark` so existing
device/profile settings keep resolving; only its display name became
"goStudy".

## System

- Registry in `packages/theme` (`themes`, `getTheme`,
  `resolveTheme(id, systemDark)`, `SYSTEM_THEME_ID`). A theme is a
  complete token set; adding one needs zero screen changes.
- Spacing and motion tokens are shared by construction (builder
  reuses them), so layout and behavior cannot drift between themes —
  asserted by test. Typography scale, shape, elevation and effects
  carry each personality; user font scale multiplies on top as before.
- Live switching: picker tap sets the UI store, `ThemeProvider`
  re-renders with new tokens, navigation theme + status bar follow
  `theme.dark`. Persisted device + active profile through the
  existing settings dual-write (exports with the profile).
- Picker (Settings → Tema): live mini-preview per theme rendered
  from its own tokens (hero gradient, two area cards, island),
  name + one-line character, selection = check + border +
  accessibility state, never color alone.
- Hardcoded-color audit: app code now has exactly one raw hex, the
  video letterbox (`VIDEO_LETTERBOX`, black in every theme by player
  convention). Error boundary and math radical moved to tokens.

## Accessibility & performance proof

- Programmatic WCAG AA: every theme passes 4.5:1 on 16 text pairs
  (surface/muted/primary/secondary/semantic containers/CTA/island)
  and on title + muted subtitle over both stops of all six area
  gradients — unit-tested per theme, not sampled.
- Touch targets, labels, reduced motion and font scaling unchanged
  (structure tokens identical).
- Liquid Glass uses layered alpha + hairline borders, no native
  blur: hub grids stay cheap on the S24+; the honest trade is no
  real backdrop refraction. Theme switch is a token re-render, no
  restart and no extra dependency.

## Verification

Typecheck 8/8, lint 8/8 (incl. no hardcoded strings, i18n parity),
625 tests green + 1 skipped (620 before + 5 theme tests),
`expo config` goStudy/`app.gostudy`/SDK 58, `expo export
--platform android` OK (Hermes 6.6 MB). Not device-verified yet.

## Device checklist (Expo Go)

1. Settings (gear) → Tema: 9 options with previews; tap each —
   whole app changes instantly, structure identical.
2. One UI light / Material light / Minimalist light in daylight:
   text readable, island and status bar light.
3. Liquid Glass: glass tiles/borders visible, scrolling hubs smooth.
4. Minimalist: no decoration, still clear selected states.
5. Seguir o sistema: flip Android dark mode, app follows live.
6. Kill/reopen: theme persists; large font + English in a light theme.

## Authenticity pass (2026-12-22, after Gabriel's device report)

Liquid Glass originally shipped as layered alpha with no native
blur; on device it read as opaque blue. It is now real glass:
expo-blur ~58.0.7 BlurViews (Android `dimezisBlurViewSdk31Plus` +
root BlurTargetView), low-alpha rgba surfaces, colorful ambient
background showing through, specular highlights. Material 3 now
carries the exact baseline tonal palette, shape scale, tonal
elevation, state layers, filled/tonal/outlined buttons, outlined
chips, segmented button and navigation indicator pill. One UI got
squircle/soft-shadow/pastel tokens; minimalist went fully flat
with hairlines; goStudy vivid base unchanged. Detail:
[THEMING.md](THEMING.md). Device re-check pending (glass
transparency + scroll smoothness, Material look).
