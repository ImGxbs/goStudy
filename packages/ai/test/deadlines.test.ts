/**
 * Pre-APK M4: AI total deadlines. Queue wait counts toward the
 * budget, provider/alias fallback chains share one budget, and
 * caller cancellation stops everything promptly.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { keylessChainProvider, resetKeylessChainState, KILO_ENDPOINT } from "../src/keyless-chain";
import { pollinationsProvider } from "../src/pollinations";
import type { FetchLike, GenerationRequest } from "../src/port";

const request: GenerationRequest = {
  kind: "explanation",
  subjectName: "Matemática",
  topicName: "Funções",
  difficulty: "medium",
  count: 1,
  locale: "pt-BR",
  explanationTarget: "Função do 1º grau",
};

const hanging =
  (calls: string[]): FetchLike =>
  (url, init) => {
    calls.push(url);
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  };

beforeEach(() => resetKeylessChainState());

describe("keyless chain total deadline", () => {
  it("one hanging provider cannot chain into three 60s waits", async () => {
    const calls: string[] = [];
    const started = Date.now();
    await expect(
      keylessChainProvider.generate(request, {
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn: hanging(calls),
        totalTimeoutMs: 150,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(calls).toEqual([KILO_ENDPOINT]);
  });

  it("queue wait counts: a queued generation expires without calling", async () => {
    const calls: string[] = [];
    const first = keylessChainProvider.generate(request, {
      apiKey: "",
      model: "kilo-auto/free",
      fetchFn: hanging(calls),
      totalTimeoutMs: 400,
    });
    const second = keylessChainProvider.generate(
      { ...request, explanationTarget: "Outra" },
      {
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn: hanging(calls),
        totalTimeoutMs: 100,
      },
    );
    await expect(second).rejects.toMatchObject({ code: "timeout" });
    await expect(first).rejects.toMatchObject({ code: "timeout" });
    // Only the first generation ever reached a provider.
    expect(calls).toEqual([KILO_ENDPOINT]);
  });

  it("caller cancellation while queued surfaces cancelled, no call", async () => {
    const calls: string[] = [];
    const first = keylessChainProvider.generate(request, {
      apiKey: "",
      model: "kilo-auto/free",
      fetchFn: hanging(calls),
      totalTimeoutMs: 300,
    });
    const controller = new AbortController();
    const second = keylessChainProvider.generate(
      { ...request, explanationTarget: "Outra" },
      {
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn: hanging(calls),
        signal: controller.signal,
        totalTimeoutMs: 60_000,
      },
    );
    controller.abort();
    await expect(second).rejects.toMatchObject({ code: "cancelled" });
    await expect(first).rejects.toMatchObject({ code: "timeout" });
    expect(calls).toEqual([KILO_ENDPOINT]);
  });

  it("testConnection probes share one total budget", async () => {
    const calls: string[] = [];
    await expect(
      keylessChainProvider.testConnection({
        apiKey: "",
        model: "kilo-auto/free",
        fetchFn: hanging(calls),
        totalTimeoutMs: 120,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(calls.length).toBeLessThanOrEqual(2);
  });
});

describe("pollinations alias walk deadline", () => {
  it("catalog + alias retries share the total budget", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = (url, init) => {
      calls.push(url);
      if (url.includes("/models")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => [{ name: "modelo-x", aliases: ["alias-x"] }],
          text: async () => "[]",
        });
      }
      if (calls.filter((c) => c.includes("chat")).length === 1) {
        return Promise.resolve({
          ok: false,
          status: 400,
          headers: { get: () => null },
          json: async () => ({}),
          text: async () => "",
        });
      }
      return hanging([])(url, init);
    };
    await expect(
      pollinationsProvider.generate(request, {
        apiKey: "",
        model: "openai",
        fetchFn,
        totalTimeoutMs: 150,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
  });
});
