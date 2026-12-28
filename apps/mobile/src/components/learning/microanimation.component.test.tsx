/** Piloto B/D micro-animation surface: only inside AnswerKeyView
 * (post-answer) — quadratic when its diagram matched, MRU × MRUV
 * via its conservative keyword+subject matcher — labeled
 * not-official, poster first with download size/duration on the
 * button, no player (and no WebView) before an explicit tap. */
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
    id: "q-microanimation",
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

describe("micro-animation in AnswerKeyView (post-answer only)", () => {
  it("shows the labeled card with download size for a quadratic question", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("Dada a função quadrática f(x) = x² − 4x + 3, quais são as raízes?")}
        subjectName="Matemática"
      />,
    );
    expect(screen.getByTestId("microanimation-funcao-quadratica-coeficientes")).toBeOnTheScreen();
    expect(screen.getByText(/Microanimação do goStudy/)).toBeOnTheScreen();
    expect(screen.getByText(/Animação original e simplificada/)).toBeOnTheScreen();
    // Size shown before any download; transcript available.
    expect(screen.getByText(/Baixar e assistir \(1,3 MB · 34 s\)/)).toBeOnTheScreen();
    expect(
      screen.getByTestId("microanimation-transcript-funcao-quadratica-coeficientes"),
    ).toBeOnTheScreen();
  });

  it("shows no micro-animation for a non-quadratic question", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("Na citologia, qual organela da célula produz energia?")}
        subjectName="Biologia"
      />,
    );
    expect(
      screen.queryByTestId("microanimation-funcao-quadratica-coeficientes"),
    ).not.toBeOnTheScreen();
  });

  it("shows no micro-animation under the wrong subject", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("Explique a função quadrática e o vértice da parábola.")}
        subjectName="História"
      />,
    );
    expect(
      screen.queryByTestId("microanimation-funcao-quadratica-coeficientes"),
    ).not.toBeOnTheScreen();
  });

  it("shows the MRU × MRUV card with size/duration for a Física MRUV question", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question(
          "Um móvel em MRUV parte do repouso com aceleração de 1 m/s². Qual é o deslocamento em 4 s?",
        )}
        subjectName="Física"
      />,
    );
    expect(screen.getByTestId("microanimation-mru-mruv-graficos")).toBeOnTheScreen();
    expect(screen.getByText(/MRU × MRUV: lendo os gráficos/)).toBeOnTheScreen();
    expect(screen.getByText(/Animação original e simplificada/)).toBeOnTheScreen();
    // Size + duration shown before any download; transcript available.
    expect(screen.getByText(/Baixar e assistir \(0,8 MB · 33 s\)/)).toBeOnTheScreen();
    expect(screen.getByTestId("microanimation-transcript-mru-mruv-graficos")).toBeOnTheScreen();
    expect(
      screen.queryByTestId("microanimation-funcao-quadratica-coeficientes"),
    ).not.toBeOnTheScreen();
  });

  it("shows no MRU card for graph-only or wrong-subject prompts", async () => {
    await renderWithProviders(
      <AnswerKeyView
        question={question("A área sob a curva no gráfico v × t representa qual grandeza?")}
        subjectName="Física"
      />,
    );
    expect(screen.queryByTestId("microanimation-mru-mruv-graficos")).not.toBeOnTheScreen();

    await renderWithProviders(
      <AnswerKeyView
        question={question("Um móvel em MRU percorre 40 m em 5 s. Qual é a velocidade?")}
        subjectName="Matemática"
      />,
    );
    expect(screen.queryByTestId("microanimation-mru-mruv-graficos")).not.toBeOnTheScreen();
  });
});
