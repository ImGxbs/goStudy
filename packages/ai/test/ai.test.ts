import { describe, expect, it, vi } from "vitest";

import {
  AIError,
  buildPrompt,
  clampCount,
  extractJson,
  findDuplicateIndexes,
  geminiProvider,
  generateFlashcards,
  generateQuestions,
  getProvider,
  jsonSchemaFor,
  openRouterProvider,
  validateExplanation,
  validateFlashcards,
  validateQuestions,
  type FetchLike,
  type GenerationRequest,
} from "../src/index";

const request: GenerationRequest = {
  kind: "questions",
  subjectName: "Matemática",
  topicName: "Funções",
  difficulty: "medium",
  count: 3,
  questionTypes: ["multiple_choice", "true_false"],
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
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

const geminiBody = (text: string) => ({
  candidates: [{ content: { parts: [{ text }] } }],
});
const openRouterBody = (text: string) => ({
  choices: [{ message: { content: text } }],
});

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
    {
      type: "true_false",
      prompt: "O zero é um número par.",
      explanation: "Zero é divisível por 2.",
      difficulty: "medium",
      options: null,
      correctIndex: null,
      correct: true,
      expectedAnswer: null,
      rubric: null,
      pairs: null,
      text: null,
      answers: null,
    },
  ],
});

describe("prompts and schemas", () => {
  it("builds English instructions requesting pt-BR output with only allowed types", () => {
    const prompt = buildPrompt(request);
    expect(prompt.user).toContain("Brazilian Portuguese (pt-BR)");
    expect(prompt.user).toContain("Matemática");
    expect(prompt.user).toContain("Funções");
    expect(prompt.user).toContain("multiple_choice, true_false");
    expect(prompt.user).not.toContain('"essay"');
  });

  it("clamps counts per kind", () => {
    expect(clampCount("questions", 500)).toBe(20);
    expect(clampCount("flashcards", 500)).toBe(30);
    expect(clampCount("questions", 0)).toBe(1);
    expect(clampCount("explanation", 9)).toBe(1);
  });

  it("strict schema requires every property (OpenRouter strict mode)", () => {
    const schema = jsonSchemaFor("questions", true) as {
      properties: { items: { items: { required: string[]; properties: object } } };
    };
    const item = schema.properties.items.items;
    expect(item.required.sort()).toEqual(Object.keys(item.properties).sort());
  });
});

describe("validation (partial batches)", () => {
  it("keeps valid items and rejects invalid ones with reasons", () => {
    const text = JSON.stringify({
      items: [
        JSON.parse(validQuestionsJson).items[0],
        { type: "multiple_choice", prompt: "", explanation: "x", difficulty: "easy" },
        {
          type: "essay",
          prompt: "Disserte.",
          explanation: "x",
          difficulty: "easy",
          expectedAnswer: "y",
        },
        {
          type: "multiple_choice",
          prompt: "Quebrada?",
          explanation: "x",
          difficulty: "easy",
          options: ["a"],
          correctIndex: 5,
        },
        JSON.parse(validQuestionsJson).items[0],
        { type: "banana", prompt: "?", explanation: "x" },
      ],
    });
    const result = validateQuestions(text, request);
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0]?.type).toBe("multiple_choice");
    expect(result.invalid.map((item) => item.reason)).toEqual([
      "missing_prompt",
      "type_not_requested",
      "invalid_payload",
      "duplicate_in_batch",
      "unknown_type",
    ]);
  });

  it("validates all five payload shapes via core schemas", () => {
    const all: GenerationRequest = { ...request, questionTypes: [] };
    const text = JSON.stringify({
      items: [
        {
          type: "essay",
          prompt: "Explique.",
          explanation: "Porque sim.",
          difficulty: "hard",
          expectedAnswer: "Resposta.",
          rubric: "Critério.",
        },
        {
          type: "matching",
          prompt: "Associe.",
          explanation: "Pares.",
          difficulty: "easy",
          pairs: [
            { left: "a", right: "1" },
            { left: "b", right: "2" },
          ],
        },
        {
          type: "fill_blank",
          prompt: "Complete.",
          explanation: "Capital.",
          difficulty: "easy",
          text: "A capital é ___.",
          answers: [["Brasília", "Brasilia"]],
        },
        {
          type: "fill_blank",
          prompt: "Complete.",
          explanation: "x",
          difficulty: "easy",
          text: "Sem lacuna.",
          answers: [["x"]],
        },
      ],
    });
    const result = validateQuestions(text, all);
    expect(result.valid.map((q) => q.type)).toEqual(["essay", "matching", "fill_blank"]);
    expect(result.invalid[0]?.reason).toBe("invalid_payload");
  });

  it("validates flashcards and explanations; extracts fenced JSON", () => {
    const cards = validateFlashcards(
      '```json\n{"items":[{"front":"Q","back":"A"},{"front":"","back":"A"},{"front":"q","back":"B"}]}\n```',
    );
    expect(cards.valid).toEqual([{ front: "Q", back: "A" }]);
    expect(cards.invalid.map((i) => i.reason)).toEqual(["missing_front", "duplicate_in_batch"]);
    expect(validateExplanation('{"explanation":"Porque.","keyPoints":["um"]}')).toEqual({
      explanation: "Porque.",
      keyPoints: ["um"],
    });
    expect(() => validateExplanation('{"explanation":""}')).toThrowError(AIError);
    expect(() => extractJson("no json here")).toThrowError(AIError);
  });

  it("flags duplicates against the existing bank (normalized)", () => {
    const dupes = findDuplicateIndexes(["Quanto é 2 + 2?", "Nova pergunta?"], ["quanto e 2 2"]);
    expect([...dupes]).toEqual([0]);
  });
});

describe("Gemini adapter (mocked fetch)", () => {
  it("posts to generateContent with header key and structured output", async () => {
    const { fetchFn, calls } = mockFetch(200, geminiBody(validQuestionsJson));
    const outcome = await generateQuestions(geminiProvider, request, {
      apiKey: "test-key",
      model: "gemini-3.5-flash-lite",
      fetchFn,
    });
    expect(outcome.result.valid).toHaveLength(2);
    expect(calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    );
    expect(calls[0]?.url).not.toContain("test-key");
    expect(calls[0]?.init.headers["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(calls[0]?.init.body ?? "{}") as {
      generationConfig: { responseMimeType: string; responseJsonSchema: unknown };
    };
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it("maps 401/429/500 and network failures to typed errors, no retry", async () => {
    for (const [status, code] of [
      [401, "auth"],
      [429, "rate_limit"],
      [503, "unavailable"],
    ] as const) {
      const { fetchFn, calls } = mockFetch(status, { error: "nope" }, { "retry-after": "30" });
      await expect(
        geminiProvider.generate(request, { apiKey: "k", model: "m", fetchFn }),
      ).rejects.toMatchObject({ code, status });
      expect(calls).toHaveLength(1);
    }
    const network: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(
      geminiProvider.generate(request, { apiKey: "k", model: "m", fetchFn: network }),
    ).rejects.toMatchObject({ code: "network" });
  });

  it("rejects empty provider text and missing key as typed errors", async () => {
    const { fetchFn } = mockFetch(200, { candidates: [] });
    await expect(
      geminiProvider.generate(request, { apiKey: "k", model: "m", fetchFn }),
    ).rejects.toMatchObject({ code: "invalid_response" });
    await expect(
      geminiProvider.generate(request, { apiKey: " ", model: "m", fetchFn }),
    ).rejects.toMatchObject({ code: "missing_key" });
  });
});

describe("OpenRouter adapter (mocked fetch)", () => {
  it("posts chat/completions with Bearer key and strict json_schema", async () => {
    const cards = JSON.stringify({ items: [{ front: "Q", back: "A" }] });
    const { fetchFn, calls } = mockFetch(200, openRouterBody(cards));
    const outcome = await generateFlashcards(
      openRouterProvider,
      { ...request, kind: "flashcards" },
      { apiKey: "sk-test", model: "openrouter/free", fetchFn },
    );
    expect(outcome.result.valid).toEqual([{ front: "Q", back: "A" }]);
    expect(calls[0]?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0]?.init.headers.authorization).toBe("Bearer sk-test");
    const body = JSON.parse(calls[0]?.init.body ?? "{}") as {
      model: string;
      response_format: { type: string; json_schema: { strict: boolean; name: string } };
      provider: { require_parameters: boolean };
    };
    expect(body.model).toBe("openrouter/free");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.provider.require_parameters).toBe(true);
  });

  it("maps malformed JSON content to invalid_response via validation", async () => {
    const { fetchFn } = mockFetch(200, openRouterBody("not json at all"));
    await expect(
      generateQuestions(openRouterProvider, request, { apiKey: "k", model: "m", fetchFn }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("timeout and cancellation", () => {
  it("times out via AbortController", async () => {
    vi.useFakeTimers();
    try {
      const hanging: FetchLike = (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const promise = geminiProvider.generate(request, {
        apiKey: "k",
        model: "m",
        fetchFn: hanging,
        timeoutMs: 1000,
      });
      const assertion = expect(promise).rejects.toMatchObject({ code: "timeout" });
      await vi.advanceTimersByTimeAsync(1000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("times out when headers arrive but the body stalls", async () => {
    const stalledBody: FetchLike = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: () => new Promise(() => undefined),
      text: async () => "",
    });
    await expect(
      geminiProvider.generate(request, {
        apiKey: "k",
        model: "m",
        fetchFn: stalledBody,
        timeoutMs: 20,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("caller abort maps to cancelled", async () => {
    const controller = new AbortController();
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const promise = openRouterProvider.generate(request, {
      apiKey: "k",
      model: "m",
      fetchFn: hanging,
      signal: controller.signal,
    });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: "cancelled" });
  });

  it("registry exposes both providers with free-tier defaults", () => {
    expect(getProvider("gemini")?.defaultModel).toBe("gemini-3.5-flash-lite");
    expect(getProvider("openrouter")?.defaultModel).toBe("openrouter/free");
    expect(getProvider("local")).toBeNull();
  });
});
