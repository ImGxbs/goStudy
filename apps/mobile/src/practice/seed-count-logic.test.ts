import { describe, expect, it } from "vitest";

import type { Question } from "@study-platform/core";
import {
  ALL_PRACTICE_BANCAS,
  bancasForTrack,
  materiasForCatalogSubject,
} from "@study-platform/discovery";

import { loadQuestionSeedCandidates, seedCandidateToCandidate } from "./question-seed-logic";
import {
  QUESTION_SEED_COUNT_BUCKETS,
  QUESTION_SEED_COUNT_TOTAL,
  QUESTION_SEED_EXTERNAL_COUNT_INDEX,
  QUESTION_SEED_PROMPT_COUNT_INDEX,
  QUESTION_SEED_ROW_BUCKETS,
} from "./question-seed-counts";
import { adjustedSeedCountBuckets, seedCountKey, type SeedCountBucket } from "./seed-count-logic";

const precomputed = {
  buckets: QUESTION_SEED_COUNT_BUCKETS,
  rowBuckets: QUESTION_SEED_ROW_BUCKETS,
  externalIndex: QUESTION_SEED_EXTERNAL_COUNT_INDEX,
  promptIndex: QUESTION_SEED_PROMPT_COUNT_INDEX,
};

function bucketKey(bucket: SeedCountBucket): string {
  return [
    bucket.tier,
    bucket.type,
    bucket.banca ?? "",
    bucket.materias.join(","),
    bucket.catalogSubjectId ?? "",
  ].join("|");
}

function localQuestion(overrides: Partial<Question>): Question {
  return {
    id: "local-1",
    profileId: "profile-1",
    subjectId: "subject-1",
    topicId: null,
    prompt: "Prompt local",
    explanation: null,
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    sortOrder: 0,
    bookmarked: false,
    personalNote: null,
    editedAt: null,
    qualityFlaggedAt: null,
    banca: null,
    examYear: null,
    provenanceTier: null,
    sourceName: null,
    orgao: null,
    cargo: null,
    area: null,
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "device-1",
    type: "multiple_choice",
    payload: { options: ["A", "B"], correctIndex: 0 },
    ...overrides,
  } as Question;
}

describe("precomputed seed counts", () => {
  it(
    "matches the decoded seed aggregate exactly (regenerate after seed changes)",
    { timeout: 30_000 },
    async () => {
      const candidates = (await loadQuestionSeedCandidates()).map(seedCandidateToCandidate);
      const expected = new Map<string, number>();
      for (const candidate of candidates) {
        if (candidate.merged) continue;
        // Annulled past-exam slots are booklet-only: practice
        // counts exclude them (seed 22,707 -> 22,678 countable).
        if (candidate.annulled) continue;
        const key = [
          candidate.provenanceTier ?? "",
          candidate.type,
          candidate.banca ?? "",
          (candidate.subjects ?? []).join(","),
          candidate.catalogSubjectId ?? "",
        ].join("|");
        expected.set(key, (expected.get(key) ?? 0) + 1);
      }

      const actual = adjustedSeedCountBuckets(precomputed, []);
      expect(QUESTION_SEED_COUNT_TOTAL).toBe(27_461);
      expect(candidates.filter((candidate) => candidate.annulled)).toHaveLength(166);
      expect(actual.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(QUESTION_SEED_COUNT_TOTAL);
      expect(new Map(actual.map((bucket) => [bucketKey(bucket), bucket.count]))).toEqual(expected);
    },
  );

  it("subtracts a locally saved seed row once, by external id and prompt union", async () => {
    const [candidate] = await loadQuestionSeedCandidates();
    expect(candidate).toBeDefined();
    const before = adjustedSeedCountBuckets(precomputed, []);
    const after = adjustedSeedCountBuckets(precomputed, [
      localQuestion({
        prompt: candidate!.prompt,
        explanation: `ref:${candidate!.externalId}`,
      }),
    ]);
    expect(after.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(
      before.reduce((sum, bucket) => sum + bucket.count, 0) - 1,
    );
  });

  it("keeps fixed-width index entries aligned", () => {
    expect(QUESTION_SEED_EXTERNAL_COUNT_INDEX.length).toBe(QUESTION_SEED_COUNT_TOTAL * 13);
    expect(QUESTION_SEED_PROMPT_COUNT_INDEX.length).toBe(QUESTION_SEED_COUNT_TOTAL * 13);
    expect(QUESTION_SEED_ROW_BUCKETS.length).toBe(QUESTION_SEED_COUNT_TOTAL * 2);
    expect(seedCountKey("expanded:etec-2024-1")).toHaveLength(10);
  });

  it("setup pools stay drawable-sized without decoding the seed", () => {
    const buckets = adjustedSeedCountBuckets(precomputed, []);
    const allBancas = new Set(ALL_PRACTICE_BANCAS);
    const matematica = new Set(materiasForCatalogSubject("matematica"));
    const fixationPool = buckets
      .filter(
        (bucket) =>
          bucket.tier === "official" &&
          bucket.type === "multiple_choice" &&
          bucket.banca !== null &&
          allBancas.has(bucket.banca) &&
          bucket.materias.some((materia) => matematica.has(materia)),
      )
      .reduce((sum, bucket) => sum + bucket.count, 0);
    expect(fixationPool).toBeGreaterThan(1_000);

    const etecBancas = new Set(bancasForTrack("etec"));
    const vestibulinhoPool = buckets
      .filter(
        (bucket) =>
          bucket.tier === "official" &&
          bucket.type === "multiple_choice" &&
          bucket.banca !== null &&
          etecBancas.has(bucket.banca),
      )
      .reduce((sum, bucket) => sum + bucket.count, 0);
    expect(vestibulinhoPool).toBeGreaterThan(1_000);
  });
});
