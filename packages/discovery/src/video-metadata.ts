/**
 * YouTube lesson metadata re-check (Refinement 2 R2.19).
 *
 * Keyless first: YouTube's public oEmbed endpoint identifies the
 * video (title/author/thumbnail, no key, no quota) and answers
 * 401/404 for private/deleted videos — that is the identification
 * re-check. oEmbed has no duration, so when it succeeds we keep the
 * stored duration; when oEmbed is unreachable (network), community
 * Invidious/Piped instances (the same list lesson search uses) can
 * supply title + duration. The official BYOK path (`videos.list`,
 * 1 quota unit per batch of ≤50) is only a fallback for users who
 * configured a key — refreshing stored API metadata within 30 days
 * is exactly what the YouTube API Developer Policies require.
 * Metadata only: no playback, no download, no stream access.
 */
import { DiscoveryError } from "./errors";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  attemptOptions,
  deadlineError,
  getJson,
  operationDeadline,
} from "./http";
import { KEYLESS_INSTANCES } from "./keyless-youtube";
import type { DiscoveryCallOptions } from "./port";
import { parseIso8601Duration } from "./youtube";

export interface VideoMetadata {
  videoId: string;
  /** False when the source says the video is gone/private. */
  available: boolean;
  title: string | null;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
}

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{6,20}$/;

/** M4 total budget: oEmbed + community-instance fallback chain. */
export const VIDEO_METADATA_TOTAL_TIMEOUT_MS = 20_000;
/** M4 total budget for an official BYOK batch walk (≤50 ids/call). */
export const OFFICIAL_METADATA_TOTAL_TIMEOUT_MS = 60_000;
/** Per-attempt cap inside the keyless metadata chain. */
const METADATA_ATTEMPT_CAP_MS = 10_000;
const unavailable = (videoId: string): VideoMetadata => ({
  videoId,
  available: false,
  title: null,
  durationSeconds: null,
  thumbnailUrl: null,
});

/* Parsers (pure, tested) ---------------------------------------------- */

export function parseOembed(videoId: string, body: unknown): VideoMetadata | null {
  const record = asRecord(body);
  const title = asString(record?.title);
  if (!record || !title) return null;
  return {
    videoId,
    available: true,
    title,
    durationSeconds: null,
    thumbnailUrl: asString(record.thumbnail_url),
  };
}

export function parseInvidiousVideo(videoId: string, body: unknown): VideoMetadata | null {
  const record = asRecord(body);
  const title = asString(record?.title);
  if (!record || !title) return null;
  const thumbs = asArray(record.videoThumbnails)
    .map((entry) => asString(asRecord(entry)?.url))
    .filter((url): url is string => url !== null);
  const length = asNumber(record.lengthSeconds);
  return {
    videoId,
    available: true,
    title,
    durationSeconds: length && length > 0 ? Math.round(length) : null,
    thumbnailUrl: thumbs[0] ?? null,
  };
}

export function parsePipedStreams(videoId: string, body: unknown): VideoMetadata | null {
  const record = asRecord(body);
  const title = asString(record?.title);
  if (!record || !title) return null;
  const duration = asNumber(record.duration);
  return {
    videoId,
    available: true,
    title,
    durationSeconds: duration && duration > 0 ? Math.round(duration) : null,
    thumbnailUrl: asString(record.thumbnailUrl),
  };
}

export function parseOfficialVideos(body: unknown): Map<string, VideoMetadata> {
  const out = new Map<string, VideoMetadata>();
  for (const item of asArray(asRecord(body)?.items)) {
    const record = asRecord(item);
    const videoId = asString(record?.id);
    if (!record || !videoId) continue;
    const snippet = asRecord(record.snippet);
    const thumbnails = asRecord(snippet?.thumbnails);
    const thumb =
      asString(asRecord(thumbnails?.medium)?.url) ??
      asString(asRecord(thumbnails?.high)?.url) ??
      asString(asRecord(thumbnails?.default)?.url);
    out.set(videoId, {
      videoId,
      available: true,
      title: asString(snippet?.title),
      durationSeconds: parseIso8601Duration(asRecord(record.contentDetails)?.duration),
      thumbnailUrl: thumb,
    });
  }
  return out;
}

/* Fetchers ------------------------------------------------------------- */

export type VideoAvailability = "available" | "gone" | "unknown";

/**
 * Dead-video probe (pre-APK Slice 2): ONE keyless oEmbed request.
 * - "available": oEmbed identifies the video (200 + title/author).
 * - "gone": oEmbed definitively answers 401/404 (private/deleted).
 * - "unknown": network/timeout/other status — offline-safe, the
 *   caller must not change any health state on "unknown".
 * Only caller cancellation throws (typed `cancelled`).
 */
export async function probeVideoAvailability(
  videoId: string,
  options: DiscoveryCallOptions = {},
): Promise<{ availability: VideoAvailability; metadata: VideoMetadata | null }> {
  if (!VIDEO_ID_PATTERN.test(videoId)) return { availability: "gone", metadata: null };
  const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
  const deadline = operationDeadline(options, METADATA_ATTEMPT_CAP_MS);
  try {
    const body = await getJson(
      `https://www.youtube.com/oembed?url=${watchUrl}&format=json`,
      attemptOptions(options, deadline, METADATA_ATTEMPT_CAP_MS),
    );
    const parsed = parseOembed(videoId, body);
    return parsed
      ? { availability: "available", metadata: parsed }
      : { availability: "unknown", metadata: null };
  } catch (error) {
    if (deadline.reason() === "parent") throw deadlineError(deadline);
    if (error instanceof DiscoveryError && (error.status === 401 || error.status === 404)) {
      return { availability: "gone", metadata: null };
    }
    if (error instanceof DiscoveryError && error.code === "cancelled") throw error;
    return { availability: "unknown", metadata: null };
  } finally {
    deadline.dispose();
  }
}

/**
 * Keyless metadata for one video. Resolves `available:false` when
 * oEmbed definitively says the video is gone/private (401/404).
 * Throws a typed DiscoveryError only when every keyless route is
 * unreachable — callers treat that as "offline, keep cached data".
 */
export async function fetchKeylessVideoMetadata(
  videoId: string,
  options: DiscoveryCallOptions = {},
): Promise<VideoMetadata> {
  if (!VIDEO_ID_PATTERN.test(videoId)) return unavailable(videoId);
  // M4: oEmbed + up to 4 instances share one total budget.
  const deadline = operationDeadline(options, VIDEO_METADATA_TOTAL_TIMEOUT_MS);
  try {
    const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    try {
      const body = await getJson(
        `https://www.youtube.com/oembed?url=${watchUrl}&format=json`,
        attemptOptions(options, deadline, METADATA_ATTEMPT_CAP_MS),
      );
      const parsed = parseOembed(videoId, body);
      if (parsed) return parsed;
    } catch (error) {
      if (error instanceof DiscoveryError && (error.status === 401 || error.status === 404)) {
        return unavailable(videoId);
      }
      if (deadline.reason() === "parent") throw deadlineError(deadline);
      // Network/other: fall through to community instances while
      // budget remains.
    }
    let lastError: unknown = null;
    for (const instance of KEYLESS_INSTANCES.slice(0, 4)) {
      if (deadline.remainingMs() < 50) break;
      try {
        const scoped = attemptOptions(options, deadline, METADATA_ATTEMPT_CAP_MS);
        if (instance.family === "invidious") {
          const body = await getJson(
            `${instance.baseUrl}/api/v1/videos/${videoId}?fields=title,lengthSeconds,videoThumbnails`,
            scoped,
          );
          const parsed = parseInvidiousVideo(videoId, body);
          if (parsed) return parsed;
        } else {
          const body = await getJson(`${instance.baseUrl}/streams/${videoId}`, scoped);
          const parsed = parsePipedStreams(videoId, body);
          if (parsed) return parsed;
        }
      } catch (error) {
        if (deadline.reason() === "parent") throw deadlineError(deadline);
        lastError = error;
      }
    }
    if (deadline.expired() || deadline.remainingMs() < 50) throw deadlineError(deadline);
    throw lastError instanceof DiscoveryError
      ? lastError
      : new DiscoveryError("network", "Could not re-check video metadata keylessly.");
  } finally {
    deadline.dispose();
  }
}

/**
 * Official BYOK metadata for a batch (≤50 ids per call, 1 quota
 * unit). Ids the API does not return are reported unavailable.
 */
export async function fetchOfficialVideoMetadata(
  videoIds: readonly string[],
  options: DiscoveryCallOptions,
): Promise<Map<string, VideoMetadata>> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) throw new DiscoveryError("missing_key", "No YouTube API key configured.");
  const out = new Map<string, VideoMetadata>();
  const ids = [...new Set(videoIds.filter((id) => VIDEO_ID_PATTERN.test(id)))];
  // M4: sequential 50-id batches share one total budget. On
  // expiry the partial map is returned — ids absent from the map
  // were NOT checked (callers keep cached metadata for them);
  // only caller cancellation throws.
  const deadline = operationDeadline(options, OFFICIAL_METADATA_TOTAL_TIMEOUT_MS);
  try {
    for (let start = 0; start < ids.length; start += 50) {
      if (deadline.remainingMs() < 50) break;
      const batch = ids.slice(start, start + 50);
      const params = new URLSearchParams({
        part: "snippet,contentDetails",
        id: batch.join(","),
        key: apiKey,
      });
      let body: unknown;
      try {
        body = await getJson(
          `https://www.googleapis.com/youtube/v3/videos?${params}`,
          attemptOptions(options, deadline, 15_000),
        );
      } catch (error) {
        if (deadline.reason() === "parent") throw deadlineError(deadline);
        if (deadline.expired() && out.size > 0) break;
        throw error;
      }
      const parsed = parseOfficialVideos(body);
      for (const id of batch) out.set(id, parsed.get(id) ?? unavailable(id));
    }
    return out;
  } finally {
    deadline.dispose();
  }
}
