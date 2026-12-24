import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  assessMaterialText,
  buildFadingLadder,
  buildOfflinePack,
  checkFadingAttempt,
  compareFractions,
  convertBrasiliaTime,
  deterministicModule,
  discoverOfficialPdfLinks,
  extractDefinitions,
  extractPdfText,
  fadingEntryRung,
  fadingNextRung,
  fractionModel,
  inflateRaw,
  isOfficialBancaUrl,
  materialTitle,
  parseGabarito,
  parseOfficialExamText,
  parseOfflinePack,
  parseSlice9Settings,
  planMaterialChunks,
  sampleFunction,
  describeFunction,
  UF_REGISTRY,
  ufInfo,
  CONCURSOS_INDEX,
} from "./slice9-logic";

const MATERIAL = `# Fotossíntese

Fotossíntese é o processo pelo qual as plantas produzem glicose usando luz solar, água e gás carbônico.
Clorofila é o pigmento verde presente nos cloroplastos que absorve a luz.
Cloroplasto: organela onde ocorre a fotossíntese nas células vegetais.
Glicose é o açúcar produzido como resultado final da fotossíntese.
Estômato: estrutura das folhas que controla a troca de gases com o ambiente.
A fotossíntese libera oxigênio para a atmosfera e sustenta quase toda a vida no planeta.
A luz solar fornece a energia necessária para transformar água e gás carbônico em glicose e oxigênio.
Sem clorofila, a planta não consegue absorver a luz de forma eficiente para produzir glicose.`;

describe("slice9 settings", () => {
  it("sanitizes uf and ladder rungs", () => {
    expect(parseSlice9Settings(null)).toEqual({ uf: null, ladderRungs: {} });
    expect(parseSlice9Settings({ uf: "SP", ladderRungs: { t1: 9, t2: -1, bad: "x" } })).toEqual({
      uf: "SP",
      ladderRungs: { t1: 3, t2: 0 },
    });
    expect(parseSlice9Settings({ uf: "sp" }).uf).toBeNull();
  });
});

describe("own-material ingestion", () => {
  it("titles from heading or file name", () => {
    expect(materialTitle(MATERIAL)).toBe("Fotossíntese");
    expect(materialTitle("texto corrido sem título claro aqui.", "aula-01_biologia.pdf")).toBe(
      "aula 01 biologia",
    );
  });

  it("chunks within budget and reports truncation honestly", () => {
    const plan = planMaterialChunks(MATERIAL.repeat(80));
    expect(plan.chunks.length).toBeLessThanOrEqual(6);
    expect(plan.chunks.every((chunk) => chunk.length <= 5000)).toBe(true);
    expect(plan.truncated).toBe(true);
    expect(plan.processedChars).toBeLessThan(plan.totalChars);
    const small = planMaterialChunks(MATERIAL);
    expect(small.truncated).toBe(false);
    expect(small.chunks).toHaveLength(1);
  });

  it("quality gate rejects tiny/garbled text", () => {
    expect(assessMaterialText(MATERIAL).usable).toBe(true);
    expect(assessMaterialText("oi").usable).toBe(false);
    expect(assessMaterialText("�".repeat(500)).usable).toBe(false);
  });

  it("extracts definitions and builds a ready deterministic module", () => {
    const definitions = extractDefinitions(MATERIAL);
    expect(definitions.map((def) => def.term)).toContain("Fotossíntese");
    expect(definitions.map((def) => def.term)).toContain("Cloroplasto");
    const module = deterministicModule(MATERIAL, "Fotossíntese");
    expect(module.summaryMarkdown).toContain("# Fotossíntese");
    expect(module.flashcards.length).toBeGreaterThanOrEqual(4);
    expect(module.questions.length).toBeGreaterThanOrEqual(4);
    for (const question of module.questions) {
      expect(question.type).toBe("multiple_choice");
      expect(question.options).toHaveLength(4);
      expect(question.correctIndex).toBeGreaterThanOrEqual(0);
      expect(question.correctIndex).toBeLessThan(4);
      // The correct option is the material's own definition.
      expect(question.explanation.length).toBeGreaterThan(10);
    }
  });

  it("falls back to fill-blank when few definitions exist", () => {
    const text =
      "Mitose: divisão celular que gera duas células filhas idênticas à célula mãe original. " +
      "A mitose acontece em fases bem definidas dentro do ciclo celular das células do corpo. ".repeat(
        3,
      );
    const module = deterministicModule(text, "Mitose");
    expect(module.questions[0]?.type).toBe("fill_blank");
    expect(module.questions[0]?.fillAnswers?.[0]).toEqual(["Mitose"]);
  });
});

function makePdf(contentStream: string, compress = true): Uint8Array {
  const streamBytes = compress
    ? deflateSync(Buffer.from(contentStream, "latin1"))
    : Buffer.from(contentStream, "latin1");
  const header = `%PDF-1.4\n1 0 obj\n<< /Length ${streamBytes.length}${compress ? " /Filter /FlateDecode" : ""} >>\nstream\n`;
  const footer = `\nendstream\nendobj\ntrailer\n%%EOF`;
  return new Uint8Array(
    Buffer.concat([Buffer.from(header, "latin1"), streamBytes, Buffer.from(footer, "latin1")]),
  );
}

describe("on-device PDF extraction", () => {
  it("inflates raw deflate", () => {
    const original = Buffer.from("goStudy ".repeat(200), "utf8");
    const compressed = deflateSync(original);
    // Skip zlib header (2 bytes); adler trailer is ignored by inflate.
    expect(Buffer.from(inflateRaw(new Uint8Array(compressed.subarray(2)))).equals(original)).toBe(
      true,
    );
  });

  it("extracts Tj/TJ text with accents and line breaks", () => {
    const content =
      "BT /F1 12 Tf (Fotoss\\355ntese \\351 o processo) Tj T* [(Cloro) -300 (fila)] TJ ET";
    const extraction = extractPdfText(makePdf(content));
    expect(extraction.text).toContain("Fotossíntese é o processo");
    expect(extraction.text).toContain("Cloro fila");
    expect(extraction.decodedStreams).toBe(1);
  });

  it("extracts hex UTF-16BE strings and uncompressed streams", () => {
    const hex = Buffer.from("﻿Questão", "utf16le").swap16().toString("hex");
    const extraction = extractPdfText(makePdf(`BT <${hex}> Tj ET`, false));
    expect(extraction.text).toContain("Questão");
  });

  it("fails quality gate for non-PDF / image-only input", () => {
    expect(extractPdfText(new Uint8Array(Buffer.from("hello"))).quality.usable).toBe(false);
    const imageOnly = extractPdfText(makePdf("q 100 0 0 100 0 0 cm /Im1 Do Q"));
    expect(imageOnly.quality.usable).toBe(false);
  });
});

const EXAM_TEXT = `PROVA OBJETIVA
1. Qual é a capital do Brasil segundo a Constituição vigente no país?
A) São Paulo
B) Brasília
C) Rio de Janeiro
D) Salvador
E) Belo Horizonte
2. Assinale a alternativa que indica um direito fundamental previsto no texto constitucional.
A) Voto facultativo aos dez anos
B) Liberdade de expressão
C) Censura prévia obrigatória
D) Pena de morte comum
E) Trabalho forçado
3. O prazo de validade do concurso público, segundo a Constituição, é de até quantos anos?
A) Um ano
B) Dois anos
C) Três anos
D) Quatro anos
E) Cinco anos
4. Quem exerce o Poder Executivo da União no sistema presidencialista brasileiro atual?
A) O Congresso Nacional
B) O Supremo Tribunal Federal
C) O Presidente da República
D) O Tribunal de Contas
E) O Ministério Público
5. A República Federativa do Brasil constitui-se em Estado Democrático de qual natureza?
A) De exceção
B) De direito
C) Teocrático
D) Monárquico
E) Unitário
6. Questão quebrada sem alternativas suficientes para ser aproveitada pelo parser.
A) Só uma
B) Só duas`;

describe("civil concursos official parser", () => {
  it("index ships only official portals, no fabricated deep links", () => {
    expect(CONCURSOS_INDEX.map((entry) => entry.id)).toEqual(["cebraspe", "fgv", "vunesp"]);
    for (const entry of CONCURSOS_INDEX) {
      expect(isOfficialBancaUrl(entry.portalUrl)).toBe(true);
      expect(entry.status).toBe("portal-only-no-verified-deep-link");
    }
  });

  it("allowlist accepts official bancas and rejects aggregators", () => {
    expect(isOfficialBancaUrl("https://www.cebraspe.org.br/concursos/x.pdf")).toBe(true);
    expect(isOfficialBancaUrl("https://conhecimento.fgv.br/sites/default/files/prova.pdf")).toBe(
      true,
    );
    expect(isOfficialBancaUrl("https://www.vunesp.com.br/prova.pdf")).toBe(true);
    expect(isOfficialBancaUrl("https://www.qconcursos.com/questoes")).toBe(false);
    expect(isOfficialBancaUrl("https://www.tecconcursos.com.br/prova.pdf")).toBe(false);
    expect(isOfficialBancaUrl("http://www.cebraspe.org.br/prova.pdf")).toBe(false);
    expect(isOfficialBancaUrl("https://cebraspe.org.br.evil.com/prova.pdf")).toBe(false);
  });

  it("discovers only official PDF links in portal HTML", () => {
    const html = `<a href="/concursos/prova.pdf">p</a><a href="https://www.qconcursos.com/x.pdf">q</a><a href="/pagina">x</a>`;
    expect(discoverOfficialPdfLinks(html, "https://www.cebraspe.org.br/concursos/")).toEqual([
      "https://www.cebraspe.org.br/concursos/prova.pdf",
    ]);
  });

  it("parses gabarito formats and drops annulled items", () => {
    const gabarito = parseGabarito("1 - B\nQuestão 2: B\n3. B\n4 - C\n5 - anulada");
    expect(gabarito.get(1)).toBe("B");
    expect(gabarito.get(2)).toBe("B");
    expect(gabarito.get(4)).toBe("C");
    expect(gabarito.has(5)).toBe(false);
  });

  it("parses questions with quality gates and attribution", () => {
    const result = parseOfficialExamText(
      EXAM_TEXT,
      {
        banca: "FGV",
        orgao: "Órgão Exemplo",
        examYear: 2025,
        sourceUrl: "https://conhecimento.fgv.br/prova.pdf",
      },
      "1 - B\n2 - B\n3 - B\n4 - C\n5 - B\n6 - A",
    );
    expect(result.detected).toBe(6);
    expect(result.questions).toHaveLength(5);
    expect(result.rejected).toBe(1);
    expect(result.rejectReasons["options-count"]).toBe(1);
    expect(result.gatePassed).toBe(true);
    expect(result.questions[0]?.correctIndex).toBe(1);
    expect(result.questions[0]?.attribution).toContain("FGV");
    expect(result.questions[0]?.attribution).toContain("fonte oficial");
  });

  it("gate fails without gabarito coverage (no partial garbage)", () => {
    const result = parseOfficialExamText(
      EXAM_TEXT,
      {
        banca: "Vunesp",
        sourceUrl: "https://www.vunesp.com.br/prova.pdf",
      },
      "1 - B",
    );
    expect(result.gatePassed).toBe(false);
    expect(result.questions).toHaveLength(1);
    expect(result.rejectReasons["no-gabarito"]).toBeGreaterThanOrEqual(4);
  });

  it("parses Cebraspe certo/errado items", () => {
    const text = Array.from(
      { length: 5 },
      (_, i) =>
        `${i + 1}. Julgue o item a seguir, relativo ao direito constitucional brasileiro vigente.`,
    ).join("\n");
    const result = parseOfficialExamText(
      text,
      { banca: "Cebraspe", sourceUrl: "https://www.cebraspe.org.br/prova.pdf" },
      "1 - C\n2 - E\n3 - C\n4 - E\n5 - C",
    );
    expect(result.questions).toHaveLength(5);
    expect(result.questions[0]?.type).toBe("true_false");
    expect(result.questions[0]?.correctBoolean).toBe(true);
    expect(result.questions[1]?.correctBoolean).toBe(false);
    expect(result.gatePassed).toBe(true);
  });
});

describe("worked-example fading", () => {
  it("entry rung follows mastery (expertise reversal)", () => {
    expect(fadingEntryRung({ graded: 0, accuracy: null })).toBe(0);
    expect(fadingEntryRung({ graded: 5, accuracy: 0.3 })).toBe(0);
    expect(fadingEntryRung({ graded: 5, accuracy: 0.55 })).toBe(1);
    expect(fadingEntryRung({ graded: 5, accuracy: 0.75 })).toBe(2);
    expect(fadingEntryRung({ graded: 10, accuracy: 0.9 })).toBe(3);
    expect(fadingEntryRung({ graded: 2, accuracy: 0.5, consolidated: true })).toBe(3);
    expect(fadingNextRung(3, true)).toBe(3);
    expect(fadingNextRung(0, false)).toBe(0);
    expect(fadingNextRung(1, true)).toBe(2);
  });

  it("hides progressively more steps and checks attempts", () => {
    const input = {
      prompt: "Quanto é 2 + 3?",
      explanation:
        "Some as parcelas com calma. Dois mais três resulta em cinco unidades. Portanto a soma é cinco.",
      answerText: "5",
    };
    const full = buildFadingLadder(input, 0);
    expect(full?.hiddenSteps).toHaveLength(0);
    const faded = buildFadingLadder(input, 1);
    expect(faded?.visibleSteps).toHaveLength(2);
    expect(faded?.hiddenSteps).toHaveLength(1);
    expect(checkFadingAttempt("a soma é cinco", faded as NonNullable<typeof faded>)).toBe(true);
    expect(checkFadingAttempt("banana roxa", faded as NonNullable<typeof faded>)).toBe(false);
    const independent = buildFadingLadder(input, 3);
    expect(independent?.visibleSteps).toHaveLength(0);
    expect(checkFadingAttempt("5", independent as NonNullable<typeof independent>)).toBe(true);
    expect(buildFadingLadder({ prompt: "", explanation: null, answerText: "" }, 0)).toBeNull();
  });
});

describe("offline packs", () => {
  it("excludes OER by default and manifests licenses", () => {
    const { pack, excludedOer } = buildOfflinePack({
      title: "Meu pacote",
      exportedAt: "2026-12-22T00:00:00.000Z",
      notes: [
        { title: "Resumo", body: "texto", license: "own" },
        { title: "Khan", body: "texto", license: "oer-cc-by-nc-sa" },
        { title: "CF art. 5º", body: "todos são iguais", license: "lei-seca-official" },
      ],
      flashcards: [{ front: "f", back: "b", license: "original" }],
      questions: [],
    });
    expect(excludedOer).toBe(1);
    expect(pack.notes).toHaveLength(2);
    expect(pack.manifest.own).toBe(1);
    expect(pack.manifest["lei-seca-official"]).toBe(1);
    expect(pack.oerDecision).toBe("not-accepted-default-own-original");
  });

  it("import validates manifest, drops unlicensed/bad items", () => {
    const { pack } = buildOfflinePack({
      title: "P",
      exportedAt: "2026-12-22T00:00:00.000Z",
      notes: [{ title: "Resumo", body: "texto", license: "own" }],
      flashcards: [],
      questions: [
        {
          type: "multiple_choice",
          prompt: "2+2?",
          options: ["3", "4"],
          correctIndex: 1,
          correctBoolean: null,
          explanation: null,
          license: "original",
          attribution: null,
        },
      ],
    });
    const tampered = JSON.parse(JSON.stringify(pack)) as Record<string, unknown>;
    (tampered.notes as unknown[]).push({ title: "sem licença", body: "x" });
    (tampered.questions as unknown[]).push({
      type: "multiple_choice",
      prompt: "quebrada",
      options: ["a"],
      correctIndex: 5,
      license: "own",
    });
    const parsed = parseOfflinePack(JSON.stringify(tampered));
    expect(parsed?.pack.notes).toHaveLength(1);
    expect(parsed?.pack.questions).toHaveLength(1);
    expect(parsed?.dropped).toBe(2);
    expect(parseOfflinePack("not json")).toBeNull();
    expect(parseOfflinePack(JSON.stringify({ format: "other", version: 1 }))).toBeNull();
  });
});

describe("manipulatives", () => {
  it("samples functions with table and text description", () => {
    const sampled = sampleFunction("quadratic", { a: 1, b: 0, c: -4 });
    expect(sampled.points).toHaveLength(41);
    expect(sampled.table.find((row) => row.x === 0)?.y).toBe(-4);
    expect(describeFunction("quadratic", { a: 1, b: 0, c: -4 })).toContain("para cima");
    expect(describeFunction("linear", { a: 2, b: -4, c: 0 })).toContain("Raiz em x = 2");
    expect(describeFunction("sine", { a: 2, b: 1, c: 0 })).toContain("amplitude 2");
  });

  it("fraction model simplifies, converts and compares", () => {
    const model = fractionModel(6, 8);
    expect(model.simplified).toEqual({ numerator: 3, denominator: 4 });
    expect(model.decimal).toBe(0.75);
    expect(model.percent).toBe(75);
    expect(model.segments).toEqual({ filled: 6, total: 8 });
    expect(fractionModel(7, 3).wholeBars).toBe(2);
    expect(
      compareFractions({ numerator: 1, denominator: 2 }, { numerator: 2, denominator: 4 }),
    ).toBe(0);
    expect(
      compareFractions({ numerator: 3, denominator: 4 }, { numerator: 2, denominator: 3 }),
    ).toBe(1);
  });
});

describe("regionalization", () => {
  it("covers all 27 UFs with honest verification flags", () => {
    expect(UF_REGISTRY).toHaveLength(27);
    expect(new Set(UF_REGISTRY.map((entry) => entry.uf)).size).toBe(27);
    expect(ufInfo("SP")?.vestibulares.every((v) => v.verified)).toBe(true);
    expect(ufInfo("AM")?.timeZone).toBe("America/Manaus");
    expect(ufInfo("XX")).toBeNull();
  });

  it("converts Brasília exam time to local time", () => {
    const manaus = convertBrasiliaTime("2026-11-08", "13:00", "America/Manaus");
    expect(manaus?.targetTime).toBe("12:00");
    expect(manaus?.offsetMinutes).toBe(-60);
    expect(manaus?.dayShift).toBe(0);
    const rioBranco = convertBrasiliaTime("2026-11-08", "13:00", "America/Rio_Branco");
    expect(rioBranco?.targetTime).toBe("11:00");
    expect(rioBranco?.offsetMinutes).toBe(-120);
    const noronha = convertBrasiliaTime("2026-11-08", "13:00", "America/Noronha");
    expect(noronha?.targetTime).toBe("14:00");
    const saoPaulo = convertBrasiliaTime("2026-11-08", "13:00", "America/Sao_Paulo");
    expect(saoPaulo?.offsetMinutes).toBe(0);
    const lateNight = convertBrasiliaTime("2026-11-08", "00:30", "America/Rio_Branco");
    expect(lateNight?.dayShift).toBe(-1);
    expect(convertBrasiliaTime("08/11/2026", "13:00", "America/Manaus")).toBeNull();
  });
});
