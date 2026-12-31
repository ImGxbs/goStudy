import { describe, expect, it } from "vitest";

import { clearableCacheBytes, sortLargestFirst, summarizeStorage } from "./my-data-logic";

describe("summarizeStorage", () => {
  it("totals the four measured segments with shares", () => {
    const summary = summarizeStorage({
      packBytes: 173,
      figureBytes: 128,
      offlinePackBytes: 74,
      cacheBytes: 37,
    });
    expect(summary.totalBytes).toBe(412);
    expect(summary.isEmpty).toBe(false);
    expect(summary.segments.map((segment) => segment.id)).toEqual([
      "bank",
      "figures",
      "offline",
      "cache",
    ]);
    expect(summary.segments[0]?.share).toBeCloseTo(173 / 412);
    expect(summary.segments.reduce((sum, segment) => sum + segment.share, 0)).toBeCloseTo(1);
  });

  it("factory device: zero total, empty, zero shares (no NaN)", () => {
    const summary = summarizeStorage({
      packBytes: 0,
      figureBytes: 0,
      offlinePackBytes: 0,
      cacheBytes: 0,
    });
    expect(summary.totalBytes).toBe(0);
    expect(summary.isEmpty).toBe(true);
    expect(summary.segments.every((segment) => segment.share === 0)).toBe(true);
  });

  it("clamps negative and non-finite measurements to zero", () => {
    const summary = summarizeStorage({
      packBytes: -5,
      figureBytes: Number.NaN,
      offlinePackBytes: 10.9,
      cacheBytes: Number.POSITIVE_INFINITY,
    });
    expect(summary.totalBytes).toBe(10);
    expect(summary.segments.map((segment) => segment.bytes)).toEqual([0, 0, 10, 0]);
  });
});

describe("clearableCacheBytes", () => {
  it("counts only regenerable categories, never study content", () => {
    expect(
      clearableCacheBytes([
        { bytes: 100, clearable: true },
        { bytes: 999, clearable: false },
        { bytes: 23, clearable: true },
      ]),
    ).toBe(123);
  });
});

describe("sortLargestFirst", () => {
  it("orders by bytes descending, stable on ties, without mutating", () => {
    const rows = [
      { id: "a", bytes: 74 },
      { id: "b", bytes: 173 },
      { id: "c", bytes: 74 },
      { id: "d", bytes: 128 },
    ];
    expect(sortLargestFirst(rows).map((row) => row.id)).toEqual(["b", "d", "a", "c"]);
    expect(rows.map((row) => row.id)).toEqual(["a", "b", "c", "d"]);
  });
});
