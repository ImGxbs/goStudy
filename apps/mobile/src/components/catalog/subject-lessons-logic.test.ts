/** Matéria B+: one fused state per module card (lessons + review
 * errors + mastery), current seal, honest preparing, no 0% noise. */
import { describe, expect, it } from "vitest";

import { moduleCardPlan, type ModuleCardInput } from "./subject-lessons-logic";

const base: ModuleCardInput = {
  lessonsTotal: 8,
  lessonsWatched: 0,
  isCurrent: false,
  needsReview: false,
  preparing: false,
  mastery: null,
  suggested: false,
};

describe("moduleCardPlan", () => {
  it("current module wins and carries the seal, even with review errors", () => {
    const plan = moduleCardPlan({
      ...base,
      isCurrent: true,
      needsReview: true,
      mastery: { state: "learning", score: 24 },
    });
    expect(plan.kind).toBe("current");
    expect(plan.isCurrent).toBe(true);
    expect(plan.needsReview).toBe(true);
    expect(plan.masteryScore).toBe(24);
  });

  it("review errors outrank learning, but not mastered or fully watched", () => {
    expect(
      moduleCardPlan({ ...base, needsReview: true, mastery: { state: "learning", score: 24 } })
        .kind,
    ).toBe("review");
    expect(
      moduleCardPlan({ ...base, needsReview: true, mastery: { state: "mastered", score: 90 } }),
    ).toMatchObject({ kind: "mastered", needsReview: false });
    expect(moduleCardPlan({ ...base, needsReview: true, lessonsWatched: 8 })).toMatchObject({
      kind: "completed",
      needsReview: false,
    });
  });

  it("preparing is honest 0/0 and never the current seal", () => {
    const plan = moduleCardPlan({
      ...base,
      lessonsTotal: 0,
      preparing: true,
      isCurrent: true,
      suggested: true,
    });
    expect(plan.kind).toBe("preparing");
    expect(plan.isCurrent).toBe(false);
    expect(plan.suggested).toBe(false);
  });

  it("empty but not preparing falls through to not started", () => {
    expect(moduleCardPlan({ ...base, lessonsTotal: 0 }).kind).toBe("notStarted");
  });

  it("learning from mastery or watched lessons; untouched hides 0%", () => {
    expect(moduleCardPlan({ ...base, mastery: { state: "learning", score: 24 } })).toMatchObject({
      kind: "learning",
      masteryScore: 24,
    });
    expect(moduleCardPlan({ ...base, lessonsWatched: 2 }).kind).toBe("learning");
    expect(moduleCardPlan({ ...base, mastery: { state: "not_started", score: 0 } })).toMatchObject({
      kind: "notStarted",
      masteryScore: null,
    });
  });

  it("suggested shows only when it adds information", () => {
    expect(moduleCardPlan({ ...base, suggested: true }).suggested).toBe(true);
    expect(moduleCardPlan({ ...base, suggested: true, isCurrent: true }).suggested).toBe(false);
    expect(
      moduleCardPlan({ ...base, suggested: true, mastery: { state: "mastered", score: 85 } })
        .suggested,
    ).toBe(false);
  });
});
