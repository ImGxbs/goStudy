/** Piloto D front 2 surfaces (RNTL): the flashcard FRONT never
 * shows a support diagram; the back shows it labeled
 * simplified/not-official and enlarging it does not flip the card
 * back. The lesson support card appears only on a conservative
 * match, starts expanded, and collapses out of the tree. */
import { screen, userEvent } from "@testing-library/react-native";
import type { Flashcard } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { LessonSupportDiagram } from "./lesson-support-diagram";

jest.useFakeTimers();

const NOW = "2026-12-28T00:00:00.000Z";

function flashcard(front: string, back: string): Flashcard {
  return {
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "test-device",
    id: "c1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    front,
    back,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "new",
    dueAt: NOW,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
  };
}

describe("flashcard back support diagram (Piloto D)", () => {
  it("front has no diagram; back shows it labeled; enlarge does not flip", async () => {
    const user = userEvent.setup();
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={[
          flashcard("Na citologia, qual organela da célula produz energia?", "A mitocôndria."),
        ]}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={() => undefined}
      />,
    );

    // Front: question only — no diagram, no hint of the answer.
    expect(screen.queryByTestId("support-diagram-celula-eucarionte")).not.toBeOnTheScreen();
    expect(screen.queryByText(/Diagrama de apoio/)).not.toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-flip"));
    expect(await screen.findByText("A mitocôndria.")).toBeOnTheScreen();
    expect(screen.getByTestId("support-diagram-celula-eucarionte")).toBeOnTheScreen();
    expect(screen.getByText(/Diagrama de apoio do goStudy/)).toBeOnTheScreen();
    expect(screen.getByText(/não é figura oficial de prova/)).toBeOnTheScreen();

    // Tap to enlarge: fullscreen opens, card stays on the back.
    // Button and image share the alt-text label; press the button.
    await user.press(screen.getAllByLabelText(/Diagrama de apoio do goStudy:/)[0]!);
    expect(await screen.findByLabelText("Fechar imagem ampliada")).toBeOnTheScreen();
    expect(screen.getByText("A mitocôndria.")).toBeOnTheScreen();

    await user.press(screen.getByLabelText("Fechar imagem ampliada"));
    // Flipping back to the front removes the diagram again.
    await user.press(screen.getByTestId("flashcard-flip"));
    expect(
      await screen.findByText("Na citologia, qual organela da célula produz energia?"),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("support-diagram-celula-eucarionte")).not.toBeOnTheScreen();
  }, 20000);

  it("generic front gets no diagram on the back either", async () => {
    const user = userEvent.setup();
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={[flashcard("O que é isso?", "É a mitocôndria da célula.")]}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={() => undefined}
      />,
    );
    await user.press(screen.getByTestId("flashcard-flip"));
    expect(await screen.findByText("É a mitocôndria da célula.")).toBeOnTheScreen();
    expect(screen.queryByText(/Diagrama de apoio/)).not.toBeOnTheScreen();
  });
});

describe("lesson support diagram card (Piloto D)", () => {
  it("matched lesson: expanded by default, collapsible out of the tree", async () => {
    const user = userEvent.setup();
    await renderWithProviders(
      <LessonSupportDiagram
        title="Soma de vetores e decomposição"
        moduleName="Vetores"
        subjectName="Física"
      />,
    );
    expect(screen.getByText("Apoio visual da aula")).toBeOnTheScreen();
    expect(screen.getByTestId("support-diagram-vetores")).toBeOnTheScreen();
    expect(screen.getByText(/não é figura oficial de prova/)).toBeOnTheScreen();
    const toggle = screen.getByTestId("lesson-support-diagram-toggle");
    expect(toggle).toHaveProp("accessibilityState", { expanded: true });

    await user.press(toggle);
    expect(screen.queryByTestId("support-diagram-vetores")).not.toBeOnTheScreen();
    expect(screen.getByTestId("lesson-support-diagram-toggle")).toHaveProp("accessibilityState", {
      expanded: false,
    });

    await user.press(screen.getByTestId("lesson-support-diagram-toggle"));
    expect(screen.getByTestId("support-diagram-vetores")).toBeOnTheScreen();
  });

  it("unmatched lesson renders no card at all", async () => {
    await renderWithProviders(
      <LessonSupportDiagram
        title="Revolução Francesa: causas"
        moduleName="Idade Contemporânea"
        subjectName="História"
      />,
    );
    expect(screen.queryByTestId("lesson-support-diagram")).not.toBeOnTheScreen();
    expect(screen.queryByText("Apoio visual da aula")).not.toBeOnTheScreen();
  });
});
