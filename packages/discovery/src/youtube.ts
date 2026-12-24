/**
 * YouTube lesson discovery (decision D10 resolved): official YouTube
 * Data API v3 `search.list` with the user's own API key (BYOK, read
 * from secure storage by the app; never stored or logged here).
 *
 * Quota (verified Dec 2026, Google quota calculator): default
 * allocation is 100 `search.list` calls/day in its own bucket, plus
 * 10,000 units/day shared by other endpoints (`videos.list` = 1 unit
 * per call, used once per search to enrich durations). Quotas reset
 * at midnight Pacific Time. Each extra results page costs another
 * search call, so pagination is explicit ("load more"), never
 * automatic.
 *
 * Terms handling: only public metadata needed to organize the lesson
 * is returned (title, channel, thumbnail, duration, watch URL);
 * playback always opens on YouTube. Stored API metadata must be
 * refreshed or deleted within 30 calendar days per the YouTube API
 * Developer Policies — the app surfaces this in Settings and the
 * saved Lesson keeps the canonical URL/providerRef so it can be
 * re-fetched; see docs/DISCOVERY-NOTES.md.
 */
import { DiscoveryError } from "./errors";
import {
  asArray,
  asRecord,
  asString,
  attemptOptions,
  deadlineError,
  getJson,
  operationDeadline,
  type HttpErrorInfo,
} from "./http";
import {
  clampResultCount,
  MAX_LESSON_RESULTS,
  type DiscoveryCallOptions,
  type LessonCandidate,
  type LessonDiscoveryProvider,
  type LessonSearchRequest,
  type LessonSearchResult,
} from "./port";

export const YOUTUBE_PROVIDER_ID = "youtube";
export const YOUTUBE_ATTRIBUTION = "YouTube";

const API_BASE = "https://www.googleapis.com/youtube/v3";

/** Parse an ISO-8601 duration (PT1H2M3S) into seconds; null if absent. */
export function parseIso8601Duration(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value.trim());
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  const total =
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0);
  return total > 0 ? total : null;
}

/** Map YouTube error reasons onto typed codes (quota vs bad key). */
function mapYouTubeError(info: HttpErrorInfo): DiscoveryError | null {
  const error = asRecord(asRecord(info.body)?.error);
  const reasons = asArray(error?.errors)
    .map((entry) => asString(asRecord(entry)?.reason))
    .filter((reason): reason is string => reason !== null);
  if (
    reasons.some((reason) =>
      ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"].includes(reason),
    )
  ) {
    return new DiscoveryError("quota", "YouTube API quota exhausted for today.", {
      status: info.status,
      retryAfterSeconds: info.retryAfterSeconds,
    });
  }
  if (reasons.some((reason) => ["keyInvalid", "keyExpired", "ipRefererBlocked"].includes(reason))) {
    return new DiscoveryError("auth", "YouTube API key was rejected.", { status: info.status });
  }
  if (info.status === 403 && reasons.length === 0) {
    return new DiscoveryError("auth", "YouTube API key was rejected.", { status: info.status });
  }
  return null;
}

function requireKey(options: DiscoveryCallOptions): string {
  const key = options.apiKey?.trim();
  if (!key) {
    throw new DiscoveryError("missing_key", "No YouTube API key configured.");
  }
  return key;
}

function thumbnailUrl(snippet: Record<string, unknown>): string | null {
  const thumbnails = asRecord(snippet.thumbnails);
  for (const size of ["medium", "high", "default"]) {
    const url = asString(asRecord(thumbnails?.[size])?.url);
    if (url) return url;
  }
  return null;
}

async function searchLessons(
  request: LessonSearchRequest,
  options: DiscoveryCallOptions,
): Promise<LessonSearchResult> {
  const apiKey = requireKey(options);
  const query = request.query.trim();
  if (!query) {
    throw new DiscoveryError("invalid_request", "Search query is empty.");
  }
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    q: query,
    maxResults: String(clampResultCount(request.count, MAX_LESSON_RESULTS)),
    relevanceLanguage: request.locale === "pt-BR" ? "pt" : "en",
    safeSearch: "moderate",
    key: apiKey,
  });
  if (request.pageToken) params.set("pageToken", request.pageToken);
  // M4: search + duration enrichment share one total budget;
  // enrichment expiry keeps the candidates (partial kept).
  const deadline = operationDeadline(options, 45_000);
  try {
    return await searchWithinDeadline(request, options, deadline, apiKey, params);
  } finally {
    deadline.dispose();
  }
}

async function searchWithinDeadline(
  request: LessonSearchRequest,
  options: DiscoveryCallOptions,
  deadline: ReturnType<typeof operationDeadline>,
  apiKey: string,
  params: URLSearchParams,
): Promise<LessonSearchResult> {
  const body = asRecord(
    await getJson(
      `${API_BASE}/search?${params}`,
      attemptOptions(options, deadline, 30_000),
      mapYouTubeError,
    ),
  );
  if (!body || !Array.isArray(body.items)) {
    throw new DiscoveryError("invalid_response", "YouTube search response had no items list.");
  }

  const candidates: LessonCandidate[] = [];
  const seen = new Set<string>();
  for (const rawItem of body.items) {
    const item = asRecord(rawItem);
    const videoId = asString(asRecord(item?.id)?.videoId);
    const snippet = asRecord(item?.snippet);
    const title = snippet ? asString(snippet.title) : null;
    if (!videoId || !snippet || !title || seen.has(videoId)) continue;
    seen.add(videoId);
    candidates.push({
      providerId: YOUTUBE_PROVIDER_ID,
      externalId: videoId,
      title,
      description: asString(snippet.description)?.slice(0, 1000) ?? null,
      channelTitle: asString(snippet.channelTitle),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: thumbnailUrl(snippet),
      durationSeconds: null,
      publishedAt: asString(snippet.publishedAt),
      attribution: YOUTUBE_ATTRIBUTION,
    });
  }

  // Enrich durations with one videos.list call (1 unit from the
  // shared pool). Best-effort: a failure here must not lose the
  // search results the user already paid quota for — except
  // cancellation, which always propagates.
  if (candidates.length > 0) {
    try {
      const detailParams = new URLSearchParams({
        part: "contentDetails",
        id: candidates.map((candidate) => candidate.externalId).join(","),
        key: apiKey,
      });
      const detail = asRecord(
        await getJson(
          `${API_BASE}/videos?${detailParams}`,
          attemptOptions(options, deadline, 15_000),
          mapYouTubeError,
        ),
      );
      const durations = new Map<string, number | null>();
      for (const rawItem of asArray(detail?.items)) {
        const item = asRecord(rawItem);
        const id = asString(item?.id);
        if (id) {
          durations.set(id, parseIso8601Duration(asRecord(item?.contentDetails)?.duration));
        }
      }
      for (const candidate of candidates) {
        candidate.durationSeconds = durations.get(candidate.externalId) ?? null;
      }
    } catch (error) {
      // Cancellation propagates; budget expiry / provider failure
      // keeps the search candidates already paid for.
      if (deadline.reason() === "parent") throw deadlineError(deadline);
      if (error instanceof DiscoveryError && error.code === "cancelled") throw error;
    }
  }

  return {
    providerId: YOUTUBE_PROVIDER_ID,
    candidates,
    nextPageToken: asString(body.nextPageToken),
  };
}

async function testConnection(options: DiscoveryCallOptions): Promise<void> {
  // One minimal search proves key + API enablement. It consumes one
  // of the 100 daily search calls; Settings copy says so.
  await searchLessons({ query: "aula", locale: "pt-BR", count: 1 }, options);
}

export const youtubeProvider: LessonDiscoveryProvider = {
  id: YOUTUBE_PROVIDER_ID,
  displayNameKey: "discovery.providerYoutube",
  requiresApiKey: true,
  attribution: YOUTUBE_ATTRIBUTION,
  searchLessons,
  testConnection,
};
