import { describe, expect, it } from "vitest";

import { QUESTION_FIELD_DEFAULTS, type Difficulty, type Question } from "@study-platform/core";

import {
  aiFillAllowance,
  aiShareCap,
  challengeTimeLimitSeconds,
  completeDaily,
  currentStreak,
  dateKeyOf,
  drawChallenge,
  drawDaily,
  drawFixation,
  drawReview,
  dedupPool,
  exposureLastSeenAtById,
  isDrawablePoolQuestion,
  mergeLastSeenAt,
  noveltyRepeats,
  parseQuestionExposureRegistry,
  pinQuestionFirst,
  questionStemExposureHash,
  recordQuestionExposures,
  trimAiShare,
  dedupSimuladoQuestions,
  dedupSimuladoQuestionsWithReport,
  drawSimulado,
  feedbackTiming,
  questionStemKey,
  isFeedbackVisible,
  publicQuestionView,
  provenanceRank,
  quotaDeficit,
  sessionComposition,
  sessionSummary,
  shiftDateKey,
  simuladoQuota,
  simuladoTimeLimitSeconds,
  targetCountFor,
  weakAreas,
  type PoolQuestion,
} from "./practice-logic";

let counter = 0;
function q(subjectId: string, difficulty: Difficulty, topicId: string | null = null): PoolQuestion {
  counter += 1;
  return { id: `q${counter}`, subjectId, topicId, difficulty };
}
function pool(
  subjectId: string,
  counts: Partial<Record<Difficulty, number>>,
  topicId: string | null = null,
): PoolQuestion[] {
  const out: PoolQuestion[] = [];
  for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
    for (let i = 0; i < (counts[difficulty] ?? 0); i++) out.push(q(subjectId, difficulty, topicId));
  }
  return out;
}
const difficulties = (items: PoolQuestion[]) => items.map((item) => item.difficulty);

describe("Fixação draw", () => {
  it("draws 5 easy, 4 medium, exactly 1 hard, easy-to-hard, subject-restricted", () => {
    const items = [
      ...pool("mat", { easy: 9, medium: 8, hard: 6 }),
      ...pool("fis", { easy: 9, medium: 8, hard: 6 }),
    ];
    const drawn = drawFixation(items, "mat", "seed-1");
    expect(drawn).toHaveLength(10);
    expect(drawn.every((item) => item.subjectId === "mat")).toBe(true);
    expect(difficulties(drawn)).toEqual([
      "easy",
      "easy",
      "easy",
      "easy",
      "easy",
      "medium",
      "medium",
      "medium",
      "medium",
      "hard",
    ]);
    expect(drawn.filter((item) => item.difficulty === "hard")).toHaveLength(1);
  });

  it("short corrective session (Progresso A+C): 5 questions, 3/1/1, one hard", () => {
    const items = pool("mat", { easy: 9, medium: 8, hard: 6 });
    const drawn = drawFixation(items, "mat", "seed-short", { count: 5 });
    expect(drawn).toHaveLength(5);
    expect(difficulties(drawn)).toEqual(["easy", "easy", "easy", "medium", "hard"]);
    expect(targetCountFor("fixation", 5)).toBe(5);
    expect(targetCountFor("fixation", undefined)).toBe(10);
    expect(targetCountFor("fixation", 7)).toBe(10);
  });

  it("never adds a second hard when easy/medium run out", () => {
    const items = pool("mat", { easy: 2, medium: 1, hard: 9 });
    const drawn = drawFixation(items, "mat", "seed-2");
    expect(drawn.filter((item) => item.difficulty === "hard")).toHaveLength(1);
    expect(drawn).toHaveLength(4);
  });

  it("returns partial sessions for small pools and empty for none", () => {
    expect(drawFixation(pool("mat", { easy: 3 }), "mat", "s")).toHaveLength(3);
    expect(drawFixation([], "mat", "s")).toEqual([]);
    expect(drawFixation(pool("fis", { easy: 5 }), "mat", "s")).toEqual([]);
  });

  it("quotaDeficit reports the fill still needed", () => {
    const drawn = pool("mat", { easy: 5, medium: 2 });
    expect(quotaDeficit(drawn, { easy: 5, medium: 4, hard: 1 })).toEqual({
      easy: 0,
      medium: 2,
      hard: 1,
    });
  });
});

describe("Revisar conteúdos draw", () => {
  it("only seen subjects, capped at 20, varied across subjects", () => {
    const items = [
      ...pool("mat", { easy: 10, medium: 10, hard: 10 }),
      ...pool("fis", { easy: 10, medium: 10, hard: 10 }),
      ...pool("qui", { easy: 10, medium: 10, hard: 10 }),
    ];
    const drawn = drawReview(items, { seenSubjectIds: new Set(["mat", "fis"]) }, "seed");
    expect(drawn).toHaveLength(20);
    expect(drawn.every((item) => item.subjectId !== "qui")).toBe(true);
    const perSubject = new Map<string, number>();
    for (const item of drawn)
      perSubject.set(item.subjectId, (perSubject.get(item.subjectId) ?? 0) + 1);
    expect(perSubject.get("mat")).toBe(10);
    expect(perSubject.get("fis")).toBe(10);
  });

  it("prioritizes wrong-before questions and deprioritizes recent ones", () => {
    const items = pool("mat", { easy: 30 });
    const wrongId = items[25]!.id;
    const recentIds = new Set(items.slice(0, 19).map((item) => item.id));
    const drawn = drawReview(
      items,
      { seenSubjectIds: new Set(["mat"]), wrongBeforeIds: new Set([wrongId]), recentIds },
      "seed",
    );
    expect(drawn[0]?.id).toBe(wrongId);
    const drawnIds = new Set(drawn.map((item) => item.id));
    // All 11 non-recent questions are in before recent fillers.
    for (const item of items.slice(19)) expect(drawnIds.has(item.id)).toBe(true);
  });

  it("caps due wrong returns per session (R1.3)", () => {
    const items = pool("mat", { easy: 40 });
    const wrongIds = new Set(items.slice(0, 15).map((item) => item.id));
    const drawn = drawReview(
      items,
      { seenSubjectIds: new Set(["mat"]), wrongBeforeIds: wrongIds },
      "seed",
    );
    expect(drawn).toHaveLength(20);
    expect(drawn.filter((item) => wrongIds.has(item.id))).toHaveLength(6);
  });

  it("Slice 4: discrimination + priority lead after wrong returns", () => {
    const items = pool("mat", { easy: 30 });
    const wrongId = items[0]!.id;
    const discriminationIds = [items[10]!.id, items[11]!.id, items[12]!.id, items[13]!.id];
    const priorityIds = [items[20]!.id];
    const drawn = drawReview(
      items,
      {
        seenSubjectIds: new Set(["mat"]),
        wrongBeforeIds: new Set([wrongId]),
        discriminationIds,
        priorityIds,
      },
      "seed",
    );
    expect(drawn).toHaveLength(20);
    expect(drawn[0]?.id).toBe(wrongId);
    expect(drawn.slice(1, 5).map((item) => item.id)).toEqual(discriminationIds);
    expect(drawn[5]?.id).toBe(priorityIds[0]);
  });

  it("partial when the seen pool is small; empty when nothing seen", () => {
    const items = pool("mat", { easy: 4, medium: 3 });
    expect(drawReview(items, { seenSubjectIds: new Set(["mat"]) }, "s")).toHaveLength(7);
    expect(drawReview(items, { seenSubjectIds: new Set() }, "s")).toEqual([]);
  });
});

describe("Slice 4 calibrated draws", () => {
  it("fixation prefers questions near the success band center", () => {
    const items = pool("mat", { easy: 20, medium: 20, hard: 20 });
    const scores = new Map(items.map((item, i) => [item.id, i % 2 === 0 ? 0.77 : 0.2]));
    const drawn = drawFixation(items, "mat", "seed", {
      successScore: (item) => scores.get(item.id) ?? 0,
      bandCenter: 0.77,
    });
    expect(drawn).toHaveLength(10);
    expect(drawn.every((item) => scores.get(item.id) === 0.77)).toBe(true);
  });

  it("fixation swaps discrimination items in preserving the quota", () => {
    const items = [...pool("mat", { easy: 9, medium: 8, hard: 6 })];
    const discriminationIds = [items[0]!.id, items[9]!.id];
    const drawn = drawFixation(items, "mat", "seed", { discriminationIds });
    expect(drawn).toHaveLength(10);
    expect(difficulties(drawn).filter((d) => d === "hard")).toHaveLength(1);
    for (const id of discriminationIds) {
      expect(drawn.some((item) => item.id === id)).toBe(true);
    }
  });
});

describe("Desafie-se draw + timing", () => {
  it("hard only, module-restricted (incl. subtopics), exact count", () => {
    const items = [
      ...pool("mat", { easy: 5, medium: 5, hard: 8 }, "mod-1"),
      ...pool("mat", { hard: 4 }, "mod-1-sub"),
      ...pool("mat", { hard: 9 }, "mod-2"),
    ];
    const drawn = drawChallenge(items, new Set(["mod-1", "mod-1-sub"]), 10, "seed");
    expect(drawn).toHaveLength(10);
    expect(drawn.every((item) => item.difficulty === "hard")).toBe(true);
    expect(drawn.every((item) => item.topicId !== "mod-2")).toBe(true);
    expect(drawChallenge(items, new Set(["mod-1"]), 5, "seed")).toHaveLength(5);
  });

  it("partial when the module has fewer hard questions", () => {
    const items = pool("mat", { hard: 3, medium: 9 }, "mod-1");
    expect(drawChallenge(items, new Set(["mod-1"]), 5, "s")).toHaveLength(3);
  });

  it("maps Gabriel's timing: 5 -> 40min, 10 -> 1h20", () => {
    expect(challengeTimeLimitSeconds(5)).toBe(40 * 60);
    expect(challengeTimeLimitSeconds(10)).toBe(80 * 60);
  });
});

describe("Simulado draw", () => {
  const subjects = ["mat", "fis", "qui", "bio"];
  const bigPool = subjects.flatMap((subject) => pool(subject, { easy: 30, medium: 40, hard: 20 }));

  it.each([40, 50, 60])("draws %i questions from the track only", (count) => {
    const items = [...bigPool, ...pool("hist", { easy: 30, medium: 30, hard: 30 })];
    const drawn = drawSimulado(items, subjects, count, "seed");
    expect(drawn).toHaveLength(count);
    expect(drawn.every((item) => subjects.includes(item.subjectId))).toBe(true);
    expect(new Set(drawn.map((item) => item.id)).size).toBe(count);
  });

  it("mixes subjects proportionally and difficulties exam-like", () => {
    const drawn = drawSimulado(bigPool, subjects, 40, "seed");
    const perSubject = new Map<string, number>();
    for (const item of drawn)
      perSubject.set(item.subjectId, (perSubject.get(item.subjectId) ?? 0) + 1);
    for (const subject of subjects) expect(perSubject.get(subject)).toBe(10);
    const quota = simuladoQuota(40);
    const have = { easy: 0, medium: 0, hard: 0 };
    for (const item of drawn) have[item.difficulty] += 1;
    expect(Math.abs(have.easy - quota.easy)).toBeLessThanOrEqual(2);
    expect(Math.abs(have.medium - quota.medium)).toBeLessThanOrEqual(2);
    expect(Math.abs(have.hard - quota.hard)).toBeLessThanOrEqual(2);
  });

  it("redistributes share from small subjects and returns partial honestly", () => {
    const items = [...pool("mat", { medium: 40 }), ...pool("fis", { medium: 2 })];
    const drawn = drawSimulado(items, ["mat", "fis"], 40, "seed");
    expect(drawn).toHaveLength(40);
    expect(drawSimulado(items, ["mat", "fis"], 60, "seed")).toHaveLength(42);
    expect(drawSimulado([], subjects, 40, "seed")).toEqual([]);
  });

  it("vestibulinho format: exact distribution caps and own-banca priority", () => {
    // ETEC-style split over 5 subjects, 50 questions.
    const caps = new Map([
      ["por", 13],
      ["mat", 13],
      ["cie", 12],
      ["his", 6],
      ["geo", 6],
    ]);
    const items = [...caps.keys()].flatMap((subject) =>
      pool(subject, { easy: 20, medium: 20, hard: 20 }),
    );
    const drawn = drawSimulado(items, [...caps.keys()], 50, "seed", { subjectCaps: caps });
    expect(drawn).toHaveLength(50);
    const perSubject = new Map<string, number>();
    for (const item of drawn)
      perSubject.set(item.subjectId, (perSubject.get(item.subjectId) ?? 0) + 1);
    for (const [subject, cap] of caps) expect(perSubject.get(subject), subject).toBe(cap);

    // Own-banca questions are drawn before similar-pool ones.
    const own = pool("mat", { medium: 10 }).map((item) => ({ ...item, bancaNome: "ETEC" }));
    const similar = pool("mat", { medium: 30 }).map((item) => ({
      ...item,
      bancaNome: "COTUCA",
    }));
    const priority = (item: PoolQuestion & { bancaNome?: string }) =>
      item.bancaNome === "ETEC" ? 0 : item.bancaNome === "COTUCA" ? 1 : 2;
    const drawnPriority = drawSimulado([...similar, ...own], ["mat"], 10, "seed", {
      priorityOf: priority,
    });
    expect(drawnPriority.every((item) => item.bancaNome === "ETEC")).toBe(true);
  });

  it("never repeats a stem inside one simulado, however it was banked", () => {
    const base = subjects.flatMap((subject) =>
      pool(subject, { easy: 15, medium: 15, hard: 10 }).map((item) => ({
        ...item,
        prompt: `Pergunta ${item.id} sobre o tema`,
      })),
    );
    // Same questions banked again under new ids (similar-pool copy,
    // surplus cache, renumbered/accented variants).
    const copies = base.slice(0, 60).map((item, index) => ({
      ...item,
      id: `copy-${index}`,
      prompt: `Questão ${index + 1} — ${item.prompt.toUpperCase()}!`,
    }));
    const drawn = drawSimulado([...copies, ...base], subjects, 50, "seed");
    expect(drawn).toHaveLength(50);
    expect(new Set(drawn.map((item) => item.id)).size).toBe(50);
    expect(new Set(drawn.map((item) => questionStemKey(item.prompt!))).size).toBe(50);
  });

  it("avoids already-seen questions across simulados where the pool allows", () => {
    const items = subjects.flatMap((subject) =>
      pool(subject, { easy: 20, medium: 20, hard: 20 }).map((item) => ({
        ...item,
        prompt: `Pergunta ${item.id}`,
      })),
    );
    const first = drawSimulado(items, subjects, 50, "simulado-1");
    const lastSeenAtById = new Map(first.map((item) => [item.id, 1_000]));
    const second = drawSimulado(items, subjects, 50, "simulado-2", { lastSeenAtById });
    expect(second).toHaveLength(50);
    const firstIds = new Set(first.map((item) => item.id));
    expect(second.some((item) => firstIds.has(item.id))).toBe(false);
    // Deterministic for the same seed + history.
    const again = drawSimulado(items, subjects, 50, "simulado-2", { lastSeenAtById });
    expect(again.map((item) => item.id)).toEqual(second.map((item) => item.id));
  });

  it("ETEC format: fresh similar-pool questions beat repeating the thin own pool", () => {
    const caps = new Map([
      ["por", 13],
      ["mat", 13],
      ["cie", 12],
      ["his", 6],
      ["geo", 6],
    ]);
    const own = [...caps.keys()].flatMap((subject) =>
      pool(subject, { medium: caps.get(subject)! }).map((item) => ({
        ...item,
        prompt: `ETEC ${item.id}`,
        bancaNome: "ETEC",
      })),
    );
    const similar = [...caps.keys()].flatMap((subject) =>
      pool(subject, { medium: 30 }).map((item) => ({
        ...item,
        prompt: `Similar ${item.id}`,
        bancaNome: "COTUCA",
      })),
    );
    const priorityOf = (item: PoolQuestion & { bancaNome?: string }) =>
      item.bancaNome === "ETEC" ? 0 : 1;
    // First simulado: own pool fills the 50-question format.
    const first = drawSimulado([...similar, ...own], [...caps.keys()], 50, "etec-1", {
      subjectCaps: caps,
      priorityOf,
    });
    expect(first).toHaveLength(50);
    expect(first.every((item) => item.bancaNome === "ETEC")).toBe(true);
    // Second simulado: every own question was seen, so the labeled
    // similar pool fills the same distribution instead of repeats.
    const lastSeenAtById = new Map(first.map((item) => [item.id, 2_000]));
    const second = drawSimulado([...similar, ...own], [...caps.keys()], 50, "etec-2", {
      subjectCaps: caps,
      priorityOf,
      lastSeenAtById,
    });
    expect(second).toHaveLength(50);
    expect(second.every((item) => item.bancaNome === "COTUCA")).toBe(true);
    const perSubject = new Map<string, number>();
    for (const item of second)
      perSubject.set(item.subjectId, (perSubject.get(item.subjectId) ?? 0) + 1);
    for (const [subject, cap] of caps) expect(perSubject.get(subject), subject).toBe(cap);
  });

  it("refills with oldest-seen questions only when fresh ones run out", () => {
    const items = pool("mat", { medium: 60 }).map((item) => ({
      ...item,
      prompt: `Pergunta ${item.id}`,
    }));
    // 10 unseen + 50 seen with increasing timestamps.
    const lastSeenAtById = new Map(items.slice(10).map((item, index) => [item.id, index + 1]));
    const drawn = drawSimulado(items, ["mat"], 50, "seed", { lastSeenAtById });
    expect(drawn).toHaveLength(50);
    const drawnIds = new Set(drawn.map((item) => item.id));
    for (const item of items.slice(0, 10)) expect(drawnIds.has(item.id)).toBe(true);
    // Oldest 40 seen refill; the 10 most recent stay out.
    for (const item of items.slice(10, 50)) expect(drawnIds.has(item.id)).toBe(true);
    for (const item of items.slice(50)) expect(drawnIds.has(item.id)).toBe(false);
  });

  it("a seen stem marks every banked copy as seen", () => {
    const fresh = pool("mat", { medium: 10 }).map((item) => ({
      ...item,
      prompt: `Nova ${item.id}`,
    }));
    const seenCopy = { ...pool("mat", { medium: 1 })[0]!, prompt: "Repetida no banco" };
    const otherCopy = { ...pool("mat", { medium: 1 })[0]!, prompt: "REPETIDA NO BANCO?" };
    const drawn = drawSimulado([seenCopy, otherCopy, ...fresh], ["mat"], 10, "seed", {
      lastSeenAtById: new Map([[seenCopy.id, 5_000]]),
    });
    expect(drawn.map((item) => item.id)).not.toContain(otherCopy.id);
    expect(drawn).toHaveLength(10);
  });

  it("dedupSimuladoQuestions drops id/stem repeats and caps at the format count", () => {
    const items = pool("mat", { medium: 60 }).map((item) => ({
      ...item,
      prompt: `Pergunta ${item.id}`,
    }));
    const withRepeats = [items[0]!, { ...items[1]!, prompt: items[0]!.prompt }, ...items];
    const deduped = dedupSimuladoQuestions(withRepeats, 50);
    expect(deduped).toHaveLength(50);
    expect(new Set(deduped.map((item) => item.id)).size).toBe(50);
    expect(new Set(deduped.map((item) => questionStemKey(item.prompt))).size).toBe(50);
  });

  it("vestibulinho simulado counts are accepted (20/30/36/48/50)", () => {
    for (const count of [20, 30, 36, 40, 48, 50]) {
      expect(targetCountFor("simulado", count)).toBe(count);
    }
    expect(targetCountFor("simulado", 7)).toBe(40);
    expect(targetCountFor("simulado", undefined)).toBe(40);
  });

  it("paces 3 minutes per question", () => {
    expect(simuladoTimeLimitSeconds(40)).toBe(120 * 60);
    expect(simuladoTimeLimitSeconds(60)).toBe(180 * 60);
  });
});

describe("Questões do dia + streak", () => {
  const items = [
    ...pool("mat", { easy: 10, medium: 6, hard: 6 }),
    ...pool("fis", { easy: 10, medium: 6, hard: 6 }),
    ...pool("qui", { easy: 10, medium: 6, hard: 6 }),
  ];
  const seen = new Set(["mat", "fis", "qui"]);

  it("draws 4 easy + 1 medium, medium last, never hard", () => {
    const drawn = drawDaily(items, seen, "2026-12-22", "profile-1");
    expect(drawn).toHaveLength(5);
    expect(difficulties(drawn)).toEqual(["easy", "easy", "easy", "easy", "medium"]);
  });

  it("is deterministic per day and changes the next day", () => {
    const a = drawDaily(items, seen, "2026-12-22", "profile-1").map((item) => item.id);
    const b = drawDaily(items, seen, "2026-12-22", "profile-1").map((item) => item.id);
    const c = drawDaily(items, seen, "2026-12-23", "profile-1").map((item) => item.id);
    expect(a).toEqual(b);
    expect(c).not.toEqual(a);
  });

  it("substitutes medium for missing easy but never uses hard", () => {
    const scarce = pool("mat", { easy: 2, medium: 6, hard: 6 });
    const drawn = drawDaily(scarce, new Set(["mat"]), "2026-12-22", "p");
    expect(drawn).toHaveLength(5);
    expect(drawn.some((item) => item.difficulty === "hard")).toBe(false);
  });

  it("date keys are local and shift across month/year bounds", () => {
    expect(dateKeyOf(new Date(2026, 11, 22, 23, 59))).toBe("2026-12-22");
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDateKey("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("streak counts consecutive days and survives until end of today", () => {
    const done = (dateKey: string) => ({
      dateKey,
      questionIds: ["a"],
      completedAt: `${dateKey}T12:00:00.000Z`,
      correct: 1,
      total: 1,
    });
    const records = {
      "2026-12-20": done("2026-12-20"),
      "2026-12-21": done("2026-12-21"),
    };
    expect(currentStreak(records, "2026-12-22")).toBe(2);
    expect(currentStreak(records, "2026-12-23")).toBe(0);
    const completed = completeDaily(records, {
      dateKey: "2026-12-22",
      questionIds: ["a", "b"],
      correct: 2,
      completedAt: "2026-12-22T12:00:00.000Z",
    });
    expect(completed.streak).toBe(3);
    expect(completed.alreadyDone).toBe(false);
    const again = completeDaily(completed.records, {
      dateKey: "2026-12-22",
      questionIds: ["a", "b"],
      correct: 0,
      completedAt: "2026-12-22T18:00:00.000Z",
    });
    expect(again.alreadyDone).toBe(true);
    expect(again.records["2026-12-22"]?.correct).toBe(2);
  });
});

describe("answer hiding + feedback timing", () => {
  const question = {
    id: "q1",
    profileId: "p1",
    subjectId: "mat",
    topicId: null,
    type: "multiple_choice",
    prompt: "2+2?",
    explanation: "Because arithmetic.",
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    payload: { options: ["3", "4"], correctIndex: 1 },
    sortOrder: 0,
    ...QUESTION_FIELD_DEFAULTS,
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "device",
  } as Question;

  it("public view carries no answer signal", () => {
    const view = publicQuestionView(question);
    expect(view.options).toEqual(["3", "4"]);
    expect(JSON.stringify(view)).not.toContain("correctIndex");
    expect(JSON.stringify(view)).not.toContain("Because arithmetic");
    expect(view).not.toHaveProperty("explanation");
  });

  it("immediate modes reveal after answering; simulado only at the end", () => {
    for (const mode of ["daily", "fixation", "review", "challenge"] as const) {
      expect(feedbackTiming(mode)).toBe("immediate");
      expect(isFeedbackVisible(mode, false, false)).toBe(false);
      expect(isFeedbackVisible(mode, true, false)).toBe(true);
    }
    expect(feedbackTiming("simulado")).toBe("atEnd");
    expect(isFeedbackVisible("simulado", true, false)).toBe(false);
    expect(isFeedbackVisible("simulado", true, true)).toBe(true);
  });
});

describe("results helpers", () => {
  it("summarizes and finds weak areas", () => {
    const results = [
      { questionId: "1", subjectId: "mat", topicId: "fun", isCorrect: false, score: 0 },
      { questionId: "2", subjectId: "mat", topicId: "fun", isCorrect: false, score: 0 },
      { questionId: "3", subjectId: "fis", topicId: null, isCorrect: true, score: 1 },
      { questionId: "4", subjectId: "mat", topicId: "geo", isCorrect: true, score: 1 },
    ];
    expect(sessionSummary(results)).toEqual({ total: 4, correct: 2, wrong: 2, score: 0.5 });
    expect(weakAreas(results)).toEqual([{ subjectId: "mat", topicId: "fun", wrong: 2, total: 2 }]);
  });

  it("annulled slots are excluded from the denominator, answered or blank", () => {
    const results = [
      { questionId: "1", subjectId: "mat", topicId: null, isCorrect: true, score: 1 },
      { questionId: "2", subjectId: "mat", topicId: null, isCorrect: false, score: 0 },
      // Annulled: no attempt (blank) and a stray recorded pick
      // both stay out of total/wrong/score and weak areas.
      {
        questionId: "3",
        subjectId: "mat",
        topicId: null,
        isCorrect: null,
        score: null,
        annulled: true,
      },
      {
        questionId: "4",
        subjectId: "mat",
        topicId: null,
        isCorrect: false,
        score: 0,
        annulled: true,
      },
    ];
    expect(sessionSummary(results)).toEqual({ total: 2, correct: 1, wrong: 1, score: 0.5 });
    expect(weakAreas(results)).toEqual([{ subjectId: "mat", topicId: null, wrong: 1, total: 2 }]);
  });
});

describe("provenance draw order + AI share cap", () => {
  const official = (difficulty: Difficulty): PoolQuestion => ({
    ...q("mat", difficulty),
    source: "imported",
    aiProvider: "expanded-bank",
  });
  const ai = (difficulty: Difficulty): PoolQuestion => ({
    ...q("mat", difficulty),
    source: "ai",
    aiProvider: "pollinations",
  });

  it("ranks official > unofficial > own > AI", () => {
    expect(provenanceRank(official("easy"))).toBe(0);
    // Unofficial bank (human-written) before own/manual, AI last.
    expect(provenanceRank({ ...q("mat", "easy"), source: "imported", aiProvider: "opentdb" })).toBe(
      1,
    );
    expect(
      provenanceRank({
        ...q("mat", "easy"),
        source: "imported",
        aiProvider: "banco-x",
        provenanceTier: "unofficial",
        sourceName: "Banco X",
      }),
    ).toBe(1);
    expect(provenanceRank({ ...q("mat", "easy"), source: "manual" })).toBe(2);
    expect(provenanceRank(ai("easy"))).toBe(3);
  });

  it("composition counts official/unofficial/AI/own separately", () => {
    const items = [
      official("easy"),
      { ...q("mat", "easy"), source: "imported", aiProvider: "opentdb" },
      { ...q("mat", "easy"), source: "manual" },
      ai("easy"),
    ];
    expect(sessionComposition(items)).toEqual({
      officialCount: 1,
      unofficialCount: 1,
      aiCount: 1,
      otherCount: 1,
      certoErradoCount: 0,
      relaxedCount: 0,
    });
  });

  it("draw pool dedup keeps the official copy of a cross-source duplicate", () => {
    const prompt =
      "Um trem percorre uma distância de 240 quilômetros em 3 horas mantendo velocidade constante. Qual é a velocidade média desse trem?";
    const payload = { options: ["60 km/h", "80 km/h"], correctIndex: 1 };
    const unofficialCopy: PoolQuestion = {
      ...q("mat", "easy"),
      prompt,
      type: "multiple_choice",
      payload,
      source: "imported",
      aiProvider: "opentdb",
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
    };
    const officialCopy: PoolQuestion = {
      ...q("mat", "easy"),
      prompt,
      type: "multiple_choice",
      payload,
      source: "imported",
      aiProvider: "expanded-bank",
      provenanceTier: "official",
    };
    const result = dedupPool([unofficialCopy, officialCopy]);
    expect(result.duplicatesRemoved).toBe(1);
    expect(result.pool).toEqual([officialCopy]);
    expect(result.idRemap.get(unofficialCopy.id)).toBe(officialCopy.id);
    // Simulado final guard: official replaces unofficial in place.
    const guarded = dedupSimuladoQuestionsWithReport([unofficialCopy, officialCopy], 50);
    expect(guarded.questions).toEqual([officialCopy]);
    expect(guarded.duplicatesRemoved).toBe(1);
  });

  it("caps AI at 10% of the session target (min 1)", () => {
    expect(aiShareCap(5)).toBe(1);
    expect(aiShareCap(10)).toBe(1);
    expect(aiShareCap(20)).toBe(2);
    expect(aiShareCap(40)).toBe(4);
    expect(aiShareCap(50)).toBe(5);
    expect(aiShareCap(60)).toBe(6);
    expect(aiFillAllowance(50, 3)).toBe(2);
    expect(aiFillAllowance(50, 9)).toBe(0);
  });

  it("Fixação/Dia draws prefer official over banked AI in every quota", () => {
    const items = [
      ...Array.from({ length: 10 }, () => ai("easy")),
      ...Array.from({ length: 10 }, () => ai("medium")),
      ...Array.from({ length: 5 }, () => ai("hard")),
      ...Array.from({ length: 5 }, () => official("easy")),
      ...Array.from({ length: 4 }, () => official("medium")),
      official("hard"),
    ];
    const drawn = drawFixation(items, "mat", "seed-prov");
    expect(drawn).toHaveLength(10);
    expect(sessionComposition(drawn)).toEqual({
      officialCount: 10,
      unofficialCount: 0,
      aiCount: 0,
      otherCount: 0,
      certoErradoCount: 0,
      relaxedCount: 0,
    });
    const daily = drawDaily(items, new Set(["mat"]), "2026-12-23", "profile-1");
    expect(sessionComposition(daily).aiCount).toBe(0);
  });

  it("Fixação simulation: extracted official-archive questions fill the session, AI capped out", () => {
    // Slice 3: bank stocked by official extraction (official-archive
    // provider, own banca) + similar official + banked AI. The draw
    // must prefer extracted own questions, keep AI at zero while
    // official supply suffices, and never leak answers in the pool
    // view (prompt/options only carry the question itself).
    const extracted = (difficulty: Difficulty): PoolQuestion => {
      const base = q("mat", difficulty);
      return {
        ...base,
        source: "imported",
        aiProvider: "official-archive",
        provenanceTier: "official",
        banca: "FAETEC",
        prompt: `Problema ${base.id}: ${["fracoes de uma pizza dividida entre amigos", "porcentagem de desconto numa compra a vista", "perimetro de um terreno retangular cercado", "velocidade media de um onibus em viagem", "juros simples de uma aplicacao mensal", "area de um triangulo de base conhecida", "equacao do primeiro grau com uma incognita", "razao entre grandezas proporcionais diretas", "media aritmetica das notas de um aluno", "volume de uma caixa em forma de paralelepipedo", "angulo complementar de um angulo agudo dado", "probabilidade de retirar uma bola vermelha"][counter % 12]}.`,
        payload: { options: ["1/2", "1/3", "1/4", "1/5"], correctIndex: 0 },
      };
    };
    const items = [
      ...Array.from({ length: 10 }, () => ai("easy")),
      ...Array.from({ length: 10 }, () => ai("medium")),
      ...Array.from({ length: 5 }, () => ai("hard")),
      ...Array.from({ length: 6 }, () => extracted("easy")),
      ...Array.from({ length: 5 }, () => extracted("medium")),
      extracted("hard"),
    ];
    const drawn = drawFixation(items, "mat", "seed-extraction");
    expect(drawn).toHaveLength(10);
    expect(sessionComposition(drawn).officialCount).toBe(10);
    expect(sessionComposition(drawn).aiCount).toBe(0);
    expect(drawn.every((item) => item.aiProvider === "official-archive")).toBe(true);
    expect(provenanceRank(extracted("easy"))).toBe(0);
  });

  it("AI only fills what official/own bank cannot", () => {
    const items = [
      ...Array.from({ length: 3 }, () => official("easy")),
      ...Array.from({ length: 10 }, () => ai("easy")),
      ...Array.from({ length: 10 }, () => ai("medium")),
      ai("hard"),
    ];
    const drawn = drawFixation(items, "mat", "seed-prov-2");
    expect(sessionComposition(drawn).officialCount).toBe(3);
    expect(drawn).toHaveLength(10);
  });

  it("composition breaks out certo/errado and relaxed official subsets", () => {
    const items = [
      {
        id: "mc",
        subjectId: "mat",
        topicId: null,
        difficulty: "medium" as const,
        provenanceTier: "official" as const,
        source: "imported",
        aiProvider: "expanded-bank",
        banca: "FUVEST",
        type: "multiple_choice",
      },
      {
        id: "ce",
        subjectId: "mat",
        topicId: null,
        difficulty: "medium" as const,
        provenanceTier: "official" as const,
        source: "imported",
        aiProvider: "expanded-bank",
        banca: "PAS UnB",
        type: "true_false",
      },
      {
        id: "old",
        subjectId: "mat",
        topicId: null,
        difficulty: "medium" as const,
        provenanceTier: "official" as const,
        source: "imported",
        aiProvider: "expanded-bank",
        banca: "EsPCEx",
        type: "multiple_choice",
        explanation: "Questão oficial incluída só como último recurso (prova de 2002).",
      },
    ];
    expect(sessionComposition(items)).toMatchObject({
      officialCount: 3,
      certoErradoCount: 1,
      relaxedCount: 1,
    });
  });
});

describe("Fixação fill guarantee top-up (Slice 2, 2026-12-23)", () => {
  it("own banca before similar, unseen before seen, inside the local draw", async () => {
    const { topUpFixation, fixationTopUpAvailable } = await import("./practice-logic");
    const mk = (id: string, banca: string, difficulty: Difficulty = "easy"): PoolQuestion => ({
      id,
      subjectId: "mat",
      topicId: null,
      difficulty,
      banca,
      provenanceTier: "official",
      source: "imported",
      prompt: `Questão ${id} sobre frações e porcentagens aplicadas ao cotidiano.`,
    });
    const own = Array.from({ length: 5 }, (_, i) => mk(`own${i}`, "ETEC"));
    const similar = Array.from({ length: 10 }, (_, i) => mk(`sim${i}`, "COTUCA"));
    const priorityOf = (q: PoolQuestion) => (q.banca === "ETEC" ? 0 : 1);
    // All unseen: own fills first.
    const fresh = drawFixation([...similar, ...own], "mat", "s", { priorityOf });
    expect(fresh.filter((q) => q.banca === "ETEC")).toHaveLength(5);
    // Own all seen, similar unseen: fresh similar beats repeating
    // the thin own pool (simulado precedent).
    const lastSeenAtById = new Map(own.map((q, i) => [q.id, 1_000 + i]));
    const repeat = drawFixation([...similar, ...own], "mat", "s", {
      priorityOf,
      lastSeenAtById,
    });
    expect(repeat.every((q) => q.banca === "COTUCA")).toBe(true);
    // Seen refill is oldest-first when nothing unseen remains.
    const allSeen = new Map([...own, ...similar].map((q, i) => [q.id, 5_000 - i]));
    const refill = drawFixation([...own, ...similar], "mat", "s", {
      priorityOf,
      lastSeenAtById: allSeen,
    });
    expect(refill).toHaveLength(10);
    expect(topUpFixation).toBeTypeOf("function");
    expect(fixationTopUpAvailable(refill, [...own, ...similar], "mat", [])).toBe(0);
  });

  it("difficulty relaxation completes 10 from the subject pool, labeled", async () => {
    const { topUpFixation } = await import("./practice-logic");
    const items = pool("mat", { easy: 2, medium: 1, hard: 9 });
    const drawn = drawFixation(items, "mat", "seed-2");
    expect(drawn).toHaveLength(4); // one-hard rule in the draw
    const topUp = topUpFixation(drawn, items, "mat", [], "seed-2");
    expect(topUp.questions).toHaveLength(10);
    expect(topUp.difficultyRelaxedCount).toBe(6);
    expect(topUp.adjacentCount).toBe(0);
    expect(difficulties(topUp.questions).slice(-7)).toEqual(Array(7).fill("hard"));
  });

  it("adjacent subjects complete 10, deduped by stem, partial only when exhausted", async () => {
    const { topUpFixation } = await import("./practice-logic");
    const mk = (id: string, subjectId: string, prompt: string): PoolQuestion => ({
      id,
      subjectId,
      topicId: null,
      difficulty: "easy",
      provenanceTier: "official",
      source: "imported",
      prompt,
    });
    const historia = Array.from({ length: 6 }, (_, i) =>
      mk(
        `h${i}`,
        "hist",
        `Questão de história número ${i} sobre o Brasil colonial e suas capitanias.`,
      ),
    );
    const geografia = [
      // Same stem banked under the adjacent subject: never repeats.
      mk("g-dup", "geo", historia[0]!.prompt!),
      ...Array.from({ length: 6 }, (_, i) =>
        mk(`g${i}`, "geo", `Questão de geografia número ${i} sobre clima e relevo do Brasil.`),
      ),
    ];
    const drawn = drawFixation(historia, "hist", "s");
    expect(drawn).toHaveLength(6);
    const topUp = topUpFixation(drawn, [...historia, ...geografia], "hist", ["geo"], "s");
    expect(topUp.questions).toHaveLength(10);
    expect(topUp.adjacentCount).toBe(4);
    expect(topUp.adjacentSubjectIds).toEqual(["geo"]);
    expect(topUp.questions.some((q) => q.id === "g-dup")).toBe(false);
    // Genuinely exhausted: honest partial.
    const exhausted = topUpFixation(drawn, historia, "hist", ["geo"], "s");
    expect(exhausted.questions).toHaveLength(6);
    expect(exhausted.adjacentCount).toBe(0);
  });

  it("simulated ETEC subjects: every subject fills 10 from own+similar pool shares", async () => {
    const { topUpFixation } = await import("./practice-logic");
    // Recipe: similar pool 2,401 gated (ETEC own 100 included),
    // subject shares from the ETEC format distribution
    // (13/13/12/6/6 of 50). All-easy tier (ingresso técnico).
    const shares: Record<string, number> = {
      "portugues-ef": 13,
      "matematica-ef": 13,
      "ciencias-ef": 12,
      "historia-ef": 6,
      "geografia-ef": 6,
    };
    for (const [subjectId, share] of Object.entries(shares)) {
      const poolSize = Math.round((2401 * share) / 50);
      const items: PoolQuestion[] = Array.from({ length: poolSize }, (_, i) => ({
        id: `${subjectId}-${i}`,
        subjectId,
        topicId: null,
        difficulty: "easy",
        banca: i < Math.round((100 * share) / 50) ? "ETEC" : "COTUCA",
        provenanceTier: "official",
        source: "imported",
        prompt: `Questão ${subjectId} número ${i} do banco oficial de vestibulinho.`,
      }));
      const drawn = drawFixation(items, subjectId, "sim", {
        priorityOf: (q) => (q.banca === "ETEC" ? 0 : 1),
      });
      expect(drawn, subjectId).toHaveLength(10);
      expect(topUpFixation(drawn, items, subjectId, [], "sim").questions, subjectId).toHaveLength(
        10,
      );
    }
  });
});

describe("audit 2026-12-24 pool invariants", () => {
  it("dedupPool never repeats an id, best provenance copy wins", () => {
    const aiCopy: PoolQuestion = {
      id: "same",
      subjectId: "s",
      topicId: null,
      difficulty: "easy",
      source: "ai",
      prompt: "Pergunta um sobre frações equivalentes?",
      type: "multiple_choice",
      payload: { options: ["1/2", "1/3"], correctIndex: 0 },
    };
    const officialCopy: PoolQuestion = {
      ...aiCopy,
      source: "imported",
      aiProvider: "expanded-bank",
      provenanceTier: "official",
    };
    const result = dedupPool([aiCopy, officialCopy, { ...officialCopy }]);
    expect(result.pool).toHaveLength(1);
    expect(result.pool[0]?.aiProvider).toBe("expanded-bank");
  });

  it("drawable gate rejects ungradeable payloads and broken figures", () => {
    const base: PoolQuestion = {
      id: "x",
      subjectId: "s",
      topicId: null,
      difficulty: "easy",
      prompt: "Quanto é 2 + 2?",
      type: "multiple_choice",
      payload: { options: ["3", "4"], correctIndex: 1 },
    };
    expect(isDrawablePoolQuestion(base)).toBe(true);
    expect(
      isDrawablePoolQuestion({ ...base, payload: { options: ["4", "4"], correctIndex: 0 } }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({ ...base, payload: { options: ["3", "4"], correctIndex: 5 } }),
    ).toBe(false);
    // Annulled slot (null gabarito) never draws in practice modes.
    expect(
      isDrawablePoolQuestion({
        ...base,
        payload: { options: ["3", "4"], correctIndex: null },
      } as PoolQuestion),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({ ...base, prompt: "Veja ![f](http://example.com/f.png) e responda" }),
    ).toBe(false);
    expect(isDrawablePoolQuestion({ ...base, prompt: "  " })).toBe(false);
    // Support-text quarantine: saved stem pointing at a fable/poem
    // it does not carry never draws (Gabriel 2026-12-24).
    expect(isDrawablePoolQuestion({ ...base, prompt: "De acordo com a fábula," })).toBe(false);
    expect(
      isDrawablePoolQuestion({
        ...base,
        prompt: "Escolha a alternativa que se aplica ao poema.",
      }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({
        ...base,
        prompt: "Mark the INCORRECT option according to the text.",
      }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({ ...base, prompt: "O uso dos termos destacados na canção" }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({
        ...base,
        prompt: `Leia a resenha para responder às questões 49 e 50. ${"Ping adorava flores e tudo que plantava floria lindamente no reino. ".repeat(6)}De acordo com a fábula,`,
      }),
    ).toBe(true);
    // Exact figure quarantine (full-seed audit 2026-12-25): a saved
    // copy of an unrescued figure-required row never draws; a later
    // rescued copy carrying the hosted figure does.
    expect(
      isDrawablePoolQuestion({
        ...base,
        prompt: "As despesas estão representadas no histograma abaixo.",
        explanation: "ref:expanded:ifes-2023-q017",
      }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({
        ...base,
        id: "seed:expanded:ifes-2023-q017",
        prompt: "As despesas estão representadas no histograma abaixo.",
      }),
    ).toBe(false);
    expect(
      isDrawablePoolQuestion({
        ...base,
        prompt: `As despesas estão representadas no histograma abaixo. ![figura|800x600](https://raw.githubusercontent.com/ImGxbs/goStudy/main/${"a".repeat(64)}.webp)`,
        explanation: "ref:expanded:ifes-2023-q017",
      }),
    ).toBe(true);
  });

  it("trimAiShare enforces the 10% cap on banked AI, order preserved", () => {
    const ai = (id: string): PoolQuestion => ({
      id,
      subjectId: "s",
      topicId: null,
      difficulty: "easy",
      source: "ai",
    });
    const official = (id: string): PoolQuestion => ({
      id,
      subjectId: "s",
      topicId: null,
      difficulty: "easy",
      source: "imported",
      aiProvider: "enem",
    });
    const trimmed = trimAiShare([ai("a1"), ai("a2"), official("o1"), ai("a3"), official("o2")], 10);
    expect(trimmed.map((question) => question.id)).toEqual(["a1", "o1", "o2"]);
  });
});

describe("exposure registry (repetition fix, part A)", () => {
  const prompt = "Considere a função quadrática e determine o vértice da parábola dada no plano.";

  it("parses stored JSON and rejects junk entries", () => {
    const parsed = parseQuestionExposureRegistry(
      JSON.stringify({
        version: 1,
        byQuestionId: { q1: 1000, q2: "ontem", q3: -5, "": 2000 },
        byStemHash: { abc: 3000, def: null },
      }),
    );
    expect(parsed.byQuestionId).toEqual({ q1: 1000 });
    expect(parsed.byStemHash).toEqual({ abc: 3000 });
    expect(parseQuestionExposureRegistry("not json").byQuestionId).toEqual({});
    expect(parseQuestionExposureRegistry(null).byStemHash).toEqual({});
    expect(parseQuestionExposureRegistry([1, 2]).byQuestionId).toEqual({});
  });

  it("records id + stem, refreshes on re-exposure, trims oldest past the cap", () => {
    const empty = parseQuestionExposureRegistry(null);
    const first = recordQuestionExposures(empty, [{ id: "q1", prompt }], 1000);
    expect(first.byQuestionId).toEqual({ q1: 1000 });
    expect(first.byStemHash).toEqual({ [questionStemExposureHash(prompt)]: 1000 });
    // Input untouched; re-exposure moves the timestamp forward.
    expect(empty.byQuestionId).toEqual({});
    const again = recordQuestionExposures(first, [{ id: "q1", prompt }], 5000);
    expect(again.byQuestionId.q1).toBe(5000);
    // An older timestamp never rewinds history.
    expect(recordQuestionExposures(again, [{ id: "q1", prompt }], 2000).byQuestionId.q1).toBe(5000);
    const capped = recordQuestionExposures(
      again,
      [
        { id: "q2", prompt: "Outra questão sobre frações e porcentagens aplicadas." },
        { id: "q3", prompt: "Mais uma questão sobre geometria plana e ângulos internos." },
      ],
      9000,
      2,
    );
    expect(Object.keys(capped.byQuestionId).sort()).toEqual(["q2", "q3"]);
    expect(Object.keys(capped.byStemHash)).toHaveLength(2);
  });

  it("a duplicate copy under a new id is seen via the stem hash", () => {
    const registry = recordQuestionExposures(
      parseQuestionExposureRegistry(null),
      [{ id: "original", prompt }],
      7000,
    );
    const seen = exposureLastSeenAtById(registry, [
      { id: "original", prompt },
      { id: "copy-banked-later", prompt },
      { id: "fresh", prompt: "Questão inédita sobre probabilidade e combinatória simples." },
      { id: "no-prompt" },
    ]);
    expect(seen.get("original")).toBe(7000);
    expect(seen.get("copy-banked-later")).toBe(7000);
    expect(seen.has("fresh")).toBe(false);
    expect(seen.has("no-prompt")).toBe(false);
  });

  it("mergeLastSeenAt unions sources with newest winning", () => {
    const merged = mergeLastSeenAt(
      new Map([
        ["a", 100],
        ["b", 300],
      ]),
      new Map([
        ["a", 200],
        ["c", 50],
      ]),
      new Map([["b", 10]]),
    );
    expect([...merged.entries()].sort()).toEqual([
      ["a", 200],
      ["b", 300],
      ["c", 50],
    ]);
  });

  it("noveltyRepeats flags seen draws except intentional returns", () => {
    const drawn = [{ id: "fresh" }, { id: "seen" }, { id: "wrong-return" }];
    const seen = new Set(["seen", "wrong-return"]);
    expect(noveltyRepeats(drawn, seen).map((q) => q.id)).toEqual(["seen", "wrong-return"]);
    expect(noveltyRepeats(drawn, seen, new Set(["wrong-return"])).map((q) => q.id)).toEqual([
      "seen",
    ]);
    expect(noveltyRepeats(drawn, new Set())).toEqual([]);
  });
});

describe("unseen-first draws in every mode (repetition fix, part A)", () => {
  it("Desafie-se: unseen hard questions before seen, oldest-seen refill", () => {
    const items = pool("mat", { hard: 12 }, "mod-1");
    const first = drawChallenge(items, new Set(["mod-1"]), 5, "seed");
    const seenAt = new Map(first.map((item, index) => [item.id, 1000 + index]));
    const second = drawChallenge(items, new Set(["mod-1"]), 5, "seed", {
      lastSeenAtById: seenAt,
    });
    expect(second.some((item) => seenAt.has(item.id))).toBe(false);
    // Everything seen: the five oldest refill, newest stay out.
    const allSeen = new Map(items.map((item, index) => [item.id, 1000 + index]));
    const refill = drawChallenge(items, new Set(["mod-1"]), 5, "seed", {
      lastSeenAtById: allSeen,
    });
    expect(refill.map((item) => item.id).sort()).toEqual(
      items
        .slice(0, 5)
        .map((item) => item.id)
        .sort(),
    );
  });

  it("Questões do dia: yesterday's exposed five do not repeat while fresh exist", () => {
    const items = [
      ...pool("mat", { easy: 10, medium: 5 }),
      ...pool("fis", { easy: 10, medium: 5 }),
      ...pool("qui", { easy: 10, medium: 5 }),
    ];
    const subjects = new Set(["mat", "fis", "qui"]);
    const yesterday = drawDaily(items, subjects, "2026-12-24", "profile-1");
    const seenAt = new Map(yesterday.map((item) => [item.id, 1000]));
    const today = drawDaily(items, subjects, "2026-12-25", "profile-1", {
      lastSeenAtById: seenAt,
    });
    expect(today).toHaveLength(5);
    expect(today.some((item) => seenAt.has(item.id))).toBe(false);
    expect(difficulties(today)).toEqual(["easy", "easy", "easy", "easy", "medium"]);
  });

  it("Revisar: unseen before seen-not-recent; due wrong still leads", () => {
    const items = pool("mat", { easy: 30 });
    const wrongId = items[0]!.id;
    const seenIds = items.slice(1, 16).map((item) => item.id);
    const lastSeenAtById = new Map<string, number>([
      [wrongId, 500],
      ...seenIds.map((id, index) => [id, 1000 + index] as [string, number]),
    ]);
    const drawn = drawReview(
      items,
      {
        seenSubjectIds: new Set(["mat"]),
        wrongBeforeIds: new Set([wrongId]),
        lastSeenAtById,
      },
      "seed",
    );
    expect(drawn).toHaveLength(20);
    expect(drawn[0]?.id).toBe(wrongId);
    // All 14 unseen questions enter before any seen refill.
    const unseenIds = new Set(items.slice(16).map((item) => item.id));
    for (const id of unseenIds) expect(drawn.some((item) => item.id === id)).toBe(true);
    // The 5 seen refills are the oldest-seen ones.
    const refills = drawn.filter((item) => seenIds.includes(item.id)).map((item) => item.id);
    expect(refills.sort()).toEqual(seenIds.slice(0, 5).sort());
  });

  it("Fixação: history on a removed duplicate applies to the kept copy", () => {
    const stem = "Determine o valor da expressão numérica com frações e potências dadas.";
    const officialCopy: PoolQuestion = {
      id: "official-copy",
      subjectId: "mat",
      topicId: null,
      difficulty: "easy",
      provenanceTier: "official",
      source: "imported",
      aiProvider: "expanded-bank",
      prompt: stem,
    };
    const unofficialCopy: PoolQuestion = {
      ...officialCopy,
      id: "unofficial-copy",
      provenanceTier: "unofficial",
      sourceName: "MMMLU",
    };
    const fresh = Array.from({ length: 12 }, (_, index) => ({
      id: `fresh-${index}`,
      subjectId: "mat",
      topicId: null,
      difficulty: "easy" as Difficulty,
      provenanceTier: "official" as const,
      source: "imported",
      aiProvider: "expanded-bank",
      prompt: `Questão inédita número ${index} sobre operações com números racionais e decimais.`,
    }));
    // The student answered the unofficial copy; dedup keeps the
    // official one, which must still count as seen.
    const drawn = drawFixation([unofficialCopy, officialCopy, ...fresh], "mat", "seed", {
      lastSeenAtById: new Map([["unofficial-copy", 1000]]),
    });
    expect(drawn.some((item) => item.id === "official-copy")).toBe(false);
    expect(drawn.some((item) => item.id === "unofficial-copy")).toBe(false);
  });

  it("official-first is never traded for novelty", () => {
    // A seen official question still outranks an unseen AI one:
    // novelty ordering lives inside the provenance tier.
    const seenOfficial: PoolQuestion = {
      id: "seen-official",
      subjectId: "mat",
      topicId: "mod-1",
      difficulty: "hard",
      provenanceTier: "official",
      source: "imported",
      aiProvider: "expanded-bank",
    };
    const freshAi: PoolQuestion = {
      id: "fresh-ai",
      subjectId: "mat",
      topicId: "mod-1",
      difficulty: "hard",
      source: "ai",
    };
    const drawn = drawChallenge([freshAi, seenOfficial], new Set(["mod-1"]), 1, "seed", {
      lastSeenAtById: new Map([["seen-official", 1000]]),
    });
    expect(drawn.map((item) => item.id)).toEqual(["seen-official"]);
  });
});

describe("pinQuestionFirst (Foto B · Praticar agora)", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }];

  it("moves an already-drawn question to the front, count exact", () => {
    expect(pinQuestionFirst(items, { id: "c" }, 5).map((item) => item.id)).toEqual([
      "c",
      "a",
      "b",
      "d",
      "e",
    ]);
  });

  it("inserts an absent question first and drops the tail", () => {
    expect(pinQuestionFirst(items, { id: "foto" }, 5).map((item) => item.id)).toEqual([
      "foto",
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("empty draw becomes just the pinned question", () => {
    expect(pinQuestionFirst([], { id: "foto" }, 5).map((item) => item.id)).toEqual(["foto"]);
  });
});
