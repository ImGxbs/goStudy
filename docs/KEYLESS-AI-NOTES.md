# Keyless AI chain — Stage 11 replacement notes

Decision (Gabriel, 2026-12-22): *"Eu acho q IA local ia deixar o
app muito exigente, acho melhor que o app use uma ia gratuita sem
chaves para isso"* — local AI (old Stage 11) is **superseded**;
it would make the app too demanding on the phone. The AI stage is
now a robust free keyless chain: no API key, no account, no
embedded secret, no server/proxy. BYOK Gemini/OpenRouter remain
optional advanced only. Local AI is parked as a possible future
option, not planned work.

## Providers researched (2026-12-22)

Legitimate documented anonymous tiers only; scraped/abusive
endpoints rejected (DuckDuckGo AI, LLM7 token-now, HF token,
Cloudflare account/token, OpenRouter key-required, Cohere trial,
uncensored no-moderation operators, client-impersonation tiers).

| Provider | Keyless terms | Limits | Verdict |
|---|---|---|---|
| Kilo Gateway | Documented unauthenticated `:free` models, `kilo-auto/free` router | ~100–200 req/hour/IP | **Primary** |
| OVHcloud AI Endpoints | Documented anonymous tier | 2 req/min/IP/model, 429 beyond | Fallback |
| Pollinations Classic | Free, no signup, best effort | 1 req/45s, 100/day/IP, 402 beyond | Last resort |
| AI Horde | Anonymous public key, volunteer workers | Lowest priority, variable | Rejected for now (unpredictable) |

Sources: kilo.ai/docs/gateway/authentication and
models-and-providers; docs.ovhcloud.com AI Endpoints getting
started + structured output; pollinations APIDOCS.md (Classic).

## Live evidence (VM, real pt-BR study prompts, 2026-12-22)

- **Kilo `kilo-auto/free`**: questions JSON valid, correct,
  good pt-BR in **8.3s** (routed `reflection/beam-contributor`);
  ENEM essay rubric JSON valid with sensible C1–C5 (400 total for
  a 4-sentence essay) via Nemotron 3.5 Super VL; tutor
  explain-like-12 clear pt-BR. Vision attempt on pinned
  `nvidia/nemotron-3.5-super-vl:free` answered **503** (upstream
  safety screening unavailable) — vision is best-effort, photo
  transcription path remains.
- **OVHcloud anonymous**: catalog reachable; popular models
  (Mistral Small 3.2, Gemma 4, Llama 3.3, Qwen3.5-9B, DeepSeek)
  answered **429 immediately** from the shared VM IP (saturated
  anonymous lane); Qwen3.8-27B answered 200 but anonymous replies
  cap at **~500 completion tokens** and its reasoning ate the
  budget, truncating JSON. Hence fallback, with Mistral Small as
  the non-reasoning model choice.
- **Pollinations Classic**: catalog lists `openai-fast`
  (vision: false); that name and no-model requests answered
  **400** (broken server-side alias mapping, same as earlier that
  day), while aliases `openai` and `gpt-oss-20b` answered **200**.
  Adapter now defaults to the `openai` alias and self-heals
  through catalog aliases on 400/404.

Privacy honesty: Kilo warns free routing may log prompts and use
them to improve services (NVIDIA free endpoints: trial use, no
personal/confidential data). goStudy study prompts contain subject
names and user-pasted study text, never account/history data;
Settings copy says free providers may log submitted texts and not
to send personal data. OVH states no storage/training. All tiers
are per-IP: Brazilian mobile CGNAT means limits can be shared
with strangers on the same carrier IP — the chain exists exactly
for that.

## Chain design (`packages/ai/src/keyless-chain.ts`)

Order: **Kilo → OVH → Pollinations**. The provider keeps the
historical id `pollinations` so saved settings/profiles keep
working; display name is "Free keyless (automatic)" and saved
provenance records the actual link/model that answered.

- **Queue**: one keyless call at a time in-process; concurrent
  taps wait instead of storming providers.
- **Total deadline**: 150s across all attempts (per-attempt 60s),
  caller cancellation stops everything immediately.
- **Cooldown**: rate limit (429/402) moves to the next provider
  at once and cools that provider down (Retry-After honored,
  capped 15 min); no retry storms. All cooling down surfaces an
  honest `rate_limit` with the soonest wait.
- **Validation fallback**: the shared Zod gate runs inside the
  chain (`validateText`); output that fails schema/JSON falls
  through to the next provider instead of dead-ending. JSON
  repair (trailing commas, control chars) helps weaker models.
- **Cache**: identical requests served from a 50-entry session
  cache (photos never cached); app-level summary/tutor cache
  unchanged.
- **Status**: `onKeylessStatus` reports queued/trying/busy/
  fallback/done for honest UI states.
- **Health**: test connection checks Kilo/OVH catalogs, then
  Pollinations catalog — never burns a generation slot.
- **Vision**: Kilo free VL attempt; failure surfaces honestly and
  the manual transcription path remains. No keyless vision SLA.

## Per feature, keyless by default

Questions, flashcards, explanation, lesson/module summary, ENEM
essay correction, tutor explain/hint, photo transcription solve:
all through the chain. Photo image reading: best-effort Kilo VL,
else transcription or optional BYOK vision. Nothing is paywalled;
BYOK only adds quota/quality.

## Honest limits

No keyless tier is a production SLA: limits, models and routing
change without notice; Kilo quality varies by routed model and
prompts may be logged; OVH anonymous lane saturates and caps
reply length; Pollinations is slow (45s spacing) and its alias
mapping has broken twice in one day; per-IP limits interact with
CGNAT. The chain makes failure of any one provider survivable,
not impossible. Device verification on the S24+ still pending.

## Automatic AI principle (Gabriel, 2026-12-22)

*"Qual é o sentido de gerar questões com IA se o usuário que em
teoria quer aprender tem que fazer o prompt e passar por um
processo extremamente complexo e manual?"* — AI is invisible
infrastructure. The app decides topic, difficulty, quantity and
prompt from context (current module, mastery, recent errors,
goal); the student only taps the learning action and studies.

Audit of every AI surface and what changed:

| Surface | Before | Now |
|---|---|---|
| Question/flashcard generation (`app/ai.tsx`) | 1007-line manual generator: kind, provider, model, subject/topic free text, difficulty, count, types, source text, preview, select, edit, spoiler, manual save (~10+ decisions) | **Reforço automático**: 3 one-tap actions derived from context — "Mais questões do meu módulo", "Flashcards dos meus erros" (grounded in actual wrong prompts), "Reforçar meu ponto fraco" (lowest accuracy). Generate → validate → dedup → save with provenance → straight into Fixação session / flashcard review. No preview; answers hidden until attempted |
| Practice/module preparation | Already automatic (bank → official → AI last resort) | Unchanged |
| Summary | One tap, but manual save-flashcards/save-note steps | One tap; flashcards + note auto-save, de-duplicated/idempotent |
| Essay | Write/paste + one tap | Unchanged (writing is the learning work) |
| Tutor / Socratic hint | One tap, context automatic | Unchanged |
| Photo | Pick, then transcription form + solve tap + manual save bank/note | Snap/pick solves immediately via keyless vision link, auto-saves to bank; transcription only appears if vision fails; image never stored |
| Settings AI | Provider/model/key front and center | Behind "Avançado (opcional)" disclosure; keyless automatic is the untouched default, privacy note stays visible |

Provenance labels remain (OriginChip in sessions, AI chips on
summary/tutor/essay/photo). Regenerate/report affordances exist
only after attempting/seeing a result, never as a pre-study
review gate. Manual question/flashcard authoring and official
bank discovery stay in Ferramentas as optional tools — they are
not AI flows and never required to study.
