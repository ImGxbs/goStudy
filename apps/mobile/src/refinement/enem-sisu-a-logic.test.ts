/** ENEM/SISU A logic: hero contextual, alavanca por peso, gap
 * sem redigitar, barra fixa e pré-preenchimento preservado.
 * Valores do esboço: estimativa 642 (618–666), áreas
 * 655/630/598/585, redação 720, SISU média 651 × corte 668. */
import { describe, expect, it } from "vitest";

import {
  EMPTY_SISU_SCORES,
  DEFAULT_SISU_WEIGHTS,
  enemActivePart,
  enemAreaRows,
  enemCoverageSummary,
  enemLeverageArea,
  enemSisuBarKind,
  enemSisuHeroKind,
  pickEnemTrainingSubject,
  prefillSisuScores,
  seedSisuDraft,
  sisuDisplay,
} from "./enem-sisu-a-logic";
import type { EnemMockRecord, SisuSimulation, TriEstimate } from "./refinement2b-logic";

const result: TriEstimate = {
  areas: [
    { area: "linguagens", correct: 34, total: 45, estimate: 655, low: 631, high: 679 },
    { area: "ciencias-humanas", correct: 31, total: 45, estimate: 630, low: 606, high: 654 },
    { area: "ciencias-natureza", correct: 27, total: 45, estimate: 598, low: 574, high: 622 },
    { area: "matematica", correct: 25, total: 45, estimate: 585, low: 561, high: 609 },
  ],
  overall: 642,
  overallLow: 618,
  overallHigh: 666,
  essayScore: 720,
  overallWithEssay: 651,
};

function mock(patch: Partial<EnemMockRecord> = {}): EnemMockRecord {
  return {
    id: "mock-1",
    kind: "full",
    structure: "two-day",
    status: "finished",
    examIds: { day1: "e1", day2: "e2", single: null },
    questionIds: { day1: [], day2: [], single: [] },
    areaByQuestionId: {},
    coverage: [
      { area: "linguagens", have: 45, target: 45, partial: false },
      { area: "ciencias-humanas", have: 45, target: 45, partial: false },
      { area: "ciencias-natureza", have: 45, target: 45, partial: false },
      { area: "matematica", have: 45, target: 45, partial: false },
    ],
    partial: false,
    startedAt: "2026-12-28T10:00:00.000Z",
    finishedAt: "2026-12-29T10:00:00.000Z",
    essaySubmissionId: null,
    essayScore: 720,
    result,
    ...patch,
  };
}

const savedSisu: SisuSimulation = {
  id: "sisu-1",
  courseName: "Ciências Biológicas",
  institutionName: "",
  cutoffScore: 668,
  weights: {
    linguagens: 1,
    "ciencias-humanas": 1,
    "ciencias-natureza": 2,
    matematica: 1,
    essay: 1,
  },
  scores: {
    linguagens: 655,
    "ciencias-humanas": 630,
    "ciencias-natureza": 598,
    matematica: 585,
    essay: 720,
  },
  createdAt: "2026-12-29T10:00:00.000Z",
};

describe("enemSisuHeroKind", () => {
  it("open mock outranks the estimate (aberto > nota)", () => {
    const active = mock({ status: "awaiting_day2", result: null });
    expect(enemSisuHeroKind(active, mock())).toBe("active");
  });

  it("estimate hero when finished, first time otherwise", () => {
    expect(enemSisuHeroKind(null, mock())).toBe("estimate");
    expect(enemSisuHeroKind(null, null)).toBe("first");
    expect(enemSisuHeroKind(null, mock({ result: null }))).toBe("first");
  });

  it("active part names day 2 waiting / in progress / quick / single", () => {
    expect(enemActivePart(mock({ status: "awaiting_day2" }))).toBe("awaiting-day2");
    expect(enemActivePart(mock({ status: "in_progress" }))).toBe("day2");
    expect(
      enemActivePart(
        mock({ status: "in_progress", examIds: { day1: "e1", day2: null, single: null } }),
      ),
    ).toBe("day1");
    expect(enemActivePart(mock({ status: "in_progress", kind: "quick" }))).toBe("quick");
    expect(enemActivePart(mock({ status: "in_progress", structure: "single" }))).toBe("single");
  });
});

describe("enemLeverageArea", () => {
  it("SISU weight makes Natureza 598 the leverage over Matemática 585", () => {
    const leverage = enemLeverageArea(result, savedSisu.weights);
    expect(leverage).toEqual({
      area: "ciencias-natureza",
      estimate: 598,
      weight: 2,
      weighted: true,
    });
  });

  it("without entered weights the lowest estimate wins", () => {
    expect(enemLeverageArea(result, null)?.area).toBe("matematica");
    expect(enemLeverageArea(result)?.weighted).toBe(false);
  });

  it("no estimate, no leverage; missing areas never invented", () => {
    expect(enemLeverageArea(null)).toBeNull();
    const rows = enemAreaRows({
      ...result,
      areas: result.areas.filter((area) => area.area !== "matematica"),
    });
    expect(rows.find((row) => row.area === "matematica")?.estimate).toBeNull();
    expect(rows.find((row) => row.area === "linguagens")?.fraction).toBeCloseTo(0.655);
  });
});

describe("pickEnemTrainingSubject", () => {
  it("weakest sampled subject of the area trains first", () => {
    expect(
      pickEnemTrainingSubject([
        { subjectId: "bio", questionCount: 180, mockCorrect: 9, mockTotal: 15 },
        { subjectId: "fis", questionCount: 196, mockCorrect: 5, mockTotal: 15 },
        { subjectId: "qui", questionCount: 195, mockCorrect: 8, mockTotal: 15 },
      ]),
    ).toBe("fis");
  });

  it("thin samples fall back to the deepest bank; none stays null", () => {
    expect(
      pickEnemTrainingSubject([
        { subjectId: "bio", questionCount: 10, mockCorrect: 0, mockTotal: 2 },
        { subjectId: "fis", questionCount: 90, mockCorrect: 2, mockTotal: 2 },
      ]),
    ).toBe("fis");
    expect(pickEnemTrainingSubject([])).toBeNull();
  });
});

describe("sisuDisplay + bar", () => {
  it("saved simulation shows the gap without retyping (631 × 668)", () => {
    const display = sisuDisplay(null, "", [savedSisu]);
    expect(display.kind).toBe("ready");
    if (display.kind === "ready") {
      expect(display.source).toBe("saved");
      // Sketch média 651 is the unweighted mean; with Natureza
      // peso 2 the weighted average is honestly 631.
      expect(display.result.weightedAverage).toBe(631);
      expect(display.result.gap).toBe(-37);
    }
  });

  it("complete draft wins over saved; course-only is incomplete; empty is none", () => {
    const draft = { ...savedSisu, courseName: "Medicina", cutoffScore: 700 };
    const display = sisuDisplay(draft, "Medicina", [savedSisu]);
    expect(display.kind === "ready" && display.source).toBe("draft");
    expect(sisuDisplay(null, "Medicina", [])).toEqual({
      kind: "incomplete",
      courseName: "Medicina",
    });
    expect(sisuDisplay(null, "", [])).toEqual({ kind: "none" });
  });

  it("bar: active keeps continue action with gap summary; first starts", () => {
    const ready = sisuDisplay(null, "", [savedSisu]);
    const none = sisuDisplay(null, "", []);
    const incomplete = sisuDisplay(null, "Medicina", []);
    expect(enemSisuBarKind("active", ready)).toBe("active-gap");
    expect(enemSisuBarKind("active", none)).toBe("active");
    expect(enemSisuBarKind("estimate", ready)).toBe("gap");
    expect(enemSisuBarKind("estimate", none)).toBe("inform");
    expect(enemSisuBarKind("first", none)).toBe("first-start");
    expect(enemSisuBarKind("first", incomplete)).toBe("inform");
    expect(enemSisuBarKind("first", ready)).toBe("gap");
  });
});

describe("prefill + seed", () => {
  it("prefills empty scores from the latest mock, essay included", () => {
    const { scores, prefilled } = prefillSisuScores({ ...EMPTY_SISU_SCORES }, mock());
    expect(prefilled).toBe(true);
    expect(scores["ciencias-natureza"]).toBe("598");
    expect(scores.essay).toBe("720");
  });

  it("never overwrites anything the user typed", () => {
    const typed = { ...EMPTY_SISU_SCORES, matematica: "700" };
    const { scores, prefilled } = prefillSisuScores(typed, mock());
    expect(prefilled).toBe(false);
    expect(scores.matematica).toBe("700");
    expect(scores.linguagens).toBe("");
  });

  it("seeds an untouched draft from the saved simulation only", () => {
    const untouched = {
      course: "",
      institution: "",
      cutoff: "",
      scores: { ...EMPTY_SISU_SCORES },
      weights: { ...DEFAULT_SISU_WEIGHTS },
    };
    const seeded = seedSisuDraft(untouched, [savedSisu]);
    expect(seeded?.course).toBe("Ciências Biológicas");
    expect(seeded?.cutoff).toBe("668");
    expect(seeded?.weights["ciencias-natureza"]).toBe("2");
    expect(seedSisuDraft({ ...untouched, course: "Medicina" }, [savedSisu])).toBeNull();
    const prefilledScores = {
      ...untouched,
      scores: { ...EMPTY_SISU_SCORES, matematica: "585" },
    };
    expect(seedSisuDraft(prefilledScores, [savedSisu])).toBeNull();
    expect(seedSisuDraft(prefilledScores, [savedSisu], true)?.course).toBe("Ciências Biológicas");
    expect(seedSisuDraft(untouched, [])).toBeNull();
  });
});

describe("enemCoverageSummary", () => {
  it("sums coverage and says partial honestly", () => {
    expect(enemCoverageSummary(mock())).toEqual({ have: 180, target: 180, partial: false });
    const partial = mock({
      partial: true,
      coverage: [
        { area: "linguagens", have: 45, target: 45, partial: false },
        { area: "ciencias-humanas", have: 45, target: 45, partial: false },
        { area: "ciencias-natureza", have: 30, target: 45, partial: true },
        { area: "matematica", have: 45, target: 45, partial: false },
      ],
    });
    expect(enemCoverageSummary(partial)).toEqual({ have: 165, target: 180, partial: true });
  });
});
