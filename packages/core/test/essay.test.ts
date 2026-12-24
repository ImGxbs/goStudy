import { describe, expect, it } from "vitest";

import { EMPTY_COLLECTION, EssayCorrectionSchema, ProfileCollectionSchema } from "../src/index";

const correction = {
  competencies: [
    { id: "C1", score: 120, comment: "Bom." },
    { id: "C2", score: 160, comment: "Bom." },
    { id: "C3", score: 120, comment: "Bom." },
    { id: "C4", score: 160, comment: "Bom." },
    { id: "C5", score: 80, comment: "Detalhar." },
  ],
  total: 640,
  strengths: ["Tese clara"],
  fixes: ["Detalhar a proposta"],
  weakestParagraph: { index: 2, rewrite: "Reescrito.", why: "Mais coeso." },
  overallComment: "Bom texto.",
};

describe("R1.9 essay core schema", () => {
  it("accepts INEP levels with a computed total", () => {
    expect(EssayCorrectionSchema.parse(correction).total).toBe(640);
  });

  it("rejects off-level scores and wrong totals", () => {
    const offLevel = structuredClone(correction);
    offLevel.competencies[0]!.score = 150;
    offLevel.total = 670;
    expect(EssayCorrectionSchema.safeParse(offLevel).success).toBe(false);
    const wrongTotal = { ...correction, total: 1000 };
    expect(EssayCorrectionSchema.safeParse(wrongTotal).success).toBe(false);
  });

  it("profile collection defaults essays to [] for older files", () => {
    const parsed = ProfileCollectionSchema.parse({
      profiles: [],
      preferences: [],
      devices: [],
    });
    expect(parsed.essays).toEqual([]);
    expect(EMPTY_COLLECTION.essays).toEqual([]);
  });
});
