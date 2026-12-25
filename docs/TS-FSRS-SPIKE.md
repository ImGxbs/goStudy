# ts-fsrs spike — decision: adopt 5.4.2 as the FSRS-5 formula engine

Stage 6 of the GitHub-recommendations sequence (2026-12-24). Question:
replace goStudy's hand-rolled FSRS-5 formulas in `packages/core`
with the maintained `ts-fsrs` library (MIT, pure TypeScript
scheduler, no native/WASI optimizer binding), without regressing
existing cards?

## Decision

**Adopted, narrowly.** `ts-fsrs@5.4.2` is pinned exact in
`packages/core` (zero transitive dependencies, engines `node>=20`,
ESM+CJS, no imports in its dist). Only `FSRSAlgorithm` — the memory-state formula engine — is used, configured with goStudy's existing
19 FSRS-5 parameters. goStudy keeps owning everything around it:
the state machine (`again` → 10-minute (re)learning, passes →
review), SM-2 ease bookkeeping, SM-2→FSRS migration replay, the
on-device parameter optimizer, leech handling, and all UI/session
flow. ts-fsrs' own learning-steps scheduler, interval fuzz and
FSRS-6 defaults are **not** used.

Why not the latest, ts-fsrs 6.0.1? It requires `node>=24` (the repo
supports `^22.13 || ^24.3`), adds a `@open-spaced-repetition/srs-kit`
dependency whose main entry carries Temporal-chrono code (Hermes has
no `Temporal`), and rewrites the API around an async scheduler. Its
`models/fsrs-5` subpath is numerically equivalent for our cases, so
it buys nothing here and risks the Expo Go/Hermes path. 5.4.2 is
the last 5.x stable and is self-contained.

Why not ts-fsrs' defaults? They are FSRS-6 (21 parameters, decay
−0.1542): new-card Good would go 3d→2d, Easy 16d→8d, a mature card
at due graded Easy 79d→51d, intervals at 80% retention would stretch
~38% (see table). That would silently change the meaning of every
stored stability/difficulty and invalidate fitted 19-parameter
vectors. A future FSRS-6 move is a separate, explicit migration
(replay history, refit, retest), not a dependency bump.

## How it is wired (`packages/core/src/learning.ts`)

- `fsrsNextState` / `fsrsRetrievability` / `fsrsIntervalDays` keep
  their exact signatures and semantics; internals delegate to a
  cached `FSRSAlgorithm` per parameter vector + retention.
- Parameters passed as `[...w19, 0, 0.5]`: ts-fsrs 5.x runs the
  FSRS-6 engine, and w19=0/w20=0.5 (decay −0.5) makes it compute
  exact FSRS-5 — the same values upstream `migrateParameters` fills
  in, passed explicitly so it does not log its migration notice
  (asserted in tests).
- `enable_fuzz: false`, `enable_short_term: false`,
  `maximum_interval: 36500`. Same-day (<1 day) reviews apply
  `next_short_term_stability` + `next_difficulty` explicitly,
  preserving goStudy's fractional-elapsed semantics. (Upstream
  short-term mode would force w19 ≥ 0.01 and cap post-lapse
  stability at S/e^(w17·w18), drifting from FSRS-5.)
- Input state is clamped to stability [0.01, 36500] / difficulty
  [1, 10] before delegating: ts-fsrs throws on stability < 0.001 or
  difficulty < 1, and a legacy/imported card must stay schedulable.
- Upstream clips parameters to the published FSRS bounds (e.g.
  initial stability ≤ 100, w15 ≤ 1), so an extreme imported fitted
  vector is tamed instead of trusted raw. The optimizer's own
  output (shrunk toward defaults) sits well inside those bounds.

## Comparison evidence

Spike harness compared the previous in-repo implementation against
ts-fsrs 5.4.2 in three configurations: (a) our 19 FSRS-5 parameters
(adopted), (b) ts-fsrs FSRS-6 defaults (rejected above), (c) the
full ts-fsrs scheduler (rejected: learning steps would change the
session flow — new-card Good would stay in learning at 10 minutes
instead of graduating to 3 days, and elapsed days are rounded to
whole days). Golden values are locked in
`packages/core/test/fsrs-parity.test.ts` (23 tests).

Intervals/stability/difficulty at 90% retention unless noted.
"Current" = previous in-repo FSRS-5; adopted config matches it
exactly in every row except same-day Hard (marked †).

| Case | Current s / d / interval | ts-fsrs (FSRS-5 params) | ts-fsrs FSRS-6 defaults |
|---|---|---|---|
| New Again | 0.4026 / 7.1949 / (relearn 10min) | same | 0.212 / 6.4133 |
| New Hard | 1.1839 / 6.4883 / 1d | same | 1.2931 / 5.1122 / 1d |
| New Good | 3.173 / 5.2824 / 3d | same | 2.3065 / 2.1181 / 2d |
| New Easy | 15.6911 / 3.2245 / 16d | same | 8.2956 / 1.0 / 8d |
| Review s=10 d=5 @due Again (lapse) | 2.1077 / 6.607 / 2d | same | 1.392 / 8.3418 / 1d |
| Review @due Hard | 15.3139 / 5.7994 / 15d | same | 23.2469 / 6.666 / 23d |
| Review @due Good | 32.9543 / 4.9918 / 33d | same | 32.0267 / 4.9902 / 32d |
| Review @due Easy | 78.6287 / 4.1842 / 79d | same | 51.2539 / 3.3145 / 51d |
| Overdue 30d Good | 67.5844 / 4.9918 / 68d | same | 53.5576 / 4.9902 / 54d |
| Overdue 30d Again | 2.8561 / 6.607 / 3d | same | 1.6162 / 8.3418 / 2d |
| Mature s=100 d=3 @100d Good | 332.5959 / 3.001 / 333d | same | 300.1192 / 2.9922 / 300d |
| Retention 0.80, interval(s=10) | 24d | 24d | 33d |
| Retention 0.85 / 0.90 / 0.95, interval(s=10) | 16d / 10d / 5d | same | 19d / 10d / 4d |
| Retrievability(30d, s=10) | 0.7661 | 0.7661 | 0.8094 |
| Same-day s=10 Again / Good / Easy | 5.0103 / 14.0777 / 23.5975 | same | — |
| Same-day s=10 Hard † | 8.3984 / 5.7994 / 8d | **10 / 5.7994 / 10d** | 10 / 6.666 / 10d |
| 10-min relearning Hard (s=0.4026) † | 0.3381 / 1d | **0.4026 / 1d** | — |
| Sequence Good→Good→Hard→Again→+10min Good→Good→Easy | s 3.173→10.7389→15.8033→2.6459→3.7248→5.4552→44.3198; intervals 3/11/16/3/4/5/44d | identical | diverges from step 1 |

† The one deliberate difference: ts-fsrs floors the same-day
short-term multiplier at 1 for Hard-or-better, so a card recalled
and graded Hard within the day no longer loses stability. In the
realistic relearning flow the interval is 1 day either way; the
stored stability is slightly higher afterwards. Judged better
(Hard means recalled) and negligible.

Also verified: fitted-parameter vectors (w0–w3 ×1.2) produce
identical results; tiny-stability lapse (s=0.1, Again @1d) stays
0.1; out-of-box stored state (s=0.0005, d=0.5) schedules instead of
throwing; no `console.debug` migration notice is emitted.

## Existing cards / migration safety

No migration. Stored `stability`/`difficultyState` are FSRS-5
values and remain FSRS-5 values; due dates and intervals are not
touched by this change — a card only reschedules at its next
review, by the same formulas as before (except †). Fitted
19-parameter vectors in scheduling settings keep working unchanged.
SM-2 remains the default algorithm; FSRS is still opt-in via the
existing migration flow.

## Hermes / Expo Go

- Pure JS: dist has zero imports, no `node:` specifiers, no native
  or WASI code; syntax is plain ES2020-ish (optional chaining /
  nullish coalescing), transpiled by babel-preset-expo like the
  rest of the tree.
- `expo export --platform android` succeeds and produces Hermes
  bytecode (`.hbc`, 13 MB) containing ts-fsrs. Whole-dist size is
  61 KB unminified / ~23 KB minified (~13 KB gzip); the package
  declares no `sideEffects: false`, so Metro may include all of it
  — acceptable, and the price of the maintained engine.
- Not yet verified on Gabriel's device via Expo Go (no push/APK in
  this stage); the export + parity tests are the evidence so far.

## Limits / follow-ups

- Same-day Hard behavior change (†) is the only user-visible
  difference; if Gabriel prefers byte-identical FSRS-5, it is a
  one-line revert in `fsrsNextState`.
- FSRS-6 (better same-day modeling, trainable decay) remains a
  future explicit migration: replay review history into 21
  parameters, refit the optimizer, compare on real histories first.
- Upstream parameter clipping means a hand-edited fitted vector
  outside FSRS bounds is silently tamed; the settings UI does not
  surface this (optimizer output never reaches the bounds).
