import { describe, expect, it } from "vitest";

import type { MultipleChoiceQuestion, Question } from "@study-platform/core";

import type { AttemptFact4 } from "../learning-science/slice4-logic";
import {
  advanceLadderProgress,
  buildWorkedExampleLadder,
  createLadderProgress,
  currentLadderStepKind,
  deriveCompletionView,
  deriveLadderMasteryLevel,
  deriveResolvedExample,
  gradeLadderAttempt,
  masteryFactsFromAttemptFacts,
  splitExplanationSteps,
  type LadderMasteryFacts,
} from "./worked-example-logic";

const EXPLANATION =
  "Primeiro isolamos o termo com x dos dois lados da equação. " +
  "Depois dividimos ambos os lados pelo coeficiente de x. " +
  "Portanto o valor de x é quatro.";

const question = (partial: Partial<MultipleChoiceQuestion> = {}): MultipleChoiceQuestion => ({
  id: "q1",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
  profileId: "profile-1",
  subjectId: "mat",
  topicId: "funcao-afim",
  prompt: "Qual é o valor de x em 2x + 2 = 10?",
  explanation: EXPLANATION,
  difficulty: "easy",
  source: "imported",
  aiProvider: "expanded-bank",
  aiModel: null,
  sortOrder: 0,
  bookmarked: false,
  personalNote: null,
  editedAt: null,
  qualityFlaggedAt: null,
  banca: null,
  examYear: null,
  provenanceTier: null,
  sourceName: null,
  orgao: null,
  cargo: null,
  area: null,
  type: "multiple_choice",
  payload: { options: ["dois", "três", "quatro", "cinco"], correctIndex: 2 },
  ...partial,
});

const pool = (): MultipleChoiceQuestion[] => [
  question({ id: "q-easy-1", sortOrder: 1 }),
  question({ id: "q-easy-2", sortOrder: 2 }),
  question({ id: "q-medium", difficulty: "medium", sortOrder: 3 }),
  question({ id: "q-hard", difficulty: "hard", sortOrder: 4 }),
];

const NOVICE: LadderMasteryFacts = {
  scoredAttempts: 0,
  correctAttempts: 0,
  distinctCorrectQuestions: 0,
};
const INTERMEDIATE: LadderMasteryFacts = {
  scoredAttempts: 5,
  correctAttempts: 4,
  distinctCorrectQuestions: 3,
};
const ADVANCED: LadderMasteryFacts = {
  scoredAttempts: 12,
  correctAttempts: 11,
  distinctCorrectQuestions: 8,
};

describe("mastery level (expertise reversal)", () => {
  it("classifies novice / intermediate / advanced from evidence", () => {
    expect(deriveLadderMasteryLevel(NOVICE)).toBe("novice");
    expect(deriveLadderMasteryLevel(INTERMEDIATE)).toBe("intermediate");
    expect(deriveLadderMasteryLevel(ADVANCED)).toBe("advanced");
    expect(deriveLadderMasteryLevel({ ...NOVICE, consolidated: true })).toBe("advanced");
  });

  it("keeps a struggling student novice and a lucky streak non-advanced", () => {
    expect(
      deriveLadderMasteryLevel({
        scoredAttempts: 20,
        correctAttempts: 6,
        distinctCorrectQuestions: 5,
      }),
    ).toBe("novice");
    expect(
      deriveLadderMasteryLevel({
        scoredAttempts: 3,
        correctAttempts: 3,
        distinctCorrectQuestions: 3,
      }),
    ).toBe("intermediate");
  });

  it("derives facts excluding pretest, hint-assisted and likely-guess corrects", () => {
    const fact = (partial: Partial<AttemptFact4>): AttemptFact4 => ({
      questionId: "q1",
      subjectId: "mat",
      topicId: "funcao-afim",
      difficulty: "medium",
      banca: null,
      isCorrect: true,
      score: 1,
      answeredAt: "2026-12-01T10:00:00.000Z",
      durationMs: 60_000,
      confidence: null,
      context: "practice",
      hintLevel: 0,
      examId: null,
      ...partial,
    });
    const facts = masteryFactsFromAttemptFacts(
      [
        fact({ questionId: "a" }),
        fact({ questionId: "b", context: "pretest" }),
        fact({ questionId: "c", hintLevel: 3 }),
        fact({ questionId: "d", difficulty: "hard", durationMs: 2_000 }),
        fact({ questionId: "e", isCorrect: false, score: 0 }),
        fact({ questionId: "f", topicId: "outro-topico" }),
      ],
      { subjectId: "mat", topicId: "funcao-afim" },
    );
    expect(facts).toEqual({
      scoredAttempts: 4,
      correctAttempts: 1,
      distinctCorrectQuestions: 1,
    });
  });
});

describe("ladder plan builder", () => {
  it("novice gets the full ladder with distinct questions, easiest scaffolds first", () => {
    const plan = buildWorkedExampleLadder({ questions: pool(), mastery: NOVICE });
    expect(plan.masteryLevel).toBe("novice");
    expect(plan.steps.map((s) => s.kind)).toEqual([
      "resolved-example",
      "completion",
      "independent",
    ]);
    expect(new Set(plan.steps.map((s) => s.questionId)).size).toBe(3);
    expect(plan.steps[0]?.difficulty).toBe("easy");
    expect(plan.steps[2]?.difficulty).toBe("medium");
    expect(plan.unavailable).toEqual([]);
  });

  it("intermediate skips the resolved example; advanced goes straight to independent", () => {
    const intermediate = buildWorkedExampleLadder({ questions: pool(), mastery: INTERMEDIATE });
    expect(intermediate.steps.map((s) => s.kind)).toEqual(["completion", "independent"]);
    expect(intermediate.unavailable).toContainEqual({
      kind: "resolved-example",
      reason: "skipped-by-mastery",
    });

    const advanced = buildWorkedExampleLadder({ questions: pool(), mastery: ADVANCED });
    expect(advanced.steps.map((s) => s.kind)).toEqual(["independent"]);
    expect(advanced.steps[0]?.difficulty).not.toBe("easy");
    expect(advanced.unavailable).toHaveLength(2);
  });

  it("is deterministic regardless of pool order and deprioritizes attempted questions", () => {
    const forward = buildWorkedExampleLadder({ questions: pool(), mastery: NOVICE });
    const reversed = buildWorkedExampleLadder({
      questions: [...pool()].reverse(),
      mastery: NOVICE,
    });
    expect(reversed.steps.map((s) => s.questionId)).toEqual(forward.steps.map((s) => s.questionId));

    const attempted = buildWorkedExampleLadder({
      questions: pool(),
      mastery: NOVICE,
      attemptedQuestionIds: ["q-easy-1", "q-easy-2", "q-medium"],
    });
    expect(attempted.steps.at(-1)?.questionId).toBe("q-hard");
  });

  it("excludes deleted, quality-flagged, non-MC and off-skill questions", () => {
    const essay = {
      ...question({ id: "q-essay" }),
      type: "essay",
      payload: { expectedAnswer: "x", rubric: null },
    } as unknown as Question;
    const plan = buildWorkedExampleLadder({
      questions: [
        question({ id: "q-deleted", deletedAt: "2026-12-02T10:00:00.000Z" }),
        question({ id: "q-flagged", qualityFlaggedAt: "2026-12-02T10:00:00.000Z" }),
        question({ id: "q-other-topic", topicId: "geometria" }),
        essay,
        question({ id: "q-ok", difficulty: "medium" }),
      ],
      mastery: NOVICE,
      skill: { subjectId: "mat", topicId: "funcao-afim" },
    });
    expect(plan.steps.map((s) => s.questionId)).toEqual(["q-ok"]);
    expect(plan.steps[0]?.kind).toBe("independent");
  });

  it("degrades honestly on thin pools instead of reusing a question", () => {
    const two = buildWorkedExampleLadder({ questions: pool().slice(0, 2), mastery: NOVICE });
    expect(two.steps.map((s) => s.kind)).toEqual(["resolved-example", "independent"]);
    expect(two.unavailable).toContainEqual({ kind: "completion", reason: "insufficient-pool" });

    const empty = buildWorkedExampleLadder({ questions: [], mastery: NOVICE });
    expect(empty.steps).toEqual([]);
    expect(empty.unavailable.every((u) => u.reason === "no-eligible-questions")).toBe(true);
  });
});

describe("missing explanation — never fabricate", () => {
  it("resolved/completion derivations return null without an explanation", () => {
    const bare = question({ explanation: null });
    expect(deriveResolvedExample(bare)).toBeNull();
    expect(deriveCompletionView(bare)).toBeNull();
    expect(deriveResolvedExample(question({ explanation: "   " }))).toBeNull();
  });

  it("single-sentence explanation cannot become a completion problem", () => {
    const oneStep = question({ explanation: "Portanto o valor de x é quatro." });
    expect(deriveCompletionView(oneStep)).toBeNull();
    expect(deriveResolvedExample(oneStep)?.workedSteps).toHaveLength(1);
  });

  it("novice ladder falls back to independent-only when nothing is explained", () => {
    const plan = buildWorkedExampleLadder({
      questions: pool().map((q) => ({ ...q, explanation: null })),
      mastery: NOVICE,
    });
    expect(plan.steps.map((s) => s.kind)).toEqual(["independent"]);
    expect(plan.unavailable).toContainEqual({
      kind: "resolved-example",
      reason: "no-explanation",
    });
    expect(plan.unavailable).toContainEqual({ kind: "completion", reason: "no-explanation" });
  });
});

describe("no answer leak pre-attempt", () => {
  it("completion hides the final step and carries no answer fields", () => {
    const view = deriveCompletionView(question())!;
    expect(view.shownSteps).toEqual([
      "Primeiro isolamos o termo com x dos dois lados da equação.",
      "Depois dividimos ambos os lados pelo coeficiente de x.",
    ]);
    expect(view.hiddenStepCount).toBe(1);
    expect(view).not.toHaveProperty("correctIndex");
    expect(view).not.toHaveProperty("explanation");
    expect(JSON.stringify(view.shownSteps)).not.toContain("quatro");
  });

  it("scrubs shown steps that name the correct option or its letter", () => {
    const leaky = question({
      explanation:
        "A resposta correta é quatro, como se vê isolando o x. " +
        "Logo, alternativa C. " +
        "Conferindo: substituímos o valor encontrado na equação original.",
    });
    const view = deriveCompletionView(leaky);
    // Both shown steps leak → no honest completion from this text.
    expect(view).toBeNull();

    const partlyLeaky = question({
      explanation:
        "Primeiro isolamos o termo com x dos dois lados. " +
        "Isso já mostra que a resposta é quatro. " +
        "Portanto concluímos a resolução.",
    });
    expect(deriveCompletionView(partlyLeaky)?.shownSteps).toEqual([
      "Primeiro isolamos o termo com x dos dois lados.",
    ]);
  });

  it("independent view is prompt + options only; resolved view intentionally teaches", () => {
    const plan = buildWorkedExampleLadder({ questions: pool(), mastery: NOVICE });
    const independent = plan.steps.find((s) => s.kind === "independent")!;
    expect(Object.keys(independent.publicView).sort()).toEqual(["options", "prompt"]);

    const resolved = plan.steps.find((s) => s.kind === "resolved-example")!;
    if (resolved.kind !== "resolved-example") throw new Error("expected resolved step");
    expect(resolved.publicView.correctOption).toBe("quatro");
    expect(resolved.publicView.workedSteps).toHaveLength(3);
  });

  it("gradeLadderAttempt is the post-attempt reveal path", () => {
    expect(gradeLadderAttempt(question(), 2)).toMatchObject({
      isCorrect: true,
      correctIndex: 2,
      explanation: EXPLANATION,
    });
    expect(gradeLadderAttempt(question(), 0)?.isCorrect).toBe(false);
  });

  it("splits numbered/bulleted explanations into steps", () => {
    expect(
      splitExplanationSteps("1. Isola o x.\n2. Divide os dois lados.\n- Confere o resultado."),
    ).toEqual(["Isola o x.", "Divide os dois lados.", "Confere o resultado."]);
  });
});

describe("progression state machine", () => {
  const fullPlan = () => buildWorkedExampleLadder({ questions: pool(), mastery: NOVICE });

  it("advances on success and graduates only after independent success", () => {
    let state = createLadderProgress(fullPlan());
    expect(currentLadderStepKind(state)).toBe("resolved-example");
    state = advanceLadderProgress(state, { kind: "resolved-example", viewed: true });
    expect(currentLadderStepKind(state)).toBe("completion");
    state = advanceLadderProgress(state, { kind: "completion", correct: true });
    expect(currentLadderStepKind(state)).toBe("independent");
    expect(state.status).toBe("in_progress");
    state = advanceLadderProgress(state, { kind: "independent", correct: true });
    expect(state.status).toBe("graduated");
    expect(currentLadderStepKind(state)).toBeNull();
  });

  it("demotes on failure: independent → completion → resolved, then re-climbs", () => {
    let state = createLadderProgress(fullPlan());
    state = advanceLadderProgress(state, { kind: "resolved-example", viewed: true });
    state = advanceLadderProgress(state, { kind: "completion", correct: true });
    state = advanceLadderProgress(state, { kind: "independent", correct: false });
    expect(currentLadderStepKind(state)).toBe("completion");
    state = advanceLadderProgress(state, { kind: "completion", correct: false });
    expect(currentLadderStepKind(state)).toBe("resolved-example");
    expect(state.demotions).toBe(2);
    expect(state.failuresByKind).toEqual({
      "resolved-example": 0,
      completion: 1,
      independent: 1,
    });
    state = advanceLadderProgress(state, { kind: "resolved-example", viewed: true });
    state = advanceLadderProgress(state, { kind: "completion", correct: true });
    state = advanceLadderProgress(state, { kind: "independent", correct: true });
    expect(state.status).toBe("graduated");
  });

  it("repeats the only step when no scaffold exists and flags support after repeated failure", () => {
    let state = createLadderProgress(["independent"]);
    for (let i = 0; i < 3; i++) {
      state = advanceLadderProgress(state, { kind: "independent", correct: false });
      expect(currentLadderStepKind(state)).toBe("independent");
      expect(state.status).toBe("in_progress");
    }
    expect(state.supportRecommended).toBe(true);
    state = advanceLadderProgress(state, { kind: "independent", correct: true });
    expect(state.status).toBe("graduated");
    expect(state.supportRecommended).toBe(false);
  });

  it("ignores stale outcomes, never mutates input, and JSON round-trips", () => {
    const state = createLadderProgress(fullPlan());
    const stale = advanceLadderProgress(state, { kind: "independent", correct: true });
    expect(stale).toEqual(state);
    expect(stale.status).toBe("in_progress");

    const advanced = advanceLadderProgress(state, { kind: "resolved-example", viewed: true });
    expect(state.currentIndex).toBe(0);
    expect(JSON.parse(JSON.stringify(advanced))).toEqual(advanced);
  });

  it("an empty ladder never graduates", () => {
    const state = createLadderProgress([]);
    expect(currentLadderStepKind(state)).toBeNull();
    expect(advanceLadderProgress(state, { kind: "independent", correct: true }).status).toBe(
      "in_progress",
    );
  });
});
