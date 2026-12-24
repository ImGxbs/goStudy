/**
 * Pre-APK M2: verify-on-write for backup/export bytes.
 */
import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import {
  exportProfileFile,
  profileFileSha256,
  ProfileFileError,
  verifyProfileFileBytes,
} from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [
    {
      id: profileId,
      displayName: "Gabriel",
      createdAt: "2026-12-22T09:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      deletedAt: null,
      originDeviceId: deviceId,
    },
  ],
};

let counter = 0;
const randomBytes = (length: number) =>
  new Uint8Array(length).map(() => (counter = (counter + 53) % 256));

function exportFile(password?: string) {
  return exportProfileFile({
    collection,
    exportKind: "full",
    appVersion: "0.1.0",
    schemaVersion: 12,
    originDeviceId: deviceId,
    activeProfileId: profileId,
    exportedAt: new Date("2026-12-22T10:00:00.000Z"),
    randomBytes,
    ...(password ? { password } : {}),
  });
}

describe("M2 verifyProfileFileBytes", () => {
  it("verifies a plain backup and reports its whole-file hash", () => {
    const bytes = exportFile();
    const verification = verifyProfileFileBytes(bytes);
    expect(verification.sha256).toBe(profileFileSha256(bytes));
    expect(verification.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verification.byteLength).toBe(bytes.length);
    expect(verification.encrypted).toBe(false);
    expect(verification.manifest.profile?.id).toBe(profileId);
  });

  it("verifies an encrypted backup only with the right password", () => {
    const bytes = exportFile("senha-forte");
    expect(verifyProfileFileBytes(bytes, "senha-forte").encrypted).toBe(true);
    expect(() => verifyProfileFileBytes(bytes, "errada")).toThrow(ProfileFileError);
    expect(() => verifyProfileFileBytes(bytes)).toThrow(ProfileFileError);
  });

  it("rejects torn/truncated/corrupted writes", () => {
    const bytes = exportFile();
    expect(() => verifyProfileFileBytes(bytes.slice(0, bytes.length - 40))).toThrow(
      ProfileFileError,
    );
    const corrupted = new Uint8Array(bytes);
    for (let i = Math.floor(corrupted.length / 3); i < corrupted.length; i += 7) {
      corrupted[i] = (corrupted[i] ?? 0) ^ 0xff;
    }
    expect(() => verifyProfileFileBytes(corrupted)).toThrow(ProfileFileError);
    expect(() => verifyProfileFileBytes(new Uint8Array(0))).toThrow(ProfileFileError);
  });
});
