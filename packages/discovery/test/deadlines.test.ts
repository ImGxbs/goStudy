/**
 * Pre-APK M4: total deadlines + cancellation on every discovery
 * fetch path. Hanging sources must never chain into minutes of
 * waiting; partial results already obtained are kept; caller
 * cancellation always wins and stops further attempts.
 */
import { describe, expect, it } from "vitest";

import {
  clearExpandedBankCache,
  expandedBankProvider,
  fetchKeylessVideoMetadata,
  fetchOfficialVideoMetadata,
  keylessYoutubeProvider,
  probeVideoAvailability,
  youtubeProvider,
  type FetchLike,
} from "../src/index";

const hanging =
  (calls: string[]): FetchLike =>
  (url, init) => {
    calls.push(url);
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  };

const jsonResponse = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe("keyless YouTube total deadline", () => {
  it("stops the instance chain at the total budget with a typed timeout", async () => {
    const calls: string[] = [];
    const started = Date.now();
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 5 },
        { fetchFn: hanging(calls), totalTimeoutMs: 120 },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
    // InnerTube consumed the budget; no 30-instance death march.
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("keeps a valid-empty answer when the budget expires later", async () => {
    let first = true;
    const fetchFn: FetchLike = (url, init) => {
      if (first) {
        first = false;
        // InnerTube answers valid-but-empty.
        return Promise.resolve(jsonResponse(200, { contents: {} }));
      }
      return hanging([])(url, init);
    };
    await expect(
      keylessYoutubeProvider.searchLessons(
        { query: "xyzzy", locale: "pt-BR", count: 5 },
        { fetchFn, totalTimeoutMs: 120 },
      ),
    ).resolves.toMatchObject({ candidates: [] });
  });
});

describe("expanded bank total deadline", () => {
  it("times out typed instead of retrying past the budget", async () => {
    clearExpandedBankCache();
    const calls: string[] = [];
    await expect(
      expandedBankProvider.searchQuestions(
        { count: 5, bancas: ["fuvest"] },
        { fetchFn: hanging(calls), totalTimeoutMs: 120, sleep: async () => undefined },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("caller cancellation stops batches and surfaces cancelled", async () => {
    clearExpandedBankCache();
    const controller = new AbortController();
    const pending = expandedBankProvider.searchQuestions(
      { count: 5, bancas: ["fuvest"] },
      {
        fetchFn: hanging([]),
        signal: controller.signal,
        totalTimeoutMs: 60_000,
        sleep: async () => undefined,
      },
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("video metadata deadlines + probe", () => {
  it("probe: 200 available, 404 gone, network unknown (never throws)", async () => {
    await expect(
      probeVideoAvailability("abc123XYZ09", {
        fetchFn: async () =>
          jsonResponse(200, { title: "Aula", author_name: "Canal", thumbnail_url: "x" }),
      }),
    ).resolves.toMatchObject({ availability: "available" });
    await expect(
      probeVideoAvailability("abc123XYZ09", { fetchFn: async () => jsonResponse(404, {}) }),
    ).resolves.toMatchObject({ availability: "gone", metadata: null });
    await expect(
      probeVideoAvailability("abc123XYZ09", {
        fetchFn: async () => {
          throw new Error("offline");
        },
      }),
    ).resolves.toMatchObject({ availability: "unknown" });
  });

  it("probe: hanging oEmbed is unknown within the budget, not a hang", async () => {
    const started = Date.now();
    await expect(
      probeVideoAvailability("abc123XYZ09", {
        fetchFn: hanging([]),
        totalTimeoutMs: 100,
      }),
    ).resolves.toMatchObject({ availability: "unknown" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("keyless metadata chain respects the total budget", async () => {
    await expect(
      fetchKeylessVideoMetadata("abc123XYZ09", {
        fetchFn: hanging([]),
        totalTimeoutMs: 120,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("official metadata returns the partial map on budget expiry", async () => {
    let call = 0;
    const fetchFn: FetchLike = (url, init) => {
      call += 1;
      if (call === 1) {
        return Promise.resolve(
          jsonResponse(200, {
            items: [
              {
                id: "aaaaaaaaaaa",
                snippet: { title: "Aula A", thumbnails: {} },
                contentDetails: { duration: "PT10M" },
              },
            ],
          }),
        );
      }
      return hanging([])(url, init);
    };
    const ids = [
      "aaaaaaaaaaa",
      ...Array.from({ length: 60 }, (_, i) => `vid${String(i).padStart(8, "0")}`),
    ];
    const result = await fetchOfficialVideoMetadata(ids, {
      apiKey: "k",
      fetchFn,
      totalTimeoutMs: 150,
    });
    // First batch landed; the rest were never checked (absent,
    // not falsely marked unavailable).
    expect(result.get("aaaaaaaaaaa")?.available).toBe(true);
    expect(result.size).toBe(50);
  });
});

describe("official YouTube search total deadline", () => {
  it("keeps candidates when duration enrichment runs out of budget", async () => {
    const fetchFn: FetchLike = (url, init) => {
      if (url.includes("/videos?")) return hanging([])(url, init);
      return Promise.resolve(
        jsonResponse(200, {
          items: [
            {
              id: { videoId: "abc123XYZ09" },
              snippet: { title: "Aula", channelTitle: "Canal", thumbnails: {} },
            },
          ],
        }),
      );
    };
    const result = await youtubeProvider.searchLessons(
      { query: "funções", locale: "pt-BR", count: 5 },
      { apiKey: "k", fetchFn, totalTimeoutMs: 150 },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.durationSeconds).toBeNull();
  });
});
