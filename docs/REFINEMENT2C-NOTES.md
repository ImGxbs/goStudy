# Refinement 2 Slice C — in-app playback, read-aloud, focus, first opening, daily goal

Implemented 2026-12-22 after Gabriel authorized Refinement 2.
Scope: [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md) R2.2, R2.3, R2.4,
R2.9, R2.11 only. No other R2 items, no parked items, no themes.
The decluttered 4-tab structure (Início / Estudar / Praticar /
Progresso) is preserved. Automation-first, zero marking, answers
hidden pre-attempt, keyless/no paywall and offline-first are
unchanged.

## Dependency verdicts (evidence)

- **react-native-webview 14.0.1** — the version pinned for SDK 58 in
  the installed `expo@58.1.4` package's `bundledNativeModules.json`;
  Expo docs list it "Included in Expo Go". Added to
  `apps/mobile/package.json` + lockfile; Metro Android export
  bundles it successfully. No dev build needed.
- **expo-speech ~58.0.4** — same bundled-modules evidence
  (`"expo-speech": "~58.0.4"`), Expo docs "Included in Expo Go",
  recommended version ~58.0.4. Device TTS only, offline, no cloud
  voices.
- Install note: pnpm's atomic lockfile write hit an EPERM chown in
  the build VM (setgid workspace dir); the lockfile/node_modules
  updated correctly and `package.json` was edited to match the
  lockfile specifiers exactly. Lockfile diff is limited to the two
  new packages and their peer resolution.

## What shipped, item by item

1. **In-app lesson playback (R2.2)** — tap subject → lessons → tap
   lesson now watches **in-app** (hero flow), including the guided
   Estudar agora lesson block and ModuleHome/manage rows. Official
   embed only: `react-native-webview` hosting the
   youtube-nocookie iframe via the YouTube IFrame Player API. No
   stream extraction, no download, no ad skipping — ads/terms are
   exactly as YouTube serves them, and the player says so.
   Completion from embed progress: ENDED or furthest position
   ≥90% marks the lesson watched automatically; if the embed never
   reports position, accumulated playing time vs known duration is
   the stated heuristic; without a duration only the manual
   "Marcar como assistida" completes it. Watch progress persists
   (portable preference, capped at 300 lessons) and shows a
   progress bar. Owner-disabled embeds (error 101/150),
   unavailable videos and player errors fall back gracefully to
   "Abrir no YouTube" (external open); non-YouTube lessons keep
   external open. Opening still records lastOpenedAt + the R1.2
   resume pointer.
2. **Read-aloud (R2.3)** — device TTS (expo-speech), pt-BR/en-US
   following the UI locale, speed control (0.75/1/1.25/1.5x,
   persisted), pause/resume/stop (Android pause stops and resumes
   from the current chunk, since Android TTS has no pause).
   Surfaces: question statements with labeled options in Praticar
   modes, guided/placement/error runners, single-question solve,
   simulado and ENEM mock (statement only, never the answer);
   post-answer gabarito, commented-question entries and tutor
   explanations; AI summaries (flashcard backs never included);
   notes. Markup/images/URLs are stripped and math is spoken in
   school form via the existing spoken-math labels ("um meio",
   "x ao quadrado"). Long text is chunked on sentence boundaries.
   Answers are never read before an attempt: statement surfaces
   receive prompt+options only, explanation surfaces render
   post-answer only.
3. **Total focus mode (R2.4)** — one tap from Home or Progresso →
   Pomodoro: the island menu hides, a distraction-free overlay
   covers the (still mounted) screens, and the shared Pomodoro
   timer starts (focus phases record study sessions like the
   planning timer). Pause/resume inside; exit is deliberate
   (press-and-hold) with an always-visible emergency exit that
   leaves immediately — never trapped. Stated honestly in-app:
   focus is inside goStudy only, other apps remain reachable.
   Exiting restores the exact previous UI (screens/tab state were
   never unmounted).
4. **Guided first opening (R2.9)** — fresh profiles get a guided
   card on Home (builds on the declutter goal question): pick
   track/goal (decision 1) → ready-made modules seed/assemble with
   honest progress (watchable/total, study while preparing) →
   Estudar agora ready (decision 2). ≤3 decisions, skippable at
   every step, resumable after app kill (state is a portable
   preference), never a wall (the rest of Home stays usable), and
   the featured hero is never empty: the onboarding card is the
   featured surface on the goal step, the continue/preparing hero
   carries the other steps. Existing profiles with a goal or
   subjects are never dragged into it; skipped/done never
   reappears.
5. **Streak + daily goal (R2.11)** — the unified streak (any study
   counts: attempts, reviews, sessions, lessons, exams, daily)
   with the Stage 8 freeze rule (one freeze day per calendar week,
   Q5 approved) now surfaces with a daily-goal ring on Home and
   Progresso → Desempenho. The ring tracks minutes studied and
   questions answered today; reaching **either** target meets the
   goal (gentle, non-punitive). Targets are adjustable in
   Progresso (10–60 min / 5–30 questions, defaults 25/10).
   Freeze availability for the current week is stated honestly.
   Meeting the goal celebrates once per day (chip + pulse;
   reduced-motion settles instantly). No hearts/loss/ranking.

## Schema / format (additive only, no migration)

- **No schema migration** (v6 from Slice A remains latest) and no
  `.studyprofile` format-version change. New portable preference
  keys only: `lessonWatchProgress`, `readAloudRate`,
  `onboardingState`, `dailyGoal`, `dailyGoalCelebrated`. Older
  files lack them; older apps ignore them. All parsers are
  tolerant (junk falls back to defaults).
- Lesson completion reuses `completedAt`; focus sessions are
  normal Pomodoro study sessions; streak/ring totals derive from
  existing records.
- i18n: `refinement2c` namespace, pt-BR/en-US parity (57 keys,
  tested by the i18n suite).

## Code map

- Pure logic + tests: `apps/mobile/src/refinement/refinement2c-logic.ts`
  (+ `.test.ts`, 20 tests: embed id/URL/HTML honesty, message
  parsing, error classification, completion rules, spoken
  text/chunking/statement safety, focus exit/snapshot, onboarding
  surface/decisions, daily-goal ring/freeze/celebration).
- Service: `refinement2c-service.ts` (preference plumbing);
  `content-service.ts` gains `markLessonOpened`/`setLessonCompleted`;
  `performance-service.ts` exposes `todayKey`/`freezeAvailable`.
- UI: `src/components/refinement/lesson-player.tsx`,
  `read-aloud.tsx`, `slice-c-cards.tsx` (daily-goal ring, focus
  entry/overlay, onboarding card); wired into Estudar (subject
  lessons, ModuleHome, manage, notes), guided session, Home,
  Progresso (Desempenho + Pomodoro), tab layout (island hiding),
  and the question/summary/commentary surfaces above.
- `ui-store.ts`: ephemeral `focusMode` flag (never persisted).

## Verification

- Full suite: **583 tests green** (563 baseline + 20 new), 1
  skipped (pre-existing live test). Mobile 331, ai 44, core 51,
  db 36, discovery 77, i18n 6, profile 32, theme 6.
- Typecheck clean (mobile/core/i18n), ESLint clean (mobile app+src),
  Prettier applied to touched files.
- Metro Android export bundles successfully with the two new
  dependencies (no dev server started, no APK/EAS).

## Honest limits

- Embed playback needs network (YouTube serves the player); the
  player states this and offline content keeps working. Some
  videos disable embedding — those fall back to external open by
  design, never a workaround.
- Completion ≥90% trusts the embed's reported position; seeking
  near the end counts as watched (same as most players). The
  playing-time heuristic only applies when position is never
  reported.
- TTS voice quality/availability depends on the device's installed
  voices; a missing pt-BR voice falls back to the system default
  voice. Android pause re-speaks the current chunk on resume.
- Focus mode cannot block other apps or notifications (in-app
  only, stated in the UI); the Pomodoro timer is shared with
  Progresso, so entering focus while a free timer runs adopts the
  running timer state.
- Onboarding "preparing" progress reflects module assembly; on a
  slow connection the ready step may wait, but Estudar agora and
  ready lessons are usable immediately.
- Daily-goal minutes count recorded study sessions (Pomodoro,
  guided, manual); time in the embed player counts toward lesson
  completion, not session minutes, until a session is recorded.
- Not device-verified yet: checklist below.

## Device checklist (Galaxy S24+, Expo Go)

1. Estudar → tap a subject → tap a lesson: it plays **in-app**
   (official YouTube player, ads as served). Watch/seek past 90%
   or finish: lesson shows watched back in the list. Close and
   reopen: progress bar retained.
2. Find a video with embedding disabled (or go offline): graceful
   message + "Abrir no YouTube" works; manual mark still works.
3. Praticar → start a mode: "Ouvir" reads the statement + options
   in pt-BR (math spoken as at school), speed cycles, pause/stop
   work, and nothing reveals the answer. After answering, gabarito
   and commentary can be read aloud. Notes and an AI summary too.
4. Home → Modo foco total: island disappears, Pomodoro counts
   down; a plain tap on exit does nothing, hold exits, emergency
   exit leaves instantly; UI returns exactly as before. Focus
   minutes appear in Progresso sessions.
5. Fresh profile (or new profile): guided card → pick ENEM →
   preparing progress with honest counts → Estudar agora works;
   skip path lands on a useful Home and never reappears.
6. Home/Progresso: daily-goal ring advances with questions and
   Pomodoro minutes; reaching either target celebrates once;
   adjust targets in Progresso → Desempenho; streak + freeze-day
   note are shown; enable reduced motion and confirm the
   celebration is static.
