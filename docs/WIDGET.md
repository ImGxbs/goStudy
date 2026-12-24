# Android home-screen widget — preparation (Slice 7)

**Status: data + deep links ready; no widget ships yet, and none is
faked in Expo Go.** Android AppWidgets are native code: they cannot
exist in Expo Go and only make sense in the standalone APK Gabriel
approved. This document is the contract the standalone build will
implement, so the APK work is a native shell, not a redesign.

## What already exists (implemented and tested)

- **Data snapshot** (`buildWidgetSnapshot` /
  `parseWidgetSnapshot` in `apps/mobile/src/product/slice7-logic.ts`,
  unit-tested): `version`, `updatedAt`, `dateKey`, `dueCards`,
  `dailyDone`, `nextLessonTitle`, `deepLinks`.
- **Persistence**: per profile in `schema_meta` under
  `widget_snapshot_<profileId>` (device-local, never exported),
  written through the profile-guarded driver.
- **Refresh points**: Home/Progresso focus (alongside the Slice 5
  notification reconciliation, with the real daily-done flag) and
  the manual "Atualizar dados do widget" button in Settings › Dados
  / Praticar › Ferramentas › Modo escola, where the student can see
  exactly what the widget will show. The UI says plainly that a
  real widget only exists in the installed app.
- **Deep links** (scheme `gostudy` already in `app.json`, routes
  already live):
  - Questões do dia: `gostudy://practice?section=daily`
  - Flashcards vencidos: `gostudy://practice?section=flashcards&start=1`
  - Ouvir revisão: `gostudy://practice?section=listen`
  - Home: `gostudy://`

## What the standalone APK still needs (native work, not done)

1. An `AppWidgetProvider` (Kotlin) + `appwidget-provider` XML +
   RemoteViews layout (streak/daily state, due cards, next lesson,
   one tap into studying), registered via a local Expo config
   plugin under `apps/mobile/plugins/` so prebuild keeps it.
2. A bridge for the provider to read the snapshot: either a small
   native module that mirrors the snapshot into `SharedPreferences`
   whenever `refreshWidgetSnapshot` writes (preferred — the widget
   process should not open the SQLite database), or a
   `ContentProvider` over `schema_meta`. The snapshot JSON above is
   the exact payload either way.
3. `AppWidgetManager.updateAppWidget` after each snapshot write,
   plus a periodic update (e.g. 30 min) so due counts age honestly
   when the app is not opened. No network, no account, no push.
4. Verification on Gabriel's device with the real APK: add widget,
   tap each area, confirm deep links land on the right section,
   confirm counts match the app after studying, and confirm the
   widget survives profile switching (snapshot is per profile; the
   widget shows the active profile's data).

Until that native shell lands in the APK, nothing in the app
claims a widget exists — only that its data is prepared.
