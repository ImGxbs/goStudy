import { describe, expect, it } from "vitest";

import {
  buildPastExamCatalog,
  filterPastExamsByLevel,
  isolateBatchFailures,
  pastExamLevel,
  pastExamLevels,
  parsePastExamRef,
  pastExamRefFromExplanation,
  pastExamTimeLimitSeconds,
  resolveFreshPastExamEntry,
  stalePastExamPackVersions,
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

describe("CEFET-MG formats by era from pack metadata (2026-12-30)", () => {
  // No CEFET-MG branch exists in knownFormat anymore: the
  // format arrives inside the content pack (boards.json).
  const cefetFormats = [
    {
      bancaNome: "CEFET-MG",
      yearFrom: 2005,
      yearTo: 2020,
      expected: 60,
      durationMinutes: 180,
      firstNumber: 1,
      boardOrder: 9,
      licenseAttribution: "CEFET-MG · fins didáticos",
    },
    {
      bancaNome: "CEFET-MG",
      yearFrom: 2022,
      yearTo: 2023,
      expected: 40,
      durationMinutes: 180,
      firstNumber: 1,
      boardOrder: 9,
    },
    {
      bancaNome: "CEFET-MG",
      groupKey: "cefetmg-2024",
      expected: 60,
      durationMinutes: 180,
      firstNumber: 1,
      boardOrder: 9,
    },
    {
      bancaNome: "CEFET-MG",
      yearFrom: 2025,
      yearTo: 2026,
      expected: 50,
      durationMinutes: 180,
      firstNumber: 1,
      boardOrder: 9,
    },
  ];
  const cefetRows = (year: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      candidate(`expanded:cefetmg-${year}-q${String(i + 1).padStart(3, "0")}`, "CEFET-MG", year),
    );

  it("60/180 through 2020 and in 2024, 40/180 in 2022-2023, 50/180 from 2025", () => {
    const catalog = buildPastExamCatalog(
      [
        ...cefetRows(2008, 60),
        ...cefetRows(2020, 60),
        ...cefetRows(2022, 40),
        ...cefetRows(2023, 40),
        ...cefetRows(2024, 60),
        ...cefetRows(2025, 50),
        ...cefetRows(2026, 50),
      ],
      { boardFormats: cefetFormats },
    );
    const byId = new Map(catalog.map((entry) => [entry.id, entry]));
    for (const [id, expected] of [
      ["cefetmg-2008", 60],
      ["cefetmg-2020", 60],
      ["cefetmg-2022", 40],
      ["cefetmg-2023", 40],
      ["cefetmg-2024", 60],
      ["cefetmg-2025", 50],
      ["cefetmg-2026", 50],
    ] as const) {
      expect(byId.get(id)).toMatchObject({
        available: expected,
        expected,
        durationMinutes: 180,
        complete: true,
        missingNumbers: [],
      });
      expect(pastExamTimeLimitSeconds(byId.get(id)!)).toEqual({
        seconds: 180 * 60,
        kind: "official",
      });
    }
  });

  it("partial CEFET-MG booklet reports exact missing numbers and proportional time", () => {
    const rows = cefetRows(2025, 50).filter((_, i) => i !== 49);
    const [entry] = buildPastExamCatalog(rows, { boardFormats: cefetFormats });
    expect(entry).toMatchObject({ available: 49, expected: 50, complete: false });
    expect(entry!.missingNumbers).toEqual([50]);
    expect(pastExamTimeLimitSeconds(entry!)).toEqual({
      seconds: Math.ceil((180 * 60 * 49) / 50),
      kind: "proportional",
    });
  });

  it("2021 had no booklet (histórico + sorteio): format stays unknown, never complete", () => {
    const [entry] = buildPastExamCatalog(cefetRows(2021, 40), { boardFormats: cefetFormats });
    expect(entry).toMatchObject({ expected: null, durationMinutes: null, complete: false });
    expect(pastExamTimeLimitSeconds(entry!)).toEqual({
      seconds: 40 * 3 * 60,
      kind: "training",
    });
  });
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

describe("UNICAMP complete booklets (2026-12-26)", () => {
  it("all 26 UNICAMP booklets catalog as complete", async () => {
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
    const unicamp = catalog.filter((e) => e.bancaNome === "UNICAMP");
    expect(unicamp).toHaveLength(26);
    expect(unicamp.every((e) => e.complete && e.missingNumbers.length === 0)).toBe(true);
    expect(unicamp.reduce((sum, e) => sum + e.available, 0)).toBe(1708);
    expect(unicamp.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(7);
    const byId = new Map(unicamp.map((e) => [e.id, e]));
    expect(byId.get("unicamp-2011-1fase")).toMatchObject({
      available: 48,
      expected: 48,
      durationMinutes: 300,
    });
    expect(byId.get("unicamp-2021-1fase-dia1")).toMatchObject({
      available: 72,
      expected: 72,
      durationMinutes: 240,
    });
    expect(byId.get("unicamp-2021-1fase-dia2")!.annulledNumbers).toEqual([48]);
    expect(byId.get("unicamp-2019-1fase")!.annulledNumbers).toEqual([60]);
    expect(byId.get("unicamp-2025-indigena")).toMatchObject({
      available: 50,
      expected: 50,
      durationMinutes: null,
    });
    expect(byId.get("unicamp-2022-indigena")!.annulledNumbers).toEqual([23]);
    const rows = seed.filter((c) => c.bancaNome === "UNICAMP");
    expect(rows).toHaveLength(1708);
    expect(rows.filter((c) => c.annulled)).toHaveLength(7);
    expect(
      rows.every(
        (c) =>
          c.type === "multiple_choice" && (c.payload as { options: string[] }).options.length === 4,
      ),
    ).toBe(true);
  }, 60_000);
});

describe("COTIL complete objective booklets (2026-12-26)", () => {
  it("all 8 COTIL booklets catalog as complete", async () => {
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
    const cotil = catalog.filter((e) => e.bancaNome === "COTIL");
    expect(cotil).toHaveLength(8);
    expect(cotil.every((e) => e.complete && e.missingNumbers.length === 0)).toBe(true);
    expect(cotil.reduce((sum, e) => sum + e.available, 0)).toBe(384);
    expect(cotil.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(1);
    const byId = new Map(cotil.map((e) => [e.id, e]));
    expect(byId.get("cotil-2016")).toMatchObject({
      available: 50,
      expected: 50,
      durationMinutes: 180,
    });
    expect(byId.get("cotil-2019")).toMatchObject({
      available: 50,
      expected: 50,
      durationMinutes: 180,
    });
    expect(byId.get("cotil-2023")).toMatchObject({
      available: 40,
      expected: 40,
      durationMinutes: 180,
    });
    expect(byId.get("cotil-2023")!.annulledNumbers).toEqual([23]);
    expect(byId.get("cotil-2026")).toMatchObject({
      available: 48,
      expected: 48,
      durationMinutes: 210,
    });
    const rows = seed.filter((c) => c.bancaNome === "COTIL");
    expect(rows).toHaveLength(384);
    expect(rows.filter((c) => c.annulled)).toHaveLength(1);
    // 2016 is the only 5-alternative edition.
    expect(
      rows
        .filter((c) => c.year === 2016)
        .every((c) => (c.payload as { options: string[] }).options.length === 5),
    ).toBe(true);
    expect(
      rows
        .filter((c) => c.year !== 2016)
        .every((c) => (c.payload as { options: string[] }).options.length === 4),
    ).toBe(true);
    // 2018 Q36 officially accepts a and b.
    const dual = rows.find((c) => c.externalId.includes("cotil-2018-q036"));
    expect(
      (dual!.payload as { correctIndex: number; alsoCorrectIndices?: number[] }).alsoCorrectIndices,
    ).toEqual([1]);
  }, 60_000);
});

describe("EsPCEx complete booklets (2026-12-26)", () => {
  it("all 48 EsPCEx booklets catalog as complete", async () => {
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
    const espcex = catalog.filter((e) => e.bancaNome === "EsPCEx");
    expect(espcex).toHaveLength(48);
    expect(espcex.every((e) => e.complete && e.missingNumbers.length === 0)).toBe(true);
    // 2,103 slots counting the 2005 idioma booklet once per
    // language variant (42 + 42, common 1-28 shared).
    expect(espcex.reduce((sum, e) => sum + e.available, 0)).toBe(2145);
    expect(espcex.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(11);
    const byId = new Map(espcex.map((e) => [e.id, e]));
    expect(byId.get("espcex-2025-1dia")).toMatchObject({
      available: 44,
      expected: 44,
      durationMinutes: 270,
    });
    expect(byId.get("espcex-2025-1dia")!.annulledNumbers).toEqual([2]);
    expect(byId.get("espcex-2012-2dia")).toMatchObject({
      available: 56,
      expected: 56,
      durationMinutes: 330,
    });
    expect(byId.get("espcex-2005-fisica-quimica-ingles")).toMatchObject({
      available: 42,
      expected: 42,
      durationMinutes: 240,
    });
    expect(byId.get("espcex-2005-fisica-quimica-espanhol")).toMatchObject({
      available: 42,
      expected: 42,
      durationMinutes: 240,
    });
    expect(byId.get("espcex-2011-matematica")).toMatchObject({
      available: 30,
      expected: 30,
      durationMinutes: 270,
    });
    const rows = seed.filter((c) => c.bancaNome === "EsPCEx");
    expect(rows).toHaveLength(2117);
    expect(rows.filter((c) => c.annulled)).toHaveLength(11);
    expect(rows.every((c) => (c.payload as { options: string[] }).options.length === 5)).toBe(true);
  }, 60_000);
});

describe("UPE complete booklets (2026-12-26)", () => {
  it("135 UPE catalog booklets, 134 complete and 1 honestly partial (retry 2026-12-26)", async () => {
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
    const upe = catalog.filter((e) => e.bancaNome === "UPE");
    // SSA1/SSA2/SSA3 dia 1 (Inglês + Espanhol variants) and dia 2,
    // processo 2013-2027: 15 years x 9 catalog booklets.
    expect(upe).toHaveLength(135);
    expect(upe.filter((e) => e.complete)).toHaveLength(135);
    expect(upe.reduce((sum, e) => sum + e.available, 0)).toBe(6153);
    // 126 annulled rows; common dia1 slots count in both
    // language-variant booklets, so the catalog sum is 170.
    expect(upe.reduce((sum, e) => sum + e.annulledNumbers.length, 0)).toBe(170);
    const byId = new Map(upe.map((e) => [e.id, e]));
    // Old discipline format.
    expect(byId.get("upe-2013-ssa3-dia2")).toMatchObject({
      available: 58,
      expected: 58,
      durationMinutes: 270,
      complete: true,
    });
    // Integrated transition: SSA1 from 2023, SSA2 from 2024,
    // SSA3 from 2025.
    expect(byId.get("upe-2023-ssa1-dia1-ingles")).toMatchObject({
      available: 45,
      expected: 45,
      durationMinutes: 240,
      complete: true,
    });
    expect(byId.get("upe-2023-ssa2-dia1-ingles")).toMatchObject({
      available: 44,
      expected: 44,
      complete: true,
    });
    expect(byId.get("upe-2024-ssa3-dia1-espanhol")).toMatchObject({
      available: 42,
      expected: 42,
      durationMinutes: 270,
      complete: true,
    });
    expect(byId.get("upe-2027-ssa3-dia2")).toMatchObject({
      available: 50,
      expected: 50,
      durationMinutes: 270,
      complete: true,
    });
    // Retry (Gabriel, 2026-12-26): the two image-only scans
    // completed by visual transcription; 2022 SSA2 dia 2
    // completed 46/46 from the official UPE mirror text plus
    // the complete copy Gabriel supplied (9 figure crops).
    expect(byId.get("upe-2022-ssa2-dia2")).toMatchObject({
      available: 46,
      expected: 46,
      durationMinutes: 240,
      complete: true,
    });
    expect(byId.get("upe-2022-ssa2-dia2")!.missingNumbers).toEqual([]);
    expect(byId.get("upe-2025-ssa3-dia1-ingles")).toMatchObject({
      available: 45,
      expected: 45,
      complete: true,
    });
    expect(byId.get("upe-2025-ssa3-dia1-espanhol")).toMatchObject({
      available: 45,
      expected: 45,
      complete: true,
    });
    expect(byId.get("upe-2026-ssa2-dia2")).toMatchObject({
      available: 45,
      expected: 45,
      complete: true,
    });
    expect(byId.get("upe-2026-ssa2-dia2")!.missingNumbers).toEqual([]);
    const rows = seed.filter((c) => c.bancaNome === "UPE");
    expect(rows).toHaveLength(4493);
    expect(rows.filter((c) => c.annulled)).toHaveLength(126);
    expect(rows.every((c) => (c.payload as { options: string[] }).options.length === 5)).toBe(true);
  }, 60_000);
});

describe("past-exam slot index (memory root fix, 2026-12-26)", () => {
  it("index catalog is identical to the full-seed catalog", async () => {
    const seedLogic = await import("./question-seed-logic");
    const index = await import("./past-exams-index");
    expect(index.PAST_EXAM_INDEX_SEED_TOTAL).toBe(seedLogic.QUESTION_SEED_COUNT);
    expect(index.PAST_EXAM_INDEX_CHUNKS).toBe(seedLogic.QUESTION_SEED_CHUNK_COUNT);

    const fromIndex = buildPastExamCatalog(
      index.PAST_EXAM_INDEX_ENTRIES.split("\n")
        .filter(Boolean)
        .map((line) => {
          const [, banca, year, source, annulled, externalId] = line.split("\t");
          return {
            item: externalId!,
            externalId: externalId!,
            bancaNome: index.PAST_EXAM_INDEX_BANCAS[Number(banca)] ?? null,
            year: Number(year) || null,
            sourceUrl:
              Number(source) >= 0 ? (index.PAST_EXAM_INDEX_SOURCES[Number(source)] ?? null) : null,
            annulled: annulled === "1",
          };
        }),
    );

    const seed = await seedLogic.loadQuestionSeedCandidates();
    const fromSeed = buildPastExamCatalog(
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

    expect(fromIndex).toEqual(fromSeed);
    expect(fromIndex.length).toBeGreaterThan(300);
  }, 60_000);

  it("decodes only the referenced rows and drops stale refs", async () => {
    const seedLogic = await import("./question-seed-logic");
    const index = await import("./past-exams-index");
    // Force the chunk path (not the full-bank cache).
    seedLogic.releaseQuestionSeedMemory();
    const cotucaRefs = index.PAST_EXAM_INDEX_ENTRIES.split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"))
      .filter((fields) => index.PAST_EXAM_INDEX_BANCAS[Number(fields[1])] === "COTUCA")
      .slice(0, 36)
      .map((fields) => ({ chunkIndex: Number(fields[0]), externalId: fields[5]! }));
    expect(cotucaRefs).toHaveLength(36);
    expect(new Set(cotucaRefs.map((ref) => ref.chunkIndex)).size).toBe(1);

    const decoded = await seedLogic.loadQuestionSeedCandidatesByRef([
      ...cotucaRefs,
      { chunkIndex: cotucaRefs[0]!.chunkIndex, externalId: "official:cotuca-2099-q1-stale" },
    ]);
    expect(decoded.size).toBe(36);
    for (const ref of cotucaRefs) {
      expect(decoded.get(ref.externalId)?.externalId).toBe(ref.externalId);
      expect(decoded.get(ref.externalId)?.bancaNome).toBe("COTUCA");
    }
    expect(decoded.has("official:cotuca-2099-q1-stale")).toBe(false);

    // Regression (Gabriel, 2026-12-26: every booklet failed to
    // open): newer chunks write tuple JSON with spaces
    // (`[4, "official:…"]`) and the id scan required the compact
    // form, decoding zero rows. A complete recent booklet from a
    // spaced chunk must decode in full.
    seedLogic.releaseQuestionSeedMemory();
    const unicampRefs = index.PAST_EXAM_INDEX_ENTRIES.split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"))
      .filter((fields) => fields[5]?.includes("unicamp-2027-1fase"))
      .map((fields) => ({ chunkIndex: Number(fields[0]), externalId: fields[5]! }));
    expect(unicampRefs).toHaveLength(72);
    const unicampDecoded = await seedLogic.loadQuestionSeedCandidatesByRef(unicampRefs);
    expect(unicampDecoded.size).toBe(72);
    for (const ref of unicampRefs) {
      expect(unicampDecoded.get(ref.externalId)?.bancaNome).toBe("UNICAMP");
    }
  }, 60_000);
});

describe("booklets that did not open (2026-12-26)", () => {
  it("isolates one bad slot instead of failing the whole group", async () => {
    const saveBatch = async (items: readonly string[]) => {
      if (items.includes("bad")) throw new Error("option too long");
      return items.length;
    };
    let refreshed = 0;
    const { saved, failures } = await isolateBatchFailures(
      ["q1", "bad", "q3"],
      saveBatch,
      async () => {
        refreshed += 1;
      },
    );
    expect(refreshed).toBe(1);
    expect(saved.map((entry) => entry.items)).toEqual([["q1"], ["q3"]]);
    expect(failures.map((failure) => failure.item)).toEqual(["bad"]);

    const clean = await isolateBatchFailures(["q1", "q2"], saveBatch);
    expect(clean.saved).toEqual([{ items: ["q1", "q2"], result: 2 }]);
    expect(clean.failures).toEqual([]);

    const single = await isolateBatchFailures(["bad"], saveBatch);
    expect(single.saved).toEqual([]);
    expect(single.failures.map((failure) => failure.item)).toEqual(["bad"]);
  });

  it("repaired ENEM Q45 / UNICAMP Q50 rows carry no redação contamination", async () => {
    const { loadQuestionSeedCandidates } = await import("./question-seed-logic");
    const seed = await loadQuestionSeedCandidates();
    // Whole seed: nothing the question schema would reject.
    for (const row of seed) {
      expect(row.prompt.trim().length).toBeLessThanOrEqual(10_000);
      if (row.type === "multiple_choice") {
        for (const option of (row.payload as { options: string[] }).options) {
          expect(option.trim().length).toBeLessThanOrEqual(2_000);
          expect(option).not.toContain("INSTRUÇÕES PARA A REDAÇÃO");
          expect(option).not.toContain("PROPOSTA 1 REDAÇÃO");
        }
      }
    }
    const byId = new Map(seed.map((row) => [row.externalId, row]));
    const enem2022 = byId.get("official:enem-inep-2022-d1-azul-q045-76140db3")!;
    expect((enem2022.payload as { options: string[] }).options[4]).toBe(
      "integração de referenciais culturais de diferentes origens, criando uma nova combinação estética.",
    );
    const enem2021 = byId.get("official:enem-inep-2021-d1-azul-q045-b88acc9e")!;
    expect(enem2021.prompt).not.toContain("INSTRUÇÕES PARA A REDAÇÃO");
    expect(enem2021.prompt.trimEnd().endsWith("buscam")).toBe(true);
    const unicamp = byId.get("official:unicamp-2022-indigena-q050-239a20db")!;
    expect((unicamp.payload as { options: string[] }).options[3]).toContain(
      "função de patrão foi abolida.",
    );
    expect((unicamp.payload as { options: string[] }).options[3]).not.toContain("PROPOSTA");
  }, 60_000);
});

describe("two-screen catalog grouping (2026-12-27)", () => {
  const entry = (bancaNome: string, year: number, editionLabel: string, complete: boolean) =>
    ({
      id: `${bancaNome}-${editionLabel}`,
      bancaNome,
      year,
      editionLabel,
      title: `${bancaNome} ${editionLabel}`,
      slots: [],
      available: complete ? 50 : 30,
      expected: 50,
      firstNumber: 1,
      missingNumbers: complete ? [] : [31],
      annulledNumbers: [],
      complete,
      coverage: complete ? 1 : 0.6,
      durationMinutes: 240,
      sourceUrl: null,
    }) as never;

  it("splits fully-complete boards from partial ones with real counts", async () => {
    const { groupPastExamBoards } = await import("./past-exams-logic");
    const { completeBoards, otherBoards } = groupPastExamBoards([
      entry("ETEC", 2024, "2024/1", true),
      entry("ETEC", 2025, "2025/2", true),
      entry("ETEC", 2025, "2025/1", true),
      entry("PAS UnB", 2024, "2024 Etapa 1", false),
      entry("PAS UnB", 2023, "2023 Etapa 1", true),
    ]);
    expect(completeBoards.map((board) => board.name)).toEqual(["ETEC"]);
    expect(completeBoards[0]).toMatchObject({ total: 3, completeCount: 3, partialCount: 0 });
    // Most recent first inside the board: 2025/2 before 2025/1.
    expect(completeBoards[0]!.entries.map((item) => item.editionLabel)).toEqual([
      "2025/2",
      "2025/1",
      "2024/1",
    ]);
    expect(otherBoards.map((board) => board.name)).toEqual(["PAS UnB"]);
    expect(otherBoards[0]).toMatchObject({ total: 2, completeCount: 1, partialCount: 1 });
  });

  it("puts the last used board first (learned order, no setting)", async () => {
    const { groupPastExamBoards } = await import("./past-exams-logic");
    const { completeBoards } = groupPastExamBoards(
      [entry("ETEC", 2025, "2025/1", true), entry("ENEM", 2025, "2025 Dia 1", true)],
      new Map([["ENEM", 123]]),
    );
    expect(completeBoards.map((board) => board.name)).toEqual(["ENEM", "ETEC"]);
  });

  it("token search jumps straight to matching booklets", async () => {
    const { searchPastExams } = await import("./past-exams-logic");
    const entries = [
      entry("ETEC", 2024, "2024/1", true),
      entry("ETEC", 2025, "2025/1", true),
      entry("ENEM", 2024, "2024 Dia 2 Azul", true),
      entry("ENEM", 2024, "2024 Dia 1 Azul", true),
    ];
    expect(searchPastExams(entries, "ETEC 2024").map((item) => item.title)).toEqual([
      "ETEC 2024/1",
    ]);
    expect(searchPastExams(entries, "enem dia 2").map((item) => item.title)).toEqual([
      "ENEM 2024 Dia 2 Azul",
    ]);
    expect(searchPastExams(entries, "")).toHaveLength(4);
  });
});

describe("stale catalog after clear local bank (Gabriel, 2026-12-31)", () => {
  type SlotItem = { kind: "seed"; packVersion?: number | undefined };
  const booklet = (packVersion: number | undefined, count: number) =>
    buildPastExamCatalog<SlotItem>(
      Array.from({ length: count }, (_, index) => {
        const n = index + 1;
        return {
          item: { kind: "seed" as const, packVersion },
          externalId: `expanded:etec-2024-1s-q${String(n).padStart(3, "0")}`,
          bancaNome: "CEFET-MG",
          year: 2024,
          sourceUrl: null,
          local: false,
        };
      }),
      { minQuestions: 5 },
    )[0]!;

  it("pack present: entry slots are not stale", () => {
    const entry = booklet(3, 50);
    expect(stalePastExamPackVersions(entry, [1, 2, 3])).toEqual([]);
  });

  it("after clear (factory): pack entry is stale and resolves to the fresh partial", () => {
    const staleEntry = booklet(3, 50);
    expect(stalePastExamPackVersions(staleEntry, [])).toEqual([3]);
    // Fresh catalog after the clear: same booklet id, embedded
    // partial slots only — that is what must open, labeled partial.
    const freshPartial = booklet(undefined, 16);
    const resolved = resolveFreshPastExamEntry(staleEntry, [freshPartial]);
    expect(resolved?.id).toBe(staleEntry.id);
    expect(resolved?.available).toBe(16);
    expect(resolved && stalePastExamPackVersions(resolved, [])).toEqual([]);
  });

  it("partial embedded board is never stale, with or without packs", () => {
    const partial = booklet(undefined, 16);
    expect(stalePastExamPackVersions(partial, [])).toEqual([]);
    expect(stalePastExamPackVersions(partial, [1, 2, 3])).toEqual([]);
  });

  it("no fresh entry resolves to null instead of opening the stale one", () => {
    expect(resolveFreshPastExamEntry(booklet(3, 50), [])).toBeNull();
  });
});

describe("level filter (OBMEP, 2026-12-31)", () => {
  const rows = (group: string, year: number) =>
    Array.from({ length: 20 }, (_, i) => candidate(`official:${group}-q${i + 1}`, "OBMEP", year));
  const formats = ["1", "2", "3"].map((level) => ({
    bancaNome: "OBMEP",
    groupKey: `obmep-2025-n${level}`,
    expected: 20,
    durationMinutes: 150,
    firstNumber: 1,
    boardOrder: 9,
  }));

  it("derives level from groupKey, metadata wins, no level stays null", () => {
    expect(pastExamLevel("obmep-2025-n1")).toBe("1");
    expect(pastExamLevel("banca-2025-nivel2")).toBe("2");
    expect(pastExamLevel("banca-2025-level-3")).toBe("3");
    expect(pastExamLevel("obmep-2025-n1", "A")).toBe("A");
    expect(pastExamLevel("etec-2024-1")).toBeNull();
    expect(pastExamLevel("ifsc-2024-1s-itajai")).toBeNull();
  });

  it("catalog carries level, chips list 1/2/3, filter keeps one level", () => {
    const catalog = buildPastExamCatalog(
      [
        ...rows("obmep-2025-n1", 2025),
        ...rows("obmep-2025-n2", 2025),
        ...rows("obmep-2025-n3", 2025),
      ],
      { boardFormats: formats },
    );
    expect(catalog).toHaveLength(3);
    expect(catalog.every((entry) => entry.complete)).toBe(true);
    expect(pastExamLevels(catalog)).toEqual(["1", "2", "3"]);
    expect(filterPastExamsByLevel(catalog, null)).toHaveLength(3);
    expect(filterPastExamsByLevel(catalog, "2").map((e) => e.id)).toEqual(["obmep-2025-n2"]);
    expect(catalog.find((e) => e.level === "1")?.title).toContain("Nível 1");
  });
});
