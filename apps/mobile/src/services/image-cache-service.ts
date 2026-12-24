/**
 * Permanent on-device figure cache (Gabriel, 2026-12-24: light
 * bank, images on demand). A figure downloads once — lazily when
 * its question renders, or prefetched as a thumbnail by the
 * offline pack on Wi-Fi — into documentDirectory (survives cache
 * purges), deduped by canonical-URL hash, capped at 150 MB with
 * LRU eviction. Failure is silent: the remote URL remains the
 * fallback, exactly as before this cache existed.
 */
import { Directory, File, Paths } from "expo-file-system";

import { logBestEffortFailure } from "./diagnostics-service";
import {
  IMAGE_CACHE_MAX_BYTES,
  IMAGE_MAX_BYTES,
  extractImageUrls,
  imageCacheFileName,
  imageVariantUrl,
  packPrefetchRoom,
  planImageEviction,
  type CachedImageEntry,
  type ImageVariant,
} from "./image-cache-logic";

const inflight = new Map<string, Promise<string | null>>();

function cacheDirectory(): Directory {
  const dir = new Directory(Paths.document, "question-images");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function cacheFile(url: string, variant: ImageVariant): File {
  return new File(cacheDirectory(), imageCacheFileName(url, variant));
}

/** Local URI if this figure variant is already cached, else null. */
export function cachedImageUri(url: string, variant: ImageVariant = "full"): string | null {
  try {
    const file = cacheFile(url, variant);
    return file.exists && (file.size ?? 0) > 0 ? file.uri : null;
  } catch {
    return null;
  }
}

function listEntries(): CachedImageEntry[] {
  try {
    return cacheDirectory()
      .list()
      .filter((entry): entry is File => entry instanceof File)
      .map((file) => ({
        fileName: file.name,
        bytes: file.size ?? 0,
        lastUsedAt: file.modificationTime ?? 0,
      }));
  } catch {
    return [];
  }
}

export function imageCacheBytes(): number {
  return listEntries().reduce((sum, entry) => sum + entry.bytes, 0);
}

function evictIfNeeded(protectFileName: string): void {
  const entries = listEntries();
  for (const fileName of planImageEviction(entries, IMAGE_CACHE_MAX_BYTES, protectFileName)) {
    try {
      const file = new File(cacheDirectory(), fileName);
      if (file.exists) file.delete();
    } catch (error) {
      logBestEffortFailure("image_cache_evict_failed", error);
    }
  }
}

/**
 * Download (once, deduped in-flight) and return the local URI, or
 * null on any failure/oversize — callers keep the remote fallback.
 */
export function ensureImageCached(
  url: string,
  variant: ImageVariant = "full",
): Promise<string | null> {
  const existing = cachedImageUri(url, variant);
  if (existing) return Promise.resolve(existing);
  const fileName = imageCacheFileName(url, variant);
  const pending = inflight.get(fileName);
  if (pending) return pending;
  const run = (async (): Promise<string | null> => {
    try {
      const destination = cacheFile(url, variant);
      const downloaded = await File.downloadFileAsync(imageVariantUrl(url, variant), destination, {
        idempotent: true,
      });
      const bytes = downloaded.size ?? 0;
      if (bytes <= 0 || bytes > IMAGE_MAX_BYTES) {
        if (downloaded.exists) downloaded.delete();
        return null;
      }
      evictIfNeeded(fileName);
      return downloaded.uri;
    } catch (error) {
      logBestEffortFailure("image_cache_download_failed", error);
      return null;
    } finally {
      inflight.delete(fileName);
    }
  })();
  inflight.set(fileName, run);
  return run;
}

/**
 * Offline-pack figure prefetch: thumbnails for figures embedded in
 * freshly saved pack questions, bounded by the 6 MB pack figure
 * budget. Caller (the pack) already gates on Wi-Fi/manual consent,
 * so this never burns mobile data silently. Best-effort, sequential
 * to stay gentle on the radio; returns figures newly cached.
 */
export async function prefetchPackImages(
  questionTexts: readonly (string | null | undefined)[],
): Promise<number> {
  const urls = extractImageUrls(questionTexts).filter((url) => !cachedImageUri(url, "thumb"));
  const thumbs = listEntries().filter((entry) => entry.fileName.includes("-thumb."));
  const thumbBytes = thumbs.reduce((sum, entry) => sum + entry.bytes, 0);
  // Exact budget: at most 100 preinstalled/prefetched images total.
  const room = packPrefetchRoom(thumbBytes, thumbs.length);
  let cached = 0;
  for (const url of urls.slice(0, room)) {
    if (await ensureImageCached(url, "thumb")) cached += 1;
  }
  return cached;
}
