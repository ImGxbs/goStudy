import { fireEvent, screen, userEvent } from "@testing-library/react-native";

import type { PerformanceData } from "../../services/performance-service";
import { renderWithProviders } from "../../test-utils/render";
import { PerformanceSection } from "./performance-section";

jest.useFakeTimers();

const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const React = jest.requireActual("react") as typeof import("react");
    React.useEffect(effect, [effect]);
  },
  useRouter: () => ({
    navigate: mockNavigate,
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
}));

function group(key: string, name: string, answered: number, correct: number) {
  return {
    key,
    name,
    answered,
    graded: answered,
    correct,
    accuracy: answered > 0 ? correct / answered : null,
    averageScore: answered > 0 ? correct / answered : null,
    lastAnsweredAt: "2026-12-26T12:00:00.000Z",
  };
}

function performance(overrides: Partial<PerformanceData> = {}): PerformanceData {
  const period = {
    days: 30 as const,
    overall: group("all", "all", 41, 29),
    trend: 0.06,
    bySubject: [group("port", "Português", 20, 18), group("mat", "Matemática", 18, 8)],
    byModule: [
      { ...group("mod-funcoes", "Funções", 18, 8), subjectId: "mat", subjectName: "Matemática" },
      {
        ...group("mod-prob", "Probabilidade", 3, 0),
        subjectId: "mat",
        subjectName: "Matemática",
      },
    ],
    byOrigin: [group("FUVEST", "FUVEST", 10, 6)],
    byDifficulty: [group("hard", "hard", 10, 4)],
    weakSubjects: [
      {
        key: "mat",
        kind: "subject" as const,
        name: "Matemática",
        answered: 18,
        accuracy: 0.44,
        score: 1.5,
        improvement: -0.06,
        lowEvidence: false,
      },
    ],
    examTrend: { finished: 2, averageScore: 0.68, bestScore: 0.75, trend: 0.05, history: [] },
    retention: { reviews: 50, retention: 0.86, againRate: 0.1 },
    weakModules: [
      {
        key: "mod-funcoes",
        kind: "module" as const,
        name: "Funções",
        subjectName: "Matemática",
        subjectId: "mat",
        answered: 18,
        accuracy: 0.42,
        score: 2,
        improvement: -0.06,
        lowEvidence: false,
      },
    ],
  };
  return {
    hasAnyData: true,
    overall: period.overall,
    bySubject: period.bySubject,
    byModule: period.byModule,
    byOrigin: period.byOrigin,
    byDifficulty: period.byDifficulty,
    weakSubjects: period.weakSubjects,
    weakModules: period.weakModules,
    periods: { 7: { ...period, days: 7 }, 30: period, 90: { ...period, days: 90 } },
    evolution: { 7: [], 30: [], 90: [] },
    examTrend: { finished: 2, averageScore: 0.68, bestScore: 0.75, trend: 0.05, history: [] },
    retention: { reviews: 50, retention: 0.86, againRate: 0.1 },
    dueFlashcards: 12,
    plannedVsStudiedWeek: [],
    moduleProgress: [
      {
        moduleId: "mod-funcoes",
        moduleName: "Funções",
        subjectId: "mat",
        subjectName: "Matemática",
        lessonsTotal: 8,
        lessonsCompleted: 6,
        answered: 18,
        accuracy: 0.42,
      },
      {
        moduleId: "mod-geo",
        moduleName: "Geometria",
        subjectId: "mat",
        subjectName: "Matemática",
        lessonsTotal: 5,
        lessonsCompleted: 0,
        answered: 0,
        accuracy: null,
      },
    ],
    xp: {
      total: 640,
      fromAnswers: 300,
      fromLessons: 100,
      fromReviews: 50,
      fromSessions: 40,
      fromExams: 100,
      fromDaily: 50,
    },
    level: { level: 7, xp: 640, xpInLevel: 220, xpForNextLevel: 700, progress: 0.31 },
    streak: { current: 6, longest: 9, activeToday: true, freezesUsed: 0 },
    freezeAvailable: true,
    retentionSummary: { weekly: { todayIsRest: false } },
    achievementStates: [
      { id: "first-question", unlocked: true, progress: 1, target: 1, unlockedAt: "2026-12-21" },
      { id: "questions-100", unlocked: false, progress: 90, target: 100, unlockedAt: null },
    ],
    newlyUnlocked: [],
    ...overrides,
  } as unknown as PerformanceData;
}

describe("Desempenho A+ summary", () => {
  it("hero with trend + reading, weak action, 2x2 destinations; ranking keeps low evidence out", async () => {
    mockNavigate.mockClear();
    await renderWithProviders(<PerformanceSection data={performance()} />);

    expect(screen.getByText(/70,7% de acertos/)).toBeOnTheScreen();
    expect(screen.getByText(/\+6 p\.p\. · você está melhorando/)).toBeOnTheScreen();
    expect(screen.getByText(/Português puxa pra cima; Matemática segura/)).toBeOnTheScreen();
    expect(screen.getByText("Funções · 42%")).toBeOnTheScreen();
    expect(screen.getByText("Estou melhorando?")).toBeOnTheScreen();
    expect(screen.getByText("Matérias e módulos")).toBeOnTheScreen();
    expect(screen.getByText("O que já conquistei?")).toBeOnTheScreen();
    expect(screen.getByText("Estou lembrando?")).toBeOnTheScreen();
    expect(screen.getByText(/1 de 2 módulos começados/)).toBeOnTheScreen();
    expect(screen.getByText(/86% lembrados/)).toBeOnTheScreen();

    fireEvent.press(screen.getByRole("button", { name: "Treinar 5" }));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({
          section: "fixation",
          moduleSubjectId: "mat",
          moduleTopicId: "mod-funcoes",
          count: "5",
        }),
      }),
    );

    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Ver ranking" }));
    expect(screen.getByText("Onde erro mais")).toBeOnTheScreen();
    expect(screen.getByText(/Progresso › Desempenho › Onde erro mais/)).toBeOnTheScreen();
    expect(screen.getByText("Ainda sem evidência")).toBeOnTheScreen();
    expect(screen.getByText(/Probabilidade: só 3 questões/)).toBeOnTheScreen();

    await user.press(screen.getByRole("button", { name: "Desempenho" }));
    expect(screen.getByText("Estou melhorando?")).toBeOnTheScreen();
  });

  it("controlled achievements destination lands straight on the grid, back reports summary", async () => {
    const onDestinationChange = jest.fn();
    await renderWithProviders(
      <PerformanceSection
        data={performance()}
        destination="achievements"
        onDestinationChange={onDestinationChange}
      />,
    );

    // No summary hop: the achievements page itself, grid first.
    expect(screen.getByText("O que já conquistei?")).toBeOnTheScreen();
    expect(screen.getByText("Conquistas")).toBeOnTheScreen();
    expect(screen.getByText("Primeira questão")).toBeOnTheScreen();
    expect(screen.queryByText("Estou melhorando?")).toBeNull();
    const texts = screen
      .getAllByText(/^(Conquistas|Nível 7)$/)
      .map((node) => node.props.children as string);
    expect(texts[0]).toBe("Conquistas");

    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Desempenho" }));
    expect(onDestinationChange).toHaveBeenCalledWith(null);
  });

  it("no data: honest empty hero and destinations, never an invented %", async () => {
    const emptyPeriod = {
      days: 30 as const,
      overall: group("all", "all", 0, 0),
      trend: null,
      bySubject: [],
      byModule: [],
      byOrigin: [],
      byDifficulty: [],
      weakSubjects: [],
      weakModules: [],
      examTrend: { finished: 0, averageScore: null, bestScore: null, trend: null, history: [] },
      retention: { reviews: 0, retention: null, againRate: null },
    };
    await renderWithProviders(
      <PerformanceSection
        data={performance({
          hasAnyData: false,
          periods: {
            7: { ...emptyPeriod, days: 7 },
            30: emptyPeriod,
            90: { ...emptyPeriod, days: 90 },
          } as PerformanceData["periods"],
          examTrend: { finished: 0, averageScore: null, bestScore: null, trend: null, history: [] },
          retention: { reviews: 0, retention: null, againRate: null },
          dueFlashcards: 0,
          moduleProgress: [],
          achievementStates: [
            {
              id: "first-question",
              unlocked: false,
              progress: 0,
              target: 1,
              unlockedAt: null,
            },
          ] as PerformanceData["achievementStates"],
        })}
      />,
    );

    expect(screen.getByText("Ainda sem precisão")).toBeOnTheScreen();
    expect(screen.getByText(/acha seu ponto fraco sozinho/)).toBeOnTheScreen();
    expect(screen.getByText(/sem prova feita ainda/)).toBeOnTheScreen();
    expect(screen.getByText(/nenhum flashcard ainda/)).toBeOnTheScreen();
    expect(screen.queryByText(/% de acertos/)).toBeNull();
  });
});
