import { describe, expect, it } from "vitest";

import { parsePredictions, PREDICTION_STORE_CAP } from "./prediction-store-logic";

const entry = (id: string) => ({
  id,
  context: "simulado",
  predictedCorrect: 24,
  totalQuestions: 40,
  predictedAt: "2026-12-23T00:00:00.000Z",
  examId: null,
  subjectId: null,
  actualCorrect: 20,
  completedAt: "2026-12-23T02:00:00.000Z",
});

describe("parsePredictions", () => {
  it("returns empty for null, corrupt or non-array payloads", () => {
    expect(parsePredictions(null)).toEqual([]);
    expect(parsePredictions("{nope")).toEqual([]);
    expect(parsePredictions("{}")).toEqual([]);
  });

  it("keeps valid entries, drops foreign shapes, caps history", () => {
    const raw = JSON.stringify([
      entry("a"),
      { id: 3 },
      { ...entry("b"), context: "other" },
      ...Array.from({ length: PREDICTION_STORE_CAP + 5 }, (_, i) => entry(`x${i}`)),
    ]);
    const parsed = parsePredictions(raw);
    expect(parsed).toHaveLength(PREDICTION_STORE_CAP);
    expect(parsed[parsed.length - 1]?.id).toBe(`x${PREDICTION_STORE_CAP + 4}`);
  });
});
