/**
 * Permanent on-device figure cache (Gabriel, 2026-12-24: figures
 * hosted externally, download on demand, NO preinstalled images).
 * A figure downloads once — lazily when its question renders
 * (rendering from that single download, never a parallel remote
 * fetch), prefetched for the current session on unmetered networks,
 * or prefetched as a thumbnail by the offline pack on Wi-Fi — into
 * documentDirectory (survives cache purges), deduped by
 * canonical-URL hash, capped at 150 MB with LRU eviction. The
 * remote URL is only a fallback when the cache download fails.
 */
import { Directory, File, Paths } from "expo-file-system";

import { decodeBase64 } from "./base64";
import { logBestEffortFailure } from "./diagnostics-service";
import { isRenderableImageUrl } from "./rich-text-logic";
import {
  IMAGE_CACHE_MAX_BYTES,
  IMAGE_MAX_BYTES,
  extractImageUrls,
  hasImageMagicBytes,
  hostedFigureB64Urls,
  hostedFigureMirrorUrl,
  imageCacheFileName,
  imageVariantUrl,
  packPrefetchRoom,
  planImageEviction,
  planSessionPrefetchUrls,
  shouldPrefetchSessionImages,
  type CachedImageEntry,
  type ImageVariant,
} from "./image-cache-logic";

const inflight = new Map<string, Promise<string | null>>();

/**
 * Global download/decode concurrency cap. A question can carry 7
 * figures and a bank list mounts many previews at once; unbounded
 * parallel base64 decodes + bitmap decodes are a memory spike on
 * weak phones (and Expo Go reloads under pressure). Two at a time
 * keeps the visible figure fast without the spike.
 */
export const IMAGE_DOWNLOAD_CONCURRENCY = 2;
let activeDownloads = 0;
const downloadWaiters: (() => void)[] = [];
async function acquireDownloadSlot(): Promise<void> {
  if (activeDownloads < IMAGE_DOWNLOAD_CONCURRENCY) {
    activeDownloads += 1;
    return;
  }
  await new Promise<void>((resolve) => downloadWaiters.push(resolve));
  activeDownloads += 1;
}
function releaseDownloadSlot(): void {
  activeDownloads = Math.max(0, activeDownloads - 1);
  downloadWaiters.shift()?.();
}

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

/**
 * Drop cached variants of a figure whose local file failed to
 * decode (corrupt/partial), so the next ensureImageCached really
 * re-downloads instead of returning the same broken file forever.
 */
export function forgetCachedImage(url: string): void {
  for (const variant of ["full", "thumb"] as const) {
    try {
      const file = cacheFile(url, variant);
      if (file.exists) file.delete();
    } catch (error) {
      logBestEffortFailure("image_cache_forget_failed", error);
    }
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

/** Real figure-cache footprint for "Limpar banco local". */
export function imageCacheUsage(): { count: number; bytes: number } {
  const entries = listEntries();
  return { count: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0) };
}

/**
 * Delete every cached figure file (full + thumb). Figures are
 * re-downloadable on demand, so nothing here is user data.
 * Best-effort per file; a figure downloading right now may land
 * after the clear and simply be cached again.
 */
export function clearImageCache(): { removed: number; bytesFreed: number; failures: number } {
  let removed = 0;
  let bytesFreed = 0;
  let failures = 0;
  for (const entry of listEntries()) {
    try {
      const file = new File(cacheDirectory(), entry.fileName);
      if (file.exists) file.delete();
      removed += 1;
      bytesFreed += entry.bytes;
    } catch (error) {
      failures += 1;
      logBestEffortFailure("image_cache_clear_failed", error);
    }
  }
  return { removed, bytesFreed, failures };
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
  // Cleartext/SVG figures never download (renderer cannot show
  // them; audit 2026-12-24).
  if (!isRenderableImageUrl(url)) return Promise.resolve(null);
  const existing = cachedImageUri(url, variant);
  if (existing) return Promise.resolve(existing);
  const fileName = imageCacheFileName(url, variant);
  const pending = inflight.get(fileName);
  if (pending) return pending;
  const run = (async (): Promise<string | null> => {
    await acquireDownloadSlot();
    try {
      const primary = imageVariantUrl(url, variant);
      const mirror = variant === "full" ? hostedFigureMirrorUrl(url) : null;
      // One primary attempt, then the jsDelivr mirror for hosted
      // figures (raw.githubusercontent 429s under burst). A 200 HTML
      // error page is not a figure: magic bytes must check out or
      // the file would poison the permanent cache and loop the
      // renderer's corrupt-file re-download forever.
      // Hosted figures not live as binary fall back to the
      // base64-text copy in figures/ (see hostedFigureB64Urls).
      const b64Urls = hostedFigureB64Urls(url);
      const attempts: { url: string; base64: boolean }[] = [
        { url: primary, base64: false },
        ...(mirror ? [{ url: mirror, base64: false }] : []),
        ...b64Urls.map((b64Url) => ({ url: b64Url, base64: true })),
      ];
      for (const attempt of attempts) {
        try {
          const destination = cacheFile(url, variant);
          if (attempt.base64) {
            const response = await fetch(attempt.url);
            if (!response.ok) continue;
            // Reject oversize before materializing the whole text +
            // decoded bytes in JS memory.
            const declared = Number(response.headers.get("content-length") ?? 0);
            const maxB64Chars = Math.ceil((IMAGE_MAX_BYTES * 4) / 3) + 1024;
            if (declared > maxB64Chars) continue;
            const encoded = await response.text();
            if (encoded.length > maxB64Chars) continue;
            const bytes = decodeBase64(encoded);
            if (
              bytes.length <= 0 ||
              bytes.length > IMAGE_MAX_BYTES ||
              !hasImageMagicBytes([...bytes.subarray(0, 12)])
            ) {
              continue;
            }
            await destination.write(bytes);
            evictIfNeeded(fileName);
            return destination.uri;
          }
          const downloaded = await File.downloadFileAsync(attempt.url, destination, {
            idempotent: true,
          });
          const bytes = downloaded.size ?? 0;
          // Magic bytes only: never read the whole figure into JS
          // memory just to check its first 12 bytes.
          const head =
            bytes > 0 && bytes <= IMAGE_MAX_BYTES
              ? [...new Uint8Array(await downloaded.slice(0, 12).arrayBuffer())]
              : [];
          if (bytes <= 0 || bytes > IMAGE_MAX_BYTES || !hasImageMagicBytes(head)) {
            if (downloaded.exists) downloaded.delete();
            continue;
          }
          evictIfNeeded(fileName);
          return downloaded.uri;
        } catch (error) {
          logBestEffortFailure("image_cache_download_failed", error);
        }
      }
      return null;
    } finally {
      releaseDownloadSlot();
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
  const urls = extractImageUrls(questionTexts).filter(
    (url) => !cachedImageUri(url, "thumb") && !cachedImageUri(url, "full"),
  );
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

/**
 * Data-saver verdict for automatic figure downloads (Wi-Fi-only
 * fills on + not on Wi-Fi). Dynamic import keeps the heavy
 * data-saver/profile chain out of the rich-text render path and
 * avoids an import cycle; a failed read fails open only when the
 * toggle is off inside isNetworkFillBlocked itself, and closed
 * (tap-to-load) here if the module cannot load at all.
 */
export async function isImageAutoDownloadBlocked(): Promise<boolean> {
  try {
    const { isNetworkFillBlocked } = await import("./data-saver-service");
    return await isNetworkFillBlocked();
  } catch (error) {
    logBestEffortFailure("image_data_saver_read_failed", error);
    return true;
  }
}

export interface PrefetchQuestionImagesOptions {
  /** Explicit opt-in to prefetch on metered networks (manual actions). */
  allowMetered?: boolean;
  /** Cap below SESSION_PREFETCH_MAX_IMAGES. */
  limit?: number;
}

/**
 * Prefetch the figures of the session about to be studied so each
 * question renders instantly (and offline) when reached. Proactive
 * downloads are stricter than on-screen ones: skipped entirely when
 * data saver blocks fills, and by default only on Wi-Fi/Ethernet —
 * on mobile data figures still load on demand when their question
 * opens (or tap-to-load under data saver). Sequential, deduped,
 * already-cached skipped, capped; best-effort, returns how many
 * figures were newly cached. Never throws.
 */
export async function prefetchQuestionImages(
  texts: readonly (string | null | undefined)[],
  options: PrefetchQuestionImagesOptions = {},
): Promise<number> {
  try {
    const urls = planSessionPrefetchUrls(
      texts,
      (url) => cachedImageUri(url, "full") !== null,
      options.limit,
    );
    if (urls.length === 0) return 0;
    const { getPackNetworkState, isNetworkFillBlocked } = await import("./data-saver-service");
    const [dataSaverBlocked, network] = await Promise.all([
      isNetworkFillBlocked(),
      getPackNetworkState(),
    ]);
    if (
      !shouldPrefetchSessionImages({
        dataSaverBlocked,
        unmetered: network.unmetered,
        allowMetered: options.allowMetered,
      })
    ) {
      return 0;
    }
    let cached = 0;
    for (const url of urls) {
      if (await ensureImageCached(url, "full")) cached += 1;
    }
    return cached;
  } catch (error) {
    logBestEffortFailure("image_session_prefetch_failed", error);
    return 0;
  }
}
