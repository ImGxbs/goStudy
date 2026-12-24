/**
 * Question-image cache — pure planning logic.
 *
 * Gabriel's choice (2026-12-24): light bank in the app, images on
 * demand. Text stays tiny (~13.5 MB gz for ~35k questions, fetched
 * at runtime / 600-question offline pack); figures are NOT embedded
 * (~500 MB). Instead each figure downloads once, lazily, into a
 * permanent on-device cache keyed by a hash of its canonical URL,
 * so shared texto-base figures dedupe across bancas/editions and a
 * seen question works offline forever after.
 *
 * Budgets (measured estimates in docs/IMAGE-CACHE.md):
 * - whole cache cap 150 MB with LRU eviction (a heavy student sees
 *   ~2-3 figures per 10-question session at ~55 KB ≈ 150 KB/session,
 *   so the cap is years of study, not weeks);
 * - offline-pack figure prefetch budget 6 MB inside the existing
 *   12 MB pack cap (600 questions ≈ 150 figures; thumbnails where
 *   the host supports resizing, full figure otherwise);
 * - per-image ceiling 2 MB: anything larger is a scan, not a
 *   figure, and stays remote-only.
 */
import { parseRichText } from "./rich-text-logic";

export const IMAGE_CACHE_MAX_BYTES = 150 * 1024 * 1024;
/**
 * Gabriel's exact budget (2026-12-24): ALL question text in the
 * app, at most 100 preinstalled/prefetched images, every other
 * figure downloaded on demand into the permanent cache.
 */
export const PREINSTALLED_IMAGE_MAX = 100;
export const IMAGE_PACK_PREFETCH_BUDGET_BYTES = 6 * 1024 * 1024;
/** Compressed text-bank seed ceiling (~35k questions ≈ 13.5 MB gz). */
export const TEXT_BANK_SEED_MAX_BYTES = 16 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Assumed average optimized figure, for estimates only. */
export const IMAGE_EST_BYTES = 55 * 1024;
export const IMAGE_THUMB_EST_BYTES = 12 * 1024;

export type ImageVariant = "thumb" | "full";

/** Strip tracking params + fragment so the same figure dedupes. */
export function canonicalImageUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid)/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url.toString();
  } catch {
    return trimmed;
  }
}

/** Deterministic 64-bit-ish hash (two FNV-1a lanes) as hex. */
export function imageCacheKey(rawUrl: string): string {
  const url = canonicalImageUrl(rawUrl);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function imageExtension(rawUrl: string): string {
  const match = /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i.exec(rawUrl.trim());
  const ext = (match?.[1] ?? "img").toLowerCase();
  return ext === "jpeg" ? "jpg" : ext;
}

export function imageCacheFileName(rawUrl: string, variant: ImageVariant): string {
  return `${imageCacheKey(rawUrl)}-${variant}.${imageExtension(rawUrl)}`;
}

/**
 * Resized-thumbnail URL where the host supports it natively
 * (Wikimedia thumbor, YouTube thumbs already small). Unknown hosts
 * return the original: we never route figures through a third-party
 * resizing proxy (privacy + a new dependency for the student).
 * Full variant is always the original — the banca's own file.
 */
export function imageVariantUrl(rawUrl: string, variant: ImageVariant): string {
  const url = canonicalImageUrl(rawUrl);
  if (variant === "full") return url;
  const wiki = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[^/]+\/)((?:[0-9a-f]\/[0-9a-f]{2}\/)(.+))$/i.exec(url);
  if (wiki && !url.includes("/thumb/")) {
    return `${wiki[1]}thumb/${wiki[2]}/480px-${wiki[3]}`;
  }
  return url;
}

/** Every figure URL embedded in a question's texts, deduped. */
export function extractImageUrls(texts: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const text of texts) {
    if (!text) continue;
    for (const segment of parseRichText(text)) {
      if (segment.kind !== "image") continue;
      const key = imageCacheKey(segment.url);
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(segment.url);
    }
  }
  return urls;
}

export interface CachedImageEntry {
  fileName: string;
  bytes: number;
  /** Epoch ms of last use (file mtime); oldest evicts first. */
  lastUsedAt: number;
}

/**
 * LRU eviction plan: file names to delete so total <= cap.
 * `protectFileName` (the figure just downloaded / on screen) is
 * never evicted, even if it alone exceeds the cap.
 */
export function planImageEviction(
  entries: readonly CachedImageEntry[],
  capBytes = IMAGE_CACHE_MAX_BYTES,
  protectFileName?: string,
): string[] {
  let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (total <= capBytes) return [];
  const oldestFirst = [...entries].sort((x, y) => x.lastUsedAt - y.lastUsedAt);
  const evict: string[] = [];
  for (const entry of oldestFirst) {
    if (total <= capBytes) break;
    if (entry.fileName === protectFileName) continue;
    evict.push(entry.fileName);
    total -= entry.bytes;
  }
  return evict;
}

/** How many pack figures fit the prefetch budget (estimate-based). */
export function packPrefetchRoom(alreadyBytes: number, alreadyCount = 0): number {
  const remaining = IMAGE_PACK_PREFETCH_BUDGET_BYTES - Math.max(0, alreadyBytes);
  const byBytes = Math.max(0, Math.floor(remaining / IMAGE_THUMB_EST_BYTES));
  return Math.min(byBytes, Math.max(0, PREINSTALLED_IMAGE_MAX - alreadyCount));
}

export interface PreinstallCandidate {
  url: string;
  /** Official bank first; unofficial only fills leftover slots. */
  official: boolean;
  /** Lower = closer to the student's track/subject. */
  trackRank: number;
}

/**
 * Choose the <=100 preinstalled figures: deduped by hash, official
 * first, then track relevance. Everything else is on-demand.
 */
export function selectPreinstalledImages(
  candidates: readonly PreinstallCandidate[],
  limit = PREINSTALLED_IMAGE_MAX,
): string[] {
  const seen = new Set<string>();
  const unique = candidates.filter((candidate) => {
    const key = imageCacheKey(candidate.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique
    .sort(
      (a, b) =>
        Number(b.official) - Number(a.official) ||
        a.trackRank - b.trackRank ||
        a.url.localeCompare(b.url),
    )
    .slice(0, Math.max(0, Math.min(limit, PREINSTALLED_IMAGE_MAX)))
    .map((candidate) => candidate.url);
}

/** Validate a bundled seed against Gabriel's budget. */
export function seedBudgetCheck(input: {
  textSeedBytes: number;
  preinstalledImageCount: number;
  preinstalledImageBytes: number;
}): { ok: boolean; totalBytes: number; problems: string[] } {
  const problems: string[] = [];
  if (input.textSeedBytes > TEXT_BANK_SEED_MAX_BYTES) problems.push("text-seed-over-16mb");
  if (input.preinstalledImageCount > PREINSTALLED_IMAGE_MAX) problems.push("over-100-images");
  if (input.preinstalledImageBytes > IMAGE_PACK_PREFETCH_BUDGET_BYTES)
    problems.push("images-over-6mb");
  return {
    ok: problems.length === 0,
    totalBytes: input.textSeedBytes + input.preinstalledImageBytes,
    problems,
  };
}

/** Estimated on-device size of the light design, for UI/docs. */
export function estimateLightBankBytes(input: {
  packQuestions: number;
  packFigures: number;
  cachedFigures: number;
}): { textBytes: number; packFigureBytes: number; cacheBytes: number; totalBytes: number } {
  const textBytes = input.packQuestions * 1536;
  const packFigureBytes = Math.min(
    IMAGE_PACK_PREFETCH_BUDGET_BYTES,
    input.packFigures * IMAGE_THUMB_EST_BYTES,
  );
  const cacheBytes = Math.min(IMAGE_CACHE_MAX_BYTES, input.cachedFigures * IMAGE_EST_BYTES);
  return { textBytes, packFigureBytes, cacheBytes, totalBytes: textBytes + packFigureBytes + cacheBytes };
}
