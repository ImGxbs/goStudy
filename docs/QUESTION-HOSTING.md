# Question hosting without a server or budget — decision document

Researched 2026-12-23 at Gabriel's direction: "Precisamos pensar
como hospedar essas questões, não tenho um servidor próprio e nem
dinheiro para bancar a hospedagem de um". Proposals only, nothing
implemented, no account created, no Git/APK change. Free-tier
limits below were checked against official docs/pricing that day;
free tiers are discretionary and can change, which is itself part
of the design (mirrors from day one).

## The short answer

**Money is not the blocker. Rights are.**

Technically, hosting ~35k gated questions for free is easy:
~50 MB of text compresses to ~12–13.5 MB, and a user's initial
offline pack is ~0.4 MB. Cloudflare Pages serves static files
with officially unlimited bandwidth/requests on the free plan,
no card, with edge cities across Brazil. That covers 100k users
at US$ 0.

Legally, re-hosting a copy of banca questions (FUVEST, COTUCA,
OAB/FGV, POSCOMP, the `bsvaz/banco-de-questoes` compilation) on
our own GitHub/Hugging Face/Cloudflare account is
**redistribution** — exactly what the current runtime-fetch-only
posture in `docs/QUESTION-BANK-NOTES.md` avoids. "Free",
"educational" and "with attribution" reduce practical risk; they
do not replace a license. Brazil has no broad US-style fair use
(Lei 9.610/1998, arts. 5 VI, 7, 8, 29, 46), a public exam is not
automatically public domain, and a systematic bank of full
questions is the app's core feature, not a small excerpt.

So the recommended architecture splits content by rights:

1. **Host ourselves (static shards, free CDN):** only content we
   may redistribute — goStudy-original/AI questions, MIT
   (MMMLU), CC BY, CC BY-SA segregated (OpenTDB), and government
   open data whose license is confirmed in writing (INEP, CPS —
   see below). Plus the **manifest**: our own metadata
   (banca/year/subject/topic/difficulty/fingerprint/official URL)
   for everything, including banca questions we do not copy.
2. **Banca questions without a clear license:** keep today's
   model — runtime fetch device → official source/dataset,
   offline pack cached on the user's own device, attribution +
   official PDF link preserved. No copy on our accounts.
3. **Mirrors + signed manifest** so any free host can disappear
   or takedown a shard without breaking the app: the device
   verifies hashes and falls to the next mirror or to runtime
   fetch.

If Gabriel later obtains written permission from bancas (or
accepts the non-commercial redistribution risk knowingly), the
same shard architecture below can carry the full bank unchanged —
it is designed and costed for that. Until then it carries only
the licensed subset + manifest, which is still most of the
operational win (fast, predictable pack download instead of the
slow datasets-server).

## Sizing (measured from current docs, estimates labeled)

- Bank: ~35k gated questions, ~1.1–1.5 KB stored each →
  ~38–52 MB raw text.
- JSONL + gzip ≈ 0.35 ratio → **whole bank ~13.5 MB gz**
  (~11.5 MB brotli; gzip chosen because pure-JS decode works in
  Expo Go, brotli needs native).
- Shard = 100 questions, one `pool/subject` partition
  (pool = enem | vestibular | ingresso_tecnico | militar |
  olimpiada | certo_errado_unb; track is a recipe in the
  manifest, questions never duplicated across tracks) →
  ~350 shards of ~38 KB gz.
- Initial pack (600 target, current rules): manifest ~20 KB +
  ~10 shards ≈ **~0.42 MB per user** (vs ~2.4 MB estimated today
  via datasets-server batches, with up to 35 s timeouts).
  Monthly top-ups ~0.2–0.5 MB/user.

| New users/month | Initial download total | +0.3 MB delta/user |
| ---: | ---: | ---: |
| 1,000 | ~0.42 GB | +0.3 GB |
| 10,000 | ~4.2 GB | +3 GB |
| 100,000 | ~42 GB | +30 GB |

Downloading the whole bank per user (13.5 MB → 1.35 TB at 100k)
is what the shard design avoids. Storage is trivial everywhere
(13.5 MB); **bandwidth/egress and requests are the deciding
limits**, then terms of service, then Brazil latency.

## Options compared (free tiers, Dec 2026)

| Option | Free storage | Bandwidth / requests | Card? | Commercial ToS | Brazil CDN | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **Cloudflare Pages** (static) | 20,000 files/site, 25 MiB/file, 500 builds/mo | **Static requests free + unlimited** | No | No non-commercial clause found | Dozens of cities (SP, Rio, BH, Brasília, Curitiba, Fortaleza, Manaus, Recife, Salvador, POA…) | **Primary.** Only published quota that fits 100k users at $0 |
| **GitHub Releases** | <2 GiB/asset, ≤1,000 assets/release, no total cap stated | No bandwidth cap stated; AUP may throttle "significantly excessive" use | No | Distributing software assets is the intended use | No dedicated BR CDN stated | **Mirror/fallback.** Discretionary risk as sole source |
| **jsDelivr via public GitHub repo** | File ≤20 MB, package ≤150 MB default | No published bandwidth cap | No | Fair-use; generic data CDN use may be blocked, no SLA | Multi-CDN global | **Mirror.** Repo must be public |
| **Hugging Face Datasets** | Public "best-effort" (no guarantee), private 100 GB, file <200 GB recommended | Egress allowance exists but **value unpublished**; resolver rate limit 3,000 req/5 min anonymous **per IP** (school NAT ≈ 600 users/5 min/IP at 5 req each) | No | Public content should have community value; anti-abuse mitigation declared | CloudFront (SP/Rio/Fortaleza) | Only if the bank is a genuine open dataset; least predictable for serving an app |
| **GitHub Pages** | Published site ≤1 GB, repo ~1 GB recommended | **Soft 100 GB/month**, rate limits possible | No (free = public repo) | **Prohibited** as hosting for online business/e-commerce/commercial SaaS | Fastly, SP/Rio | Secondary mirror only; 100k users = 1–3× soft cap; commercial ban eliminates it long-term |
| **Cloudflare R2** | 10 GB-month/mo free | Egress always free; 10M class-B reads + 1M class-A writes/mo free | **Yes — payment method required to activate**, even free | Paid-by-use product, no NC clause | Cache only via own domain; `r2.dev` is test-only, rate-limited, production needs a paid domain | Great on paper, blocked by card + domain Gabriel does not have. Natural upgrade later |
| **Cloudflare Workers** | Static assets 20,000 files/version, 25 MiB/file | Static free/unlimited; dynamic **100k req/day** free, 10 ms CPU | No | No NC clause found | Cloudflare network | Only as manifest gatekeeper if ever needed; never intercept every shard (100k users × 1 req/day = quota, no headroom) |
| **Supabase Free** | DB 500 MB, files 1 GB, pauses after 1 week inactive, 2 active projects | Egress **5 GB + 5 GB cached**/mo | No | — | São Paulo (`sa-east-1`) | Not a CDN: shards scenario breaks at 10k users; Pro $25/mo (250+250 GB). Reserve for future sync/accounts |
| **Firebase Spark** | Firestore 1 GiB; Hosting 10 GB; **Cloud Storage unavailable on Spark** (Blaze/billing required) | Firestore 50k reads/day (600-question pack = daily quota at ~83 users/day), egress 10 GiB/mo; Hosting 360 MB/day transfer (~180 users/day at 2 MB) | No (Spark); Blaze yes | — | São Paulo exists | Inviável for questions; read/egress units are wrong |
| **Internet Archive** | Item recommended <10k files, ≤1 TB | No published bandwidth quota | No | Takedown/DMCA removal possible | No BR guarantee, variable latency | Versioned backup/mirror, not primary (no SLA/CDN, processing queue) |
| **IPFS pinning (Pinata/Filebase free)** | 1 GB / 5 GB | **10 GB bandwidth**, Pinata also 10k requests/mo | No | — | Gateway-dependent, no BR guarantee | Quota worse than CDN; CID versioning is nice but "current version" pointer still needs hosting; real P2P on phones is impractical (NAT, battery, discovery) |
| **P2P / `.studyprofile` sharing** | User devices | $0 at any scale | No | — | Local | Perfect offline/school fallback (WhatsApp, Bluetooth, USB); manual updates, no discovery; **never for third-party banca content** (each user redistributes, takedown impossible) |
| **Embedded in APK/AAB** | Base module ≤500 MB compressed (legacy APK ≤100 MB); bank ~12 MB gz fits | $0 marginal; bandwidth is the app download | No | — | Store CDN | Total offline guarantee for licensed subset; bloats install, every correction = app release; embedding unlicensed banca bank = mass distribution, hardest to fix after notice |
| **Play Asset Delivery** | Pack ≤1.5 GB, on-demand/fast-follow ≤30 GB total, ≤100 packs | $0 marginal | **Play account US$ 25 once** + identity verification | — | Google CDN in Brazil | Ideal extra channel **when on Play**; useless for sideload/Expo Go, pack tied to bundle version |

Cost at scale for the recommended stack: **US$ 0 at 1k, 10k and
100k users** (Cloudflare Pages static + GitHub Releases/jsDelivr
mirrors). Paid reference points if free tiers ever close:
R2 storage $0.015/GB-month with free egress (13.5 MB ≈ $0),
Supabase Pro $25/mo, Firebase Blaze hosting $0.15/GB over quota
(100k full-bank ≈ $178/mo — why it is rejected).

## Legal ranking by model (unlicensed banca content)

Informative research, not legal advice; commercial launch needs
an IP lawyer. Sources: Lei 9.610/1998 (Planalto), Decreto
8.777/2016 (dados abertos), STJ REsp 1.450.302/RJ, Marco Civil
arts. 19 §2º/31 (copyright outside the general art. 19 regime;
platforms apply their own DMCA/takedown policies and can remove
repo/dataset/app before any court decision).

| # | Model | Risk | Why |
| --- | --- | --- | --- |
| 1 | Link/manifest to official source | Low | We host our own metadata; user reaches the source |
| 2 | Runtime fetch device → official source | Low-medium | No copy on our server; parsing/re-presenting in our UI can still be reproduction/adaptation; our proxy/CDN cache would become re-hosting in substance |
| 3 | Offline pack cached on user's device from source | Medium | Private educational use helps; a full pack exceeds private-copy-of-small-excerpts; if we generate+host the pack it is redistribution again |
| 4 | Re-host on GitHub/HF/Cloudflare | High | Public reproduction/distribution/database inclusion without license; easy takedown target, account sanctions, forks persist |
| 5 | Embed in APK | High | Same as 4 × every install, slow correction, old versions circulate, store removal risk |
| 6 | P2P between users | Very high | Every user redistributes; we facilitate it and lose takedown control |

Per-source notes:

- **INEP/ENEM:** strongest reuse signal, documentary ambiguity —
  Portaria INEP 496/2021 sets CC BY 4.0 as standard for INEP
  open data; portal described elsewhere as CC BY-ND 3.0.
  Converting PDF → per-question JSON, fixing OCR, reformatting
  may be derivation under ND; third-party texts/images inside
  questions are not necessarily INEP-licensed. Ask INEP in
  writing before hosting adapted ENEM shards or commercial use.
- **ETEC/CPS:** provas+gabaritos listed in the Plano de Dados
  Abertos, active-transparency info of free use, but no specific
  CC license named for the exams in the licensing section found.
  Better than a private banca, still confirm in writing for
  structured redistribution/commercial future.
- **FUVEST, COTUCA, OAB/FGV, POSCOMP:** no clear public license
  → treat as all rights reserved, even though exams are free on
  official sites.
- **Third-party datasets:** compiler's license does not clean
  underlying rights it does not hold. `bsvaz/banco-de-questoes`
  non-commercial study/research ≠ license for goStudy to
  redistribute publicly. MMMLU MIT helps for what the licensor
  could license. Trivia API CC BY-NC = attribution + no
  commercial. OpenTDB CC BY-SA = commercial possible, adaptations
  shared must stay CC BY-SA — segregate that pool.
- **Future commercial** (ads, premium, sponsorship, funnel to a
  paid product; donations/ads can count as commercial advantage
  under NC): switch off all NC and unlicensed banca content
  remotely first; keep only original/MIT/CC BY/CC BY-SA-compliant
  and government data with confirmed commercial license.

## Recommended architecture (ready to implement when authorized)

**Static shards + signed manifest + device cache + mirrors.**
No server, no account for students, no telemetry.

- **Shard:** JSONL + gzip, 100 questions, path
  `shards/<pool>/<subject>/<chunk>.<sha8>.jsonl.gz`, immutable
  and content-addressed; append-only chunk assignment so a
  correction never reshuffles the bank. Official/unofficial/AI
  never mixed in one shard; offline pack stays official-only
  (licensed subset) with the 10% AI cap untouched.
- **Answers in a sibling file** (`…answers.jsonl.gz`) imported
  into a column/table preview queries never select — not
  security, structural defense against the gabarito leaks that
  already happened twice.
- **Question line:** stable `id`/`fp` = SHA-256 of normalized
  stem+alternatives, `cluster` for near-dups across years/bancas,
  subject/topics/difficulty (+`diff_src: estimated`), full
  provenance (kind, banca, year, source+revision, ext_id,
  pdf_url, license, confidence, gates version).
- **Manifest** (~20 KB): schema, monotonic `seq`, version,
  `min_app`, hash-chain `prev`, mirror base list, track recipes
  (pools, quotas, own-banca-first), per-shard sha256/bytes/count/
  banca+diff histograms, tombstones/blocklist. **Ed25519
  detached signature**, public key pinned in app (pure-JS verify
  works in Expo Go); device stores highest `seq` seen and
  rejects rollback (rollback = new signed manifest, seq+1,
  pointing at the previous shard set). Private key stays with
  the maintainer, outside CI or in a protected environment
  secret; rotation via `key_id` + app update.
- **Planner:** pack target 600 / low-water 480 / caps 800
  questions + 12 MB (current rules unchanged); ~1 chunk per
  subject, import best banca/difficulty matches, cursor advances
  per subject, local random offset spreads load and question
  sets. Banca with ~100 gated total (ETEC) is not its own shard;
  histogram scoring puts own-banca chunks first, honest
  own/similar labeling preserved.
- **Sync:** manifest check with ETag (304 most times), at most
  weekly/throttled foreground; delta = only shards whose hash
  changed and planner wants; Wi-Fi-only automatic, exact size
  from manifest in the mobile-data confirmation (no estimate),
  network re-checked between shards, pause/resume with Range,
  concurrency 2–3, transactional import, hash/schema failure →
  quarantine, pack continues with what it has. LRU eviction only
  of untouched pack questions (current clear-safety rules).
- **Mirrors, in order:** Cloudflare Pages → GitHub Releases →
  jsDelivr (public repo, versioned tag) → Internet Archive item
  per version. Timeout ~8 s, 429/5xx falls through, **every
  shard SHA-256-verified against the signed manifest** — a
  compromised mirror is only DoS, never false content. Changing
  host = changing manifest bases, no app update. A cheap domain
  later becomes the stable URL and unlocks R2 production; it is
  an upgrade, not a starting requirement.
- **Privacy honesty:** no account, no device ID, no personalized
  query string, identical manifest for everyone (CDN-cacheable).
  The mirror still sees IP + `pool/subject` paths, revealing the
  approximate track; document in Fontes e créditos.
- **Build pipeline (free):** sources pinned by revision → current
  quality gates → normalization/classification → dedup/cluster →
  deterministic sharding (sorted, gzip `mtime=0`, reproducible)
  → manifest → sign → publish to mirrors. GitHub Actions public
  repo = unlimited standard-runner minutes; private free
  ≈2,000 Linux min/month and a weekly 10–20 min build uses
  <100. Heavy PDF extraction stays on the local VM. Build tests:
  schema, gabarito ∈ alternatives, shard size cap, pool counts,
  no answer field in main file, signature verifies.
- **Abuse:** public shards can be scraped whole (~13.5 MB);
  on Pages/mirrors the cost to us is ~zero. No static public
  option prevents leakage — obscure URLs and keys embedded in
  the app are friction, not access control. Real gating needs
  per-user auth on a server, which contradicts no-account/
  zero-marking. Decision: assume hosted shards are public;
  protect value in curation/experience, not the file.
- **Takedown readiness:** provenance per question (holder,
  license, verification date, third-party-work flag, takedown
  status), visible attribution + source link + non-affiliation
  notice, public takedown channel, remote kill switch
  (disable item/source in 24–72 h, purge cache, log action),
  license segregation behind feature flags (NC/SA/ND/unlicensed
  never mixed into the proprietary bank), ND material reproduced
  faithfully with our explanations kept separate.

## Decision needed from Gabriel

1. **Recommended:** implement shard hosting only for
   redistributable content + manifest/metadata for the rest;
   banca questions keep runtime fetch + device pack. Ask INEP
   and CPS in writing about JSON conversion, offline cache and
   future commercial use — their answers could move ENEM/ETEC
   (the two most important pools) into the hosted set legally.
2. **Accept-risk variant:** host the full non-commercial bank as
   shards anyway (fastest UX, $0 to 100k users), knowing it is
   redistribution without a license: takedown/account risk on
   every mirror, must switch off before any monetization.
3. **Status quo:** keep datasets-server runtime fetch only;
   slowest first pack, no new accounts, no new risk.

No implementation, account creation, Git or APK change was made
for this document. Cloudflare/GitHub accounts are Gabriel's to
create (free, no card for Pages/Releases); the app must never
require a student account.

## Sources (official, checked 2026-12-23)

- Cloudflare Pages limits / static pricing:
  https://developers.cloudflare.com/pages/platform/limits ·
  https://developers.cloudflare.com/pages/functions/pricing
- Cloudflare Workers pricing:
  https://developers.cloudflare.com/workers/platform/pricing
- Cloudflare R2 pricing/limits/activation:
  https://developers.cloudflare.com/r2/pricing ·
  https://developers.cloudflare.com/r2/platform/limits/
- Cloudflare Brazil locations: https://www.cloudflarestatus.com/locations
- GitHub Pages limits:
  https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub Releases:
  https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases
- jsDelivr: https://github.com/jsdelivr/jsdelivr
- Hugging Face storage/rate limits/gated:
  https://huggingface.co/docs/hub/storage-limits ·
  https://huggingface.co/docs/hub/main/rate-limits.md ·
  https://huggingface.co/docs/hub/datasets-gated
- Supabase pricing/egress/regions: https://supabase.com/pricing ·
  https://supabase.com/docs/guides/platform/manage-your-usage/egress
- Firebase pricing: https://firebase.google.com/pricing
- Internet Archive upload limits:
  https://archivesupport.zendesk.com/hc/en-us/articles/360016700691-Uploading-Troubleshooting
- Pinata / Filebase pricing: https://pinata.cloud/pricing ·
  https://filebase.com/docs/account/pricing
- Play Asset Delivery / developer fee:
  https://support.google.com/googleplay/android-developer/answer/9859372 ·
  https://support.google.com/android-developer-console/answer/16640817
- Lei 9.610/1998: https://www.planalto.gov.br/ccivil_03/leis/l9610.htm
- Decreto 8.777/2016: https://legis.senado.gov.br/norma/414686/publicacao/15632056
- CPS dados abertos:
  https://dados.cps.sp.gov.br/provas-e-gabaritos-para-os-cursos-tecnicos/
