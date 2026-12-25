# Building the Android App

Decision D13: **EAS Build is the primary path; a local Gradle build is
the proven fallback**, so the project is never hostage to a hosted
service. **Stage 9 (2026-12-22) proved the local path**: goStudy
1.0.0 (`app.gostudy`, versionCode 1, minSdk 29) signed release APK
built locally and inspected; see [STAGE-9-NOTES.md](STAGE-9-NOTES.md).
EAS remains available but unproven (no Expo account). The milestone
APK 0.1 (goStudy 1.1.0, versionCode 2, 2026-12-23) was built the
same local way; see [APK-0.1-NOTES.md](APK-0.1-NOTES.md).

## Prerequisites

- Node.js 20+ and pnpm 9.15.4 (`packageManager` field pins it;
  `corepack enable` or a direct pnpm install both work).
- From the repository root: `pnpm install`.

## Run in development

```bash
pnpm dev            # = pnpm --filter @study-platform/mobile start
```

Then open the project in Expo Go on the Galaxy S24+ (same network) or
an Android emulator. Note: Expo Go is fine for the Stage 1 foundation;
once native modules beyond Expo Go arrive, use a development build
(`eas build --profile development` or local build below).

## EAS Build (primary)

Profiles are defined in `apps/mobile/eas.json`:

| Profile | Output | Use |
|---|---|---|
| `development` | APK, development client, internal | Daily development with native modules |
| `preview` | APK, internal distribution | Installable test builds for the S24+ |
| `production` | AAB (app bundle) | Store release (Stage 9+, only with explicit permission) |

```bash
cd apps/mobile
npx eas-cli login                 # requires the user's own Expo account
npx eas-cli build --platform android --profile preview
```

EAS Build runs in Expo's cloud and requires an account; that is why
the local path below must stay proven.

## Local Gradle build (fallback, no account)

Requires Android Studio / Android SDK + JDK 17 on the build machine.

```bash
cd apps/mobile
npx expo prebuild --platform android   # generates android/ (do not hand-edit blindly)
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# APK in app/build/outputs/apk/release/app-release.apk
```

Release signing reads `GOSTUDY_STORE_FILE`, `GOSTUDY_STORE_PASSWORD`,
`GOSTUDY_KEY_ALIAS`, `GOSTUDY_KEY_PASSWORD` from
`~/.gradle/gradle.properties` only (patch the generated
`android/app/build.gradle` signingConfigs.release as in
STAGE-9-NOTES.md after each prebuild). Signing is fail-closed:
release tasks abort with a clear error when any `GOSTUDY_*`
property is missing or the keystore file does not exist — a
release build never falls back to the debug key. CI
(`.github/workflows/ci.yml`) runs typecheck/lint/tests only: no
APK, no signing, no secrets. A separate manual workflow
(`.github/workflows/build-apk.yml`, `workflow_dispatch` only) can
build the APK on GitHub Actions from Gabriel's phone — signed
release only from GitHub secrets (fail-closed), or a no-secrets
debug test APK; see
[GITHUB-ACTIONS-APK.md](GITHUB-ACTIONS-APK.md) (pt-BR). It is
local-only until a push with `workflow` permission is approved,
and has not been executed yet. Install: copy the APK to the phone and open
it; updates install over the previous version, keeping data, as long
as the same keystore signs them.

`expo prebuild` output (`android/`) is generated; whether to commit it
is decided when Git use is authorized. Re-running prebuild with
`--clean` regenerates it from `app.json`.

**Stale-icon trap (bit APK 0.2):** Gradle packages the mipmaps already
inside `android/`, not `assets/icon.png`. If the icon/splash assets in
`app.json` change after prebuild, the APK silently keeps the old icon.
Before every local APK build, either re-run prebuild or run
`python3 tools/sync-android-icons.py` from the repo root, which
regenerates launcher/foreground/monochrome mipmaps, notification and
splash drawables, and the generated colors from the current assets.

## Signing — read before the first release build

- Android requires every APK/AAB to be signed. Debug builds use a
  debug key; release builds need **your own keystore**.
- **Back up the keystore and its passwords in at least two safe
  places.** Losing it means you can never update the installed app
  under the same package id again — users would have to uninstall
  (losing local data) to install a differently-signed build.
- Never commit the keystore or its passwords to the repository
  (`.gitignore` already covers `*.keystore`). EAS can hold credentials
  for you, but keep an exported backup anyway:
  `npx eas-cli credentials`.
- Package id is final since Stage 9: `app.gostudy` (D14 resolved
  2026-12-22). The first release keystore already exists outside the
  repo; back it and its password up in two safe places.

## Minimum Android version

Android 10 (API 29)+, set as `android.minSdkVersion` in `app.json`
(decision D15).
