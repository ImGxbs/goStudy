/**
 * Refinement 2 Slice A persistence (migration v6): question
 * annotation/metadata columns (R2.10/R2.12/R2.14), exam question
 * snapshots (R2.10), and tag assignments extended to questions and
 * flashcards (R2.18).
 *
 * Additive only: new nullable/defaulted columns, plus a rebuild of
 * `tag_assignment` that copies every existing row verbatim and only
 * widens its entity_type CHECK. No existing data is rewritten or
 * dropped; v5 databases upgrade in place (tested from a v5 fixture
 * with live tag assignments).
 */
export const REFINEMENT2A_MIGRATION_SQL = `
  ALTER TABLE question ADD COLUMN bookmarked INTEGER NOT NULL DEFAULT 0
    CHECK (bookmarked IN (0,1));
  ALTER TABLE question ADD COLUMN personal_note TEXT;
  ALTER TABLE question ADD COLUMN edited_at TEXT;
  ALTER TABLE question ADD COLUMN banca TEXT;
  ALTER TABLE question ADD COLUMN exam_year INTEGER
    CHECK (exam_year IS NULL OR (exam_year >= 1900 AND exam_year <= 2100));
  ALTER TABLE question ADD COLUMN orgao TEXT;
  ALTER TABLE question ADD COLUMN cargo TEXT;
  ALTER TABLE question ADD COLUMN area TEXT;
  CREATE INDEX idx_question_bookmarked
    ON question (profile_id, bookmarked, deleted_at);
  CREATE INDEX idx_question_metadata
    ON question (profile_id, banca, exam_year, area, deleted_at);

  ALTER TABLE exam_question ADD COLUMN question_snapshot TEXT
    CHECK (question_snapshot IS NULL OR json_valid(question_snapshot));

  CREATE TABLE tag_assignment_v6 (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    tag_id TEXT NOT NULL REFERENCES tag(id),
    entity_type TEXT NOT NULL CHECK (entity_type IN
      ('subject','topic','lesson','note','playlist','question','flashcard')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  INSERT INTO tag_assignment_v6
    (id, profile_id, tag_id, entity_type, entity_id,
     created_at, updated_at, deleted_at, origin_device_id)
  SELECT id, profile_id, tag_id, entity_type, entity_id,
         created_at, updated_at, deleted_at, origin_device_id
  FROM tag_assignment;
  DROP TABLE tag_assignment;
  ALTER TABLE tag_assignment_v6 RENAME TO tag_assignment;
  CREATE INDEX idx_tag_assignment_entity
    ON tag_assignment (entity_type, entity_id, deleted_at);
  CREATE INDEX idx_tag_assignment_tag ON tag_assignment (tag_id, deleted_at);
  CREATE UNIQUE INDEX uq_tag_assignment_live
    ON tag_assignment (tag_id, entity_type, entity_id) WHERE deleted_at IS NULL;
`;
