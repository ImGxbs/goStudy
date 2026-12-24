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
 * the tier is reconciled against source/provider — a known
 * unofficial provider or AI source can never be relabeled
 * official by the stored tier, and "official" requires a known
 * official provider; any other imported provider is unofficial.
 */
export const PROVENANCE_TIER_SQL = `CASE
  WHEN ai_provider = 'gostudy-starter' THEN 'own'
  WHEN ai_provider IN ('opentdb','mmmlu','oab','poscomp','trivia-api')
    THEN 'unofficial'
  WHEN source = 'ai' THEN 'ai'
  WHEN ai_provider IN ('own-material','anki','offline-pack')
    THEN CASE WHEN provenance_tier = 'unofficial' THEN 'unofficial' ELSE 'own' END
  WHEN ai_provider IN ('expanded-bank','enem','official-archive')
    OR ai_provider LIKE 'official-pdf-%'
    THEN CASE WHEN provenance_tier = 'unofficial' THEN 'unofficial' ELSE 'official' END
  WHEN source = 'manual' OR ai_provider IS NULL
    THEN CASE WHEN provenance_tier IN ('unofficial','ai') THEN provenance_tier ELSE 'own' END
  WHEN provenance_tier IN ('own','ai') THEN provenance_tier
  ELSE 'unofficial'
END`;
