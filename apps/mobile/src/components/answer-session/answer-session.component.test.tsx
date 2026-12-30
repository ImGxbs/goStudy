/** Responder questão A+C+B core: exam map states + pendentes,
 * finish sheet naming blanks, feedback cascade you×correct with
 * honest why-degradation, review inheriting alternatives. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Attempt, Question } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import {
  AnswerSessionHeader,
  ExamMapSheet,
  FeedbackCascade,
  FinishExamSheet,
  ReviewQuestionCard,
} from "./answer-session";

const question = {
  id: "q1",
  type: "multiple_choice",
  prompt: "Quanto é 2 + 2?",
  explanation: "Dois mais dois são quatro.",
  subjectId: "mat",
  topicId: null,
  difficulty: "easy",
  area: "exact",
  payload: { options: ["4", "5", "22"], correctIndex: 0 },
} as unknown as Question;

const wrongAttempt = {
  id: "a1",
  questionId: "q1",
  answer: { type: "multiple_choice", selectedIndex: 1 },
  isCorrect: false,
  score: 0,
  confidence: "sure",
} as unknown as Attempt;

describe("answer-session core", () => {
  it("exam map shows states, pendentes filter and tap jumps", async () => {
    const onSelect = jest.fn();
    await renderWithProviders(
      <ExamMapSheet
        visible
        total={5}
        currentIndex={2}
        answeredIndexes={new Set([0, 2])}
        markedIndexes={new Set([1])}
        annulledIndexes={new Set([4])}
        onSelect={onSelect}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByText("Mapa da prova")).toBeTruthy();
    expect(screen.getByTestId("exam-map-cell-4")).toBeTruthy();
    await userEvent.press(screen.getByText("Pendentes (2)"));
    expect(screen.queryByTestId("exam-map-cell-0")).toBeNull();
    expect(screen.getByTestId("exam-map-cell-3")).toBeTruthy();
    await userEvent.press(screen.getByTestId("exam-map-cell-3"));
    expect(onSelect).toHaveBeenCalledWith(3);
  });

  it("header flag and map carry the quiet finish entry", async () => {
    const onFinish = jest.fn();
    await renderWithProviders(
      <AnswerSessionHeader
        title="Simulado"
        counter="1 de 50"
        progressLabel="1 de 50"
        fraction={0.02}
        backLabel="Sair"
        onBack={jest.fn()}
        mapLabel="Mapa 1/50"
        mapAccessibilityLabel="Mapa da prova"
        onMap={jest.fn()}
        finishAccessibilityLabel="Finalizar a prova?"
        onFinish={onFinish}
      />,
    );
    const flag = screen.getByTestId("session-finish");
    expect(flag.props.accessibilityLabel).toBe("Finalizar a prova?");
    await userEvent.press(flag);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("map finish entry is quiet and tappable", async () => {
    const onFinish = jest.fn();
    await renderWithProviders(
      <ExamMapSheet
        visible
        total={5}
        currentIndex={0}
        answeredIndexes={new Set([0])}
        onSelect={jest.fn()}
        onFinish={onFinish}
        onClose={jest.fn()}
      />,
    );
    await userEvent.press(screen.getByTestId("exam-map-finish"));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("finish sheet names blanks and offers view-blanks-first", async () => {
    const onViewBlanks = jest.fn();
    await renderWithProviders(
      <FinishExamSheet
        visible
        blankDisplayNumbers={["4", "9", "15"]}
        onViewBlanks={onViewBlanks}
        onFinish={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByText("3 em branco: 4, 9, 15")).toBeTruthy();
    await userEvent.press(screen.getByText("Ver as em branco primeiro"));
    expect(onViewBlanks).toHaveBeenCalled();
  });

  it("feedback cascade: verdict context + você × correta, no invented why", async () => {
    await renderWithProviders(
      <FeedbackCascade question={question} attempt={wrongAttempt} focusOnMount={false} />,
    );
    expect(screen.getByText("Quase — você tinha certeza, vale olhar.")).toBeTruthy();
    expect(screen.getByText("Você marcou B · correta é A")).toBeTruthy();
    // Generic trap: honest degradation, no fabricated diagnosis.
    expect(screen.queryByText("Por que essa alternativa atrai")).toBeNull();
  });

  it("review inherits stem + alternatives + you×correct", async () => {
    await renderWithProviders(
      <ReviewQuestionCard question={question} attempt={wrongAttempt} subjectName="Matemática" />,
    );
    expect(screen.getByText(/Quanto é 2 \+ 2/)).toBeTruthy();
    expect(screen.getByText("Você marcou B · correta é A")).toBeTruthy();
  });
});
