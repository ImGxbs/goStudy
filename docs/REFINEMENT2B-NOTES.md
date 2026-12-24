# Refinement 2 Slice B — ENEM mock/SISU, commented questions, match game

Implemented 2026-12-22 after Gabriel authorized Refinement 2.
Scope: [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md) R2.1, R2.13,
R2.15 only. No other R2 items, no parked items, no themes. The
decluttered 4-tab structure (Início / Estudar / Praticar /
Progresso) is preserved; everything lives in Praticar (Ferramentas
→ Simulado ENEM e SISU; flashcards → Jogo de combinar) with the
goal input surfaced in Progresso/Home. Automation-first, answers
hidden pre-attempt/finish, keyless/no paywall and offline-first
are unchanged.

## What shipped, item by item

1. **Real ENEM mock + quick mock + SISU simulator (R2.1)** —
   Praticar → Ferramentas → Simulado ENEM e SISU.
   - Full mock in official format: 180 multiple-choice questions,
     45 per area, official order and timing — day 1 Linguagens +
     Ciências Humanas + essay slot (5h30), day 2 Ciências da
     Natureza + Matemática (5h). Two-day structure (default, like
     the real exam) or single sitting. The essay slot links the
     R1.9 correction flow and can attach the latest corrected
     essay's score to the mock.
   - Quick mock: 15 questions (4/4/4/3 across areas), ~30 min.
   - Questions draw from the local bank by ENEM area (declared
     `area` field first, else the subject's catalog discipline;
     unmapped subjects never enter under a guessed area).
     Deficient areas fill keylessly, in order: expanded official
     bank (`enem_inep`, area-filtered; Matemática by materia) then
     ENEM API per discipline, bounded (≤1 expanded query per area,
     ≤6 ENEM API calls), surplus cached locally. Never AI, never a
     key, never off-area padding: a short area stays short and the
     coverage card shows have/target per area with a partial note.
   - Completable across app restarts: each part is a normal Exam
     entity (slots, snapshots, attempts), the mock record linking
     parts/essay/result is a portable preference, and the R1.2
     resume pointer restores position + the student's own drafts
     (Home → Continuar reopens it). Day 2's exam is created only
     when day 2 starts, so its official timer starts then; a part
     whose official time expires is closed with the answers
     recorded and a notice. Answers, gabarito and commentary stay
     hidden until the whole mock finishes (day 1 finishing alone
     reveals nothing).
   - TRI-aware rough estimate, labeled as an estimate everywhere:
     per area, a difficulty-weighted proportion correct (hard
     corrects worth more, easy misses cost more — the direction
     TRI moves) mapped onto a plausible ENEM scale (0% ≈ 300,
     ~50% ≈ 510, 100% ≈ 820) with an uncertainty range that widens
     for small samples. Overall mean, plus mean-with-essay when an
     essay is linked. Real TRI needs INEP item parameters, which
     are not available; the UI says to trust the range.
   - Goal-card input: finished mock exams feed the existing R1.6
     estimate; the latest mock's TRI estimate also shows in
     Progresso → Meta (with range) and drives the Home goal card
     number/gap when the goal uses the 0–1000 scale.
   - SISU simulator (approved Q6): course, institution, cutoff
     score and component weights are **user-entered only** — no
     scraping, no embedded dated cutoff table. Scores prefill from
     the latest mock estimate and stay editable. The result shows
     the weighted average, gap/status vs the entered cutoff, each
     component's contribution, and an explicit "how we compute"
     explanation naming every input as user-entered. Simulations
     save (portable preference) and can be deleted.
2. **Commented questions (R2.13)** — every post-answer surface
   (Praticar modes, simulado/ENEM review, error notebook, solve
   panel, exam review) now renders a "Questão comentada" block via
   `AnswerKeyView`, replacing the raw explanation dump (provenance
   lines stripped). Origin is always labeled and never upgraded:
   - **Official source**: only an unedited official question whose
     source shipped an explanation. Today's keyless sources ship
     none, so this is rare — nothing is scraped or fabricated.
   - **AI-generated**: cached R1.10 tutor explanations (newest
     first, deduplicated) plus AI-sourced/applied explanations,
     labeled AI + "saved on this device · works offline". After
     the first generation they open offline; coverage grows with
     use.
   - **Your explanation**: manual explanations, including edited
     official copies (whose text the user may have rewritten).
   Personal notes (R2.12) are not commentary and never appear
   here. A pre-attempt coverage chip in the bank shows presence +
   origin only, never content; answers/commentary stay hidden
   pre-attempt. The Slice A has-commentary bank filter now
   reflects real commentary, including cached AI explanations.
3. **Match game (R2.15)** — inside Flashcards: Quizlet-style
   term ↔ definition matching from subject decks (≥4 usable cards,
   duplicates excluded, due cards first, ≤8 pairs per round).
   Timed mode persists the best time per deck (same pairs faster,
   or a larger round); untimed accessibility mode shows no clock
   and never touches best times. Wrongly paired cards return to
   review sooner: graded "again" once at the end, due in ~10 min
   under the existing SM-2 rules, with the count stated. State is
   icon + text + selection (never color alone); the component
   applies no shake/pop animation and shared controls already
   settle instantly under reduced motion.

## Schema / format (additive only, no migration)

- **No schema migration** (v6 from Slice A remains latest) and no
  `.studyprofile` format-version change. New portable preference
  keys only: `enemMocks` (mock records incl. coverage, essay link,
  TRI result), `sisuSimulations` (user-entered cutoffs/weights/
  scores), `matchBestTimes`. Older files lack them; older apps
  ignore them. All parsers are tolerant (junk entries drop).
- Mock parts are normal Exam/Attempt entities (export in full
  backups like any simulado); cached AI commentary stays in the
  device-local AI cache (regenerable, never exported).
- i18n: `refinement2b` namespace, pt-BR/en-US parity (tested).

## Code map

- Pure logic + tests: `apps/mobile/src/refinement/refinement2b-logic.ts`
  (+ `.test.ts`: structure/draw/coverage, TRI anchors/weighting/
  uncertainty, mock-record + SISU parsing/arithmetic, commentary
  origin/cache/filter, match decks/round/reducer/best times,
  resume healing).
- Service: `refinement2b-service.ts` (area fill, mock lifecycle,
  SISU/match persistence); AI cache exposure in
  `ai-tools-service.ts` (`loadAiCacheEntries`).
- UI: `src/components/refinement/enem-mock.tsx`,
  `sisu-simulator.tsx`, `commentary.tsx`, `match-game.tsx`; wired
  into Praticar Ferramentas (`section=enem`), flashcards, bank
  coverage chips, `AnswerKeyView`, Home resume + goal card,
  Progresso goal section.
- `refinement2a-logic.ts`: has-commentary filter widened with an
  optional cached-commentary id set (Slice A behavior unchanged
  without it).

## Honest limits

- **ENEM area coverage**: a full 180-question mock needs 45
  local/fillable MC questions per area. The expanded bank's ENEM
  subset plus the ENEM API (45/area/year) can fill this when
  online, but preparation may take several sequential fetches and
  a first mock on an empty bank can still end partial (coverage
  card says exactly which area is short). Offline, the mock runs
  from whatever the local bank already holds. Live fill was not
  re-verified from the build VM in this slice; draw/coverage/
  partial logic is unit-tested.
- **TRI estimate**: rough by construction (see above). Stored
  difficulty for bank questions is itself an estimate, and
  consistency effects TRI rewards are invisible to a proportion.
  Never present it as an official score.
- Official commentary coverage is effectively zero today because
  no legitimate keyless source ships explanations; commented-
  question value comes from the AI tutor cache growing with use,
  always labeled AI.
- SISU inputs are only as current as what the user typed; the app
  states this and never fetches cutoffs. Score prefill comes from
  the latest mock estimate and does not auto-update saved drafts.
- Match wrong-pair grading uses SM-2 "again" (due ~10 min, lapse
  counted for review-state cards) — intentional, stated in UI.
- Day-2 questions are drawn at mock creation; deleting bank
  questions between days shrinks day 2 (coverage record unchanged).
- Not device-verified yet: checklist below.

## Device checklist (Galaxy S24+, Expo Go)

1. Praticar → Ferramentas → Simulado ENEM e SISU: start the full
   mock (2-day). Coverage card shows per-area counts; answer a few
   day-1 questions, kill the app, reopen via Home → Continuar —
   same questions, answers, drafts and timer. No gabarito anywhere
   during the mock.
2. Finish day 1 (blank-question warning appears), confirm nothing
   is revealed, write/correct an essay from the essay slot and
   attach its score, then start day 2 on a later sitting — timer
   starts at 5h. Finish: per-area TRI estimates with ranges,
   overall + with-essay means, commented review (wrong first).
3. Quick mock: 15 questions, ~30 min timer, result in one sitting.
4. SISU: scores prefilled from the mock; enter a course + cutoff
   + weights, simulate — average/gap/contributions explain the
   inputs; save, leave, return — simulation persists; delete it.
5. Answer a question wrong in Praticar, generate the tutor
   explanation, then find the question in the bank: "Com
   comentário · Comentário gerado por IA" chip, has-commentary
   filter includes it, and the commentary opens in airplane mode
   after answering again. An official question without tutor
   explanation shows no fake official commentary.
6. Flashcards → Jogo de combinar: play timed (best time saved,
   wrong cards due in ~10 min in the review queue), play untimed
   (no clock, best time untouched), enable reduced motion and
   confirm no shake/pop animations.
7. Progresso → Meta: latest mock estimate shows with its range;
   Home goal card number/gap follow it (0–1000 goal).
