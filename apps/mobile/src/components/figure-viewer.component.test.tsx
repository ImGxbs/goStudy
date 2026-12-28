/**
 * Pilot A3 figure viewer: opening a support diagram mounts the
 * shared fullscreen viewer (close affordance present, modal
 * semantics) and closing returns to the inline diagram. In the
 * test renderer measureInWindow never answers, so this also
 * covers the unmeasurable-origin fade fallback end to end.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";

import { renderWithProviders } from "../test-utils/render";
import { SupportDiagramView } from "./learning/support-diagram";

describe("figure viewer (Pilot A3)", () => {
  it("opens fullscreen from the diagram and closes back", async () => {
    await renderWithProviders(<SupportDiagramView diagramId="funcao-quadratica" />);
    expect(screen.queryByLabelText("Fechar imagem ampliada")).not.toBeOnTheScreen();

    fireEvent.press(screen.getByHintText("Toque para ampliar o diagrama."));

    const closeButton = await screen.findByLabelText(
      "Fechar imagem ampliada",
      {},
      { timeout: 4000 },
    );
    expect(closeButton).toBeOnTheScreen();

    // Wait out the opening animation (taps lock during it), then
    // close and wait for the viewer to unmount.
    await waitFor(
      () => {
        fireEvent.press(closeButton);
        expect(screen.queryByLabelText("Fechar imagem ampliada")).not.toBeOnTheScreen();
      },
      { timeout: 6000, interval: 250 },
    );
    expect(screen.getByTestId("support-diagram-funcao-quadratica")).toBeOnTheScreen();
  }, 20000);
});
