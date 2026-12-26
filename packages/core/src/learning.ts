/**
 * Learning system domain (Stage 5): question bank, attempts, exams,
 * flashcards, correction logic, and spaced repetition.
 *
 * Pure TypeScript — no React, Expo, Tauri, or SQLite imports. All
 * entities carry the merge-ready fields from Stage 2 (UUIDv7 id,
 * ISO-8601 UTC timestamps, soft-delete tombstone `deletedAt`,
 * `originDeviceId`) and are scoped to a profile via `profileId`.
 *
 * Spaced repetition decision (D9): an SM-2 variant is implemented
 * (see `scheduleFlashcard` below for the exact rules). FSRS was not
 * adopted in this stage: a correct FSRS needs its full parameter set
 * and retrievability model, and its parameter optimization needs
 * review history this app does not have yet. The flashcard schema
 * reserves nullable `stability` / `difficultyState` fields so a later
 * FSRS migration can populate them without a format break; the SM-2
 * review history (grade + intervals + ease) is exactly the input an
 * FSRS migration/optimizer would consume.
 */
import { FSRSAlgorithm, generatorParameters } from "ts-fsrs";
import { z } from "zod";

const isoDateTime = z.string().datetime({ offset: true });

const mergeFields = {
  id: z.string().min(1),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
};
const sortOrder = z.number().int().min(0).max(1_000_000);
const score01 = z.number().min(0).max(1);

/* ------------------------------------------------------------------ */
/* Questions                                                           */
/* ------------------------------------------------------------------ */

export const QuestionTypeSchema = z.enum([
  "multiple_choice",
  "true_false",
  "essay",
  "matching",
  "fill_blank",
]);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const DifficultySchema = z.enum(["easy", "medium", "hard"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

/** Provenance of a question/flashcard. `ai` arrives in Stage 6. */
export const ContentSourceSchema = z.enum(["manual", "ai", "imported"]);
export type ContentSource = z.infer<typeof ContentSourceSchema>;

/**
 * Provenance tier of a question (Gabriel, 2026-12-23): every
 * question is explicitly one of
 * - `official`: official exam content (expanded bank, ENEM/INEP,
 *   official banca archive/PDF);
 * - `unofficial`: a third-party question bank that is NOT an
 *   official exam source (e.g. Open Trivia DB, community banks) —
 *   always labeled "banco não oficial" in the UI, never presented
 *   as an official exam question;
 * - `own`: the student's own/manual/imported-own material (manual
 *   creation, Anki/own-material import, goStudy starter content);
 * - `ai`: AI-generated.
 *
 * Draw order is official > unofficial > own > AI (see
 * practice-logic provenanceRank): unofficial bank questions are
 * still human-written with a gabarito, so they outrank unvetted
 * own/manual copies in automatic draws, and both outrank AI,
 * which stays capped at 10% of a session. Stored explicitly on
 * new questions; older rows carry null and the tier is derived
 * from source/aiProvider by `questionProvenanceTier`.
 */
export const ProvenanceTierSchema = z.enum(["official", "unofficial", "own", "ai"]);
export type ProvenanceTier = z.infer<typeof ProvenanceTierSchema>;

const optionText = z.string().trim().min(1).max(2000);

/**
 * Named student error a distractor is modeled on (Gabriel,
 * 2026-12-23: official questions have human-designed distractors;
 * AI questions must too). AI generation declares one per wrong
 * option; distractor feedback uses it instead of guessing from
 * text. Additive/optional: official, manual and older questions
 * simply have no notes and keep the heuristic classifier.
 */
export const DistractorErrorTypeSchema = z.enum([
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
]);
export type DistractorErrorType = z.infer<typeof DistractorErrorTypeSchema>;

export const DistractorNoteSchema = z.object({
  /** 0-based index of the wrong option this note explains. */
  optionIndex: z.number().int().min(0).max(9),
  errorType: DistractorErrorTypeSchema,
  /** Why a student who makes this error picks this option. */
  rationale: z.string().trim().min(1).max(1000),
});
export type DistractorNote = z.infer<typeof DistractorNoteSchema>;

export const MultipleChoicePayloadSchema = z
  .object({
    options: z.array(optionText).min(2).max(10),
    /**
     * Null ONLY for an officially annulled question (past exams,
     * 2026-12-26): the booklet slot exists but the board voided
     * it, so there is no answer key to teach. Never a placeholder
     * index — a fake key would be presented as the gabarito.
     */
    correctIndex: z.number().int().min(0).nullable(),
    /**
     * Additional officially accepted alternatives (FUVEST 2024
     * prova K Q9: gabarito accepts D and E, 2026-12-26). Grading
     * accepts any of correctIndex + alsoCorrectIndices; never a
     * guess — only a board-published double key sets this.
     */
    alsoCorrectIndices: z.array(z.number().int().min(0).max(9)).max(4).optional(),
    distractorNotes: z.array(DistractorNoteSchema).max(9).optional(),
  })
  .refine((p) => p.correctIndex === null || p.correctIndex < p.options.length, {
    message: "correctIndex must point at an existing option",
  })
  .refine(
    (p) => {
      const also = p.alsoCorrectIndices ?? [];
      return (
        new Set(also).size === also.length &&
        also.every(
          (index) =>
            index < p.options.length && p.correctIndex !== null && index !== p.correctIndex,
        )
      );
    },
    { message: "alsoCorrectIndices must name distinct other options" },
  )
  .refine(
    (p) => {
      const notes = p.distractorNotes ?? [];
      if (p.correctIndex === null) return notes.length === 0;
      const indexes = notes.map((note) => note.optionIndex);
      return (
        new Set(indexes).size === indexes.length &&
        indexes.every(
          (index) =>
            index < p.options.length &&
            index !== p.correctIndex &&
            !(p.alsoCorrectIndices ?? []).includes(index),
        )
      );
    },
    { message: "distractorNotes must name distinct wrong options" },
  );
export type MultipleChoicePayload = z.infer<typeof MultipleChoicePayloadSchema>;

export const TrueFalsePayloadSchema = z.object({
  correct: z.boolean(),
});
export type TrueFalsePayload = z.infer<typeof TrueFalsePayloadSchema>;

export const EssayPayloadSchema = z.object({
  /** Reference/expected answer shown after answering (answer key). */
  expectedAnswer: z.string().trim().min(1).max(20_000),
  /** Optional grading rubric shown during self-assessment. */
  rubric: z.string().trim().min(1).max(20_000).nullable().default(null),
});
export type EssayPayload = z.infer<typeof EssayPayloadSchema>;

export const MatchingPairSchema = z.object({
  left: optionText,
  right: optionText,
});
export type MatchingPair = z.infer<typeof MatchingPairSchema>;

export const MatchingPayloadSchema = z
  .object({
    pairs: z.array(MatchingPairSchema).min(2).max(20),
  })
  .refine(
    (p) => {
      const lefts = p.pairs.map((pair) => pair.left.trim().toLowerCase());
      const rights = p.pairs.map((pair) => pair.right.trim().toLowerCase());
      return new Set(lefts).size === lefts.length && new Set(rights).size === rights.length;
    },
    { message: "matching pairs must have unique left and right values" },
  );
export type MatchingPayload = z.infer<typeof MatchingPayloadSchema>;

/**
 * Fill-in-the-blank payload. `text` contains one `___` placeholder
 * (three or more underscores) per blank. `answers[i]` lists the
 * accepted answers for blank `i`; the first entry is the canonical
 * answer shown in the answer key, the rest are accepted alternatives.
 */
export const FillBlankPayloadSchema = z
  .object({
    text: z.string().trim().min(1).max(10_000),
    answers: z.array(z.array(optionText).min(1).max(20)).min(1).max(20),
  })
  .refine((p) => (p.text.match(/_{3,}/g) ?? []).length === p.answers.length, {
    message: "text must contain exactly one ___ placeholder per blank",
  });
export type FillBlankPayload = z.infer<typeof FillBlankPayloadSchema>;

export const QuestionPayloadSchema = z.union([
  MultipleChoicePayloadSchema,
  TrueFalsePayloadSchema,
  EssayPayloadSchema,
  MatchingPayloadSchema,
  FillBlankPayloadSchema,
]);
export type QuestionPayload = z.infer<typeof QuestionPayloadSchema>;

const questionBase = {
  ...mergeFields,
  profileId: z.string().min(1),
  subjectId: z.string().min(1),
  topicId: z.string().min(1).nullable(),
  prompt: z.string().trim().min(1).max(10_000),
  /** Answer-key explanation shown after answering; null when absent. */
  explanation: z.string().trim().min(1).max(20_000).nullable(),
  difficulty: DifficultySchema,
  source: ContentSourceSchema,
  aiProvider: z.string().min(1).max(60).nullable(),
  aiModel: z.string().min(1).max(120).nullable(),
  sortOrder,
  /* Refinement 2 Slice A (R2.10/R2.12/R2.14). Additive with defaults
   * so older .studyprofile files (which lack these fields) import
   * unchanged; older apps strip them on read. */
  /** R2.12: user bookmark ("marcar questão"), filterable in the bank. */
  bookmarked: z.boolean().default(false),
  /** R2.12: the student's own annotation; never an answer key. */
  personalNote: z.string().trim().min(1).max(5000).nullable().default(null),
  /**
   * R2.10: when the user last edited this question. For official
   * (imported) questions a non-null value labels it an edited copy;
   * attribution/provenance fields are preserved by the edit path.
   */
  editedAt: isoDateTime.nullable().default(null),
  /* R2.14 structured exam metadata — only where the source actually
   * declares it (expanded bank banca/year/area, ENEM year/area);
   * never invented for vestibular/manual/AI questions. */
  /**
   * Pre-APK report-question quality flag: when the student reports
   * a broken/wrong question post-attempt (one tap). Non-null hides
   * the question from every draw/bank/search and queues a
   * replacement; attempt history is preserved. Additive default
   * keeps older .studyprofile files importing unchanged.
   */
  qualityFlaggedAt: isoDateTime.nullable().default(null),
  banca: z.string().trim().min(1).max(120).nullable().default(null),
  examYear: z.number().int().min(1900).max(2100).nullable().default(null),
  /**
   * Explicit provenance tier (official/unofficial/own/ai) and the
   * human source name preserved for labeling ("Open Trivia DB",
   * "FUVEST", a community bank name...). Additive with defaults:
   * older .studyprofile files import unchanged (tier derived from
   * source/aiProvider), older apps strip them on read.
   */
  provenanceTier: ProvenanceTierSchema.nullable().default(null),
  sourceName: z.string().trim().min(1).max(200).nullable().default(null),
  orgao: z.string().trim().min(1).max(200).nullable().default(null),
  cargo: z.string().trim().min(1).max(200).nullable().default(null),
  area: z.string().trim().min(1).max(200).nullable().default(null),
};

/**
 * A question. Discriminated by `type`; `payload` is validated per
 * type (see payload schemas above), so a parsed Question can be
 * narrowed safely in the UI and in `gradeAnswer`.
 */
export const QuestionSchema = z.discriminatedUnion("type", [
  z.object({
    ...questionBase,
    type: z.literal("multiple_choice"),
    payload: MultipleChoicePayloadSchema,
  }),
  z.object({ ...questionBase, type: z.literal("true_false"), payload: TrueFalsePayloadSchema }),
  z.object({ ...questionBase, type: z.literal("essay"), payload: EssayPayloadSchema }),
  z.object({ ...questionBase, type: z.literal("matching"), payload: MatchingPayloadSchema }),
  z.object({ ...questionBase, type: z.literal("fill_blank"), payload: FillBlankPayloadSchema }),
]);
export type Question = z.infer<typeof QuestionSchema>;

/** Defaults for the Slice A question fields (fixtures/constructors). */
export const QUESTION_FIELD_DEFAULTS = {
  qualityFlaggedAt: null,
  bookmarked: false,
  personalNote: null,
  editedAt: null,
  banca: null,
  examYear: null,
  provenanceTier: null,
  sourceName: null,
  orgao: null,
  cargo: null,
  area: null,
} as const;
export type MultipleChoiceQuestion = Extract<Question, { type: "multiple_choice" }>;

/**
 * Officially annulled question (past exams, 2026-12-26): a real
 * booklet slot the board voided. Represented by a null
 * correctIndex — the single source of truth, persisted inside
 * the payload JSON (no DB migration, survives export). Annulled
 * questions occupy their past-exam slot, are labeled "anulada",
 * never enter drawn practice/bank pools, and are excluded from
 * the exam denominator (score-equivalent to crediting everyone,
 * without a synthetic attempt polluting mastery/Elo/FSRS).
 */
export function isAnnulledQuestion(question: { type?: string | null; payload?: unknown }): boolean {
  if (question.type !== "multiple_choice") return false;
  const payload = question.payload as { correctIndex?: unknown } | null | undefined;
  return payload?.correctIndex === null;
}
export type TrueFalseQuestion = Extract<Question, { type: "true_false" }>;
export type EssayQuestion = Extract<Question, { type: "essay" }>;
export type MatchingQuestion = Extract<Question, { type: "matching" }>;
export type FillBlankQuestion = Extract<Question, { type: "fill_blank" }>;

/**
 * Providers whose questions are official exam content with
 * attribution that must survive edits (R2.10). Editing one labels it
 * an edited copy; it never silently becomes a manual question.
 * Open Trivia DB is deliberately NOT here: it is an unofficial
 * community bank and is labeled "banco não oficial" everywhere.
 */
export const OFFICIAL_QUESTION_PROVIDERS = ["expanded-bank", "enem", "official-archive"] as const;

/**
 * Providers that are third-party unofficial banks. They can never
 * be relabeled official/own/AI by a stored or candidate-declared
 * tier (audit 2026-12-24): the "Não oficial · {fonte}" marking and
 * the official-wins dedup both key off this.
 */
export const UNOFFICIAL_QUESTION_PROVIDERS = [
  "opentdb",
  "mmmlu",
  "oab",
  "poscomp",
  "trivia-api",
] as const;

/** Providers that are the student's own material, not a bank. */
export const OWN_QUESTION_PROVIDERS = [
  "gostudy-starter",
  "own-material",
  "anki",
  "offline-pack",
] as const;

/** The provenance fields tier derivation reads (all optional-safe). */
export interface QuestionProvenanceLike {
  source?: string | null;
  aiProvider?: string | null;
  provenanceTier?: ProvenanceTier | null;
  sourceName?: string | null;
}

/**
 * Effective provenance tier, reconciled against source/provider
 * (audit 2026-12-24). The explicit stored tier is a claim, not
 * proof: a known unofficial provider (OpenTDB/MMMLU/OAB/POSCOMP/
 * Trivia) or an AI source can never be relabeled "official" by a
 * stored/imported/candidate-declared tier, and "official" requires
 * a known official provider (plus `official-pdf-*` banca imports).
 * Downgrade claims are respected (explicit unofficial/own/AI on a
 * manual or official-provider row stays as declared — honest
 * caution), and unknown imported providers are unofficial banks.
 * Mislabeling an unofficial source as official is the failure
 * Gabriel ruled out; the reverse is merely honest caution.
 */
export function questionProvenanceTier(question: QuestionProvenanceLike): ProvenanceTier {
  const provider = question.aiProvider ?? null;
  const explicit = question.provenanceTier ?? null;
  if (provider === "gostudy-starter") return "own";
  if (
    provider !== null &&
    (UNOFFICIAL_QUESTION_PROVIDERS as readonly string[]).includes(provider)
  ) {
    return "unofficial";
  }
  if (question.source === "ai") return "ai";
  if (provider !== null && (OWN_QUESTION_PROVIDERS as readonly string[]).includes(provider)) {
    return explicit === "unofficial" ? "unofficial" : "own";
  }
  if (
    provider !== null &&
    ((OFFICIAL_QUESTION_PROVIDERS as readonly string[]).includes(provider) ||
      provider.startsWith("official-pdf-"))
  ) {
    return explicit === "unofficial" ? "unofficial" : "official";
  }
  if (question.source === "manual" || provider === null) {
    // No provider to vouch for "official": a manual/provider-less
    // row claiming official is the student's own material at best.
    if (explicit === "unofficial" || explicit === "ai") return explicit;
    return "own";
  }
  // Unknown imported provider: unofficial bank unless it declares
  // own/AI; an "official" claim without a known official provider
  // is not believed.
  if (explicit === "own" || explicit === "ai") return explicit;
  return "unofficial";
}

export function isOfficialQuestion(question: QuestionProvenanceLike): boolean {
  return questionProvenanceTier(question) === "official";
}

/** True for third-party unofficial-bank questions (always labeled). */
export function isUnofficialQuestion(question: QuestionProvenanceLike): boolean {
  return questionProvenanceTier(question) === "unofficial";
}

/**
 * Human source name for labeling: the preserved sourceName, else
 * the banca, else a known provider display name, else the raw
 * provider id. Null only when nothing names the source (own/manual).
 */
export function questionSourceName(
  question: QuestionProvenanceLike & { banca?: string | null },
): string | null {
  if (question.sourceName?.trim()) return question.sourceName.trim();
  if (question.banca?.trim()) return question.banca.trim();
  switch (question.aiProvider) {
    case "opentdb":
      return "Open Trivia DB";
    case "enem":
      return "ENEM (INEP)";
    case "expanded-bank":
      return "Prova oficial";
    case "official-archive":
      return "Arquivo oficial da banca";
    default:
      return question.aiProvider?.trim() ? question.aiProvider.trim() : null;
  }
}

/** True when an official question was edited by the user (R2.10 label). */
export function isEditedOfficialCopy(
  question: QuestionProvenanceLike & Pick<Question, "editedAt">,
): boolean {
  return isOfficialQuestion(question) && question.editedAt !== null;
}

/** Parse/validate the payload JSON for a question type (DB boundary). */
export function parseQuestionPayload(type: QuestionType, payload: unknown): QuestionPayload {
  switch (type) {
    case "multiple_choice":
      return MultipleChoicePayloadSchema.parse(payload);
    case "true_false":
      return TrueFalsePayloadSchema.parse(payload);
    case "essay":
      return EssayPayloadSchema.parse(payload);
    case "matching":
      return MatchingPayloadSchema.parse(payload);
    case "fill_blank":
      return FillBlankPayloadSchema.parse(payload);
  }
}

/* ------------------------------------------------------------------ */
/* Question lists                                                      */
/* ------------------------------------------------------------------ */

export const QuestionListSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable(),
});
export type QuestionList = z.infer<typeof QuestionListSchema>;

export const QuestionListItemSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  listId: z.string().min(1),
  questionId: z.string().min(1),
  sortOrder,
});
export type QuestionListItem = z.infer<typeof QuestionListItemSchema>;

/* ------------------------------------------------------------------ */
/* Answers and correction                                              */
/* ------------------------------------------------------------------ */

/**
 * A submitted answer, discriminated by the question type it answers.
 * Essay answers may carry a self-assessment (`selfScore` 0–1 and/or
 * `selfCorrect`) recorded by the student after seeing the expected
 * answer; automatic correction never grades essay text.
 */
export const AnswerSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("multiple_choice"),
    selectedIndex: z.number().int().min(0),
  }),
  z.object({ type: z.literal("true_false"), value: z.boolean() }),
  z.object({
    type: z.literal("essay"),
    text: z.string().max(50_000),
    selfScore: score01.nullable().default(null),
    selfCorrect: z.boolean().nullable().default(null),
  }),
  z.object({
    type: z.literal("matching"),
    /** `leftIndex` matched to the right side of pair `rightIndex`. */
    matches: z
      .array(
        z.object({
          leftIndex: z.number().int().min(0),
          rightIndex: z.number().int().min(0),
        }),
      )
      .max(20),
  }),
  z.object({
    type: z.literal("fill_blank"),
    /** One value per blank, in placeholder order. */
    values: z.array(z.string().max(2000)).max(20),
  }),
]);
export type Answer = z.infer<typeof AnswerSchema>;
/** Answer as constructed by callers (essay self-assessment optional). */
export type AnswerInput = z.input<typeof AnswerSchema>;

export interface GradeResult {
  /** True only for a fully correct answer; null when not auto-graded. */
  isCorrect: boolean | null;
  /** 0–1, partial credit for matching/fill_blank; null if ungraded. */
  score: number | null;
}

/**
 * Normalize a fill-in-the-blank answer for comparison: trim, collapse
 * internal whitespace, lowercase, strip diacritics (pt-BR essential:
 * "Função" ≡ "funcao"), and drop trailing sentence punctuation.
 * Internal punctuation is preserved ("3,14" ≢ "314").
 */
export function normalizeAnswerText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?;:,]+$/u, "")
    .trim();
}

function graded(score: number): GradeResult {
  return { isCorrect: score === 1, score };
}

/**
 * Grade an answer against its question. Pure and deterministic.
 *
 * Rules per type:
 * - multiple_choice: score 1 iff `selectedIndex` is the
 *   correctIndex or an officially also-accepted index;
 *   annulled (correctIndex null) is never auto-graded
 *   (`{ isCorrect: null, score: null }`, like essay).
 * - true_false: score 1 iff `value === correct`.
 * - essay: never auto-graded — returns `{ isCorrect: null, score: null }`.
 *   Self-assessment is recorded on the answer itself and surfaced via
 *   `resolveGrade`.
 * - matching: partial score = correctly matched pairs / total pairs.
 *   Unmatched left sides count as wrong. `isCorrect` iff score is 1.
 * - fill_blank: partial score = correct blanks / total blanks, using
 *   `normalizeAnswerText` and accepting any listed alternative.
 *   Missing values count as wrong. `isCorrect` iff score is 1.
 *
 * Throws (ZodError/Error) when the answer does not match the question
 * type or is structurally invalid for it (index out of range,
 * duplicate matching left side, more fill_blank values than blanks):
 * callers must construct answers from the question they display.
 */
export function gradeAnswer(question: Question, answer: AnswerInput): GradeResult {
  const parsed = AnswerSchema.parse(answer);
  if (parsed.type !== question.type) {
    throw new Error(`Answer type ${parsed.type} does not match question type ${question.type}`);
  }
  switch (question.type) {
    case "multiple_choice": {
      const a = parsed as Extract<Answer, { type: "multiple_choice" }>;
      if (a.selectedIndex >= question.payload.options.length) {
        throw new Error("selectedIndex is out of range for this question");
      }
      if (question.payload.correctIndex === null) {
        return { isCorrect: null, score: null };
      }
      return graded(
        a.selectedIndex === question.payload.correctIndex ||
          (question.payload.alsoCorrectIndices ?? []).includes(a.selectedIndex)
          ? 1
          : 0,
      );
    }
    case "true_false": {
      const a = parsed as Extract<Answer, { type: "true_false" }>;
      return graded(a.value === question.payload.correct ? 1 : 0);
    }
    case "essay":
      return { isCorrect: null, score: null };
    case "matching": {
      const a = parsed as Extract<Answer, { type: "matching" }>;
      const total = question.payload.pairs.length;
      const seen = new Set<number>();
      let correct = 0;
      for (const match of a.matches) {
        if (match.leftIndex >= total || match.rightIndex >= total) {
          throw new Error("matching index is out of range for this question");
        }
        if (seen.has(match.leftIndex)) {
          throw new Error("matching answer repeats a left side");
        }
        seen.add(match.leftIndex);
        if (match.leftIndex === match.rightIndex) correct++;
      }
      return graded(correct / total);
    }
    case "fill_blank": {
      const a = parsed as Extract<Answer, { type: "fill_blank" }>;
      const blanks = question.payload.answers;
      if (a.values.length > blanks.length) {
        throw new Error("fill_blank answer has more values than blanks");
      }
      let correct = 0;
      blanks.forEach((accepted, index) => {
        const given = a.values[index];
        if (given === undefined) return;
        const normalized = normalizeAnswerText(given);
        if (normalized !== "" && accepted.some((alt) => normalizeAnswerText(alt) === normalized)) {
          correct++;
        }
      });
      return graded(correct / blanks.length);
    }
  }
}

/**
 * The grade to persist for an attempt: the automatic grade, except
 * for essay answers carrying a self-assessment, where the student's
 * own `selfScore`/`selfCorrect` are used (either may stay null).
 */
export function resolveGrade(question: Question, answer: AnswerInput): GradeResult {
  const auto = gradeAnswer(question, answer);
  if (question.type === "essay" && answer.type === "essay") {
    return { isCorrect: answer.selfCorrect ?? null, score: answer.selfScore ?? null };
  }
  return auto;
}

/* ------------------------------------------------------------------ */
/* Attempts                                                            */
/* ------------------------------------------------------------------ */

/**
 * One-tap confidence captured with the answer (pre-APK Slice 4,
 * hypercorrection): "guess" ("Chutei") or "sure" ("Tenho certeza").
 * Optional and never blocking — null when the student did not tap.
 */
export const AttemptConfidenceSchema = z.enum(["guess", "sure"]);
export type AttemptConfidence = z.infer<typeof AttemptConfidenceSchema>;

/**
 * Where an attempt happened (Slice 4). "pretest" attempts are the
 * unscored "chute sem medo" items before theory: graded for
 * immediate feedback, but excluded from mastery, estimates, Elo,
 * error return and accuracy stats. "placement" is the module
 * placement test; "exam" mirrors a non-null examId.
 */
export const AttemptContextSchema = z.enum(["practice", "pretest", "placement", "exam"]);
export type AttemptContext = z.infer<typeof AttemptContextSchema>;

/**
 * One answered question (practice or inside an exam). Append-only
 * history: never edited after recording, only soft-deleted.
 * `isCorrect`/`score` are null for ungraded essay attempts.
 * Slice 4 fields are additive with defaults so older
 * .studyprofile files import unchanged.
 */
export const AttemptSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  questionId: z.string().min(1),
  examId: z.string().min(1).nullable(),
  answer: AnswerSchema,
  isCorrect: z.boolean().nullable(),
  score: score01.nullable(),
  answeredAt: isoDateTime,
  durationMs: z.number().int().min(0).max(86_400_000).nullable(),
  confidence: AttemptConfidenceSchema.nullable().default(null),
  context: AttemptContextSchema.default("practice"),
  /** Highest AI hint-ladder level used before answering (0 = none). */
  hintLevel: z.number().int().min(0).max(3).default(0),
});
export type Attempt = z.infer<typeof AttemptSchema>;

/** Defaults for the Slice 4 attempt fields (fixtures/constructors). */
export const ATTEMPT_FIELD_DEFAULTS = {
  confidence: null,
  context: "practice",
  hintLevel: 0,
} as const;

/* ------------------------------------------------------------------ */
/* Exams (simulados)                                                   */
/* ------------------------------------------------------------------ */

export const ExamStatusSchema = z.enum(["in_progress", "finished", "abandoned"]);
export type ExamStatus = z.infer<typeof ExamStatusSchema>;

/**
 * How an exam's questions were selected. Empty filter arrays mean
 * "no restriction". `questionListId` restricts to one question list.
 * `count` is the requested number of questions (fewer may exist).
 */
export const ExamConfigSchema = z.object({
  subjectIds: z.array(z.string().min(1)).max(200).default([]),
  topicIds: z.array(z.string().min(1)).max(500).default([]),
  difficulties: z.array(DifficultySchema).max(3).default([]),
  types: z.array(QuestionTypeSchema).max(5).default([]),
  questionListId: z.string().min(1).nullable().default(null),
  count: z.number().int().min(1).max(500),
  timeLimitSeconds: z.number().int().min(1).max(86_400).nullable().default(null),
  shuffle: z.boolean().default(true),
});
export type ExamConfig = z.infer<typeof ExamConfigSchema>;
/** Exam config as constructed by callers (filter defaults optional). */
export type ExamConfigInput = z.input<typeof ExamConfigSchema>;

export const ExamSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  config: ExamConfigSchema,
  status: ExamStatusSchema,
  startedAt: isoDateTime.nullable(),
  finishedAt: isoDateTime.nullable(),
  /** Mirrors config.timeLimitSeconds for querying/display. */
  timeLimitSeconds: z.number().int().min(1).max(86_400).nullable(),
  /** Questions actually selected (may be fewer than config.count). */
  totalQuestions: z.number().int().min(0).max(500),
  /** Set on finish: fully-correct answers; null while in progress. */
  correctCount: z.number().int().min(0).max(500).nullable(),
  /** Set on finish: mean score over all questions (unanswered = 0). */
  score: score01.nullable(),
});
export type Exam = z.infer<typeof ExamSchema>;

export const ExamQuestionSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  examId: z.string().min(1),
  questionId: z.string().min(1),
  sortOrder,
  /** The attempt that currently answers this slot; null if unanswered. */
  attemptId: z.string().min(1).nullable(),
  /**
   * R2.10: frozen copy of the question as it was when the exam was
   * created, so editing (or deleting) the bank question afterwards
   * never corrupts exam history/review or the meaning of recorded
   * answers. Null for exams created before this field existed —
   * those fall back to the live question. Additive with a default
   * so older .studyprofile files import unchanged.
   */
  questionSnapshot: QuestionSchema.nullable().default(null),
});
export type ExamQuestion = z.infer<typeof ExamQuestionSchema>;

/* ------------------------------------------------------------------ */
/* Flashcards and spaced repetition (SM-2 variant, decision D9)        */
/* ------------------------------------------------------------------ */

export const FlashcardStateSchema = z.enum(["new", "learning", "review", "relearning"]);
export type FlashcardState = z.infer<typeof FlashcardStateSchema>;

export const FlashcardGradeSchema = z.enum(["again", "hard", "good", "easy"]);
export type FlashcardGrade = z.infer<typeof FlashcardGradeSchema>;

/** SM-2 quality (0–5) each UI grade maps to. Quality < 3 is a lapse. */
export const GRADE_QUALITY: Record<FlashcardGrade, number> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

export const INITIAL_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;
export const MAX_EASE_FACTOR = 2.8;
/** Delay before a lapsed/failed card is shown again (same session). */
export const AGAIN_DELAY_MINUTES = 10;
/** Interval granted when a new card is first graded `easy`. */
export const EASY_GRADUATING_INTERVAL_DAYS = 4;
/** Hard reviews grow the interval by this factor instead of the ease. */
export const HARD_INTERVAL_FACTOR = 1.2;
/** Easy reviews multiply the ease-grown interval by this bonus. */
export const EASY_INTERVAL_BONUS = 1.3;

export const FlashcardSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  subjectId: z.string().min(1),
  topicId: z.string().min(1).nullable(),
  front: z.string().trim().min(1).max(10_000),
  back: z.string().trim().min(1).max(20_000),
  source: ContentSourceSchema,
  aiProvider: z.string().min(1).max(60).nullable(),
  aiModel: z.string().min(1).max(120).nullable(),
  /* Scheduling state (SM-2 variant; see scheduleFlashcard). */
  state: FlashcardStateSchema,
  /** When the card next becomes due. New cards are due immediately. */
  dueAt: isoDateTime,
  /** Current interval in days; 0 while in (re)learning steps. */
  intervalDays: z.number().min(0).max(36_500),
  easeFactor: z.number().min(MIN_EASE_FACTOR).max(MAX_EASE_FACTOR),
  /** Consecutive passing reviews since the last lapse. */
  repetitions: z.number().int().min(0).max(100_000),
  /** Times a review-state card was forgotten (`again`). */
  lapses: z.number().int().min(0).max(100_000),
  lastReviewedAt: isoDateTime.nullable(),
  /* Reserved for a future FSRS migration; always null under SM-2. */
  stability: z.number().positive().nullable(),
  difficultyState: z.number().min(1).max(10).nullable(),
});
export type Flashcard = z.infer<typeof FlashcardSchema>;

/** The scheduling subset of a flashcard the scheduler reads/writes. */
export type FlashcardScheduling = Pick<
  Flashcard,
  | "state"
  | "dueAt"
  | "intervalDays"
  | "easeFactor"
  | "repetitions"
  | "lapses"
  | "lastReviewedAt"
  | "stability"
  | "difficultyState"
>;

/** Scheduling state for a newly created card: due immediately. */
export function initialScheduling(now: Date = new Date()): FlashcardScheduling {
  return {
    state: "new",
    dueAt: now.toISOString(),
    intervalDays: 0,
    easeFactor: INITIAL_EASE_FACTOR,
    repetitions: 0,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
  };
}

export function isFlashcardDue(
  card: Pick<Flashcard, "dueAt" | "deletedAt">,
  now: Date = new Date(),
): boolean {
  return card.deletedAt === null && card.dueAt <= now.toISOString();
}

export const FlashcardReviewSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  flashcardId: z.string().min(1),
  grade: FlashcardGradeSchema,
  reviewedAt: isoDateTime,
  previousIntervalDays: z.number().min(0).max(36_500),
  nextIntervalDays: z.number().min(0).max(36_500),
  previousState: FlashcardStateSchema,
  nextState: FlashcardStateSchema,
  /** Ease factor after this review. */
  easeFactor: z.number().min(MIN_EASE_FACTOR).max(MAX_EASE_FACTOR),
  durationMs: z.number().int().min(0).max(86_400_000).nullable(),
});
export type FlashcardReview = z.infer<typeof FlashcardReviewSchema>;

export interface ScheduleResult {
  /** Updated scheduling state to persist on the flashcard. */
  scheduling: FlashcardScheduling;
  /** Fields for the append-only review record (ids added by caller). */
  review: Pick<
    FlashcardReview,
    | "grade"
    | "reviewedAt"
    | "previousIntervalDays"
    | "nextIntervalDays"
    | "previousState"
    | "nextState"
    | "easeFactor"
  >;
}

const DAY_MS = 86_400_000;
const roundEase = (value: number) =>
  Math.min(MAX_EASE_FACTOR, Math.max(MIN_EASE_FACTOR, Math.round(value * 10_000) / 10_000));

/** Classic SM-2 ease update for a quality grade, clamped to [1.3, 2.8]. */
function updatedEase(easeFactor: number, grade: FlashcardGrade): number {
  const q = GRADE_QUALITY[grade];
  return roundEase(easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
}

/**
 * Schedule the next review of a flashcard (SM-2 variant, D9).
 * Pure and deterministic: no fuzz, no randomness, no overdue bonus.
 *
 * Exact behavior:
 * - Grades map to SM-2 quality: again=1, hard=3, good=4, easy=5.
 *   `again` (quality < 3) is a lapse/failure; the rest pass.
 * - Ease factor starts at 2.5, is clamped to [1.3, 2.8], and is
 *   updated with the classic SM-2 formula
 *   `EF += 0.1 - (5-q) * (0.08 + (5-q) * 0.02)`
 *   (again −0.54, hard −0.14, good ±0, easy +0.10) — but only when
 *   the card was in `review` state, so learning steps cannot drive
 *   a new card into "ease hell" before it graduates.
 * - Failure (`again`): repetitions reset to 0, interval 0, due again
 *   in 10 minutes. State: new→learning, learning→learning,
 *   review→relearning (and `lapses` increments only for this case),
 *   relearning→relearning.
 * - Pass: repetitions increments and the card is in `review` state.
 *   Interval by new repetition count: 1st pass → 1 day (4 days if
 *   graded `easy`, the graduating bonus), 2nd pass → 6 days, later
 *   passes → previous interval grown by a grade factor, rounded to
 *   whole days, minimum 1: hard ×1.2, good ×easeFactor,
 *   easy ×easeFactor×1.3 (ease after this review's update).
 *   This also applies after a lapse: relearning restarts the
 *   1d → 6d → ease-multiplied progression.
 * - `dueAt` is `now + interval` exactly (time of day preserved);
 *   `lastReviewedAt` is `now`. `stability`/`difficultyState` pass
 *   through untouched (reserved for FSRS).
 */
export function scheduleFlashcard(
  card: FlashcardScheduling,
  grade: FlashcardGrade,
  now: Date = new Date(),
): ScheduleResult {
  const reviewedAt = now.toISOString();
  const previousState = card.state;
  const easeFactor =
    previousState === "review" ? updatedEase(card.easeFactor, grade) : roundEase(card.easeFactor);

  let scheduling: FlashcardScheduling;
  if (grade === "again") {
    scheduling = {
      state:
        previousState === "review" || previousState === "relearning" ? "relearning" : "learning",
      dueAt: new Date(now.getTime() + AGAIN_DELAY_MINUTES * 60_000).toISOString(),
      intervalDays: 0,
      easeFactor,
      repetitions: 0,
      lapses: card.lapses + (previousState === "review" ? 1 : 0),
      lastReviewedAt: reviewedAt,
      stability: card.stability,
      difficultyState: card.difficultyState,
    };
  } else {
    const repetitions = card.repetitions + 1;
    let intervalDays: number;
    if (repetitions === 1) {
      intervalDays = grade === "easy" ? EASY_GRADUATING_INTERVAL_DAYS : 1;
    } else if (repetitions === 2) {
      intervalDays = 6;
    } else {
      const factor =
        grade === "hard"
          ? HARD_INTERVAL_FACTOR
          : grade === "easy"
            ? easeFactor * EASY_INTERVAL_BONUS
            : easeFactor;
      intervalDays = Math.max(1, Math.round(card.intervalDays * factor));
    }
    scheduling = {
      state: "review",
      dueAt: new Date(now.getTime() + intervalDays * DAY_MS).toISOString(),
      intervalDays,
      easeFactor,
      repetitions,
      lapses: card.lapses,
      lastReviewedAt: reviewedAt,
      stability: card.stability,
      difficultyState: card.difficultyState,
    };
  }

  return {
    scheduling,
    review: {
      grade,
      reviewedAt,
      previousIntervalDays: card.intervalDays,
      nextIntervalDays: scheduling.intervalDays,
      previousState,
      nextState: scheduling.state,
      easeFactor: scheduling.easeFactor,
    },
  };
}

/**
 * What each grade would do to this card right now — for labeling the
 * review buttons in the UI ("again · 10min", "good · 6d", ...).
 */
export function previewSchedule(
  card: FlashcardScheduling,
  now: Date = new Date(),
  options: SchedulingOptions = {},
): Record<FlashcardGrade, ScheduleResult> {
  return {
    again: scheduleFlashcardWith(card, "again", now, options),
    hard: scheduleFlashcardWith(card, "hard", now, options),
    good: scheduleFlashcardWith(card, "good", now, options),
    easy: scheduleFlashcardWith(card, "easy", now, options),
  };
}

/* ------------------------------------------------------------------ */
/* FSRS scheduling (Refinement 2 R2.17, decision D9 follow-through)   */
/* ------------------------------------------------------------------ */

/**
 * FSRS-5 default parameters (the published w vector). Grades map
 * again=1, hard=2, good=3, easy=4.
 *
 * The memory-state formulas are delegated to ts-fsrs 5.4.2 (MIT,
 * pinned exact in packages/core; pure JS, no native/WASI optimizer
 * binding — see docs/TS-FSRS-SPIKE.md). Only `FSRSAlgorithm` (the
 * formula engine) is used, configured with these 19 FSRS-5
 * parameters, so stored stability/difficulty and fitted parameter
 * vectors keep their exact FSRS-5 meaning: no card migration, due
 * dates untouched until the next review. goStudy keeps owning the
 * state machine below (again → 10-minute (re)learning, passes →
 * review), the SM-2 ease bookkeeping, migration replay and the
 * on-device optimizer; ts-fsrs' own learning-steps scheduler,
 * fuzz and FSRS-6 defaults are deliberately not used.
 */
export const FSRS_DEFAULT_PARAMETERS: readonly number[] = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
  1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
export const FSRS_DEFAULT_RETENTION = 0.9;
export const FSRS_RETENTION_OPTIONS = [0.8, 0.85, 0.9, 0.95] as const;

export type SchedulingAlgorithm = "sm2" | "fsrs";

export interface SchedulingOptions {
  algorithm?: SchedulingAlgorithm;
  /** FSRS desired retention 0.7–0.97; ignored under SM-2. */
  retention?: number;
  /** Slice 6: per-user fitted FSRS parameters (19 values); defaults when absent/invalid. */
  parameters?: readonly number[];
}

export const clampRetention = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(0.97, Math.max(0.7, value))
    : FSRS_DEFAULT_RETENTION;

type FsrsGrade = 1 | 2 | 3 | 4;
const FSRS_GRADE: Record<FlashcardGrade, FsrsGrade> = { again: 1, hard: 2, good: 3, easy: 4 };
const clampDifficulty = (d: number) => Math.min(10, Math.max(1, d));
const clampStability = (s: number) => Math.min(36_500, Math.max(0.01, s));

export function validFsrsParameters(
  parameters: readonly number[] | null | undefined,
): readonly number[] {
  if (
    !parameters ||
    parameters.length !== FSRS_DEFAULT_PARAMETERS.length ||
    parameters.some((value) => !Number.isFinite(value) || value < 0 || value > 100)
  ) {
    return FSRS_DEFAULT_PARAMETERS;
  }
  return parameters;
}

/**
 * ts-fsrs algorithm instances, cached per parameter-vector identity
 * (the optimizer replays whole histories per candidate vector, and
 * previews schedule all four grades with one vector).
 */
const fsrsAlgorithmCache = new WeakMap<readonly number[], Map<number, FSRSAlgorithm>>();

function fsrsAlgorithm(
  w: readonly number[],
  retention: number = FSRS_DEFAULT_RETENTION,
): FSRSAlgorithm {
  const parameters = validFsrsParameters(w);
  const clampedRetention = clampRetention(retention);
  let byRetention = fsrsAlgorithmCache.get(parameters);
  if (!byRetention) {
    byRetention = new Map();
    fsrsAlgorithmCache.set(parameters, byRetention);
  }
  let algorithm = byRetention.get(clampedRetention);
  if (!algorithm) {
    algorithm = new FSRSAlgorithm(
      generatorParameters({
        // ts-fsrs 5.x runs the FSRS-6 engine; appending the FSRS-6
        // slots w19=0 / w20=0.5 (decay -0.5) makes it compute exact
        // FSRS-5 with our 19 parameters — the same values upstream
        // migrateParameters fills in, passed explicitly so it does
        // not log its migration notice. Upstream also clips each
        // parameter to its published FSRS bounds, so an extreme
        // imported fitted vector is tamed instead of trusted raw.
        w: [...parameters, 0, 0.5],
        request_retention: clampedRetention,
        maximum_interval: 36_500,
        enable_fuzz: false,
        // goStudy owns the (re)learning steps and state machine;
        // same-day stability is applied explicitly in fsrsNextState.
        // (With short-term on, upstream would also force w19 >= 0.01
        // and cap post-lapse stability, drifting from FSRS-5.)
        enable_short_term: false,
      }),
    );
    byRetention.set(clampedRetention, algorithm);
  }
  return algorithm;
}

/** Retrievability after `elapsedDays` at stability `s`. */
export function fsrsRetrievability(elapsedDays: number, stability: number): number {
  if (!(stability > 0)) return 0;
  return fsrsAlgorithm(FSRS_DEFAULT_PARAMETERS).forgetting_curve(
    Math.max(0, elapsedDays),
    stability,
  );
}

/** Interval (whole days, ≥1) at which retrievability hits `retention`. */
export function fsrsIntervalDays(stability: number, retention: number): number {
  return fsrsAlgorithm(FSRS_DEFAULT_PARAMETERS, retention).next_interval(stability, 0);
}

/**
 * One FSRS memory-state step. `elapsedDays` is time since the last
 * review (fractional ok). Same-day reviews (<1 day on a card that
 * already has stability) use the short-term formula. Parity with
 * the previous in-repo FSRS-5 implementation is exact for new
 * cards and elapsed >= 1 day; the one deliberate difference is
 * same-day `hard`: ts-fsrs floors the short-term multiplier at 1
 * for hard-or-better, so a recalled card no longer loses stability
 * for being graded hard within the day (interval unchanged in the
 * representative cases — see test/fsrs-parity.test.ts).
 */
export function fsrsNextState(
  state: { stability: number; difficulty: number } | null,
  grade: FlashcardGrade,
  elapsedDays: number,
  w: readonly number[] = FSRS_DEFAULT_PARAMETERS,
): { stability: number; difficulty: number } {
  const g = FSRS_GRADE[grade];
  const algorithm = fsrsAlgorithm(w);
  if (!state) {
    const next = algorithm.next_state(null, 0, g);
    return {
      stability: clampStability(next.stability),
      difficulty: clampDifficulty(next.difficulty),
    };
  }
  // Clamp into the valid memory-state box first: ts-fsrs throws on
  // stability < 0.001 or difficulty < 1, and a legacy/imported card
  // must stay schedulable instead of crashing the review session.
  const s = clampStability(state.stability);
  const d = clampDifficulty(state.difficulty);
  if (elapsedDays < 1) {
    return {
      stability: clampStability(algorithm.next_short_term_stability(s, g)),
      difficulty: clampDifficulty(algorithm.next_difficulty(d, g)),
    };
  }
  const next = algorithm.next_state({ stability: s, difficulty: d }, elapsedDays, g);
  return {
    stability: clampStability(next.stability),
    difficulty: clampDifficulty(next.difficulty),
  };
}

/**
 * Schedule with FSRS. State machine mirrors SM-2 so the UI/session
 * flow is unchanged: `again` → (re)learning, due in 10 minutes,
 * interval 0; passes → review with the FSRS interval at the target
 * retention. `easeFactor` keeps updating by the SM-2 rule so the
 * review history stays interpretable and an SM-2 fallback remains
 * possible; `stability`/`difficultyState` are the FSRS state.
 * A card without FSRS state (new, or pre-migration) initializes
 * from this grade.
 */
export function scheduleFlashcardFsrs(
  card: FlashcardScheduling,
  grade: FlashcardGrade,
  now: Date = new Date(),
  retention: number = FSRS_DEFAULT_RETENTION,
  parameters: readonly number[] = FSRS_DEFAULT_PARAMETERS,
): ScheduleResult {
  const reviewedAt = now.toISOString();
  const previousState = card.state;
  const easeFactor =
    previousState === "review" ? updatedEase(card.easeFactor, grade) : roundEase(card.easeFactor);
  const elapsedDays = card.lastReviewedAt
    ? Math.max(0, (now.getTime() - Date.parse(card.lastReviewedAt)) / DAY_MS)
    : 0;
  const prior =
    card.stability !== null && card.difficultyState !== null
      ? { stability: card.stability, difficulty: card.difficultyState }
      : null;
  const next = fsrsNextState(
    prior,
    grade,
    prior ? elapsedDays : 0,
    validFsrsParameters(parameters),
  );
  let scheduling: FlashcardScheduling;
  if (grade === "again") {
    scheduling = {
      state:
        previousState === "review" || previousState === "relearning" ? "relearning" : "learning",
      dueAt: new Date(now.getTime() + AGAIN_DELAY_MINUTES * 60_000).toISOString(),
      intervalDays: 0,
      easeFactor,
      repetitions: 0,
      lapses: card.lapses + (previousState === "review" ? 1 : 0),
      lastReviewedAt: reviewedAt,
      stability: next.stability,
      difficultyState: next.difficulty,
    };
  } else {
    const intervalDays = fsrsIntervalDays(next.stability, retention);
    scheduling = {
      state: "review",
      dueAt: new Date(now.getTime() + intervalDays * DAY_MS).toISOString(),
      intervalDays,
      easeFactor,
      repetitions: card.repetitions + 1,
      lapses: card.lapses,
      lastReviewedAt: reviewedAt,
      stability: next.stability,
      difficultyState: next.difficulty,
    };
  }
  return {
    scheduling,
    review: {
      grade,
      reviewedAt,
      previousIntervalDays: card.intervalDays,
      nextIntervalDays: scheduling.intervalDays,
      previousState,
      nextState: scheduling.state,
      easeFactor: scheduling.easeFactor,
    },
  };
}

/** Dispatch to the active algorithm (default SM-2, the pre-R2.17 rule). */
export function scheduleFlashcardWith(
  card: FlashcardScheduling,
  grade: FlashcardGrade,
  now: Date = new Date(),
  options: SchedulingOptions = {},
): ScheduleResult {
  return options.algorithm === "fsrs"
    ? scheduleFlashcardFsrs(
        card,
        grade,
        now,
        clampRetention(options.retention),
        options.parameters ?? FSRS_DEFAULT_PARAMETERS,
      )
    : scheduleFlashcard(card, grade, now);
}

/**
 * Derive FSRS state for one existing card (R2.17 migration).
 * Preferred: replay the append-only review history (grades +
 * timestamps) through FSRS — the exact input D9 reserved it for.
 * Without history, derive from SM-2 state: stability ≈ current
 * interval (at 90% retention interval = stability), difficulty
 * mapped from ease. New/never-reviewed cards stay null (FSRS
 * initializes on first grade). Due date and interval are NOT
 * touched by migration — the next review reschedules.
 */
export function migrateCardToFsrs(
  card: FlashcardScheduling,
  history: readonly Pick<FlashcardReview, "grade" | "reviewedAt">[],
): { stability: number | null; difficultyState: number | null } {
  if (card.stability !== null && card.difficultyState !== null) {
    return { stability: card.stability, difficultyState: card.difficultyState };
  }
  const sorted = [...history].sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
  if (sorted.length > 0) {
    let state: { stability: number; difficulty: number } | null = null;
    let previousAt: number | null = null;
    for (const review of sorted) {
      const at = Date.parse(review.reviewedAt);
      const elapsed = previousAt === null ? 0 : Math.max(0, (at - previousAt) / DAY_MS);
      state = fsrsNextState(state, review.grade, state ? elapsed : 0);
      previousAt = at;
    }
    if (state) return { stability: state.stability, difficultyState: state.difficulty };
  }
  if (card.state === "new" && card.lastReviewedAt === null) {
    return { stability: null, difficultyState: null };
  }
  const stability = clampStability(card.intervalDays > 0 ? card.intervalDays : 1);
  const difficultyState = clampDifficulty(12 - 4 * card.easeFactor);
  return { stability, difficultyState };
}

export interface FsrsMigrationValidation {
  ok: boolean;
  problems: string[];
}

/**
 * Validate a whole-deck migration before applying it: every card
 * that had reviews must end with finite stability > 0 and difficulty
 * in [1,10]; due dates/intervals must be unchanged. Any problem →
 * caller aborts and stays on SM-2 (the documented fallback).
 */
export function validateFsrsMigration(
  before: readonly (FlashcardScheduling & { id: string })[],
  after: readonly (FlashcardScheduling & { id: string })[],
): FsrsMigrationValidation {
  const problems: string[] = [];
  if (before.length !== after.length) problems.push("card count changed");
  const afterById = new Map(after.map((c) => [c.id, c]));
  for (const card of before) {
    const next = afterById.get(card.id);
    if (!next) {
      problems.push(`card ${card.id} missing after migration`);
      continue;
    }
    if (next.dueAt !== card.dueAt) problems.push(`card ${card.id} due date moved`);
    if (next.intervalDays !== card.intervalDays) problems.push(`card ${card.id} interval changed`);
    const reviewed = card.lastReviewedAt !== null || card.state !== "new";
    if (reviewed) {
      if (next.stability === null || !Number.isFinite(next.stability) || next.stability <= 0) {
        problems.push(`card ${card.id} has invalid stability`);
      }
      if (
        next.difficultyState === null ||
        !Number.isFinite(next.difficultyState) ||
        next.difficultyState < 1 ||
        next.difficultyState > 10
      ) {
        problems.push(`card ${card.id} has invalid difficulty`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

/* ------------------------------------------------------------------ */
/* Slice 6: FSRS optimizer + leech handling                            */
/* ------------------------------------------------------------------ */

/**
 * Per-user FSRS fitting, honestly gated: below the minimum sample
 * the published defaults stay (fitting noise would hurt), and even
 * above it the fitted vector is shrunk toward the defaults with
 * weight n/(n+1000), so a few hundred reviews only nudge the
 * parameters. The fit minimizes log-loss of predicted
 * retrievability vs actual recall (again = forgotten) by
 * coordinate descent over the 19 parameters with a shrinkage
 * penalty; it is accepted only if it beats the defaults on the
 * same history. Deterministic, on-device, no network.
 */
export const FSRS_OPTIMIZER_MIN_REVIEWS = 300;
export const FSRS_OPTIMIZER_MIN_CARDS = 20;
export const FSRS_SHRINKAGE_PRIOR_WEIGHT = 1000;

export interface FsrsReviewPoint {
  grade: FlashcardGrade;
  reviewedAt: string;
}

export interface FsrsFitResult {
  /** Parameters to use (defaults when gated out or not better). */
  parameters: number[];
  fitted: boolean;
  reason: "fitted" | "insufficient-sample" | "no-improvement";
  reviews: number;
  cards: number;
  /** Mean log-loss of defaults vs fitted on the same history. */
  defaultLogLoss: number | null;
  fittedLogLoss: number | null;
  /** 0 = pure defaults, 1 = pure fit (shrinkage weight applied). */
  shrinkageWeight: number;
}

function fsrsLogLoss(
  histories: readonly (readonly FsrsReviewPoint[])[],
  w: readonly number[],
): { loss: number; predictions: number } {
  let total = 0;
  let predictions = 0;
  for (const history of histories) {
    const sorted = [...history].sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
    let state: { stability: number; difficulty: number } | null = null;
    let previousAt: number | null = null;
    for (const review of sorted) {
      const at = Date.parse(review.reviewedAt);
      if (!Number.isFinite(at)) continue;
      const elapsed = previousAt === null ? 0 : Math.max(0, (at - previousAt) / DAY_MS);
      if (state && elapsed >= 1) {
        const r = Math.min(0.999, Math.max(0.001, fsrsRetrievability(elapsed, state.stability)));
        const recalled = review.grade === "again" ? 0 : 1;
        total += -(recalled * Math.log(r) + (1 - recalled) * Math.log(1 - r));
        predictions += 1;
      }
      state = fsrsNextState(state, review.grade, state ? elapsed : 0, w);
      previousAt = at;
    }
  }
  return { loss: predictions === 0 ? Number.POSITIVE_INFINITY : total / predictions, predictions };
}

export function fitFsrsParameters(
  histories: readonly (readonly FsrsReviewPoint[])[],
): FsrsFitResult {
  const cards = histories.filter((history) => history.length > 0).length;
  const reviews = histories.reduce((sum, history) => sum + history.length, 0);
  const base = fsrsLogLoss(histories, FSRS_DEFAULT_PARAMETERS);
  const gated: FsrsFitResult = {
    parameters: [...FSRS_DEFAULT_PARAMETERS],
    fitted: false,
    reason: "insufficient-sample",
    reviews,
    cards,
    defaultLogLoss: Number.isFinite(base.loss) ? base.loss : null,
    fittedLogLoss: null,
    shrinkageWeight: 0,
  };
  if (reviews < FSRS_OPTIMIZER_MIN_REVIEWS || cards < FSRS_OPTIMIZER_MIN_CARDS) return gated;
  if (base.predictions < FSRS_OPTIMIZER_MIN_REVIEWS / 2) return gated;

  // Coordinate descent with shrinking multiplicative steps; the
  // penalty keeps the fit near the defaults (prior), scaled by 1/n.
  const penalty = (w: readonly number[]) =>
    w.reduce((sum, value, index) => {
      const prior = FSRS_DEFAULT_PARAMETERS[index] ?? 0;
      const scale = Math.max(0.1, Math.abs(prior));
      return sum + ((value - prior) / scale) ** 2;
    }, 0) / Math.max(1, base.predictions);
  const objective = (w: readonly number[]) => fsrsLogLoss(histories, w).loss + penalty(w);

  let w = [...FSRS_DEFAULT_PARAMETERS];
  let best = objective(w);
  for (const step of [0.3, 0.15, 0.07, 0.03]) {
    for (let index = 0; index < w.length; index++) {
      for (const direction of [1 + step, 1 - step]) {
        const candidate = [...w];
        candidate[index] = Math.min(100, Math.max(0.001, (candidate[index] ?? 0) * direction));
        const value = objective(candidate);
        if (value < best - 1e-9) {
          w = candidate;
          best = value;
        }
      }
    }
  }

  const fittedLoss = fsrsLogLoss(histories, w).loss;
  if (!Number.isFinite(fittedLoss) || fittedLoss >= base.loss) {
    return {
      ...gated,
      reason: "no-improvement",
      fittedLogLoss: Number.isFinite(fittedLoss) ? fittedLoss : null,
    };
  }
  const weight = reviews / (reviews + FSRS_SHRINKAGE_PRIOR_WEIGHT);
  const shrunk = w.map((value, index) => {
    const prior = FSRS_DEFAULT_PARAMETERS[index] ?? value;
    return prior + weight * (value - prior);
  });
  return {
    parameters: shrunk,
    fitted: true,
    reason: "fitted",
    reviews,
    cards,
    defaultLogLoss: base.loss,
    fittedLogLoss: fittedLoss,
    shrinkageWeight: weight,
  };
}

/* Leech handling (guilt-free) --------------------------------------- */

/**
 * A "leech" is a card that keeps being forgotten. Detection is a
 * signal to change strategy (split, rephrase, add an example, rest
 * it), never a failure label: copy stays guilt-free, the card is
 * capped in review sessions so it cannot crowd out everything
 * else, and nothing is auto-deleted or auto-suspended forever.
 */
export const LEECH_LAPSE_THRESHOLD = 8;
export const LEECH_AGAIN_RATIO = 0.5;
export const LEECH_MIN_REVIEWS = 10;
export const LEECH_SESSION_CAP = 3;

export interface LeechAssessment {
  isLeech: boolean;
  lapses: number;
  againCount: number;
  reviews: number;
  againRatio: number;
  /** Suggested next steps, guilt-free, in priority order. */
  actions: readonly ("split" | "rephrase" | "example" | "rest")[];
}

export function assessLeech(
  card: Pick<Flashcard, "lapses">,
  history: readonly Pick<FlashcardReview, "grade">[],
): LeechAssessment {
  const reviews = history.length;
  const againCount = history.filter((review) => review.grade === "again").length;
  const againRatio = reviews === 0 ? 0 : againCount / reviews;
  const isLeech =
    card.lapses >= LEECH_LAPSE_THRESHOLD ||
    (reviews >= LEECH_MIN_REVIEWS && againRatio >= LEECH_AGAIN_RATIO && againCount >= 5);
  return {
    isLeech,
    lapses: card.lapses,
    againCount,
    reviews,
    againRatio,
    actions: isLeech ? ["split", "rephrase", "example", "rest"] : [],
  };
}

/**
 * Cap leeches in a due queue: at most LEECH_SESSION_CAP leeches per
 * session, the rest wait for later sessions (still due, never
 * dropped). Non-leech order is preserved.
 */
export function capLeechesInQueue<T extends { id: string }>(
  queue: readonly T[],
  leechIds: ReadonlySet<string>,
  cap: number = LEECH_SESSION_CAP,
): { session: T[]; deferred: T[] } {
  const session: T[] = [];
  const deferred: T[] = [];
  let leechesTaken = 0;
  for (const card of queue) {
    if (leechIds.has(card.id)) {
      if (leechesTaken >= cap) {
        deferred.push(card);
        continue;
      }
      leechesTaken += 1;
    }
    session.push(card);
  }
  return { session, deferred };
}
