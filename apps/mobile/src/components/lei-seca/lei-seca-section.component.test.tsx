/** Lei seca B+: first-use hero (CF art. 5º + Como funciona),
 * anti-spoiler chip/bar, reading sheet marks read and excludes,
 * train direct from the bar, law sheet, session end next steps,
 * fixed bar focus-owned (clears on unmount, never leaks). */
import { act, screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { EMPTY_LEI_SECA_READING, type LeiSecaReadingState } from "./lei-seca-logic";
import { saveLeiSecaReading } from "./lei-seca-reading-service";
import { LeiSecaSection } from "./lei-seca-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("./lei-seca-reading-service", () => ({
  loadLeiSecaReading: async () => ({ read: {}, hero: null }),
  peekLeiSecaReading: () => null,
  saveLeiSecaReading: jest.fn((state: unknown) => state),
}));

jest.useFakeTimers();

const TODAY = "2026-12-29";
const saveMock = saveLeiSecaReading as jest.Mock;

const withUse: LeiSecaReadingState = {
  read: {
    "cf-art1": "2026-12-27",
    "cf-art5-caput": "2026-12-27",
    "cf-art5-ii": "2026-12-28",
    "cp-art1": "2026-12-28",
    "cf-art37-caput": TODAY,
  },
  hero: { dateKey: TODAY, articleId: "cf-art37-caput" },
};

describe("LeiSecaSection (sketch B+)", () => {
  beforeEach(() => {
    saveMock.mockClear();
    useUiStore.setState({ questionChrome: null });
  });

  it("first use: CF art. 5º hero, Como funciona, no zero wall, bar trains direct", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(
      <LeiSecaSection initialReading={EMPTY_LEI_SECA_READING} todayKey={TODAY} />,
    );

    expect(screen.getByText("COMECE PELO MAIS COBRADO")).toBeTruthy();
    expect(screen.getByText("Constituição, Art. 5º")).toBeTruthy();
    expect(screen.getByText(/Todos são iguais perante a lei/)).toBeTruthy();
    expect(screen.getByText("Ler não entrega a resposta")).toBeTruthy();
    expect(screen.getByText("COMO FUNCIONA")).toBeTruthy();
    expect(screen.getByText("Você lê um artigo curto")).toBeTruthy();
    expect(screen.getByText("Treina outros artigos")).toBeTruthy();
    expect(screen.getByText("Revê o texto após responder")).toBeTruthy();
    expect(screen.getByText(/16 artigos oficiais · Planalto · offline/)).toBeTruthy();
    expect(screen.getByText(/não é o código completo/)).toBeTruthy();
    // No grade of zeros on first use.
    expect(screen.queryByText(/0 de 16 lidos/)).toBeNull();
    expect(screen.queryByTestId("lei-seca-law-constituicao")).toBeNull();

    // Fixed bar: train direct, hero excluded and said.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("Prefere treinar direto?");
    expect(chrome?.footer?.summarySubtitle).toBe("10 artigos · sem o art. 5º");
    expect(chrome?.footer?.actionLabel).toBe("Treinar 10");

    // Ler o primeiro opens the reading sheet and marks it read today.
    await user.press(screen.getByTestId("lei-seca-read-hero"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Em uma frase")).toBeTruthy();
    expect(screen.getByText(/Lido — fora do treino de hoje/)).toBeTruthy();
    expect(screen.getByText("Texto completo no Planalto ↗")).toBeTruthy();
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({
        read: { "cf-art5-caput": TODAY },
        hero: { dateKey: TODAY, articleId: "cf-art5-caput" },
      }),
    );
  });

  it("with use: hero anti-spoiler, grade by law, next unread, bar names the exclusion", async () => {
    await renderWithProviders(<LeiSecaSection initialReading={withUse} todayKey={TODAY} />);

    expect(screen.getByText("ARTIGO DO DIA · CONSTITUIÇÃO, ART. 37")).toBeTruthy();
    expect(screen.getByText(/A administração pública direta e indireta/)).toBeTruthy();
    expect(screen.getByText("Sem spoiler: ele não cai agora")).toBeTruthy();
    expect(screen.getByText("POR LEI · SEU PROGRESSO DE LEITURA")).toBeTruthy();
    expect(screen.getByText("5 de 16 lidos")).toBeTruthy();
    expect(screen.getByText("Constituição")).toBeTruthy();
    expect(screen.getByText("6 artigos · 4 lidos")).toBeTruthy();
    expect(screen.getByText("Código Penal")).toBeTruthy();
    expect(screen.getByText("4 artigos · 1 lido")).toBeTruthy();
    expect(screen.getByText("Código Civil")).toBeTruthy();
    expect(screen.getByText("Leis 9.784 e 8.429")).toBeTruthy();
    expect(screen.getByText(/Próximo não lido: Constituição, Art\. 5º/)).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Treino de hoje pronto");
    expect(chrome?.footer?.summarySubtitle).toBe("10 artigos · sem o art. 37");
    expect(chrome?.footer?.actionLabel).toBe("Treinar 10");
  });

  it("reading sheet: excerpt, gloss, seal; Treinar outros starts without the read article", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<LeiSecaSection initialReading={withUse} todayKey={TODAY} />);

    await user.press(screen.getByTestId("lei-seca-read-hero"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/obedecerá aos princípios de legalidade/)).toBeTruthy();
    expect(screen.getByText("Os cinco princípios expressos: LIMPE.")).toBeTruthy();
    expect(screen.getByText(/Ele volta em outro dia/)).toBeTruthy();

    await user.press(screen.getByTestId("lei-seca-sheet-train-others"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/Questão 1 de 10/)).toBeTruthy();
    // The read article's letter is not the question.
    expect(screen.queryByText(/impessoalidade, moralidade, publicidade e eficiência/)).toBeNull();
    // Bar waits for the attempt: Próxima disabled, answer hidden.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Questão 1 de 10");
    expect(chrome?.footer?.disabled).toBe(true);
    expect(screen.queryByText(/Você acertou|Não foi dessa vez/)).toBeNull();

    // Attempt reveals the review and arms the bar.
    await user.press(screen.getByTestId("lei-seca-option-0"));
    expect(screen.getByText(/Você acertou|Não foi dessa vez/)).toBeTruthy();
    expect(screen.getByText("Texto completo no Planalto")).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.disabled).toBe(false);
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(screen.getByText(/Questão 2 de 10/)).toBeTruthy();
  });

  it("law sheet lists articles to read and trains the law with an honest count", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<LeiSecaSection initialReading={withUse} todayKey={TODAY} />);

    await user.press(screen.getByTestId("lei-seca-law-penal"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("lei-seca-article-cp-art13")).toBeTruthy();
    expect(screen.getByText("Treinar 4 desta lei")).toBeTruthy();

    // Reading from the law sheet marks it and seals it.
    await user.press(screen.getByTestId("lei-seca-article-cp-art13"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/Lido — fora do treino de hoje/)).toBeTruthy();
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({
        read: expect.objectContaining({ "cp-art13": TODAY }),
      }),
    );
  });

  it("train direct from the bar, finish, next steps offered; bar clears on unmount", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const view = await renderWithProviders(
      <LeiSecaSection initialReading={withUse} todayKey={TODAY} />,
    );

    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(screen.getByText(/Questão 1 de 10/)).toBeTruthy();
    for (let index = 0; index < 10; index++) {
      await user.press(screen.getByTestId("lei-seca-option-0"));
      await act(async () => {
        useUiStore.getState().questionChrome?.footer?.onPress();
      });
    }
    expect(screen.getByText("TREINO FEITO")).toBeTruthy();
    expect(screen.getByText(/Você acertou \d+ de 10\./)).toBeTruthy();
    expect(screen.getByTestId("lei-seca-done-read-next")).toBeTruthy();
    expect(screen.getByTestId("lei-seca-done-again")).toBeTruthy();
    expect(screen.getByTestId("lei-seca-done-back")).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe(
      "Ler o próximo não lido",
    );

    await act(async () => view.unmount());
    expect(useUiStore.getState().questionChrome).toBeNull();
  });
});
