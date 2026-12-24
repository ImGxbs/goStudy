# Stage 8 — Dashboard and performance intelligence

**Status: implemented 2026-12-22 at the user's authorization
("Vamos para a etapa 8"); device verification pending.**

Stage 8 turns recorded data into useful information: a real-data
dashboard on Home, a dedicated Performance section with analytics
and weak-point detection, explainable recommendations, and
non-competitive gamification (XP, levels, streaks, achievements).
Everything is computed locally from existing records — attempts,
exams, flashcard reviews, study sessions, completed lessons, daily
questions, goals — so it works offline, needs no account/key, and
recomputes correctly after a profile import. No schema or
`.studyprofile` format change: the only new persisted state is
achievement unlock timestamps in device-local `schema_meta`
(`achievements_<profileId>`, never exported).

## Dashboard (Home)

Home keeps the approved base UI style, island menu, animations and
functionality shortcut cards, and gains:

- **Data-driven featured recommendation.** Ranked from real data —
  Questões do dia pending, due flashcards, weakest subject
  (Fixação), weakest/unfinished module, simulado, review — rotating
  across launches with the most urgent recommendation in every other
  slot (same feel as the previous featured rotation, now grounded in
  performance). Frozen per launch; deep-links to the right action.
  Falls back to the previous functionality rotation until
  performance data loads.
- **Today overview card** (tap → Performance): daily-questions
  status, study streak, agenda today, due flashcards, minutes
  studied today, overall accuracy + questions answered, study
  minutes this week, and active goal progress (daily/weekly/monthly
  goals from Stage 7, all set targets).
- **Achievement celebration card** when new achievements unlock
  (celebratory pulse + haptic, tasteful, reduced-motion safe).
- **Desempenho shortcut card** showing level/XP, deep-linking to
  Planejamento → Desempenho.

Empty states are honest: no fake numbers — accuracy shows an
invitation to answer questions until graded attempts exist.

## Performance section (Planejamento → Desempenho)

Placement decision: Planejamento hub (goals/consistency already live
there), reachable from the Home overview card, the Desempenho
shortcut, and achievement celebrations.

- **Level/XP/streak header** with progress to next level.
- **Evolution chart** (7/30/90 days): native-View bars, accuracy
  (green) + study minutes (blue), bucketed daily / 3-day / weekly.
  Full text equivalent under the chart and as the chart's
  accessibility label, so screen readers get every bucket.
- **Weak points** ("Pontos para reforçar"): weakest subjects and
  modules ranked by error rate weighted by volume (log) and
  recency, with evidence (accuracy, answered count), improvement vs
  the previous 14 days, low-evidence flag under 5 graded answers,
  and a concrete next action per item (subject → Praticar modes;
  module → question bank filtered to that module).
- **Accuracy by subject, by module, by banca/source** (expanded-bank
  banca parsed from saved attribution, e.g. FUVEST; otherwise ENEM /
  Open Trivia DB / free AI / imported / own bank), **by difficulty**.
- **Mock exams**: finished count, average, best, trend (last 3 vs
  previous 3), recent history.
- **Flashcard retention**: share of good/easy grades + review count.
- **Planned vs studied (week)** per subject (Stage 7 data).
- **Module progress**: lessons completed/total, questions answered,
  accuracy per module.
- **XP breakdown** by source and the **achievements grid** (21
  milestones with progress bars).

## Gamification rules (non-competitive)

- **XP** (deterministic from records, each record counts once):
  correct answer 10, attempted answer 2, lesson completed 15,
  flashcard review 3 (again 1), 1 XP per full 5 studied minutes,
  finished exam 50 + up to 50 by score, Questões do dia completed
  25. No double-counting: XP is derived, never incremented.
- **Levels**: triangular thresholds — level _n_ at `50·(n−1)·n` XP
  (L2 = 100, L3 = 300, L4 = 600, L5 = 1000, L10 = 4500).
- **Study streak**: days with any study activity (attempts, reviews,
  sessions, completed lessons, finished exams, daily questions).
  **One freeze day per calendar week** — a single missed day never
  breaks the streak; today not yet studied keeps it alive. Longest
  streak tracked. No hearts, no punishment, no leaderboard, no
  paywall.
- **Achievements** (21): first/100/500/1000 questions, 50/250
  correct, 80% accuracy (min 50 graded), first/5 exams, exam at
  80%, streak 3/7/30, 10/50 lessons, 100 reviews, module completed
  (≥3 lessons, all done), 7 daily-question days, 10 study hours,
  level 5/10. Unlock timestamps persist device-locally; sync
  celebrates only newly unlocked and never revokes.
- **Goals**: existing daily/weekly/monthly goals surface on Home
  and count toward the dashboard; no separate goal system.

## Implementation

- `apps/mobile/src/services/performance-logic.ts` — pure, tested:
  accuracy groupings, evolution buckets, window accuracy, weak-point
  ranking, recommendations + featured pick, XP, levels, streak with
  freeze, achievements + sync diff, retention, exam trend.
- `apps/mobile/src/services/performance-service.ts` — loads local
  records once per focus, resolves subject/module (subtopics →
  root module) and banca/source, computes everything, syncs
  achievement unlocks.
- `apps/mobile/src/components/performance/performance-section.tsx`
  — the analytics UI (native bars, no chart dependency).
- Home (`app/(tabs)/index.tsx`) and Planejamento hub wiring;
  i18n pt-BR/en-US (`performance.*`, 128 keys each, parity kept).
  Also added the previously missing `common.start` CTA string.

Out of scope (unchanged): Refinement items (Estudar agora, error
notebook, mastery gating, goal/cutoff, AI tutor/essay/photo), Stage
9 release/D14, themes. Answers-hidden and keyless rules untouched.

## Verification

- Typecheck 8/8, lint 8/8 (incl. no-hardcoded-strings), **368 tests
  green** (350 previous + 18 performance-logic: groupings, buckets,
  weak-point ranking/improvement, recommendations/rotation, XP
  no-double-count, levels, streak freeze/break, achievements/sync,
  retention, exam trend, empty-data honesty).
- `expo config`: SDK 58.0.0, `app.studyplatform`.
  `expo export --platform android`: success (see delivery report).
- Secret scan clean.

## Honest limits

- Trends need data volume: weak points below 5 graded answers are
  flagged low-evidence; evolution/accuracy are only as meaningful
  as the attempts behind them. The UI says so instead of inventing
  precision.
- Banca grouping depends on saved attribution (expanded-bank
  questions); older/manual questions group under their source.
- Achievement unlock timestamps are device-local (not exported);
  after importing a profile on another device, achievements
  re-derive from records and may celebrate once there.
- Deep-links land on the Praticar modes home / filtered bank, not
  pre-started sessions — the user still taps the mode (by design:
  no session starts without the user).

## Device checklist (Galaxy S24+)

1. Home: overview card with today's real numbers; featured card
   recommends something grounded (daily/flashcards/weak subject).
2. Planejamento → Desempenho: level/XP/streak header; evolution
   chart switching 7/30/90 with readable text summary.
3. Weak points list matches where you actually miss; tapping a
   module opens the bank filtered to it.
4. Accuracy by subject/module/banca/difficulty matches your history.
5. Answer questions / finish a simulado / complete a lesson, return
   Home: XP, accuracy and streak moved; new achievement celebrates
   once, not again on next open.
6. Miss a day (or check copy): freeze-day explanation visible, no
   punishment language anywhere.
7. English locale + large font: no cut-off text; screen reader reads
   chart summary and progress bars.
8. Airplane mode: dashboard and Performance fully work offline.
