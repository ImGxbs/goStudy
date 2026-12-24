import { describe, expect, it } from "vitest";

import type { Lesson } from "@study-platform/core";

import { encodePathMeta, type PlannedLesson } from "./lesson-path-logic";
import { planLessonLineRepair, REPAIR_EXTRA_SORT_BASE } from "./profile-repair-logic";

/**
 * APK 0.1 profile repair: existing profiles receive the repaired
 * catalog-v3 lesson lines, replacing only unstarted seeded lessons
 * and preserving every trace of student progress.
 */

let seq = 0;
function planned(ref: string, step: number): PlannedLesson {
  return {
    candidate: {
      providerId: "keyless-youtube",
      externalId: ref,
      title: `Aula ${ref}`,
      description: null,
      channelTitle: "Canal",
      url: `https://www.youtube.com/watch?v=${ref}`,
      thumbnailUrl: null,
      durationSeconds: 600,
      publishedAt: null,
      attribution: "YouTube",
    },
    role: step === 1 ? "intro" : "theory",
    submoduleIndex: -1,
    submoduleName: null,
    step,
    score: 0,
  };
}

function lesson(overrides: Partial<Lesson> & { providerRef: string | null }): Lesson {
  seq += 1;
  const entry = planned(overrides.providerRef ?? `manual${seq}`, overrides.sortOrder ?? seq);
  return {
    id: `lesson-${seq}`,
    profileId: "profile-1",
    subjectId: "subject-1",
    topicId: "topic-1",
    categoryId: null,
    title: `Aula ${overrides.providerRef ?? seq}`,
    kind: "video",
    url: overrides.providerRef
      ? `https://www.youtube.com/watch?v=${overrides.providerRef}`
      : "https://example.com/aula",
    description: overrides.providerRef ? encodePathMeta(entry) : null,
    durationSeconds: 600,
    thumbnailUrl: null,
    provider: overrides.providerRef ? "youtube" : "manual",
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: seq,
    metadataRefreshedAt: null,
    videoHealth: "unknown",
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "device-1",
    ...overrides,
  };
}

const empty = { referencedLessonIds: new Set<string>(), deletedProviderRefs: new Set<string>() };

describe("planLessonLineRepair", () => {
  it("replaces unstarted seeded lessons with the repaired line", () => {
    const oldIntro = lesson({ providerRef: "old-intro00", sortOrder: 1 });
    const kept = lesson({ providerRef: "kept-video0", sortOrder: 2 });
    const plan = planLessonLineRepair({
      existing: [oldIntro, kept],
      planned: [planned("new-intro00", 1), planned("kept-video0", 2)],
      ...empty,
    });
    expect(plan.deleteIds).toEqual([oldIntro.id]);
    expect(plan.insert.map((entry) => entry.candidate.externalId)).toEqual(["new-intro00"]);
    expect(plan.changed).toBe(true);
  });

  it("preserves completed/opened/favorited/referenced lessons outside the line", () => {
    const completed = lesson({
      providerRef: "done-video0",
      sortOrder: 1,
      completedAt: "2026-12-22T10:00:00.000Z",
      lastOpenedAt: "2026-12-22T09:00:00.000Z",
    });
    const opened = lesson({
      providerRef: "opened-vid0",
      sortOrder: 2,
      lastOpenedAt: "2026-12-22T11:00:00.000Z",
    });
    const favorite = lesson({ providerRef: "fav-video00", sortOrder: 3, isFavorite: true });
    const noted = lesson({ providerRef: "noted-video", sortOrder: 4 });
    const plan = planLessonLineRepair({
      existing: [completed, opened, favorite, noted],
      planned: [planned("new-intro00", 1)],
      referencedLessonIds: new Set([noted.id]),
      deletedProviderRefs: new Set(),
    });
    expect(plan.deleteIds).toEqual([]);
    /* Protected extras move after the repaired line, ids preserved. */
    expect(plan.reorder.map((entry) => entry.id)).toEqual([
      completed.id,
      opened.id,
      favorite.id,
      noted.id,
    ]);
    expect(plan.reorder.every((entry) => entry.sortOrder >= REPAIR_EXTRA_SORT_BASE)).toBe(true);
    expect(plan.insert).toHaveLength(1);
  });

  it("never touches manual lessons", () => {
    const manual = lesson({ providerRef: null, sortOrder: 1 });
    const manualYoutube = lesson({
      providerRef: "manual-yt00",
      sortOrder: 2,
      description: "anotação minha",
    });
    const plan = planLessonLineRepair({
      existing: [manual, manualYoutube],
      planned: [planned("new-intro00", 1)],
      ...empty,
    });
    expect(plan.deleteIds).toEqual([]);
    expect(plan.reorder).toEqual([]);
    expect(plan.insert).toHaveLength(1);
  });

  it("does not resurrect a lesson the student deleted from the module", () => {
    const plan = planLessonLineRepair({
      existing: [],
      planned: [planned("deleted-vid", 1), planned("new-intro00", 2)],
      referencedLessonIds: new Set(),
      deletedProviderRefs: new Set(["deleted-vid"]),
    });
    expect(plan.insert.map((entry) => entry.candidate.externalId)).toEqual(["new-intro00"]);
  });

  it("is a no-op when the line already matches (idempotent)", () => {
    const line = [planned("video-a0000", 1), planned("video-b0000", 2)];
    const existing = line.map((entry) =>
      lesson({
        providerRef: entry.candidate.externalId,
        sortOrder: entry.step,
        description: encodePathMeta(entry),
      }),
    );
    const plan = planLessonLineRepair({ existing, planned: line, ...empty });
    expect(plan).toEqual({ deleteIds: [], insert: [], reorder: [], changed: false });
  });

  it("re-planning after applying a repair yields no further changes", () => {
    const completedExtra = lesson({
      providerRef: "done-video0",
      sortOrder: 1,
      completedAt: "2026-12-22T10:00:00.000Z",
    });
    const stale = lesson({ providerRef: "stale-video", sortOrder: 2 });
    const line = [planned("new-intro00", 1), planned("new-theory0", 2)];
    const first = planLessonLineRepair({
      existing: [completedExtra, stale],
      planned: line,
      ...empty,
    });
    /* Simulate applying: deletes gone, inserts present as seeded
       lessons, reorders applied to the kept lessons. */
    const after: Lesson[] = [
      {
        ...completedExtra,
        sortOrder: first.reorder.find((entry) => entry.id === completedExtra.id)!.sortOrder,
      },
      ...first.insert.map((entry) =>
        lesson({
          providerRef: entry.candidate.externalId,
          sortOrder: entry.step,
          description: encodePathMeta(entry),
        }),
      ),
    ];
    const second = planLessonLineRepair({ existing: after, planned: line, ...empty });
    expect(second.changed).toBe(false);
  });

  it("refreshes step/role metadata of kept lessons without touching progress fields", () => {
    const kept = lesson({
      providerRef: "kept-video0",
      sortOrder: 5,
      completedAt: "2026-12-22T10:00:00.000Z",
      description: `${encodePathMeta(planned("kept-video0", 5))}\nminha descrição`,
    });
    const plan = planLessonLineRepair({
      existing: [kept],
      planned: [planned("kept-video0", 1)],
      ...empty,
    });
    expect(plan.deleteIds).toEqual([]);
    expect(plan.reorder).toEqual([
      {
        id: kept.id,
        sortOrder: 1,
        description: `${encodePathMeta(planned("kept-video0", 1))}\nminha descrição`,
      },
    ]);
  });

  it("removes unstarted duplicates of a kept lesson, parks protected ones", () => {
    const kept = lesson({ providerRef: "dup-video00", sortOrder: 1 });
    const duplicate = lesson({ providerRef: "dup-video00", sortOrder: 2 });
    const protectedDuplicate = lesson({
      providerRef: "dup-video00",
      sortOrder: 3,
      isFavorite: true,
    });
    const plan = planLessonLineRepair({
      existing: [kept, duplicate, protectedDuplicate],
      planned: [planned("dup-video00", 1)],
      ...empty,
    });
    expect(plan.deleteIds).toEqual([duplicate.id]);
    expect(plan.reorder.map((entry) => entry.id)).toEqual([protectedDuplicate.id]);
  });
});
