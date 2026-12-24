/**
 * AI provider port (Stage 6, decision D12). Platform-independent: the
 * keyless Pollinations Classic adapter is the default (no API key to
 * paste), Gemini/OpenRouter are optional BYOK adapters, and a future
 * local provider (Stage 11) implements the same interface, so screens
 * and the validation/preview pipeline never change per provider.
 *
 * Adapters return the provider's raw text output; parsing and Zod
 * validation happen in shared code (validation.ts), so every provider
 * passes the same gate. BYOK API keys are passed per call by the app
 * (read from secure storage) and are never stored in this package;
 * keyless providers (capabilities.requiresApiKey false) ignore the
 * key and accept an empty string.
 */
import type { Difficulty, Locale, QuestionType } from "@study-platform/core";

export type GenerationKind =
  | "questions"
  | "flashcards"
  | "explanation"
  // Refinement 1 R1.8-R1.11 study tools, same provider port.
  | "summary"
  | "essay_correction"
  | "tutor"
  | "hint"
  | "photo_solution"
  // Slice 9 own-material ingestion: photo of notes -> faithful text.
  | "material_transcription";

/** R1.8: lesson/module metadata a summary is generated from. */
export interface SummaryContext {
  scope: "lesson" | "module";
  /** Lesson title (lesson scope) or module/topic name (module scope). */
  title: string;
  /** Submodule names inside the module, when known. Sent to provider. */
  submoduleNames?: readonly string[];
  /** Lesson titles inside the module, when known. Sent to provider. */
  lessonTitles?: readonly string[];
  /** Lesson description/metadata text, when present. Sent to provider. */
  description?: string | null;
}

/** R1.9: ENEM essay to correct (whole, one chunk, or chunk notes). */
export interface EssayContext {
  theme?: string | null;
  /** Essay text (or one chunk of it). Sent to provider; local otherwise. */
  text: string;
  /**
   * Chunked correction: when total > 1 and synthesis is false, this
   * call only analyzes part `index` (1-based) of `total`; the final
   * synthesis call carries the chunk notes in `text` instead of the
   * essay itself and returns the full correction.
   */
  part?: { index: number; total: number; synthesis: boolean } | null;
}

/** R1.10 post-answer tutor context (answer already revealed). */
export interface TutorContext {
  mode: "explain_error" | "simple";
  questionPrompt: string;
  /** Answer options for multiple choice; null for other types. */
  options?: readonly string[] | null;
  /** What the student chose, as readable text; null when unknown. */
  chosenAnswer?: string | null;
  /** The correct answer, as readable text (post-answer only). */
  correctAnswer: string;
  /** Existing explanation/gabarito text, when the question has one. */
  explanation?: string | null;
  isCorrect?: boolean | null;
  /**
   * Slice 4 confidence captured with the attempt. "sure" + wrong
   * asks for contrastive feedback (why the confident choice fails
   * vs why the correct one works) — hypercorrection.
   */
  confidence?: "guess" | "sure" | null;
}

/**
 * R1.10 pre-answer Socratic hint context. Deliberately has NO correct
 * answer and NO explanation field: the hint prompt cannot leak what
 * it never receives. The app additionally guards the returned text.
 */
export interface HintContext {
  questionPrompt: string;
  options?: readonly string[] | null;
  /**
   * Slice 4 hint ladder level (1 concept, 2 strategy/first step,
   * 3 parallel example). No level may reveal the answer; the
   * student attempts first, hints escalate, explanation comes
   * only after answering.
   */
  level?: 1 | 2 | 3;
}

/** R1.11 photo question: image (vision) or transcribed text. */
export interface PhotoContext {
  /**
   * User-picked image as a data URL (`data:image/jpeg;base64,...`),
   * sent only to a vision-capable provider on explicit user tap.
   * Null on the manual transcription path.
   */
  imageDataUrl?: string | null;
  /** Text the user typed/pasted (manual path, or user correction). */
  transcribedText?: string | null;
}

/**
 * Module alignment context for questions/flashcards generated to
 * fill a catalog module (2026-12-22 lesson-quality audit: cards
 * were generated from the module name alone, at fixed medium
 * difficulty, with no level — a 9th-grader and an ENEM candidate
 * got near-identical prompts). Curriculum structure only; no
 * student data.
 */
export interface ModuleContext {
  subtopics?: readonly string[];
  /** "fundamental" | "medio" | "concurso" study level. */
  level?: string | null;
  lessonTitles?: readonly string[];
}

/** Structured generation request; screens never assemble raw prompts. */
export interface GenerationRequest {
  kind: GenerationKind;
  /** Subject name (Stage 4 selection or free text). Sent to provider. */
  subjectName: string;
  /** Topic name (Stage 4 selection or free text), when given. */
  topicName?: string | null;
  difficulty: Difficulty;
  /** Requested item count; clamped by clampCount before use. */
  count: number;
  /** Allowed question types (questions kind); empty = all five. */
  questionTypes?: readonly QuestionType[];
  /** Output language for generated content. */
  locale: Locale;
  /** Optional source text the user pasted for grounding. Sent as-is. */
  sourceText?: string | null;
  /**
   * Explanation kind only: the question prompt or topic text to
   * explain. Sent to the provider.
   */
  explanationTarget?: string | null;
  /** Summary kind only (R1.8). */
  summary?: SummaryContext | null;
  /** Essay-correction kind only (R1.9). */
  essay?: EssayContext | null;
  /** Tutor kind only (R1.10, post-answer). */
  tutor?: TutorContext | null;
  /** Hint kind only (R1.10, pre-answer, answer-free by construction). */
  hint?: HintContext | null;
  /** Photo-solution kind only (R1.11). */
  photo?: PhotoContext | null;
  /** Questions/flashcards filling a catalog module. */
  moduleContext?: ModuleContext | null;
  /**
   * Internal repair pass: why the previous batch's distractors
   * failed the quality gate, so the regeneration fixes exactly
   * that. App-written, never student text.
   */
  repairInstruction?: string | null;
}

export const MIN_COUNT = 1;
export const MAX_QUESTION_COUNT = 20;
export const MAX_FLASHCARD_COUNT = 30;

/** Clamp a requested count to the supported range for the kind. */
export function clampCount(kind: GenerationKind, count: number): number {
  if (kind !== "questions" && kind !== "flashcards") return 1;
  const max = kind === "flashcards" ? MAX_FLASHCARD_COUNT : MAX_QUESTION_COUNT;
  if (!Number.isFinite(count)) return MIN_COUNT;
  return Math.min(max, Math.max(MIN_COUNT, Math.trunc(count)));
}

function cappedList(values: readonly string[] | undefined, maxItems: number, maxChars: number) {
  return (values ?? [])
    .map((value) => value.trim().slice(0, maxChars))
    .filter(Boolean)
    .slice(0, maxItems);
}

/** Normalize a request: trimmed names, clamped count, capped texts. */
export function normalizeRequest(request: GenerationRequest): GenerationRequest {
  return {
    ...request,
    subjectName: request.subjectName.trim(),
    topicName: request.topicName?.trim() ? request.topicName.trim() : null,
    count: clampCount(request.kind, request.count),
    questionTypes: request.questionTypes ? [...request.questionTypes] : [],
    sourceText: request.sourceText?.trim() ? request.sourceText.trim().slice(0, 20_000) : null,
    explanationTarget: request.explanationTarget?.trim()
      ? request.explanationTarget.trim().slice(0, 10_000)
      : null,
    summary: request.summary
      ? {
          scope: request.summary.scope,
          title: request.summary.title.trim().slice(0, 500),
          submoduleNames: cappedList(request.summary.submoduleNames, 30, 200),
          lessonTitles: cappedList(request.summary.lessonTitles, 40, 300),
          description: request.summary.description?.trim()
            ? request.summary.description.trim().slice(0, 4000)
            : null,
        }
      : null,
    moduleContext: request.moduleContext
      ? {
          subtopics: cappedList(request.moduleContext.subtopics, 12, 200),
          level: request.moduleContext.level?.trim().slice(0, 40) || null,
          lessonTitles: cappedList(request.moduleContext.lessonTitles, 12, 300),
        }
      : null,
    essay: request.essay
      ? {
          theme: request.essay.theme?.trim() ? request.essay.theme.trim().slice(0, 500) : null,
          text: request.essay.text.trim().slice(0, 60_000),
          part: request.essay.part ?? null,
        }
      : null,
    tutor: request.tutor
      ? {
          mode: request.tutor.mode,
          questionPrompt: request.tutor.questionPrompt.trim().slice(0, 10_000),
          options: request.tutor.options ? cappedList(request.tutor.options, 10, 2000) : null,
          chosenAnswer: request.tutor.chosenAnswer?.trim()
            ? request.tutor.chosenAnswer.trim().slice(0, 4000)
            : null,
          correctAnswer: request.tutor.correctAnswer.trim().slice(0, 4000),
          explanation: request.tutor.explanation?.trim()
            ? request.tutor.explanation.trim().slice(0, 10_000)
            : null,
          isCorrect: request.tutor.isCorrect ?? null,
          confidence: request.tutor.confidence ?? null,
        }
      : null,
    hint: request.hint
      ? {
          questionPrompt: request.hint.questionPrompt.trim().slice(0, 10_000),
          options: request.hint.options ? cappedList(request.hint.options, 10, 2000) : null,
          level: request.hint.level === 2 || request.hint.level === 3 ? request.hint.level : 1,
        }
      : null,
    repairInstruction: request.repairInstruction?.trim()
      ? request.repairInstruction.trim().slice(0, 4000)
      : null,
    photo: request.photo
      ? {
          // ~6 MB of base64; the app downscales before sending.
          imageDataUrl:
            request.photo.imageDataUrl && request.photo.imageDataUrl.length <= 8_000_000
              ? request.photo.imageDataUrl
              : null,
          transcribedText: request.photo.transcribedText?.trim()
            ? request.photo.transcribedText.trim().slice(0, 10_000)
            : null,
        }
      : null,
  };
}

/** Minimal fetch surface adapters need; the real `fetch` satisfies it. */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    /** Request body; omitted for bodyless calls (e.g. GET /models). */
    body?: string | undefined;
    signal?: AbortSignal | undefined;
  },
) => Promise<FetchResponseLike>;

export interface ProviderCallOptions {
  /**
   * User's own key (BYOK), read from secure storage by the app.
   * Empty string for keyless providers (requiresApiKey false).
   */
  apiKey: string;
  /** Model id chosen by the user (preset or free text); empty = provider default where supported. */
  model: string;
  /** Injected fetch (tests pass fixtures; app passes global fetch). */
  fetchFn?: FetchLike | undefined;
  /** Caller cancellation (user tapped cancel). */
  signal?: AbortSignal | undefined;
  /** Per-call timeout; default DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number | undefined;
  /**
   * Pre-APK M4: TOTAL wall-clock budget for the whole operation
   * across queue wait + every provider/alias attempt. Expiry is a
   * typed `timeout`; caller-signal abort is `cancelled`.
   */
  totalTimeoutMs?: number | undefined;
  /** Internal: operation deadline set by attemptOptions (M4). */
  deadline?: import("@study-platform/core").Deadline | undefined;
  /**
   * Optional validation gate run on raw text inside resilient
   * providers (keyless chain): throwing AIError invalid_response
   * makes the chain fall through to the next provider. BYOK
   * adapters ignore it; validation still runs in shared code.
   */
  validateText?: ((text: string) => void) | undefined;
  /** Keyless chain progress for honest UI states (queued/busy/...). */
  onKeylessStatus?: ((status: { providerId: string; phase: string }) => void) | undefined;
}

export const DEFAULT_TIMEOUT_MS = 60_000;

export interface RawAIResponse {
  providerId: string;
  model: string;
  /** Raw model output text (expected to be JSON; validated later). */
  text: string;
}

export interface ProviderCapabilities {
  generateQuestions: boolean;
  generateFlashcards: boolean;
  explain: boolean;
  /**
   * True when the provider can receive an image (R1.11 photo
   * question). Model-dependent for BYOK providers; the keyless
   * Classic model is text-only (verified 2026-12-22, vision: false).
   */
  vision: boolean;
  /** True when the provider needs a user API key (BYOK); false = keyless. */
  requiresApiKey: boolean;
}

export interface AIProvider {
  id: string;
  /** i18n key for the display name; UI localizes it. */
  displayNameKey: string;
  defaultModel: string;
  /** Suggested model ids; the user may type any other id. */
  modelPresets: readonly string[];
  capabilities: ProviderCapabilities;
  /**
   * Generate raw output for a request. Throws AIError (typed) on any
   * failure. No automatic retries: rate limits surface to the user.
   */
  generate(request: GenerationRequest, options: ProviderCallOptions): Promise<RawAIResponse>;
  /**
   * Cheap call proving the provider (and key/model, for BYOK) works,
   * without burning a generation where avoidable. Throws AIError.
   */
  testConnection(options: ProviderCallOptions): Promise<void>;
}
