/** Slice 5 critical invariants (RNTL v14, jest-expo):
 * 1. Answer/explanation never visible before the attempt; the
 *    correct seal appears only with post-attempt feedback.
 * 2. Fixação fills exactly 10 (quota draw + top-up guarantee).
 * 3. Expanded flashcard opens, flips front/back and closes
 *    without crashing (hooks-order regression, Gabriel 2026-12-22).
 * 4. Profile-import password field renders as a secure field the
 *    student can type into (the missing-field bug, Stage 2).
 * Fake timers: userEvent press + Animated flips are timer-driven. */
import { screen, userEvent } from "@testing-library/react-native";
import type { Flashcard, Question } from "@study-platform/core";
import { QUESTION_FIELD_DEFAULTS } from "@study-platform/core";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../app-text";

import { drawFixation, FIXATION_COUNT, topUpFixation } from "../../practice/practice-logic";
import { emptyDraft, type AnswerDraft } from "../../services/learning-logic";
import { renderWithProviders } from "../../test-utils/render";
import { TextField } from "../text-field";
import { AnswerInput } from "./answer-input";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { AnswerHiddenNote } from "./shared";

jest.useFakeTimers();

const NOW = "2026-12-24T00:00:00.000Z";
const merge = {
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: "test-device",
};

function mcQuestion(): Question {
  return {
    ...merge,
    ...QUESTION_FIELD_DEFAULTS,
    id: "q1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    prompt: "Quanto é 2 + 2?",
    explanation: "EXPLICACAO-SECRETA: dois mais dois são quatro.",
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    sortOrder: 0,
    type: "multiple_choice",
    payload: { options: ["3", "4", "5"], correctIndex: 1 },
  };
}

function QuestionHarness() {
  const question = mcQuestion();
  const [draft, setDraft] = useState<AnswerDraft>(() => emptyDraft(question));
  const [attempted, setAttempted] = useState(false);
  return (
    <View>
      <AnswerInput
        question={question}
        draft={draft}
        onChange={setDraft}
        feedback={attempted ? { isCorrect: draft.mcIndex === 1, signalKey: "attempt-1" } : null}
      />
      {!attempted ? <AnswerHiddenNote /> : null}
      <Pressable
        testID="confirm-answer"
        accessibilityRole="button"
        accessibilityLabel="Responder"
        onPress={() => setAttempted(true)}
      >
        <Text>Responder</Text>
      </Pressable>
    </View>
  );
}

describe("answer hidden before attempt", () => {
  it("shows no correct seal/explanation pre-attempt, reveals only after answering", async () => {
    const user = userEvent.setup();
    await renderWithProviders(<QuestionHarness />);

    // Pre-attempt: options visible, nothing marks the correct one.
    expect(screen.getByTestId("question-option-1")).toBeOnTheScreen();
    expect(screen.getByTestId("answer-hidden-note")).toBeOnTheScreen();
    expect(screen.queryByText("Resposta correta")).not.toBeOnTheScreen();
    expect(screen.queryByText("É esta aqui")).not.toBeOnTheScreen();
    expect(screen.queryByText(/EXPLICACAO-SECRETA/)).not.toBeOnTheScreen();
    expect(screen.getByTestId("question-option-1")).not.toHaveAccessibleName(
      /Resposta correta|É esta aqui/,
    );

    // Selecting alone is not an attempt: still hidden.
    await user.press(screen.getByTestId("question-option-1"));
    expect(screen.queryByText("Resposta correta")).not.toBeOnTheScreen();

    // After confirming the attempt, feedback seal appears.
    await user.press(screen.getByTestId("confirm-answer"));
    expect(await screen.findByText("Resposta correta")).toBeOnTheScreen();
    expect(screen.queryByTestId("answer-hidden-note")).not.toBeOnTheScreen();
  });

  it("wrong attempt reveals the correct alternative only post-attempt", async () => {
    const user = userEvent.setup();
    await renderWithProviders(<QuestionHarness />);
    await user.press(screen.getByTestId("question-option-0"));
    expect(screen.queryByText("É esta aqui")).not.toBeOnTheScreen();
    await user.press(screen.getByTestId("confirm-answer"));
    expect(await screen.findByText("É esta aqui")).toBeOnTheScreen();
    expect(screen.getByText("Sua resposta")).toBeOnTheScreen();
  });
});

describe("Fixação fills 10", () => {
  const pool = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `easy-${i}`,
      subjectId: "mat",
      topicId: null,
      difficulty: "easy" as const,
      prompt: `Fácil ${i} enunciado único`,
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `med-${i}`,
      subjectId: "mat",
      topicId: null,
      difficulty: "medium" as const,
      prompt: `Média ${i} enunciado único`,
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `hard-${i}`,
      subjectId: "mat",
      topicId: null,
      difficulty: "hard" as const,
      prompt: `Difícil ${i} enunciado único`,
    })),
  ];

  it("quota draw returns exactly 10 with at most one hard, easy→hard", () => {
    const drawn = drawFixation(pool, "mat", "seed-1");
    expect(drawn).toHaveLength(FIXATION_COUNT);
    expect(new Set(drawn.map((q) => q.id)).size).toBe(10);
    expect(drawn.filter((q) => q.difficulty === "hard")).toHaveLength(1);
    expect(drawn[drawn.length - 1]!.difficulty).toBe("hard");
  });

  it("top-up completes a short draw to 10 from the local bank", () => {
    // Thin subject (only hard leftovers) + adjacent subject pool.
    const drawn = drawFixation(pool.slice(0, 6), "mat", "seed-2");
    const adjacent = Array.from({ length: 10 }, (_, i) => ({
      id: `adj-${i}`,
      subjectId: "fis",
      topicId: null,
      difficulty: "easy" as const,
      prompt: `Adjacente ${i} enunciado único`,
    }));
    const topped = topUpFixation(drawn, [...pool, ...adjacent], "mat", ["fis"], "seed-2");
    expect(topped.questions).toHaveLength(10);
    expect(new Set(topped.questions.map((q) => q.id)).size).toBe(10);
  });
});

function flashcard(id: string, front: string, back: string): Flashcard {
  return {
    ...merge,
    id,
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    front,
    back,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "new",
    dueAt: NOW,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
  };
}

describe("expanded flashcard", () => {
  it("opens on the front, flips to the back, next/close without crashing", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const cards = [
      flashcard("c1", "Frente um", "Verso um"),
      flashcard("c2", "Frente dois", "Verso dois"),
    ];
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={cards}
        initialIndex={0}
        subjectName={() => "Matemática"}
        onClose={onClose}
      />,
    );

    expect(screen.getByTestId("flashcard-expanded-card")).toBeOnTheScreen();
    expect(screen.getByText("Frente um")).toBeOnTheScreen();
    expect(screen.queryByText("Verso um")).not.toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-flip"));
    expect(await screen.findByText("Verso um")).toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-flip"));
    expect(await screen.findByText("Frente um")).toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-next"));
    expect(await screen.findByText("Frente dois")).toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders nothing (no crash) when hidden or empty", async () => {
    await renderWithProviders(
      <ExpandedFlashcard
        visible={false}
        cards={[]}
        initialIndex={0}
        subjectName={() => "Matemática"}
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByTestId("flashcard-expanded-card")).not.toBeOnTheScreen();
  });
});

describe("profile import password field", () => {
  it("renders a secure, typeable password field (profiles.tsx unlock card)", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [password, setPassword] = useState("");
      return (
        <TextField
          label="Senha do backup"
          helper="A senha protege o arquivo exportado."
          icon="lock-outline"
          value={password}
          onChangeText={setPassword}
          placeholder="Senha do backup"
          secureTextEntry
          testID="profile-import-password"
          autoFocus
        />
      );
    }
    await renderWithProviders(<Harness />);
    const field = screen.getByTestId("profile-import-password");
    expect(field).toBeOnTheScreen();
    expect(field).toHaveProp("secureTextEntry", true);
    await user.type(field, "segredo123");
    expect(screen.getByTestId("profile-import-password")).toHaveDisplayValue("segredo123");
  });
});
