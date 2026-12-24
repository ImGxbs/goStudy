# Stage 1 Notes — Technical Foundation

Status: **implemented and device-verified on the user's Galaxy S24+
(Expo Go, SDK 58) on 2026-12-21 — all checklist items passed**
(home in pt-BR dark theme, settings navigation, pt-BR/en-US live
switching, layout). The project was upgraded SDK 54 -> 58 after the
device's Expo Go proved to be SDK 58. First real build (EAS/local)
remains pending.

Working name "Study Platform", provisional package id
`app.studyplatform` (D14 final name/package id still to be chosen
before Stage 9).

> **SDK upgrade (2026-12-21):** the project was initially built on
> Expo SDK 54, but the Expo Go installed on the user's Galaxy S24+ is
> for **SDK 58**, so the project was upgraded to SDK 58 the same day
> (expo 58.1.4, React Native 0.88.2, React 19.3.0, TypeScript 6.0.3;
> `minSdkVersion` 29 unchanged). No app code changes were needed.
> All verification below was re-run after the upgrade.

## What was built

- **Monorepo:** pnpm workspaces + Turborepo (`pnpm@9.15.4` pinned via
  `packageManager`), root scripts `dev`/`test`/`typecheck`/`lint`/
  `format`, `tsconfig.base.json` (TypeScript strict +
  `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`),
  `.gitignore`, `.editorconfig`, Apache-2.0 `LICENSE` (D15).
- **`apps/mobile`:** Expo SDK 58 / React Native / TypeScript,
  Android-only, `minSdkVersion` 29 (Android 10+, D15), version 0.1.0,
  versionCode 1. Expo Router file-based navigation:
  `app/_layout.tsx` (providers: i18n, theme, safe area),
  `app/index.tsx` (honest foundation home — states what exists, links
  to settings; no fake study features), `app/settings.tsx` (locale
  switcher exercising the i18n foundation).
- **`packages/i18n`:** i18next + react-i18next, pt-BR default (D11),
  en-US complete, `common` namespace resources, `initI18n`/
  `changeLocale`, `Intl`-based date/number/percent formatting helpers.
- **`packages/theme`:** design-token types + initial dark theme
  (Material Design 3 color roles, One UI large-radius cards/spacing),
  `themes` registry and `getTheme` fallback. A theme is a token set;
  future themes (Stage 10) add token sets without touching screens.
- **State:** Zustand UI store (`locale`, `themeId`) — ephemeral only.
  No persistence (Stage 3), no SQLite/SecureStore (Stages 2/6).
- **No hardcoded UI strings:** all visible text via i18n resources,
  enforced by the ESLint `react/jsx-no-literals` rule in `apps/mobile`
  (only accessibility role literals `button`/`header` are allowed).
- **Quality tooling:** ESLint 9 flat config + typescript-eslint +
  eslint-plugin-react, Prettier, Vitest for shared packages (D15),
  Turborepo `test`/`typecheck`/`lint` pipelines.
- **Build preparation:** `apps/mobile/eas.json` (development/preview
  APK, production AAB) and [BUILD.md](BUILD.md) documenting EAS Build
  (primary) and the local Gradle path (fallback, D13), including the
  signing-keystore backup warning. No EAS build was run; no Expo
  account was created.

Deliberately **not** created (later stages): `packages/core` (no
foundation need yet — first needed by Stage 2 domain/ports),
`packages/db`, `packages/profile`, `packages/ai`, `apps/desktop`.
No database, `.studyprofile`, study features, AI, credentials, or
notifications. No Git operations.

## Versions (resolved, from `pnpm-lock.yaml`)

| Package | Version |
|---|---|
| expo | 58.1.4 (SDK 58) |
| expo-router | 58.1.1 |
| react / react-dom | 19.3.0 |
| react-native | 0.88.2 |
| react-native-safe-area-context | 5.11.1 |
| react-native-screens | 4.31.0 |
| expo-constants / expo-linking / expo-status-bar | 58.0.16 / 58.0.17 / 58.0.6 |
| @expo/metro-runtime | 58.0.19 |
| zustand | 5.1.0 |
| i18next / react-i18next | 25.10.10 / 16.6.6 |
| typescript | 6.0.3 |
| turbo | 2.11.17 |
| vitest | 3.2.7 |
| eslint / prettier | 9.39.5 / 3.10.3 |
| babel-preset-expo | 58.0.31 |

## Verification performed

In the build environment (Node 24, pnpm 9.15.4 via npx), after a real
`pnpm install` of the workspace:

- `pnpm run typecheck` — **green** (3/3 packages, strict TS).
- `pnpm run test` — **green**: 6 i18n tests (pt-BR default, full
  pt-BR/en-US key parity, translation both locales, locale
  validation, locale number formatting) + 5 theme tests (token
  completeness, cross-theme key parity, WCAG AA contrast for main
  text pairs, 4-pt spacing, fallback). Mobile has no tests yet
  (`--passWithNoTests`).
- `pnpm run lint` — **green** (3/3), including the no-hardcoded-strings
  rule, which caught and forced fixes for two accessibility-role
  literals during development.
- `expo config` — resolves correctly: SDK 58.0.0, Android package
  `app.studyplatform`, versionCode 1, minSdkVersion 29, dark UI.
- `expo export --platform android` — **Metro bundle succeeded**
  (Hermes bytecode bundle, 2.6 MB), proving monorepo Metro resolution
  (`watchFolders`/`nodeModulesPaths`), Babel config, Expo Router
  entry, and workspace package imports end to end.

## Not verified (honest limits)

- **Not run on a Galaxy S24+ or any emulator.** No Android device,
  emulator, or Android SDK exists in the build environment. The
  ROADMAP Stage 1 acceptance ("app builds and runs on Galaxy S24+",
  "EAS/local build path proven at least once") still requires the
  user's environment.
- No APK/AAB was produced; EAS Build was not run (needs the user's
  Expo account) and the local Gradle path was not executed.
- Hermes `Intl` coverage on-device (date/number formatting) is
  assumed from modern Hermes; confirm on the S24+ (noted in
  [I18N.md](I18N.md)).
- SDK 58 tooling requires Node ^22.13.0 || ^24.3.0 || ^26.0.0 ||
  >=27.0.0 (root `engines` updated accordingly). The user's current
  Node 20.20.1 is therefore **not sufficient** for local development
  anymore; verification here used Node 24. The user needs a newer
  Node installed locally before `pnpm install` / `pnpm dev`.

## How to run (user environment)

```bash
# Node ^22.13.0 || ^24.3.0 (SDK 58 requirement), pnpm 9.15.4
pnpm install
pnpm run typecheck && pnpm run lint && pnpm run test
pnpm dev   # then open in Expo Go on the Galaxy S24+
```

In the app: home screen (pt-BR) → "Abrir configurações" → switch to
English (US) and back; the whole UI re-renders immediately. The
language choice is intentionally not persisted yet (Stage 3).

## Known limitations carried forward

- Locale/theme preferences reset on app restart (persistence: Stage 3).
- No app icon/splash assets yet (Expo defaults); visual identity
  assets belong with Stage 3 visual patterns / Stage 10 themes.
- `packages/core` deferred to Stage 2, when domain entities and ports
  first exist.
