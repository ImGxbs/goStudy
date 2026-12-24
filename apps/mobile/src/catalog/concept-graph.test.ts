import { describe, expect, it } from "vitest";

import { CATALOG_SUBJECTS } from "./catalog-data";
import {
  aliasesForName,
  BANCA_MARKERS,
  CONCEPT_GRAPH,
  conceptsForModule,
  conceptScore,
  LEVEL_MARKERS,
} from "./concept-graph";

describe("concept graph knowledge base", () => {
  it("derives nodes from every catalog subject/module/submodule", () => {
    const catalogModules = CATALOG_SUBJECTS.flatMap((subject) => subject.modules);
    const catalogSubs = catalogModules.flatMap((entry) => entry.subtopics);
    expect(CONCEPT_GRAPH.subjects).toHaveLength(CATALOG_SUBJECTS.length);
    expect(CONCEPT_GRAPH.nodes.filter((node) => node.kind === "module")).toHaveLength(
      catalogModules.length,
    );
    expect(CONCEPT_GRAPH.nodes.filter((node) => node.kind === "submodule")).toHaveLength(
      catalogSubs.length,
    );
    expect(catalogModules.length).toBeGreaterThanOrEqual(120);
  });

  it("encodes prerequisite relations from catalog order", () => {
    const concepts = conceptsForModule({
      subjectName: "Matemática",
      moduleName: "Funções",
      subtopics: ["Função afim", "Função quadrática", "Função exponencial e logaritmos"],
    });
    expect(concepts.fromCatalog).toBe(true);
    expect(concepts.submodules[0]!.prerequisiteIds).toContain(concepts.module.id);
    expect(concepts.submodules[1]!.prerequisiteIds).toContain(concepts.submodules[0]!.id);
    expect(concepts.submodules[2]!.prerequisiteIds).toContain(concepts.submodules[1]!.id);
    // Previous module is the module-level prerequisite.
    expect(concepts.module.prerequisiteIds.length).toBeGreaterThan(0);
  });

  it("curates pt-BR synonyms, abbreviations and title variants", () => {
    const phrases = (name: string) => aliasesForName(name).map((alias) => alias.phrase);
    expect(phrases("Função afim")).toContain("funcao do 1 grau");
    expect(phrases("Função afim")).toContain("funcao do primeiro grau");
    expect(phrases("Função quadrática")).toContain("funcao do 2 grau");
    expect(phrases("Movimento uniforme")).toContain("mru");
    expect(phrases("Movimento uniformemente variado")).toContain("muv");
    expect(phrases("Progressão aritmética")).toContain("pa");
    expect(phrases("Progressão geométrica")).toContain("pg");
    expect(phrases("Leis de Newton")).toContain("inercia");
    expect(phrases("Membrana e transportes")).toContain("osmose");
    expect(phrases("Regência e crase")).toContain("crase");
    expect(phrases("Controle de constitucionalidade")).toContain("controle difuso");
    expect(phrases("Planilhas e fórmulas")).toContain("excel para concursos");
  });

  it("attaches homonym traps per concept, exempting the owning concept", () => {
    const math = conceptsForModule({
      subjectName: "Matemática",
      moduleName: "Funções",
      subtopics: ["Função afim"],
    });
    expect(math.module.negativeKeywords).toContain("excel");
    expect(math.module.negativeKeywords).toContain("funcoes organicas");
    const chem = conceptsForModule({
      subjectName: "Química",
      moduleName: "Química orgânica",
      subtopics: ["Funções orgânicas"],
    });
    expect(chem.submodules[0]!.negativeKeywords).not.toContain("funcoes organicas");
    expect(chem.submodules[0]!.aliases.map((alias) => alias.phrase)).toContain("alcool");
  });

  it("resolves en-US catalog names but keeps caller names for display", () => {
    const concepts = conceptsForModule({
      subjectName: "Mathematics",
      moduleName: "Functions",
      subtopics: ["Linear functions", "Quadratic functions"],
    });
    expect(concepts.fromCatalog).toBe(true);
    expect(concepts.module.name).toBe("Functions");
    expect(concepts.submodules[0]!.name).toBe("Linear functions");
    expect(concepts.submodules[0]!.aliases.map((alias) => alias.phrase)).toContain(
      "funcao do 1 grau",
    );
  });

  it("synthesizes nodes for custom modules with curated aliases", () => {
    const concepts = conceptsForModule({
      subjectName: "Revisão pessoal",
      moduleName: "Véspera",
      subtopics: ["Função afim", "MRU caseiro"],
    });
    expect(concepts.fromCatalog).toBe(false);
    expect(concepts.submodules[0]!.aliases.map((alias) => alias.phrase)).toContain(
      "funcao do primeiro grau",
    );
    expect(concepts.submodules[1]!.distinctiveTokens.length).toBeGreaterThan(0);
  });

  it("exposes level, banca and course markers", () => {
    expect(LEVEL_MARKERS.fundamental).toContain("ensino fundamental");
    expect(LEVEL_MARKERS.enem).toContain("enem");
    expect(LEVEL_MARKERS.concurso).toContain("concurso");
    expect(BANCA_MARKERS).toEqual(
      expect.arrayContaining(["enem", "fuvest", "cebraspe", "fgv", "vunesp"]),
    );
  });

  it("conceptScore understands synonyms and abbreviations", () => {
    expect(conceptScore("Funcoes do primeiro grau", ["funcao"])).toBe(1);
    expect(conceptScore("MRU movimento", ["uniforme"])).toBe(1);
    expect(conceptScore("Aula de história", ["funcao"])).toBe(0);
  });
});
