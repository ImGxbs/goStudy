# Stage 3 Notes — Structure and Navigation

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (checklist
below). Stage 1 was device-verified; Stage 2 import/export device
retest remains deferred by the user — this stage did not change the
`.studyprofile` format or any import/export logic, and the Profiles
screen keeps working as a stack route.

## What was built

- **Navigation (fixed hierarchy)** — Expo Router tabs shell at
  `apps/mobile/app/(tabs)/`: Dashboard (`index`), Study, Practice,
  Planning, Settings. Root stack contains `(tabs)` + `profiles`
  (reachable from Dashboard and Settings). Tab labels are localized
  text only: no icon library is installed, and adding one was not
  justified for this stage. Tab bar is token-styled (surface,
  divider, primary/muted tints), labels use the scaled typography,
  tab targets are ≥48dp with localized accessibility labels.
- **Future sections** — Study (Stage 4), Practice (Stage 5), and
  Planning (Stage 7) are honest placeholder screens built on the
  shared `EmptyState`/`FutureSection` components: they state what
  will live there and in which stage. No fake data or controls.
- **Dashboard** — real local data only: active profile name, or an
  honest no-profile empty state with a CTA to Profiles; profile
  count; current language/theme/font-size summary; factual stage
  status card (Stages 1–2 done, 3 current); quick links to Profiles
  and Settings. Reloads profiles and re-applies stored settings on
  focus, so switching/importing a profile is reflected immediately.
  No statistics — those arrive with Stages 5/7/8.
- **Components** (`apps/mobile/src/components/`) — `Card`,
  `SectionHeader`, `ListRow`, `EmptyState`, `FutureSection`, plus
  updated `AppButton`/`Screen` (optional subtitle, top/side safe-area
  edges so the tab bar owns the bottom inset). All token-driven, no
  hardcoded colors/strings, accessibility roles/labels, ≥48dp
  interactive targets.
- **Font scaling** — `useTypography()` multiplies every theme
  typography size by the user's in-app font scale; used by all
  components and screens (including Profiles). The OS font scale
  still applies on top (`allowFontScaling` untouched).
- **Settings system** (`(tabs)/settings`) — language pt-BR/en-US,
  theme selection driven by the theme registry (only `initial-dark`
  exists today; more themes are Stage 10), font scale options
  0.9/1.0/1.15/1.3 (small/default/large/extra-large), active-profile
  row linking to Profiles. Everything applies immediately, no
  restart.
- **i18n** — all new strings in pt-BR + en-US with key parity
  enforced by the existing test (`tabs`, `dashboard`, `placeholders`,
  expanded `settings`; obsolete `home` keys removed).

## Settings persistence design

No schema migration. Both stores already existed from Stage 2:

- **Write:** every change goes to BOTH (a) device-level
  `schema_meta` keys (`device_setting_locale/theme_id/font_scale`,
  local-only, never exported) and (b) the active profile's
  `preferences` rows when a profile exists (portable; included in
  `.studyprofile` export; per-key last-writer-wins on merge).
- **Read:** per key, active profile preference wins; device meta is
  the fallback; built-in defaults last (pt-BR, `initial-dark`, 1.0).
  Invalid stored values fall through to the next level; font scale
  is clamped to 0.9–1.3 (`packages/core` `clampFontScale`); unknown
  theme ids are kept (rendering falls back to the default theme) for
  forward compatibility.
- **Why both:** settings survive restarts even with no profile at
  all, and still travel with the profile file. Device meta also
  survives a replace-mode import (only profile/preferences/device
  tables are wiped), so the app never loses its language mid-import.
- **Restore points:** root layout on launch; Dashboard and Settings
  on focus (covers profile switch/import returning from the Profiles
  stack). Zustand `ui-store` holds `locale`/`themeId`/`fontScale`
  as ephemeral UI state (D3); SQLite remains the truth.
- Pure resolution logic lives in
  `apps/mobile/src/services/settings-logic.ts` (no Expo imports,
  unit-tested); `settings-service.ts` does the SQLite I/O via the
  shared database handle from `profile-service.ts`. The Stage 2
  locale-only helpers were superseded by this service.

## Verification performed

- `pnpm run typecheck` — green, 6/6 packages (strict TS).
- `pnpm run lint` — green, 6/6 (incl. no-hardcoded-UI-strings; route
  names allowlisted as identifiers in `eslint.config.mjs`).
- `pnpm run test` — green, 6/6 packages, **48 tests**: core 9
  (incl. 6 new font-scale/preference-key tests), db 9, profile 11,
  i18n 6 (parity over the new keys), theme 5, mobile 8 (base64 2 +
  6 new settings-precedence tests).
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`.
- `expo export --platform android` — succeeded (3.9 MB Hermes
  bundle), proving Metro resolution of the new routes/components.
- No new dependencies. No Git/EAS operations.

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: tab navigation feel, settings
  persistence across restarts (with and without a profile), font
  scale layout at 1.3× plus large OS font, and TalkBack labels all
  need the device checklist below.
- Text-only tabs (no icons) until an icon approach is chosen;
  labels are unambiguous in both languages.
- Only one theme exists, so theme switching is registry-ready but
  has a single option until Stage 10.
- A settings change made in the first moments after launch could be
  overwritten by the launch-time restore finishing after it
  (pre-existing pattern from Stage 2 locale restore; self-heals on
  next change/focus).
- Stage 2 device retest (import/export round-trip, Argon2id timing)
  is still deferred by the user and untouched by this stage.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go:

1. App opens on **Início** with 5 tabs at the bottom: Início,
   Estudar, Praticar, Planejamento, Configurações. Tap each:
   Estudar/Praticar/Planejamento show honest "Chega na Etapa 4/5/7"
   placeholders, nothing fake.
2. Início shows your active profile name (or "Nenhum perfil ativo"
   with a create button), profile count, and current
   language/theme/font size.
3. Configurações → switch to **English (US)**: every tab and screen
   changes immediately. Close and reopen the app: English persists.
4. Configurações → **Font size: Extra large**: text grows everywhere
   (tabs, dashboard, profiles) without clipping. Reopen: persists.
   Set it back to Default.
5. Delete/leave no active profile, change language/font again,
   reopen: choices still persist (device-level storage).
6. Início → **My profiles**: Profiles screen works as before
   (create/select/export/import unchanged); back returns to the tabs.
7. Switch the active profile in Profiles, go back: Dashboard and
   Settings reflect that profile's saved language/font.
