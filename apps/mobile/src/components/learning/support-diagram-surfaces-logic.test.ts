/** Piloto D front 2 surfaces: flashcard back-only + lesson support.
 * The front face must NEVER resolve a diagram, however well the
 * front text matches; the back resolves from the front text +
 * subject only (back text never enters the match). Lesson support
 * resolves from title + module under an agreeing subject. */
import { describe, expect, it } from "vitest";

import {
  flashcardSupportDiagramId,
  lessonSupportDiagramId,
} from "./support-diagram-surfaces-logic";

const CELL_FRONT = "Na citologia, qual organela da célula produz energia?";

describe("flashcardSupportDiagramId", () => {
  it("never resolves on the front, even when the front matches", () => {
    expect(
      flashcardSupportDiagramId({ front: CELL_FRONT, subjectName: "Biologia", revealed: false }),
    ).toBeNull();
  });

  it("resolves on the back from front text + agreeing subject", () => {
    expect(
      flashcardSupportDiagramId({ front: CELL_FRONT, subjectName: "Biologia", revealed: true }),
    ).toBe("celula-eucarionte");
  });

  it("generic front gets none on the back (back text is not matched)", () => {
    expect(
      flashcardSupportDiagramId({
        front: "O que é isso?",
        subjectName: "Biologia",
        revealed: true,
      }),
    ).toBeNull();
  });

  it("wrong subject blocks the diagram on the back", () => {
    expect(
      flashcardSupportDiagramId({
        front: "Explique a função quadrática e o vértice da parábola.",
        subjectName: "História",
        revealed: true,
      }),
    ).toBeNull();
  });

  it("ambiguous front (animal vs plant cell) gets none", () => {
    expect(
      flashcardSupportDiagramId({
        front: "Compare a célula animal com a célula vegetal e seus cloroplastos.",
        subjectName: "Biologia",
        revealed: true,
      }),
    ).toBeNull();
  });
});

describe("lessonSupportDiagramId", () => {
  it("resolves from lesson title + module under agreeing subject", () => {
    expect(
      lessonSupportDiagramId({
        title: "Soma de vetores e decomposição",
        moduleName: "Vetores",
        subjectName: "Física",
      }),
    ).toBe("vetores");
  });

  it("module name alone can carry the match when the title is generic", () => {
    expect(
      lessonSupportDiagramId({
        title: "Aula 3 — revisão",
        moduleName: "Função quadrática e parábola",
        subjectName: "Matemática",
      }),
    ).toBe("funcao-quadratica");
  });

  it("no match renders nothing: unrelated lesson", () => {
    expect(
      lessonSupportDiagramId({
        title: "Revolução Francesa: causas",
        moduleName: "Idade Contemporânea",
        subjectName: "História",
      }),
    ).toBeNull();
  });

  it("wrong subject blocks a keyword-matching title", () => {
    expect(
      lessonSupportDiagramId({
        title: "Soma de vetores e decomposição",
        moduleName: "Vetores",
        subjectName: "Biologia",
      }),
    ).toBeNull();
  });
});
