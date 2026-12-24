# Stage 6 Notes — Online AI (BYOK)

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (checklist
below). Stage 5 device verification is still pending as well. No
local AI (Stage 11), planning (Stage 7), gamification (Stage 8),
notifications, Windows, backend, embedded key, Git, or EAS work was
done.

## Provider evaluation (decision D12, research December 2026)

Both adapters shipped, as D12 proposed: the second adapter proves the
abstraction, and free tiers are tight enough that having a fallback
matters in practice.

- **Gemini** — `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`,
  key in the `x-goog-api-key` header (never in the URL), structured
  output via `generationConfig.responseMimeType: "application/json"`
  plus `responseJsonSchema` (a JSON-Schema subset); text at
  `candidates[0].content.parts[0].text`. Current models include
  `gemini-3.8-flash`, `gemini-3.5-flash`, and
  `gemini-3.5-flash-lite`. The free tier is tight (roughly 5 requests
  per minute / 20 per day observed in October 2026), so the default
  model is the lite one and rate-limit errors are first-class.
  Sources:
  https://firebase.google.cn/docs/ai-logic/generate-structured-output?hl=en&authuser=3
  and https://ai.google.dev/gemini-api/docs/models/gemini-v2
- **OpenRouter** — `POST https://openrouter.ai/api/v1/chat/completions`,
  `Authorization: Bearer <key>`, structured output via
  `response_format: {type: "json_schema", json_schema: {name, strict, schema}}`
  with `provider.require_parameters: true` so routing only goes to
  models that truly support the schema; text at
  `choices[0].message.content`. Free `:free` models allow about
  20 requests/minute and 50/day (1000/day after buying $10 of
  credits). The `openrouter/free` router filters to free models
  supporting structured outputs, so it is the default model.
  Sources: https://openrouter.ai/collections/free-models/ and
  https://openrouter.ai/openrouter/free:free

Defaults: Gemini `gemini-3.5-flash-lite`, OpenRouter
`openrouter/free`. The model is configurable in-app (preset chips +
free-text field) in both Settings and the generation screen, because
free model catalogs change faster than app releases.

## What was built

- **`packages/ai`** (new workspace package, depends only on
  `@study-platform/core` + Zod): the `AIProvider` port (id, i18n
  display-name key, default model, presets, capabilities,
  `generate`, `testConnection`) designed so a future local provider
  (Stage 11) implements the same interface; Gemini and OpenRouter
  adapters with injected `fetch`; typed `AIError` codes
  (`auth`, `rate_limit`, `network`, `invalid_response`,
  `unavailable`, `timeout`, `cancelled`, `missing_key`,
  `invalid_request`) with HTTP status and `Retry-After` when present;
  60s timeout plus caller cancellation via `AbortController`; **no
  automatic retries** (free-tier quotas — retry is user-initiated).
- **Prompts + schemas**: prompt builders write instructions in
  English and request output in the UI locale (pt-BR/en-US). One flat
  JSON schema covers all five question types with nullable payload
  fields; the strict variant (every property required,
  `additionalProperties: false`) serves OpenRouter strict mode, the
  subset variant serves Gemini's `responseJsonSchema`. Count is
  clamped (questions ≤ 20, flashcards ≤ 30, explanation = 1); source
  text is capped at 20k characters.
- **Validation**: shared parse + Zod gate reusing the Stage 5 core
  payload schemas (`MultipleChoicePayloadSchema`, etc.), so generated
  items obey exactly the manual-creation rules. Invalid items are
  rejected individually with localized reason codes (missing
  prompt/explanation, unknown/unrequested type, invalid payload,
  duplicate within batch, …); a partially valid batch still offers
  its valid items. Markdown-fenced JSON from weaker models is
  tolerated. Duplicate detection against the existing bank uses
  normalized (diacritics/case/punctuation-insensitive) prompt/front
  matching and flags items in preview (deselected by default, user
  may re-select).
- **No migration**: `source: "ai"`, `ai_provider`, and `ai_model`
  already existed on questions/flashcards from Stage 5, so provenance
  is stored there and exports/imports in `.studyprofile` unchanged.
  Provider/model selection is stored as profile preferences
  (`aiProvider`, `aiModelGemini`, `aiModelOpenRouter`) plus device
  meta fallback — portable, and explicitly not secret.
- **BYOK keys**: `expo-secure-store` (~58.0.4, the SDK 58 version;
  the only new dependency) holds one entry per provider
  (`ai_api_key_gemini`, `ai_api_key_openrouter`). Keys are never
  written to SQLite, preferences, `.studyprofile`, or logs; error
  messages never echo headers/bodies/keys; the UI only ever shows a
  masked form (bullets + last 4). Removing a key deletes the
  SecureStore entry immediately.
- **Settings → AI section**: provider selection, model field +
  presets, key add/replace/remove (masked status), test connection
  (one cheap generation; a freshly typed key is saved first so the
  test uses it), privacy text, where-to-get-a-key guidance (Google
  AI Studio / OpenRouter Keys), free-tier limits note, and the
  statement that the app works fully without AI.
- **Generation screen** (`app/ai.tsx`, reached from a card on the
  Practice tab): kind (questions/flashcards/explanation), provider,
  model, subject/topic from Stage 4 data **or free text**,
  difficulty, count (chips + numeric field, clamped), selectable
  question types (all five), optional source text, and for
  explanations an optional existing question or free-text target.
  Generate shows loading with a working cancel button. Preview is
  mandatory: edit prompt/explanation (questions) or front/back
  (flashcards) or the explanation text, select/deselect per item,
  duplicate warnings, invalid items listed with reasons, answer key
  shown read-only. Only confirmed items save, through the existing
  learning repositories with `source: "ai"` + provider/model.
  Free-text subject/topic names find-or-create the Stage 4 entities
  at save time (normalized-name match reuses existing ones) — never
  before confirmation. An explanation can be applied to the chosen
  existing question or saved as a flashcard.
- **Graceful degradation**: with no key, the generation screen shows
  localized guidance and a button to Settings, and Generate is
  disabled; offline/provider failures surface as localized typed
  errors with next actions. All local features are unaffected.
  All strings are i18n pt-BR/en-US (96 new `ai.*` keys, parity
  tested), token components only, ≥48dp targets, accessibility
  labels/state, font scale respected. Dashboard now shows Stage 5
  done / Stage 6 current.

## Privacy — what leaves the device

Only when the user explicitly taps generate or test connection:
subject/topic names, difficulty, count, question types, output
language, any source text the user pasted, and (for explanations)
the target question/topic text. Never the database, history,
statistics, or profile data. This is stated in the Settings AI
section and on the generation screen. Usage counts against the
user's own provider account/quota; there is no embedded/shared key
and no telemetry.

## Verification performed

- `pnpm run typecheck` — green, 7/7 packages (new `@study-platform/ai`
  included). Note: the stale generated `.expo/types/router.d.ts`
  (dev-server output, excluded from the zip) was removed locally so
  the new `/ai` route typechecks as on a fresh checkout; the dev
  server regenerates it including `/ai`.
- `pnpm run lint` — green, 7/7 (incl. no-hardcoded-UI-strings).
- `pnpm run test` — green, 7/7 packages, **128 tests**: ai 15
  (mocked-fetch Gemini/OpenRouter fixtures: valid, malformed,
  401/429/503, network, timeout, cancellation; prompt construction;
  strict-schema shape; partial-batch validation with reasons; all
  five payload shapes; duplicate detection), mobile 33 (incl. 10 new
  `ai-logic` tests: settings resolution, key storage logic against a
  mocked secure store, masking, preview selection, error/reason
  localization mapping), core 27, db 23, profile 19, i18n 6 (parity
  over the new keys), theme 5. **No real API calls in tests.**
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`,
  plugins include `expo-secure-store`.
- `expo export --platform android` — succeeded (4.3 MB Hermes
  bundle).
- One new dependency only: `expo-secure-store` ~58.0.4 (plus the
  workspace wiring for `@study-platform/ai`). The pnpm lockfile was
  generated in a `/tmp` copy and copied back (known EPERM on lockfile
  write in this environment); install then linked from the frozen
  lockfile.
- Secret scan: code, docs, and the stage zip were grepped for key
  patterns — no API keys anywhere (only placeholder text in tests).

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: SecureStore behavior in Expo
  Go, real Gemini/OpenRouter calls with a real free key, pt-BR
  generation quality, free-tier rate-limit behavior, and layout at
  large font scale need the device checklist below. No real API key
  was available in the build environment, so provider behavior is
  verified only against mocked fixtures matching the documented
  response shapes.
- Question payload editing in preview covers prompt/explanation
  text; options/pairs/answers are shown read-only (deselect and
  regenerate, or edit after saving via delete/recreate — question
  editing generally is still create/delete only, as in Stage 5).
- Duplicate detection is exact normalized matching, not fuzzy
  similarity; near-duplicates with different wording are not flagged.
- The existing-question picker for explanations lists the first 20
  questions; there is no search in it yet.
- Model presets are a snapshot of December 2026 free offerings; if a
  provider retires one, the free-text model field is the escape
  hatch. Free-tier limits quoted above will change.
- Stage 2 import/export and Stage 5 device retests remain pending;
  AI provenance fields ride the existing format unchanged.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go.
You need a free key from **one** provider to start:

- **Gemini (recommended first)**: open Google AI Studio
  (aistudio.google.com), sign in, **Get API key** → create a key,
  copy it.
- **OpenRouter**: open openrouter.ai, sign in, **Keys** → **Create
  key**, copy it (no credits needed for `openrouter/free`).

Then in the app:

1. **Configurações → Inteligência artificial (BYOK)**: read the
   privacy text, pick the provider, paste the key, **Salvar chave**.
   It should show only the masked form (•••• + last 4). Tap **Testar
   conexão** — expect "Conexão funcionando". (If you get a limit
   error, wait a minute: free tiers are tight.)
2. **Praticar → Gerar com IA → Abrir gerador de IA**. Pick
   **Questões**, your subject (or type a new one as texto livre), a
   topic, difficulty, count 5, leave all types on, **Gerar**. Watch
   the loading state; try **Cancelar geração** once and generate
   again.
3. In **Revisar antes de salvar**: edit one prompt, desmarque one
   item, check the gabarito/explanation of each, then **Salvar
   selecionados**. They appear in the question bank; resolve one and
   confirm correction + explanation work. Generate the same subject
   again and check duplicate warnings appear for repeats.
4. Generate **Flashcards** (count 5), save, and confirm they enter
   the due queue (**Revisar vencidos**).
5. Generate an **Explicação** for an existing question and apply it;
   generate another for a free-text topic and save it as a flashcard.
6. Try a wrong key (edit one character in Settings, test) and
   confirm the localized "chave recusada" error; restore the real
   key. Turn on airplane mode, generate, and confirm the offline
   error while the rest of the app keeps working.
7. **Remover chave**, reopen the generator: it should show the
   no-key guidance with Generate disabled, and everything else
   (bank, exams, flashcards) still works. Re-add the key afterwards
   if you want to keep using AI.
8. Close and reopen the app: provider/model selection and the saved
   key persist; switch language to English and confirm the AI
   screens are fully translated. Export a `.studyprofile` and
   confirm (by the masked-key UI never appearing in the file flow)
   that no key is asked for on import — keys never travel.
