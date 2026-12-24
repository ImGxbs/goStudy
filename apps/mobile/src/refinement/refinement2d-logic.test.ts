import { describe, expect, it } from "vitest";

import {
  EMPTY_COLLECTION,
  initialScheduling,
  QUESTION_FIELD_DEFAULTS,
  type Flashcard,
  type Lesson,
  type ProfileCollection,
  type Question,
  type Subject,
  type Task,
  type Topic,
} from "@study-platform/core";

import {
  backupDue,
  backupTempFileName,
  effectiveLastBackupAt,
  isBackupTempFileName,
  backupFileName,
  backupRetentionVictims,
  buildModuleShare,
  DEFAULT_AUTO_BACKUP,
  desiredOccurrenceNotifications,
  expandTaskOccurrences,
  isMetadataStale,
  mergeRefreshedMetadata,
  nextPendingOccurrenceKey,
  parseAutoBackupConfig,
  parseSchedulingSettings,
  plainSnippet,
  planModuleImport,
  shouldShowBackupReminder,
  weeklyReviewRule,
} from "./refinement2d-logic";

const NOW = "2026-12-22T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: "device-1" };

describe("R2.5 backup logic", () => {
  const config = {
    ...DEFAULT_AUTO_BACKUP,
    enabled: true,
    folderUri: "content://folder",
    intervalDays: 7,
    lastBackupAt: "2026-12-20T10:00:00.000Z",
  };
  it("due only when enabled, folder chosen and interval elapsed", () => {
    expect(backupDue(config, new Date("2026-12-26T10:00:00.000Z"))).toBe(false);
    expect(backupDue(config, new Date("2026-12-27T10:00:00.000Z"))).toBe(true);
    expect(backupDue({ ...config, enabled: false }, new Date("2027-01-01"))).toBe(false);
    expect(backupDue({ ...config, lastBackupAt: null }, new Date(NOW))).toBe(true);
  });

  it("stale reminder is gentle, once, dismissible for 30 days", () => {
    const now = new Date("2027-01-20T10:00:00.000Z");
    expect(shouldShowBackupReminder(config, now, true)).toBe(true);
    expect(shouldShowBackupReminder(config, now, false)).toBe(false);
    expect(
      shouldShowBackupReminder(
        { ...config, reminderDismissedAt: "2027-01-10T10:00:00.000Z" },
        now,
        true,
      ),
    ).toBe(false);
    expect(
      shouldShowBackupReminder({ ...DEFAULT_AUTO_BACKUP, lastBackupAt: null }, new Date(NOW), true),
    ).toBe(true);
  });

  it("retention deletes only our oldest backups", () => {
    const names = [
      "gostudy-backup-20261201-100000.studyprofile",
      "gostudy-backup-20261208-100000.studyprofile",
      "gostudy-backup-20261215-100000.studyprofile",
      "gostudy-backup-20261222-100000.studyprofile",
      "foto.jpg",
      "outro.studyprofile",
    ];
    expect(backupRetentionVictims(names, 2)).toEqual([
      "gostudy-backup-20261208-100000.studyprofile",
      "gostudy-backup-20261201-100000.studyprofile",
    ]);
    expect(backupFileName(new Date("2026-12-22T13:05:09.000Z"))).toBe(
      "gostudy-backup-20261222-130509.studyprofile",
    );
    expect(parseAutoBackupConfig({ intervalDays: 99, retention: 5 }).intervalDays).toBe(7);
    expect(parseAutoBackupConfig("junk")).toEqual(DEFAULT_AUTO_BACKUP);
  });
});

describe("R2.6 snippets", () => {
  it("strips markup/images and truncates", () => {
    expect(plainSnippet("Veja ![figura](https://x/y.png) a **função**")).not.toContain("http");
    expect(plainSnippet("a".repeat(200))).toHaveLength(140);
  });
});

const subject = (id: string, profileId: string, name: string): Subject => ({
  id,
  profileId,
  categoryId: null,
  name,
  colorToken: null,
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  isFavorite: true,
  ...base,
});
const topic = (id: string, profileId: string, subjectId: string, name: string): Topic => ({
  id,
  profileId,
  subjectId,
  parentTopicId: null,
  name,
  sortOrder: 0,
  isFavorite: false,
  ...base,
});
const lesson = (id: string, profileId: string, subjectId: string, topicId: string): Lesson => ({
  id,
  profileId,
  subjectId,
  topicId,
  categoryId: null,
  title: "Aula de funções",
  kind: "video",
  url: "https://youtu.be/abc123XYZ_-",
  description: null,
  durationSeconds: 600,
  thumbnailUrl: null,
  provider: "youtube",
  providerRef: "abc123XYZ_-",
  isFavorite: true,
  lastOpenedAt: NOW,
  completedAt: NOW,
  sortOrder: 0,
  metadataRefreshedAt: null,
  videoHealth: "unknown" as const,
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
  ...base,
});
const question = (id: string, profileId: string, subjectId: string, topicId: string): Question => ({
  id,
  profileId,
  subjectId,
  topicId,
  type: "multiple_choice",
  prompt: "Quanto é 2+2?",
  explanation: "4",
  difficulty: "easy",
  source: "imported",
  aiProvider: "enem",
  aiModel: null,
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
  bookmarked: true,
  personalNote: "minha anotação secreta",
  banca: "ENEM",
  examYear: 2024,
  payload: { options: ["4", "5"], correctIndex: 0 },
  ...base,
});
const card = (id: string, profileId: string, subjectId: string, topicId: string): Flashcard => ({
  id,
  profileId,
  subjectId,
  topicId,
  front: "2+2?",
  back: "4",
  source: "ai",
  aiProvider: "pollinations",
  aiModel: "openai",
  ...initialScheduling(new Date(NOW)),
  state: "review",
  intervalDays: 30,
  repetitions: 5,
  ...base,
});

function senderCollection(): ProfileCollection {
  return {
    ...EMPTY_COLLECTION,
    profiles: [{ id: "sender", displayName: "Remetente", ...base }],
    subjects: [subject("s1", "sender", "Matemática")],
    topics: [topic("t1", "sender", "s1", "Funções"), topic("t2", "sender", "s1", "Geometria")],
    lessons: [
      lesson("l1", "sender", "s1", "t1"),
      {
        ...lesson("l2", "sender", "s1", "t2"),
        title: "Aula de geometria",
        providerRef: "xyz987ABC_-",
        url: "https://youtu.be/xyz987ABC_-",
      },
    ],
    questions: [question("q1", "sender", "s1", "t1")],
    flashcards: [card("c1", "sender", "s1", "t1")],
  };
}

describe("R2.7 share module", () => {
  it("builds a subset without sender-private state", () => {
    const share = buildModuleShare(senderCollection(), "s1", "t1", new Date(NOW));
    expect(share?.counts).toEqual({ topics: 1, lessons: 1, questions: 1, flashcards: 1 });
    expect(share?.collection.profiles).toHaveLength(0);
    expect(share?.collection.lessons[0]?.completedAt).toBeNull();
    expect(share?.collection.questions[0]?.personalNote).toBeNull();
    expect(share?.collection.questions[0]?.bookmarked).toBe(false);
    expect(share?.collection.questions[0]?.banca).toBe("ENEM");
    expect(share?.collection.flashcards[0]?.source).toBe("ai");
    expect(share?.collection.flashcards[0]?.state).toBe("new");
    const whole = buildModuleShare(senderCollection(), "s1", null, new Date(NOW));
    expect(whole?.counts.lessons).toBe(2);
  });

  it("import dedups by content, remaps ids, keeps attribution", () => {
    const share = buildModuleShare(senderCollection(), "s1", null, new Date(NOW));
    if (!share) throw new Error("share expected");
    let counter = 0;
    const newId = () => `new-${++counter}`;
    const empty: ProfileCollection = { ...EMPTY_COLLECTION };
    const first = planModuleImport(share.collection, empty, "receiver", NOW, newId);
    expect(first.counts.lessons).toBe(2);
    expect(first.counts.questions).toBe(1);
    expect(first.questions[0]?.profileId).toBe("receiver");
    expect(first.questions[0]?.banca).toBe("ENEM");
    expect(first.questions[0]?.personalNote).toBeNull();
    expect(first.flashcards[0]?.aiProvider).toBe("pollinations");
    expect(first.lessons[0]?.completedAt).toBeNull();

    // Importing the same file again into the now-populated profile
    // adds nothing.
    const populated: ProfileCollection = {
      ...EMPTY_COLLECTION,
      subjects: first.subjects,
      topics: first.topics,
      lessons: first.lessons,
      questions: first.questions,
      flashcards: first.flashcards,
      tags: first.tags,
      tagAssignments: first.tagAssignments,
    };
    const second = planModuleImport(share.collection, populated, "receiver", NOW, newId);
    expect(second.counts.added).toBe(0);
    expect(second.counts.deduped).toBeGreaterThan(0);
  });
});

const masterTask = (over: Partial<Task> = {}): Task => ({
  id: "master",
  profileId: "p1",
  title: "Estudar funções",
  description: null,
  subjectId: null,
  topicId: null,
  // 19:00 in America/Sao_Paulo (UTC-3)
  startsAt: "2026-12-21T22:00:00.000Z",
  endsAt: "2026-12-21T23:00:00.000Z",
  dueAt: null,
  reminderAt: "2026-12-21T21:45:00.000Z",
  priority: "normal",
  status: "pending",
  completedAt: null,
  recurrence: {
    freq: "weekly",
    interval: 1,
    weekdays: [1, 3],
    untilKey: null,
    count: null,
    exceptions: ["2026-12-23"],
  },
  seriesId: null,
  occurrenceKey: null,
  ...base,
  ...over,
});

describe("R2.16 occurrence expansion", () => {
  it("expands weekly series, skips exceptions, override replaces", () => {
    const override: Task = {
      ...masterTask(),
      id: "override",
      recurrence: null,
      seriesId: "master",
      occurrenceKey: "2026-12-28",
      title: "Estudar funções (remarcado)",
      status: "done",
      completedAt: NOW,
    };
    const occurrences = expandTaskOccurrences(
      [masterTask(), override],
      "2026-12-21",
      "2027-01-01",
      "America/Sao_Paulo",
    );
    expect(occurrences.map((o) => o.occurrenceKey)).toEqual([
      "2026-12-21",
      "2026-12-28",
      "2026-12-30",
    ]);
    expect(occurrences[1]?.isOverride).toBe(true);
    expect(occurrences[1]?.task.status).toBe("done");
    expect(occurrences[0]?.task.startsAt).toBe("2026-12-21T22:00:00.000Z");
    expect(occurrences[2]?.task.startsAt).toBe("2026-12-30T22:00:00.000Z");
  });

  it("keeps wall-clock time across DST transitions", () => {
    // Daily 09:00 America/New_York; spring forward 2026-03-08.
    const daily = masterTask({
      startsAt: "2026-03-06T14:00:00.000Z", // 09:00 EST
      endsAt: "2026-03-06T15:00:00.000Z",
      reminderAt: null,
      recurrence: {
        freq: "daily",
        interval: 1,
        weekdays: [],
        untilKey: null,
        count: null,
        exceptions: [],
      },
    });
    const occurrences = expandTaskOccurrences(
      [daily],
      "2026-03-06",
      "2026-03-11",
      "America/New_York",
    );
    expect(occurrences.map((o) => o.task.startsAt)).toEqual([
      "2026-03-06T14:00:00.000Z",
      "2026-03-07T14:00:00.000Z",
      "2026-03-08T13:00:00.000Z", // 09:00 EDT after spring forward
      "2026-03-09T13:00:00.000Z",
      "2026-03-10T13:00:00.000Z",
    ]);
  });

  it("notifications cover upcoming occurrences, capped", () => {
    const notifications = desiredOccurrenceNotifications(
      [masterTask()],
      Date.parse("2026-12-20T00:00:00.000Z"),
      "America/Sao_Paulo",
      { title: "Lembrete" },
    );
    expect(notifications.map((n) => n.identifier)).toEqual([
      "task-master@2026-12-21",
      "task-master@2026-12-28",
      "task-master@2026-12-30",
    ]);
    expect(weeklyReviewRule("2027-01-10").weekdays).toEqual([0]);
    const doneOverride: Task = {
      ...masterTask(),
      id: "done-override",
      recurrence: null,
      seriesId: "master",
      occurrenceKey: "2026-12-21",
      status: "done",
      completedAt: NOW,
    };
    expect(
      nextPendingOccurrenceKey(
        [masterTask(), doneOverride],
        masterTask(),
        "America/Sao_Paulo",
        "2026-12-21",
      ),
    ).toBe("2026-12-28"); // 23rd is an exception
  });
});

describe("R2.17/R2.19 settings + metadata merge", () => {
  it("parses scheduling settings tolerantly", () => {
    expect(parseSchedulingSettings(null).algorithm).toBe("sm2");
    expect(parseSchedulingSettings({ algorithm: "fsrs", retention: 5 }).retention).toBe(0.97);
    expect(parseSchedulingSettings({ algorithm: "junk" }).algorithm).toBe("sm2");
  });

  it("staleness counts from refresh stamp, else creation", () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    const old = lesson("l1", "p1", "s1", "t1");
    expect(isMetadataStale({ ...old, createdAt: "2026-10-01T10:00:00.000Z" }, now)).toBe(true);
    expect(
      isMetadataStale(
        { ...old, createdAt: "2026-10-01T10:00:00.000Z", metadataRefreshedAt: NOW },
        now,
      ),
    ).toBe(false);
    expect(isMetadataStale({ ...old, provider: "manual", providerRef: null }, now)).toBe(false);
  });

  it("merge updates metadata only; unavailable keeps stored data", () => {
    const stored = {
      ...lesson("l1", "p1", "s1", "t1"),
      description: "path-meta-header\nDescrição",
      completedAt: NOW,
    };
    const merged = mergeRefreshedMetadata(
      stored,
      {
        videoId: "abc123XYZ_-",
        available: true,
        title: "Título novo",
        durationSeconds: 754,
        thumbnailUrl: "https://img/new.jpg",
      },
      NOW,
    );
    expect(merged.title).toBe("Título novo");
    expect(merged.durationSeconds).toBe(754);
    expect(merged.description).toBe(stored.description);
    expect(merged.completedAt).toBe(NOW);
    expect(merged.metadataRefreshedAt).toBe(NOW);

    const gone = mergeRefreshedMetadata(
      stored,
      {
        videoId: "abc123XYZ_-",
        available: false,
        title: null,
        durationSeconds: null,
        thumbnailUrl: null,
      },
      NOW,
    );
    expect(gone.title).toBe(stored.title);
    expect(gone.metadataRefreshedAt).toBe(NOW);
  });
});

describe("M2 transactional backup logic", () => {
  const verified = {
    ...DEFAULT_AUTO_BACKUP,
    enabled: true,
    folderUri: "content://folder",
    intervalDays: 7,
    lastBackupAt: "2026-12-20T10:00:00.000Z",
    lastBackupFile: "gostudy-backup-20261220-100000.studyprofile",
    lastBackupSha256: "a".repeat(64),
    lastVerifiedAt: "2026-12-20T10:00:01.000Z",
  };

  it("recorded backup missing from folder no longer suppresses reminder/due", () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    // File present: recent verified backup, nothing due, no reminder.
    expect(effectiveLastBackupAt(verified, [verified.lastBackupFile])).toBe(verified.lastBackupAt);
    expect(backupDue(verified, now, [verified.lastBackupFile])).toBe(false);
    expect(shouldShowBackupReminder(verified, now, true, [verified.lastBackupFile])).toBe(false);
    // File gone (torn write cleaned up / user deleted): counts as no
    // backup — due immediately and reminder shows.
    expect(effectiveLastBackupAt(verified, [])).toBeNull();
    expect(backupDue(verified, now, [])).toBe(true);
    expect(shouldShowBackupReminder(verified, now, true, [])).toBe(true);
    // Unknown folder listing keeps legacy behavior.
    expect(effectiveLastBackupAt(verified, null)).toBe(verified.lastBackupAt);
  });

  it("config parse keeps valid hash/verified fields, drops invalid hash", () => {
    const parsed = parseAutoBackupConfig(verified);
    expect(parsed.lastBackupSha256).toBe("a".repeat(64));
    expect(parsed.lastVerifiedAt).toBe(verified.lastVerifiedAt);
    expect(
      parseAutoBackupConfig({ ...verified, lastBackupSha256: "not-a-hash" }).lastBackupSha256,
    ).toBeNull();
    expect(parseAutoBackupConfig({}).lastBackupSha256).toBeNull();
  });

  it("temp backup names are recognizable and ignored by retention", () => {
    const finalName = "gostudy-backup-20261222-100000.studyprofile";
    expect(backupTempFileName(finalName)).toBe(`${finalName}.tmp`);
    expect(isBackupTempFileName(backupTempFileName(finalName))).toBe(true);
    expect(isBackupTempFileName(finalName)).toBe(false);
    expect(backupRetentionVictims([finalName, backupTempFileName(finalName)], 1)).toEqual([]);
  });
});
