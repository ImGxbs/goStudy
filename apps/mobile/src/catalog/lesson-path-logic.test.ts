import { describe, expect, it } from "vitest";

import type { LessonCandidate } from "@study-platform/discovery";

import {
  assembleLessonPath,
  classifyRole,
  conceptScore,
  decodePathMeta,
  encodePathMeta,
  lessonQueriesFor,
  parseSequenceNumber,
  stripPathMeta,
} from "./lesson-path-logic";
import { mergeLearningLine } from "./module-prep-logic";

let counter = 0;
function lesson(partial: Partial<LessonCandidate>): LessonCandidate {
  counter += 1;
  return {
    providerId: "keyless-youtube",
    externalId: `vid-${counter}`,
    title: "Funções aula",
    description: null,
    channelTitle: "Canal A",
    url: "https://youtube.com/watch?v=x",
    thumbnailUrl: "https://img/x.jpg",
    durationSeconds: 1200,
    publishedAt: null,
    attribution: "YouTube",
    ...partial,
  };
}

const options = {
  subjectName: "Matemática",
  moduleName: "Funções",
  subtopics: ["Função afim", "Função quadrática", "Função exponencial e logaritmos"],
  level: "medio" as const,
};

describe("parseSequenceNumber", () => {
  it("parses pt-BR numbered series", () => {
    expect(parseSequenceNumber("Funções - Aula 2")).toBe(2);
    expect(parseSequenceNumber("Cinemática parte 3")).toBe(3);
    expect(parseSequenceNumber("Aula #4 Função afim")).toBe(4);
    expect(parseSequenceNumber("Funções 2/5")).toBe(2);
    expect(parseSequenceNumber("Funções aula completa ENEM")).toBeNull();
  });
});

describe("classifyRole", () => {
  it("orders intro/theory/examples/exercises/review by title signals", () => {
    expect(classifyRole("Introdução às funções - o que é função")).toBe("intro");
    expect(classifyRole("Função afim - teoria completa")).toBe("theory");
    expect(classifyRole("Função quadrática exemplos passo a passo")).toBe("examples");
    expect(classifyRole("Funções exercícios resolvidos ENEM")).toBe("exercises");
    expect(classifyRole("Revisão de funções - resumo")).toBe("review");
  });
});

describe("assembleLessonPath", () => {
  it("builds intro -> submodule theory in catalog order -> exercises -> review", () => {
    const path = assembleLessonPath(
      [
        lesson({ title: "Revisão de funções resumo ENEM" }),
        lesson({ title: "Função quadrática aula completa" }),
        lesson({ title: "Introdução às funções o que é" }),
        lesson({ title: "Funções exercícios resolvidos" }),
        lesson({ title: "Função afim aula completa" }),
        lesson({ title: "Função exponencial e logaritmos aula" }),
      ],
      options,
    );
    expect(path.map((entry) => entry.role)).toEqual([
      "intro",
      "theory",
      "theory",
      "theory",
      "exercises",
      "review",
    ]);
    expect(path.slice(1, 4).map((entry) => entry.submoduleName)).toEqual([
      "Função afim",
      "Função quadrática",
      "Função exponencial e logaritmos",
    ]);
    expect(path.map((entry) => entry.step)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("prefers a same-channel series over isolated videos", () => {
    const path = assembleLessonPath(
      [
        lesson({ title: "Função afim aula", channelTitle: "Série Boa", channelId: "UC1" }),
        lesson({ title: "Função quadrática aula", channelTitle: "Série Boa", channelId: "UC1" }),
        lesson({
          title: "Função afim aula completa ENEM",
          channelTitle: "Avulso",
          channelId: "UC2",
          viewCount: 5_000_000,
        }),
      ],
      { ...options, cap: 2 },
    );
    expect(path.every((entry) => entry.candidate.channelId === "UC1")).toBe(true);
  });

  it("rejects homonyms and wrong-level titles", () => {
    const path = assembleLessonPath(
      [
        lesson({ title: "Função SE no Excel planilha" }),
        lesson({ title: "Funções ensino fundamental 9o ano" }),
        lesson({ title: "Função afim ENEM aula" }),
      ],
      options,
    );
    expect(path).toHaveLength(1);
    expect(path[0]!.candidate.title).toContain("ENEM");
  });

  it("uses synonyms for relevance", () => {
    expect(conceptScore("Funcoes do primeiro grau", ["funcao"])).toBe(1);
    expect(conceptScore("MRU movimento", ["uniforme"])).toBe(1);
  });

  it("never returns empty when relevant results exist, caps respected", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      lesson({ title: `Função afim aula ${i}`, channelTitle: `Canal ${i}` }),
    );
    const path = assembleLessonPath(many, options);
    expect(path.length).toBeGreaterThan(0);
    expect(path.length).toBeLessThanOrEqual(7);
  });
});

describe("lessonQueriesFor", () => {
  it("queries module, each submodule, then exercises", () => {
    const queries = lessonQueriesFor({ ...options });
    expect(queries[0]).toContain("Funções");
    expect(queries.some((q) => q.includes("Função afim"))).toBe(true);
    expect(queries.at(-1)).toContain("exercícios");
    expect(queries.length).toBeLessThanOrEqual(6);
  });
});

describe("path meta", () => {
  it("round-trips and strips for display", () => {
    const planned = assembleLessonPath([lesson({ title: "Função afim aula" })], options)[0]!;
    const encoded = `${encodePathMeta(planned)}\nDescrição real`;
    expect(decodePathMeta(encoded)?.role).toBe(planned.role);
    expect(stripPathMeta(encoded)).toBe("Descrição real");
  });
});

describe("mergeLearningLine (reassembly)", () => {
  it("reorders existing lessons preserving ids/completion, steps new ones in", () => {
    const planned = assembleLessonPath(
      [lesson({ title: "Introdução às funções o que é" })],
      options,
    );
    const merged = mergeLearningLine(
      [
        {
          id: "old-1",
          title: "Funções exercícios resolvidos",
          description: null,
          completedAt: "2026-12-22T00:00:00.000Z",
          sortOrder: 0,
        },
        {
          id: "old-2",
          title: "Função afim aula",
          description: null,
          completedAt: null,
          sortOrder: 0,
        },
      ],
      planned,
      options.subtopics,
    );
    expect(merged.existingOrder.map((entry) => entry.id)).toEqual(["old-2", "old-1"]);
    expect(merged.existingOrder.map((entry) => entry.sortOrder)).toEqual([2, 3]);
    expect([...merged.stepByExternalId.values()]).toEqual([1]);
  });
});
