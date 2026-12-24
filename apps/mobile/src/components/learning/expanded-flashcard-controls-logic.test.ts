import { describe, expect, it } from "vitest";

import { flashcardNavWidths, navLabelsFit } from "./expanded-flashcard-controls-logic";

describe("expanded flashcard bottom controls", () => {
  it("gives previous/next more width than the short flip label", () => {
    const [previous, flip, next] = flashcardNavWidths(345, 8);
    expect(previous).toBeGreaterThan(flip);
    expect(next).toBeGreaterThan(flip);
    expect(previous + flip + next).toBeCloseTo(345 - 16);
  });

  it("fits pt-BR labels on one line at phone widths and large font", () => {
    // Card width = window - 32dp backdrop padding; label 14sp,
    // up to 1.3 user font scale.
    for (const windowWidth of [360, 393, 412]) {
      expect(navLabelsFit(windowWidth - 32, 8, ["Anterior", "Virar", "Próxima"], 14)).toBe(true);
      expect(navLabelsFit(windowWidth - 32, 8, ["Anterior", "Virar", "Próxima"], 14 * 1.3)).toBe(
        true,
      );
    }
  });

  it("fits en-US labels on one line at phone widths and large font", () => {
    for (const windowWidth of [360, 393, 412]) {
      expect(navLabelsFit(windowWidth - 32, 8, ["Previous", "Flip", "Next"], 14 * 1.3)).toBe(true);
    }
  });
});
