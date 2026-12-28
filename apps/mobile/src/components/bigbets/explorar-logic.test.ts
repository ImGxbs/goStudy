import { describe, expect, it } from "vitest";

import {
  CHALLENGES,
  formatEquation,
  graphReadings,
  recalledExperiment,
  rememberExperiment,
  sliderRatio,
  sliderValueFromX,
} from "./explorar-logic";

describe("formatEquation", () => {
  it("writes the print state in school notation", () => {
    expect(formatEquation("quadratic", { a: 1, b: 0, c: -4 })).toBe("f(x) = x² − 4");
    expect(formatEquation("quadratic", { a: -2, b: 3, c: 0 })).toBe("f(x) = −2x² + 3x");
    expect(formatEquation("quadratic", { a: 0, b: 0, c: 0 })).toBe("f(x) = 0");
    expect(formatEquation("linear", { a: 1, b: -2, c: 0 })).toBe("f(x) = x − 2");
    expect(formatEquation("sine", { a: 2, b: 1, c: 1 })).toBe("f(x) = 2sen(x) + 1");
  });
});

describe("graphReadings", () => {
  it("finds roots, vertex and opening of x² − 4", () => {
    const readings = graphReadings("quadratic", { a: 1, b: 0, c: -4 });
    expect(readings.roots).toEqual([-2, 2]);
    expect(readings.vertex).toEqual({ x: 0, y: -4 });
    expect(readings.opening).toBe("up");
  });

  it("never invents roots that do not exist", () => {
    expect(graphReadings("quadratic", { a: 1, b: 0, c: 2 }).roots).toEqual([]);
    expect(graphReadings("sine", { a: 1, b: 1, c: 0 }).vertex).toBeNull();
    expect(graphReadings("linear", { a: 2, b: -4, c: 0 }).roots).toEqual([2]);
  });
});

describe("slider math", () => {
  it("snaps touch position to the 0.5 step and clamps", () => {
    expect(sliderValueFromX(0, 200, -5, 5, 0.5)).toBe(-5);
    expect(sliderValueFromX(200, 200, -5, 5, 0.5)).toBe(5);
    expect(sliderValueFromX(130, 200, -5, 5, 0.5)).toBe(1.5);
    expect(sliderValueFromX(999, 200, -5, 5, 0.5)).toBe(5);
    expect(sliderRatio(0, -5, 5)).toBe(0.5);
  });
});

describe("challenges and memory", () => {
  it("challenge presets are inside the slider range", () => {
    for (const challenge of CHALLENGES) {
      for (const value of Object.values(challenge.params)) {
        expect(value).toBeGreaterThanOrEqual(-5);
        expect(value).toBeLessThanOrEqual(5);
      }
    }
  });

  it("remembers the last experiment", () => {
    rememberExperiment("fractions");
    expect(recalledExperiment()).toBe("fractions");
    rememberExperiment("quadratic");
  });
});
