import { describe, expect, it } from "vitest";

import {
  radioAccessibilityState,
  spokenLabel,
  switchAccessibilityState,
  validRadioPosition,
} from "./accessibility-logic";
import { PRINT_FONT, resolveTextFont } from "./app-text-logic";

describe("alternative radio semantics (slice 4)", () => {
  it("selected alternative announces checked + selected", () => {
    expect(radioAccessibilityState(true)).toEqual({
      selected: true,
      checked: true,
      disabled: false,
    });
    expect(radioAccessibilityState(false, true)).toEqual({
      selected: false,
      checked: false,
      disabled: true,
    });
  });

  it("position is 1-based inside the group (2 of 5)", () => {
    expect(validRadioPosition({ index: 1, total: 5 })).toEqual({ position: 2, total: 5 });
    expect(validRadioPosition({ index: 0, total: 2 })).toEqual({ position: 1, total: 2 });
    expect(validRadioPosition({ index: 4, total: 5 })).toEqual({ position: 5, total: 5 });
  });

  it("invalid/single positions announce nothing extra", () => {
    expect(validRadioPosition(undefined)).toBeNull();
    expect(validRadioPosition({ index: 0, total: 1 })).toBeNull();
    expect(validRadioPosition({ index: 5, total: 5 })).toBeNull();
    expect(validRadioPosition({ index: -1, total: 5 })).toBeNull();
  });

  it("spoken label joins letter, text and position", () => {
    expect(spokenLabel(["B) 42", "alternativa 2 de 5", null])).toBe("B) 42. alternativa 2 de 5");
    expect(spokenLabel(["  ", undefined])).toBe("");
  });
});

describe("switch toggle semantics (slice 4)", () => {
  it("on/off rides on checked", () => {
    expect(switchAccessibilityState(true)).toEqual({ checked: true, disabled: false });
    expect(switchAccessibilityState(false)).toEqual({ checked: false, disabled: false });
  });
});

describe("per-theme font resolution (slice 4)", () => {
  it("print theme maps weight to the bundled Noto Sans files", () => {
    expect(resolveTextFont("NotoSans", undefined, "400")).toEqual({
      fontFamily: PRINT_FONT.regular,
      fontWeight: "normal",
    });
    expect(resolveTextFont("NotoSans", undefined, "600").fontFamily).toBe(PRINT_FONT.semiBold);
    expect(resolveTextFont("NotoSans", undefined, "800").fontFamily).toBe(PRINT_FONT.bold);
    expect(resolveTextFont("NotoSans", undefined, undefined).fontFamily).toBe(PRINT_FONT.regular);
  });

  it("authentic themes use the system face, never forced Noto Sans", () => {
    for (const weight of ["400", "700", "800"]) {
      expect(resolveTextFont("System", undefined, weight)).toEqual({
        fontFamily: undefined,
        fontWeight: undefined,
      });
    }
    // A stray print family in a style does not leak either.
    expect(resolveTextFont("System", "NotoSans-Bold", "700").fontFamily).toBeUndefined();
  });

  it("explicit families (math notation) win in every theme", () => {
    expect(resolveTextFont("NotoSans", "MathFont", "700")).toEqual({
      fontFamily: "MathFont",
      fontWeight: undefined,
    });
    expect(resolveTextFont("System", "MathFont", "400").fontFamily).toBe("MathFont");
  });
});
