import { describe, expect, it, vi } from "vitest";

import { dedupeInflight, inflightCount } from "./inflight";

describe("dedupeInflight", () => {
  it("shares one load among concurrent callers", async () => {
    const load = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return 42;
    });
    const [a, b, c] = await Promise.all([
      dedupeInflight("k", load),
      dedupeInflight("k", load),
      dedupeInflight("k", load),
    ]);
    expect([a, b, c]).toEqual([42, 42, 42]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(inflightCount()).toBe(0);
  });

  it("reloads fresh after settle and propagates errors to all waiters", async () => {
    const load = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(7);
    await expect(
      Promise.all([dedupeInflight("e", load), dedupeInflight("e", load)]),
    ).rejects.toThrow("boom");
    await expect(dedupeInflight("e", load)).resolves.toBe(7);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
