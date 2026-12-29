/** Ouvir revisão A · Player pronto: hero sem spoiler, transporte
 * + repetir, velocidade, Só erros/Embaralhar, próximos sem
 * spoiler, barra vira Revelar, erro em duas partes, continuar de
 * onde parou, vazio com portas, carregando não-branco. */
import { act, screen, userEvent } from "@testing-library/react-native";
import * as Speech from "expo-speech";

import {
  loadListenProgressRaw,
  loadSlice7Data,
  saveListenProgressRaw,
  type Slice7Data,
} from "../../product/slice7-service";
import { saveReadAloudRate } from "../../refinement/refinement2c-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ListenSection } from "./listen-section";

const mockNavigate = jest.fn();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("expo-speech", () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  pause: jest.fn(async () => undefined),
  resume: jest.fn(async () => undefined),
}));

jest.mock("../../product/slice7-service", () => ({
  loadSlice7Data: jest.fn(),
  loadListenProgressRaw: jest.fn(async () => null),
  saveListenProgressRaw: jest.fn(async () => undefined),
}));

jest.mock("../../refinement/refinement2c-service", () => ({
  loadReadAloudRate: jest.fn(async () => 1),
  saveReadAloudRate: jest.fn(async () => undefined),
}));

const PAST = new Date(Date.now() - 3_600_000).toISOString();

function queueData(): Slice7Data {
  return {
    profileId: "p1",
    subjects: [
      { id: "bio", name: "Biologia" },
      { id: "fis", name: "Física" },
    ],
    topics: [],
    lessons: [],
    notes: [
      {
        id: "n1",
        subjectId: "bio",
        topicId: null,
        title: "Fotossíntese",
        body: "A planta transforma luz em energia.",
        updatedAt: PAST,
        deletedAt: null,
      },
    ],
    questions: [
      {
        id: "q1",
        subjectId: "fis",
        topicId: null,
        type: "multiple_choice",
        prompt: "Quanto é 2+2?",
        explanation: "Somando os dois.",
        payload: { options: ["3", "4"], correctIndex: 1 },
        qualityFlaggedAt: null,
      },
    ],
    attempts: [
      {
        id: "a1",
        questionId: "q1",
        isCorrect: false,
        answeredAt: PAST,
        createdAt: PAST,
        deletedAt: null,
      },
    ],
    flashcards: [
      {
        id: "c1",
        subjectId: "bio",
        topicId: null,
        front: "Qual organela produz energia?",
        back: "Mitocôndria",
        dueAt: PAST,
        deletedAt: null,
      },
    ],
    settings: {},
  } as unknown as Slice7Data;
}

function emptyData(): Slice7Data {
  return {
    ...queueData(),
    notes: [],
    questions: [],
    attempts: [],
    flashcards: [],
  } as Slice7Data;
}

/** Finish the current spoken chunk (drives the player forward). */
async function finishChunk() {
  const calls = jest.mocked(Speech.speak).mock.calls;
  const options = calls[calls.length - 1]?.[1] as { onDone?: () => void } | undefined;
  await act(async () => {
    options?.onDone?.();
  });
}

function lastSpoken(): string {
  const calls = jest.mocked(Speech.speak).mock.calls;
  return String(calls[calls.length - 1]?.[0] ?? "");
}

jest.useFakeTimers();

describe("ListenSection (A · Player pronto)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(loadSlice7Data).mockResolvedValue(queueData());
    jest.mocked(loadListenProgressRaw).mockResolvedValue(null);
    useUiStore.setState({ questionChrome: null });
  });

  it("loading is a skeleton, never blank", async () => {
    jest.mocked(loadSlice7Data).mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(<ListenSection />);
    expect(screen.getByTestId("listen-loading")).toBeTruthy();
  });

  it("hero shows now playing + composition + next up, no spoiler anywhere", async () => {
    await renderWithProviders(<ListenSection />);
    expect(await screen.findByText("Fotossíntese")).toBeTruthy();
    expect(screen.getByText(/1 resumo · 1 erro · 1 cartão · ~1 min/)).toBeTruthy();
    // Next up: kind + subject only.
    expect(screen.getByTestId("listen-next-up-error:q1")).toBeTruthy();
    expect(screen.getByText("Erro de Física")).toBeTruthy();
    expect(screen.getByText("Cartão de Biologia")).toBeTruthy();
    // Answers never on screen before the reveal.
    expect(screen.queryByText(/Resposta certa/)).toBeNull();
    expect(screen.queryByText(/Mitocôndria/)).toBeNull();
    // Title said once by the shell: no duplicated section title.
    expect(screen.queryByText("Ouvir revisão")).toBeNull();
  });

  it("plays summary, then error in two parts, bar becomes Revelar, then card", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ListenSection />);
    await screen.findByText("Fotossíntese");

    await user.press(screen.getByTestId("listen-play"));
    expect(lastSpoken()).toContain("Fotossíntese");
    await finishChunk();

    // Error part 1: question only — correction not spoken/shown.
    expect(lastSpoken()).toContain("2+2");
    expect(lastSpoken()).not.toContain("Resposta certa");
    expect(screen.queryByText(/Resposta certa/)).toBeNull();
    await finishChunk();

    // Waiting: pinned bar becomes Revelar above the island.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.actionLabel).toBe("Revelar");
    expect(chrome?.footer?.summaryTitle).toContain("Pense na resposta");
    await act(async () => {
      chrome?.footer?.onPress();
    });

    // Error part 2: correction spoken + shown only now.
    expect(lastSpoken()).toContain("Resposta certa");
    expect(screen.getByText(/Resposta certa/)).toBeTruthy();
    await finishChunk();

    // Card front, back hidden until reveal.
    expect(lastSpoken()).toContain("organela");
    expect(screen.queryByText(/Mitocôndria/)).toBeNull();
    await finishChunk();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Revelar");
    await user.press(screen.getByTestId("listen-play"));
    expect(lastSpoken()).toContain("Mitocôndria");
    await finishChunk();

    // Done: hero + bar offer listen again; pointer cleared.
    expect(await screen.findByText("Fila ouvida até o fim")).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Ouvir de novo");
    expect(jest.mocked(saveListenProgressRaw)).toHaveBeenCalledWith("");
  });

  it("repeat replays the item; speed chip cycles and persists the rate", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ListenSection />);
    await screen.findByText("Fotossíntese");

    await user.press(screen.getByTestId("listen-play"));
    const first = lastSpoken();
    await user.press(screen.getByTestId("listen-repeat"));
    expect(lastSpoken()).toBe(first);

    await user.press(screen.getByLabelText(/Velocidade da voz: 1 vezes/));
    expect(jest.mocked(saveReadAloudRate)).toHaveBeenCalledWith(1.25);
    expect(screen.getByText("1,25×")).toBeTruthy();
  });

  it("Só erros filters the queue; Embaralhar keeps the current item", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ListenSection />);
    await screen.findByText("Fotossíntese");

    await user.press(screen.getByText("Embaralhar"));
    expect(screen.getByText("Fotossíntese")).toBeTruthy();

    await user.press(screen.getByText("Só erros"));
    expect(await screen.findByText("Erro de Física")).toBeTruthy();
    expect(screen.getByText(/1 erro · ~1 min/)).toBeTruthy();
    expect(screen.queryByText("Cartão de Biologia")).toBeNull();
  });

  it("continues where it left off, with the continue bar", async () => {
    jest
      .mocked(loadListenProgressRaw)
      .mockResolvedValue(JSON.stringify({ itemId: "error:q1", heardIds: ["summary:n1"] }));
    await renderWithProviders(<ListenSection />);
    expect(await screen.findByText("Erro de Física")).toBeTruthy();
    expect(screen.getByText(/Item 2 de 3/)).toBeTruthy();
    expect(screen.getByText(/1 ouvido/)).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Continuar de onde parou");
    expect(chrome?.footer?.actionLabel).toBe("Continuar");
  });

  it("empty queue is doors, never a dead end", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    jest.mocked(loadSlice7Data).mockResolvedValue(emptyData());
    await renderWithProviders(<ListenSection />);
    expect(await screen.findByText("Estude um pouco primeiro")).toBeTruthy();
    expect(screen.getByTestId("listen-door-summary")).toBeTruthy();
    expect(screen.getByTestId("listen-door-card")).toBeTruthy();
    expect(screen.getByTestId("listen-door-questions")).toBeTruthy();
    expect(screen.getByTestId("listen-door-anki")).toBeTruthy();
    await user.press(screen.getByTestId("listen-door-summary"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/study",
      params: { section: "notes" },
    });
  });
});
