# Pre-APK 0.1 package — progress

Package approved by Gabriel on 2026-12-22 (see
`docs/IMPROVEMENT-PROPOSALS.md`, pre-APK package, and
`docs/PROBLEM-SURVEY.md`). Gabriel then expanded scope the same day:
improvements in all areas before the APK, including post-APK
proposals and vestibulinho tracks (ETEC and similar).

**Status 2026-12-22: Slices 1–9 implemented.** 962 tests passing,
1 skipped; typecheck and lint clean in all 8 packages; expo config
goStudy/`app.gostudy`/SDK 58 with `userInterfaceStyle: automatic`;
expo export Android OK (Hermes 7.4 MB). No APK built — milestone APK
only after Gabriel approves this result on device. Device
verification (S24+/Expo Go, later standalone APK) remains pending
for the items each slice lists as honest remaining.

## Slice 1 — release safety core (implemented 2026-12-22)

Scope: M1 cross-profile write isolation, M2 transactional backup,
M3 DB recovery, M10 local diagnostics, M8-lite versioned loaders.
No other slice items were implemented. The 4 tabs, automation-first
flows, answers-hidden rule, keyless operation, themes, i18n parity
and accessibility patterns are preserved.

### M1 — Cross-profile write isolation

Central mechanism in `apps/mobile/src/services/profile-guard.ts`:

- Every profile-scoped service captures a `ProfileToken`
  (`profileId` + generation) synchronously at entry and writes only
  through a guarded driver (`resolveProfileContext` /
  `requireProfileContext`). The guarded driver asserts the token is
  still current before every `run`/`exec`/`transaction` (recursive
  into transaction drivers), so a stale async completion landing
  after a profile switch aborts with `StaleProfileError` instead of
  writing into the new profile. Reads may complete; loaders discard
  by generation (M8-lite).
- The driver carries `profileScopeId`; repositories in
  `packages/db` refuse, on scoped drivers: entities of another
  profile, moving an existing row to another profile, referencing a
  parent row of another profile (or a missing parent), soft-deleting
  another profile's row, preferences/meta keys of another profile
  (including writing `active_profile_id`), and profile/device row
  writes (`CrossProfileWriteError`). Unscoped drivers keep legacy
  behavior for import/restore/seeding.
- `performProfileSwitch` drains registered queues first (resume
  writes, auto-track assembly cancellation; `allSettled`, 5 s cap so
  a hung drain cannot hang the switch), bumps the generation, applies
  the persisted switch, then publishes the new profile with a fresh
  generation — tokens from before/during the switch stay stale,
  including A → B → A. Import replace/merge invalidates the
  generation under the same profile id.
- Audited/threaded services: content, learning, planning (including
  device-global notification reconciliation), practice, refinement
  1/2b/2c/2d + resume store + AI tools, catalog/module-prep/
  auto-track, AI/automatic-AI/discovery save loops, settings,
  profile export/import, backup config. Long-await paths (AI
  generation, discovery, module prep, backup folder picker) assert
  the token before saving.

### M2 — Transactional backup

- `exportSnapshot` (`packages/db`) reads every collection
  sequentially inside **one transaction** — auto-backup and export
  snapshots are consistent, never torn by interleaved writes.
- `.studyprofile` already carries `manifest.json` +
  `manifest.sha256` + per-collection counts/hashes; new
  `verifyProfileFileBytes`/`profileFileSha256`
  (`packages/profile`) full-parse and hash-verify bytes read back
  from storage.
- Auto-backup (`runBackupNow`) writes a `.tmp` file in the SAF
  folder, reads it back, verifies hash + manifest (with password
  when encrypted), then renames to the final name (direct-write +
  re-verify fallback if SAF rename fails, deleting a torn final).
  Retention runs only after a verified backup landed; the previous
  backup is kept on any failure. `lastBackupAt` /
  `lastBackupFile` / `lastBackupSha256` / `lastVerifiedAt` update
  only after verification; a failure records `lastError` and leaves
  `lastBackupAt` untouched.
- A recorded backup whose file is missing from the folder no longer
  suppresses the stale reminder or the due check
  (`effectiveLastBackupAt`; reminder/due paths list the folder
  best-effort).
- Cache exports (profile export, module share) use the same
  temp-write + read-back verify + rename helper.

### M3 — DB recovery

- Open path (`profile-service`): `PRAGMA quick_check` +
  `foreign_key_check` on existing databases; migrations run with a
  `beforeMigrate` hook that takes an online-backup rollback copy
  (`study-platform-pre-migration-v<from>-to-v<to>.db`, older copies
  pruned best-effort) before the first pending migration — if the
  copy fails, the migration does not run.
- Integrity/migration/open failure (or a too-new schema) sets a
  recovery state instead of crash-looping; the root layout renders
  `DatabaseRecoveryScreen` with honest exits: restore a
  `.studyprofile` backup (password flow when encrypted; backup is
  fully verified before anything is quarantined), export the raw
  database file, start fresh quarantining the corrupt file
  (renamed with sidecars, never deleted), or retry opening. A
  too-new database only offers raw export + retry (updating the app
  is the fix; the old build must not replace it).
- A rejected open promise is not cached forever; retry/recovery
  actions can proceed. i18n pt-BR/en-US (`recovery.*`).

### M10 — Local diagnostics

- `diagnostics-logic.ts`: bounded ring buffer (200 entries),
  sanitized at write time — bearer tokens, API-key shapes,
  `key=value` secrets, emails, URL query strings, long opaque blobs
  and absolute paths are redacted; messages truncated; stacks keep
  function names only. No study content, no keys.
- `diagnostics-service.ts`: persists JSON in the document
  directory (outside SQLite, so it survives DB corruption),
  serialized writes, failures swallowed. Global uncaught-error
  handler chained in the root layout; error boundary logs render
  errors; DB recovery and backup failures log entries.
- No SDK, no server, no automatic sending. Export only on explicit
  tap in Settings → Data (`DiagnosticsSettingsCard`, share sheet),
  with count, empty state and clear-with-confirm. i18n
  (`diagnostics.*`).

### M8-lite — Versioned loaders

- `apps/mobile/src/store/loader-gate.ts`: each load is stamped with
  (sequence, profile generation); only the latest load for the
  still-current profile may land. Per-profile snapshot cache serves
  the last landed data immediately on remount and is cleared on
  profile generation change, so another profile's snapshot is never
  shown.
- Applied to the tab loaders: Home (focus load incl. onboarding and
  assembly refresh), Study (gate + cached `StudyData`), Practice
  (gate + cached `PracticeData`, replacing the ad-hoc sequence).

### Tests added

- `packages/db/test/release-safety.test.ts` — scoped-driver
  isolation (entity/move/FK/soft-delete/preferences/meta/profile/
  device), single-transaction snapshot, integrity check,
  `beforeMigrate` hook semantics.
- `packages/profile/test/verify-on-write.test.ts` — plain/encrypted
  verification, torn/corrupted rejection, whole-file hash.
- `apps/mobile/src/services/profile-guard.test.ts` — stale tokens
  A → B → A, guarded writes abort, recursive transaction guard,
  drain ordering/failure/hang cap, context resolution.
- `apps/mobile/src/services/diagnostics-logic.test.ts` — redaction,
  truncation, ring cap, malformed storage, export shape.
- `apps/mobile/src/services/db-recovery-logic.test.ts` —
  classification, quarantine/rollback/sidecar names, safe exits.
- `apps/mobile/src/store/loader-gate.test.ts` — latest-only,
  profile-switch discard, per-profile snapshot cache.
- `apps/mobile/src/refinement/refinement2d-logic.test.ts`
  (extended) — missing recorded backup re-arms reminder/due,
  config hash fields, temp-name retention exclusion.

### Honest remaining / device verification

Computer-side tests do not prove phone behavior. Still needs
Gabriel/device (or coordinator APK) verification:

- Recovery screen end-to-end on a deliberately corrupted/migrating
  DB, including SAF/document-picker restore, raw DB share, and
  quarantine-then-fresh start.
- SAF folder rename behavior for auto-backup temp → final (fallback
  path exists, unproven on device), and backup reminder re-arming
  when the recorded file is deleted from the folder.
- Global diagnostics handler + Settings export share sheet.
- Profile switching mid-assembly/mid-AI-generation on device
  (stale-write aborts are unit-proven; UX of the discarded
  completion is not).
- Scoped-repository FK/owner lookups add queries to bulk writes
  (prebuilt seeding); watch first-run seeding time on device.

Other pre-APK slices remain unimplemented and unauthorized until
Gabriel approves each one.

## Slice 2 — network deadlines, dead-video repair, report-question, silent-catch audit (implemented 2026-12-22)

Migration **v8** (additive only, protected by the Slice 1
rollback-copy hook): lesson `video_health` /
`video_health_checked_at` / `video_health_failures` /
`video_replaced_from_ref` / `video_replaced_at`, question
`quality_flagged_at`. Old `.studyprofile` files import with
defaults; new fields round-trip.

### M4 — Network total deadlines + cancellation on every fetch path

Shared primitives in `packages/core/src/deadline.ts`
(`createDeadline`, `combineSignals`, `abortableSleep`): one total
budget per operation, per-attempt caps shrink with the remaining
budget, operation expiry maps to typed `timeout`, deliberate
cancellation to `cancelled`. Discovery and AI HTTP wrappers share
the same model (`totalTimeoutMs` + internal deadline).

Provider totals: keyless YouTube search 60s across
InnerTube/Invidious/Piped (was ~8min worst case), expanded bank
100s across batches/retries/pacing, keyless video metadata 20s,
official metadata 60s with partial map, official YouTube search +
duration enrichment 45s (enrichment expiry keeps candidates),
oEmbed probe 10s. ENEM API and OpenTDB are single-request paths
under the same wrapper. AI keyless chain keeps 150s but queue
wait now counts; Pollinations catalog/alias retries share the
budget; connection tests share 30s across providers.

Mobile operations (`NETWORK_BUDGETS` + `startNetworkOperation`,
profile-guard generation scoped): search 65s, practice prepare
150s, placement 120s, ENEM mock prepare 240s, module-prep run
300s, AI generation 160s, essay correction 420s across
chunks+synthesis, connection test 35s, video-health/metadata run
120s. Profile switch (incl. A→B→A and import invalidation) aborts
in-flight fetches, not just writes — auto-track assembly included.
Partial results are kept and reported honestly (partial session /
mock / placement / module outcomes); cancellation returns home
silently instead of a generic error. UI exit/unmount cancellation:
practice preparing (cancel button + Android back), discovery
searches, AI screen, summary/tutor/hint panels, essay, photo,
placement, ENEM mock, settings connection tests, explicit
complete-modules. Negative lesson-search cache no longer records
cancellation/deadline as a dead query.

Known limit: remote images in question rendering (RN `Image`) have
no fetch deadline API; placeholder/error behavior is unchanged.

### Dead-video detection + automatic replacement (866 prebuilt lessons)

Keyless oEmbed probe (`probeVideoAvailability`): 200 →
available, 401/404 → gone, network/timeout/other → unknown.
Unknown changes nothing (offline-safe, stamp untouched). First
gone → `suspect`, re-probe only after ≥6h (later session); second
gone → `dead` and silent in-place replacement in the same run.
Player embed error 100 marks suspect/dead and kicks repair;
embed-disabled (101/150) is alive and never marked. Session
budget: 24 probes (concurrency 4, stops after 4 consecutive
unknown), max 2 replacement searches, 120s total; priority dead →
due suspect → unknown → stale ok (>30d), unfinished first.
Replacement uses live keyless lesson search, excludes refs already
in the topic and the dead ref, requires 3min–2h duration and
title/module token overlap, ranks by overlap then views. The
lesson row is repaired in place — id, topic, order, completion,
last-opened, favorite, watch progress and path metadata preserved;
channel attribution line is swapped to the new video and a
"substituída automaticamente" note + chip (with accessibility
label) record the swap. Runs in background on app
open/foreground and from the Settings YouTube card (manual check
shows probed/replaced/under-watch counts). No prompt, no marking,
no progress loss.

### Report-question quality flag

One tap in the post-attempt annotation bar (renders only in
`noteVisible` contexts — never pre-attempt, never reveals an
answer): sets `quality_flagged_at`, hides the question from every
draw/bank/search/count/exam/list/most-missed (repository-enforced),
preserves attempts/provenance, and queues a same
subject/topic/difficulty replacement (cap 20, merged duplicates).
Next practice preparation fills up to 3 queued needs through the
normal expanded → ENEM → OpenTDB → AI chain even when the session
quota is already full; fulfilled needs are consumed. Flagged
prompts/external refs stay in fill dedup so the same broken item
is never re-fetched as a fresh copy. Undo chip covers accidental
taps.

### M12 — Silent-catch audit

`logBestEffortFailure(code, error)` / `bestEffort` in diagnostics:
expected cancellation/stale-profile stays silent, everything else
meaningful logs a sanitized warn record. Swept: background runs
(auto-backup, metadata refresh, video health, stored settings),
auto-track state/seed/assembly, module-prep (lesson search cache,
channel memory, adaptive signals, per-module failures via
`onError`), practice/placement/ENEM fill phases, AI cache and
auto-save, summary/photo auto-save, resume/guided persistence,
watch-progress/completion saves, notifications, planning sync,
achievements, replacement queue. User-relevant failures still
surface in UI; deliberate cancellation no longer shows generic
errors. Pure parse fallbacks and Slice 1 recovery-internal catches
remain silent by design.

### Tests added

- `packages/core/test/deadline.test.ts` (11) — budget, parent
  abort, remaining/timeoutFor, combine, sleep.
- `packages/discovery/test/deadlines.test.ts` (9) — keyless chain
  total, valid-empty partial, expanded timeout/cancel, probe
  available/gone/unknown, metadata totals, official partials.
- `packages/ai/test/deadlines.test.ts` (5) — hanging provider,
  queue wait counts, queued cancel, test-connection budget,
  Pollinations alias budget.
- `packages/db/test/slice2.test.ts` (5) — v7→v8 migration
  defaults, field round-trips, flagged exclusion + opt-in, dedup
  keys, probe-queue ordering/cap/counts.
- `apps/mobile/src/services/network-deadline.test.ts` (7) —
  profile-switch/import abort, parent cancel, dispose, expiry.
- `apps/mobile/src/services/slice2-logic.test.ts` (9) — queue
  parse/merge/cap/consume, health state machine, replacement
  selection/preservation/attribution.

Suite: 737 → **783 passed, 1 skipped**; typecheck and lint green
in all 8 packages (run per package; no pnpm binary in this
environment, turbo cannot resolve the package manager).

### Honest remaining / device verification

- Real mobile-data timeouts and partial-session UX on device;
  profile switch mid-fetch; TalkBack/font scaling on the new
  cancel/report/replaced chips.
- oEmbed behavior for private vs deleted vs embed-disabled videos
  against live YouTube; replacement quality on real prebuilt
  modules (token-overlap ranking is heuristic).
- Background video-health run in the standalone APK vs Expo Go;
  first full pass over 866 lessons takes ~36 sessions at 24
  probes/session by design (dead/suspect prioritized).
- Remote question images still have no fetch deadline (RN limit).

## Slice 3 — themes, keyboard, performance, accessibility, data saver (implemented 2026-12-22)

Scope: M5 follow-system standalone, M6 contrast matrix, M7
keyboard, M9 performance budget + automatic low-end mode, M11
TalkBack/large-font golden paths, storage/data-saver controls.
New SDK 58 dependencies (installed, lockfile updated):
`expo-system-ui ~58.0.7`, `expo-device ~58.0.5`,
`expo-network ~58.0.6`. No schema migration: new settings ride
additive preference/meta keys (`lowEndMode`, `wifiOnlyFills`),
dual-written like theme/font; older `.studyprofile` files simply
lack them.

### M5 — Follow-system theme in the standalone binary

- `app.json`: `userInterfaceStyle: "dark"` → `"automatic"` plus
  the `expo-system-ui` config plugin (writes
  `expo_system_ui_user_interface_style`); the committed `android/`
  `strings.xml` carries the same value so the native project is
  consistent even without a fresh prebuild. AppCompat DayNight
  parent and `uiMode` in `configChanges` were already in place.
- `ThemeProvider` sets the native root-view background from the
  active theme via `SystemUI.setBackgroundColorAsync`, so
  transitions/overscroll never reveal the platform default in
  either scheme.
- Verified here: `expo config --type public` resolves SDK 58,
  `userInterfaceStyle: automatic` and the plugin list. **Honest
  limit:** only the standalone APK can prove `useColorScheme()`
  follows the OS (Expo Go masks exactly this); device/APK check
  remains — toggle OS dark/light with theme = Sistema and confirm
  One UI dark/light swaps live without restart.

### M6 — Muted-text AA contrast matrix, all 8 themes

- New programmatic matrix (`packages/theme/test/contrast-matrix.test.ts`):
  muted/placeholder/disabled and semantic text on every surface
  they are really rendered on, area text + badge over both
  gradient stops, every `on*` pair; translucent glass composites
  over the brightest ambient backdrop (worst case). All AA 4.5:1
  (glass-tile icon glyphs 3:1 non-text).
- Failures found and fixed: Liquid Glass muted on glass tiers
  (3.86–4.43) → muted `#EAF2FF`, brightest tiers darkened
  (surfaceBright/surfaceContainerHighest alpha), semantic text
  brightened (primary/secondary/tertiary/success/warning/error),
  badge surface white-tint (3.53) → dark glass `rgba(0,0,0,0.22)`.
- Neutral muted on vivid area gradients measured 2.75–4.02 where
  ListRow/TextField/SectionHeader/Segmented sat inside area cards.
  Fixed structurally: `AreaSurfaceContext` — components on a
  gradient use `onContainer`/`onContainerMuted`; neutral Card
  resets the context. Settings credits body likewise.
- Disabled was group opacity 0.5/0.55 (2.2–3.8:1). AppButton and
  answer OptionRow now use explicit AA disabled palettes
  (muted on container tiers, matrix-tested) + accessibilityState;
  busy keeps full contrast.

### M7 — Keyboard covering FAB/bottom fields

- Root cause: Android `adjustResize` shrinks the window, so the
  island tab bar, FAB and return pill ride up above the keyboard
  and land on the focused field/bottom actions.
- While the keyboard is open (RN Keyboard events; Samsung
  Keyboard and Gboard alike) the island, FAB and return pill hide
  and return on dismiss (`ux/keyboard-logic.ts`, unit-tested).
- Scroll-to-focused: every `TextField` (essay, annotation, search,
  edits, photo transcription, settings — all share the component)
  scrolls fully into the keyboard-shrunk viewport on focus, after
  the resize animation; taller-than-viewport fields (font 1.3
  essay) align their top. Caller `onFocus` still runs.
- DB recovery password screen gets KeyboardAvoidingView +
  `keyboardShouldPersistTaps="handled"`.

### M9 — Performance budget (4 GB class) + automatic low-end mode

- Detection (`device-profile-logic.ts`, unit-tested): weak =
  total RAM ≤ 4.5 GiB (the 4 GB class reports ~3.7 GiB) or
  Android API ≤ 30, from expo-device with `Platform.Version`
  fallback, keyless/on-device. Unknown signals never degrade a
  device. Manual override auto/on/off in Settings > Dados always
  wins; the detection verdict is shown honestly there.
- Low-end disables: native blur (glass-logic gate), ambient
  gradient/blobs, specular lines, decorative shapes/icons on area
  cards, entrance cascades, float loop, flashcard flip, feedback
  travel, chip/island pop + indicator spring, section/tab slide
  (short fade only), progress-bar animation. List windows shrink
  30 → 12 (question bank, flashcards, exam review).
- Virtualization audit: no FlatList anywhere — lists live inside
  the Screen ScrollView, where nested virtualization is an
  anti-pattern; the long lists (question bank/flashcards/exam
  review) already render incrementally and now page smaller in
  low-end. Lesson rows are bounded per module; search candidates
  are provider-capped. Native blur was already opt-in for at most
  two static surfaces per screen and only in Liquid Glass.
- Startup/bundle notes: Hermes + New Architecture on, R8/shrink
  in release config; app source ~2.7 MB, prebuilt lesson lines
  ~108 KB, assets ~140 KB, question content never ships (runtime
  fetch + local bank). No bundle-size regression expected from
  Slice 3 beyond the three small Expo modules. **Honest limit:**
  cold-start/frame numbers on a real 4 GB device can only come
  from the release APK; Expo Go numbers are meaningless.

### M11 — TalkBack + large-font golden paths

- Audited first opening → Estudar agora → question → flashcards →
  backup: roles/labels/states were largely present; fixes:
  island tab label, sticky module header, lesson/module titles no
  longer truncate to one line (tab grows, titles wrap at font
  1.3 + OS scale); flashcard back is a polite live region;
  progress bars keep role + value; disabled states announced.
- Regression guard `ux/golden-path-audit.test.ts`: no
  `numberOfLines={1}` on golden-path surfaces, primary targets
  ≥ 48 dp (buttons 56, chips 48, rows/fields 56, options 64,
  island 60), roles/live regions present.
- **Honest limit:** real TalkBack traversal order and 1.3-font
  layout on device remain to verify; the audit guards the
  measurable invariants only.

### Data saver (Brazilian reality)

- Wi-Fi-only fills toggle (Settings > Dados): automatic fills —
  practice top-up, module preparation (lesson cache hits stay
  free), placement/ENEM mock fill, background dead-video probes
  and metadata refresh — wait for Wi-Fi/Ethernet; cellular, VPN,
  tethering, unknown and offline block (protect the prepaid
  franchise). Local content keeps studying; sessions start
  partial honestly. Explicit user actions (manual search, AI,
  essay, photo, connection tests, forced refresh taps) are never
  gated. Network type via expo-network, cached 5 s per chain.
- Cache controls: per-category sizes + clear with confirm —
  lesson-search cache, current profile's AI cache (M1-scoped
  delete), temporary export files. Study content (questions,
  lessons, flashcards, notes, saved photo solutions) is never
  listed or cleared. `MetaRepository.listByPrefix/delete` added
  with scope asserts + tests.

### Tests added

- `packages/theme/test/contrast-matrix.test.ts` (6) — M6 matrix.
- `apps/mobile/src/services/device-profile-logic.test.ts` (15) —
  weak-device detection, override, Wi-Fi gate, cache sizes.
- `apps/mobile/src/ux/keyboard-logic.test.ts` (6) — keyboard
  visibility + scroll-to-focused geometry.
- `apps/mobile/src/ux/golden-path-audit.test.ts` (4) — M11 audit.
- Extended: settings-logic (Slice 3 settings), glass-logic
  (low-end blur gate), db release-safety (meta cache list/delete).

### Honest remaining / device verification

- M5 follow-system in the standalone APK (OS toggle, theme =
  Sistema) — unprovable in Expo Go by construction.
- Keyboard on Samsung Keyboard + Gboard at font 1.3: essay,
  annotation, search, photo transcription, settings fields;
  island/FAB hide-and-return feel.
- TalkBack traversal of the golden path and large-font layout on
  Gabriel's S24+; low-end mode forced on (Settings > Dados) to
  eyeball blur/animation/decoration removal, plus a real 4 GB
  device if available for cold-start/frame budget.
- Wi-Fi-only fills on mobile data (practice/module prep wait,
  manual search/AI still run) and cache clear sizes vs Android
  app-storage numbers.

## Slice 4 — learning science + AI guardrails (implemented 2026-12-22)

Migration **v9** (additive only, M3 rollback copy): attempt
`confidence` (guess/sure, nullable), `context`
(practice/pretest/placement/exam, default practice), `hint_level`
(0-3). Old `.studyprofile` files import with defaults; new fields
round-trip. Everything else is derived on-device from
attempt/question/topic history (`src/learning-science/slice4-logic.ts`),
so it recomputes identically after import and needs no further
schema. No new network paths; profile-guard/network budgets from
Slices 1-2 unchanged (the only new write, pretest-skip meta, is
profile-guarded).

### Confidence + hypercorrection

One optional tap "Chutei / Tenho certeza" in every answering
surface (Praticar incl. Simulado, guided/error/placement runner,
single-question solve) — never blocks confirming, tap again
clears. High-confidence errors lead every return queue
(Revisar, Estudar agora, error notebook sort + chip) and get
contrastive post-answer feedback (chosen vs correct,
deterministic) plus a contrastive tutor prompt. Lucky guesses
are told they return to confirm mastery; calibrated certainty is
affirmed. No guilt copy anywhere.

### AI guardrails

Attempt first: the hint panel only offers hints after the student
has a draft (even a guess/partial), then a 3-level ladder
(1 concept, 2 strategy/first step, 3 parallel example with
different values) — no level reveals the answer, eliminates
options or computes the result; the existing leak guard still
discards leaking hints, now cached per level. Highest level used
is recorded on the attempt; assisted correct answers (level >=2)
are not consolidation/Elo-full evidence. Tutor renders only with
a recorded attempt (notebook passes the latest attempt).
Recall-before-summary: summary tap first asks a brief optional
recall (skippable, text never leaves the device), then the
summary lists key points missing from the recall via a labeled
deterministic comparison. Photo solving keeps its approved flow
with an attempt-first nudge; the solved question still enters
the bank for practice.

### Pre-test before theory

New modules (no lessons completed) offer 2-3 unscored "chute sem
medo" items (unseen, easy/medium, subtopic-varied) in the module
home; skip is one tap and remembered per profile; lessons are
never gated. Pretest attempts are excluded from mastery,
estimates, Elo, error return, accuracy and most-missed stats. A
variant (different question, same concept) returns spaced via
Revisar priorities and the Estudar agora wrong block once a later
day/study happened, until re-asked or the concept consolidates.

### Interleaving confusable types

Confusable pairs from taxonomy (sibling subtopics sharing name
tokens) + error co-occurrence, attempted topics only — never
first exposure. Discrimination sets alternate A B A B inside
Revisar (after due wrong returns) and Fixação (swapped in
preserving Gabriel's quota/one-hard rule), labeled with a
"Tipos parecidos misturados" chip.

### Successive relearning

"Two correct retire" is replaced: retirement needs correct
answers in spaced sessions (distinct days; same-day retries and
hint-assisted corrects do not count) AND concept consolidation
(>=3 spaced sessions incl. a variant question and an interleaved
occurrence), with a 3-spaced-session fallback when the bank has
no variant (no permanent debt wall). Error notebook shows
reason/hypercorrection/consolidation chips; module mastery takes
the consolidated-concept fraction (score + an explainable
mastered path at >=60% consolidated, >=8 graded, >=75%).

### Difficulty calibration

Banca prior offsets (Fuvest/Unicamp/ITA harder, ENEM neutral,
unknown neutral — heuristic starting priors, labeled as such)
plus a local per-subject Elo from scored history (K decays,
assisted/guess evidence half-weight, pretest excluded, empirical
per-question shrinkage). Draws order toward mode success bands
(daily ~87%, Fixação/guided ~77%, Revisar ~75%, Desafie-se ~45%;
Simulado keeps the exam distribution). The goal estimate adjusts
each simulado by its mean question rating and labels itself
difficulty-adjusted. **INEP TRI priors are not used**: TRI item
parameters live in INEP microdata, which is not legitimately
available offline/keyless in-app today (large external download,
year/area/position item matching against bank provenance, and a
license/attribution review for bundling). Banca priors + local
Elo are the honest calibration until that is done properly; the
estimate is never presented as a TRI score.

### Prerequisite remediation + incidence + guess detector

Repeated submodule errors (>=3 wrong, >=50% over >=4 graded)
suggest the previous sibling/module with its next lesson and
easy questions: shown in the module home, easy questions
auto-inserted first in Estudar agora practice and as Revisar
priorities — suggestion only, nothing locks. Incidence =
official-bank topic frequency on this device x weakness
(shrunk), labeled bank frequency (not official exam weight);
it orders Estudar agora practice and moves frequent+weak
modules earlier in the reverse schedule. Guess detector:
fast (<10s, or <20s when declared "Chutei") + hard + correct
enters spaced return in 3 days as "confirmar domínio" (declared
"Tenho certeza" exempts); one spaced non-guess correct retires
it, a wrong answer converts it to a normal error return.

### Tests added

- `src/learning-science/slice4-logic.test.ts` (17) — calibration,
  guess detector, consolidation criteria/evidence rules, pretest
  draw/variant, confusable pairs/discrimination alternation,
  banca priors/Elo/bands/adjusted fraction, remediation,
  incidence, hint ladder/tutor/recall guardrails.
- `refinement-logic.test.ts` (extended) — successive-relearning
  retirement (consolidated + fallback + same-day non-session),
  hypercorrection-first/confirm-last ordering, pretest
  exclusion, confirm retirement, mastery consolidation path,
  difficulty-adjusted estimate, incidence reverse priority.
- `practice-logic.test.ts` (extended) — discrimination/priority
  injection in Revisar, band-centered Fixação, quota-preserving
  discrimination swap.
- `packages/db/test/slice4.test.ts` (2) — v8->v9 additive
  upgrade with defaults, field round-trip, pretest excluded from
  accuracy/most-missed.
- `packages/ai/test/study-tools.test.ts` (extended) — hint
  ladder prompts per level, contrastive tutor prompt.
- i18n `learningScience.*` pt-BR/en-US parity.

Suite: 817 -> **841 passed, 1 skipped**; typecheck, lint and
prettier green in all 8 packages (run per package; no pnpm
binary in this environment).

### Honest remaining / device verification

- Confidence chips, hint ladder, recall step and pretest panel
  on Gabriel's S24+ (TalkBack order, font 1.3, one-hand reach);
  contrastive feedback wording feel.
- Pretest is per module start, not per individual lesson/concept
  inside a started module; variant return rides Revisar/Estudar
  agora rather than appearing immediately after the lesson.
- Prerequisite lesson is suggested (module home) and its easy
  questions auto-insert; the guided lesson block itself is not
  replaced by the prerequisite lesson.
- Banca priors are heuristics awaiting real calibration data;
  INEP TRI remains unbundled for the licensing/matching reasons
  above. Elo needs ~20+ attempts per subject to stabilize.
- Photo solving still shows the solution on tap (approved R1.11
  flow) with an attempt-first nudge, rather than enforcing an
  attempt before revealing.

## Slice 5 — retention / motivation / micro-sessions (implemented 2026-12-22)

No schema migration. Portable preference `retentionSettings`
(intention preset, rest weekdays, weekly target — additive
`.studyprofile` key, older files get defaults); device-local
schema_meta per profile for notification-budget state and the
resumable retention session (`retention_state_<profileId>`,
`retention_session_<profileId>`, profile-guard scoped, drained on
profile switch). Pure decisions in
`apps/mobile/src/retention/slice5-logic.ts`, service in
`slice5-service.ts`, surfaces in
`components/retention/retention-cards.tsx`. Principles preserved:
automation-first, answers hidden pre-attempt (compositions carry
ids; existing runners render), keyless/offline, guilt-free copy
(i18n `retention.*`, pt-BR/en-US parity), 4 tabs unchanged.

### Presence-minimum + weekly consistency headline (B1)

Presence (1 question, 1 card, 1 lesson or 2 minutes) is computed
separately from the daily goal and shown as its own line in the
Home daily-goal strip and the Progresso goal card — missing the
goal never reads as failure when presence was kept. Weekly
consistency (active days vs planned target, default 5 with Sunday
planned rest, rolling last-7, completed-weeks-met) is the headline:
Home greeting subtitle and the top of Progresso › Desempenho.
The streak (with its one-freeze-per-week rule) is preserved below
it as a secondary metric, freeze availability still stated.

### Notification budget (B3, local only)

One retention nudge at a time, identifier `retention-<dateKey>`
(max 1/day by construction), scheduled at the anchor hour —
implementation-intention preset or the student's median study
hour — clamped to 07:00–20:45 (never late, sleep protected).
None on a day presence was already kept (Home/Progresso sync
reconciles; answering/grading/completing a lesson cancels today's
pending nudge immediately), none on planned rest days, no late
catch-up. Non-response decays the next nudge out (1 → 2 → 4 → 7
days, accounted exactly once); studying resets decay. Copy is an
invitation ("quando quiser, 5 minutos já contam"), never guilt.
Explicit user-set task/Pomodoro reminders are the student's own
and are not retention nudges; the budget governs the nudge.
Choosing an intention preset is the opt-in moment that requests
the OS permission if still undetermined.

### Micro-sessions "Tenho 5/10 minutos" (E4)

Home entry (and Progresso) starts a session composed only from
on-device content — due cards, due errors, current-module
questions — so it is offline by construction: no fill chain, no
network, no AI. 5 min ≈ 3 cards + 1 error + 2 current-module
questions; 10 min doubles it; estimates use an honest time model
(card ≈ 0.4 min, question ≈ 1.2 min) and short pools fill from
the other local pools. Exact resume: phase, card index/revealed/
queue, question index, own drafts and attempt ids persist on
every step (serialized, profile-guarded); an unfinished session
resumes as-is from any entry point and survives across days.
Primary actions are full-width (one-hand); completion records a
study session once (presence/XP). Session lives in Praticar
(`section=micro`), the 5 modes hub is unchanged.

### Return after absence (B2)

Gap of ≥3 full days without study triggers return mode: a
guilt-free Home/Progresso card showing accumulated progress
(lessons/questions already built), the reverse plan recalculated
from today (regenerated once per gap when an exam goal exists —
pending generated tasks never pile up overdue), overdue reviews
redistributed under the daily cap with an honest days-to-clear,
and a light first session ("Começar leve", presence-sized,
familiar content). Estudar agora also composes light on the
first day back. Dismissible per gap; nothing is framed as debt.

### Weekly closing + replan; load budget (B7/B6)

Progresso closing card (Home shows the closing line on
Sunday/Monday): active vs target days, suggested rest weekdays
(least-active over 4 weeks, Sunday kept), gentle target ramp,
one-tap replan that adopts rest/target and regenerates the
reverse schedule. Load budget from due cards/errors: review caps
(30/20/15 cards, 6/5/4 errors per day by level), new content
pauses in guided/micro compositions when the backlog is high
(≥80 due cards or ≥25 due errors), flashcard review starts with
today's capped slice. Explicit Praticar modes keep Gabriel's
specified counts (Revisar 15–20 is his rule, not capped here).
Rest is planned: rest weekdays carry no nudge and no presence
ask; studying on them is bonus, never required.

### Implementation intention (A14/B4)

One-tap presets — Ao acordar, No caminho, Depois da
escola/trabalho, Depois do jantar, Antes de dormir (20:30, still
non-late) — on Home until chosen and always in Progresso; the
chosen preset sets the notification anchor.

### Night review + morning retest (A13)

Evening (18–22) offer: light review of today's due errors +
cards; its question ids are remembered and lead the next
morning's (5–11) retest, falling back to yesterday's wrong
answers. No retention notification fires at/after 21:00.

### Exam-eve pack + Sunday review (parked P.1/P.2)

Exam tomorrow/today (from the study goal): consolidation pack —
due errors, easy confidence questions, due cards, checklist and
rest copy, no new heavy content. Sunday: week errors + weak-topic
questions + due cards, alongside the weekly closing. Both are
retention sessions with the same exact-resume machinery.

### Generic simulado resume slot (M12 decision)

**Decision: an unfinished generic simulado does NOT claim the
Home continue hero.** It is a long exam-like session the student
deliberately parked; the hero belongs to the daily rhythm
(continue lesson, Estudar agora, Praticar/ENEM resume — ENEM and
quick mocks keep the hero). The generic simulado instead has an
exact-resume slot at the top of the Praticar hub ("Continuar
simulado", answered/total), rebuilding questions, index, drafts,
attempts and timer exactly. No proposal/code evidence contradicted
this; it closes the M12 known-unknown as decided.

### Tests added

- `apps/mobile/src/retention/slice5-logic.test.ts` (36) —
  presence paths; weekly consistency/target/rest/completed weeks;
  intention anchors + 07:00–20:45 clamp + median anchor; settings
  parsing; notification budget (one/day, anchor instant in
  America/Sao_Paulo, none-if-studied, rest skip, no late catch-up,
  decay gate/intervals, exactly-once accounting, reset on study);
  load budget levels/caps/pause-new + redistribution; return gap;
  weekly closing suggestions; micro 5/10, backlog, return-light,
  fill, empty compositions; night/morning/exam-eve/Sunday
  compositions + timed offers; session parse/heal/exact-resume
  state; generic-simulado hero decision.
- `packages/core/test/core.test.ts` (extended) — new
  `retentionSettings` preference key. i18n `retention.*` parity
  via the existing i18n suite.

Suite: 841 → **877 passed, 1 skipped**; typecheck, lint and
prettier green in all 8 packages (run per package; no pnpm binary
in this environment).

### Honest remaining / device verification

- Notification delivery on the standalone APK (permission prompt
  from the intention tap, anchor firing, cancel-on-study, decay
  across real days) — Expo Go/local scheduling behavior and
  battery-optimization limits (R5) can only be proven on device.
- Home now carries one more compact card (weekly + micro +
  intention until chosen); check the declutter feel and scroll on
  Gabriel's S24+ at font 1.3, TalkBack order of the new card,
  chips and session runner, one-hand reach of pause/continue.
- Micro-session content quality when the current module has few
  local questions (fills from errors/easy; never fetches) and
  exact resume after killing the app mid-question/mid-card.
- Return-mode trigger in real life (gap ≥3 days), plan
  regeneration side effects on agenda tasks, weekly replan
  adopting rest days; exam-eve pack the day before a real exam
  date; night→morning retest across midnight/timezone travel.
- Load-budget thresholds (80 cards / 25 errors) are starting
  heuristics; pause-new applies to guided/micro/flashcard review,
  not to explicit Praticar modes or module preparation fills.

## Slice 6 — content wave (implemented 2026-12-22)

Scope: official calendar + bureaucracy alerts, lei-seca Direito
pack, essay theme bank/repertório/pre-checks/essay-in-simulado,
grouped base-text questions, layered commented questions, FSRS
optimizer + leech handling. Pure logic in
`apps/mobile/src/content/slice6-logic.ts` (+ tests); FSRS fitting
and leech detection in `packages/core/src/learning.ts`. No schema
migration: fitted FSRS parameters ride the existing portable
`scheduling` preference (additive fields, older files get
defaults). Principles preserved: automation-first, answers hidden
pre-attempt, keyless/offline-first, guilt-free, 4 tabs (new
sections live in Praticar › Ferramentas), profile guard on writes,
Slice 5 notification budget, Slice 3 data saver.

### Official calendar + bureaucracy alerts

Embedded versioned data (`CALENDAR_DATA_VERSION` 1, verified
2026-12-22) with per-entry source + edition and "confira no
edital" everywhere. ENEM first (isenção, inscrição, pagamento,
local/Cartão de Confirmação, provas, gabarito, resultado) plus
Sisu/Prouni/Fies January–February windows and
Fuvest/Unicamp/Unesp/UERJ/UPE windows. Only dates verified in
official sources are exact (confirmed tail of the 2026 cycle:
UPE SSA gabarito definitivo até 04/01/2027 and desempenho até
05/03/2027 per the official SSA manual; ENEM 2026 resultado
18/01/2027 per Inep). Everything for the next cycle is a
recurring month window anchored on the last verified edition
(ENEM 2025/2026, Sisu/Prouni/Fies 2026, Fuvest/Unicamp/Unesp
2026, UERJ 2027, UPE SSA 2026) and labeled as a window — exact
future dates are never invented. Alerts share the Slice 5
budget: max 1 app-initiated notification/day across retention
nudge + calendar alert (calendar wins its day, nudge suppressed
and not counted as ignored), anchor clamped 07:00–20:45, exact
dates alert D-30/7/1, windows only remind 14 days ahead to
confirm in the edital. Calendar section in Praticar ›
Ferramentas with source links.

### Lei-seca Direito pack

16 short official excerpts (Constitucional 4, Administrativo 4,
Penal 4, Civil 4) — legal texts are excluded from copyright
(Lei 9.610/1998 art. 8º, IV) — each with Planalto attribution
and a full-text link; honest coverage stated in UI (starter
pack, not the codes). Deterministic cloze (key-term blanking),
true/false (verbatim vs single-term swap) and matching
(which device is this excerpt?) generated from the articles,
answers revealed only after the attempt; grounded AI case
prompt (article-only) as the optional keyless plus; Planalto
HTML article extractor for optional runtime fetch (caller keeps
deadline + data-saver gates; embedded excerpt is the offline
fallback). Practice section in Praticar › Ferramentas with area
filter.

### Essay theme bank + repertório + essay in simulado

10 factual past ENEM themes (2016–2025, title only; motivator
texts link-only to INEP's provas page) + 6 original training
themes labeled as training, 6 original repertório summary cards
with productive-use hints, and the C5 five-element checklist —
all in the Redação section, one tap sets the theme.
Deterministic pre-checks run before any AI correction (length,
paragraphing, C5 signals in the conclusion, connective variety,
theme keywords, first-person opinion marks), fully offline.
Generic simulado gains an essay slot (default on, can turn
off): theme drawn for the session, +60 min on the timer, banner
in the session pointing to the Redação section for writing/
correction.

### Grouped base-text questions

Base-text extraction from prompt markers/quoted blocks, stable
group keys, whole-group draws (`drawGrouped`) and post-draw
group completion (`expandDrawToGroups`: siblings pulled in
adjacent, trailing singles trimmed, groups never split) wired
into Fixação/Revisar/Simulado draws. Língua estrangeira choice
(inglês/espanhol, one tap in simulado setup) filters the other
language out of the pool; non-language questions are untouched.

### Layered commented questions

Commentary layers ordered official → lei-seca-grounded (official
article excerpt when the question references a pack device) →
AI cached (offline after first generation) → user, origin always
labeled (new "Lei seca (texto oficial)" chip), duplicates
collapsed, coverage chip still presence+origin only pre-attempt.
Generate-on-first-error decision encoded and tested: AI
commentary only after a wrong attempt, only when no layer
exists, online and not data-saver-blocked; the existing tutor
cache is the offline store.

### FSRS optimizer + leech

Coordinate-descent log-loss fitting over the 19 FSRS parameters
with a shrinkage penalty, gated at ≥300 reviews and ≥20 cards
(below that, published defaults stay and the UI says so),
shrunk toward defaults with weight n/(n+1000), accepted only if
it beats defaults on the same history; fitted parameters
persist in the scheduling preference (profile-guarded) and are
used by grading/previews through `SchedulingOptions.parameters`.
Leech detection (≥8 lapses, or ≥50% again over ≥10 reviews)
with guilt-free actions (split/rephrase/example/rest) and a
session cap of 3 leeches in the due queue (deferred cards stay
due, never dropped). Optimizer + status in the FSRS settings
card.

### Honest remaining / device verification

- Calendar windows must be re-verified when each 2027 edital
  publishes; confirmed entries should then replace windows
  (data version bump). Alert delivery on the standalone APK
  (permission, battery limits) remains device-only proof.
- Lei-seca pack is 16 articles; expanding coverage is content
  work, and the runtime Planalto fetch path is extractor-only
  (no automatic fetching ships in this slice).
- Essay slot theme/writing hand-off is a banner + timer; the
  essay itself is written/corrected in the Redação section, not
  inside the simulado runner, and is not part of the simulado
  score.
- Base-text grouping depends on prompt markers/quoted blocks in
  bank content; questions whose base text is only in an image or
  unmarked remain singles.
- FSRS fitting quality on real histories (the gate means most
  students stay on defaults for a long time, by design); leech
  thresholds are starting heuristics.

Suite: 877 → **905 passed, 1 skipped** (23 new Slice 6 content
tests + 5 FSRS optimizer/leech tests); typecheck and lint green
in all 8 packages, prettier applied to touched files (run per
package; no pnpm binary in this environment).

## Slice 7 — product wave (implemented 2026-12-22)

Scope: saved filter presets + capacity-aware hours/day plan,
storage/data controls extension, TTS "Ouvir revisão" queue,
accessibility presets, school-hours mode, widget preparation,
Anki txt/csv + cloze/typed-answer cards, mind maps from summaries.
Pure logic in `apps/mobile/src/product/slice7-logic.ts`, service in
`slice7-service.ts`, surfaces in
`components/product/slice7-cards.tsx`. No schema migration:
portable preference `slice7Settings` (presets, hours/day,
accessibility, school window — additive `.studyprofile` key) and
device-local `widget_snapshot_<profileId>` meta. Principles
preserved: automation-first, answers hidden pre-attempt/reveal,
keyless/offline, guilt-free, 4 tabs (new sections in Praticar ›
Ferramentas), profile guard on writes, Slice 5 notification
budget, Slice 3 data saver.

### Filter presets + capacity-aware plan

Question bank: one-tap save of the current Gran-style filters
with an automatic name (subject/topic/banca/year/state — no
typing), apply/delete chips, cap 12, sanitized on load.
Progresso › meta: "Quantas horas por dia?" (0.5–4h chips) with an
honest verdict — fits (modules/days/minutes), or re-scope (how
many of the modules fit, how many defer, what hours/day would fit
everything, guilt-free). Generating the reverse schedule now
honors the declared capacity: only the prioritized modules that
fit become agenda tasks, redistributed evenly across study days
so no day exceeds the declared minutes; the weekly goal follows
the re-scoped count. Deferred modules are reported, never debt.

### Storage/data controls (Slice 3 extension)

Settings › Dados now also reports sizes for the downloaded
question bank, lesson metadata (titles/descriptions/URLs) and
summaries/flashcards — informational only (`clearable: false`,
no clear button, service refuses), because that is study content.
New clearable category: discovery metadata (lesson-channel
memory, YouTube refresh and video-health summaries, current
profile only). Existing lesson-search/AI-cache/temp-export clears
and Wi-Fi-only fills unchanged.

### TTS audio queue — "Ouvir revisão"

Praticar › Ferramentas › Ouvir revisão: offline queue interleaving
saved summaries (notes), already-attempted errors (correction is
post-attempt by construction; unattempted questions never enter)
and due flashcards (front spoken, back only after the explicit
"Mostrar e ouvir a resposta" reveal). Device TTS only
(expo-speech), play/pause/resume/previous/next/stop, progress,
Android pause = stop + re-speak current chunk (same honest model
as read-aloud). No YouTube audio extraction anywhere.

### Accessibility presets

Settings › Acessibilidade: leitura fácil (at least 1.15 type +
1.55 line height, without overwriting the font-size choice),
alto contraste (maximal-contrast token override over any theme:
muted becomes full-strength, outlines visible, blur/decoration/
gradients flattened), ler para mim (question statement read
aloud on open — statement only, never the answer), tempo extra
no simulado (+25%/+50%, applied to the generic simulado pacing
and every ENEM mock part; essay slot keeps its own +60 min).
Presets persist portably and re-apply on startup/profile switch.

### School-hours mode

Toggle + window presets (07:00–12:30, 13:00–18:00, 07:00–17:00,
Mon–Fri): retention nudge, calendar alerts and agenda task
reminders that would fire inside the window are silenced (dropped
for that slot, no guilt catch-up; Pomodoro phase-end alerts stay,
that is an active session). "Pacote do dia" composes due cards +
pending errors + next lessons from on-device content, and the
printable one-page sheet (capped HTML, pack + up to 3 summaries,
no answers/flashcard backs) shares for printing before school.

### Widget preparation (standalone-only)

Data snapshot (due cards, daily done, next lesson, deep links to
Questões do dia / flashcards / Ouvir revisão / Home) persisted
per profile and refreshed on Home/Progresso focus; Settings ›
Dados and Modo escola show exactly what the widget will display
with honest copy that a real widget only exists in the installed
APK. Contract + remaining native work in `docs/WIDGET.md`.
Nothing is faked in Expo Go.

### Anki import/export + cloze/typed-answer

Export: Anki-importable text (tab-separated, `#separator/#html/
#columns` headers, cloze fronts verbatim). Import: txt/csv
(tab/semicolon/comma, quoted fields, header-row skip, HTML
unescape, cap 2000, malformed rows counted, duplicates by front
skipped, subject chosen once, source `imported`/`anki`).
**.apkg is not parsed**: it is a zip carrying its own SQLite
collection (plus media), and the mobile bundle has no zip reader;
the UI says so and points to Anki's text export instead. Cloze
creation is one sentence + term (auto-blanked); review and list
render cloze blanked pre-reveal (the raw `{{c1::…}}` never shows
the answer) and filled post-reveal. Typed-answer check for cloze
and short backs in review: diacritics/case-insensitive,
right/try-again only, reveal stays explicit.

### Mind maps from summaries

Praticar › Ferramentas › Mapa mental: a saved summary becomes
center + branches (headings/bold terms/"Termo:" lines) + leaves
(bullets), capped for a phone screen, with an accessible text
equivalent. Deterministic and offline; no AI needed.

### Tests added

- `apps/mobile/src/product/slice7-logic.test.ts` (15) — settings
  parsing/sanitizing, preset upsert/cap/remove + auto-name,
  capacity fit/re-scope/suggestion, assignment re-scope respecting
  daily capacity, extra-time percents, school-hours detection in
  America/Sao_Paulo + reminder silencing, day pack + printable
  page (escaping, no answers), listening queue interleave +
  reveal-only backs + no unattempted errors, cloze parse/build/
  filled + typed-answer matching, Anki export→import round-trip
  (cloze/tags), csv/semicolon/header/malformed/dedupe, mind-map
  branches, widget snapshot + deep links.
- `packages/core/test/core.test.ts` (extended) — `slice7Settings`
  preference key. i18n `slice7.*` + `dataSaver.cache*` pt-BR/en-US
  parity (103 keys) via the existing i18n suite.

Suite: 905 → **920 passed, 1 skipped**; typecheck, lint and
prettier green in all 8 packages (run per package; no pnpm binary
in this environment).

### Honest remaining / device verification

- TTS queue and ler-para-mim on Gabriel's S24+ (voice quality,
  Android pause/resume chunk behavior, TalkBack order, one-hand
  controls while walking); alto contraste/leitura fácil eyeball
  across themes at font 1.3.
- School-hours silencing against real scheduled notifications in
  the standalone APK (permission/battery limits), printable sheet
  opening/printing from the share target he actually uses.
- Anki round-trip against a real Anki/AnkiDroid text export from
  Gabriel's collection (field conventions vary); .apkg remains
  unparsed for the zip/SQLite reason above.
- Widget native shell (AppWidgetProvider + SharedPreferences
  bridge + config plugin) is APK work — see `docs/WIDGET.md`;
  only data/deep links are proven here.
- Capacity re-scope uses the same 40 min/module estimate as the
  reverse schedule; real module times vary, so the verdict is a
  planning estimate, labeled as such in the copy.

## Slice 8 — vestibulinhos first-class (implemented 2026-12-22)

Gabriel: "Quero incluir também estudos para vestibulinhos como
etec e afins". Eight institution tracks grouped under their own
age-appropriate section ("Vestibulinhos: entrar no ensino
médio/técnico", for 9º ano/fundamental → médio) in the goal
picker, catalog exploration and Simulado setup — never mixed into
the main goal cards, one tap each, zero marking: choosing the
institution auto-adds its ready-made subjects/modules with
prebuilt lessons. Catalog v2: 13 tracks, 30 subjects, 134
modules, 928 prebuilt lessons.

**EsPCEx is deliberately excluded**: it is admission after ensino
médio, not fundamental → médio; it stays in concursos/military
bancas. EPCAR fits (fundamental completed, ~14–18 per edital).

### Coverage per institution (honest)

Formats are from the last verified edition found 2026-12-22 and
always shown with "confira no edital". Own-bank counts are the
gated upstream pool observed that day (official gabarito,
confidence ≥ 80, non-duplicate).

| Institution | Subjects (ready-made) | Simulado format | Essay | Question bank |
|---|---|---|---|---|
| ETEC/Centro Paula Souza | Português EF, Matemática EF, Ciências EF, História EF, Geografia EF | 50 q, 4h | none | own `etec` ~100 gated (thin), similar pool tops up |
| COTUCA/Unicamp | Português EF, Matemática EF, Ciências EF, Redação EF | 36 q (12/12/12), 3h30 | scored argumentative | own `cotuca` ~518 gated |
| COTIL/Unicamp | Português EF, Matemática EF, Ciências EF, História EF, Geografia EF, Redação EF | 48 q, 4 alternatives, 3h30 | short essay 8–12 lines, zero eliminates | own `cotil` ~316 gated |
| IFSP / IFs | Português EF, Matemática EF, Ciências EF, História EF, Geografia EF | 30 q (Português 15 + Matemática 15, IFSP default), 3h | none | **no own bank** — similar pool only, labeled |
| Colégio Pedro II | Português EF, Matemática EF, Redação EF | 20 q (10+10, EM regular), 3h | scored, 20–25 lines | own `cp2` ~255 gated |
| Colégio Militar | Português EF, Matemática EF, Redação EF | 40 q (20+20), 4h30 | writing eliminatory (apto/inapto) | **no own bank** — similar pool only, labeled |
| FAETEC | Português EF, Matemática EF | 40 q (20+20), 3h30 | none | **no own bank** — similar pool only, labeled |
| EPCAR | Português EF, Matemática EF, Inglês EF, Redação EF | 48 q (16/16/16), 5h20 | scored | own `epcar` ~416 gated |

Honest limits baked into UI copy (`vestibulinho.*` i18n) and the
institution card (catalog + Simulado setup): format, entry/age
note, documented variants, source (official vs public summary)
and coverage. Variants documented, not silently merged: ETEC
edital fixes BNCC areas, not a per-subject split — the simulado
distribution (13/13/12/6/6) is labeled an app estimate; ETEC
Canto/Dança/Regência/Teatro aptitude test; other IFs vary (many
40 q across 5 subjects) while the default simulado follows IFSP;
Pedro II integrated technical variant (7/7/6 + essay); Colégio
Militar mainly 6º ano entry, few 1º ano EM places, age limits,
per-school exams; EPCAR minimum 5 per part plus later
health/psychological/physical stages.

### Content

New subject `redacao-ef` (argumentativo, produção, revisão) and
new EF modules: Português leitura avançada; Matemática razão e
geometria avançada; Ciências física inicial e química inicial;
Inglês gramática. The 9 new module lines were generated live in
the VM with the existing prebuilt generator (keyless YouTube
search, same identification engine/quality gates; existing 125
lines seeded from shipped chunks and preserved): quality
82–97, 6–7 lessons each, 134/134 modules, median quality 92,
mean 91.4, zero modules below the 75 bar. EF subjects no longer
carry an ENEM discipline — ENEM is an ensino-médio exam and
EF/vestibulinho fills never come from it.

### Question wiring, Praticar, simulado

`TRACK_BANCAS` per institution: own banca first, then the similar
ingresso-técnico pool (`etec/cotuca/cotil/cp2/ifes`); FAETEC,
Colégio Militar and IFSP draw the similar pool only and are
labeled as such — similar questions are never presented as the
institution's own. With a vestibulinho goal, every Praticar mode
(Fixação, Questões do dia, Revisar, Desafie-se, Simulado) fills
only from that pool; Desafie-se adds OBMEP as the honest hard end
at fundamental level, never IME/ITA. ENEM and OpenTDB fills are
skipped for vestibulinho; AI stays last resort. Own-banca
candidates fill quotas before similar-pool ones.

Simulado follows the institution format: fixed question count
(20/30/36/40/48/50), exact per-subject distribution caps,
own-banca-first draw, real duration timer (extra-time preset
still applies), essay slot only where the institution has one
(essay time already inside the format clock). The session shows
its honest composition (own / similar / other counts). Generic
tracks keep 40/50/60 + language/essay choices.

EF vs ensino-médio name collision ("Matemática" at both levels)
fixed by track/module-overlap-aware catalog resolution
(`resolveCatalogSubject`), used by auto-track, module prep,
practice needs and placement.

### Goal, mastery, calendar

Exam-goal preset for vestibulinho goals fills target/exam/max
score (= objective question count) in one tap; cutoff and exam
date are never preset — cutoff varies by course/unit/year and
the date comes from the edital. Mastery, placement (pool-
restricted, no ENEM) and the reverse schedule run on the
institution modules unchanged.

Calendar (data v2) gains the 8 institutions with a
Todos/ENEM e vestibulares/Vestibulinhos filter. Confirmed exact
dates only from official sources: ETEC classificação geral
2027-01-11, ETEC 1ª convocação 2027-01-13 with matrícula
2027-01-14–15, IFSP resultado/1ª convocação 2027-01-07.
Everything else is a recurring labeled window (inscrições/prova)
from the last verified edition, reminding 14 days ahead to
confirm in the edital, inside the shared max-1-notification/day
budget. The FAETEC exam date from a secondary source was **not**
treated as confirmed.

### Tests

New `vestibulinho-logic.test.ts` (6): registry ↔ grouped tracks,
distribution sums/subjects, ETEC format, own-vs-similar honesty,
no ENEM/vestibular/EsPCEx bancas, banca priority tiers, goal
preset without cutoff. Extended: catalog inventory + EF/médio
resolution + search; prebuilt integrity 13/30/134 + vestibulinho
recipes; expanded-bank track bancas; fill restriction in all
modes + Desafie-se OBMEP + own-first assignment; simulado caps/
priority/counts; calendar vestibulinho entries/filter.
Suite: 920 → **934 passed, 1 skipped**; typecheck, lint and
prettier green in all 8 packages (run per package; no pnpm
binary in this environment). i18n `vestibulinho.*` pt-BR/en-US
parity via the existing i18n suite.

### Honest remaining / device verification

- Not device-verified: goal picker grouping, institution card,
  simulado format setup/composition on Gabriel's Galaxy S24+.
- ETEC own pool is thin (~100 gated): real fill behavior and
  rate limits on device, especially a full 50-question simulado
  (similar-pool top-up is expected and labeled).
- COTUCA, Pedro II, Colégio Militar, FAETEC and EPCAR formats
  rest partly on public summaries of editais; re-verify against
  the official edital when each new edition publishes, and
  re-verify calendar windows then too.
- FAETEC/Colégio Militar/IFSP have no own question bank upstream;
  if official banks appear, wire them as own bancas.
- Prebuilt lines for the 9 new modules are engine-checked, not
  human-reviewed (weakest: `redacao-ef/ref-producao`, q=82).

## Slice 9 — big bets (implemented 2026-12-22)

Scope: own-material ingestion, civil-concursos official-PDF index +
runtime parser, worked-example fading ladders, offline packs,
interactive manipulatives, regionalization. Pure logic in
`apps/mobile/src/bigbets/slice9-logic.ts`, service in
`slice9-service.ts`, surfaces in
`components/bigbets/slice9-cards.tsx` (Praticar › Ferramentas, 4 tabs
preserved). No schema migration: portable preference `slice9Settings`
(UF + ladder rungs, additive `.studyprofile` key). Principles
preserved: automation-first (picking material/tapping import is the
input; no prompt, marking, review or confirmation), answers hidden
pre-attempt (ingestion/pack results show counts only), keyless AI,
profile guard on every write, total network budgets
(`materialIngestion` 420s, `concursosFetch` 120s), explicit user
actions not data-saver gated (Slice 3 rule), i18n `slice9.*`
pt-BR/en-US parity.

### Own-material ingestion (PDF/photo/text → ready module)

Pick a PDF/text file, photograph notes, or paste text; the app
builds the module automatically under subject "Meu material" with
the material title as topic: extractive summary note, provenance
note, definition flashcards and questions (multiple-choice from
definitions with same-material distractors, fill-blank fallback),
answers only in the bank. Deterministic on-device extraction always
runs, so the module exists even offline; keyless AI tops up
questions/flashcards from the first 3 chunks (5k chars each, max 6
chunks ≈ 30k chars processed, truncation reported honestly) inside
the 420s budget, and AI failure never blocks the module. Photo path
uses the new `material_transcription` AI kind (faithful transcription
via the existing vision chain; the image is never stored). Privacy
copy in UI: file/photo not stored; offline = on-device only; online
= excerpts go to the free AI. Provenance: `own-material` for
deterministic items, provider/model for AI items.

PDF extraction is a scoped pure-TS extractor (no native dependency
in SDK 58 bundle): own DEFLATE inflate + FlateDecode streams +
Tj/TJ literal/hex strings (WinAnsi + UTF-16BE). Text-based PDFs
(apostilas, official provas) work; scanned/image PDFs and exotic
custom-encoding fonts yield little text and fail the quality gate
with an honest message offering photo/text instead. No OCR library
ships; photo transcription is the OCR path and needs the vision
chain (online).

### Civil concursos — official index + runtime parser

Metadata index ships for Cebraspe/FGV/Vunesp: official portal URL,
format note, `portal-only-no-verified-deep-link` status. **Blocker
evidence:** stable deep PDF URLs per exam were not verified, so none
are fabricated/shipped; runtime discovery scans the official portal
HTML for PDF links, and the student can paste the official PDF (and
optional gabarito) link found on the portal. Downloads are
allowlisted to `cebraspe.org.br` / `fgv.br` / `vunesp.com.br` over
HTTPS (aggregators Qconcursos/Tec/Gran are rejected by construction),
15 MB cap, 120s total budget, profile-scoped cancellation.
On-device PDF extraction + conservative parser: ascending question
numbers, 4–5 sequential unique alternatives or Cebraspe
Certo/Errado, gabarito required (embedded or separate official
file, annulled items dropped). Quality gate: ≥5 usable questions
and ≥80% gabarito coverage, otherwise nothing is saved and the
counts are reported. Saved questions carry banca/orgao/cargo/year
fields plus attribution with the official source URL, provenance
`official-pdf-<banca>`, deduplicated by prompt.

### Worked-example fading ladders

Per-concept (topic/subject) rung 0–3 persisted in `slice9Settings`:
full worked example → last step hidden → half hidden → independent.
Entry rung from mastery (accuracy/graded, consolidated = rung 3) so
advanced students skip full examples (expertise reversal). The app
auto-picks the weakest attempted concept and a bank question with
explanation; steps come from the existing explanation, hidden steps
require a typed attempt (lenient token/numeric check) before reveal,
success advances the rung, failure steps back. AI-generated examples
are not used in this slice — existing content only, honestly.

### Offline packs

Shareable `gostudy-pacote-offline.json`: own summaries, own/original
flashcards and MC/TF questions, plus the 16 lei-seca excerpts
(official legal text), each item with a license-manifest entry
(`own` / `original` / `lei-seca-official`) and manifest counts.
**OER decision:** Khan CC BY-NC-SA / OpenStax / MEC RED are NOT
bundled — the non-commercial decision was not taken, encoded as
`OER_LICENSE_DECISION = "not-accepted-default-own-original"`; export
excludes OER and imported official-exam questions, import validates
the manifest and drops unlicensed/malformed items with counts.
Import creates the pack as a ready topic (notes/cards/questions,
deduplicated, answers never previewed). Share sheet carries the file
(Bluetooth/microSD/school); no server.

### Interactive manipulatives

Function graph (linear/quadratic/sine, coefficient steppers,
sampled plot, value table, text description with roots/vertex/
amplitude) and fraction bars (two fractions, segmented bars,
simplified/decimal/percent, comparison) in Ferramentas › Explorar.
Accessible: stepper labels, graph/bar accessibility labels carrying
the text equivalent, no color-only meaning. Circuits (proposal
example) are not included — incidence-gated future work.

### Regionalization

All 27 UFs in a data registry with main time zone and flagship
vestibular/ingresso references. Only SP (Fuvest/Unicamp/Unesp), RJ
(UERJ) and PE (UPE) are marked verified (Slice 6 official calendar);
the rest are labeled "referência — confira o edital", ENEM/Sisu-only
UFs say so, and no dates are invented. UF choice persists in
`slice9Settings`. Brasília-time conversion (Intl-based, DST-safe):
edital date/time in America/Sao_Paulo → the UF/device local time
with offset and day-shift warning (e.g. 13:00 Brasília = 12:00
Manaus, 11:00 Rio Branco).

### Tests added

- `apps/mobile/src/bigbets/slice9-logic.test.ts` (25) — settings
  sanitizing; ingestion title/chunking/truncation/quality/definitions/
  deterministic module/fill-blank fallback; PDF inflate, Tj/TJ +
  accents, hex UTF-16BE, image-only gate failure; concursos index
  honesty, host allowlist (aggregators rejected), portal PDF
  discovery, gabarito parsing/annulled, parser quality gates +
  attribution, no-gabarito gate failure, Cebraspe certo/errado;
  fading entry/next rung, progressive hiding + attempt check; pack
  OER exclusion/manifest, import validation/drops; manipulatives
  sampling/description/fractions; 27-UF registry, Brasília conversion
  (Manaus/Rio Branco/Noronha/day-shift).
- `packages/ai/test/study-tools.test.ts` (extended, +3) —
  material-transcription validation, faithful-transcription prompt,
  provider generation with image part.
- `packages/core/test/core.test.ts` (extended) — `slice9Settings`
  preference key. i18n `slice9.*` parity via the existing i18n suite.

Suite: 934 → **962 passed, 1 skipped**; typecheck, lint and
prettier green in all 8 packages (run per package; no pnpm binary in
this environment).

### Honest remaining / device verification

- Ingestion on Gabriel's S24+: real apostila PDF (extraction
  quality varies by producer/font encoding), photo of handwritten
  notes through the vision chain, long-material truncation feel,
  AI top-up latency on mobile data. Scanned PDFs remain unreadable
  by design (photo path instead); no on-device OCR.
- Concursos: no verified deep-link index — portal discovery depends
  on each banca's HTML (JS-heavy portals may yield zero links, then
  paste-the-official-link is the path); real Cebraspe/FGV/Vunesp
  prova+gabarito PDFs still need a device run to prove parser yield
  per banca layout (two-column PDFs may interleave text and fail the
  gate honestly rather than save garbage).
- Fading ladders use existing explanations only; step quality is
  bounded by explanation quality, and the attempt check is lenient
  token overlap, not grading.
- Pack sharing via the targets Gabriel actually uses (Bluetooth/
  WhatsApp/microSD) and import on a second profile/device.
- Manipulatives/region screens at font 1.3 + TalkBack order; UF
  references beyond SP/RJ/PE need edital verification before being
  presented as verified, and local reading lists (proposal) are not
  included.
