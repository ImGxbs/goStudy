import { describe, expect, it } from "vitest";

interface NodeSqliteModule {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): unknown;
      all(...params: unknown[]): unknown[];
    };
  };
}
const { DatabaseSync } = (await import("node:sqlite")) as NodeSqliteModule;

import {
  EMPTY_COLLECTION,
  uuidv7,
  type DatabaseDriver,
  type Lesson,
  type Profile,
  type Subject,
  type Topic,
} from "@study-platform/core";

import {
  applyImport,
  exportSnapshot,
  LessonRepository,
  migrate,
  MIGRATIONS,
  NoteRepository,
  PlaylistItemRepository,
  PlaylistRepository,
  ProfileRepository,
  SCHEMA_VERSION,
  searchContent,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
} from "../src/index";

function nodeDriver(): DatabaseDriver {
  const db = new DatabaseSync(":memory:");
  const driver: DatabaseDriver = {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params = []) => {
      db.prepare(sql).run(...params);
    },
    query: async <T>(sql: string, params: readonly (string | number | null)[] = []) =>
      db.prepare(sql).all(...params) as T[],
    transaction: async (work) => {
      db.exec("BEGIN");
      try {
        const result = await work(driver);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return driver;
}

const deviceId = uuidv7();
const NOW = "2026-12-21T10:00:00.000Z";
const base = {
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: deviceId,
};

function makeProfile(): Profile {
  return { id: uuidv7(), displayName: "Gabriel", ...base };
}

async function seeded() {
  const db = nodeDriver();
  await migrate(db);
  const profile = makeProfile();
  await new ProfileRepository(db).upsert(profile);
  const subject: Subject = {
    id: uuidv7(),
    profileId: profile.id,
    categoryId: null,
    name: "Matemática",
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: true,
    ...base,
  };
  await new SubjectRepository(db).upsert(subject);
  const topic: Topic = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    parentTopicId: null,
    name: "Funções",
    sortOrder: 0,
    isFavorite: false,
    ...base,
  };
  await new TopicRepository(db).upsert(topic);
  const subtopic: Topic = {
    ...topic,
    id: uuidv7(),
    parentTopicId: topic.id,
    name: "Função quadrática",
  };
  await new TopicRepository(db).upsert(subtopic);
  const lesson: Lesson = {
    id: uuidv7(),
    profileId: profile.id,
    subjectId: subject.id,
    topicId: subtopic.id,
    categoryId: null,
    title: "Aula de equações do 2º grau",
    kind: "video",
    url: "https://www.youtube.com/watch?v=abc123XYZ_-",
    description: "Introdução",
    durationSeconds: 600,
    thumbnailUrl: null,
    provider: "youtube",
    providerRef: "abc123XYZ_-",
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown" as const,
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
    ...base,
  };
  await new LessonRepository(db).upsert(lesson);
  return { db, profile, subject, topic, subtopic, lesson };
}

describe("migration v1 -> v2", () => {
  it("upgrades a v1 fixture preserving data, creates content tables", async () => {
    const db = nodeDriver();
    await db.exec(MIGRATIONS[0]!.sql);
    await db.exec("PRAGMA user_version = 1");
    const profile = makeProfile();
    await new ProfileRepository(db).upsert(profile);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
    expect(await new ProfileRepository(db).get(profile.id)).toEqual(profile);
    expect(await new SubjectRepository(db).list(profile.id)).toEqual([]);
  });
});

describe("content repositories", () => {
  it("CRUD, topic tree, playlist, tags, notes, favorites, soft delete", async () => {
    const { db, profile, subject, topic, lesson } = await seeded();

    const topics = await new TopicRepository(db).listForSubject(subject.id);
    expect(topics).toHaveLength(2);
    expect(topics[1]?.parentTopicId).toBe(topic.id);

    const playlist = {
      id: uuidv7(),
      profileId: profile.id,
      name: "Revisão",
      description: null,
      isFavorite: false,
      ...base,
    };
    await new PlaylistRepository(db).upsert(playlist);
    await new PlaylistItemRepository(db).upsert({
      id: uuidv7(),
      profileId: profile.id,
      playlistId: playlist.id,
      lessonId: lesson.id,
      sortOrder: 0,
      ...base,
    });
    expect(await new PlaylistItemRepository(db).listForPlaylist(playlist.id)).toHaveLength(1);

    const tag = {
      id: uuidv7(),
      profileId: profile.id,
      name: "ENEM",
      colorToken: null,
      ...base,
    };
    await new TagRepository(db).upsert(tag);
    expect((await new TagRepository(db).findByName(profile.id, "enem"))?.id).toBe(tag.id);
    await new TagAssignmentRepository(db).upsert({
      id: uuidv7(),
      profileId: profile.id,
      tagId: tag.id,
      entityType: "lesson" as const,
      entityId: lesson.id,
      ...base,
    });
    expect(await new TagAssignmentRepository(db).listForEntity("lesson", lesson.id)).toHaveLength(
      1,
    );

    await new NoteRepository(db).upsert({
      id: uuidv7(),
      profileId: profile.id,
      subjectId: subject.id,
      topicId: null,
      lessonId: lesson.id,
      title: "Resumo",
      body: "Bhaskara resolve equações quadráticas.",
      isFavorite: true,
      ...base,
    });

    const favLesson = { ...lesson, isFavorite: true, lastOpenedAt: NOW };
    await new LessonRepository(db).upsert(favLesson);
    expect(await new LessonRepository(db).listFavorites(profile.id)).toHaveLength(1);
    expect(await new LessonRepository(db).listRecentlyOpened(profile.id)).toHaveLength(1);

    await new LessonRepository(db).softDelete(lesson.id, "2026-12-21T12:00:00.000Z");
    expect(await new LessonRepository(db).list(profile.id)).toHaveLength(0);
    expect(await new LessonRepository(db).list(profile.id, true)).toHaveLength(1);
  });

  it("search is diacritics-insensitive and profile-scoped", async () => {
    const { db, profile } = await seeded();
    const other = makeProfile();
    await new ProfileRepository(db).upsert(other);

    const bySubject = await searchContent(db, profile.id, "matematica");
    expect(bySubject.subjects.map((s) => s.name)).toEqual(["Matemática"]);

    const byLesson = await searchContent(db, profile.id, "equacoes grau");
    expect(byLesson.lessons).toHaveLength(1);

    const byTopic = await searchContent(db, profile.id, "funcao quadratica");
    expect(byTopic.topics).toHaveLength(1);

    const scoped = await searchContent(db, other.id, "matematica");
    expect(scoped.subjects).toHaveLength(0);
  });
});

describe("content import/export", () => {
  it("snapshot round-trips content; merge dedups and newer wins", async () => {
    const { db, profile, subject } = await seeded();
    const snapshot = await exportSnapshot(db);
    expect(snapshot.subjects).toHaveLength(1);
    expect(snapshot.topics).toHaveLength(2);
    expect(snapshot.lessons).toHaveLength(1);

    const target = nodeDriver();
    await migrate(target);
    const first = await applyImport(target, snapshot, "merge");
    expect(first.subjects.inserted).toBe(1);
    expect(first.lessons.inserted).toBe(1);

    // Re-importing the same file dedups structurally.
    const second = await applyImport(target, snapshot, "merge");
    expect(second.subjects).toEqual({ inserted: 0, updated: 0, unchanged: 1 });

    // Newer edit wins; tombstone propagates.
    const renamed = {
      ...subject,
      name: "Matemática Aplicada",
      updatedAt: "2026-12-21T13:00:00.000Z",
    };
    const third = await applyImport(
      target,
      { ...EMPTY_COLLECTION, profiles: [profile], subjects: [renamed] },
      "merge",
    );
    expect(third.subjects.updated).toBe(1);
    expect((await new SubjectRepository(target).get(subject.id))?.name).toBe("Matemática Aplicada");
  });

  it("replace wipes content and restores from snapshot", async () => {
    const { db, profile } = await seeded();
    const snapshot = await exportSnapshot(db);
    const target = nodeDriver();
    await migrate(target);
    const stray = makeProfile();
    await new ProfileRepository(target).upsert(stray);
    await applyImport(target, snapshot, "replace");
    expect(await new ProfileRepository(target).get(stray.id)).toBeNull();
    expect(await new SubjectRepository(target).list(profile.id)).toHaveLength(1);
    expect(await exportSnapshot(target)).toEqual(snapshot);
  });
});
