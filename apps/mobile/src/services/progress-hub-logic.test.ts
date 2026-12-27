import { describe, expect, it } from "vitest";

import {
  nextAchievement,
  progressHero,
  progressMilestone,
  progressQueue,
  trustedWeakPoints,
  type ProgressHeroInput,
  type ProgressWeakCandidate,
} from "./progress-hub-logic";

function weak(overrides: Partial<ProgressWeakCandidate>): ProgressWeakCandidate {
  return {
    kind: "module",
    key: "mod-funcoes",
    name: "Funções",
    subjectId: "mat",
    subjectName: "Matemática",
    accuracy: 0.42,
    answered: 18,
    improvement: -0.06,
    lowEvidence: false,
    score: 2,
    ...overrides,
  };
}

function input(overrides: Partial<ProgressHeroInput>): ProgressHeroInput {
  return {
    weakSubjects: [],
    weakModules: [],
    dueFlashcards: 0,
    dailyDoneToday: false,
    hasAnyData: true,
    ...overrides,
  };
}

describe("progressHero (A+C priority)", () => {
  it("weak point with evidence wins over flashcards and daily", () => {
    const hero = progressHero(
      input({ weakModules: [weak({})], dueFlashcards: 12, dailyDoneToday: false }),
    );
    expect(hero.kind).toBe("weak");
  });

  it("lowEvidence never becomes the hero (no invented weakness)", () => {
    const hero = progressHero(
      input({ weakModules: [weak({ lowEvidence: true })], dueFlashcards: 3 }),
    );
    expect(hero).toEqual({ kind: "flashcards", due: 3 });
  });

  it("module wins score ties over its subject; next weak is a different target", () => {
    const subject = weak({
      kind: "subject",
      key: "mat",
      name: "Matemática",
      subjectName: "Matemática",
      score: 2,
    });
    const other = weak({
      key: "mod-texto",
      name: "Interpretação de texto",
      subjectId: "por",
      subjectName: "Português",
      accuracy: 0.55,
      answered: 11,
      score: 1,
    });
    const hero = progressHero(input({ weakModules: [weak({}), other], weakSubjects: [subject] }));
    expect(hero.kind).toBe("weak");
    if (hero.kind === "weak") {
      expect(hero.weak.name).toBe("Funções");
      expect(hero.nextWeak?.name).toBe("Interpretação de texto");
    }
  });

  it("flashcards due beat the daily; daily beats done", () => {
    expect(progressHero(input({ dueFlashcards: 1 })).kind).toBe("flashcards");
    expect(progressHero(input({})).kind).toBe("daily");
    expect(progressHero(input({ dailyDoneToday: true })).kind).toBe("done");
  });

  it("new student gets the daily hero with the evidence gap named", () => {
    const hero = progressHero(input({ hasAnyData: false }));
    expect(hero).toEqual({ kind: "daily", hasEvidenceGap: true });
  });

  it("trustedWeakPoints drops lowEvidence and subjectless points", () => {
    const points = trustedWeakPoints({
      weakModules: [weak({ lowEvidence: true }), weak({ key: "m2", subjectId: "" })],
      weakSubjects: [weak({ kind: "subject", key: "mat" })],
    });
    expect(points.map((point) => point.key)).toEqual(["mat"]);
  });
});

describe("progressQueue", () => {
  it("after the weak hero: flashcards, else daily, else next weak", () => {
    const base = input({ weakModules: [weak({})] });
    expect(progressQueue({ ...base, dueFlashcards: 12 }, progressHero(base))).toEqual([
      { kind: "flashcards", due: 12 },
    ]);
    expect(progressQueue(base, progressHero(base))).toEqual([{ kind: "daily" }]);
    const done = { ...base, dailyDoneToday: true };
    expect(progressQueue(done, progressHero(done))).toEqual([]);
  });

  it("after flashcards: the daily; after daily/done: nothing queued", () => {
    const cards = input({ dueFlashcards: 4 });
    expect(progressQueue(cards, progressHero(cards))).toEqual([{ kind: "daily" }]);
    const daily = input({});
    expect(progressQueue(daily, progressHero(daily))).toEqual([]);
  });
});

describe("nextAchievement", () => {
  it("closest ratio wins; brand-new student hears the smallest target", () => {
    const states = [
      { id: "questions-1000", unlocked: false, progress: 0, target: 1000 },
      { id: "first-question", unlocked: false, progress: 0, target: 1 },
      { id: "questions-100", unlocked: false, progress: 90, target: 100 },
      { id: "streak-3", unlocked: true, progress: 3, target: 3 },
    ];
    expect(nextAchievement(states)?.id).toBe("questions-100");
    expect(nextAchievement(states.map((s) => ({ ...s, progress: 0 })))?.id).toBe("first-question");
    expect(nextAchievement(states.map((s) => ({ ...s, unlocked: true })))).toBeNull();
  });
});

describe("progressMilestone", () => {
  const modules = [
    {
      moduleId: "a",
      moduleName: "Funções",
      subjectId: "mat",
      lessonsTotal: 8,
      lessonsCompleted: 6,
    },
    {
      moduleId: "b",
      moduleName: "Geometria",
      subjectId: "mat",
      lessonsTotal: 5,
      lessonsCompleted: 0,
    },
    { moduleId: "c", moduleName: "Célula", subjectId: "bio", lessonsTotal: 4, lessonsCompleted: 0 },
  ];

  it("module in progress + next of the same subject + lessons left", () => {
    const milestone = progressMilestone(modules, 0.5);
    expect(milestone.current?.moduleName).toBe("Funções");
    expect(milestone.next?.moduleName).toBe("Geometria");
    expect(milestone.lessonsLeft).toBe(2);
    expect(milestone.fraction).toBeCloseTo(0.75);
  });

  it("no modules: week-goal milestone with the week fraction", () => {
    const milestone = progressMilestone([], 0.4);
    expect(milestone.current).toBeNull();
    expect(milestone.fraction).toBeCloseTo(0.4);
  });
});
