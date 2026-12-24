# Praticar — five modes (pre-Stage 8 step)

Implemented 2026-12-22 at Gabriel's explicit direction
("Implementar os 5 botões do Praticar"), from his specification of
2026-12-22. Device verification pending.

## Gabriel's specification and how each mode behaves

The Praticar tab home matches the approved mockup: hero
**Questões do dia**, 2x2 grid **Fixação / Revisar conteúdos /
Desafie-se / Simulado** with rule subtitles, and the previous tools
(question bank, flashcards, question search, AI generation, exams
history, stats) behind a secondary **Ferramentas** card. Home
deep-links to the individual tool sections keep working.

Core principles (inviolable): the app draws every session
automatically, restricted to the subject/module/track being
learned; the student never reviews or chooses individual
questions; answers/explanations are never visible before answering;
AI question creation is a free plus, never a paywall; keyless
sources by default, no API-key pasting.

1. **Fixação** (name chosen by Muse, accepted by Gabriel): pick a
   subject, session starts. 10 questions easy-to-hard
   (5 easy, 4 medium, **at most 1 hard**, last). Gabriel fixed the
   difficulty rule, not the count; 10 is the documented choice.
2. **Revisar conteúdos**: one tap. Varied questions only from
   subjects already seen (modules added, attempts, flashcards, or
   completed lessons), at most 20 and a full session from 15
   (Gabriel: "max 15-20"). Wrong-before questions return first
   (spaced return), recent answers are deprioritized, subjects
   rotate round-robin for variety.
3. **Desafie-se**: pick a module (subject filter, then module) and
   5 or 10. **Hard questions only**, restricted to the module topic
   plus its subtopics, timed **40 min for 5 / 1h20 for 10** exactly
   as specified, visible countdown, auto-finish at zero.
4. **Simulado**: pick a course/track (ENEM, Vestibulares,
   Concursos, Ensino Médio, Ensino Fundamental) and 40/50/60.
   Proportional mix across the track subjects present in the
   profile (missing subjects are named honestly in setup),
   exam-like difficulty distribution (~30% easy / ~50% medium /
   ~20% hard), 3 min/question pacing, navigation between
   questions, objective questions only (essay has no auto-grade in
   exam mode). Persisted through the Stage 5 exam machinery
   (`createExamFromQuestions`), so history/stats/review reuse the
   existing paths.
5. **Questões do dia** (main hero button): one tap, **4 easy +
   1 medium**, deterministic per calendar day — the planned set is
   persisted device-locally, so it is the same five all day even if
   the pool grows; a new set tomorrow. Completion and streak are
   persisted per profile in `schema_meta` (`practice_daily_<id>`,
   never exported); hero shows streak/done badge; redoing the same
   day does not double-count.

## Session flow and feedback timing (documented decision)

One question at a time: progress (x de y + bar), difficulty chip,
subject/module chips, origin chip (ENEM (INEP) / Open Trivia DB /
AI free / imported / your bank), RichText prompt/options (inline
images and school math notation), selectable options, confirm.
Feedback timing — Gabriel specified counts/difficulties/times, not
feedback timing: **immediate** in Fixação, Revisar, Desafie-se and
Questões do dia (correct bounce / wrong gentle shake + haptics from
the motion system, gabarito + explanation only after answering,
answers locked after confirm); **Simulado is exam-like** — answers
can be revisited before submitting, gabarito only in the result.
Essay questions in immediate modes reveal and self-assess, as in
the solve flow. Results: score, correct/wrong, time used,
per-question review (answers now visible), weak subjects/modules,
new-session and back actions, streak update for Questões do dia.

## Draw, difficulty, and automatic fill

Pure logic in `apps/mobile/src/practice/practice-logic.ts`
(seeded draws, quotas, daily determinism, streak, answer-hiding
view model, feedback timing); service in `practice-service.ts`.
Difficulty is the question's stored field. Sources without a real
difficulty (ENEM) are saved as "medium" by the discovery adapter,
but the pool re-tiers them empirically from the student's real
attempts (`empirical-difficulty-logic`: stored tier as prior, two
consistent attempts move the tier, hinted correct = half credit),
so ENEM stops being all-medium in Fixação/Dia quotas once attempted
— no manual marking; Simulado keeps stored difficulty. AI and
Open Trivia DB carry real
difficulties. Quota shortfalls substitute from the nearest easier
difficulty and never add extra hard questions to Fixação/Dia.

When the local bank cannot fill a quota, preparation fills
automatically with honest progress ("Preparando suas
questões..."), reusing existing machinery, provenance and dedup,
never showing answers during filling:

1. **Expanded official question bank** (keyless, runtime fetch —
   see [QUESTION-BANK-NOTES.md](QUESTION-BANK-NOTES.md)): one batch
   plan per mode, right banca for the track/subject, accepted
   surplus cached into the local bank for offline repeat draws.
2. **ENEM API** (keyless, official) when the subject maps to a
   discipline — medium/any needs, keyword = module name for
   Desafie-se-style restriction where applicable, year rotating.
3. **Open Trivia DB** (keyless) where relevant: English subjects,
   or mapped categories when the UI locale is en-US (questions are
   English-only).
4. **Keyless AI** (Pollinations default; BYOK optional advanced) as
   a free plus and last resort only, at most 2 generations per
   preparation (Fixação: 1), validated by the existing Zod gate,
   and share-capped since 2026-12-23 (below).

Caps: at most one expanded-bank batch plan (≤3 batch queries),
6 ENEM searches, 2 OpenTDB searches and 2 AI generations per
session preparation (Fixação: 1 AI generation, 75s total budget). When sources cannot complete
the quota (rate limits, offline, small catalog), the session starts
**partial** and says so; an empty pool shows an honest empty state
with paths to add ready-made subjects or open Ferramentas — never a
dead end. Filled questions are saved into the bank with provenance,
so later sessions draw locally and offline.

## Persistence

No schema or `.studyprofile` format change. Attempts record
through `solveQuestion` (immediate modes) and exam slots
(Simulado), so stats, history, most-missed and accuracy keep
working and export normally. Daily plan/completion/streak are
device-local `schema_meta`, like module-prep status.

## Honest limits

- A 40-60 question Simulado from an empty bank cannot be completed
  in one preparation: ENEM fills school tracks substantially, but
  Concursos (no ENEM mapping) relies on the expanded bank plus the
  capped AI share (below) — partial sessions are expected until the
  bank grows (ready-made modules help).
- Keyless AI is ~1 generation/45s and 100/day per IP; consecutive
  preparations may hit the limit and go partial.
- ENEM difficulty is not published upstream; those questions count
  as medium, so Fixação easy/hard slots and Desafie-se rely on AI
  or bank questions with real difficulty labels.
- Open Trivia DB questions are English-only.
- Simulado excludes essay questions (no auto-grade); other modes
  include them with self-assessment.
- Track subjects not yet added to the profile are excluded from
  the Simulado mix and named in setup; adding the track in Estudar
  completes it.
- Daily set is fixed once planned for the day, including a partial
  set if sources failed that morning; redoing does not redraw.

## Device checklist (Galaxy S24+)

1. Praticar home matches the mockup: hero + 2x2 grid + Ferramentas;
   tools still open bank/flashcards/search/AI/stats.
2. Questões do dia: 4 easy + 1 medium, same set on re-entry, done
   badge + streak after finishing.
3. Fixação: pick a subject, ladder easy-to-hard, only one hard.
4. Revisar: one tap, only seen subjects, 15-20 questions.
5. Desafie-se: module + 5 (40 min) and 10 (1h20), hard only,
   countdown visible.
6. Simulado: track + 40, navigate between questions, no gabarito
   until submitting, result review complete, exam in history.
7. Empty/partial path: a mode with a small pool prepares with
   progress and either fills or starts partial with the note.
8. Answers never visible before confirming, in every mode.

## 2026-12-23 fixes: Fixação loop, simulado dedup, AI share cap

Three parallel fixes, integration-verified together (typecheck,
lint, 1,145 tests + 1 skipped, Android export):

- **Fixação loading loop** (external ETEC user): preparation is
  watchdog-bounded — 75s total, expanded-bank leg ≤40s with an
  early stop once the session need + dedup buffer is in hand
  (`minCount`; the rest of the plan is cache surplus only),
  difficulty needs capped at the session's open slots (quota
  deficit alone overstates them after easy substitution), the
  unsatisfiable hard slot relaxes to medium for vestibulinho
  goals (official pool is easy-tier), and AI runs at most once
  (≤30s) and not at all once ≥5 questions are in hand. The
  session always ends with questions or an honest partial/empty
  state, never an open-ended spinner.
- **Simulado dedup**: the pool is deduped by id AND normalized
  stem (best copy kept: own banca, then official provenance,
  then unseen), unseen questions draw before already-seen ones
  (a full-but-seen simulado triggers a fresh fill instead of
  reshuffling repeats), and a final guard after base-text group
  expansion guarantees no id/stem repeat and the exact format
  count (e.g. ETEC 50).
- **Bank expansion + AI share cap**: see
  [QUESTION-BANK-NOTES.md](QUESTION-BANK-NOTES.md) — CEFET-MG +
  6 IFs joined every vestibulinho similar pool (~1,229 → 2,401
  gated official questions), FEMPAR/UEG joined Vestibulares/
  Ensino Médio, provenance rank (official → own bank/imported →
  AI last) is primary in every draw, and AI generation is capped
  at 10% of the session target (min 1) counting AI already
  drawn; banked AI beyond the cap triggers an official
  replacement fill even when the quota is full. Sessions show
  their official/AI/other composition.
