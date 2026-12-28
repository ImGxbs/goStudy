import { describe, expect, it } from "vitest";

import type { Lesson } from "@study-platform/core";
import type { LessonCandidate } from "@study-platform/discovery";

import {
  destinationLabel,
  findSavedLesson,
  initialLessonDiscoveryMode,
  intentQuery,
  loadMoreSelection,
  preselectedLessonIndexes,
  recommendedLessonIndex,
  sheetOtherIndexes,
} from "./lesson-discovery-logic";

function candidate(overrides: Partial<LessonCandidate> = {}): LessonCandidate {
  return {
    providerId: "youtube",
    externalId: "video-1",
    title: "Funções do 1º grau",
    description: null,
    channelTitle: "Canal Aula",
    url: "https://www.youtube.com/watch?v=video-1",
    thumbnailUrl: null,
    durationSeconds: 600,
    publishedAt: null,
    attribution: "YouTube",
    ...overrides,
  };
}

describe("initialLessonDiscoveryMode", () => {
  it("opens the drawer only for a matched catalog context", () => {
    expect(initialLessonDiscoveryMode({ matchedSubject: true, matchedTopic: true })).toBe("sheet");
    expect(initialLessonDiscoveryMode({ matchedSubject: true, matchedTopic: false })).toBe("sheet");
    expect(initialLessonDiscoveryMode({ matchedSubject: false, matchedTopic: false })).toBe(
      "grade",
    );
  });
});

describe("recommendedLessonIndex", () => {
  it("prefers the first non-duplicate with channel and duration", () => {
    const candidates = [
      candidate({ externalId: "a", channelTitle: null, durationSeconds: null }),
      candidate({ externalId: "b", durationSeconds: null }),
      candidate({ externalId: "c" }),
      candidate({ externalId: "d" }),
    ];
    expect(recommendedLessonIndex(candidates, new Set())).toBe(2);
  });

  it("never recommends a duplicate and falls back honestly", () => {
    const candidates = [
      candidate({ externalId: "a" }),
      candidate({ externalId: "b", channelTitle: null, durationSeconds: null }),
    ];
    expect(recommendedLessonIndex(candidates, new Set([0]))).toBe(1);
    expect(recommendedLessonIndex(candidates, new Set([0, 1]))).toBe(-1);
    expect(recommendedLessonIndex([], new Set())).toBe(-1);
  });
});

describe("preselectedLessonIndexes", () => {
  it("pre-selects only the top 3 non-duplicates", () => {
    expect([...preselectedLessonIndexes(10, new Set([1]))]).toEqual([0, 2, 3]);
    expect([...preselectedLessonIndexes(2, new Set())]).toEqual([0, 1]);
    expect([...preselectedLessonIndexes(5, new Set([0, 1, 2, 3, 4]))]).toEqual([]);
  });
});

describe("loadMoreSelection", () => {
  it("preserves user choices and only tops up to the limit", () => {
    // User kept 1 of the first page: new page tops up to 3.
    expect([...loadMoreSelection(new Set([2]), 10, 20, new Set([10]))]).toEqual([2, 11, 12]);
    // User already has 3: load more selects nothing new.
    expect([...loadMoreSelection(new Set([0, 1, 2]), 10, 20, new Set())]).toEqual([0, 1, 2]);
    // Deselected everything on purpose stays deselected only below
    // the limit top-up; stale indexes past the old page drop out.
    expect([...loadMoreSelection(new Set([15]), 10, 12, new Set())]).toEqual([10, 11]);
  });
});

describe("intentQuery", () => {
  it("appends, replaces and never duplicates intents", () => {
    expect(intentQuery("Matemática Funções", "Revisão", ["Revisão", "Exercícios"])).toBe(
      "Matemática Funções Revisão",
    );
    expect(intentQuery("Matemática Funções Revisão", "Exercícios", ["Revisão", "Exercícios"])).toBe(
      "Matemática Funções Exercícios",
    );
    expect(intentQuery("Matemática Funções", "Funções", ["Funções"])).toBe("Matemática Funções");
    expect(intentQuery("", "Revisão")).toBe("Revisão");
    expect(intentQuery("  Funções  ", "")).toBe("Funções");
  });
});

describe("destinationLabel", () => {
  it("joins subject, topic and playlist, null when unknown", () => {
    expect(destinationLabel({ subjectName: "Matemática", topicName: "Funções" })).toBe(
      "Matemática · Funções",
    );
    expect(
      destinationLabel({
        subjectName: "Matemática",
        topicName: null,
        playlistName: "Revisão ENEM",
      }),
    ).toBe("Matemática · Revisão ENEM");
    expect(destinationLabel({ subjectName: " ", topicName: null })).toBeNull();
    expect(destinationLabel({})).toBeNull();
  });
});

describe("sheetOtherIndexes", () => {
  it("lists compact rows after the hero, capped", () => {
    expect(sheetOtherIndexes(10, 2)).toEqual([0, 1, 3, 4]);
    expect(sheetOtherIndexes(3, 0)).toEqual([1, 2]);
    expect(sheetOtherIndexes(0, -1)).toEqual([]);
  });
});

describe("findSavedLesson", () => {
  const lesson = {
    id: "lesson-1",
    provider: "youtube",
    providerRef: "video-1",
    url: "https://www.youtube.com/watch?v=video-1",
  } as Lesson;

  it("matches by provider ref or URL", () => {
    expect(findSavedLesson(candidate(), [lesson])?.id).toBe("lesson-1");
    expect(findSavedLesson(candidate({ externalId: "other" }), [lesson])?.id).toBe("lesson-1");
    expect(
      findSavedLesson(
        candidate({ externalId: "other", url: "https://www.youtube.com/watch?v=other" }),
        [lesson],
      ),
    ).toBeNull();
  });
});
