/**
 * Stage 4 application service: content organization scoped to the
 * active profile. Screens call this; they never touch SQLite.
 * Video lessons are manual links opened in the original platform
 * (decision D10 baseline); no API key, no hosting, works offline.
 */
import * as Crypto from "expo-crypto";
import { Linking } from "react-native";

import {
  normalizeSearchText,
  nowIso,
  parseLessonUrl,
  uuidv7,
  type Category,
  type Lesson,
  type LessonKind,
  type Note,
  type Playlist,
  type PlaylistItem,
  type Subject,
  type Tag,
  type TagAssignment,
  type Topic,
} from "@study-platform/core";
import {
  CategoryRepository,
  contentCounts,
  FlashcardRepository,
  LessonRepository,
  NoteRepository,
  PlaylistItemRepository,
  PlaylistRepository,
  QuestionRepository,
  searchContent,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
  type ContentCounts,
  type SearchResults,
} from "@study-platform/db";

import { saveResumeStateSoon } from "../refinement/resume-store";
import { dedupeInflight } from "./inflight";
import { NoActiveProfileError, requireProfileContext } from "./profile-guard";
import { cancelRetentionNotifications } from "./notifications-service";
import { getAppDatabase, getThisDeviceId } from "./profile-service";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

export { NoActiveProfileError } from "./profile-guard";

/**
 * M1: token captured at entry + guarded, profile-scoped driver.
 * Writes after a profile switch abort; entities/references of
 * another profile are refused by the repositories.
 */
async function context() {
  const { driver, profileId, token } = await requireProfileContext(getAppDatabase);
  const now = nowIso();
  return {
    driver,
    profileId,
    token,
    now,
    base: {
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      originDeviceId: getThisDeviceId() ?? "unknown-device",
    },
  };
}

export interface StudyData {
  profileId: string;
  categories: Category[];
  subjects: Subject[];
  /** Archived subjects (Gerenciar matérias A+ restore drawer). */
  archivedSubjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  playlists: Playlist[];
  playlistItems: PlaylistItem[];
  tags: Tag[];
  tagAssignments: TagAssignment[];
  notes: Note[];
  counts: ContentCounts;
}

async function loadStudyDataUncached(): Promise<StudyData | null> {
  let ctx;
  try {
    ctx = await context();
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
  const { driver, profileId } = ctx;
  const [
    categories,
    subjects,
    archivedSubjects,
    topics,
    lessons,
    playlists,
    playlistItems,
    tags,
    tagAssignments,
    notes,
    counts,
  ] = await Promise.all([
    new CategoryRepository(driver).list(profileId),
    new SubjectRepository(driver).listActive(profileId),
    new SubjectRepository(driver)
      .list(profileId)
      .then((all) => all.filter((subject) => subject.archivedAt !== null)),
    new TopicRepository(driver).list(profileId),
    new LessonRepository(driver).listForProfile(profileId),
    new PlaylistRepository(driver).list(profileId),
    new PlaylistItemRepository(driver).list(profileId),
    new TagRepository(driver).list(profileId),
    new TagAssignmentRepository(driver).list(profileId),
    new NoteRepository(driver).list(profileId),
    contentCounts(driver, profileId),
  ]);
  return {
    profileId,
    categories,
    subjects,
    archivedSubjects,
    topics,
    lessons,
    playlists,
    playlistItems,
    tags,
    tagAssignments,
    notes,
    counts,
  };
}

export async function getContentCounts(): Promise<ContentCounts | null> {
  try {
    const { driver, profileId } = await context();
    return await contentCounts(driver, profileId);
  } catch (error) {
    if (error instanceof NoActiveProfileError) return null;
    throw error;
  }
}

/** Lightweight subject id → name map (Home flashcard deck label). */
export async function loadSubjectNames(): Promise<Record<string, string>> {
  try {
    const { driver, profileId } = await context();
    const subjects = await new SubjectRepository(driver).listActive(profileId);
    return Object.fromEntries(subjects.map((subject) => [subject.id, subject.name]));
  } catch (error) {
    if (error instanceof NoActiveProfileError) return {};
    throw error;
  }
}

export async function searchStudy(query: string): Promise<SearchResults> {
  const { driver, profileId } = await context();
  return searchContent(driver, profileId, query);
}

/* Subjects / categories / topics ---------------------------------- */

export async function createCategory(name: string): Promise<string> {
  const { driver, profileId, base } = await context();
  const id = newId();
  await new CategoryRepository(driver).upsert({
    id,
    profileId,
    name: name.trim(),
    colorToken: null,
    sortOrder: 0,
    ...base,
  });
  return id;
}

export async function deleteCategory(id: string): Promise<void> {
  const { driver, now } = await context();
  await new CategoryRepository(driver).softDelete(id, now);
}

export async function createSubject(name: string, categoryId: string | null): Promise<void> {
  const { driver, profileId, base } = await context();
  await new SubjectRepository(driver).upsert({
    id: newId(),
    profileId,
    categoryId,
    name: name.trim(),
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
    ...base,
  });
}

export async function renameSubject(subject: Subject, name: string): Promise<void> {
  const { driver, now } = await context();
  await new SubjectRepository(driver).upsert({
    ...subject,
    name: name.trim(),
    updatedAt: now,
  });
}

export async function toggleSubjectFavorite(subject: Subject): Promise<void> {
  const { driver, now } = await context();
  await new SubjectRepository(driver).upsert({
    ...subject,
    isFavorite: !subject.isFavorite,
    updatedAt: now,
  });
}

export async function archiveSubject(subject: Subject): Promise<void> {
  const { driver, now } = await context();
  await new SubjectRepository(driver).upsert({
    ...subject,
    archivedAt: now,
    updatedAt: now,
  });
}

/** Undo archiveSubject (Gerenciar matérias A+): nothing was deleted. */
export async function restoreSubject(subject: Subject): Promise<void> {
  const { driver, now } = await context();
  await new SubjectRepository(driver).upsert({
    ...subject,
    archivedAt: null,
    updatedAt: now,
  });
}

export async function setSubjectCategory(
  subject: Subject,
  categoryId: string | null,
): Promise<void> {
  const { driver, now } = await context();
  await new SubjectRepository(driver).upsert({
    ...subject,
    categoryId,
    updatedAt: now,
  });
}

/**
 * Delete a subject and everything under it (topics, lessons,
 * questions, flashcards — including ready-made module content) in
 * one transaction, as tombstones so merges propagate the removal.
 */
export async function deleteSubject(id: string): Promise<void> {
  const { driver, profileId, now } = await context();
  await driver.transaction(async (tx) => {
    for (const table of ["lesson", "question", "flashcard", "topic"]) {
      await tx.run(
        `UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE subject_id = ? AND profile_id = ? AND deleted_at IS NULL`,
        [now, now, id, profileId],
      );
    }
    await new SubjectRepository(tx).softDelete(id, now);
  });
}

export async function createTopic(
  subjectId: string,
  parentTopicId: string | null,
  name: string,
): Promise<void> {
  const { driver, profileId, base } = await context();
  await new TopicRepository(driver).upsert({
    id: newId(),
    profileId,
    subjectId,
    parentTopicId,
    name: name.trim(),
    sortOrder: 0,
    isFavorite: false,
    ...base,
  });
}

/**
 * Delete a module/topic, its subtopics, and their lessons,
 * questions and flashcards (ready-made content included), as
 * tombstones in one transaction.
 */
export async function deleteTopic(id: string): Promise<void> {
  const { driver, profileId, now } = await context();
  await driver.transaction(async (tx) => {
    for (const table of ["lesson", "question", "flashcard"]) {
      await tx.run(
        `UPDATE ${table} SET deleted_at = ?, updated_at = ?
         WHERE deleted_at IS NULL AND profile_id = ? AND (topic_id = ? OR topic_id IN
           (SELECT id FROM topic WHERE parent_topic_id = ? AND profile_id = ?))`,
        [now, now, profileId, id, id, profileId],
      );
    }
    await tx.run(
      "UPDATE topic SET deleted_at = ?, updated_at = ? WHERE parent_topic_id = ? AND profile_id = ? AND deleted_at IS NULL",
      [now, now, id, profileId],
    );
    await new TopicRepository(tx).softDelete(id, now);
  });
}

/* Lessons / materials / video links -------------------------------- */

export interface LessonInput {
  title: string;
  url: string;
  kind: LessonKind;
  subjectId: string | null;
  topicId: string | null;
  description: string;
  /** Discovery provenance/metadata (YouTube search); optional. */
  provider?: string;
  providerRef?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  sortOrder?: number;
}

/** Create a lesson; returns its id (discovery adds it to playlists). */
export async function createLesson(input: LessonInput): Promise<string> {
  const { driver, profileId, base } = await context();
  const url = input.url.trim();
  const info = url ? parseLessonUrl(url) : null;
  if (url && !info) throw new Error("Invalid lesson URL");
  const id = newId();
  await new LessonRepository(driver).upsert({
    id,
    profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    categoryId: null,
    title: input.title.trim(),
    kind: input.kind,
    url: url || null,
    description: input.description.trim() || null,
    durationSeconds: input.durationSeconds ?? null,
    thumbnailUrl: input.thumbnailUrl ?? info?.thumbnailUrl ?? null,
    provider: input.provider ?? info?.provider ?? "manual",
    providerRef: input.providerRef ?? info?.providerRef ?? null,
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: input.sortOrder ?? 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown" as const,
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
    ...base,
  });
  return id;
}

/**
 * Create many lessons in ONE transaction (prebuilt seeding: a whole
 * track's learning lines land instantly instead of hundreds of
 * sequential inserts). Same validation/provenance as createLesson.
 */
export async function createLessonsBulk(inputs: readonly LessonInput[]): Promise<number> {
  if (inputs.length === 0) return 0;
  const { driver, profileId, base } = await context();
  const rows = inputs.map((input) => {
    const url = input.url.trim();
    const info = url ? parseLessonUrl(url) : null;
    if (url && !info) throw new Error("Invalid lesson URL");
    return {
      id: newId(),
      profileId,
      subjectId: input.subjectId,
      topicId: input.topicId,
      categoryId: null,
      title: input.title.trim(),
      kind: input.kind,
      url: url || null,
      description: input.description.trim() || null,
      durationSeconds: input.durationSeconds ?? null,
      thumbnailUrl: input.thumbnailUrl ?? info?.thumbnailUrl ?? null,
      provider: input.provider ?? info?.provider ?? "manual",
      providerRef: input.providerRef ?? info?.providerRef ?? null,
      isFavorite: false,
      lastOpenedAt: null,
      completedAt: null,
      sortOrder: input.sortOrder ?? 0,
      metadataRefreshedAt: null,
      videoHealth: "unknown" as const,
      videoHealthCheckedAt: null,
      videoHealthFailures: 0,
      videoReplacedFromRef: null,
      videoReplacedAt: null,
      ...base,
    };
  });
  await driver.transaction(async (tx) => {
    const repository = new LessonRepository(tx);
    for (const row of rows) {
      await repository.upsert(row);
    }
  });
  return rows.length;
}

export async function updateLessonOrder(
  lesson: Lesson,
  sortOrder: number,
  description?: string | null,
): Promise<void> {
  const { driver, now } = await context();
  await new LessonRepository(driver).upsert({
    ...lesson,
    sortOrder,
    ...(description !== undefined ? { description } : {}),
    updatedAt: now,
  });
}

export async function toggleLessonFavorite(lesson: Lesson): Promise<void> {
  const { driver, now } = await context();
  await new LessonRepository(driver).upsert({
    ...lesson,
    isFavorite: !lesson.isFavorite,
    updatedAt: now,
  });
}

export async function toggleLessonCompleted(lesson: Lesson): Promise<void> {
  const { driver, now } = await context();
  await new LessonRepository(driver).upsert({
    ...lesson,
    completedAt: lesson.completedAt ? null : now,
    updatedAt: now,
  });
  // Slice 5: completing a lesson keeps presence — no nudge today.
  if (!lesson.completedAt) void cancelRetentionNotifications();
}

export async function deleteLesson(id: string): Promise<void> {
  const { driver, now } = await context();
  await new LessonRepository(driver).softDelete(id, now);
}

/**
 * Record access history + resume pointer without leaving the app
 * (R2.2 in-app embed playback). Same bookkeeping as openLesson.
 */
export async function markLessonOpened(lesson: Lesson): Promise<void> {
  const { driver, now } = await context();
  await new LessonRepository(driver).upsert({
    ...lesson,
    lastOpenedAt: now,
    updatedAt: now,
  });
  // R1.2: exact lesson resume pointer (device-local).
  if (lesson.subjectId) {
    saveResumeStateSoon({
      kind: "lesson",
      subjectId: lesson.subjectId,
      topicId: lesson.topicId,
      lessonId: lesson.id,
      title: lesson.title,
      updatedAt: now,
    });
  }
}

/** Set (not toggle) lesson completion — playback progress / manual. */
export async function setLessonCompleted(lesson: Lesson, completed: boolean): Promise<void> {
  if (completed === (lesson.completedAt !== null)) return;
  const { driver, now } = await context();
  await new LessonRepository(driver).upsert({
    ...lesson,
    completedAt: completed ? now : null,
    updatedAt: now,
  });
}

/**
 * Record access history, then open in the original platform.
 * R2.2: this is now the graceful fallback (non-YouTube lessons and
 * owner-disabled embeds); YouTube lessons play in-app by default.
 */
export async function openLesson(lesson: Lesson): Promise<void> {
  await markLessonOpened(lesson);
  if (lesson.url) await Linking.openURL(lesson.url);
}

/* Playlists --------------------------------------------------------- */

/** Create a playlist; returns its id (Playlists A opens its fila). */
export async function createPlaylist(name: string): Promise<string> {
  const { driver, profileId, base } = await context();
  const id = newId();
  await new PlaylistRepository(driver).upsert({
    id,
    profileId,
    name: name.trim(),
    description: null,
    isFavorite: false,
    ...base,
  });
  return id;
}

/**
 * Create a playlist already filled (Playlists A empty suggestions:
 * 1 tap, fila nasce cheia) in ONE transaction, items in the given
 * order. Duplicate lesson ids collapse to their first position.
 */
export async function createPlaylistWithLessons(
  name: string,
  lessonIds: readonly string[],
): Promise<string> {
  const { driver, profileId, base } = await context();
  const id = newId();
  const uniqueLessonIds = [...new Set(lessonIds)];
  await driver.transaction(async (tx) => {
    await new PlaylistRepository(tx).upsert({
      id,
      profileId,
      name: name.trim(),
      description: null,
      isFavorite: false,
      ...base,
    });
    const itemRepository = new PlaylistItemRepository(tx);
    for (const [sortOrder, lessonId] of uniqueLessonIds.entries()) {
      await itemRepository.upsert({
        id: newId(),
        profileId,
        playlistId: id,
        lessonId,
        sortOrder,
        ...base,
      });
    }
  });
  return id;
}

export async function renamePlaylist(playlist: Playlist, name: string): Promise<void> {
  const { driver, now } = await context();
  await new PlaylistRepository(driver).upsert({
    ...playlist,
    name: name.trim(),
    updatedAt: now,
  });
}

export async function deletePlaylist(id: string): Promise<void> {
  const { driver, now } = await context();
  await new PlaylistRepository(driver).softDelete(id, now);
}

/**
 * Persist a fila reorder (Playlists A subir/descer): sort_order
 * becomes the array position for every item, in one transaction.
 */
export async function reorderPlaylistItems(items: readonly PlaylistItem[]): Promise<void> {
  const { driver, now } = await context();
  await driver.transaction(async (tx) => {
    const repository = new PlaylistItemRepository(tx);
    for (const [sortOrder, item] of items.entries()) {
      if (item.sortOrder === sortOrder) continue;
      await repository.upsert({ ...item, sortOrder, updatedAt: now });
    }
  });
}

export async function addLessonToPlaylist(
  playlistId: string,
  lessonId: string,
  sortOrder: number,
): Promise<void> {
  const { driver, profileId, base } = await context();
  const existing = await new PlaylistItemRepository(driver).listForPlaylist(playlistId);
  if (existing.some((item) => item.lessonId === lessonId)) return;
  await new PlaylistItemRepository(driver).upsert({
    id: newId(),
    profileId,
    playlistId,
    lessonId,
    sortOrder,
    ...base,
  });
}

export async function removePlaylistItem(id: string): Promise<void> {
  const { driver, now } = await context();
  await new PlaylistItemRepository(driver).softDelete(id, now);
}

/* Tags -------------------------------------------------------------- */

export async function createTag(name: string, colorToken: string | null = null): Promise<Tag> {
  const { driver, profileId, base } = await context();
  const repo = new TagRepository(driver);
  const existing = await repo.findByName(profileId, name.trim());
  if (existing) return existing;
  const tag: Tag = {
    id: newId(),
    profileId,
    name: name.trim(),
    colorToken,
    ...base,
  };
  await repo.upsert(tag);
  return tag;
}

/** Etiquetas A+ (2026-12-29): rename/recolor in place, keeping
 * every assignment (the old screen forced delete + recreate). */
export async function renameTag(tag: Tag, name: string, colorToken: string | null): Promise<void> {
  const { driver, now } = await context();
  await new TagRepository(driver).upsert({
    ...tag,
    name: name.trim(),
    colorToken,
    updatedAt: now,
  });
}

export async function deleteTag(id: string): Promise<void> {
  const { driver, profileId, now } = await context();
  // Assignments go with the tag (tombstones export, so the removal
  // merges); the old path left them orphaned in the database.
  const assignments = await new TagAssignmentRepository(driver).list(profileId);
  for (const assignment of assignments) {
    if (assignment.tagId === id) {
      await new TagAssignmentRepository(driver).softDelete(assignment.id, now);
    }
  }
  await new TagRepository(driver).softDelete(id, now);
}

/**
 * Etiquetas A+: mark/unmark ONE item with an existing tag, from
 * inside the tag screen (the old screen could only create-and-apply
 * by typed name through Gerenciar, and never unmark).
 */
export async function setTagAssignment(
  tagId: string,
  entityType: TagAssignment["entityType"],
  entityId: string,
  present: boolean,
): Promise<void> {
  const { driver, profileId, base, now } = await context();
  const repo = new TagAssignmentRepository(driver);
  const existing = (await repo.listForEntity(entityType, entityId)).find(
    (assignment) => assignment.tagId === tagId,
  );
  if (present && !existing) {
    await repo.upsert({
      id: newId(),
      profileId,
      tagId,
      entityType,
      entityId,
      ...base,
    });
  } else if (!present && existing) {
    await repo.softDelete(existing.id, now);
  }
}

export interface TaggablePracticeItem {
  id: string;
  /** Question prompt / flashcard front — never answer or back. */
  title: string;
  subjectId: string;
}

export interface TaggablePracticeItems {
  questions: TaggablePracticeItem[];
  flashcards: TaggablePracticeItem[];
}

/**
 * Etiquetas A+: local questions/flashcards the tag screen can show
 * and mark. Seed-bank questions are virtual (not rows), so they
 * only appear here once saved locally; their assignments still
 * count and the bank tag filter still practices them.
 */
export async function loadTaggablePracticeItems(): Promise<TaggablePracticeItems> {
  const { driver, profileId } = await context();
  const [questions, flashcards] = await Promise.all([
    new QuestionRepository(driver).listFiltered(profileId),
    new FlashcardRepository(driver).listFiltered(profileId),
  ]);
  return {
    questions: questions.map((question) => ({
      id: question.id,
      title: question.prompt,
      subjectId: question.subjectId,
    })),
    flashcards: flashcards.map((card) => ({
      id: card.id,
      title: card.front,
      subjectId: card.subjectId,
    })),
  };
}

/** Tag a lesson by name, creating the tag if needed. */
export async function tagLesson(lessonId: string, tagName: string): Promise<void> {
  const tag = await createTag(tagName);
  const { driver, profileId, base } = await context();
  const repo = new TagAssignmentRepository(driver);
  const existing = await repo.listForEntity("lesson", lessonId);
  if (existing.some((a) => a.tagId === tag.id)) return;
  await repo.upsert({
    id: newId(),
    profileId,
    tagId: tag.id,
    entityType: "lesson",
    entityId: lessonId,
    ...base,
  });
}

/**
 * R2.18: replace the tag set of a question/flashcard (or any
 * taggable entity) by name. Tags are find-or-created by normalized
 * name; removed assignments are soft-deleted (tombstones export, so
 * removals merge correctly), kept ones are untouched. Existing
 * assignments of other entity types are never affected.
 */
export async function setEntityTags(
  entityType: TagAssignment["entityType"],
  entityId: string,
  tagNames: readonly string[],
): Promise<void> {
  const tags: Tag[] = [];
  for (const name of tagNames) {
    const trimmed = name.trim();
    if (trimmed) tags.push(await createTag(trimmed));
  }
  const { driver, profileId, base, now } = await context();
  const repo = new TagAssignmentRepository(driver);
  const existing = await repo.listForEntity(entityType, entityId);
  const wanted = new Set(tags.map((tag) => tag.id));
  for (const assignment of existing) {
    if (!wanted.has(assignment.tagId)) {
      await repo.softDelete(assignment.id, now);
    }
  }
  const kept = new Set(existing.map((assignment) => assignment.tagId));
  for (const tag of tags) {
    if (kept.has(tag.id)) continue;
    await repo.upsert({
      id: newId(),
      profileId,
      tagId: tag.id,
      entityType,
      entityId,
      ...base,
    });
  }
}

/* Notes ------------------------------------------------------------- */

export async function createNote(
  title: string,
  body: string,
  subjectId: string | null,
): Promise<void> {
  const { driver, profileId, base } = await context();
  await new NoteRepository(driver).upsert({
    id: newId(),
    profileId,
    subjectId,
    topicId: null,
    lessonId: null,
    title: title.trim(),
    body,
    isFavorite: false,
    ...base,
  });
}

/**
 * Edit a note (Anotações B+C, Gabriel 2026-12-28): title, body and
 * subject ("Mover de matéria") change in place; favorite, topic and
 * lesson links are preserved. Title is required by the schema —
 * callers derive it from the first body line when left blank.
 */
export async function updateNote(
  note: Note,
  changes: { title: string; body: string; subjectId: string | null },
): Promise<void> {
  const { driver, now } = await context();
  await new NoteRepository(driver).upsert({
    ...note,
    title: changes.title.trim(),
    body: changes.body,
    subjectId: changes.subjectId,
    updatedAt: now,
  });
}

export async function toggleNoteFavorite(note: Note): Promise<void> {
  const { driver, now } = await context();
  await new NoteRepository(driver).upsert({
    ...note,
    isFavorite: !note.isFavorite,
    updatedAt: now,
  });
}

export async function deleteNote(id: string): Promise<void> {
  const { driver, now } = await context();
  await new NoteRepository(driver).softDelete(id, now);
}

/* Catalog add (curated subjects/modules) ---------------------------- */

export interface CatalogPlanTopicInput {
  catalogSubjectId: string;
  existingSubjectId: string | null;
  catalogId: string;
  name: string;
  parentCatalogId: string | null;
  parentName: string | null;
  sortOrder: number;
}

export interface CatalogApplyResult {
  /** Catalog subject id -> profile subject id (created or existing). */
  subjectIds: Map<string, string>;
  subjectsCreated: number;
  topicsCreated: number;
}

/**
 * Apply a catalog add plan in ONE transaction: create missing
 * subjects, then root topics, then subtopics (parent resolved from
 * newly created roots, or existing roots matched by normalized
 * parent name). Dedup was decided by the pure planner.
 */
export async function applyCatalogPlan(plan: {
  subjectsToCreate: { catalogSubjectId: string; name: string; sortOrder: number }[];
  topicsToCreate: CatalogPlanTopicInput[];
}): Promise<CatalogApplyResult> {
  const { driver, profileId, base } = await context();
  // M1: a plan built for another profile must not create topics
  // under that profile's subjects.
  for (const topic of plan.topicsToCreate) {
    if (!topic.existingSubjectId) continue;
    const owner = await new SubjectRepository(driver).get(topic.existingSubjectId);
    if (!owner || owner.profileId !== profileId) {
      throw new Error("Catalog plan subject belongs to another profile");
    }
  }
  const subjectIds = new Map<string, string>();
  for (const topic of plan.topicsToCreate) {
    if (topic.existingSubjectId) subjectIds.set(topic.catalogSubjectId, topic.existingSubjectId);
  }
  let topicsCreated = 0;
  await driver.transaction(async (tx) => {
    const subjectRepo = new SubjectRepository(tx);
    const topicRepo = new TopicRepository(tx);
    for (const subject of plan.subjectsToCreate) {
      const id = newId();
      subjectIds.set(subject.catalogSubjectId, id);
      await subjectRepo.upsert({
        id,
        profileId,
        categoryId: null,
        name: subject.name,
        colorToken: null,
        icon: null,
        sortOrder: subject.sortOrder,
        archivedAt: null,
        isFavorite: false,
        ...base,
      });
    }
    const existingTopics = await topicRepo.list(profileId);
    const topicIdsByCatalogId = new Map<string, string>();
    const ordered = [
      ...plan.topicsToCreate.filter((topic) => topic.parentCatalogId === null),
      ...plan.topicsToCreate.filter((topic) => topic.parentCatalogId !== null),
    ];
    for (const topic of ordered) {
      const subjectId = subjectIds.get(topic.catalogSubjectId);
      if (!subjectId) continue;
      let parentTopicId: string | null = null;
      if (topic.parentCatalogId) {
        parentTopicId = topicIdsByCatalogId.get(topic.parentCatalogId) ?? null;
        if (!parentTopicId && topic.parentName) {
          const wanted = normalizeSearchText(topic.parentName);
          parentTopicId =
            existingTopics.find(
              (entry) =>
                entry.subjectId === subjectId &&
                entry.parentTopicId === null &&
                normalizeSearchText(entry.name) === wanted,
            )?.id ?? null;
        }
      }
      const id = newId();
      topicIdsByCatalogId.set(topic.catalogId, id);
      await topicRepo.upsert({
        id,
        profileId,
        subjectId,
        parentTopicId,
        name: topic.name,
        sortOrder: topic.sortOrder,
        isFavorite: false,
        ...base,
      });
      topicsCreated += 1;
    }
  });
  return { subjectIds, subjectsCreated: plan.subjectsToCreate.length, topicsCreated };
}

/** Perf: concurrent composed loaders share one full-table load. */
export function loadStudyData(): Promise<StudyData | null> {
  return dedupeInflight("study-data", loadStudyDataUncached);
}
