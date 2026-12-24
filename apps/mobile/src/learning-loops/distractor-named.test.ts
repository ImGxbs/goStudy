import { describe, expect, it } from "vitest";

import { QUESTION_FIELD_DEFAULTS, type Question } from "@study-platform/core";

import { weakAiDistractorTier } from "../practice/practice-logic";
import {
  buildDistractorFeedback,
  classifyDistractorTrap,
  type RepairQuestion,
} from "./distractor-feedback-logic";

const base = {
  id: "q-ai-1",
  createdAt: "2026-12-23T00:00:00.000Z",
  updatedAt: "2026-12-23T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
  profileId: "profile-1",
  subjectId: "fis",
  topicId: null,
  difficulty: "medium" as const,
  source: "ai" as const,
  aiProvider: "keyless-chain",
  aiModel: "kilo-auto/free",
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
};

const named: RepairQuestion = {
  ...base,
  type: "multiple_choice",
  prompt: "Um carro percorre 120 km em 2 horas. Qual é sua velocidade média?",
  explanation: "120/2 = 60 km/h.",
  payload: {
    options: ["60 km/h", "240 km/h", "120 km/h", "16,7 m/s"],
    correctIndex: 0,
    distractorNotes: [
      {
        optionIndex: 1,
        errorType: "inverse_operation",
        rationale: "Multiplica distância por tempo em vez de dividir.",
      },
      {
        optionIndex: 2,
        errorType: "incomplete_step",
        rationale: "Repete a distância e esquece de dividir pelo tempo.",
      },
      {
        optionIndex: 3,
        errorType: "unit_mismatch",
        rationale: "Converte para m/s, mas o enunciado pede km/h.",
      },
    ],
  },
};

describe("named-error distractor feedback", () => {
  it("uses the declared error type, not the heuristic guess", () => {
    const trap = classifyDistractorTrap(named, {
      type: "multiple_choice",
      selectedIndex: 1,
    });
    expect(trap).toEqual({ type: "inverse_operation", confidence: "high", evidence: {} });
  });

  it("feedback messages carry the named trap keys and no rationale leak", () => {
    const feedback = buildDistractorFeedback(named, {
      type: "multiple_choice",
      selectedIndex: 2,
    });
    expect(feedback?.trap.type).toBe("incomplete_step");
    expect(feedback?.messages.map((message) => message.key)).toContain(
      "learningLoops.distractorFeedback.trap.incomplete_step",
    );
    expect(JSON.stringify(feedback)).not.toContain("Repete a distância");
    expect(JSON.stringify(feedback)).not.toContain("60 km/h");
  });
});

describe("legacy weak AI deprioritization", () => {
  it("gate-passing AI is tier 0, obvious legacy AI is tier 1", () => {
    expect(weakAiDistractorTier(named)).toBe(0);
    const obvious: Question = {
      ...base,
      id: "q-ai-2",
      type: "multiple_choice",
      prompt: "Qual é a função da mitocôndria na célula?",
      explanation: "Produz energia.",
      payload: {
        options: [
          "Produzir energia para a célula por meio da respiração celular, gerando ATP a partir da glicose e do oxigênio",
          "Nadar",
          "Voar sempre",
          "Nunca fazer nada",
        ],
        correctIndex: 0,
      },
    };
    expect(weakAiDistractorTier(obvious)).toBe(1);
  });

  it("official/manual questions are never deprioritized by this tier", () => {
    const official = {
      ...named,
      source: "imported" as const,
      aiProvider: "expanded-bank",
    };
    expect(weakAiDistractorTier(official)).toBe(0);
  });
});
