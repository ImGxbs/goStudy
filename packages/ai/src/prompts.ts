/**
 * Prompt builders + JSON schemas (Stage 6). Instructions are written
 * in English (models follow them most reliably); generated content is
 * requested in the user's locale (pt-BR / en-US). Screens never
 * assemble raw prompts — they pass a GenerationRequest.
 *
 * Only subject/topic names, difficulty, count, locale, question types,
 * the optional source text, and (for explanations) the target text
 * leave the device. Nothing else is included here.
 */
import type { QuestionType } from "@study-platform/core";

import { normalizeRequest, type GenerationRequest } from "./port";

export const ALL_QUESTION_TYPES: readonly QuestionType[] = [
  "multiple_choice",
  "true_false",
  "essay",
  "matching",
  "fill_blank",
];

const MATH_RULE =
  "Write mathematics in LaTeX inline notation, e.g. $\\frac{1}{2}$, $x^2$, $\\sqrt{2}$, $\\pi$, $x \\leq 5$; never plain-text adaptations like x^2 outside dollars, sqrt(2), 1/2 or <=. Escape backslashes correctly for JSON.";

/** Slice 4 progressive hint ladder (see HintContext.level). */
export const HINT_LADDER_MAX = 3;
export function hintLadderInstruction(level: number): string {
  switch (Math.min(HINT_LADDER_MAX, Math.max(1, Math.round(level)))) {
    case 1:
      return "HINT LEVEL 1 of 3: name only the concept or idea the student should recall. Do not describe steps.";
    case 2:
      return "HINT LEVEL 2 of 3: describe the strategy and the first step to take, without carrying it out on this question's values.";
    default:
      return "HINT LEVEL 3 of 3: work a short parallel example with different numbers/context that uses the same idea, then ask the student to apply it here. Do not solve this question.";
  }
}

/**
 * Distractor design rules (Gabriel, 2026-12-23): every wrong
 * alternative must be a named student error in disguise, like a
 * banca designs it — never filler a student eliminates by format.
 */
export const DISTRACTOR_DESIGN_RULES = [
  'DISTRACTOR DESIGN (multiple_choice, mandatory): design each wrong alternative BEFORE writing it, as one specific common student error. In "distractorNotes" declare one entry per wrong option: {"optionIndex": <0-based index of that wrong option>, "errorType": <one of: sign_error, unit_mismatch, magnitude_error, concept_confusion, partial_truth, keyword_echo, absolute_term, negation_missed, incomplete_step, inverse_operation, formula_misuse>, "rationale": "<one sentence: the wrong reasoning that leads a student to pick exactly this option>"}. Use a different errorType for each wrong option.',
  "Each distractor must be plausible to a student who makes that error: same topic, same format, similar length, same precision/units style as the correct option. Numeric distractors are the values the named errors actually produce (sign slip, unit slip, magnitude slip, stopping one step early, inverse operation) — never random far-away numbers.",
  'No format giveaways: the correct option must NOT be the longest, the only hedged/qualified one ("geralmente", "principalmente"...), the only one with a unit or a final period, or the only one related to the stem. Never use "todas/nenhuma das anteriores" or "all/none of the above". Do not make every wrong option carry an absolute word (sempre/nunca/todos/nenhum) while the correct one does not.',
  "Vary the position of the correct option across items; do not park it at the same index.",
].join("\n");

function outputLanguage(locale: string): string {
  return locale === "en-US" ? "English (en-US)" : "Brazilian Portuguese (pt-BR)";
}

const TYPE_RULES: Record<QuestionType, string> = {
  multiple_choice:
    '"multiple_choice": fill "options" with 4 alternatives and "correctIndex" with the 0-based index of the single correct option; fill "distractorNotes" as specified in the distractor design rules; set the other payload fields to null.',
  true_false:
    '"true_false": the prompt is a statement; fill "correct" with true or false; set the other payload fields to null.',
  essay:
    '"essay": fill "expectedAnswer" with a complete reference answer and "rubric" with brief grading criteria; set the other payload fields to null.',
  matching:
    '"matching": fill "pairs" with 4 items, each {"left": "...", "right": "..."}, all left values unique and all right values unique; set the other payload fields to null.',
  fill_blank:
    '"fill_blank": fill "text" with a sentence containing ___ (three underscores) for each blank, and "answers" with one array of accepted answers per blank, in order (first entry is the canonical answer); the number of ___ placeholders must equal the number of answer arrays; set the other payload fields to null.',
};

export interface BuiltPrompt {
  system: string;
  user: string;
}

/** Build the system/user prompt pair for a generation request. */
export function buildPrompt(rawRequest: GenerationRequest): BuiltPrompt {
  const request = normalizeRequest(rawRequest);
  const language = outputLanguage(request.locale);
  const subjectLine = request.topicName
    ? `Subject: ${request.subjectName}\nTopic: ${request.topicName}`
    : `Subject: ${request.subjectName}`;
  const moduleContext = request.moduleContext;
  const contextLines = moduleContext
    ? [
        moduleContext.level
          ? `Student level: ${moduleContext.level} (Brazilian curriculum). Match vocabulary, depth and exam style to this level exactly.`
          : "",
        moduleContext.subtopics?.length
          ? `This module covers exactly these subtopics: ${moduleContext.subtopics.join("; ")}. Spread the items across them and stay inside them.`
          : "",
        moduleContext.lessonTitles?.length
          ? `Lessons the student watches in this module: ${moduleContext.lessonTitles.join("; ")}. Align with what those lessons teach.`
          : "",
      ].filter(Boolean)
    : [];
  const sourceBlock = request.sourceText
    ? `\n\nBase the content strictly on this source text provided by the student:\n"""\n${request.sourceText}\n"""`
    : "";

  if (request.kind === "questions") {
    const types =
      request.questionTypes && request.questionTypes.length > 0
        ? request.questionTypes
        : ALL_QUESTION_TYPES;
    return {
      system:
        "You are an expert teacher creating study exercises. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user:
        [
          `Create exactly ${request.count} study question(s) at "${request.difficulty}" difficulty.`,
          subjectLine,
          ...contextLines,
          `Write every prompt, option, answer and explanation in ${language}.`,
          `Use only these question types: ${types.join(", ")}.`,
          "Rules per type:",
          ...types.map((type) => `- ${TYPE_RULES[type]}`),
          ...(types.includes("multiple_choice") ? [DISTRACTOR_DESIGN_RULES] : []),
          ...(request.repairInstruction ? [request.repairInstruction] : []),
          'Every item needs: "type", "prompt" (the question text; for fill_blank the prompt is a short instruction and "text" carries the sentence), "explanation" (why the correct answer is correct, teaching the concept), and "difficulty" set to "' +
            request.difficulty +
            '".',
          MATH_RULE,
          "Questions must be factually correct, self-contained, and varied (no near-duplicates). Exactly one correct answer where applicable.",
          'Answer with JSON: {"items": [ ... ]}.',
        ].join("\n") + sourceBlock,
    };
  }

  if (request.kind === "flashcards") {
    return {
      system:
        "You are an expert teacher creating flashcards for spaced repetition. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user:
        [
          `Create exactly ${request.count} flashcard(s) at "${request.difficulty}" difficulty.`,
          subjectLine,
          ...contextLines,
          `Write every front and back in ${language}.`,
          MATH_RULE,
          '"front" is a short question or cue; "back" is the concise answer (one to three sentences). One fact per card; no near-duplicates.',
          'Answer with JSON: {"items": [{"front": "...", "back": "..."}]}.',
        ].join("\n") + sourceBlock,
    };
  }

  if (request.kind === "summary") {
    const summary = request.summary;
    const title = summary?.title || request.topicName || request.subjectName;
    const scopeLine =
      summary?.scope === "lesson"
        ? `Summarize this lesson: ${title}`
        : `Summarize this study module: ${title}`;
    return {
      system:
        "You are an expert teacher writing a concise study summary. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        scopeLine,
        subjectLine,
        summary?.submoduleNames?.length
          ? `Submodules in this module: ${summary.submoduleNames.join("; ")}`
          : "",
        summary?.lessonTitles?.length
          ? `Lessons in this module: ${summary.lessonTitles.join("; ")}`
          : "",
        summary?.description ? `Lesson description/metadata: ${summary.description}` : "",
        `Write everything in ${language}. Base the summary on the topic above and standard curriculum knowledge of it; do not claim to quote a specific video or transcript.`,
        '"overview" is 2-4 sentences. "keyPoints" has 4-7 short bullet strings with the essential ideas. "formulas" lists the important formulas/rules as {"label": "...", "expression": "..."} (empty array when the topic has none). "flashcards" has exactly 4 cards {"front": "...", "back": "..."} testing the key points, one fact per card. "studyTip" is one practical sentence.',
        MATH_RULE,
        'Answer with JSON: {"title": "...", "overview": "...", "keyPoints": ["..."], "formulas": [{"label": "...", "expression": "..."}], "flashcards": [{"front": "...", "back": "..."}], "studyTip": "..."}.',
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (request.kind === "essay_correction") {
    const essay = request.essay;
    const part = essay?.part ?? null;
    const competencyRules = [
      "C1: formal written Portuguese (grammar, spelling, register).",
      "C2: understanding the theme and applying concepts from several areas, staying on topic, dissertative-argumentative structure.",
      "C3: selecting, organizing and interpreting information/arguments to defend a point of view.",
      "C4: textual cohesion mechanisms (connectives, referencing, paragraph articulation).",
      "C5: intervention proposal respecting human rights, with agent, action, means, purpose and detail.",
    ];
    if (part && !part.synthesis) {
      return {
        system:
          "You are an experienced ENEM essay grader analyzing one part of a long essay. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
        user: [
          `This is part ${part.index} of ${part.total} of a student ENEM essay${essay?.theme ? ` on the theme: ${essay.theme}` : ""}. Analyze ONLY this part; do not assign final scores yet.`,
          `Write notes in ${language}, quoting short excerpts as evidence. Note strengths, problems per competency (C1-C5), and which paragraph looks weakest so far.`,
          "Competencies:",
          ...competencyRules.map((rule) => `- ${rule}`),
          'Answer with JSON: {"notes": "...", "strengths": ["..."], "fixes": ["..."]}.',
          `Essay part ${part.index}/${part.total}:\n"""\n${essay?.text ?? ""}\n"""`,
        ].join("\n"),
      };
    }
    return {
      system:
        "You are an experienced ENEM essay grader giving formative feedback. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        part?.synthesis
          ? `Below are grader notes on all ${part.total} parts of a student ENEM essay${essay?.theme ? ` on the theme: ${essay.theme}` : ""}. Produce the final correction from these notes.`
          : `Correct this student ENEM essay${essay?.theme ? ` on the theme: ${essay.theme}` : ""}.`,
        `Write all feedback in ${language}. Be specific and kind: quote short excerpts as evidence, never rewrite the whole essay.`,
        "Score each competency C1-C5 from 0 to 200 using only the INEP levels 0, 40, 80, 120, 160, 200:",
        ...competencyRules.map((rule) => `- ${rule}`),
        '"competencies" has exactly 5 items {"id": "C1".."C5", "score": level, "comment": "evidence-based comment"}. "strengths" and "fixes" have 2-4 short items each. "weakestParagraph" is {"index": 1-based paragraph number, "rewrite": "improved version of that paragraph only", "why": "what changed and why it helps"}. "overallComment" is 2-3 sentences. This is formative feedback, not an official grade.',
        'Answer with JSON: {"competencies": [{"id": "C1", "score": 120, "comment": "..."}], "strengths": ["..."], "fixes": ["..."], "weakestParagraph": {"index": 2, "rewrite": "...", "why": "..."}, "overallComment": "..."}.',
        `${part?.synthesis ? "Grader notes" : "Essay"}:\n"""\n${essay?.text ?? ""}\n"""`,
      ].join("\n"),
    };
  }

  if (request.kind === "tutor") {
    const tutor = request.tutor;
    const simple = tutor?.mode === "simple";
    return {
      system:
        "You are a patient tutor explaining a question the student already answered. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        subjectLine,
        `Question: ${tutor?.questionPrompt ?? ""}`,
        tutor?.options?.length
          ? `Options:\n${tutor.options.map((option, index) => `${String.fromCharCode(65 + index)}) ${option}`).join("\n")}`
          : "",
        tutor?.chosenAnswer ? `The student chose: ${tutor.chosenAnswer}` : "",
        `Correct answer: ${tutor?.correctAnswer ?? ""}`,
        tutor?.explanation ? `Existing explanation: ${tutor.explanation}` : "",
        tutor?.isCorrect === true
          ? "The student answered correctly: confirm why it works and name the trap in the other options."
          : tutor?.confidence === "sure"
            ? "The student was CONFIDENT and still wrong (hypercorrection): give contrastive feedback — name the misconception behind their choice, contrast it explicitly with why the correct answer works, and end with the cue that distinguishes the two next time. Be kind, never shaming."
            : "Explain why the student's choice fails and why the correct answer works, step by step.",
        simple
          ? `Explain like the student is 12 years old: very short sentences, everyday words, one concrete analogy, no jargon without explaining it. Write in ${language}.`
          : `Use plain, clear language in ${language}; define any technical term you use.`,
        MATH_RULE,
        '"explanation" is the full explanation (short paragraphs). "keyPoints" has 2-4 short takeaways.',
        'Answer with JSON: {"explanation": "...", "keyPoints": ["..."]}.',
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (request.kind === "hint") {
    const hint = request.hint;
    return {
      system:
        "You are a Socratic tutor. The student has NOT answered yet and you do not know the correct answer. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        subjectLine,
        `Question: ${hint?.questionPrompt ?? ""}`,
        hint?.options?.length
          ? `Options:\n${hint.options.map((option, index) => `${String.fromCharCode(65 + index)}) ${option}`).join("\n")}`
          : "",
        hintLadderInstruction(hint?.level ?? 1),
        `Give ONE Socratic hint in ${language} at that level, and end with a guiding question. The student already made an attempt; never substitute it.`,
        "STRICT RULES: never state, quote, paraphrase or hint at which option is correct; never mention option letters; never eliminate options; never compute the final answer or result. If you are unsure, stay generic about the concept.",
        MATH_RULE,
        'Answer with JSON: {"hint": "...", "guidingQuestion": "..."}.',
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (request.kind === "material_transcription") {
    return {
      system:
        "You transcribe a student's own study material from a photo faithfully. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        "The attached image shows the student's own notes or study material. Transcribe ALL readable text faithfully, preserving headings, lists, formulas (LaTeX inline) and order. Do not solve, summarize, correct or invent anything; mark unreadable parts as [ilegível].",
        `Write the title in ${language}: a short title for this material (from its heading when present).`,
        'Answer with JSON: {"title": "...", "text": "full transcription"}.',
      ].join("\n"),
    };
  }

  if (request.kind === "photo_solution") {
    const photo = request.photo;
    return {
      system:
        "You are an expert teacher solving a question from a photo or transcription. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
      user: [
        photo?.imageDataUrl
          ? "The attached image shows a study question. First transcribe it faithfully (statement and options), then solve it step by step."
          : "Solve this study question step by step. It was transcribed by the student, so minor typos are possible; state any assumption you make.",
        photo?.transcribedText ? `Transcribed question:\n"""\n${photo.transcribedText}\n"""` : "",
        `Write everything in ${language}. "extractedText" is the full question text including options. "steps" has 2-8 short step strings. "finalAnswer" is the answer itself (option letter plus text when multiple choice). "options" lists the alternatives when the question is multiple choice, otherwise an empty array; "correctIndex" is the 0-based index of the correct option, or null. "subjectGuess" and "topicGuess" name the school subject and topic.`,
        MATH_RULE,
        'Answer with JSON: {"extractedText": "...", "steps": ["..."], "finalAnswer": "...", "options": ["..."], "correctIndex": 0, "subjectGuess": "...", "topicGuess": "..."}.',
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  return {
    system:
      "You are an expert teacher explaining study content clearly. You always answer with a single JSON object matching the requested schema, with no markdown fences and no extra commentary.",
    user:
      [
        `Explain the following ${request.explanationTarget ? "question/topic" : "topic"} at "${request.difficulty}" level.`,
        subjectLine,
        request.explanationTarget ? `To explain: ${request.explanationTarget}` : "",
        MATH_RULE,
        `Write the explanation in ${language}. Be clear and didactic: state the correct idea, why it is correct, and a common pitfall when relevant.`,
        'Answer with JSON: {"explanation": "...", "keyPoints": ["...", "..."]}.',
      ]
        .filter(Boolean)
        .join("\n") + sourceBlock,
  };
}

/* JSON schemas ------------------------------------------------------ */

type JsonSchema = Record<string, unknown>;

const nullableString: JsonSchema = { type: ["string", "null"] };

function questionItemProperties(): Record<string, JsonSchema> {
  return {
    type: { type: "string", enum: [...ALL_QUESTION_TYPES] },
    prompt: { type: "string" },
    explanation: { type: "string" },
    difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
    options: { type: ["array", "null"], items: { type: "string" } },
    correctIndex: { type: ["integer", "null"] },
    distractorNotes: {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: {
          optionIndex: { type: "integer" },
          errorType: {
            type: "string",
            enum: [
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
            ],
          },
          rationale: { type: "string" },
        },
        required: ["optionIndex", "errorType", "rationale"],
        additionalProperties: false,
      },
    },
    correct: { type: ["boolean", "null"] },
    expectedAnswer: nullableString,
    rubric: nullableString,
    pairs: {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: { left: { type: "string" }, right: { type: "string" } },
        required: ["left", "right"],
        additionalProperties: false,
      },
    },
    text: nullableString,
    answers: {
      type: ["array", "null"],
      items: { type: "array", items: { type: "string" } },
    },
  };
}

/**
 * JSON schema for a generation kind. `strict` (OpenRouter strict mode)
 * requires every property listed in `required` and
 * `additionalProperties: false`; the flat question item uses nullable
 * payload fields so one schema covers all five types. Gemini's
 * responseJsonSchema accepts a JSON-Schema subset, so the non-strict
 * variant only requires the always-present fields.
 */
export function jsonSchemaFor(kind: GenerationRequest["kind"], strict: boolean): JsonSchema {
  if (kind === "questions") {
    const properties = questionItemProperties();
    const item: JsonSchema = {
      type: "object",
      properties,
      required: strict ? Object.keys(properties) : ["type", "prompt", "explanation", "difficulty"],
      additionalProperties: false,
    };
    return {
      type: "object",
      properties: { items: { type: "array", items: item } },
      required: ["items"],
      additionalProperties: false,
    };
  }
  if (kind === "flashcards") {
    return {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: { front: { type: "string" }, back: { type: "string" } },
            required: ["front", "back"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    };
  }
  const stringArray: JsonSchema = { type: "array", items: { type: "string" } };
  const objectSchema = (properties: Record<string, JsonSchema>): JsonSchema => ({
    type: "object",
    properties,
    required: strict ? Object.keys(properties) : Object.keys(properties).slice(0, 1),
    additionalProperties: false,
  });
  if (kind === "summary") {
    return objectSchema({
      title: { type: "string" },
      overview: { type: "string" },
      keyPoints: stringArray,
      formulas: {
        type: "array",
        items: {
          type: "object",
          properties: { label: { type: "string" }, expression: { type: "string" } },
          required: ["label", "expression"],
          additionalProperties: false,
        },
      },
      flashcards: {
        type: "array",
        items: {
          type: "object",
          properties: { front: { type: "string" }, back: { type: "string" } },
          required: ["front", "back"],
          additionalProperties: false,
        },
      },
      studyTip: { type: "string" },
    });
  }
  if (kind === "essay_correction") {
    // One schema covers both the full correction and a chunk-notes
    // call: every field is nullable/optional in effect, and shared
    // validation (validation.ts) decides which shape was required.
    return objectSchema({
      competencies: {
        type: ["array", "null"],
        items: {
          type: "object",
          properties: {
            id: { type: "string", enum: ["C1", "C2", "C3", "C4", "C5"] },
            score: { type: "integer" },
            comment: { type: "string" },
          },
          required: ["id", "score", "comment"],
          additionalProperties: false,
        },
      },
      strengths: stringArray,
      fixes: stringArray,
      weakestParagraph: {
        type: ["object", "null"],
        properties: {
          index: { type: "integer" },
          rewrite: { type: "string" },
          why: { type: "string" },
        },
        required: ["index", "rewrite", "why"],
        additionalProperties: false,
      },
      overallComment: nullableString,
      notes: nullableString,
    });
  }
  if (kind === "hint") {
    return objectSchema({
      hint: { type: "string" },
      guidingQuestion: { type: "string" },
    });
  }
  if (kind === "material_transcription") {
    return objectSchema({
      title: { type: "string" },
      text: { type: "string" },
    });
  }
  if (kind === "photo_solution") {
    return objectSchema({
      extractedText: { type: "string" },
      steps: stringArray,
      finalAnswer: { type: "string" },
      options: stringArray,
      correctIndex: { type: ["integer", "null"] },
      subjectGuess: nullableString,
      topicGuess: nullableString,
    });
  }
  // explanation + tutor share the explanation/keyPoints shape.
  return {
    type: "object",
    properties: {
      explanation: { type: "string" },
      keyPoints: { type: "array", items: { type: "string" } },
    },
    required: strict ? ["explanation", "keyPoints"] : ["explanation"],
    additionalProperties: false,
  };
}

/** Schema name for OpenRouter's response_format. */
export function schemaNameFor(kind: GenerationRequest["kind"]): string {
  return `study_${kind}`;
}
