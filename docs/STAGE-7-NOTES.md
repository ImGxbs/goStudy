# Stage 7 Notes — Planning and Productivity

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (checklist
below). No Stage 8 dashboard intelligence/gamification, local AI,
Windows, cloud, Git, or EAS work was done.

## Decisions

- **One Task entity, no separate AgendaEvent** (the DATA_MODEL
  proposal, confirmed): a task with an optional time block
  (`startsAt`/`endsAt`) is an agenda/calendar item; without one it
  is a plain to-do with optional `dueAt`. Agenda and task list read
  the same table, so they can never disagree.
- **Recurrence deferred**: single events only. Sound recurrence
  needs occurrence identity, per-occurrence completion, and merge
  rules for edited occurrences; a naive JSON rule now would corrupt
  those later. A future migration can add it without breaking the
  format (additive field). This is the one deliberate scope cut.
- **Week = Monday–Sunday** for weekly goals, week agenda, and
  planned-vs-studied. All calendar math uses the device IANA time
  zone explicitly; storage stays UTC ISO 8601.
- **Session kinds** are `manual | free | pomodoro` (DATA_MODEL
  proposed `free/pomodoro/exam/review`; manual entry is distinct in
  the UI, and exam/review sessions are not created by any flow yet).
- **Sessions merge as history-with-tombstones**: unknown ids insert,
  a newer incoming tombstone deletes, content edits never apply.
  (Attempts/reviews remain strictly append-only as before.)

## What was built

- **Schema v4** (forward-only migration, tested from a v3 fixture):
  `task` (title, notes, subject/topic, time block, due, reminder,
  priority, status/completed), `goal` (daily/weekly/monthly,
  minutes and/or sessions/questions targets, optional subject,
  starts/ends local dates), `study_session` (subject/topic,
  start/end, authoritative duration, kind, notes). Profile-scoped,
  tombstones, merge-ready fields, indexes per DATABASE.md.
- **Agenda/calendar**: day and week views with prev/next/today,
  grouped by local start day (a 22:30–23:30 block belongs to its
  start day), complete/reopen/edit/delete from either view.
- **Tasks**: create/edit/complete/reopen/delete, optional subject +
  topic, due date, priority (low/normal/high), reminder offset
  (none/at start/15m/1h/1d before start or due).
- **Goals**: daily/weekly/monthly, any combination of
  minutes/sessions/questions targets, optional subject. Progress is
  computed from real sessions and real attempts (subject resolved
  via the attempt's question) in the current local period; empty
  data shows honest zeros, never a fake percentage.
- **Planned vs studied by subject** (this week): agenda-block
  minutes against recorded session minutes. Raw numbers only — no
  scoring, streaks, or recommendations (Stage 8).
- **Timer + Pomodoro**: free count-up timer and Pomodoro with
  configurable focus/break/long-break/cycles (portable preferences;
  a running timer keeps the config it started with). Start, pause,
  resume, reset, finish-and-record. Elapsed time is always derived
  from persisted wall-clock timestamps (`schema_meta`, per profile,
  device-local, never exported), so backgrounding, process death,
  and restart neither lose nor gain time. Advancing after a long
  absence walks real phase boundaries and records each completed
  focus phase as a session in the same transaction as the new timer
  state (exactly-once). Stopping mid-focus records the partial when
  ≥ 1 minute; sub-minute fragments and breaks record nothing.
  Foreground phase end vibrates (React Native `Vibration`, no
  native module) and shows a localized message.
- **Sessions**: manual entry (date, start, duration, subject,
  notes), timer-created records, history (latest 20 shown),
  today/week totals, delete (tombstone).
- **Dashboard**: real today agenda count, due-today/overdue count,
  minutes studied today, first active goal progress, planning
  quick link; stage list now shows Stage 6 done / Stage 7 current.
- **i18n**: 135 new keys, pt-BR/en-US parity tested; token
  components, ≥48dp targets, accessibility labels/state, font scale
  respected (same conventions as Stages 4–6).

## Notifications — what works, what does not (honest limits)

Researched against official Expo documentation for SDK 58
(https://docs.expo.dev/versions/unversioned/sdk/notifications/):
**remote/push notifications are unavailable in Expo Go on Android
since SDK 53 and require a development build; local (scheduled)
notifications remain available in Expo Go.** This app only ever
schedules local notifications — no push token, no server.

Implemented with `expo-notifications` ~58.1.12 (the only new
dependency; config plugin registered in `app.json`):

- Android notification channel created before the permission
  request (required on Android 13+ for the prompt to appear);
  localized in-app explanation first, graceful denial (planning
  keeps working, copy explains how to enable later).
- Task reminders use deterministic identifiers (`task-<id>`);
  create/edit/complete/delete/import all re-sync the desired set,
  cancelling stale ones. Pomodoro phase ends are projected up to
  8 phases ahead (`timer-phase-<n>`) so a backgrounded timer still
  announces later phases even though no JS runs at each boundary;
  pause/reset/finish cancels them.
- The native module is loaded lazily in try/catch: if it is
  unavailable in some runtime, reminders report "unavailable" and
  the rest of planning works instead of crashing at startup.
- **Best-effort delivery (risk R5)**: Android battery optimization
  and exact-alarm limits can delay alerts, especially on Samsung
  devices. Records and timer correctness never depend on a
  notification firing. No sound file is bundled; the channel uses
  the system default sound + vibration pattern.
- Not verified on device yet: permission prompt behavior in Expo
  Go, actual delivery timing with battery optimization on, and
  whether the Expo Go build on the S24+ loads the module cleanly.

## `.studyprofile` format

Format version stays 1; collections are additive and optional on
read, so Stage 2–6 files import unchanged (tested with a stripped
legacy fixture). New files: `tasks.json`, `goals.json` (compact +
full), `study_sessions.json` (**full backup only**, like attempts;
compact strips it). Preview counts include planning (shown in the
import preview), merge/replace/dedup and tombstone propagation are
tested. Timer state and notification identifiers are device-local
and never exported; Pomodoro config and reminder preference travel
as ordinary preferences.

## Verification performed

- `pnpm run typecheck` — green, 7/7 packages.
- `pnpm run lint` — green, 7/7 (incl. no-hardcoded-UI-strings).
- `pnpm run test` — green, 7/7 packages, **162 tests** (was 128):
  core 44 (17 new planning: timezone/DST boundaries incl.
  America/New_York spring-forward/fall-back day lengths, agenda
  grouping near midnight, due classification, goal windows/progress
  from sessions+attempts, planned-vs-studied, timer pause/resume
  math, phase transitions incl. long-break cycles, multi-phase
  background advance, partial-finish rules, notification
  projection), db 27 (4 new: v3→v4 fixture migration preserving
  data, planning CRUD + tombstones + profile scoping, Zod boundary
  rejection, snapshot/merge/replace/dedup + session tombstone
  propagation), profile 23 (4 new: full round-trip, compact strips
  sessions, legacy file without planning collections, preview
  counts), mobile 42 (9 new planning-logic: local input parsing,
  reminder offsets, desired-notification filtering, mocked-port
  sync/cancel), ai 15, i18n 6 (parity over new keys), theme 5.
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`,
  plugins include `expo-notifications`.
- `expo export --platform android` — succeeded (4.5 MB Hermes
  bundle).
- One new dependency only: `expo-notifications` ~58.1.12. The pnpm
  lockfile was generated in a `/tmp` copy and copied back (known
  EPERM on lockfile write in this environment); install then linked
  from the frozen lockfile.
- Secret scan: code, docs, and the stage zip grepped for key
  patterns — no secrets.

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: notification permission and
  delivery in Expo Go, timer behavior across real backgrounding /
  app kill / restart, vibration, layout at large font scale.
- Date/time entry is typed (`AAAA-MM-DD`, `HH:MM`) — no native
  date picker dependency was added; invalid input is rejected with
  a localized message. A picker is a polish candidate.
- No recurrence (see Decisions). Agenda blocks crossing midnight
  belong to their start day. Session history shows the latest 20.
- Stage 2 import/export device retest remains deferred by the user;
  planning collections ride the same format machinery.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go:

1. **Planejamento → Timer**: leave Pomodoro at 25/5/15/4 (or set
   foco 1 min to test fast), pick a disciplina, **Iniciar**. Lock
   the phone / switch apps for a minute past the phase end: the
   phone should vibrate/notify, and returning shows the break
   phase with the focus session already in **Sessões de estudo**.
   Kill the app mid-focus and reopen: elapsed time must be right.
   Pause, wait, resume: paused time must not count. **Encerrar e
   registrar** mid-focus (after 1+ min) records a partial session.
2. **Tarefas**: create "Revisar funções" with today's date, start
   ~2 minutes from now, end 1 h later, lembrete **No horário**.
   It appears in **Agenda** (Dia and Semana) and in the task list.
   Complete it, reopen it, edit the time, then delete a throwaway
   task. Create one plain task with only a prazo and confirm the
   "Para hoje/Atrasada" labels.
3. **Lembretes**: tap **Ativar lembretes**, accept the Android
   permission. Wait for the task reminder to fire with the app
   closed. Deny once (or revoke in Android settings) and confirm
   the app explains and keeps working. Note any delay — battery
   optimization can postpone alerts; tell Muse what happened.
4. **Metas**: create a meta diária of e.g. 25 min + 10 questões.
   Progress must match today's real sessions/attempts (zero if
   none). Finish a Pomodoro and answer questions in **Praticar**,
   then check the numbers move. Try semanal/mensal too.
5. **Planejado × estudado**: with an agenda block and a session
   this week, check both minute counts per disciplina.
6. **Sessão manual**: register yesterday 19:00, 40 min; confirm it
   appears in history but not in today's total. Delete it.
7. **Início**: dashboard shows today's agenda count, due count,
   minutes studied, and goal progress; Etapa 7 is "atual".
8. Close/reopen the app: tasks, goals, sessions, Pomodoro config,
   and a running timer all persist. Switch language to English and
   confirm the planning screens are fully translated. Export a
   backup completo and a compacto from **Meus perfis**; import the
   full one back (merge) and confirm nothing duplicates.
