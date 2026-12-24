/**
 * ENEM essay submissions + AI correction (Refinement 1, R1.9).
 * The correction is a formative AI estimate, never an official INEP
 * grade; the entity stores the student's own text, the validated
 * per-competency result (C1-C5, 0-200 each, INEP levels), and the
 * provider/model provenance. Pure TypeScript like the rest of core.
 */
import { z } from "zod";

const isoDateTime = z.string().datetime({ offset: true });

const mergeFields = {
  id: z.string().min(1),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
};

export const ESSAY_COMPETENCY_IDS = ["C1", "C2", "C3", "C4", "C5"] as const;
export type EssayCompetencyId = (typeof ESSAY_COMPETENCY_IDS)[number];

/** INEP competency levels: 0, 40, 80, 120, 160, 200. */
export const ESSAY_COMPETENCY_LEVELS = [0, 40, 80, 120, 160, 200] as const;

export const EssayCompetencyScoreSchema = z.object({
  id: z.enum(ESSAY_COMPETENCY_IDS),
  /** 0-200 on an INEP level (validated/snapped before storage). */
  score: z
    .number()
    .int()
    .min(0)
    .max(200)
    .refine((value) => (ESSAY_COMPETENCY_LEVELS as readonly number[]).includes(value), {
      message: "competency score must be an INEP level (0/40/80/120/160/200)",
    }),
  comment: z.string().trim().min(1).max(2000),
});
export type EssayCompetencyScore = z.infer<typeof EssayCompetencyScoreSchema>;

export const EssayCorrectionSchema = z
  .object({
    competencies: z.array(EssayCompetencyScoreSchema).length(5),
    /** Sum of the five competencies, 0-1000; always computed, never trusted. */
    total: z.number().int().min(0).max(1000),
    strengths: z.array(z.string().trim().min(1).max(1000)).min(1).max(6),
    fixes: z.array(z.string().trim().min(1).max(1000)).min(1).max(6),
    weakestParagraph: z.object({
      /** 1-based paragraph index in the student's text. */
      index: z.number().int().min(1).max(50),
      rewrite: z.string().trim().min(1).max(5000),
      why: z.string().trim().min(1).max(2000),
    }),
    overallComment: z.string().trim().min(1).max(3000),
  })
  .refine(
    (correction) =>
      correction.total ===
      correction.competencies.reduce((sum, competency) => sum + competency.score, 0),
    { message: "total must equal the sum of the five competencies" },
  )
  .refine(
    (correction) =>
      ESSAY_COMPETENCY_IDS.every((id) =>
        correction.competencies.some((competency) => competency.id === id),
      ),
    { message: "competencies must cover C1-C5 exactly once" },
  );
export type EssayCorrection = z.infer<typeof EssayCorrectionSchema>;

export const EssaySubmissionSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  /** Essay theme/prompt the student wrote about; null when not given. */
  theme: z.string().trim().min(1).max(500).nullable(),
  /** The student's own essay text. Local except the correction request. */
  text: z.string().trim().min(1).max(60_000),
  correction: EssayCorrectionSchema.nullable(),
  /** AI provenance of the correction; null while uncorrected. */
  aiProvider: z.string().min(1).max(60).nullable(),
  aiModel: z.string().min(1).max(120).nullable(),
  correctedAt: isoDateTime.nullable(),
});
export type EssaySubmission = z.infer<typeof EssaySubmissionSchema>;
