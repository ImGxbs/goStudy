import { describe, expect, it } from "vitest";

import {
  gradeThrowDirection,
  stackDragRotation,
  stackLayer,
  stackPeekCount,
  stackReleaseAction,
  stackRiseProgress,
  stackThrowDistance,
  STACK_MAX_ROTATION,
  STACK_THROW_THRESHOLD,
} from "./card-stack-logic";

describe("card stack release", () => {
  it("throws to the next card past the left threshold", () => {
    expect(stackReleaseAction(-STACK_THROW_THRESHOLD, 0, true, true)).toBe("next");
    expect(stackReleaseAction(-200, 0, true, false)).toBe("next");
  });

  it("brings the previous card back past the right threshold", () => {
    expect(stackReleaseAction(STACK_THROW_THRESHOLD, 0, true, true)).toBe("previous");
  });

  it("springs back below the threshold", () => {
    expect(stackReleaseAction(-40, 0, true, true)).toBe("return");
    expect(stackReleaseAction(40, 0.1, true, true)).toBe("return");
    expect(stackReleaseAction(0, 0, true, true)).toBe("return");
  });

  it("commits on a flick before the threshold", () => {
    expect(stackReleaseAction(-40, -0.8, true, true)).toBe("next");
    expect(stackReleaseAction(40, 0.8, true, true)).toBe("previous");
  });

  it("ignores a flick without real travel (tap jitter)", () => {
    expect(stackReleaseAction(-8, -1.2, true, true)).toBe("return");
    expect(stackReleaseAction(8, 1.2, true, true)).toBe("return");
  });

  it("clamps at the deck ends", () => {
    expect(stackReleaseAction(-300, -2, false, true)).toBe("return");
    expect(stackReleaseAction(300, 2, true, false)).toBe("return");
  });
});

describe("card stack geometry", () => {
  it("rotates with the finger, capped both ways", () => {
    expect(stackDragRotation(0)).toBe(0);
    expect(stackDragRotation(100)).toBeCloseTo(5.5);
    expect(stackDragRotation(-100)).toBeCloseTo(-5.5);
    expect(stackDragRotation(1000)).toBe(STACK_MAX_ROTATION);
    expect(stackDragRotation(-1000)).toBe(-STACK_MAX_ROTATION);
  });

  it("deeper layers are smaller, lower, counter-rotated and dimmer", () => {
    const one = stackLayer(1);
    const two = stackLayer(2);
    expect(two.scale).toBeLessThan(one.scale);
    expect(two.translateY).toBeGreaterThan(one.translateY);
    expect(Math.sign(two.rotateDeg)).not.toBe(Math.sign(one.rotateDeg));
    expect(two.opacity).toBeLessThan(one.opacity);
    expect(one.scale).toBeLessThan(1);
  });

  it("peeks at most two cards behind the top", () => {
    expect(stackPeekCount(0)).toBe(0);
    expect(stackPeekCount(1)).toBe(1);
    expect(stackPeekCount(9)).toBe(2);
    expect(stackPeekCount(-3)).toBe(0);
  });

  it("the card underneath rises as the top is dragged away", () => {
    expect(stackRiseProgress(0)).toBe(0);
    expect(stackRiseProgress(-80)).toBeGreaterThan(0.4);
    expect(stackRiseProgress(80)).toBe(stackRiseProgress(-80));
    expect(stackRiseProgress(-400)).toBe(1);
  });

  it("throws the outgoing card completely off screen (no wedge)", () => {
    // Centered card: its trailing edge must pass the screen edge.
    for (const [windowWidth, cardWidth] of [
      [412, 380],
      [360, 328],
      [800, 520],
    ] as const) {
      const travel = stackThrowDistance(windowWidth, cardWidth);
      const trailingEdge = windowWidth / 2 + cardWidth / 2 - travel;
      expect(trailingEdge).toBeLessThan(-40);
    }
  });

  it("grades toss left for again/hard and right for good/easy", () => {
    expect(gradeThrowDirection("again")).toBe(-1);
    expect(gradeThrowDirection("hard")).toBe(-1);
    expect(gradeThrowDirection("good")).toBe(1);
    expect(gradeThrowDirection("easy")).toBe(1);
  });
});
