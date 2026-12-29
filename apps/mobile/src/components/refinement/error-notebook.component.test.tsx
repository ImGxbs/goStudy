/** Caderno de erros A: hero with real due split, compact group
 * rows, group drawer with hidden answer key behind the spoiler,
 * almost-mastering bar armed in the chrome store. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type { Question } from "@study-platform/core";

import { loadRefinementData, type RefinementData } from "../../refinement/refinement-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ErrorNotebookSection } from "./error-notebook";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("../../refinement/refinement-service", () => ({
  loadRefinementData: jest.fn(),
  loadAttemptsByIds: jest.fn(async () => ({})),
}));

jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: jest.fn(async () => null),
  saveResumeStateSoon: jest.fn(),
}));

jest.mock("./ai-tools", () => ({ TutorPanel: () => null }));
jest.mock("../learning/annotation", () => ({ QuestionAnnotationBar: () => null }));
jest.mock("./runners", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text, View } = require("react-native");
  return {
    QuestionRunner: ({ questions }: { questions: { id: string }[] }) => (
      <View testID="errors-runner">
        <Text>{questions.map((question) => question.id).join(",")}</Text>
      </View>
    ),
  };
});
jest.mock("../learning/shared", () => {
  const actual = jest.requireActual("../learning/shared");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return {
    ...actual,
    QuestionMeta: ({ extra }: { extra?: string | null }) => (extra ? <Text>{extra}</Text> : null),
  };
});

const PAST = new Date(Date.now() - 3_600_000).toISOString();
const FUTURE = new Date(Date.now() + 2 * 86_400_000).toISOString();

function question(id: string, subjectId: string): Question {
  return {
    id,
    profileId: "p1",
    subjectId,
    topicId: null,
    type: "multiple_choice",
    prompt: `Enunciado ${id}`,
    explanation: `Explicação ${id}`,
    payload: { options: ["Errada A", `Certa ${id}`], correctIndex: 1 },
  } as unknown as Question;
}

function entry(overrides: Record<string, unknown>) {
  return {
    questionId: "q1",
    subjectId: "mat",
    moduleTopicId: null,
    topicId: null,
    wrongCount: 2,
    correctStreak: 0,
    reason: "error",
    highConfidenceError: false,
    spacedCorrectSessions: 0,
    dueAt: PAST,
    due: true,
    lastWrongAt: PAST,
    ...overrides,
  };
}

function notebookData(): RefinementData {
  const entries = {
    q1: entry({ questionId: "q1", highConfidenceError: true, spacedCorrectSessions: 1 }),
    q2: entry({ questionId: "q2" }),
    q3: entry({ questionId: "q3", due: false, dueAt: FUTURE }),
    q4: entry({ questionId: "q4", subjectId: "por", spacedCorrectSessions: 1 }),
  };
  const state = (item: ReturnType<typeof entry>) => ({
    questionId: item.questionId,
    active: true,
    reason: item.reason,
    highConfidenceError: item.highConfidenceError,
    correctStreak: 0,
    spacedCorrectSessions: item.spacedCorrectSessions,
    stage: 0,
    dueAt: item.dueAt,
    returnIntervalMultiplier: 1,
    returnIntervalDays: 1,
    wrongCount: item.wrongCount,
    gradedCount: 2,
    lastWrongAt: PAST,
    lastAnsweredAt: PAST,
  });
  return {
    profileId: "p1",
    subjects: [
      { id: "mat", name: "Matemática" },
      { id: "por", name: "Português" },
    ],
    topics: [],
    questions: [
      question("q1", "mat"),
      question("q2", "mat"),
      question("q3", "mat"),
      question("q4", "por"),
    ],
    notebookGroups: [
      {
        key: "mat::",
        subjectId: "mat",
        moduleTopicId: null,
        topicId: null,
        entries: [entries.q1, entries.q2, entries.q3],
        dueCount: 2,
        lastWrongAt: PAST,
      },
      {
        key: "por::",
        subjectId: "por",
        moduleTopicId: null,
        topicId: null,
        entries: [entries.q4],
        dueCount: 1,
        lastWrongAt: PAST,
      },
    ],
    notebookCount: 4,
    wrongStates: new Map(Object.values(entries).map((item) => [item.questionId, state(item)])),
    latestAttemptByQuestion: new Map(),
  } as unknown as RefinementData;
}

jest.useFakeTimers();

describe("ErrorNotebookSection (A)", () => {
  beforeEach(() => {
    jest.mocked(loadRefinementData).mockResolvedValue(notebookData());
    useUiStore.setState({ questionChrome: null });
  });

  it("hero shows due split + cap note, rows show real due numbers, bar is armed", async () => {
    await renderWithProviders(<ErrorNotebookSection />);

    expect(await screen.findByText("3 voltaram hoje")).toBeTruthy();
    expect(screen.getByText("Matemática 2 · Português 1")).toBeTruthy();
    expect(screen.getByText("20 por vez, já montada")).toBeTruthy();
    expect(screen.getByText("4 questões")).toBeTruthy();
    expect(screen.getByText("Por grupo")).toBeTruthy();
    expect(screen.getByText("3 questões · 2 voltaram hoje")).toBeTruthy();
    expect(screen.getByText("1 questão · 1 voltou hoje")).toBeTruthy();
    // No duplicated title, no permanent notice.
    expect(screen.queryByText("Caderno de erros")).toBeNull();
    expect(screen.queryByText(/duas vezes seguidas/)).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("2 quase dominando");
    expect(chrome?.footer?.summarySubtitle).toBe("falta 1 acerto espaçado p/ sair");
    expect(chrome?.footer?.actionLabel).toBe("Ver quais");
  });

  it("group drawer hides the answer key until Ver gabarito, dots + confident badge show", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ErrorNotebookSection />);
    await screen.findByText("3 voltaram hoje");

    await user.press(screen.getByTestId("errors-group-mat::"));
    expect(await screen.findByText("Enunciado q1")).toBeTruthy();
    expect(screen.getByText("acertos espaçados: 1")).toBeTruthy();
    expect(screen.getByText("Confiante")).toBeTruthy();
    expect(screen.queryByText("Certa q1")).toBeNull();

    await user.press(screen.getByTestId("errors-show-answer-q1"));
    expect(await screen.findByText(/Certa q1/)).toBeTruthy();
  });

  it("hero session mixes groups in motor order, confident first", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ErrorNotebookSection />);
    await screen.findByText("3 voltaram hoje");

    await user.press(screen.getByTestId("errors-hero"));
    expect(await screen.findByTestId("errors-runner")).toBeTruthy();
    expect(screen.getByText("q1,q2,q4")).toBeTruthy();
    // Bar stands down while the session owns the screen.
    expect(useUiStore.getState().questionChrome?.footer).toBeNull();
  });

  it("almost-mastering drawer redoes those questions directly", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<ErrorNotebookSection />);
    await screen.findByText("3 voltaram hoje");

    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Quase dominando")).toBeTruthy();
    await user.press(screen.getByTestId("errors-almost-repractice"));
    expect(await screen.findByTestId("errors-runner")).toBeTruthy();
    expect(screen.getByText("q1,q4")).toBeTruthy();
  });
});
