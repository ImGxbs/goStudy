import { describe, expect, it } from "vitest";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import { trackById } from "../../catalog/catalog-logic";
import { flattenSubjectTopics, manageCounts, manageEntries } from "./manage-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function subject(id: string, name: string, patch: Partial<Subject> = {}): Subject {
  return {
    ...base,
    id,
    categoryId: null,
    name,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
    ...patch,
  };
}

function topic(id: string, subjectId: string, parentTopicId: string | null = null): Topic {
  return { ...base, id, subjectId, parentTopicId, name: id, sortOrder: 0, isFavorite: false };
}

function lesson(id: string, subjectId: string | null): Lesson {
  return {
    ...base,
    id,
    subjectId,
    topicId: null,
    categoryId: null,
    title: id,
    kind: "video",
    url: null,
    description: null,
    durationSeconds: null,
    thumbnailUrl: null,
    provider: "manual",
    providerRef: null,
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown",
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
  } as Lesson;
}

describe("manageEntries (A+)", () => {
  const subjects = [
    subject("s1", "Matemática"),
    subject("s2", "Português", { isFavorite: true }),
    subject("s3", "Biologia"),
    subject("s4", "História", { archivedAt: "2026-12-29T01:00:00.000Z" }),
  ];
  const topics = [topic("t1", "s1"), topic("t2", "s1"), topic("t3", "s1", "t1"), topic("t4", "s2")];
  const lessons = [lesson("l1", "s1"), lesson("l2", "s1"), lesson("l3", "s2"), lesson("l4", null)];

  it("favorites first, archived out, real counts", () => {
    const entries = manageEntries({ subjects, topics, lessons, track: null, filter: "all" });
    expect(entries.map((entry) => entry.subject.id)).toEqual(["s2", "s1", "s3"]);
    expect(entries[1]).toMatchObject({ moduleCount: 2, lessonCount: 2, fromGoal: false });
    expect(entries[0]).toMatchObject({ moduleCount: 1, lessonCount: 1 });
  });

  it("favorites filter keeps only favorites", () => {
    const entries = manageEntries({ subjects, topics, lessons, track: null, filter: "favorites" });
    expect(entries.map((entry) => entry.subject.id)).toEqual(["s2"]);
  });

  it("marks goal subjects from the chosen track", () => {
    const track = trackById("vestibulinho-etec");
    expect(track).not.toBeNull();
    const entries = manageEntries({ subjects, topics, lessons, track, filter: "all" });
    const math = entries.find((entry) => entry.subject.id === "s1");
    const bio = entries.find((entry) => entry.subject.id === "s3");
    expect(math?.fromGoal).toBe(true);
    expect(bio?.fromGoal).toBe(false);
  });
});

describe("manageCounts (A+)", () => {
  it("counts active, favorites, archived and active lessons only", () => {
    const counts = manageCounts({
      subjects: [subject("s1", "Matemática", { isFavorite: true }), subject("s2", "Português")],
      archivedSubjects: [subject("s3", "História", { archivedAt: "2026-12-29T01:00:00.000Z" })],
      lessons: [lesson("l1", "s1"), lesson("l2", "s3"), lesson("l3", null)],
    });
    expect(counts).toEqual({ total: 2, favorites: 1, archived: 1, lessons: 1 });
  });
});

describe("flattenSubjectTopics", () => {
  it("walks depth-first with indentation", () => {
    const flat = flattenSubjectTopics(
      [topic("a", "s1"), topic("b", "s1", "a"), topic("c", "s1"), topic("x", "s2")],
      "s1",
    );
    expect(flat.map((entry) => [entry.topic.id, entry.depth])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ]);
  });
});
