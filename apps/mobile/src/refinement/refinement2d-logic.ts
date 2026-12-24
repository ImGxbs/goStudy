/**
 * Refinement 2 Slice D pure logic (R2.5 backup, R2.6 search,
 * R2.7 share module, R2.16 recurrence occurrences, R2.17 FSRS
 * settings, R2.19 YouTube metadata refresh). No React/Expo/SQLite:
 * every function is unit-tested in refinement2d-logic.test.ts.
 *
 * Standing rules honored here: answers never appear in search
 * snippets (question hits carry the statement only, flashcard hits
 * the front only), shared files strip the sender's private state
 * (personal notes, bookmarks, progress, scheduling) while keeping
 * attribution/AI labels verbatim, and backup never uploads anywhere.
 */
import {
  addDaysToDateKey,
  EMPTY_COLLECTION,
  clampRetention,
  expandRecurrence,
  initialScheduling,
  localDateKey,
  normalizeSearchText,
  zonedTimeToUtc,
  type Flashcard,
  type Lesson,
  type ProfileCollection,
  type Question,
  type RecurrenceRule,
  type SchedulingAlgorithm,
  type Subject,
  type Tag,
  type TagAssignment,
  type Task,
  type Topic,
} from "@study-platform/core";
import type { VideoMetadata } from "@study-platform/discovery";

import { isoToLocalInputs, type DesiredNotification } from "../services/planning-logic";
import { richTextPlain } from "../services/rich-text-logic";

/* ------------------------------------------------------------------ */
/* R2.5 Automatic backup                                               */
/* ------------------------------------------------------------------ */

export const BACKUP_INTERVAL_OPTIONS = [1, 7, 14, 30] as const;
export const BACKUP_RETENTION_OPTIONS = [3, 5, 10] as const;
export const BACKUP_FILE_PREFIX = "gostudy-backup-";

export interface AutoBackupConfig {
  enabled: boolean;
  /** SAF folder URI chosen by the user (device-local, never exported). */
  folderUri: string | null;
  folderName: string | null;
  intervalDays: number;
  retention: number;
  /** Encrypt backups with a password (kept in SecureStore, not here). */
  encrypted: boolean;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  /** M2: SHA-256 of the last VERIFIED backup file (read-back checked). */
  lastBackupSha256: string | null;
  /** M2: when that verification passed. Only verified backups count. */
  lastVerifiedAt: string | null;
  reminderDismissedAt: string | null;
  lastError: string | null;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupConfig = {
  enabled: false,
  folderUri: null,
  folderName: null,
  intervalDays: 7,
  retention: 5,
  encrypted: false,
  lastBackupAt: null,
  lastBackupFile: null,
  lastBackupSha256: null,
  lastVerifiedAt: null,
  reminderDismissedAt: null,
  lastError: null,
};

export function parseAutoBackupConfig(value: unknown): AutoBackupConfig {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_AUTO_BACKUP };
  const raw = value as Record<string, unknown>;
  const pick = (options: readonly number[], candidate: unknown, fallback: number) =>
    typeof candidate === "number" && options.includes(candidate) ? candidate : fallback;
  const str = (candidate: unknown) =>
    typeof candidate === "string" && candidate ? candidate : null;
  return {
    enabled: raw.enabled === true,
    folderUri: str(raw.folderUri),
    folderName: str(raw.folderName),
    intervalDays: pick(BACKUP_INTERVAL_OPTIONS, raw.intervalDays, 7),
    retention: pick(BACKUP_RETENTION_OPTIONS, raw.retention, 5),
    encrypted: raw.encrypted === true,
    lastBackupAt: str(raw.lastBackupAt),
    lastBackupFile: str(raw.lastBackupFile),
    lastBackupSha256:
      typeof raw.lastBackupSha256 === "string" && /^[0-9a-f]{64}$/.test(raw.lastBackupSha256)
        ? raw.lastBackupSha256
        : null,
    lastVerifiedAt: str(raw.lastVerifiedAt),
    reminderDismissedAt: str(raw.reminderDismissedAt),
    lastError: str(raw.lastError),
  };
}

/**
 * M2: the last backup that actually counts. A backup only counts
 * once its written file was read back and verified (hash + full
 * manifest parse); a torn/failed write never updates lastBackupAt,
 * and if the recorded file is gone from the folder it no longer
 * suppresses the stale reminder. Legacy configs (pre-verification)
 * keep counting their lastBackupAt until the next verified run.
 */
export function effectiveLastBackupAt(
  config: AutoBackupConfig,
  folderFileNames: readonly string[] | null = null,
): string | null {
  if (!config.lastBackupAt) return null;
  if (
    folderFileNames !== null &&
    config.lastBackupFile &&
    !folderFileNames.includes(config.lastBackupFile)
  ) {
    return null;
  }
  return config.lastBackupAt;
}

/** A scheduled backup is due (checked on app open/foreground). */
export function backupDue(
  config: AutoBackupConfig,
  now: Date,
  folderFileNames: readonly string[] | null = null,
): boolean {
  if (!config.enabled || !config.folderUri) return false;
  const last = effectiveLastBackupAt(config, folderFileNames);
  if (!last) return true;
  const elapsed = now.getTime() - Date.parse(last);
  return elapsed >= config.intervalDays * 86_400_000;
}

/**
 * Gentle stale-backup reminder: shown once, dismissible (dismissal
 * suppresses it for 30 days). Only when the profile actually has
 * data worth protecting.
 */
export function shouldShowBackupReminder(
  config: AutoBackupConfig,
  now: Date,
  hasData: boolean,
  folderFileNames: readonly string[] | null = null,
): boolean {
  if (!hasData) return false;
  if (
    config.reminderDismissedAt &&
    now.getTime() - Date.parse(config.reminderDismissedAt) < 30 * 86_400_000
  ) {
    return false;
  }
  const last = effectiveLastBackupAt(config, folderFileNames);
  if (!last) return true;
  const staleAfterDays = Math.max(config.intervalDays * 2, 14);
  return now.getTime() - Date.parse(last) >= staleAfterDays * 86_400_000;
}

export function backupFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
  const time = `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `${BACKUP_FILE_PREFIX}${date}-${time}.studyprofile`;
}

const BACKUP_NAME_PATTERN = /^gostudy-backup-(\d{8})-(\d{6})\.studyprofile$/;

/**
 * M2: in-progress backup name. Written first, verified by read-back,
 * then renamed to the final name — a crash mid-write leaves only a
 * `.tmp` that retention/reminders never mistake for a real backup.
 */
export function backupTempFileName(finalName: string): string {
  return `${finalName}.tmp`;
}

export function isBackupTempFileName(name: string): boolean {
  return name.startsWith(BACKUP_FILE_PREFIX) && name.endsWith(".studyprofile.tmp");
}

/**
 * Retention: of OUR backup files in the folder (never anything
 * else), keep the newest `retention`, return the rest to delete.
 */
export function backupRetentionVictims(fileNames: readonly string[], retention: number): string[] {
  const ours = fileNames
    .filter((name) => BACKUP_NAME_PATTERN.test(name))
    .sort()
    .reverse();
  return ours.slice(Math.max(1, retention));
}

/* ------------------------------------------------------------------ */
/* R2.6 Global search snippets                                         */
/* ------------------------------------------------------------------ */

/** Plain, single-line, truncated snippet (markup/images stripped). */
export function plainSnippet(text: string, maxChars = 140): string {
  const plain = richTextPlain(text).replace(/\s+/g, " ").trim();
  if (plain.length <= maxChars) return plain;
  return `${plain.slice(0, maxChars - 1).trimEnd()}…`;
}

/* ------------------------------------------------------------------ */
/* R2.7 Share module                                                   */
/* ------------------------------------------------------------------ */

export interface ModuleShare {
  collection: ProfileCollection;
  subjectName: string;
  topicName: string | null;
  counts: { topics: number; lessons: number; questions: number; flashcards: number };
}

const live = <T extends { deletedAt: string | null }>(items: readonly T[]): T[] =>
  items.filter((item) => item.deletedAt === null);

/**
 * Build the shareable subset for one subject (topicId null) or one
 * module (topic + descendants): lesson links, questions and
 * flashcards with attribution/AI provenance intact. The sender's
 * profile, preferences, personal notes, bookmarks, lesson progress
 * and flashcard scheduling never travel.
 */
export function buildModuleShare(
  collection: ProfileCollection,
  subjectId: string,
  topicId: string | null,
  now: Date = new Date(),
): ModuleShare | null {
  const subject = live(collection.subjects).find((s) => s.id === subjectId);
  if (!subject) return null;
  const subjectTopics = live(collection.topics).filter((t) => t.subjectId === subjectId);
  let topics: Topic[];
  let topicName: string | null = null;
  if (topicId) {
    const root = subjectTopics.find((t) => t.id === topicId);
    if (!root) return null;
    topicName = root.name;
    const keep = new Set<string>([root.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const topic of subjectTopics) {
        if (topic.parentTopicId && keep.has(topic.parentTopicId) && !keep.has(topic.id)) {
          keep.add(topic.id);
          grew = true;
        }
      }
    }
    topics = subjectTopics.filter((t) => keep.has(t.id));
  } else {
    topics = subjectTopics;
  }
  const topicIds = new Set(topics.map((t) => t.id));
  const inScope = (itemTopicId: string | null) =>
    topicId === null || (itemTopicId !== null && topicIds.has(itemTopicId));

  const lessons = live(collection.lessons)
    .filter((l) => l.subjectId === subjectId && inScope(l.topicId))
    .map((l) => ({ ...l, isFavorite: false, lastOpenedAt: null, completedAt: null }));
  const questions = live(collection.questions)
    .filter((q) => q.subjectId === subjectId && inScope(q.topicId))
    .map((q) => ({ ...q, bookmarked: false, personalNote: null }));
  const flashcards = live(collection.flashcards)
    .filter((c) => c.subjectId === subjectId && inScope(c.topicId))
    .map((c) => ({ ...c, ...initialScheduling(now) }));

  const includedIds = new Set([
    subject.id,
    ...topics.map((t) => t.id),
    ...lessons.map((l) => l.id),
    ...questions.map((q) => q.id),
    ...flashcards.map((c) => c.id),
  ]);
  const tagAssignments = live(collection.tagAssignments).filter((a) => includedIds.has(a.entityId));
  const usedTagIds = new Set(tagAssignments.map((a) => a.tagId));
  const tags = live(collection.tags).filter((t) => usedTagIds.has(t.id));

  return {
    collection: {
      ...EMPTY_COLLECTION,
      subjects: [{ ...subject, isFavorite: false, archivedAt: null }],
      topics,
      lessons,
      questions,
      flashcards,
      tags,
      tagAssignments,
    },
    subjectName: subject.name,
    topicName,
    counts: {
      topics: topics.length,
      lessons: lessons.length,
      questions: questions.length,
      flashcards: flashcards.length,
    },
  };
}

export interface ModuleImportPlan {
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  questions: Question[];
  flashcards: Flashcard[];
  tags: Tag[];
  tagAssignments: TagAssignment[];
  counts: {
    added: number;
    deduped: number;
    skipped: number;
    lessons: number;
    questions: number;
    flashcards: number;
    topics: number;
  };
}

/** Hard cap so a hostile file cannot flood the profile. */
export const MODULE_IMPORT_CAP = 10_000;

/**
 * Plan merging a shared module into the receiver's profile with
 * content dedup: subject/topic by normalized name (path-aware),
 * lessons by provider ref / URL, questions by statement, flashcards
 * by front+back, tags by name. New ids are minted for everything
 * added; provenance (official attribution, AI labels) is preserved
 * verbatim; sender-private state is stripped again here (defense in
 * depth — the file is untrusted). Entities pointing at subjects or
 * topics outside the file are skipped, never guessed.
 */
export function planModuleImport(
  incoming: ProfileCollection,
  current: ProfileCollection,
  targetProfileId: string,
  nowIso: string,
  newId: () => string,
): ModuleImportPlan {
  const plan: ModuleImportPlan = {
    subjects: [],
    topics: [],
    lessons: [],
    questions: [],
    flashcards: [],
    tags: [],
    tagAssignments: [],
    counts: {
      added: 0,
      deduped: 0,
      skipped: 0,
      lessons: 0,
      questions: 0,
      flashcards: 0,
      topics: 0,
    },
  };
  let budget = MODULE_IMPORT_CAP;
  const spend = (): boolean => {
    if (budget <= 0) {
      plan.counts.skipped += 1;
      return false;
    }
    budget -= 1;
    return true;
  };
  const stamp = <T extends { profileId: string; updatedAt: string }>(entity: T): T => ({
    ...entity,
    profileId: targetProfileId,
    updatedAt: nowIso,
  });

  // Subjects: reuse a same-named live subject of the target profile.
  const currentSubjects = live(current.subjects).filter((s) => s.profileId === targetProfileId);
  const subjectIdMap = new Map<string, string>();
  for (const subject of live(incoming.subjects)) {
    const existing = currentSubjects.find(
      (s) => normalizeSearchText(s.name) === normalizeSearchText(subject.name),
    );
    if (existing) {
      subjectIdMap.set(subject.id, existing.id);
      plan.counts.deduped += 1;
    } else if (spend()) {
      const created = stamp({ ...subject, id: newId(), isFavorite: false, archivedAt: null });
      subjectIdMap.set(subject.id, created.id);
      plan.subjects.push(created);
      currentSubjects.push(created);
      plan.counts.added += 1;
    }
  }

  // Topics: dedup by (mapped subject, parent path, normalized name).
  const currentTopics = live(current.topics).filter((t) => t.profileId === targetProfileId);
  const topicIdMap = new Map<string, string>();
  const topicKey = (subjectId: string, parentId: string | null, name: string) =>
    `${subjectId}|${parentId ?? ""}|${normalizeSearchText(name)}`;
  const pendingTopics = [...live(incoming.topics)];
  for (let pass = 0; pass < pendingTopics.length + 1 && pendingTopics.length > 0; pass++) {
    const deferred: Topic[] = [];
    for (const topic of pendingTopics) {
      const mappedSubject = subjectIdMap.get(topic.subjectId);
      if (!mappedSubject) {
        plan.counts.skipped += 1;
        continue;
      }
      let mappedParent: string | null = null;
      if (topic.parentTopicId) {
        mappedParent = topicIdMap.get(topic.parentTopicId) ?? null;
        if (!mappedParent) {
          deferred.push(topic);
          continue;
        }
      }
      const key = topicKey(mappedSubject, mappedParent, topic.name);
      const existing = [...currentTopics, ...plan.topics].find(
        (t) => topicKey(t.subjectId, t.parentTopicId, t.name) === key,
      );
      if (existing) {
        topicIdMap.set(topic.id, existing.id);
        plan.counts.deduped += 1;
      } else if (spend()) {
        const created = stamp({
          ...topic,
          id: newId(),
          subjectId: mappedSubject,
          parentTopicId: mappedParent,
          isFavorite: false,
        });
        topicIdMap.set(topic.id, created.id);
        plan.topics.push(created);
        plan.counts.added += 1;
        plan.counts.topics += 1;
      }
    }
    if (deferred.length === pendingTopics.length) {
      plan.counts.skipped += deferred.length;
      break;
    }
    pendingTopics.length = 0;
    pendingTopics.push(...deferred);
  }
  const mapTopic = (topicId: string | null): string | null =>
    topicId === null ? null : (topicIdMap.get(topicId) ?? null);

  // Lessons: dedup by provider ref, else URL, else title+topic.
  const lessonKey = (l: Lesson) =>
    l.providerRef
      ? `${l.provider}:${l.providerRef}`
      : l.url
        ? `url:${l.url.trim().toLowerCase()}`
        : `title:${normalizeSearchText(l.title)}|${l.topicId ?? ""}`;
  const knownLessons = new Set(
    live(current.lessons)
      .filter((l) => l.profileId === targetProfileId)
      .map(lessonKey),
  );
  const lessonIdMap = new Map<string, string>();
  for (const lesson of live(incoming.lessons)) {
    const mappedSubject = lesson.subjectId ? subjectIdMap.get(lesson.subjectId) : undefined;
    if (lesson.subjectId && !mappedSubject) {
      plan.counts.skipped += 1;
      continue;
    }
    const candidate: Lesson = stamp({
      ...lesson,
      id: newId(),
      subjectId: mappedSubject ?? null,
      topicId: mapTopic(lesson.topicId),
      isFavorite: false,
      lastOpenedAt: null,
      completedAt: null,
    });
    const key = lessonKey(candidate);
    if (knownLessons.has(key)) {
      plan.counts.deduped += 1;
      continue;
    }
    if (!spend()) continue;
    knownLessons.add(key);
    lessonIdMap.set(lesson.id, candidate.id);
    plan.lessons.push(candidate);
    plan.counts.added += 1;
    plan.counts.lessons += 1;
  }

  // Questions: dedup by type + normalized statement. Attribution and
  // AI provenance ride along untouched.
  const questionKey = (q: Question) => `${q.type}|${normalizeSearchText(q.prompt)}`;
  const knownQuestions = new Set(
    live(current.questions)
      .filter((q) => q.profileId === targetProfileId)
      .map(questionKey),
  );
  const questionIdMap = new Map<string, string>();
  for (const question of live(incoming.questions)) {
    const mappedSubject = subjectIdMap.get(question.subjectId);
    if (!mappedSubject) {
      plan.counts.skipped += 1;
      continue;
    }
    const candidate: Question = stamp({
      ...question,
      id: newId(),
      subjectId: mappedSubject,
      topicId: mapTopic(question.topicId),
      bookmarked: false,
      personalNote: null,
    });
    const key = questionKey(candidate);
    if (knownQuestions.has(key)) {
      plan.counts.deduped += 1;
      continue;
    }
    if (!spend()) continue;
    knownQuestions.add(key);
    questionIdMap.set(question.id, candidate.id);
    plan.questions.push(candidate);
    plan.counts.added += 1;
    plan.counts.questions += 1;
  }

  // Flashcards: dedup by front+back; scheduling starts fresh.
  const cardKey = (c: Flashcard) =>
    `${normalizeSearchText(c.front)}|${normalizeSearchText(c.back)}`;
  const knownCards = new Set(
    live(current.flashcards)
      .filter((c) => c.profileId === targetProfileId)
      .map(cardKey),
  );
  const cardIdMap = new Map<string, string>();
  for (const card of live(incoming.flashcards)) {
    const mappedSubject = subjectIdMap.get(card.subjectId);
    if (!mappedSubject) {
      plan.counts.skipped += 1;
      continue;
    }
    const candidate: Flashcard = stamp({
      ...card,
      id: newId(),
      subjectId: mappedSubject,
      topicId: mapTopic(card.topicId),
      ...initialScheduling(new Date(nowIso)),
    });
    const key = cardKey(candidate);
    if (knownCards.has(key)) {
      plan.counts.deduped += 1;
      continue;
    }
    if (!spend()) continue;
    knownCards.add(key);
    cardIdMap.set(card.id, candidate.id);
    plan.flashcards.push(candidate);
    plan.counts.added += 1;
    plan.counts.flashcards += 1;
  }

  // Tags + assignments for added entities only.
  const entityIdMap = new Map<string, string>([
    ...subjectIdMap,
    ...topicIdMap,
    ...lessonIdMap,
    ...questionIdMap,
    ...cardIdMap,
  ]);
  const currentTags = live(current.tags).filter((t) => t.profileId === targetProfileId);
  const tagIdMap = new Map<string, string>();
  for (const tag of live(incoming.tags)) {
    const existing = [...currentTags, ...plan.tags].find(
      (t) => normalizeSearchText(t.name) === normalizeSearchText(tag.name),
    );
    if (existing) {
      tagIdMap.set(tag.id, existing.id);
    } else if (spend()) {
      const created = stamp({ ...tag, id: newId() });
      tagIdMap.set(tag.id, created.id);
      plan.tags.push(created);
      plan.counts.added += 1;
    }
  }
  const knownAssignments = new Set(
    live(current.tagAssignments).map((a) => `${a.tagId}|${a.entityType}|${a.entityId}`),
  );
  for (const assignment of live(incoming.tagAssignments)) {
    const mappedTag = tagIdMap.get(assignment.tagId);
    const mappedEntity = entityIdMap.get(assignment.entityId);
    if (!mappedTag || !mappedEntity) continue;
    const key = `${mappedTag}|${assignment.entityType}|${mappedEntity}`;
    if (knownAssignments.has(key)) continue;
    if (!spend()) continue;
    knownAssignments.add(key);
    plan.tagAssignments.push(
      stamp({ ...assignment, id: newId(), tagId: mappedTag, entityId: mappedEntity }),
    );
    plan.counts.added += 1;
  }
  return plan;
}

/* ------------------------------------------------------------------ */
/* R2.16 Recurrence occurrences                                        */
/* ------------------------------------------------------------------ */

export interface TaskOccurrence {
  /** Display task: the override, or the master shifted to this date. */
  task: Task;
  masterId: string;
  /** Local date key of this occurrence; null for plain tasks. */
  occurrenceKey: string | null;
  isOverride: boolean;
  isRecurring: boolean;
  /** Stable React/notification identity. */
  displayId: string;
}

const shiftToDateKey = (iso: string, dateKey: string, timeZone: string): string => {
  const { time } = isoToLocalInputs(iso, timeZone);
  const [hour, minute] = time.split(":").map(Number);
  return zonedTimeToUtc(dateKey, hour ?? 0, minute ?? 0, timeZone).toISOString();
};

/**
 * Expand tasks into agenda occurrences for a local-date window.
 * Plain tasks pass through (caller filters by window); series
 * masters expand virtually at the same wall-clock time (DST-safe);
 * a materialized override replaces its occurrence; exceptions
 * never appear. Overrides outside the window are dropped here —
 * they surface when their window is shown.
 */
export function expandTaskOccurrences(
  tasks: readonly Task[],
  windowStartKey: string,
  windowEndKeyExclusive: string,
  timeZone: string,
): TaskOccurrence[] {
  const liveTasks = tasks.filter((t) => t.deletedAt === null);
  const overrides = new Map<string, Task>();
  for (const task of liveTasks) {
    if (task.seriesId && task.occurrenceKey) {
      overrides.set(`${task.seriesId}@${task.occurrenceKey}`, task);
    }
  }
  const out: TaskOccurrence[] = [];
  for (const task of liveTasks) {
    if (task.seriesId) continue; // rendered via its master
    if (!task.recurrence) {
      out.push({
        task,
        masterId: task.id,
        occurrenceKey: null,
        isOverride: false,
        isRecurring: false,
        displayId: task.id,
      });
      continue;
    }
    const anchorIso = task.startsAt ?? task.dueAt;
    if (!anchorIso) continue; // a series needs an anchor date
    const anchorKey = localDateKey(new Date(anchorIso), timeZone);
    const keys = expandRecurrence(
      task.recurrence,
      anchorKey,
      windowStartKey,
      windowEndKeyExclusive,
    );
    for (const key of keys) {
      const override = overrides.get(`${task.id}@${key}`);
      if (override) {
        out.push({
          task: override,
          masterId: task.id,
          occurrenceKey: key,
          isOverride: true,
          isRecurring: true,
          displayId: `${task.id}@${key}`,
        });
        continue;
      }
      const durationMs =
        task.startsAt && task.endsAt ? Date.parse(task.endsAt) - Date.parse(task.startsAt) : null;
      const startsAt = task.startsAt ? shiftToDateKey(task.startsAt, key, timeZone) : null;
      const display: Task = {
        ...task,
        startsAt,
        endsAt:
          startsAt && durationMs !== null
            ? new Date(Date.parse(startsAt) + durationMs).toISOString()
            : task.endsAt,
        dueAt: task.dueAt ? shiftToDateKey(task.dueAt, key, timeZone) : null,
        reminderAt: task.reminderAt ? shiftToDateKey(task.reminderAt, key, timeZone) : null,
        status: "pending",
        completedAt: null,
      };
      out.push({
        task: display,
        masterId: task.id,
        occurrenceKey: key,
        isOverride: false,
        isRecurring: true,
        displayId: `${task.id}@${key}`,
      });
    }
  }
  return out.sort((a, b) =>
    (a.task.startsAt ?? a.task.dueAt ?? "").localeCompare(b.task.startsAt ?? b.task.dueAt ?? ""),
  );
}

/**
 * Best-effort local notifications for upcoming occurrences: plain
 * tasks keep their reminder; series contribute their next
 * occurrences inside 14 days (cap 20 total, soonest first). The OS
 * may still delay/drop them (Samsung battery limits) — stated in UI.
 */
export function desiredOccurrenceNotifications(
  tasks: readonly Task[],
  nowMs: number,
  timeZone: string,
  labels: { title: string },
): DesiredNotification[] {
  const todayKey = localDateKey(new Date(nowMs), timeZone);
  const horizonKey = localDateKey(new Date(nowMs + 14 * 86_400_000), timeZone);
  const occurrences = expandTaskOccurrences(tasks, todayKey, horizonKey, timeZone);
  return occurrences
    .filter(
      (o) =>
        o.task.status === "pending" && o.task.reminderAt && Date.parse(o.task.reminderAt) > nowMs,
    )
    .map((o) => ({
      identifier: `task-${o.displayId}`,
      title: labels.title,
      body: o.task.title,
      fireAtMs: Date.parse(o.task.reminderAt as string),
    }))
    .sort((a, b) => a.fireAtMs - b.fireAtMs)
    .slice(0, 20);
}

/**
 * Next not-yet-completed occurrence key of a series (for plain
 * recurring tasks without an agenda block, whose list row completes
 * the next occurrence instead of the whole series). Skips
 * exceptions and occurrences already completed via overrides.
 */
export function nextPendingOccurrenceKey(
  tasks: readonly Task[],
  master: Task,
  timeZone: string,
  todayKey: string,
): string | null {
  if (!master.recurrence) return null;
  const anchorIso = master.startsAt ?? master.dueAt;
  if (!anchorIso) return null;
  const anchorKey = localDateKey(new Date(anchorIso), timeZone);
  const doneKeys = new Set(
    tasks
      .filter(
        (t) => t.seriesId === master.id && t.occurrenceKey && t.status === "done" && !t.deletedAt,
      )
      .map((t) => t.occurrenceKey as string),
  );
  const horizon = addDaysToDateKey(todayKey, 366);
  const keys = expandRecurrence(
    master.recurrence,
    anchorKey,
    anchorKey < todayKey ? anchorKey : todayKey,
    horizon,
    400,
  );
  return keys.find((key) => !doneKeys.has(key)) ?? null;
}

/** R1.7 reverse schedule: a weekly Sunday review series until the exam. */
export function weeklyReviewRule(untilKey: string): RecurrenceRule {
  return {
    freq: "weekly",
    interval: 1,
    weekdays: [0],
    untilKey,
    count: null,
    exceptions: [],
  };
}

/* ------------------------------------------------------------------ */
/* R2.17 FSRS settings                                                 */
/* ------------------------------------------------------------------ */

export interface SchedulingSettings {
  algorithm: SchedulingAlgorithm;
  retention: number;
  migratedAt: string | null;
  /** Slice 6: fitted FSRS parameters (null = published defaults). */
  fittedParameters: number[] | null;
  fittedAt: string | null;
  fittedReviewCount: number;
}

export const DEFAULT_SCHEDULING: SchedulingSettings = {
  algorithm: "sm2",
  retention: 0.9,
  migratedAt: null,
  fittedParameters: null,
  fittedAt: null,
  fittedReviewCount: 0,
};

export function parseSchedulingSettings(value: unknown): SchedulingSettings {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SCHEDULING };
  const raw = value as Record<string, unknown>;
  const fitted =
    Array.isArray(raw.fittedParameters) &&
    raw.fittedParameters.length === 19 &&
    raw.fittedParameters.every(
      (entry) => typeof entry === "number" && Number.isFinite(entry) && entry >= 0 && entry <= 100,
    )
      ? (raw.fittedParameters as number[])
      : null;
  return {
    algorithm: raw.algorithm === "fsrs" ? "fsrs" : "sm2",
    retention: clampRetention(raw.retention),
    migratedAt: typeof raw.migratedAt === "string" && raw.migratedAt ? raw.migratedAt : null,
    fittedParameters: fitted,
    fittedAt: fitted && typeof raw.fittedAt === "string" && raw.fittedAt ? raw.fittedAt : null,
    fittedReviewCount:
      fitted && typeof raw.fittedReviewCount === "number" && Number.isFinite(raw.fittedReviewCount)
        ? Math.max(0, Math.floor(raw.fittedReviewCount))
        : 0,
  };
}

/* ------------------------------------------------------------------ */
/* R2.19 YouTube metadata refresh                                      */
/* ------------------------------------------------------------------ */

export const METADATA_STALE_DAYS = 30;
/** Per-session budget cap: at most this many lessons re-checked. */
export const METADATA_REFRESH_BUDGET = 20;

export function metadataStaleBeforeIso(now: Date): string {
  return new Date(now.getTime() - METADATA_STALE_DAYS * 86_400_000).toISOString();
}

export function isMetadataStale(lesson: Lesson, now: Date): boolean {
  if (lesson.provider !== "youtube" || !lesson.providerRef) return false;
  const stamp = lesson.metadataRefreshedAt ?? lesson.createdAt;
  return stamp < metadataStaleBeforeIso(now);
}

/**
 * Merge refreshed metadata into a lesson. Metadata only: title,
 * duration and thumbnail update when the source provides them;
 * description (which carries module path metadata), progress and
 * organization are untouched. An unavailable video keeps its stored
 * metadata and only the re-check stamp moves, so it is not retried
 * every session.
 */
export function mergeRefreshedMetadata(
  lesson: Lesson,
  metadata: VideoMetadata,
  nowIso: string,
): Lesson {
  if (!metadata.available) {
    return { ...lesson, metadataRefreshedAt: nowIso, updatedAt: nowIso };
  }
  return {
    ...lesson,
    title: metadata.title?.trim() ? metadata.title.trim().slice(0, 200) : lesson.title,
    durationSeconds: metadata.durationSeconds ?? lesson.durationSeconds,
    thumbnailUrl: metadata.thumbnailUrl ?? lesson.thumbnailUrl,
    metadataRefreshedAt: nowIso,
    updatedAt: nowIso,
  };
}
