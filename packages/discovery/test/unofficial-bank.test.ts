import { describe, expect, it } from "vitest";

import {
  QUESTION_PROVIDERS,
  catalogForMmmluSubject,
  classifyOabSubject,
  evaluateMmmluRow,
  evaluateOabRow,
  evaluatePoscompRow,
  getQuestionProvider,
  mmmluProvider,
  mmmluSubjectsForCatalog,
  oabProvider,
  parseTriviaQuestion,
  poscompProvider,
  triviaApiProvider,
  triviaCategoriesForCatalog,
  unofficialGateReason,
  type FetchLike,
} from "../src/index";

function mockFetch(handler: (url: string) => unknown) {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls.push(url);
    const body = handler(url);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

const mmmluRow = {
  Question: "Qual é o valor de sqrt(2) elevado ao quadrado?",
  A: "1",
  B: "2",
  C: "4",
  D: "sqrt(2)",
  Answer: "B",
  Subject: "elementary_mathematics",
};

describe("MMMLU provider", () => {
  it("allowlist maps gap subjects and excludes US law/moral/US subjects", () => {
    expect(catalogForMmmluSubject("professional_law")).toBeNull();
    expect(catalogForMmmluSubject("moral_scenarios")).toBeNull();
    expect(catalogForMmmluSubject("high_school_us_history")).toBeNull();
    expect(catalogForMmmluSubject("professional_accounting")).toBe("contabilidade");
    expect(catalogForMmmluSubject("formal_logic")).toBe("raciocinio-logico");
    expect(mmmluSubjectsForCatalog("informatica").map((s) => s.subject)).toContain(
      "computer_security",
    );
    // Subject audit 2026-12-24: economics is its own label, never
    // Administração (whose catalog modules contain no economics).
    expect(catalogForMmmluSubject("high_school_macroeconomics")).toBe("economia");
    expect(catalogForMmmluSubject("high_school_microeconomics")).toBe("economia");
    expect(mmmluSubjectsForCatalog("administracao").map((s) => s.subject)).not.toContain(
      "high_school_macroeconomics",
    );
    expect(mmmluSubjectsForCatalog("portugues")).toEqual([]);
    expect(evaluateMmmluRow({ ...mmmluRow, Subject: "professional_law" }, 1)).toBeNull();
  });

  it("parses a row as unofficial with MIT attribution and estimated difficulty", () => {
    const candidate = evaluateMmmluRow(mmmluRow, 2065);
    expect(candidate).toMatchObject({
      providerId: "mmmlu",
      externalId: "mmmlu:PT_BR:elementary_mathematics:2065",
      provenanceTier: "unofficial",
      sourceName: "MMMLU",
      difficulty: "easy",
      catalogSubjectId: "matematica",
    });
    expect(candidate?.explanation).toContain("MIT");
    expect(candidate?.payload).toEqual({ options: ["1", "2", "4", "sqrt(2)"], correctIndex: 1 });
  });

  it("gates incomplete alternatives, bad gabarito and missing context", () => {
    expect(evaluateMmmluRow({ ...mmmluRow, D: "" }, 1)).toBeNull();
    expect(evaluateMmmluRow({ ...mmmluRow, Answer: "E" }, 1)).toBeNull();
    expect(
      evaluateMmmluRow(
        { ...mmmluRow, Question: "De acordo com o texto acima, qual é a resposta?" },
        1,
      ),
    ).toBeNull();
    expect(evaluateMmmluRow({ ...mmmluRow, B: "1" }, 1)).toBeNull(); // duplicate alternative
  });

  it("searches one allowlisted subject batch and dedups/excludes banked ids", async () => {
    const { fetchFn, calls } = mockFetch(() => ({
      num_rows_total: 100,
      rows: [
        { row_idx: 10, row: { ...mmmluRow, Subject: "high_school_computer_science" } },
        { row_idx: 11, row: { ...mmmluRow, Subject: "high_school_computer_science" } },
        {
          row_idx: 12,
          row: {
            ...mmmluRow,
            Subject: "high_school_computer_science",
            Question: "O que é um algoritmo de ordenação estável?",
          },
        },
      ],
    }));
    const result = await mmmluProvider.searchQuestions(
      {
        count: 10,
        catalogSubjectId: "informatica",
        difficulty: "medium",
        seed: "test",
        excludeExternalIds: ["mmmlu:PT_BR:high_school_computer_science:12"],
      },
      { fetchFn, sleep: async () => undefined },
    );
    expect(calls[0]).toContain("openai%2FMMMLU");
    expect(calls[0]).toContain("PT_BR");
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.catalogSubjectId).toBe("informatica");
  });

  it("returns nothing for subjects it does not cover, without fetching", async () => {
    const { fetchFn, calls } = mockFetch(() => ({}));
    const result = await mmmluProvider.searchQuestions(
      { count: 5, catalogSubjectId: "direito-civil" },
      { fetchFn },
    );
    expect(result.candidates).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("The Trivia API provider", () => {
  const triviaRaw = {
    category: "science",
    id: "abc123",
    correctAnswer: "Isaac Newton",
    incorrectAnswers: ["Galileo Galilei", "Johannes Kepler", "Christiaan Huygens"],
    question: { text: "Who discovered the laws of gravity?" },
    type: "text_choice",
    difficulty: "easy",
    isNiche: false,
    explanation: "Newton formulated universal gravitation.",
  };

  it("only covers inglês/atualidades categories", () => {
    expect(triviaCategoriesForCatalog("ingles")).toContain("science");
    expect(triviaCategoriesForCatalog("atualidades")).toContain("society_and_culture");
    expect(triviaCategoriesForCatalog("matematica")).toEqual([]);
    expect(triviaCategoriesForCatalog("direito-penal")).toEqual([]);
  });

  it("parses as unofficial CC BY-NC with explanation and shuffled options", () => {
    const candidate = parseTriviaQuestion(triviaRaw, () => 0, "ingles");
    expect(candidate).toMatchObject({
      providerId: "trivia-api",
      externalId: "triviaapi:abc123",
      provenanceTier: "unofficial",
      sourceName: "The Trivia API",
      license: expect.stringContaining("CC BY-NC"),
    });
    expect(candidate?.explanation).toContain("Newton formulated");
    const payload = candidate?.payload as { options: string[]; correctIndex: number };
    expect(payload.options[payload.correctIndex]).toBe("Isaac Newton");
  });

  it("gates niche, non-text-choice, irrelevant category and incomplete options", () => {
    expect(parseTriviaQuestion({ ...triviaRaw, isNiche: true }, Math.random, "ingles")).toBeNull();
    expect(
      parseTriviaQuestion({ ...triviaRaw, type: "text_input" }, Math.random, "ingles"),
    ).toBeNull();
    expect(
      parseTriviaQuestion({ ...triviaRaw, category: "film_and_tv" }, Math.random, "ingles"),
    ).toBeNull();
    expect(
      parseTriviaQuestion({ ...triviaRaw, incorrectAnswers: ["Only one"] }, Math.random, "ingles"),
    ).toBeNull();
  });

  it("searches with family filter and text_choice type", async () => {
    const { fetchFn, calls } = mockFetch(() => [triviaRaw]);
    const result = await triviaApiProvider.searchQuestions(
      { count: 5, catalogSubjectId: "atualidades", difficulty: "easy" },
      { fetchFn, random: () => 0.5 },
    );
    expect(calls[0]).toContain("the-trivia-api.com/v2/questions");
    expect(calls[0]).toContain("types=text_choice");
    expect(calls[0]).toContain("contentFilter=family");
    expect(result.candidates).toHaveLength(1);
  });
});

describe("OAB provider (Tier B)", () => {
  const oabRow = {
    id: "2023-01_12",
    question_number: 12,
    exam_id: "2023-01",
    exam_year: "2023",
    question_type: "DIREITO CIVIL",
    nullified: false,
    question:
      "João celebrou contrato de compra e venda de imóvel com Maria. Considerando o Código Civil, assinale a opção correta sobre a obrigação de dar.",
    choices: { label: ["A", "B", "C", "D"], text: ["Um", "Dois", "Três", "Quatro"] },
    answerKey: 2,
  };

  it("parses typed rows as unofficial OAB/FGV with banca and year", () => {
    const candidate = evaluateOabRow(oabRow, "direito-civil");
    expect(candidate).toMatchObject({
      providerId: "oab",
      externalId: "oab:2023-01_12",
      provenanceTier: "unofficial",
      sourceName: "OAB/FGV",
      bancaNome: "OAB/FGV",
      year: 2023,
      catalogSubjectId: "direito-civil",
      difficulty: "hard",
    });
    expect(candidate?.explanation).toContain("direitos são da banca");
    expect(candidate?.payload).toEqual({
      options: ["Um", "Dois", "Três", "Quatro"],
      correctIndex: 2,
    });
  });

  it("filters nullified, wrong-subject and non-catalog typed rows", () => {
    expect(evaluateOabRow({ ...oabRow, nullified: true }, null)).toBeNull();
    expect(evaluateOabRow(oabRow, "direito-penal")).toBeNull();
    expect(evaluateOabRow({ ...oabRow, question_type: "ETHICS" }, null)).toBeNull();
    expect(evaluateOabRow({ ...oabRow, answerKey: 9 }, null)).toBeNull();
  });

  it("keyword-classifies unclassified rows only with a clear margin", () => {
    expect(
      classifyOabSubject(
        "Segundo a Constituição Federal, os direitos fundamentais e o habeas corpus protegem a liberdade.",
      ),
    ).toBe("direito-constitucional");
    expect(classifyOabSubject("Assinale a opção correta sobre o caso apresentado.")).toBeNull();
    const unclassified = evaluateOabRow(
      {
        ...oabRow,
        question_type: "nan",
        question:
          "Nos termos do Código Penal, o crime de furto e a pena de reclusão aplicável ao caso devem considerar a tipicidade da conduta.",
      },
      "direito-penal",
    );
    expect(unclassified?.catalogSubjectId).toBe("direito-penal");
  });

  it("searches typed variants first for the wanted direito subject", async () => {
    const { fetchFn, calls } = mockFetch(() => ({
      num_rows_total: 521,
      rows: [{ row_idx: 1, row: oabRow }],
    }));
    const result = await oabProvider.searchQuestions(
      { count: 5, catalogSubjectId: "direito-civil", seed: "x" },
      { fetchFn, sleep: async () => undefined },
    );
    expect(decodeURIComponent((calls[0] ?? "").replace(/\+/g, " "))).toContain("DIREITO CIVIL");
    expect(result.candidates).toHaveLength(1);
  });
});

describe("POSCOMP provider (Tier B)", () => {
  const poscompRow = {
    question: "Sobre estruturas de dados, assinale a alternativa correta quanto à pilha.",
    number: 56,
    id: "POSCOMP_2023_56",
    alternatives: ["A) Apenas I.", "B) Apenas II.", "C) I e II.", "D) Nenhuma.", "E) Todas."],
    associated_images: [],
    answer: "B",
    has_associated_images: false,
    alternatives_type: "string",
    subject: ["data_structures"],
  };

  it("parses as unofficial informática, stripping letter prefixes", () => {
    const candidate = evaluatePoscompRow(poscompRow);
    expect(candidate).toMatchObject({
      providerId: "poscomp",
      externalId: "poscomp:POSCOMP_2023_56",
      provenanceTier: "unofficial",
      sourceName: "POSCOMP",
      bancaNome: "POSCOMP",
      year: 2023,
      catalogSubjectId: "informatica",
    });
    expect(candidate?.payload).toEqual({
      options: ["Apenas I.", "Apenas II.", "I e II.", "Nenhuma.", "Todas."],
      correctIndex: 1,
    });
  });

  it("gates image rows and missing gabarito", () => {
    expect(evaluatePoscompRow({ ...poscompRow, has_associated_images: true })).toBeNull();
    expect(evaluatePoscompRow({ ...poscompRow, answer: null })).toBeNull();
  });

  it("only answers for informática", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ num_rows_total: 130, rows: [] }));
    const wrong = await poscompProvider.searchQuestions(
      { count: 5, catalogSubjectId: "matematica" },
      { fetchFn },
    );
    expect(wrong.candidates).toEqual([]);
    expect(calls).toEqual([]);
    const right = await poscompProvider.searchQuestions(
      { count: 5, catalogSubjectId: "informatica", seed: "y" },
      { fetchFn, sleep: async () => undefined },
    );
    expect(right.candidates).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe("unofficial wiring", () => {
  it("official providers come before unofficial, OpenTDB last", () => {
    expect(QUESTION_PROVIDERS.map((provider) => provider.id)).toEqual([
      "expanded-bank",
      "enem",
      "mmmlu",
      "oab",
      "poscomp",
      "trivia-api",
      "opentdb",
    ]);
    expect(getQuestionProvider("mmmlu")?.requiresApiKey).toBe(false);
    expect(getQuestionProvider("oab")?.requiresApiKey).toBe(false);
  });

  it("shared gate rejects figure references and unbalanced sqrt", () => {
    expect(unofficialGateReason("Observe a figura abaixo e responda.", ["a", "b"])).toBe(
      "figure_reference",
    );
    expect(unofficialGateReason("Qual é sqrt(2 + 3?", ["a", "b"])).toBe("unbalanced_math");
    expect(unofficialGateReason("Qual é sqrt(2) ao quadrado?", ["2", "4"])).toBeNull();
  });

  it("shared gate rejects inverted CEFET pattern, keeps transcribed table", () => {
    expect(
      unofficialGateReason(
        "A questão (49) refere-se ao seguinte mapa das migrações internas brasileiras. Os principais fluxos correspondem à década de",
        ["1950.", "1970.", "1990.", "2000."],
      ),
    ).toBe("figure_reference");
    expect(
      unofficialGateReason("Assinale a fase da divisão celular observada na célula.", [
        "Na figura, observam-se dois quiasmas no par 1.",
        "Na figura, observam-se três quiasmas.",
      ]),
    ).toBe("figure_reference");
    expect(
      unofficialGateReason(
        "A seguinte tabela mostra os preços: Produto A R$ 10,00, Produto B R$ 20,00, Produto C R$ 30,00, Produto D R$ 40,00. Qual é o mais caro?",
        ["A", "B", "C", "D"],
      ),
    ).toBeNull();
    expect(
      unofficialGateReason("Qual opção melhor descreve a falácia da figura de linguagem?", [
        "a",
        "b",
      ]),
    ).toBeNull();
  });
});

describe("label integrity (audit 2026-12-24)", () => {
  it("OAB shuffled labels / string nullified are rejected", () => {
    const row = {
      id: "2023-01_12",
      question_number: 12,
      exam_id: "2023-01",
      exam_year: "2023",
      question_type: "DIREITO CIVIL",
      nullified: false,
      question:
        "João celebrou contrato de compra e venda de imóvel com Maria. Considerando o Código Civil, assinale a opção correta.",
      choices: { label: ["B", "A", "C", "D"], text: ["Um", "Dois", "Três", "Quatro"] },
      answerKey: 2,
    };
    expect(evaluateOabRow(row, null)).toBeNull();
    expect(
      evaluateOabRow(
        {
          ...row,
          choices: { label: ["A", "B", "C", "D"], text: row.choices.text },
          nullified: "true",
        },
        null,
      ),
    ).toBeNull();
  });

  it("POSCOMP mislabeled alternative prefixes are rejected", () => {
    expect(
      evaluatePoscompRow({
        question: "Sobre estruturas de dados, assinale a alternativa correta quanto à pilha.",
        number: 56,
        id: "POSCOMP_2023_56",
        alternatives: ["B) Apenas I.", "A) Apenas II.", "C) I e II.", "D) Nenhuma.", "E) Todas."],
        associated_images: [],
        answer: "B",
        has_associated_images: false,
        alternatives_type: "string",
        subject: ["data_structures"],
      }),
    ).toBeNull();
  });
});
