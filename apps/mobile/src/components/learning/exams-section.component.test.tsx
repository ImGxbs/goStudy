/** Simulados B + Responder questão A+C+B (EXAM mode): evolution
 * hero + bars, continue line, grade, weak rows, summarized
 * history, auto-save free-navigation session (Anterior · Próxima
 * · Finalizar, map sheet, finish sheet naming blanks, essay key
 * hidden), review cascade, honest short pool in a sheet (no
 * Alert), unseen-first quick start, first time. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type { Exam, Question, Subject } from "@study-platform/core";

import type { PracticeData } from "../../services/learning-service";
import {
  answerExamQuestion,
  examEntries,
  startExamWithQuestions,
} from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { ExamsSection } from "./exams-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});
jest.mock("../../services/learning-service", () => ({
  abandonExamById: jest.fn(async () => undefined),
  answerExamQuestion: jest.fn(async () => undefined),
  deleteExamById: jest.fn(async () => undefined),
  examEntries: jest.fn(async () => []),
  finishExamById: jest.fn(async () => undefined),
  startExamWithQuestions: jest.fn(async () => undefined),
}));
jest.mock("../../practice/question-exposure-service", () => ({
  loadQuestionExposureState: jest.fn(async () => ({ v: 1, entries: {} })),
  recordShownQuestions: jest.fn(async () => null),
}));
jest.mock("./annotation", () => ({ QuestionAnnotationBar: () => null }));
jest.mock("../refinement/read-aloud", () => ({
  QuestionReadAloud: () => null,
  ReadAloudButton: () => null,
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
  {
    ...base,
    id: "hist",
    name: "História",
    categoryId: null,
    colorToken: null,
    icon: null,
    sortOrder: 1,
    archivedAt: null,
    isFavorite: false,
  },
] as unknown as Subject[];

function question(
  id: string,
  subjectId = "math",
  type: "multiple_choice" | "essay" = "multiple_choice",
): Question {
  return {
    ...base,
    id,
    subjectId,
    topicId: null,
    type,
    prompt: `Questão ${id}?`,
    difficulty: "medium",
    explanation: null,
    payload:
      type === "essay"
        ? { expectedAnswer: "Resposta esperada secreta" }
        : { options: ["A", "B"], correctIndex: 0 },
  } as unknown as Question;
}

function exam(patch: Partial<Exam> & { id: string }): Exam {
  return {
    ...base,
    name: patch.id,
    config: {
      subjectIds: [],
      topicIds: [],
      difficulties: [],
      types: [],
      questionListId: null,
      count: 20,
      timeLimitSeconds: 2400,
      shuffle: true,
    },
    status: "finished",
    startedAt: "2026-12-20T10:00:00.000Z",
    finishedAt: "2026-12-20T10:30:00.000Z",
    timeLimitSeconds: 2400,
    totalQuestions: 20,
    correctCount: 12,
    score: 0.6,
    ...patch,
  } as Exam;
}

const finishedA = exam({
  id: "a",
  name: "Misto · 20 questões",
  score: 0.6,
  finishedAt: "2026-12-21T10:30:00.000Z",
});
const finishedB = exam({
  id: "b",
  name: "Misto · 20 questões",
  score: 0.75,
  correctCount: 15,
  finishedAt: "2026-12-23T10:30:00.000Z",
});
const open = exam({
  id: "open",
  name: "Misto · 20 questões",
  status: "in_progress",
  score: null,
  correctCount: null,
  finishedAt: null,
  startedAt: new Date(Date.now() - 22 * 60_000).toISOString(),
});

function data(patch: Partial<PracticeData> = {}): PracticeData {
  return {
    profileId: "p1",
    subjects,
    topics: [],
    questions: Array.from({ length: 12 }, (_, i) => question(`q${i + 1}`, i < 3 ? "math" : "hist")),
    questionLists: [],
    questionListItems: [],
    exams: [open, finishedB, finishedA],
    flashcards: [],
    stats: {} as PracticeData["stats"],
    mostMissed: [],
    accuracyBySubject: [
      { subjectId: "math", answered: 25, graded: 25, correct: 13, accuracy: 0.52 },
    ] as PracticeData["accuracyBySubject"],
    attempts: [],
    tags: [],
    tagAssignments: [],
    ...patch,
  };
}

const entry = (q: Question, attempt: unknown = null, index = 0) => ({
  examQuestion: {
    ...base,
    id: `slot-${q.id}`,
    examId: "open",
    questionId: q.id,
    sortOrder: index,
    attemptId: null,
    questionSnapshot: q,
  },
  question: q,
  attempt,
});

async function renderSection(patch: Partial<PracticeData> = {}) {
  return renderWithProviders(
    <GlassSheetHostProvider>
      <ExamsSection data={data(patch)} run={jest.fn(async () => true)} onChanged={jest.fn()} />
    </GlassSheetHostProvider>,
  );
}

describe("ExamsSection (B)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (examEntries as jest.Mock).mockResolvedValue([]);
    useUiStore.setState({ questionChrome: null });
  });

  it("evolution hero, bars, continue line, grade, weak, history; no duplicated title", async () => {
    await renderSection();
    expect(screen.getByText(/Média 67,5% · último 75%/)).toBeTruthy();
    expect(screen.getByText(/Subiu 15 pontos/)).toBeTruthy();
    expect(screen.getByTestId("exams-bar-a")).toBeTruthy();
    expect(screen.getByTestId("exams-bar-b")).toBeTruthy();
    expect(screen.getByText("Continuar o aberto")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-repeat")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-reinforce")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-quick")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-mine")).toBeTruthy();
    expect(screen.getByTestId("exams-weak-math")).toBeTruthy();
    expect(screen.queryByText("Simulados")).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.actionLabel).toBe("Continuar");
  });

  it("first time teaches the rhythm and starts in 1 tap", async () => {
    await renderSection({ exams: [], accuracyBySubject: [] });
    expect(screen.getByText("Comece e veja sua evolução")).toBeTruthy();
    expect(screen.getByText("Nota só no fim, sem gabarito no meio")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-quick")).toBeTruthy();
    expect(screen.getByTestId("exams-tile-mixed")).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Começar");
  });

  it("quick start draws unseen first and names automatically", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const created = { exam: open, questions: [] };
    (startExamWithQuestions as jest.Mock).mockResolvedValue(created);
    (examEntries as jest.Mock).mockResolvedValue([entry(question("q4"), null, 0)]);
    await renderSection({
      exams: [finishedB],
      attempts: [
        { ...base, id: "at1", questionId: "q1", createdAt: "2026-12-28T10:00:00.000Z" },
        { ...base, id: "at2", questionId: "q2", createdAt: "2026-12-28T11:00:00.000Z" },
      ] as unknown as PracticeData["attempts"],
    });
    await user.press(screen.getByTestId("exams-tile-quick"));
    expect(startExamWithQuestions).toHaveBeenCalledTimes(1);
    const input = (startExamWithQuestions as jest.Mock).mock.calls[0][0];
    expect(input.name).toBe("Misto · 10 questões");
    expect(input.questionIds).toHaveLength(10);
    expect(input.questionIds).not.toContain("q1");
    expect(input.questionIds).not.toContain("q2");
  });

  it("short pool is said before starting, never delivered silently", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    (startExamWithQuestions as jest.Mock).mockResolvedValue({ exam: open, questions: [] });
    (examEntries as jest.Mock).mockResolvedValue([entry(question("q1"), null, 0)]);
    await renderSection({ exams: [finishedB] });
    await user.press(screen.getByTestId("exams-tile-reinforce"));
    // Sheet, not a native Alert.
    expect(screen.getByText("Só há 3 questões nesse formato")).toBeTruthy();
    expect(screen.getByText(/Você pediu 10/)).toBeTruthy();
    expect(startExamWithQuestions).not.toHaveBeenCalled();
    await user.press(screen.getByText("Começar com 3"));
    expect(startExamWithQuestions).toHaveBeenCalledTimes(1);
  });

  it("EXAM session: auto-save, free navigation, map, finish sheet names blanks, essay key hidden", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const mc = question("q4", "hist");
    const essay = question("q5", "hist", "essay");
    (examEntries as jest.Mock).mockResolvedValue([entry(mc, null, 0), entry(essay, null, 1)]);
    await renderSection();
    await user.press(screen.getByTestId("exams-continue"));
    expect(screen.queryByText("Histórico")).toBeNull();
    expect(screen.queryByTestId("exams-weak-math")).toBeNull();
    expect(screen.getByTestId("session-counter")).toBeTruthy();
    expect(screen.getByText("Questão 1 de 2")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Próxima");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Anterior");
    expect(chrome?.footer?.tertiary).toBeUndefined();
    expect(screen.getByTestId("session-finish")).toBeTruthy();
    expect(chrome?.footer?.summaryTitle).toBeUndefined();
    // Selecting auto-saves immediately; no confirm gate, no feedback.
    await user.press(screen.getByTestId("question-option-1"));
    expect(answerExamQuestion).toHaveBeenCalledWith(
      "open",
      expect.objectContaining({ id: "q4" }),
      expect.objectContaining({ type: "multiple_choice", selectedIndex: 1 }),
    );
    expect(screen.getByText(/Salvo automaticamente/)).toBeTruthy();
    expect(screen.queryByText(/Você marcou/)).toBeNull();
    // Mark for review + map sheet states.
    await user.press(screen.getByText("Marcar p/ rever"));
    await user.press(screen.getByTestId("session-navigator"));
    expect(screen.getByTestId("exam-map-cell-0")).toBeTruthy();
    expect(screen.getByTestId("exam-map-cell-1")).toBeTruthy();
    expect(screen.getByText(/Pendentes \(1\)/)).toBeTruthy();
    await user.press(screen.getByTestId("exam-map-cell-1"));
    expect(screen.getByText("Questão 2 de 2")).toBeTruthy();
    expect(
      screen.getByText(/resposta esperada e a autoavaliação ficam p\/ a revisão/),
    ).toBeTruthy();
    expect(screen.queryByText("Ver resposta esperada")).toBeNull();
    expect(screen.queryByText("Resposta esperada secreta")).toBeNull();
    // Finish sheet names the blank instead of a native Alert.
    await act(async () => {
      expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Revisar e finalizar");
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(screen.getByText("1 em branco: 2")).toBeTruthy();
    expect(screen.getByText("Ver as em branco primeiro")).toBeTruthy();
    await user.press(screen.getByText("Ver as em branco primeiro"));
    expect(screen.getByText("Questão 2 de 2")).toBeTruthy();
    // Back via Anterior: selection preserved.
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.secondary?.onPress();
    });
    expect(await screen.findByText("Questão 1 de 2")).toBeTruthy();
    expect(screen.getByText(/Salvo automaticamente/)).toBeTruthy();
  });

  it("bar tap opens review with breakdown and destinations", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const wrong = question("q1", "math");
    const right = question("q4", "hist");
    (examEntries as jest.Mock).mockResolvedValue([
      entry(
        wrong,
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
      entry(
        right,
        {
          ...base,
          id: "at2",
          questionId: "q4",
          isCorrect: true,
          score: 1,
          answer: { type: "multiple_choice", selectedIndex: 0 },
        },
        1,
      ),
    ]);
    await renderSection({ exams: [finishedB] });
    await user.press(screen.getByTestId("exams-bar-b"));
    expect(screen.getByText("Por matéria")).toBeTruthy();
    expect(screen.getByTestId("exams-train-errors")).toBeTruthy();
    expect(screen.getByTestId("exams-redo-similar")).toBeTruthy();
    // Teaching cascade returns in review: você × correta +
    // deterministic concept, honest no-explanation (no live AI).
    expect(screen.getByText("Você marcou B · correta é A")).toBeTruthy();
    expect(screen.getByText(/Conceito p\/ rever: Matemática/)).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Treinar os erros");
  });
});
