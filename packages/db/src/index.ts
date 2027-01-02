/**
 * Local SQLite persistence (Stage 2, decision D5): typed repositories
 * over raw SQL with an injected driver. No platform driver imports —
 * expo-sqlite (Android), Tauri SQLite (Stage 12), and node:sqlite
 * (tests) all implement the same DatabaseDriver port from core.
 */
import {
  CategoryRepository,
  CONTENT_MIGRATION_SQL,
  CrossProfileWriteError,
  LessonRepository,
  NoteRepository,
  PlaylistItemRepository,
  PlaylistRepository,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
} from "./content";
import {
  AttemptRepository,
  ExamQuestionRepository,
  ExamRepository,
  FlashcardRepository,
  FlashcardReviewRepository,
  LEARNING_MIGRATION_SQL,
  QuestionListItemRepository,
  QuestionListRepository,
  QuestionRepository,
} from "./learning";

export * from "./content";
export * from "./essays";
export * from "./learning";
export * from "./planning";
export * from "./refinement2a";
export * from "./refinement2d";
export * from "./slice2";
export * from "./slice4";
export * from "./unofficial-dedup";

import { ESSAY_MIGRATION_SQL, EssayRepository } from "./essays";
import { REFINEMENT2A_MIGRATION_SQL } from "./refinement2a";
import { REFINEMENT2D_MIGRATION_SQL } from "./refinement2d";
import { SLICE2_MIGRATION_SQL } from "./slice2";
import { SLICE4_MIGRATION_SQL } from "./slice4";
import { UNOFFICIAL_DEDUP_MIGRATION_SQL } from "./unofficial-dedup";
import {
  GoalRepository,
  PLANNING_MIGRATION_SQL,
  StudySessionRepository,
  TaskRepository,
} from "./planning";
import {
  dedupeQuestions,
  DeviceSchema,
  planIncomingDedup,
  PreferenceSchema,
  ProfileSchema,
  type DatabaseDriver,
  type Device,
  type Preference,
  type Profile,
  type Question,
  type ProfileCollection,
} from "@study-platform/core";

export const DATABASE_NAME = "study-platform.db";

/* ------------------------------------------------------------------ */
/* Migrations (forward-only, append-only, PRAGMA user_version)         */
/* ------------------------------------------------------------------ */

export interface Migration {
  version: number;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE profile (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        origin_device_id TEXT NOT NULL
      );
      CREATE INDEX idx_profile_live ON profile (deleted_at, created_at);

      CREATE TABLE device (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        platform TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        origin_device_id TEXT NOT NULL
      );
      CREATE INDEX idx_device_live ON device (deleted_at, created_at);

      CREATE TABLE preferences (
        profile_id TEXT NOT NULL REFERENCES profile(id),
        key TEXT NOT NULL,
        value_json TEXT NOT NULL CHECK (json_valid(value_json)),
        updated_at TEXT NOT NULL,
        origin_device_id TEXT NOT NULL,
        PRIMARY KEY (profile_id, key)
      );
      CREATE INDEX idx_preferences_profile ON preferences (profile_id);

      CREATE TABLE schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    // Stage 4: content organization tables (see content.ts).
    version: 2,
    sql: CONTENT_MIGRATION_SQL,
  },
  {
    // Stage 5: learning system tables (see learning.ts).
    version: 3,
    sql: LEARNING_MIGRATION_SQL,
  },
  {
    // Stage 7: planning tables — task/agenda, goal, study_session
    // (see planning.ts). Forward-only; v3 data is untouched.
    version: 4,
    sql: PLANNING_MIGRATION_SQL,
  },
  {
    // Refinement 1 R1.9: ENEM essay submissions + AI corrections
    // (see essays.ts). Additive; v4 data is untouched.
    version: 5,
    sql: ESSAY_MIGRATION_SQL,
  },
  {
    // Refinement 2 Slice A (R2.10/R2.12/R2.14/R2.18): question
    // bookmark/note/edited/metadata columns, exam question
    // snapshots, tag assignments for questions/flashcards
    // (see refinement2a.ts). Additive; existing rows preserved.
    version: 6,
    sql: REFINEMENT2A_MIGRATION_SQL,
  },
  {
    // Refinement 2 Slice D (R2.6/R2.16/R2.19): task recurrence
    // columns, lesson metadata-refresh stamp, global-search indexes
    // (see refinement2d.ts). Additive; existing rows preserved.
    version: 7,
    sql: REFINEMENT2D_MIGRATION_SQL,
  },
  {
    // Pre-APK Slice 2: dead-video health/replacement columns +
    // report-question quality flag (see slice2.ts). Additive;
    // existing rows preserved, rollback copy taken by M3 hook.
    version: 8,
    sql: SLICE2_MIGRATION_SQL,
  },
  {
    // Pre-APK Slice 4: attempt confidence/context/hint-level
    // columns for learning science + AI guardrails (see slice4.ts).
    // Additive; existing rows preserved, rollback copy by M3 hook.
    version: 9,
    sql: SLICE4_MIGRATION_SQL,
  },
  {
    // Unofficial-bank marking + dedup foundations: explicit
    // provenance tier + source name columns on question
    // (see unofficial-dedup.ts). Additive; existing rows preserved
    // with NULL tier (derived from source/ai_provider).
    version: 10,
    sql: UNOFFICIAL_DEDUP_MIGRATION_SQL,
  },
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export class DatabaseTooNewError extends Error {
  constructor(found: number, supported: number) {
    super(
      `Database schema version ${found} is newer than this app supports (${supported}). Update the app; data was not modified.`,
    );
    this.name = "DatabaseTooNewError";
  }
}

export async function databaseUserVersion(driver: DatabaseDriver): Promise<number> {
  const rows = await driver.query<{ user_version: number }>("PRAGMA user_version");
  return rows[0]?.user_version ?? 0;
}

export interface MigrateOptions {
  /**
   * Pre-APK M3: invoked once, before the first pending migration is
   * applied to an existing database (current > 0), so the app can
   * take a rollback copy of the file. If it throws, no migration runs.
   */
  beforeMigrate?: (info: { fromVersion: number; toVersion: number }) => Promise<void>;
}

/** Apply pending migrations, each in its own transaction. Idempotent. */
export async function migrate(
  driver: DatabaseDriver,
  migrations: readonly Migration[] = MIGRATIONS,
  options: MigrateOptions = {},
): Promise<number> {
  await driver.exec("PRAGMA foreign_keys = ON");
  const current = await databaseUserVersion(driver);
  const latest = migrations.length ? Math.max(...migrations.map((m) => m.version)) : 0;
  if (current > latest) throw new DatabaseTooNewError(current, latest);
  const pending = [...migrations]
    .sort((a, b) => a.version - b.version)
    .filter((migration) => migration.version > current);
  if (pending.length > 0 && current > 0 && options.beforeMigrate) {
    await options.beforeMigrate({ fromVersion: current, toVersion: latest });
  }
  for (const migration of pending) {
    await driver.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
  return latest;
}

export async function integrityCheck(driver: DatabaseDriver): Promise<boolean> {
  const rows = await driver.query<{ integrity_check: string }>("PRAGMA integrity_check");
  const fk = await driver.query<Record<string, unknown>>("PRAGMA foreign_key_check");
  return rows[0]?.integrity_check === "ok" && fk.length === 0;
}

/**
 * Pre-APK M3 open-time check: `quick_check` (structural, bounded)
 * plus foreign-key consistency. Full `integrityCheck` stays for
 * post-import verification. A database that fails this must go to
 * the recovery flow, never into a crash loop.
 */
export async function quickIntegrityCheck(driver: DatabaseDriver): Promise<boolean> {
  const rows = await driver.query<{ quick_check: string }>("PRAGMA quick_check");
  if (rows.length !== 1 || rows[0]?.quick_check !== "ok") return false;
  const fk = await driver.query<Record<string, unknown>>("PRAGMA foreign_key_check");
  return fk.length === 0;
}

/* ------------------------------------------------------------------ */
/* Row mapping (validated with Zod at the boundary)                    */
/* ------------------------------------------------------------------ */

interface ProfileRow {
  id: string;
  display_name: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  origin_device_id: string;
}
interface DeviceRow extends ProfileRow {
  label: string;
  platform: string;
  first_seen_at: string;
}
interface PreferenceRow {
  profile_id: string;
  key: string;
  value_json: string;
  updated_at: string;
  origin_device_id: string;
}

const rowToProfile = (r: ProfileRow): Profile =>
  ProfileSchema.parse({
    id: r.id,
    displayName: r.display_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    originDeviceId: r.origin_device_id,
  });

const rowToDevice = (r: DeviceRow): Device =>
  DeviceSchema.parse({
    id: r.id,
    label: r.label,
    platform: r.platform,
    firstSeenAt: r.first_seen_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    originDeviceId: r.origin_device_id,
  });

const rowToPreference = (r: PreferenceRow): Preference =>
  PreferenceSchema.parse({
    profileId: r.profile_id,
    key: r.key,
    value: JSON.parse(r.value_json) as unknown,
    updatedAt: r.updated_at,
    originDeviceId: r.origin_device_id,
  });

/* ------------------------------------------------------------------ */
/* Repositories                                                        */
/* ------------------------------------------------------------------ */

export class ProfileRepository {
  constructor(private readonly db: DatabaseDriver) {}

  async list(includeDeleted = false): Promise<Profile[]> {
    const rows = await this.db.query<ProfileRow>(
      `SELECT * FROM profile ${includeDeleted ? "" : "WHERE deleted_at IS NULL"} ORDER BY created_at ASC`,
    );
    return rows.map(rowToProfile);
  }

  async get(id: string): Promise<Profile | null> {
    const rows = await this.db.query<ProfileRow>("SELECT * FROM profile WHERE id = ?", [id]);
    return rows[0] ? rowToProfile(rows[0]) : null;
  }

  async upsert(profile: Profile): Promise<void> {
    if (this.db.profileScopeId) {
      throw new CrossProfileWriteError(
        "Profile rows are not writable through a profile-scoped driver",
      );
    }
    const p = ProfileSchema.parse(profile);
    await this.db.run(
      `INSERT INTO profile (id, display_name, created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,
         updated_at=excluded.updated_at, deleted_at=excluded.deleted_at,
         origin_device_id=excluded.origin_device_id`,
      [p.id, p.displayName, p.createdAt, p.updatedAt, p.deletedAt, p.originDeviceId],
    );
  }

  async softDelete(id: string, deletedAt: string): Promise<void> {
    if (this.db.profileScopeId) {
      throw new CrossProfileWriteError(
        "Profile rows are not writable through a profile-scoped driver",
      );
    }
    await this.db.run("UPDATE profile SET deleted_at = ?, updated_at = ? WHERE id = ?", [
      deletedAt,
      deletedAt,
      id,
    ]);
  }
}

export class DeviceRepository {
  constructor(private readonly db: DatabaseDriver) {}

  async list(includeDeleted = false): Promise<Device[]> {
    const rows = await this.db.query<DeviceRow>(
      `SELECT * FROM device ${includeDeleted ? "" : "WHERE deleted_at IS NULL"} ORDER BY created_at ASC`,
    );
    return rows.map(rowToDevice);
  }

  async upsert(device: Device): Promise<void> {
    if (this.db.profileScopeId) {
      throw new CrossProfileWriteError(
        "Device rows are not writable through a profile-scoped driver",
      );
    }
    const d = DeviceSchema.parse(device);
    await this.db.run(
      `INSERT INTO device (id, label, platform, first_seen_at, created_at, updated_at, deleted_at, origin_device_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET label=excluded.label, platform=excluded.platform,
         updated_at=excluded.updated_at, deleted_at=excluded.deleted_at,
         origin_device_id=excluded.origin_device_id`,
      [
        d.id,
        d.label,
        d.platform,
        d.firstSeenAt,
        d.createdAt,
        d.updatedAt,
        d.deletedAt,
        d.originDeviceId,
      ],
    );
  }
}

export class PreferencesRepository {
  constructor(private readonly db: DatabaseDriver) {}

  async listForProfile(profileId: string): Promise<Preference[]> {
    const rows = await this.db.query<PreferenceRow>(
      "SELECT * FROM preferences WHERE profile_id = ? ORDER BY key ASC",
      [profileId],
    );
    return rows.map(rowToPreference);
  }

  async listAll(): Promise<Preference[]> {
    const rows = await this.db.query<PreferenceRow>(
      "SELECT * FROM preferences ORDER BY profile_id ASC, key ASC",
    );
    return rows.map(rowToPreference);
  }

  async get(profileId: string, key: string): Promise<Preference | null> {
    const rows = await this.db.query<PreferenceRow>(
      "SELECT * FROM preferences WHERE profile_id = ? AND key = ?",
      [profileId, key],
    );
    return rows[0] ? rowToPreference(rows[0]) : null;
  }

  async set(preference: Preference): Promise<void> {
    const scope = this.db.profileScopeId;
    if (scope && preference.profileId !== scope) {
      throw new CrossProfileWriteError(
        "Refusing to write a preference belonging to another profile than the active scope",
      );
    }
    const p = PreferenceSchema.parse(preference);
    await this.db.run(
      `INSERT INTO preferences (profile_id, key, value_json, updated_at, origin_device_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(profile_id, key) DO UPDATE SET value_json=excluded.value_json,
         updated_at=excluded.updated_at, origin_device_id=excluded.origin_device_id`,
      [p.profileId, p.key, JSON.stringify(p.value ?? null), p.updatedAt, p.originDeviceId],
    );
  }
}

/** Local-only metadata (active profile, this device id). Never exported as-is. */
export class MetaRepository {
  constructor(private readonly db: DatabaseDriver) {}

  async get(key: string): Promise<string | null> {
    const rows = await this.db.query<{ value: string }>(
      "SELECT value FROM schema_meta WHERE key = ?",
      [key],
    );
    return rows[0]?.value ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    assertMetaWriteScope(this.db, key);
    await this.db.run(
      "INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [key, value],
    );
  }

  /**
   * Pre-APK Slice 3 (data saver): cache inventory/clear. Listing is
   * by literal prefix (substr compare, no LIKE wildcards); deleting
   * goes through the same M1 scope assert as writing, so a scoped
   * driver can never clear another profile's per-profile cache.
   */
  async listByPrefix(prefix: string): Promise<{ key: string; value: string }[]> {
    return this.db.query<{ key: string; value: string }>(
      "SELECT key, value FROM schema_meta WHERE substr(key, 1, length(?)) = ? ORDER BY key",
      [prefix, prefix],
    );
  }

  async delete(key: string): Promise<void> {
    assertMetaWriteScope(this.db, key);
    await this.db.run("DELETE FROM schema_meta WHERE key = ?", [key]);
  }
}

export const META_KEYS = {
  activeProfileId: "active_profile_id",
  thisDeviceId: "this_device_id",
  // Device-level settings fallback (Stage 3): used when no profile is
  // active, and as the restart-safe copy alongside profile preferences.
  // Local-only, like the rest of schema_meta; never exported.
  deviceLocale: "device_setting_locale",
  deviceThemeId: "device_setting_theme_id",
  deviceFontScale: "device_setting_font_scale",
  // Refinement 2 R2.20: motion/haptics device fallback, dual-written
  // with the profile preferences like the settings above.
  deviceReduceMotion: "device_setting_reduce_motion",
  deviceHapticsEnabled: "device_setting_haptics_enabled",
  // Sessão viva: feedback-sound device fallback (off by default).
  deviceFeedbackSoundEnabled: "device_setting_feedback_sound_enabled",
  // Pre-APK Slice 3 (M9 + data saver): device fallback, dual-written
  // with the profile preferences like the settings above.
  deviceLowEndMode: "device_setting_low_end_mode",
  deviceWifiOnlyFills: "device_setting_wifi_only_fills",
  // Liquid Glass intensity device fallback, dual-written like above.
  deviceGlassIntensity: "device_setting_glass_intensity",
  // Stage 6 AI provider/model device fallback (never the API key).
  deviceAiProvider: "device_setting_ai_provider",
  deviceAiModelGemini: "device_setting_ai_model_gemini",
  deviceAiModelOpenRouter: "device_setting_ai_model_openrouter",
  // Stage 7 timer state is device-local (a running timer belongs to
  // this device; it is never exported). Key is suffixed per profile:
  // `${META_KEYS.timerStatePrefix}${profileId}`.
  timerStatePrefix: "timer_state_",
  // UI pass 2: Home featured-rotation launch count. Device-local
  // (schema_meta is never exported); incremented once per cold start.
  homeLaunchCount: "home_launch_count",
  // Keyless discovery: lesson search source ("keyless" default |
  // "official" BYOK) and last community instance that answered.
  // Device-local; schema_meta is never exported.
  lessonSearchSource: "lesson_search_source",
  keylessInstance: "keyless_lesson_instance",
  // Ready-made modules: per-profile preparation status JSON
  // (topicId -> status/counts). Device-local; never exported —
  // the content itself travels in .studyprofile as normal entities.
  // Key is suffixed per profile:
  // `${META_KEYS.modulePrepPrefix}${profileId}`.
  modulePrepPrefix: "module_prep_",
  // Praticar "Questões do dia": per-profile daily records JSON
  // (dateKey -> planned question ids/completion/streak source).
  // Device-local; schema_meta is never exported — attempts travel in
  // .studyprofile as normal entities. Key is suffixed per profile:
  // `${META_KEYS.practiceDailyPrefix}${profileId}`.
  practiceDailyPrefix: "practice_daily_",
  // Learning loops (2026-12-23): per-profile score predictions for
  // calibration (predicted vs actual), device-local JSON list,
  // never exported. Key suffixed per profile.
  calibrationPredictionsPrefix: "calibration_predictions_",
  // Stage 8 achievements: per-profile unlock timestamps JSON
  // (achievementId -> ISO). Device-local; schema_meta is never
  // exported — XP/levels/streaks/achievements themselves are derived
  // from records, so they recompute after profile import. Key is
  // suffixed per profile: `${META_KEYS.achievementsPrefix}${profileId}`.
  achievementsPrefix: "achievements_",
  // Zero-marking auto-track (2026-12-22): per-profile chosen goal
  // track + progressive assembly queue/status JSON. Device-local;
  // schema_meta is never exported — subjects/modules/lessons travel
  // in .studyprofile as normal entities. Key is suffixed per
  // profile: `${META_KEYS.autoTrackPrefix}${profileId}`.
  autoTrackPrefix: "auto_track_",
  // Refinement 1 R1.1/R1.2: guided "Estudar agora" session and the
  // unified continue-where-I-left resume pointer, per profile.
  // Device-local; schema_meta is never exported — attempts, reviews
  // and lesson completion themselves travel as normal entities.
  // Keys are suffixed per profile.
  guidedSessionPrefix: "guided_session_",
  resumeStatePrefix: "resume_state_",
  // Refinement 1 R1.8/R1.10: cached AI summaries/tutor explanations/
  // hints per profile (JSON map). Device-local; schema_meta is never
  // exported — cached AI text is regenerable, essays travel as
  // entities. Key is suffixed per profile.
  aiCachePrefix: "ai_cache_",
  // Refinement 2 Slice D R2.5: automatic-backup configuration JSON
  // (SAF folder URI, schedule, retention, last run/reminder state).
  // Device-local by necessity — a folder URI exists only on this
  // device; schema_meta is never exported. Key suffixed per profile:
  // `${META_KEYS.autoBackupPrefix}${profileId}`.
  autoBackupPrefix: "auto_backup_",
  // In-progress essay draft (theme + text), device-local per
  // profile: `essay_draft_<profileId>`; never exported.
  essayDraftPrefix: "essay_draft_",
  // Refinement 2 Slice D R2.19: last YouTube metadata-refresh run
  // summary JSON, per profile. Device-local; never exported.
  youtubeRefreshPrefix: "youtube_refresh_",
  // Pre-APK Slice 2: reported-question replacement queue JSON
  // (subject/topic/difficulty needs), per profile. Device-local;
  // the flag itself travels on the question entity.
  // Key is suffixed per profile.
  qualityReplacementPrefix: "quality_replacement_",
  // Pre-APK Slice 4: modules whose pre-test ("chute sem medo") the
  // student skipped, JSON array of topic ids, per profile.
  // Device-local; pretest attempts themselves travel as entities.
  pretestSkippedPrefix: "pretest_skipped_",
  // Pre-APK Slice 2: last dead-video repair run summary JSON,
  // per profile. Device-local; health travels on lesson entities.
  videoHealthPrefix: "video_health_",
  // Pre-APK Slice 5 (retention): notification-budget state (decay,
  // last nudge, return/closing acknowledgements, night-review ids)
  // and the resumable micro/night/morning/exam-eve/Sunday session,
  // per profile. Device-local; schema_meta is never exported —
  // attempts/reviews themselves travel as entities.
  // Keys are suffixed per profile.
  retentionStatePrefix: "retention_state_",
  retentionSessionPrefix: "retention_session_",
  // Pre-APK Slice 7 widget preparation: the data snapshot a future
  // standalone Android AppWidget will read (due cards, daily done,
  // next lesson, deep links), per profile. Device-local; schema_meta
  // is never exported. Key is suffixed per profile.
  widgetSnapshotPrefix: "widget_snapshot_",
  // Offline question pack (2026-12-23): per-profile pack state JSON
  // (goal track, status/pause, pack-downloaded question ids, chunk
  // cursor, exhaustion/backoff). Device-local; schema_meta is never
  // exported — pack questions travel as normal imported entities,
  // and an imported profile has no pack ownership record, so its
  // questions are never pack-cleared. Key suffixed per profile:
  // `${META_KEYS.offlinePackPrefix}${profileId}`.
  offlinePackPrefix: "offline_pack_",
  // Repetition fix (Gabriel, 2026-12-25): device-local mirror of
  // the portable `questionExposureState` preference, per profile.
  // The preference is the copy that travels in .studyprofile; this
  // mirror only guards against an older-backup import rolling the
  // registry back (load merges both, max count/last-seen wins).
  // schema_meta is never exported. Key suffixed per profile:
  // `${META_KEYS.questionExposurePrefix}${profileId}`.
  questionExposurePrefix: "question_exposure_",
  // Pilot A motion: date key of the last "Seu dia" completion
  // celebration, per profile. Device-local presentation state;
  // schema_meta is never exported. Key suffixed per profile:
  // `${META_KEYS.homeDayCelebratedPrefix}${profileId}`.
  homeDayCelebratedPrefix: "home_day_celebrated_",
  // Pilot B learning motion: last-seen bar values + week-day /
  // "Seu dia" step light-up record JSON, per profile. Device-local
  // presentation state; schema_meta is never exported. Key
  // suffixed per profile: `${META_KEYS.motionSeenPrefix}${profileId}`.
  motionSeenPrefix: "motion_seen_",
  // Calendar A alert preferences (master switch + per-entry
  // opt-out), per profile. Device-local; schema_meta is never
  // exported. Key suffixed per profile:
  // `${META_KEYS.calendarAlertPrefsPrefix}${profileId}`.
  calendarAlertPrefsPrefix: "calendar_alert_prefs_",
  // Ouvir revisão A (2026-12-29): continue-where-you-left-off
  // pointer + heard ids for the listening queue, per profile.
  // Device-local presentation state; schema_meta is never
  // exported. Key suffixed per profile:
  // `${META_KEYS.listenProgressPrefix}${profileId}`.
  listenProgressPrefix: "listen_progress_",
  // Lei seca B+ (2026-12-29): reading record JSON (read article
  // ids with local date + pinned article of the day), per profile.
  // Device-local; schema_meta is never exported — the anti-spoiler
  // exclusion is a same-device, same-day rule. Key suffixed per
  // profile: `${META_KEYS.leiSecaReadingPrefix}${profileId}`.
  leiSecaReadingPrefix: "lei_seca_reading_",
} as const;

/**
 * M1: per-profile meta keys are `<prefix><profileId>`. A scoped
 * driver may only write its own profile's keys, and never the
 * active-profile pointer itself (profile switching is unscoped and
 * orchestrated by the app guard). Device-level keys stay writable.
 */
function assertMetaWriteScope(driver: DatabaseDriver, key: string): void {
  const scope = driver.profileScopeId;
  if (!scope) return;
  if (key === META_KEYS.activeProfileId) {
    throw new CrossProfileWriteError(
      "The active profile pointer is not writable through a profile-scoped driver",
    );
  }
  const prefixes = [
    ...Object.values(META_KEYS).filter((value) => value.endsWith("_")),
    // Module-prep channel memory (not a META_KEYS entry).
    "lesson_channels:",
  ];
  for (const prefix of prefixes) {
    if (key.startsWith(prefix) && key.slice(prefix.length) !== scope) {
      throw new CrossProfileWriteError(
        `Refusing to write per-profile meta key ${prefix}… for another profile than the active scope`,
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Snapshot export / import apply (transactional)                      */
/* ------------------------------------------------------------------ */

/**
 * Full snapshot incl. tombstones (merge correctness), Stages 2+4+5+7.
 *
 * Pre-APK M2: every collection is read inside ONE transaction, so a
 * backup/export is a consistent point-in-time snapshot — a write
 * landing mid-export can no longer tear the file (e.g. an attempt
 * whose question is missing, or counts that disagree with rows).
 * Reads are sequential on the transaction connection.
 */
export async function exportSnapshot(db: DatabaseDriver): Promise<ProfileCollection> {
  return db.transaction(async (tx) => {
    const profiles = await new ProfileRepository(tx).list(true);
    const devices = await new DeviceRepository(tx).list(true);
    const preferences = await new PreferencesRepository(tx).listAll();
    const categories = await new CategoryRepository(tx).listAll(true);
    const subjects = await new SubjectRepository(tx).listAll(true);
    const topics = await new TopicRepository(tx).listAll(true);
    const lessons = await new LessonRepository(tx).listAll(true);
    const playlists = await new PlaylistRepository(tx).listAll(true);
    const playlistItems = await new PlaylistItemRepository(tx).listAll(true);
    const tags = await new TagRepository(tx).listAll(true);
    const tagAssignments = await new TagAssignmentRepository(tx).listAll(true);
    const notes = await new NoteRepository(tx).listAll(true);
    const questions = await new QuestionRepository(tx).listAll(true);
    const questionLists = await new QuestionListRepository(tx).listAll(true);
    const questionListItems = await new QuestionListItemRepository(tx).listAll(true);
    const attempts = await new AttemptRepository(tx).listAll(true);
    const exams = await new ExamRepository(tx).listAll(true);
    const examQuestions = await new ExamQuestionRepository(tx).listAll(true);
    const flashcards = await new FlashcardRepository(tx).listAll(true);
    const flashcardReviews = await new FlashcardReviewRepository(tx).listAll(true);
    const tasks = await new TaskRepository(tx).listAll(true);
    const goals = await new GoalRepository(tx).listAll(true);
    const studySessions = await new StudySessionRepository(tx).listAll(true);
    const essays = await new EssayRepository(tx).listAll(true);
    return {
      profiles,
      preferences,
      devices,
      categories,
      subjects,
      topics,
      lessons,
      playlists,
      playlistItems,
      tags,
      tagAssignments,
      notes,
      questions,
      questionLists,
      questionListItems,
      attempts,
      exams,
      examQuestions,
      flashcards,
      flashcardReviews,
      tasks,
      goals,
      studySessions,
      essays,
    };
  });
}

export interface ImportCounts {
  inserted: number;
  updated: number;
  unchanged: number;
}

export interface ApplyImportResult {
  profiles: ImportCounts;
  preferences: ImportCounts;
  devices: ImportCounts;
  categories: ImportCounts;
  subjects: ImportCounts;
  topics: ImportCounts;
  lessons: ImportCounts;
  playlists: ImportCounts;
  playlistItems: ImportCounts;
  tags: ImportCounts;
  tagAssignments: ImportCounts;
  notes: ImportCounts;
  questions: ImportCounts;
  questionLists: ImportCounts;
  questionListItems: ImportCounts;
  attempts: ImportCounts;
  exams: ImportCounts;
  examQuestions: ImportCounts;
  flashcards: ImportCounts;
  flashcardReviews: ImportCounts;
  tasks: ImportCounts;
  goals: ImportCounts;
  studySessions: ImportCounts;
  essays: ImportCounts;
  /** Incoming questions dropped as cross-source duplicates (official wins). */
  duplicatesRemoved: number;
}

const emptyCounts = (): ImportCounts => ({ inserted: 0, updated: 0, unchanged: 0 });

/**
 * Cross-source question dedup for profile import (Gabriel,
 * 2026-12-23): an imported question duplicating a banked one (or
 * another imported one) never creates a second row. The official
 * copy wins: an incoming official copy replaces an unofficial/AI
 * banked copy in place (same id, bookmark/note/subject preserved);
 * otherwise the incoming duplicate is dropped and every reference
 * to it (attempts, exam slots, list items, tag assignments) is
 * remapped to the kept copy, so history is preserved. Dedup is
 * scoped per profile; tombstones pass through untouched.
 */
async function dedupImportQuestions(
  tx: DatabaseDriver,
  incoming: ProfileCollection,
  mode: "merge" | "replace",
): Promise<{ collection: ProfileCollection; duplicatesRemoved: number }> {
  const liveIncoming = incoming.questions.filter((q) => q.deletedAt === null);
  if (liveIncoming.length === 0) return { collection: incoming, duplicatesRemoved: 0 };
  const remap = new Map<string, string>();
  const replacedById = new Map<string, Question>();
  const droppedIds = new Set<string>();
  let duplicatesRemoved = 0;

  const byProfile = new Map<string, Question[]>();
  for (const question of liveIncoming) {
    const list = byProfile.get(question.profileId) ?? [];
    list.push(question);
    byProfile.set(question.profileId, list);
  }

  if (mode === "replace") {
    for (const questions of byProfile.values()) {
      const result = dedupeQuestions(questions);
      duplicatesRemoved += result.duplicatesRemoved;
      for (const entry of result.removed) {
        remap.set(entry.item.id, entry.kept.id);
        droppedIds.add(entry.item.id);
      }
    }
  } else {
    const existing = (await new QuestionRepository(tx).listAll(true)).filter(
      (q) => q.deletedAt === null,
    );
    const existingIds = new Set(existing.map((q) => q.id));
    for (const [profileId, questions] of byProfile) {
      const fresh = questions.filter((q) => !existingIds.has(q.id));
      if (fresh.length === 0) continue;
      const banked = existing.filter((q) => q.profileId === profileId);
      const plan = planIncomingDedup(fresh, banked);
      for (const action of plan.actions) {
        if (action.kind === "block" && action.existing) {
          remap.set(action.item.id, action.existing.id);
          droppedIds.add(action.item.id);
          duplicatesRemoved += 1;
        } else if (action.kind === "block") {
          // Duplicate inside the imported batch itself.
          if (action.keptItem) remap.set(action.item.id, action.keptItem.id);
          droppedIds.add(action.item.id);
          duplicatesRemoved += 1;
        } else if (action.kind === "replace") {
          const kept = action.existing;
          remap.set(action.item.id, kept.id);
          droppedIds.add(action.item.id);
          duplicatesRemoved += 1;
          replacedById.set(kept.id, {
            ...action.item,
            id: kept.id,
            profileId: kept.profileId,
            subjectId: kept.subjectId,
            topicId: kept.topicId,
            sortOrder: kept.sortOrder,
            bookmarked: kept.bookmarked,
            personalNote: kept.personalNote,
            editedAt: null,
            qualityFlaggedAt: null,
            createdAt: kept.createdAt,
            // Force the merge to apply the replacement even when
            // the imported copy is not newer than the banked one.
            updatedAt:
              action.item.updatedAt > kept.updatedAt
                ? action.item.updatedAt
                : new Date(Date.parse(kept.updatedAt) + 1000).toISOString(),
          } as Question);
        }
      }
    }
  }
  if (droppedIds.size === 0) return { collection: incoming, duplicatesRemoved: 0 };

  const remapId = (id: string): string => {
    // Follow chains: batch duplicate -> kept copy -> banked copy.
    let current = id;
    const seen = new Set<string>();
    while (remap.has(current) && !seen.has(current)) {
      seen.add(current);
      current = remap.get(current) as string;
    }
    return current;
  };
  const dedupeByKey = <T>(items: readonly T[], keyOf: (item: T) => string): T[] => {
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = keyOf(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const questions = incoming.questions
    .filter((q) => !droppedIds.has(q.id))
    .map((q) => replacedById.get(q.id) ?? q);
  // Replaced banked copies that were not themselves in the file
  // must still be upserted.
  for (const [id, replacement] of replacedById) {
    if (!questions.some((q) => q.id === id)) questions.push(replacement);
  }
  return {
    duplicatesRemoved,
    collection: {
      ...incoming,
      questions,
      attempts: incoming.attempts.map((a) => ({ ...a, questionId: remapId(a.questionId) })),
      examQuestions: dedupeByKey(
        incoming.examQuestions.map((eq) => ({ ...eq, questionId: remapId(eq.questionId) })),
        (eq) => (eq.deletedAt === null ? `${eq.examId}:${eq.questionId}` : eq.id),
      ),
      questionListItems: dedupeByKey(
        incoming.questionListItems.map((item) => ({
          ...item,
          questionId: remapId(item.questionId),
        })),
        (item) => (item.deletedAt === null ? `${item.listId}:${item.questionId}` : item.id),
      ),
      tagAssignments: dedupeByKey(
        incoming.tagAssignments.map((ta) =>
          ta.entityType === "question" ? { ...ta, entityId: remapId(ta.entityId) } : ta,
        ),
        (ta) => (ta.deletedAt === null ? `${ta.tagId}:${ta.entityType}:${ta.entityId}` : ta.id),
      ),
    },
  };
}

/**
 * Apply an imported collection in ONE transaction.
 * Merge: unknown id inserts; newer updated_at wins; older/equal keeps
 * local (tombstones included). Preferences merge per key.
 * Replace: wipe user data, then insert the file as-is.
 * Any failure rolls everything back. FK checks are deferred inside
 * the transaction so topic trees / cross-references insert in any
 * order; integrity is verified by the caller after commit.
 */
export async function applyImport(
  db: DatabaseDriver,
  incoming: ProfileCollection,
  mode: "merge" | "replace",
): Promise<ApplyImportResult> {
  return db.transaction(async (tx) => {
    await tx.exec("PRAGMA defer_foreign_keys = ON");
    const dedupedImport = await dedupImportQuestions(tx, incoming, mode);
    incoming = dedupedImport.collection;
    const profiles = new ProfileRepository(tx);
    const devices = new DeviceRepository(tx);
    const preferences = new PreferencesRepository(tx);
    const result: ApplyImportResult = {
      profiles: emptyCounts(),
      preferences: emptyCounts(),
      devices: emptyCounts(),
      categories: emptyCounts(),
      subjects: emptyCounts(),
      topics: emptyCounts(),
      lessons: emptyCounts(),
      playlists: emptyCounts(),
      playlistItems: emptyCounts(),
      tags: emptyCounts(),
      tagAssignments: emptyCounts(),
      notes: emptyCounts(),
      questions: emptyCounts(),
      questionLists: emptyCounts(),
      questionListItems: emptyCounts(),
      attempts: emptyCounts(),
      exams: emptyCounts(),
      examQuestions: emptyCounts(),
      flashcards: emptyCounts(),
      flashcardReviews: emptyCounts(),
      tasks: emptyCounts(),
      goals: emptyCounts(),
      studySessions: emptyCounts(),
      essays: emptyCounts(),
      duplicatesRemoved: dedupedImport.duplicatesRemoved,
    };

    // Content collections in FK-safe insert order.
    const content = [
      { key: "categories", repo: new CategoryRepository(tx), items: incoming.categories },
      { key: "subjects", repo: new SubjectRepository(tx), items: incoming.subjects },
      { key: "topics", repo: new TopicRepository(tx), items: incoming.topics },
      { key: "lessons", repo: new LessonRepository(tx), items: incoming.lessons },
      { key: "playlists", repo: new PlaylistRepository(tx), items: incoming.playlists },
      { key: "playlistItems", repo: new PlaylistItemRepository(tx), items: incoming.playlistItems },
      { key: "tags", repo: new TagRepository(tx), items: incoming.tags },
      {
        key: "tagAssignments",
        repo: new TagAssignmentRepository(tx),
        items: incoming.tagAssignments,
      },
      { key: "notes", repo: new NoteRepository(tx), items: incoming.notes },
      // Stage 5 learning collections, FK-safe order. Attempts and
      // flashcard reviews are append-only history (merge inserts
      // unknown ids only; see appendOnlyKeys below).
      { key: "questions", repo: new QuestionRepository(tx), items: incoming.questions },
      { key: "questionLists", repo: new QuestionListRepository(tx), items: incoming.questionLists },
      {
        key: "questionListItems",
        repo: new QuestionListItemRepository(tx),
        items: incoming.questionListItems,
      },
      { key: "flashcards", repo: new FlashcardRepository(tx), items: incoming.flashcards },
      { key: "exams", repo: new ExamRepository(tx), items: incoming.exams },
      { key: "attempts", repo: new AttemptRepository(tx), items: incoming.attempts },
      { key: "examQuestions", repo: new ExamQuestionRepository(tx), items: incoming.examQuestions },
      {
        key: "flashcardReviews",
        repo: new FlashcardReviewRepository(tx),
        items: incoming.flashcardReviews,
      },
      // Stage 7 planning. Sessions are history with user deletion:
      // merge inserts unknown ids and applies newer tombstones only
      // (see historyWithTombstones below), never edits content.
      { key: "tasks", repo: new TaskRepository(tx), items: incoming.tasks },
      { key: "goals", repo: new GoalRepository(tx), items: incoming.goals },
      { key: "studySessions", repo: new StudySessionRepository(tx), items: incoming.studySessions },
      // Refinement 1 R1.9 essays: normal merge-by-id entities.
      { key: "essays", repo: new EssayRepository(tx), items: incoming.essays },
    ] as const;
    const appendOnlyKeys = new Set(["attempts", "flashcardReviews"]);
    const historyWithTombstones = new Set(["studySessions"]);

    if (mode === "replace") {
      for (const table of [
        "essay_submission",
        "study_session",
        "goal",
        "task",
        "flashcard_review",
        "exam_question",
        "attempt",
        "exam",
        "question_list_item",
        "question_list",
        "flashcard",
        "question",
        "tag_assignment",
        "playlist_item",
        "note",
        "lesson",
        "topic",
        "playlist",
        "tag",
        "subject",
        "category",
        "preferences",
        "profile",
        "device",
      ]) {
        await tx.exec(`DELETE FROM ${table}`);
      }
      for (const d of incoming.devices) {
        await devices.upsert(d);
        result.devices.inserted++;
      }
      for (const p of incoming.profiles) {
        await profiles.upsert(p);
        result.profiles.inserted++;
      }
      for (const { key, repo, items } of content) {
        for (const item of items) {
          await (repo as { upsert: (e: never) => Promise<void> }).upsert(item as never);
          result[key].inserted++;
        }
      }
      for (const pref of incoming.preferences) {
        await preferences.set(pref);
        result.preferences.inserted++;
      }
      return result;
    }

    const mergeById = async <T extends { id: string; updatedAt: string }>(
      items: readonly T[],
      get: (id: string) => Promise<T | null>,
      upsert: (item: T) => Promise<void>,
      counts: ImportCounts,
    ) => {
      for (const item of items) {
        const local = await get(item.id);
        if (!local) {
          await upsert(item);
          counts.inserted++;
        } else if (item.updatedAt > local.updatedAt) {
          await upsert(item);
          counts.updated++;
        } else counts.unchanged++;
      }
    };

    await mergeById(
      incoming.devices,
      async (id) => (await devices.list(true)).find((x) => x.id === id) ?? null,
      (d) => devices.upsert(d),
      result.devices,
    );
    await mergeById(
      incoming.profiles,
      (id) => profiles.get(id),
      (p) => profiles.upsert(p),
      result.profiles,
    );
    for (const { key, repo, items } of content) {
      if (historyWithTombstones.has(key)) {
        for (const item of items as readonly {
          id: string;
          updatedAt: string;
          deletedAt: string | null;
        }[]) {
          const local = (await repo.get(item.id)) as typeof item | null;
          if (!local) {
            await (repo as { upsert: (e: never) => Promise<void> }).upsert(item as never);
            result[key].inserted++;
          } else if (item.deletedAt && !local.deletedAt && item.updatedAt > local.updatedAt) {
            await (repo as { upsert: (e: never) => Promise<void> }).upsert(item as never);
            result[key].updated++;
          } else result[key].unchanged++;
        }
        continue;
      }
      if (appendOnlyKeys.has(key)) {
        // Append-only history: insert unknown ids, never update.
        for (const item of items as readonly { id: string }[]) {
          const local = await repo.get(item.id);
          if (!local) {
            await (repo as { upsert: (e: never) => Promise<void> }).upsert(item as never);
            result[key].inserted++;
          } else result[key].unchanged++;
        }
        continue;
      }
      await mergeById(
        items as readonly { id: string; updatedAt: string }[],
        (id) => repo.get(id),
        (item) => (repo as { upsert: (e: never) => Promise<void> }).upsert(item as never),
        result[key],
      );
    }
    for (const pref of incoming.preferences) {
      const local = await preferences.get(pref.profileId, pref.key);
      if (!local) {
        await preferences.set(pref);
        result.preferences.inserted++;
      } else if (pref.updatedAt > local.updatedAt) {
        await preferences.set(pref);
        result.preferences.updated++;
      } else result.preferences.unchanged++;
    }
    return result;
  });
}
