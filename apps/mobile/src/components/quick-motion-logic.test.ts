import { describe, expect, it } from "vitest";
import {
  elasticStretch,
  sliderFraction,
  sliderValueAt,
  statusProgress,
  stepperState,
} from "./quick-motion-logic";

describe("quick motion logic", () => {
  it("snaps slider values inside bounds", () => {
    expect(sliderValueAt(0.62, 0.85, 1.3, 0.05)).toBe(1.15);
    expect(sliderValueAt(2, 0.85, 1.3, 0.05)).toBe(1.3);
    expect(sliderFraction(1.15, 0.85, 1.3)).toBeCloseTo(2 / 3);
  });
  it("only stretches at dragged edges and never reduced", () => {
    expect(elasticStretch(0.5, true, false)).toBe(1);
    expect(elasticStretch(1, true, false)).toBeGreaterThan(1);
    expect(elasticStretch(1, true, true)).toBe(1);
  });
  it("derives stepper and honest status progress", () => {
    expect([0, 1, 2].map((i) => stepperState(i, 1))).toEqual(["done", "current", "upcoming"]);
    expect(statusProgress("loading")).toBe(0.35);
    expect(statusProgress("success", 0.2)).toBe(1);
    expect(statusProgress("idle", 0.8)).toBe(0);
  });
});
