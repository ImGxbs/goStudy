import { describe, expect, it } from "vitest";

import { cappedFontWeight } from "./app-text-logic";

describe("cappedFontWeight (One UI 9.0 600/700 hierarchy)", () => {
  it("clamps the print 800 to the One UI cap 700", () => {
    expect(cappedFontWeight("800", 700)).toBe("700");
    expect(cappedFontWeight(800, 700)).toBe("700");
    expect(cappedFontWeight("900", 700)).toBe("700");
  });

  it("leaves weights at or under the cap untouched", () => {
    expect(cappedFontWeight("700", 700)).toBeUndefined();
    expect(cappedFontWeight("600", 700)).toBeUndefined();
    expect(cappedFontWeight("bold", 700)).toBeUndefined();
    expect(cappedFontWeight("normal", 700)).toBeUndefined();
    expect(cappedFontWeight(undefined, 700)).toBeUndefined();
  });

  it("print theme cap 800 passes its own weights through", () => {
    expect(cappedFontWeight("800", 800)).toBeUndefined();
    expect(cappedFontWeight("700", 800)).toBeUndefined();
  });
});
