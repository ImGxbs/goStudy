/** Buscar questões A · Pronto p/ você: hero pelo módulo em
 * estudo busca oficiais em 1 toque, resultados compactos vêm
 * pré-marcados (já tem desmarcada/selada), gabarito só no
 * spoiler, barra fixa salva e vira Praticar agora; vazio afrouxa
 * em 1 toque; offline aponta p/ o banco. Sem título duplicado,
 * sem formulário fora do Ajustar. */
import { act, screen, userEvent } from "@testing-library/react-native";
import * as Network from "expo-network";

import type { Question, Subject, Topic } from "@study-platform/core";
import type { QuestionCandidate } from "@study-platform/discovery";

import { loadContinueWatching } from "../../catalog/auto-track-service";
import * as discoveryService from "../../services/discovery-service";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { QuestionDiscoverySection } from "./question-discovery-section";

jest.useFakeTimers();

const mockNavigate = jest.fn();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({}),
  };
});

jest.mock("expo-network", () => ({
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));

jest.mock("../../catalog/auto-track-service", () => ({
  loadContinueWatching: jest.fn(),
}));

jest.mock("../../services/discovery-service", () => ({
  searchQuestionsOnline: jest.fn(),
  saveQuestionCandidatesReturning: jest.fn(),
}));

const subjects = [{ id: "mat", name: "Matemática" }] as unknown as Subject[];
const topics = [
  { id: "funcoes", subjectId: "mat", name: "Funções do 1º grau" },
] as unknown as Topic[];

function candidate(index: number): QuestionCandidate {
  return {
    providerId: "expanded-bank",
    externalId: `q-${index}`,
    type: "multiple_choice",
    prompt: `Uma função f(x) = 2x + ${index} tem raiz igual a…`,
    explanation: null,
    difficulty: "medium",
    payload: {
      options: ["A) -1", "B) 0", "C) 1", "D) 2"],
      correctIndex: 0,
    },
    category: "Matemática",
    attribution: "ENEM 2024",
    license: "INEP",
    sourceUrl: null,
    hasImages: false,
    banca: "enem_inep",
    bancaNome: "ENEM",
    year: 2024,
    subjects: ["Matemática"],
    provenanceTier: "official",
    sourceName: "ENEM",
  } as QuestionCandidate;
}

const candidates = Array.from({ length: 10 }, (_, index) => candidate(index));
const banked = [
  { id: "bank-2", explanation: "ref:q-2" },
  { id: "bank-5", explanation: "ref:q-5" },
] as unknown as Question[];

beforeEach(() => {
  jest.clearAllMocks();
  sectionStateStore.clear();
  useUiStore.getState().setQuestionChrome(null);
  jest
    .mocked(Network.getNetworkStateAsync)
    .mockResolvedValue({ isConnected: true, isInternetReachable: true } as never);
  jest.mocked(loadContinueWatching).mockResolvedValue({
    subject: subjects[0],
    topic: topics[0],
    lesson: { id: "l1", title: "Funções" },
  } as never);
  jest.mocked(discoveryService.searchQuestionsOnline).mockResolvedValue({
    providerId: "expanded-bank",
    candidates,
    nextPageToken: null,
  } as never);
  jest
    .mocked(discoveryService.saveQuestionCandidatesReturning)
    .mockImplementation(
      async (list) => list.map((_, index) => ({ id: `saved-${index}`, subjectId: "mat" })) as never,
    );
});

afterEach(() => {
  useUiStore.getState().setQuestionChrome(null);
});

describe("QuestionDiscoverySection A", () => {
  it("hero pronto pelo módulo → resultados pré-marcados → salvar → praticar", async () => {
    await renderWithProviders(
      <QuestionDiscoverySection
        subjects={subjects}
        topics={topics}
        questions={banked}
        onSaved={jest.fn()}
      />,
    );
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    // Hero pelo contexto, presets 2×2, barra pronta — sem formulário.
    expect(await screen.findByText(/Funções do 1º grau/)).toBeOnTheScreen();
    expect(screen.getByText("Questões oficiais")).toBeOnTheScreen();
    expect(screen.getByTestId("question-search-preset-enem")).toBeOnTheScreen();
    expect(screen.getByTestId("question-search-preset-outra-materia")).toBeOnTheScreen();
    expect(screen.queryByText("Fonte das questões")).toBeNull();
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/practice");
    expect(useUiStore.getState().questionChrome?.footer?.summaryTitle).toBe("Nada buscado ainda");

    await user.press(screen.getByTestId("question-search-hero"));

    expect(discoveryService.searchQuestionsOnline).toHaveBeenCalledTimes(1);
    const [source, request] = jest.mocked(discoveryService.searchQuestionsOnline).mock.calls[0]!;
    expect(source).toBe("expanded-bank");
    expect(request.materia).toBe("matematica");
    expect(request.count).toBe(10);
    expect(request.keyword).toBeNull();

    // 10 encontradas, 8 novas pré-marcadas, 2 já tem desmarcadas.
    expect(await screen.findByText("8 questões novas")).toBeOnTheScreen();
    expect(screen.getAllByText("já tem")).toHaveLength(2);
    expect(screen.getAllByText("nova")).toHaveLength(8);
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(footer?.summaryTitle).toBe("8 selecionadas");
    expect(footer?.actionLabel).toBe("Salvar 8");
    expect(footer?.secondary?.actionLabel).toBe("Mais");
    expect(footer?.summarySubtitle).toContain("vão p/ Matemática");

    // Gabarito nunca antes: expandir mostra alternativas, não a resposta.
    await user.press(screen.getByTestId("question-search-row-0"));
    expect(await screen.findByText("A) -1")).toBeOnTheScreen();
    expect(screen.queryByText(/Resposta correta/)).toBeNull();
    await user.press(screen.getByText("Mostrar gabarito (spoiler)"));
    expect(await screen.findByText(/Resposta correta/)).toBeOnTheScreen();

    // Desmarcar uma nova atualiza a barra; salvar grava só as marcadas.
    await user.press(screen.getByTestId("question-search-toggle-1"));
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Salvar 7");
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(discoveryService.saveQuestionCandidatesReturning).toHaveBeenCalledTimes(1);
    const [savedList, target] = jest.mocked(discoveryService.saveQuestionCandidatesReturning).mock
      .calls[0]!;
    expect(savedList).toHaveLength(7);
    expect(target).toMatchObject({ subjectId: "mat", subjectName: "Matemática" });

    // Sucesso com CTA: barra vira Praticar agora / Ver no banco.
    expect(await screen.findByText("7 questões salvas")).toBeOnTheScreen();
    const savedFooter = useUiStore.getState().questionChrome?.footer;
    expect(savedFooter?.actionLabel).toBe("Praticar agora");
    expect(savedFooter?.secondary?.actionLabel).toBe("Ver no banco");
    await act(async () => {
      savedFooter?.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({
          section: "fixation",
          count: "7",
          moduleSubjectId: "mat",
        }),
      }),
    );
  });

  it("preset sem resultados afrouxa filtros em 1 toque, sem beco", async () => {
    jest
      .mocked(discoveryService.searchQuestionsOnline)
      .mockResolvedValueOnce({
        providerId: "expanded-bank",
        candidates: [],
        nextPageToken: null,
      } as never)
      .mockResolvedValue({ providerId: "expanded-bank", candidates, nextPageToken: null } as never);
    await renderWithProviders(
      <QuestionDiscoverySection
        subjects={subjects}
        topics={topics}
        questions={[]}
        onSaved={jest.fn()}
      />,
    );
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    expect(await screen.findByText(/Funções do 1º grau/)).toBeOnTheScreen();

    await user.press(screen.getByTestId("question-search-preset-vestibulares"));
    expect(await screen.findByText("Nada encontrado")).toBeOnTheScreen();
    const firstRequest = jest.mocked(discoveryService.searchQuestionsOnline).mock.calls[0]![1];
    expect(firstRequest.bancas).toContain("fuvest");
    expect(firstRequest.bancas).not.toContain("enem_inep");

    await user.press(screen.getByText("Afrouxar filtros"));
    expect(await screen.findByText("10 questões novas")).toBeOnTheScreen();
    const secondRequest = jest.mocked(discoveryService.searchQuestionsOnline).mock.calls[1]![1];
    expect(secondRequest.bancas).toContain("enem_inep");
    expect(secondRequest.materia).toBe("matematica");
  });

  it("offline diz com calma e aponta p/ praticar do banco", async () => {
    jest
      .mocked(Network.getNetworkStateAsync)
      .mockResolvedValue({ isConnected: false, isInternetReachable: false } as never);
    await renderWithProviders(
      <QuestionDiscoverySection
        subjects={subjects}
        topics={topics}
        questions={[]}
        onSaved={jest.fn()}
      />,
    );
    expect(await screen.findByText("Buscar precisa de internet")).toBeOnTheScreen();
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(footer?.summaryTitle).toBe("Sem internet agora");
    expect(footer?.actionLabel).toBe("Praticar do banco");
    await act(async () => {
      footer?.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({ section: "daily" }),
      }),
    );
    expect(discoveryService.searchQuestionsOnline).not.toHaveBeenCalled();
  });
});
