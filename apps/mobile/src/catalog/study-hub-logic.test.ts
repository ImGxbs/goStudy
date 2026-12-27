import { describe, expect, it } from "vitest";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import type { ContinueWatching } from "./auto-track-logic";
import {
  selectOtherSubjects,
  selectReviewTarget,
  selectStudyHero,
  shouldShowContextualReview,
  type StudyHeroInput,
} from "./study-hub-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device",
};

const subject = (id: string, name: string, sortOrder = 0): Subject => ({
  ...base,
  id,
  categoryId: null,
  name,
  colorToken: null,
  icon: null,
  sortOrder,
  archivedAt: null,
  isFavorite: false,
});

const topic = (id: string, subjectId: string, name: string, sortOrder = 0): Topic => ({
  ...base,
  id,
  subjectId,
  parentTopicId: null,
  name,
  sortOrder,
  isFavorite: false,
});

const lesson = (id: string, subjectId: string, topicId: string): Lesson => ({
  ...base,
  id,
  subjectId,
  topicId,
  categoryId: null,
  title: `Aula ${id}`,
  kind: "video",
  url: `https://example.com/${id}`,
  description: null,
  durationSeconds: 600,
  thumbnailUrl: null,
  provider: "youtube",
  providerRef: id,
  isFavorite: false,
  lastOpenedAt: null,
  completedAt: null,
  metadataRefreshedAt: null,
  videoHealth: "unknown" as const,
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
  sortOrder: 0,
});

const mat = subject("mat", "Matemática");
const funcoes = topic("funcoes", "mat", "Funções");
const entry: ContinueWatching = {
  subject: mat,
  topic: funcoes,
  lesson: lesson("l1", "mat", "funcoes"),
};

const input = (extra: Partial<StudyHeroInput> = {}): StudyHeroInput => ({
  hasGoal: true,
  hasSubjects: true,
  hasLessons: true,
  hasActivity: true,
  assembling: false,
  entry,
  ...extra,
});

describe("Estudar hero state selection", () => {
  it("no goal chosen shows the goal picker state first", () => {
    expect(selectStudyHero(input({ hasGoal: false })).kind).toBe("goal");
    expect(selectStudyHero(input({ hasGoal: false, entry: null })).kind).toBe("goal");
  });

  it("first use after the goal features the first lesson", () => {
    const hero = selectStudyHero(input({ hasActivity: false }));
    expect(hero.kind).toBe("first");
    if (hero.kind === "first") expect(hero.entry.lesson.id).toBe("l1");
  });

  it("with activity the hero continues the next lesson", () => {
    const hero = selectStudyHero(input());
    expect(hero.kind).toBe("continue");
    if (hero.kind === "continue") expect(hero.entry.subject.id).toBe("mat");
  });

  it("a watchable lesson wins even while assembly continues", () => {
    expect(selectStudyHero(input({ assembling: true })).kind).toBe("continue");
  });

  it("assembling with no next lesson is the honest preparing hero", () => {
    expect(selectStudyHero(input({ entry: null, assembling: true })).kind).toBe("preparing");
  });

  it("no lessons yet is preparing, never all-done or empty", () => {
    expect(
      selectStudyHero(input({ entry: null, hasLessons: false, hasActivity: false })).kind,
    ).toBe("preparing");
    expect(
      selectStudyHero(input({ entry: null, hasSubjects: false, hasLessons: false })).kind,
    ).toBe("preparing");
  });

  it("settled track with everything watched is all-done", () => {
    expect(selectStudyHero(input({ entry: null })).kind).toBe("allDone");
  });
});

describe("Revisão rápida target", () => {
  it("uses the continue-watching subject and module", () => {
    const target = selectReviewTarget(entry, [subject("fis", "Física"), mat], [funcoes]);
    expect(target?.subject.id).toBe("mat");
    expect(target?.topic?.id).toBe("funcoes");
  });

  it("falls back to the first subject and its first module", () => {
    const fis = subject("fis", "Física");
    const mecanica = topic("mecanica", "fis", "Mecânica", 1);
    const optica = topic("optica", "fis", "Óptica", 0);
    const target = selectReviewTarget(null, [fis, mat], [mecanica, optica, funcoes]);
    expect(target?.subject.id).toBe("fis");
    expect(target?.topic?.id).toBe("optica");
  });

  it("entry without a topic resolves the subject's first module", () => {
    const target = selectReviewTarget({ ...entry, topic: null }, [mat], [funcoes]);
    expect(target?.topic?.id).toBe("funcoes");
  });

  it("no subjects means no target (goal prompt)", () => {
    expect(selectReviewTarget(null, [], [])).toBeNull();
  });
});

describe("Estudar A+ main screen composition", () => {
  it("other subjects exclude the hero and keep learned order", () => {
    const entries = [{ id: "mat" }, { id: "por" }, { id: "fis" }, { id: "bio" }, { id: "his" }];
    expect(selectOtherSubjects(entries, "mat").map((entry) => entry.id)).toEqual([
      "por",
      "fis",
      "bio",
      "his",
    ]);
    expect(selectOtherSubjects(entries, null, 2).map((entry) => entry.id)).toEqual(["mat", "por"]);
  });

  it("contextual review only appears with a real module card count", () => {
    expect(shouldShowContextualReview({ hasContinueEntry: true, flashcardCount: 5 })).toBe(true);
    expect(shouldShowContextualReview({ hasContinueEntry: true, flashcardCount: 0 })).toBe(false);
    expect(shouldShowContextualReview({ hasContinueEntry: true, flashcardCount: undefined })).toBe(
      false,
    );
    expect(shouldShowContextualReview({ hasContinueEntry: false, flashcardCount: 5 })).toBe(false);
  });
});
