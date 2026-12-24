/**
 * Pre-APK Slice 4 persistence (migration v9): learning-science
 * attempt metadata.
 * - `attempt.confidence`: one-tap "Chutei / Tenho certeza"
 *   (guess/sure, null when not tapped) — feeds the hypercorrection
 *   queue and calibration feedback.
 * - `attempt.context`: practice / pretest / placement / exam.
 *   Pretest ("chute sem medo" before theory) is unscored: excluded
 *   from mastery, estimates, Elo, error return and accuracy stats.
 * - `attempt.hint_level`: highest AI hint-ladder level used before
 *   answering (0 = unaided); assisted correct answers do not count
 *   as consolidation evidence.
 * Additive only: new columns with defaults + indexes; existing rows
 * upgrade in place (v8 databases tested). Everything else in
 * Slice 4 (Elo, incidence, consolidation, remediation,
 * discrimination sets, guess detection) is derived on-device from
 * attempt/question/topic history, so it recomputes identically
 * after a .studyprofile import and needs no further schema.
 */
export const SLICE4_MIGRATION_SQL = `
  ALTER TABLE attempt ADD COLUMN confidence TEXT
    CHECK (confidence IS NULL OR confidence IN ('guess','sure'));
  ALTER TABLE attempt ADD COLUMN context TEXT NOT NULL DEFAULT 'practice'
    CHECK (context IN ('practice','pretest','placement','exam'));
  ALTER TABLE attempt ADD COLUMN hint_level INTEGER NOT NULL DEFAULT 0
    CHECK (hint_level >= 0 AND hint_level <= 3);
  CREATE INDEX idx_attempt_context ON attempt (profile_id, context, deleted_at, answered_at);
`;
