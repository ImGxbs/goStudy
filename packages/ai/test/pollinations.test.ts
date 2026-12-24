import { describe, expect, it } from "vitest";

import {
  AI_PROVIDERS,
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_ENDPOINT,
  POLLINATIONS_MAX_PROMPT_CHARS,
  POLLINATIONS_MODELS_ENDPOINT,
  generateQuestions,
  getProvider,
  pollinationsProvider,
  type FetchLike,
  type GenerationRequest,
} from "../src/index";

const request: GenerationRequest = {
  kind: "questions",
  subjectName: "Matemática",
  topicName: "Funções",
  difficulty: "medium",
  count: 3,
  questionTypes: ["multiple_choice"],
  locale: "pt-BR",
};

function mockFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => body,
      text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    };
  };
  return { fetchFn, calls };
}

const chatBody = (text: string) => ({ choices: [{ message: { content: text } }] });

const validQuestionsJson = JSON.stringify({
  items: [
    {
      type: "multiple_choice",
      prompt: "Quanto é 2 + 2?",
      explanation: "2 + 2 = 4.",
      difficulty: "medium",
      options: ["3", "4", "5", "6"],
      correctIndex: 1,
      correct: null,
      expectedAnswer: null,
      rubric: null,
      pairs: null,
      text: null,
      answers: null,
    },
  ],
});

function sentBody(calls: { init: Parameters<FetchLike>[1] }[]) {
  return JSON.parse(calls[0]?.init.body ?? "{}") as {
    model: string;
    messages: { role: string; content: string }[];
    response_format?: unknown;
  };
}

describe("Pollinations adapter (keyless, mocked fetch)", () => {
  it("is registered first as the keyless default", () => {
    expect(AI_PROVIDERS.map((provider) => provider.id)).toEqual([
      "pollinations",
      "gemini",
      "openrouter",
    ]);
    const provider = getProvider("pollinations");
    expect(provider?.id).toBe("pollinations"); // keyless chain keeps the id
    expect(provider?.displayNameKey).toBe("ai.providerPollinations");
    expect(provider?.defaultModel).toBe("kilo-auto/free");
    expect(provider?.modelPresets).toEqual(["kilo-auto/free"]);
    expect(POLLINATIONS_DEFAULT_MODEL).toBe("openai");
    expect(provider?.capabilities).toEqual({
      generateQuestions: true,
      generateFlashcards: true,
      explain: true,
      vision: true,
      requiresApiKey: false,
    });
  });

  it("generates with an empty API key and empty model (default applied)", async () => {
    const { fetchFn, calls } = mockFetch(200, chatBody(validQuestionsJson));
    const outcome = await generateQuestions(pollinationsProvider, request, {
      apiKey: "",
      model: "",
      fetchFn,
    });
    expect(outcome.providerId).toBe("pollinations");
    expect(outcome.model).toBe(POLLINATIONS_DEFAULT_MODEL);
    expect(outcome.result.valid).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(POLLINATIONS_ENDPOINT);
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).not.toHaveProperty("authorization");
    const body = sentBody(calls);
    expect(body.model).toBe(POLLINATIONS_DEFAULT_MODEL);
    expect(body.response_format).toBeUndefined();
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(body.messages[0]?.content).toContain("single JSON object");
    expect(body.messages[1]?.content).toContain("exactly 3 study question(s)");
    expect(body.messages[1]?.content).toContain('Answer with JSON: {"items": [ ... ]}.');
  });

  it("honors an explicit model and still ignores any key", async () => {
    const { fetchFn, calls } = mockFetch(200, chatBody(validQuestionsJson));
    const raw = await pollinationsProvider.generate(request, {
      apiKey: "should-not-be-sent",
      model: "some-model",
      fetchFn,
    });
    expect(raw).toEqual({
      providerId: "pollinations",
      model: "some-model",
      text: validQuestionsJson,
    });
    expect(sentBody(calls).model).toBe("some-model");
    expect(JSON.stringify(calls[0])).not.toContain("should-not-be-sent");
  });

  it("clamps counts for the reply budget: questions <= 10, flashcards <= 15", async () => {
    const questions = mockFetch(200, chatBody(validQuestionsJson));
    await pollinationsProvider.generate(
      { ...request, count: 20 },
      { apiKey: "", model: "", fetchFn: questions.fetchFn },
    );
    expect(sentBody(questions.calls).messages[1]?.content).toContain(
      "exactly 10 study question(s)",
    );

    const cards = mockFetch(200, chatBody('{"items":[]}'));
    await pollinationsProvider.generate(
      { ...request, kind: "flashcards", count: 30 },
      { apiKey: "", model: "", fetchFn: cards.fetchFn },
    );
    expect(sentBody(cards.calls).messages[1]?.content).toContain("exactly 15 flashcard(s)");
  });

  it("trims oversized source text so the prompt fits the Classic limit", async () => {
    const { fetchFn, calls } = mockFetch(200, chatBody(validQuestionsJson));
    await pollinationsProvider.generate(
      { ...request, sourceText: "a".repeat(20_000) },
      { apiKey: "", model: "", fetchFn },
    );
    const body = sentBody(calls);
    const total = body.messages.reduce((sum, message) => sum + message.content.length, 0);
    expect(total).toBeLessThanOrEqual(POLLINATIONS_MAX_PROMPT_CHARS);
    expect(body.messages[1]?.content).toContain("Base the content strictly on this source text");
  });

  it("maps 402/429 to rate_limit with Retry-After, 413/422 to typed errors", async () => {
    for (const [status, code] of [
      [402, "rate_limit"],
      [429, "rate_limit"],
      [413, "invalid_request"],
      [422, "invalid_response"],
      [503, "unavailable"],
    ] as const) {
      const { fetchFn, calls } = mockFetch(status, { error: "nope" }, { "retry-after": "45" });
      await expect(
        pollinationsProvider.generate(request, { apiKey: "", model: "", fetchFn }),
      ).rejects.toMatchObject({ code, status, retryAfterSeconds: 45 });
      expect(calls).toHaveLength(1); // no automatic retry
    }
  });

  it("maps malformed/plain-text responses to invalid_response", async () => {
    for (const body of [{}, { choices: [] }, chatBody("  "), "plain text", null]) {
      const { fetchFn } = mockFetch(200, body);
      await expect(
        pollinationsProvider.generate(request, { apiKey: "", model: "", fetchFn }),
      ).rejects.toMatchObject({ code: "invalid_response" });
    }
    // 2xx whose body is not JSON at all (plain-text endpoint shape).
    const plainText: FetchLike = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => {
        throw new Error("not json");
      },
      text: async () => "just some text",
    });
    await expect(
      pollinationsProvider.generate(request, { apiKey: "", model: "", fetchFn: plainText }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("maps network failure to network", async () => {
    const network: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(
      pollinationsProvider.generate(request, { apiKey: "", model: "", fetchFn: network }),
    ).rejects.toMatchObject({ code: "network" });
  });

  it("testConnection GETs /models with no body and no key", async () => {
    const { fetchFn, calls } = mockFetch(200, [{ name: POLLINATIONS_DEFAULT_MODEL }]);
    await pollinationsProvider.testConnection({ apiKey: "", model: "", fetchFn });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(POLLINATIONS_MODELS_ENDPOINT);
    expect(calls[0]?.init.method).toBe("GET");
    expect(calls[0]?.init.body).toBeUndefined();
    expect(calls[0]?.init.headers).not.toHaveProperty("authorization");
  });

  it("testConnection surfaces HTTP/network/cancel failures as typed errors", async () => {
    const { fetchFn } = mockFetch(503, { error: "down" });
    await expect(
      pollinationsProvider.testConnection({ apiKey: "", model: "", fetchFn }),
    ).rejects.toMatchObject({ code: "unavailable", status: 503 });

    const controller = new AbortController();
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const promise = pollinationsProvider.testConnection({
      apiKey: "",
      model: "",
      fetchFn: hanging,
      signal: controller.signal,
    });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: "cancelled" });
  });
});
