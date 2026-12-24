import { describe, expect, it } from "vitest";

import {
  advanceLaunchCount,
  EMPTY_HOME_CONTEXT,
  FEATURED_BASE_ORDER,
  featuredCandidates,
  featuredPriorities,
  estimateFlashcardLines,
  HOME_FLASHCARD_MAX_HEIGHT,
  HOME_FLASHCARD_MAX_LINES,
  homeFlashcardCardHeight,
  homeFlashcardContentHeight,
  parseLaunchCount,
  pickFeatured,
  pickHomeFeaturedState,
  pickHomeFlashcardsState,
  type HomeContext,
} from "./home-logic";

const calm: HomeContext = { dueFlashcards: 0, agendaToday: 0, subjects: 3 };
const busy: HomeContext = { dueFlashcards: 12, agendaToday: 2, subjects: 3 };
const fresh: HomeContext = { dueFlashcards: 0, agendaToday: 0, subjects: 0 };

function sequence(context: HomeContext, launches: number): string[] {
  return Array.from({ length: launches }, (_, index) => pickFeatured(index + 1, context));
}

describe("featured rotation", () => {
  it("changes on every launch and wraps around (no priorities)", () => {
    const picks = sequence(calm, FEATURED_BASE_ORDER.length * 2);
    for (let index = 1; index < picks.length; index++) {
      expect(picks[index]).not.toBe(picks[index - 1]);
    }
    // One full cycle covers every functionality exactly once, then repeats.
    expect(new Set(picks.slice(0, FEATURED_BASE_ORDER.length)).size).toBe(
      FEATURED_BASE_ORDER.length,
    );
    expect(picks.slice(FEATURED_BASE_ORDER.length)).toEqual(
      picks.slice(0, FEATURED_BASE_ORDER.length),
    );
  });

  it("changes on every launch across the wrap when priorities interleave", () => {
    for (const context of [busy, fresh, { dueFlashcards: 5, agendaToday: 0, subjects: 0 }]) {
      const candidates = featuredCandidates(context);
      const picks = sequence(context, candidates.length * 2);
      for (let index = 1; index < picks.length; index++) {
        expect(picks[index]).not.toBe(picks[index - 1]);
      }
      expect(picks.slice(candidates.length)).toEqual(picks.slice(0, candidates.length));
    }
  });

  it("picks launchCount % candidates.length", () => {
    const candidates = featuredCandidates(calm);
    candidates.forEach((id, index) => {
      expect(pickFeatured(index, calm)).toBe(id);
      expect(pickFeatured(index + candidates.length, calm)).toBe(id);
    });
  });
});

describe("context composition", () => {
  it("uses the base order when nothing is urgent", () => {
    expect(featuredPriorities(calm)).toEqual([]);
    expect(featuredCandidates(calm)).toEqual([...FEATURED_BASE_ORDER]);
    expect(featuredCandidates(EMPTY_HOME_CONTEXT)).toEqual([...FEATURED_BASE_ORDER]);
  });

  it("puts due flashcards in every other slot", () => {
    const candidates = featuredCandidates({ dueFlashcards: 4, agendaToday: 0, subjects: 2 });
    expect(candidates.filter((id) => id === "flashcards")).toHaveLength(candidates.length / 2);
    expect(candidates[0]).toBe("flashcards");
  });

  it("puts today's agenda in every other slot", () => {
    const candidates = featuredCandidates({ dueFlashcards: 0, agendaToday: 1, subjects: 2 });
    expect(candidates.filter((id) => id === "agenda")).toHaveLength(candidates.length / 2);
    expect(candidates[0]).toBe("agenda");
  });

  it("prioritizes creating the first subject, ahead of due flashcards", () => {
    expect(featuredPriorities({ dueFlashcards: 9, agendaToday: 9, subjects: 0 })).toEqual([
      "catalog",
      "flashcards",
      "agenda",
    ]);
    const candidates = featuredCandidates(fresh);
    expect(candidates[0]).toBe("catalog");
    expect(candidates.filter((id) => id === "catalog")).toHaveLength(candidates.length / 2);
  });

  it("splits the prominent slots between multiple priorities", () => {
    const candidates = featuredCandidates(busy);
    const prominent = candidates.filter((id) => id === "flashcards" || id === "agenda");
    expect(prominent).toHaveLength(candidates.length / 2);
    // Every non-priority functionality is still reachable.
    for (const id of FEATURED_BASE_ORDER) expect(candidates).toContain(id);
  });

  it("treats unknown subjects and invalid counts as not urgent", () => {
    expect(featuredPriorities({ dueFlashcards: 0, agendaToday: 0, subjects: null })).toEqual([]);
    expect(
      featuredPriorities({ dueFlashcards: -3, agendaToday: Number.NaN, subjects: Number.NaN }),
    ).toEqual([]);
    expect(
      featuredCandidates({
        dueFlashcards: Number.POSITIVE_INFINITY,
        agendaToday: -1,
        subjects: null,
      }),
    ).toEqual([...FEATURED_BASE_ORDER]);
  });
});

describe("launch count", () => {
  it("parses stored values and resets corrupt ones", () => {
    expect(parseLaunchCount(null)).toBe(0);
    expect(parseLaunchCount(undefined)).toBe(0);
    expect(parseLaunchCount("")).toBe(0);
    expect(parseLaunchCount("abc")).toBe(0);
    expect(parseLaunchCount("-2")).toBe(0);
    expect(parseLaunchCount("1.5")).toBe(0);
    expect(parseLaunchCount("7")).toBe(7);
  });

  it("advances by one per launch, starting at 1", () => {
    expect(advanceLaunchCount(null)).toEqual({ launchCount: 1, storedValue: "1" });
    expect(advanceLaunchCount("1")).toEqual({ launchCount: 2, storedValue: "2" });
    expect(advanceLaunchCount("corrupt")).toEqual({ launchCount: 1, storedValue: "1" });
    expect(advanceLaunchCount(String(Number.MAX_SAFE_INTEGER))).toEqual({
      launchCount: 1,
      storedValue: "1",
    });
  });

  it("tolerates edge launch counts when picking", () => {
    expect(pickFeatured(0, calm)).toBe(FEATURED_BASE_ORDER[0]);
    expect(pickFeatured(-5, calm)).toBe(FEATURED_BASE_ORDER[0]);
    expect(pickFeatured(Number.NaN, calm)).toBe(FEATURED_BASE_ORDER[0]);
    expect(pickFeatured(2.9, calm)).toBe(FEATURED_BASE_ORDER[2]);
  });
});

describe("decluttered Home featured hero", () => {
  it("is a loading placeholder until the first load settles, whatever else is known", () => {
    expect(
      pickHomeFeaturedState({
        loaded: false,
        hasGoal: false,
        subjects: 0,
        hasContinueEntry: false,
      }),
    ).toBe("loading");
    expect(
      pickHomeFeaturedState({
        loaded: false,
        hasGoal: true,
        subjects: 5,
        hasContinueEntry: true,
      }),
    ).toBe("loading");
  });

  it("shows the goal picker on first use: no goal and no subjects", () => {
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: false, subjects: 0, hasContinueEntry: false }),
    ).toBe("firstUse");
    // Unknown subject count with no goal still lands on the goal picker.
    expect(
      pickHomeFeaturedState({
        loaded: true,
        hasGoal: false,
        subjects: null,
        hasContinueEntry: false,
      }),
    ).toBe("firstUse");
  });

  it("continues watching whenever a next lesson exists", () => {
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: true, subjects: 5, hasContinueEntry: true }),
    ).toBe("continue");
    // Right after choosing a goal (subjects still assembling) and
    // even without a goal (manually added subjects) it wins.
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: true, subjects: 0, hasContinueEntry: true }),
    ).toBe("continue");
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: false, subjects: 2, hasContinueEntry: true }),
    ).toBe("continue");
  });

  it("celebrates all-done when goal + subjects exist and nothing is left to watch", () => {
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: true, subjects: 5, hasContinueEntry: false }),
    ).toBe("allDone");
    // Subjects without a goal, and a goal whose first subjects are
    // still assembling, also get the (never empty) all-done hero.
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: false, subjects: 2, hasContinueEntry: false }),
    ).toBe("allDone");
    expect(
      pickHomeFeaturedState({ loaded: true, hasGoal: true, subjects: 0, hasContinueEntry: false }),
    ).toBe("allDone");
    expect(
      pickHomeFeaturedState({
        loaded: true,
        hasGoal: true,
        subjects: Number.NaN,
        hasContinueEntry: false,
      }),
    ).toBe("allDone");
  });
});

describe("decluttered Home flashcards section", () => {
  it("shows the carousel when cards are due", () => {
    expect(pickHomeFlashcardsState({ dueCount: 8, totalFlashcards: 20, reviewsTotal: 0 })).toBe(
      "due",
    );
    expect(pickHomeFlashcardsState({ dueCount: 1, totalFlashcards: 1, reviewsTotal: 30 })).toBe(
      "due",
    );
  });

  it("invites first flashcards on first use / just-chosen goal / never reviewed", () => {
    expect(pickHomeFlashcardsState({ dueCount: 0, totalFlashcards: 0, reviewsTotal: 0 })).toBe(
      "first",
    );
    // Cards exist (goal just chosen) but none due and never reviewed.
    expect(pickHomeFlashcardsState({ dueCount: 0, totalFlashcards: 12, reviewsTotal: 0 })).toBe(
      "first",
    );
    // Everything deleted after reviewing: invite new cards, not "all done".
    expect(pickHomeFlashcardsState({ dueCount: 0, totalFlashcards: 0, reviewsTotal: 40 })).toBe(
      "first",
    );
  });

  it("claims all-done only when cards exist, none are due, and reviews happened", () => {
    expect(pickHomeFlashcardsState({ dueCount: 0, totalFlashcards: 20, reviewsTotal: 40 })).toBe(
      "allDone",
    );
    expect(
      pickHomeFlashcardsState({
        dueCount: Number.NaN,
        totalFlashcards: 20,
        reviewsTotal: 40,
      }),
    ).toBe("allDone");
  });
});

describe("home flashcard carousel card height", () => {
  it("stays compact at default reading scale (regression: giant empty card)", () => {
    expect(homeFlashcardCardHeight(17)).toBe(208);
    expect(homeFlashcardCardHeight(16)).toBeGreaterThanOrEqual(192);
    expect(homeFlashcardCardHeight(18)).toBeLessThanOrEqual(224);
  });
  it("grows with font scale but is capped", () => {
    expect(homeFlashcardCardHeight(22)).toBe(252);
    expect(homeFlashcardCardHeight(40)).toBe(252);
    expect(homeFlashcardCardHeight(Number.NaN)).toBe(208);
  });
});

describe("home flashcard adaptive height (text clipping regression)", () => {
  const base = { cardWidth: 304, stemSize: 17, alternativeSize: 16 };
  it("screenshot case: front and back each fit without stacking", () => {
    const height = homeFlashcardContentHeight({
      ...base,
      front: "Qual é a soma dos ângulos internos de um triângulo?",
      back: "A soma dos três ângulos internos de um triângulo é 180 graus.",
    });
    // Chrome 156 + at least 2 reading lines; fixed 208 clipped both.
    expect(height).toBeGreaterThan(208);
    expect(height).toBeLessThanOrEqual(HOME_FLASHCARD_MAX_HEIGHT);
  });
  it("OS font scale 1.3 grows height beyond the 1.0 cap math", () => {
    const input = {
      ...base,
      front: "Qual é a soma dos ângulos internos de um triângulo?",
      back: "A soma dos três ângulos internos de um triângulo é 180 graus.",
    };
    expect(homeFlashcardContentHeight({ ...input, osFontScale: 1.3 })).toBeGreaterThan(
      homeFlashcardContentHeight(input),
    );
  });
  it("short cards stay compact", () => {
    expect(homeFlashcardContentHeight({ ...base, front: "2 + 2?", back: "4" })).toBe(208);
  });
  it("long front/back grow within bounds and clamp lines", () => {
    const long = "palavra ".repeat(120);
    expect(estimateFlashcardLines(long, 304, 17)).toBeGreaterThan(HOME_FLASHCARD_MAX_LINES);
    const height = homeFlashcardContentHeight({ ...base, front: long, back: long });
    expect(height).toBeLessThanOrEqual(HOME_FLASHCARD_MAX_HEIGHT);
    expect(height).toBeGreaterThan(300);
  });
  it("math and images reserve space; font scale grows height", () => {
    const math = homeFlashcardContentHeight({
      ...base,
      front: "Resolva $\\frac{x^2-4}{x-2}$ para $x \\ne 2$ e simplifique a expressão resultante",
      back: "$x + 2$, pois o numerador fatora como $(x-2)(x+2)$.",
    });
    expect(math).toBeGreaterThan(208);
    const image = homeFlashcardContentHeight({
      ...base,
      front: "Observe a figura ![triângulo](https://example.com/t.png) e responda",
      back: "180 graus",
    });
    expect(image).toBeGreaterThan(math);
    const largeFont = homeFlashcardContentHeight({
      front: "Qual é a soma dos ângulos internos de um triângulo?",
      back: "A soma dos três ângulos internos de um triângulo é 180 graus.",
      cardWidth: 304,
      stemSize: 22,
      alternativeSize: 21,
    });
    expect(largeFont).toBeGreaterThan(
      homeFlashcardContentHeight({
        ...base,
        front: "Qual é a soma dos ângulos internos de um triângulo?",
        back: "A soma dos três ângulos internos de um triângulo é 180 graus.",
      }),
    );
  });
});
