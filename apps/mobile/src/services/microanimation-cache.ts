/**
 * On-demand micro-animation video cache (Piloto B). The MP4 is
 * hosted in this public repo under content/assets/manim/ (like
 * the hosted figures) and is only downloaded when the student
 * explicitly taps play — the button shows the size first, so
 * this service never runs on its own. Downloads are verified
 * against the pinned byte size + SHA-256 from
 * assets/microanimations-logic.ts before they may play, then
 * cached permanently (document directory, hash-keyed file name)
 * so playback is offline afterwards. Any failure returns null
 * and the card keeps its static alternative; a corrupt/partial
 * file is deleted, never left to poison the cache.
 */
import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

import {
  isPlayableLocalVideoUri,
  microAnimationCacheFileName,
  microAnimationDownloadUrls,
  type MicroAnimationMeta,
} from "../assets/microanimations-logic";
import { logBestEffortFailure } from "./diagnostics-service";

const inflight = new Map<string, Promise<string | null>>();

function cacheDirectory(): Directory {
  const dir = new Directory(Paths.document, "microanimations");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function cacheFile(meta: MicroAnimationMeta): File {
  return new File(cacheDirectory(), microAnimationCacheFileName(meta));
}

/**
 * Local URI when the verified MP4 is already cached, else null.
 * Size is re-checked on every read: a truncated file (killed
 * mid-download in an older session) is treated as absent.
 */
export function cachedMicroAnimationUri(meta: MicroAnimationMeta): string | null {
  try {
    const file = cacheFile(meta);
    if (!file.exists || file.size !== meta.video.bytes) return null;
    return isPlayableLocalVideoUri(file.uri) ? file.uri : null;
  } catch {
    return null;
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Download (once, deduped in-flight) and return the local URI,
 * or null on any failure. Tries raw GitHub, then the jsDelivr
 * mirror. The file only stays in the cache when size AND
 * SHA-256 match the pinned record exactly — a 404 HTML page, a
 * truncated body or a swapped file can never reach the player.
 */
export function ensureMicroAnimationCached(meta: MicroAnimationMeta): Promise<string | null> {
  const existing = cachedMicroAnimationUri(meta);
  if (existing) return Promise.resolve(existing);
  const pending = inflight.get(meta.id);
  if (pending) return pending;
  const run = (async (): Promise<string | null> => {
    for (const url of microAnimationDownloadUrls(meta)) {
      try {
        const destination = cacheFile(meta);
        const downloaded = await File.downloadFileAsync(url, destination, {
          idempotent: true,
        });
        const valid =
          downloaded.exists &&
          downloaded.size === meta.video.bytes &&
          (await sha256Hex(await downloaded.bytes())) === meta.video.sha256 &&
          isPlayableLocalVideoUri(downloaded.uri);
        if (valid) return downloaded.uri;
        if (downloaded.exists) downloaded.delete();
      } catch (error) {
        logBestEffortFailure("microanimation_download_failed", error);
      }
    }
    return null;
  })();
  inflight.set(meta.id, run);
  void run.finally(() => inflight.delete(meta.id));
  return run;
}
