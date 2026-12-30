/** Ferramentas A: hero pelo momento + fila, grade 5/6/6/6 com
 * dado real, busca filtrando as 23, primeira vez com começo
 * pronto, barra fixa Buscar + Reforço. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type { LearningStats } from "@study-platform/db";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ToolsSection, type ToolsSectionProps } from "./tools-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.useFakeTimers();

function stats(patch: Partial<LearningStats> = {}): LearningStats {
  return {
    questions: 86,
    questionLists: 0,
    flashcards: 124,
    newFlashcards: 9,
    dueFlashcards: 12,
    attempts: {
      answered: 412,
      graded: 412,
      correct: 280,
      incorrect: 132,
      ungraded: 0,
      accuracy: 0.68,
      averageScore: null,
    },
    examsFinished: 3,
    examsInProgress: 1,
    averageExamScore: 0.72,
    reviewsTotal: 200,
    reviewsToday: 0,
    ...patch,
  } as LearningStats;
}

function props(patch: Partial<ToolsSectionProps> = {}): ToolsSectionProps {
  return {
    stats: stats(),
    onOpen: jest.fn(),
    onOpenReforco: jest.fn(),
    onOpenQuickReview: jest.fn(),
    errorsSummary: { total: 18, due: 18 },
    schoolHours: null,
    essaySummary: null,
    leiSecaReading: null,
    ...patch,
  };
}

describe("ToolsSection (A)", () => {
  it("hero is the moment with queue behind; CTA goes straight to due review; grade honest", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ToolsSection {...p} />);

    expect(screen.getByText("o app sugere, você só toca")).toBeTruthy();
    expect(screen.getByText("12 flashcards vencidos")).toBeTruthy();
    expect(screen.getByText("depois: 18 erros p/ refazer · 1 simulado aberto")).toBeTruthy();

    // Corrected groups, counts in the label, nothing hidden.
    expect(screen.getByText("Revisar · 5")).toBeTruthy();
    expect(screen.getByText("Criar e trazer · 6")).toBeTruthy();
    expect(screen.getByText("Simular e treinar · 6")).toBeTruthy();
    expect(screen.getByText("Organizar e ver · 6")).toBeTruthy();
    // Anti-collision names + real data lines.
    expect(screen.getByText("Gráficos e frações")).toBeTruthy();
    expect(screen.getByText("Calendário oficial")).toBeTruthy();
    expect(screen.getByText("12 vencidos · 124 no total")).toBeTruthy();
    expect(screen.getByText("18 p/ refazer hoje")).toBeTruthy();
    expect(screen.getByText("86 suas · 412 respondidas")).toBeTruthy();
    expect(screen.getByText("1 em andamento")).toBeTruthy();

    await user.press(screen.getByTestId("tools-hero"));
    expect(p.onOpen).toHaveBeenCalledWith("flashcards", { start: "1" });

    // Tile opens its section (no payload).
    await user.press(screen.getByTestId("tools-tile-errors"));
    expect(p.onOpen).toHaveBeenCalledWith("errors");

    // Revisão rápida tile is always here (Gabriel, 2026-12-29):
    // its Estudar card is conditional, this entry is not.
    expect(screen.getByText("Revisão rápida")).toBeTruthy();
    expect(screen.getByText("Checkpoint do módulo atual · sem montar nada")).toBeTruthy();
    await user.press(screen.getByTestId("tools-tile-quickreview"));
    expect(p.onOpenQuickReview).toHaveBeenCalledTimes(1);

    // Fixed bar armed above the island.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("23 ferramentas");
    expect(chrome?.footer?.summarySubtitle).toBe("4 grupos · nada escondido");
    expect(chrome?.footer?.actionLabel).toBe("Reforço");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Buscar");
  });

  it("search filters the 23 by name accent-free; empty result is honest", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ToolsSection {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    await act(async () => chrome?.footer?.secondary?.onPress());
    const field = await screen.findByTestId("tools-search-field");
    await user.type(field, "graficos");
    expect(await screen.findByText("1 ferramenta")).toBeTruthy();
    expect(screen.getByText("Gráficos e frações")).toBeTruthy();
    expect(screen.queryByText("Caderno de erros")).toBeNull();

    // Accent-free search finds Revisão rápida too.
    await user.clear(field);
    await user.type(field, "revisao rapida");
    expect(await screen.findByText("Revisão rápida")).toBeTruthy();

    await user.clear(field);
    await user.type(field, "xyzzy");
    expect(await screen.findByText("Nenhuma ferramenta com “xyzzy”")).toBeTruthy();
  });

  it("errors headline when flashcards are calm; exam queue behind", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ stats: stats({ dueFlashcards: 0 }) });
    await renderWithProviders(<ToolsSection {...p} />);

    expect(screen.getByText("18 erros p/ refazer hoje")).toBeTruthy();
    expect(screen.getByText("depois: 1 simulado aberto")).toBeTruthy();
    await user.press(screen.getByTestId("tools-hero"));
    expect(p.onOpen).toHaveBeenCalledWith("errors", { start: "1" });
  });

  it("first use: Reforço hero, starters, full 23 below, no praised zeros", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      stats: stats({
        questions: 0,
        flashcards: 0,
        newFlashcards: 0,
        dueFlashcards: 0,
        attempts: {
          answered: 0,
          graded: 0,
          correct: 0,
          incorrect: 0,
          ungraded: 0,
          accuracy: null,
          averageScore: null,
        },
        examsFinished: 0,
        examsInProgress: 0,
        averageExamScore: null,
        reviewsTotal: 0,
      }),
      errorsSummary: { total: 0, due: 0 },
    });
    await renderWithProviders(<ToolsSection {...p} />);

    expect(screen.getByText("comece em um toque, sem montar nada")).toBeTruthy();
    expect(screen.getByText("COMECE POR AQUI")).toBeTruthy();
    expect(screen.getByText("o app escolhe matéria e nível · sem chave")).toBeTruthy();
    expect(screen.getByText("Ou traga o seu")).toBeTruthy();
    expect(screen.getByText("As 23 ferramentas ficam logo abaixo, agrupadas.")).toBeTruthy();
    expect(screen.getByText("Revisar · 5")).toBeTruthy();
    expect(screen.queryByText(/0 vencidos|0 questões/)).toBeNull();

    await user.press(screen.getByTestId("tools-hero"));
    expect(p.onOpenReforco).toHaveBeenCalledTimes(1);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summarySubtitle).toBe("nenhuma exige chave ou conta");
  });

  it("Lei seca tile says the real reading state (B+)", async () => {
    const first = props({ leiSecaReading: { read: {}, hero: null } });
    const view = await renderWithProviders(<ToolsSection {...first} />);
    expect(screen.getByText("Comece pelo art. 5º da Constituição")).toBeTruthy();
    await act(async () => view.unmount());

    const withUse = props({
      leiSecaReading: {
        read: {
          "cf-art1": "2026-12-27",
          "cf-art5-caput": "2026-12-27",
          "cf-art5-ii": "2026-12-28",
          "cf-art5-xxxix": "2026-12-28",
          "cf-art37-caput": "2026-12-29",
        },
        hero: { dateKey: "2026-12-29", articleId: "cf-art37-caput" },
      },
    });
    await renderWithProviders(<ToolsSection {...withUse} />);
    expect(screen.getByText("5 de 16 lidos · próximo: Leis 9.784 e 8.429, Art. 2º")).toBeTruthy();
  });

  it("Modo escola tile says the real silence state (A · Pacote pronto)", async () => {
    const on = props({
      schoolHours: { enabled: true, startMinutes: 420, endMinutes: 750, weekdays: [1, 2, 3, 4, 6] },
    });
    await renderWithProviders(<ToolsSection {...on} />);
    expect(screen.getByText("Silêncio 07:00–12:30 · seg · ter · qua · qui · sáb")).toBeTruthy();
  });

  it("Redação tile says the real essay state (rascunho > evolução > função)", async () => {
    const draft = props({
      essaySummary: { draftWords: 214, latestTotal: 720, firstTotal: 640, correctedCount: 4 },
    });
    const first = await renderWithProviders(<ToolsSection {...draft} />);
    expect(screen.getByText("Rascunho salvo · 214 palavras")).toBeTruthy();
    await act(async () => first.unmount());

    const evolution = props({
      essaySummary: { draftWords: 0, latestTotal: 720, firstTotal: 640, correctedCount: 4 },
    });
    await renderWithProviders(<ToolsSection {...evolution} />);
    expect(screen.getByText("Evolução 640 → 720 (estimativa)")).toBeTruthy();
  });

  it("Modo escola tile says desligado when the silence is off", async () => {
    const off = props({
      schoolHours: {
        enabled: false,
        startMinutes: 420,
        endMinutes: 750,
        weekdays: [1, 2, 3, 4, 5],
      },
    });
    await renderWithProviders(<ToolsSection {...off} />);
    expect(screen.getByText("Desligado · 1 toque liga")).toBeTruthy();
  });
});
