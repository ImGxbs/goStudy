/** Primeira vitória B · Vitória em uma tela: concept-hero,
 * question "1 de 3" + dots with the answer hidden pre-attempt,
 * reserve after a miss, one-screen victory with the week fused
 * into the hero, Manhã/Noite segmented updating the exact
 * reminder preview, and the fixed Explorar / Ativar lembrete
 * bar (focus-owned chrome, pathname /first-win). */
import { screen, userEvent } from "@testing-library/react-native";

import { packForTrack, type FirstWinState } from "../../first-win/first-win-logic";
import {
  activateFirstWinReminder,
  chooseFirstWinIntention,
  ensureFirstWinSeeded,
  loadFirstWinQuestions,
} from "../../first-win/first-win-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { FirstWinSession } from "./first-win-session";

jest.useFakeTimers();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  };
  (globalThis as Record<string, unknown>).__firstWinRouter = router;
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/first-win",
    useRouter: () => router,
    useLocalSearchParams: () => ({}),
    Link: () => null,
  };
});

// Service layer (DB/notifications) is out of scope; the reminder
// plan mirrors the real presets (wake 7h30, after-dinner 19h30).
jest.mock("../../first-win/first-win-service", () => ({
  activateFirstWinReminder: jest.fn(async () => "granted"),
  chooseFirstWinIntention: jest.fn(async () => null),
  ensureFirstWinSeeded: jest.fn(async () => null),
  loadFirstWinQuestions: jest.fn(async () => []),
  reminderPlanFor: jest.fn((intentionId: string) => ({
    dateKey: "2026-12-30",
    hour: intentionId === "wake" ? 7 : 19,
    minute: 30,
  })),
  todayKey: jest.fn(() => "2026-12-29"),
  updateFirstWin: jest.fn(async () => null),
}));
jest.mock("../../refinement/refinement2c-service", () => ({
  loadOnboardingState: jest.fn(async () => null),
}));
jest.mock("../../services/learning-service", () => ({
  solveQuestion: jest.fn(async () => ({ isCorrect: true })),
}));

const router = () =>
  (globalThis as unknown as Record<string, { replace: jest.Mock }>).__firstWinRouter as {
    replace: jest.Mock;
  };

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ questionChrome: null });
  (ensureFirstWinSeeded as jest.Mock).mockResolvedValue(null);
  (loadFirstWinQuestions as jest.Mock).mockResolvedValue([]);
  (activateFirstWinReminder as jest.Mock).mockResolvedValue("granted");
});

afterEach(() => {
  useUiStore.setState({ questionChrome: null });
});

describe("Primeira vitória B preview flow", () => {
  it("concept-hero -> 1 de 3 sem gabarito -> reserva -> vitória em uma tela com segmented", async () => {
    const pack = packForTrack("enem");
    if (!pack) throw new Error("enem starter pack missing");
    const user = userEvent.setup();
    await renderWithProviders(<FirstWinSession preview />);

    // Concept-hero: title once in the shell, concept title in the
    // hero, example fused, trap as a quiet line, a-seguir tile,
    // Explorar quiet at the top, CTA pinned in the fixed bar.
    expect(await screen.findByText(pack.conceptTitle["pt-BR"])).toBeOnTheScreen();
    expect(screen.getByText("Conceito de hoje")).toBeOnTheScreen();
    expect(screen.getByText(/Exemplo resolvido/)).toBeOnTheScreen();
    expect(screen.getByText(/Armadilha:/)).toBeOnTheScreen();
    expect(screen.getByText("3 questões fáceis de aquecimento")).toBeOnTheScreen();
    expect(screen.getByTestId("first-win-explore")).toBeOnTheScreen();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/first-win");
    expect(chrome?.footer?.label).toBe("Aquecer com 3 questões");

    await user.press(screen.getByText("Aquecer com 3 questões"));

    // Question: only "1 de 3" + dots; Responder pinned and
    // incomplete-explainable until a choice; nothing reveals.
    expect(await screen.findByText("1 de 3")).toBeOnTheScreen();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Escolha uma alternativa para responder")).toBeOnTheScreen();
    expect(screen.queryByText(/A multiplicação vem primeiro/)).not.toBeOnTheScreen();
    const q1 = pack.questions[0];
    if (!q1) throw new Error("starter question missing");
    await user.press(screen.getByTestId(`first-win-option-${q1.correctIndex}`));
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
    expect(screen.queryByText(/A multiplicação vem primeiro/)).not.toBeOnTheScreen();
    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Isso aí!")).toBeOnTheScreen();
    expect(screen.getByText(/A multiplicação vem primeiro/)).toBeOnTheScreen();
    await user.press(screen.getByText("Continuar"));

    // Question 2 wrong: explanation after, similar reserve offered.
    expect(await screen.findByText("2 de 3")).toBeOnTheScreen();
    const q2 = pack.questions[1];
    if (!q2) throw new Error("starter question missing");
    const wrongIndex = q2.correctIndex === 0 ? 1 : 0;
    await user.press(screen.getByTestId(`first-win-option-${wrongIndex}`));
    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Quase — olha o porquê")).toBeOnTheScreen();
    await user.press(screen.getByText("Tentar uma parecida"));
    expect(await screen.findByText("Questão parecida, para fixar")).toBeOnTheScreen();
    await user.press(screen.getByTestId("first-win-option-0"));
    await user.press(screen.getByText("Responder"));
    await user.press(await screen.findByText("Continuar"));

    // Question 3 correct, then the one-screen victory.
    expect(await screen.findByText("3 de 3")).toBeOnTheScreen();
    const q3 = pack.questions[2];
    if (!q3) throw new Error("starter question missing");
    await user.press(screen.getByTestId(`first-win-option-${q3.correctIndex}`));
    await user.press(screen.getByText("Responder"));
    await user.press(await screen.findByText("Continuar"));

    expect(await screen.findByText("Vitória!")).toBeOnTheScreen();
    expect(screen.getByText("2 de 3 no aquecimento")).toBeOnTheScreen();
    expect(screen.getByText("primeiro dia feito")).toBeOnTheScreen();
    expect(screen.getByText("Semana")).toBeOnTheScreen();
    expect(screen.getByText("Amanhã já está decidido")).toBeOnTheScreen();
    // Nothing pre-chosen: hint instead of a preview, no segment checked.
    expect(screen.getByText("Escolha um momento para ver o lembrete exato.")).toBeOnTheScreen();
    expect(screen.getByTestId("first-win-segment-morning")).not.toBeChecked();
    expect(screen.getByTestId("first-win-segment-night")).not.toBeChecked();
    // Preview never activates: the fixed bar finishes instead.
    expect(useUiStore.getState().questionChrome?.footer?.label).toBe("Ir para o início");
    expect(activateFirstWinReminder).not.toHaveBeenCalled();

    // Segmented updates the exact preview on switch.
    await user.press(screen.getByTestId("first-win-segment-morning"));
    expect(screen.getByTestId("first-win-segment-morning")).toBeChecked();
    expect(await screen.findByText(/Amanhã, 07:30/)).toBeOnTheScreen();
    await user.press(screen.getByTestId("first-win-segment-night"));
    expect(screen.getByTestId("first-win-segment-night")).toBeChecked();
    expect(await screen.findByText(/Amanhã, 19:30/)).toBeOnTheScreen();
    expect(chooseFirstWinIntention).not.toHaveBeenCalled();
  });
});

describe("Primeira vitória B fixed bar (real won state)", () => {
  it("Explorar / Ativar lembrete: activate disabled until a moment, preview exact, then finish", async () => {
    const won: FirstWinState = {
      version: 1,
      status: "won",
      trackId: "enem",
      packId: "mat-operacoes",
      chosenAt: "2026-12-29T12:00:00.000Z",
      chosenDateKey: "2026-12-29",
      step: "victory",
      answered: [true, true, false],
      reserveAnswered: [],
      questionIds: [],
      flashcardIds: [],
      tomorrowLesson: {
        lessonId: "l1",
        title: "Porcentagem na prática",
        subjectName: "Matemática",
        moduleName: "Matemática básica",
      },
      intentionId: null,
      reminder: null,
      wonAt: "2026-12-29T12:05:00.000Z",
      funnel: [],
    };
    (ensureFirstWinSeeded as jest.Mock).mockResolvedValue(won);
    const user = userEvent.setup();
    await renderWithProviders(<FirstWinSession preview={false} />);

    expect(await screen.findByText("Vitória!")).toBeOnTheScreen();
    expect(screen.getByText("Porcentagem na prática")).toBeOnTheScreen();
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(footer?.label).toBe("Ativar lembrete");
    expect(footer?.disabled).toBe(true);
    expect(footer?.secondary?.actionLabel).toBe("Explorar");
    expect(screen.getByTestId("first-win-footer-explore")).toBeOnTheScreen();
    expect(screen.getByTestId("answer-pill")).toBeDisabled();

    await user.press(screen.getByTestId("first-win-segment-morning"));
    expect(chooseFirstWinIntention).toHaveBeenCalledWith("wake");
    expect(await screen.findByText(/Amanhã, 07:30/)).toBeOnTheScreen();
    // The preview tile is one TalkBack stop with the exact copy.
    expect(screen.getByLabelText(/Sua próxima aula: Porcentagem na prática/)).toBeOnTheScreen();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();

    await user.press(screen.getByText("Ativar lembrete"));
    expect(activateFirstWinReminder).toHaveBeenCalledWith(
      expect.objectContaining({ hour: 7, minute: 30, lessonTitle: "Porcentagem na prática" }),
      expect.any(String),
    );
    expect(await screen.findByText(/Lembrete ativado para/)).toBeOnTheScreen();
    expect(useUiStore.getState().questionChrome?.footer?.label).toBe("Ir para o início");

    await user.press(screen.getByTestId("first-win-footer-explore"));
    expect(router().replace).toHaveBeenCalledWith("/");
  });
});
