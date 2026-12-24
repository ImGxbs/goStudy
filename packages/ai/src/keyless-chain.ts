/**
 * Resilient free keyless AI chain (Stage 11 replacement, Gabriel
 * 2026-12-22: local AI cancelled — too demanding on the phone — in
 * favor of free keyless AI). No API key, no account, no embedded
 * secret, no server/proxy: the app talks HTTPS directly to
 * documented anonymous tiers, in order, until one answers with
 * output that passes the shared validation gate.
 *
 * Chain (live-verified 2026-12-22, see docs/KEYLESS-AI-NOTES.md):
 *  1. Kilo Gateway `kilo-auto/free` — documented unauthenticated
 *     free models, ~100-200 req/hour/IP. Best pt-BR JSON quality
 *     and quota of the keyless set. Honest caveat: Kilo warns free
 *     routing may log prompts / train on them; study prompts carry
 *     no personal data by design, and Settings says so.
 *  2. OVHcloud AI Endpoints anonymous — documented 2 req/min/IP/
 *     model, EU-hosted, no training. Popular models are often
 *     saturated (429) and anonymous replies cap ~500 tokens, so it
 *     is a fallback, not the primary.
 *  3. Pollinations Classic — 1 req/45s, 100/day/IP. Last resort;
 *     its catalog model name was broken server-side (400) while the
 *     `openai` alias worked, so the adapter tries catalog aliases.
 *
 * Resilience rules: one keyless call at a time (queue), total
 * deadline across attempts, per-provider cooldown after a rate
 * limit (Retry-After honored, never a retry storm), validation
 * failure falls through to the next provider, identical requests
 * served from a small session cache. BYOK Gemini/OpenRouter remain
 * optional advanced providers, untouched by this chain.
 */
import { AIError } from "./errors";
import { attemptOptions, deadlineError, getOk, operationDeadline, postJson } from "./http";
import type { Deadline } from "@study-platform/core";
import { pollinationsProvider } from "./pollinations";
import {
  normalizeRequest,
  type AIProvider,
  type GenerationRequest,
  type ProviderCallOptions,
  type RawAIResponse,
} from "./port";
import { buildPrompt } from "./prompts";

export const KILO_ENDPOINT = "https://ai-gateway.kilo.ai/api/v1/chat/completions";
export const KILO_MODELS_ENDPOINT = "https://ai-gateway.kilo.ai/api/v1/models";
export const KILO_DEFAULT_MODEL = "kilo-auto/free";
export const KILO_VISION_MODEL = "nvidia/nemotron-3.5-super-vl:free";

export const OVH_ENDPOINT = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions";
export const OVH_MODELS_ENDPOINT = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models";
export const OVH_DEFAULT_MODEL = "Mistral-Small-3.2-24B-Instruct-2506";

/** Total wall-clock budget for one keyless generation, all attempts. */
export const KEYLESS_TOTAL_DEADLINE_MS = 150_000;
const PER_ATTEMPT_TIMEOUT_MS = 60_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const CACHE_CAP = 50;

export type KeylessPhase = "queued" | "trying" | "provider_busy" | "fallback" | "done";
export interface KeylessStatus {
  providerId: string;
  phase: KeylessPhase;
}

function extractText(json: unknown): string {
  const root = json as {
    choices?: { message?: { content?: unknown } }[];
    error?: { message?: unknown };
  } | null;
  const content = root?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AIError("invalid_response", "Provider response contained no text.");
  }
  return content.trim();
}

function userContent(request: GenerationRequest, user: string): unknown {
  const image = request.photo?.imageDataUrl;
  if (!image) return user;
  return [
    { type: "text", text: user },
    { type: "image_url", image_url: { url: image } },
  ];
}

async function kiloCall(
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<RawAIResponse> {
  const normalized = normalizeRequest(request);
  const prompt = buildPrompt(normalized);
  const model = normalized.photo?.imageDataUrl ? KILO_VISION_MODEL : KILO_DEFAULT_MODEL;
  const { json } = await postJson(
    KILO_ENDPOINT,
    {},
    {
      model,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: userContent(normalized, prompt.user) },
      ],
      temperature: 0.7,
    },
    { ...options, model },
    { requireApiKey: false },
  );
  const routed = (json as { model?: unknown } | null)?.model;
  return {
    providerId: "kilo",
    model: typeof routed === "string" && routed ? routed : model,
    text: extractText(json),
  };
}

async function ovhCall(
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<RawAIResponse> {
  if (request.photo?.imageDataUrl) {
    throw new AIError("unavailable", "OVH anonymous fallback is text-only in this chain.");
  }
  const normalized = normalizeRequest(request);
  const prompt = buildPrompt(normalized);
  const { json } = await postJson(
    OVH_ENDPOINT,
    {},
    {
      model: OVH_DEFAULT_MODEL,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
      temperature: 0.7,
      max_tokens: 2500,
    },
    { ...options, model: OVH_DEFAULT_MODEL },
    { requireApiKey: false },
  );
  return { providerId: "ovh", model: OVH_DEFAULT_MODEL, text: extractText(json) };
}

interface ChainLink {
  id: string;
  call: (request: GenerationRequest, options: ProviderCallOptions) => Promise<RawAIResponse>;
}

const LINKS: readonly ChainLink[] = [
  { id: "kilo", call: kiloCall },
  { id: "ovh", call: ovhCall },
  { id: "pollinations", call: (r, o) => pollinationsProvider.generate(r, o) },
];

/* Session state: queue, cooldowns, cache. Device-local, never exported. */
let queueTail: Promise<unknown> = Promise.resolve();
const cooldownUntil = new Map<string, number>();
const cache = new Map<string, RawAIResponse>();

/** Test hook: clear queue/cooldown/cache between unit tests. */
export function resetKeylessChainState(): void {
  queueTail = Promise.resolve();
  cooldownUntil.clear();
  cache.clear();
}

function cacheKey(request: GenerationRequest): string {
  const normalized = normalizeRequest(request);
  // Photos are never cached (image bytes, one-off by nature).
  if (normalized.photo?.imageDataUrl) return "";
  return JSON.stringify(normalized);
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof AIError)) return true;
  return error.code !== "cancelled" && error.code !== "invalid_request";
}

async function runChain(
  request: GenerationRequest,
  options: ProviderCallOptions,
  deadline: Deadline,
): Promise<RawAIResponse> {
  const key = cacheKey(request);
  if (key) {
    const hit = cache.get(key);
    if (hit) return hit;
  }
  let lastError: unknown = new AIError("unavailable", "No keyless provider available.");
  let attempted = 0;
  for (const link of LINKS) {
    if (deadline.signal.aborted) throw deadlineError(deadline);
    if (deadline.remainingMs() <= 0) break;
    if ((cooldownUntil.get(link.id) ?? 0) > Date.now()) {
      options.onKeylessStatus?.({ providerId: link.id, phase: "provider_busy" });
      continue;
    }
    attempted += 1;
    options.onKeylessStatus?.({
      providerId: link.id,
      phase: attempted === 1 ? "trying" : "fallback",
    });
    try {
      const raw = await link.call(
        request,
        attemptOptions(options, deadline, PER_ATTEMPT_TIMEOUT_MS),
      );
      // Validation gate inside the chain: output that fails the
      // shared schema falls through to the next provider instead
      // of surfacing as a dead end.
      options.validateText?.(raw.text);
      if (key) {
        cache.set(key, raw);
        if (cache.size > CACHE_CAP) cache.delete(cache.keys().next().value as string);
      }
      options.onKeylessStatus?.({ providerId: link.id, phase: "done" });
      return raw;
    } catch (error) {
      lastError = error;
      if (deadline.signal.aborted) throw deadlineError(deadline);
      if (!isRetryable(error)) throw error;
      if (error instanceof AIError && error.code === "rate_limit") {
        const waitMs = (error.retryAfterSeconds ?? DEFAULT_COOLDOWN_MS / 1000) * 1000;
        cooldownUntil.set(link.id, Date.now() + Math.min(waitMs, 15 * 60_000));
        options.onKeylessStatus?.({ providerId: link.id, phase: "provider_busy" });
      }
    }
  }
  if (deadline.expired()) throw deadlineError(deadline);
  if (attempted === 0) {
    // Every provider cooling down: honest busy, with the soonest wait.
    const soonest = Math.min(...LINKS.map((l) => cooldownUntil.get(l.id) ?? Date.now()));
    throw new AIError("rate_limit", "Free keyless providers are busy right now.", {
      retryAfterSeconds: Math.max(1, Math.ceil((soonest - Date.now()) / 1000)),
    });
  }
  throw lastError;
}

/**
 * The keyless default provider. Keeps the historical id
 * "pollinations" so saved settings/profiles keep working; the
 * display name and provenance report the actual chain link used.
 */
export const keylessChainProvider: AIProvider = {
  id: "pollinations",
  displayNameKey: "ai.providerPollinations",
  defaultModel: KILO_DEFAULT_MODEL,
  modelPresets: [KILO_DEFAULT_MODEL],
  capabilities: {
    generateQuestions: true,
    generateFlashcards: true,
    explain: true,
    // Kilo free VL model attempt; on failure the chain surfaces an
    // honest error and the transcription path remains available.
    vision: true,
    requiresApiKey: false,
  },
  generate(request, options) {
    options.onKeylessStatus?.({ providerId: "kilo", phase: "queued" });
    // M4: the total budget starts NOW, queue wait included — a
    // generation queued behind another 150s generation must not
    // silently become a 300s wait. Expiry/cancel while queued
    // rejects without ever calling a provider.
    const deadline = operationDeadline(options, options.timeoutMs ?? KEYLESS_TOTAL_DEADLINE_MS);
    const run = queueTail.then(async () => {
      try {
        if (deadline.signal.aborted) throw deadlineError(deadline);
        return await runChain(request, options, deadline);
      } finally {
        deadline.dispose();
      }
    });
    queueTail = run.catch(() => undefined);
    return run;
  },
  async testConnection(options) {
    // Catalog reachability only; never burns a generation slot.
    // M4: all three probes share one 30s total budget.
    const deadline = operationDeadline(options, 30_000);
    try {
      let lastError: unknown;
      for (const url of [KILO_MODELS_ENDPOINT, OVH_MODELS_ENDPOINT]) {
        if (deadline.remainingMs() < 1_000) break;
        try {
          await getOk(url, attemptOptions(options, deadline, 15_000), {});
          return;
        } catch (error) {
          if (deadline.reason() === "parent") throw deadlineError(deadline);
          lastError = error;
        }
      }
      await pollinationsProvider
        .testConnection(attemptOptions(options, deadline, 15_000))
        .catch(() => {
          throw deadline.expired() ? deadlineError(deadline) : lastError;
        });
    } finally {
      deadline.dispose();
    }
  },
};
