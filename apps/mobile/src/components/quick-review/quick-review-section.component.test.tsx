/** Revisão rápida A "Sessão relâmpago": hero + grade do que entra
 * + linha diferenciadora, um toque começa a sessão mista, verso do
 * card só no revelar, gabarito só pós-tentativa, barra fixa sem
 * vazar, primeira vez / em dia / erro sem beco. */
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";

import type { Flashcard, Lesson, Question, Subject, Topic } from "@study-platform/core";
import { QUESTION_FIELD_DEFAULTS } from "@study-platform/core";

import { gradeFlashcard, solveQuestion } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import type { QuickReviewPackage } from "./quick-review-logic";
import { loadQuickReviewPackage } from "./quick-review-service";
import { QuickReviewSection, type QuickReviewSectionProps } from "./quick-review-section";

jest.mock("./quick-review-service", () => ({
  loadQuickReviewPackage: jest.fn(),
  recordQuickReviewShown: jest.fn(),
}));
jest.mock("../../services/learning-service", () => ({
  gradeFlashcard: jest.fn(async () => ({})),
  solveQuestion: jest.fn(async () => ({
    id: "attempt-1",
    questionId: "q1",
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect: false,
    score: 0,
    answeredAt: "2026-12-30T00:00:00.000Z",
    durationMs: 1000,
    confidence: null,
    context: "practice",
    hintLevel: 0,
  })),
}));

const loadMock = loadQuickReviewPackage as jest.MockedFunction<typeof loadQuickReviewPackage>;
const gradeMock = gradeFlashcard as jest.MockedFunction<typeof gradeFlashcard>;
const solveMock = solveQuestion as jest.MockedFunction<typeof solveQuestion>;

jest.useFakeTimers();

const base = {
  profileId: "p1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

const math: Subject = {
  ...base,
  id: "s-math",
  categoryId: null,
  name: "Matemática",
  colorToken: null,
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  isFavorite: false,
};
const funcoes: Topic = {
  ...base,
  id: "t-funcoes",
  subjectId: "s-math",
  parentTopicId: null,
  name: "Funções",
  sortOrder: 0,
  isFavorite: false,
};

function lesson(id: string, patch: Partial<Lesson> = {}): Lesson {
  return {
    ...base,
    id,
    subjectId: "s-math",
    topicId: "t-funcoes",
    categoryId: null,
    title: id,
    kind: "video",
    url: null,
    description: null,
    durationSeconds: 600,
    thumbnailUrl: null,
    provider: "manual",
    providerRef: null,
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown",
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
    ...patch,
  } as Lesson;
}

const lessons: Lesson[] = [
  lesson("l1", { title: "O que é função", completedAt: "2026-12-28T10:00:00.000Z" }),
  lesson("l2", { title: "Função afim", sortOrder: 1, completedAt: "2026-12-28T11:00:00.000Z" }),
  lesson("l3", { title: "Função quadrática", sortOrder: 2 }),
];

const card: Flashcard = {
  ...base,
  id: "c1",
  subjectId: "s-math",
  topicId: "t-funcoes",
  front: "Qual é a forma geral da função afim?",
  back: "f(x) = ax + b, com a diferente de zero.",
  source: "manual",
  aiProvider: null,
  aiModel: null,
  state: "review",
  dueAt: "2026-12-28T12:00:00.000Z",
  intervalDays: 3,
  easeFactor: 2.5,
  repetitions: 2,
  lapses: 0,
  lastReviewedAt: "2026-12-25T12:00:00.000Z",
  stability: null,
  difficultyState: null,
} as Flashcard;

const question: Question = {
  ...base,
  ...QUESTION_FIELD_DEFAULTS,
  id: "q1",
  subjectId: "s-math",
  topicId: "t-funcoes",
  type: "multiple_choice",
  prompt: "Se f(x) = 2x + 3, qual é o valor de f(4)?",
  explanation: "Substituindo x por 4: 2 vezes 4 mais 3 resulta em 11.",
  difficulty: "easy",
  source: "imported",
  aiProvider: "expanded-bank",
  aiModel: null,
  sortOrder: 0,
  payload: { options: ["9", "10", "11", "12"], correctIndex: 2 },
  provenanceTier: "official",
} as Question;

const readyPackage: QuickReviewPackage = {
  items: [
    { kind: "card", card },
    { kind: "question", question, fromRecentError: true },
  ],
  cardCount: 1,
  questionCount: 1,
  errorQuestionCount: 1,
  dueCardTotal: 1,
  cardTotal: 4,
  recentErrorTotal: 1,
  estimatedMinutes: 1,
};

const emptyPackage: QuickReviewPackage = {
  items: [],
  cardCount: 0,
  questionCount: 0,
  errorQuestionCount: 0,
  dueCardTotal: 0,
  cardTotal: 0,
  recentErrorTotal: 0,
  estimatedMinutes: 0,
};

function props(patch: Partial<QuickReviewSectionProps> = {}): QuickReviewSectionProps {
  return {
    subject: math,
    topic: funcoes,
    topics: [funcoes],
    lessons,
    track: null,
    onWatchLesson: jest.fn(),
    onOpenSubject: jest.fn(),
    onPracticeModule: jest.fn(),
    onBackToStudy: jest.fn(),
    ...patch,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ questionChrome: null });
  gradeMock.mockResolvedValue({} as never);
  solveMock.mockResolvedValue({
    id: "attempt-1",
    questionId: "q1",
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect: false,
    score: 0,
    answeredAt: "2026-12-30T00:00:00.000Z",
    durationMs: 1000,
    confidence: null,
    context: "practice",
    hintLevel: 0,
  } as never);
});

describe("QuickReviewSection (Revisão rápida A)", () => {
  it("ready: hero, grade do que entra, diferenciador e barra Começar", async () => {
    loadMock.mockResolvedValue(readyPackage);
    const p = props();
    await renderWithProviders(<QuickReviewSection {...p} />);

    expect(await screen.findByText("Revisar em ~1 min")).toBeTruthy();
    expect(screen.getByText(/1 cards vencidos \+ 1 questões do módulo/)).toBeTruthy();
    expect(screen.getByText("O que entra na sessão")).toBeTruthy();
    expect(screen.getByTestId("quick-review-tile-cards")).toBeTruthy();
    expect(screen.getByTestId("quick-review-tile-questions")).toBeTruthy();
    expect(screen.getByTestId("quick-review-tile-errors")).toBeTruthy();
    expect(screen.getByTestId("quick-review-tile-answer")).toBeTruthy();
    expect(screen.getByText("Revisar conteúdos é lá")).toBeTruthy();
    expect(screen.getByText(/15–20 variadas · aqui é só Funções/)).toBeTruthy();
    // No ModuleHome catalog stack on this surface.
    expect(screen.queryByText("Aulas do módulo")).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.summaryTitle).toBe("2 itens · ~1 min");
    expect(chrome?.footer?.actionLabel).toBe("Começar");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Ver aulas");
  });

  it("um toque começa; verso só no revelar e gabarito só pós-tentativa", async () => {
    loadMock.mockResolvedValue(readyPackage);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    const view = await renderWithProviders(<QuickReviewSection {...p} />);
    await screen.findByText("Revisar em ~1 min");

    await user.press(screen.getByTestId("quick-review-hero"));
    // Session: card front only, back hidden until explicit reveal.
    expect(await screen.findByText("Qual é a forma geral da função afim?")).toBeTruthy();
    expect(screen.queryByText(/f\(x\) = ax \+ b/)).toBeNull();
    expect(screen.getByText("Item 1 de 2")).toBeTruthy();
    // Flashcard items keep in-flow actions: no fixed bar.
    expect(useUiStore.getState().questionChrome).toBeNull();

    await user.press(screen.getByTestId("quick-review-reveal"));
    expect(await screen.findByText(/f\(x\) = ax \+ b/)).toBeTruthy();
    await user.press(screen.getByTestId("quick-review-grade-good"));
    expect(gradeMock).toHaveBeenCalledWith("c1", "good", expect.any(Number));

    // Question: stem + alternatives, no gabarito/explanation yet.
    expect(await screen.findByText(/Se f\(x\) = 2x \+ 3/)).toBeTruthy();
    expect(screen.getByText("Veio dos seus erros recentes")).toBeTruthy();
    expect(screen.queryByText("Gabarito")).toBeNull();
    expect(screen.queryByText(/Substituindo x por 4/)).toBeNull();

    // Question items pin Responder above the island (chrome /study),
    // short visible label, full accessibility sentence.
    const sessionChrome = useUiStore.getState().questionChrome;
    expect(sessionChrome?.pathname).toBe("/study");
    expect(sessionChrome?.footer?.actionLabel).toBe("Responder");
    expect(sessionChrome?.footer?.accessibilityLabel).toBe("Confirmar resposta");
    expect(sessionChrome?.footer?.secondary?.actionLabel).toBe("Sair");
    expect(sessionChrome?.footer?.secondary?.label).toBe("Encerrar por agora");
    // Named confidence before answering.
    expect(screen.getByText("Chutei")).toBeTruthy();
    expect(screen.getByText("Tenho certeza")).toBeTruthy();
    // Incomplete Responder explains what is missing.
    await act(async () => sessionChrome?.footer?.onPress());
    expect(await screen.findByText("Escolha uma alternativa para responder")).toBeTruthy();
    expect(solveMock).not.toHaveBeenCalled();

    await user.press(screen.getByText("9"));
    expect(screen.queryByText("Escolha uma alternativa para responder")).toBeNull();
    await act(async () => useUiStore.getState().questionChrome?.footer?.onPress());
    expect(solveMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Você marcou A · correta é C/)).toBeTruthy();
    await user.press(screen.getByText("Ver resolução passo a passo"));
    expect(await screen.findByText("Gabarito")).toBeTruthy();
    expect(screen.getByText(/Você marcou A · correta é C/)).toBeTruthy();

    await act(async () => useUiStore.getState().questionChrome?.footer?.onPress());
    expect(await screen.findByText("Checkpoint feito")).toBeTruthy();
    expect(screen.getByText(/1 cards revisados · 1 questões respondidas · 0 certas/)).toBeTruthy();

    // Done bar is armed above the island.
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Voltar ao Estudar");
    await act(async () => view.unmount());
  });

  it("barra não vaza: unmount limpa o chrome", async () => {
    loadMock.mockResolvedValue(readyPackage);
    const view = await renderWithProviders(<QuickReviewSection {...props()} />);
    await screen.findByText("Revisar em ~1 min");
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/study");
    await act(async () => view.unmount());
    expect(useUiStore.getState().questionChrome).toBeNull();
  });

  it("primeira vez: hero da primeira aula, sem parede de zeros, barra Assistir", async () => {
    loadMock.mockResolvedValue(emptyPackage);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const fresh = lessons.map((item) => ({ ...item, completedAt: null, lastOpenedAt: null }));
    const p = props({ lessons: fresh });
    await renderWithProviders(<QuickReviewSection {...p} />);

    expect(await screen.findByText("Comece por Funções")).toBeTruthy();
    expect(screen.getByText("Assista à 1ª aula e a revisão se monta sozinha")).toBeTruthy();
    expect(screen.getByText("Como vai funcionar")).toBeTruthy();
    expect(screen.queryByText(/0 de \d+ aulas/)).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Pronto p/ começar");
    expect(chrome?.footer?.actionLabel).toBe("Assistir");

    await user.press(screen.getByTestId("quick-review-hero"));
    expect(p.onWatchLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }));
  });

  it("em dia: pacote vazio com atividade tem ação real, sem culpa", async () => {
    loadMock.mockResolvedValue(emptyPackage);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<QuickReviewSection {...p} />);

    expect(await screen.findByText("Tudo em dia por aqui")).toBeTruthy();
    expect(screen.queryByText(/atrasado/i)).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Ver aulas");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Praticar o módulo");
    chrome?.footer?.secondary?.onPress();
    expect(p.onPracticeModule).toHaveBeenCalledTimes(1);

    await user.press(screen.getByTestId("quick-review-hero"));
    expect(p.onOpenSubject).toHaveBeenCalledWith("s-math");
  });

  it("erro ao montar: estado com retry, sem beco", async () => {
    loadMock.mockRejectedValueOnce(new Error("db"));
    loadMock.mockResolvedValueOnce(readyPackage);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<QuickReviewSection {...props()} />);

    expect(await screen.findByText("Não deu para montar a revisão")).toBeTruthy();
    await user.press(screen.getByText("Tentar de novo"));
    expect(await screen.findByText("Revisar em ~1 min")).toBeTruthy();
    await waitFor(() => expect(loadMock).toHaveBeenCalledTimes(2));
  });
});
