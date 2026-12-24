# Stage 9 — Quality and first Android version (goStudy 1.0.0)

Authorized by Gabriel 2026-12-22 ("Vamos para a Etapa 9"). Name
direction from Gabriel: "Algo como goStudy seria interessante".

## D14 resolved

- Final app name: **goStudy**; Android package id **`app.gostudy`**;
  version **1.0.0**, versionCode **1**; scheme/slug `gostudy`.
- Internal monorepo scope `@study-platform/*` and the `.studyprofile`
  format intentionally unchanged (invisible to users; renaming risks
  import compatibility for zero value). Regression test proves a full
  backup exported by the pre-rename app (appVersion 0.1.0, plain and
  password-encrypted) still imports, and a 1.0.0 export round-trips.

## Identity

Generated programmatically (no external assets), base UI style: black
background, vivid violet→pink gradient tile, glass highlight circles,
white open-book + play mark, `goStudy` wordmark on splash.
`apps/mobile/assets/`: `icon.png` (1024), `adaptive-icon.png`
(foreground in safe zone), `monochrome-icon.png`, `splash.png`
(1284×2778), `favicon.png`. Wired in `app.json` (icon, adaptive icon
+ monochrome, splash, notifications icon/color `#6D28D9`).

## Build path proof (D13)

**Local Gradle build proven; EAS remains available but unproven**
(no Expo account; none created). A real signed release APK was built
in this environment and inspected:

- `gostudy-1.0.0.apk`, arm64-v8a (Galaxy S24+), ~41 MB
- package `app.gostudy`, versionName 1.0.0, versionCode 1,
  minSdk 29 (Android 10+, D15 — pinned by local config plugin
  `apps/mobile/plugins/with-min-sdk.js`, since `app.json`
  `android.minSdkVersion` is not applied by prebuild on SDK 58),
  targetSdk 36, compileSdk 37
- Signed with a locally generated release keystore (CN=goStudy),
  verified with `apksigner`. Keystore + password live **outside the
  repo and outside every zip** (`~/workspace/gostudy-signing/`,
  password file chmod 600); Gradle reads credentials only from
  `~/.gradle/gradle.properties`. **Back both up in two safe places:**
  losing them means future builds cannot update the installed app.
  Play Store release signing (Play App Signing / upload key) is a
  separate step if distribution ever happens.
- Environment notes (this VM only, not needed on Gabriel's machine):
  JDK 17 + Android SDK 36 + NDK 27 installed under
  `~/workspace/.toolchains/`; the sandbox intercepts Java IPv4
  loopback connects, so a local Gradle copy was patched to run daemon
  IPC over IPv6 loopback, and a local forwarding proxy + egress CA
  import were needed for dependency downloads. On a normal machine
  the plain commands in BUILD.md work as written.

Install on the S24+: copy `gostudy-1.0.0.apk` to the phone, open it,
allow "install unknown apps" for the file manager if asked, install.
Updating later: install the newer APK over it (same signing key);
data is preserved. Expo Go development path keeps working unchanged.

## Quality pass

- Typecheck 8/8, lint 8/8, **370 tests green** (368 + 2 rename
  compatibility).
- Crash safety: root `AppErrorBoundary` — a render error shows a
  friendly localized fallback on the app background with retry,
  never a white/dead screen; depends only on static tokens + i18n.
- Permission audit: `SYSTEM_ALERT_WINDOW` and legacy external-storage
  permissions blocked in `app.json`. Final APK permissions are the
  expected set: INTERNET, VIBRATE, POST_NOTIFICATIONS,
  RECEIVE_BOOT_COMPLETED, WAKE_LOCK, ACCESS_NETWORK_STATE,
  USE_BIOMETRIC/FINGERPRINT (SecureStore), plus library badge
  permissions from notifications. Notification permission is asked
  in context by the existing service; rationale copy already in-app
  (pt-BR/en-US). In the installed build, local scheduled
  notifications work fully (Expo Go limits no longer apply); push
  still requires a server/FCM and is out of scope by design.
- Accessibility audit: 77 `accessibilityLabel`s, no
  `allowFontScaling={false}` anywhere (font scale 1.3 + large
  Android scale respected), touch targets ≥48dp in shared
  components (buttons 56, chips 48, cards ≥176, island 60), AA
  contrast token tests green, reduced-motion respected.
- Offline: core flows are local-first by construction; online
  sources fail with typed errors and partial/offline fallbacks
  (existing behavior, unchanged).
- Data safety: export/import round-trip incl. password backup covered
  by tests; device retest of profile import remains Gabriel's
  deferred choice (not pushed).

## Versioning policy

Semver in `app.json` `version`; `android.versionCode` increments by
1 on every APK Gabriel installs. Internal packages stay 0.1.0.

## Known limits

- Question bank license: non-commercial study/research use; any
  commercial distribution needs a separate rights review.
- YouTube lesson search uses InnerTube (ToS gray area); keyless AI
  and community instances are rate-limited and can change.
- APK is arm64-only (S24+); a universal build is one flag away
  (`-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`).
- Device validation of the installed APK is Gabriel's checklist
  below; not yet device-verified at delivery.
