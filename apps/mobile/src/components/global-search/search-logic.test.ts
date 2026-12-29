/** Buscar C+: hero rule, grade partition, recents, suggestions,
 * page merging and bar state. */
import { describe, expect, it } from "vitest";

import type { GlobalSearchResults } from "@study-platform/db";

import {
  mergeSearchPage,
  parseSearchRecents,
  partitionSearchTypes,
  pushSearchRecent,
  searchBarAction,
  searchSuggestions,
  selectSearchHero,
  totalSearchCount,
  type CurrentStudyContext,
} from "./search-logic";

const current: CurrentStudyContext = {
  subjectId: "sub-1",
  subjectName: "Matemática",
  topicId: "top-1",
  topicName: "Função quadrática",
};

const results = (over: Partial<GlobalSearchResults> = {}): GlobalSearchResults => ({
  subjects: [],
  modules: [],
  lessons: [],
  notes: [],
  questions: [],
  flashcards: [],
  tasks: [],
  hasMore: {
    subjects: false,
    modules: false,
    lessons: false,
    notes: false,
    questions: false,
    flashcards: false,
    tasks: false,
  },
  counts: { subjects: 0, modules: 0, lessons: 0, notes: 0, questions: 0, flashcards: 0, tasks: 0 },
  subjectNames: {},
  topicNames: {},
  ...over,
});

describe("selectSearchHero", () => {
  it("no term: hero is the current module; none without context", () => {
    expect(selectSearchHero({ query: "", current, results: results() })).toEqual({
      kind: "currentModule",
      subjectId: "sub-1",
      subjectName: "Matemática",
      topicName: "Função quadrática",
    });
    expect(selectSearchHero({ query: "", current: null, results: results() })).toBeNull();
  });

  it("term: current module beats subject beats module, accent-insensitive", () => {
    const withHits = results({
      subjects: [{ id: "sub-2", name: "Funções" } as never],
      modules: [{ id: "top-2", subjectId: "sub-2", name: "Função afim" } as never],
      subjectNames: { "sub-2": "Funções" },
    });
    expect(selectSearchHero({ query: "funcao", current, results: withHits })?.kind).toBe(
      "currentModule",
    );
    expect(selectSearchHero({ query: "funcao", current: null, results: withHits })).toEqual({
      kind: "subject",
      subjectId: "sub-2",
      subjectName: "Funções",
    });
    const moduleOnly = results({
      modules: [{ id: "top-2", subjectId: "sub-2", name: "Função afim" } as never],
      subjectNames: { "sub-2": "Matemática" },
    });
    expect(selectSearchHero({ query: "afim", current, results: moduleOnly })).toEqual({
      kind: "module",
      subjectId: "sub-2",
      subjectName: "Matemática",
      topicName: "Função afim",
    });
    expect(selectSearchHero({ query: "geometria", current, results: results() })).toBeNull();
  });
});

describe("grade partition and totals", () => {
  it("empty types are quiet, never cards; subjects stay in the grade", () => {
    const counts = {
      subjects: 1,
      modules: 3,
      lessons: 6,
      notes: 2,
      questions: 128,
      flashcards: 9,
      tasks: 0,
    };
    const { cards, quiet } = partitionSearchTypes(counts);
    expect(cards).toEqual(["lessons", "questions", "modules", "subjects", "notes", "flashcards"]);
    expect(quiet).toEqual(["tasks"]);
    expect(totalSearchCount(counts)).toBe(149);
  });
});

describe("recents", () => {
  it("parses untrusted JSON, dedupes without accents, caps at 6", () => {
    expect(parseSearchRecents("nope")).toEqual([]);
    expect(parseSearchRecents(["Função", "funcao", 42, "  ENEM  ", ""])).toEqual([
      "Função",
      "ENEM",
    ]);
    let recents: string[] = [];
    for (const term of ["a", "b", "c", "d", "e", "f", "g"]) {
      recents = pushSearchRecent(recents, term);
    }
    expect(recents).toEqual(["g", "f", "e", "d", "c", "b"]);
    expect(pushSearchRecent(recents, "  ")).toEqual(recents);
  });
});

describe("suggestions", () => {
  it("current module/subject then recents, never the failed term", () => {
    expect(
      searchSuggestions({
        query: "xyz",
        current,
        recents: ["função quadrática", "ENEM", "xyz"],
      }),
    ).toEqual(["Função quadrática", "Matemática", "ENEM"]);
  });
});

describe("mergeSearchPage", () => {
  it("filtered page appends one type and keeps full-search totals", () => {
    const previous = results({
      lessons: [{ id: "l1" } as never],
      counts: {
        subjects: 1,
        modules: 1,
        lessons: 12,
        notes: 0,
        questions: 5,
        flashcards: 0,
        tasks: 0,
      },
      subjectNames: { "sub-1": "Matemática" },
    });
    previous.hasMore.lessons = true;
    const page = results({
      lessons: [{ id: "l1" } as never, { id: "l2" } as never],
      topicNames: { "top-1": "Função quadrática" },
    });
    const merged = mergeSearchPage(previous, page, "lessons");
    expect(merged.lessons.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(merged.counts.lessons).toBe(12);
    expect(merged.counts.questions).toBe(5);
    expect(merged.hasMore.lessons).toBe(false);
    expect(merged.subjectNames["sub-1"]).toBe("Matemática");
    expect(merged.topicNames["top-1"]).toBe("Função quadrática");
  });
});

describe("searchBarAction", () => {
  it("grade views all, filtered with term clears, filtered alone returns", () => {
    expect(searchBarAction({ filter: null, hasQuery: false })).toBe("viewAll");
    expect(searchBarAction({ filter: null, hasQuery: true })).toBe("viewAll");
    expect(searchBarAction({ filter: "lessons", hasQuery: true })).toBe("clear");
    expect(searchBarAction({ filter: "all", hasQuery: true })).toBe("clear");
    expect(searchBarAction({ filter: "lessons", hasQuery: false })).toBe("backToGrade");
  });
});
