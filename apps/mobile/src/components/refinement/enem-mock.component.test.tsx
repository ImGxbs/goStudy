/** ENEM mock Responder questão A+C+B (EXAM mode): selecting
 * auto-saves (no Confirmar gate, no 45 inline chips), Anterior ·
 * Próxima · Finalizar pinned above the island, map sheet,
 * finish sheet naming blanks, pause hides the question, result
 * review cascade with conceptLabel and explicit-tap tutor only. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type { Question, Subject } from "@study-platform/core";

import type { EnemMockRecord } from "../../refinement/refinement2b-logic";
import type { PracticeData } from "../../services/learning-service";
import { answerExamQuestion, examEntries } from "../../services/learning-service";
import { loadEnemMocks } from "../../refinement/refinement2b-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { EnemMockSection } from "./enem-mock";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});
jest.mock("../../refinement/refinement2b-service", () => ({
  abandonEnemMock: jest.fn(async () => undefined),
  activeEnemMock: (mocks: EnemMockRecord[]) =>
    mocks.find((entry) => entry.status === "in_progress") ?? null,
  attachEssayToMock: jest.fn(async () => undefined),
  finishEnemPart: jest.fn(async () => undefined),
  loadEnemMocks: jest.fn(async () => []),
  prepareEnemMock: jest.fn(async () => null),
  startEnemDay2: jest.fn(async () => undefined),
  subjectAreaMap: () => new Map(),
}));
jest.mock("../../refinement/ai-tools-service", () => ({
  listEssays: jest.fn(async () => []),
  loadAiCacheEntries: jest.fn(async () => ({})),
}));
jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: jest.fn(async () => null),
  saveResumeStateSoon: jest.fn(),
}));
jest.mock("../../services/learning-service", () => ({
  answerExamQuestion: jest.fn(async () => ({ id: "at-new" })),
  examEntries: jest.fn(async () => []),
}));
jest.mock("../learning/annotation", () => ({ QuestionAnnotationBar: () => null }));
jest.mock("./read-aloud", () => ({
  QuestionReadAloud: () => null,
  ReadAloudButton: () => null,
}));
jest.mock("./ai-tools", () => ({
  TutorPanel: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text: MockText } = require("../app-text");
    return <MockText>Tutor sob toque explícito</MockText>;
  },
}));
jest.mock("./enem-sisu-home", () => ({
  EnemSisuHome: (props: {
    onContinueActive: () => void;
    onOpenResult: (record: EnemMockRecord) => void;
    latest: EnemMockRecord | null;
  }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pressable: MockPressable } = require("react-native");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text: MockText } = require("../app-text");
    return (
      <>
        <MockPressable testID="mock-continue" onPress={props.onContinueActive}>
          <MockText>Continuar mock</MockText>
        </MockPressable>
        <MockPressable
          testID="mock-result"
          onPress={() => props.latest && props.onOpenResult(props.latest)}
        >
          <MockText>Abrir resultado</MockText>
        </MockPressable>
      </>
    );
  },
}));

jest.useFakeTimers();

const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

const subjects = [
  {
    ...base,
    id: "math",
    name: "Matemática",
    categoryId: null,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
  },
] as unknown as Subject[];

function question(id: string): Question {
  return {
    ...base,
    id,
    subjectId: "math",
    topicId: null,
    type: "multiple_choice",
    prompt: `Questão ${id}?`,
    difficulty: "medium",
    explanation: null,
    payload: { options: ["A", "B"], correctIndex: 0 },
  } as unknown as Question;
}

function record(patch: Partial<EnemMockRecord> = {}): EnemMockRecord {
  return {
    id: "mock-1",
    kind: "quick",
    structure: "single",
    status: "in_progress",
    examIds: { day1: null, day2: null, single: "exam-1" },
    questionIds: { day1: [], day2: [], single: ["q1", "q2"] },
    areaByQuestionId: { q1: "matematica", q2: "matematica" },
    coverage: [{ area: "matematica", have: 2, target: 45, partial: true }],
    partial: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    essaySubmissionId: null,
    essayScore: null,
    result: null,
    ...patch,
  };
}

const entry = (q: Question, attempt: unknown = null, index = 0) => ({
  examQuestion: {
    ...base,
    id: `slot-${q.id}`,
    examId: "exam-1",
    questionId: q.id,
    sortOrder: index,
    attemptId: null,
    questionSnapshot: q,
  },
  question: q,
  attempt,
});

function data(): PracticeData {
  return {
    profileId: "p1",
    subjects,
    topics: [],
    questions: [question("q1"), question("q2")],
    questionLists: [],
    questionListItems: [],
    exams: [],
    flashcards: [],
    stats: {} as PracticeData["stats"],
    mostMissed: [],
    accuracyBySubject: [],
    attempts: [],
    tags: [],
    tagAssignments: [],
  };
}

async function renderSection() {
  return renderWithProviders(
    <GlassSheetHostProvider>
      <EnemMockSection data={data()} onChanged={jest.fn()} onOpenEssay={jest.fn()} />
    </GlassSheetHostProvider>,
  );
}

describe("EnemMockSection (EXAM A+C+B)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ questionChrome: null, nowBar: null });
  });

  it("auto-saves on select, free navigation bar, map + finish sheets, pause hides", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    (loadEnemMocks as jest.Mock).mockResolvedValue([record()]);
    (examEntries as jest.Mock).mockResolvedValue([
      entry(question("q1"), null, 0),
      entry(question("q2"), null, 1),
    ]);
    await renderSection();
    await user.press(screen.getByTestId("mock-continue"));
    expect(screen.getByText("Questão 1 de 2")).toBeTruthy();
    // No Confirmar gate, no inline chip wall.
    expect(screen.queryByText("Confirmar resposta")).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Próxima");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Anterior");
    expect(chrome?.footer?.tertiary).toBeUndefined();
    expect(screen.getByTestId("session-finish")).toBeTruthy();
    expect(chrome?.footer?.summaryTitle).toBeUndefined();
    // Selecting auto-saves immediately, no feedback during.
    await user.press(screen.getByTestId("question-option-1"));
    expect(answerExamQuestion).toHaveBeenCalledWith(
      "exam-1",
      expect.objectContaining({ id: "q1" }),
      expect.objectContaining({ type: "multiple_choice", selectedIndex: 1 }),
    );
    expect(screen.getByText(/Salvo automaticamente/)).toBeTruthy();
    expect(screen.queryByText(/Você marcou/)).toBeNull();
    // Map sheet jump preserves the selection.
    await user.press(screen.getByTestId("session-navigator"));
    expect(screen.getByTestId("exam-map-cell-0")).toBeTruthy();
    await user.press(screen.getByTestId("exam-map-cell-1"));
    expect(screen.getByText("Questão 2 de 2")).toBeTruthy();
    // Finish sheet names the blank.
    await act(async () => {
      expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Revisar e finalizar");
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(screen.getByText("1 em branco: 2")).toBeTruthy();
    await user.press(screen.getByText("Continuar respondendo"));
    // Pause hides the question; resume brings it back.
    await user.press(screen.getByText("Pausar"));
    expect(screen.getByTestId("paused-session")).toBeTruthy();
    expect(screen.queryByTestId("question-option-0")).toBeNull();
    await user.press(screen.getByText("Continuar a prova"));
    expect(screen.queryByTestId("paused-session")).toBeNull();
    expect(screen.getByText("Questão 2 de 2")).toBeTruthy();
    expect(screen.getByTestId("question-option-0")).toBeTruthy();
  });

  it("result review: cascade + concept, tutor explicit-tap only", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const finished = record({
      status: "finished",
      finishedAt: new Date().toISOString(),
      result: {
        areas: [{ area: "matematica", correct: 0, total: 1, estimate: 500, low: 480, high: 520 }],
        overall: 500,
        overallLow: 480,
        overallHigh: 520,
        essayScore: null,
        overallWithEssay: null,
      },
    });
    (loadEnemMocks as jest.Mock).mockResolvedValue([finished]);
    (examEntries as jest.Mock).mockResolvedValue([
      entry(
        question("q1"),
        {
          ...base,
          id: "at1",
          questionId: "q1",
          isCorrect: false,
          score: 0,
          answer: { type: "multiple_choice", selectedIndex: 1 },
        },
        0,
      ),
    ]);
    await renderSection();
    await user.press(screen.getByTestId("mock-result"));
    expect(await screen.findByText("Você marcou B · correta é A")).toBeTruthy();
    expect(screen.getByText(/Conceito p\/ rever: Matemática · Matemática/)).toBeTruthy();
    // Short first; step-by-step (tutor) only after the tap.
    expect(screen.queryByText("Tutor sob toque explícito")).toBeNull();
    await user.press(screen.getByText("Ver resolução passo a passo"));
    expect(screen.getByText("Tutor sob toque explícito")).toBeTruthy();
  });
});
