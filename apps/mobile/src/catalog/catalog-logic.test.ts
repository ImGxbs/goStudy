import { describe, expect, it } from "vitest";

import type { Subject, Topic } from "@study-platform/core";

import { CATALOG_SUBJECTS, CATALOG_TRACKS } from "./catalog-data";
import {
  firstModules,
  planCatalogAdd,
  resolveCatalogSubject,
  searchCatalog,
  starterPlan,
  subjectAddedState,
  subjectById,
  subjectSelection,
  trackById,
  trackSelection,
  trackSubjects,
} from "./catalog-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device",
};

const subject = (id: string, name: string): Subject => ({
  ...base,
  id,
  categoryId: null,
  name,
  colorToken: null,
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  isFavorite: false,
});

const topic = (
  id: string,
  subjectId: string,
  parentTopicId: string | null,
  name: string,
): Topic => ({
  ...base,
  id,
  subjectId,
  parentTopicId,
  name,
  sortOrder: 0,
  isFavorite: false,
});

describe("catalog integrity", () => {
  it("has unique track/subject/module/subtopic ids and resolvable references", () => {
    const trackIds = CATALOG_TRACKS.map((track) => track.id);
    expect(new Set(trackIds).size).toBe(trackIds.length);
    const subjectIds = CATALOG_SUBJECTS.map((entry) => entry.id);
    expect(new Set(subjectIds).size).toBe(subjectIds.length);
    const moduleIds: string[] = [];
    for (const entry of CATALOG_SUBJECTS) {
      expect(entry.modules.length).toBeGreaterThanOrEqual(2);
      for (const catalogModule of entry.modules) {
        moduleIds.push(catalogModule.id);
        for (const sub of catalogModule.subtopics) moduleIds.push(sub.id);
      }
    }
    expect(new Set(moduleIds).size).toBe(moduleIds.length);
    for (const track of CATALOG_TRACKS) {
      expect(trackSubjects(track)).toHaveLength(track.subjectIds.length);
    }
  });

  it("has pt-BR and en-US names everywhere (i18n parity)", () => {
    const names = [
      ...CATALOG_TRACKS.flatMap((track) => [track.name, track.description]),
      ...CATALOG_SUBJECTS.flatMap((entry) => [
        entry.name,
        ...entry.modules.flatMap((catalogModule) => [
          catalogModule.name,
          ...catalogModule.subtopics.map((sub) => sub.name),
        ]),
      ]),
    ];
    for (const name of names) {
      expect(name["pt-BR"].trim().length).toBeGreaterThan(0);
      expect(name["en-US"].trim().length).toBeGreaterThan(0);
    }
  });

  it("keeps a sensible inventory", () => {
    expect(CATALOG_TRACKS.map((track) => track.id)).toEqual([
      "enem",
      "vestibulares",
      "concursos",
      "ensino-medio",
      "ensino-fundamental",
      "vestibulinho-etec",
      "vestibulinho-cotuca",
      "vestibulinho-cotil",
      "vestibulinho-ifs",
      "vestibulinho-pedro-ii",
      "vestibulinho-militar",
      "vestibulinho-faetec",
      "vestibulinho-epcar",
    ]);
    const totalModules = CATALOG_SUBJECTS.reduce((total, entry) => total + entry.modules.length, 0);
    expect(totalModules).toBeGreaterThanOrEqual(90);
  });
});

describe("searchCatalog", () => {
  it("is diacritics-insensitive and finds modules", () => {
    const hits = searchCatalog("funcoes");
    expect(
      hits.some((hit) => hit.subject.id === "matematica" && hit.module?.id === "mat-funcoes"),
    ).toBe(true);
    expect(searchCatalog("")).toEqual([]);
    expect(searchCatalog("direito constitucional").length).toBeGreaterThan(0);
  });
});

describe("planCatalogAdd dedup/merge", () => {
  it("creates subject + module tree for a fresh profile", () => {
    const plan = planCatalogAdd(subjectSelection("matematica"), [], [], "pt-BR");
    expect(plan.subjectsToCreate).toEqual([
      { catalogSubjectId: "matematica", name: "Matemática", sortOrder: 0 },
    ]);
    const roots = plan.topicsToCreate.filter((entry) => entry.parentCatalogId === null);
    expect(roots).toHaveLength(subjectById("matematica")!.modules.length);
    expect(plan.topicsToCreate.length).toBeGreaterThan(roots.length);
    expect(plan.skippedModules).toBe(0);
  });

  it("reuses existing subject (either locale) and only adds missing modules", () => {
    const existing = subject("s1", "Mathematics");
    const firstModule = subjectById("matematica")!.modules[0]!;
    const topics = [
      topic("t1", "s1", null, firstModule.name["pt-BR"]),
      topic("t2", "s1", "t1", firstModule.subtopics[0]!.name["pt-BR"]),
    ];
    const plan = planCatalogAdd(subjectSelection("matematica"), [existing], topics, "pt-BR");
    expect(plan.subjectsToCreate).toEqual([]);
    expect(plan.skippedModules).toBe(1);
    expect(plan.topicsToCreate.some((entry) => entry.catalogId === firstModule.id)).toBe(false);
    // Missing subtopics of the present module are still added.
    const missingSubs = plan.topicsToCreate.filter(
      (entry) => entry.parentCatalogId === firstModule.id,
    );
    expect(missingSubs).toHaveLength(firstModule.subtopics.length - 1);
    expect(missingSubs[0]?.parentName).toBe(firstModule.name["pt-BR"]);
  });

  it("supports selected modules only and whole tracks", () => {
    const plan = planCatalogAdd(
      subjectSelection("fisica", new Set(["fis-cinematica"])),
      [],
      [],
      "en-US",
    );
    expect(plan.subjectsToCreate[0]?.name).toBe("Physics");
    expect(plan.topicsToCreate.filter((entry) => entry.parentCatalogId === null)).toHaveLength(1);

    const track = trackById("concursos")!;
    const trackPlan = planCatalogAdd(trackSelection(track), [], [], "pt-BR");
    expect(trackPlan.subjectsToCreate).toHaveLength(track.subjectIds.length);
  });

  it("reports added state", () => {
    const catalogSubject = subjectById("quimica")!;
    const existing = subject("s9", "Química");
    const topics = [topic("t9", "s9", null, catalogSubject.modules[0]!.name["pt-BR"])];
    const state = subjectAddedState(catalogSubject, [existing], topics);
    expect(state.existingSubjectId).toBe("s9");
    expect(state.presentModuleIds.size).toBe(1);
    expect(state.totalModules).toBe(catalogSubject.modules.length);
  });
});

describe("automation helpers", () => {
  it("starter plan round-robins subjects in module order, capped", () => {
    const selection = new Map<string, "all">([
      ["matematica", "all"],
      ["fisica", "all"],
    ]);
    const items = starterPlan(selection, "pt-BR", 6);
    expect(items).toHaveLength(6);
    expect(items.map((item) => item.catalogSubjectId)).toEqual([
      "matematica",
      "fisica",
      "matematica",
      "fisica",
      "matematica",
      "fisica",
    ]);
    expect(items.map((item) => item.dayOffset)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(items[0]?.moduleName).toBe(subjectById("matematica")!.modules[0]!.name["pt-BR"]);
  });

  it("first modules builds discovery queries", () => {
    const first = firstModules(subjectSelection("biologia"), "pt-BR", 2);
    expect(first).toHaveLength(2);
    expect(first[0]?.query).toContain("Biologia");
  });
});

describe("resolveCatalogSubject (EF vs ensino médio name collision)", () => {
  it("chosen vestibulinho track wins for same-name subjects", () => {
    const etec = trackById("vestibulinho-etec")!;
    expect(resolveCatalogSubject("Matemática", [], etec)?.id).toBe("matematica-ef");
    expect(resolveCatalogSubject("Português", [], etec)?.id).toBe("portugues-ef");
    const enem = trackById("enem")!;
    expect(resolveCatalogSubject("Matemática", [], enem)?.id).toBe("matematica");
  });

  it("module-name overlap resolves the level without a track", () => {
    const efModules = subjectById("matematica-ef")!.modules.map(
      (catalogModule) => catalogModule.name["pt-BR"],
    );
    expect(resolveCatalogSubject("Matemática", efModules)?.id).toBe("matematica-ef");
    const medioModules = subjectById("matematica")!.modules.map(
      (catalogModule) => catalogModule.name["pt-BR"],
    );
    expect(resolveCatalogSubject("Matemática", medioModules)?.id).toBe("matematica");
  });

  it("search finds vestibulinho institutions and redação EF", () => {
    expect(searchCatalog("etec").length).toBeGreaterThan(0);
    expect(searchCatalog("redacao").some((hit) => hit.subject.id === "redacao-ef")).toBe(true);
  });
});
