/**
 * Content packs (Gabriel, 2026-12-27): new questions / past-exam
 * booklets ship as versioned delta packs in the public repo, so a
 * completed board reaches installed apps without a new APK.
 *
 * This module is the pure layer: manifest validation, candidate
 * merge (embedded + packs, tombstones, later pack wins), count
 * bucket merge, past-exam delta parsing and the non-blocking
 * app-update verdict. Filesystem/network live in
 * content-pack-store.ts / content-pack-service.ts.
 *
 * Trust model: TLS to raw.githubusercontent.com + SHA-256 of
 * every pack file pinned in the manifest; only Gabriel can push.
 * A pack that fails any check is never activated — the embedded
 * bank (or the previous pack) keeps working offline.
 */
import { normalizeSearchText, type Question } from "@study-platform/core";

import { existingExternalIds } from "../services/discovery-logic";
import type { PastExamBoardFormat } from "./past-exams-logic";
import type { SeedCandidate } from "./question-seed-logic";
import {
  adjustedSeedCountBuckets,
  parseSeedCountBuckets,
  seedCountKey,
  type PrecomputedSeedCounts,
  type SeedCountBucket,
} from "./seed-count-logic";

export const CONTENT_PACK_SCHEMA_VERSION = 1;
export const CONTENT_PACK_MANIFEST_URL =
  "https://raw.githubusercontent.com/ImGxbs/goStudy/main/content/manifest.json";
export const CONTENT_PACK_BASE_URL =
  "https://raw.githubusercontent.com/ImGxbs/goStudy/main/content/";
export const APP_RELEASES_API_URL =
  "https://api.github.com/repos/ImGxbs/goStudy/releases?per_page=10";
/** Hard caps: a delta pack is a board, not the whole bank. */
export const CONTENT_PACK_MAX_FILE_BYTES = 8_000_000;
export const CONTENT_PACK_MAX_TOTAL_BYTES = 24_000_000;
export const CONTENT_PACK_MAX_ROWS = 20_000;

export interface ContentPackFile {
  /** Repo-relative path under content/, e.g. packs/1/chunk-0.txt */
  path: string;
  sha256: string;
  bytes: number;
}

export interface ContentPackTombstone {
  externalId: string;
  /** seedCountKey(normalized prompt) of the removed row, if known. */
  promptHash: string | null;
  /**
   * Practice-count bucket of the removed row (encoded like
   * question-seed-counts buckets, count = rows to subtract), so
   * setup counts drop the tombstoned row too. Null when the row
   * was annulled / not practice-countable.
   */
  bucket: string | null;
}

export interface ContentPackDescriptor {
  version: number;
  /** Question rows carried by this pack (all chunks). */
  rows: number;
  /** Practice-countable rows (annulled excluded). */
  countableRows: number;
  chunks: ContentPackFile[];
  /** Past-exam delta index (JSON lines), or null. */
  pastExamsIndex: ContentPackFile | null;
  /** Count-bucket delta (JSON PrecomputedSeedCounts), or null. */
  counts: ContentPackFile | null;
  /**
   * Board format metadata (boards.json), or null. Optional and
   * additive: installed 0.4 ignores this unknown descriptor
   * field (its manifest parser reads named fields only) and
   * never downloads the file, so pack v1 still activates there
   * with questions playable and format unknown.
   */
  boards: ContentPackFile | null;
  tombstones: ContentPackTombstone[];
}

export interface ContentManifest {
  schemaVersion: number;
  /** Monotonic content version; 0 = embedded bank only. */
  version: number;
  generatedAt: string;
  /** Total seed rows after applying every pack. */
  totalQuestions: number;
  minAppVersion: string;
  packs: ContentPackDescriptor[];
}

export interface ActiveContentPacks {
  version: number;
  totalQuestions: number;
  updatedAt: string | null;
  packs: ContentPackDescriptor[];
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const PACK_PATH_RE = /^packs\/\d+\/[a-z0-9][a-z0-9._-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePackFile(value: unknown): ContentPackFile | null {
  if (!isRecord(value)) return null;
  const { path, sha256, bytes } = value;
  if (typeof path !== "string" || !PACK_PATH_RE.test(path)) return null;
  if (typeof sha256 !== "string" || !SHA256_RE.test(sha256)) return null;
  if (
    !Number.isInteger(bytes) ||
    (bytes as number) <= 0 ||
    (bytes as number) > CONTENT_PACK_MAX_FILE_BYTES
  ) {
    return null;
  }
  return { path, sha256, bytes: bytes as number };
}

function parseTombstone(value: unknown): ContentPackTombstone | null {
  if (!isRecord(value)) return null;
  const { externalId, promptHash, bucket } = value;
  if (typeof externalId !== "string" || !externalId.trim() || externalId.length > 300) return null;
  if (promptHash !== null && promptHash !== undefined && typeof promptHash !== "string")
    return null;
  if (bucket !== null && bucket !== undefined && typeof bucket !== "string") return null;
  return {
    externalId,
    promptHash: typeof promptHash === "string" ? promptHash : null,
    bucket: typeof bucket === "string" ? bucket : null,
  };
}

/**
 * Strict manifest validation. Anything unexpected rejects the
 * whole manifest: a half-understood update must never activate.
 */
export function parseContentManifest(value: unknown): ContentManifest | null {
  if (!isRecord(value)) return null;
  const { schemaVersion, version, generatedAt, totalQuestions, minAppVersion, packs } = value;
  if (schemaVersion !== CONTENT_PACK_SCHEMA_VERSION) return null;
  if (!Number.isInteger(version) || (version as number) < 0) return null;
  if (typeof generatedAt !== "string" || Number.isNaN(Date.parse(generatedAt))) return null;
  if (!Number.isInteger(totalQuestions) || (totalQuestions as number) < 0) return null;
  if (typeof minAppVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(minAppVersion)) return null;
  if (!Array.isArray(packs)) return null;
  const parsedPacks: ContentPackDescriptor[] = [];
  let previousVersion = 0;
  let totalBytes = 0;
  for (const rawPack of packs) {
    if (!isRecord(rawPack)) return null;
    const packVersion = rawPack.version;
    if (!Number.isInteger(packVersion) || (packVersion as number) <= previousVersion) return null;
    previousVersion = packVersion as number;
    const rows = rawPack.rows;
    const countableRows = rawPack.countableRows;
    if (
      !Number.isInteger(rows) ||
      (rows as number) < 0 ||
      (rows as number) > CONTENT_PACK_MAX_ROWS
    ) {
      return null;
    }
    if (
      !Number.isInteger(countableRows) ||
      (countableRows as number) < 0 ||
      (countableRows as number) > (rows as number)
    ) {
      return null;
    }
    if (
      !Array.isArray(rawPack.chunks) ||
      rawPack.chunks.length === 0 ||
      rawPack.chunks.length > 8
    ) {
      return null;
    }
    const chunks: ContentPackFile[] = [];
    for (const rawChunk of rawPack.chunks) {
      const chunk = parsePackFile(rawChunk);
      if (!chunk || !chunk.path.startsWith(`packs/${packVersion}/`)) return null;
      chunks.push(chunk);
      totalBytes += chunk.bytes;
    }
    const pastExamsIndex =
      rawPack.pastExamsIndex == null ? null : parsePackFile(rawPack.pastExamsIndex);
    if (rawPack.pastExamsIndex != null && !pastExamsIndex) return null;
    const counts = rawPack.counts == null ? null : parsePackFile(rawPack.counts);
    if (rawPack.counts != null && !counts) return null;
    const boards = rawPack.boards == null ? null : parsePackFile(rawPack.boards);
    if (rawPack.boards != null && !boards) return null;
    if (boards && !boards.path.startsWith(`packs/${packVersion}/`)) return null;
    if (pastExamsIndex) totalBytes += pastExamsIndex.bytes;
    if (counts) totalBytes += counts.bytes;
    if (boards) totalBytes += boards.bytes;
    if (!Array.isArray(rawPack.tombstones) || rawPack.tombstones.length > CONTENT_PACK_MAX_ROWS) {
      return null;
    }
    const tombstones: ContentPackTombstone[] = [];
    for (const rawTombstone of rawPack.tombstones) {
      const tombstone = parseTombstone(rawTombstone);
      if (!tombstone) return null;
      tombstones.push(tombstone);
    }
    parsedPacks.push({
      version: packVersion as number,
      rows: rows as number,
      countableRows: countableRows as number,
      chunks,
      pastExamsIndex,
      counts,
      boards,
      tombstones,
    });
  }
  if (totalBytes > CONTENT_PACK_MAX_TOTAL_BYTES) return null;
  if ((version as number) === 0 && parsedPacks.length > 0) return null;
  if (parsedPacks.length > 0 && previousVersion !== version) return null;
  return {
    schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
    version: version as number,
    generatedAt,
    totalQuestions: totalQuestions as number,
    minAppVersion,
    packs: parsedPacks,
  };
}

/** Compare dotted numeric versions: negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((part) => Number(part) || 0);
  const pb = b.split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Packs in the manifest that are not installed yet, in order. */
export function missingPacks(
  manifest: ContentManifest,
  installedVersions: readonly number[],
): ContentPackDescriptor[] {
  const installed = new Set(installedVersions);
  return manifest.packs.filter((pack) => !installed.has(pack.version));
}

/**
 * Merge embedded + pack candidates. Sources apply in order:
 * a pack's tombstones delete earlier rows, then its rows insert
 * (same externalId = replacement wins). This is how a corrected
 * question replaces the embedded copy without an APK.
 */
export function mergeSeedCandidates(
  embedded: readonly SeedCandidate[],
  packs: readonly {
    tombstones: readonly ContentPackTombstone[];
    candidates: readonly SeedCandidate[];
  }[],
): SeedCandidate[] {
  if (packs.length === 0) return [...embedded];
  const byId = new Map<string, SeedCandidate>();
  for (const candidate of embedded) {
    if (!byId.has(candidate.externalId)) byId.set(candidate.externalId, candidate);
  }
  for (const pack of packs) {
    for (const tombstone of pack.tombstones) byId.delete(tombstone.externalId);
    for (const candidate of pack.candidates) byId.set(candidate.externalId, candidate);
  }
  return [...byId.values()];
}

function bucketKey(bucket: SeedCountBucket): string {
  return [
    bucket.tier,
    bucket.type,
    bucket.banca ?? "",
    bucket.materias.join("+"),
    bucket.catalogSubjectId ?? "",
  ].join("|");
}

/**
 * Setup counts with packs: embedded buckets + each pack's delta
 * buckets (each adjusted for locally saved duplicates through
 * its own hash index), minus tombstoned embedded rows that are
 * not already saved locally (a saved copy already subtracted
 * itself from the embedded buckets and still counts as local).
 */
export function mergeSeedCountBuckets(input: {
  embedded: PrecomputedSeedCounts;
  packCounts: readonly (PrecomputedSeedCounts | null)[];
  tombstones: readonly ContentPackTombstone[];
  localQuestions: readonly Question[];
}): SeedCountBucket[] {
  const merged = new Map<string, SeedCountBucket>();
  const add = (bucket: SeedCountBucket, sign: 1 | -1) => {
    const key = bucketKey(bucket);
    const existing = merged.get(key);
    if (existing) existing.count = Math.max(0, existing.count + sign * bucket.count);
    else merged.set(key, { ...bucket, count: sign > 0 ? bucket.count : 0 });
  };
  for (const bucket of adjustedSeedCountBuckets(input.embedded, input.localQuestions)) {
    add(bucket, 1);
  }
  for (const counts of input.packCounts) {
    if (!counts) continue;
    for (const bucket of adjustedSeedCountBuckets(counts, input.localQuestions)) add(bucket, 1);
  }
  if (input.tombstones.length > 0 && input.localQuestions.length >= 0) {
    const savedIds = existingExternalIds([...input.localQuestions]);
    const savedPromptHashes = new Set(
      input.localQuestions.map((question) => seedCountKey(normalizeSearchText(question.prompt))),
    );
    for (const tombstone of input.tombstones) {
      if (!tombstone.bucket) continue;
      if (savedIds.has(tombstone.externalId)) continue;
      if (tombstone.promptHash && savedPromptHashes.has(tombstone.promptHash)) continue;
      for (const bucket of parseSeedCountBuckets(tombstone.bucket)) add(bucket, -1);
    }
  }
  return [...merged.values()].filter((bucket) => bucket.count > 0);
}

/** One past-exam slot carried by a pack delta index. */
export interface ContentPackPastExamSlot {
  externalId: string;
  /** Chunk index inside its pack. */
  chunkIndex: number;
  packVersion: number;
  bancaNome: string;
  year: number | null;
  sourceUrl: string | null;
  annulled: boolean;
}

/** Parse a pack past-exam delta index (JSON lines). Strict-ish:
 * malformed lines are skipped, never invented. */
export function parseContentPackPastExamIndex(
  text: string,
  packVersion: number,
  chunkCount: number,
): ContentPackPastExamSlot[] {
  const slots: ContentPackPastExamSlot[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const raw = JSON.parse(line) as Record<string, unknown>;
      const { externalId, chunkIndex, bancaNome, year, sourceUrl, annulled } = raw;
      if (typeof externalId !== "string" || !externalId) continue;
      if (
        !Number.isInteger(chunkIndex) ||
        (chunkIndex as number) < 0 ||
        (chunkIndex as number) >= chunkCount
      ) {
        continue;
      }
      if (typeof bancaNome !== "string" || !bancaNome) continue;
      slots.push({
        externalId,
        chunkIndex: chunkIndex as number,
        packVersion,
        bancaNome,
        year: Number.isInteger(year) ? (year as number) : null,
        sourceUrl: typeof sourceUrl === "string" ? sourceUrl : null,
        annulled: annulled === true,
      });
    } catch {
      continue;
    }
  }
  return slots;
}

/**
 * Parse a pack boards.json: board format metadata so a new
 * board arrives whole (expected slots, duration, order,
 * license) without a code branch. Strict: any malformed entry
 * rejects the file whole (null), never a guessed format.
 */
export function parseContentPackBoards(text: string): PastExamBoardFormat[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.boards) || raw.boards.length > 200) return null;
  const formats: PastExamBoardFormat[] = [];
  const seen = new Set<string>();
  for (const entry of raw.boards) {
    if (!isRecord(entry)) return null;
    const {
      bancaNome,
      groupKey,
      yearFrom,
      yearTo,
      expected,
      durationMinutes,
      firstNumber,
      boardOrder,
      licenseAttribution,
      level,
    } = entry;
    if (typeof bancaNome !== "string" || !bancaNome.trim() || bancaNome.length > 80) return null;
    if (groupKey != null && (typeof groupKey !== "string" || !/^[a-z0-9-]+$/.test(groupKey)))
      return null;
    for (const year of [yearFrom, yearTo]) {
      if (
        year != null &&
        (!Number.isInteger(year) || (year as number) < 1900 || (year as number) > 2100)
      )
        return null;
    }
    if (yearFrom != null && yearTo != null && (yearFrom as number) > (yearTo as number))
      return null;
    if (!Number.isInteger(expected) || (expected as number) < 1 || (expected as number) > 300)
      return null;
    if (
      durationMinutes !== null &&
      (!Number.isInteger(durationMinutes) ||
        (durationMinutes as number) < 1 ||
        (durationMinutes as number) > 1440)
    )
      return null;
    if (
      !Number.isInteger(firstNumber) ||
      (firstNumber as number) < 1 ||
      (firstNumber as number) > 300
    )
      return null;
    if (boardOrder != null && (!Number.isInteger(boardOrder) || (boardOrder as number) < 0))
      return null;
    if (
      licenseAttribution != null &&
      (typeof licenseAttribution !== "string" || licenseAttribution.length > 300)
    )
      return null;
    if (level != null && (typeof level !== "string" || !level.trim() || level.length > 40))
      return null;
    const key = `${bancaNome}|${groupKey ?? ""}|${yearFrom ?? ""}|${yearTo ?? ""}`;
    if (seen.has(key)) return null;
    seen.add(key);
    formats.push({
      bancaNome,
      groupKey: typeof groupKey === "string" ? groupKey : null,
      yearFrom: Number.isInteger(yearFrom) ? (yearFrom as number) : null,
      yearTo: Number.isInteger(yearTo) ? (yearTo as number) : null,
      expected: expected as number,
      durationMinutes: durationMinutes as number | null,
      firstNumber: firstNumber as number,
      boardOrder: Number.isInteger(boardOrder) ? (boardOrder as number) : null,
      licenseAttribution: typeof licenseAttribution === "string" ? licenseAttribution : null,
      level: typeof level === "string" ? level.trim() : null,
    });
  }
  return formats;
}

/* App update prompt (non-blocking) ----------------------------------
 * Releases are prereleases, so /releases/latest would miss them:
 * list recent releases and take the highest vX.Y.Z tag. The
 * prompt is a dismissible card, never a modal/gate: studying
 * never waits on an update.
 */

/**
 * Release tags use marketing versions (v0.3.1) while app.json
 * carries 1.3.1 for the same build. Map app -> release version
 * by dropping the leading major offset; manifest minAppVersion
 * stays in app.json numbering.
 */
export function releaseVersionFromAppVersion(appVersion: string): string {
  const [major = 0, minor = 0, patch = 0] = appVersion.split(".").map((part) => Number(part) || 0);
  return `${Math.max(0, major - 1)}.${minor}.${patch}`;
}

export interface AppUpdateInfo {
  version: string;
  url: string;
  publishedAt: string | null;
}

export function parseLatestAppRelease(
  value: unknown,
  currentVersion: string,
): AppUpdateInfo | null {
  if (!Array.isArray(value)) return null;
  let best: AppUpdateInfo | null = null;
  for (const raw of value) {
    if (!isRecord(raw) || raw.draft === true) continue;
    const tag = typeof raw.tag_name === "string" ? raw.tag_name : "";
    const match = tag.match(/^v(\d+\.\d+\.\d+)$/);
    if (!match) continue;
    const version = match[1]!;
    if (compareVersions(version, currentVersion) <= 0) continue;
    const url = typeof raw.html_url === "string" ? raw.html_url : "";
    // Only ever open our own release page.
    if (!/^https:\/\/github\.com\/ImGxbs\/goStudy\/releases\/tag\/v\d+\.\d+\.\d+$/.test(url))
      continue;
    if (!best || compareVersions(version, best.version) > 0) {
      best = {
        version,
        url,
        publishedAt: typeof raw.published_at === "string" ? raw.published_at : null,
      };
    }
  }
  return best;
}

/* Peek throttle + pending offer (sheet A discovery) -------------- */

/** Newer pack seen by a peek, not yet downloaded. */
export interface ContentPackOffer {
  version: number;
  totalQuestions: number;
  /** Rows the missing packs carry. */
  rows: number;
  /** Bytes to download (all files of missing packs). */
  bytes: number;
}

/**
 * In-session peek throttle. The manifest is one small JSON and
 * the saved-row refresh is watermark-gated, so a cold launch
 * always peeks (Gabriel, 2027-01-01: the 6h persistent throttle
 * hid a new bank — and the update sheet — across restarts);
 * repeat Home focuses inside the session stay throttled.
 */
export const CONTENT_PEEK_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function contentPeekDecision(input: {
  lastPeekAtMs: number | null;
  nowMs: number;
  /** First peek of this process: never throttled. */
  coldLaunch: boolean;
}): "run" | "throttled" {
  if (input.coldLaunch) return "run";
  if (
    input.lastPeekAtMs !== null &&
    Number.isFinite(input.lastPeekAtMs) &&
    input.nowMs - input.lastPeekAtMs < CONTENT_PEEK_MIN_INTERVAL_MS
  ) {
    return "throttled";
  }
  return "run";
}

/** Validate a persisted pending offer; anything malformed is none. */
export function parseContentPackOffer(raw: unknown): ContentPackOffer | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const int = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
  const version = int(record.version);
  const totalQuestions = int(record.totalQuestions);
  const rows = int(record.rows);
  const bytes = int(record.bytes);
  if (version === null || version < 1 || totalQuestions === null || totalQuestions < 1) {
    return null;
  }
  if (rows === null || bytes === null) return null;
  return { version, totalQuestions, rows, bytes };
}

/**
 * Revalidate a persisted offer on hydrate: a bank installed by
 * any path (manual check, sheet download, clear + reinstall)
 * must never be re-offered from stale persisted state.
 */
export function resolvePendingContentOffer(
  offer: ContentPackOffer | null,
  installedVersion: number,
): ContentPackOffer | null {
  return offer !== null && offer.version > installedVersion ? offer : null;
}
