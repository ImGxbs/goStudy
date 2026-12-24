import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import { exportProfileFile, inspectProfileFile, previewMerge } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const NOW = "2026-12-21T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };
const randomBytes = (n: number) => new Uint8Array(n).fill(7);

const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [{ id: profileId, displayName: "Gabriel", ...base }],
  devices: [{ id: deviceId, label: "Galaxy S24+", platform: "android", firstSeenAt: NOW, ...base }],
  tasks: [
    {
      id: uuidv7(),
      profileId,
      title: "Revisar funções",
      description: null,
      subjectId: null,
      topicId: null,
      startsAt: "2026-12-21T22:00:00.000Z",
      endsAt: "2026-12-21T23:00:00.000Z",
      dueAt: null,
      reminderAt: "2026-12-21T21:45:00.000Z",
      priority: "high",
      status: "pending",
      completedAt: null,
      recurrence: null,
      seriesId: null,
      occurrenceKey: null,
      ...base,
    },
  ],
  goals: [
    {
      id: uuidv7(),
      profileId,
      kind: "weekly",
      targetMinutes: 300,
      targetSessions: null,
      targetQuestions: null,
      subjectId: null,
      startsOn: "2026-12-21",
      endsOn: null,
      ...base,
    },
  ],
  studySessions: [
    {
      id: uuidv7(),
      profileId,
      subjectId: null,
      topicId: null,
      startedAt: "2026-12-21T13:00:00.000Z",
      endedAt: "2026-12-21T13:25:00.000Z",
      durationSeconds: 1500,
      kind: "pomodoro",
      notes: null,
      ...base,
    },
  ],
};

const exportFile = (exportKind: "compact" | "full") =>
  exportProfileFile({
    collection,
    exportKind,
    appVersion: "0.1.0",
    schemaVersion: 4,
    originDeviceId: deviceId,
    activeProfileId: profileId,
    randomBytes,
  });

describe("Stage 7 planning collections in .studyprofile", () => {
  it("full backup round-trips tasks, goals, and sessions", () => {
    const parsed = inspectProfileFile(exportFile("full"));
    expect(parsed.collection.tasks).toEqual(collection.tasks);
    expect(parsed.collection.goals).toEqual(collection.goals);
    expect(parsed.collection.studySessions).toEqual(collection.studySessions);
    expect(parsed.manifest.collections.tasks?.count).toBe(1);
    expect(parsed.manifest.collections.studySessions?.count).toBe(1);
  });

  it("compact export carries tasks/goals but strips session history", () => {
    const parsed = inspectProfileFile(exportFile("compact"));
    expect(parsed.collection.tasks).toHaveLength(1);
    expect(parsed.collection.goals).toHaveLength(1);
    expect(parsed.collection.studySessions).toEqual([]);
  });

  it("legacy file without planning collections still imports (additive format)", () => {
    // Simulate a Stage 6 file: strip planning entries + manifest rows.
    const entries = unzipSync(exportFile("full"));
    const manifest = JSON.parse(new TextDecoder().decode(entries["manifest.json"])) as {
      collections: Record<string, unknown>;
    };
    delete manifest.collections.tasks;
    delete manifest.collections.goals;
    delete manifest.collections.studySessions;
    const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
    const legacy: Record<string, Uint8Array> = {};
    for (const [name, data] of Object.entries(entries)) {
      if (
        [
          "tasks.json",
          "goals.json",
          "study_sessions.json",
          "manifest.json",
          "manifest.sha256",
        ].includes(name)
      ) {
        continue;
      }
      legacy[name] = data;
    }
    legacy["manifest.json"] = manifestBytes;
    // Recompute manifest checksum the same way the format does.
    return import("@noble/hashes/sha2.js").then(({ sha256: hash }) => {
      const hex = [...hash(manifestBytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
      legacy["manifest.sha256"] = strToU8(hex);
      const parsed = inspectProfileFile(zipSync(legacy));
      expect(parsed.collection.tasks).toEqual([]);
      expect(parsed.collection.goals).toEqual([]);
      expect(parsed.collection.studySessions).toEqual([]);
      expect(parsed.collection.profiles).toHaveLength(1);
    });
  });

  it("preview counts planning inserts and session tombstone deletes", () => {
    const preview = previewMerge(collection, EMPTY_COLLECTION);
    expect(preview.tasks.inserted).toBe(1);
    expect(preview.goals.inserted).toBe(1);
    expect(preview.studySessions.inserted).toBe(1);

    const tombstone: ProfileCollection = {
      ...collection,
      studySessions: collection.studySessions.map((s) => ({
        ...s,
        deletedAt: "2026-12-22T10:00:00.000Z",
        updatedAt: "2026-12-22T10:00:00.000Z",
      })),
    };
    const deletePreview = previewMerge(tombstone, collection);
    expect(deletePreview.studySessions).toMatchObject({ updated: 1, deleted: 1 });
  });
});
