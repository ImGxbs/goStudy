import { describe, expect, it } from "vitest";

import {
  groupSubjectsAll,
  subjectsAllBarKind,
  subjectsAllHeroKind,
  type SubjectsAllEntry,
} from "./subjects-all-logic";

function entry(id: string, patch: Partial<SubjectsAllEntry> = {}): SubjectsAllEntry {
  return {
    id,
    lessonsWatched: 0,
    lessonsTotal: 10,
    lastOpenedAt: null,
    order: 0,
    fromGoal: true,
    ...patch,
  };
}

describe("subjectsAllHeroKind (Ver todas A)", () => {
  const base = {
    subjectCount: 17,
    hasNextLesson: true,
    hasActivity: true,
    assembling: false,
    hasLessons: true,
  };

  it("leads with continue where the student stopped", () => {
    expect(subjectsAllHeroKind(base)).toBe("continue");
  });

  it("first use becomes the first lesson ready to start", () => {
    expect(subjectsAllHeroKind({ ...base, hasActivity: false })).toBe("first");
  });

  it("no watchable lesson while assembling reads as preparing, never fabricated", () => {
    expect(subjectsAllHeroKind({ ...base, hasNextLesson: false, assembling: true })).toBe(
      "preparing",
    );
    expect(
      subjectsAllHeroKind({ ...base, hasNextLesson: false, hasLessons: false, hasActivity: false }),
    ).toBe("preparing");
  });

  it("settled track with everything watched is allDone", () => {
    expect(subjectsAllHeroKind({ ...base, hasNextLesson: false })).toBe("allDone");
  });

  it("zero subjects is the honest empty state", () => {
    expect(subjectsAllHeroKind({ ...base, subjectCount: 0, hasNextLesson: false })).toBe("empty");
  });
});

describe("groupSubjectsAll (Ver todas A)", () => {
  const entries = [
    entry("hero", { lessonsWatched: 5, lastOpenedAt: "2026-12-29T10:00:00.000Z", order: 0 }),
    entry("continuing", { lessonsWatched: 3, lastOpenedAt: "2026-12-28T10:00:00.000Z", order: 1 }),
    entry("to-start", { order: 2 }),
    entry("outside", { fromGoal: false, lessonsWatched: 2, order: 3 }),
    entry("outside-new", { fromGoal: false, order: 4 }),
    entry("done", { lessonsWatched: 10, order: 5 }),
    entry("outside-done", { fromGoal: false, lessonsWatched: 10, order: 6 }),
  ];

  it("hero subject never repeats in the grade", () => {
    const groups = groupSubjectsAll({ entries, heroSubjectId: "hero", hasGoal: true });
    const all = [
      ...groups.continuing,
      ...groups.toStart,
      ...groups.outsideGoal,
      ...groups.completed,
    ].map((item) => item.id);
    expect(all).not.toContain("hero");
    expect(all).toHaveLength(entries.length - 1);
  });

  it("outside-goal subjects leave Continuando/Para começar for their own group", () => {
    const groups = groupSubjectsAll({ entries, heroSubjectId: "hero", hasGoal: true });
    expect(groups.continuing.map((item) => item.id)).toEqual(["continuing"]);
    expect(groups.toStart.map((item) => item.id)).toEqual(["to-start"]);
    expect(groups.outsideGoal.map((item) => item.id)).toEqual(["outside", "outside-new"]);
  });

  it("completed compress into the quiet line, goal or not", () => {
    const groups = groupSubjectsAll({ entries, heroSubjectId: "hero", hasGoal: true });
    expect(groups.completed.map((item) => item.id)).toEqual(["done", "outside-done"]);
  });

  it("without a goal there is no outside group", () => {
    const groups = groupSubjectsAll({ entries, heroSubjectId: null, hasGoal: false });
    expect(groups.outsideGoal).toEqual([]);
    expect(groups.continuing.map((item) => item.id)).toEqual(["hero", "continuing", "outside"]);
    expect(groups.toStart.map((item) => item.id)).toEqual(["to-start", "outside-new"]);
  });

  it("first use: everything not started, hero excluded", () => {
    const fresh = [entry("a", { order: 0 }), entry("b", { order: 1 }), entry("c", { order: 2 })];
    const groups = groupSubjectsAll({ entries: fresh, heroSubjectId: "a", hasGoal: true });
    expect(groups.continuing).toEqual([]);
    expect(groups.toStart.map((item) => item.id)).toEqual(["b", "c"]);
    expect(groups.completed).toEqual([]);
  });
});

describe("subjectsAllBarKind (Ver todas A)", () => {
  it("preparing wins over favorites without blocking", () => {
    expect(subjectsAllBarKind({ favorites: 3, preparing: true })).toBe("preparing");
  });

  it("settled bar counts favorites, or invites when none", () => {
    expect(subjectsAllBarKind({ favorites: 3, preparing: false })).toBe("favorites");
    expect(subjectsAllBarKind({ favorites: 0, preparing: false })).toBe("none");
  });
});
