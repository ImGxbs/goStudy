import { describe, expect, it } from "vitest";

import {
  balanceCorrectPosition,
  buildPrompt,
  generateQuestions,
  scoreDistractorQuality,
  validateQuestions,
  type AIProvider,
  type GenerationRequest,
} from "../src/index";

const request: GenerationRequest = {
  kind: "questions",
  subjectName: "Física",
  topicName: "Cinemática",
  difficulty: "medium",
  count: 2,
  questionTypes: ["multiple_choice"],
  locale: "pt-BR",
};

const goodItem = {
  type: "multiple_choice",
  prompt:
    "Um carro percorre 120 km em 2 horas com velocidade constante. Qual é sua velocidade média?",
  explanation: "Velocidade média é distância dividida pelo tempo: 120/2 = 60 km/h.",
  difficulty: "medium",
  options: ["60 km/h", "240 km/h", "120 km/h", "16,7 m/s"],
  correctIndex: 0,
  distractorNotes: [
    {
      optionIndex: 1,
      errorType: "inverse_operation",
      rationale: "Multiplica distância por tempo em vez de dividir um pelo outro.",
    },
    {
      optionIndex: 2,
      errorType: "incomplete_step",
      rationale: "Repete a distância dada e esquece de dividir pelo tempo gasto.",
    },
    {
      optionIndex: 3,
      errorType: "unit_mismatch",
      rationale: "Converte para metros por segundo, mas o enunciado pede km/h.",
    },
  ],
  correct: null,
  expectedAnswer: null,
  rubric: null,
  pairs: null,
  text: null,
  answers: null,
};

const obviousItem = {
  type: "multiple_choice",
  prompt: "Qual é a função da mitocôndria na célula?",
  explanation: "A mitocôndria produz energia.",
  difficulty: "easy",
  options: [
    "Produzir energia para a célula por meio da respiração celular, gerando ATP a partir da glicose e do oxigênio",
    "Nadar",
    "Voar sempre",
    "Nunca fazer nada",
  ],
  correctIndex: 0,
  correct: null,
  expectedAnswer: null,
  rubric: null,
  pairs: null,
  text: null,
  answers: null,
};

describe("distractor quality gate", () => {
  it("passes a banca-style set with named errors", () => {
    const quality = scoreDistractorQuality({
      prompt: goodItem.prompt,
      options: goodItem.options,
      correctIndex: 0,
      distractorNotes: goodItem.distractorNotes as never,
    });
    expect(quality.passed).toBe(true);
    expect(quality.score).toBeGreaterThanOrEqual(90);
  });

  it("rejects the obvious AI set: longest correct, filler wrongs", () => {
    const quality = scoreDistractorQuality({
      prompt: obviousItem.prompt,
      options: obviousItem.options,
      correctIndex: 0,
    });
    expect(quality.passed).toBe(false);
    expect(quality.issues).toContain("correct_longest_outlier");
    expect(quality.issues).toContain("unrelated_distractors");
    expect(quality.issues).toContain("missing_distractor_notes");
  });

  it("hard-rejects all/none-of-the-above and duplicate meaning", () => {
    const allAbove = scoreDistractorQuality({
      prompt: "Quais são números pares?",
      options: ["2 e 4", "3 e 5", "7 e 9", "Todas as anteriores"],
      correctIndex: 0,
    });
    expect(allAbove.passed).toBe(false);
    expect(allAbove.issues).toContain("all_or_none_option");

    const duplicate = scoreDistractorQuality({
      prompt: "Capital do Brasil?",
      options: ["Brasília", "brasilia", "São Paulo", "Rio de Janeiro"],
      correctIndex: 0,
    });
    expect(duplicate.passed).toBe(false);
    expect(duplicate.issues).toContain("duplicate_meaning");
  });

  it("penalizes absolute-only distractors and only-qualified correct", () => {
    const quality = scoreDistractorQuality({
      prompt: "Sobre a fotossíntese nas plantas, é correto afirmar que ela",
      options: [
        "geralmente converte luz em energia química nas plantas",
        "sempre ocorre sem luz nas plantas",
        "nunca libera oxigênio nas plantas",
        "somente acontece à noite nas plantas",
      ],
      correctIndex: 0,
    });
    expect(quality.issues).toContain("absolute_only_distractors");
    expect(quality.issues).toContain("correct_only_qualified");
    expect(quality.passed).toBe(false);
  });

  it("numeric near-miss distractors pass even without notes", () => {
    const quality = scoreDistractorQuality({
      prompt: "Quanto é 2 + 2?",
      options: ["3", "4", "5", "6"],
      correctIndex: 1,
    });
    expect(quality.passed).toBe(true);
  });

  it("far-away numeric distractors are eliminable filler", () => {
    const quality = scoreDistractorQuality({
      prompt: "Quanto é 2 + 2?",
      options: ["40000", "4", "90000", "123456"],
      correctIndex: 1,
    });
    expect(quality.passed).toBe(false);
    expect(quality.issues).toContain("unrelated_distractors");
  });
});

describe("validation integration", () => {
  it("prompt demands named-error distractors", () => {
    const prompt = buildPrompt(request);
    expect(prompt.user).toContain("DISTRACTOR DESIGN");
    expect(prompt.user).toContain("distractorNotes");
    expect(prompt.user).toContain("inverse_operation");
  });

  it("keeps the good item, rejects the obvious one, names traps in gabarito", () => {
    const result = validateQuestions(JSON.stringify({ items: [goodItem, obviousItem] }), request);
    expect(result.valid).toHaveLength(1);
    expect(result.invalid).toEqual([
      expect.objectContaining({ index: 1, reason: "weak_distractors" }),
    ]);
    const draft = result.valid[0];
    expect(draft?.distractorQuality?.passed).toBe(true);
    expect(draft?.explanation).toContain("Por que as outras alternativas enganam:");
    expect(draft?.explanation).toContain("Multiplica distância por tempo");
    if (draft?.payload && "options" in draft.payload) {
      // Notes still point at wrong options after position balancing.
      for (const note of draft.payload.distractorNotes ?? []) {
        expect(note.optionIndex).not.toBe(draft.payload.correctIndex);
      }
      expect(draft.payload.correctIndex).not.toBeNull();
      expect(draft.payload.options[draft.payload.correctIndex!]).toBe("60 km/h");
    } else {
      throw new Error("expected MC payload");
    }
  });

  it("balances correct position deterministically across stems", () => {
    const positions = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const balanced = balanceCorrectPosition({
        prompt: `Questão número ${i} sobre o tema ${i * 7}?`,
        options: ["certa", "errada um", "errada dois", "errada três"],
        correctIndex: 0,
        distractorNotes: [
          { optionIndex: 1, errorType: "sign_error" as const, rationale: "x".repeat(30) },
        ],
      });
      positions.add(balanced.correctIndex);
      expect(balanced.options[balanced.correctIndex]).toBe("certa");
      expect(balanced.distractorNotes?.[0]?.optionIndex).not.toBe(balanced.correctIndex);
    }
    expect(positions.size).toBeGreaterThanOrEqual(3);
  });
});

describe("repair regeneration", () => {
  it("tops up a short batch once with the failure reasons", async () => {
    const calls: GenerationRequest[] = [];
    const provider: AIProvider = {
      id: "fake",
      displayNameKey: "fake",
      defaultModel: "fake",
      modelPresets: [],
      capabilities: {
        generateQuestions: true,
        generateFlashcards: false,
        explain: false,
        vision: false,
        requiresApiKey: false,
      },
      async generate(req) {
        calls.push(req);
        const items =
          calls.length === 1
            ? [goodItem, obviousItem]
            : [
                {
                  ...goodItem,
                  prompt: "Um ônibus percorre 90 km em 3 horas. Qual é sua velocidade média?",
                },
              ];
        return { providerId: "fake", model: "fake", text: JSON.stringify({ items }) };
      },
      async testConnection() {},
    };
    const outcome = await generateQuestions(provider, request, { apiKey: "", model: "" });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.repairInstruction).toContain("REPAIR PASS");
    expect(calls[1]?.count).toBe(1);
    expect(outcome.result.valid).toHaveLength(2);
  });

  it("keeps the partial batch when repair fails", async () => {
    let calls = 0;
    const provider: AIProvider = {
      id: "fake",
      displayNameKey: "fake",
      defaultModel: "fake",
      modelPresets: [],
      capabilities: {
        generateQuestions: true,
        generateFlashcards: false,
        explain: false,
        vision: false,
        requiresApiKey: false,
      },
      async generate() {
        calls++;
        if (calls > 1) throw new Error("provider down");
        return {
          providerId: "fake",
          model: "fake",
          text: JSON.stringify({ items: [goodItem, obviousItem] }),
        };
      },
      async testConnection() {},
    };
    const outcome = await generateQuestions(provider, request, { apiKey: "", model: "" });
    expect(outcome.result.valid).toHaveLength(1);
  });
});
