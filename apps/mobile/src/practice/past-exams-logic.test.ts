import { describe, expect, it } from "vitest";

import {
  buildPastExamCatalog,
  parsePastExamRef,
  pastExamRefFromExplanation,
  pastExamTimeLimitSeconds,
  type PastExamCandidate,
} from "./past-exams-logic";

function candidate(
  externalId: string,
  bancaNome = "ETEC",
  year: number | null = 2024,
  local = false,
): PastExamCandidate<string> {
  return { item: externalId, externalId, bancaNome, year, sourceUrl: null, local };
}

describe("parsePastExamRef", () => {
  it("parses expanded and official-archive ids to the same ETEC edition", () => {
    expect(parsePastExamRef("expanded:etec-2024-1s-q008")).toEqual({
      groupKey: "etec-2024-1",
      number: 8,
      subItem: null,
    });
    expect(parsePastExamRef("expanded:cotuca-2025-q002b")).toEqual({
      groupKey: "cotuca-2025",
      number: 2,
      subItem: "b",
    });
    expect(parsePastExamRef("official:etec-2027-2027/1-q48-1pnbx0e")).toEqual({
      groupKey: "etec-2027-1",
      number: 48,
      subItem: null,
    });
  });

  it("rejects unofficial providers and ids without a number", () => {
    expect(parsePastExamRef("oab:2010-01_13")).toBeNull();
    expect(parsePastExamRef("mmmlu:PT_BR:anatomy:100")).toBeNull();
    expect(parsePastExamRef("expanded:etec-2024-1s")).toBeNull();
  });

  it("reads the ref from a saved provenance block", () => {
    expect(
      pastExamRefFromExplanation(
        "ETEC 2024\nFonte: https://example.test\nref:expanded:etec-2024-1s-q008",
      ),
    ).toEqual({ groupKey: "etec-2024-1", number: 8, subItem: null });
  });
});

describe("buildPastExamCatalog", () => {
  it("keeps original order and reports exact missing numbers", () => {
    const rows = [3, 1, 2, 5, 6, 7, 8, 9, 10, 11].map((n) =>
      candidate(`expanded:etec-2024-1s-q${String(n).padStart(3, "0")}`),
    );
    const [entry] = buildPastExamCatalog(rows);
    expect(entry!.slots.map((slot) => slot.number)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10, 11]);
    expect(entry!.expected).toBe(50);
    expect(entry!.complete).toBe(false);
    expect(entry!.missingNumbers).toContain(4);
    expect(entry!.missingNumbers).toHaveLength(40);
    expect(entry!.title).toContain("ETEC");
  });

  it("only calls a booklet complete when the known format is fully present", () => {
    const rows = Array.from({ length: 36 }, (_, i) =>
      candidate(`expanded:cotuca-2025-q${String(i + 1).padStart(3, "0")}`, "COTUCA", 2025),
    );
    const [entry] = buildPastExamCatalog(rows);
    expect(entry!.complete).toBe(true);
    expect(entry!.missingNumbers).toEqual([]);
    expect(entry!.coverage).toBe(1);
  });

  it("handles ENEM day 2 numbering starting at 91", () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      candidate(`expanded:enem-inep-2019-d2-azul-q${91 + i}`, "ENEM", 2019),
    );
    const [entry] = buildPastExamCatalog(rows);
    expect(entry!.firstNumber).toBe(91);
    expect(entry!.expected).toBe(90);
    expect(entry!.missingNumbers[0]).toBe(103);
    expect(entry!.durationMinutes).toBe(300);
  });

  it("year-dependent formats do not overstate old booklets", () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(`expanded:fuvest-2006-q${String(i + 1).padStart(3, "0")}`, "FUVEST", 2006),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(`expanded:cotil-2017-q${String(i + 1).padStart(3, "0")}`, "COTIL", 2017),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(
          `expanded:unicamp-2012-f12012qz-q${String(i + 1).padStart(3, "0")}`,
          "UNICAMP",
          2012,
        ),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(
          `expanded:unicamp-2025-f12025q-z-q${String(i + 1).padStart(3, "0")}`,
          "UNICAMP",
          2025,
        ),
      ),
    ];
    const byId = new Map(buildPastExamCatalog(rows).map((entry) => [entry.id, entry]));
    expect(byId.get("fuvest-2006")!.expected).toBe(100);
    expect(byId.get("cotil-2017")!.expected).toBe(50);
    expect(byId.get("unicamp-2012-f12012qz")!.expected).toBe(48);
    expect(byId.get("unicamp-2025-f12025q-z")!.expected).toBe(72);
  });

  it("local saved copy wins the slot and small groups are excluded", () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) =>
        candidate(`expanded:etec-2024-1s-q${String(i + 1).padStart(3, "0")}`),
      ),
      { ...candidate("expanded:etec-2024-1s-q001", "ETEC", 2024, true), item: "local-q1" },
      candidate("expanded:cotil-2017-q001", "COTIL", 2017),
    ];
    const catalog = buildPastExamCatalog(rows);
    expect(catalog).toHaveLength(1);
    expect(catalog[0]!.slots[0]!.item).toBe("local-q1");
  });
});

describe("ETEC remaining editions (2026-12-26)", () => {
  const etecRows = (edition: string, count: number, annulled: number[] = []) =>
    Array.from({ length: count }, (_, i) => ({
      ...candidate(
        `official:etec-${edition.slice(0, 4)}-${edition}-q${i + 1}-hash${i + 1}`,
        "ETEC",
        Number(edition.slice(0, 4)),
      ),
      annulled: annulled.includes(i + 1),
    }));

  it("ETEC 2023/1 is complete at 40 with the official 180-minute timer", () => {
    const [entry] = buildPastExamCatalog(etecRows("2023/1", 40));
    expect(entry!.expected).toBe(40);
    expect(entry!.durationMinutes).toBe(180);
    expect(entry!.complete).toBe(true);
    expect(entry!.missingNumbers).toEqual([]);
    expect(pastExamTimeLimitSeconds(entry!)).toEqual({ seconds: 180 * 60, kind: "official" });
    // 2023/2 restored the standard format: edition-keyed, not year.
    const [next] = buildPastExamCatalog(etecRows("2023/2", 50));
    expect(next!.expected).toBe(50);
    expect(next!.durationMinutes).toBe(240);
    expect(next!.complete).toBe(true);
  });

  it("annulled slots occupy their place and the booklet stays complete", () => {
    const [entry] = buildPastExamCatalog(etecRows("2017/2", 50, [30, 31]));
    expect(entry!.complete).toBe(true);
    expect(entry!.available).toBe(50);
    expect(entry!.annulledNumbers).toEqual([30, 31]);
    expect(entry!.slots[29]).toMatchObject({ number: 30, annulled: true });
    expect(entry!.slots[28]).toMatchObject({ number: 29, annulled: false });
    expect(pastExamTimeLimitSeconds(entry!)).toEqual({ seconds: 240 * 60, kind: "official" });
    const [single] = buildPastExamCatalog(etecRows("2020/1", 50, [23]));
    expect(single!.complete).toBe(true);
    expect(single!.annulledNumbers).toEqual([23]);
  });

  it("all 25 ETEC editions from the seed catalog as complete", async () => {
    const { loadQuestionSeedCandidates } = await import("./question-seed-logic");
    const seed = await loadQuestionSeedCandidates();
    const catalog = buildPastExamCatalog(
      seed
        .filter((c) => c.provenanceTier === "official" && !c.merged)
        .map((c) => ({
          item: c.externalId,
          externalId: c.externalId,
          bancaNome: c.bancaNome,
          year: c.year,
          sourceUrl: c.sourceUrl,
          annulled: c.annulled === true,
        })),
    );
    const etec = catalog.filter((entry) => entry.bancaNome === "ETEC");
    expect(etec).toHaveLength(25);
    expect(etec.every((entry) => entry.complete)).toBe(true);
    expect(etec.reduce((sum, entry) => sum + entry.available, 0)).toBe(1240);
    const byId = new Map(etec.map((entry) => [entry.id, entry]));
    expect(byId.get("etec-2023-1")).toMatchObject({ available: 40, expected: 40 });
    expect(pastExamTimeLimitSeconds(byId.get("etec-2023-1")!)).toEqual({
      seconds: 180 * 60,
      kind: "official",
    });
    expect(byId.get("etec-2020-1")!.annulledNumbers).toEqual([23]);
    expect(byId.get("etec-2017-2")!.annulledNumbers).toEqual([30, 31]);
    expect(byId.get("etec-2025-2")).toMatchObject({ available: 50, expected: 50, complete: true });
  }, 60_000);
});

describe("ENEM complete blue booklets (2026-12-26)", () => {
  it("all 53 ENEM blue booklets catalog as complete 90-slot exams", async () => {
    const { loadQuestionSeedCandidates } = await import("./question-seed-logic");
    const seed = await loadQuestionSeedCandidates();
    const catalog = buildPastExamCatalog(
      seed
        .filter((c) => c.provenanceTier === "official" && !c.merged)
        .map((c) => ({
          item: c.externalId,
          externalId: c.externalId,
          bancaNome: c.bancaNome,
          year: c.year,
          sourceUrl: c.sourceUrl,
          annulled: c.annulled === true,
        })),
    );
    const enem = catalog.filter((e) => e.bancaNome === "ENEM");
    expect(enem).toHaveLength(53);
    expect(
      enem.every(
        (e) =>
          e.complete && e.available === 90 && e.expected === 90 && e.missingNumbers.length === 0,
      ),
    ).toBe(true);
    expect(enem.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(12);
    const byId = new Map(enem.map((e) => [e.id, e]));
    expect(byId.get("enem-inep-2009-d1-azul")!.durationMinutes).toBe(270);
    expect(byId.get("enem-inep-2009-d2-azul")!.durationMinutes).toBe(330);
    expect(byId.get("enem-inep-2017-d1-azul-ingles")!.durationMinutes).toBe(330);
    expect(byId.get("enem-inep-2017-d2-azul")!.durationMinutes).toBe(270);
    expect(byId.get("enem-inep-2026-d1-azul-espanhol")!.durationMinutes).toBe(330);
    expect(byId.get("enem-inep-2026-d2-azul")!.durationMinutes).toBe(300);
    expect(byId.get("enem-inep-2026-d2-azul")!.annulledNumbers).toEqual([159]);
    expect(seed.filter((c) => c.bancaNome === "ENEM")).toHaveLength(3325);
    expect(seed.filter((c) => c.bancaNome === "ENEM" && c.annulled)).toHaveLength(12);
  }, 60_000);
});

describe("pastExamTimeLimitSeconds", () => {
  it("official time only for a complete booklet", () => {
    expect(
      pastExamTimeLimitSeconds({
        available: 50,
        expected: 50,
        durationMinutes: 240,
        complete: true,
      }),
    ).toEqual({ seconds: 240 * 60, kind: "official" });
    expect(
      pastExamTimeLimitSeconds({
        available: 25,
        expected: 50,
        durationMinutes: 240,
        complete: false,
      }),
    ).toEqual({ seconds: 120 * 60, kind: "proportional" });
    expect(
      pastExamTimeLimitSeconds({
        available: 20,
        expected: null,
        durationMinutes: null,
        complete: false,
      }),
    ).toEqual({ seconds: 60 * 60, kind: "training" });
  });
});

describe("FUVEST complete 1ª fase booklets (2026-12-26)", () => {
  it("all 23 FUVEST booklets catalog as complete", async () => {
    const { loadQuestionSeedCandidates } = await import("./question-seed-logic");
    const seed = await loadQuestionSeedCandidates();
    const catalog = buildPastExamCatalog(
      seed
        .filter((c) => c.provenanceTier === "official" && !c.merged)
        .map((c) => ({
          item: c.externalId,
          externalId: c.externalId,
          bancaNome: c.bancaNome,
          year: c.year,
          sourceUrl: c.sourceUrl,
          annulled: c.annulled === true,
        })),
    );
    const fuvest = catalog.filter((e) => e.bancaNome === "FUVEST");
    expect(fuvest).toHaveLength(23);
    expect(fuvest.every((e) => e.complete && e.missingNumbers.length === 0)).toBe(true);
    expect(fuvest.reduce((sum, e) => sum + e.available, 0)).toBe(2080);
    expect(fuvest.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(5);
    const byId = new Map(fuvest.map((e) => [e.id, e]));
    expect(byId.get("fuvest-2005-prova-primeira-fase")).toMatchObject({
      available: 100,
      expected: 100,
      durationMinutes: 300,
    });
    expect(byId.get("fuvest-2026-fase1-prova-v1")!.annulledNumbers).toEqual([3]);
    expect(byId.get("fuvest-2027-fase1-prova-v1")).toMatchObject({
      available: 80,
      expected: 80,
      durationMinutes: 300,
    });
    expect(byId.get("fuvest-2027-fase1-prova-v1")!.annulledNumbers).toEqual([23]);
    const rows = seed.filter((c) => c.bancaNome === "FUVEST");
    expect(rows).toHaveLength(2080);
    expect(rows.filter((c) => c.annulled)).toHaveLength(5);
    const double = rows.find((c) =>
      c.externalId.includes("fuvest-2024-primeira-fase-prova-k-q009"),
    );
    expect(double?.payload).toMatchObject({ correctIndex: 3, alsoCorrectIndices: [4] });
  }, 60_000);
});

describe("COTUCA complete objective booklets (2026-12-26)", () => {
  it("all 17 COTUCA booklets catalog as complete", async () => {
    const { loadQuestionSeedCandidates } = await import("./question-seed-logic");
    const seed = await loadQuestionSeedCandidates();
    const catalog = buildPastExamCatalog(
      seed
        .filter((c) => c.provenanceTier === "official" && !c.merged)
        .map((c) => ({
          item: c.externalId,
          externalId: c.externalId,
          bancaNome: c.bancaNome,
          year: c.year,
          sourceUrl: c.sourceUrl,
          annulled: c.annulled === true,
        })),
    );
    const cotuca = catalog.filter((e) => e.bancaNome === "COTUCA");
    expect(cotuca).toHaveLength(17);
    expect(cotuca.every((e) => e.complete && e.missingNumbers.length === 0)).toBe(true);
    expect(cotuca.reduce((sum, e) => sum + e.available, 0)).toBe(600);
    expect(cotuca.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(1);
    const byId = new Map(cotuca.map((e) => [e.id, e]));
    expect(byId.get("cotuca-2022")).toMatchObject({
      available: 24,
      expected: 24,
      durationMinutes: 150,
    });
    expect(byId.get("cotuca-2027")).toMatchObject({
      available: 36,
      expected: 36,
      durationMinutes: 210,
    });
    expect(byId.get("cotuca-2020")!.annulledNumbers).toEqual([19]);
    const rows = seed.filter((c) => c.bancaNome === "COTUCA");
    expect(rows).toHaveLength(600);
    expect(rows.filter((c) => c.annulled)).toHaveLength(1);
  }, 60_000);
});
