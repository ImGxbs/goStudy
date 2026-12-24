import { describe, expect, it } from "vitest";

import { splitStemParagraphs } from "./question-typography-logic";

describe("splitStemParagraphs", () => {
  it("classifies the screenshot stem: instruction, quoted texto-base, attribution", () => {
    const prompt = [
      "Leia o trecho a seguir e, em seguida, faça o que se pede.",
      "“A leitura é uma atividade na qual se leva em conta as experiências e os conhecimentos do leitor.”",
      "KOCH, Ingedore. Ler e compreender os sentidos do texto. São Paulo: Contexto, 2010.",
      "De acordo com o texto, a leitura exige do leitor:",
    ].join("\n\n");
    expect(splitStemParagraphs(prompt).map((p) => p.kind)).toEqual([
      "instruction",
      "baseText",
      "baseText",
      "instruction",
    ]);
  });

  it("keeps a single short stem as instruction", () => {
    expect(splitStemParagraphs("Quanto é 2 + 2?")).toEqual([
      { text: "Quanto é 2 + 2?", kind: "instruction" },
    ]);
  });

  it("treats a long passage after the instruction as base text", () => {
    const long = "palavra ".repeat(60).trim();
    const kinds = splitStemParagraphs(
      `Considere o texto.\n\n${long}\n\nQual é a ideia central?`,
    ).map((p) => p.kind);
    expect(kinds).toEqual(["instruction", "baseText", "instruction"]);
  });

  it("never returns empty for blank prompts", () => {
    expect(splitStemParagraphs("")).toHaveLength(1);
  });
});

import {
  baseTextGroupKey,
  baseTextTotalLength,
  shouldFoldBaseText,
} from "./question-typography-logic";

describe("base text fold (package 2B)", () => {
  it("folds only above 600 chars of base text", () => {
    const short = splitStemParagraphs(`Leia.\n\n“${"a".repeat(500)}”\n\nPergunta?`);
    const long = splitStemParagraphs(`Leia.\n\n“${"a".repeat(700)}”\n\nPergunta?`);
    expect(shouldFoldBaseText(short)).toBe(false);
    expect(shouldFoldBaseText(long)).toBe(true);
    expect(baseTextTotalLength(long)).toBeGreaterThan(600);
  });

  it("sibling questions sharing a base share the fold key", () => {
    const base = `“${"texto ".repeat(120)}”`;
    const a = splitStemParagraphs(`Leia.\n\n${base}\n\nPergunta um?`);
    const b = splitStemParagraphs(`Leia.\n\n${base}\n\nPergunta dois?`);
    expect(baseTextGroupKey(a)).toBe(baseTextGroupKey(b));
    expect(baseTextGroupKey(a).length).toBeGreaterThan(0);
  });
});
