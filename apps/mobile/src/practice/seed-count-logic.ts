import { normalizeSearchText, type Question } from "@study-platform/core";

import { existingExternalIds } from "../services/discovery-logic";

export interface SeedCountBucket {
  tier: "official" | "unofficial";
  type: "multiple_choice" | "true_false";
  banca: string | null;
  materias: readonly string[];
  catalogSubjectId: string | null;
  count: number;
}

export interface PrecomputedSeedCounts {
  buckets: string;
  rowBuckets: string;
  externalIndex: string;
  promptIndex: string;
}

const INDEX_ENTRY_WIDTH = 13;
const INDEX_HASH_WIDTH = 10;

function fnv1a(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Compact duplicate key shared with
 * tools/build-question-seed-counts.mjs. Two FNV passes (44 bits
 * retained) make accidental collisions negligible while keeping
 * the generated index fixed-width and binary-searchable.
 */
export function seedCountKey(value: string): string {
  const first = fnv1a(value, 0x811c9dc5).padStart(7, "0");
  const second = (Number.parseInt(fnv1a(value, 0x01000193), 36) & 0xfff)
    .toString(36)
    .padStart(3, "0");
  return first + second;
}

export function parseSeedCountBuckets(encoded: string): SeedCountBucket[] {
  if (!encoded) return [];
  return encoded.split(";").map((entry) => {
    const [tier, type, banca, materias, catalogSubjectId, count] = entry.split(",");
    return {
      tier: tier === "0" ? "official" : "unofficial",
      type: type === "0" ? "multiple_choice" : "true_false",
      banca: banca || null,
      materias: materias ? materias.split("+") : [],
      catalogSubjectId: catalogSubjectId || null,
      count: Number(count) || 0,
    };
  });
}

function findIndexedRows(index: string, key: string, into: Set<number>): void {
  const entryCount = Math.floor(index.length / INDEX_ENTRY_WIDTH);
  let low = 0;
  let high = entryCount;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const middleKey = index.slice(
      middle * INDEX_ENTRY_WIDTH,
      middle * INDEX_ENTRY_WIDTH + INDEX_HASH_WIDTH,
    );
    if (middleKey < key) low = middle + 1;
    else high = middle;
  }
  for (let entry = low; entry < entryCount; entry++) {
    const start = entry * INDEX_ENTRY_WIDTH;
    if (index.slice(start, start + INDEX_HASH_WIDTH) !== key) break;
    const row = Number.parseInt(
      index.slice(start + INDEX_HASH_WIDTH, start + INDEX_ENTRY_WIDTH),
      36,
    );
    if (Number.isFinite(row)) into.add(row);
  }
}

/**
 * Exact setup counts from the precomputed index: start from all
 * seed buckets, then subtract each seed row already saved locally
 * (matched by provenance external id or normalized prompt, unioned
 * by seed row so one local copy never subtracts twice).
 */
export function adjustedSeedCountBuckets(
  precomputed: PrecomputedSeedCounts,
  localQuestions: readonly Question[],
): SeedCountBucket[] {
  const buckets = parseSeedCountBuckets(precomputed.buckets);
  if (localQuestions.length === 0) return buckets;

  const duplicateRows = new Set<number>();
  for (const externalId of existingExternalIds([...localQuestions])) {
    findIndexedRows(precomputed.externalIndex, seedCountKey(externalId), duplicateRows);
  }
  const localPromptKeys = new Set(
    localQuestions.map((question) => seedCountKey(normalizeSearchText(question.prompt))),
  );
  for (const promptKey of localPromptKeys) {
    findIndexedRows(precomputed.promptIndex, promptKey, duplicateRows);
  }

  for (const row of duplicateRows) {
    const bucketIndex = Number.parseInt(precomputed.rowBuckets.slice(row * 2, row * 2 + 2), 36);
    const bucket = buckets[bucketIndex];
    if (bucket && bucket.count > 0) bucket.count -= 1;
  }
  return buckets.filter((bucket) => bucket.count > 0);
}
