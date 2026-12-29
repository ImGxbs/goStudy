/** Primeira vitória B pure logic: segments, density defense, dots. */
import { describe, expect, it } from "vitest";

import {
  FIRST_WIN_SEGMENTS,
  intentionForSegment,
  questionDots,
  segmentForIntention,
  victoryDensity,
  weekDots,
} from "./first-win-b-logic";

describe("Manhã/Noite segments map onto existing presets", () => {
  it("morning is the wake preset at 7h30, night the after-dinner plan at 19h30", () => {
    expect(FIRST_WIN_SEGMENTS).toEqual([
      { id: "morning", intentionId: "wake", hour: 7, minute: 30 },
      { id: "night", intentionId: "after-dinner", hour: 19, minute: 30 },
    ]);
    expect(intentionForSegment("morning")).toBe("wake");
    expect(intentionForSegment("night")).toBe("after-dinner");
  });

  it("stored intentions read back; midday plans map to no segment (never silently remapped)", () => {
    expect(segmentForIntention("wake")).toBe("morning");
    expect(segmentForIntention("after-dinner")).toBe("night");
    expect(segmentForIntention("after-lunch")).toBeNull();
    expect(segmentForIntention("after-school-work")).toBeNull();
    expect(segmentForIntention(null)).toBeNull();
  });
});

describe("victory density defense (tile shrinks, then preview, bar never leaves)", () => {
  it("tall phone at normal font is full", () => {
    expect(victoryDensity({ windowHeight: 915, fontScale: 1 })).toBe("full");
    expect(victoryDensity({ windowHeight: 844, fontScale: 1 })).toBe("full");
  });

  it("short window drops to compact, then tight", () => {
    expect(victoryDensity({ windowHeight: 700, fontScale: 1 })).toBe("compact");
    expect(victoryDensity({ windowHeight: 600, fontScale: 1 })).toBe("tight");
  });

  it("large system font shrinks the effective height", () => {
    expect(victoryDensity({ windowHeight: 915, fontScale: 1.3 })).toBe("compact");
    expect(victoryDensity({ windowHeight: 800, fontScale: 1.3 })).toBe("tight");
    expect(victoryDensity({ windowHeight: 800, fontScale: 0 })).toBe("compact");
  });
});

describe("question dots (1 de 3 + pontos, no duplicated bar)", () => {
  it("fresh session: current first, rest upcoming", () => {
    expect(questionDots({ answered: [], currentIndex: 0 })).toEqual([
      "current",
      "upcoming",
      "upcoming",
    ]);
  });

  it("answered slots read correct/missed, next slot is current", () => {
    expect(questionDots({ answered: [true, false], currentIndex: 2 })).toEqual([
      "correct",
      "missed",
      "current",
    ]);
  });

  it("all answered: no current dot remains", () => {
    expect(questionDots({ answered: [true, true, false], currentIndex: 2 })).toEqual([
      "correct",
      "correct",
      "missed",
    ]);
  });
});

describe("week dots fused into the hero", () => {
  it("day 1 endowed, later days fill without un-filling", () => {
    expect(weekDots(1)).toEqual([true, false, false, false, false, false, false]);
    expect(weekDots(7)).toEqual([true, true, true, true, true, true, true]);
    expect(weekDots(0)).toEqual(weekDots(1));
    expect(weekDots(99)).toEqual(weekDots(7));
  });
});
