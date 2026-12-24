# Refinement Stage — Approved Scope

**Status: APPROVED by Gabriel on 2026-12-22 ("E aprovo o escopo como
está"), as proposed, with Muse's recommendations on the open
decisions. Refinement 1 (R1.1–R1.11) was separately authorized
and implemented on 2026-12-22 (see REFINEMENT1-NOTES.md; device
verification pending). Refinement 2 was separately authorized
and implemented on 2026-12-22 (see REFINEMENT2-NOTES.md; device
verification pending). Parked items remain not authorized.** Gabriel chose "Fechar o
escopo do Refinamento" on 2026-12-22; this document consolidates
every idea gathered on 2026-12-21/22 into an approved scope.
Approving this scope does not by itself authorize implementation:
each part (Refinement 1, Refinement 2, parked items) starts only
after Gabriel separately authorizes starting it, per the project's
staged-delivery rule. Stage 8 was authorized first (2026-12-22) and
runs before Refinement implementation.

## Where the app stands (grounding, 2026-12-22)

- Stages 0–7 implemented (foundation, database/profiles, navigation,
  content, learning system, online AI, planning); most
  device-verified on Gabriel's Galaxy S24+ via Expo Go SDK 58.
- Pre-Stage 8 steps delivered and largely device-verified: UI/UX
  pass (One UI Home Up cards + floating island menu, Home shortcuts
  + rotating featured card, per-tab card hubs), online discovery,
  keyless-by-default access (InnerTube lesson search with
  Invidious/Piped fallback — YouTube lesson search is inviolable
  and keyless; Pollinations keyless AI default, BYOK optional),
  curated catalog (5 tracks, 29 subjects, 125 modules), ready-made
  modules (auto-populated lessons/questions/flashcards, answers
  never visible before answering), base visual style from the
  approved Praticar mockup, animation system (One UI / Material 3 /
  Duolingo motion), white-flash fix, smooth transitions — accepted
  by Gabriel on 2026-12-22 ("tá ok por enquanto").
- Praticar five modes implemented per Gabriel's exact spec
  (Questões do dia 4 easy + 1 medium with streak, Fixação ladder
  max 1 hard, Revisar conteúdos 15–20, Desafie-se 5/10 hard timed
  40min/1h20, Simulado 40/50/60) — see
  [PRATICAR-NOTES.md](PRATICAR-NOTES.md).
- Expanded official question bank implemented and device-verified
  ("Sim, funcionou", 2026-12-22): ~16.8k gated official questions
  across 22 bancas fetched keylessly at runtime and cached locally;
  draw order local → expanded bank → ENEM API → OpenTDB → AI as
  last resort only — see
  [QUESTION-BANK-NOTES.md](QUESTION-BANK-NOTES.md).
- 350 automated tests green; no schema/format change in the recent
  steps; `.studyprofile` format v1 with additive collections.

## Standing principles every item must obey

1. **Automation-first**: the app decides and prepares; the user
   studies. No manual assembly, review, or confirmation steps.
2. **Answers hidden** until the user answers (or explicit spoiler
   opt-in, default off). Flashcard backs hidden until reveal.
3. **No API-key pasting** for the core experience; keyless sources,
   no server/proxy, no embedded keys; BYOK only optional advanced.
   YouTube lesson search keyless is inviolable.
4. **AI is a free plus, never a paywall**, and never mandatory:
   every AI item degrades honestly when the keyless provider is
   rate-limited (~1 generation/45s, ~100/day per IP) or offline.
5. **Offline-first / local-first**: core flows work offline with
   cached/local data; no mandatory account or cloud.
6. **Praticar draws, the student solves**; AI question creation is
   a plus, not the main source (expanded bank first).
7. **School-style notation** for equations; intuitive, accessible
   UI in the adopted base style; pt-BR default, en-US supported,
   no hardcoded strings.
8. **License honesty**: official questions are fetched at runtime
   for non-commercial study use with banca+year attribution;
   nothing copyrighted is bundled; commercial distribution would
   need a separate rights review.

## Already done — not Refinement scope (honesty ledger)

These were brainstormed as Refinement candidates but were
authorized and delivered separately before this scope was closed:

| Item | Delivered as | Evidence |
| --- | --- | --- |
| Praticar five buttons (Fixação, Revisar, Desafie-se, Simulado, Questões do dia) | Pre-Stage 8 step, 2026-12-22 | PRATICAR-NOTES.md; device-verified via bank test |
| Expanded multi-banca question bank (AI last resort) | Pre-Stage 8 step, 2026-12-22 | QUESTION-BANK-NOTES.md; Gabriel: "Sim, funcionou" |
| Base UI style from mockup + animations + transitions | Pre-Stage 8 steps, 2026-12-22 | UI-PASS-NOTES.md; Gabriel: "tá ok por enquanto" |
| Ready-made modules, keyless discovery/AI, catalog | Pre-Stage 8 steps, 2026-12-21 | READY-MODULES-NOTES.md, KEYLESS-NOTES.md, CATALOG-NOTES.md |
| Gran-style banca/year/subject filters in question search | Partly done with expanded bank | QUESTION-BANK-NOTES.md (remainder scoped as R2.14) |
| Daily streak badge (Questões do dia) | Done inside Praticar | PRATICAR-NOTES.md (full gamification scoped as R2.11 / Stage 8) |
| Wrong-question priority in Revisar conteúdos | Partly done inside Praticar | PRATICAR-NOTES.md (spaced scheduling scoped as R1.3) |

## Deferred by Gabriel — explicitly not scope

- **Profile import/export device retest** (Stage 2): fixed in code,
  Gabriel set it aside on 2026-12-21 ("vamos deixar essa parte de
  lado por enquanto"). Do not push; retest only when he returns to
  it (replace mode restores a deleted profile; merge keeps a newer
  local deletion by design).
- **Math notation cases that do not render**: Gabriel reported
  some work, some do not, and chose to adjust other things
  (2026-12-21). Fix concrete failing examples when he sends them;
  not a Refinement work item.
- **Stage 1 build-path proof** (EAS/local APK): pending, belongs
  to Stage 9 quality work, not Refinement.

## Roadmap overlaps — what belongs where

Refinement must not swallow the roadmap. Recommended ownership:

| Overlap | Recommendation |
| --- | --- |
| Stage 8 — dashboard, performance stats, recommendations, gamification/achievements | Refinement may add *inputs* (mastery R1.5, goal/cutoff R1.6, error notebook R1.4, streak R2.11) and simple Home surfaces, but the full statistics dashboard, grade evolution, weak-topic analytics, and achievement system stay in Stage 8. Guess detector (parked P.10) is Stage 8 analytics. |
| Stage 9 — quality, first Android version, APK, D14 name/package | Refinement adds no release work. Automatic backup (R2.5) and guided first opening (R2.9) are product features, not release hardening. D14 remains Gabriel's choice before Stage 9. |
| Stage 10 — visual themes (One UI, Liquid Glass, MD3, minimalist, light) | Light/visual themes are **Stage 10**, not Refinement (parked P.11). Refinement keeps the adopted base style; only appearance-token work already in the theme system is touched. |
| Stage 11 — local AI | All Refinement AI items use the existing provider port (keyless default, BYOK optional) so Stage 11 can swap the provider later. No local-model work in Refinement. |
| Final UX/accessibility polish (post-roadmap) | Refinement items must meet per-item accessibility acceptance, but the dedicated final polish pass remains after all stages. Preserve-section-state (R2.8) and guided opening (R2.9) are functional fixes, not the final polish. |

## Effort scale

- **S** — small: ≤1 implementation session including tests/docs.
- **M** — medium: 2–3 sessions.
- **L** — large: 4+ sessions or a new subsystem.
Estimates assume reuse of existing machinery (draw engine, bank,
AI provider port, motion system) and device verification by
Gabriel per part, not per item.

---

# Refinement 1 — Learn smarter with what exists

Theme: turn the ready-made content + official bank into a guided
daily learning loop. 11 items, proposed order R1.1 → R1.11
(dependencies noted per item). Estimated total: **~18–24 sessions**
(4 S, 5 M, 2 L).

### R1.1 Estudar agora (one-tap daily session) — M

- **What**: one prominent button (Home featured slot / Estudar hub)
  that assembles today's session automatically: due flashcards,
  next module lesson, a short practice set, wrong-question returns
  — sequenced, ~25–40 min, zero choices.
- **Why**: automation-first core promise; removes "what do I study
  now?" decision work (Duolingo daily lesson + Khan path).
- **Boundaries**: composition from existing data only; no new
  content types; session is resumable/skippable per block.
- **Dependencies**: R1.2 (continue), R1.3 (wrong return) improve
  it; can ship v1 without them.
- **Risks/limits**: empty profile must guide to catalog, not dead
  end; keep total time honest.
- **Acceptance (device)**: one tap from Home starts a sensible
  session on S24+; finishing updates progress/streak inputs;
  airplane mode works from local data.

### R1.2 Continuar de onde parei (continue where I left) — S

- **What**: persistent resume card: last module/lesson, unfinished
  practice session, Pomodoro context; one tap returns exactly
  there.
- **Why**: removes re-navigation friction; pairs with R1.1.
- **Boundaries**: device-local state; no cross-device sync.
- **Dependencies**: none (section-state preservation R2.8 helps
  but is not required).
- **Risks/limits**: stale state after deletions must self-heal.
- **Acceptance**: kill app mid-module, reopen, resume card returns
  to the same place.

### R1.3 Wrong questions return spaced — M

- **What**: questions answered wrong re-enter practice on a spaced
  schedule (e.g. next day, 3 days, 7 days) until answered right
  twice; feeds Revisar conteúdos and Estudar agora.
- **Why**: fixation is the point of practice; Anki/Quizlet-style
  retention without manual curation.
- **Boundaries**: scheduling metadata on attempts; no schema
  break (additive migration if needed, format-compatible).
- **Dependencies**: attempt history (Stage 5); R1.4 shares data.
- **Risks/limits**: do not flood sessions; cap returns per session.
- **Acceptance**: miss a question, it returns on schedule in
  Revisar/Estudar agora; two correct answers retire it.

### R1.4 Automatic error notebook (caderno de erros) — M

- **What**: auto-generated notebook of every wrong question grouped
  by subject/module with the correct answer, explanation (when
  available), and one-tap re-practice of the group.
- **Why**: Gran/Descomplica error-review value with zero manual
  work; makes mistakes visible and actionable.
- **Boundaries**: derived view over attempts; answers shown here
  only because the user already answered (post-answer context).
- **Dependencies**: R1.3 data model shared.
- **Risks/limits**: explanation may be absent for official
  questions — offer AI explanation on demand (R1.10), never
  fabricate official commentary.
- **Acceptance**: wrong answers appear grouped correctly;
  re-practice draws only that group; notebook empties as items
  are mastered.

### R1.5 Module mastery + placement test (teste de nivelamento) — L

- **What**: per-module mastery state (not started / learning /
  mastered) derived from lessons + practice accuracy; optional
  short placement test when adding a subject suggests starting
  module and marks known modules as mastered (user can override).
- **Why**: Khan-style mastery gating without forcing re-study of
  known content; next-module suggestions become truthful.
- **Boundaries**: suggestion, never lock-out — user can open any
  module; placement uses bank questions only.
- **Dependencies**: module progress (ready-made modules), bank.
- **Risks/limits**: mastery thresholds must be explainable;
  placement length capped (~10–15 questions/subject).
- **Acceptance**: placement on a known subject skips ahead;
  mastery chips match real performance; override always possible.

### R1.6 Goal + cutoff score (meta + nota de corte) — M

- **What**: user sets target course/exam and cutoff score; Home
  shows goal card with current estimated level (from simulado/
  practice accuracy), gap, and days remaining.
- **Why**: Descomplica/Gran motivation anchor; gives Estudar agora
  and reverse schedule a target.
- **Boundaries**: estimate labeled as estimate; no SISU data yet
  (R2.1); goal stored per profile.
- **Dependencies**: Simulado results; R1.7 consumes the date.
- **Risks/limits**: score estimation from mixed bancas is rough —
  show range/confidence, never false precision.
- **Acceptance**: set goal + date, Home card shows gap and
  countdown; completing a simulado updates the estimate.

### R1.7 Reverse schedule from exam date — M

- **What**: from exam date + goal, generate the study plan
  backwards: modules distributed over remaining weeks, agenda
  tasks and weekly goal auto-created, re-planned when behind.
- **Why**: automation-first planning; user picks a date, app plans.
- **Boundaries**: writes normal agenda/goal entities (editable);
  no recurrence engine required (R2.16 improves it).
- **Dependencies**: R1.6 (date/goal), catalog module order,
  Stage 7 agenda/goals.
- **Risks/limits**: unrealistic dates must warn, not silently
  produce impossible plans.
- **Acceptance**: pick exam date, plan appears in Planejamento;
  falling behind triggers a re-plan suggestion, not guilt copy.

### R1.8 AI lesson summary — M

- **What**: one-tap summary of a lesson/module: key points,
  formulas in school notation, 3–5 flashcards offered into the
  deck, generated from lesson metadata/topic (and transcript only
  if legitimately available keyless).
- **Why**: turns watching into retaining; automation-first.
- **Boundaries**: AI output labeled as AI; validated structure;
  saved as note/flashcards only on user tap (content creation,
  not module review — the no-review rule covers ready-made
  modules, summaries are user-requested artifacts).
- **Dependencies**: AI provider port; notes/flashcards (Stages 4–5).
- **Risks/limits**: keyless AI rate limits; no transcript scraping
  beyond legitimate keyless sources — summary quality bounded by
  available input, stated honestly.
- **Acceptance**: summary generates on device with no key, renders
  math correctly, flashcards land in deck; rate-limit error is
  clear and recoverable.

### R1.9 AI ENEM essay correction by competency — L

- **What**: write/paste redação, AI returns per-competency scores
  (C1–C5, 0–200 each), strengths, fixes, and a rewrite suggestion
  for the weakest paragraph; history of essays and scores.
- **Why**: high-value ENEM feature course platforms charge for;
  free plus here.
- **Boundaries**: formative feedback, labeled AI estimate — never
  presented as official INEP grading; essay text stays local
  except the generation request itself.
- **Dependencies**: AI provider port with long-input handling;
  essay entity (additive migration + format collection).
- **Risks/limits**: keyless AI input/output caps may force
  chunking or BYOK suggestion for full essays; scoring variance
  must be communicated.
- **Acceptance**: full essay corrected on device keyless (or honest
  limit message with path), competencies sum correctly, history
  persists and exports.

### R1.10 AI tutor: explains your error + "explain like I'm 12" — M

- **What**: after answering (right or wrong), "Explicar meu erro"
  / "Explicar simples" buttons: tutor explains why the chosen
  option fails, why the correct one works, in plain language,
  Socratic hint mode optional (hint before answer only on explicit
  request, never revealing the answer by default).
- **Why**: commented-question value for official questions that
  ship without explanations; Photomath/Gauth-style clarity.
- **Boundaries**: post-answer by default; pre-answer hint is
  opt-in and answer-free; AI-generated commentary labeled as such.
- **Dependencies**: AI provider port; question provenance context.
- **Risks/limits**: keyless rate limits — cache explanations per
  question locally so repeats are free and offline.
- **Acceptance**: wrong answer → explanation references the chosen
  option; simple mode is visibly simpler; cached explanation
  opens offline.

### R1.11 Photo of a question → step-by-step solution — L

- **What**: photograph/pick an image of a question; app extracts
  text (OCR/vision via AI provider where supported), solves
  step-by-step in school notation, offers saving to bank/error
  notebook.
- **Why**: Photomath-style rescue for homework/class questions
  outside the bank.
- **Boundaries**: user-provided image only; no scraping; solution
  labeled AI; image processed for the request, stored only if
  user saves the question.
- **Dependencies**: camera/image picker (Expo Go compatible),
  vision-capable provider path — keyless provider vision support
  must be verified first; BYOK fallback honest.
- **Risks/limits**: **highest uncertainty in R1** — keyless vision
  availability/quality; OCR errors on math; privacy copy required.
  May need to slip to Refinement 2 if keyless vision is not viable.
- **Acceptance**: photo of a printed MC question yields readable
  extraction + steps on S24+; failure states are honest with
  retry/manual entry path.

---

# Refinement 2 — Depth, polish, and retention

Theme: exam realism, in-app media, data safety, and the small
correctness items that make daily use smooth. 20 items, proposed
order R2.1 → R2.20 (small fixes R2.8/R2.10/R2.19/R2.20 may be
pulled forward as a bundle). Estimated total: **~22–30 sessions**
(8 S, 9 M, 3 L).

### R2.1 Real ENEM mock + quick mock + SISU simulator — L

- **What**: full ENEM-format simulado (areas, 2-day structure
  option, essay slot linking R1.9, TRI-aware rough estimate),
  quick mock (15 questions, ~30 min), SISU simulator (score vs.
  course cutoffs entered/selected by user).
- **Why**: Descomplica exam realism; goal card (R1.6) gains a
  truthful input.
- **Boundaries**: SISU cutoffs are user-entered or clearly dated
  reference values — no scraping of official systems; TRI is an
  estimate, labeled.
- **Dependencies**: Simulado engine, expanded bank, R1.6/R1.9.
- **Risks/limits**: bank area coverage per ENEM area must be
  verified; long sessions need resume (R1.2/R2.8).
- **Acceptance**: full mock completable across app restarts;
  quick mock in one sitting; SISU result explains its inputs.

### R2.2 In-app lesson playback — M

- **What**: play YouTube lessons inside the app (official embed
  player) instead of leaving to the YouTube app; mark completed
  from playback progress where the embed allows.
- **Why**: keeps the study flow unbroken; module home becomes a
  real classroom.
- **Boundaries**: official embed only — no stream extraction, no
  download (parked P.5), ads/terms of the embed respected.
- **Dependencies**: lesson entities, keyless discovery metadata.
- **Risks/limits**: embed restrictions per video (owner-disabled
  embeds fall back to external open); Expo Go WebView performance.
- **Acceptance**: lesson plays in-app on S24+; disabled-embed
  videos fall back gracefully; completion state updates.

### R2.3 Read-aloud — S

- **What**: text-to-speech for notes, summaries, question
  statements (post-answer explanations included), with speed
  control; pt-BR voice.
- **Why**: accessibility + study while commuting; complements
  spoken math forms already implemented.
- **Boundaries**: device TTS only (offline); no cloud voices.
- **Dependencies**: expo-speech (Expo Go compatible — verify).
- **Risks/limits**: math reading quality varies; use existing
  spoken-form labels where available.
- **Acceptance**: statement and explanation read aloud in pt-BR;
  stop/pause works; reduced-motion users unaffected.

### R2.4 Total focus mode — S

- **What**: one-tap focus: hides island menu/badges, blocks
  in-app distractions, Pomodoro-linked, exit gesture deliberate.
- **Why**: deep-study sessions without phone temptation surfaces.
- **Boundaries**: in-app only — cannot block other apps without
  device-admin permissions (out of scope, stated honestly).
- **Dependencies**: Pomodoro (Stage 7), motion system.
- **Risks/limits**: must never trap the user; emergency exit clear.
- **Acceptance**: focus session runs distraction-free in-app;
  exit restores UI exactly.

### R2.5 Automatic backup + reminder — M

- **What**: scheduled local `.studyprofile` full backup to a
  user-chosen folder (SAF), retention of last N, gentle reminder
  if backup is stale; restore entry point.
- **Why**: local-first data deserves local-first safety; no cloud
  account required.
- **Boundaries**: user-chosen destination only; encryption option
  reuses Stage 2; no silent upload anywhere, ever.
- **Dependencies**: Stage 2 export; Android scoped storage rules.
- **Risks/limits**: background execution limits in Expo Go —
  backup on app open/foreground if scheduled work is unreliable,
  stated honestly. (Import/export *retest* remains deferred per
  Gabriel; this item builds on export, restore verification only
  when he chooses.)
- **Acceptance**: backup file appears in chosen folder on schedule/
  open; stale-backup reminder shows once, dismissible.

### R2.6 Global search — M

- **What**: one search across subjects, modules, lessons, notes,
  questions (statement, answers hidden in results), flashcards,
  tasks; diacritics-insensitive; grouped results with deep links.
- **Why**: Stage 4 scoped global search; hub structure now makes
  it the fastest path to anything.
- **Boundaries**: local data only (online discovery stays in its
  own flows); answer text never in result snippets.
- **Dependencies**: normalized `search_text` pattern (Stage 4).
- **Risks/limits**: large banks need indexed/paged queries, not
  in-memory scans.
- **Acceptance**: search finds items from every entity type on
  device; no answer leakage in snippets.

### R2.7 Share module — M

- **What**: export a single subject/module (lessons links,
  questions, flashcards) as a shareable file; import merges into
  the receiver's profile with dedup.
- **Why**: Quizlet-style sharing without accounts or servers;
  teachers/friends exchange ready-made modules.
- **Boundaries**: file-based via `.studyprofile` subset format;
  official questions keep attribution; AI content labeled.
- **Dependencies**: Stage 2 format/merge machinery.
- **Risks/limits**: format versioning discipline; malicious-file
  validation reuse.
- **Acceptance**: module exported on one profile imports cleanly
  into another, dedup proven, attribution intact.

### R2.8 Preserve section state — S

- **What**: leaving a hub section and returning restores scroll,
  filters, and in-progress local state instead of restarting.
- **Why**: known limit since UI pass 2; daily-use smoothness.
- **Boundaries**: session state only; persisted data unchanged.
- **Dependencies**: hub architecture.
- **Risks/limits**: memory with many mounted sections — cap/expire.
- **Acceptance**: set a filter, switch tab, return — state intact.

### R2.9 Guided first opening — M

- **What**: first-run flow: pick track/goal → catalog adds
  ready-made modules → Estudar agora ready; skippable, resumable,
  never a wall.
- **Why**: first impression must be "already studying", not setup.
- **Boundaries**: uses existing catalog/ready-made pipeline; no
  account, no key, no manual assembly.
- **Dependencies**: catalog, R1.1/R1.6 improve it.
- **Risks/limits**: module preparation time on first run must show
  honest progress.
- **Acceptance**: fresh install reaches a studyable Home in ≤3
  decisions; skip path lands on a useful empty state.

### R2.10 Edit question/flashcard — S

- **What**: full edit for user/AI/imported questions and
  flashcards (today create/delete only), preserving provenance
  and attempt history.
- **Why**: correctness fix; OCR/AI imperfections become fixable.
- **Boundaries**: editing official questions marks them as edited
  copies; attribution retained.
- **Dependencies**: Stage 5 entities.
- **Risks/limits**: edits must not corrupt exam history snapshots.
- **Acceptance**: edit statement/options/answer; history intact;
  edited official question labeled.

### R2.11 Streak + daily goal gamification — M

- **What**: unified streak (any study counts, not only Questões
  do dia), daily goal ring (minutes/questions), gentle
  celebrations; no punitive hearts/loss mechanics.
- **Why**: Duolingo retention, non-competitive per product plan.
- **Boundaries**: derived from records; full achievements system
  stays Stage 8.
- **Dependencies**: study sessions, daily state (Praticar).
- **Risks/limits**: streak forgiveness (freeze day) to avoid
  anxiety mechanics — Gabriel decision (open question Q5).
- **Acceptance**: study actions advance ring/streak; missed day
  handled per chosen forgiveness rule; celebrations respect
  reduced motion.

### R2.12 Question annotation + bookmarks — S

- **What**: bookmark any question; attach a personal note/
  annotation visible in review and error notebook.
- **Why**: Gran-style marking of tricky questions; feeds revision.
- **Boundaries**: annotations are user data, export in profile.
- **Dependencies**: question entity (additive fields).
- **Risks/limits**: annotation UI must not reveal answers early.
- **Acceptance**: bookmark + note persist, filter bank by
  bookmarked, note shows in review.

### R2.13 Commented questions — M

- **What**: explanations attached to bank questions where a
  legitimate source exists, plus cached AI explanations (R1.10)
  surfaced as commentary; coverage indicator per question.
- **Why**: commented questions are the core value of paid banks;
  here free and honest about origin.
- **Boundaries**: never present AI text as official commentary;
  no scraped commentary from copyrighted sites.
- **Dependencies**: R1.10 cache; provenance fields.
- **Risks/limits**: official commentary coverage is thin — value
  comes from AI cache growth.
- **Acceptance**: answered question shows commentary with origin
  label; coverage grows with use, offline after first view.

### R2.14 Gran-style filters, remainder — S

- **What**: extend bank search filters beyond banca/year/subject
  (done) to órgão/cargo/área where metadata exists, difficulty,
  answered/wrong/bookmarked state, has-commentary.
- **Why**: concurso-style precision browsing for targeted drills.
- **Boundaries**: only metadata actually present; no invented
  órgão/cargo for vestibular questions.
- **Dependencies**: expanded bank metadata, R2.12/R2.13 states.
- **Risks/limits**: concursos civis coverage remains absent from
  the source (military labeled honestly).
- **Acceptance**: combined filters return correct subsets on
  device; empty states explain which filter emptied results.

### R2.15 Quizlet-style match game — S

- **What**: timed matching game from flashcard decks (term ↔
  definition), best-time per deck, wrong pairs return to review.
- **Why**: playful retention; reuses decks with zero new content.
- **Boundaries**: game only; scheduling stays SM-2/FSRS (R2.17).
- **Dependencies**: flashcards (Stage 5), motion system.
- **Risks/limits**: accessibility alternative for motor/visual
  needs (untimed mode).
- **Acceptance**: match session completes, best time persists,
  untimed mode available.

### R2.16 Agenda recurrence — M

- **What**: recurring tasks/agenda blocks (daily/weekly/custom),
  exceptions, series edit; reverse schedule (R1.7) uses it.
- **Why**: deferred since Stage 7; real study routines repeat.
- **Boundaries**: local notifications best-effort (Expo Go/Samsung
  battery limits stated).
- **Dependencies**: Stage 7 Task entity (additive migration).
- **Risks/limits**: recurrence edge cases (DST, exceptions) need
  tested date logic.
- **Acceptance**: weekly study block repeats, single occurrence
  editable, notifications fire best-effort on S24+.

### R2.17 FSRS migration — M

- **What**: migrate flashcard scheduling from SM-2 variant to
  FSRS using reserved fields; migrate existing review history;
  retention target setting.
- **Why**: Anki-grade retention efficiency; D9 anticipated it.
- **Boundaries**: migration is one-way with backup prompt;
  scheduling only, no UI redesign.
- **Dependencies**: Stage 5 fields reserved for FSRS.
- **Risks/limits**: parameter quality with small histories;
  keep SM-2 fallback if migration validation fails.
- **Acceptance**: existing decks migrate with sane intervals;
  reviews continue without data loss; tests cover migration.

### R2.18 Tags on questions/flashcards — S

- **What**: extend tag assignments beyond content entities to
  questions and flashcards; filter practice/bank by tag.
- **Why**: known Stage 5 limit (tag CHECK constraint); user
  organization across entity types.
- **Boundaries**: additive migration; tags export in profile.
- **Dependencies**: Stage 4 tags.
- **Risks/limits**: migration must preserve existing assignments.
- **Acceptance**: tag a question and a flashcard, filter by tag,
  export/import keeps tags.

### R2.19 YouTube 30-day metadata auto-refresh — S

- **What**: automatically refresh stored YouTube lesson metadata
  older than 30 days (official API terms), keyless path first,
  silent when offline.
- **Why**: compliance + lessons never rot into dead titles.
- **Boundaries**: metadata only; no playback/download changes.
- **Dependencies**: discovery metadata storage.
- **Risks/limits**: keyless source variability; refresh budget
  caps per session.
- **Acceptance**: stale lesson metadata refreshes on open with
  network; offline keeps cached data, no error wall.

### R2.20 Persist motion/haptics toggles — S

- **What**: reduced-motion and haptics settings persist across
  sessions (today session-only), in device preferences and
  profile preferences like other settings.
- **Why**: accessibility settings must stick; known animation-pass
  limit.
- **Boundaries**: settings persistence only.
- **Dependencies**: Stage 3 settings dual-write pattern.
- **Risks/limits**: system reduced-motion still overrides.
- **Acceptance**: toggle off, kill app, reopen — setting retained.

---

# Parked candidates — consolidated, not proposed for R1/R2

Recorded so nothing is lost; each needs its own justification and
Gabriel's explicit pull-forward. Condensed entries.

- **P.1 Eve-of-exam review** — S/M. Day-before-exam light review
  pack (error notebook highlights, formulas, calm copy). Depends
  R1.4/R1.6. Low risk; pull forward if exam-date features land.
- **P.2 Automatic Sunday review** — S. Weekly auto-assembled
  review of the week's wrong/due items. Depends R1.3/R2.11.
- **P.3 Voice dictation** — M. Dictate notes/essay drafts via
  device speech recognition. Expo Go support and pt-BR quality
  must be verified; privacy copy required.
- **P.4 College/technical tracks** — M. Catalog tracks beyond the
  current five (faculdade subjects, technical courses). Content
  authoring effort dominates; no proprietary syllabi.
- **P.5 True offline downloads** — L. Download lessons/questions
  packs for full offline. YouTube downloads violate platform
  terms via unofficial routes — only legitimately downloadable
  material; storage management required. High risk, likely
  rejected in current form.
- **P.6 Audio lessons** — M/L. Audio-first lesson mode (TTS of
  summaries/notes is R2.3; true audio catalog needs legitimate
  sources). Overlaps P.5 licensing.
- **P.7 PDF import** — M. Import PDF material into notes/modules,
  extract text for summaries/flashcards. Parser quality and large
  files are the risk; user files only.
- **P.8 Home-screen widget** — M/L. Android widget (streak, next
  session, Questões do dia). **Not possible in Expo Go** — needs
  dev build/APK, so it belongs after Stage 9 build proof.
- **P.9 Smart notifications** — M. Contextual reminders (streak
  at risk, due reviews, plan behind) beyond Stage 7 basics.
  Local only; Samsung battery limits; must stay non-nagging.
- **P.10 Guess detector** — M. Flags likely-guessed correct
  answers (fast + hard + pattern) for extra review. **Stage 8
  analytics** — parked here only to record the idea.
- **P.11 Light/visual themes** — L. **Stage 10**, not Refinement.
  Recorded to prevent scope creep; base style stays until then.

# Explicitly out of scope for Refinement

- Stage 8 full dashboard/analytics/achievements; Stage 9 release
  work and D14 naming; Stage 10 themes; Stage 11 local AI;
  Stage 12 Windows.
- Any server, account system, cloud sync, subscription, or paywall.
- Scraping copyrighted question/commentary sites; bundling
  official questions into the app; YouTube stream extraction or
  downloads.
- Punitive gamification (hearts, loss, public ranking).
- Git commits/pushes/publishing without Gabriel's explicit
  permission (standing rule, unchanged).

# Proposed order and totals

1. **Refinement 1** (11 items, ~18–24 sessions): R1.2 → R1.3 →
   R1.4 → R1.1 → R1.5 → R1.6 → R1.7 → R1.10 → R1.8 → R1.9 →
   R1.11 (photo last; may slip if keyless vision fails).
2. **Refinement 2** (20 items, ~22–30 sessions): small-fix bundle
   first (R2.8, R2.10, R2.19, R2.20), then R2.9 → R2.6 → R2.5 →
   R2.11 → R2.12 → R2.13 → R2.14 → R2.15 → R2.3 → R2.4 → R2.2 →
   R2.16 → R2.17 → R2.18 → R2.7 → R2.1.
3. **Parked** (11 items): only by explicit pull-forward.

Each part is delivered in testable increments with Gabriel device
verification, tests green, docs updated, and honest limits —
same working pattern as Stages 0–7 and the pre-Stage 8 steps.
Schema/format changes, where an item requires them, are additive
migrations with `.studyprofile` backward compatibility and tests.

# Open decisions for Gabriel

- **Q1.** Approve this split (R1 learning loop / R2 depth+polish /
  parked), or move items between parts?
- **Q2.** R1.11 photo question: keep in R1 despite keyless-vision
  uncertainty, or park it until verified viable?
- **Q3.** R1.9 essay correction: accept keyless limits (possible
  chunking/BYOK suggestion for very long essays), or require
  full-essay keyless as a hard gate?
- **Q4.** R1.5 mastery: suggestion-only (recommended) or true
  gating that locks advanced modules until mastery?
- **Q5.** R2.11 streak forgiveness: freeze day per week, or strict
  streak?
- **Q6.** R2.1 SISU simulator: user-entered cutoffs only, or also
  a dated built-in reference table (maintenance burden)?
- **Q7.** Any parked item to pull forward now (P.1/P.2 are cheap
  once R1 lands), or confirm parked?
- **Q8.** After Refinement, next is Stage 8 — confirm Refinement
  still precedes Stage 8, or interleave?

# Authorization gate

This document is a proposal. Implementation of Refinement 1,
Refinement 2, or any parked item begins only after Gabriel
(1) approves this scope (with any amendments from Q1–Q8) and
(2) separately authorizes starting that part. Approving ideas,
or approving this scope, is not authorization to build.
