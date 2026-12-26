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
