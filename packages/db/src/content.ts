/**
 * Content organization persistence (Stage 4): subjects, topics,
 * lessons/materials, playlists, tags, categories, notes.
 * Typed raw-SQL repositories over the injected driver (D5), scoped
 * to the active profile, soft delete with tombstones, merge-ready
 * fields identical to Stage 2 entities.
 *
 * Search uses a normalized `search_text` column (diacritics removed
 * in core) with LIKE matching instead of FTS5: FTS5 availability in
 * Expo SQLite builds is not guaranteed across SDKs, while normalized
 * columns behave identically on Android, Windows, and node:sqlite
 * tests. Ranking is simple (title/name prefix first); revisit FTS5
 * if content volume ever makes LIKE scans measurable.
 */
import {
  CategorySchema,
  LessonSchema,
  normalizeSearchText,
  NoteSchema,
  PlaylistItemSchema,
  PlaylistSchema,
  SubjectSchema,
  TagAssignmentSchema,
  TagSchema,
  TopicSchema,
  type Category,
  type DatabaseDriver,
  type Lesson,
  type Note,
  type Playlist,
  type PlaylistItem,
  type SqlValue,
  type Subject,
  type Tag,
  type TagAssignment,
  type Topic,
} from "@study-platform/core";

export const CONTENT_MIGRATION_SQL = `
  CREATE TABLE category (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    name TEXT NOT NULL,
    color_token TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_category_profile ON category (profile_id, deleted_at, sort_order);

  CREATE TABLE subject (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    category_id TEXT REFERENCES category(id),
    name TEXT NOT NULL,
    color_token TEXT, icon TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_subject_profile ON subject (profile_id, deleted_at, archived_at, sort_order);
  CREATE INDEX idx_subject_category ON subject (category_id);

  CREATE TABLE topic (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT NOT NULL REFERENCES subject(id),
    parent_topic_id TEXT REFERENCES topic(id),
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_topic_tree ON topic (subject_id, parent_topic_id, deleted_at, sort_order);
  CREATE INDEX idx_topic_profile ON topic (profile_id, deleted_at);

  CREATE TABLE lesson (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    category_id TEXT REFERENCES category(id),
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('video','article','document','link','other')),
    url TEXT, description TEXT,
    duration_seconds INTEGER, thumbnail_url TEXT,
    provider TEXT NOT NULL DEFAULT 'manual', provider_ref TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
    last_opened_at TEXT, completed_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_lesson_profile ON lesson (profile_id, deleted_at, sort_order);
  CREATE INDEX idx_lesson_topic ON lesson (topic_id, deleted_at, sort_order);
  CREATE INDEX idx_lesson_subject ON lesson (subject_id, deleted_at, sort_order);
  CREATE INDEX idx_lesson_favorite ON lesson (profile_id, is_favorite, deleted_at);
  CREATE INDEX idx_lesson_opened ON lesson (profile_id, last_opened_at);

  CREATE TABLE playlist (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    name TEXT NOT NULL, description TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_playlist_profile ON playlist (profile_id, deleted_at, created_at);

  CREATE TABLE playlist_item (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    playlist_id TEXT NOT NULL REFERENCES playlist(id),
    lesson_id TEXT NOT NULL REFERENCES lesson(id),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_playlist_item_playlist ON playlist_item (playlist_id, deleted_at, sort_order);
  CREATE INDEX idx_playlist_item_lesson ON playlist_item (lesson_id, deleted_at);
  CREATE UNIQUE INDEX uq_playlist_item_live
    ON playlist_item (playlist_id, lesson_id) WHERE deleted_at IS NULL;

  CREATE TABLE tag (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    name TEXT NOT NULL, color_token TEXT,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_tag_profile ON tag (profile_id, deleted_at, name);
  CREATE UNIQUE INDEX uq_tag_live_name
    ON tag (profile_id, search_text) WHERE deleted_at IS NULL;

  CREATE TABLE tag_assignment (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    tag_id TEXT NOT NULL REFERENCES tag(id),
    entity_type TEXT NOT NULL CHECK (entity_type IN ('subject','topic','lesson','note','playlist')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_tag_assignment_entity ON tag_assignment (entity_type, entity_id, deleted_at);
  CREATE INDEX idx_tag_assignment_tag ON tag_assignment (tag_id, deleted_at);
  CREATE UNIQUE INDEX uq_tag_assignment_live
    ON tag_assignment (tag_id, entity_type, entity_id) WHERE deleted_at IS NULL;

  CREATE TABLE note (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    lesson_id TEXT REFERENCES lesson(id),
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL
  );
  CREATE INDEX idx_note_profile ON note (profile_id, deleted_at, updated_at);
  CREATE INDEX idx_note_subject ON note (subject_id, deleted_at);
  CREATE INDEX idx_note_lesson ON note (lesson_id, deleted_at);
`;

/* Row shapes ------------------------------------------------------- */
export type Row = Record<string, SqlValue>;
const bool = (v: SqlValue) => v === 1;
const base = (r: Row) => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  deletedAt: r.deleted_at as string | null,
  originDeviceId: r.origin_device_id as string,
});

export const rowToCategory = (r: Row): Category =>
  CategorySchema.parse({
    ...base(r),
    profileId: r.profile_id,
    name: r.name,
    colorToken: r.color_token,
    sortOrder: r.sort_order,
  });
export const rowToSubject = (r: Row): Subject =>
  SubjectSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    categoryId: r.category_id,
    name: r.name,
    colorToken: r.color_token,
    icon: r.icon,
    sortOrder: r.sort_order,
    archivedAt: r.archived_at,
    isFavorite: bool(r.is_favorite ?? 0),
  });
export const rowToTopic = (r: Row): Topic =>
  TopicSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    parentTopicId: r.parent_topic_id,
    name: r.name,
    sortOrder: r.sort_order,
    isFavorite: bool(r.is_favorite ?? 0),
  });
export const rowToLesson = (r: Row): Lesson =>
  LessonSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    categoryId: r.category_id,
    title: r.title,
    kind: r.kind,
    url: r.url,
    description: r.description,
    durationSeconds: r.duration_seconds,
    thumbnailUrl: r.thumbnail_url,
    provider: r.provider,
    providerRef: r.provider_ref,
    isFavorite: bool(r.is_favorite ?? 0),
    lastOpenedAt: r.last_opened_at,
    completedAt: r.completed_at,
    sortOrder: r.sort_order,
    metadataRefreshedAt: r.metadata_refreshed_at ?? null,
    // Pre-APK Slice 2 columns (v8); ?? defaults keep pre-v8 rows parseable.
    videoHealth: r.video_health ?? "unknown",
    videoHealthCheckedAt: r.video_health_checked_at ?? null,
    videoHealthFailures: r.video_health_failures ?? 0,
    videoReplacedFromRef: r.video_replaced_from_ref ?? null,
    videoReplacedAt: r.video_replaced_at ?? null,
  });
export const rowToPlaylist = (r: Row): Playlist =>
  PlaylistSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    name: r.name,
    description: r.description,
    isFavorite: bool(r.is_favorite ?? 0),
  });
export const rowToPlaylistItem = (r: Row): PlaylistItem =>
  PlaylistItemSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    playlistId: r.playlist_id,
    lessonId: r.lesson_id,
    sortOrder: r.sort_order,
  });
export const rowToTag = (r: Row): Tag =>
  TagSchema.parse({ ...base(r), profileId: r.profile_id, name: r.name, colorToken: r.color_token });
export const rowToTagAssignment = (r: Row): TagAssignment =>
  TagAssignmentSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    tagId: r.tag_id,
    entityType: r.entity_type,
    entityId: r.entity_id,
  });
export const rowToNote = (r: Row): Note =>
  NoteSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    lessonId: r.lesson_id,
    title: r.title,
    body: r.body,
    isFavorite: bool(r.is_favorite ?? 0),
  });

/* Generic repository ----------------------------------------------- */

export interface EntityConfig<T extends { id: string }> {
  table: string;
  columns: string[];
  toParams: (entity: T) => SqlValue[];
  fromRow: (row: Row) => T;
  parse: (entity: T) => T;
  searchText?: (entity: T) => string;
}

/**
 * Pre-APK M1: a scoped write tried to touch another profile's data
 * (entity, referenced parent, or per-profile meta/preference key).
 * Stable `code` for classification — never rely on instanceof alone
 * across Hermes/Babel transpilation paths.
 */
export class CrossProfileWriteError extends Error {
  readonly code = "CROSS_PROFILE_WRITE" as const;
  constructor(message: string) {
    super(message);
    this.name = "CrossProfileWriteError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

interface ForeignKeyRow {
  table: string;
  from: string;
  to: string | null;
}

/** Schema is static per app version; cache FK metadata per table. */
const foreignKeysByTable = new Map<string, ForeignKeyRow[]>();
const tableHasProfileId = new Map<string, boolean>();
/** Reference profile lookups, per driver (one bulk transaction reuses). */
const referenceProfileCache = new WeakMap<DatabaseDriver, Map<string, string | null>>();

async function referenceProfileId(
  db: DatabaseDriver,
  table: string,
  id: string,
): Promise<string | null> {
  let cache = referenceProfileCache.get(db);
  if (!cache) {
    cache = new Map();
    referenceProfileCache.set(db, cache);
  }
  const key = `${table}:${id}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const rows = await db.query<{ profile_id: string }>(
    `SELECT profile_id FROM ${table} WHERE id = ?`,
    [id],
  );
  const profileId = rows[0]?.profile_id ?? null;
  cache.set(key, profileId);
  return profileId;
}

export class EntityRepository<T extends { id: string; profileId: string }> {
  constructor(
    protected readonly db: DatabaseDriver,
    protected readonly config: EntityConfig<T>,
  ) {}

  /**
   * M1 central guard, enforced only on profile-scoped drivers (the
   * app services' context driver). Unscoped drivers — import apply,
   * migrations, tests — keep their existing semantics.
   *
   * Refuses, before any write:
   * - an entity whose profileId is not the driver's scope;
   * - moving an existing row to another profile (same id, other owner);
   * - referencing a parent row (subject/topic/list/question/…) that
   *   belongs to another profile, or that does not exist at all
   *   (a stale target captured before a profile switch).
   */
  protected async assertWriteScope(
    entity: T,
    columns: string[],
    params: SqlValue[],
  ): Promise<void> {
    const scope = this.db.profileScopeId;
    if (!scope) return;
    const table = this.config.table;
    if (entity.profileId !== scope) {
      throw new CrossProfileWriteError(
        `Refusing to write ${table} ${entity.id}: entity belongs to another profile than the active scope`,
      );
    }
    const existing = await this.db.query<{ profile_id: string }>(
      `SELECT profile_id FROM ${table} WHERE id = ?`,
      [entity.id],
    );
    if (existing[0] && existing[0].profile_id !== scope) {
      throw new CrossProfileWriteError(
        `Refusing to write ${table} ${entity.id}: row already belongs to another profile`,
      );
    }
    let foreignKeys = foreignKeysByTable.get(table);
    if (!foreignKeys) {
      foreignKeys = await this.db.query<ForeignKeyRow>(`PRAGMA foreign_key_list(${table})`);
      foreignKeysByTable.set(table, foreignKeys);
    }
    const valueByColumn = new Map(columns.map((column, index) => [column, params[index]]));
    for (const fk of foreignKeys) {
      if (fk.from === "profile_id" || fk.from === "id") continue;
      const referencedId = valueByColumn.get(fk.from);
      if (typeof referencedId !== "string" || !referencedId) continue;
      let hasProfileId = tableHasProfileId.get(fk.table);
      if (hasProfileId === undefined) {
        const info = await this.db.query<{ name: string }>(
          `SELECT name FROM pragma_table_info(?) WHERE name = 'profile_id'`,
          [fk.table],
        );
        hasProfileId = info.length > 0;
        tableHasProfileId.set(fk.table, hasProfileId);
      }
      if (!hasProfileId) continue;
      const owner = await referenceProfileId(this.db, fk.table, referencedId);
      if (owner === null) {
        throw new CrossProfileWriteError(
          `Refusing to write ${table} ${entity.id}: referenced ${fk.table} ${referencedId} does not exist in the active profile`,
        );
      }
      if (owner !== scope) {
        throw new CrossProfileWriteError(
          `Refusing to write ${table} ${entity.id}: referenced ${fk.table} ${referencedId} belongs to another profile`,
        );
      }
    }
  }

  async list(profileId: string, includeDeleted = false): Promise<T[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM ${this.config.table} WHERE profile_id = ? ${
        includeDeleted ? "" : "AND deleted_at IS NULL"
      } ORDER BY created_at ASC`,
      [profileId],
    );
    return rows.map(this.config.fromRow);
  }

  async listAll(includeDeleted = true): Promise<T[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM ${this.config.table} ${includeDeleted ? "" : "WHERE deleted_at IS NULL"} ORDER BY created_at ASC`,
    );
    return rows.map(this.config.fromRow);
  }

  async get(id: string): Promise<T | null> {
    const rows = await this.db.query<Row>(`SELECT * FROM ${this.config.table} WHERE id = ?`, [id]);
    return rows[0] ? this.config.fromRow(rows[0]) : null;
  }

  async upsert(entity: T): Promise<void> {
    const parsed = this.config.parse(entity);
    const columns = [...this.config.columns];
    const params = this.config.toParams(parsed);
    if (this.config.searchText) {
      columns.push("search_text");
      params.push(normalizeSearchText(this.config.searchText(parsed)));
    }
    const placeholders = columns.map(() => "?").join(", ");
    const updates = columns
      .filter((c) => c !== "id")
      .map((c) => `${c}=excluded.${c}`)
      .join(", ");
    await this.assertWriteScope(parsed, columns, params);
    await this.db.run(
      `INSERT INTO ${this.config.table} (${columns.join(", ")}) VALUES (${placeholders})
       ON CONFLICT(id) DO UPDATE SET ${updates}`,
      params,
    );
  }

  async softDelete(id: string, deletedAt: string): Promise<void> {
    const scope = this.db.profileScopeId;
    if (scope) {
      const owner = await referenceProfileId(this.db, this.config.table, id);
      if (owner !== null && owner !== scope) {
        throw new CrossProfileWriteError(
          `Refusing to delete ${this.config.table} ${id}: row belongs to another profile`,
        );
      }
      await this.db.run(
        `UPDATE ${this.config.table} SET deleted_at = ?, updated_at = ? WHERE id = ? AND profile_id = ?`,
        [deletedAt, deletedAt, id, scope],
      );
      return;
    }
    await this.db.run(
      `UPDATE ${this.config.table} SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [deletedAt, deletedAt, id],
    );
  }
}

export const mergeParams = (e: {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  originDeviceId: string;
}): SqlValue[] => [e.createdAt, e.updatedAt, e.deletedAt, e.originDeviceId];
export const MERGE_COLS = ["created_at", "updated_at", "deleted_at", "origin_device_id"];

export class CategoryRepository extends EntityRepository<Category> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "category",
      columns: ["id", "profile_id", "name", "color_token", "sort_order", ...MERGE_COLS],
      toParams: (e) => [e.id, e.profileId, e.name, e.colorToken, e.sortOrder, ...mergeParams(e)],
      fromRow: rowToCategory,
      parse: (e) => CategorySchema.parse(e),
      searchText: (e) => e.name,
    });
  }
}

export class SubjectRepository extends EntityRepository<Subject> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "subject",
      columns: [
        "id",
        "profile_id",
        "category_id",
        "name",
        "color_token",
        "icon",
        "sort_order",
        "archived_at",
        "is_favorite",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.categoryId,
        e.name,
        e.colorToken,
        e.icon,
        e.sortOrder,
        e.archivedAt,
        e.isFavorite ? 1 : 0,
        ...mergeParams(e),
      ],
      fromRow: rowToSubject,
      parse: (e) => SubjectSchema.parse(e),
      searchText: (e) => e.name,
    });
  }

  async listActive(profileId: string): Promise<Subject[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM subject WHERE profile_id = ? AND deleted_at IS NULL
       AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      [profileId],
    );
    return rows.map(rowToSubject);
  }
}

export class TopicRepository extends EntityRepository<Topic> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "topic",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "parent_topic_id",
        "name",
        "sort_order",
        "is_favorite",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.parentTopicId,
        e.name,
        e.sortOrder,
        e.isFavorite ? 1 : 0,
        ...mergeParams(e),
      ],
      fromRow: rowToTopic,
      parse: (e) => TopicSchema.parse(e),
      searchText: (e) => e.name,
    });
  }

  async listForSubject(subjectId: string): Promise<Topic[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM topic WHERE subject_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [subjectId],
    );
    return rows.map(rowToTopic);
  }
}

export class LessonRepository extends EntityRepository<Lesson> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "lesson",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "topic_id",
        "category_id",
        "title",
        "kind",
        "url",
        "description",
        "duration_seconds",
        "thumbnail_url",
        "provider",
        "provider_ref",
        "is_favorite",
        "last_opened_at",
        "completed_at",
        "sort_order",
        "metadata_refreshed_at",
        "video_health",
        "video_health_checked_at",
        "video_health_failures",
        "video_replaced_from_ref",
        "video_replaced_at",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.topicId,
        e.categoryId,
        e.title,
        e.kind,
        e.url,
        e.description,
        e.durationSeconds,
        e.thumbnailUrl,
        e.provider,
        e.providerRef,
        e.isFavorite ? 1 : 0,
        e.lastOpenedAt,
        e.completedAt,
        e.sortOrder,
        e.metadataRefreshedAt,
        e.videoHealth,
        e.videoHealthCheckedAt,
        e.videoHealthFailures,
        e.videoReplacedFromRef,
        e.videoReplacedAt,
        ...mergeParams(e),
      ],
      fromRow: rowToLesson,
      parse: (e) => LessonSchema.parse(e),
      searchText: (e) => `${e.title} ${e.description ?? ""}`,
    });
  }

  async listForProfile(profileId: string): Promise<Lesson[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM lesson WHERE profile_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [profileId],
    );
    return rows.map(rowToLesson);
  }

  async listFavorites(profileId: string): Promise<Lesson[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM lesson WHERE profile_id = ? AND deleted_at IS NULL AND is_favorite = 1
       ORDER BY updated_at DESC`,
      [profileId],
    );
    return rows.map(rowToLesson);
  }

  async listRecentlyOpened(profileId: string, limit = 10): Promise<Lesson[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM lesson WHERE profile_id = ? AND deleted_at IS NULL
       AND last_opened_at IS NOT NULL ORDER BY last_opened_at DESC LIMIT ?`,
      [profileId, limit],
    );
    return rows.map(rowToLesson);
  }
}

export class PlaylistRepository extends EntityRepository<Playlist> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "playlist",
      columns: ["id", "profile_id", "name", "description", "is_favorite", ...MERGE_COLS],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.name,
        e.description,
        e.isFavorite ? 1 : 0,
        ...mergeParams(e),
      ],
      fromRow: rowToPlaylist,
      parse: (e) => PlaylistSchema.parse(e),
      searchText: (e) => `${e.name} ${e.description ?? ""}`,
    });
  }
}

export class PlaylistItemRepository extends EntityRepository<PlaylistItem> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "playlist_item",
      columns: ["id", "profile_id", "playlist_id", "lesson_id", "sort_order", ...MERGE_COLS],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.playlistId,
        e.lessonId,
        e.sortOrder,
        ...mergeParams(e),
      ],
      fromRow: rowToPlaylistItem,
      parse: (e) => PlaylistItemSchema.parse(e),
    });
  }

  async listForPlaylist(playlistId: string): Promise<PlaylistItem[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM playlist_item WHERE playlist_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [playlistId],
    );
    return rows.map(rowToPlaylistItem);
  }
}

export class TagRepository extends EntityRepository<Tag> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "tag",
      columns: ["id", "profile_id", "name", "color_token", ...MERGE_COLS],
      toParams: (e) => [e.id, e.profileId, e.name, e.colorToken, ...mergeParams(e)],
      fromRow: rowToTag,
      parse: (e) => TagSchema.parse(e),
      searchText: (e) => e.name,
    });
  }

  async findByName(profileId: string, name: string): Promise<Tag | null> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM tag WHERE profile_id = ? AND deleted_at IS NULL AND search_text = ?`,
      [profileId, normalizeSearchText(name)],
    );
    return rows[0] ? rowToTag(rows[0]) : null;
  }
}

export class TagAssignmentRepository extends EntityRepository<TagAssignment> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "tag_assignment",
      columns: ["id", "profile_id", "tag_id", "entity_type", "entity_id", ...MERGE_COLS],
      toParams: (e) => [e.id, e.profileId, e.tagId, e.entityType, e.entityId, ...mergeParams(e)],
      fromRow: rowToTagAssignment,
      parse: (e) => TagAssignmentSchema.parse(e),
    });
  }

  async listForEntity(entityType: string, entityId: string): Promise<TagAssignment[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM tag_assignment WHERE entity_type = ? AND entity_id = ?
       AND deleted_at IS NULL ORDER BY created_at ASC`,
      [entityType, entityId],
    );
    return rows.map(rowToTagAssignment);
  }
}

export class NoteRepository extends EntityRepository<Note> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "note",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "topic_id",
        "lesson_id",
        "title",
        "body",
        "is_favorite",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.topicId,
        e.lessonId,
        e.title,
        e.body,
        e.isFavorite ? 1 : 0,
        ...mergeParams(e),
      ],
      fromRow: rowToNote,
      parse: (e) => NoteSchema.parse(e),
      searchText: (e) => `${e.title} ${e.body}`,
    });
  }
}

/* Global search ---------------------------------------------------- */

export interface SearchResults {
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  playlists: Playlist[];
  notes: Note[];
  tags: Tag[];
  categories: Category[];
}

const escapeLike = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Diacritics-insensitive global search within one profile. Every
 * whitespace-separated term must match (AND semantics).
 */
export async function searchContent(
  db: DatabaseDriver,
  profileId: string,
  rawQuery: string,
  limitPerType = 20,
): Promise<SearchResults> {
  const terms = normalizeSearchText(rawQuery).split(" ").filter(Boolean);
  const empty: SearchResults = {
    subjects: [],
    topics: [],
    lessons: [],
    playlists: [],
    notes: [],
    tags: [],
    categories: [],
  };
  if (terms.length === 0) return empty;
  const clause = terms.map(() => "search_text LIKE ? ESCAPE '\\'").join(" AND ");
  const params = terms.map((t) => `%${escapeLike(t)}%`);
  const run = async <T>(table: string, fromRow: (r: Row) => T): Promise<T[]> => {
    const rows = await db.query<Row>(
      `SELECT * FROM ${table} WHERE profile_id = ? AND deleted_at IS NULL AND ${clause}
       ORDER BY updated_at DESC LIMIT ?`,
      [profileId, ...params, limitPerType],
    );
    return rows.map(fromRow);
  };
  const [subjects, topics, lessons, playlists, notes, tags, categories] = await Promise.all([
    run("subject", rowToSubject),
    run("topic", rowToTopic),
    run("lesson", rowToLesson),
    run("playlist", rowToPlaylist),
    run("note", rowToNote),
    run("tag", rowToTag),
    run("category", rowToCategory),
  ]);
  return { subjects, topics, lessons, playlists, notes, tags, categories };
}

export interface ContentCounts {
  subjects: number;
  lessons: number;
  notes: number;
  playlists: number;
}

export async function contentCounts(db: DatabaseDriver, profileId: string): Promise<ContentCounts> {
  const count = async (table: string, extra = "") => {
    const rows = await db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${table} WHERE profile_id = ? AND deleted_at IS NULL ${extra}`,
      [profileId],
    );
    return rows[0]?.n ?? 0;
  };
  const [subjects, lessons, notes, playlists] = await Promise.all([
    // Archived subjects are not "ready" disciplines (A+ restore).
    count("subject", "AND archived_at IS NULL"),
    count("lesson"),
    count("note"),
    count("playlist"),
  ]);
  return { subjects, lessons, notes, playlists };
}
