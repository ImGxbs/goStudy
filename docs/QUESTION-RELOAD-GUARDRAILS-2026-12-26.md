# Question reload / OOM guardrails — 2026-12-26

Gabriel reported Expo Go reloading while loading some questions on the
Galaxy S24+, too fast to identify the question. No device crash log was
available, and the tunnel had also restarted minutes earlier
(11:31 BRT), so a dev-server reload cannot be distinguished from a
process death from that report alone. In a release APK there is no
Metro/tunnel reload; the equivalent failure would be a crash/OOM kill.

## Audit (16,712 seed questions)

- Rich-text/inline parsing: no pathological question (max prompt
  7,933 chars, max 7 figures, max 78 styled runs).
- Figures: 921 unique seed image URLs, 920 hosted WebP; local figure
  files max 283 KB and 2.32 MP. No giant bitmap in the seed.
- Math parsing was the hot spot: `matchPlain` sliced the remaining
  text and ran a dozen regexes at every character. Full-seed parse
  measured ~11.2 s on desktop before, ~4.9 s after the start gate +
  bounded window (shared-CPU VM; relative only). Output compared over
  all 16,712 questions: 2 diffs, both preserving a space before a
  radical fraction that the old parser consumed.
- Image cache read each downloaded figure fully into JS memory just
  to check 12 magic bytes, decoded base64 without a pre-size check,
  and had no concurrency cap across question figures/list previews.
- The full decoded seed was warmed 350 ms after boot even on low-end
  phones and retained for the app run.

## Guardrails applied

- Math parser: cheap start gate, 2,048-char plain-math window,
  byte-bounded parse cache (256 entries and 256K chars).
- Image cache: max 2 concurrent download/decode operations,
  magic-byte check via 12-byte file slice, base64 size rejected
  before decode.
- Session figure prefetch starts after 1.5 s so first paint wins.
- Low-end phones no longer warm/retain the full seed from boot;
  Praticar intent still warms it.
- Seed decode no longer copies line slices.
- Local diagnostics breadcrumb: `app_boot` plus
  `question_rendered` (mode, position, question id, banca/year,
  prompt chars, image count; no content). If it reloads again, the
  last `question_rendered` before `app_boot` names the question.

## Honest limit

This removes known memory/CPU spikes; it does not prove the original
reload is gone. Proof is Gabriel retesting on the S24+ (and, later, a
release APK he explicitly approves building). If it recurs, export
local diagnostics from Settings so the exact question is identified.

Independent audit additions: seed retained in three representations
(candidates, mapped fill candidates, virtual bank) plus 5.2M chars of
base64 module strings; chunk-8 inflates 4.14 MB and the old inflate
built a JS number[] (~33 MB) before copying; math rendering mounted
one native view per word (559 questions over 200 units, worst 809);
review mounted 10 full questions and grew without ceiling. Applied:
growable-Uint8Array inflate, ~64-char prose wrap chunks with
flexShrink, 220 dp alternative-figure cap, review starts at 5 and
grows by 5 (wrong-only also capped). Seed triple-retention slimming
remains a follow-up, not silently changed here.

## COTUCA recurrence — 2026-12-26 ~16:21 BRT

Gabriel reported COTUCA questions reloading Expo Go after the COTUCA
completion (600 questions, 543 figures, 253 alternative-figure crops,
up to 8 images/question, prompts to 6.3k chars). The tunnel
supervisor shows no restart after 15:33 BRT, so this reload was
device-side, not a Metro/tunnel restart. Static audit found no
pathological single question (max figure 298 KB / 2.25 MP, parsers
bounded), but the render path doubled figure-dense questions:
`QuestionSwap` re-mounted the previous question whole as an exiting
overlay, so advancing mounted up to 16 RichImages (each with
Entrance, spinner, Modal, cache effects) at once, and an interrupted
animation could leave the ghost mounted. Alternative figure height
was capped per image, not per alternative (one alternative stacks 4
crops; frames to ~2,167 dp/question).

Applied locally (no push/build): heavy questions (>=2 images in
stem+options or >2,500 chars) swap instantly with no exiting
overlay and no rotation; exiting copy always cleared by safety
timeout; per-text image height budget (1.5x cap shared across the
text's images, min 80 dp); fullscreen Modal mounted only while
open; AnswerKeyView figure cap 220 dp; breadcrumb now counts
stem+option images and total chars and flags heavy. Proof is
Gabriel retesting COTUCA on the S24+; if it recurs, export local
diagnostics (Settings) — last `question_rendered` before `app_boot`
names the question — and note whether it happens entering a
question, advancing to the next, or in post-session review.

Cumulative-memory audit (same day): seed is now 21,164 rows,
7.96M base64 chars (+53% vs the 16,712 baseline), retained in
three representations (candidates incl. a second normalized copy
of every prompt as promptKey, mapped fill candidates, virtual
bank with newly built explanation strings), none evicted;
rough retained-heap estimate 100-180 MB if all materialize in one
run (Hermes string encoding uncertain). Boot warmup decoded the
full seed 350 ms after boot on non-low-end phones. Applied:
boot warmup removed (Praticar hub still warms on mount; counts
index keeps hub instant) and diagnostics persists coalesced.
Not applied (follow-up, needs its own decision): slimming triple
retention (promptKey is load-bearing for fill dedup and search
haystack), past-exam materialization dedup x3 per booklet start,
prefetch cap by booklet position.

## Root fix — past-exams tab crash + delayed question (2026-12-26 ~16:37 BRT)

After UNICAMP completed (seed 22,433), Gabriel reported Expo Go
crashing even on the Provas anteriores tab, and questions delayed.
Audit quantified the retention: decoded candidates hold ~32.4M
chars of strings (prompt 11.1M, normalized promptKey copy 10.7M,
options 5.5M, provenanceNote 2.3M, sourceUrl 1.6M, externalId
0.8M, attribution 0.6M) plus 8.8M chars of base64 module strings
the Metro registry never evicts. Opening the tab decoded all 15
chunks — including 6,400 unofficial rows it then discarded — just
to group booklets, and the catalog slots referenced the candidates
so nothing could be freed. The virtual bank added ~6.9M chars of
built explanations and a winner map whose prompt+options keys
materialized ~16.2M chars during build.

Applied locally (no push/build):

- **Precomputed past-exam slot index** (`past-exams-index.ts`,
  generated by `tools/build-question-seed-counts.mjs` alongside
  the counts index, lazy-imported): 15,372 official slots as
  chunk/banca/year/source/annulled/externalId metadata (~1 MB).
  The catalog builds from the index + local overlay through the
  same `buildPastExamCatalog`; a parity test proves the index
  catalog identical to the full-seed catalog. Starting a booklet
  decodes only its chunk(s) and only its rows
  (`loadQuestionSeedCandidatesByRef`, external-id scan without
  parsing unwanted prompts, stale refs drop as reported slots),
  never populating the full-bank cache.
- **promptKey -> promptHash**: candidates retain a 10-char hash
  of the normalized prompt instead of the normalized copy
  (-10.7M chars). Fill exclusion and bank dedup compare hashes;
  bank winner keys are hash+hash; search haystacks are a
  char-bounded cache (2M) instead of one primed copy per row.
- **Retention lifecycle**: `releaseQuestionSeedMemory()` /
  `releaseSeedFillMemory()` drop decoded candidates, virtual
  bank and mapped fill cache (generation-guarded against
  in-flight decodes). Opening Provas anteriores releases first;
  leaving Praticar or the question bank releases on unmount;
  choosing a practice mode no longer warms the full seed (only
  actual session preparation does).
- **Delayed first question**: booklet materialization saves
  subject group by subject group against ONE bank snapshot
  folded forward per group, and core dedup caches prepared views
  by object identity — previously every group re-listed and
  re-normalized the whole local bank.

Verification: focused suites 76/76 (past-exams incl. index parity
+ by-ref decode, seed, fill, counts), mobile + core typecheck
clean, ESLint/Prettier clean on touched files, generator
idempotent. Honest limit: proof is Gabriel retesting on the S24+
— cold Expo Go -> Praticar -> Provas anteriores, start a UNICAMP
and an ENEM booklet, then bank + a practice session in the same
run. The question bank still decodes the full seed on open (its
pool is the full bank by design); it now releases on unmount,
but a lighter bank remains a possible follow-up if it crashes.

## Every booklet failed to open (Gabriel video, 2026-12-26 17:26)

Root cause: the by-ref id scan required compact tuple JSON
(`[4,"official:…"]`), but the complete-booklet chunks (ETEC /
ENEM / FUVEST / COTUCA / UNICAMP generators) write spaced JSON
(`[4, "official:…"]`). The scan matched zero rows, every booklet
materialized 0 questions, and start threw `too-few-materialized`
behind the generic error banner. The COTUCA-only by-ref test
passed because that chunk happened to be compact. Fix: the scan
regex allows whitespace around the provider/id. Regression test
decodes the full UNICAMP 2027 booklet (72/72) by ref; a sample
ref from every indexed chunk also decodes. No push/build —
Gabriel retests in Expo Go first.
