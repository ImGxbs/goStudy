import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  OFFICIAL_ARCHIVES,
  VESTIBULINHO_MANIFEST,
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
    expect(
      VESTIBULINHO_MANIFEST.filter((entry) => entry.banca === "cotuca").every(
        (entry) => entry.alternatives.length === 4,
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
