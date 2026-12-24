import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, uuidv7, type ProfileCollection } from "@study-platform/core";

import { exportProfileFile, inspectProfileFile, previewMerge } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const NOW = "2026-12-22T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };
const randomBytes = (n: number) => new Uint8Array(n).fill(7);

const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [{ id: profileId, displayName: "Gabriel", ...base }],
  devices: [{ id: deviceId, label: "Galaxy S24+", platform: "android", firstSeenAt: NOW, ...base }],
  essays: [
    {
      id: uuidv7(),
      profileId,
      theme: "Tema ENEM",
      text: "Texto da redação.\n\nSegundo parágrafo.",
      correction: {
        competencies: [
          { id: "C1", score: 120, comment: "Bom." },
          { id: "C2", score: 160, comment: "Bom." },
          { id: "C3", score: 120, comment: "Bom." },
          { id: "C4", score: 160, comment: "Bom." },
          { id: "C5", score: 80, comment: "Detalhar." },
        ],
        total: 640,
        strengths: ["Tese clara"],
        fixes: ["Detalhar a proposta"],
        weakestParagraph: { index: 2, rewrite: "Reescrito.", why: "Mais coeso." },
        overallComment: "Bom texto.",
      },
      aiProvider: "pollinations",
      aiModel: "openai-fast",
      correctedAt: NOW,
      ...base,
    },
  ],
};

const exportFile = (exportKind: "compact" | "full") =>
  exportProfileFile({
    collection,
    exportKind,
    appVersion: "1.0.0",
    schemaVersion: 5,
    originDeviceId: deviceId,
    activeProfileId: profileId,
    randomBytes,
  });

describe("R1.9 essays in .studyprofile", () => {
  it("full and compact exports both carry essays (student's own text)", () => {
    for (const kind of ["full", "compact"] as const) {
      const parsed = inspectProfileFile(exportFile(kind));
      expect(parsed.collection.essays).toEqual(collection.essays);
      expect(parsed.manifest.collections.essays?.count).toBe(1);
    }
  });

  it("previewMerge counts essays by id", () => {
    const preview = previewMerge(collection, EMPTY_COLLECTION);
    expect(preview.essays).toMatchObject({ incoming: 1, inserted: 1 });
    const again = previewMerge(collection, collection);
    expect(again.essays).toMatchObject({ incoming: 1, unchanged: 1 });
  });

  it("legacy file without essays.json still imports (additive format)", async () => {
    const entries = unzipSync(exportFile("full"));
    const manifest = JSON.parse(new TextDecoder().decode(entries["manifest.json"])) as {
      collections: Record<string, unknown>;
    };
    delete manifest.collections.essays;
    const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
    const legacy: Record<string, Uint8Array> = {};
    for (const [name, data] of Object.entries(entries)) {
      if (["essays.json", "manifest.json", "manifest.sha256"].includes(name)) continue;
      legacy[name] = data;
    }
    legacy["manifest.json"] = manifestBytes;
    const { sha256: hash } = await import("@noble/hashes/sha2.js");
    const hex = [...hash(manifestBytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    legacy["manifest.sha256"] = strToU8(hex);
    const parsed = inspectProfileFile(zipSync(legacy));
    expect(parsed.collection.essays).toEqual([]);
    expect(parsed.collection.profiles).toHaveLength(1);
  });
});
