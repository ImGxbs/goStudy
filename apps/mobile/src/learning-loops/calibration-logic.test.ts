import { describe, expect, it } from "vitest";

import type { AttemptFact4 } from "../learning-science/slice4-logic";
import { drawSimulado, type PoolQuestion } from "../practice/practice-logic";
import {
  adjustedReturnIntervalDays,
  areaCalibrations,
  CALIBRATION_I18N_KEYS,
  comparePrediction,
  completePrediction,
  createPrediction,
  MIN_PREDICTIONS_FOR_SCORE,
  postSimuladoReallocation,
  predictionCalibration,
  predictionCompareSummary,
  rankedAreas,
  reallocateQueue,
  returnIntervalMultiplierForFact,
  type CompletedPrediction,
} from "./calibration-logic";

/* Helpers -------------------------------------------------------------- */

let factCounter = 0;
function fact(
  subjectId: string,
  topicId: string | null,
  isCorrect: boolean,
  confidence: "guess" | "sure" | null = null,
  overrides: Partial<AttemptFact4> = {},
): AttemptFact4 {
  factCounter += 1;
  return {
    questionId: `fact-q${factCounter}`,
    subjectId,
    topicId,
    difficulty: "medium",
    banca: null,
    isCorrect,
    score: isCorrect ? 1 : 0,
    answeredAt: `2026-12-${String(1 + (factCounter % 20)).padStart(2, "0")}T12:00:00.000Z`,
    durationMs: 30_000,
    confidence,
    context: "practice",
    hintLevel: 0,
    examId: null,
    ...overrides,
  };
}

/** n attempts of one kind in one area. */
function facts(
  subjectId: string,
  topicId: string,
  specs: readonly (readonly [boolean, "guess" | "sure" | null, number])[],
): AttemptFact4[] {
  const out: AttemptFact4[] = [];
  for (const [isCorrect, confidence, count] of specs) {
    for (let i = 0; i < count; i++) out.push(fact(subjectId, topicId, isCorrect, confidence));
  }
  return out;
}

/** Confident-but-weak: mostly "sure", mostly wrong. */
const confidentWeakFacts = () =>
  facts("mat", "mat-funcoes", [
    [false, "sure", 5],
    [true, "sure", 1],
    [false, "guess", 1],
    [true, null, 1],
  ]);
/** Equally weak, but the student knows it (guess errors). */
const knownWeakFacts = () =>
  facts("por", "por-gramatica", [
    [false, "guess", 5],
    [true, "guess", 1],
    [false, null, 1],
    [true, null, 1],
  ]);
/** Strong and knows it. */
const strongFacts = () =>
  facts("his", "his-brasil", [
    [true, "sure", 7],
    [true, null, 2],
    [false, "guess", 1],
  ]);

let poolCounter = 0;
function poolQuestion(subjectId: string, topicId: string): PoolQuestion {
  poolCounter += 1;
  return {
    id: `pool-${subjectId}-${topicId}-${poolCounter}`,
    subjectId,
    topicId,
    difficulty: "medium",
  };
}
function poolOf(subjectId: string, topicId: string, count: number): PoolQuestion[] {
  return Array.from({ length: count }, () => poolQuestion(subjectId, topicId));
}

function completed(
  id: string,
  predicted: number,
  actual: number,
  total = 40,
  completedAt = "2026-12-20T12:00:00.000Z",
): CompletedPrediction {
  const prediction = createPrediction({
    id,
    context: "simulado",
    predictedCorrect: predicted,
    totalQuestions: total,
    predictedAt: "2026-12-20T09:00:00.000Z",
    examId: `exam-${id}`,
  });
  if (!prediction) throw new Error("fixture prediction invalid");
  return completePrediction(prediction, actual, completedAt);
}

/* 1. Prediction capture + calibration score ---------------------------- */

describe("prediction capture", () => {
  it("clamps predicted/actual into range and rejects unusable captures", () => {
    const prediction = createPrediction({
      id: "p1",
      context: "simulado",
      predictedCorrect: 55,
      totalQuestions: 40,
      predictedAt: "2026-12-20T09:00:00.000Z",
    });
    expect(prediction?.predictedCorrect).toBe(40);
    expect(
      prediction && completePrediction(prediction, -3, "2026-12-20T12:00:00.000Z").actualCorrect,
    ).toBe(0);
    expect(
      createPrediction({
        id: "p2",
        context: "session",
        predictedCorrect: 5,
        totalQuestions: 0,
        predictedAt: "2026-12-20T09:00:00.000Z",
      }),
    ).toBeNull();
    expect(
      createPrediction({
        id: "p3",
        context: "session",
        predictedCorrect: Number.NaN,
        totalQuestions: 10,
        predictedAt: "2026-12-20T09:00:00.000Z",
      }),
    ).toBeNull();
  });

  it("compares one prediction with a forgiving close tolerance", () => {
    expect(comparePrediction(completed("a", 30, 20)).kind).toBe("predictedMore");
    expect(comparePrediction(completed("b", 15, 25)).kind).toBe("predictedLess");
    // Within 10% of 40 = 4 questions: well calibrated, not graded.
    expect(comparePrediction(completed("c", 24, 21)).kind).toBe("wellCalibrated");
    expect(comparePrediction(completed("d", 30, 20)).deltaCount).toBe(10);
  });

  it("small sample: no score and no bias label below the minimum", () => {
    const one = predictionCalibration([completed("a", 38, 10)]);
    expect(one.sampleSize).toBe(1);
    expect(one.calibrationScore).toBeNull();
    expect(one.kind).toBe("insufficientData");
    // Raw bias is reported, shrunk bias is pulled toward 0.
    expect(one.bias).toBeCloseTo(0.7);
    expect(Math.abs(one.shrunkBias ?? 1)).toBeLessThan(Math.abs(one.bias ?? 0));

    const none = predictionCalibration([]);
    expect(none).toMatchObject({ sampleSize: 0, calibrationScore: null, kind: "insufficientData" });
  });

  it("scores over/under-confidence once history is enough", () => {
    const over = predictionCalibration([
      completed("a", 32, 20, 40, "2026-12-18T12:00:00.000Z"),
      completed("b", 30, 22, 40, "2026-12-19T12:00:00.000Z"),
      completed("c", 34, 24, 40, "2026-12-20T12:00:00.000Z"),
    ]);
    expect(over.kind).toBe("predictedMore");
    expect(over.calibrationScore).not.toBeNull();
    expect(over.calibrationScore ?? 1).toBeLessThan(0.8);

    const under = predictionCalibration([
      completed("a", 15, 28, 40, "2026-12-18T12:00:00.000Z"),
      completed("b", 18, 30, 40, "2026-12-19T12:00:00.000Z"),
      completed("c", 12, 25, 40, "2026-12-20T12:00:00.000Z"),
    ]);
    expect(under.kind).toBe("predictedLess");

    const close = predictionCalibration(
      Array.from({ length: MIN_PREDICTIONS_FOR_SCORE }, (_, i) =>
        completed(`c${i}`, 25, 24, 40, `2026-12-1${i}T12:00:00.000Z`),
      ),
    );
    expect(close.kind).toBe("wellCalibrated");
    expect(close.calibrationScore ?? 0).toBeGreaterThan(0.95);
  });
});

/* 2. Per-area calibration ---------------------------------------------- */

describe("areaCalibrations", () => {
  it("flags confident-but-weak above equally weak known gaps", () => {
    const areas = areaCalibrations([
      ...confidentWeakFacts(),
      ...knownWeakFacts(),
      ...strongFacts(),
    ]);
    const confidentWeak = areas.get("mat-funcoes");
    const knownWeak = areas.get("por-gramatica");
    const strong = areas.get("his-brasil");
    expect(confidentWeak?.kind).toBe("confidentWeak");
    expect(confidentWeak?.hypercorrectionCount).toBe(5);
    expect(knownWeak?.kind).toBe("knownWeak");
    expect(strong?.kind).toBe("wellCalibratedStrong");
    // Same accuracy, different confidence: hypercorrection wins.
    expect(confidentWeak?.accuracy).toBe(knownWeak?.accuracy);
    expect(confidentWeak?.priority ?? 0).toBeGreaterThan(knownWeak?.priority ?? 0);
    expect(knownWeak?.priority ?? 0).toBeGreaterThan(strong?.priority ?? 0);
    expect(rankedAreas(areas)[0]?.areaKey).toBe("mat-funcoes");
  });

  it("low-confidence errors return sooner; strong areas space out", () => {
    const areas = areaCalibrations([
      ...confidentWeakFacts(),
      ...knownWeakFacts(),
      ...strongFacts(),
    ]);
    expect(areas.get("por-gramatica")?.returnIntervalMultiplier).toBeLessThan(1);
    expect(areas.get("mat-funcoes")?.returnIntervalMultiplier).toBeLessThan(1);
    expect(areas.get("his-brasil")?.returnIntervalMultiplier).toBeGreaterThan(1);

    // Per-attempt multiplier beats the area average.
    const knownGap = fact("his", "his-brasil", false, "guess");
    expect(returnIntervalMultiplierForFact(knownGap, areas)).toBe(0.6);
    const hyper = fact("his", "his-brasil", false, "sure");
    expect(returnIntervalMultiplierForFact(hyper, areas)).toBe(0.75);
    const noTap = fact("his", "his-brasil", false, null);
    expect(returnIntervalMultiplierForFact(noTap, areas)).toBe(1.5);

    // Applied to WRONG_RETURN_INTERVALS_DAYS [1, 3, 7]: spaced, >= 1.
    expect(adjustedReturnIntervalDays(7, 0.6)).toBe(4);
    expect(adjustedReturnIntervalDays(1, 0.6)).toBe(1);
    expect(adjustedReturnIntervalDays(7, 1.5)).toBe(11);
  });

  it("small samples assert no kind but still nudge priority", () => {
    const areas = areaCalibrations(facts("mat", "mat-funcoes", [[false, "sure", 1]]));
    const area = areas.get("mat-funcoes");
    expect(area?.kind).toBe("insufficientData");
    expect(area?.evidence).toBe("low");
    expect(area?.priority ?? 0).toBeGreaterThan(1);
    expect(area?.rawAccuracy).toBe(0);
    // Shrinkage: one miss is not 0% accuracy for weighting.
    expect(area?.accuracy ?? 0).toBeGreaterThan(0.3);
  });

  it("ignores pretest/deleted/ungraded facts; subject level rolls up", () => {
    const all = [
      ...confidentWeakFacts(),
      fact("mat", "mat-funcoes", false, "sure", { context: "pretest" }),
      fact("mat", "mat-funcoes", false, "sure", { deletedAt: "2026-12-21T00:00:00.000Z" }),
      fact("mat", "mat-funcoes", false, "sure", { isCorrect: null, score: null }),
    ];
    expect(areaCalibrations(all).get("mat-funcoes")?.graded).toBe(8);
    const bySubject = areaCalibrations(all, { level: "subject" });
    expect(bySubject.get("subject:mat")?.kind).toBe("confidentWeak");
    expect(bySubject.get("subject:mat")?.topicId).toBeNull();
  });
});

/* 3. Queue reallocation -------------------------------------------------- */

describe("reallocateQueue", () => {
  const allFacts = () => [...confidentWeakFacts(), ...knownWeakFacts(), ...strongFacts()];
  const pool = () => [
    ...poolOf("his", "his-brasil", 10),
    ...poolOf("por", "por-gramatica", 10),
    ...poolOf("mat", "mat-funcoes", 10),
  ];

  it("ranks the overconfident-weak area first and deprioritizes strong", () => {
    const result = reallocateQueue(pool(), {
      facts: allFacts(),
      count: 10,
      seed: "seed-1",
      mode: "review",
    });
    expect(result.picks).toHaveLength(10);
    expect(result.entries[0]?.areaKey).toBe("mat-funcoes");
    expect(result.entries[0]?.reason).toBe("confidentWeak");
    const counts = result.areaCounts;
    expect(counts.get("mat-funcoes") ?? 0).toBeGreaterThan(counts.get("his-brasil") ?? 0);
    // Weights cover the whole pool for integrator-side sorting.
    expect(result.weightsByQuestionId.size).toBe(30);
    const matWeight = Math.max(
      ...result.entries.filter((e) => e.areaKey === "mat-funcoes").map((e) => e.weight),
    );
    const hisWeight = Math.max(
      ...[...result.weightsByQuestionId.entries()]
        .filter(([id]) => id.includes("his-brasil"))
        .map(([, weight]) => weight),
    );
    expect(matWeight).toBeGreaterThan(hisWeight);
  });

  it("caps keep one area (and one subject) from flooding the session", () => {
    // One huge confident-weak area vs small alternatives.
    const bigPool = [
      ...poolOf("mat", "mat-funcoes", 40),
      ...poolOf("por", "por-gramatica", 10),
      ...poolOf("his", "his-brasil", 10),
    ];
    const result = reallocateQueue(bigPool, {
      facts: allFacts(),
      count: 20,
      seed: "seed-2",
      mode: "review",
    });
    // Default maxSharePerArea 0.4 of 20 = 8, even though mat weighs most.
    expect(result.areaCounts.get("mat-funcoes")).toBeLessThanOrEqual(8);
    expect(result.cappedAreaKeys).toContain("mat-funcoes");
    expect(result.picks).toHaveLength(20);

    const explicit = reallocateQueue(bigPool, {
      facts: allFacts(),
      count: 20,
      seed: "seed-2",
      mode: "errorNotebook",
      maxPerArea: 3,
    });
    expect(explicit.areaCounts.get("mat-funcoes")).toBeLessThanOrEqual(3);
    // Hard cap: session comes back shorter rather than flooding.
    expect(explicit.picks).toHaveLength(9);
  });

  it("caps relax only to fill a session from a thin pool", () => {
    const thin = poolOf("mat", "mat-funcoes", 6);
    const result = reallocateQueue(thin, {
      facts: confidentWeakFacts(),
      count: 5,
      seed: "seed-3",
      mode: "fixation",
    });
    expect(result.picks).toHaveLength(5);
    expect(result.areaCounts.get("mat-funcoes")).toBe(5);
  });

  it("is deterministic and independent of pool order", () => {
    const base = pool();
    const input = { facts: allFacts(), count: 12, seed: "seed-4", mode: "review" as const };
    const first = reallocateQueue(base, input);
    const second = reallocateQueue([...base].reverse(), input);
    const third = reallocateQueue(base, input);
    expect(second.priorityIds).toEqual(first.priorityIds);
    expect(third.priorityIds).toEqual(first.priorityIds);
    // Interleaved: the top area does not block the opening.
    expect(first.entries[1]?.areaKey).not.toBe(first.entries[0]?.areaKey);
  });

  it("prediction history amplifies confident-weak areas only with evidence", () => {
    const overHistory = [
      completed("a", 34, 20, 40, "2026-12-18T12:00:00.000Z"),
      completed("b", 32, 21, 40, "2026-12-19T12:00:00.000Z"),
      completed("c", 33, 22, 40, "2026-12-20T12:00:00.000Z"),
    ];
    const withHistory = reallocateQueue(pool(), {
      facts: allFacts(),
      predictions: overHistory,
      count: 10,
      seed: "seed-5",
      mode: "review",
    });
    const without = reallocateQueue(pool(), {
      facts: allFacts(),
      count: 10,
      seed: "seed-5",
      mode: "review",
    });
    const matWeight = (r: typeof withHistory) =>
      Math.max(...r.entries.filter((e) => e.areaKey === "mat-funcoes").map((e) => e.weight));
    expect(matWeight(withHistory)).toBeGreaterThan(matWeight(without));

    // One prediction is not evidence: no modulation.
    const onePrediction = reallocateQueue(pool(), {
      facts: allFacts(),
      predictions: [completed("a", 39, 5)],
      count: 10,
      seed: "seed-5",
      mode: "review",
    });
    expect(matWeight(onePrediction)).toBe(matWeight(without));
  });

  it("wrong-before returns lead inside their area; recent sink", () => {
    const questions = pool();
    const wrongId = questions.find((q) => q.topicId === "por-gramatica")?.id ?? "";
    const result = reallocateQueue(questions, {
      facts: allFacts(),
      count: 10,
      seed: "seed-6",
      mode: "errorNotebook",
      wrongBeforeIds: new Set([wrongId]),
    });
    const wrongEntry = result.entries.find((e) => e.question.id === wrongId);
    expect(wrongEntry).toBeDefined();
    const porWeights = result.entries
      .filter((e) => e.areaKey === "por-gramatica")
      .map((e) => e.weight);
    expect(wrongEntry?.weight).toBe(Math.max(...porWeights));
  });
});

/* Simulado untouched guarantee ------------------------------------------ */

describe("simulado guarantee", () => {
  it("reallocateQueue rejects simulado mode at runtime", () => {
    expect(() =>
      reallocateQueue(poolOf("mat", "mat-funcoes", 5), {
        facts: confidentWeakFacts(),
        count: 5,
        seed: "seed-7",
        // Integrator mistake the type system already forbids.
        mode: "simulado" as never,
      }),
    ).toThrow(/simulado/);
  });

  it("calibration computation never changes a simulado draw", () => {
    const subjects = ["mat", "por", "his", "geo"];
    const examPool: PoolQuestion[] = subjects.flatMap((subjectId) =>
      (["easy", "medium", "hard"] as const).flatMap((difficulty) =>
        Array.from({ length: 15 }, (_, i) => ({
          id: `${subjectId}-${difficulty}-${i}`,
          subjectId,
          topicId: `${subjectId}-topic`,
          difficulty,
        })),
      ),
    );
    // Practice pool for after the simulado: same subjects, topics
    // matching the attempt facts below.
    examPool.push(
      ...poolOf("mat", "mat-funcoes", 10),
      ...poolOf("por", "por-gramatica", 10),
      ...poolOf("his", "his-brasil", 10),
    );
    const before = drawSimulado(examPool, subjects, 40, "exam-seed");
    // Compute every calibration artifact a simulado flow might use.
    const examFacts = [
      ...confidentWeakFacts().map((f) => ({ ...f, context: "exam" as const, examId: "exam-1" })),
      ...knownWeakFacts(),
      ...strongFacts(),
    ];
    const history = [completed("a", 34, 20), completed("b", 32, 21), completed("c", 33, 22)];
    areaCalibrations(examFacts);
    predictionCalibration(history);
    const plan = postSimuladoReallocation(examPool, {
      facts: examFacts,
      predictions: history,
      count: 15,
      seed: "after-exam",
    });
    const after = drawSimulado(examPool, subjects, 40, "exam-seed");
    expect(after.map((q) => q.id)).toEqual(before.map((q) => q.id));
    // The post-simulado plan steers subsequent practice instead:
    // confident-weak mat leads, capped at 40% of 15 = 6.
    expect(plan.entries[0]?.areaKey).toBe("mat-funcoes");
    expect(plan.areaCounts.get("mat-funcoes") ?? 0).toBeLessThanOrEqual(6);
    expect(plan.picks).toHaveLength(15);
  });
});

/* 4. i18n-ready summary --------------------------------------------------- */

describe("predictionCompareSummary", () => {
  it("emits keys + params only, with honest insufficient-history line", () => {
    const items = predictionCompareSummary({
      completed: completed("a", 32, 21),
      areas: areaCalibrations([...confidentWeakFacts(), ...knownWeakFacts()]),
      areaLabels: new Map([["mat-funcoes", "Funções"]]),
    });
    expect(items[0]).toEqual({
      key: CALIBRATION_I18N_KEYS.comparePredictedMore,
      params: { predicted: 32, actual: 21, total: 40, delta: 11 },
    });
    expect(items[1]?.key).toBe(CALIBRATION_I18N_KEYS.historyInsufficient);
    const focus = items.find((item) => item.key === CALIBRATION_I18N_KEYS.focusAreaConfidentWeak);
    expect(focus?.params.area).toBe("Funções");
    expect(focus?.params.subjectId).toBe("mat");
    expect(items.some((item) => item.key === CALIBRATION_I18N_KEYS.returnsSooner)).toBe(true);
    expect(items.at(-1)?.key).toBe(CALIBRATION_I18N_KEYS.queueAdjusted);
    // count drives i18next plural (_one/_other) for focus areas.
    expect(items.at(-1)?.params.count).toBe(items.at(-1)?.params.focusAreas);
    // No hardcoded copy: every key is namespaced, params are data.
    for (const item of items) {
      expect(item.key.startsWith("learningLoops.calibration.")).toBe(true);
    }
  });

  it("summarizes history once the score exists", () => {
    const history = [
      completed("a", 30, 28, 40, "2026-12-18T12:00:00.000Z"),
      completed("b", 29, 27, 40, "2026-12-19T12:00:00.000Z"),
      completed("c", 31, 30, 40, "2026-12-20T12:00:00.000Z"),
    ];
    const items = predictionCompareSummary({ completed: history[2]!, history });
    expect(items[0]?.key).toBe(CALIBRATION_I18N_KEYS.compareWellCalibrated);
    expect(items[1]?.key).toBe(CALIBRATION_I18N_KEYS.historySummary);
    expect(items[1]?.params.sampleSize).toBe(3);
    expect(Number(items[1]?.params.scorePercent)).toBeGreaterThan(90);
  });
});
