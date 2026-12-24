import { describe, expect, it } from "vitest";

import {
  buildPrompt,
  geminiProvider,
  generateEssayCorrection,
  generateHint,
  generateMaterialTranscription,
  generatePhotoSolution,
  generateSummary,
  hintLeaksAnswer,
  jsonSchemaFor,
  openRouterProvider,
  planEssayCorrection,
  pollinationsProvider,
  snapCompetencyScore,
  validateEssayCorrection,
  validateMaterialTranscription,
  validatePhotoSolution,
  validateSummary,
  type FetchLike,
  type GenerationRequest,
} from "../src/index";

const base: GenerationRequest = {
  kind: "summary",
  subjectName: "Matemática",
  topicName: "Funções",
  difficulty: "medium",
  count: 1,
  locale: "pt-BR",
};

function mockFetch(handler: (url: string, body: string) => { status: number; body: unknown }) {
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const { status, body } = handler(url, init.body ?? "");
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

const chatBody = (text: string) => ({ choices: [{ message: { content: text } }] });

const summaryJson = JSON.stringify({
  title: "Funções do 1º grau",
  overview: "Uma função do 1º grau relaciona x e y de forma linear.",
  keyPoints: ["Forma f(x) = ax + b", "a é a taxa de variação", "b é o intercepto"],
  formulas: [{ label: "Forma geral", expression: "$f(x) = ax + b$" }],
  flashcards: [
    { front: "Qual é a forma geral?", back: "$f(x) = ax + b$" },
    { front: "O que é a?", back: "Taxa de variação" },
    { front: "O que é b?", back: "Intercepto em y" },
  ],
  studyTip: "Desenhe o gráfico com dois pontos.",
});

const essayJson = (scores: number[]) =>
  JSON.stringify({
    competencies: scores.map((score, index) => ({
      id: `C${index + 1}`,
      score,
      comment: `Comentário ${index + 1}`,
    })),
    strengths: ["Tese clara"],
    fixes: ["Detalhar a proposta"],
    weakestParagraph: { index: 2, rewrite: "Parágrafo reescrito.", why: "Mais coeso." },
    overallComment: "Bom texto, siga praticando.",
    total: 9999,
  });

describe("R1.8 summary prompt + validation", () => {
  it("builds a summary prompt from module metadata with school notation", () => {
    const prompt = buildPrompt({
      ...base,
      summary: {
        scope: "module",
        title: "Funções",
        submoduleNames: ["Função afim"],
        lessonTitles: ["Aula 1", "Aula 2"],
      },
    });
    expect(prompt.user).toContain("Summarize this study module: Funções");
    expect(prompt.user).toContain("Função afim");
    expect(prompt.user).toContain("Brazilian Portuguese");
    expect(prompt.user).toContain("LaTeX");
    expect(prompt.user).toContain("do not claim to quote");
  });

  it("validates a summary and rejects duplicate flashcards", () => {
    const draft = validateSummary(summaryJson);
    expect(draft.keyPoints).toHaveLength(3);
    expect(draft.flashcards).toHaveLength(3);
    expect(draft.formulas[0]?.expression).toContain("$f(x)");
    const duplicated = JSON.parse(summaryJson) as { flashcards: unknown[] };
    duplicated.flashcards = [
      duplicated.flashcards[0],
      duplicated.flashcards[0],
      duplicated.flashcards[0],
    ];
    expect(() => validateSummary(JSON.stringify(duplicated))).toThrowError(
      expect.objectContaining({ code: "invalid_response" }),
    );
  });

  it("generates a summary through the keyless provider", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: chatBody(summaryJson) }));
    const outcome = await generateSummary(
      pollinationsProvider,
      { ...base, summary: { scope: "lesson", title: "Função afim" } },
      { apiKey: "", model: "", fetchFn },
    );
    expect(outcome.result.title).toContain("Funções");
    expect(calls).toHaveLength(1);
  });
});

describe("R1.9 essay correction validation + chunking", () => {
  it("snaps scores to INEP levels and computes the total itself", () => {
    const correction = validateEssayCorrection(essayJson([150, 123, 80, 200, 30]));
    expect(correction.competencies.map((c) => c.score)).toEqual([160, 120, 80, 200, 40]);
    expect(correction.total).toBe(600);
    expect(snapCompetencyScore(-10)).toBe(0);
    expect(snapCompetencyScore(999)).toBe(200);
    expect(snapCompetencyScore(Number.NaN)).toBe(0);
  });

  it("rejects a correction missing a competency", () => {
    const parsed = JSON.parse(essayJson([120, 120, 120, 120, 120])) as {
      competencies: unknown[];
    };
    parsed.competencies = parsed.competencies.slice(0, 4);
    expect(() => validateEssayCorrection(JSON.stringify(parsed))).toThrowError(
      expect.objectContaining({ code: "invalid_response" }),
    );
  });

  it("plans a single call for a normal ENEM essay, chunks very long ones", () => {
    const normal = "Parágrafo de redação. ".repeat(120);
    expect(planEssayCorrection(normal, true)).toMatchObject({ singleCall: true, callCount: 1 });

    const long = Array.from(
      { length: 12 },
      (_, i) => `Parágrafo ${i}. ${"Texto ".repeat(220)}`,
    ).join("\n\n");
    const plan = planEssayCorrection(long, true);
    expect(plan.singleCall).toBe(false);
    expect(plan.chunks.length).toBeGreaterThan(1);
    expect(plan.callCount).toBe(plan.chunks.length + 1);
    for (const chunk of plan.chunks) expect(chunk.length).toBeLessThanOrEqual(7000);
    // BYOK budget fits more in one call.
    expect(planEssayCorrection(long.slice(0, 20_000), false).singleCall).toBe(true);
  });

  it("essay prompt asks for INEP levels and formative feedback", () => {
    const prompt = buildPrompt({
      ...base,
      kind: "essay_correction",
      subjectName: "Redação ENEM",
      essay: { theme: "Tema X", text: "Texto da redação." },
    });
    expect(prompt.user).toContain("0, 40, 80, 120, 160, 200");
    expect(prompt.user).toContain("not an official grade");
    expect(prompt.user).toContain("Texto da redação.");
  });

  it("generates a correction through a mocked provider", async () => {
    const { fetchFn } = mockFetch(() => ({
      status: 200,
      body: chatBody(essayJson([120, 160, 120, 160, 80])),
    }));
    const outcome = await generateEssayCorrection(
      pollinationsProvider,
      { ...base, kind: "essay_correction", essay: { text: "Redação." } },
      { apiKey: "", model: "", fetchFn },
    );
    expect(outcome.result.total).toBe(640);
  });
});

describe("R1.10 tutor + hint prompts and leak guard", () => {
  it("tutor prompt references the chosen and correct answers", () => {
    const prompt = buildPrompt({
      ...base,
      kind: "tutor",
      tutor: {
        mode: "explain_error",
        questionPrompt: "Quanto é 2+2?",
        options: ["3", "4"],
        chosenAnswer: "A) 3",
        correctAnswer: "B) 4",
        isCorrect: false,
      },
    });
    expect(prompt.user).toContain("The student chose: A) 3");
    expect(prompt.user).toContain("Correct answer: B) 4");
    const simple = buildPrompt({
      ...base,
      kind: "tutor",
      tutor: {
        mode: "simple",
        questionPrompt: "Quanto é 2+2?",
        correctAnswer: "B) 4",
      },
    });
    expect(simple.user).toContain("12 years old");
  });

  it("Slice 4: hint ladder levels + contrastive tutor for confident errors", () => {
    for (const [level, marker] of [
      [1, "HINT LEVEL 1"],
      [2, "HINT LEVEL 2"],
      [3, "parallel example"],
    ] as const) {
      const prompt = buildPrompt({
        ...base,
        kind: "hint",
        hint: { questionPrompt: "Quanto é 2+2?", options: ["3", "4"], level },
      });
      expect(prompt.user).toContain(marker);
      expect(prompt.user).toContain("never substitute");
      expect(prompt.user).not.toContain("Correct answer");
    }
    const contrastive = buildPrompt({
      ...base,
      kind: "tutor",
      tutor: {
        mode: "explain_error",
        questionPrompt: "Quanto é 2+2?",
        options: ["3", "4"],
        chosenAnswer: "A) 3",
        correctAnswer: "B) 4",
        isCorrect: false,
        confidence: "sure",
      },
    });
    expect(contrastive.user).toContain("hypercorrection");
    expect(contrastive.user).toContain("contrastive feedback");
  });

  it("hint prompt never contains the correct answer", () => {
    const prompt = buildPrompt({
      ...base,
      kind: "hint",
      hint: { questionPrompt: "Qual é a capital da França?", options: ["Londres", "Paris"] },
    });
    expect(prompt.user).not.toContain("Correct answer");
    expect(prompt.user).toContain("never state");
    expect(prompt.system).toContain("do not know the correct answer");
  });

  it("leak guard catches quotes and announcing phrasing, allows Socratic hints", () => {
    expect(hintLeaksAnswer("Pense: a resposta correta é Paris, capital da França.", "Paris")).toBe(
      true,
    );
    expect(hintLeaksAnswer("A alternativa B está certa.", null)).toBe(true);
    expect(
      hintLeaksAnswer(
        "Repare que a função é do tipo afim, com taxa constante de variação.",
        "taxa constante de variação linear",
      ),
    ).toBe(true);
    expect(
      hintLeaksAnswer(
        "Pense no que acontece com y quando x aumenta de 1 em 1. O que muda?",
        "a taxa de variação é constante",
      ),
    ).toBe(false);
  });

  it("generates a hint through a mocked provider", async () => {
    const { fetchFn } = mockFetch(() => ({
      status: 200,
      body: chatBody(JSON.stringify({ hint: "Pense na taxa.", guidingQuestion: "O que muda?" })),
    }));
    const outcome = await generateHint(
      pollinationsProvider,
      { ...base, kind: "hint", hint: { questionPrompt: "Pergunta?" } },
      { apiKey: "", model: "", fetchFn },
    );
    expect(outcome.result.hint).toContain("taxa");
  });
});

describe("R1.11 photo solution", () => {
  const photoJson = JSON.stringify({
    extractedText: "Quanto é 3 + 4?",
    steps: ["Some as parcelas.", "$3 + 4 = 7$"],
    finalAnswer: "B) 7",
    options: ["6", "7", "8"],
    correctIndex: 1,
    subjectGuess: "Matemática",
    topicGuess: "Adição",
  });

  it("validates a solution and drops an untrustworthy correct index", () => {
    const draft = validatePhotoSolution(photoJson);
    expect(draft.correctIndex).toBe(1);
    const bad = JSON.parse(photoJson) as Record<string, unknown>;
    bad.correctIndex = 9;
    expect(validatePhotoSolution(JSON.stringify(bad)).correctIndex).toBeNull();
  });

  it("keyless provider refuses images honestly, solves transcription", async () => {
    await expect(
      generatePhotoSolution(
        pollinationsProvider,
        {
          ...base,
          kind: "photo_solution",
          photo: { imageDataUrl: "data:image/jpeg;base64,AAAA" },
        },
        { apiKey: "", model: "", fetchFn: mockFetch(() => ({ status: 200, body: {} })).fetchFn },
      ),
    ).rejects.toMatchObject({ code: "unavailable" });

    const { fetchFn } = mockFetch(() => ({ status: 200, body: chatBody(photoJson) }));
    const outcome = await generatePhotoSolution(
      pollinationsProvider,
      { ...base, kind: "photo_solution", photo: { transcribedText: "Quanto é 3 + 4?" } },
      { apiKey: "", model: "", fetchFn },
    );
    expect(outcome.result.finalAnswer).toContain("7");
  });

  it("BYOK adapters send the image part (Gemini inlineData, OpenRouter image_url)", async () => {
    const gemini = mockFetch(() => ({
      status: 200,
      body: { candidates: [{ content: { parts: [{ text: photoJson }] } }] },
    }));
    await generatePhotoSolution(
      geminiProvider,
      {
        ...base,
        kind: "photo_solution",
        photo: { imageDataUrl: "data:image/jpeg;base64,QUJD" },
      },
      { apiKey: "key", model: "gemini-3.5-flash-lite", fetchFn: gemini.fetchFn },
    );
    const geminiBody = JSON.parse(gemini.calls[0]?.init.body ?? "{}") as {
      contents: { parts: Record<string, unknown>[] }[];
    };
    expect(geminiBody.contents[0]?.parts[1]).toEqual({
      inlineData: { mimeType: "image/jpeg", data: "QUJD" },
    });

    const openRouter = mockFetch(() => ({ status: 200, body: chatBody(photoJson) }));
    await generatePhotoSolution(
      openRouterProvider,
      {
        ...base,
        kind: "photo_solution",
        photo: { imageDataUrl: "data:image/jpeg;base64,QUJD" },
      },
      { apiKey: "key", model: "openrouter/free", fetchFn: openRouter.fetchFn },
    );
    const orBody = JSON.parse(openRouter.calls[0]?.init.body ?? "{}") as {
      messages: { content: unknown }[];
    };
    expect(JSON.stringify(orBody.messages[1]?.content)).toContain("image_url");
  });
});

describe("keyless model churn self-heal", () => {
  it("retries once with the catalog model after a 404 model error", async () => {
    const { fetchFn, calls } = mockFetch((url, body) => {
      if (url.endsWith("/models")) return { status: 200, body: [{ name: "new-model" }] };
      const parsed = JSON.parse(body) as { model: string };
      if (parsed.model !== "new-model") return { status: 404, body: { error: "gone" } };
      return { status: 200, body: chatBody(summaryJson) };
    });
    const outcome = await generateSummary(
      pollinationsProvider,
      { ...base, summary: { scope: "lesson", title: "Aula" } },
      { apiKey: "", model: "old-model", fetchFn },
    );
    expect(outcome.model).toBe("new-model");
    expect(calls).toHaveLength(3);
  });

  it("never retries a rate limit", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 402, body: { error: "limit" } }));
    await expect(
      generateSummary(
        pollinationsProvider,
        { ...base, summary: { scope: "lesson", title: "Aula" } },
        { apiKey: "", model: "", fetchFn },
      ),
    ).rejects.toMatchObject({ code: "rate_limit" });
    expect(calls).toHaveLength(1);
  });

  it("fits a long essay prompt inside the Classic char limit", async () => {
    const { fetchFn, calls } = mockFetch(() => ({
      status: 200,
      body: chatBody(essayJson([120, 120, 120, 120, 120])),
    }));
    await generateEssayCorrection(
      pollinationsProvider,
      { ...base, kind: "essay_correction", essay: { text: "a".repeat(30_000) } },
      { apiKey: "", model: "", fetchFn },
    );
    const body = JSON.parse(calls[0]?.init.body ?? "{}") as {
      messages: { content: string }[];
    };
    const total = body.messages.reduce((sum, message) => sum + message.content.length, 0);
    expect(total).toBeLessThanOrEqual(16_000);
  });

  it("schemas exist for every new kind", () => {
    for (const kind of [
      "summary",
      "essay_correction",
      "tutor",
      "hint",
      "photo_solution",
    ] as const) {
      const schema = jsonSchemaFor(kind, true);
      expect(schema.type).toBe("object");
      expect(schema.additionalProperties).toBe(false);
    }
  });
});

describe("material transcription (Slice 9)", () => {
  const transcriptionJson = JSON.stringify({
    title: "Fotossíntese",
    text: "Fotossíntese é o processo pelo qual as plantas produzem glicose.",
  });

  it("validates transcription and rejects malformed output", () => {
    expect(validateMaterialTranscription(transcriptionJson).title).toBe("Fotossíntese");
    expect(() => validateMaterialTranscription("{}")).toThrow();
  });

  it("prompt asks for faithful transcription, not solving", () => {
    const prompt = buildPrompt({
      ...base,
      kind: "material_transcription",
      photo: { imageDataUrl: "data:image/jpeg;base64,QUJD" },
    });
    expect(prompt.user).toContain("Transcribe ALL readable text faithfully");
    expect(prompt.user).toContain("Do not solve");
    expect(jsonSchemaFor("material_transcription", false)).toBeTruthy();
  });

  it("generates through a provider with the image part", async () => {
    const { fetchFn, calls } = mockFetch(() => ({
      status: 200,
      body: chatBody(transcriptionJson),
    }));
    const outcome = await generateMaterialTranscription(
      openRouterProvider,
      {
        ...base,
        kind: "material_transcription",
        photo: { imageDataUrl: "data:image/jpeg;base64,QUJD" },
      },
      { apiKey: "key", model: "openrouter/free", fetchFn },
    );
    expect(outcome.result.text).toContain("glicose");
    expect(JSON.stringify(calls[0]?.init.body)).toContain("image_url");
  });
});
