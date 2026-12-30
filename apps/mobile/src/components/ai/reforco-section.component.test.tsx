/** Reforço A: hero pelos erros com dado real, grade "por que
 * este", outros caminhos, barra fixa, Ajustar em sheet,
 * flashcards gerados marcados, offline sem beco, primeira vez. */
import { act, screen, userEvent } from "@testing-library/react-native";

import AiScreen from "../../../app/ai";
import { runAutomaticAiAction } from "../../services/automatic-ai-service";
import { loadPracticeData, type PracticeData } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/ai",
    useRouter: () => ({
      replace: mockReplace,
      navigate: mockNavigate,
      push: mockPush,
      back: jest.fn(),
      canGoBack: () => true,
    }),
  };
});

const mockNetwork = jest.fn(async () => ({ isConnected: true, isInternetReachable: true }));
jest.mock("expo-network", () => ({
  getNetworkStateAsync: () => mockNetwork(),
}));

jest.mock("../../services/learning-service", () => ({
  loadPracticeData: jest.fn(),
}));

jest.mock("../../services/automatic-ai-service", () => ({
  runAutomaticAiAction: jest.fn(),
}));

const loadMock = loadPracticeData as jest.MockedFunction<typeof loadPracticeData>;
const runMock = runAutomaticAiAction as jest.MockedFunction<typeof runAutomaticAiAction>;

function practiceData(patch: Partial<PracticeData> = {}): PracticeData {
  return {
    profileId: "p1",
    subjects: [
      { id: "mat", name: "Matemática" },
      { id: "fis", name: "Física" },
      { id: "por", name: "Português" },
    ],
    topics: [
      { id: "fun", subjectId: "mat", name: "Funções" },
      { id: "mec", subjectId: "fis", name: "Mecânica" },
    ],
    questions: [
      { id: "q1", subjectId: "mat", topicId: "fun", prompt: "Prompt q1" },
      { id: "q3", subjectId: "por", topicId: null, prompt: "Prompt q3" },
    ],
    attempts: [
      { questionId: "q1", isCorrect: false, answeredAt: "2026-12-29T10:00:00.000Z" },
      { questionId: "q3", isCorrect: true, answeredAt: "2026-12-29T11:00:00.000Z" },
    ],
    accuracyBySubject: [
      { subjectId: "mat", accuracy: 0.6, answered: 10 },
      { subjectId: "fis", accuracy: 0.42, answered: 12 },
      { subjectId: "por", accuracy: 0.9, answered: 10 },
    ],
    ...patch,
  } as PracticeData;
}

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ questionChrome: null });
  mockNetwork.mockResolvedValue({ isConnected: true, isInternetReachable: true });
  loadMock.mockResolvedValue(practiceData());
});

describe("Reforço A", () => {
  it("hero pelos erros, grade com dado real e barra fixa; começar abre Fixação oficiais-primeiro", async () => {
    const user = userEvent.setup();
    await renderWithProviders(<AiScreen />);

    expect(await screen.findByText("Reforçar Funções")).toBeTruthy();
    expect(screen.getByText(/1 erro recente em Matemática · 5 questões/)).toBeTruthy();
    expect(screen.getByText("Por que este")).toBeTruthy();
    expect(screen.getByText("Física · 42% de acerto")).toBeTruthy();
    expect(screen.getByText("Flashcards dos meus erros")).toBeTruthy();
    expect(screen.getByText(/8 cards · gerados por IA, marcados/)).toBeTruthy();
    expect(screen.getByText("Reforçar Física")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/ai");
    expect(chrome?.footer?.summaryTitle).toBe("5 questões p/ você");
    expect(chrome?.footer?.secondary?.label).toBe("Ajustar");

    await user.press(screen.getByTestId("reforco-hero"));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/practice",
      params: expect.objectContaining({
        section: "fixation",
        count: "5",
        moduleSubjectId: "mat",
        moduleTopicId: "fun",
      }),
    });
    // Questions never generate up front: officials first.
    expect(runMock).not.toHaveBeenCalled();
  });

  it("flashcards dos erros geram marcados e caem na revisão", async () => {
    const user = userEvent.setup();
    runMock.mockResolvedValue({ savedCount: 8, subjectId: "mat", kind: "flashcards" });
    await renderWithProviders(<AiScreen />);
    await screen.findByText("Reforçar Funções");

    await user.press(screen.getByTestId("reforco-path-flashcards-errors"));
    expect(runMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "flashcards-errors", count: 8 }),
      expect.anything(),
      expect.anything(),
    );
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/practice",
      params: { section: "flashcards", start: "1", moduleSubjectId: "mat" },
    });
  });

  it("offline: cards avisam e a barra oferece praticar questões oficiais", async () => {
    const user = userEvent.setup();
    mockNetwork.mockResolvedValue({ isConnected: false, isInternetReachable: false });
    await renderWithProviders(<AiScreen />);
    await screen.findByText("Reforçar Funções");

    await user.press(screen.getByTestId("reforco-path-flashcards-errors"));
    expect(await screen.findByText(/Sem internet p\/ gerar os cards/)).toBeTruthy();
    expect(runMock).not.toHaveBeenCalled();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Praticar questões");
    await act(async () => chrome?.footer?.onPress());
    expect(mockReplace).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/practice" }));
  });

  it("Ajustar troca matéria e quantidade do hero", async () => {
    const user = userEvent.setup();
    await renderWithProviders(<AiScreen />);
    await screen.findByText("Reforçar Funções");

    const chrome = useUiStore.getState().questionChrome;
    await act(async () => chrome?.footer?.secondary?.onPress());
    expect(await screen.findByText("Ajustar reforço")).toBeTruthy();
    await user.press(screen.getByText("Física"));
    await user.press(screen.getByText("10 questões"));
    await user.press(screen.getByText("Pronto"));

    expect((await screen.findAllByText("Reforçar Física")).length).toBeGreaterThan(0);
    expect(useUiStore.getState().questionChrome?.footer?.summaryTitle).toBe("10 questões p/ você");
  });

  it("primeira vez: hero honesto, como funciona, sem erro/ponto fraco inventados", async () => {
    loadMock.mockResolvedValue(practiceData({ attempts: [], accuracyBySubject: [] }));
    await renderWithProviders(<AiScreen />);

    expect(await screen.findByText("Começar por Matemática")).toBeTruthy();
    expect(screen.getByText("Como funciona")).toBeTruthy();
    expect(screen.getByText("Sem chave")).toBeTruthy();
    expect(screen.queryByText("Por que este")).toBeNull();
    expect(screen.queryByText(/erros recentes/)).toBeNull();
    expect(useUiStore.getState().questionChrome?.footer?.summaryTitle).toBe("Pronto p/ começar");
  });

  it("sem matéria: estado com saída e barra p/ Estudar", async () => {
    loadMock.mockResolvedValue(practiceData({ subjects: [] }));
    await renderWithProviders(<AiScreen />);

    expect((await screen.findAllByText("Comece por uma matéria")).length).toBeGreaterThan(0);
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Ir para Estudar");
    await act(async () => chrome?.footer?.onPress());
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/study",
      params: { section: "catalog" },
    });
  });
});
