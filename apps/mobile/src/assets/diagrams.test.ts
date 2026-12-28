import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { matchSupportDiagram, SUPPORT_DIAGRAM_META } from "./diagrams-logic";

/**
 * Pilotos A+B support diagrams: conservative matcher (keyword +
 * subject), bundled-asset budgets, and the assets.json provenance
 * record validated against tools/assets.schema.json's contract
 * (required fields, patterns, hash/bytes of the real files).
 * No ajv dependency: the checks below mirror the schema fields
 * this record uses; full JSON-Schema validation was also run
 * with python jsonschema at integration time.
 */

const mobileRoot = join(__dirname, "..", "..");
const repoRoot = join(mobileRoot, "..", "..");

describe("matchSupportDiagram — positives", () => {
  it("matches cytology by strong phrase + subject", () => {
    expect(
      matchSupportDiagram({
        prompt: "Na citologia, qual organela produz energia na célula?",
        subjectName: "Biologia",
      }),
    ).toBe("celula-eucarionte");
  });

  it("matches animal cell by two organelles without subject", () => {
    expect(
      matchSupportDiagram({
        prompt: "A mitocôndria e os ribossomos ficam em qual parte da estrutura?",
      }),
    ).toBe("celula-eucarionte");
  });

  it("matches EF Ciências for the cell diagram", () => {
    expect(
      matchSupportDiagram({
        prompt: "Observe a célula animal e identifique o núcleo e o citoplasma.",
        subjectName: "Ciências",
      }),
    ).toBe("celula-eucarionte");
  });

  it("matches a series circuit with resistor and LED", () => {
    expect(
      matchSupportDiagram({
        prompt:
          "Um circuito elétrico em série tem uma bateria, um resistor e um LED. O que acontece ao fechar o interruptor?",
        subjectName: "Física",
      }),
    ).toBe("circuito-eletrico");
  });

  it("matches quadratic function by phrase + subject", () => {
    expect(
      matchSupportDiagram({
        prompt: "Dada a função quadrática f(x) = x² − 4x + 3, quais são as raízes?",
        subjectName: "Matemática",
      }),
    ).toBe("funcao-quadratica");
  });

  it("matches parabola with vertex/roots terms", () => {
    expect(
      matchSupportDiagram({
        prompt: "O gráfico da parábola tem vértice em (2, −1). Qual é o eixo de simetria?",
      }),
    ).toBe("funcao-quadratica");
  });

  it("matches plant cell by plant markers + subject (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt:
          "Na célula vegetal, os cloroplastos realizam fotossíntese e a parede celular dá sustentação. Qual organela produz energia?",
        subjectName: "Biologia",
      }),
    ).toBe("celula-vegetal");
    expect(
      matchSupportDiagram({
        prompt: "Qual é a função do vacúolo central na célula?",
        subjectName: "Ciências",
      }),
    ).toBe("celula-vegetal");
  });

  it("matches vector sum/decomposition in physics and math (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt: "Calcule a soma de vetores e o módulo do vetor resultante.",
        subjectName: "Física",
      }),
    ).toBe("vetores");
    expect(
      matchSupportDiagram({
        prompt: "Faça a decomposição de força e ache as componentes do vetor.",
        subjectName: "Matemática",
      }),
    ).toBe("vetores");
  });

  it("matches pH scale with acid/base context (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt: "Na escala de pH, uma solução com pH 3 é ácida ou básica?",
        subjectName: "Química",
      }),
    ).toBe("escala-ph");
    expect(
      matchSupportDiagram({
        prompt: "O pH do sangue é aproximadamente 7,4, próximo do neutro.",
        subjectName: "Ciências",
      }),
    ).toBe("escala-ph");
  });

  it("matches trig cycle by quadrants/notable angles (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt: "No ciclo trigonométrico, qual é o sinal do seno no segundo quadrante?",
        subjectName: "Matemática",
      }),
    ).toBe("ciclo-trigonometrico");
    expect(
      matchSupportDiagram({
        prompt: "Quais são o seno e o cosseno de 30 graus, ângulos notáveis?",
        subjectName: "Matemática",
      }),
    ).toBe("ciclo-trigonometrico");
  });

  it("uses exam area as subject fallback", () => {
    expect(
      matchSupportDiagram({
        prompt: "Na função do 2º grau, determine o vértice da parábola.",
        area: "Matemática e suas Tecnologias",
      }),
    ).toBe("funcao-quadratica");
  });
});

describe("matchSupportDiagram — negatives (conservative)", () => {
  it("never gives the animal-cell diagram to a plant-cell question", () => {
    // Now the plant diagram (Piloto B), never the animal one.
    expect(
      matchSupportDiagram({
        prompt:
          "Na célula vegetal, os cloroplastos realizam fotossíntese e a parede celular dá sustentação. Qual organela produz energia?",
        subjectName: "Biologia",
      }),
    ).toBe("celula-vegetal");
  });

  it("gives no cell diagram for generic cell, fotossíntese alone, or animal x vegetal comparison", () => {
    expect(
      matchSupportDiagram({
        prompt: "A fotossíntese sustenta quase toda a vida na Terra. Explique.",
        subjectName: "Biologia",
      }),
    ).toBeNull();
    expect(
      matchSupportDiagram({
        prompt: "Compare a célula animal com a célula vegetal e seus cloroplastos.",
        subjectName: "Biologia",
      }),
    ).toBeNull();
  });

  it("excludes biological/programming vetor and lone vetor (Piloto B)", () => {
    for (const prompt of [
      "O mosquito é vetor da dengue, doença transmitida ao hospedeiro.",
      "Em programação, um vetor guarda valores; some os elementos do código.",
      "O que é um vetor?",
    ]) {
      expect(matchSupportDiagram({ prompt }), prompt).toBeNull();
    }
  });

  it("ignores acid/base without pH and lone pH mention (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt: "O ácido clorídrico reage com uma base formando sal e água.",
        subjectName: "Química",
      }),
    ).toBeNull();
    expect(matchSupportDiagram({ prompt: "Mencione o pH.", subjectName: "Química" })).toBeNull();
  });

  it("ignores seno alone and right-triangle trig (Piloto B)", () => {
    expect(
      matchSupportDiagram({
        prompt: "Calcule o seno do ângulo no triângulo retângulo.",
        subjectName: "Matemática",
      }),
    ).toBeNull();
    expect(
      matchSupportDiagram({
        prompt: "No triângulo retângulo, seno e cosseno relacionam catetos e hipotenusa.",
        subjectName: "Matemática",
      }),
    ).toBeNull();
  });

  it("blocks Piloto B diagrams under the wrong subject", () => {
    expect(
      matchSupportDiagram({
        prompt: "Na escala de pH, pH 3 é ácido.",
        subjectName: "História",
      }),
    ).toBeNull();
    expect(
      matchSupportDiagram({
        prompt: "No ciclo trigonométrico, seno e cosseno no primeiro quadrante.",
        subjectName: "Física",
      }),
    ).toBeNull();
  });

  it("ignores generic 'célula' (spreadsheet, fuel, solar, stem)", () => {
    for (const prompt of [
      "Na planilha, a célula B2 soma os valores das células acima.",
      "A célula de combustível converte hidrogênio em eletricidade.",
      "A célula fotovoltaica do painel solar gera corrente.",
      "Células-tronco podem se diferenciar em vários tecidos.",
    ]) {
      expect(matchSupportDiagram({ prompt }), prompt).toBeNull();
    }
  });

  it("blocks keyword matches under the wrong subject", () => {
    expect(
      matchSupportDiagram({
        prompt: "Explique a função quadrática e o vértice da parábola.",
        subjectName: "História",
      }),
    ).toBeNull();
    expect(
      matchSupportDiagram({
        prompt: "Na citologia, o que faz a mitocôndria na célula?",
        subjectName: "Matemática",
      }),
    ).toBeNull();
  });

  it("skips parallel-only circuits (diagram is series)", () => {
    expect(
      matchSupportDiagram({
        prompt:
          "Dois resistores em paralelo ligados a uma bateria: qual é a corrente total do circuito?",
        subjectName: "Física",
      }),
    ).toBeNull();
  });

  it("ignores metaphorical circuit / lone resistor mentions", () => {
    expect(
      matchSupportDiagram({ prompt: "O circuito de festivais de cinema cresceu neste ano." }),
    ).toBeNull();
    expect(
      matchSupportDiagram({ prompt: "O resistor queimou e a TV parou de funcionar." }),
    ).toBeNull();
  });

  it("ignores parabola without function context (antenna/conic)", () => {
    expect(
      matchSupportDiagram({
        prompt: "A antena parabólica capta o sinal do satélite em órbita.",
        subjectName: "Física",
      }),
    ).toBeNull();
  });

  it("returns null when two diagrams match (ambiguous)", () => {
    expect(
      matchSupportDiagram({
        prompt: "Compare a função quadrática com o circuito elétrico em série com resistor e LED.",
      }),
    ).toBeNull();
  });

  it("returns null for unrelated prompts", () => {
    expect(
      matchSupportDiagram({
        prompt: "Quem foi o primeiro presidente do Brasil?",
        subjectName: "História",
      }),
    ).toBeNull();
  });
});

interface AssetRecord {
  id: string;
  arquivo: string;
  tipo: string;
  origem: string;
  autor: string;
  licenca: string;
  atribuicao: string;
  uso_permitido: string;
  alt_text: string;
  transcricao: string | null;
  sha256: string;
  bytes: number;
  conferido_em: string;
  conferido_por: string;
  [key: string]: unknown;
}

describe("bundled diagrams + assets.json record", () => {
  const record = JSON.parse(
    readFileSync(join(mobileRoot, "assets/diagrams/assets.json"), "utf8"),
  ) as { versao: number; assets: AssetRecord[] };
  const schema = JSON.parse(readFileSync(join(repoRoot, "tools/assets.schema.json"), "utf8")) as {
    required: string[];
    $defs: { asset: { required: string[]; properties: Record<string, unknown> } };
  };

  it("record has versao 1 and one entry per registry diagram", () => {
    expect(record.versao).toBe(1);
    expect(record.assets.map((a) => a.arquivo).sort()).toEqual(
      SUPPORT_DIAGRAM_META.map((m) => m.file).sort(),
    );
  });

  it("every entry satisfies the schema contract fields/patterns", () => {
    const required = schema.$defs.asset.required;
    const allowed = new Set(Object.keys(schema.$defs.asset.properties));
    for (const asset of record.assets) {
      for (const field of required) {
        expect(asset[field], `${asset.id}.${field}`).toBeDefined();
      }
      for (const key of Object.keys(asset)) {
        expect(allowed.has(key), `${asset.id}.${key} not in schema`).toBe(true);
      }
      expect(asset.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(asset.tipo).toBe("imagem");
      expect(asset.alt_text.length).toBeGreaterThanOrEqual(10);
      expect(asset.conferido_em).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(asset.licenca).toContain("não é figura oficial");
    }
  });

  it("hash/bytes match the real bundled files, within budget", () => {
    for (const asset of record.assets) {
      const bytes = readFileSync(join(mobileRoot, "assets/diagrams", asset.arquivo));
      expect(bytes.length, asset.arquivo).toBe(asset.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
      // docs/ASSET-PIPELINE.md budget: figure/diagram WebP ≤120 KB.
      expect(bytes.length, asset.arquivo).toBeLessThanOrEqual(120_000);
      // WebP magic: RIFF....WEBP
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
  });

  it("alt text in the record matches the registry pt-BR alt", () => {
    for (const meta of SUPPORT_DIAGRAM_META) {
      const asset = record.assets.find((a) => a.arquivo === meta.file)!;
      expect(asset.alt_text).toBe(meta.altText["pt-BR"]);
      expect(meta.altText["en-US"].length).toBeGreaterThan(50);
      expect(meta.title["pt-BR"].length).toBeGreaterThan(0);
      expect(meta.title["en-US"].length).toBeGreaterThan(0);
    }
  });

  it("SVG sources exist in the repo (not bundled)", () => {
    for (const meta of SUPPORT_DIAGRAM_META) {
      const svg = readFileSync(
        join(repoRoot, "assets/diagrams-src", meta.file.replace(".webp", ".svg")),
        "utf8",
      );
      expect(svg).toContain("<svg");
      expect(svg).toContain("não é figura oficial");
    }
  });
});
