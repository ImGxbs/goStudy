/**
 * Gemini adapter (Stage 6, BYOK). POST generateContent with the key in
 * the x-goog-api-key header (never in the URL), structured output via
 * generationConfig.responseMimeType + responseJsonSchema. The model
 * is user-configurable; the default favors the free tier.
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
import { buildPrompt, jsonSchemaFor } from "./prompts";

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_MODEL_PRESETS: readonly string[] = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
];

function endpoint(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

function extractText(json: unknown): string {
  const root = json as {
    candidates?: { content?: { parts?: { text?: unknown }[] } }[];
    promptFeedback?: { blockReason?: unknown };
  } | null;
  const parts = root?.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
  if (!text) {
    throw new AIError(
      "invalid_response",
      root?.promptFeedback?.blockReason
        ? "The provider blocked this request."
        : "Provider response contained no text.",
    );
  }
  return text;
}

async function call(
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<RawAIResponse> {
  const normalized = normalizeRequest(request);
  const prompt = buildPrompt(normalized);
  const parts: Record<string, unknown>[] = [{ text: prompt.user }];
  const image = normalized.photo?.imageDataUrl;
  if (image) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(image);
    if (!match) throw new AIError("invalid_request", "Photo image was not a valid data URL.");
    parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
  }
  const { json } = await postJson(
    endpoint(options.model.trim()),
    { "x-goog-api-key": options.apiKey.trim() },
    {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchemaFor(normalized.kind, false),
        temperature: 0.7,
      },
    },
    options,
  );
  return { providerId: "gemini", model: options.model.trim(), text: extractText(json) };
}

export const geminiProvider: AIProvider = {
  id: "gemini",
  displayNameKey: "ai.providerGemini",
  defaultModel: GEMINI_DEFAULT_MODEL,
  modelPresets: GEMINI_MODEL_PRESETS,
  capabilities: {
    generateQuestions: true,
    generateFlashcards: true,
    explain: true,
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
