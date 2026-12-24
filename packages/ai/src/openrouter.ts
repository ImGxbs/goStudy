/**
 * OpenRouter adapter (Stage 6, BYOK). POST chat/completions with a
 * Bearer key, strict JSON-schema structured output, and
 * provider.require_parameters so only models that truly support the
 * schema are routed to. Default model is the free router, which
 * filters to free models supporting structured outputs.
 */
import { AIError } from "./errors";
import { postJson } from "./http";
import {
  normalizeRequest,
  type AIProvider,
  type GenerationRequest,
  type ProviderCallOptions,
  type RawAIResponse,
} from "./port";
import { buildPrompt, jsonSchemaFor, schemaNameFor } from "./prompts";

export const OPENROUTER_DEFAULT_MODEL = "openrouter/free";
export const OPENROUTER_MODEL_PRESETS: readonly string[] = ["openrouter/free"];

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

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

async function call(
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<RawAIResponse> {
  const normalized = normalizeRequest(request);
  const prompt = buildPrompt(normalized);
  const image = normalized.photo?.imageDataUrl;
  const userContent = image
    ? [
        { type: "text", text: prompt.user },
        { type: "image_url", image_url: { url: image } },
      ]
    : prompt.user;
  const { json } = await postJson(
    ENDPOINT,
    {
      authorization: `Bearer ${options.apiKey.trim()}`,
      // Attribution headers OpenRouter asks apps to send; no user data.
      "x-title": "Study Platform",
    },
    {
      model: options.model.trim(),
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: userContent },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: schemaNameFor(normalized.kind),
          strict: true,
          schema: jsonSchemaFor(normalized.kind, true),
        },
      },
      provider: { require_parameters: true },
      temperature: 0.7,
    },
    options,
  );
  return { providerId: "openrouter", model: options.model.trim(), text: extractText(json) };
}

export const openRouterProvider: AIProvider = {
  id: "openrouter",
  displayNameKey: "ai.providerOpenRouter",
  defaultModel: OPENROUTER_DEFAULT_MODEL,
  modelPresets: OPENROUTER_MODEL_PRESETS,
  capabilities: {
    generateQuestions: true,
    generateFlashcards: true,
    explain: true,
    // Model-dependent: the free router may land on a text-only
    // model, in which case the provider error surfaces honestly.
    vision: true,
    requiresApiKey: true,
  },
  generate: call,
  async testConnection(options) {
    await call(
      {
        kind: "explanation",
        subjectName: "connection test",
        difficulty: "easy",
        count: 1,
        locale: "en-US",
        explanationTarget: "Reply with a one-sentence explanation of the word study.",
      },
      options,
    );
  },
};
