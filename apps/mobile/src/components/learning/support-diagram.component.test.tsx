/** Pilotos A+B support diagram surface: only inside AnswerKeyView
 * (post-answer), labeled not-official; plant-cell questions get
 * the plant diagram (Piloto B), never the animal one. */
import { screen } from "@testing-library/react-native";
import type { Question } from "@study-platform/core";
import { QUESTION_FIELD_DEFAULTS } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { AnswerKeyView } from "./answer-input";

const NOW = "2026-12-27T00:00:00.000Z";

function question(prompt: string): Question {
  return {
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "test-device",
    ...QUESTION_FIELD_DEFAULTS,
    id: "q-diagram",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    prompt,
    explanation: null,
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    sortOrder: 0,
    type: "multiple_choice",
    payload: { options: ["A", "B"], correctIndex: 0 },
  };
}

describe("support diagram in AnswerKeyView (post-answer only)", () => {
  it("shows the labeled cell diagram for a cytology question", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("Na citologia, qual organela da célula produz energia?")}
        subjectName="Biologia"
      />,
    );
    expect(screen.getByTestId("support-diagram-celula-eucarionte")).toBeOnTheScreen();
    expect(screen.getByText(/Diagrama de apoio do goStudy/)).toBeOnTheScreen();
    expect(screen.getByText(/não é figura oficial de prova/)).toBeOnTheScreen();
  });

  it("shows the plant diagram, never the animal one, for a plant-cell question", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question(
          "Na célula vegetal, os cloroplastos fazem fotossíntese. Qual organela produz energia?",
        )}
        subjectName="Biologia"
      />,
    );
    expect(screen.queryByTestId("support-diagram-celula-eucarionte")).not.toBeOnTheScreen();
    expect(screen.getByTestId("support-diagram-celula-vegetal")).toBeOnTheScreen();
    expect(screen.getByText(/Diagrama de apoio do goStudy/)).toBeOnTheScreen();
  });

  it("shows no diagram under the wrong subject", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("Explique a função quadrática e o vértice da parábola.")}
        subjectName="História"
      />,
    );
    expect(screen.queryByTestId("support-diagram-funcao-quadratica")).not.toBeOnTheScreen();
  });
});
