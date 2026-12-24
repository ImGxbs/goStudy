import { describe, expect, it } from "vitest";

import {
  createWriteChain,
  loadScrollOffset,
  saveScrollOffset,
  SectionStateStore,
  sectionStateStore,
} from "./section-state-logic";

describe("R2.8 section state store", () => {
  it("restores saved state and misses unknown keys", () => {
    const store = new SectionStateStore();
    store.set("bank:search", "funções", 1000);
    expect(store.get("bank:search", 2000)).toBe("funções");
    expect(store.get("bank:missing", 2000)).toBeUndefined();
  });

  it("expires entries after the TTL (from last write, not last read)", () => {
    const store = new SectionStateStore(10, 1000);
    store.set("a", 1, 0);
    expect(store.get("a", 900)).toBe(1);
    expect(store.get("a", 1001)).toBeUndefined();
    store.set("b", 2, 2000);
    expect(store.get("b", 2500)).toBe(2);
  });

  it("caps entries with LRU eviction", () => {
    const store = new SectionStateStore(3, 60_000);
    store.set("a", 1, 0);
    store.set("b", 2, 1);
    store.set("c", 3, 2);
    expect(store.get("a", 3)).toBe(1); // touch: a becomes most recent
    store.set("d", 4, 4);
    expect(store.size).toBe(3);
    expect(store.get("b", 5)).toBeUndefined();
    expect(store.get("a", 5)).toBe(1);
    expect(store.get("d", 5)).toBe(4);
  });

  it("scroll offsets round-trip through the shared store", () => {
    sectionStateStore.clear();
    saveScrollOffset("/practice:bank", 420);
    expect(loadScrollOffset("/practice:bank")).toBe(420);
    expect(loadScrollOffset("/practice:hub")).toBe(0);
    saveScrollOffset("/practice:bank", -5);
    expect(loadScrollOffset("/practice:bank")).toBe(420);
    sectionStateStore.clear();
  });

  it("serializes writes in call order even when earlier ones are slow", async () => {
    const enqueue = createWriteChain();
    const landed: string[] = [];
    const slow = enqueue(
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            landed.push("slow");
            resolve();
          }, 30),
        ),
    );
    const clear = enqueue(async () => {
      landed.push("clear");
    });
    await Promise.all([slow, clear]);
    expect(landed).toEqual(["slow", "clear"]);
  });

  it("a failed write does not block later writes", async () => {
    const enqueue = createWriteChain();
    const landed: string[] = [];
    await expect(
      enqueue(async () => {
        throw new Error("disk");
      }),
    ).rejects.toThrow("disk");
    await enqueue(async () => {
      landed.push("after");
    });
    expect(landed).toEqual(["after"]);
  });
});
