# Artificial Intelligence

Confirmed: AI is important but never a mandatory dependency; **online AI exercise generation ships in the first Android version** (Stage 6, before Stage 9); BYOK (user's own key); provider-independent architecture; validation of generated answers; preview and edit before saving; generation by subject/topic/difficulty; explanations and answer keys; AI-assisted flashcards; Gemini API and OpenRouter are candidates; **no shared key embedded in the app**; credentials in Expo SecureStore; local AI was planned for Stage 11 but **superseded 2026-12-22 by Gabriel**: on-device models would make the app too demanding; Stage 11 is now the robust free keyless chain (see KEYLESS-AI-NOTES.md).

## Provider abstraction — Proposed interface

`packages/ai` defines a platform-independent port; adapters implement it per provider.

```text
AIProvider
  id: string                      # "gemini" | "openrouter" | "local" | …
  displayNameKey: i18n key
  capabilities: { generateQuestions, generateFlashcards, explain }
  listModels(apiKey) -> ModelInfo[]            # where the provider allows
  generateQuestions(request, apiKey) -> RawAIResponse
  generateFlashcards(request, apiKey) -> RawAIResponse
  explain(request, apiKey) -> RawAIResponse
```

- `request` is structured (subject, topic, difficulty, count, question types, language, optional source text), built by prompt builders in `packages/ai` — screens never assemble raw prompts.
- Adapters return raw provider output; **parsing and Zod validation happen in shared code**, so every provider (including future local) passes the same gate.
- Adding a provider = new adapter + registry entry; no screen or domain changes.

## Structured output and validation

- Ask providers for JSON matching the question/flashcard schemas from `packages/core` (structured-output modes where available; strict prompt + JSON extraction otherwise).
- Validate with Zod: question type, options count, correct answer present and consistent, difficulty, non-empty prompt/explanation. Invalid items are rejected individually with reasons; a partially valid batch still offers its valid items (**Proposed** behavior).
- **Preview and edit before saving is mandatory** (confirmed): generated items land in a review screen; nothing enters the exercise bank/flashcards until the user confirms. Provenance (`source: ai`, provider, model) is stored on saved items.
- Duplicate detection against existing questions (normalized prompt similarity) in preview (**Proposed**).

## BYOK key management

- User pastes their own Gemini/OpenRouter key in settings; stored only in Expo SecureStore (Android) / OS credential store (Windows later). Never in SQLite, never in `.studyprofile` exports, never logged. See [SECURITY.md](SECURITY.md).
- UI explains where to get a key, that usage counts against their account/quota, and that the app works fully without AI.
- Key validation action ("test connection") with clear localized errors: invalid key, quota exceeded, network offline, provider down, model unavailable.
- Removing a key deletes it from secure storage immediately.

## Gemini vs. OpenRouter evaluation (Stage 6 gate)

Decision D12: which provider(s) ship first. Evaluate at Stage 6 start against current terms (free tiers change — see [RISKS_AND_DEPENDENCIES.md](RISKS_AND_DEPENDENCIES.md)):

| Criterion | What to check |
|---|---|
| Free tier | Availability, rate limits, whether a key without billing works |
| Structured output | Native JSON/schema mode quality for question generation |
| pt-BR quality | Exercise/explanation quality in Brazilian Portuguese |
| Models | Choice, context size, speed |
| Terms/privacy | Data use/training policies for API content |
| Stability | API versioning, deprecation history |

**Implemented in Stage 6:** both adapters shipped (the second proves the abstraction; free tiers are tight, so a fallback matters). Defaults: Gemini `gemini-3.5-flash-lite`, OpenRouter `openrouter/free`; model configurable in-app. Evaluation, sources, and limits: [STAGE-6-NOTES.md](STAGE-6-NOTES.md).

## Error and rate-limit handling

- Typed errors mapped to localized messages with next actions (retry, check key, wait, switch provider/model).
- Respect provider `Retry-After`/quota responses; no aggressive automatic retries; user-initiated retry only (**Proposed**).
- Offline: AI actions disabled with explanation; all local features unaffected.
- Generation is cancellable; partial results are discarded unless previewed.

## Privacy — what leaves the device

Only when the user explicitly triggers an AI or video-discovery action:

- AI generation: subject/topic names, difficulty, count, language, and any source text the user provides. Not the whole database, not history/statistics (unless a future feature explicitly asks and the user confirms).
- The settings screen states this plainly (localized). No telemetry, no analytics (independence principle).

## YouTube Data API (video discovery, Stage 4)

Open question D10: key model and quotas.

- The YouTube Data API requires an API key and has daily quota units; search calls are expensive. An embedded shared key would violate the no-shared-key principle and die under quota/abuse.
- **Proposed options:** (a) BYOK YouTube key, same pattern as AI; (b) manual link registration only in v1, discovery later; (c) keyless metadata fetch for manually added links (oEmbed-style) plus BYOK for search.
- **Proposed recommendation:** (c) — manual links always work offline-first; search is an optional BYOK enhancement. Metadata (title, duration, thumbnail) cached locally after fetch; playback opens the original platform; no downloading/hosting (planning + terms).

## Stage 11 — free keyless chain (local AI superseded)

Gabriel cancelled local AI on 2026-12-22 (too demanding on the
phone) in favor of free keyless AI. The default provider is a
resilient chain of documented anonymous tiers — Kilo Gateway free
→ OVHcloud AI Endpoints anonymous → Pollinations Classic — behind
the same `AIProvider` port, with queue, total deadline, cooldown,
validation fallback and session cache. Full research, live
evidence and honest limits: [KEYLESS-AI-NOTES.md](KEYLESS-AI-NOTES.md).
Local AI remains parked as a possible future option only.
