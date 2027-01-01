import { describe, expect, it } from "vitest";

import type { Question } from "@study-platform/core";

import {
  CONTENT_PEEK_MIN_INTERVAL_MS,
  compareVersions,
  contentPeekDecision,
  mergeSeedCandidates,
  mergeSeedCountBuckets,
  missingPacks,
  parseContentManifest,
  parseContentPackBoards,
  parseContentPackOffer,
  parseContentPackPastExamIndex,
  parseLatestAppRelease,
  releaseVersionFromAppVersion,
  resolvePendingContentOffer,
  type ContentManifest,
} from "./content-pack-logic";
import { buildPastExamCatalog, pastExamTimeLimitSeconds } from "./past-exams-logic";
import type { SeedCandidate } from "./question-seed-logic";
import { seedCountKey, type PrecomputedSeedCounts } from "./seed-count-logic";
import { normalizeSearchText } from "@study-platform/core";

function candidate(externalId: string, prompt: string): SeedCandidate {
  return {
    providerId: "official-archive",
    externalId,
    type: "multiple_choice",
    prompt,
    difficulty: "medium",
    payload: { options: ["a", "b"], correctIndex: 0 },
    attribution: "Banca",
    license: "Prova oficial",
    sourceUrl: null,
    bancaNome: "ETEC",
    year: 2028,
    subjects: ["matematica"],
    area: null,
    provenanceTier: "official",
    sourceName: null,
    catalogSubjectId: null,
    provenanceNote: null,
  };
}

const manifestFixture: ContentManifest = {
  schemaVersion: 1,
  version: 1,
  generatedAt: "2026-12-27T00:00:00.000Z",
  totalQuestions: 27_677,
  minAppVersion: "1.3.1",
  packs: [
    {
      version: 1,
      rows: 50,
      countableRows: 50,
      chunks: [{ path: "packs/1/chunk-0.txt", sha256: "a".repeat(64), bytes: 1000 }],
      pastExamsIndex: { path: "packs/1/past-exams.jsonl", sha256: "b".repeat(64), bytes: 500 },
      counts: { path: "packs/1/counts.json", sha256: "c".repeat(64), bytes: 300 },
      boards: { path: "packs/1/boards.json", sha256: "d".repeat(64), bytes: 200 },
      tombstones: [],
    },
  ],
};

describe("content pack manifest", () => {
  it("parses a valid manifest and finds missing packs", () => {
    const parsed = parseContentManifest(JSON.parse(JSON.stringify(manifestFixture)));
    expect(parsed?.version).toBe(1);
    expect(missingPacks(parsed!, [])).toHaveLength(1);
    expect(missingPacks(parsed!, [1])).toHaveLength(0);
  });

  it("rejects traversal paths, bad hashes and non-monotonic packs", () => {
    const traversal = JSON.parse(JSON.stringify(manifestFixture));
    traversal.packs[0].chunks[0].path = "packs/1/../secret.txt";
    expect(parseContentManifest(traversal)).toBeNull();
    const badHash = JSON.parse(JSON.stringify(manifestFixture));
    badHash.packs[0].chunks[0].sha256 = "xyz";
    expect(parseContentManifest(badHash)).toBeNull();
    const wrongSchema = { ...manifestFixture, schemaVersion: 2 };
    expect(parseContentManifest(wrongSchema)).toBeNull();
  });

  it("compares versions numerically", () => {
    expect(compareVersions("1.3.10", "1.3.2")).toBeGreaterThan(0);
    expect(compareVersions("1.3.1", "1.3.1")).toBe(0);
    expect(compareVersions("0.3.1", "1.3.1")).toBeLessThan(0);
  });
});

describe("content pack merge", () => {
  it("adds new rows, replaces tombstoned rows, deletes tombstones", () => {
    const embedded = [candidate("official:a-q1", "old"), candidate("official:a-q2", "gone")];
    const merged = mergeSeedCandidates(embedded, [
      {
        tombstones: [
          { externalId: "official:a-q1", promptHash: null, bucket: null },
          { externalId: "official:a-q2", promptHash: null, bucket: null },
        ],
        candidates: [candidate("official:a-q1", "corrected"), candidate("official:b-q1", "new")],
      },
    ]);
    expect(merged.map((row) => [row.externalId, row.prompt])).toEqual([
      ["official:a-q1", "corrected"],
      ["official:b-q1", "new"],
    ]);
  });

  it("merges count buckets and subtracts tombstones not saved locally", () => {
    const counts = (buckets: string): PrecomputedSeedCounts => ({
      buckets,
      rowBuckets: "",
      externalIndex: "",
      promptIndex: "",
    });
    const merged = mergeSeedCountBuckets({
      embedded: counts("0,0,etec,matematica,,10"),
      packCounts: [counts("0,0,etec,matematica,,5;0,0,etec,portugues,,3")],
      tombstones: [
        {
          externalId: "official:gone-q1",
          promptHash: seedCountKey(normalizeSearchText("gone prompt")),
          bucket: "0,0,etec,matematica,,1",
        },
      ],
      localQuestions: [],
    });
    expect(merged.find((bucket) => bucket.materias[0] === "matematica")?.count).toBe(14);
    expect(merged.find((bucket) => bucket.materias[0] === "portugues")?.count).toBe(3);

    // Saved locally: embedded bucket already subtracted it, so
    // the tombstone must not subtract a second time.
    const saved = {
      prompt: "gone prompt",
      explanation: "ref:official:gone-q1",
    } as Question;
    const mergedSaved = mergeSeedCountBuckets({
      embedded: counts("0,0,etec,matematica,,10"),
      packCounts: [],
      tombstones: [
        {
          externalId: "official:gone-q1",
          promptHash: seedCountKey(normalizeSearchText("gone prompt")),
          bucket: "0,0,etec,matematica,,1",
        },
      ],
      localQuestions: [saved],
    });
    expect(mergedSaved[0]?.count).toBe(10);
  });

  it("pack past-exam slots build a complete booklet in the catalog", () => {
    const lines = Array.from({ length: 50 }, (_, index) =>
      JSON.stringify({
        externalId: `official:etec-2028-1-q${index + 1}`,
        chunkIndex: 0,
        bancaNome: "ETEC",
        year: 2028,
        sourceUrl: "https://example.org/prova.pdf",
        annulled: index === 0,
      }),
    ).join("\n");
    const slots = parseContentPackPastExamIndex(lines, 1, 1);
    expect(slots).toHaveLength(50);
    const catalog = buildPastExamCatalog(
      slots.map((slot) => ({
        item: slot,
        externalId: slot.externalId,
        bancaNome: slot.bancaNome,
        year: slot.year,
        sourceUrl: slot.sourceUrl,
        annulled: slot.annulled,
      })),
    );
    expect(catalog).toHaveLength(1);
    expect(catalog[0]?.complete).toBe(true);
    expect(catalog[0]?.annulledNumbers).toEqual([1]);
    // Malformed lines are skipped, never invented.
    expect(parseContentPackPastExamIndex("not json\n{}", 1, 1)).toEqual([]);
  });
});

describe("pack board metadata", () => {
  it("a pack-only board gets completeness seal + official timer with no code branch", () => {
    const boardsText = JSON.stringify({
      boards: [
        {
          bancaNome: "BANCA-NOVA",
          yearFrom: 2020,
          yearTo: 2030,
          expected: 30,
          durationMinutes: 150,
          firstNumber: 1,
          boardOrder: 10,
          licenseAttribution: "BANCA-NOVA · fins didáticos",
        },
      ],
    });
    const formats = parseContentPackBoards(boardsText);
    expect(formats).toHaveLength(1);
    const rows = Array.from({ length: 30 }, (_, index) => ({
      item: index,
      externalId: `official:bancanova-2028-q${index + 1}`,
      bancaNome: "BANCA-NOVA",
      year: 2028,
      sourceUrl: null,
      annulled: false,
    }));
    // Without pack metadata the format is unknown: never complete.
    expect(buildPastExamCatalog(rows)[0]).toMatchObject({ expected: null, complete: false });
    const [entry] = buildPastExamCatalog(rows, { boardFormats: formats! });
    expect(entry).toMatchObject({
      expected: 30,
      durationMinutes: 150,
      complete: true,
      boardOrder: 10,
      licenseAttribution: "BANCA-NOVA · fins didáticos",
    });
    expect(pastExamTimeLimitSeconds(entry!)).toEqual({ seconds: 150 * 60, kind: "official" });
    // Malformed metadata rejects whole, never guessed.
    expect(parseContentPackBoards("{}")).toBeNull();
    expect(parseContentPackBoards('{"boards":[{"bancaNome":"X","expected":0}]}')).toBeNull();
    expect(parseContentPackBoards("not json")).toBeNull();
  });

  it("manifest with boards parses; unknown fields stay ignorable for older apps", () => {
    const parsed = parseContentManifest(JSON.parse(JSON.stringify(manifestFixture)));
    expect(parsed?.packs[0]?.boards?.path).toBe("packs/1/boards.json");
    const traversal = JSON.parse(JSON.stringify(manifestFixture));
    traversal.packs[0].boards.path = "packs/2/boards.json";
    expect(parseContentManifest(traversal)).toBeNull();
  });
});

describe("app update prompt", () => {
  it("picks the highest newer release, prereleases included", () => {
    const releases = [
      {
        tag_name: "v0.3.1",
        draft: false,
        prerelease: true,
        html_url: "https://github.com/ImGxbs/goStudy/releases/tag/v0.3.1",
        published_at: "2026-12-27T00:00:00Z",
      },
      {
        tag_name: "v0.4.0",
        draft: false,
        prerelease: true,
        html_url: "https://github.com/ImGxbs/goStudy/releases/tag/v0.4.0",
        published_at: "2027-01-01T00:00:00Z",
      },
      {
        tag_name: "v9.9.9",
        draft: true,
        html_url: "https://github.com/ImGxbs/goStudy/releases/tag/v9.9.9",
      },
      { tag_name: "v8.0.0", draft: false, html_url: "https://evil.example/releases/tag/v8.0.0" },
    ];
    expect(releaseVersionFromAppVersion("1.3.1")).toBe("0.3.1");
    expect(parseLatestAppRelease(releases, "0.3.1")?.version).toBe("0.4.0");
    expect(parseLatestAppRelease(releases, "0.4.0")).toBeNull();
    expect(parseLatestAppRelease("nope", "1.3.1")).toBeNull();
  });
});

describe("content peek cold launch + persisted offer", () => {
  const now = 1_800_000_000_000;

  it("cold launch peeks even inside the 6h window", () => {
    expect(contentPeekDecision({ lastPeekAtMs: now - 60_000, nowMs: now, coldLaunch: true })).toBe(
      "run",
    );
    expect(contentPeekDecision({ lastPeekAtMs: now, nowMs: now, coldLaunch: true })).toBe("run");
  });

  it("repeat focuses in the same session stay throttled for 6h", () => {
    expect(contentPeekDecision({ lastPeekAtMs: now - 60_000, nowMs: now, coldLaunch: false })).toBe(
      "throttled",
    );
    expect(
      contentPeekDecision({
        lastPeekAtMs: now - CONTENT_PEEK_MIN_INTERVAL_MS,
        nowMs: now,
        coldLaunch: false,
      }),
    ).toBe("run");
    expect(contentPeekDecision({ lastPeekAtMs: null, nowMs: now, coldLaunch: false })).toBe("run");
    expect(contentPeekDecision({ lastPeekAtMs: Number.NaN, nowMs: now, coldLaunch: false })).toBe(
      "run",
    );
  });

  it("persisted offer parses strictly and never re-offers installed", () => {
    const offer = { version: 7, totalQuestions: 29_349, rows: 1_140, bytes: 5_000_000 };
    expect(parseContentPackOffer(offer)).toEqual(offer);
    expect(parseContentPackOffer(null)).toBeNull();
    expect(parseContentPackOffer({ ...offer, version: 0 })).toBeNull();
    expect(parseContentPackOffer({ ...offer, rows: -1 })).toBeNull();
    expect(parseContentPackOffer({ ...offer, bytes: 1.5 })).toBeNull();
    expect(parseContentPackOffer({ version: 7 })).toBeNull();
    // Hydrate revalidation: newer than installed offers, equal or
    // older (installed by manual check/sheet) never re-offers.
    expect(resolvePendingContentOffer(offer, 6)).toEqual(offer);
    expect(resolvePendingContentOffer(offer, 7)).toBeNull();
    expect(resolvePendingContentOffer(offer, 8)).toBeNull();
    expect(resolvePendingContentOffer(null, 0)).toBeNull();
  });
});
