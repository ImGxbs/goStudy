# Online discovery/indexing — notes

Dedicated step before Stage 8 (Stage 8 not authorized), requested
2026-12-21: the app must be less manual — the user wants to **learn**
a subject, not only review it. Resolves decision **D10** (BYOK
YouTube discovery, deferred in Stage 4) and adds question search,
which was never in the roadmap. Presentation follows UI pass 2
(card hubs, Home shortcuts, island menu, area colors, i18n
pt-BR/en-US, accessibility).

## Research (verified 2026-12-21/22, official sources)

### YouTube Data API v3 (lessons) — chosen, BYOK

- Endpoint: `GET https://www.googleapis.com/youtube/v3/search`
  (`search.list`, `part=snippet`, `type=video`, `q`,
  `relevanceLanguage`, `maxResults`, `pageToken`); unauthenticated
  requests carry the API key (`key` parameter). Durations come from
  one batched `videos.list?part=contentDetails` call.
  Sources: Google sample requests and search implementation guides
  (developers.google.com/youtube/data/sample_requests,
  developers.google.com/youtube/data/guides/implementation/search).
- Quota (Google quota calculator,
  developers.google.com/youtube/data/determine_quota_cost): default
  allocation is **100 `search.list` calls/day in its own bucket**
  (since the 2026-06-01 granular-quota change; older guides saying
  "100 units" describe the pre-2026 shared pool), plus **10,000
  units/day shared by other endpoints** (`videos.list` = 1 unit).
  Resets midnight Pacific Time. Each extra results page costs
  another search call — pagination is explicit ("load more"), never
  automatic, and testing the key consumes one search call (Settings
  copy says so).
- Terms: YouTube API Services Terms + Developer Policies
  (developers.google.com/youtube/terms/developer-policies and the
  compliance guide). Handling in this app:
  - Only public metadata needed to organize the lesson is stored
    (title, channel, thumbnail URL, duration, canonical watch URL,
    `providerRef` = video id). Playback always opens on YouTube;
    YouTube attribution is shown on results and in Settings.
  - Stored API metadata must be **refreshed or deleted within 30
    calendar days** (Developer Policies storage rule for
    non-authorized data). Settings surfaces this; the saved Lesson
    keeps URL + video id so the user can delete and re-search to
    refresh. No automatic background refresh (would burn quota
    silently); a future refresh action can reuse `providerRef`.
  - No scraping, no embedded/shared key, no derived metrics.

### ENEM API (questions, pt-BR) — chosen, no key

- Community open-source API at `api.enem.dev/v1`
  (docs: docs.enem.dev; repo: github.com/yunger7/enem-api).
  `GET /v1/exams/{year}/questions?limit&offset` returns
  `{ metadata, questions[] }` with context, alternatives, correct
  alternative, discipline, files. Years 2009–2023, 2,700+ questions.
- Licensing: API project is **GPL-2.0**; its documentation states
  the data is public and usable without credit attribution,
  respecting the GPL-2.0 license. Questions are official ENEM exam
  questions (INEP public data); the project is not affiliated with
  INEP/MEC. We preserve attribution + license on every saved
  question anyway.
- Rate limit ~1 request/second (community reports + docs "Limites"
  page). Design: **one page fetch per search** — ENEM exams are
  ordered by knowledge area (45 questions each: linguagens 1–45,
  ciências humanas 46–90, ciências da natureza 91–135, matemática
  136–180), so the discipline block is fetched directly; keyword
  filtering is client-side within that page. "Load more" advances
  the offset inside the block.
- Limits: no per-question difficulty or explanation upstream
  (difficulty defaults to medium, explanation starts empty for the
  user to fill); some questions reference images — flagged in
  preview, image URLs kept in the prompt text.

### Open Trivia Database (questions, English) — chosen, no key

- `https://opentdb.com/api.php` (official API page:
  opentdb.com/api_config.php). Free JSON API, no key, **data under
  CC BY-SA 4.0** (attribution + share-alike; preserved on save and
  shown in preview). Multiple choice + true/false, categories,
  difficulty, max 50/call, **1 request per IP every 5 seconds**
  (response_code 5 / HTTP 429 beyond that). We request
  `encode=url3986` and decode.
- Coverage honesty: questions are **English-only**. The UI says so;
  pt-BR paths are ENEM (this step) and AI generation (Stage 6).

### Rejected / not used

- Scraping question sites / copyrighted banks without a license:
  rejected outright.
- The Trivia API and similar key-gated/commercial trivia services:
  not needed given OpenTDB's clear CC licensing.
- YouTube scraping/unofficial endpoints: rejected; official API
  only, per D10.

## Architecture

- `packages/discovery` (core + Zod only, fetch injected):
  provider-independent port (`LessonDiscoveryProvider`,
  `QuestionDiscoveryProvider`), typed `DiscoveryError`
  (auth/quota/rate_limit/network/invalid_response/unavailable/
  timeout/cancelled/missing_key/invalid_request/no_results),
  timeouts + cancellation, no retries, no backend, no embedded
  keys. Adapters: `youtube.ts`, `enem.ts`, `opentdb.ts`. New
  sources = new adapter + registry entry; UI/preview/save unchanged.
- App service `discovery-service.ts`: YouTube key in Expo
  SecureStore only (same helpers as AI keys; masked display,
  remove deletes immediately, never in SQLite/preferences/
  `.studyprofile`/logs). Search calls surface typed errors for
  localization. Saving only user-confirmed preview items through
  existing paths:
  - Lessons → normal `Lesson` entities (`provider: "youtube"`,
    `providerRef` = video id, thumbnail/duration stored), optional
    subject/topic/playlist. Already exported in `.studyprofile`.
  - Questions → normal `Question` entities, `source: "imported"`,
    provider id in `aiProvider`, license in `aiModel` (existing
    provenance columns — **no schema/migration/format change**),
    attribution appended to the explanation so credit survives
    export. Already exported in `.studyprofile`.
- Duplicate detection: lessons by video id/URL, questions by
  normalized prompt (diacritics-insensitive) + within batch;
  duplicates start deselected with a warning, like the AI flow.

## Flows (learn-a-subject, minimal typing)

- **Estudar → Descobrir aulas** card: pick a subject (query defaults
  to its name) or type what to learn → results with thumbnail,
  channel, duration, date, YouTube attribution → edit title,
  select/deselect, open on YouTube → save into subject/topic/
  playlist. No key → guided empty state to Settings.
- **Praticar → Buscar questões** card: ENEM (year + area + optional
  keyword; picking a subject auto-maps to its ENEM area) or OpenTDB
  (category/difficulty/type) → preview with correct answer marked,
  attribution/license, image warning → edit prompt/explanation,
  select → save into chosen or find-or-created subject.
- **Home**: two new shortcut cards (Descobrir aulas, Buscar
  questões; grid now 14) and discovery joins the featured rotation.
- **Configurações → Descoberta online**: YouTube key management,
  test connection, quota/refresh/privacy explanations, where to get
  a free key.

## Privacy

Only on explicit search/test: search text + key → Google (YouTube);
year/area/keyword → ENEM API; category/difficulty/type → OpenTDB.
Nothing from the local database, history, or statistics is sent.
No telemetry. Keys never exported or logged; error messages never
echo URLs or keys.

## Verification

- `packages/discovery`: 13 tests with mocked fetch (YouTube
  search/dedup/duration enrichment/quota/key errors, ENEM block
  fetch/mapping/keyword filter, OpenTDB decoding/shuffle/rate
  limit, network/cancellation). No real API calls, no key needed.
- Mobile: 5 new discovery-logic tests (duplicates, subject→area
  mapping, error keys, duration format); home rotation tests cover
  the new featured candidate.
- Full gates and bundle: see the step report / README status.
  (174 pre-existing tests kept passing; total grows by the new
  discovery tests.)

## Limits (honest)

- Not yet device-verified; no real YouTube key in the build
  environment, so adapters are verified against mocked fixtures
  matching documented shapes.
- ENEM keyword search only filters within the fetched discipline
  block of one exam year (by design, to respect the free API);
  ENEM difficulty is a neutral default, explanations are empty.
- OpenTDB is English-only and rate-limited to 1 request/5 s.
- YouTube metadata 30-day refresh is surfaced, not automated.
- Question preview edits prompt/explanation; options are read-only
  (same limit as the AI preview).

## Device checklist (Galaxy S24+, Expo Go)

1. Configurações → Descoberta online: get a free key at Google
   Cloud Console (create project → APIs e serviços → Biblioteca →
   enable "YouTube Data API v3" → Credenciais → Criar credenciais
   → Chave de API), paste it, test connection (uses 1 search).
2. Estudar → Descobrir aulas: pick a subject, search with no typing,
   open a result on YouTube, edit a title, save selected into the
   subject/topic/playlist; repeat search shows duplicates deselected.
3. Praticar → Buscar questões: ENEM 2023 Matemática, save 3 into a
   subject, solve one in the bank; OpenTDB category search (wait
   5 s between searches), check CC attribution in preview.
4. Home: new shortcut cards land on the right sections; featured
   rotation includes discovery across launches.
5. Remove the YouTube key: discovery degrades with guidance, manual
   links and ENEM search still work; export `.studyprofile` and
   confirm saved lessons/questions travel, key does not.
