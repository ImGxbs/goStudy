/**
 * ENEM essay persistence (Refinement 1, R1.9): additive migration v5.
 * The student's text and the validated AI correction (JSON) live in
 * one profile-scoped table with tombstones, merge-ready like every
 * other entity; the correction is a formative AI estimate with
 * provider/model provenance, never an official INEP grade.
 */
import {
  EssaySubmissionSchema,
  type DatabaseDriver,
  type EssaySubmission,
} from "@study-platform/core";

import { EntityRepository, MERGE_COLS, mergeParams, type Row } from "./content";

export const ESSAY_MIGRATION_SQL = `
  CREATE TABLE essay_submission (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    theme TEXT,
    text TEXT NOT NULL,
    correction_json TEXT CHECK (correction_json IS NULL OR json_valid(correction_json)),
    ai_provider TEXT,
    ai_model TEXT,
    corrected_at TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_essay_profile ON essay_submission (profile_id, deleted_at, created_at);
`;

export const rowToEssay = (r: Row): EssaySubmission =>
  EssaySubmissionSchema.parse({
    id: r.id,
    profileId: r.profile_id,
    theme: r.theme,
    text: r.text,
    correction:
      typeof r.correction_json === "string" ? (JSON.parse(r.correction_json) as unknown) : null,
    aiProvider: r.ai_provider,
    aiModel: r.ai_model,
    correctedAt: r.corrected_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    originDeviceId: r.origin_device_id,
  });

export class EssayRepository extends EntityRepository<EssaySubmission> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "essay_submission",
      columns: [
        "id",
        "profile_id",
        "theme",
        "text",
        "correction_json",
        "ai_provider",
        "ai_model",
        "corrected_at",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.theme,
        e.text,
        e.correction ? JSON.stringify(e.correction) : null,
        e.aiProvider,
        e.aiModel,
        e.correctedAt,
        ...mergeParams(e),
      ],
      fromRow: rowToEssay,
      parse: (e) => EssaySubmissionSchema.parse(e),
    });
  }

  /** Live essays, newest first (history). */
  async listForProfile(profileId: string, limit = 200): Promise<EssaySubmission[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM essay_submission WHERE profile_id = ? AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT ?`,
      [profileId, limit],
    );
    return rows.map(rowToEssay);
  }
}
