# Milestone APK 0.1 — goStudy 1.1.0 (2026-12-23)

Authorized by Gabriel ("gerar o apk da 0.1"). This is the milestone
build after Stages 0–10, Refinements 1–2, the pre-APK all-areas
package, vestibulinhos, question-bank/flashcard simplification,
visual audit, lesson/module quality audit (catalog v3, 138 modules /
962 lessons), speed/fluidity, hooks-crash fix, card-stack animation,
Primeira vitória (first-win) and Fechar os loops de aprendizagem.
Front 3 of NEXT-FRONT-PROPOSALS.md (verification + profile repair)
was folded into this build.

## Artifact

- File: `gostudy-0.1.apk` (Gabriel's milestone name)
- Package `app.gostudy`, versionName **1.1.0**, versionCode **2**
  (above the installed 1.0.0 / versionCode 1, so it installs over it
  keeping all data)
- minSdk 29 (Android 10+, D15), targetSdk 36, compileSdk 37
- arm64-v8a only (Galaxy S24+); universal build is one flag away
- Size: 41,535,021 bytes (~39.6 MiB)
- SHA-256:
  `c39b8dd94775693d3e36e71f728c1b9b3926a4d52aa8e77dd0fbc0dbc31c8e36`
- Signed with the **same release keystore** as goStudy 1.0.0
  (CN=goStudy); certificate SHA-256
  `0132cc6da9437f8dec14ea059de34a6fa242a92e60525a0d19e8dccee6879f5d`,
  verified identical to `gostudy-1.0.0.apk` with `apksigner`
  (v2 scheme). Keystore + password stay outside the repo and
  outside every zip (`~/workspace/gostudy-signing/`); Gradle reads
  credentials only from `~/.gradle/gradle.properties`.
- **Back up the keystore and its password in two safe places.**
  Losing them means no future build can update the installed app;
  the only path would be uninstall (losing local data) + reinstall.

Install: copy `gostudy-0.1.apk` to the phone, open it, allow
"install unknown apps" for the file manager if asked, install over
1.0.0. Data, profile and progress are preserved (same package +
same signing key + higher versionCode).

## What changed for this build

- Version bump 1.0.0 → 1.1.0, versionCode 1 → 2 (`app.json` +
  mobile `package.json`).
- `RECORD_AUDIO` added to `android.blockedPermissions` (no voice
  feature exists; a plugin default must never reintroduce a mic
  permission). Final APK audited with `aapt2 dump permissions`:
  no RECORD_AUDIO, no legacy external storage, no
  SYSTEM_ALERT_WINDOW.
- **Profile repair (Front 3)**: existing profiles now receive the
  repaired catalog-v3 lesson lines. On first foreground after the
  update, `repairExistingLessonLines` runs once per profile per
  prebuilt catalog version (device-local meta flag, set only after
  every module succeeds; the planner is idempotent, so a partial
  run simply re-runs). Rules
  (`src/catalog/profile-repair-logic.ts`, 8 tests):
  - only seeded lessons (goStudy path-meta header + YouTube ref)
    are ever replaced; manual lessons are never touched;
  - completed / opened / favorited / note-, playlist- or
    tag-referenced lessons are protected and kept even when the
    repaired line no longer contains them (parked after the line,
    progress fields untouched);
  - unstarted, unreferenced seeded lessons outside the repaired
    line are soft-deleted; missing repaired lessons are inserted,
    unless the student had deleted that exact video from the
    module before (tombstone respected);
  - questions, flashcards, attempts and all other progress are
    not part of the repair and cannot be lost by it.
- Nothing else changed: no new features in the milestone build.

## Permission audit (final APK)

Dangerous (runtime-asked, in context): `CAMERA` (photograph a
question / flashcard photo — three flows request it in context with
pt-BR rationale; new vs 1.0.0 because the photo features landed
after Stage 9), `POST_NOTIFICATIONS` (local study reminders, asked
in context). Normal: `INTERNET`, `ACCESS_NETWORK_STATE`,
`ACCESS_WIFI_STATE` (Wi-Fi-only downloads toggle; new vs 1.0.0),
`VIBRATE`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED` (reschedule local
notifications), `USE_BIOMETRIC`/`USE_FINGERPRINT` (SecureStore),
plus library badge/install-referrer permissions from
expo-notifications. No microphone, no storage, no overlay, no
location, no contacts.

## Standalone-only verification (as far as the binary allows)

- Follow-system theme: `userInterfaceStyle: "automatic"` +
  expo-system-ui; MainActivity `configChanges` in the binary
  includes `uiMode`, so OS light/dark switches re-render live
  without restart. Final proof is on-device (checklist below).
- Notifications: expo-notifications service/receivers, default
  icon/color meta-data, `POST_NOTIFICATIONS` and
  `RECEIVE_BOOT_COMPLETED` present in the binary; local scheduled
  notifications work standalone (Expo Go limits do not apply).
  Push still requires a server/FCM and stays out of scope.
- Widget prep: deep-link scheme `gostudy` present in the binary
  and the widget data contract + deep links ship in code
  (docs/WIDGET.md). There is **no native AppWidget provider** in
  this APK — that remains future work, by design; nothing in the
  UI pretends a widget exists.

## Build path

Local Gradle (proven Stage 9 path; EAS still unproven, no account):
`expo prebuild --platform android`, re-apply the
`signingConfigs.release` patch in `android/app/build.gradle`
(credentials from `~/.gradle/gradle.properties` only), then
`gradle assembleRelease -PreactNativeArchitectures=arm64-v8a`.
VM-only notes: IPv6-loopback Gradle copy + forwarding proxy +
egress CA import (the sandbox CA had rotated since Stage 9 and was
re-imported into the JDK 17 cacerts; `GRADLE_USER_HOME` must point
at `/home/hatch/.gradle`, since Java's `user.home` is `/root` here).
On a normal machine the plain BUILD.md commands work as written.
Build: 568 tasks, successful. No Git, no EAS.

## Verification

- Typecheck 8/8, lint 8/8, **1119 tests passed + 1 skipped**
  (1111 baseline + 8 new profile-repair tests).
- `aapt2 dump badging/permissions` + `apksigner verify
  --print-certs` on the final APK (values above); native libs
  arm64-v8a only.
- Source zip `gostudy-apk-0.1-source.zip` excludes node_modules,
  .expo, .turbo, android/, keystore and secrets; secret scan clean
  (see delivery report).

## Device checklist (Gabriel, S24+)

1. Install `gostudy-0.1.apk` over 1.0.0 — profile/progress intact.
2. Open a module whose line was repaired in the audit (e.g.
   Direito Civil → Responsabilidade civil, Espanhol, Inglês
   gramática): lessons should be the repaired line; any lesson you
   had completed/opened/favorited is still there.
3. Switch the phone to light theme with the app open (theme set to
   "system"): app follows without restart; switch back.
4. Enable a study reminder and confirm the notification arrives
   (and after a reboot, if convenient).
5. Photograph a question (camera permission asked in context, in
   Portuguese); confirm no microphone permission is ever asked
   (Settings → Apps → goStudy → Permissions: no Microphone).
6. Cold start, Praticar session, flashcard flip/card-stack,
   Liquid Glass theme — the late-2026-12-22 surfaces still
   awaiting device confirmation.

## Known limits

- Device validation is Gabriel's checklist above; computer tests
  are not phone proof (bit 5× before).
- Profile import retest remains deferred by Gabriel's choice.
- Question bank license: non-commercial study/research use.
  YouTube lesson search is InnerTube (ToS gray area); keyless AI
  and community instances are rate-limited and can change.
- APK is arm64-only; some math notations still do not render
  (deferred, needs a concrete failing example).
- No native Android widget yet (data contract + deep links only).
