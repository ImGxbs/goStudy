/**
 * On-demand cache for PhET single-file simulations: the student
 * taps once (online), the regular HTML simulation file downloads
 * from PhET itself into documentDirectory and afterwards opens
 * fully offline. Nothing is embedded in the APK; the file stays
 * the student's local copy under CC BY-NC 4.0 with attribution
 * shown in the panel. Size and content are validated before the
 * file is trusted, mirroring the figure cache.
 */
import { Directory, File, Paths } from "expo-file-system";

import { isPhetSimHtml, phetSimFileUrl, type OpenResource } from "../catalog/open-resources";
import { logBestEffortFailure } from "./diagnostics-service";

export const OPEN_RESOURCE_MAX_BYTES = 12 * 1024 * 1024;
export const OPEN_RESOURCE_MIN_BYTES = 50 * 1024;

const inflight = new Map<string, Promise<string | null>>();

function cacheDirectory(): Directory {
  const dir = new Directory(Paths.document, "open-resources");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function cacheFile(resource: OpenResource, locale: string): File {
  const suffix = locale === "en-US" ? "en" : "pt_BR";
  return new File(cacheDirectory(), `${resource.phetSimId}_${suffix}.html`);
}

export function cachedOpenResourceUri(resource: OpenResource, locale: string): string | null {
  if (!resource.phetSimId) return null;
  try {
    const file = cacheFile(resource, locale);
    return file.exists && (file.size ?? 0) >= OPEN_RESOURCE_MIN_BYTES ? file.uri : null;
  } catch {
    return null;
  }
}

export function cachedOpenResourceBytes(resource: OpenResource, locale: string): number {
  if (!resource.phetSimId) return 0;
  try {
    const file = cacheFile(resource, locale);
    return file.exists ? (file.size ?? 0) : 0;
  } catch {
    return 0;
  }
}

export function ensureOpenResourceCached(
  resource: OpenResource,
  locale: string,
): Promise<string | null> {
  if (!resource.phetSimId) return Promise.resolve(null);
  const existing = cachedOpenResourceUri(resource, locale);
  if (existing) return Promise.resolve(existing);
  const key = `${resource.phetSimId}:${locale}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const run = (async (): Promise<string | null> => {
    try {
      const destination = cacheFile(resource, locale);
      const downloaded = await File.downloadFileAsync(
        phetSimFileUrl(resource.phetSimId!, locale),
        destination,
        { idempotent: true },
      );
      const bytes = downloaded.size ?? 0;
      if (bytes < OPEN_RESOURCE_MIN_BYTES || bytes > OPEN_RESOURCE_MAX_BYTES) {
        if (downloaded.exists) downloaded.delete();
        return null;
      }
      const head = await downloaded.text().then((text) => text.slice(0, 4096));
      if (!isPhetSimHtml(head)) {
        if (downloaded.exists) downloaded.delete();
        return null;
      }
      return downloaded.uri;
    } catch (error) {
      logBestEffortFailure("open_resource_download_failed", error);
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, run);
  return run;
}

export function removeCachedOpenResource(resource: OpenResource, locale: string): void {
  if (!resource.phetSimId) return;
  try {
    const file = cacheFile(resource, locale);
    if (file.exists) file.delete();
  } catch (error) {
    logBestEffortFailure("open_resource_remove_failed", error);
  }
}
