import { describe, expect, it } from "vitest";

import {
  anchorScrollY,
  cardVariantForRank,
  dailyQuestionsState,
  defaultExpandedModuleIds,
  flashcardsSurfaceState,
  homeHeightBudgetDp,
  isAnchorOffScreen,
  lessonState,
  moduleState,
  nextLessonAfter,
  planHomeHero,
  resumeDuplicatesContinue,
  reviewTopicIds,
  scrollPolicy,
  scrollStateKey,
  sortSubjectsForStudy,
  subjectBucket,
  surfaceWeight,
  toggleExpanded,
  type SubjectSortEntry,
} from "./ux-logic";

describe("planHomeHero", () => {
  const base = {
    loaded: true,
    hasGoal: true,
    subjects: 5,
    hasContinueEntry: true,
    hasDistinctResume: false,
    canStudyNow: true,
  };
  it("loading wins before data settles", () => {
    expect(planHomeHero({ ...base, loaded: false })).toEqual({
      hero: "loading",
      secondary: "none",
    });
  });
  it("exact resume is the hero, continue demotes to secondary row", () => {
    expect(planHomeHero({ ...base, hasDistinctResume: true })).toEqual({
      hero: "resume",
      secondary: "continue",
    });
  });
  it("resume without continue falls back to Estudar agora secondary", () => {
    expect(planHomeHero({ ...base, hasDistinctResume: true, hasContinueEntry: false })).toEqual({
      hero: "resume",
      secondary: "studyNow",
    });
  });
  it("continue lesson is hero, Estudar agora secondary", () => {
    expect(planHomeHero(base)).toEqual({ hero: "continue", secondary: "studyNow" });
  });
  it("first use (no goal, no subjects) is never empty", () => {
    expect(planHomeHero({ ...base, hasGoal: false, subjects: 0, hasContinueEntry: false })).toEqual(
      { hero: "firstUse", secondary: "none" },
    );
    expect(
      planHomeHero({ ...base, hasGoal: false, subjects: null, hasContinueEntry: false }).hero,
    ).toBe("firstUse");
  });
  it("all done still offers Estudar agora", () => {
    expect(planHomeHero({ ...base, hasContinueEntry: false })).toEqual({
      hero: "allDone",
      secondary: "studyNow",
    });
  });
  it("no subjects means no guided secondary", () => {
    expect(planHomeHero({ ...base, canStudyNow: false }).secondary).toBe("none");
  });
});

describe("resumeDuplicatesContinue", () => {
  it("lesson resume pointing at the continue lesson duplicates", () => {
    expect(resumeDuplicatesContinue({ kind: "lesson", lessonId: "l1" }, "l1")).toBe(true);
  });
  it("other kinds / lessons do not duplicate", () => {
    expect(resumeDuplicatesContinue({ kind: "practice" }, "l1")).toBe(false);
    expect(resumeDuplicatesContinue({ kind: "lesson", lessonId: "l2" }, "l1")).toBe(false);
    expect(resumeDuplicatesContinue(null, "l1")).toBe(false);
    expect(resumeDuplicatesContinue({ kind: "lesson", lessonId: "l1" }, null)).toBe(false);
  });
});

describe("done compression", () => {
  it("done and empty compress to one-line rows", () => {
    expect(surfaceWeight("done")).toBe("row");
    expect(surfaceWeight("empty")).toBe("row");
    expect(surfaceWeight("pending")).toBe("card");
    expect(surfaceWeight("first")).toBe("card");
  });
  it("maps surface states", () => {
    expect(dailyQuestionsState(true)).toBe("done");
    expect(dailyQuestionsState(false)).toBe("pending");
    expect(flashcardsSurfaceState("allDone")).toBe("done");
    expect(flashcardsSurfaceState("due")).toBe("pending");
    expect(flashcardsSurfaceState("first")).toBe("first");
  });
  it("Home budget fits the ≤950dp target", () => {
    expect(homeHeightBudgetDp()).toBeLessThanOrEqual(950);
  });
});

describe("lessonState / moduleState", () => {
  it("completed wins over review", () => {
    expect(
      lessonState({ completedAt: "2026-12-22", lastOpenedAt: "2026-12-22", needsReview: true }),
    ).toBe("completed");
  });
  it("active errors read revisar, opened reads in progress", () => {
    expect(lessonState({ completedAt: null, lastOpenedAt: null, needsReview: true })).toBe(
      "review",
    );
    expect(lessonState({ completedAt: null, lastOpenedAt: "2026-12-22", needsReview: false })).toBe(
      "inProgress",
    );
    expect(lessonState({ completedAt: null, lastOpenedAt: null, needsReview: false })).toBe(
      "notStarted",
    );
  });
  it("module states", () => {
    expect(
      moduleState({
        lessonsTotal: 0,
        lessonsCompleted: 0,
        hasActivity: false,
        isCurrentModule: true,
      }),
    ).toBe("empty");
    expect(
      moduleState({
        lessonsTotal: 4,
        lessonsCompleted: 4,
        hasActivity: true,
        isCurrentModule: false,
      }),
    ).toBe("completed");
    expect(
      moduleState({
        lessonsTotal: 4,
        lessonsCompleted: 1,
        hasActivity: true,
        isCurrentModule: true,
      }),
    ).toBe("current");
    expect(
      moduleState({
        lessonsTotal: 4,
        lessonsCompleted: 1,
        hasActivity: true,
        isCurrentModule: false,
      }),
    ).toBe("inProgress");
    expect(
      moduleState({
        lessonsTotal: 4,
        lessonsCompleted: 0,
        hasActivity: false,
        isCurrentModule: false,
      }),
    ).toBe("future");
  });
});

describe("module collapse", () => {
  const modules = [
    { topicId: "m1", state: "completed" as const },
    { topicId: "m2", state: "current" as const },
    { topicId: "m3", state: "future" as const },
  ];
  it("only the current module expands by default", () => {
    expect([...defaultExpandedModuleIds(modules)]).toEqual(["m2"]);
  });
  it("all-done expands nothing", () => {
    expect(defaultExpandedModuleIds([{ topicId: "m1", state: "completed" }]).size).toBe(0);
  });
  it("toggle is immutable and reversible (never locked)", () => {
    const start = defaultExpandedModuleIds(modules);
    const opened = toggleExpanded(start, "m3");
    expect([...opened].sort()).toEqual(["m2", "m3"]);
    expect([...start]).toEqual(["m2"]);
    expect([...toggleExpanded(opened, "m3")]).toEqual(["m2"]);
  });
});

describe("sortSubjectsForStudy", () => {
  const entry = (partial: Partial<SubjectSortEntry> & { id: string }): SubjectSortEntry => ({
    lessonsWatched: 0,
    lessonsTotal: 10,
    lastOpenedAt: null,
    order: 0,
    ...partial,
  });
  it("in-progress (recent first), then not-started, completed last", () => {
    const sorted = sortSubjectsForStudy([
      entry({ id: "done", lessonsWatched: 10, order: 0 }),
      entry({ id: "fresh-b", order: 2 }),
      entry({ id: "doing-old", lessonsWatched: 3, lastOpenedAt: "2026-12-20", order: 1 }),
      entry({ id: "fresh-a", order: 1 }),
      entry({ id: "doing-new", lessonsWatched: 1, lastOpenedAt: "2026-12-22", order: 3 }),
    ]);
    expect(sorted.map((s) => s.id)).toEqual([
      "doing-new",
      "doing-old",
      "fresh-a",
      "fresh-b",
      "done",
    ]);
  });
  it("opened-but-unwatched counts as in progress; empty subject is not completed", () => {
    expect(subjectBucket(entry({ id: "x", lastOpenedAt: "2026-12-22" }))).toBe("inProgress");
    expect(subjectBucket(entry({ id: "y", lessonsTotal: 0 }))).toBe("notStarted");
  });
});

describe("anchoring math", () => {
  it("places the anchor at 35% of the viewport", () => {
    expect(anchorScrollY({ anchorY: 1000, viewportHeight: 700 })).toBe(1000 - 245);
  });
  it("clamps to top and to content end", () => {
    expect(anchorScrollY({ anchorY: 100, viewportHeight: 700 })).toBe(0);
    expect(anchorScrollY({ anchorY: 5000, viewportHeight: 700, contentHeight: 5200 })).toBe(4500);
  });
  it("non-finite inputs anchor to top", () => {
    expect(anchorScrollY({ anchorY: Number.NaN, viewportHeight: 700 })).toBe(0);
    expect(anchorScrollY({ anchorY: 1000, viewportHeight: 0 })).toBe(0);
  });
  it("off-screen detection both directions, partial counts as found", () => {
    const base = { anchorY: 1000, anchorHeight: 64, viewportHeight: 700 };
    expect(isAnchorOffScreen({ ...base, scrollY: 755 })).toBe(false); // anchored view
    expect(isAnchorOffScreen({ ...base, scrollY: 0 })).toBe(true); // below
    expect(isAnchorOffScreen({ ...base, scrollY: 2000 })).toBe(true); // above
    expect(isAnchorOffScreen({ ...base, scrollY: 1030 })).toBe(false); // partial
  });
});

describe("scroll policy", () => {
  it("hubs land on the hero, anchored screens anchor, sections restore", () => {
    expect(scrollPolicy({ transitionKey: undefined, hasAnchor: false })).toBe("top");
    expect(scrollPolicy({ transitionKey: "hub", hasAnchor: false })).toBe("top");
    expect(scrollPolicy({ transitionKey: "subjects", hasAnchor: false })).toBe("restore");
    expect(scrollPolicy({ transitionKey: "subject-lessons:s1", hasAnchor: true })).toBe("anchor");
  });
  it("restore keys are per entity, not shared per screen kind", () => {
    expect(scrollStateKey("/study", "subject-lessons:s1")).not.toBe(
      scrollStateKey("/study", "subject-lessons:s2"),
    );
  });
});

describe("nextLessonAfter", () => {
  const line = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("chains to the next lesson, null at the end / unknown", () => {
    expect(nextLessonAfter(line, "a")?.id).toBe("b");
    expect(nextLessonAfter(line, "c")).toBeNull();
    expect(nextLessonAfter(line, "zzz")).toBeNull();
  });
});

describe("reviewTopicIds", () => {
  it("derives revisar modules from active wrong questions", () => {
    const topics = reviewTopicIds({
      questions: [
        { id: "q1", topicId: "sub1" },
        { id: "q2", topicId: "m2" },
        { id: "q3", topicId: null },
      ],
      activeWrongQuestionIds: new Set(["q1", "q3"]),
      rootTopicId: (id) => (id === "sub1" ? "m1" : id),
    });
    expect([...topics]).toEqual(["m1"]);
  });
});

describe("vivid budget", () => {
  it("gradient reserved for hero + primaries", () => {
    expect(cardVariantForRank(0)).toBe("vivid");
    expect(cardVariantForRank(3)).toBe("vivid");
    expect(cardVariantForRank(4)).toBe("compact");
  });
});
