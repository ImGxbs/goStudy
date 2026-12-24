import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import { exportProfileFile, inspectProfileFile } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const NOW = "2026-12-22T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };
const randomBytes = (n: number) => new Uint8Array(n).fill(7);

const subjectId = uuidv7();
const shareCollection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  subjects: [
    {
      id: subjectId,
      profileId,
      categoryId: null,
      name: "Matemática",
      colorToken: null,
      icon: null,
      sortOrder: 0,
      archivedAt: null,
      isFavorite: false,
      ...base,
    },
  ],
  lessons: [
    {
      id: uuidv7(),
      profileId,
      subjectId,
      topicId: null,
      categoryId: null,
      title: "Funções",
      kind: "video",
      url: "https://youtu.be/abc123XYZ_-",
      description: null,
      durationSeconds: 600,
      thumbnailUrl: null,
      provider: "youtube",
      providerRef: "abc123XYZ_-",
      isFavorite: false,
      lastOpenedAt: null,
      completedAt: null,
      sortOrder: 0,
      metadataRefreshedAt: NOW,
      videoHealth: "unknown" as const,
      videoHealthCheckedAt: null,
      videoHealthFailures: 0,
      videoReplacedFromRef: null,
      videoReplacedAt: null,
      ...base,
    },
  ],
  tasks: [
    {
      id: uuidv7(),
      profileId,
      title: "Revisar",
      description: null,
      subjectId,
      topicId: null,
      startsAt: "2026-12-21T22:00:00.000Z",
      endsAt: "2026-12-21T23:00:00.000Z",
      dueAt: null,
      reminderAt: null,
      priority: "normal",
      status: "pending",
      completedAt: null,
      recurrence: {
        freq: "weekly",
        interval: 1,
        weekdays: [1, 3],
        untilKey: null,
        count: null,
        exceptions: [],
      },
      seriesId: null,
      occurrenceKey: null,
      ...base,
    },
  ],
};

describe("R2.7 shared-module file", () => {
  it("round-trips the share marker and Slice D fields", () => {
    const bytes = exportProfileFile({
      collection: shareCollection,
      exportKind: "compact",
      appVersion: "1.0.0",
      schemaVersion: 7,
      originDeviceId: deviceId,
      activeProfileId: null,
      share: { kind: "module", subjectName: "Matemática", topicName: null },
      randomBytes,
    });
    const parsed = inspectProfileFile(bytes);
    expect(parsed.manifest.share).toEqual({
      kind: "module",
      subjectName: "Matemática",
      topicName: null,
    });
    expect(parsed.collection.lessons[0]?.metadataRefreshedAt).toBe(NOW);
    expect(parsed.collection.tasks[0]?.recurrence?.weekdays).toEqual([1, 3]);
    expect(parsed.collection.profiles).toHaveLength(0);
  });

  it("plain exports carry no share marker", () => {
    const bytes = exportProfileFile({
      collection: {
        ...shareCollection,
        profiles: [{ id: profileId, displayName: "Gabriel", ...base }],
      },
      exportKind: "full",
      appVersion: "1.0.0",
      schemaVersion: 7,
      originDeviceId: deviceId,
      activeProfileId: profileId,
      randomBytes,
    });
    expect(inspectProfileFile(bytes).manifest.share ?? null).toBeNull();
  });
});
