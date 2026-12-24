import { describe, expect, it } from "vitest";

import { createLimiter, mapWithConcurrency } from "./concurrency";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("concurrency limiter", () => {
  it("never exceeds the limit and releases slots on failure", async () => {
    const limiter = createLimiter(2);
    let running = 0;
    let peak = 0;
    const task = async (ms: number, fail = false) => {
      running += 1;
      peak = Math.max(peak, running);
      await delay(ms);
      running -= 1;
      if (fail) throw new Error("boom");
      return ms;
    };
    const results = await Promise.allSettled([
      limiter.run(() => task(30)),
      limiter.run(() => task(10, true)),
      limiter.run(() => task(10)),
      limiter.run(() => task(10)),
      limiter.run(() => task(10)),
    ]);
    expect(peak).toBe(2);
    expect(results.filter((entry) => entry.status === "fulfilled")).toHaveLength(4);
    expect(limiter.active()).toBe(0);
    expect(limiter.pending()).toBe(0);
  });

  it("hands slots to waiters in FIFO order", async () => {
    const limiter = createLimiter(1);
    const order: number[] = [];
    await Promise.all(
      [0, 1, 2, 3].map((index) =>
        limiter.run(async () => {
          await delay(5 - index);
          order.push(index);
        }),
      ),
    );
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it("mapWithConcurrency preserves input order under varied durations", async () => {
    const items = [50, 5, 30, 1, 20, 10];
    const results = await mapWithConcurrency(items, 3, async (ms, index) => {
      await delay(ms);
      return `${index}:${ms}`;
    });
    expect(results).toEqual(items.map((ms, index) => `${index}:${ms}`));
  });

  it("mapWithConcurrency bounds parallelism", async () => {
    let running = 0;
    let peak = 0;
    await mapWithConcurrency(
      Array.from({ length: 12 }, (_, index) => index),
      4,
      async () => {
        running += 1;
        peak = Math.max(peak, running);
        await delay(10);
        running -= 1;
      },
    );
    expect(peak).toBe(4);
  });
});
