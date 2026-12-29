/** Buscar questões A: contexto manda (matéria/módulo/destino
 * inferidos), presets são recortes reais da tabela de bancas,
 * contagens nova/já tem fecham, afrouxar nunca é botão morto e a
 * barra existe em todos os estados. */
import { describe, expect, it } from "vitest";

import {
  hiddenCounts,
  inferredDestination,
  loosenedFilters,
  materiaForSubjectName,
  presetBancas,
  questionBarKind,
  readySearch,
  resultCounts,
} from "./question-discovery-logic";

describe("materiaForSubjectName", () => {
  it("maps profile subject names to expanded-bank materias", () => {
    expect(materiaForSubjectName("Matemática")).toBe("matematica");
    expect(materiaForSubjectName("Língua Portuguesa")).toBe("portugues");
    expect(materiaForSubjectName("Literatura Brasileira")).toBe("literatura");
    expect(materiaForSubjectName("Física")).toBe("fisica");
    expect(materiaForSubjectName("Inglês")).toBe("ingles");
  });

  it("returns null instead of guessing", () => {
    expect(materiaForSubjectName("Informática")).toBeNull();
    expect(materiaForSubjectName("")).toBeNull();
    expect(materiaForSubjectName(null)).toBeNull();
  });
});

describe("readySearch", () => {
  it("mounts officials for the subject/module in study, destination said", () => {
    expect(
      readySearch({
        subjectId: "mat",
        subjectName: "Matemática",
        moduleName: "Funções do 1º grau",
        materia: "matematica",
      }),
    ).toEqual({
      source: "expanded-bank",
      materia: "matematica",
      subjectId: "mat",
      destinationName: "Matemática",
      contextName: "Funções do 1º grau",
    });
  });

  it("falls back to the honest generic without context", () => {
    const ready = readySearch(null);
    expect(ready.materia).toBe("any");
    expect(ready.destinationName).toBeNull();
    expect(ready.contextName).toBeNull();
  });

  it("keeps destination even when the subject has no materia mapping", () => {
    const ready = readySearch({
      subjectId: "info",
      subjectName: "Informática",
      moduleName: null,
      materia: null,
    });
    expect(ready.materia).toBe("any");
    expect(ready.destinationName).toBe("Informática");
    expect(ready.contextName).toBe("Informática");
  });
});

describe("presetBancas", () => {
  const bancas = [
    { code: "enem_inep", nivel: "enem" },
    { code: "fuvest", nivel: "vestibular" },
    { code: "unicamp", nivel: "vestibular" },
    { code: "espcex", nivel: "militar_superior" },
    { code: "epcar", nivel: "militar_medio" },
    { code: "etec", nivel: "ingresso_tecnico" },
    { code: "obmep", nivel: "olimpiada" },
  ];

  it("derives vestibulares and militares/técnico from nivel", () => {
    expect(presetBancas("vestibulares", bancas)).toEqual(["fuvest", "unicamp"]);
    expect(presetBancas("militares-tecnico", bancas)).toEqual(["espcex", "epcar", "etec"]);
  });

  it("ENEM and outra matéria are not banca recortes", () => {
    expect(presetBancas("enem", bancas)).toBeNull();
    expect(presetBancas("outra-materia", bancas)).toBeNull();
  });
});

describe("resultCounts / hiddenCounts", () => {
  it("new pre-marked, owned sealed, counts close", () => {
    expect(resultCounts(10, new Set([2, 5]), new Set([0, 1, 3, 4, 6, 7, 8, 9]))).toEqual({
      total: 10,
      fresh: 8,
      owned: 2,
      selected: 8,
    });
    expect(hiddenCounts(10, 3, new Set([2, 5]))).toEqual({ hidden: 7, fresh: 6, owned: 1 });
    expect(hiddenCounts(3, 10, new Set())).toEqual({ hidden: 0, fresh: 0, owned: 0 });
  });
});

describe("loosenedFilters", () => {
  it("drops banca/preset/year/difficulty/keyword, keeps materia", () => {
    expect(
      loosenedFilters({
        banca: "fuvest",
        presetBancas: null,
        materia: "matematica",
        expandedYear: "2024",
        difficulty: "hard",
        keyword: "funções",
      }),
    ).toEqual({
      banca: "any",
      presetBancas: null,
      materia: "matematica",
      expandedYear: "any",
      difficulty: "any",
      keyword: "",
    });
  });

  it("is null when there is nothing to loosen (no dead button)", () => {
    expect(
      loosenedFilters({
        banca: "any",
        presetBancas: null,
        materia: "matematica",
        expandedYear: "any",
        difficulty: "any",
        keyword: "  ",
      }),
    ).toBeNull();
  });
});

describe("questionBarKind", () => {
  const base = { busy: false, offline: false, hasError: false, candidates: null, savedCount: null };

  it("covers every state with a next action", () => {
    expect(questionBarKind(base)).toBe("ready");
    expect(questionBarKind({ ...base, busy: true })).toBe("searching");
    expect(questionBarKind({ ...base, candidates: 10 })).toBe("results");
    expect(questionBarKind({ ...base, candidates: 0 })).toBe("empty");
    expect(questionBarKind({ ...base, hasError: true })).toBe("error");
    expect(questionBarKind({ ...base, offline: true })).toBe("offline");
    expect(questionBarKind({ ...base, savedCount: 8 })).toBe("saved");
  });

  it("results/saved win over a stale offline flag", () => {
    expect(questionBarKind({ ...base, offline: true, candidates: 10 })).toBe("results");
    expect(questionBarKind({ ...base, offline: true, savedCount: 2 })).toBe("saved");
  });
});

describe("inferredDestination", () => {
  it("subject wins, then free text, then the search label", () => {
    expect(
      inferredDestination({
        subjectName: "Matemática",
        freeTextName: "Outra",
        fallbackName: "ENEM",
      }),
    ).toBe("Matemática");
    expect(
      inferredDestination({ subjectName: null, freeTextName: " Direito ", fallbackName: "OAB" }),
    ).toBe("Direito");
    expect(
      inferredDestination({ subjectName: null, freeTextName: "", fallbackName: "Matemática" }),
    ).toBe("Matemática");
  });
});
