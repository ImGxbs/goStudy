import { describe, expect, it } from "vitest";

import {
  DiscoveryError,
  enemProvider,
  getLessonProvider,
  getQuestionProvider,
  openTdbProvider,
  parseIso8601Duration,
  shuffleOptions,
  youtubeProvider,
  type FetchLike,
} from "../src/index";

function mockFetch(
  handler: (url: string) => { status: number; body: unknown; headers?: Record<string, string> },
) {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls.push(url);
    const { status, body, headers = {} } = handler(url);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

const youtubeSearchBody = {
  nextPageToken: "PAGE2",
  items: [
    {
      id: { kind: "youtube#video", videoId: "abc123XYZ09" },
      snippet: {
        title: "Funções do 1º grau — aula completa",
        description: "Aprenda funções afins.",
        channelTitle: "Canal Matemática",
        publishedAt: "2025-01-10T12:00:00Z",
        thumbnails: { medium: { url: "https://i.ytimg.com/vi/abc123XYZ09/mqdefault.jpg" } },
      },
    },
    {
      id: { kind: "youtube#video", videoId: "abc123XYZ09" },
      snippet: { title: "Duplicado", channelTitle: "X", thumbnails: {} },
    },
    { id: { kind: "youtube#channel", channelId: "UC1" }, snippet: { title: "Canal" } },
  ],
};

describe("youtube discovery", () => {
  it("searches with BYOK key, dedups, enriches duration, returns page token", async () => {
    const { fetchFn, calls } = mockFetch((url) =>
      url.includes("/videos?")
        ? {
            status: 200,
            body: {
              items: [{ id: "abc123XYZ09", contentDetails: { duration: "PT12M30S" } }],
            },
          }
        : { status: 200, body: youtubeSearchBody },
    );
    const result = await youtubeProvider.searchLessons(
      { query: "funções matemática", locale: "pt-BR", count: 10 },
      { apiKey: "test-key", fetchFn },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      externalId: "abc123XYZ09",
      channelTitle: "Canal Matemática",
      url: "https://www.youtube.com/watch?v=abc123XYZ09",
      durationSeconds: 750,
      attribution: "YouTube",
    });
    expect(result.nextPageToken).toBe("PAGE2");
    expect(calls[0]).toContain("part=snippet");
    expect(calls[0]).toContain("type=video");
    expect(calls[0]).toContain("relevanceLanguage=pt");
    expect(calls[0]).toContain("key=test-key");
    expect(calls).toHaveLength(2);
  });

  it("requires a key and a query without calling the network", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: {} }));
    await expect(
      youtubeProvider.searchLessons({ query: "x", locale: "pt-BR", count: 5 }, { fetchFn }),
    ).rejects.toMatchObject({ code: "missing_key" });
    await expect(
      youtubeProvider.searchLessons(
        { query: "  ", locale: "pt-BR", count: 5 },
        { apiKey: "k", fetchFn },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(calls).toHaveLength(0);
  });

  it("maps quota and key errors from provider reasons, never echoing the key", async () => {
    const quota = mockFetch(() => ({
      status: 403,
      body: { error: { errors: [{ reason: "quotaExceeded" }] } },
    }));
    await expect(
      youtubeProvider.searchLessons(
        { query: "x", locale: "pt-BR", count: 5 },
        { apiKey: "secret-key", fetchFn: quota.fetchFn },
      ),
    ).rejects.toMatchObject({ code: "quota" });

    const badKey = mockFetch(() => ({
      status: 400,
      body: { error: { errors: [{ reason: "keyInvalid" }] } },
    }));
    const error = await youtubeProvider
      .searchLessons(
        { query: "x", locale: "pt-BR", count: 5 },
        { apiKey: "secret-key", fetchFn: badKey.fetchFn },
      )
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DiscoveryError);
    expect((error as DiscoveryError).code).toBe("auth");
    expect((error as Error).message).not.toContain("secret-key");
  });

  it("keeps search results when duration enrichment fails", async () => {
    const { fetchFn } = mockFetch((url) =>
      url.includes("/videos?")
        ? { status: 500, body: {} }
        : { status: 200, body: youtubeSearchBody },
    );
    const result = await youtubeProvider.searchLessons(
      { query: "funções", locale: "en-US", count: 5 },
      { apiKey: "k", fetchFn },
    );
    expect(result.candidates[0]?.durationSeconds).toBeNull();
  });

  it("parses ISO-8601 durations", () => {
    expect(parseIso8601Duration("PT45S")).toBe(45);
    expect(parseIso8601Duration("PT1H2M3S")).toBe(3723);
    expect(parseIso8601Duration("P1DT2H")).toBe(93600);
    expect(parseIso8601Duration("banana")).toBeNull();
    expect(parseIso8601Duration(null)).toBeNull();
  });
});

const enemBody = {
  metadata: { limit: 45, offset: 135, total: 180, hasMore: false },
  questions: [
    {
      title: "Questão 136 - ENEM 2023",
      index: 136,
      discipline: "matematica",
      year: 2023,
      context: "Uma loja vende um produto por R$ 100,00 com desconto.",
      files: [],
      correctAlternative: "B",
      alternativesIntroduction: "O valor final é",
      alternatives: [
        { letter: "A", text: "R$ 80,00", file: null, isCorrect: false },
        { letter: "B", text: "R$ 90,00", file: null, isCorrect: true },
        { letter: "C", text: "R$ 95,00", file: null, isCorrect: false },
        { letter: "D", text: "R$ 100,00", file: null, isCorrect: false },
        { letter: "E", text: "R$ 110,00", file: null, isCorrect: false },
      ],
    },
    {
      title: "Questão 137 - ENEM 2023",
      index: 137,
      discipline: "matematica",
      year: 2023,
      context: "Observe o gráfico. ![grafico](https://example.com/g.png)",
      files: ["https://example.com/g.png"],
      correctAlternative: "A",
      alternativesIntroduction: "A função é",
      alternatives: [
        { letter: "A", text: "crescente", isCorrect: true },
        { letter: "B", text: "decrescente", isCorrect: false },
      ],
    },
    { title: "Quebrada", index: 138, alternatives: [] },
  ],
};

describe("enem discovery", () => {
  it("fetches the discipline block in one call and maps MC questions", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: enemBody }));
    const result = await enemProvider.searchQuestions(
      { count: 10, year: 2023, discipline: "matematica" },
      { fetchFn },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/exams/2023/questions");
    expect(calls[0]).toContain("offset=136");
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toMatchObject({
      type: "multiple_choice",
      externalId: "enem-2023-136",
      explanation: null,
      hasImages: false,
    });
    expect(result.candidates[0]?.payload).toEqual({
      options: ["R$ 80,00", "R$ 90,00", "R$ 95,00", "R$ 100,00", "R$ 110,00"],
      correctIndex: 1,
    });
    expect(result.candidates[0]?.attribution).toContain("INEP");
    expect(result.candidates[1]?.hasImages).toBe(true);
    expect(result.candidates[1]?.prompt).toContain("![grafico](https://example.com/g.png)");
  });

  it("filters by keyword diacritics-insensitively", async () => {
    const { fetchFn } = mockFetch(() => ({ status: 200, body: enemBody }));
    const result = await enemProvider.searchQuestions(
      { count: 10, year: 2023, discipline: "matematica", keyword: "grafico" },
      { fetchFn },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.externalId).toBe("enem-2023-137");
  });

  it("maps rate limit and malformed responses", async () => {
    const limited = mockFetch(() => ({ status: 429, body: {}, headers: { "retry-after": "2" } }));
    await expect(
      enemProvider.searchQuestions({ count: 5 }, { fetchFn: limited.fetchFn }),
    ).rejects.toMatchObject({ code: "rate_limit", retryAfterSeconds: 2 });
    const malformed = mockFetch(() => ({ status: 200, body: { nope: true } }));
    await expect(
      enemProvider.searchQuestions({ count: 5 }, { fetchFn: malformed.fetchFn }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("opentdb discovery", () => {
  it("decodes url3986, shuffles options, preserves CC attribution", async () => {
    const body = {
      response_code: 0,
      results: [
        {
          type: "multiple",
          difficulty: "easy",
          category: "Science%20%26%20Nature",
          question: "What%20is%20H2O%3F",
          correct_answer: "Water",
          incorrect_answers: ["Fire", "Earth", "Air"],
        },
        {
          type: "boolean",
          difficulty: "hard",
          category: "History",
          question: "The%20Berlin%20Wall%20fell%20in%201989.",
          correct_answer: "True",
          incorrect_answers: ["False"],
        },
      ],
    };
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body }));
    const result = await openTdbProvider.searchQuestions(
      { count: 10, categoryId: 17, difficulty: "easy" },
      { fetchFn, random: () => 0 },
    );
    expect(calls[0]).toContain("encode=url3986");
    expect(calls[0]).toContain("category=17");
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]?.prompt).toBe("What is H2O?");
    expect(result.candidates[0]?.category).toBe("Science & Nature");
    expect(result.candidates[0]?.license).toBe("CC BY-SA 4.0");
    const payload = result.candidates[0]?.payload as { options: string[]; correctIndex: number };
    expect(payload.options[payload.correctIndex]).toBe("Water");
    expect(result.candidates[1]?.payload).toEqual({ correct: true });
  });

  it("maps response_code 5 to rate_limit and 1 to empty", async () => {
    const limited = mockFetch(() => ({ status: 200, body: { response_code: 5, results: [] } }));
    await expect(
      openTdbProvider.searchQuestions({ count: 5 }, { fetchFn: limited.fetchFn }),
    ).rejects.toMatchObject({ code: "rate_limit", retryAfterSeconds: 5 });
    const empty = mockFetch(() => ({ status: 200, body: { response_code: 1, results: [] } }));
    await expect(
      openTdbProvider.searchQuestions({ count: 5 }, { fetchFn: empty.fetchFn }),
    ).resolves.toMatchObject({ candidates: [] });
  });

  it("shuffle keeps the correct option tracked", () => {
    const shuffled = shuffleOptions(["a", "b", "c", "d"], 2, () => 0.5);
    expect(shuffled.options[shuffled.correctIndex]).toBe("c");
    expect([...shuffled.options].sort()).toEqual(["a", "b", "c", "d"]);
  });
});

describe("registry and transport failures", () => {
  it("exposes providers by id", () => {
    expect(getLessonProvider("youtube")?.requiresApiKey).toBe(true);
    expect(getQuestionProvider("enem")?.requiresApiKey).toBe(false);
    expect(getQuestionProvider("opentdb")?.license).toBe("CC BY-SA 4.0");
    expect(getQuestionProvider("nope")).toBeNull();
  });

  it("maps network failure and cancellation", async () => {
    const failing: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(
      enemProvider.searchQuestions({ count: 5 }, { fetchFn: failing }),
    ).rejects.toMatchObject({ code: "network" });

    const controller = new AbortController();
    controller.abort();
    const hanging: FetchLike = async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(
      enemProvider.searchQuestions({ count: 5 }, { fetchFn: hanging, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("http body timeout", () => {
  it("times out when headers arrive but the body stalls", async () => {
    const fetchFn: FetchLike = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: () => new Promise(() => undefined),
      text: async () => "",
    });
    await expect(
      youtubeProvider.searchLessons(
        { query: "funções", locale: "pt-BR", count: 5 },
        { apiKey: "k", fetchFn, timeoutMs: 20 },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("answer integrity (audit 2026-12-24)", () => {
  it("ENEM gabarito/isCorrect conflict and dropped alternative are rejected", async () => {
    const conflict = structuredClone(enemBody);
    conflict.questions[0]!.alternatives[0]!.isCorrect = true;
    const dropped = structuredClone(enemBody);
    dropped.questions[0]!.alternatives[2]!.text = null as never;
    for (const body of [conflict, dropped]) {
      const { fetchFn } = mockFetch(() => ({ status: 200, body }));
      const result = await enemProvider.searchQuestions(
        { count: 10, year: 2023, discipline: "matematica" },
        { fetchFn },
      );
      expect(result.candidates.map((c) => c.externalId)).toEqual(["enem-2023-137"]);
    }
  });

  it("OpenTDB duplicate options and non-opposite boolean are rejected", async () => {
    const body = {
      response_code: 0,
      results: [
        {
          type: "multiple",
          difficulty: "easy",
          category: "Science",
          question: "What%20is%20H2O%3F",
          correct_answer: "Water",
          incorrect_answers: ["Water", "Earth", "Air"],
        },
        {
          type: "boolean",
          difficulty: "easy",
          category: "History",
          question: "True%3F",
          correct_answer: "True",
          incorrect_answers: ["True"],
        },
      ],
    };
    const { fetchFn } = mockFetch(() => ({ status: 200, body }));
    const result = await openTdbProvider.searchQuestions(
      { count: 10 },
      { fetchFn, random: () => 0 },
    );
    expect(result.candidates).toEqual([]);
  });
});
