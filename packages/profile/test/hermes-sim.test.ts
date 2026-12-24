import { describe, expect, it, vi } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

/**
 * Regression: import must work in Hermes (Expo Go), where
 * TextEncoder/TextDecoder/atob/btoa may be absent. fflate captures
 * TextEncoder/TextDecoder at module load, so delete the globals and
 * re-import the package fresh, like a Hermes runtime would load it.
 */
describe("Hermes-like environment (no TextEncoder/TextDecoder/atob/btoa)", () => {
  it("encrypted full backup round-trips without web text globals", async () => {
    const saved = {
      TextEncoder: globalThis.TextEncoder,
      TextDecoder: globalThis.TextDecoder,
      atob: globalThis.atob,
      btoa: globalThis.btoa,
    };
    // @ts-expect-error simulating Hermes globals
    delete globalThis.TextEncoder;
    // @ts-expect-error simulating Hermes globals
    delete globalThis.TextDecoder;
    // @ts-expect-error simulating Hermes globals
    delete globalThis.atob;
    // @ts-expect-error simulating Hermes globals
    delete globalThis.btoa;
    vi.resetModules();
    try {
      const profile = await import("../src/index");
      const deviceId = uuidv7();
      const profileId = uuidv7();
      const collection: ProfileCollection = {
        ...EMPTY_COLLECTION,
        profiles: [
          {
            id: profileId,
            displayName: "Gabriel Ávila",
            createdAt: "2026-12-21T09:00:00.000Z",
            updatedAt: "2026-12-21T10:00:00.000Z",
            deletedAt: null,
            originDeviceId: deviceId,
          },
        ],
        preferences: [],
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
      const bytes = profile.exportProfileFile({
        collection,
        exportKind: "full",
        appVersion: "0.1.0",
        schemaVersion: 1,
        originDeviceId: deviceId,
        activeProfileId: profileId,
        password: "senha-teste-123",
        randomBytes: (length: number) =>
          new Uint8Array(length).map(() => (counter = (counter + 37) % 256)),
      });
      expect(profile.isEncryptedProfileFile(bytes)).toBe(true);
      const parsed = profile.inspectProfileFile(bytes, "senha-teste-123");
      expect(parsed.collection).toEqual(collection);
      expect(parsed.encrypted).toBe(true);
    } finally {
      Object.assign(globalThis, saved);
      vi.resetModules();
    }
    // Argon2id is deliberately slow; under parallel turbo load this
    // round-trip can exceed Vitest's 5s default (observed in the
    // Refinement 2 integration run). Generous timeout, same asserts.
  }, 30_000);
});
