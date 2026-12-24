import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import { exportProfileFile, inspectProfileFile, previewMerge } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const subjectId = uuidv7();
const NOW = "2026-12-21T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };

const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [{ id: profileId, displayName: "Gabriel", ...base }],
  devices: [
    {
      id: deviceId,
      label: "Galaxy S24+",
      platform: "android",
      firstSeenAt: NOW,
      ...base,
    },
  ],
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
      title: "Equações",
      kind: "video" as const,
      url: "https://youtu.be/abc123XYZ_-",
      description: null,
      durationSeconds: null,
      thumbnailUrl: null,
      provider: "youtube",
      providerRef: "abc123XYZ_-",
      isFavorite: true,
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
    },
  ],
  notes: [
    {
      id: uuidv7(),
      profileId,
      subjectId,
      topicId: null,
      lessonId: null,
      title: "Resumo",
      body: "Bhaskara.",
      isFavorite: false,
      ...base,
    },
  ],
};

const options = {
  collection,
  exportKind: "full" as const,
  appVersion: "0.1.0",
  schemaVersion: 2,
  originDeviceId: deviceId,
  activeProfileId: profileId,
  randomBytes: (n: number) => new Uint8Array(n).fill(7),
};

describe("Stage 4 collections in .studyprofile", () => {
  it("round-trips content collections (plain and encrypted)", () => {
    const plain = inspectProfileFile(exportProfileFile(options));
    expect(plain.collection).toEqual(collection);
    expect(plain.manifest.collections.subjects?.count).toBe(1);

    const encrypted = inspectProfileFile(
      exportProfileFile({ ...options, password: "segredo" }),
      "segredo",
    );
    expect(encrypted.collection.lessons).toHaveLength(1);
  });

  it("preview counts content collections", () => {
    const preview = previewMerge(collection, EMPTY_COLLECTION);
    expect(preview.subjects.inserted).toBe(1);
    expect(preview.lessons.inserted).toBe(1);
    expect(preview.notes.inserted).toBe(1);
  });

  it("still imports a Stage 2 file without content collections", async () => {
    const { sha256 } = await import("@noble/hashes/sha2.js");
    const hex = (bytes: Uint8Array) =>
      [...sha256(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const profileJson = strToU8(
      JSON.stringify({
        profiles: collection.profiles,
        preferences: [],
        devices: collection.devices,
      }),
    );
    const manifestJson = strToU8(
      JSON.stringify({
        magic: "studyprofile",
        formatVersion: 1,
        exportKind: "compact",
        exportedAt: NOW,
        appVersion: "0.1.0",
        schemaVersion: 1,
        profile: { id: profileId, displayName: "Gabriel" },
        originDeviceId: deviceId,
        collections: {
          profile: { file: "profile.json", count: 1, sha256: hex(profileJson) },
        },
        encryption: null,
      }),
    );
    const legacy = zipSync({
      "manifest.json": manifestJson,
      "manifest.sha256": strToU8(hex(manifestJson)),
      "profile.json": profileJson,
    });
    const parsed = inspectProfileFile(legacy);
    expect(parsed.collection.profiles).toHaveLength(1);
    expect(parsed.collection.subjects).toEqual([]);
    expect(parsed.collection.lessons).toEqual([]);
  });
});
