import { describe, expect, it } from "vitest";

import { dedupeOptionsByValue } from "./option-dedupe";

describe("dedupeOptionsByValue (duplicate key 420 regression)", () => {
  it("keeps the first occurrence of each value, order preserved", () => {
    const options = [
      { value: "420", label: "first" },
      { value: "10", label: "ten" },
      { value: "420", label: "duplicate" },
      { value: "10", label: "duplicate ten" },
    ];
    expect(dedupeOptionsByValue(options)).toEqual([
      { value: "420", label: "first" },
      { value: "10", label: "ten" },
    ]);
  });

  it("returns an empty list for no options and does not mutate input", () => {
    const options = [{ value: "a", label: "A" }];
    expect(dedupeOptionsByValue([])).toEqual([]);
    expect(dedupeOptionsByValue(options)).toEqual(options);
    expect(options).toHaveLength(1);
  });
});
