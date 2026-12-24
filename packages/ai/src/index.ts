/**
 * Online AI (Stage 6, decision D12): provider port, the keyless
 * Pollinations Classic adapter (default, no API key), optional Gemini
 * and OpenRouter BYOK adapters, prompt builders, and shared
 * structured-output validation. Platform-independent (fetch is
 * injected); the app owns secure key storage and all UI. A future
 * local provider (Stage 11) implements the same AIProvider port.
 */
import { AIError } from "./errors";
import { geminiProvider } from "./gemini";
import { openRouterProvider } from "./openrouter";
import { keylessChainProvider } from "./keyless-chain";
import type { AIProvider, GenerationRequest, ProviderCallOptions } from "./port";
import {
  validateEssayChunkNotes,
  validateEssayCorrection,
  validateExplanation,
  validateFlashcards,
  validateHint,
  validateMaterialTranscription,
  validatePhotoSolution,
  validateQuestions,
  validateSummary,
  validateTutor,
  type BatchResult,
  type EssayChunkNotes,
  type ExplanationDraft,
  type FlashcardDraft,
  type HintDraft,
  type MaterialTranscriptionDraft,
  type PhotoSolutionDraft,
  type QuestionDraft,
  type SummaryDraft,
} from "./validation";
import type { EssayCorrection } from "@study-platform/core";

export * from "./distractors";
export * from "./errors";
export * from "./essay";
export * from "./port";
export * from "./prompts";
export * from "./validation";
export { geminiProvider, GEMINI_DEFAULT_MODEL, GEMINI_MODEL_PRESETS } from "./gemini";
export {
  keylessChainProvider,
  resetKeylessChainState,
  KILO_ENDPOINT,
  KILO_DEFAULT_MODEL,
  KILO_VISION_MODEL,
  OVH_ENDPOINT,
  OVH_DEFAULT_MODEL,
  KEYLESS_TOTAL_DEADLINE_MS,
  type KeylessPhase,
  type KeylessStatus,
} from "./keyless-chain";
export {
  pollinationsProvider,
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_MODEL_PRESETS,
  POLLINATIONS_MAX_QUESTION_COUNT,
  POLLINATIONS_MAX_FLASHCARD_COUNT,
  POLLINATIONS_MAX_PROMPT_CHARS,
  POLLINATIONS_ENDPOINT,
  POLLINATIONS_MODELS_ENDPOINT,
} from "./pollinations";
export {
  openRouterProvider,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_MODEL_PRESETS,
} from "./openrouter";

/** Registry of shipped providers, keyless default first; adding one = adapter + entry here. */
export const AI_PROVIDERS: readonly AIProvider[] = [
  keylessChainProvider,
  geminiProvider,
  openRouterProvider,
];

export function getProvider(id: string): AIProvider | null {
  return AI_PROVIDERS.find((provider) => provider.id === id) ?? null;
}

/** Attach the validation gate so resilient providers can fall through. */
function withValidation(
  options: ProviderCallOptions,
  validate: (text: string) => unknown,
): ProviderCallOptions {
  return { ...options, validateText: (text) => void validate(text) };
}

export interface GenerationOutcome<T> {
  providerId: string;
  model: string;
  result: T;
}

/**
 * Generate + validate questions; invalid items reported, not thrown.
 *
 * Distractor repair (2026-12-23): when the quality gate rejects
 * items as `weak_distractors` and the batch came up short, ONE
 * regeneration runs through the same provider chain with the
 * failure reasons spelled out, and its valid items top the batch
 * up (deduped by stem). A batch with zero valid items makes the
 * keyless chain fall through to the next provider instead of
 * accepting obvious questions. Repair failure keeps the original
 * partial batch — honest shortfall over obvious filler.
 */
export async function generateQuestions(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<BatchResult<QuestionDraft>>> {
  const gate = (text: string) => {
    const result = validateQuestions(text, request);
    if (result.valid.length === 0) {
      throw new AIError(
        "invalid_response",
        `No usable questions in provider output (${result.invalid.map((item) => item.reason).join(", ") || "empty"}).`,
      );
    }
    return result;
  };
  const raw = await provider.generate(
    { ...request, kind: "questions" },
    withValidation(options, gate),
  );
  const result = validateQuestions(raw.text, request);
  const weak = result.invalid.filter((item) => item.reason === "weak_distractors");
  const wanted = Math.max(1, Math.trunc(request.count) || 1);
  if (weak.length === 0 || result.valid.length >= wanted) {
    return { providerId: raw.providerId, model: raw.model, result };
  }
  try {
    const repairRequest: GenerationRequest = {
      ...request,
      kind: "questions",
      count: Math.min(wanted - result.valid.length, weak.length),
      repairInstruction:
        `REPAIR PASS: your previous multiple-choice items were rejected by a distractor quality gate (${weak.map((item) => item.detail).join("; ")}). ` +
        "Create NEW questions on the same subject/topic whose wrong alternatives are each a named common student error with distractorNotes, similar length/format/precision to the correct option, no all/none-of-the-above, correct option not the longest or only qualified one.",
    };
    const repairRaw = await provider.generate(
      repairRequest,
      withValidation(options, (text) => validateQuestions(text, repairRequest)),
    );
    const repair = validateQuestions(repairRaw.text, repairRequest);
    const seen = new Set(result.valid.map((draft) => draft.prompt.toLowerCase().trim()));
    const fresh = repair.valid.filter((draft) => !seen.has(draft.prompt.toLowerCase().trim()));
    return {
      providerId: repairRaw.providerId,
      model: repairRaw.model,
      result: {
        valid: [...result.valid, ...fresh].slice(0, wanted),
        invalid: result.invalid,
      },
    };
  } catch {
    return { providerId: raw.providerId, model: raw.model, result };
  }
}

/** Generate + validate flashcards; invalid items reported, not thrown. */
export async function generateFlashcards(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<BatchResult<FlashcardDraft>>> {
  const raw = await provider.generate(
    { ...request, kind: "flashcards" },
    withValidation(options, (text) => validateFlashcards(text)),
  );
  return { providerId: raw.providerId, model: raw.model, result: validateFlashcards(raw.text) };
}

/** Generate + validate one explanation. */
export async function generateExplanation(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<ExplanationDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "explanation" },
    withValidation(options, (text) => validateExplanation(text)),
  );
  return { providerId: raw.providerId, model: raw.model, result: validateExplanation(raw.text) };
}

export { AIError };

/** Generate + validate an R1.8 lesson/module summary. */
export async function generateSummary(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<SummaryDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "summary" },
    withValidation(options, (text) => validateSummary(text)),
  );
  return { providerId: raw.providerId, model: raw.model, result: validateSummary(raw.text) };
}

/**
 * Generate + validate an R1.9 essay correction. When the request is
 * one chunk of a chunked correction (part set, not synthesis), the
 * result is chunk notes instead; callers narrow on the request.
 */
export async function generateEssayCorrection(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<EssayCorrection>> {
  const raw = await provider.generate(
    { ...request, kind: "essay_correction" },
    withValidation(options, (text) => validateEssayCorrection(text)),
  );
  return {
    providerId: raw.providerId,
    model: raw.model,
    result: validateEssayCorrection(raw.text),
  };
}

/** Generate + validate chunk notes for a chunked essay correction. */
export async function generateEssayChunkNotes(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<EssayChunkNotes>> {
  const raw = await provider.generate(
    { ...request, kind: "essay_correction" },
    withValidation(options, (text) => validateEssayChunkNotes(text)),
  );
  return {
    providerId: raw.providerId,
    model: raw.model,
    result: validateEssayChunkNotes(raw.text),
  };
}

/** Generate + validate an R1.10 post-answer tutor explanation. */
export async function generateTutorExplanation(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<ExplanationDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "tutor" },
    withValidation(options, (text) => validateTutor(text)),
  );
  return { providerId: raw.providerId, model: raw.model, result: validateTutor(raw.text) };
}

/** Generate + validate an R1.10 pre-answer Socratic hint. */
export async function generateHint(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<HintDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "hint" },
    withValidation(options, (text) => validateHint(text)),
  );
  return { providerId: raw.providerId, model: raw.model, result: validateHint(raw.text) };
}

/** Generate + validate an R1.11 photo/transcription solution. */
export async function generatePhotoSolution(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<PhotoSolutionDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "photo_solution" },
    withValidation(options, (text) => validatePhotoSolution(text)),
  );
  return {
    providerId: raw.providerId,
    model: raw.model,
    result: validatePhotoSolution(raw.text),
  };
}

/** Generate + validate a Slice 9 own-material photo transcription. */
export async function generateMaterialTranscription(
  provider: AIProvider,
  request: GenerationRequest,
  options: ProviderCallOptions,
): Promise<GenerationOutcome<MaterialTranscriptionDraft>> {
  const raw = await provider.generate(
    { ...request, kind: "material_transcription" },
    withValidation(options, (text) => validateMaterialTranscription(text)),
  );
  return {
    providerId: raw.providerId,
    model: raw.model,
    result: validateMaterialTranscription(raw.text),
  };
}
