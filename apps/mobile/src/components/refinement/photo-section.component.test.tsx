/** Foto de questão B · Trazer p/ o banco: hero pelo destino,
 * fotografar lê/classifica/salva sozinho, resultado confirma sem
 * mostrar solução (gabarito só na prática pós-tentativa ou no
 * spoiler do Ajustar), barra fixa em todos os estados, becos com
 * porta real (permissão/offline/erro/salvar), Ler de novo
 * substitui sem duplicar, histórico só com marcador de foto. */
import { act, screen, userEvent } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";

import type { Question, Subject, Topic } from "@study-platform/core";

import * as aiToolsService from "../../refinement/ai-tools-service";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { PHOTO_SOURCE_NAME } from "./photo-logic";
import { PhotoSection } from "./photo-section";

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

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: "file:///foto.jpg", base64: "Zm90bw==" }],
  })),
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: "file:///foto.jpg", base64: "Zm90bw==" }],
  })),
}));

jest.mock("../../refinement/ai-tools-service", () => ({
  solvePhotoWithAi: jest.fn(),
  savePhotoSolutionToBank: jest.fn(),
  savePhotoSolutionAsNote: jest.fn(),
  movePhotoQuestionToSubject: jest.fn(),
}));

const subjects = [
  { id: "mat", name: "Matemática" },
  { id: "fis", name: "Física" },
] as unknown as Subject[];
const topics = [
  { id: "funcoes", subjectId: "mat", name: "Funções do 1º grau" },
] as unknown as Topic[];

const draft = {
  extractedText: "A raiz da função f(x) = 2x + 3 é:",
  options: ["-3/2", "3/2", "0", "2", "3"],
  correctIndex: 0,
  steps: ["Igualar a zero: 2x + 3 = 0", "x = -3/2"],
  finalAnswer: "-3/2",
  subjectGuess: "Matemática",
  topicGuess: "Funções do 1º grau",
};

const savedQuestion = {
  id: "foto-1",
  subjectId: "mat",
  topicId: "funcoes",
  type: "multiple_choice",
  prompt: draft.extractedText,
  source: "ai",
  sourceName: PHOTO_SOURCE_NAME,
  createdAt: "2026-12-29T10:00:00.000Z",
  deletedAt: null,
} as unknown as Question;

function renderPhoto(questions: Question[] = []) {
  return renderWithProviders(
    <PhotoSection
      subjects={subjects}
      topics={topics}
      questions={questions}
      onChanged={jest.fn()}
    />,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  sectionStateStore.clear();
  useUiStore.getState().setQuestionChrome(null);
  jest
    .mocked(Network.getNetworkStateAsync)
    .mockResolvedValue({ isConnected: true, isInternetReachable: true } as never);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({
    granted: true,
  } as never);
  jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///foto.jpg", base64: "Zm90bw==" }],
  } as never);
  jest.mocked(aiToolsService.solvePhotoWithAi).mockResolvedValue({
    result: draft,
    providerId: "pollinations",
    model: "vision",
    fromCache: false,
  } as never);
  jest.mocked(aiToolsService.savePhotoSolutionToBank).mockResolvedValue(savedQuestion as never);
  jest.mocked(aiToolsService.savePhotoSolutionAsNote).mockResolvedValue(undefined as never);
  jest
    .mocked(aiToolsService.movePhotoQuestionToSubject)
    .mockResolvedValue({ ...savedQuestion, subjectId: "fis" } as never);
});

afterEach(() => {
  useUiStore.getState().setQuestionChrome(null);
});

describe("PhotoSection B", () => {
  it("hero pelo destino → fotografar salva sozinho → confirma sem solução → praticar pinado", async () => {
    await renderPhoto();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    // Primeira vez pronta: hero + grade de fontes + barra, sem
    // título duplicado nem formulário aberto.
    expect(await screen.findByText("Foto vira questão do banco")).toBeOnTheScreen();
    expect(screen.getByTestId("photo-source-camera")).toBeOnTheScreen();
    expect(screen.getByTestId("photo-source-paste")).toBeOnTheScreen();
    expect(screen.getByTestId("photo-source-bank")).toBeOnTheScreen();
    expect(screen.queryByText("Foto de questão")).toBeNull();
    expect(screen.queryByText("Colar ou digitar a questão")).toBeNull();
    const readyBar = useUiStore.getState().questionChrome?.footer;
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/practice");
    expect(readyBar?.summaryTitle).toBe("Banco pronto p/ receber");
    expect(readyBar?.actionLabel).toBe("Fotografar");

    await user.press(screen.getByTestId("photo-hero"));

    // Leu, classificou e salvou sozinho (sem toque extra).
    expect(aiToolsService.solvePhotoWithAi).toHaveBeenCalledTimes(1);
    expect(aiToolsService.savePhotoSolutionToBank).toHaveBeenCalledTimes(1);
    expect(jest.mocked(aiToolsService.savePhotoSolutionToBank).mock.calls[0]?.[3]).toMatchObject({
      replaceQuestionId: null,
    });

    // Confirmação com destino e marca de IA — solução NÃO aparece.
    expect(await screen.findByText("Questão no seu banco")).toBeOnTheScreen();
    expect(screen.getByText(/5 alternativas/)).toBeOnTheScreen();
    expect(screen.getByText(/Salva em Matemática/)).toBeOnTheScreen();
    expect(screen.queryByText(/Igualar a zero/)).toBeNull();
    expect(screen.queryByText("Passo a passo")).toBeNull();
    const resultBar = useUiStore.getState().questionChrome?.footer;
    expect(resultBar?.summaryTitle).toBe("Salva em Matemática");
    expect(resultBar?.summarySubtitle).toContain("caderno de erros");
    expect(resultBar?.actionLabel).toBe("Praticar agora");
    expect(resultBar?.secondary?.actionLabel).toBe("Ver no banco");

    // Praticar agora: sessão de Fixação começando por esta questão.
    await act(async () => {
      resultBar?.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({
          section: "fixation",
          count: "5",
          moduleSubjectId: "mat",
          questionId: "foto-1",
        }),
      }),
    );
  });

  it("Ajustar: spoiler desligado por padrão, nota salva, matéria corrige, Ler de novo substitui", async () => {
    await renderPhoto([savedQuestion]);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(await screen.findByTestId("photo-hero"));
    expect(await screen.findByText("Questão no seu banco")).toBeOnTheScreen();

    await user.press(screen.getByText("Ajustar"));
    expect(await screen.findByText("Matéria de destino")).toBeOnTheScreen();
    // Spoiler existe mas nasce fechado.
    expect(screen.queryByText(/Igualar a zero/)).toBeNull();
    await user.press(screen.getByText("Mostrar solução (spoiler)"));
    expect(await screen.findByText(/Igualar a zero/)).toBeOnTheScreen();
    await user.press(screen.getByText("Ocultar solução"));

    // Salvar foto + solução nas anotações (único caminho da imagem).
    await user.press(screen.getByText("Salvar foto e solução nas anotações"));
    expect(aiToolsService.savePhotoSolutionAsNote).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Foto e solução salvas nas anotações.")).toBeOnTheScreen();

    // Corrigir matéria move a questão salva.
    await user.press(screen.getByText("Física"));
    await user.press(await screen.findByText("Mover p/ Física"));
    expect(aiToolsService.movePhotoQuestionToSubject).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Questão movida p/ Física.")).toBeOnTheScreen();

    // Ler de novo substitui a mesma questão, sem duplicar.
    await user.press(screen.getByText(/Ler de novo/));
    expect(aiToolsService.solvePhotoWithAi).toHaveBeenCalledTimes(2);
    expect(jest.mocked(aiToolsService.savePhotoSolutionToBank).mock.calls[1]?.[3]).toMatchObject({
      replaceQuestionId: "foto-1",
    });
  });

  it("permissão negada tem porta real (colar texto), nunca 'digite abaixo'", async () => {
    jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({
      granted: false,
    } as never);
    await renderPhoto();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(await screen.findByTestId("photo-hero"));

    expect(await screen.findByText(/Sem permissão p\/ câmera/)).toBeOnTheScreen();
    expect(screen.queryByText(/digite a questão abaixo/)).toBeNull();
    const bar = useUiStore.getState().questionChrome?.footer;
    expect(bar?.actionLabel).toBe("Colar texto");
    expect(bar?.secondary?.actionLabel).toBe("Galeria");
    await act(async () => {
      bar?.onPress();
    });
    expect(await screen.findByText("Colar ou digitar a questão")).toBeOnTheScreen();
    expect(aiToolsService.solvePhotoWithAi).not.toHaveBeenCalled();
  });

  it("falha ao salvar é dita na tela e tentar de novo salva a mesma leitura", async () => {
    jest
      .mocked(aiToolsService.savePhotoSolutionToBank)
      .mockRejectedValueOnce(new Error("db"))
      .mockResolvedValue(savedQuestion as never);
    await renderPhoto();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(await screen.findByTestId("photo-hero"));

    expect(
      await screen.findByText("Li a questão, mas não consegui salvar no banco."),
    ).toBeOnTheScreen();
    const bar = useUiStore.getState().questionChrome?.footer;
    expect(bar?.actionLabel).toBe("Tentar salvar de novo");
    await act(async () => {
      bar?.onPress();
    });
    expect(await screen.findByText("Questão no seu banco")).toBeOnTheScreen();
    // Salvou a mesma leitura: sem reler a foto.
    expect(aiToolsService.solvePhotoWithAi).toHaveBeenCalledTimes(1);
    expect(aiToolsService.savePhotoSolutionToBank).toHaveBeenCalledTimes(2);
  });

  it("offline diz com calma, trava as fontes e aponta p/ praticar do banco", async () => {
    jest
      .mocked(Network.getNetworkStateAsync)
      .mockResolvedValue({ isConnected: false, isInternetReachable: false } as never);
    await renderPhoto();
    expect((await screen.findAllByText("Ler foto precisa de internet")).length).toBeGreaterThan(0);
    const bar = useUiStore.getState().questionChrome?.footer;
    expect(bar?.summaryTitle).toBe("Sem internet agora");
    expect(bar?.actionLabel).toBe("Praticar do banco");
    expect(screen.getByTestId("photo-source-camera").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await act(async () => {
      bar?.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({ section: "daily" }),
      }),
    );
    expect(aiToolsService.solvePhotoWithAi).not.toHaveBeenCalled();
  });

  it("histórico conta só questão de foto marcada e abre a exata no banco", async () => {
    const otherAi = {
      ...savedQuestion,
      id: "reforco-1",
      prompt: "Questão gerada pelo reforço",
      sourceName: null,
    } as unknown as Question;
    await renderPhoto([savedQuestion, otherAi]);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    expect(await screen.findByText("De foto no banco")).toBeOnTheScreen();
    expect(screen.getByText("1 de foto")).toBeOnTheScreen();
    expect(screen.queryByText("Questão gerada pelo reforço")).toBeNull();
    await user.press(screen.getByTestId("photo-history-foto-1"));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({ section: "bank", questionId: "foto-1" }),
      }),
    );
  });
});
