import { describe, expect, it } from "vitest";

import {
  initialLessonPlayerTab,
  lessonPlayerTabs,
  moduleDueCards,
  remainingMinutes,
} from "./lesson-player-logic";

describe("lessonPlayerTabs", () => {
  it("opens on Apoio when a diagram matched", () => {
    const tabs = lessonPlayerTabs({ hasSupportDiagram: true, hasPractice: true, hasCards: true });
    expect(tabs).toEqual(["support", "practice", "cards"]);
    expect(initialLessonPlayerTab(tabs)).toBe("support");
  });

  it("has no Apoio tab without a diagram match and opens on Praticar", () => {
    const tabs = lessonPlayerTabs({ hasSupportDiagram: false, hasPractice: true, hasCards: true });
    expect(tabs).toEqual(["practice", "cards"]);
    expect(initialLessonPlayerTab(tabs)).toBe("practice");
  });

  it("omits unwired flows and can be empty", () => {
    expect(
      lessonPlayerTabs({ hasSupportDiagram: true, hasPractice: false, hasCards: false }),
    ).toEqual(["support"]);
    const none = lessonPlayerTabs({
      hasSupportDiagram: false,
      hasPractice: false,
      hasCards: false,
    });
    expect(none).toEqual([]);
    expect(initialLessonPlayerTab(none)).toBeNull();
  });
});

describe("remainingMinutes", () => {
  it("rounds up from real duration and fraction", () => {
    expect(remainingMinutes({ durationSeconds: 1200, fraction: 0.4 })).toBe(12);
    expect(remainingMinutes({ durationSeconds: 61, fraction: 0.5 })).toBe(1);
  });

  it("never invents a remaining time", () => {
    expect(remainingMinutes({ durationSeconds: null, fraction: 0.4 })).toBeNull();
    expect(remainingMinutes({ durationSeconds: 1200, fraction: null })).toBeNull();
    expect(remainingMinutes({ durationSeconds: 1200, fraction: 0 })).toBeNull();
    expect(remainingMinutes({ durationSeconds: 1200, fraction: 1 })).toBeNull();
    expect(remainingMinutes({ durationSeconds: 0, fraction: 0.4 })).toBeNull();
  });
});

describe("moduleDueCards", () => {
  const due = [
    { id: "a", subjectId: "mat", topicId: "funcoes" },
    { id: "b", subjectId: "mat", topicId: "geometria" },
    { id: "c", subjectId: "fis", topicId: "funcoes" },
    { id: "d", subjectId: "mat", topicId: null },
  ];

  it("keeps only the lesson module when the topic is known", () => {
    expect(
      moduleDueCards(due, { subjectId: "mat", topicId: "funcoes" }).map((card) => card.id),
    ).toEqual(["a"]);
  });

  it("falls back to the subject when the lesson has no topic", () => {
    expect(moduleDueCards(due, { subjectId: "mat", topicId: null }).map((card) => card.id)).toEqual(
      ["a", "b", "d"],
    );
  });

  it("returns nothing without a subject", () => {
    expect(moduleDueCards(due, { subjectId: null, topicId: null })).toEqual([]);
  });
});
