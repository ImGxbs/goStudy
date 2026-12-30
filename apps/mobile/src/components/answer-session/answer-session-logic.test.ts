import { describe, expect, it } from "vitest";

import type { Attempt, Question } from "@study-platform/core";

import { emptyDraft } from "../../services/learning-logic";
import {
  blankIndexes,
  examCells,
  incompleteReasonKey,
  itemFeedback,
  showConfidence,
  verdictKey,
  youVsCorrect,
} from "./answer-session-logic";

const mc = {
  id: "q1",
  type: "multiple_choice",
  prompt: "Quanto é 2+2?",
  payload: { options: ["4", "5", "22"], correctIndex: 0 },
} as unknown as Question;

const annulled = {
  id: "q2",
  type: "multiple_choice",
  prompt: "Anulada",
  payload: { options: ["a", "b"], correctIndex: null },
} as unknown as Question;

describe("exam map", () => {
  it("states: current/answered/blank/marked/annulled, pendentes filter keeps current", () => {
    const cells = examCells({
      total: 5,
      currentIndex: 2,
      answeredIndexes: new Set([0, 2]),
      markedIndexes: new Set([1]),
      annulledIndexes: new Set([4]),
    });
    expect(cells.map((c) => c.state)).toEqual([
      "answered",
      "marked",
      "current",
      "blank",
      "annulled",
    ]);
    const pending = examCells({
      total: 5,
      currentIndex: 2,
      answeredIndexes: new Set([0, 2]),
      markedIndexes: new Set([1]),
      annulledIndexes: new Set([4]),
      pendingOnly: true,
    });
    expect(pending.map((c) => c.index)).toEqual([1, 2, 3]);
  });

  it("blanks never count annulled", () => {
    expect(
      blankIndexes({ total: 4, answeredIndexes: new Set([0]), annulledIndexes: new Set([3]) }),
    ).toEqual([1, 2]);
  });
});

describe("confidence + incomplete", () => {
  it("confidence hides in exam, annulled and after answering", () => {
    expect(showConfidence({ examMode: false, question: mc, alreadyAnswered: false })).toBe(true);
    expect(showConfidence({ examMode: true, question: mc, alreadyAnswered: false })).toBe(false);
    expect(showConfidence({ examMode: false, question: annulled, alreadyAnswered: false })).toBe(
      false,
    );
    expect(showConfidence({ examMode: false, question: mc, alreadyAnswered: true })).toBe(false);
  });

  it("incomplete reason explains, clears on selection, annulled never blocks", () => {
    const draft = emptyDraft(mc);
    expect(incompleteReasonKey(mc, draft)).toBe("answerSessionUi.incompleteChoose");
    expect(incompleteReasonKey(mc, { ...draft, mcIndex: 1 })).toBeNull();
    expect(incompleteReasonKey(annulled, emptyDraft(annulled))).toBeNull();
  });
});

describe("feedback cascade logic", () => {
  it("verdict carries confidence context", () => {
    expect(verdictKey({ isCorrect: false, score: 0, confidence: "sure" })).toBe(
      "answerSessionUi.verdictWrongSure",
    );
    expect(verdictKey({ isCorrect: true, score: 1, confidence: "guess" })).toBe(
      "answerSessionUi.verdictCorrectGuess",
    );
    expect(verdictKey({ isCorrect: null, score: null, confidence: null })).toBeNull();
  });

  it("you × correct letters; annulled never invents a key", () => {
    const attempt = {
      answer: { type: "multiple_choice", selectedIndex: 1 },
    } as unknown as Attempt;
    expect(youVsCorrect(mc, attempt, { trueLabel: "Certo", falseLabel: "Errado" })).toEqual({
      marked: "B",
      correct: "A",
    });
    expect(
      youVsCorrect(annulled, attempt, { trueLabel: "Certo", falseLabel: "Errado" }),
    ).toBeNull();
  });

  it("matching/fill per-item feedback", () => {
    const matching = {
      id: "m",
      type: "matching",
      prompt: "Ligue",
      payload: {
        pairs: [
          { left: "a", right: "1" },
          { left: "b", right: "2" },
        ],
      },
    } as unknown as Question;
    expect(itemFeedback(matching, { ...emptyDraft(matching), matching: [0, 0] })?.items).toEqual([
      true,
      false,
    ]);
    const fill = {
      id: "f",
      type: "fill_blank",
      prompt: "___",
      payload: { text: "A capital é ___", answers: [["Brasília"]] },
    } as unknown as Question;
    expect(itemFeedback(fill, { ...emptyDraft(fill), fillValues: ["brasilia"] })?.items).toEqual([
      true,
    ]);
  });
});
