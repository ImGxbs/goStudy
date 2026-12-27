import { fireEvent, screen, userEvent } from "@testing-library/react-native";

import type { PerformanceData } from "../../services/performance-service";
import { renderWithProviders } from "../../test-utils/render";
import { ProgressAcHub } from "./progress-ac-hub";

// Press/entrance animations use real timers otherwise and leak
// past teardown (same guard as performance-section tests).
jest.useFakeTimers();

const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({
    navigate: mockNavigate,
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
}));

function performance(overrides: Partial<PerformanceData>): PerformanceData {
  const days = Array.from({ length: 7 }, (_, index) => ({
    dateKey: `2026-12-${21 + index}`,
    weekday: (index + 1) % 7,
    active: index < 4,
    isToday: index === 3,
    isFuture: index > 3,
    isRest: index === 6,
    isMarkedRest: false,
  }));
  return {
    weakSubjects: [],
    weakModules: [
      {
        key: "mod-funcoes",
        kind: "module",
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
    dueFlashcards: 12,
    dailyDoneToday: false,
    hasAnyData: true,
    answeredToday: 0,
    xp: { total: 640 },
    streak: { current: 6, longest: 6, activeToday: true, freezesUsed: 0 },
    level: { level: 7, xp: 640, xpInLevel: 220, xpForNextLevel: 700, progress: 0.31 },
    achievementStates: [
      { id: "first-question", unlocked: true, progress: 1, target: 1, unlockedAt: "2026-12-21" },
      { id: "questions-100", unlocked: false, progress: 90, target: 100, unlockedAt: null },
    ],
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
    retentionSummary: {
      weekly: {
        days,
        activeDays: 4,
        targetDays: 5,
        fraction: 0.8,
        targetMet: false,
        todayPlanKept: true,
      },
    },
    ...overrides,
  } as unknown as PerformanceData;
}

describe("Progresso A+C hub", () => {
  it("weak hero with queue, week, level/achievements and milestone; tap trains 5 restricted", async () => {
    mockNavigate.mockClear();
    const onOpenPerformance = jest.fn();
    const onOpenAchievements = jest.fn();
    await renderWithProviders(
      <ProgressAcHub
        performance={performance({})}
        onOpenPerformance={onOpenPerformance}
        onOpenAchievements={onOpenAchievements}
      />,
    );

    expect(screen.getByTestId("progress-hero-weak")).toBeOnTheScreen();
    expect(screen.getByText(/Funções: 42% de acertos/)).toBeOnTheScreen();
    expect(screen.getByText(/depois: revisar 12 flashcards vencidos/)).toBeOnTheScreen();
    expect(screen.getByText("Esta semana")).toBeOnTheScreen();
    expect(screen.getByText(/6 dias seguidos/)).toBeOnTheScreen();
    expect(screen.getByText("Nível 7")).toBeOnTheScreen();
    expect(screen.getByText(/próxima: 100 questões/)).toBeOnTheScreen();
    expect(screen.getByText(/Funções quase lá: faltam 2 aulas/)).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId("progress-hero-weak"));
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

    // Conquistas lands straight on the achievements page, not
    // the Desempenho summary (Gabriel, 2026-12-27).
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(screen.getByRole("button", { name: /Conquistas/ }));
    expect(onOpenAchievements).toHaveBeenCalledTimes(1);
    expect(onOpenPerformance).not.toHaveBeenCalled();
  });

  it("no evidence yet: daily hero, never an invented weakness", async () => {
    await renderWithProviders(
      <ProgressAcHub
        performance={performance({
          weakModules: [],
          dueFlashcards: 0,
          hasAnyData: false,
          xp: { total: 0 } as PerformanceData["xp"],
          streak: { current: 0, longest: 0, activeToday: false, freezesUsed: 0 },
          level: { level: 1, xp: 0, xpInLevel: 0, xpForNextLevel: 100, progress: 0 },
        })}
        onOpenPerformance={jest.fn()}
        onOpenAchievements={jest.fn()}
      />,
    );

    expect(screen.getByTestId("progress-hero-daily")).toBeOnTheScreen();
    expect(screen.getByText("Responder as 5 do dia")).toBeOnTheScreen();
    expect(screen.getByText(/acha seu ponto fraco sozinho/)).toBeOnTheScreen();
    expect(screen.queryByTestId("progress-hero-weak")).toBeNull();
  });
});
