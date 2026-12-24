/**
 * Pollinations Classic adapter — the keyless default provider.
 * Free, no signup and no API key: POST the OpenAI-compatible chat
 * completions endpoint and read choices[0].message.content. There
 * is no structured-output mode we can rely on, so the JSON schema
 * instruction rides in the shared prompt (prompts.ts) and the raw
 * text passes the same validation gate as every other provider.
 *
 * Classic limits (per IP, best effort, no uptime guarantee):
 * one text request at a time, at least ~45s apart, at most 100
 * replies/day (reset 00:00 UTC), prompt <= 16000 chars, reply
 * <= 1500 tokens. Beyond the limit the API answers HTTP 402 with
 * Retry-After; oversized prompts get 413 and truncated JSON 422.
 * To keep replies inside the token budget this adapter clamps the
 * requested count in its copy of the request (questions <= 10,
 * flashcards <= 15, below the generic 20/30 caps) and trims the
 * long text fields so the built prompt fits 16000 chars. No
 * automatic retries for rate limits: they surface to the user.
 *
 * Model churn (verified live 2026-12-22): the anonymous catalog
 * (GET /models) listed exactly one text model, "openai-fast"
 * (vision: false), while the previous default
 * "nemotron-3.5-lightning" answered 404 and every openai-fast alias
 * answered 400 from a broken server-side alias mapping that day.
 * The default below tracks the catalog, and a 400/404 model error
 * triggers ONE catalog lookup + retry with the catalog's current
 * model name when it differs, so the next rename self-heals
 * instead of breaking keyless AI until an app update. The model is
 * text-only: photo questions need the manual transcription path
 * here, or an optional BYOK vision provider.
 */
import { AIError, type AIErrorCode } from "./errors";
import { attemptOptions, deadlineError, getJson, getOk, operationDeadline, postJson } from "./http";
import {
  DEFAULT_TIMEOUT_MS,
  normalizeRequest,
  type AIProvider,
  type GenerationRequest,
  type ProviderCallOptions,
  type RawAIResponse,
} from "./port";
import { buildPrompt, type BuiltPrompt } from "./prompts";

export const POLLINATIONS_DEFAULT_MODEL = "openai";
export const POLLINATIONS_MODEL_PRESETS: readonly string[] = [POLLINATIONS_DEFAULT_MODEL];

/** Keyless count caps, sized for the ~1500-token reply budget. */
export const POLLINATIONS_MAX_QUESTION_COUNT = 10;
export const POLLINATIONS_MAX_FLASHCARD_COUNT = 15;

/** Classic prompt size limit (system + user, chars). */
export const POLLINATIONS_MAX_PROMPT_CHARS = 16_000;

export const POLLINATIONS_ENDPOINT = "https://text.pollinations.ai/openai";
export const POLLINATIONS_MODELS_ENDPOINT = "https://text.pollinations.ai/models";

/**
 * Classic-specific status mapping, consulted before the shared one:
 * 402 (daily/rate limit exhausted) and 429 are rate limits, 413 is
 * an oversized prompt, 422 means the reply JSON was truncated.
 */
function pollinationsErrorCode(status: number): AIErrorCode | undefined {
  if (status === 402 || status === 429) return "rate_limit";
  if (status === 413) return "invalid_request";
  if (status === 422) return "invalid_response";
  return undefined;
}

/**
 * Copy of the request sized for Classic: count clamped to the
 * keyless caps, then source/target text trimmed (source first)
 * until the built prompt fits the char limit. The caller's request
 * is never mutated; validation still runs against the original.
 */
function fitRequest(request: GenerationRequest): {
  request: GenerationRequest;
  prompt: BuiltPrompt;
} {
  const normalized = normalizeRequest(request);
  const maxCount =
    normalized.kind === "flashcards"
      ? POLLINATIONS_MAX_FLASHCARD_COUNT
      : POLLINATIONS_MAX_QUESTION_COUNT;
  const fitted: GenerationRequest = {
    ...normalized,
    count: Math.min(normalized.count, maxCount),
  };
  let prompt = buildPrompt(fitted);
  const overBy = () => prompt.system.length + prompt.user.length - POLLINATIONS_MAX_PROMPT_CHARS;
  // Trim the longest free-text fields first (source, essay, tutor /
  // hint / photo texts, summary metadata) until the prompt fits.
  const trimmable: { get: () => string | null | undefined; set: (v: string | null) => void }[] = [
    { get: () => fitted.sourceText, set: (v) => (fitted.sourceText = v) },
    { get: () => fitted.explanationTarget, set: (v) => (fitted.explanationTarget = v) },
    {
      get: () => fitted.essay?.text,
      set: (v) => {
        if (fitted.essay) fitted.essay = { ...fitted.essay, text: v ?? "" };
      },
    },
    {
      get: () => fitted.tutor?.explanation,
      set: (v) => {
        if (fitted.tutor) fitted.tutor = { ...fitted.tutor, explanation: v };
      },
    },
    {
      get: () => fitted.tutor?.questionPrompt,
      set: (v) => {
        if (fitted.tutor) fitted.tutor = { ...fitted.tutor, questionPrompt: v ?? "" };
      },
    },
    {
      get: () => fitted.hint?.questionPrompt,
      set: (v) => {
        if (fitted.hint) fitted.hint = { ...fitted.hint, questionPrompt: v ?? "" };
      },
    },
    {
      get: () => fitted.photo?.transcribedText,
      set: (v) => {
        if (fitted.photo) fitted.photo = { ...fitted.photo, transcribedText: v };
      },
    },
    {
      get: () => fitted.summary?.description,
      set: (v) => {
        if (fitted.summary) fitted.summary = { ...fitted.summary, description: v };
      },
    },
  ];
  for (const field of trimmable) {
    if (overBy() <= 0) break;
    const value = field.get();
    if (!value) continue;
    const trimmed = value.slice(0, Math.max(0, value.length - overBy()));
    field.set(trimmed ? trimmed : null);
    prompt = buildPrompt(fitted);
  }
  return { request: fitted, prompt };
}

function extractText(json: unknown): string {
  const root = json as {
    choices?: { message?: { content?: unknown } }[];
  } | null;
  const content = root?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AIError("invalid_response", "Provider response contained no text.");
  }
  return content.trim();
}

async function callOnce(
  request: GenerationRequest,
  options: ProviderCallOptions,
  model: string,
): Promise<RawAIResponse> {
  const { prompt } = fitRequest(request);
  const { json } = await postJson(
    POLLINATIONS_ENDPOINT,
    {},
    {
      model,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
    },
    { ...options, model },
    { requireApiKey: false, errorCodeForStatus: pollinationsErrorCode },
  );
  return { providerId: "pollinations", model, text: extractText(json) };
}

/**
 * Catalog model names + aliases, in try order. Live 2026-12-22:
 * the catalog name "openai-fast" answered 400 (broken server-side
 * alias mapping) while its alias "openai" worked, so aliases are
 * first-class candidates, not an afterthought.
 */
async function catalogCandidates(options: ProviderCallOptions): Promise<string[]> {
  try {
    const { json } = await getJson(
      POLLINATIONS_MODELS_ENDPOINT,
      { ...options, model: options.model || POLLINATIONS_DEFAULT_MODEL },
      { errorCodeForStatus: pollinationsErrorCode },
    );
    const names: string[] = [];
    if (Array.isArray(json)) {
      for (const entry of json as { name?: unknown; aliases?: unknown }[]) {
        if (Array.isArray(entry?.aliases)) {
          for (const alias of entry.aliases) {
            if (typeof alias === "string" && alias.trim()) names.push(alias.trim());
          }
        }
        if (typeof entry?.name === "string" && entry.name.trim()) names.push(entry.name.trim());
      }
    }
    return [...new Set(names)];
  } catch {
    return [];
  }
}

async function call(
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<RawAIResponse> {
  if (request.photo?.imageDataUrl) {
    // Verified 2026-12-22: the anonymous Classic model is text-only
    // (vision: false). The app offers manual transcription here and
    // vision only through an optional BYOK provider.
    throw new AIError(
      "unavailable",
      "The keyless provider cannot read photos; transcribe the question or use an optional vision provider.",
    );
  }
  const model = options.model.trim() || POLLINATIONS_DEFAULT_MODEL;
  // M4: first call + catalog lookup + alias retries share one
  // total budget (the chain's remaining budget when nested).
  const deadline = operationDeadline(options, options.timeoutMs ?? 90_000);
  const cap = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    return await callOnce(request, attemptOptions(options, deadline, cap), model);
  } catch (error) {
    // Model churn self-heal: a 400/404 usually means the requested
    // model name is gone. Look up the catalog once and retry with
    // its current model when it differs. Rate limits (402/429) and
    // every other failure surface immediately, never retried.
    const status = error instanceof AIError ? error.status : null;
    if (status !== 400 && status !== 404) throw error;
    if (deadline.signal.aborted) throw deadlineError(deadline);
    const candidates = (await catalogCandidates(attemptOptions(options, deadline, 15_000))).filter(
      (name) => name !== model,
    );
    let lastError: unknown = error;
    for (const candidate of candidates.slice(0, 3)) {
      if (deadline.remainingMs() < 1_000) break;
      try {
        return await callOnce(request, attemptOptions(options, deadline, cap), candidate);
      } catch (candidateError) {
        lastError = candidateError;
        if (deadline.signal.aborted) throw deadlineError(deadline);
        const candidateStatus = candidateError instanceof AIError ? candidateError.status : null;
        if (candidateStatus !== 400 && candidateStatus !== 404) throw candidateError;
      }
    }
    throw deadline.expired() ? deadlineError(deadline) : lastError;
  } finally {
    deadline.dispose();
  }
}

export const pollinationsProvider: AIProvider = {
  id: "pollinations",
  displayNameKey: "ai.providerPollinations",
  defaultModel: POLLINATIONS_DEFAULT_MODEL,
  modelPresets: POLLINATIONS_MODEL_PRESETS,
  capabilities: {
    generateQuestions: true,
    generateFlashcards: true,
    explain: true,
    vision: false,
    requiresApiKey: false,
  },
  generate: call,
  async testConnection(options) {
    // A generation would burn one of the ~100 daily replies and the
    // 45s slot; the model catalog proves reachability for free.
    await getOk(POLLINATIONS_MODELS_ENDPOINT, options, {
      errorCodeForStatus: pollinationsErrorCode,
    });
  },
};
