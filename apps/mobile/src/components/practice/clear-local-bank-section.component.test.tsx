/**
 * "Limpar banco local" section (Gabriel, 2026-12-31): real
 * counts before, confirm sheet naming deleted vs kept, cancel
 * is safe, confirm calls the clear service, factory state is
 * disabled. Rendered only in Meus dados risk zone (one
 * address — moved from Praticar → Offline, A+B 2026-12-31).
 */
import { act, screen, userEvent } from "@testing-library/react-native";

import * as clearService from "../../practice/clear-local-bank-service";
import { summarizeLocalBankClear } from "../../practice/clear-local-bank-logic";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { ClearLocalBankSection } from "./clear-local-bank-section";

jest.useFakeTimers();

jest.mock("../../practice/clear-local-bank-service", () => ({
  loadLocalBankClearSummary: jest.fn(),
  clearLocalBank: jest.fn(),
}));

jest.mock("../../services/diagnostics-service", () => ({
  logBestEffortFailure: jest.fn(),
}));

const fetched = { fetchedClearable: 42, fetchedPreserved: 7, fetchedClearableBytes: 64_000 };

function downloadedSummary() {
  return summarizeLocalBankClear({
    packVersion: 3,
    packTotalQuestions: 28_035,
    seedCount: 27_627,
    packBytes: 900_000,
    packDirectories: 3,
    figureCount: 120,
    figureBytes: 4_000_000,
    ...fetched,
  });
}

function factorySummary() {
  return summarizeLocalBankClear({
    packVersion: 0,
    packTotalQuestions: 27_627,
    seedCount: 27_627,
    packBytes: 0,
    packDirectories: 0,
    figureCount: 0,
    figureBytes: 0,
    fetchedClearable: 0,
    fetchedPreserved: 7,
    fetchedClearableBytes: 0,
  });
}

async function renderCard() {
  return renderWithProviders(
    <GlassSheetHostProvider>
      <ClearLocalBankSection fetchedCounts={fetched} />
    </GlassSheetHostProvider>,
  );
}

beforeEach(() => {
  jest.mocked(clearService.loadLocalBankClearSummary).mockImplementation(downloadedSummary);
  jest.mocked(clearService.clearLocalBank).mockResolvedValue({
    packVersionRemoved: 3,
    packQuestionsRemoved: 408,
    packBytesFreed: 900_000,
    figuresRemoved: 120,
    figureBytesFreed: 4_000_000,
    fetchedRemoved: 42,
    fetchedPreserved: 7,
    fetchedBytesFreed: 64_000,
    seedCount: 27_627,
    failures: [],
  });
});

describe("ClearLocalBankSection — Limpar banco local", () => {
  it("shows real counts/size before, and cancel never clears", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderCard();

    expect(screen.getAllByText("Limpar banco local").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Pacotes de conteúdo v3 · \+408 questões/)).toBeTruthy();
    expect(screen.getByText(/Figuras em cache · 120 arquivos/)).toBeTruthy();
    expect(screen.getByText(/ainda não tocadas · 42/)).toBeTruthy();
    expect(screen.getByText(/Preservadas, porque você já tocou nelas · 7/)).toBeTruthy();
    expect(screen.getByText(/Total que sai do aparelho/)).toBeTruthy();

    await user.press(screen.getByTestId("clear-local-bank"));
    // Sheet names exactly what goes and what stays.
    expect(screen.getByText("Limpar o banco local?")).toBeTruthy();
    expect(screen.getByText("Apaga")).toBeTruthy();
    expect(screen.getByText("Fica")).toBeTruthy();
    expect(screen.getByText(/Progresso, tentativas e histórico de provas/)).toBeTruthy();
    expect(screen.getByText(/Favoritas, anotações e etiquetas/)).toBeTruthy();
    expect(screen.getByText(/Flashcards e revisões/)).toBeTruthy();
    expect(screen.getByText(/criadas ou importadas por você \(inclusive com IA\)/)).toBeTruthy();
    expect(screen.getByText(/Banco embutido no app · 27\.627 questões/)).toBeTruthy();
    expect(screen.getByText(/pacote offline fica pausado/)).toBeTruthy();

    await user.press(screen.getByTestId("clear-local-bank-cancel"));
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
    expect(clearService.clearLocalBank).not.toHaveBeenCalled();
    expect(screen.queryByTestId("clear-local-bank-confirm")).toBeNull();
  });

  it("confirm calls the clear service and reports the factory bank", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderCard();

    await user.press(screen.getByTestId("clear-local-bank"));
    jest.mocked(clearService.loadLocalBankClearSummary).mockImplementation(factorySummary);
    await user.press(screen.getByTestId("clear-local-bank-confirm"));
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });

    expect(clearService.clearLocalBank).toHaveBeenCalledWith(fetched);
    expect(
      screen.getByText(/Banco local limpo\. Voltou ao banco de fábrica: 27\.627/),
    ).toBeTruthy();
    expect(screen.getByText(/Saíram 408 questões de pacotes, 120 figuras e 42/)).toBeTruthy();
    // Hero CTA lives outside this section now (Meus dados top).
    expect(screen.getByText(/Já está no banco de fábrica/)).toBeTruthy();
  });

  it("factory state is shown disabled with nothing to clear", async () => {
    jest.mocked(clearService.loadLocalBankClearSummary).mockImplementation(factorySummary);
    await renderCard();

    expect(
      screen.getByText(/Já está no banco de fábrica: 27\.627 questões embutidas/),
    ).toBeTruthy();
    expect(screen.getByTestId("clear-local-bank").props.accessibilityState.disabled).toBe(true);
  });
});
