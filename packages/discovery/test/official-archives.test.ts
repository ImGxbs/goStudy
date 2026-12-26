import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  OFFICIAL_ARCHIVES,
  VESTIBULINHO_MANIFEST,
  classifyOfficialMateria,
  extractOfficialEdition,
  isAllowlistedPdfUrl,
  officialArchiveFor,
  officialStemHash,
  parseCombinedGabaritoQuadro,
  parseComentadaGabarito,
  parseOfficialExamText,
  parseOfficialExamTextWithReport,
  parseOfficialGabarito,
  splitOfficialExamBlocks,
  type VestibulinhoManifestEntry,
} from "../src/index";

const EXAM = [
  "Questão 01",
  "Um trem percorre 120 km em 2 horas. Sua velocidade média, em km/h, é:",
  "(A) 40",
  "(B) 50",
  "(C) 60",
  "(D) 70",
  "(E) 80",
  "Questão 02",
  "Com base no texto e com o auxílio do mapa, é correto afirmar que:",
  "(A) primeira afirmação completa aqui",
  "(B) segunda afirmação completa aqui",
  "(C) terceira afirmação completa aqui",
  "(D) quarta afirmação completa aqui",
  "(E) quinta afirmação completa aqui",
  "Questão 03",
  "Um trem percorre 120 km em 2 horas. Sua velocidade média, em km/h, é:",
  "(A) 40",
  "(B) 50",
  "(C) 60",
  "(D) 70",
  "(E) 80",
].join("\n");

describe("official archives allowlist", () => {
  it("registers verified official archives; unverified stays null", () => {
    expect(officialArchiveFor("etec")?.archiveUrl).toBe(
      "https://vestibulinho.etec.sp.gov.br/provas-gabaritos/",
    );
    expect(officialArchiveFor("cotuca")?.archiveUrl).toBe(
      "https://exame.cotuca.unicamp.br/provas_anteriores",
    );
    expect(officialArchiveFor("cotil")?.archiveUrl).toContain("cotil.unicamp.br");
    expect(officialArchiveFor("ifsc")?.archiveUrl).toContain("ifsc.edu.br");
    expect(officialArchiveFor("ifsp")?.archiveUrl).toContain("processoseletivo.ifsp.edu.br");
    expect(officialArchiveFor("faetec")?.archiveUrl).toContain("coseac.uff.br");
    expect(officialArchiveFor("colegio_militar")?.archiveUrl).toBeNull();
    for (const archive of OFFICIAL_ARCHIVES) {
      if (archive.archiveUrl) expect(archive.archiveUrl.startsWith("https://")).toBe(true);
    }
  });

  it("PDF links must stay on allowlisted https hosts", () => {
    const etec = officialArchiveFor("etec")!;
    expect(
      isAllowlistedPdfUrl(etec, "https://fatweb.s3.amazonaws.com/vestibulinhoetec/prova.pdf"),
    ).toBe(true);
    expect(isAllowlistedPdfUrl(etec, "https://example.org/prova.pdf")).toBe(false);
    expect(isAllowlistedPdfUrl(etec, "http://dados.cps.sp.gov.br/prova.pdf")).toBe(false);
    expect(isAllowlistedPdfUrl(etec, "https://dados.cps.sp.gov.br/pagina")).toBe(false);
  });

  it("extensionless documents only on explicitly allowlisted hosts (IFSC)", () => {
    const ifsc = officialArchiveFor("ifsc")!;
    expect(
      isAllowlistedPdfUrl(ifsc, "https://www.ifsc.edu.br/documents/d/ingresso/2026-1-prova"),
    ).toBe(true);
    const etec = officialArchiveFor("etec")!;
    expect(
      isAllowlistedPdfUrl(etec, "https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/123"),
    ).toBe(false);
  });

  it("every manifest URL is allowlisted for its banca", () => {
    expect(VESTIBULINHO_MANIFEST.length).toBeGreaterThanOrEqual(30);
    for (const entry of VESTIBULINHO_MANIFEST) {
      const archive = officialArchiveFor(entry.banca)!;
      expect(isAllowlistedPdfUrl(archive, entry.provaUrl), entry.provaUrl).toBe(true);
      if (entry.gabaritoUrl) {
        expect(isAllowlistedPdfUrl(archive, entry.gabaritoUrl), entry.gabaritoUrl).toBe(true);
      }
    }
    expect(VESTIBULINHO_MANIFEST.some((entry) => entry.year === 2021)).toBe(false);
    const cotil2025 = VESTIBULINHO_MANIFEST.find(
      (entry) => entry.banca === "cotil" && entry.edition === "2025",
    );
    expect(cotil2025?.blocker).toContain("só-imagem");
    const cotuca = VESTIBULINHO_MANIFEST.filter((entry) => entry.banca === "cotuca");
    expect(cotuca).toHaveLength(17);
    expect(
      cotuca.every(
        (entry) =>
          entry.alternatives.length === (entry.year <= 2020 ? 5 : 4) &&
          entry.expectedQuestions === (entry.year === 2022 ? 24 : 36),
      ),
    ).toBe(true);
    expect(
      VESTIBULINHO_MANIFEST.find((entry) => entry.banca === "ifsp")?.alternatives,
    ).toHaveLength(5);
  });
});

describe("gabarito parsers", () => {
  it("ETEC criterion table, FAETEC dash table, IFSC pairs", () => {
    const etec = parseOfficialGabarito("001 E C2 002 A C2 003 C C1", 3, ["a", "b", "c", "d", "e"]);
    expect(etec.letters).toEqual(["e", "a", "c"]);
    const faetec = parseOfficialGabarito("01 – C 02 – D 03 – A", 3, ["a", "b", "c", "d"]);
    expect(faetec.letters).toEqual(["c", "d", "a"]);
    const ifsc = parseOfficialGabarito("LÍNGUA PORTUGUESA 01 C 02 A MATEMÁTICA 03 D", 3, [
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    expect(ifsc.letters).toEqual(["c", "a", "d"]);
  });

  it("IFSP discipline rows with annulled", () => {
    const gabarito = parseOfficialGabarito(
      "Língua Portuguesa 1 D Língua Portuguesa 2 A Matemática 3 ANULADA Matemática 4 B",
      4,
      ["a", "b", "c", "d", "e"],
    );
    expect(gabarito.letters).toEqual(["d", "a", null, "b"]);
    expect(gabarito.annulled).toEqual([3]);
    expect(gabarito.subjects[0]).toBe("portugues");
    expect(gabarito.subjects[3]).toBe("matematica");
  });

  it("COTUCA combined quadro numbers/letters rows", () => {
    const text = ["GABARITO", "1 2 3 4 5 6", "D A A C B D", "7 8 9 10 11 12", "A B C D A B"].join(
      "\n",
    );
    const gabarito = parseCombinedGabaritoQuadro(text, 12, ["a", "b", "c", "d"]);
    expect(gabarito?.letters).toEqual(["d", "a", "a", "c", "b", "d", "a", "b", "c", "d", "a", "b"]);
  });

  it("COTIL comentada explicit marker, letter on next line", () => {
    const blocks = Array.from({ length: 5 }, (_, index) =>
      [
        `${index + 1}. Enunciado sintético da questão ${index + 1} para teste do parser.`,
        "a) primeira opção",
        "b) segunda opção",
        "c) terceira opção",
        "d) quarta opção",
        index === 0 ? "ALTERNATIVA CORRETA é\nB ." : "ALTERNATIVA CORRETA é C.",
        "Justificativa que nunca deve virar explicação salva.",
      ].join("\n"),
    ).join("\n");
    const gabarito = parseComentadaGabarito(blocks, 5, ["a", "b", "c", "d"]);
    expect(gabarito?.letters).toEqual(["b", "c", "c", "c", "c"]);
  });
});

describe("exam block splitting", () => {
  it("splits Questão NN, N., bare NN and spaced quest Ã o headers", () => {
    const text = [
      "1. Produza um texto de 8 a 12 linhas sobre o tema proposto.",
      "2. Não utilize abreviações no seu texto de redação.",
      "Texto base longo o bastante para separar as instruções da prova objetiva real.",
      "1. Primeira questão objetiva com enunciado completo para teste.",
      "a) um",
      "b) dois",
      "c) três",
      "d) quatro",
      "02 Segunda questão objetiva com enunciado completo para teste.",
      "(A) um",
      "(B) dois",
      "(C) três",
      "(D) quatro",
      "quest Ã o 03",
      "Terceira questão objetiva com enunciado completo para teste.",
      "a) um",
      "b) dois",
      "c) três",
      "d) quatro",
      "e) cinco",
    ].join("\n");
    const blocks = splitOfficialExamBlocks(text, 3);
    expect(blocks.map((block) => block.numero)).toEqual([1, 2, 3]);
    expect(blocks[0]?.text).toContain("Primeira questão objetiva");
  });

  it("never merges ETEC Q05-Q14 into one mega-question (2026-12-24)", () => {
    const question = (numero: number, stem: string) => [
      `Questão ${String(numero).padStart(2, "0")}`,
      stem,
      "(A) primeira alternativa completa",
      "(B) segunda alternativa completa",
      "(C) terceira alternativa completa",
      "(D) quarta alternativa completa",
      "(E) quinta alternativa completa",
    ];
    const text = [
      "1. Você recebeu um caderno com 50 questões objetivas.",
      ...question(5, "Sobre o desmatamento da Amazônia, é correto afirmar que"),
      "o",
      "o semestre | 2024 •",
      "4 VESTIBULINHO 1 semestre | 2024 •",
      "VESTIBULINHO 1",
      ...question(
        6,
        `Poema apresentado no caderno com versos sobre a floresta e seus habitantes. ${"O eu lírico descreve a mata, os rios e os animais em imagens sucessivas. ".repeat(8)}Sobre os recursos gramaticais utilizados na construção do texto, é correto afirmar que`,
      ),
      "",
      `Texto sobre créditos de carbono. ${"Uma tonelada de dióxido de carbono que deixa de ser emitido equivale a um crédito, e esse mercado cresceu em cinco anos. ".repeat(6)}`,
      "",
      "em 5 anos.Questão 09De acordo com o texto, é correto afirmar que",
      "(A) alternativa um da questão nove",
      "(B) alternativa dois da questão nove",
      "(C) alternativa três da questão nove",
      "(D) alternativa quatro da questão nove",
      "(E) alternativa cinco da questão nove",
      ...question(
        14,
        "Logo, =é =correto =afirmar =que =a =distância =entre =os =acampamentos é igual a",
      ),
    ].join("\n");
    const blocks = splitOfficialExamBlocks(text, 50);
    expect(blocks.map((block) => block.numero)).toEqual([1, 5, 6, 9, 14]);
    const gabarito = Array.from({ length: 50 }, () => "a");
    const report = parseOfficialExamTextWithReport(text, gabarito, {
      banca: "etec",
      bancaNome: "ETEC",
      year: 2024,
      sourceUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/prova.pdf",
      alternatives: ["a", "b", "c", "d", "e"],
      expectedQuestions: 50,
    });
    expect(report.candidates.map((candidate) => candidate.externalId)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("-q5-"),
        expect.stringContaining("-q6-"),
        expect.stringContaining("-q9-"),
        expect.stringContaining("-q14-"),
      ]),
    );
    for (const candidate of report.candidates) {
      expect(candidate.prompt).not.toMatch(/Questão\s*0*(5|6|9|14)\b/);
      expect(candidate.prompt).not.toContain("VESTIBULINHO");
      expect(candidate.prompt).not.toContain("=é");
      expect(candidate.prompt.length).toBeLessThan(1_000);
    }
  });
});

describe("ETEC expansion parser regressions (2026-12-24)", () => {
  const meta = {
    banca: "etec",
    bancaNome: "ETEC",
    year: 2027,
    edition: "2027/1",
    sourceUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/prova.pdf",
    alternatives: ["a", "b", "c", "d", "e"],
    expectedQuestions: 50,
  };
  const alts = ["(A) um", "(B) dois", "(C) três", "(D) quatro", "(E) cinco"];

  it("instruction dotted list never claims Questão NN blocks", () => {
    const text = [
      "INSTRUÇÕES",
      "1. Você recebeu um caderno com 50 questões objetivas.",
      "2. Confira se o caderno está completo.",
      "3. Assine a folha de respostas.",
      "Questão 01",
      "Enunciado completo da primeira questão sobre história do Brasil colonial.",
      ...alts,
      "Questão 02",
      "Enunciado completo da segunda questão sobre geografia do Brasil atual.",
      ...alts,
      "Questão 03",
      "Enunciado completo da terceira questão sobre matemática básica aplicada.",
      ...alts,
    ].join("\n");
    const report = parseOfficialExamTextWithReport(
      text,
      Array.from({ length: 50 }, () => "a"),
      meta,
    );
    expect(report.detected).toBe(3);
    expect(report.candidates).toHaveLength(3);
  });

  it("range texto-base attaches to every question in the range", () => {
    const text = [
      "Questão 01",
      "Leia o texto para responder às questões 01 e 02.",
      "Texto-base sobre o ciclo da água na natureza e sua importância para a agricultura brasileira contemporânea. ".repeat(
        8,
      ),
      "De acordo com o texto, o ciclo da água é importante porque",
      ...alts,
      "Questão 02",
      "Ainda de acordo com o texto, a agricultura depende do ciclo da água para",
      ...alts,
    ].join("\n");
    const report = parseOfficialExamTextWithReport(text, ["a", "b"], meta);
    expect(report.candidates).toHaveLength(2);
    expect(report.candidates[1]?.prompt).toContain("ciclo da água na natureza");
  });

  it("wrapped and enumerated range instructions share the base with every sibling", () => {
    const song = "Ei quero-quero, oi tico-tico, o homem vem aí com a gaiola na mão. ".repeat(6);
    const text = [
      "Questão 21",
      "Leia o trecho da canção Passaredo, de Chico Buarque de Hollanda",
      "e Francis Hime, para responder às questões de 21 a 23.",
      song,
      "A letra da canção nos remete à",
      ...alts,
      "Questão 22",
      "O título da canção apresentada se justifica pela",
      ...alts,
      "Questão 23",
      "Assinale a alternativa que apresenta um sinônimo para o termo destacado em negrito na canção.",
      ...alts,
    ].join("\n");
    const report = parseOfficialExamTextWithReport(
      text,
      Array.from({ length: 50 }, () => "a"),
      meta,
    );
    expect(report.candidates).toHaveLength(3);
    for (const candidate of report.candidates) {
      expect(candidate.prompt).toContain("quero-quero");
    }
    const enumerated = [
      "Questão 04",
      "Leia o poema abaixo para responder às questões 4, 5 e 6.",
      "Quem construiu a Tebas de sete portas? Nos livros estão nomes de reis e de construtores. ".repeat(
        5,
      ),
      "Analisando a linguagem do poema, escolha a alternativa CORRETA.",
      ...alts,
      "Questão 05",
      "Escolha a alternativa que interpreta o texto CORRETAMENTE.",
      ...alts,
      "Questão 06",
      "A respeito do poema, compreende-se que o eu lírico, através de suas perguntas:",
      ...alts,
    ].join("\n");
    const enumeratedReport = parseOfficialExamTextWithReport(
      enumerated,
      Array.from({ length: 50 }, () => "a"),
      meta,
    );
    expect(enumeratedReport.candidates).toHaveLength(3);
    for (const candidate of enumeratedReport.candidates) {
      expect(candidate.prompt).toContain("Tebas de sete portas");
    }
  });

  it("manifest carries 25 official ETEC editions (2013-2027)", () => {
    const etec = VESTIBULINHO_MANIFEST.filter((e) => e.banca === "etec");
    expect(etec).toHaveLength(25);
    expect(etec.map((e) => e.edition)).toContain("2013/1");
    expect(etec.map((e) => e.edition)).toContain("2027/1");
    const old = etec.find((e) => e.edition === "2016/2")!;
    expect(old.provaUrl).toBe(
      "https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-2s-2016.pdf",
    );
    expect(old.gabaritoUrl).toContain("gabarito-vestibulinho-2s-2016.pdf");
    // 2025/2 (IDECAN, módulo 01) added 2026-12-26 with the exact
    // CPS-hosted URLs; host already allowlisted.
    const idecan = etec.find((e) => e.edition === "2025/2")!;
    expect(idecan.provaUrl).toBe(
      "https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2025/07/vestibulinho-2025-2sem-prova.pdf",
    );
    expect(idecan.gabaritoUrl).toBe(
      "https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2025/07/vestibulinho-2025-2sem-gabarito.pdf",
    );
    expect(idecan.expectedQuestions).toBe(50);
    expect(isAllowlistedPdfUrl(officialArchiveFor("etec")!, idecan.provaUrl)).toBe(true);
    // 2023/1 is the one 40-question format exception.
    expect(etec.find((e) => e.edition === "2023/1")!.expectedQuestions).toBe(40);
    expect(etec.find((e) => e.edition === "2023/2")!.expectedQuestions).toBe(50);
  });
});

describe("parseOfficialExamText gates", () => {
  const meta = {
    banca: "etec",
    bancaNome: "ETEC",
    year: 2024,
    sourceUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/prova.pdf",
    alternatives: ["a", "b", "c", "d", "e"],
  };

  it("accepts only gabarito-backed, standalone, non-duplicate questions", () => {
    const parsed = parseOfficialExamText(EXAM, ["c", "a", "c"], meta);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.attribution).toBe("ETEC 2024");
    expect(parsed[0]?.bancaNome).toBe("ETEC");
    expect(parsed[0]?.payload).toEqual({
      options: ["40", "50", "60", "70", "80"],
      correctIndex: 2,
    });
    expect(parsed[0]?.externalId).toContain(officialStemHash(parsed[0]!.prompt));
    expect(parsed[0]?.provenanceTier).toBe("official");
    expect(parsed[0]?.sourceUrl).toBe(meta.sourceUrl);
  });

  it("annulled/missing gabarito letters are rejected, never guessed", () => {
    expect(parseOfficialExamText(EXAM, [null, null, null], meta)).toEqual([]);
    expect(parseOfficialExamText(EXAM, [], meta)).toEqual([]);
  });

  it("report counts detected and rejected by reason; answer leak rejected", () => {
    const leaky = [
      "Questão 01",
      "Enunciado completo o bastante para passar no tamanho mínimo exigido.",
      "(A) primeira opção completa",
      "(B) segunda opção completa",
      "(C) terceira opção completa",
      "(D) quarta opção completa",
      "(E) quinta opção completa",
      "ALTERNATIVA CORRETA é C.",
    ].join("\n");
    const report = parseOfficialExamTextWithReport(leaky, ["c"], meta);
    expect(report.detected).toBe(1);
    expect(report.candidates).toEqual([]);
    expect(report.rejected["answer-leak"]).toBe(1);
  });
});

function makeRawPdf(content: string): Uint8Array {
  const streamBytes = deflateSync(Buffer.from(content, "latin1"));
  const header = `%PDF-1.4\n1 0 obj\n<< /Type /Page /Contents 2 0 R >>\nendobj\n2 0 obj\n<< /Length ${streamBytes.length} /Filter /FlateDecode >>\nstream\n`;
  const footer = `\nendstream\nendobj\ntrailer\n%%EOF`;
  return new Uint8Array(
    Buffer.concat([Buffer.from(header, "latin1"), streamBytes, Buffer.from(footer, "latin1")]),
  );
}

/** Synthetic PDF bytes with the given text lines (no real exam text). */
function makePdf(lines: string[]): Uint8Array {
  const content = lines
    .map(
      (line, index) =>
        `BT /F1 11 Tf 40 ${760 - index * 14} Td (${line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")}) Tj ET`,
    )
    .join("\n");
  const streamBytes = deflateSync(Buffer.from(content, "latin1"));
  const header = `%PDF-1.4\n1 0 obj\n<< /Type /Page /Contents 2 0 R /Resources << /Font << /F1 3 0 R >> >> >>\nendobj\n2 0 obj\n<< /Length ${streamBytes.length} /Filter /FlateDecode >>\nstream\n`;
  const footer = `\nendstream\nendobj\n3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\ntrailer\n%%EOF`;
  return new Uint8Array(
    Buffer.concat([Buffer.from(header, "latin1"), streamBytes, Buffer.from(footer, "latin1")]),
  );
}

const SYNTHETIC_ENTRY: VestibulinhoManifestEntry = {
  banca: "etec",
  bancaNome: "ETEC",
  year: 2024,
  edition: "2024/1",
  provaUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/1/Prova.pdf",
  gabaritoUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/1/Gabarito.pdf",
  gabaritoKind: "separate",
  alternatives: ["a", "b", "c", "d", "e"],
  expectedQuestions: 2,
};

function syntheticFetch(url: string): Promise<Uint8Array> {
  if (url.endsWith("Gabarito.pdf")) {
    return Promise.resolve(makePdf(["001 C C2 002 A C2"]));
  }
  return Promise.resolve(
    makePdf([
      "Questao 01",
      "Um trem percorre 120 km em 2 horas. Sua velocidade media, em km/h, e:",
      "(A) 40",
      "(B) 50",
      "(C) 60",
      "(D) 70",
      "(E) 80",
      "Questao 02",
      "Uma caixa tem 24 garrafas e outra tem o dobro. O total de garrafas e:",
      "(A) 72",
      "(B) 48",
      "(C) 36",
      "(D) 60",
      "(E) 96",
      ...Array.from(
        { length: 12 },
        (_, index) =>
          `Linha de preenchimento ${index} do caderno sintetico usado no teste de extracao oficial com palavras suficientes.`,
      ),
    ]),
  );
}

describe("extractOfficialEdition dedup-before-save accounting", () => {
  it("new questions are extractable; second pass is all already-present", async () => {
    const first = await extractOfficialEdition(SYNTHETIC_ENTRY, [], {
      fetchPdf: syntheticFetch,
    });
    expect(first.report.blocker).toBeNull();
    expect(first.report.checked).toBe(2);
    expect(first.report.alreadyPresent).toBe(0);
    expect(first.report.newlyExtractable).toBe(2);
    expect(first.toSave).toHaveLength(2);

    const existing = first.toSave.map((candidate) => ({
      prompt: candidate.prompt,
      type: candidate.type,
      payload: candidate.payload,
      source: "imported",
      aiProvider: candidate.providerId,
      provenanceTier: "official" as const,
    }));
    const second = await extractOfficialEdition(SYNTHETIC_ENTRY, existing, {
      fetchPdf: syntheticFetch,
    });
    expect(second.report.checked).toBe(2);
    expect(second.report.alreadyPresent).toBe(2);
    expect(second.report.newlyExtractable).toBe(0);
    expect(second.toSave).toEqual([]);
  });

  it("official copy replaces an unofficial duplicate, never the reverse", async () => {
    const first = await extractOfficialEdition(SYNTHETIC_ENTRY, [], {
      fetchPdf: syntheticFetch,
    });
    const unofficial = first.toSave.map((candidate) => ({
      prompt: candidate.prompt,
      type: candidate.type,
      payload: candidate.payload,
      source: "imported",
      aiProvider: "opentdb",
      provenanceTier: "unofficial" as const,
    }));
    const result = await extractOfficialEdition(SYNTHETIC_ENTRY, unofficial, {
      fetchPdf: syntheticFetch,
    });
    expect(result.report.replacesUnofficial).toBe(2);
    expect(result.report.newlyExtractable).toBe(0);
    expect(result.toReplace).toHaveLength(2);
    expect(result.toSave).toEqual([]);
  });

  it("image-only gabarito is a typed blocker, letters never guessed", async () => {
    const result = await extractOfficialEdition(SYNTHETIC_ENTRY, [], {
      fetchPdf: (url) =>
        url.endsWith("Gabarito.pdf")
          ? Promise.resolve(makeRawPdf("q 100 0 0 100 0 0 cm /Im1 Do Q"))
          : syntheticFetch(url),
    });
    expect(result.report.blocker).toBe("gabarito-image-only");
    expect(result.toSave).toEqual([]);
  });

  it("manifest blocker editions return without fetching", async () => {
    const cotil2025 = VESTIBULINHO_MANIFEST.find(
      (entry) => entry.banca === "cotil" && entry.edition === "2025",
    )!;
    const result = await extractOfficialEdition(cotil2025, [], {
      fetchPdf: () => Promise.reject(new Error("must not fetch")),
    });
    expect(result.report.blocker).toContain("só-imagem");
    expect(result.report.checked).toBe(0);
  });
});

describe("ETEC/COTIL subject classification (not discarded unclassified)", () => {
  const classify = (statement: string, options: string[], banca = "etec", range?: string) =>
    classifyOfficialMateria({ statement, options }, banca, range ?? null)?.materia;
  const prose = [
    "primeira afirmação completa sobre o tema",
    "segunda afirmação completa sobre o tema",
    "terceira afirmação completa sobre o tema",
    "quarta afirmação completa sobre o tema",
    "quinta afirmação completa sobre o tema",
  ];

  it("classifies each ETEC area from content (caderno interleaves, no ranges)", () => {
    expect(
      classify(
        "Na tirinha, o pronome possessivo e os verbos no plural indicam o interlocutor do diálogo.",
        prose,
      ),
    ).toBe("portugues");
    expect(
      classify("Uma caixa tem 24 garrafas e outra tem o dobro. Quantos itens há no total?", [
        "36",
        "48",
        "60",
        "72",
        "96",
      ]),
    ).toBe("matematica");
    expect(
      classify(
        "A vacina induz a produção de anticorpos e protege o organismo contra o vírus da doença.",
        prose,
      ),
    ).toBe("ciencias");
    expect(
      classify(
        "Durante a ditadura militar e após a proclamação da república, o processo histórico brasileiro mudou.",
        prose,
      ),
    ).toBe("historia");
    expect(
      classify(
        "O mapa mostra a urbanização e a densidade demográfica das regiões do território brasileiro.",
        prose,
      ),
    ).toBe("geografia");
  });

  it("COTIL range is a strong bonus, but clear content overrides a stale range", () => {
    // Weak-signal stem inside the História range stays História.
    expect(
      classify(
        "Assinale a alternativa correta sobre o tema apresentado.",
        prose,
        "cotil",
        "historia",
      ),
    ).toBe("historia");
    // A math question misplaced by an old-edition range still groups as math.
    expect(
      classify(
        "Calcule o valor da equação: se x + 12 = 30 e y = 2x, quantos vale y?",
        ["18", "24", "36", "42"],
        "cotil",
        "historia",
      ),
    ).toBe("matematica");
  });

  it("manifest: COTIL 48-format ranges only on 2024-2026; 2023 is 40 questions", () => {
    const cotil = VESTIBULINHO_MANIFEST.filter((entry) => entry.banca === "cotil");
    for (const edition of ["2026", "2025", "2024"]) {
      const entry = cotil.find((e) => e.edition === edition)!;
      expect(entry.expectedQuestions).toBe(48);
      expect(entry.subjectRanges?.map((r) => r.materia)).toEqual([
        "portugues",
        "matematica",
        "ciencias",
        "historia",
        "geografia",
      ]);
    }
    const cotil2023 = cotil.find((e) => e.edition === "2023")!;
    expect(cotil2023.expectedQuestions).toBe(40);
    expect(cotil2023.subjectRanges).toBeUndefined();
    // ETEC declares no ranges: areas interleave in one caderno.
    expect(
      VESTIBULINHO_MANIFEST.filter((e) => e.banca === "etec").every(
        (e) => e.subjectRanges === undefined,
      ),
    ).toBe(true);
  });

  it("parsed ETEC candidates always carry a subject; unclassified count is reported", () => {
    const meta = {
      banca: "etec",
      bancaNome: "ETEC",
      year: 2024,
      sourceUrl: "https://fatweb.s3.amazonaws.com/vestibulinhoetec/prova.pdf",
      alternatives: ["a", "b", "c", "d", "e"],
    };
    const report = parseOfficialExamTextWithReport(EXAM, ["c", "a", "c"], meta);
    expect(report.candidates).toHaveLength(1);
    expect(report.candidates[0]?.subjects).toEqual(["ciencias"]);
    expect(report.candidates[0]?.category).toBe("ciencias");
    expect(report.unclassified).toBe(0);
  });
});

describe("gabarito annulled/conflict (audit 2026-12-24)", () => {
  it("annulled sticks against later pairs; conflicts exclude", () => {
    const annulled = parseOfficialGabarito("01 A 02 ANULADA 02 D 03 C", 3, ["a", "b", "c", "d"]);
    expect(annulled.letters).toEqual(["a", null, "c"]);
    expect(annulled.annulled).toContain(2);
    const conflict = parseOfficialGabarito("01 A 01 B 02 C 03 D", 3, ["a", "b", "c", "d"]);
    expect(conflict.letters).toEqual([null, "c", "d"]);
  });

  it("combined quadro needs distinct coverage and excludes conflicts", () => {
    const repeated = parseCombinedGabaritoQuadro("1 2 3 4 5\nA B C D A\n1 2 3 4 5\nA B C D A", 10, [
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(repeated).toBeNull();
    const conflict = parseCombinedGabaritoQuadro(
      "1 2 3 4 5 6 7 8\nA B C D A B C D\n1 2 3 4 5\nB B C D A",
      8,
      ["a", "b", "c", "d"],
    );
    expect(conflict?.letters[0]).toBeNull();
    expect(conflict?.annulled).toContain(1);
  });
});
