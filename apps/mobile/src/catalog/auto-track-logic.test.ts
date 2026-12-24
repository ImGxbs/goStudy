import { describe, expect, it } from "vitest";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import {
  assemblyDecision,
  assemblyProgress,
  AUTO_TRACK_BATCH_SIZE,
  continueWatching,
  durationParts,
  goalChangeQueue,
  mergeQueue,
  orderedTrackSubjects,
  parseAutoTrackState,
  prioritizeQueue,
  subjectProgress,
  trackModuleRefs,
} from "./auto-track-logic";
import { planCatalogAdd, trackById, trackSelection, trackSubjects } from "./catalog-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device",
};

const subject = (id: string, name: string, sortOrder = 0): Subject => ({
  ...base,
  id,
  categoryId: null,
  name,
  colorToken: null,
  icon: null,
  sortOrder,
  archivedAt: null,
  isFavorite: false,
});

const topic = (id: string, subjectId: string, name: string, sortOrder = 0): Topic => ({
  ...base,
  id,
  subjectId,
  parentTopicId: null,
  name,
  sortOrder,
  isFavorite: false,
});

const lesson = (
  id: string,
  subjectId: string,
  topicId: string,
  sortOrder: number,
  extra: Partial<Lesson> = {},
): Lesson => ({
  ...base,
  id,
  subjectId,
  topicId,
  categoryId: null,
  title: `Aula ${id}`,
  kind: "video",
  url: `https://example.com/${id}`,
  description: null,
  durationSeconds: 600,
  thumbnailUrl: null,
  provider: "youtube",
  providerRef: id,
  isFavorite: false,
  lastOpenedAt: null,
  completedAt: null,
  metadataRefreshedAt: null,
  videoHealth: "unknown" as const,
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
  sortOrder,
  ...extra,
});

describe("track auto-add plan (zero marking)", () => {
  it("choosing a goal plans ALL subjects and ALL modules of the track", () => {
    for (const trackId of [
      "enem",
      "vestibulares",
      "concursos",
      "ensino-medio",
      "ensino-fundamental",
    ]) {
      const track = trackById(trackId)!;
      const plan = planCatalogAdd(trackSelection(track), [], [], "pt-BR");
      const subjects = trackSubjects(track);
      expect(plan.subjectsToCreate.map((entry) => entry.catalogSubjectId)).toEqual(
        subjects.map((entry) => entry.id),
      );
      const plannedModules = plan.topicsToCreate.filter((entry) => entry.parentCatalogId === null);
      expect(plannedModules.map((entry) => entry.catalogId)).toEqual(
        trackModuleRefs(track).map((ref) => ref.catalogModuleId),
      );
      expect(plan.skippedModules).toBe(0);
    }
  });

  it("re-choosing / completing an existing track only adds what is missing", () => {
    const track = trackById("ensino-fundamental")!;
    const first = trackSubjects(track)[0]!;
    const existingSubject = subject("s1", first.name["pt-BR"]);
    const existingTopic = topic("t1", "s1", first.modules[0]!.name["pt-BR"]);
    const plan = planCatalogAdd(trackSelection(track), [existingSubject], [existingTopic], "pt-BR");
    expect(plan.subjectsToCreate.map((entry) => entry.catalogSubjectId)).not.toContain(first.id);
    expect(plan.skippedModules).toBe(1);
    expect(plan.topicsToCreate.some((entry) => entry.catalogId === first.modules[0]!.id)).toBe(
      false,
    );
    // Every other module of the track is still planned.
    expect(plan.topicsToCreate.filter((entry) => entry.parentCatalogId === null)).toHaveLength(
      trackModuleRefs(track).length - 1,
    );
  });
});

describe("priority queue", () => {
  const items = [
    { id: "mat-1", subject: "mat" },
    { id: "mat-2", subject: "mat" },
    { id: "mat-3", subject: "mat" },
    { id: "fis-1", subject: "fis" },
    { id: "fis-2", subject: "fis" },
    { id: "qui-1", subject: "qui" },
  ];

  it("first module of each subject first (round-robin), then module order", () => {
    expect(prioritizeQueue(items, (item) => item.subject).map((item) => item.id)).toEqual([
      "mat-1",
      "fis-1",
      "qui-1",
      "mat-2",
      "fis-2",
      "mat-3",
    ]);
  });

  it("focus subject goes first in module order (subject tap)", () => {
    expect(prioritizeQueue(items, (item) => item.subject, "fis").map((item) => item.id)).toEqual([
      "fis-1",
      "fis-2",
      "mat-1",
      "qui-1",
      "mat-2",
      "mat-3",
    ]);
  });

  it("batch respects the per-run cap and keeps the remainder queued", () => {
    const queue = Array.from({ length: 20 }, (_, index) => `topic-${index}`);
    const decision = assemblyDecision({
      trackId: "enem",
      queueTopicIds: queue,
      alreadyRunning: false,
    });
    expect(decision).toEqual({
      action: "assemble",
      batchTopicIds: queue.slice(0, AUTO_TRACK_BATCH_SIZE),
      remainingTopicIds: queue.slice(AUTO_TRACK_BATCH_SIZE),
    });
  });
});

describe("resume / goal change / completion decisions", () => {
  it("no track or already running or empty queue means no assembly", () => {
    expect(
      assemblyDecision({ trackId: null, queueTopicIds: ["a"], alreadyRunning: false }),
    ).toEqual({
      action: "none",
      reason: "no-track",
    });
    expect(
      assemblyDecision({ trackId: "enem", queueTopicIds: ["a"], alreadyRunning: true }),
    ).toEqual({
      action: "none",
      reason: "already-running",
    });
    expect(assemblyDecision({ trackId: "enem", queueTopicIds: [], alreadyRunning: false })).toEqual(
      {
        action: "none",
        reason: "complete",
      },
    );
  });

  it("resume keeps persisted order, drops finished, appends new incomplete", () => {
    expect(mergeQueue(["b", "a", "done"], ["a", "b", "c"])).toEqual(["b", "a", "c"]);
    expect(mergeQueue([], ["a", "b"])).toEqual(["a", "b"]);
    expect(mergeQueue(["a"], [])).toEqual([]);
  });

  it("goal change keeps shared queue places and queues the new track's rest", () => {
    expect(
      goalChangeQueue({
        previousQueueTopicIds: ["shared-1", "old-only"],
        prioritizedIncompleteTopicIds: ["new-1", "shared-1", "new-2"],
      }),
    ).toEqual(["shared-1", "new-1", "new-2"]);
  });

  it("persisted state parses defensively", () => {
    expect(parseAutoTrackState(null)).toBeNull();
    expect(parseAutoTrackState("not json")).toBeNull();
    expect(parseAutoTrackState(JSON.stringify({ version: 2, trackId: "enem" }))).toBeNull();
    expect(
      parseAutoTrackState(
        JSON.stringify({
          version: 1,
          trackId: "enem",
          chosenAt: "2026-12-22T00:00:00.000Z",
          queueTopicIds: ["t1", 42, "t2"],
          totalModules: 90,
          updatedAt: "2026-12-22T00:00:00.000Z",
        }),
      ),
    ).toMatchObject({ trackId: "enem", queueTopicIds: ["t1", "t2"], totalModules: 90 });
  });

  it("assembly progress is complete only when nothing remains", () => {
    expect(
      assemblyProgress({
        totalModules: 10,
        watchableModules: 10,
        readyModules: 10,
        remainingModules: 0,
      }).complete,
    ).toBe(true);
    expect(
      assemblyProgress({
        totalModules: 10,
        watchableModules: 8,
        readyModules: 3,
        remainingModules: 7,
      }).complete,
    ).toBe(false);
    expect(
      assemblyProgress({
        totalModules: 0,
        watchableModules: 0,
        readyModules: 0,
        remainingModules: 0,
      }).complete,
    ).toBe(false);
  });
});

describe("subject progress and next lesson", () => {
  const mat = subject("mat", "Matemática");
  const topics = [
    topic("m2", "mat", "Funções", 1),
    topic("m1", "mat", "Matemática básica", 0),
    topic("sub", "mat", "Operações", 0),
  ];
  topics[2] = { ...topics[2]!, parentTopicId: "m1" };
  const lessons = [
    lesson("l3", "mat", "m2", 0),
    lesson("l2", "mat", "m1", 1),
    lesson("l1", "mat", "m1", 0, { completedAt: "2026-12-20T00:00:00.000Z" }),
  ];

  it("orders modules in catalog order and lessons in line order", () => {
    const progress = subjectProgress(mat, topics, lessons, trackById("enem"));
    expect(progress.modules.map((entry) => entry.topic.id)).toEqual(["m1", "m2"]);
    expect(progress.modules[0]!.lessons.map((entry) => entry.id)).toEqual(["l1", "l2"]);
    expect(progress.lessonsTotal).toBe(3);
    expect(progress.lessonsWatched).toBe(1);
    expect(progress.fraction).toBeCloseTo(1 / 3);
    expect(progress.nextLesson?.id).toBe("l2");
    expect(progress.currentModule?.id).toBe("m1");
    expect(progress.allWatched).toBe(false);
  });

  it("empty subject has no next lesson and zero fraction", () => {
    const progress = subjectProgress(mat, [], []);
    expect(progress).toMatchObject({
      lessonsTotal: 0,
      fraction: 0,
      nextLesson: null,
      currentModule: null,
    });
  });

  it("all watched reports completion with last module as current", () => {
    const done = lessons.map((entry) => ({ ...entry, completedAt: "2026-12-20T00:00:00.000Z" }));
    const progress = subjectProgress(mat, topics, done, trackById("enem"));
    expect(progress.allWatched).toBe(true);
    expect(progress.nextLesson).toBeNull();
    expect(progress.currentModule?.id).toBe("m2");
  });
});

describe("continue watching", () => {
  const mat = subject("mat", "Matemática", 0);
  const fis = subject("fis", "Física", 1);
  const topics = [topic("m1", "mat", "Matemática básica"), topic("f1", "fis", "Cinemática")];

  it("resumes the most recently opened unwatched lesson exactly", () => {
    const lessons = [
      lesson("l1", "mat", "m1", 0, { lastOpenedAt: "2026-12-21T10:00:00.000Z" }),
      lesson("l2", "fis", "f1", 0, { lastOpenedAt: "2026-12-22T10:00:00.000Z" }),
    ];
    expect(continueWatching([mat, fis], topics, lessons)?.lesson.id).toBe("l2");
  });

  it("after finishing the opened lesson, continues that subject's line", () => {
    const lessons = [
      lesson("l1", "mat", "m1", 0),
      lesson("f-a", "fis", "f1", 0, {
        lastOpenedAt: "2026-12-22T10:00:00.000Z",
        completedAt: "2026-12-22T10:30:00.000Z",
      }),
      lesson("f-b", "fis", "f1", 1),
    ];
    const next = continueWatching([mat, fis], topics, lessons);
    expect(next?.lesson.id).toBe("f-b");
    expect(next?.subject.id).toBe("fis");
    expect(next?.topic?.id).toBe("f1");
  });

  it("with no history, offers the first unwatched lesson in subject order", () => {
    const lessons = [lesson("f1l", "fis", "f1", 0), lesson("m1l", "mat", "m1", 0)];
    expect(continueWatching([fis, mat], topics, lessons, trackById("enem"))?.lesson.id).toBe("m1l");
  });

  it("null when nothing assembled or everything watched", () => {
    expect(continueWatching([mat], topics, [])).toBeNull();
    const done = [lesson("l1", "mat", "m1", 0, { completedAt: "2026-12-22T00:00:00.000Z" })];
    expect(continueWatching([mat], topics, done)).toBeNull();
  });
});

describe("ordered track subjects", () => {
  it("track subjects first in track order, extras after, archived excluded", () => {
    const track = trackById("ensino-fundamental")!;
    const catalog = trackSubjects(track);
    const subjects = [
      subject("extra", "Xadrez", 0),
      subject("second", catalog[1]!.name["pt-BR"], 5),
      subject("first", catalog[0]!.name["pt-BR"], 9),
      {
        ...subject("archived", catalog[2]!.name["pt-BR"], 1),
        archivedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    expect(orderedTrackSubjects(track, subjects).map((entry) => entry.id)).toEqual([
      "first",
      "second",
      "extra",
    ]);
    expect(orderedTrackSubjects(null, subjects).map((entry) => entry.id)).toEqual([
      "extra",
      "second",
      "first",
    ]);
  });

  it("duration parts round to minutes", () => {
    expect(durationParts(null)).toBeNull();
    expect(durationParts(0)).toBeNull();
    expect(durationParts(754)).toEqual({ hours: 0, minutes: 13 });
    expect(durationParts(3900)).toEqual({ hours: 1, minutes: 5 });
  });
});
