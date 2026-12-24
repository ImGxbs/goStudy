import { describe, expect, it } from "vitest";

import { focusedFieldScrollY, isKeyboardOpen, shouldHideFloatingActions } from "./keyboard-logic";

describe("keyboard visibility (M7)", () => {
  it("treats real Samsung/Gboard heights as open, artifacts as closed", () => {
    expect(isKeyboardOpen(320)).toBe(true);
    expect(isKeyboardOpen(80)).toBe(true);
    expect(isKeyboardOpen(40)).toBe(false);
    expect(isKeyboardOpen(0)).toBe(false);
    expect(shouldHideFloatingActions(300)).toBe(true);
    expect(shouldHideFloatingActions(0)).toBe(false);
  });
});

describe("focusedFieldScrollY (scroll-to-focused)", () => {
  const base = { scrollY: 0, viewportHeight: 500, contentHeight: 2000 };

  it("does not jump when the field is already fully visible", () => {
    expect(focusedFieldScrollY({ ...base, fieldY: 100, fieldHeight: 56 })).toBeNull();
  });

  it("scrolls a bottom field (essay/annotation/search) above the keyboard", () => {
    // Field at 700..756, viewport shows 0..500: target puts its
    // bottom + 24 margin at the viewport bottom.
    expect(focusedFieldScrollY({ ...base, fieldY: 700, fieldHeight: 56 })).toBe(280);
  });

  it("scrolls up when the field is above the visible area", () => {
    expect(focusedFieldScrollY({ ...base, scrollY: 600, fieldY: 300, fieldHeight: 56 })).toBe(276);
  });

  it("aligns the top of a field taller than the viewport (font 1.3 essay)", () => {
    expect(focusedFieldScrollY({ ...base, fieldY: 700, fieldHeight: 520 })).toBe(676);
  });

  it("clamps to the scrollable range and ignores a zero viewport", () => {
    expect(focusedFieldScrollY({ ...base, fieldY: 1950, fieldHeight: 56 })).toBe(1500);
    expect(
      focusedFieldScrollY({ ...base, viewportHeight: 0, fieldY: 700, fieldHeight: 56 }),
    ).toBeNull();
  });
});
