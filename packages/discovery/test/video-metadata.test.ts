import { describe, expect, it } from "vitest";

import {
  fetchKeylessVideoMetadata,
  fetchOfficialVideoMetadata,
  parseInvidiousVideo,
  parseOembed,
  parseOfficialVideos,
  parsePipedStreams,
  type FetchLike,
} from "../src/index";

type Handler = (url: string) => { status: number; body: unknown };

function mockFetch(handler: Handler) {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls.push(url);
    const { status, body } = handler(url);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

describe("R2.19 video metadata parsers", () => {
  it("parses oEmbed, Invidious, Piped and official shapes", () => {
    expect(
      parseOembed("abc123XYZ_-", { title: "Aula", thumbnail_url: "https://i.ytimg.com/x.jpg" }),
    ).toEqual({
      videoId: "abc123XYZ_-",
      available: true,
      title: "Aula",
      durationSeconds: null,
      thumbnailUrl: "https://i.ytimg.com/x.jpg",
    });
    expect(
      parseInvidiousVideo("abc123XYZ_-", {
        title: "Aula",
        lengthSeconds: 754,
        videoThumbnails: [{ url: "https://img/1.jpg" }],
      })?.durationSeconds,
    ).toBe(754);
    expect(
      parsePipedStreams("abc123XYZ_-", { title: "Aula", duration: 61, thumbnailUrl: "t" })
        ?.durationSeconds,
    ).toBe(61);
    const official = parseOfficialVideos({
      items: [
        {
          id: "abc123XYZ_-",
          snippet: { title: "Aula", thumbnails: { medium: { url: "m.jpg" } } },
          contentDetails: { duration: "PT12M34S" },
        },
      ],
    });
    expect(official.get("abc123XYZ_-")?.durationSeconds).toBe(754);
    expect(parseOembed("x", { nope: true })).toBeNull();
  });
});

describe("R2.19 keyless-first fetch", () => {
  it("oEmbed success needs no key and no instance", async () => {
    const { fetchFn, calls } = mockFetch((url) =>
      url.includes("oembed")
        ? { status: 200, body: { title: "Aula nova", thumbnail_url: "t.jpg" } }
        : { status: 500, body: {} },
    );
    const metadata = await fetchKeylessVideoMetadata("abc123XYZ_-", { fetchFn });
    expect(metadata).toMatchObject({ available: true, title: "Aula nova" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain("key=");
  });

  it("oEmbed 404 means unavailable (deleted/private), no fallback storm", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 404, body: {} }));
    const metadata = await fetchKeylessVideoMetadata("abc123XYZ_-", { fetchFn });
    expect(metadata.available).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("network failure falls back to a community instance for duration", async () => {
    const { fetchFn } = mockFetch((url) => {
      if (url.includes("oembed")) return { status: 500, body: {} };
      if (url.includes("/api/v1/videos/")) {
        return { status: 200, body: { title: "Aula", lengthSeconds: 300, videoThumbnails: [] } };
      }
      return { status: 500, body: {} };
    });
    const metadata = await fetchKeylessVideoMetadata("abc123XYZ_-", { fetchFn });
    expect(metadata).toMatchObject({ available: true, durationSeconds: 300 });
  });

  it("official batch reports missing ids as unavailable", async () => {
    const { fetchFn, calls } = mockFetch(() => ({
      status: 200,
      body: {
        items: [
          {
            id: "abc123XYZ_-",
            snippet: { title: "Aula", thumbnails: {} },
            contentDetails: { duration: "PT1M" },
          },
        ],
      },
    }));
    const batch = await fetchOfficialVideoMetadata(["abc123XYZ_-", "gone0000001"], {
      fetchFn,
      apiKey: "test-key",
    });
    expect(batch.get("abc123XYZ_-")?.available).toBe(true);
    expect(batch.get("gone0000001")?.available).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
