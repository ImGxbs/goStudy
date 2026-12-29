import { describe, expect, it } from "vitest";

import { cleanLessonTitle, dueSplitBySubject } from "./flashcards-home-logic";

const NOW = "2026-12-28T12:00:00.000Z";
const due = (subjectId: string, count: number) =>
  Array.from({ length: count }, () => ({ subjectId, dueAt: "2026-12-28T00:00:00.000Z" }));

describe("dueSplitBySubject", () => {
  it("splits real due cards by subject, top 3 plus rest", () => {
    const split = dueSplitBySubject(
      [
        ...due("mat", 9),
        ...due("fis", 5),
        ...due("por", 3),
        ...due("bio", 2),
        { subjectId: "mat", dueAt: "2027-01-05T00:00:00.000Z" },
      ],
      NOW,
    );
    expect(split.total).toBe(19);
    expect(split.top).toEqual([
      { subjectId: "mat", count: 9 },
      { subjectId: "fis", count: 5 },
      { subjectId: "por", count: 3 },
    ]);
    expect(split.restCount).toBe(2);
  });

  it("is empty when nothing is due", () => {
    expect(dueSplitBySubject(due("mat", 0), NOW)).toEqual({ top: [], restCount: 0, total: 0 });
  });
});

describe("cleanLessonTitle", () => {
  it("strips hashtags for display", () => {
    expect(
      cleanLessonTitle(
        "Geometria - Introdução (6o ano) #matematica #videoaula #youtube #proflemuel",
      ),
    ).toBe("Geometria - Introdução (6o ano)");
  });

  it("keeps a clean title untouched and never returns empty", () => {
    expect(cleanLessonTitle("Funções do 2º grau")).toBe("Funções do 2º grau");
    expect(cleanLessonTitle("#só #hashtags")).toBe("#só #hashtags");
  });
});
