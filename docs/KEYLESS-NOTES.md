# Keyless-by-default online features — notes

Pre-Stage 8 step, requested 2026-12-21: the user must NOT need to
paste API keys. Chosen path: **keyless sources, no server/proxy, no
embedded keys**. BYOK (YouTube official, Gemini, OpenRouter) stays as
an optional advanced setting for the user's own quota/quality.
Gabriel emphasized YouTube lesson search is **non-negotiable**
("a busca das aulas no YT é inviolável"), so it is engineered as a
core feature with multiple independent methods and fallbacks, and
was verified live from the build environment. Direction inspired by
how the N-Zik app integrates (InnerTube + Invidious alternative);
implementation here is original/clean-room — no GPL code copied.

## Lesson search (YouTube) — keyless default

Method chain for a fresh search, in order:

1. **InnerTube** (primary): `POST https://www.youtube.com/youtubei/v1/search`
   with a WEB client context (`hl`/`gl` from locale), parsing
   `videoRenderer` results (videoId, title runs, channel, lengthText
   duration, canonical `i.ytimg.com` thumbnail, watch URL) and
   continuation tokens for "load more". Search + metadata only —
   no playback, no stream extraction; videos always open on
   YouTube. This is far simpler and more stable than N-Zik's
   playback use case.
2. **Community instances** (fallback): 30 public Invidious/Piped
   instances, proven-alive first (below), alternating families.
   The last instance that answered is cached device-locally
   (`schema_meta`, never exported) and tried first within the chain.
3. **Official YouTube Data API v3 BYOK** (optional): only when the
   user selects "official" source and saved their own key
   (SecureStore only). See DISCOVERY-NOTES.md for quota/terms.

Failure of any source (error, malformed, valid-but-empty) falls
through to the next; per-attempt timeout 15s; user cancellation
stops immediately. Pagination never mixes sources. If everything
fails, the UI shows clear guidance (retry, manual link, optional
official key) — never a dead end. In-app copy labels the keyless
path as free/community and never claims official integration.

### Live verification (2026-12-21, build environment, real requests)

Query "aula matematica" / "aula de matematica funcoes":

- **InnerTube: HTTP 200**, ~680 KB, 13 `videoRenderer` results with
  pt-BR titles/channels/durations. Works keyless.
- **Alive instances (200 with results):**
  `yt.chocolatemoo53.com` (Invidious, only clearnet instance on the
  official list with API+CORS open, api.invidious.io),
  `pipedapi.ducks.party` (Piped), `api.piped.private.coffee` (Piped).
- **Blocked/dead that day:** invidious.nerdvpn.de (401),
  inv.nadeko.net (403), invidious.tiekoetter.com (403); most listed
  Piped instances (521/502/410/disconnect/timeout: kavin.rocks,
  leptons, nosebs, libre, privacy.com.de, adminforge, piped.yt,
  drgns, owo, codespace, reallyaweso, darkness, orangenet).
  They remain later in the fallback list because instance health
  rotates; proven-alive ones are ordered first.

Sources: Invidious API docs (docs.invidious.io/api) and instances
API (api.invidious.io/instances.json); Piped API docs
(docs.piped.video) and public instances list (TeamPiped
documentation repo); N-Zik repo README (github.com/N-Zik-Group/N-Zik,
GPL-3.0, warns use may violate YouTube Terms) for the integration
direction only.

### Honest risks

- InnerTube is YouTube's **private** API: undocumented, can change
  or start blocking without notice; using it is a Terms-of-Service
  gray area (same warning N-Zik carries). Search-only metadata is
  lower risk than playback extraction, but not zero. Mitigation is
  architectural: two more independent method families behind it,
  plus official BYOK, plus manual links — search degrades, the app
  never breaks.
- Community instances are volunteer-run: rate limits, downtime and
  churn are normal; hence 30 instances + last-good caching.
- `publishedAt` is null via InnerTube (only relative text exists).

## AI generation — keyless default

- **Pollinations Classic** (default provider, first in picker):
  free, no signup/key. `POST https://text.pollinations.ai/openai`
  (OpenAI-compatible). Model at first writing: Nemotron 3.5
  Lightning; **update 2026-12-22**: the anonymous catalog
  (`GET /models`) then listed only `openai-fast` (text-only,
  `vision: false`), the old model answered 404 and every
  `openai-fast` alias answered 400 from a server-side alias bug
  that day. The adapter default tracks the catalog and self-heals
  on rename (one catalog lookup + retry after a 400/404 model
  error; rate limits never retried) — see REFINEMENT1-NOTES.md
  items 8–11 for the full live-verification record. Official docs: github.com/pollinations/pollinations
  APIDOCS.md. Limits per IP: ~1 text reply per 45s, max 100/day
  (reset 00:00 UTC), prompt ≤16,000 chars, reply ≤1,500 tokens;
  HTTP 402 + Retry-After beyond limits; best effort, no uptime
  guarantee; terms/privacy at pollinations.ai/terms|privacy.
  Adapter clamps counts (questions ≤10, flashcards ≤15) and trims
  prompt to fit; same Zod validation + preview/edit/save gate as
  BYOK — invalid output is rejected, never saved silently.
  Test connection uses `GET /models` (does not burn a daily reply).
- **Gemini / OpenRouter BYOK** (optional): own quota/quality,
  keys in SecureStore only. See STAGE-6-NOTES.md.
- Quality honesty: keyless model is smaller/shared; structured
  JSON reliability is lower than Gemini/OpenRouter — the strict
  validation gate and mandatory preview are the safety net, and
  the UI says limits/quality vary.

## Questions — already keyless

ENEM API (pt-BR official questions) and Open Trivia DB (English,
CC BY-SA) unchanged; see DISCOVERY-NOTES.md.

## Privacy

Only on explicit search/generate: lesson query → YouTube
(InnerTube) or a community instance, or Google with the user's key
(official mode); AI prompt contents (subject/topic/difficulty/
count/locale/pasted source text) → Pollinations (keyless) or the
chosen BYOK provider; ENEM/OpenTDB parameters as before. No
telemetry, no database/history/statistics sent. Keys remain
SecureStore-only, never exported/logged. No server of ours exists.

## Verification

- Mocked-network tests: InnerTube mapping/continuation/fallback,
  instance fallback order/preferred/last-good callback, all-down →
  `unavailable`, cancellation; Pollinations valid/402/413/422/
  malformed/count-clamp/test-connection. No real API calls in tests
  (live checks above were manual verification only).
- Full suite green (see README), typecheck/lint green,
  `expo export --platform android` succeeds, SDK 58.

## Device checklist (fresh state, NO keys)

1. Remove any saved keys (Settings → AI / Online discovery) or use
   a fresh profile. Home shortcuts work.
2. Estudar → Descobrir aulas: pick a subject, search with no key —
   results appear; open one on YouTube; save selected; repeat
   search shows duplicates deselected; "load more" appends.
3. Praticar → Gerar com IA: provider shows free keyless first;
   generate 5 questions, preview/edit, save. Generate again
   immediately → friendly rate-limit message (~1/min), not a crash.
4. Praticar → Buscar questões: ENEM import still keyless.
5. Settings: AI and Discovery show "keyless active", keys labeled
   optional/advanced; adding a BYOK key still works and official
   lesson source can be selected.
6. Airplane mode: search/generate fail with clear guidance; rest
   of the app fully offline.

## Limits

Not device-verified yet. InnerTube/instance/Pollinations
availability can change without notice (see risks). Keyless AI
rate limit is per IP (shared networks share the budget). No
schema/format changes; saved lessons/questions are normal entities
in `.studyprofile`. Stage 8 not authorized/touched.
