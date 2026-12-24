import { describe, expect, it } from "vitest";

import {
  enemProvider,
  isUsableEnemImageUrl,
  referencesFigure,
  stripUnusableEnemImages,
} from "../src/enem";
import type { FetchLike } from "../src/index";

function mockFetch(body: unknown): FetchLike {
  return async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

function question(overrides: Record<string, unknown>) {
  return {
    title: "Questão 1 - ENEM 2023",
    index: 1,
    discipline: "matematica",
    year: 2023,
    context: "Um produto custa R$ 100,00.",
    files: [],
    correctAlternative: "A",
    alternativesIntroduction: "O valor é",
    alternatives: [
      { letter: "A", text: "R$ 90,00", file: null, isCorrect: true },
      { letter: "B", text: "R$ 80,00", file: null, isCorrect: false },
    ],
    ...overrides,
  };
}

async function candidates(questions: unknown[]) {
  const result = await enemProvider.searchQuestions(
    { count: 10, year: 2023, discipline: "matematica" },
    { fetchFn: mockFetch({ questions }) },
  );
  return result.candidates;
}

describe("ENEM figure gate helpers", () => {
  it("accepts only https raster figures", () => {
    expect(isUsableEnemImageUrl("https://cdn.example/fig.png")).toBe(true);
    expect(isUsableEnemImageUrl("https://cdn.example/fig.JPG?w=800")).toBe(true);
    expect(isUsableEnemImageUrl("http://cdn.example/fig.png")).toBe(false);
    expect(isUsableEnemImageUrl("https://cdn.example/fig.svg")).toBe(false);
    expect(isUsableEnemImageUrl("https://cdn.example/broken-image.svg")).toBe(false);
    expect(isUsableEnemImageUrl("https://cdn.example/broken-image.png")).toBe(false);
    expect(isUsableEnemImageUrl("https://cdn.example/doc.pdf")).toBe(false);
  });

  it("strips unusable markdown/bare figures, keeps usable and links", () => {
    const { text, stripped } = stripUnusableEnemImages(
      "Veja ![a](http://x.example/a.png) e ![b](https://x.example/b.png) " +
        "mais https://x.example/c.svg e https://x.example/artigo fim.",
    );
    expect(stripped).toBe(2);
    expect(text).toContain("![b](https://x.example/b.png)");
    expect(text).toContain("https://x.example/artigo");
    expect(text).not.toContain("a.png");
    expect(text).not.toContain("c.svg");
  });

  it("detects figure references in pt-BR", () => {
    expect(referencesFigure("Observe o gráfico a seguir.")).toBe(true);
    expect(referencesFigure("De acordo com a figura,")).toBe(true);
    expect(referencesFigure("Um produto custa R$ 100,00.")).toBe(false);
    expect(referencesFigure(null)).toBe(false);
  });
});

describe("ENEM figure gate in candidates", () => {
  it("keeps usable figures and reports hasImages accurately", async () => {
    const [candidate] = await candidates([
      question({
        context: "Observe o gráfico. ![grafico](https://cdn.example/g.png)",
        files: ["https://cdn.example/g.png"],
      }),
    ]);
    expect(candidate?.hasImages).toBe(true);
    expect(candidate?.prompt).toContain("![grafico](https://cdn.example/g.png)");
  });

  it("hasImages is false when only unusable figures were present", async () => {
    const [candidate] = await candidates([
      question({
        context: "Um produto custa R$ 100,00. ![x](https://cdn.example/broken-image.svg)",
        files: ["http://cdn.example/fig.png"],
      }),
    ]);
    expect(candidate?.hasImages).toBe(false);
    expect(candidate?.prompt).not.toContain("broken-image");
    expect(candidate?.prompt).not.toContain("http://");
  });

  it("drops a question that depends on a stripped figure", async () => {
    const result = await candidates([
      question({
        context: "Observe o gráfico a seguir. ![grafico](http://cdn.example/g.png)",
        files: ["https://cdn.example/broken-image.svg"],
      }),
      question({ index: 2, context: "De acordo com a figura, calcule. ![f](https://x.example/f.svg)" }),
    ]);
    expect(result).toHaveLength(0);
  });

  it("keeps a question whose usable figure survives a broken placeholder", async () => {
    const [candidate] = await candidates([
      question({
        context: "Observe o gráfico. ![grafico](https://cdn.example/g.png)",
        files: ["https://cdn.example/broken-image.svg", "https://cdn.example/g.png"],
      }),
    ]);
    expect(candidate?.hasImages).toBe(true);
    expect(candidate?.prompt).not.toContain("broken-image");
  });

  it("strips unusable alternative files but keeps text alternatives", async () => {
    const [candidate] = await candidates([
      question({
        alternatives: [
          { letter: "A", text: "crescente", file: "http://cdn.example/a.png", isCorrect: true },
          { letter: "B", text: "decrescente", file: "https://cdn.example/b.svg", isCorrect: false },
        ],
      }),
    ]);
    expect(candidate?.hasImages).toBe(false);
    expect(candidate?.payload).toEqual({ options: ["crescente", "decrescente"], correctIndex: 0 });
  });

  it("drops the candidate when an alternative was only a stripped figure", async () => {
    const result = await candidates([
      question({
        alternatives: [
          { letter: "A", text: null, file: "https://cdn.example/a.png", isCorrect: true },
          { letter: "B", text: null, file: "https://cdn.example/broken-image.svg", isCorrect: false },
          { letter: "C", text: null, file: "https://cdn.example/c.png", isCorrect: false },
        ],
      }),
    ]);
    expect(result).toHaveLength(0);
  });

  it("drops plural/comic figure references with no figure at all", async () => {
    const result = await candidates([
      question({ context: "Observe os gráficos a seguir e responda.", files: [] }),
      question({ index: 2, context: "Leia a tirinha. O humor está em", files: [] }),
      question({ index: 3, context: "Analise as imagens abaixo.", files: [] }),
    ]);
    expect(result).toHaveLength(0);
  });

  it("keeps transcribed tables and figura de linguagem without a figure", async () => {
    const result = await candidates([
      question({
        context: "A tabela mostra: 2020, 10; 2021, 20; 2022, 30; 2023, 40.",
        files: [],
      }),
      question({
        index: 2,
        context: "A figura de linguagem presente no verso é",
        files: [],
      }),
    ]);
    expect(result).toHaveLength(2);
    expect(result.every((candidate) => !candidate.hasImages)).toBe(true);
  });

  it("keeps figure-only alternatives with usable files, hasImages true", async () => {
    const [candidate] = await candidates([
      question({
        alternatives: [
          { letter: "A", text: null, file: "https://cdn.example/a.png", isCorrect: true },
          { letter: "B", text: null, file: "https://cdn.example/b.png", isCorrect: false },
        ],
      }),
    ]);
    expect(candidate?.hasImages).toBe(true);
    expect(candidate?.payload).toEqual({
      options: ["![A](https://cdn.example/a.png)", "![B](https://cdn.example/b.png)"],
      correctIndex: 0,
    });
  });
});
