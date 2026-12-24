/**
 * Unofficial-bank marking + cross-source dedup persistence
 * (migration v10, Gabriel 2026-12-23): explicit provenance tier
 * (official/unofficial/own/ai) and preserved source name on every
 * question, so unofficial sources are labeled "banco não oficial"
 * everywhere and dedup can let the official copy win.
 *
 * Additive only: two nullable columns + one index. Existing rows
 * keep NULL and their tier is derived from source/ai_provider
 * (core questionProvenanceTier / PROVENANCE_TIER_SQL below), so no
 * backfill rewrites user data and older .studyprofile files
 * import unchanged.
 */
export const UNOFFICIAL_DEDUP_MIGRATION_SQL = `
  ALTER TABLE question ADD COLUMN provenance_tier TEXT
    CHECK (provenance_tier IS NULL OR provenance_tier IN
      ('official','unofficial','own','ai'));
  ALTER TABLE question ADD COLUMN source_name TEXT;
  CREATE INDEX idx_question_provenance
    ON question (profile_id, provenance_tier, deleted_at);
`;

/**
 * SQL mirror of core questionProvenanceTier for rows whose tier
 * was never stored explicitly (pre-v10). Keep the two in sync:
 * explicit tier wins; only known official providers count as
 * official; any other imported provider is an unofficial bank.
 */
export const PROVENANCE_TIER_SQL = `CASE
  WHEN provenance_tier IS NOT NULL THEN provenance_tier
  WHEN ai_provider = 'gostudy-starter' THEN 'own'
  WHEN source = 'ai' THEN 'ai'
  WHEN source = 'manual' OR ai_provider IS NULL THEN 'own'
  WHEN ai_provider IN ('expanded-bank','enem','official-archive')
    OR ai_provider LIKE 'official-pdf-%' THEN 'official'
  WHEN ai_provider IN ('own-material','anki','offline-pack') THEN 'own'
  ELSE 'unofficial'
END`;
