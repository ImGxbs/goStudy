/** Playlists A logic: Continuar derivation, real progress,
 * ready-made suggestions (0 omitted), duplicate names, reorder. */
import { describe, expect, it } from "vitest";

import type { Lesson, Playlist, PlaylistItem, Topic } from "@study-platform/core";

import {
  buildPlaylistEntries,
  continueTarget,
  isDuplicatePlaylistName,
  moveQueueItem,
  nextInQueue,
  playlistSuggestions,
  queueLessonIds,
  searchSavedLessons,
} from "./playlists-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function playlist(id: string, name: string, patch: Partial<Playlist> = {}): Playlist {
  return { ...base, id, name, description: null, isFavorite: false, ...patch };
}

function item(id: string, playlistId: string, lessonId: string, sortOrder: number): PlaylistItem {
  return { ...base, id, playlistId, lessonId, sortOrder };
}

function lesson(id: string, patch: Partial<Lesson> = {}): Lesson {
  return {
    ...base,
    id,
    subjectId: "s1",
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
    ...patch,
  } as Lesson;
}

function topic(id: string, sortOrder: number): Topic {
  return {
    ...base,
    id,
    subjectId: "s1",
    parentTopicId: null,
    name: id,
    sortOrder,
    isFavorite: false,
  };
}

describe("buildPlaylistEntries + continueTarget", () => {
  const playlists = [
    playlist("pl-old", "Antiga", { updatedAt: "2026-12-21T00:00:00.000Z" }),
    playlist("pl-new", "Recente", { updatedAt: "2026-12-22T00:00:00.000Z" }),
  ];
  const lessons = [
    lesson("l1", { completedAt: "2026-12-23T00:00:00.000Z" }),
    lesson("l2"),
    lesson("l3", { lastOpenedAt: "2026-12-29T10:00:00.000Z" }),
    lesson("l4"),
  ];
  const items = [
    item("i1", "pl-old", "l1", 0),
    item("i2", "pl-old", "l2", 1),
    item("i3", "pl-new", "l3", 0),
    item("i4", "pl-new", "l4", 1),
    item("i5", "pl-new", "gone", 2),
  ];

  it("orders by last touch derived from lesson openings, counts real progress", () => {
    const entries = buildPlaylistEntries(playlists, items, lessons);
    // pl-new was touched by opening l3 on 12-29, after pl-old's 12-23 completion.
    expect(entries.map((entry) => entry.playlist.id)).toEqual(["pl-new", "pl-old"]);
    const recent = entries[0];
    expect(recent?.total).toBe(3); // orphan counts in y, honestly
    expect(recent?.completed).toBe(0);
    expect(recent?.fraction).toBe(0);
    const old = entries[1];
    expect(old?.completed).toBe(1);
    expect(old?.fraction).toBe(0.5);
  });

  it("hero is the next pending lesson of the most recently touched fila", () => {
    const entries = buildPlaylistEntries(playlists, items, lessons);
    const target = continueTarget(entries);
    expect(target?.kind).toBe("next");
    expect(target?.entry.playlist.id).toBe("pl-new");
    expect(target?.lesson.id).toBe("l3");
  });

  it("skips finished filas and replays when every fila is done", () => {
    const doneLessons = lessons.map((entry) => ({
      ...entry,
      completedAt: "2026-12-29T00:00:00.000Z",
    }));
    const entries = buildPlaylistEntries(playlists, items, doneLessons);
    const target = continueTarget(entries);
    expect(target?.kind).toBe("replay");
    expect(target?.lesson.id).toBe("l3");
  });

  it("no playable lesson = no hero target (empty filas get their own hero)", () => {
    const entries = buildPlaylistEntries([playlist("pl", "Vazia")], [], []);
    expect(continueTarget(entries)).toBeNull();
    const orphanOnly = buildPlaylistEntries(
      [playlist("pl", "Órfã")],
      [item("i", "pl", "gone", 0)],
      [],
    );
    expect(continueTarget(orphanOnly)).toBeNull();
    expect(orphanOnly[0]?.queue[0]?.lesson).toBeNull();
  });

  it("queue ids skip orphans and next follows fila order", () => {
    const entries = buildPlaylistEntries(playlists, items, lessons);
    const ids = queueLessonIds(entries[0] as never);
    expect(ids).toEqual(["l3", "l4"]);
    expect(nextInQueue(ids, "l3")).toBe("l4");
    expect(nextInQueue(ids, "l4")).toBeNull();
    expect(nextInQueue(ids, "nope")).toBeNull();
  });
});

describe("isDuplicatePlaylistName", () => {
  const playlists = [playlist("a", "Revisão ENEM"), playlist("b", "Funções")];
  it("matches ignoring case and diacritics, excludes self on rename", () => {
    expect(isDuplicatePlaylistName(playlists, "revisao enem")).toBe(true);
    expect(isDuplicatePlaylistName(playlists, "  FUNÇÕES ")).toBe(true);
    expect(isDuplicatePlaylistName(playlists, "Funções", "b")).toBe(false);
    expect(isDuplicatePlaylistName(playlists, "Nova")).toBe(false);
    expect(isDuplicatePlaylistName(playlists, "   ")).toBe(false);
  });
});

describe("moveQueueItem", () => {
  const queue = [0, 1, 2].map((index) => ({
    item: item(`i${index}`, "pl", `l${index}`, index),
    lesson: lesson(`l${index}`),
  }));
  it("moves up/down and refuses impossible moves", () => {
    expect(moveQueueItem(queue, 1, -1)?.map((entry) => entry.id)).toEqual(["i1", "i0", "i2"]);
    expect(moveQueueItem(queue, 1, 1)?.map((entry) => entry.id)).toEqual(["i0", "i2", "i1"]);
    expect(moveQueueItem(queue, 0, -1)).toBeNull();
    expect(moveQueueItem(queue, 2, 1)).toBeNull();
  });
});

describe("playlistSuggestions", () => {
  const nowMs = Date.parse("2026-12-29T12:00:00.000Z");
  const lessons = [
    lesson("fav-old", { isFavorite: true, lastOpenedAt: "2026-12-20T00:00:00.000Z" }),
    lesson("fav-new", { isFavorite: true, lastOpenedAt: "2026-12-28T00:00:00.000Z" }),
    lesson("done-week", { completedAt: "2026-12-27T00:00:00.000Z" }),
    lesson("done-old", { completedAt: "2026-12-01T00:00:00.000Z" }),
    lesson("current-2", { topicId: "t2", sortOrder: 0 }),
    lesson("current-1", { topicId: "t1", sortOrder: 5 }),
    lesson("current-done", { topicId: "t1", completedAt: "2026-12-01T00:00:00.000Z" }),
    lesson("other-subject", { subjectId: "s2" }),
    lesson("discovered", {
      provider: "youtube",
      providerRef: "abc",
      description: "salva no Descobrir",
      createdAt: "2026-12-28T00:00:00.000Z",
    }),
    lesson("seeded", {
      provider: "youtube",
      providerRef: "xyz",
      description: "[goStudy:path role=theory step=1]",
    }),
  ];
  const topics = [topic("t1", 0), topic("t2", 1)];

  it("builds each suggestion from its honest definition", () => {
    const suggestions = playlistSuggestions({
      lessons,
      topics,
      currentSubjectId: "s1",
      nowMs,
    });
    const byId = Object.fromEntries(suggestions.map((s) => [s.id, s.lessonIds]));
    expect(byId.favorites).toEqual(["fav-new", "fav-old"]);
    expect(byId.weekReview).toEqual(["done-week"]);
    // Pending of s1 in module order: t1 lessons before t2, done excluded.
    expect(byId.currentSubject).toContain("current-1");
    expect(byId.currentSubject?.indexOf("current-1")).toBeLessThan(
      byId.currentSubject?.indexOf("current-2") ?? 0,
    );
    expect(byId.currentSubject).not.toContain("current-done");
    expect(byId.currentSubject).not.toContain("other-subject");
    expect(byId.discovered).toEqual(["discovered"]); // seeded line excluded
  });

  it("omits suggestions with 0 lessons", () => {
    expect(playlistSuggestions({ lessons: [], topics: [], currentSubjectId: null, nowMs })).toEqual(
      [],
    );
    const onlyFavorites = playlistSuggestions({
      lessons: [lesson("f", { isFavorite: true })],
      topics: [],
      currentSubjectId: null,
      nowMs,
    });
    expect(onlyFavorites.map((s) => s.id)).toEqual(["favorites"]);
  });

  it("caps at 20 lessons", () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      lesson(`fav-${index}`, { isFavorite: true }),
    );
    const [favorites] = playlistSuggestions({
      lessons: many,
      topics: [],
      currentSubjectId: null,
      nowMs,
    });
    expect(favorites?.lessonIds).toHaveLength(20);
  });
});

describe("searchSavedLessons", () => {
  const lessons = [
    lesson("a", { title: "Funções do 2º grau" }),
    lesson("b", { title: "Geometria plana", isFavorite: true }),
    lesson("c", { title: "Funções trigonométricas" }),
  ];
  const subjectName = () => "Matemática";
  const topicName = () => null;
  it("matches without diacritics and surfaces favorites first when empty", () => {
    expect(
      searchSavedLessons({ lessons, query: "funcoes", subjectName, topicName }).map((l) => l.id),
    ).toEqual(["a", "c"]);
    expect(searchSavedLessons({ lessons, query: "", subjectName, topicName })[0]?.id).toBe("b");
    expect(searchSavedLessons({ lessons, query: "xyz", subjectName, topicName })).toEqual([]);
  });
});
