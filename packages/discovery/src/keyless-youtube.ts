/**
 * Keyless YouTube lesson discovery (default provider): no key, no
 * account, no server of ours. The BYOK official-API provider
 * (./youtube.ts) stays available as an optional alternative.
 *
 * Methods, in order:
 * 1. InnerTube — the JSON endpoint YouTube's own web client uses
 *    (POST youtubei/v1/search with a WEB client context). Primary
 *    because it needs no third-party instance. This is an original,
 *    clean-room implementation written from the observed public
 *    request/response shape; no third-party (GPL or otherwise) code
 *    was copied. It is not the official Data API and must not be
 *    presented as such — UI copy owns source labeling.
 * 2. Public community instances of Invidious / Piped — alternative
 *    frontends exposing a JSON search API. Instances come and go
 *    (rate limits, blocks, downtime), so search walks an ordered
 *    list until one answers: the app's cached last-good instance
 *    first (DiscoveryCallOptions.preferredInstance /
 *    onInstanceSuccess), then KEYLESS_INSTANCES in order.
 *
 * A fresh search tries InnerTube, then the instance chain, until a
 * method answers with usable results. Valid-but-empty answers also
 * fall through to the next method; only when every method fails
 * does search throw `unavailable`, and if at least one answered
 * empty the result is an empty list (UI: "no results"), not an
 * error. Load-more never mixes sources: the page token encodes the
 * method (and instance) that served the previous page, and a
 * pagination failure is `unavailable` rather than silently
 * restarting on another source.
 *
 * Shapes (live-verified 2026-12-21, query "aula matematica"):
 * - InnerTube: POST https://www.youtube.com/youtubei/v1/search
 *   { context: { client: { clientName: "WEB", clientVersion, hl,
 *   gl } }, query } -> deeply nested contents holding
 *   videoRenderer { videoId, title: { runs }, longBylineText:
 *   { runs }, lengthText: { simpleText: "1:01:23" },
 *   publishedTimeText: { simpleText } (relative, e.g. "há 2 anos"),
 *   descriptionSnippet: { runs }, thumbnail } entries plus a
 *   continuationItemRenderer whose
 *   continuationEndpoint.continuationCommand.token paginates via
 *   the same endpoint with { context, continuation: token }.
 * - Invidious: GET {base}/api/v1/search?q&type=video&page&region
 *   -> [{ type: "video", title, videoId, author, lengthSeconds?,
 *         published? (unix seconds), description?, ... }]
 * - Piped: GET {base}/search?q&filter=videos
 *   -> { items: [{ url: "/watch?v=ID", type: "stream", title,
 *        uploaderName, shortDescription, duration, uploaded (ms),
 *        isShort }], nextpage }; next page via
 *        GET {base}/nextpage/search?nextpage&q&filter=videos.
 *   First three instances were live-verified 2026-12-21; the rest
 *   come from the official public Invidious / Piped instance lists
 *   and are kept as fallback even when unreachable on a given day.
 *
 * Candidates always point at the canonical YouTube watch URL and
 * the canonical i.ytimg.com thumbnail, so saved lessons never depend
 * on the method/instance that happened to answer. Playback opens on
 * YouTube; nothing is downloaded or proxied through us.
 */
import { DiscoveryError } from "./errors";
import {
  asNumber,
  asRecord,
  asString,
  attemptOptions,
  deadlineError,
  getJson,
  operationDeadline,
  postJson,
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

export const KEYLESS_YOUTUBE_PROVIDER_ID = "youtube-keyless";
export const KEYLESS_YOUTUBE_ATTRIBUTION = "YouTube (via comunidade)";

export type KeylessInstanceFamily = "invidious" | "piped";

export interface KeylessInstance {
  baseUrl: string;
  family: KeylessInstanceFamily;
}

/**
 * Ordered instance fallback list (after InnerTube): proven-alive
 * first (2026-12-21), then other known public instances from the
 * official Invidious / Piped lists, alternating families so one
 * family's outage does not stall search.
 */
export const KEYLESS_INSTANCES: readonly KeylessInstance[] = [
  // Live-verified 2026-12-21.
  { baseUrl: "https://yt.chocolatemoo53.com", family: "invidious" },
  { baseUrl: "https://pipedapi.ducks.party", family: "piped" },
  { baseUrl: "https://api.piped.private.coffee", family: "piped" },
  // Fallback: official public instance lists (may be down/blocked).
  { baseUrl: "https://inv.nadeko.net", family: "invidious" },
  { baseUrl: "https://pipedapi.kavin.rocks", family: "piped" },
  { baseUrl: "https://invidious.nerdvpn.de", family: "invidious" },
  { baseUrl: "https://pipedapi.adminforge.de", family: "piped" },
  { baseUrl: "https://invidious.tiekoetter.com", family: "invidious" },
  { baseUrl: "https://pipedapi.drgns.space", family: "piped" },
  { baseUrl: "https://yewtu.be", family: "invidious" },
  { baseUrl: "https://pipedapi.leptons.xyz", family: "piped" },
  { baseUrl: "https://invidious.privacyredirect.com", family: "invidious" },
  { baseUrl: "https://piped-api.privacy.com.de", family: "piped" },
  { baseUrl: "https://invidious.perennialte.ch", family: "invidious" },
  { baseUrl: "https://api.piped.yt", family: "piped" },
  { baseUrl: "https://invidious.f5.si", family: "invidious" },
  { baseUrl: "https://pipedapi.owo.si", family: "piped" },
  { baseUrl: "https://invidious.0011.lt", family: "invidious" },
  { baseUrl: "https://pipedapi.nosebs.ru", family: "piped" },
  { baseUrl: "https://invidious.priv.au", family: "invidious" },
  { baseUrl: "https://pipedapi-libre.kavin.rocks", family: "piped" },
  { baseUrl: "https://invidious.protokolla.fi", family: "invidious" },
  { baseUrl: "https://pipedapi.reallyaweso.me", family: "piped" },
  { baseUrl: "https://invidious.jing.rocks", family: "invidious" },
  { baseUrl: "https://pipedapi.darkness.services", family: "piped" },
  { baseUrl: "https://invidious.privacydev.net", family: "invidious" },
  { baseUrl: "https://piped-api.garudalinux.org", family: "piped" },
  { baseUrl: "https://invidious.vern.cc", family: "invidious" },
  { baseUrl: "https://invidious.lunar.icu", family: "invidious" },
  { baseUrl: "https://invidious.flokinet.to", family: "invidious" },
];

/** Per-attempt ceiling so a hanging source cannot stall fallback. */
const MAX_ATTEMPT_TIMEOUT_MS = 15_000;
/**
 * M4 total budget for one search across InnerTube + every
 * community instance. Without it, 31 hanging sources × 15s could
 * stall search for ~8 minutes on mobile data. Attempts shrink as
 * the budget drains; expiry is an honest typed timeout (or the
 * valid-empty result a source already gave).
 */
export const KEYLESS_SEARCH_TOTAL_TIMEOUT_MS = 60_000;
/** Never start an attempt that cannot plausibly answer. */
const MIN_ATTEMPT_BUDGET_MS = 50;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{6,20}$/;

/* Pagination token --------------------------------------------------- */

export type KeylessMethod = "innertube" | "instance";

/**
 * Opaque load-more token: JSON { m, b, p, o } where `m` is the
 * method that served the previous page (pagination never mixes
 * sources), `b` is the instance base URL for `instance` (Piped
 * nextpage tokens are instance-specific; null for InnerTube), `p`
 * is the page param (InnerTube continuation token / Invidious page
 * number as string / Piped nextpage string; null re-reads the
 * first page), and `o` is the offset within that page (source
 * pages hold ~13-20 items; when the caller asked for fewer, the
 * next chunk re-reads the same page instead of skipping items).
 */
export interface KeylessPageToken {
  method: KeylessMethod;
  baseUrl: string | null;
  page: string | null;
  offset: number;
}

export function encodeKeylessPageToken(token: KeylessPageToken): string {
  return JSON.stringify({ m: token.method, b: token.baseUrl, p: token.page, o: token.offset });
}

/** Parse a token; null when malformed or not a known instance. */
export function parseKeylessPageToken(raw: string | null | undefined): KeylessPageToken | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  if (!record) return null;
  const page = typeof record.p === "string" && record.p ? record.p : null;
  const offsetRaw = asNumber(record.o);
  const offset = offsetRaw !== null && offsetRaw > 0 ? Math.trunc(offsetRaw) : 0;
  if (record.m === "innertube") {
    return { method: "innertube", baseUrl: null, page, offset };
  }
  // Instance tokens (including pre-InnerTube tokens without `m`).
  const baseUrl = normalizeBaseUrl(asString(record.b));
  if (!baseUrl) return null;
  if (!KEYLESS_INSTANCES.some((instance) => instance.baseUrl === baseUrl)) return null;
  return { method: "instance", baseUrl, page, offset };
}

function normalizeBaseUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed || null;
}

function instanceHost(instance: KeylessInstance): string {
  try {
    return new URL(instance.baseUrl).host;
  } catch {
    return instance.baseUrl;
  }
}

/* Candidate mapping -------------------------------------------------- */

interface CandidateFields {
  videoId: string;
  title: string;
  description: string | null;
  channelTitle: string | null;
  durationSeconds: number | null;
  publishedAt: string | null;
  viewCount?: number | null;
  channelId?: string | null;
  chapterTitles?: string[];
  verifiedChannel?: boolean;
}

function toCandidate(attribution: string, fields: CandidateFields): LessonCandidate {
  return {
    providerId: KEYLESS_YOUTUBE_PROVIDER_ID,
    externalId: fields.videoId,
    title: fields.title,
    description: fields.description?.slice(0, 1000) ?? null,
    channelTitle: fields.channelTitle,
    url: `https://www.youtube.com/watch?v=${fields.videoId}`,
    // Canonical thumbnail: independent of the answering source.
    thumbnailUrl: `https://i.ytimg.com/vi/${fields.videoId}/hqdefault.jpg`,
    durationSeconds: fields.durationSeconds,
    publishedAt: fields.publishedAt,
    viewCount: fields.viewCount ?? null,
    channelId: fields.channelId ?? null,
    chapterTitles: fields.chapterTitles ?? [],
    verifiedChannel: fields.verifiedChannel ?? false,
    attribution,
  };
}

function durationOrNull(value: unknown): number | null {
  const seconds = asNumber(value);
  // Live streams report -1 (Piped) / 0 or negative; unknown = null.
  return seconds !== null && seconds > 0 ? Math.trunc(seconds) : null;
}

function isoOrNull(epochMs: number | null): string | null {
  if (epochMs === null || epochMs <= 0) return null;
  const date = new Date(epochMs);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

interface SourcePage {
  /** All mapped, deduped candidates of the fetched page. */
  candidates: LessonCandidate[];
  /** Page param for the following page, when the source has one. */
  nextPage: string | null;
}

/* InnerTube (primary) ------------------------------------------------ */

const INNERTUBE_SEARCH_URL = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";
const INNERTUBE_CLIENT_VERSION = "2.20241201.00.00";
/** Browser UA matching the WEB client context (live-verified). */
const INNERTUBE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/** Walk caps: the real response is ~680KB of deeply nested JSON. */
const MAX_WALK_NODES = 250_000;
const MAX_WALK_DEPTH = 64;
const MAX_PAGE_CANDIDATES = 100;

/** Parse a clock label ("1:01:23" / "12:34") into seconds; else null. */
export function parseLengthText(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  if (!match) return null;
  const [, first, second, third] = match;
  const total =
    third !== undefined
      ? Number(first) * 3600 + Number(second) * 60 + Number(third)
      : Number(first) * 60 + Number(second);
  return total > 0 ? total : null;
}

/** Join a { runs: [{ text }] } / { simpleText } text node. */
function runsText(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  const simple = asString(record.simpleText);
  if (simple) return simple;
  if (!Array.isArray(record.runs)) return null;
  const joined = record.runs
    .map((run) => {
      const text = asRecord(run)?.text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
  return joined || null;
}

/** First run only (bylines: later runs are separators/metadata). */
function firstRunText(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  if (Array.isArray(record.runs)) {
    for (const run of record.runs) {
      const text = asString(asRecord(run)?.text);
      if (text) return text;
    }
    return null;
  }
  return asString(record.simpleText);
}

/** Parse pt-BR/en view counts ("1.687.228 visualizações"). */
export function parseViewCount(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = value.replace(/\u00a0/g, " ").match(/([\d][\d.,]*)/);
  if (!match?.[1]) return null;
  const digits = match[1].replace(/[.,]/g, "");
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function channelBrowseId(renderer: Record<string, unknown>): string | null {
  for (const key of ["longBylineText", "ownerText", "shortBylineText"]) {
    const runs = asRecord(renderer[key])?.runs;
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      const endpoint = asRecord(asRecord(run)?.navigationEndpoint);
      const browse = asRecord(endpoint?.browseEndpoint);
      const id = asString(browse?.browseId) ?? asString(browse?.canonicalBaseUrl);
      if (id) return id;
    }
  }
  return null;
}

function chapterTitles(renderer: Record<string, unknown>): string[] {
  const expandable = asRecord(asRecord(renderer.expandableMetadata)?.expandableMetadataRenderer);
  if (!expandable) return [];
  const header = asRecord(expandable.header);
  const label = runsText(header?.collapsedLabel) ?? "";
  // The same slot also carries AI summaries; only chapters count.
  if (!/cap[ií]tulo/i.test(label)) return [];
  const content = asRecord(expandable.expandedContent);
  const cards = asRecord(content?.horizontalCardListRenderer)?.cards;
  if (!Array.isArray(cards)) return [];
  const titles: string[] = [];
  for (const card of cards) {
    const item = asRecord(asRecord(card)?.macroMarkersListItemRenderer);
    const title = runsText(item?.title);
    if (title) titles.push(title);
  }
  return titles;
}

function descriptionSnippet(renderer: Record<string, unknown>): string | null {
  const direct = runsText(renderer.descriptionSnippet);
  if (direct) return direct;
  const snippets = renderer.detailedMetadataSnippets;
  if (Array.isArray(snippets)) {
    for (const snippet of snippets) {
      const text = runsText(asRecord(snippet)?.snippetText);
      if (text) return text;
    }
  }
  return null;
}

function mapVideoRenderer(renderer: Record<string, unknown>): CandidateFields | null {
  const videoId = asString(renderer.videoId);
  const title = runsText(renderer.title);
  if (!videoId || !VIDEO_ID_PATTERN.test(videoId) || !title) return null;
  const ownerBadges = renderer.ownerBadges;
  return {
    videoId,
    title,
    description: descriptionSnippet(renderer),
    channelTitle:
      firstRunText(renderer.longBylineText) ??
      firstRunText(renderer.ownerText) ??
      firstRunText(renderer.shortBylineText),
    durationSeconds: parseLengthText(asRecord(renderer.lengthText)?.simpleText),
    publishedAt: null,
    viewCount: parseViewCount(asRecord(renderer.viewCountText)?.simpleText),
    channelId: channelBrowseId(renderer),
    chapterTitles: chapterTitles(renderer),
    verifiedChannel:
      Array.isArray(ownerBadges) &&
      ownerBadges.some((badge) => JSON.stringify(badge).includes("BADGE_STYLE_TYPE_VERIFIED")),
  };
}

function continuationToken(renderer: Record<string, unknown>): string | null {
  const endpoint = asRecord(renderer.continuationEndpoint);
  const command = asRecord(endpoint?.continuationCommand);
  return asString(command?.token);
}

/**
 * Extract video candidates + continuation token from an InnerTube
 * search response by walking the nested renderer tree (iterative,
 * document order, capped). Shorts/channel/playlist renderers are
 * ignored — only videoRenderer entries become candidates.
 */
function mapInnerTubePage(body: unknown): SourcePage {
  const record = asRecord(body);
  if (
    !record ||
    record.error !== undefined ||
    (record.contents === undefined &&
      record.onResponseReceivedCommands === undefined &&
      record.onResponseReceivedActions === undefined)
  ) {
    throw new DiscoveryError("invalid_response", "InnerTube search response had no contents.");
  }
  const candidates: LessonCandidate[] = [];
  const seen = new Set<string>();
  let nextPage: string | null = null;

  const stack: { value: unknown; depth: number }[] = [{ value: record, depth: 0 }];
  let visited = 0;
  while (stack.length > 0 && visited < MAX_WALK_NODES) {
    const entry = stack.pop() as { value: unknown; depth: number };
    visited += 1;
    if (entry.depth > MAX_WALK_DEPTH) continue;
    if (Array.isArray(entry.value)) {
      for (let index = entry.value.length - 1; index >= 0; index -= 1) {
        stack.push({ value: entry.value[index], depth: entry.depth + 1 });
      }
      continue;
    }
    const node = asRecord(entry.value);
    if (!node) continue;
    const video = asRecord(node.videoRenderer);
    if (video) {
      const fields = mapVideoRenderer(video);
      if (fields && !seen.has(fields.videoId) && candidates.length < MAX_PAGE_CANDIDATES) {
        seen.add(fields.videoId);
        candidates.push(toCandidate("YouTube", fields));
      }
      continue; // Never descend into a video entry.
    }
    const continuation = asRecord(node.continuationItemRenderer);
    if (continuation) {
      nextPage = nextPage ?? continuationToken(continuation);
      continue;
    }
    const values = Object.values(node);
    for (let index = values.length - 1; index >= 0; index -= 1) {
      stack.push({ value: values[index], depth: entry.depth + 1 });
    }
  }
  return { candidates, nextPage };
}

async function fetchInnerTubePage(
  request: LessonSearchRequest,
  page: string | null,
  options: DiscoveryCallOptions,
): Promise<SourcePage> {
  const context = {
    client: {
      clientName: "WEB",
      clientVersion: INNERTUBE_CLIENT_VERSION,
      hl: request.locale === "pt-BR" ? "pt-BR" : "en",
      gl: request.locale === "pt-BR" ? "BR" : "US",
    },
  };
  const body =
    page === null ? { context, query: request.query.trim() } : { context, continuation: page };
  const response = await postJson(INNERTUBE_SEARCH_URL, body, options, {
    "user-agent": INNERTUBE_USER_AGENT,
  });
  return mapInnerTubePage(response);
}

/* Community instances (fallback) ------------------------------------- */

function mapInvidiousPage(instance: KeylessInstance, body: unknown, page: number): SourcePage {
  if (!Array.isArray(body)) {
    throw new DiscoveryError("invalid_response", "Invidious search response was not a list.");
  }
  const attribution = `YouTube · ${instanceHost(instance)}`;
  const candidates: LessonCandidate[] = [];
  const seen = new Set<string>();
  for (const rawItem of body) {
    const item = asRecord(rawItem);
    if (!item) continue;
    const type = asString(item.type);
    if (type !== null && type !== "video") continue;
    const videoId = asString(item.videoId);
    const title = asString(item.title);
    if (!videoId || !VIDEO_ID_PATTERN.test(videoId) || !title || seen.has(videoId)) continue;
    seen.add(videoId);
    const publishedSeconds = asNumber(item.published);
    candidates.push(
      toCandidate(attribution, {
        videoId,
        title,
        description: asString(item.description),
        channelTitle: asString(item.author),
        durationSeconds: durationOrNull(item.lengthSeconds),
        publishedAt: isoOrNull(publishedSeconds === null ? null : publishedSeconds * 1000),
        viewCount: asNumber(item.viewCount),
        channelId: asString(item.authorId),
      }),
    );
  }
  // Invidious has no end-of-results marker; an empty page ends it.
  return { candidates, nextPage: body.length > 0 ? String(page + 1) : null };
}

function pipedVideoId(item: Record<string, unknown>): string | null {
  const url = asString(item.url);
  if (!url) return null;
  const match = /[?&]v=([A-Za-z0-9_-]+)/.exec(url);
  const videoId = match?.[1] ?? null;
  return videoId && VIDEO_ID_PATTERN.test(videoId) ? videoId : null;
}

function mapPipedPage(instance: KeylessInstance, body: unknown): SourcePage {
  const record = asRecord(body);
  if (!record || !Array.isArray(record.items)) {
    throw new DiscoveryError("invalid_response", "Piped search response had no items list.");
  }
  const attribution = `YouTube · ${instanceHost(instance)}`;
  const candidates: LessonCandidate[] = [];
  const seen = new Set<string>();
  for (const rawItem of record.items) {
    const item = asRecord(rawItem);
    if (!item || item.isShort === true) continue;
    const type = asString(item.type);
    if (type !== null && type !== "stream") continue;
    const videoId = pipedVideoId(item);
    const title = asString(item.title);
    if (!videoId || !title || seen.has(videoId)) continue;
    seen.add(videoId);
    candidates.push(
      toCandidate(attribution, {
        videoId,
        title,
        description: asString(item.shortDescription),
        channelTitle: asString(item.uploaderName),
        durationSeconds: durationOrNull(item.duration),
        publishedAt: isoOrNull(asNumber(item.uploaded)),
        viewCount: asNumber(item.views),
        channelId: asString(item.uploaderUrl),
        verifiedChannel: item.uploaderVerified === true,
      }),
    );
  }
  return { candidates, nextPage: asString(record.nextpage) };
}

async function fetchInstancePage(
  instance: KeylessInstance,
  request: LessonSearchRequest,
  page: string | null,
  options: DiscoveryCallOptions,
): Promise<SourcePage> {
  const query = request.query.trim();
  const callOptions: DiscoveryCallOptions = options;
  if (instance.family === "invidious") {
    const pageNumber = page !== null && /^\d+$/.test(page) ? Math.max(1, Number(page)) : 1;
    const params = new URLSearchParams({
      q: query,
      type: "video",
      page: String(pageNumber),
      region: request.locale === "pt-BR" ? "BR" : "US",
    });
    const body = await getJson(`${instance.baseUrl}/api/v1/search?${params}`, callOptions);
    return mapInvidiousPage(instance, body, pageNumber);
  }
  if (page === null) {
    const params = new URLSearchParams({ q: query, filter: "videos" });
    const body = await getJson(`${instance.baseUrl}/search?${params}`, callOptions);
    return mapPipedPage(instance, body);
  }
  const params = new URLSearchParams({ nextpage: page, q: query, filter: "videos" });
  const body = await getJson(`${instance.baseUrl}/nextpage/search?${params}`, callOptions);
  return mapPipedPage(instance, body);
}

/* Search ------------------------------------------------------------- */

function orderedInstances(options: DiscoveryCallOptions): KeylessInstance[] {
  const preferred = normalizeBaseUrl(options.preferredInstance);
  if (!preferred) return [...KEYLESS_INSTANCES];
  const match = KEYLESS_INSTANCES.find((instance) => instance.baseUrl === preferred);
  if (!match) return [...KEYLESS_INSTANCES];
  return [match, ...KEYLESS_INSTANCES.filter((instance) => instance !== match)];
}

function isCancelled(error: unknown): boolean {
  return error instanceof DiscoveryError && error.code === "cancelled";
}

interface Attempt {
  fetchPage: (options: DiscoveryCallOptions) => Promise<SourcePage>;
  /** Page param used for this fetch (null = first page). */
  page: string | null;
  offset: number;
  makeToken: (page: string | null, offset: number) => string;
  onSuccess?: (() => void) | undefined;
}

function innerTubeAttempt(
  request: LessonSearchRequest,
  options: DiscoveryCallOptions,
  page: string | null,
  offset: number,
): Attempt {
  return {
    fetchPage: (scoped) => fetchInnerTubePage(request, page, scoped),
    page,
    offset,
    makeToken: (nextPage, nextOffset) =>
      encodeKeylessPageToken({
        method: "innertube",
        baseUrl: null,
        page: nextPage,
        offset: nextOffset,
      }),
  };
}

function instanceAttempt(
  instance: KeylessInstance,
  request: LessonSearchRequest,
  options: DiscoveryCallOptions,
  page: string | null,
  offset: number,
): Attempt {
  return {
    fetchPage: (scoped) => fetchInstancePage(instance, request, page, scoped),
    page,
    offset,
    makeToken: (nextPage, nextOffset) =>
      encodeKeylessPageToken({
        method: "instance",
        baseUrl: instance.baseUrl,
        page: nextPage,
        offset: nextOffset,
      }),
    onSuccess: () => options.onInstanceSuccess?.(instance.baseUrl),
  };
}

async function searchLessons(
  request: LessonSearchRequest,
  options: DiscoveryCallOptions,
): Promise<LessonSearchResult> {
  if (!request.query.trim()) {
    throw new DiscoveryError("invalid_request", "Search query is empty.");
  }
  if (options.signal?.aborted) {
    throw new DiscoveryError("cancelled", "Search cancelled by the user.");
  }
  const count = clampResultCount(request.count, MAX_LESSON_RESULTS);
  const pageToken = parseKeylessPageToken(request.pageToken);

  // Load-more sticks to the method/instance that served the previous
  // page (its token means nothing elsewhere) and never mixes
  // sources. A fresh search tries InnerTube first, then the
  // instance chain with the cached last-good instance first.
  let attempts: Attempt[];
  if (pageToken?.method === "innertube") {
    attempts = [innerTubeAttempt(request, options, pageToken.page, pageToken.offset)];
  } else if (pageToken?.method === "instance") {
    const instance = KEYLESS_INSTANCES.find(
      (entry) => entry.baseUrl === pageToken.baseUrl,
    ) as KeylessInstance;
    attempts = [instanceAttempt(instance, request, options, pageToken.page, pageToken.offset)];
  } else {
    attempts = [
      innerTubeAttempt(request, options, null, 0),
      ...orderedInstances(options).map((instance) =>
        instanceAttempt(instance, request, options, null, 0),
      ),
    ];
  }

  // M4: one total budget across the whole fallback chain. Each
  // attempt gets min(15s, remaining); a hanging InnerTube can no
  // longer be followed by 30 more 15s hangs.
  const deadline = operationDeadline(options, KEYLESS_SEARCH_TOTAL_TIMEOUT_MS);
  try {
    let sawValidEmpty = false;
    for (const attempt of attempts) {
      if (deadline.reason() === "parent") throw deadlineError(deadline);
      if (deadline.remainingMs() < MIN_ATTEMPT_BUDGET_MS) break;
      let page: SourcePage;
      try {
        page = await attempt.fetchPage(attemptOptions(options, deadline, MAX_ATTEMPT_TIMEOUT_MS));
      } catch (error) {
        if (deadline.signal.aborted) {
          // Parent cancel always propagates; budget expiry keeps a
          // valid-empty answer a source already gave (partial kept).
          if (deadline.reason() === "parent") throw deadlineError(deadline);
          break;
        }
        if (isCancelled(error)) throw error;
        continue; // Blocked/dead/malformed source: try the next one.
      }
      const chunk = page.candidates.slice(attempt.offset, attempt.offset + count);
      if (chunk.length === 0) {
        // Valid but empty (or page exhausted): another source may
        // still have results; if none does, this is "no results".
        sawValidEmpty = true;
        continue;
      }
      attempt.onSuccess?.();
      const consumed = attempt.offset + chunk.length;
      const nextPageToken =
        consumed < page.candidates.length
          ? attempt.makeToken(attempt.page, consumed)
          : page.nextPage !== null
            ? attempt.makeToken(page.nextPage, 0)
            : null;
      return { providerId: KEYLESS_YOUTUBE_PROVIDER_ID, candidates: chunk, nextPageToken };
    }

    if (sawValidEmpty) {
      return { providerId: KEYLESS_YOUTUBE_PROVIDER_ID, candidates: [], nextPageToken: null };
    }
    if (deadline.expired() || deadline.remainingMs() < MIN_ATTEMPT_BUDGET_MS) {
      throw deadlineError(deadline);
    }
    throw new DiscoveryError(
      "unavailable",
      "YouTube search is unavailable right now. Check the connection and try again later.",
    );
  } finally {
    deadline.dispose();
  }
}

async function testConnection(options: DiscoveryCallOptions): Promise<void> {
  // Keyless: proves InnerTube or at least one community instance
  // answers. A valid empty answer still proves connectivity;
  // everything down throws typed.
  await searchLessons({ query: "aula", locale: "pt-BR", count: 1 }, options);
}

export const keylessYoutubeProvider: LessonDiscoveryProvider = {
  id: KEYLESS_YOUTUBE_PROVIDER_ID,
  displayNameKey: "discovery.providerYoutubeKeyless",
  requiresApiKey: false,
  attribution: KEYLESS_YOUTUBE_ATTRIBUTION,
  searchLessons,
  testConnection,
};
