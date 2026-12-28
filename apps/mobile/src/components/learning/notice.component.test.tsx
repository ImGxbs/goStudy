import { fireEvent, screen } from "@testing-library/react-native";

import { renderWithProviders } from "../../test-utils/render";
import { InlineLoading } from "../skeleton";
import { Notice, NoticeSlot } from "./notice";

jest.useFakeTimers();

function liveRegionOf(testID: string) {
  return screen.getByTestId(testID).props.accessibilityLiveRegion;
}

describe("Notice origin (Pilot D3)", () => {
  it("static success is born settled and silent; action success announces once", async () => {
    await renderWithProviders(
      <>
        <Notice
          testID="static-notice"
          tone="success"
          icon="check-circle"
          text="Nada para revisar"
          origin="static"
        />
        <Notice testID="action-notice" tone="success" icon="check" text="Salvo" origin="action" />
        <Notice testID="hint" tone="primary" icon="information-outline" text="Dica da tela" />
      </>,
    );
    expect(screen.getByText("Nada para revisar")).toBeOnTheScreen();
    expect(liveRegionOf("static-notice")).toBe("none");
    expect(liveRegionOf("action-notice")).toBe("polite");
    // Primary caption defaults to static.
    expect(liveRegionOf("hint")).toBe("none");
  });

  it("action primary caption (validation/revelation) announces", async () => {
    await renderWithProviders(
      <Notice
        testID="revealed"
        tone="primary"
        icon="lightbulb-outline"
        text="Tente responder primeiro"
        origin="action"
      />,
    );
    expect(liveRegionOf("revealed")).toBe("polite");
  });

  it("retry stays touchable with its label during the entrance", async () => {
    const onAction = jest.fn();
    await renderWithProviders(
      <Notice
        tone="error"
        icon="alert-circle-outline"
        text="Falhou ao carregar"
        origin="action"
        actionLabel="Tentar de novo"
        onAction={onAction}
      />,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe("NoticeSlot (Pilot D3)", () => {
  it("reserves the banner geometry while idle and swaps the result in place", async () => {
    const { rerender } = await renderWithProviders(<NoticeSlot testID="slot">{null}</NoticeSlot>);
    expect(screen.getByTestId("slot").props.style.minHeight).toBeGreaterThanOrEqual(60);

    await rerender(
      <NoticeSlot testID="slot">
        <Notice tone="error" icon="alert-circle" text="Erro de validação" origin="action" />
      </NoticeSlot>,
    );
    expect(screen.getByText("Erro de validação")).toBeOnTheScreen();
    expect(screen.getByTestId("slot").props.style.minHeight).toBeGreaterThanOrEqual(60);
  });

  it("loading shows the label politely; bars wait for the skeleton delay", async () => {
    await renderWithProviders(
      <NoticeSlot testID="slot" loading loadingLabel="Gerando resumo…">
        {null}
      </NoticeSlot>,
    );
    expect(screen.getByLabelText("Gerando resumo…")).toBeOnTheScreen();
  });
});

describe("NoticeSlot non-reserved pair (Pilot D3)", () => {
  it("swaps error -> success in the same point and clears without a timer", async () => {
    const { rerender } = await renderWithProviders(
      <NoticeSlot testID="pair" reserved={false}>
        <Notice tone="error" icon="alert-circle" text="Erro" origin="action" />
      </NoticeSlot>,
    );
    expect(screen.getByText("Erro")).toBeOnTheScreen();
    await rerender(
      <NoticeSlot testID="pair" reserved={false}>
        <Notice tone="success" icon="check" text="Corrigido" origin="action" />
      </NoticeSlot>,
    );
    expect(screen.getByText("Corrigido")).toBeOnTheScreen();
    await rerender(
      <NoticeSlot testID="pair" reserved={false}>
        {null}
      </NoticeSlot>,
    );
    // Exit copy is silent/decorative while it fades; no auto-dismiss
    // timer ever hid the result before the state cleared.
    expect(screen.queryByText("Corrigido")).toBeNull();
  });
});

describe("InlineLoading (Pilot D3)", () => {
  it("is one polite progressbar with the loading label, no system spinner", async () => {
    await renderWithProviders(<InlineLoading label="Carregando…" />);
    const bar = screen.getByLabelText("Carregando…");
    expect(bar.props.accessibilityRole).toBe("progressbar");
    expect(bar.props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByText("Carregando…")).toBeOnTheScreen();
  });
});
