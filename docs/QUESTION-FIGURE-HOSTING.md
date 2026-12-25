# Question figure hosting — open repo ROOT + on-demand download

Prepared 2026-12-24. Gabriel's correction: question figures are
**not preinstalled in the APK** (this supersedes the "≤100
preinstalled images" line in `docs/IMAGE-CACHE.md`); they are hosted
externally and the app downloads each figure on demand into its
permanent cache. Gabriel's hosting decision (same day): **open the
existing `ImGxbs/goStudy` repository** and serve the crops from the
ROOT of that repo. Nothing in this document was published by
the extraction tool; the bundle is prepared locally in
`~/workspace/gostudy-figures/` for the parent/Gabriel to integrate.

## The exact choice and what Gabriel must do

- **Host:** the public `ImGxbs/goStudy` repo, ROOT path (`<sha256>.webp`).
- **Primary URL:** `https://raw.githubusercontent.com/ImGxbs/goStudy/main/<sha256>.webp`
- **Mirror URL:** `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/<sha256>.webp`
  (jsDelivr serves public GitHub repos as a CDN; branch refs are
  cached ~12 h, harmless here because file names are
  content-addressed and immutable).
- **Cost:** US$ 0. No new account, no card, no server.
- **Gabriel's one manual step:** flip the repository to public in
  GitHub **Settings → Danger Zone → Change visibility**. There is no
  GitHub MCP tool for visibility, so Muse cannot do this step.
  Crops can be committed/pushed while the repo is still private;
  the URLs above simply start answering at the flip.
- **Before flipping:** the repo audit (done by the parent agent)
  found no secrets/signing material, only Gabriel's first name and
  device model in docs. The signing keystore stays outside the repo
  (`~/workspace/gostudy-signing/`), as before.

Why not the alternatives (full comparison in
`docs/QUESTION-HOSTING.md`, checked 2026-12-23; figure-specific
notes verified 2026-12-24):

| Option | Verdict for figures |
|---|---|
| **Public repo root (chosen)** | Zero new accounts; content-addressed names; raw + jsDelivr mirror; repo size is a non-issue at figure scale (this bundle is a few MB; GitHub recommends repos < 1 GB, single files < 100 MiB — crops are tens of KB). |
| GitHub Releases (private repo) | **Does not work for the app**: private-repo release assets return 404 without an authenticated token, and embedding a token in the app would hand out repo access. Verified against GitHub REST docs for release assets. |
| GitHub Releases (public repo) | Works, but per-release asset lists are clumsier than plain files for hundreds of small images, and jsDelivr does not mirror release assets the same way. |
| Cloudflare Pages | Best pure-CDN option (static requests free/unlimited, 20,000 files/site, 25 MiB/file, Brazil edge, no card) but needs a new Cloudflare account + deploy pipeline Gabriel would own. Natural upgrade if the repo route ever hurts. |
| Cloudflare R2 | Free egress, but activation requires a payment method and production use needs a custom domain; Gabriel has neither. |
| Hugging Face Datasets | Public dataset = same redistribution question, egress allowance unpublished, resolver rate limits per IP (school NAT). Least predictable for app serving. |
| Internet Archive | Fine as a versioned backup/mirror, no CDN/SLA, takedown-prone. Not primary. |
| Preinstall in APK | Rejected by Gabriel: bloats every install, every correction needs an app release, hardest to retract after a takedown notice. |

## Rights posture (read before flipping)

Hosting crops is **redistribution** of excerpts of official exams,
and some figures are third-party works reproduced inside those exams
(charges, photos, maps — credits are kept inside the crop whenever
the caderno printed them). "Free exam", "educational" and
"attribution" reduce practical risk; they are not a license (Lei
9.610/1998; Brazil has no broad fair use — see
`docs/QUESTION-HOSTING.md` for the full analysis). Gabriel's
personal-use, non-commercial posture is what makes this acceptable
to him; the mitigations that must stay true:

1. Every figure keeps provenance: banca/year/question, official
   prova PDF URL + page + PDF sha256, in `manifest.json`.
2. The app shows banca/year attribution + official source link on
   the question (already the rule) and never shows a figure crop
   that contains alternatives or a gabarito — the extractor bounds
   crops above the first alternative line and rejects answer-leak
   wording.
3. A takedown path exists: removing a root file (and the
   question's markdown) retracts it for every future download;
   already-cached copies on a student's device are the residual.
   jsDelivr may retain previously served files in its cache, which
   is one more reason raw.githubusercontent is primary.
4. The repo's code license does **not** cover `figures/`; add a
   `figures/NOTICE.md` at integration time stating the crops are
   excerpts of official exams reproduced for personal study, with
   rights belonging to the respective bancas/authors and a contact
   for removal.
5. If goStudy ever monetizes, figures (like the unlicensed banca
   bank) must be switched off or licensed first.

## Bundle format (what the tool produces)

`tools/extract-question-figures.py` (poppler + Pillow + numpy;
scipy used when present):

- `candidates` — decodes the 18,436-row seed and lists every
  figure-reference candidate (banca/year/sourceUrl/externalId,
  tier: drawable / table / transcribed-data-likely) in
  `~/workspace/gostudy-figures/candidates.json`.
- `extract` — for ETEC/COTUCA/COTIL/CEFET-MG, downloads the official
  prova PDF from the exact `sourceUrl` in the seed row (never a
  guessed URL), locates the question header (`Questão NN` / `NN.` /
  `(NN)`), verifies the block against the seed prompt (word
  overlap), and crops the non-text ink cluster bounded by the
  question/base-text zone above and the first alternative line
  below. Header banners, texto-base text boxes and answer-leak
  wording are rejected. Output: content-addressed WebP crops
  (220 dpi render, ≤1200 px wide, quality 82) in
  `~/workspace/gostudy-figures/figures/<sha256>.webp` — copy that
  directory to `figures/` at the repo root as-is.
- `manifest.json` — per figure: sha256, file, width/height/bytes,
  hosted + mirror URL; per question: externalId, banca, year,
  question number, source PDF URL/sha256/page, crop bbox, and the
  reinstatement snippet `![figura|WxH](<hostedUrl>)` (dimensions in
  the alt text so the app can reserve aspect-ratio space before the
  download lands).
- `failures.json` — every non-extracted candidate with the exact
  reason (download blocked, header not found, no figure ink, …).
- `contact-sheet` — QA sheets; every shipped crop was visually
  inspected on these before delivery.

## How the app consumes it (integration, not done here)

1. Reinstate a question by appending its manifest markdown snippet
   to the prompt (seed rebuild) or by mapping `externalId → URL` at
   materialization; the snippet is already absolute, so no base-URL
   config is strictly required. If a base is preferred, keep exactly
   two constants — primary `https://raw.githubusercontent.com/ImGxbs/goStudy/main/`
   and mirror `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/` —
   and store only `<sha256>.webp` per question.
2. Rendering: the existing image-cache service downloads on first
   render (or Wi-Fi prefetch for the offline pack), dedupes by URL
   hash, caches permanently under its 150 MB LRU cap, and falls back
   to the mirror host on failure. No figure is bundled in the APK;
   a question whose figure has not downloaded yet shows the
   aspect-ratio placeholder, never a broken layout.
3. Answers stay hidden: crops never contain alternatives/gabarito
   (extractor guarantee + QA), so showing the figure before an
   attempt leaks nothing.

## Extraction result (2026-12-24)

Seed at start of this work: 18,436 rows; the strong-detector
candidate list was 529 figure-reference rows (371 drawable, 139
table, 19 transcribed-data-likely; ENEM 135, FUVEST 63, ETEC 62,
ENCCEJA 49, OBMEP 42, CEFET-MG 29, COTUCA 3, COTIL 1, …). During
the same window a parallel quarantine pass removed figure-missing
rows, so the seed closed at 18,250 and the regenerated
`candidates.json` lists 422 (277 drawable, 138 table, 7
transcribed-data-likely). The candidate list is a detector output,
not a verdict: many drawable-tier rows carry the data transcribed
in the prompt or describe the figure fully, which is why it is
larger than the ~164 judged unanswerable without the picture.

Extraction pool (priority bancas, broad noun detector): 117
questions. Result, every crop visually QA'd on contact sheets:

- **30 figures / 30 questions / 1,026,876 bytes total** (avg
  ~34 KB): ETEC 25, COTUCA 5, COTIL 0, CEFET-MG 0 (blocked, below).
  WebP, ≤1200 px wide, content-addressed names, manifest hashes
  verified against the files on disk.
- 87 failures with exact reasons in `failures.json`: CEFET-MG
  download blocked 34; prompt-mismatch 11 (block text does not
  match the seed prompt — two-column/offset editions, not guessed);
  texto-base-box 9; banner/stem-strip 6; crop-contains-alternatives
  4; header-not-found 9; no-figure-ink 2 (broad-detector false
  positives); QA-rejected 2; other guards 10.
- No shipped crop contains alternatives or gabarito wording; crops
  that would have were rejected by the guards above, at the cost of
  count (quality over quantity, per Gabriel).

Known blocker: **CEFET-MG (COPEVE) PDFs are unreachable from the
dev VM** — `copeve.cefetmg.br` closes the connection without a
response (curl exit 52) for every seed `sourceUrl`, including the
test case `expanded:cefetmg-2011-q049` (2011 Q49, mapa das
migrações internas). The official index
(`https://copeve.cefetmg.br/processosanteriores`) confirms the
2011-1 integrado prova exists there; the URLs are right, the host
challenges automated fetch (same blocker recorded in
`docs/VESTIBULINHO-EXTRACTION.md`). Those crops need the PDFs
fetched from a network COPEVE accepts (e.g. Gabriel's browser) and
dropped into the tool's cache, or a later retry; they are listed in
`failures.json`, not silently dropped.


## All-banca audit + rescue (2026-12-24, later same day)

Gabriel: extract from the respective official exam rather than
quarantine, for every banca; host at the GitHub repo **root**; the
app downloads on demand; prepare a zip if binary upload is limited.

Live check of the first 30: root raw URLs 29/30 HTTP 200
`image/webp` with matching lengths, 1 raw HTTP 429 whose jsDelivr
root mirror answered 200 (7,702 bytes) — 30/30 hosted at root.
`main/figures/<sha>.webp` was 30/30 HTTP 404. Older manifest
markdown carrying `/main/figures/` was normalized to root.

Pool: 398 strong figure-reference seed rows without an image +
177 figure-missing quarantined rows = 575 attempted from the exact
recorded official `sourceUrl` (never guessed). PDF extraction:
51 OK / 524 FAIL. ENEM fallback via api.enem.dev (INEP PDF host
unreachable from the VM; prompt overlap verified, prompt files
only, never alternative files): 90 OK / 49 FAIL (22 HTTP 404 for
2024/2025, 25 prompt-mismatch, 2 no prompt figure). Visual QA on
contact sheets rejected 15 question crops (logos, Adote/constants
boxes, truncated axes, crops containing alternatives or the next
question), including 1 already-seeded crop whose markdown was
stripped.

Final bundle: **168 figures / 172 figure-question pairs / 156
unique questions / 2,805,540 bytes**, content-addressed, hashes
verified. Seed after `tools/apply-figure-rescue.py`: **18,285 rows
(11,216 official, 7,069 unofficial)**; 86 rows enriched, 29 already
imaged, **35 quarantined rows reinstated**, 6 official ETEC crops
prepared but not reinstated (full row absent from seed and from the
expanded dataset). Seed image refs: 150 imaged rows, 166 refs, 163
unique root URLs, 0 `figures/` refs; ENEM 90/691 rows imaged.
Vestibulinho pool 1,935 (ETEC 883).

Still blocked, exact reasons in staging `failures.json` /
`enem-api-failures.json`: download-failed 320 (INEP ENEM/ENCCEJA,
FUVEST, CEFET-MG hosts close the connection), prompt-mismatch 34,
dataset-page sources 16, RAR bundles 10, Cebraspe PAS UnB/UnB
ciphered text layer (headers unverifiable), plus crop guards.
Broad figure-word mentions without a strong reference (339 rows)
were not auto-extracted: many are transcribed/concept mentions.

Zip for root upload: `~/workspace/gostudy-figures-root.zip`
(168 WebP at zip root + `figure-rescue-manifest.json`, no
`figures/` prefix). New crops are **prepared, not live**, until the
root files are uploaded/pushed by Gabriel/parent (no push in this
pass). Local staging copy: `figures/` in this repo + manifest at
`tools/figure-rescue-manifest.json`.

## Final integration + hosting reality (2026-12-24)

After the final audit (seed 18,278; see `docs/SEED-AUDIT-18250.md`
final section), live reality checked against the GitHub API:
`ImGxbs/goStudy` is **already public** (description still says
"repositório pessoal e privado" — stale), with **30 WebP at the
root**, of which 29 are referenced by the seed and 1
(`b8de318a…webp`, the QA-rejected crop) is orphaned and should be
deleted. The root `figure-rescue-manifest.json` live today is the
stale 30-figure version with `figures/` paths. Of the 163 unique
figure URLs the seed references, **29 are live and 134 are not**
(those questions show the reserved placeholder / retry until
upload). Upload prepared:
`~/workspace/gostudy-figures-root-upload.zip` — exactly the 134
missing seed-referenced WebP at zip root + the updated
168-figure manifest (hashes verified, no `figures/` prefix).
The 5 prepared-but-unreferenced ETEC figures stay out of the
upload zip (full 168 bundle remains in
`~/workspace/gostudy-figures-root.zip`).

Recommendation — separate figures repo vs current public root:
**move figures to a dedicated public repo (e.g.
`ImGxbs/goStudy-figures`) before uploading the 134**, if Gabriel
accepts creating it. Reasons: the code repo can return to
private (it is public today only for figures); root clutter
(168+ content-addressed files mixed with code) stops growing;
the figures NOTICE/license and any takedown stay isolated from
the code and its history; clone size of the code repo stays
lean. Cost is small *now* and grows later: seed URLs (163),
the jsDelivr mirror constant in `image-cache-logic.ts`, and the
extractor templates change host (deterministic rewrite), the
134+29 files upload once to the new repo, cached figures
re-download once (cache key includes URL), and the 30 root
files + stale manifest are deleted from `goStudy`. If Gabriel
prefers zero new repos, the current root layout works
functionally (raw + jsDelivr mirror, US$ 0) — then upload the
134-file zip contents to the root, delete the orphan
`b8de318a…webp`, and fix the repo description. Either way the
rights posture above is unchanged; no upload/push was done in
this pass.

## Update 2026-12-24 — 134 figures hosted, no manual upload

Gabriel authorized hosting somewhere with no manual step. No
Cloudflare/Dropbox/Vercel account is connected and the GitHub
connector only writes UTF-8 text (binary corrupts), so the 134
missing figures were published as base64 text at
`figures/<sha256>.webp.b64.txt` in the public ImGxbs/goStudy repo
(commit 2fe29c8, 134 files, 2.24 MB encoded from 1.66 MB WebP).
Unauthenticated raw + jsDelivr URLs verified 200; decoded bytes
hash-match their filenames. The app keeps canonical root .webp
seed URLs and, when the binary is absent, fetches the .b64.txt
copy, decodes it, validates magic bytes and caches the real WebP
(`hostedFigureB64Urls` in image-cache-logic.ts). The 29 root .webp
figures keep loading directly. Code change is local, unpushed,
awaiting Gabriel's device test.

## Update 2026-12-25 — full-seed figure audit, 51 new figures prepared

Semantic audit of 3,130 candidates (docs/QUESTION-FIGURE-AUDIT-2026-12-25.md):
436 missing-required + 70 uncertain; 47 rescued with QA-passed
official crops (ENEM 26 via api.enem.dev, UPE 8, COTIL 3, ETEC 3,
UNICAMP 2, COTUCA/IFSC/OBF/OBMEP/UERJ 1 each), 459 quarantined by
exact list. Manifest is now 219 figures in `figures/` +
`tools/figure-rescue-manifest.json`; seed references 214 unique
figures (197 imaged rows, 217 refs). The 51 new figures are
**prepared locally, not hosted**: root zip
`~/workspace/gostudy-figures-2026-12-25-root.zip` (214 referenced
WebP + manifest) and base64 text copies in
`~/workspace/gostudy-figures-2026-12-25-b64/`. No push/upload
without Gabriel's explicit permission; until then rescued
questions show the reserved placeholder/retry on device.
