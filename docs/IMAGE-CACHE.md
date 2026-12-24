# Light bank + images on demand

Gabriel (2026-12-24): all question text in the app, figures hosted
externally and downloaded on demand — **no preinstalled images**
(supersedes the earlier at-most-100 preinstalled allowance; the
embedded seed already ships zero).

## Sizes (measured/estimated)

| Piece | Size |
|---|---|
| All ~35k question text, gz seed | ~13.5 MB (budget cap 16 MB) |
| 100 preinstalled figure thumbnails | ~1.2 MB est. (budget cap 6 MB) |
| App seed total | ~14.7 MB |
| Embedding all figures instead | ~500 MB (rejected) |
| On-demand figure, per session (2-3) | ~110-165 KB, then permanent cache |
| On-device figure cache cap | 150 MB, LRU eviction |

## How it works

- `tools/build-question-seed.mjs <questions.jsonl>` gzips the full
  text bank and writes `manifest.json` selecting <=100 images
  (official first, track relevance, deduped by hash); it fails the
  build if the budget is exceeded.
- Runtime today: text arrives via the existing official-first
  runtime fetch + 600-question offline pack (license posture in
  QUESTION-BANK-NOTES.md); the seed tool produces the bundled
  personal-use seed when Gabriel authorizes the APK milestone.
- Figures: `image-cache-service.ts` downloads a figure once when
  its question renders (or prefetches pack thumbnails on Wi-Fi,
  hard-capped at 100 total) into `documentDirectory/question-images`,
  deduped by canonical-URL hash, 2 MB per-image ceiling, LRU at
  150 MB. Cached figures render offline; failure keeps the remote
  fallback. No third-party resizing proxy; thumbnail rewriting only
  for hosts with native resizing (Wikimedia).
- Official-first draw, unofficial marking, hidden answers and the
  10% AI cap are untouched: this layer only moves bytes.

## Embedded seed shipped (2026-12-24, bank-count fix)

Gabriel's filter screenshot showed only 154 questions: the bank
screen counted only questions already saved locally, while the
full bank lived in runtime fetch. The seed is now actually
embedded and merged virtually into the bank screen pool
(`question-seed-logic.ts` + generated `question-seed/chunk-*.ts`):

- Generated from the source datasets through the same quality
  gates as runtime fetch: **18,365 usable questions** in-app
  (11,255 official expanded bank + 7,110 unofficial MMMLU/OAB/
  POSCOMP, marked "Não oficial · {fonte}"). The earlier "~35k"
  was a server-gated upper bound; client gates (figure/base-text
  missing, parse, confidence, dedup) leave 18,365 answerable.
- Size: ~3.9 MB gzip total (tuple rows, 8 parts decoded lazily
  with yields when the bank screen opens; cached in memory).
- Zero preinstalled images (gated seed questions have no figure
  dependency), within the <=100 budget; figure questions still
  arrive via runtime fetch with on-demand cached images.
- Seed questions are virtual until solved: starting a session or
  tapping Resolver materializes them through the normal save path
  (dedup, official-wins, provenance ref), so attempts record
  against real SQLite rows and the pool never double-counts.
- Personal-use posture unchanged: private repo, no distribution.

## Seed wired into Praticar + "geral" classified (2026-12-24)

Verification found two gaps: the seed fed only the bank screen
(Praticar Fixação/simulado still depended on runtime fetch), and
626 of the 1,162 vestibulinho seed questions were subject "geral"
(invisible to Fixação-by-subject and simulado distribution).

- **Praticar fill now draws from the seed first**, before any
  network leg, reusing the exact expanded-bank plans (banca pool
  of the track, materia, formato) and assignment/save path.
  Official seed only in the official leg (vestibulinho stays
  ingresso-técnico; unofficial never enters its core); unofficial
  seed only inside the unofficial leg under the existing track
  guards (never vestibulinho, never ENEM-simulado core), labeled
  "Não oficial · {fonte}". Works offline and under data-saver
  (network legs stay gated). Only assigned questions are saved —
  no surplus caching, no mass insert — so the local bank grows by
  what the student practices and repeat sessions draw fresh seed
  questions until the pool is exhausted.
- **All 3,200 "geral" rows classified by subject** offline with
  `tools/classify-question-seed.mjs` (Naive Bayes over the seed's
  own classified official rows; vestibulinho restricted to
  Português/Matemática/Ciências/História/Geografia/Inglês;
  holdout 79.2% vestibulinho / 77.5% overall — grouping label
  only, provenance note attached, banca/year/tier exact).
  Vestibulinho pool by subject, before → after: Português
  148 → 293, Matemática 105 → 414, Ciências 191 → 302, História
  22 → 56, Geografia 23 → 50, Geral 626 → 0 (total 1,162, all
  official). EPCAR: 183 total, Inglês 96 → 108, Matemática
  6 → 25, Português 27 → 34.

## Render / cache / ENEM gate (2026-12-24)

- **Reserved frame, no jump.** `RichImage` reserves aspect space
  before load: declared size from `![alt|800x600](url)` (or the
  markdown title `"800x600"`, parsed in `rich-text-logic.ts`), else
  4:3, height capped (440dp full / 120dp preview). Once the
  container width is known the frame height locks; a loaded aspect
  within 15% of the reservation keeps it exactly, a far aspect
  adjusts once so tall/wide figures stay legible.
- **Cache once.** An uncached figure shows the reserved placeholder
  while `ensureImageCached` downloads, then renders from that local
  file. The remote URL is only a fallback when the cache download
  fails — no parallel double download. A pack thumbnail renders
  immediately and upgrades to full in the background (data-saver
  permitting); a corrupt cached file is forgotten and re-downloaded.
- **Data saver.** When Wi-Fi-only fills is on and the device is off
  Wi-Fi (`isNetworkFillBlocked`), an uncached figure shows a
  tap-to-load placeholder instead of auto-downloading. Explicit
  tap/retry always downloads.
- **Retry + zoom.** Failure is an in-question retry button (re-checks
  cache, then re-downloads; never opens a browser). A loaded figure's
  expand button (tap-to-zoom; the figure itself stays tappable for
  answer selection/flashcard flip) opens a fullscreen Modal: pinch via ScrollView
  `maximumZoomScale` (iOS), double-tap scale toggle (Android),
  close button, pt-BR/en-US accessibility labels.
- **Session prefetch.** `prefetchQuestionImages(texts, opts)` in
  `image-cache-service.ts` downloads a session's figures (prompt +
  explanation + alternatives, deduped, renderable-only, capped at
  40, sequential). Proactive = stricter: skipped when data saver
  blocks fills and, by default, only on Wi-Fi/Ethernet
  (`allowMetered` is an explicit opt-in). Wired once in
  `SessionView` (`practice-modes.tsx`) on session mount; on mobile
  data figures still load on demand per question.
- **ENEM gate.** `packages/discovery/src/enem.ts` strips `http://`
  figure URLs, `.svg` references and `broken-image` placeholders
  from context/files/alternatives. A candidate whose text references
  a figure (figura/gráfico/imagem/…) and no usable figure survives
  is dropped; an alternative that was only a stripped figure also
  drops the candidate. `hasImages` reflects usable figures in the
  final prompt/options only.

## Figure audit fixes (2026-12-24)

- Hosted goStudy root figures fall back to the jsDelivr root mirror
  when raw.githubusercontent fails/rate-limits (429 observed live).
- Downloads are validated by image magic bytes (PNG/JPEG/GIF/BMP/
  WebP); an HTML error page can no longer poison the permanent
  cache. Corrupt-cache auto-redownload is capped at one attempt.
- Offline-pack prefetch now includes multiple-choice option images
  (prompt + explanation + options), and skips a thumb when the full
  image is already cached.
- Fullscreen zoom lays the image out at scaled size inside nested
  horizontal+vertical scroll views, so Android double-tap zoom can
  pan instead of clipping at the edges (device test still pending).
- Data saver unchanged in intent: uncached figures are tap-to-load
  when fills are blocked; session prefetch stays unmetered-only.
