import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import {
  exportProfileFile,
  inspectProfileFile,
  isEncryptedProfileFile,
  previewMerge,
  ProfileFileError,
} from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [
    {
      id: profileId,
      displayName: "Gabriel",
      createdAt: "2026-12-21T09:00:00.000Z",
      updatedAt: "2026-12-21T10:00:00.000Z",
      deletedAt: null,
      originDeviceId: deviceId,
    },
  ],
  preferences: [
    {
      profileId,
      key: "locale",
      value: "pt-BR",
      updatedAt: "2026-12-21T10:00:00.000Z",
      originDeviceId: deviceId,
    },
  ],
  devices: [
    {
      id: deviceId,
      label: "Galaxy S24+",
      platform: "android",
      firstSeenAt: "2026-12-21T09:00:00.000Z",
      createdAt: "2026-12-21T09:00:00.000Z",
      updatedAt: "2026-12-21T09:00:00.000Z",
      deletedAt: null,
      originDeviceId: deviceId,
    },
  ],
};

let counter = 0;
const randomBytes = (length: number) =>
  new Uint8Array(length).map(() => (counter = (counter + 37) % 256));

function exportFile(kind: "compact" | "full", password?: string) {
  return exportProfileFile({
    collection,
    exportKind: kind,
    appVersion: "0.1.0",
    schemaVersion: 1,
    originDeviceId: deviceId,
    activeProfileId: profileId,
    ...(password ? { password } : {}),
    randomBytes,
  });
}

describe(".studyprofile round-trip", () => {
  it.each(["compact", "full"] as const)("%s export imports back identically", (kind) => {
    const parsed = inspectProfileFile(exportFile(kind));
    expect(parsed.manifest.exportKind).toBe(kind);
    expect(parsed.manifest.profile?.displayName).toBe("Gabriel");
    expect(parsed.collection).toEqual(collection);
    expect(parsed.encrypted).toBe(false);
  });

  it("rejects a corrupted file", () => {
    const bytes = exportFile("full");
    const corrupted = new Uint8Array(bytes);
    // Flip bytes inside the archive payload.
    for (let i = 60; i < 80 && i < corrupted.length; i++) corrupted[i] = (corrupted[i] ?? 0) ^ 0xff;
    expect(() => inspectProfileFile(corrupted)).toThrow(ProfileFileError);
  });

  it("rejects non-profile bytes", () => {
    expect(() => inspectProfileFile(new Uint8Array([1, 2, 3]))).toThrow(ProfileFileError);
  });
});

describe("encryption (D8)", () => {
  it("encrypted full backup round-trips with the right password", () => {
    const bytes = exportFile("full", "senha-forte-123");
    expect(isEncryptedProfileFile(bytes)).toBe(true);
    const parsed = inspectProfileFile(bytes, "senha-forte-123");
    expect(parsed.encrypted).toBe(true);
    expect(parsed.collection).toEqual(collection);
  });

  it("rejects wrong password and missing password", () => {
    const bytes = exportFile("full", "senha-forte-123");
    expect(() => inspectProfileFile(bytes, "errada")).toThrowError(
      expect.objectContaining({ code: "WRONG_PASSWORD" }),
    );
    expect(() => inspectProfileFile(bytes)).toThrowError(
      expect.objectContaining({ code: "PASSWORD_REQUIRED" }),
    );
  });

  it("rejects hostile KDF parameters in the header as a typed error", async () => {
    const { strFromU8, strToU8, unzipSync, zipSync } = await import("fflate");
    const bytes = exportFile("full", "senha-forte-123");
    const entries = unzipSync(bytes);
    const header = JSON.parse(strFromU8(entries["encryption.json"]!)) as {
      encryption: { params: Record<string, number> };
    };
    header.encryption.params.m = 999999999;
    const hostile = zipSync({
      "encryption.json": strToU8(JSON.stringify(header)),
      "payload.bin": entries["payload.bin"]!,
    });
    expect(() => inspectProfileFile(hostile, "senha-forte-123")).toThrowError(
      expect.objectContaining({ name: "ProfileFileError", code: "CORRUPTED" }),
    );
  });

  it("ProfileFileError keeps its prototype chain for instanceof checks", () => {
    const error = new ProfileFileError("WRONG_PASSWORD", "x");
    expect(error).toBeInstanceOf(ProfileFileError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ProfileFileError");
  });

  it("refuses password encryption on compact export", () => {
    expect(() => exportFile("compact", "senha")).toThrowError(
      expect.objectContaining({ code: "ENCRYPTION_ONLY_FULL" }),
    );
  });
});

describe("previewMerge", () => {
  it("counts insert/update/unchanged/delete without writing", () => {
    const current: ProfileCollection = {
      ...EMPTY_COLLECTION,
      profiles: [
        { ...collection.profiles[0]!, updatedAt: "2026-12-21T08:00:00.000Z" },
        {
          id: uuidv7(),
          displayName: "Local only",
          createdAt: "2026-12-21T09:00:00.000Z",
          updatedAt: "2026-12-21T09:00:00.000Z",
          deletedAt: null,
          originDeviceId: deviceId,
        },
      ],
      preferences: [],
      devices: [],
    };
    const preview = previewMerge(collection, current);
    expect(preview.profiles).toEqual({
      incoming: 1,
      inserted: 0,
      updated: 1,
      unchanged: 0,
      deleted: 0,
    });
    expect(preview.preferences.inserted).toBe(1);
    expect(preview.devices.inserted).toBe(1);
  });
});

describe("goStudy rename compatibility (Stage 9, D14)", () => {
  it("imports a full backup exported by the pre-rename app (appVersion 0.1.0)", () => {
    // Files from the "Study Platform" era carry no app name in the
    // manifest — only appVersion. The rename to goStudy (1.0.0) must
    // not break them, plain or password-encrypted.
    for (const password of [undefined, "senha-teste-123"] as const) {
      const legacy = exportProfileFile({
        collection,
        exportKind: "full",
        appVersion: "0.1.0",
        schemaVersion: 1,
        originDeviceId: deviceId,
        activeProfileId: profileId,
        ...(password ? { password } : {}),
        randomBytes,
      });
      const parsed = inspectProfileFile(legacy, password);
      expect(parsed.manifest.appVersion).toBe("0.1.0");
      expect(parsed.collection).toEqual(collection);
    }
  });

  it("round-trips a goStudy 1.0.0 export", () => {
    const bytes = exportProfileFile({
      collection,
      exportKind: "full",
      appVersion: "1.0.0",
      schemaVersion: 1,
      originDeviceId: deviceId,
      activeProfileId: profileId,
      randomBytes,
    });
    expect(inspectProfileFile(bytes).collection).toEqual(collection);
  });
});

describe("Refinement 1 preference compatibility", () => {
  it("round-trips additive goal/mastery/placement/reverse preferences", () => {
    const withRefinement: ProfileCollection = {
      ...collection,
      preferences: [
        ...collection.preferences,
        {
          profileId,
          key: "studyGoal",
          value: {
            targetName: "Medicina",
            examName: "ENEM",
            cutoffScore: 700,
            maxScore: 1000,
            examDateKey: "2027-11-07",
            updatedAt: "2026-12-22T10:00:00.000Z",
          },
          updatedAt: "2026-12-22T10:00:00.000Z",
          originDeviceId: deviceId,
        },
        {
          profileId,
          key: "moduleMasteryOverrides",
          value: { "topic-1": "mastered" },
          updatedAt: "2026-12-22T10:00:00.000Z",
          originDeviceId: deviceId,
        },
      ],
    };
    const bytes = exportProfileFile({
      collection: withRefinement,
      exportKind: "full",
      appVersion: "1.0.0",
      schemaVersion: 4,
      originDeviceId: deviceId,
      activeProfileId: profileId,
      randomBytes,
    });
    expect(inspectProfileFile(bytes).collection).toEqual(withRefinement);
    // Older files without the keys still import (collection above).
    expect(inspectProfileFile(exportFile("full")).collection).toEqual(collection);
  });
});
