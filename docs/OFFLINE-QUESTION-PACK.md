# Offline question pack — proactive official bank on device

Implemented 2026-12-23 at Gabriel's direction: the app keeps a
useful quantity of the official question bank downloaded offline
automatically, instead of fetching on first Praticar use. Device
verification pending. No schema or `.studyprofile` format change,
no new dependency, no AI content.

## What it keeps

- **Target: 600 usable questions** — official (expanded bank /
  ENEM), unattempted, in the goal track's subjects. That is ~10
  full 60-question simulados or ~2 months of daily sets without
  repeats. **Low water: 480** — automatic top-up refills only once
  consumption drops usable below 480 (or a previous fill never
  completed), so a stocked pack causes no network churn.
- **Hard caps: 800 pack questions / 12 MB stored text**, shown in
  the UI next to the actual pack size. Estimated stored size is
  ~1.5 KB/question (≈0.9 MB at target; the estimate switches to the
  observed average once ≥20 pack questions exist). Estimated
  download is ~4 KB per kept question (≈2.4 MB at target), because
  dataset batches carry full rows including rejected ones. The
  estimate is always visible in the card before/without any
  download, and in the confirmation dialog on mobile data.
- **Balance**: target split evenly across goal-track subjects with
  honest official coverage (redação/direito/informática/etc. get no
  share and are never filled with wrong content); each chunk picks
  the subject with the largest deficit, requests its most-wanted
  difficulty (vestibulinho/ensino-fundamental mix: 70% easy /
  30% medium / 0% hard; other tracks 35/45/20), and selection
  spreads bancas with the institution's own banca first
  (`bancasForTrack`, e.g. ETEC own-then-similar pool). Existing
  official questions count toward the balance, so already-stocked
  subjects are not over-downloaded.
- **Official only**: chunks go through the existing expanded-bank
  provider port (`searchQuestionsOnline("expanded-bank", …)`,
  multiple choice, track bancas, materia per subject, rotating
  seed, `excludeExternalIds`) and the existing save path
  (`saveQuestionCandidatesReturning`), preserving provenance,
  banca+year attribution, official PDF link and `ref:` dedup.
  Runtime device download only — nothing bundled, per the license
  posture in `docs/QUESTION-BANK-NOTES.md`. No AI/OpenTDB ever
  enters the pack; the official-first draw and 10% AI share cap in
  Praticar are untouched, and local draws already prefer the local
  bank, so Praticar/Simulado/bank work offline once stocked.
  Answers are never shown by the pack UI (counts only).

## When it downloads (data-saver honesty)

- **Automatic runs are Wi-Fi/Ethernet only** — stricter than the
  Wi-Fi-only-fills toggle, because this is a large proactive
  download: mobile data is never burned silently. On
  cellular/unknown/VPN the pack stays in an honest pending state
  ("Aguardando Wi-Fi…") with the estimated size shown.
- **Download now** is 1 tap in Praticar and Settings > Dados; on
  mobile data it first shows the estimated download size and asks
  for explicit confirmation for that run only. Afterwards it goes
  back to waiting for Wi-Fi. Network kind is re-checked before
  every chunk, so leaving Wi-Fi mid-run stops an automatic run.
- Triggers: choosing a goal (`chooseGoal`, after the offline
  starter pack is seeded — first session never waits on the pack),
  app foreground (deferred ~9 s in `_layout`), and mounting
  Praticar/Settings. First run on a fresh profile therefore starts
  automatically after goal choice on Wi-Fi, or shows the pending
  state; featured areas are never empty (starter + hero unchanged).
- **Foreground chunks only**: Expo Go has no reliable background
  scheduler, so no background download is claimed. Chunks run
  while the app is in the foreground (checked before each chunk,
  60 s per-chunk budget, 10 min per run), state is persisted after
  every chunk, and backgrounding/app kill resumes from the recorded
  chunk cursor + pack ids on the next foreground. A persisted
  "downloading" found on cold start normalizes to "pending".
- Failures back off exponentially (1 min → 30 min cap) and surface
  as an honest error status; a manual tap overrides backoff,
  pause and exhaustion marks. A subject whose pool yields nothing
  new is marked exhausted for the cycle (never loops); exhaustion
  reopens when consumption drops usable below low water, and a
  goal change resets it while keeping pack ownership.

## Pause, clear, profile isolation

- **Pause** persists and stops the active run between chunks;
  automatic runs stay off until resume/download-now.
- **Clear** deletes only pack-downloaded questions that are still
  untouched: unattempted, unbookmarked, no personal note, never
  edited, not quality-flagged, in no list, untagged, and recorded
  in the pack ownership list. Attempted/favorited/annotated/
  edited/listed/tagged and all manual/AI/starter/user questions
  are preserved (count shown). Clearing leaves the pack paused so
  it does not immediately re-download what was just cleared.
  Ownership is device-local meta (`offline_pack_<profileId>` in
  `schema_meta`, never exported): an imported profile has no
  ownership record, so its questions are never pack-cleared, while
  its official questions still count as usable offline.
- **Profile isolation**: runs capture a profile token, write
  through the guarded driver, cancel on profile switch (drain
  handler + abort + token asserts), and stop if the goal changes
  mid-run. State, ownership and counts are per profile.

## UI

`OfflinePackCard` in Praticar home (compact, below the five modes
+ tools, so the approved hero/grid are unchanged) and Settings >
Dados (full). Shows usable/target with progress bar, pack count,
stored size vs cap, estimated remaining download/storage, honest
status line, and 1-tap download-now/pause/resume/clear. Theme
tokens only (all themes), live regions for count/status, labeled
progress bar, pt-BR + en-US (`offlinePack.*`).

## Code

- `apps/mobile/src/practice/offline-pack-logic.ts` — pure target/
  cap/balance/gating/state/clear-safety logic (+ tests).
- `apps/mobile/src/practice/offline-pack-service.ts` — foreground
  chunk orchestration, persisted state, snapshot, pause/clear.
- `apps/mobile/src/components/practice/offline-pack-card.tsx`.
- Wiring: `practice-modes.tsx`, `app/settings.tsx`,
  `app/_layout.tsx` (foreground), `catalog/auto-track-service.ts`
  (goal kick), `services/data-saver-service.ts`
  (`getPackNetworkState`), `services/discovery-service.ts`
  (save returning created questions), `packages/db` META_KEYS
  (`offlinePackPrefix`). `packages/discovery/src/expanded-bank.ts`
  untouched.

## Honest limits

- Download speed is bounded by the slow datasets-server endpoint;
  filling 600 from empty takes multiple foreground minutes/chunks
  (progress is visible; studying meanwhile is unaffected, and the
  starter pack + partial pack already serve sessions).
- Thin pools (e.g. a vestibulinho subject) may exhaust below the
  per-subject share; status says so instead of padding with wrong
  level/AI content. ENEM-track pack is ENEM-banca only.
- Attempted pack questions are preserved forever (history), so
  over a long time the 12 MB cap can bind; clear only frees
  untouched questions. At ~1.5 KB/question the cap is ~8,000
  questions, far above the 600 target.
- No goal chosen = no pack (honest no-goal state); the pack never
  guesses a school level from subject names alone.

## Device checklist (Galaxy S24+)

1. Fresh profile → choose ETEC goal on Wi-Fi → first-win session
   starts offline immediately; Praticar shows "Questões offline"
   counting up toward 600 with downloading status.
2. Turn Wi-Fi off (mobile data) mid-download → status becomes
   waiting-for-Wi-Fi; no silent mobile-data use. Tap "Baixar
   agora" → size-estimate confirmation appears; cancel keeps
   pending, confirm downloads on mobile data for that run.
3. Kill the app mid-download, reopen on Wi-Fi → resumes from the
   previous count (no restart from zero, no duplicates in bank).
4. Airplane mode with a stocked pack → Questões do dia, Fixação
   and Simulado start from the local bank; banca+year chips show;
   no gabarito before answering.
5. Pause → reopen app on Wi-Fi → still paused, count unchanged.
   Resume → top-up continues.
6. Answer/bookmark a few pack questions, then Settings > Dados >
   Limpar pack → untouched pack questions are removed, answered/
   bookmarked ones remain, pack stays paused until download-now.
7. Switch profile → other profile shows its own pack count/state;
   switching back resumes the first profile's pack.
8. Settings > Dados shows pack size vs 12 MB cap and estimate;
   repeat in en-US and a light/glass theme for readability.
