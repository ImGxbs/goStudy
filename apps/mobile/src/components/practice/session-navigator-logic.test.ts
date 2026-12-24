import { describe, expect, it } from "vitest";

import { navigatorEntries, pendingCount } from "./session-navigator-logic";

describe("session navigator (package 2C)", () => {
  it("counts pending and filters to pending plus current", () => {
    const answered = new Set([0, 1, 3]);
    expect(pendingCount(50, answered)).toBe(47);
    expect(navigatorEntries(5, 1, answered, false)).toHaveLength(5);
    expect(navigatorEntries(5, 1, answered, true).map((e) => e.index)).toEqual([1, 2, 4]);
  });

  it("ignores out-of-range answered indexes", () => {
    expect(pendingCount(3, new Set([0, 9, -1]))).toBe(2);
  });
});
