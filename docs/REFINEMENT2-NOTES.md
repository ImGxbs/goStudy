# Refinement 2 — Depth, polish, and retention (consolidated notes)

Implemented 2026-12-22 after Gabriel authorized Refinement 2.
Scope: [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md) R2.1–R2.20,
delivered in four slices — A (R2.8/10/12/14/18/20,
[REFINEMENT2A-NOTES.md](REFINEMENT2A-NOTES.md)), B (R2.1/13/15,
[REFINEMENT2B-NOTES.md](REFINEMENT2B-NOTES.md)), C (R2.2/3/4/9/11,
[REFINEMENT2C-NOTES.md](REFINEMENT2C-NOTES.md)), D (R2.5/6/7/16/17/19,
[REFINEMENT2D-NOTES.md](REFINEMENT2D-NOTES.md)) — plus this final
integration pass (audit, full verification, docs, zip).
**Awaiting device verification on Galaxy S24+ (Expo Go SDK 58).**

Standing principles held throughout: automation-first / zero
marking (the app prepares, the student studies), answers and
flashcard backs hidden until attempt/reveal (spoiler opt-in
default off), keyless by default with BYOK only optional (YouTube
lesson search keyless, inviolable), AI a free plus and last
resort, never a paywall, offline-first/local-first, pt-BR default
with en-US parity, school-style notation. The decluttered 4-tab
structure (Início / Estudar / Praticar / Progresso) is intact —
no new tab, no Home shortcut grid. No parked items (P.1–P.11)
and no Stage 10 themes were implemented; the base dark style is
unchanged (`userInterfaceStyle: dark`).

## What shipped, item by item

1. **R2.1 Real ENEM mock + quick mock + SISU simulator** (B) —
   Praticar → Ferramentas → Simulado ENEM e SISU. Full mock:
   180 MC questions, 45/area, official order/timing, 2-day
   (default) or single sitting, essay slot linking R1.9.
   Quick mock: 15 questions (4/4/4/3), ~30 min. Draw is local
   bank by declared/catalog ENEM area (never guessed), then
   keyless fill (expanded `enem_inep` → ENEM API, bounded);
   never AI, never a key, never off-area padding — short areas
   stay short with a per-area coverage card. Completable across
   restarts (parts are normal Exam entities; R1.2 resume);
   nothing (answers/gabarito/commentary) is revealed until the
   whole mock finishes. TRI is a labeled rough estimate
   (difficulty-weighted proportion on a 300–820 scale with an
   uncertainty range), feeding Progresso → Meta and the Home
   goal card. SISU simulator is **user-entered cutoffs/weights
   only** (approved Q6 — no scraping, no embedded dated table),
   with an explicit "how we compute" explanation.
2. **R2.2 In-app lesson playback** (C) — tapping a lesson plays
   in-app via the official youtube-nocookie embed
   (react-native-webview 14.0.1, SDK 58 bundled/Expo Go). No
   stream extraction, no download, ads/terms as YouTube serves.
   ENDED or ≥90% position marks watched automatically (playing-
   time heuristic only when position is never reported; manual
   mark always available). Watch progress persists (portable
   preference, cap 300). Owner-disabled embeds (101/150) and
   errors fall back to "Abrir no YouTube".
3. **R2.3 Read-aloud** (C) — device TTS only (expo-speech
   ~58.0.4, offline, no cloud voices), pt-BR/en-US by UI locale,
   persisted speed (0.75–1.5x), pause/resume/stop (Android pause
   resumes from the current chunk). Question statements +
   labeled options, post-answer gabarito/commentary/tutor text,
   AI summaries (flashcard backs never included), notes. Math
   spoken in school form; answers never read before an attempt.
4. **R2.4 Total focus mode** (C) — one tap from Home or
   Progresso → Pomodoro: island menu hides, distraction-free
   overlay over still-mounted screens, shared Pomodoro timer
   records study sessions. Deliberate press-and-hold exit plus
   always-visible emergency exit; stated in-app that other apps
   remain reachable. Exit restores the exact previous UI.
5. **R2.5 Automatic backup + reminder** (D) — Settings → Dados e
   backup: user-chosen SAF folder, interval (1/3/7/14/30 days),
   retention (last 3/5/10/20, pattern-matched pruning only),
   backup now, optional Stage 2 encryption (password in
   SecureStore only), restore via Profiles import. Foreground-
   only, stated in UI (Expo Go background limits); no upload,
   ever. Gentle stale reminder on Home (once, dismissible 30d).
6. **R2.6 Global search** (D) — one local search over subjects,
   modules/topics, lessons, notes, questions, flashcards, tasks;
   diacritics-insensitive AND terms over normalized
   `search_text`, grouped + paged, deep links, discreet Home/
   Estudar entry, no new tab. Answer leakage is structurally
   impossible: the question query selects statement fields only
   (payload/explanation/personal notes never leave SQLite);
   flashcards match/display front only (back-only terms return
   nothing — both test-covered).
7. **R2.7 Share subject/module** (D) — exports a `.studyprofile`
   subset (topics/descendants, lessons, questions, flashcards,
   tags) via the share sheet; sender profile/preferences/notes/
   attempts/sessions excluded, personal state stripped at export
   and again at import, attribution + AI provenance verbatim.
   Import detects the share marker, previews counts/provenance
   (no answers), merges with content dedup, fresh ids, 10k cap,
   full malicious-file validation reused.
8. **R2.8 Preserve section state** (A) — bounded session store
   (LRU 120, 30 min TTL) + `usePreservedState`; scroll, filters,
   search text and drafts survive tab/section switches across
   bank, flashcards, discovery, catalog, practice setup, essay,
   error notebook. Session-only by design (R1.2 is the durable
   counterpart).
9. **R2.9 Guided first opening** (C) — fresh profiles: pick
   track/goal → ready-made modules assemble with honest progress
   → Estudar agora ready; ≤3 decisions, skippable, resumable,
   never a wall, featured hero never empty. Existing profiles
   with goal/subjects are never dragged in; skipped/done never
   reappears.
10. **R2.10 Edit question/flashcard** (A) — full edit, same id:
    history, bookmarks, notes, tags, scheduling preserved;
    provenance/attribution cannot be edited away; edited
    official questions carry a "Cópia editada" chip. Exam slots
    freeze a `questionSnapshot`, so edits/deletes never rewrite
    exam history.
11. **R2.11 Streak + daily goal** (C) — unified streak (any study
    counts) with the approved Q5 freeze rule (one freeze day per
    calendar week) + daily-goal ring on Home/Progresso (minutes
    OR questions meets the goal; targets adjustable 10–60 min /
    5–30 questions, defaults 25/10). One gentle celebration per
    day, reduced-motion safe. No hearts/loss/ranking; full
    achievements remain Stage 8.
12. **R2.12 Annotation + bookmarks** (A) — bookmark + personal
    note from bank, solve, practice, simulado, reviews and error
    notebook; note renders only post-answer or behind an
    explicit tap, so it cannot reveal an answer early. Bank
    filter; exports in `.studyprofile`.
13. **R2.13 Commented questions** (B) — "Questão comentada" block
    on every post-answer surface with origin always labeled and
    never upgraded: official (only when an unedited official
    source shipped an explanation — effectively zero today),
    AI-generated (cached R1.10 tutor text, labeled, offline
    after first generation), or your explanation. Personal notes
    are not commentary. Pre-attempt chip shows presence/origin
    only; has-commentary filter reflects real commentary.
14. **R2.14 Gran-style filters, remainder** (A) — órgão/cargo/
    área rows only where metadata actually exists (never
    invented; órgão/cargo stay hidden until a source declares
    them), difficulty, answered/unanswered/wrong, bookmarked,
    has-commentary, tag; AND semantics; empty results name the
    exact filter that emptied them with one-tap clear.
15. **R2.15 Match game** (B) — Quizlet-style term ↔ definition
    from subject decks (≥4 cards, ≤8 pairs, due first), timed
    best-time per deck + untimed accessibility mode (no clock,
    best times untouched). Wrong pairs grade "again" once
    (reschedule path shared with R2.17). State is icon+text,
    never color alone; no shake/pop under reduced motion.
16. **R2.16 Agenda recurrence** (D) — daily/weekly/custom rules
    with end date/count, virtual occurrence expansion on local
    date keys (DST-safe wall-clock, tested), per-occurrence
    complete/edit/delete with "esta ocorrência ou a série?",
    exceptions/overrides. R1.7 reverse schedule also creates a
    weekly Sunday review series until the exam. Notifications
    best-effort (14-day horizon, cap 20).
17. **R2.17 FSRS migration** (D) — FSRS-5 published defaults
    implemented in core (no new dependency, no per-user
    optimizer — stated honestly), reserved stability/difficulty
    columns now used, retention target 80/85/90/95%. One-way
    migration with backup-first prompt: history replayed,
    whole deck validated before any write, failure writes
    nothing and SM-2 stays active; due dates don't move. All
    grading paths (review queue, match game, guided, error
    returns) inherit FSRS.
18. **R2.18 Tags on questions/flashcards** (A) — `tag_assignment`
    entity types extended (migration v6 rebuild copies existing
    assignments verbatim); tag editor (find-or-create by
    normalized name, soft-delete removals), filter bank/
    flashcards by tag, export/import keeps tags.
19. **R2.19 YouTube 30-day metadata refresh** (D) — on open/
    foreground, once per session, budget 20, oldest first,
    silent offline; keyless first (oEmbed re-check, Invidious/
    Piped fallback for duration), official `videos.list` only
    for users who already chose BYOK. Metadata only — progress,
    description and organization untouched; deleted/private
    videos keep stored metadata and are stamped. Manual refresh
    + last-summary in Settings.
20. **R2.20 Persist motion/haptics toggles** (A) — dual-write
    like other settings (device fallback + profile preferences,
    exported, profile wins per key); system reduced-motion
    still overrides.

## Schema / format (additive only)

- **Migration v6** (A): question `bookmarked`, `personal_note`,
  `edited_at`, `banca`, `exam_year`, `orgao`, `cargo`, `area`;
  `exam_question.question_snapshot`; `tag_assignment` CHECK
  widened to question/flashcard, rows preserved. Tested from v5.
- **Migration v7** (D): task `recurrence_json`, `series_id`,
  `occurrence_key` (+ indexes); lesson `metadata_refreshed_at`;
  `search_text` indexes. Tested v6 → v7. Latest schema: **v7**.
- Slices B and C added **no migration**. `.studyprofile` format
  stays **v1** throughout: new fields default on import, older
  apps strip/ignore unknowns; optional manifest
  `share: { kind: "module", … }` marker (D); new portable
  preference keys only (`enemMocks`, `sisuSimulations`,
  `matchBestTimes`, `lessonWatchProgress`, `readAloudRate`,
  `onboardingState`, `dailyGoal`, `dailyGoalCelebrated`,
  scheduling algorithm/retention, `reduceMotion`/`hapticsEnabled`).
  Backup folder/config is device-local; backup password lives
  only in SecureStore; cached AI commentary is device-local and
  never exported.
- New dependencies (C only, both SDK 58 bundled / in Expo Go):
  `react-native-webview` 14.0.1, `expo-speech` ~58.0.4. Slice D
  added none (FSRS-5 and SQL search implemented in-repo).
- i18n namespaces `refinement2b/c/d` (+ A keys), pt-BR/en-US
  parity test-covered.

## Integration audit (2026-12-22)

- All 20 R2 items present in code (per-item markers verified
  across `apps/` + `packages/`); slice notes A–D match the code.
- No parked/Stage 10 work: no light/Liquid Glass themes, widget,
  guess detector, voice dictation, PDF import, offline
  downloads, audio lessons, or college tracks. (The "weekly
  Sunday review series" in D is an R1.7 reverse-schedule task
  series, not parked P.2's review pack.) No paywall/premium/
  hearts/ranking code; no embedded API keys (only a `sk-test`
  fixture in AI tests).
- 4 tabs exactly (`index/study/practice/progress`); Home has no
  shortcut grid; zero-marking intact (checkboxes exist only in
  the pre-existing AI preview selection, not subject setup).
- Answers hidden: spoiler default off, search/commentary/note/
  read-aloud surfaces structurally post-answer or statement-only
  (see R2.3/R2.6/R2.12/R2.13); keyless defaults unchanged
  (Pollinations AI, keyless YouTube search; BYOK optional).
- One defect found and fixed in integration: the profile
  Hermes-sim encrypted-backup test flaked past Vitest's 5s
  default under parallel turbo load (Argon2id is deliberately
  slow; passed standalone in ~1.6s). Added an explicit 30s
  timeout to that test, asserts unchanged.

## Verification (integration run, Node v24.22.1, pnpm 9.15.4)

- **Typecheck: 8/8 packages** (`pnpm run typecheck`).
- **Lint: 8/8 packages** (`pnpm run lint`).
- **Tests: 620 passed + 1 skipped** (pre-existing live-network
  test), 8/8 packages — mobile 343, discovery 82, core 64,
  ai 44, db 41, profile 34, i18n 6, theme 6.
- **`expo config`**: name `goStudy`, package `app.gostudy`,
  sdkVersion `58.0.0`, version 1.0.0, minSdk 29, dark UI.
  (Config also lists `RECORD_AUDIO` in android permissions,
  inherited from plugin defaults — worth a look before the next
  APK, not introduced by Refinement 2.)
- **`expo export --platform android`**: succeeds; Hermes bundle
  `entry-*.hbc` 6.6 MB, export dir 11 MB. No dev server started,
  no EAS/APK/Git in this pass.

## Consolidated honest limits

- **ENEM coverage**: a full 180-question mock needs 45
  local/fillable MC per area; online keyless fill can get there
  but preparation may take several sequential fetches and a
  first mock on an empty bank can end partial (coverage card
  says which area is short). Offline runs on the local bank.
  Live fill was not re-verified from the build VM; logic is
  unit-tested.
- **TRI/SISU**: TRI is a rough labeled estimate (no INEP item
  parameters; stored difficulty is itself an estimate). SISU
  inputs are only as current as what the user typed; prefill
  from the latest mock does not auto-update saved drafts.
- **Commentary**: official coverage is effectively zero (no
  legitimate keyless source ships explanations; nothing scraped
  or fabricated) — value comes from the AI tutor cache growing
  with use, always labeled AI. Órgão/cargo filters likewise stay
  hidden until a source declares that metadata; concursos civis
  coverage remains absent upstream.
- **Playback/TTS/focus**: embed needs network; owner-disabled
  embeds fall back externally by design; ≥90% trusts reported
  position (seeking counts). TTS voice quality depends on
  installed device voices; Android pause re-speaks the chunk.
  Focus mode is in-app only (cannot block other apps/
  notifications) and adopts a running Pomodoro timer.
- **Backup/notifications/background**: backup and metadata
  refresh run on open/foreground only (Expo Go limits, stated
  in UI); notifications best-effort under Samsung battery rules.
- **FSRS**: published default parameters, no per-user optimizer;
  small histories get default-shaped intervals. Match wrong-pair
  grading counts a lapse for review-state cards (stated in UI).
- **Misc**: section state is session-only (30 min TTL); editing
  a question's type never re-grades old attempts; day-2 ENEM
  questions drawn at creation shrink if bank questions are
  deleted between days; onboarding preparing may wait on slow
  connections (Estudar agora usable immediately); daily-goal
  minutes count recorded sessions, not embed watch time;
  search substring `LIKE` cannot use a B-tree for the term
  (profile index + SQL paging keep it bounded).
- Deferred items unchanged: profile import/export device retest
  (Gabriel set aside), math-notation failing cases (awaiting
  concrete examples). Not device-verified yet: checklist below.

## Device checklist (Galaxy S24+, Expo Go) — ordered

1. **Data safety first**: open the app (migrations v6/v7 run);
   confirm existing subjects/questions/flashcards/agenda intact.
   Settings → Dados e backup → choose folder → backup now;
   confirm the `.studyprofile` file appears there; check
   retention pruning; optionally encrypted backup + restore via
   Perfis.
2. **Guided opening + zero marking**: fresh/new profile → pick
   ENEM (one decision) → preparing progress with honest counts →
   Estudar agora works; skip path lands on a useful Home and
   never reappears. Confirm 4 tabs, no Home shortcut grid.
3. **In-app playback**: Estudar → subject → lesson plays in-app
   (ads as served); watch/seek past 90% → watched in list;
   reopen → progress bar retained. Embed-disabled/offline →
   graceful message + "Abrir no YouTube"; manual mark works.
4. **Daily loop**: Home daily-goal ring + streak advance with
   questions/Pomodoro; reaching either target celebrates once;
   adjust targets in Progresso → Desempenho; freeze-day note
   shown; reduced motion → static celebration.
5. **Focus**: Home → Modo foco total: island disappears, timer
   counts; plain tap on exit does nothing, hold exits, emergency
   exit instant; UI returns exactly; minutes in Progresso.
6. **Read-aloud**: Praticar mode → "Ouvir" reads statement +
   options in pt-BR (school math), speed cycles, pause/stop
   work, no answer revealed; post-answer gabarito/commentary,
   notes and an AI summary read aloud too.
7. **ENEM mock**: Praticar → Ferramentas → Simulado ENEM e SISU:
   coverage card per area; answer day-1 questions, kill app,
   Home → Continuar restores questions/answers/drafts/timer; no
   gabarito during the mock. Finish day 1 (blank warning,
   nothing revealed), attach essay score, start day 2 later
   (5h timer), finish → per-area TRI ranges, means, commented
   review. Quick mock in one sitting (~30 min).
8. **SISU**: scores prefilled from mock; enter course/cutoff/
   weights → average/gap/contributions explain inputs; save,
   leave, return, delete. Progresso → Meta + Home goal card
   follow the mock estimate.
9. **Commentary**: answer wrong, generate tutor explanation,
   find the question in the bank → "Com comentário · IA" chip,
   has-commentary filter includes it, commentary opens offline
   after re-answering; official question without tutor text
   shows no fake official commentary.
10. **Bank tools**: set banca/estado/tag filters + search, scroll,
    switch tab/section, return — state intact; combine filters
    to empty → message names the filter. Bookmark + note (note
    only after tap in bank), filter "Só marcadas", see both in
    Caderno de erros after a wrong answer. Edit an official
    question → "Cópia editada" chip, attribution stays, old
    simulado review unchanged. Tag question + flashcard, filter
    both, export/import keeps bookmark/note/tags.
11. **Match game + FSRS**: Flashcards → Jogo de combinar timed
    (best time saved) and untimed (no clock); migrate to FSRS
    (backup prompt first), grade cards, compare interval
    previews; miss a match pair → reschedules under FSRS.
12. **Search + share**: Home search with/without accents →
    grouped results, statements/fronts only, deep links land.
    Share a subject and a single module; import in Perfis →
    counts, dedup on second import, attribution/AI labels, no
    personal notes/bookmarks carried over.
13. **Recurrence**: Progresso → agenda: weekly block repeats;
    complete one occurrence; edit/delete "esta ocorrência" vs
    "a série"; reminders arrive best-effort, times stay put.
14. **Settings persistence + refresh**: Configurações →
    Movimento e vibração off → kill/reopen → retained; system
    reduced motion still reduces. Settings manual metadata
    refresh updates a stale lesson silently; offline open shows
    no error; progress/description untouched.
