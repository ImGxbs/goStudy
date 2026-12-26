import { beforeEach, describe, expect, it } from "vitest";

import {
  ALL_PRACTICE_BANCAS,
  bancasForTrack,
  buildExpandedBankWhere,
  clearExpandedBankCache,
  estimateDifficulty,
  evaluateExpandedRow,
  expandedBankProvider,
  guessMateria,
  materiaForCatalogSubject,
  mergedQuestionReason,
  materiasForCatalogSubject,
  missingContextReason,
  parseEmbeddedAlternatives,
  selectExpandedCandidates,
  type FetchLike,
  type QuestionCandidate,
} from "../src/index";

const GOOD_TEXTO = [
  "Considere a função f(x) = 2x + 3 definida nos reais. O valor de f(4) é igual a:",
  "a) 8",
  "b) 9",
  "c) 11",
  "d) 12",
  "e) 14",
].join("\n");

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "fuvest-2023-q42",
    banca: "fuvest",
    banca_nome: "FUVEST",
    nivel: "vestibular",
    ano: 2023,
    prova: "1a fase",
    numero: 42,
    formato: "multipla_escolha",
    area: "matematica",
    materias: ["matematica"],
    texto: GOOD_TEXTO,
    alternativas: ["a", "b", "c", "d", "e"],
    gabarito: "c",
    gabarito_situacao: "oficial",
    tem_gabarito: true,
    confianca_texto: 95,
    flags: [],
    duplicata_de: null,
    pdf_url: "https://example.org/fuvest-2023.pdf",
    ...overrides,
  };
}

function candidate(overrides: Partial<QuestionCandidate> = {}): QuestionCandidate {
  return {
    providerId: "expanded-bank",
    externalId: "expanded:x1",
    type: "multiple_choice",
    prompt: "Quanto é dois mais dois, somando os valores apresentados?",
    explanation: null,
    difficulty: "medium",
    payload: { options: ["3", "4"], correctIndex: 1 },
    category: "matematica",
    attribution: "FUVEST 2023",
    license: "lic",
    sourceUrl: "https://example.org/p.pdf",
    hasImages: false,
    banca: "fuvest",
    bancaNome: "FUVEST",
    year: 2023,
    subjects: ["matematica"],
    ...overrides,
  };
}

describe("parseEmbeddedAlternatives", () => {
  it("parses line-start a)-e) alternatives completely", () => {
    const parsed = parseEmbeddedAlternatives(GOOD_TEXTO, ["a", "b", "c", "d", "e"]);
    expect(parsed?.statement).toContain("f(x) = 2x + 3");
    expect(parsed?.options).toEqual(["8", "9", "11", "12", "14"]);
  });

  it("parses (A)-(E) and inline alternatives", () => {
    const upper = [
      "Qual é a capital do Brasil, considerando a sede do governo federal?",
      "(A) São Paulo",
      "(B) Brasília",
      "(C) Rio de Janeiro",
      "(D) Salvador",
    ].join("\n");
    expect(parseEmbeddedAlternatives(upper, ["a", "b", "c", "d"])?.options[1]).toBe("Brasília");
    const inline =
      "Assinale a alternativa correta sobre o processo de fotossíntese nas plantas verdes. " +
      "a) ocorre só à noite b) produz oxigênio c) consome glicose d) dispensa luz";
    const parsed = parseEmbeddedAlternatives(inline, ["a", "b", "c", "d"]);
    expect(parsed?.options).toHaveLength(4);
    expect(parsed?.options[1]).toBe("produz oxigênio");
  });

  it("rejects incomplete or truncated alternatives", () => {
    const missing = GOOD_TEXTO.replace("\ne) 14", "");
    expect(parseEmbeddedAlternatives(missing, ["a", "b", "c", "d", "e"])).toBeNull();
    const truncated = GOOD_TEXTO.replace("e) 14", "e) o valor aproxima-se de...");
    expect(parseEmbeddedAlternatives(truncated, ["a", "b", "c", "d", "e"])).toBeNull();
    const empty = GOOD_TEXTO.replace("b) 9", "b)");
    expect(parseEmbeddedAlternatives(empty, ["a", "b", "c", "d", "e"])).toBeNull();
  });

  it("ignores an early a) mention inside the statement", () => {
    const texto = [
      "No item a) da questão anterior, o aluno marcou a resposta errada.",
      "Considerando esse erro, qual é o valor correto da expressão dada?",
      "a) 1",
      "b) 2",
      "c) 3",
      "d) 4",
    ].join("\n");
    const parsed = parseEmbeddedAlternatives(texto, ["a", "b", "c", "d"]);
    expect(parsed?.statement).toContain("item a)");
    expect(parsed?.options).toEqual(["1", "2", "3", "4"]);
  });
});

describe("evaluateExpandedRow gates", () => {
  it("accepts a clean official row with full provenance", () => {
    const result = evaluateExpandedRow(row());
    expect("candidate" in result).toBe(true);
    if (!("candidate" in result)) return;
    expect(result.candidate).toMatchObject({
      providerId: "expanded-bank",
      externalId: "expanded:fuvest-2023-q42",
      attribution: "FUVEST 2023",
      banca: "fuvest",
      year: 2023,
      difficulty: "hard",
      sourceUrl: "https://example.org/fuvest-2023.pdf",
    });
    expect(result.candidate.payload).toEqual({
      options: ["8", "9", "11", "12", "14"],
      correctIndex: 2,
    });
    expect(result.candidate.license.length).toBeLessThanOrEqual(120);
  });

  it.each([
    [{ tem_gabarito: false }, "no_gabarito"],
    [{ gabarito_situacao: "anulada" }, "gabarito_not_official"],
    [{ gabarito_situacao: "sem_gabarito" }, "gabarito_not_official"],
    [{ formato: "dissertativa" }, "format"],
    [{ duplicata_de: "outra-id" }, "duplicate"],
    [{ confianca_texto: 79 }, "low_confidence"],
    [{ confianca_texto: null }, "low_confidence"],
    [{ ano: null }, "missing_year"],
    [{ ano: 1998 }, "too_old"],
    [{ flags: ["fim_cortado"] }, "flagged"],
    [{ flags: ["bloco_curto"] }, "flagged"],
    [{ gabarito: "f" }, "gabarito_letter"],
    [{ alternativas: ["a", "c", "d"] }, "alternatives"],
    [{ texto: "Questão sem alternativas embutidas, apenas o enunciado completo aqui." }, "parse"],
  ])("rejects %o as %s", (overrides, reason) => {
    expect(evaluateExpandedRow(row(overrides))).toEqual({ reason });
  });

  it("rejects figure/table references and missing base texts", () => {
    const figure = row({
      alternativas: ["a", "b", "c", "d"],
      gabarito: "b",
      texto: [
        "Observe a figura abaixo e determine o valor do ângulo indicado no triângulo.",
        "a) 30 graus",
        "b) 45 graus",
        "c) 60 graus",
        "d) 90 graus",
      ].join("\n"),
    });
    expect(evaluateExpandedRow(figure)).toEqual({ reason: "figure_reference" });
    const baseText = row({
      alternativas: ["a", "b", "c", "d"],
      gabarito: "a",
      texto: [
        "Leia o texto a seguir e responda: qual é a ideia central do autor?",
        "a) a liberdade",
        "b) o medo",
        "c) a justiça",
        "d) o poder",
      ].join("\n"),
    });
    expect(evaluateExpandedRow(baseText)).toEqual({ reason: "base_text_missing" });
  });

  it("accepts a long statement whose base text is included", () => {
    const longText = "Era uma vez um reino distante onde todos viviam em harmonia. ".repeat(12);
    const result = evaluateExpandedRow(
      row({
        texto: [
          `Leia o texto a seguir. ${longText} Qual é o tema central do trecho apresentado?`,
          "a) harmonia",
          "b) guerra",
          "c) fome",
          "d) viagem",
        ].join("\n"),
        gabarito: "a",
        alternativas: ["a", "b", "c", "d"],
      }),
    );
    expect("candidate" in result).toBe(true);
  });

  it("maps clean certo/errado items to true_false and rejects messy ones", () => {
    const clean = evaluateExpandedRow(
      row({
        formato: "certo_errado",
        alternativas: ["c", "e"],
        gabarito: "c",
        texto:
          "Julgue o item a seguir, relativo à Constituição Federal de 1988 e seus princípios fundamentais.",
      }),
    );
    expect("candidate" in clean && clean.candidate.type).toBe("true_false");
    expect("candidate" in clean && clean.candidate.payload).toEqual({ correct: true });
    const messy = evaluateExpandedRow(
      row({ formato: "certo_errado", alternativas: ["c", "e"], gabarito: "a" }),
    );
    expect(messy).toEqual({ reason: "gabarito_letter" });
  });

  it("normalizes Indic-digit math from PDF layers (COTIL 2018 q22)", () => {
    const result = evaluateExpandedRow(
      row({
        banca: "cotil",
        ano: 2018,
        alternativas: ["a", "b", "c", "d"],
        gabarito: "b",
        texto: [
          "22. Sabendo que, em um triângulo retângulo de hipotenusa medindo 10, a tangente de um de seus ângulos agudos mede 2, quanto vale o seno desse mesmo ângulo?",
          "a)\n√ହ\nହ",
          "b)\nଶ√ହ\nହ",
          "c) √ହ\nଵ଴",
          "d)\nସ√ହ\nହ",
        ].join("\n"),
      }),
    );
    expect("candidate" in result).toBe(true);
    if (
      "candidate" in result &&
      result.candidate.payload &&
      "options" in result.candidate.payload
    ) {
      expect(result.candidate.payload.options).toEqual(["√5\n5", "2√5\n5", "√5\n10", "4√5\n5"]);
      expect(result.candidate.payload.correctIndex).toBe(1);
    }
  });

  it("rejects declared-subject mismatches for targeted fetches", () => {
    expect(evaluateExpandedRow(row(), { materia: "historia" })).toEqual({
      reason: "subject_mismatch",
    });
    expect("candidate" in evaluateExpandedRow(row({ materias: [] }), { materia: "historia" })).toBe(
      true,
    );
  });
});

describe("difficulty estimate and mappings", () => {
  it("estimates difficulty from banca tier, never as official data", () => {
    expect(
      estimateDifficulty({
        banca: "ita",
        nivel: "ime_ita",
        formato: "multipla_escolha",
        ano: 2022,
      }),
    ).toBe("hard");
    expect(
      estimateDifficulty({
        banca: "etec",
        nivel: "ingresso_tecnico",
        formato: "multipla_escolha",
        ano: 2022,
      }),
    ).toBe("easy");
    expect(
      estimateDifficulty({
        banca: "enem_inep",
        nivel: "enem",
        formato: "multipla_escolha",
        ano: 2022,
      }),
    ).toBe("medium");
    expect(
      estimateDifficulty({
        banca: "fuvest",
        nivel: "vestibular",
        formato: "multipla_escolha",
        ano: 2006,
      }),
    ).toBe("medium");
    expect(
      estimateDifficulty({
        banca: "desconhecida",
        nivel: "olimpiada",
        formato: "certo_errado",
        ano: 2022,
      }),
    ).toBe("medium");
  });

  it("maps tracks to bancas; concursos is military-only (honest limit)", () => {
    expect(bancasForTrack("enem")).toEqual(["enem_inep"]);
    expect(bancasForTrack("vestibulares")).toContain("fuvest");
    expect(bancasForTrack("vestibulares")).toContain("unicamp");
    expect(bancasForTrack("concursos")).toEqual([
      "espcex",
      "afa",
      "escola_naval",
      "efomm",
      "epcar",
    ]);
    expect(bancasForTrack("ensino-fundamental")).toContain("obmep");
    expect(bancasForTrack("ensino-fundamental")).toContain("etec");
    expect(bancasForTrack("ensino-fundamental")).toContain("cp2");
    // Slice 8 vestibulinhos: own banca first, similar pool after,
    // never ENEM/vestibular bancas; FAETEC/Militar/IFs similar only.
    expect(bancasForTrack("vestibulinho-etec")[0]).toBe("etec");
    expect(bancasForTrack("vestibulinho-cotuca")[0]).toBe("cotuca");
    expect(bancasForTrack("vestibulinho-cotil")[0]).toBe("cotil");
    expect(bancasForTrack("vestibulinho-pedro-ii")[0]).toBe("cp2");
    expect(bancasForTrack("vestibulinho-epcar")[0]).toBe("epcar");
    for (const trackId of [
      "vestibulinho-etec",
      "vestibulinho-cotuca",
      "vestibulinho-cotil",
      "vestibulinho-ifs",
      "vestibulinho-pedro-ii",
      "vestibulinho-militar",
      "vestibulinho-faetec",
      "vestibulinho-epcar",
    ]) {
      const bancas = bancasForTrack(trackId);
      expect(bancas.length, trackId).toBeGreaterThan(0);
      expect(bancas, trackId).not.toContain("enem_inep");
      expect(bancas, trackId).not.toContain("fuvest");
      expect(bancas, trackId).not.toContain("espcex");
    }
    expect(bancasForTrack("vestibulinho-faetec")).toEqual(bancasForTrack("vestibulinho-ifs"));
    // 2026-12-23 expansion: CEFET-MG (991 gated live) + other IFs
    // (181 gated) join every vestibulinho similar pool, own first.
    for (const trackId of [
      "vestibulinho-etec",
      "vestibulinho-ifs",
      "vestibulinho-faetec",
      "vestibulinho-militar",
    ]) {
      expect(bancasForTrack(trackId), trackId).toContain("cefetmg");
      expect(bancasForTrack(trackId), trackId).toContain("iffar");
    }
    expect(bancasForTrack("vestibulares")).toContain("fempar");
    expect(bancasForTrack("vestibulares")).toContain("ueg");
    // Bancas without official gabarito upstream are not drawn from.
    expect(ALL_PRACTICE_BANCAS).not.toContain("ufrgs");
    expect(ALL_PRACTICE_BANCAS).not.toContain("uel");
    expect(ALL_PRACTICE_BANCAS.length).toBeGreaterThanOrEqual(20);
  });

  it("maps catalog subjects to materias; uncovered subjects stay empty", () => {
    expect(materiaForCatalogSubject("matematica")).toBe("matematica");
    expect(materiasForCatalogSubject("ciencias-ef")).toContain("biologia");
    expect(materiasForCatalogSubject("redacao")).toEqual([]);
    expect(materiasForCatalogSubject("redacao-ef")).toEqual([]);
    expect(materiasForCatalogSubject("direito-penal")).toEqual([]);
    expect(materiaForCatalogSubject(null)).toBeNull();
  });

  it("guesses materia only with a clear keyword margin", () => {
    expect(
      guessMateria("A célula realiza fotossíntese e a mitose divide o DNA do organismo."),
    ).toBe("biologia");
    expect(guessMateria("Assinale a alternativa correta.")).toBeNull();
  });
});

describe("buildExpandedBankWhere", () => {
  it("encodes gates, banca set, materia and year floor", () => {
    const where = buildExpandedBankWhere({
      count: 10,
      bancas: ["fuvest", "unicamp"],
      materia: "matematica",
      minYear: 2010,
    });
    expect(where).toContain(`"tem_gabarito" = true`);
    expect(where).toContain(`"gabarito_situacao" = 'oficial'`);
    expect(where).toContain(`"confianca_texto" >= 80`);
    expect(where).toContain(`"duplicata_de" IS NULL`);
    expect(where).toContain(`"ano" >= 2010`);
    // Verified live: IN lists and list predicates are rejected
    // (HTTP 422); banca sets use parenthesized OR chains and
    // materia filtering is client-side.
    expect(where).toContain(`("banca" = 'fuvest' OR "banca" = 'unicamp')`);
    expect(where).not.toContain("IN (");
    expect(where).not.toContain("list_contains");
  });

  it("never interpolates unsafe request values", () => {
    const where = buildExpandedBankWhere({
      count: 10,
      bancas: ["fuvest' OR '1'='1"],
      materia: "x'; DROP",
      nivel: "vestibular",
    });
    expect(where).not.toContain("OR '1'");
    expect(where).not.toContain("DROP");
    expect(where).toContain(`"nivel" = 'vestibular'`);
  });
});

describe("selectExpandedCandidates", () => {
  const pool = [
    candidate({
      externalId: "expanded:1",
      prompt: "Questão fácil sobre funções do primeiro grau?",
      difficulty: "easy",
    }),
    candidate({
      externalId: "expanded:2",
      prompt: "Questão média sobre funções quadráticas e vértice?",
      difficulty: "medium",
    }),
    candidate({
      externalId: "expanded:3",
      prompt: "Questão difícil sobre logaritmos e exponenciais?",
      difficulty: "hard",
    }),
    candidate({
      externalId: "expanded:4",
      prompt: "Outra questão fácil sobre porcentagem e juros simples?",
      difficulty: "easy",
    }),
  ];

  it("dedups by id and statement and skips banked ids", () => {
    const dup = candidate({ externalId: "expanded:1", prompt: "Outro enunciado qualquer aqui?" });
    const samePrompt = candidate({ externalId: "expanded:9", prompt: pool[0]!.prompt });
    const selected = selectExpandedCandidates([...pool, dup, samePrompt], {
      count: 10,
      excludeExternalIds: ["expanded:2"],
      seed: "s1",
    });
    expect(selected.map((c) => c.externalId).sort()).toEqual([
      "expanded:1",
      "expanded:3",
      "expanded:4",
    ]);
  });

  it("balances difficulties when none is requested", () => {
    const selected = selectExpandedCandidates(pool, { count: 3, seed: "s1" });
    expect(selected.map((c) => c.difficulty).sort()).toEqual(["easy", "hard", "medium"]);
  });

  it("ranks exact difficulty first, then nearest", () => {
    const selected = selectExpandedCandidates(pool, { count: 3, difficulty: "hard", seed: "s1" });
    expect(selected[0]?.difficulty).toBe("hard");
    expect(selected[1]?.difficulty).toBe("medium");
  });

  it("keyword matches rank first; strict mode filters", () => {
    const ranked = selectExpandedCandidates(pool, {
      count: 4,
      keyword: "logaritmos",
      difficulty: "medium",
      seed: "s1",
    });
    expect(ranked[0]?.externalId).toBe("expanded:3");
    const strict = selectExpandedCandidates(pool, {
      count: 4,
      keyword: "logaritmos",
      keywordStrict: true,
      seed: "s1",
    });
    expect(strict.map((c) => c.externalId)).toEqual(["expanded:3"]);
  });

  it("seeded selection is deterministic", () => {
    const a = selectExpandedCandidates(pool, { count: 4, seed: "daily:2026-12-22" });
    const b = selectExpandedCandidates(pool, { count: 4, seed: "daily:2026-12-22" });
    expect(a.map((c) => c.externalId)).toEqual(b.map((c) => c.externalId));
  });
});

describe("expandedBankProvider fetch", () => {
  beforeEach(() => clearExpandedBankCache());

  function mockFetch(handler: (url: string, call: number) => { status: number; body: unknown }) {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      const { status, body } = handler(url, calls.length);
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

  const batch = (rows: Record<string, unknown>[], total: number) => ({
    num_rows_total: total,
    rows: rows.map((entry, index) => ({ row_idx: index, row: entry })),
  });
  const instantSleep = async () => undefined;

  it("fills from stratified parallel batches and reports the gated pool size", async () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      row({ id: `q${i}`, texto: GOOD_TEXTO.replace("f(4)", `f(${i + 2})`) }),
    );
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: batch(rows, 5105) }));
    const result = await expandedBankProvider.searchQuestions(
      { count: 10, bancas: ["fuvest"], materia: "matematica" },
      { fetchFn, sleep: instantSleep },
    );
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(calls[0]).toContain("datasets-server.huggingface.co/filter");
    expect(calls[0]).toContain("length=100");
    expect(decodeURIComponent(calls[0]!).replace(/\+/g, " ")).toContain(`"texto" LIKE`);
    expect(result.candidates).toHaveLength(10);
    expect(result.totalAvailable).toBe(5105);
    expect(expandedBankProvider.requiresApiKey).toBe(false);
  });

  it("samples a second batch at a random offset when the first is short", async () => {
    const first = [row({ id: "a1" }), row({ id: "a2", texto: GOOD_TEXTO.replace("f(4)", "f(9)") })];
    const second = Array.from({ length: 20 }, (_, i) =>
      row({ id: `b${i}`, texto: GOOD_TEXTO.replace("f(4)", `g(${i + 3})`) }),
    );
    const { fetchFn, calls } = mockFetch((_url, call) => ({
      status: 200,
      body: batch(call === 1 ? first : second, 4000),
    }));
    const result = await expandedBankProvider.searchQuestions(
      { count: 10, bancas: ["fuvest"] },
      { fetchFn, sleep: instantSleep, random: () => 0.5 },
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("offset=");
    expect(calls[1]).not.toContain("offset=0&");
    expect(result.candidates).toHaveLength(10);
  });

  it("filters materia client-side (endpoint rejects list predicates)", async () => {
    const rows = [row({ id: "m1" }), row({ id: "h1", materias: ["historia"] })];
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: batch(rows, 2) }));
    const result = await expandedBankProvider.searchQuestions(
      { count: 5, bancas: ["fuvest"], materia: "matematica", keywordStrict: true },
      { fetchFn, sleep: instantSleep },
    );
    expect(calls.length).toBeLessThanOrEqual(3);
    expect(decodeURIComponent(calls[0]!)).not.toContain(`"materias"`);
    expect(result.candidates.map((c) => c.externalId)).toEqual(["expanded:m1"]);
  });

  it("minCount stops fetching once the session need is met (thin ETEC pool)", async () => {
    // 15 accepted materia rows in batch 1: enough for a 10-question
    // Fixação (minCount 12) even though count asks for 45 surplus.
    // Before the fix this walked all 3 slow batches chasing surplus.
    const rows = Array.from({ length: 15 }, (_, i) =>
      row({
        id: `etec${i}`,
        banca: "etec",
        banca_nome: "ETEC",
        nivel: "ingresso_tecnico",
        texto: GOOD_TEXTO.replace("f(4)", `f(${i + 2})`),
      }),
    );
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: batch(rows, 1229) }));
    const result = await expandedBankProvider.searchQuestions(
      {
        count: 45,
        minCount: 12,
        bancas: ["etec", "cotuca", "cotil", "cp2", "ifes"],
        materia: "matematica",
      },
      { fetchFn, sleep: instantSleep },
    );
    expect(calls).toHaveLength(1);
    expect(result.candidates.length).toBeGreaterThanOrEqual(12);
    expect(result.candidates.every((c) => c.difficulty === "easy")).toBe(true);
  });

  it("empty pool terminates with zero candidates, no retry loop", async () => {
    const { fetchFn, calls } = mockFetch(() => ({ status: 200, body: batch([], 0) }));
    const result = await expandedBankProvider.searchQuestions(
      {
        count: 45,
        minCount: 12,
        bancas: ["etec", "cotuca", "cotil", "cp2", "ifes"],
        materia: "matematica",
      },
      { fetchFn, sleep: instantSleep },
    );
    expect(result.candidates).toEqual([]);
    // Materia variant + widened variant, then stop (total 0).
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("slow source is bounded by the total timeout, partial kept", async () => {
    const fetchFn: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")), {
          once: true,
        });
      });
    const started = Date.now();
    await expect(
      expandedBankProvider.searchQuestions(
        { count: 45, minCount: 12, bancas: ["etec"], materia: "matematica" },
        { fetchFn, sleep: instantSleep, totalTimeoutMs: 60 },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("retries once on timeout, then surfaces a typed error", async () => {
    let attempts = 0;
    const fetchFn: FetchLike = async () => {
      attempts += 1;
      throw new Error("socket hang up");
    };
    await expect(
      expandedBankProvider.searchQuestions(
        { count: 5, bancas: ["fuvest"] },
        { fetchFn, sleep: instantSleep, timeoutMs: 10 },
      ),
    ).rejects.toMatchObject({ code: "network" });
    expect(attempts).toBe(2);
  });
});

describe("live-observed formats (2026-12-22 samples)", () => {
  it("parses bracket alternatives [A]..[E] inline (EsPCEx shape)", () => {
    const texto =
      "2\nUm cozinheiro necessita preparar café com leite a uma temperatura dada. " +
      "A temperatura inicial do leite deve ser de:\n[A] 62°C [B] 40°C [C] 35°C [D] 11°C [E] 7°C";
    const parsed = parseEmbeddedAlternatives(texto, ["a", "b", "c", "d", "e"]);
    expect(parsed?.options).toEqual(["62°C", "40°C", "35°C", "11°C", "7°C"]);
    expect(parsed?.statement.startsWith("Um cozinheiro")).toBe(true);
  });

  it("parses bare uppercase-letter alternatives (ENEM/UnB shape)", () => {
    const texto = [
      "Questão 2",
      "Supondo que seja necessário dar um título para esse processo, a alternativa que melhor traduziria o processo seria:",
      "A Concentração média de álcool no sangue ao longo do dia.",
      "B Variação da frequência da ingestão de álcool ao longo das horas.",
      "C Concentração mínima de álcool no sangue a partir de diferentes dosagens.",
      "D Estimativa de tempo necessário para metabolizar diferentes quantidades de álcool.",
      "E Representação gráfica da distribuição de frequência de álcool em determinada hora.",
    ].join("\n");
    const parsed = parseEmbeddedAlternatives(texto, ["a", "b", "c", "d", "e"]);
    expect(parsed?.options).toHaveLength(5);
    expect(parsed?.statement).not.toContain("Questão 2");
  });

  it("parses 'A - ' alternatives and strips QUESTÃO prefix (ENCCEJA shape)", () => {
    const texto = [
      "QUESTÃO 1",
      "Um pedaço de maçã escurece em contato com o ar, devido a uma reação química chamada oxidação. Essa providência é adequada porque o",
      "A - ácido do limão retarda a oxidação da maçã.",
      "B - ácido do limão impede a decomposição da maçã.",
      "C - óxido do limão ajuda no branqueamento da maçã.",
      "D - óxido do limão facilita a oxidação da maçã.",
    ].join("\n");
    const parsed = parseEmbeddedAlternatives(texto, ["a", "b", "c", "d"]);
    expect(parsed?.options[0]).toContain("ácido do limão retarda");
    expect(parsed?.statement.startsWith("Um pedaço")).toBe(true);
  });

  it("cuts the next question's base text appended after the last option", () => {
    const result = evaluateExpandedRow(
      row({
        banca: "cp2",
        banca_nome: "Colégio Pedro II",
        nivel: "ingresso_tecnico",
        materias: [],
        alternativas: ["A", "B", "C", "D"],
        gabarito: "A",
        texto: [
          "02",
          "No segundo quadrinho, a expressão empregada tem sentido de",
          "A) surpresa.",
          "B) posse.",
          "C) horror.",
          "D) nojo.",
          "O texto a seguir servirá de base para responder às questões de 03 a 08.",
          "Nossa rua tem um problema e muitos outros trechos longos do diário dos personagens.",
        ].join("\n"),
      }),
    );
    // Comic reference without the comic: rejected as missing context.
    expect(result).toEqual({ reason: "figure_reference" });
  });

  it("rejects leaked discursive answer keys and long gabaritos", () => {
    const leaked = evaluateExpandedRow(
      row({
        banca: "unicamp",
        gabarito: "a) (3 pontos) Sabemos que o comprimento da aresta é igual a 6 cm...",
        texto: [
          "12. Seja um cubo com aresta de comprimento 6 cm e sejam M o ponto médio de BC.",
          "a) Calcule os comprimentos dos segmentos CK e DL.",
          "b) Calcule o volume do sólido com vértices dados.",
          "Resposta Esperada",
          "a) (3 pontos) Sabemos que o comprimento da aresta é igual a 6 cm.",
        ].join("\n"),
      }),
    );
    expect(leaked).toEqual({ reason: "parse" });
  });

  it("rejects certo/errado base-text fragments, accepts standalone items", () => {
    const fragment = evaluateExpandedRow(
      row({
        banca: "pas_unb",
        formato: "certo_errado",
        alternativas: [],
        gabarito: "C",
        materias: [],
        texto:
          "13\ncampesino apareció en el umbral y dijo que el campanero no está aquí, soy yo quien ha hecho sonar la campana.",
      }),
    );
    expect(fragment).toEqual({ reason: "parse" });
    const standalone = evaluateExpandedRow(
      row({
        banca: "pas_unb",
        formato: "certo_errado",
        alternativas: [],
        gabarito: "E",
        materias: [],
        texto:
          "Julgue o item a seguir, relativo aos direitos e garantias fundamentais previstos na Constituição Federal de 1988.",
      }),
    );
    expect("candidate" in standalone && standalone.candidate.payload).toEqual({ correct: false });
  });

  it("rejects short português questions pointing at a missing base text", () => {
    const result = evaluateExpandedRow(
      row({
        materias: ["portugues"],
        alternativas: ["A", "B", "C", "D", "E"],
        gabarito: "C",
        texto: [
          "01 A reação caracterizada como uma espécie de felicidade pensativa justifica-se, no texto, pelo fato de que o filme a que o autor assistiu",
          "a) convenceu-o de que a experiência das paixões não é incompatível com os progressos.",
          "b) convenceu-o de que arriscar a vida não vale a pena porque é prudente nos pouparmos.",
          "c) proporcionou-lhe um exemplo de prazer vital e intenso, ao mesmo tempo em que o fez refletir.",
          "d) proporcionou-lhe um prazer tão intenso que passou a defender a lucidez dos tempos.",
          "e) proporcionou-lhe um estado de grande satisfação e o fez concluir pela preservação.",
        ].join("\n"),
      }),
    );
    expect(result).toEqual({ reason: "base_text_missing" });
  });

  it("accepts uppercase alternativas/gabarito and short banca attribution", () => {
    const result = evaluateExpandedRow(
      row({ banca_nome: "Fuvest (USP)", alternativas: ["A", "B", "C", "D", "E"], gabarito: "C" }),
    );
    expect("candidate" in result && result.candidate.attribution).toBe("FUVEST 2023");
    // bancaNome is the short display name, never the long dataset
    // name: it feeds bancaPriority own/similar classification.
    expect("candidate" in result && result.candidate.bancaNome).toBe("FUVEST");
    const etec = evaluateExpandedRow(
      row({
        id: "etec-2024-1s-q001",
        banca: "etec",
        banca_nome: "Vestibulinho ETEC (Centro Paula Souza)",
        nivel: "ingresso_tecnico",
        ano: 2024,
      }),
    );
    expect("candidate" in etec && etec.candidate.bancaNome).toBe("ETEC");
    expect("candidate" in etec && etec.candidate.attribution).toBe("ETEC 2024");
  });
});

describe("bank maximization (audit 2026-12-23)", () => {
  it("adds UEM/UFSC to vestibulares + ensino-medio with corrected seeds", async () => {
    const { EXPANDED_BANCAS, bancaInfo, certoErradoBancasForTrack } = await import("../src/index");
    expect(bancasForTrack("vestibulares")).toContain("uem");
    expect(bancasForTrack("vestibulares")).toContain("ufsc");
    expect(bancasForTrack("ensino-medio")).toContain("uem");
    expect(bancasForTrack("ensino-medio")).toContain("ufsc");
    expect(ALL_PRACTICE_BANCAS).toContain("uem");
    // Wrong-level / zero-gated bancas stay out.
    expect(ALL_PRACTICE_BANCAS).not.toContain("ufrj_calculo");
    expect(ALL_PRACTICE_BANCAS).not.toContain("colegio_naval");
    expect(EXPANDED_BANCAS).toHaveLength(33);
    // Stale approxGated seeds corrected to audit live counts.
    expect(bancaInfo("pas_unb")?.approxGated).toBe(155);
    expect(bancaInfo("fempar")?.approxGated).toBe(88);
    expect(bancaInfo("ueg")?.approxGated).toBe(0);
    expect(bancaInfo("ifsul")?.approxGated).toBe(0);
    expect(bancaInfo("ifpe")?.approxGated).toBe(28);
    expect(bancaInfo("ifg")?.approxGated).toBe(32);
    expect(bancaInfo("ifpa")?.approxGated).toBe(43);
    expect(bancaInfo("iffar")?.approxGated).toBe(40);
    expect(bancaInfo("ifsc")?.approxGated).toBe(38);
    expect(bancaInfo("uem")?.approxGated).toBe(7);
    expect(bancaInfo("ufsc")?.approxGated).toBe(1);
    expect(bancaInfo("unb")?.approxGatedCertoErrado).toBe(2220);
    expect(bancaInfo("pas_unb")?.approxGatedCertoErrado).toBe(2439);
    // Certo/errado honesty: vestibulares both, ensino-medio PAS
    // only, never concursos/vestibulinho/ENEM.
    expect(certoErradoBancasForTrack("vestibulares")).toEqual(["unb", "pas_unb"]);
    expect(certoErradoBancasForTrack("ensino-medio")).toEqual(["pas_unb"]);
    for (const track of ["concursos", "enem", "vestibulinho-etec", "ensino-fundamental", null]) {
      expect(certoErradoBancasForTrack(track)).toEqual([]);
    }
  });

  it("rejects somatória instead of faking it as multiple choice", () => {
    expect(
      evaluateExpandedRow(row({ formato: "somatoria", gabarito: "21", alternativas: [] })),
    ).toEqual({ reason: "format" });
    expect(evaluateExpandedRow(row({ formato: "discursiva" }))).toEqual({ reason: "format" });
  });

  it("last-resort floors are hard: year>=2000, confidence>=70, official, no duplicates", () => {
    // Default gates unchanged.
    expect(evaluateExpandedRow(row({ ano: 2004 }))).toEqual({ reason: "too_old" });
    expect(evaluateExpandedRow(row({ confianca_texto: 75 }))).toEqual({
      reason: "low_confidence",
    });
    // Year leg: 2000-2004 admitted only when explicitly requested,
    // with a provenance note and official tier.
    const old = evaluateExpandedRow(row({ ano: 2002 }), { minYear: 2000 });
    expect("candidate" in old && old.candidate.provenanceTier).toBe("official");
    expect("candidate" in old && old.candidate.provenanceNote).toContain("último recurso");
    expect("candidate" in old && old.candidate.provenanceNote).toContain("2002");
    // Below the floor is rejected however the caller asks.
    expect(evaluateExpandedRow(row({ ano: 1999 }), { minYear: 1990 })).toEqual({
      reason: "too_old",
    });
    // Confidence leg: 70-79 admitted only when explicitly
    // requested (non-formula text), labeled; below 70 never.
    const prose = row({
      confianca_texto: 72,
      texto: [
        "Durante o período colonial brasileiro, a economia açucareira organizou a sociedade do litoral nordestino. Esse modelo produtivo dependia principalmente de:",
        "a) mão de obra escravizada e latifúndios",
        "b) pequenas propriedades familiares",
        "c) trabalho assalariado urbano",
        "d) cooperativas de artesãos livres",
        "e) mineração de ouro em larga escala",
      ].join("\n"),
      materias: ["historia"],
    });
    const relaxed = evaluateExpandedRow(prose, { minConfidence: 70 });
    expect("candidate" in relaxed && relaxed.candidate.provenanceNote).toContain(
      "confiança reduzida",
    );
    expect(evaluateExpandedRow({ ...prose, confianca_texto: 69 }, { minConfidence: 60 })).toEqual({
      reason: "low_confidence",
    });
    // Formula-dense rows stay rejected under confidence relaxation.
    expect(evaluateExpandedRow(row({ confianca_texto: 72 }), { minConfidence: 70 })).toEqual({
      reason: "low_confidence",
    });
    // Relaxation never admits duplicates or non-official gabarito.
    expect(evaluateExpandedRow(row({ ano: 2002, duplicata_de: "x" }), { minYear: 2000 })).toEqual({
      reason: "duplicate",
    });
    expect(
      evaluateExpandedRow(row({ ano: 2002, gabarito_situacao: "sem_gabarito" }), { minYear: 2000 }),
    ).toEqual({ reason: "gabarito_not_official" });
    // Default-gate rows carry no relaxation note.
    const strict = evaluateExpandedRow(row());
    expect("candidate" in strict && strict.candidate.provenanceNote).toBeNull();
    expect("candidate" in strict && strict.candidate.provenanceTier).toBe("official");
  });

  it("where clause clamps relaxed gates to the hard floors", () => {
    const where = buildExpandedBankWhere({
      count: 5,
      bancas: ["espcex"],
      formato: "multipla_escolha",
      minYear: 1990,
      minConfidence: 50,
    });
    expect(where).toContain(`"ano" >= 2000`);
    expect(where).toContain(`"confianca_texto" >= 70`);
    expect(where).toContain(`"gabarito_situacao" = 'oficial'`);
    expect(where).toContain(`"duplicata_de" IS NULL`);
    const certo = buildExpandedBankWhere({
      count: 5,
      bancas: ["unb", "pas_unb"],
      formato: "certo_errado",
    });
    expect(certo).toContain(`"formato" = 'certo_errado'`);
    expect(certo).toContain(`"confianca_texto" >= 80`);
    expect(certo).toContain(`"ano" >= 2005`);
  });

  it("certo/errado provider search requests certo_errado batches and stops at minCount", async () => {
    clearExpandedBankCache();
    const rows = Array.from({ length: 12 }, (_, i) =>
      row({
        id: `pas${i}`,
        banca: "pas_unb",
        banca_nome: "PAS UnB",
        formato: "certo_errado",
        alternativas: [],
        gabarito: i % 2 ? "E" : "C",
        materias: ["historia"],
        texto: `Julgue o item ${i} a seguir, relativo ao processo de independência do Brasil e à formação do Estado nacional no século XIX.`,
      }),
    );
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          num_rows_total: 4659,
          rows: rows.map((entry, index) => ({ row_idx: index, row: entry })),
        }),
        text: async () => "",
      };
    };
    const result = await expandedBankProvider.searchQuestions(
      {
        count: 20,
        minCount: 4,
        bancas: ["unb", "pas_unb"],
        formato: "certo_errado",
        materia: "historia",
      },
      { fetchFn, sleep: async () => undefined },
    );
    expect(calls).toHaveLength(1);
    expect(decodeURIComponent(calls[0]!).replace(/\+/g, " ")).toContain(
      `"formato" = 'certo_errado'`,
    );
    expect(result.candidates.length).toBeGreaterThanOrEqual(4);
    expect(result.candidates.every((c) => c.type === "true_false")).toBe(true);
    expect(result.candidates.every((c) => c.provenanceTier === "official")).toBe(true);
    // Dedup by external id in selection.
    expect(new Set(result.candidates.map((c) => c.externalId)).size).toBe(result.candidates.length);
  });
});

describe("mergedQuestionReason single-neighbour calibration (seed audit 2026-12-24)", () => {
  it("catches one swallowed header inside an alternative", () => {
    expect(
      mergedQuestionReason("Assinale a alternativa correta sobre o texto.", [
        "seguia a mãe.",
        "ficava em casa.",
        "Questão 12 Um trem parte da estação central.",
      ]),
    ).toBe("merged-questions");
  });

  it("catches one prior alternatives block inside the statement, any marker style", () => {
    expect(
      mergedQuestionReason(
        "Questão anterior sobre história.\na) um\nb) dois\nc) três\nd) quatro\nAgora responda sobre geografia.",
        ["um", "dois", "três", "quatro"],
      ),
    ).toBe("merged-questions");
  });

  it("catches next texto-base tail in the last alternative and page footers", () => {
    expect(
      mergedQuestionReason("De acordo com o texto, é correto afirmar que", [
        "a tese é verdadeira.",
        "a tese é falsa.\nTEXTO IV\nApelo\nAmanhã faz um mês.",
      ]),
    ).toBe("merged-questions");
    expect(mergedQuestionReason("Enunciado limpo.", ["3\n• 18 •", "4"])).toBe("exam-footer");
  });

  it("keeps clean questions and base-text range instructions", () => {
    expect(
      mergedQuestionReason(
        "Leia o texto para responder às questões de 21 a 24.\nTexto-base completo aqui.\nDe acordo com o texto, o autor defende que",
        ["a tese central.", "outra tese."],
      ),
    ).toBeNull();
    expect(
      mergedQuestionReason("Considere f(x) = 2x + 3. O valor de f(4) é", ["8", "9", "11"]),
    ).toBeNull();
  });

  it("keeps legitimate cross-references to sibling slots (ETEC booklets)", () => {
    expect(
      mergedQuestionReason(
        "Utilize a tabela para responder à questão 35.\nNessas condições, o valor aproximado do ângulo é",
        ["11º.", "15º.", "18º.", "22º.", "25º."],
      ),
    ).toBeNull();
    expect(
      mergedQuestionReason(
        "Um composto iônico em que seus íons se encontram dissolvidos em água, como descrito na questão 07. Assinale a alternativa que apresenta a fórmula desse composto.",
        ["CaCl₂", "Ca₂Cl₂", "Ca₂Cl"],
      ),
    ).toBeNull();
    // A real swallowed header is still caught.
    expect(
      mergedQuestionReason("Enunciado limpo. Questão 36 Um trem parte da estação.", ["a", "b"]),
    ).toBe("merged-questions");
  });

  it("treats a parenthesized neighbour header as merged, own header as clean", () => {
    expect(
      mergedQuestionReason("Assinale a alternativa correta.", [
        "seguia a mãe.",
        "Questão (12) Um trem parte da estação central.",
      ]),
    ).toBe("merged-questions");
    // CEFET own header: not merged — the figure gate judges it.
    expect(
      mergedQuestionReason(
        "A questão (49) refere-se ao seguinte mapa das migrações internas brasileiras.",
        ["1950.", "1970."],
      ),
    ).toBeNull();
  });
});

describe("missingContextReason figure detector (seed figure audit 2026-12-24)", () => {
  it("rejects the inverted CEFET pattern and plural/deictic data references", () => {
    // CEFET-MG 2011 Q49 / 2018 Q54 / 2008 Q54 shapes.
    expect(
      missingContextReason(
        "A questão (49) refere-se ao seguinte mapa das migrações internas brasileiras. Os principais fluxos migratórios representados correspondem à década de",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "A questão (54) refere-se ao mapa de vetores logísticos do Brasil. Analisando-se o cartograma, é INCORRETO afirmar que o vetor logístico",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "Analise os mapas dos movimentos migratórios no Brasil, no período 1940–2000. Sobre esses movimentos, é correto afirmar que a região",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "Observe os gráficos. Com base nos gráficos, assinale a alternativa correta.",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason("De acordo com o infográfico, assinale a alternativa correta."),
    ).toBe("figure_reference");
  });

  it("keeps a rescued figure row carrying a renderable hosted image", () => {
    const sha = "b".repeat(64);
    expect(
      missingContextReason(
        `Observe o gráfico a seguir. ![figura|800x600](https://raw.githubusercontent.com/ImGxbs/goStudy/main/${sha}.webp) Assinale a alternativa correta.`,
      ),
    ).toBeNull();
    // http/SVG are not renderable on device and never exempt.
    expect(
      missingContextReason(
        "Observe o gráfico a seguir. ![figura](http://example.org/g.png) Assinale.",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "Observe o gráfico a seguir. ![figura](https://example.org/g.svg) Assinale.",
      ),
    ).toBe("figure_reference");
  });

  it("keeps transcribed tables, figura de linguagem and generic tabela periódica", () => {
    expect(
      missingContextReason(
        "A seguinte tabela mostra os preços: Produto A R$ 10,00, Produto B R$ 20,00, Produto C R$ 30,00, Produto D R$ 40,00. Qual é o produto mais caro?",
      ),
    ).toBeNull();
    expect(
      missingContextReason(
        "Observe, a seguir, a quantidade de porções (tabela 1) e o valor de cada item (tabela 2). Tabela 1: Pequeno 1 1 1 1, Médio 2 1 2 1, Grande 3 2 2 2. Qual é o preço da marmita média?",
      ),
    ).toBeNull();
    expect(
      missingContextReason(
        "No trecho, temos a presença da figura de linguagem denominada antítese. Assinale a alternativa que apresenta o termo complementar.",
      ),
    ).toBeNull();
    expect(
      missingContextReason(
        "Na Tabela Periódica, os elementos aparecem representados por um símbolo acompanhado do número atômico e do número de massa. Qual é o símbolo do ferro?",
      ),
    ).toBeNull();
    // Hypothetical elements placed in the table: positions are the image.
    expect(
      missingContextReason(
        "A representação a seguir corresponde à parte superior da tabela periódica, na qual as letras não correspondem aos verdadeiros símbolos dos elementos hipotéticos A, B e C.",
      ),
    ).toBe("figure_reference");
  });
});

describe("missingContextReason figure detector (full-seed audit 2026-12-25)", () => {
  it("rejects systematic misses: histograma, heredograma, circuito, anúncio, rótulo", () => {
    expect(
      missingContextReason(
        "As despesas feitas por esses alunos estão representadas no histograma abaixo. Com base nessas informações, é correto afirmar que",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "O heredograma abaixo mostra homens afetados por uma doença causada por um gene mutado.",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "Suponha que o circuito elétrico mostrado seja alimentado por uma fonte de tensão U. Qual é o máximo valor da tensão?",
      ),
    ).toBe("figure_reference");
    expect(missingContextReason("Examine o anúncio. No contexto do anúncio, a frase")).toBe(
      "figure_reference",
    );
    expect(
      missingContextReason(
        "As informações nutricionais contidas nos rótulos desses produtos estão indicadas nas imagens.",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason(
        "Considere que cada um dos quadradinhos que formam a malha quadriculada abaixo tem área igual a 1. Qual é a área do pentágono em destaque?",
      ),
    ).toBe("figure_reference");
    expect(
      missingContextReason("A figura ilustra o projeto visual para confecção de uma medalha."),
    ).toBe("figure_reference");
    expect(
      missingContextReason("Considerando a figura, a faixa do microespectro em que a alga"),
    ).toBe("figure_reference");
    expect(
      missingContextReason("Dois objetos são colocados para flutuar, conforme ilustração. I II"),
    ).toBe("figure_reference");
  });

  it("keeps transcribed data and widened-list false friends", () => {
    expect(
      missingContextReason(
        "A seguinte tabela mostra os preços: Produto A R$ 10,00, Produto B R$ 20,00, Produto C R$ 30,00, Produto D R$ 40,00.",
      ),
    ).toBeNull();
    expect(
      missingContextReason(
        "Descrição da figura: um triângulo retângulo de catetos 3 e 4 e hipotenusa 5. Qual é a área?",
      ),
    ).toBeNull();
    expect(
      missingContextReason("A estrutura social brasileira mudou ao longo do século XX."),
    ).toBeNull();
    expect(
      missingContextReason("O aparelho digestório humano é formado por órgãos e glândulas."),
    ).toBeNull();
  });
});

describe("missingContextReason support-text detector (Gabriel 2026-12-24)", () => {
  it("rejects genre-noun stems whose base text is absent", () => {
    // Simulado case: stem alone, fable never attached.
    expect(missingContextReason("De acordo com a fábula,")).toBe("base_text_missing");
    expect(missingContextReason("Escolha a alternativa que se aplica ao poema.")).toBe(
      "base_text_missing",
    );
    expect(
      missingContextReason("Ainda sobre o poema de Adélia Prado, assinale a afirmação CORRETA."),
    ).toBe("base_text_missing");
    expect(missingContextReason("Na letra dessa canção, ocorre")).toBe("base_text_missing");
    expect(
      missingContextReason("A palavra destacada no segundo parágrafo indica um efeito de"),
    ).toBe("base_text_missing");
    expect(missingContextReason("O eu lírico apresenta uma concepção de casamento")).toBe(
      "base_text_missing",
    );
  });

  it("keeps stems carrying the base text or a quoted passage", () => {
    const fable = `Leia a resenha para responder às questões 49 e 50. ${"Ping adorava flores e tudo que plantava floria lindamente no reino. ".repeat(6)}De acordo com a fábula,`;
    expect(missingContextReason(fable)).toBeNull();
    expect(
      missingContextReason(
        "No trecho “Os bares estão cheios de almas tão vazias, a ganância vibra, a vaidade excita”, temos uma crítica social ao consumismo contemporâneo brasileiro.",
      ),
    ).toBeNull();
    expect(
      missingContextReason(
        "Na história evolutiva dos metazoários, o processo digestivo surgiu com a cavidade gastrovascular.",
      ),
    ).toBeNull();
  });
});

describe("missingContextReason classifier-audit patterns (2026-12-24)", () => {
  it("rejects foreign deictics, line pointers and highlighted terms", () => {
    expect(missingContextReason("Mark the INCORRECT option according to the text.")).toBe(
      "base_text_missing",
    );
    expect(missingContextReason("According to lines 7 and 8 people will")).toBe(
      "base_text_missing",
    );
    expect(
      missingContextReason("El autor del texto atesta en función de los descubrimientos"),
    ).toBe("base_text_missing");
    expect(missingContextReason("O uso dos termos destacados na canção")).toBe("base_text_missing");
    expect(
      missingContextReason(
        "Assinale a alternativa em que o item sublinhado NÃO é pronome relativo.",
      ),
    ).toBe("base_text_missing");
  });

  it("rejects Texto N booklet references with no base block, any length", () => {
    expect(
      missingContextReason(
        `Os textos I, II e III possuem como temática a questão da violência. ${"Sobre isso é correto afirmar que a violência urbana cresce nas grandes cidades brasileiras contemporâneas. ".repeat(6)}`,
      ),
    ).toBe("base_text_missing");
    expect(
      missingContextReason(
        `TEXTO I\n${"A violência urbana cresce nas grandes cidades brasileiras e preocupa moradores de todas as regiões do país inteiro. ".repeat(4)}\nDe acordo com o texto I, a violência urbana`,
      ),
    ).toBeNull();
  });
});
