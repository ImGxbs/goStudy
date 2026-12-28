/** Useful empty states (Piloto C B, frente 2): optional
 * illustration is decorative beside title/body/CTA, the CTA is
 * one tap to its named destination, and icon-only legacy states
 * keep rendering unchanged. */
import { screen, userEvent } from "@testing-library/react-native";

import { renderWithProviders } from "../test-utils/render";
import { EmptyState } from "./empty-state";

jest.useFakeTimers();

describe("EmptyState illustration", () => {
  it("renders art decoratively with title, body and one CTA", async () => {
    const onAction = jest.fn();
    await renderWithProviders(
      <EmptyState
        illustration="flashcards-em-dia"
        title="Revisão em dia"
        body="Nenhum flashcard vencido agora."
        actionLabel="Praticar Questões do dia"
        actionIcon="play"
        onAction={onAction}
      />,
    );
    const art = screen.getByTestId("empty-state-art-flashcards-em-dia", {
      includeHiddenElements: true,
    });
    expect(art).toBeOnTheScreen();
    // Decorative: hidden from the accessibility tree because the
    // title/body/CTA beside it carry the meaning.
    expect(art.props.accessible).toBe(false);
    expect(screen.getByText("Revisão em dia")).toBeOnTheScreen();
    expect(screen.getByText("Nenhum flashcard vencido agora.")).toBeOnTheScreen();

    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Praticar Questões do dia" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("illustration wins over icon; bare embeds without its own card", async () => {
    await renderWithProviders(
      <EmptyState
        bare
        icon="cards"
        illustration="semana-comecando"
        illustrationHeight={110}
        title="A semana começa quando você começar"
        body="Nenhum estudo registrado nesta semana ainda — sem culpa."
        actionLabel="Começar a aula de hoje"
        onAction={() => undefined}
      />,
    );
    const art = screen.getByTestId("empty-state-art-semana-comecando", {
      includeHiddenElements: true,
    });
    expect(art.props.style.height).toBe(110);
    expect(art.props.style.width).toBe(147);
    expect(screen.getByText("A semana começa quando você começar")).toBeOnTheScreen();
  });

  it("legacy icon-only state renders without art", async () => {
    await renderWithProviders(
      <EmptyState icon="alert-circle-outline" title="Algo falhou" body="Tente de novo." />,
    );
    expect(screen.getByText("Algo falhou")).toBeOnTheScreen();
    expect(screen.queryByTestId(/empty-state-art-/, { includeHiddenElements: true })).toBeNull();
  });
});
