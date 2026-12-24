import { describe, expect, it } from "vitest";

import {
  getLessonProvider,
  KEYLESS_INSTANCES,
  keylessYoutubeProvider,
  LESSON_PROVIDERS,
  parseKeylessPageToken,
  parseLengthText,
  type FetchLike,
} from "../src/index";

type Handler = (
  url: string,
  init: Parameters<FetchLike>[1],
) => { status: number; body: unknown; headers?: Record<string, string> };

function mockFetch(handler: Handler) {
  const calls: string[] = [];
  const inits: Parameters<FetchLike>[1][] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push(url);
    inits.push(init);
    const { status, body, headers = {} } = handler(url, init);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls, inits };
}

/** Instance-chain tests: InnerTube (tried first) is down. */
function mockInstanceFetch(handler: Handler) {
  return mockFetch((url, init) =>
    url.includes("youtubei/v1/search") ? { status: 500, body: {} } : handler(url, init),
  );
}

/* InnerTube fixture (trimmed from the live-verified shape) ---------- */

function videoRenderer(overrides: Record<string, unknown> = {}) {
  return {
    videoRenderer: {
      videoId: "abc123XYZ09",
      title: { runs: [{ text: "Funções do 1º grau" }, { text: " — aula completa" }] },
      longBylineText: { runs: [{ text: "Canal Matemática" }] },
      lengthText: { simpleText: "1:01:23" },
      publishedTimeText: { simpleText: "há 2 anos" },
      descriptionSnippet: { runs: [{ text: "Aprenda " }, { text: "funções afins." }] },
      thumbnail: {
        thumbnails: [{ url: "https://i.ytimg.com/vi/abc123XYZ09/hq720.jpg", width: 720 }],
      },
      ...overrides,
    },
  };
}

const innerTubeBody = {
  responseContext: {},
  contents: {
    twoColumnSearchResultsRenderer: {
      primaryContents: {
        sectionListRenderer: {
          contents: [
            {
              itemSectionRenderer: {
                contents: [
                  videoRenderer(),
                  // Shorts and channels are not lesson candidates.
                  {
                    reelItemRenderer: { videoId: "short123XY0", headline: { simpleText: "Short" } },
                  },
                  { channelRenderer: { channelId: "UC1", title: { simpleText: "Canal" } } },
                  videoRenderer({ title: { runs: [{ text: "Duplicado" }] } }),
                  videoRenderer({
                    videoId: "live123XYZ0",
                    title: { runs: [{ text: "Live de revisão" }] },
                    lengthText: undefined,
                    publishedTimeText: undefined,
                    descriptionSnippet: undefined,
                  }),
                  videoRenderer({
                    videoId: "geo123XYZ09",
                    title: { simpleText: "Geometria plana" },
                    longBylineText: { runs: [{ text: "Canal Geometria" }, { text: " • " }] },
                    lengthText: { simpleText: "12:34" },
                    descriptionSnippet: { runs: [{ text: "x".repeat(1500) }] },
                  }),
                ],
              },
            },
            {
              continuationItemRenderer: {
                continuationEndpoint: { continuationCommand: { token: "CONT-TOKEN-1" } },
              },
            },
          ],
        },
      },
    },
  },
};

const innerTubeContinuationBody = {
  onResponseReceivedCommands: [
    {
      appendContinuationItemsAction: {
        continuationItems: [
          {
            itemSectionRenderer: {
              contents: [
                videoRenderer({
                  videoId: "hist123XYZ0",
                  title: { runs: [{ text: "História do Brasil" }] },
                  lengthText: { simpleText: "0:45" },
                }),
              ],
            },
          },
        ],
      },
    },
  ],
};

describe("keyless youtube: InnerTube primary", () => {
  it("searches InnerTube first and maps videoRenderer entries", async () => {
    const { fetchFn, calls, inits } = mockFetch(() => ({ status: 200, body: innerTubeBody }));
    const result = await keylessYoutubeProvider.searchLessons(
      { query: "funções matemática", locale: "pt-BR", count: 10 },
      { fetchFn },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("https://www.youtube.com/youtubei/v1/search");
    expect(inits[0]?.method).toBe("POST");
    expect(inits[0]?.headers["content-type"]).toBe("application/json");
    expect(inits[0]?.headers["user-agent"]).toContain("Mozilla/5.0");
    const sent = JSON.parse(inits[0]?.body ?? "{}") as Record<string, unknown>;
    expect(sent.query).toBe("funções matemática");
    expect(sent.context).toEqual({
      client: { clientName: "WEB", clientVersion: "2.20241201.00.00", hl: "pt-BR", gl: "BR" },
    });
    expect(result.providerId).toBe("youtube-keyless");
    // Dedupe + shorts/channel skipped, document order preserved.
    expect(result.candidates.map((candidate) => candidate.externalId)).toEqual([
      "abc123XYZ09",
      "live123XYZ0",
      "geo123XYZ09",
    ]);
    expect(result.candidates[0]).toEqual({
      providerId: "youtube-keyless",
      externalId: "abc123XYZ09",
      title: "Funções do 1º grau — aula completa",
      description: "Aprenda funções afins.",
      channelTitle: "Canal Matemática",
      url: "https://www.youtube.com/watch?v=abc123XYZ09",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123XYZ09/hqdefault.jpg",
      durationSeconds: 3683,
      publishedAt: null, // Relative text only; never guessed into a date.
      attribution: "YouTube",
      viewCount: null,
      channelId: null,
      chapterTitles: [],
      verifiedChannel: false,
    });
    // Live entry: no lengthText/description.
    expect(result.candidates[1]).toMatchObject({ durationSeconds: null, description: null });
    expect(result.candidates[2]).toMatchObject({
      channelTitle: "Canal Geometria",
      durationSeconds: 754,
    });
    expect(result.candidates[2]?.description).toHaveLength(1000);
    expect(parseKeylessPageToken(result.nextPageToken)).toEqual({
      method: "innertube",
      baseUrl: null,
      page: "CONT-TOKEN-1",
      offset: 0,
    });
  });

  it("round-trips continuation: in-page offset, then continuation token", async () => {
    const { fetchFn, calls, inits } = mockFetch((_url, init) => {
      const sent = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
      return sent.continuation
        ? { status: 200, body: innerTubeContinuationBody }
        : { status: 200, body: innerTubeBody };
    });
    const first = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2 },
      { fetchFn },
    );
    expect(first.candidates).toHaveLength(2);
    expect(parseKeylessPageToken(first.nextPageToken)).toEqual({
      method: "innertube",
      baseUrl: null,
      page: null,
      offset: 2,
    });
    const second = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2, pageToken: first.nextPageToken },
      { fetchFn },
    );
    expect(second.candidates.map((candidate) => candidate.externalId)).toEqual(["geo123XYZ09"]);
    expect(parseKeylessPageToken(second.nextPageToken)).toEqual({
      method: "innertube",
      baseUrl: null,
      page: "CONT-TOKEN-1",
      offset: 0,
    });
    const third = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2, pageToken: second.nextPageToken },
      { fetchFn },
    );
    expect(third.candidates.map((candidate) => candidate.externalId)).toEqual(["hist123XYZ0"]);
    expect(third.candidates[0]?.durationSeconds).toBe(45);
    expect(third.nextPageToken).toBeNull();
    // Load-more never touched an instance; continuation sent as-is.
    expect(calls.every((url) => url.includes("youtubei/v1/search"))).toBe(true);
    const continuationSent = JSON.parse(inits[2]?.body ?? "{}") as Record<string, unknown>;
    expect(continuationSent.continuation).toBe("CONT-TOKEN-1");
    expect(continuationSent.query).toBeUndefined();
  });

  it("falls back to instances when InnerTube fails, is malformed, or is empty", async () => {
    const variants: Handler[] = [
      () => ({ status: 403, body: {} }),
      () => ({ status: 200, body: { error: { code: 400 } } }),
      () => ({ status: 200, body: { nope: true } }),
      () => ({
        status: 200,
        body: { contents: { sectionListRenderer: { contents: [] } } },
      }),
    ];
    for (const innerTube of variants) {
      const { fetchFn, calls } = mockFetch((url, init) =>
        url.includes("youtubei/v1/search")
          ? innerTube(url, init)
          : { status: 200, body: invidiousBody },
      );
      const result = await keylessYoutubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 5 },
        { fetchFn },
      );
      expect(calls[0]).toContain("youtubei/v1/search");
      expect(calls[1]).toContain("https://yt.chocolatemoo53.com/");
      expect(result.candidates[0]?.attribution).toBe("YouTube · yt.chocolatemoo53.com");
    }
  });

  it("InnerTube pagination failure is unavailable, never mixes sources", async () => {
    const { fetchFn, calls } = mockFetch((_url, init) => {
      const sent = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
      return sent.continuation ? { status: 500, body: {} } : { status: 200, body: innerTubeBody };
    });
    const first = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 10 },
      { fetchFn },
    );
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 10, pageToken: first.nextPageToken },
        { fetchFn },
      ),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(calls).toHaveLength(2);
    expect(calls.every((url) => url.includes("youtubei/v1/search"))).toBe(true);
  });

  it("parses lengthText clock labels", () => {
    expect(parseLengthText("1:01:23")).toBe(3683);
    expect(parseLengthText("12:34")).toBe(754);
    expect(parseLengthText("0:45")).toBe(45);
    expect(parseLengthText("AO VIVO")).toBeNull();
    expect(parseLengthText("1:99")).toBeNull();
    expect(parseLengthText(null)).toBeNull();
    expect(parseLengthText(undefined)).toBeNull();
  });
});

/* Community instance fallback --------------------------------------- */

const invidiousBody = [
  {
    type: "video",
    title: "Funções do 1º grau — aula completa",
    videoId: "abc123XYZ09",
    author: "Canal Matemática",
    lengthSeconds: 750,
    published: 1736496000, // 2025-01-10T08:00:00Z
    description: "Aprenda funções afins.",
    videoThumbnails: [
      { url: "https://yt.chocolatemoo53.com/vi/abc123XYZ09/mqdefault.jpg", width: 320 },
    ],
  },
  {
    type: "video",
    title: "Duplicado",
    videoId: "abc123XYZ09",
    author: "Outro",
    lengthSeconds: 10,
  },
  { type: "channel", title: "Canal", authorId: "UC1" },
  { type: "playlist", title: "Playlist", playlistId: "PL1" },
  {
    type: "video",
    title: "Live de revisão",
    videoId: "live123XYZ0",
    author: "Canal Matemática",
    lengthSeconds: -1,
    published: 0,
  },
  {
    type: "video",
    title: "Geometria plana",
    videoId: "geo123XYZ09",
    author: "Canal Geometria",
    lengthSeconds: 3600,
    description: "x".repeat(1500),
  },
];

const pipedBody = {
  nextpage: "NEXTPAGE-TOKEN-1",
  items: [
    {
      url: "/watch?v=abc123XYZ09",
      type: "stream",
      title: "Funções do 1º grau — aula completa",
      thumbnail: "https://pipedproxy.ducks.party/vi/abc123XYZ09/hqdefault.jpg",
      uploaderName: "Canal Matemática",
      shortDescription: "Aprenda funções afins.",
      duration: 750,
      uploaded: 1736496000000,
      isShort: false,
    },
    {
      url: "/watch?v=short123XY0",
      type: "stream",
      title: "Short",
      uploaderName: "Canal Matemática",
      duration: 30,
      uploaded: 1736496000000,
      isShort: true,
    },
    {
      url: "/watch?v=abc123XYZ09",
      type: "stream",
      title: "Duplicado",
      uploaderName: "Outro",
      duration: 10,
      uploaded: -1,
      isShort: false,
    },
    {
      url: "/watch?v=live123XYZ0",
      type: "stream",
      title: "Live de revisão",
      uploaderName: "Canal Matemática",
      duration: -1,
      uploaded: -1,
      isShort: false,
    },
  ],
};

describe("keyless youtube discovery", () => {
  it("is the default lesson provider and needs no key", () => {
    expect(LESSON_PROVIDERS[0]?.id).toBe("youtube-keyless");
    expect(LESSON_PROVIDERS[1]?.id).toBe("youtube");
    expect(keylessYoutubeProvider.requiresApiKey).toBe(false);
    expect(keylessYoutubeProvider.displayNameKey).toBe("discovery.providerYoutubeKeyless");
    expect(getLessonProvider("youtube-keyless")).toBe(keylessYoutubeProvider);
    // Proven-alive instances first, in the verified order.
    expect(KEYLESS_INSTANCES.slice(0, 3)).toEqual([
      { baseUrl: "https://yt.chocolatemoo53.com", family: "invidious" },
      { baseUrl: "https://pipedapi.ducks.party", family: "piped" },
      { baseUrl: "https://api.piped.private.coffee", family: "piped" },
    ]);
    expect(KEYLESS_INSTANCES.length).toBeGreaterThan(10);
  });

  it("maps Invidious results, dedupes, skips non-videos, clamps count", async () => {
    const { fetchFn, calls } = mockInstanceFetch(() => ({ status: 200, body: invidiousBody }));
    const result = await keylessYoutubeProvider.searchLessons(
      { query: "funções matemática", locale: "pt-BR", count: 2 },
      { fetchFn },
    );
    expect(calls).toHaveLength(2); // InnerTube (down), then Invidious.
    expect(calls[1]).toContain("https://yt.chocolatemoo53.com/api/v1/search?");
    expect(calls[1]).toContain("type=video");
    expect(calls[1]).toContain("page=1");
    expect(calls[1]).toContain("region=BR");
    expect(result.providerId).toBe("youtube-keyless");
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toEqual({
      providerId: "youtube-keyless",
      externalId: "abc123XYZ09",
      title: "Funções do 1º grau — aula completa",
      description: "Aprenda funções afins.",
      channelTitle: "Canal Matemática",
      url: "https://www.youtube.com/watch?v=abc123XYZ09",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123XYZ09/hqdefault.jpg",
      durationSeconds: 750,
      publishedAt: "2025-01-10T08:00:00.000Z",
      attribution: "YouTube · yt.chocolatemoo53.com",
      viewCount: null,
      channelId: null,
      chapterTitles: [],
      verifiedChannel: false,
    });
    // Live stream: duration/published unknown, not -1/epoch.
    expect(result.candidates[1]).toMatchObject({
      externalId: "live123XYZ0",
      durationSeconds: null,
      publishedAt: null,
      description: null,
    });
  });

  it("paginates within the same Invidious page, then to the next page", async () => {
    const { fetchFn, calls } = mockInstanceFetch((url) =>
      url.includes("page=2") ? { status: 200, body: [] } : { status: 200, body: invidiousBody },
    );
    const first = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2 },
      { fetchFn },
    );
    // Page holds 3 mapped candidates; count 2 leaves 1 for load-more.
    expect(parseKeylessPageToken(first.nextPageToken)).toEqual({
      method: "instance",
      baseUrl: "https://yt.chocolatemoo53.com",
      page: null,
      offset: 2,
    });
    const second = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2, pageToken: first.nextPageToken },
      { fetchFn },
    );
    expect(second.candidates.map((candidate) => candidate.externalId)).toEqual(["geo123XYZ09"]);
    expect(second.candidates[0]?.description).toHaveLength(1000);
    expect(parseKeylessPageToken(second.nextPageToken)).toEqual({
      method: "instance",
      baseUrl: "https://yt.chocolatemoo53.com",
      page: "2",
      offset: 0,
    });
    const third = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 2, pageToken: second.nextPageToken },
      { fetchFn },
    );
    expect(third.candidates).toEqual([]);
    expect(third.nextPageToken).toBeNull();
    // Every load-more call stuck to the serving instance.
    expect(calls.slice(1).every((url) => url.startsWith("https://yt.chocolatemoo53.com/"))).toBe(
      true,
    );
    expect(calls[3]).toContain("page=2");
  });

  it("falls back to Piped after Invidious failure and maps/skips shorts", async () => {
    const { fetchFn, calls } = mockInstanceFetch((url) =>
      url.includes("chocolatemoo53") ? { status: 403, body: {} } : { status: 200, body: pipedBody },
    );
    const result = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 10 },
      { fetchFn },
    );
    expect(calls).toHaveLength(3); // InnerTube, Invidious, Piped.
    expect(calls[2]).toContain("https://pipedapi.ducks.party/search?");
    expect(calls[2]).toContain("filter=videos");
    expect(result.candidates.map((candidate) => candidate.externalId)).toEqual([
      "abc123XYZ09",
      "live123XYZ0",
    ]);
    expect(result.candidates[0]).toMatchObject({
      channelTitle: "Canal Matemática",
      description: "Aprenda funções afins.",
      url: "https://www.youtube.com/watch?v=abc123XYZ09",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123XYZ09/hqdefault.jpg",
      durationSeconds: 750,
      publishedAt: "2025-01-10T08:00:00.000Z",
      attribution: "YouTube · pipedapi.ducks.party",
    });
    expect(result.candidates[1]).toMatchObject({ durationSeconds: null, publishedAt: null });
    expect(parseKeylessPageToken(result.nextPageToken)).toEqual({
      method: "instance",
      baseUrl: "https://pipedapi.ducks.party",
      page: "NEXTPAGE-TOKEN-1",
      offset: 0,
    });
  });

  it("round-trips the Piped nextpage token on the same instance only", async () => {
    const { fetchFn, calls } = mockInstanceFetch((url) => {
      if (url.includes("/nextpage/search")) {
        return {
          status: 200,
          body: {
            nextpage: null,
            items: [
              {
                url: "/watch?v=geo123XYZ09",
                type: "stream",
                title: "Geometria plana",
                uploaderName: "Canal Geometria",
                duration: 3600,
                uploaded: 1736496000000,
                isShort: false,
              },
            ],
          },
        };
      }
      return url.includes("chocolatemoo53")
        ? { status: 500, body: {} }
        : { status: 200, body: pipedBody };
    });
    const first = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 10 },
      { fetchFn },
    );
    const second = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 10, pageToken: first.nextPageToken },
      { fetchFn },
    );
    expect(second.candidates.map((candidate) => candidate.externalId)).toEqual(["geo123XYZ09"]);
    expect(second.nextPageToken).toBeNull();
    expect(calls).toHaveLength(4);
    expect(calls[3]).toContain("https://pipedapi.ducks.party/nextpage/search?");
    expect(calls[3]).toContain("nextpage=NEXTPAGE-TOKEN-1");
    expect(calls[3]).toContain("filter=videos");
  });

  it("tries the preferred instance first in the chain and reports success", async () => {
    const { fetchFn, calls } = mockInstanceFetch(() => ({ status: 200, body: pipedBody }));
    const successes: string[] = [];
    const result = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 5 },
      {
        fetchFn,
        preferredInstance: "https://api.piped.private.coffee/",
        onInstanceSuccess: (baseUrl) => successes.push(baseUrl),
      },
    );
    expect(calls).toHaveLength(2); // InnerTube (down), then preferred.
    expect(calls[1]).toContain("https://api.piped.private.coffee/search?");
    expect(successes).toEqual(["https://api.piped.private.coffee"]);
    expect(result.candidates[0]?.attribution).toBe("YouTube · api.piped.private.coffee");
  });

  it("ignores an unknown preferred instance and a malformed page token", async () => {
    const { fetchFn, calls } = mockInstanceFetch(() => ({ status: 200, body: invidiousBody }));
    await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "en-US", count: 5, pageToken: "not-json" },
      { fetchFn, preferredInstance: "https://example.com" },
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("https://yt.chocolatemoo53.com/");
    expect(calls[1]).toContain("region=US");
    expect(parseKeylessPageToken("not-json")).toBeNull();
    expect(parseKeylessPageToken(null)).toBeNull();
  });

  it("falls back past malformed responses from both families", async () => {
    const { fetchFn, calls } = mockInstanceFetch((url) => {
      if (url.includes("chocolatemoo53")) return { status: 200, body: { error: "blocked" } };
      if (url.includes("ducks.party")) return { status: 200, body: { nope: true } };
      return { status: 200, body: pipedBody };
    });
    const result = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 5 },
      { fetchFn },
    );
    expect(calls).toHaveLength(4);
    expect(calls[3]).toContain("https://api.piped.private.coffee/search?");
    expect(result.candidates.length).toBeGreaterThan(0);
  });

  it("continues past valid empty results and returns empty when all are empty", async () => {
    const emptyFor = (url: string) =>
      url.includes("/api/v1/search")
        ? { status: 200, body: [] }
        : { status: 200, body: { items: [], nextpage: null } };
    const recovering = mockInstanceFetch((url) =>
      url.includes("private.coffee") ? { status: 200, body: pipedBody } : emptyFor(url),
    );
    const recovered = await keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 5 },
      { fetchFn: recovering.fetchFn },
    );
    expect(recovering.calls).toHaveLength(4);
    expect(recovered.candidates.length).toBeGreaterThan(0);

    const allEmpty = mockInstanceFetch(emptyFor);
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "xyzzy inexistente", locale: "pt-BR", count: 5 },
        { fetchFn: allEmpty.fetchFn },
      ),
    ).resolves.toEqual({ providerId: "youtube-keyless", candidates: [], nextPageToken: null });
  });

  it("throws unavailable only when InnerTube and every instance fail", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 502, body: {} }));
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 5 },
        { fetchFn },
      ),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(calls).toHaveLength(KEYLESS_INSTANCES.length + 1);
    expect(calls[0]).toContain("youtubei/v1/search");
  });

  it("propagates cancellation immediately without trying more sources", async () => {
    const calls: string[] = [];
    const hanging: FetchLike = (url, init) => {
      calls.push(url);
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    };
    const controller = new AbortController();
    const pending = keylessYoutubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 5 },
      { fetchFn: hanging, signal: controller.signal },
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("youtubei/v1/search");

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 5 },
        { fetchFn: hanging, signal: preAborted.signal },
      ),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(calls).toHaveLength(1);
  });

  it("rejects an empty query without calling the network", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: innerTubeBody }));
    await expect(
      keylessYoutubeProvider.searchLessons({ query: "  ", locale: "pt-BR", count: 5 }, { fetchFn }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(calls).toHaveLength(0);
  });

  it("testConnection searches keyless and throws unavailable when all down", async () => {
    const up = mockFetch(() => ({ status: 200, body: innerTubeBody }));
    await expect(
      keylessYoutubeProvider.testConnection({ fetchFn: up.fetchFn }),
    ).resolves.toBeUndefined();
    expect(up.calls).toHaveLength(1);
    expect(JSON.parse(up.inits[0]?.body ?? "{}").query).toBe("aula");

    const down = mockFetch(() => ({ status: 503, body: {} }));
    await expect(
      keylessYoutubeProvider.testConnection({ fetchFn: down.fetchFn }),
    ).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});
