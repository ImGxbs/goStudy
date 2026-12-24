import { beforeEach, describe, expect, it } from "vitest";

import { AIError } from "../src/errors";
import {
  keylessChainProvider,
  resetKeylessChainState,
  KILO_ENDPOINT,
  OVH_ENDPOINT,
} from "../src/keyless-chain";
import { POLLINATIONS_ENDPOINT } from "../src/pollinations";
import type { FetchLike, GenerationRequest } from "../src/port";
import { extractJson } from "../src/validation";

const request: GenerationRequest = {
  kind: "explanation",
  subjectName: "Matemática",
  topicName: "Funções",
  difficulty: "medium",
  count: 1,
  locale: "pt-BR",
  explanationTarget: "Função do 1º grau",
};

function okJson(content: string, model = "routed-model") {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ model, choices: [{ message: { content } }] }),
    text: async () => content,
  };
}
function errStatus(status: number, retryAfter?: string) {
  return {
    ok: false,
    status,
    headers: { get: (n: string) => (n === "retry-after" ? (retryAfter ?? null) : null) },
    json: async () => ({}),
    text: async () => "",
  };
}

beforeEach(() => resetKeylessChainState());

describe("keyless chain", () => {
  it("uses Kilo first and reports routed provenance", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      return okJson('{"explanation":"ok","keyPoints":[]}');
    };
    const raw = await keylessChainProvider.generate(request, {
      apiKey: "",
      model: "kilo-auto/free",
      fetchFn,
    });
    expect(calls).toEqual([KILO_ENDPOINT]);
    expect(raw.providerId).toBe("kilo");
    expect(raw.model).toBe("routed-model");
  });

  it("falls through rate limit to OVH, then Pollinations", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      if (url === KILO_ENDPOINT) return errStatus(429, "30");
      if (url === OVH_ENDPOINT) return errStatus(429);
      return okJson('{"explanation":"poll","keyPoints":[]}', "openai");
    };
    const raw = await keylessChainProvider.generate(request, {
      apiKey: "",
      model: "kilo-auto/free",
      fetchFn,
    });
    expect(calls).toEqual([KILO_ENDPOINT, OVH_ENDPOINT, POLLINATIONS_ENDPOINT]);
    expect(raw.providerId).toBe("pollinations");
  });

  it("validation failure falls through to next provider", async () => {
    const fetchFn: FetchLike = async (url) =>
      url === KILO_ENDPOINT
        ? okJson("not json at all")
        : okJson('{"explanation":"ovh","keyPoints":[]}');
    const raw = await keylessChainProvider.generate(request, {
      apiKey: "",
      model: "kilo-auto/free",
      fetchFn,
      validateText: (text) => {
        extractJson(text);
      },
    });
    expect(raw.providerId).toBe("ovh");
  });

  it("cooldown skips a rate-limited provider on the next call", async () => {
    let kiloCalls = 0;
    const fetchFn: FetchLike = async (url) => {
      if (url === KILO_ENDPOINT) {
        kiloCalls += 1;
        return errStatus(429, "120");
      }
      return okJson('{"explanation":"ovh","keyPoints":[]}');
    };
    const opts = { apiKey: "", model: "kilo-auto/free", fetchFn };
    await keylessChainProvider.generate(request, opts);
    await keylessChainProvider.generate({ ...request, explanationTarget: "Outro tema" }, opts);
    expect(kiloCalls).toBe(1);
  });

  it("serves identical requests from session cache", async () => {
    let calls = 0;
    const fetchFn: FetchLike = async () => {
      calls += 1;
      return okJson('{"explanation":"ok","keyPoints":[]}');
    };
    const opts = { apiKey: "", model: "kilo-auto/free", fetchFn };
    await keylessChainProvider.generate(request, opts);
    await keylessChainProvider.generate(request, opts);
    expect(calls).toBe(1);
  });

  it("serializes concurrent calls through the queue", async () => {
    let active = 0;
    let maxActive = 0;
    const fetchFn: FetchLike = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 20));
      active -= 1;
      return okJson('{"explanation":"ok","keyPoints":[]}');
    };
    const opts = { apiKey: "", model: "kilo-auto/free", fetchFn };
    await Promise.all([
      keylessChainProvider.generate(request, opts),
      keylessChainProvider.generate({ ...request, explanationTarget: "B" }, opts),
      keylessChainProvider.generate({ ...request, explanationTarget: "C" }, opts),
    ]);
    expect(maxActive).toBe(1);
  });

  it("cancellation does not fall through", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      keylessChainProvider.generate(request, {
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn: async () => okJson("{}"),
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "cancelled" });
  });

  it("all providers busy surfaces honest rate_limit", async () => {
    const fetchFn: FetchLike = async () => errStatus(429, "45");
    await expect(
      keylessChainProvider.generate(request, {
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn,
      }),
    ).rejects.toBeInstanceOf(AIError);
  });
});

describe("extractJson repair", () => {
  it("repairs trailing commas from weaker models", () => {
    expect(extractJson('{"a":[1,2,],}')).toEqual({ a: [1, 2] });
  });
});
