/**
 * Shared parse + Zod validation of provider output (Stage 6). Every
 * provider (online today, local in Stage 11) passes this same gate.
 * Invalid items are rejected individually with a reason code; a
 * partially valid batch still offers its valid items in preview.
 * Nothing here saves anything — preview/confirmation is mandatory.
 */
import { z } from "zod";

import {
  DifficultySchema,
  ESSAY_COMPETENCY_IDS,
  EssayCorrectionSchema,
  EssayPayloadSchema,
  FillBlankPayloadSchema,
  MatchingPayloadSchema,
  MultipleChoicePayloadSchema,
  QuestionTypeSchema,
  TrueFalsePayloadSchema,
  normalizeSearchText,
  type Difficulty,
  type EssayCorrection,
  type QuestionPayload,
  type QuestionType,
} from "@study-platform/core";

import {
  balanceCorrectPosition,
  scoreDistractorQuality,
  type DistractorQuality,
} from "./distractors";
import { AIError } from "./errors";
import { snapCompetencyScore } from "./essay";
import { normalizeRequest, type GenerationRequest } from "./port";
import { ALL_QUESTION_TYPES } from "./prompts";

/** Why an item was rejected; the UI localizes these codes. */
export type InvalidReasonCode =
  | "not_an_object"
  | "missing_prompt"
  | "missing_explanation"
  | "unknown_type"
  | "type_not_requested"
  | "invalid_payload"
  | "missing_front"
  | "missing_back"
  | "duplicate_in_batch"
  /** MC option set failed the distractor quality gate (obvious by format). */
  | "weak_distractors";

export interface InvalidItem {
  /** Index in the provider's items array. */
  index: number;
  reason: InvalidReasonCode;
  /** Short technical detail (English, for logs/tests; UI localizes). */
  detail: string;
}

/** A validated question ready for preview/edit, then save. */
export interface QuestionDraft {
  type: QuestionType;
  prompt: string;
  explanation: string;
  difficulty: Difficulty;
  payload: QuestionPayload;
  /** MC only: distractor quality gate result that let this draft in. */
  distractorQuality?: DistractorQuality;
}

export interface FlashcardDraft {
  front: string;
  back: string;
}

export interface ExplanationDraft {
  explanation: string;
  keyPoints: string[];
}

export interface BatchResult<T> {
  valid: T[];
  invalid: InvalidItem[];
}

/**
 * Extract the JSON object from raw model text. Structured-output
 * modes return pure JSON; this also tolerates markdown fences or a
 * short preamble from weaker models. Throws AIError
 * invalid_response when no JSON object can be found/parsed.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // Repair pass for weaker keyless models: trailing commas and
      // raw control characters inside strings are the common faults.
      try {
        const repaired = candidate
          .replace(/,\s*([}\]])/g, "$1")
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001f]/g, (ch) => (ch === "\n" || ch === "\t" ? " " : ""));
        return JSON.parse(repaired) as unknown;
      } catch {
        // try the next candidate shape
      }
    }
  }
  throw new AIError("invalid_response", "Provider output did not contain valid JSON.");
}

function itemsArray(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === "object" && parsed !== null) {
    const items = (parsed as Record<string, unknown>).items;
    if (Array.isArray(items)) return items;
  }
  throw new AIError("invalid_response", "Provider output had no items array.");
}

const RawQuestionItemSchema = z.object({
  type: z.string(),
  prompt: z.string().optional(),
  explanation: z.string().optional(),
  difficulty: z.string().optional(),
  options: z.array(z.string()).nullish(),
  correctIndex: z.number().nullish(),
  distractorNotes: z
    .array(
      z.object({
        optionIndex: z.number(),
        errorType: z.string(),
        rationale: z.string(),
      }),
    )
    .nullish(),
  correct: z.boolean().nullish(),
  expectedAnswer: z.string().nullish(),
  rubric: z.string().nullish(),
  pairs: z.array(z.object({ left: z.string(), right: z.string() })).nullish(),
  text: z.string().nullish(),
  answers: z.array(z.array(z.string())).nullish(),
});

function payloadFor(
  type: QuestionType,
  raw: z.infer<typeof RawQuestionItemSchema>,
): QuestionPayload {
  switch (type) {
    case "multiple_choice": {
      // Keep only well-formed notes; a typo'd errorType costs gate
      // points (unnamed distractor), not the whole question.
      const notes = (raw.distractorNotes ?? []).filter(
        (note) =>
          Number.isInteger(note.optionIndex) &&
          note.rationale.trim().length > 0 &&
          [
            "sign_error",
            "unit_mismatch",
            "magnitude_error",
            "concept_confusion",
            "partial_truth",
            "keyword_echo",
            "absolute_term",
            "negation_missed",
            "incomplete_step",
            "inverse_operation",
            "formula_misuse",
          ].includes(note.errorType),
      );
      return MultipleChoicePayloadSchema.parse({
        options: raw.options ?? [],
        correctIndex: raw.correctIndex ?? -1,
        ...(notes.length > 0 ? { distractorNotes: notes } : {}),
      });
    }
    case "true_false":
      return TrueFalsePayloadSchema.parse({ correct: raw.correct });
    case "essay":
      return EssayPayloadSchema.parse({
        expectedAnswer: raw.expectedAnswer ?? "",
        rubric: raw.rubric?.trim() ? raw.rubric : null,
      });
    case "matching":
      return MatchingPayloadSchema.parse({ pairs: raw.pairs ?? [] });
    case "fill_blank":
      return FillBlankPayloadSchema.parse({ text: raw.text ?? "", answers: raw.answers ?? [] });
  }
}

/**
 * Validate a questions batch against the request and the core
 * learning schemas (payload rules are exactly Stage 5's). Duplicate
 * prompts inside the batch (normalized) are rejected; duplicates
 * against the existing bank are flagged separately in preview via
 * findDuplicateIndexes.
 */
export function validateQuestions(
  text: string,
  rawRequest: GenerationRequest,
): BatchResult<QuestionDraft> {
  const request = normalizeRequest(rawRequest);
  const allowed: readonly QuestionType[] =
    request.questionTypes && request.questionTypes.length > 0
      ? request.questionTypes
      : ALL_QUESTION_TYPES;
  const items = itemsArray(extractJson(text));
  const valid: QuestionDraft[] = [];
  const invalid: InvalidItem[] = [];
  const seenPrompts = new Set<string>();

  items.forEach((item, index) => {
    const parsed = RawQuestionItemSchema.safeParse(item);
    if (!parsed.success) {
      invalid.push({ index, reason: "not_an_object", detail: "item is not a question object" });
      return;
    }
    const raw = parsed.data;
    const typeResult = QuestionTypeSchema.safeParse(raw.type);
    if (!typeResult.success) {
      invalid.push({ index, reason: "unknown_type", detail: `unknown type "${raw.type}"` });
      return;
    }
    const type = typeResult.data;
    if (!allowed.includes(type)) {
      invalid.push({ index, reason: "type_not_requested", detail: `type ${type} not requested` });
      return;
    }
    const prompt = raw.prompt?.trim() ?? "";
    if (!prompt) {
      invalid.push({ index, reason: "missing_prompt", detail: "empty prompt" });
      return;
    }
    let explanation = raw.explanation?.trim() ?? "";
    if (!explanation) {
      invalid.push({ index, reason: "missing_explanation", detail: "empty explanation" });
      return;
    }
    // Core limits + leak/figure gates (audit 2026-12-24): an
    // over-limit prompt/explanation used to throw at save time
    // instead of rejecting the item; an answer stated in the
    // prompt leaks pre-attempt; a figure reference with no
    // renderable image (AI cannot supply one) is unanswerable.
    if (prompt.length > 10_000 || explanation.length > 19_000) {
      invalid.push({
        index,
        reason: "invalid_payload",
        detail: "prompt/explanation over core limit",
      });
      return;
    }
    if (
      /(gabarito|resposta correta|alternativa correta|correct answer)\s*[:-]?\s*[a-e]\b/i.test(
        prompt,
      ) ||
      /\bhttp:\/\/[^\s<>"')\]]+\.(?:png|jpe?g|gif|webp|bmp|svg)\b/i.test(prompt) ||
      /\bhttps?:\/\/[^\s<>"')\]]+\.svg\b/i.test(prompt)
    ) {
      invalid.push({
        index,
        reason: "invalid_payload",
        detail: "answer leak or broken figure in prompt",
      });
      return;
    }
    if (
      /\b(figura|imagem|gr[aá]fico|charge|tirinha|mapa)\s+(abaixo|acima|ao lado|a seguir)\b|conforme\s+(a\s+)?(figura|imagem|gr[aá]fico)\b|observe\s+(a\s+)?(figura|imagem|gr[aá]fico|charge|tirinha)\b/i.test(
        prompt,
      ) &&
      !/https:\/\/[^\s"')\]]+\.(?:png|jpe?g|gif|webp|bmp)\b/i.test(prompt)
    ) {
      invalid.push({ index, reason: "invalid_payload", detail: "figure reference without image" });
      return;
    }
    // Support-text gate (Gabriel 2026-12-24): a generated stem that
    // points at a base text it does not embed ("De acordo com a
    // fábula…", "no segundo parágrafo…") is unanswerable; the model
    // must embed the passage in the prompt itself.
    if (
      prompt.length < 600 &&
      /\b(de acordo com|segundo|conforme)\s+(o|a|os|as)\s+(texto|trecho|fragmento|poema|conto|cr[oô]nica|f[áa]bula|can[cç][aã]o|m[úu]sica|letra|narrativa|lenda|di[áa]logo|carta|passagem|excerto)\b|\b(desse|deste|nesse|neste|dessa|desta|nessa|nesta)\s+(texto|trecho|fragmento|poema|conto|cr[oô]nica|f[áa]bula|can[cç][aã]o|m[úu]sica|letra|narrativa|passagem|excerto)\b|\b(primeiro|segundo|terceiro|[úu]ltimo)\s+(par[áa]grafo|verso|estrofe)\b|\beu l[íi]rico\b/i.test(
        prompt,
      ) &&
      !/[“"][^“”"]{160,}[”"]/.test(prompt)
    ) {
      invalid.push({
        index,
        reason: "invalid_payload",
        detail: "support text reference without embedded base text",
      });
      return;
    }
    let payload: QuestionPayload;
    try {
      payload = payloadFor(type, raw);
    } catch (error) {
      invalid.push({
        index,
        reason: "invalid_payload",
        detail: error instanceof Error ? error.message.slice(0, 200) : "invalid payload",
      });
      return;
    }
    // Distractor quality gate (2026-12-23): an AI option set that
    // is obvious by format never reaches the bank. The caller
    // regenerates/repairs once; official-first order and the AI
    // session cap stay as they are.
    let distractorQuality: DistractorQuality | undefined;
    if (type === "multiple_choice" && payload && "options" in payload) {
      if (payload.correctIndex === null) {
        // Null correctIndex means officially annulled — AI
        // generation must always declare a real key.
        invalid.push({ index, reason: "invalid_payload", detail: "missing correctIndex" });
        return;
      }
      distractorQuality = scoreDistractorQuality({
        prompt,
        options: payload.options,
        correctIndex: payload.correctIndex,
        distractorNotes: payload.distractorNotes,
      });
      if (!distractorQuality.passed) {
        invalid.push({
          index,
          reason: "weak_distractors",
          detail: `score ${distractorQuality.score}: ${distractorQuality.issues.join(", ")}`,
        });
        return;
      }
      const balanced = balanceCorrectPosition({
        prompt,
        options: payload.options,
        correctIndex: payload.correctIndex,
        distractorNotes: payload.distractorNotes,
      });
      payload = {
        options: balanced.options,
        correctIndex: balanced.correctIndex,
        ...(balanced.distractorNotes ? { distractorNotes: balanced.distractorNotes } : {}),
      };
      // Post-answer teaching: name why each wrong alternative
      // tempts. Explanation is gabarito material, shown only
      // after answering, so this cannot leak pre-attempt.
      if (balanced.distractorNotes && balanced.distractorNotes.length > 0) {
        const heading =
          request.locale === "en-US"
            ? "Why the other options tempt:"
            : "Por que as outras alternativas enganam:";
        const lines = [...balanced.distractorNotes]
          .sort((a, b) => a.optionIndex - b.optionIndex)
          .map((note) => `- ${balanced.options[note.optionIndex]}: ${note.rationale}`);
        explanation = `${explanation}\n\n${heading}\n${lines.join("\n")}`;
      }
    }
    const normalized = normalizeSearchText(prompt);
    if (seenPrompts.has(normalized)) {
      invalid.push({
        index,
        reason: "duplicate_in_batch",
        detail: "same prompt as an earlier item",
      });
      return;
    }
    seenPrompts.add(normalized);
    const difficulty = DifficultySchema.safeParse(raw.difficulty);
    valid.push({
      type,
      prompt,
      explanation,
      difficulty: difficulty.success ? difficulty.data : request.difficulty,
      payload,
      ...(distractorQuality ? { distractorQuality } : {}),
    });
  });
  // Never return more than requested: extras would bypass the
  // caller's AI-share accounting.
  const wanted = Math.max(1, Math.trunc(request.count) || 1);
  return { valid: valid.slice(0, wanted), invalid };
}

const RawFlashcardItemSchema = z.object({
  front: z.string().optional(),
  back: z.string().optional(),
});

/** Validate a flashcards batch (non-empty front/back, no duplicates). */
export function validateFlashcards(text: string): BatchResult<FlashcardDraft> {
  const items = itemsArray(extractJson(text));
  const valid: FlashcardDraft[] = [];
  const invalid: InvalidItem[] = [];
  const seenFronts = new Set<string>();
  items.forEach((item, index) => {
    const parsed = RawFlashcardItemSchema.safeParse(item);
    if (!parsed.success) {
      invalid.push({ index, reason: "not_an_object", detail: "item is not a flashcard object" });
      return;
    }
    const front = parsed.data.front?.trim() ?? "";
    const back = parsed.data.back?.trim() ?? "";
    if (!front) {
      invalid.push({ index, reason: "missing_front", detail: "empty front" });
      return;
    }
    if (!back) {
      invalid.push({ index, reason: "missing_back", detail: "empty back" });
      return;
    }
    const normalized = normalizeSearchText(front);
    if (seenFronts.has(normalized)) {
      invalid.push({
        index,
        reason: "duplicate_in_batch",
        detail: "same front as an earlier item",
      });
      return;
    }
    seenFronts.add(normalized);
    valid.push({ front, back });
  });
  return { valid, invalid };
}

const RawExplanationSchema = z.object({
  explanation: z.string().trim().min(1),
  keyPoints: z.array(z.string().trim().min(1)).max(10).optional(),
});

/** Validate an explanation response (single object, not a batch). */
export function validateExplanation(text: string): ExplanationDraft {
  const parsed = RawExplanationSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider explanation was empty or malformed.");
  }
  return { explanation: parsed.data.explanation, keyPoints: parsed.data.keyPoints ?? [] };
}

/**
 * Indexes of drafts whose normalized prompt/front already exists in
 * the bank (exact normalized match — diacritics/case/punctuation
 * insensitive). Preview flags these; the user may still keep them.
 */
export function findDuplicateIndexes(
  draftTexts: readonly string[],
  existingTexts: readonly string[],
): Set<number> {
  const existing = new Set(existingTexts.map((text) => normalizeSearchText(text)));
  const duplicates = new Set<number>();
  draftTexts.forEach((text, index) => {
    if (existing.has(normalizeSearchText(text))) duplicates.add(index);
  });
  return duplicates;
}

/* Refinement 1 study tools (R1.8-R1.11) ------------------------------- */

export interface SummaryDraft {
  title: string;
  overview: string;
  keyPoints: string[];
  formulas: { label: string; expression: string }[];
  flashcards: FlashcardDraft[];
  studyTip: string | null;
}

const RawSummarySchema = z.object({
  title: z.string().trim().min(1).max(500),
  overview: z.string().trim().min(1).max(4000),
  keyPoints: z.array(z.string().trim().min(1).max(1000)).min(3).max(10),
  formulas: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(300),
        expression: z.string().trim().min(1).max(1000),
      }),
    )
    .max(12)
    .optional(),
  flashcards: z
    .array(
      z.object({
        front: z.string().trim().min(1).max(1000),
        back: z.string().trim().min(1).max(2000),
      }),
    )
    .min(3)
    .max(5),
  studyTip: z.string().trim().min(1).max(1000).nullish(),
});

/** Validate an R1.8 lesson/module summary (3-5 flashcards offered). */
export function validateSummary(text: string): SummaryDraft {
  const parsed = RawSummarySchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider summary was empty or malformed.");
  }
  const seenFronts = new Set<string>();
  const flashcards = parsed.data.flashcards.filter((card) => {
    const key = normalizeSearchText(card.front);
    if (seenFronts.has(key)) return false;
    seenFronts.add(key);
    return true;
  });
  if (flashcards.length < 3) {
    throw new AIError("invalid_response", "Provider summary flashcards were duplicates.");
  }
  return {
    title: parsed.data.title,
    overview: parsed.data.overview,
    keyPoints: parsed.data.keyPoints,
    formulas: parsed.data.formulas ?? [],
    flashcards,
    studyTip: parsed.data.studyTip ?? null,
  };
}

const RawEssayCorrectionSchema = z.object({
  competencies: z.array(
    z.object({
      id: z.string(),
      score: z.number(),
      comment: z.string().trim().min(1).max(2000),
    }),
  ),
  strengths: z.array(z.string().trim().min(1).max(1000)).min(1).max(6),
  fixes: z.array(z.string().trim().min(1).max(1000)).min(1).max(6),
  weakestParagraph: z.object({
    index: z.number(),
    rewrite: z.string().trim().min(1).max(5000),
    why: z.string().trim().min(1).max(2000),
  }),
  overallComment: z.string().trim().min(1).max(3000),
});

/**
 * Validate an R1.9 essay correction. Scores are snapped to INEP
 * levels (0/40/.../200), competencies must cover C1-C5, and the
 * total is always the computed sum — a model-supplied total is
 * never trusted. The result must satisfy the core schema.
 */
export function validateEssayCorrection(text: string): EssayCorrection {
  const parsed = RawEssayCorrectionSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider essay correction was malformed.");
  }
  const byId = new Map<string, { score: number; comment: string }>();
  for (const competency of parsed.data.competencies) {
    const id = competency.id.trim().toUpperCase();
    if (!(ESSAY_COMPETENCY_IDS as readonly string[]).includes(id) || byId.has(id)) {
      throw new AIError("invalid_response", "Provider essay competencies were malformed.");
    }
    byId.set(id, {
      score: snapCompetencyScore(competency.score),
      comment: competency.comment,
    });
  }
  if (byId.size !== ESSAY_COMPETENCY_IDS.length) {
    throw new AIError("invalid_response", "Provider essay correction missed a competency.");
  }
  const competencies = ESSAY_COMPETENCY_IDS.map((id) => ({
    id,
    score: byId.get(id)!.score,
    comment: byId.get(id)!.comment,
  }));
  const correction: EssayCorrection = {
    competencies,
    total: competencies.reduce((sum, competency) => sum + competency.score, 0),
    strengths: parsed.data.strengths,
    fixes: parsed.data.fixes,
    weakestParagraph: {
      index: Math.min(50, Math.max(1, Math.trunc(parsed.data.weakestParagraph.index) || 1)),
      rewrite: parsed.data.weakestParagraph.rewrite,
      why: parsed.data.weakestParagraph.why,
    },
    overallComment: parsed.data.overallComment,
  };
  const checked = EssayCorrectionSchema.safeParse(correction);
  if (!checked.success) {
    throw new AIError("invalid_response", "Provider essay correction failed validation.");
  }
  return checked.data;
}

export interface EssayChunkNotes {
  notes: string;
  strengths: string[];
  fixes: string[];
}

const RawEssayChunkNotesSchema = z.object({
  notes: z.string().trim().min(1).max(8000),
  strengths: z.array(z.string().trim().min(1).max(1000)).max(6).optional(),
  fixes: z.array(z.string().trim().min(1).max(1000)).max(6).optional(),
});

/** Validate one chunk-analysis call of a chunked essay correction. */
export function validateEssayChunkNotes(text: string): EssayChunkNotes {
  const parsed = RawEssayChunkNotesSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider essay chunk analysis was malformed.");
  }
  return {
    notes: parsed.data.notes,
    strengths: parsed.data.strengths ?? [],
    fixes: parsed.data.fixes ?? [],
  };
}

/** Validate an R1.10 tutor explanation (same shape as explanation). */
export function validateTutor(text: string): ExplanationDraft {
  return validateExplanation(text);
}

export interface HintDraft {
  hint: string;
  guidingQuestion: string;
}

const RawHintSchema = z.object({
  hint: z.string().trim().min(1).max(2000),
  guidingQuestion: z.string().trim().min(1).max(1000),
});

/** Validate an R1.10 Socratic hint (answer-freeness guarded by caller). */
export function validateHint(text: string): HintDraft {
  const parsed = RawHintSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider hint was empty or malformed.");
  }
  return parsed.data;
}

/**
 * Answer-leak guard for pre-answer hints: true when the hint text
 * reveals the correct answer — it quotes the correct option text
 * (normalized, only when that text is distinctive enough), names an
 * option letter as the answer, or uses answer-announcing phrasing.
 * The hint prompt never receives the answer; this is the second
 * line of defense and the caller discards a leaking hint.
 */
export function hintLeaksAnswer(hintText: string, correctAnswerText: string | null): boolean {
  const normalizedHint = ` ${normalizeSearchText(hintText)} `;
  if (correctAnswerText) {
    const normalizedAnswer = normalizeSearchText(correctAnswerText);
    // Short/generic answers ("4", "sim") appear innocently; only a
    // distinctive multi-word answer counts as a quote leak.
    if (normalizedAnswer.length >= 12 && normalizedHint.includes(` ${normalizedAnswer} `)) {
      return true;
    }
    // Partial quote: a long contiguous run of the answer's words.
    const words = normalizedAnswer.split(" ").filter(Boolean);
    if (words.length >= 4) {
      const windowSize = Math.max(4, Math.ceil(words.length * 0.6));
      for (let start = 0; start + windowSize <= words.length; start++) {
        const window = words.slice(start, start + windowSize).join(" ");
        if (window.length >= 16 && normalizedHint.includes(` ${window} `)) return true;
      }
    }
  }
  const announcing =
    /\b(a resposta (correta|certa|e)|resposta correta|alternativa correta|opcao correta|the correct answer|correct option is|answer is)\b/;
  if (announcing.test(normalizedHint)) return true;
  // "alternativa B" / "letra C" style reveals, pt-BR and en-US.
  if (/\b(alternativa|opcao|letra|option|choice)\s+[a-e]\b/.test(normalizedHint)) return true;
  return false;
}

export interface PhotoSolutionDraft {
  extractedText: string;
  steps: string[];
  finalAnswer: string;
  /** Alternatives when multiple choice; empty otherwise. */
  options: string[];
  /** 0-based correct option index; null when not multiple choice. */
  correctIndex: number | null;
  subjectGuess: string | null;
  topicGuess: string | null;
}

const RawPhotoSolutionSchema = z.object({
  extractedText: z.string().trim().min(1).max(10_000),
  steps: z.array(z.string().trim().min(1).max(2000)).min(1).max(12),
  finalAnswer: z.string().trim().min(1).max(4000),
  options: z.array(z.string().trim().min(1).max(2000)).max(10).optional(),
  correctIndex: z.number().nullish(),
  subjectGuess: z.string().trim().min(1).max(200).nullish(),
  topicGuess: z.string().trim().min(1).max(200).nullish(),
});

/** Validate an R1.11 photo/transcription step-by-step solution. */
export function validatePhotoSolution(text: string): PhotoSolutionDraft {
  const parsed = RawPhotoSolutionSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider photo solution was malformed.");
  }
  const options = parsed.data.options ?? [];
  const rawIndex = parsed.data.correctIndex;
  const correctIndex =
    typeof rawIndex === "number" &&
    Number.isInteger(rawIndex) &&
    rawIndex >= 0 &&
    rawIndex < options.length &&
    options.length >= 2
      ? rawIndex
      : null;
  return {
    extractedText: parsed.data.extractedText,
    steps: parsed.data.steps,
    finalAnswer: parsed.data.finalAnswer,
    // Options without a trustworthy correct index cannot become a
    // bank multiple-choice question; keep them for display only.
    options,
    correctIndex,
    subjectGuess: parsed.data.subjectGuess ?? null,
    topicGuess: parsed.data.topicGuess ?? null,
  };
}

/** Slice 9: faithful transcription of the student's own material photo. */
export interface MaterialTranscriptionDraft {
  title: string;
  text: string;
}

const RawMaterialTranscriptionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(60_000),
});

export function validateMaterialTranscription(text: string): MaterialTranscriptionDraft {
  const parsed = RawMaterialTranscriptionSchema.safeParse(extractJson(text));
  if (!parsed.success) {
    throw new AIError("invalid_response", "Provider material transcription was malformed.");
  }
  return parsed.data;
}
