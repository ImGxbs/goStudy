/**
 * Pre-APK Slice 2 persistence (migration v8):
 * - Dead-video repair: `lesson.video_health` state machine
 *   (unknown/ok/suspect/dead), last probe stamp, consecutive
 *   definitive-failure count, and replacement provenance
 *   (replaced-from ref + stamp). The lesson row itself is repaired
 *   in place, so id/progress/organization/watch state survive.
 * - Report-question quality flag: `question.quality_flagged_at`.
 *   Non-null hides the question from draws/bank/search (enforced
 *   in the repositories); attempts and provenance are preserved.
 * Additive only: new columns with defaults + indexes; existing
 * rows upgrade in place (v7 databases tested).
 */
import type { DatabaseDriver, Lesson } from "@study-platform/core";

import { rowToLesson, type Row } from "./content";

export const SLICE2_MIGRATION_SQL = `
  ALTER TABLE lesson ADD COLUMN video_health TEXT NOT NULL DEFAULT 'unknown'
    CHECK (video_health IN ('unknown','ok','suspect','dead'));
  ALTER TABLE lesson ADD COLUMN video_health_checked_at TEXT;
  ALTER TABLE lesson ADD COLUMN video_health_failures INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE lesson ADD COLUMN video_replaced_from_ref TEXT;
  ALTER TABLE lesson ADD COLUMN video_replaced_at TEXT;
  CREATE INDEX idx_lesson_video_health
    ON lesson (profile_id, provider, video_health, video_health_checked_at, deleted_at);

  ALTER TABLE question ADD COLUMN quality_flagged_at TEXT;
  CREATE INDEX idx_question_quality_flag
    ON question (profile_id, quality_flagged_at, deleted_at);
`;

/**
 * Lessons due a video-health probe, most urgent first, hard-capped
 * in SQL (the per-session budget):
 * 1. dead (confirmed gone — replacement search, no probe needed
 *    first, but the caller re-probes cheaply before replacing);
 * 2. suspect whose confirmation is due (checked before
 *    `suspectBeforeIso`, so a transient private-toggle gets a
 *    second chance on a later session, not minutes later);
 * 3. never probed (unknown) — the 866 prebuilt lessons land here;
 * 4. ok but stale (checked before `okBeforeIso`).
 * Unfinished lessons come before completed ones inside each tier:
 * the video the student is about to tap matters most. Offline
 * safety is the caller's job: a network failure changes nothing.
 */
export async function lessonsDueVideoHealthProbe(
  db: DatabaseDriver,
  profileId: string,
  options: { suspectBeforeIso: string; okBeforeIso: string; cap: number },
): Promise<Lesson[]> {
  const rows = await db.query<Row>(
    `SELECT * FROM lesson
     WHERE profile_id = ? AND deleted_at IS NULL AND provider = 'youtube'
       AND provider_ref IS NOT NULL
       AND (
         video_health = 'dead'
         OR (video_health = 'suspect'
             AND COALESCE(video_health_checked_at, created_at) < ?)
         OR video_health = 'unknown'
         OR (video_health = 'ok'
             AND COALESCE(video_health_checked_at, created_at) < ?)
       )
     ORDER BY
       CASE video_health
         WHEN 'dead' THEN 0
         WHEN 'suspect' THEN 1
         WHEN 'unknown' THEN 2
         ELSE 3
       END ASC,
       CASE WHEN completed_at IS NULL THEN 0 ELSE 1 END ASC,
       COALESCE(video_health_checked_at, created_at) ASC,
       sort_order ASC, created_at ASC
     LIMIT ?`,
    [
      profileId,
      options.suspectBeforeIso,
      options.okBeforeIso,
      Math.min(200, Math.max(0, options.cap)),
    ],
  );
  return rows.map(rowToLesson);
}

export type VideoHealthCounts = Record<Lesson["videoHealth"], number>;

/** Count of live lessons per health state (diagnostics/UI honesty). */
export async function videoHealthCounts(
  db: DatabaseDriver,
  profileId: string,
): Promise<VideoHealthCounts> {
  const rows = await db.query<{ video_health: string; n: number }>(
    `SELECT video_health, COUNT(*) AS n FROM lesson
     WHERE profile_id = ? AND deleted_at IS NULL AND provider = 'youtube'
       AND provider_ref IS NOT NULL
     GROUP BY video_health`,
    [profileId],
  );
  const counts: VideoHealthCounts = {
    unknown: 0,
    ok: 0,
    suspect: 0,
    dead: 0,
  };
  for (const row of rows) {
    if (row.video_health in counts) {
      counts[row.video_health as Lesson["videoHealth"]] = row.n;
    }
  }
  return counts;
}
