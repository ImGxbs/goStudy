import { describe, expect, it } from "vitest";

import { hasMath, parseMathText, spokenMathText, type MathNode } from "./math-logic";

function kinds(nodes: MathNode[]): string[] {
  return nodes.map((n) => n.kind);
}
function find(nodes: MathNode[], kind: MathNode["kind"]): MathNode | undefined {
  return nodes.find((n) => n.kind === kind);
}

describe("parseMathText", () => {
  it("renders stacked fractions from LaTeX and plain forms", () => {
    expect(find(parseMathText("$\\frac{1}{2}$"), "frac")).toMatchObject({
      numerator: [{ kind: "text", text: "1" }],
      denominator: [{ kind: "text", text: "2" }],
    });
    expect(find(parseMathText("\\frac{x+1}{2}"), "frac")).toBeTruthy();
    expect(find(parseMathText("1/2"), "frac")).toBeTruthy();
    expect(find(parseMathText("x = 3/4"), "frac")).toBeTruthy();
    expect(find(parseMathText("(a+b)/(c-1)"), "frac")).toBeTruthy();
    expect(find(parseMathText("a/b"), "frac")).toBeTruthy();
  });

  it("renders exponents and subscripts", () => {
    expect(find(parseMathText("x^2"), "sup")).toMatchObject({
      base: [{ text: "x" }],
      exponent: [{ text: "2" }],
    });
    expect(find(parseMathText("x^(n+1)"), "sup")).toBeTruthy();
    expect(find(parseMathText("$a_{10}$"), "sub")).toBeTruthy();
    expect(find(parseMathText("x_1 + x_2"), "sub")).toBeTruthy();
    expect(find(parseMathText("x²"), "sup")).toBeTruthy();
    expect(find(parseMathText("H₂O"), "sub")).toBeTruthy();
    expect(find(parseMathText("10^-3"), "sup")).toBeTruthy();
  });

  it("renders roots, Greek and symbols", () => {
    expect(find(parseMathText("sqrt(2)"), "sqrt")).toBeTruthy();
    expect(find(parseMathText("$\\sqrt[3]{8}$"), "sqrt")).toMatchObject({
      index: [{ text: "3" }],
    });
    expect(find(parseMathText("√(x+1)"), "sqrt")).toBeTruthy();
    const greek = parseMathText("$\\pi r^2$ e $\\theta$");
    expect(JSON.stringify(greek)).toContain("π");
    expect(JSON.stringify(greek)).toContain("θ");
    expect(JSON.stringify(parseMathText("x <= 5"))).toContain("≤");
    expect(JSON.stringify(parseMathText("x >= 5"))).toContain("≥");
    expect(JSON.stringify(parseMathText("x != 0"))).toContain("≠");
    expect(JSON.stringify(parseMathText("5 +- 1"))).toContain("±");
    expect(JSON.stringify(parseMathText("2*3"))).toContain("×");
    expect(JSON.stringify(parseMathText("2 x 3"))).toContain("×");
    expect(JSON.stringify(parseMathText("$90^\\circ$"))).toContain("°");
    expect(JSON.stringify(parseMathText("2pi"))).toContain("π");
  });

  it("handles nested math", () => {
    const nodes = parseMathText("$\\frac{\\sqrt{x^2+1}}{2}$");
    const frac = find(nodes, "frac");
    expect(frac).toBeTruthy();
    if (frac?.kind === "frac") {
      expect(find(frac.numerator, "sqrt")).toBeTruthy();
    }
    expect(find(parseMathText("\\(x^{2}\\)"), "sup")).toBeTruthy();
  });

  it("never treats currency amounts as math delimiters (R$ audit)", () => {
    // 207 seed rows carry two R$ amounts in one field; the text
    // between them must stay prose, amounts intact.
    const prices = "O livro custa R$3,00 e o caderno R$4,50 no total.";
    expect(parseMathText(prices)).toEqual([{ kind: "text", text: prices }]);
    expect(hasMath("de R$ 10,00 por R$ 8,00")).toBe(false);
    expect(parseMathText("US$5 e US$6")).toEqual([{ kind: "text", text: "US$5 e US$6" }]);
    // Real math next to currency still parses, and $R$ is a variable.
    expect(find(parseMathText("custou R$9,00, ou seja $x^2$ reais"), "sup")).toBeTruthy();
    expect(JSON.stringify(parseMathText("$R$"))).toContain("R");
  });

  it("does not mangle prose, dates, URLs or identifiers", () => {
    const prose = "A prova será no dia 21/12/2026, na sala e/ou no auditório.";
    expect(parseMathText(prose)).toEqual([{ kind: "text", text: prose }]);
    const url = "Veja https://example.com/aulas/matematica_1 para mais.";
    expect(parseMathText(url)).toEqual([{ kind: "text", text: url }]);
    const ident = "O arquivo study_profile_final.zip está na pasta.";
    expect(parseMathText(ident)).toEqual([{ kind: "text", text: ident }]);
    const words = "Ele foi para casa e depois estudou português.";
    expect(hasMath(words)).toBe(false);
    expect(kinds(parseMathText(words))).toEqual(["text"]);
  });

  it("COTIL 2018: Indic digits + lost fraction bar render as school notation", () => {
    // Exact source alternatives Gabriel photographed (Oriya digits,
    // fraction bar dropped to a newline): √5⁄5, 2√5⁄5, √5⁄10, 4√5⁄5.
    const cases: Array<[string, string]> = [
      ["√ହ\nହ", "5"],
      ["ଶ√ହ\nହ", "5"],
      ["√ହ\nଵ଴", "10"],
      ["ସ√ହ\nହ", "5"],
    ];
    for (const [source, denominator] of cases) {
      const nodes = parseMathText(source);
      const frac = find(nodes, "frac");
      expect(frac, source).toBeTruthy();
      if (frac?.kind === "frac") {
        expect(find(frac.numerator, "sqrt")).toBeTruthy();
        expect(JSON.stringify(frac.denominator)).toContain(denominator);
        expect(JSON.stringify(nodes)).not.toMatch(/[଀-୿]/);
      }
    }
    expect(spokenMathText("ଶ√ହ\nହ", "pt-BR")).toContain("raiz quadrada de 5");
  });

  it("radical fractions and flattened scripts", () => {
    for (const source of ["2√5/5", "√5/10", "√5/√2", "1/√2", "3√2/2√3", "⁵⁄₅", "½"]) {
      expect(find(parseMathText(source), "frac"), source).toBeTruthy();
    }
    const sqrtFrac = find(parseMathText("√(1/2)"), "sqrt");
    if (sqrtFrac?.kind === "sqrt") expect(find(sqrtFrac.content, "frac")).toBeTruthy();
    // Flattened exponent position from PDF layers.
    expect(find(parseMathText("𝑥ସ+ 8𝑥ଷ+ 15𝑥ଶ= 0"), "sup")).toBeTruthy();
    expect(JSON.stringify(parseMathText("𝑥ସ"))).not.toMatch(/[଀-୿]/);
    expect(find(parseMathText("9√3 𝑐𝑚ଶ"), "sup")).toBeTruthy();
    expect(find(parseMathText("H2O"), "sub")).toBeTruthy();
    // Prose labels stay prose.
    expect(hasMath("A sala B2 fica no bloco A")).toBe(false);
  });

  it("long prose stays prose and space before radical fraction is kept", () => {
    const prose = "A leitura do texto-base exige atenção aos detalhes. ".repeat(160);
    expect(parseMathText(prose)).toEqual([{ kind: "text", text: prose }]);
    const nodes = parseMathText("sen 45º = √2/2.");
    expect(nodes[0]).toEqual({ kind: "text", text: "sen 45º = " });
    expect(find(nodes, "frac")).toBeTruthy();
  });

  it("spoken form in pt-BR and en-US", () => {
    expect(spokenMathText("x^2", "pt-BR")).toContain("ao quadrado");
    expect(spokenMathText("sqrt(2)", "pt-BR")).toContain("raiz quadrada de 2");
    expect(spokenMathText("1/2", "pt-BR")).toContain("um meio");
    expect(spokenMathText("x^2", "en-US")).toContain("squared");
    expect(spokenMathText("$\\frac{3}{4}$", "pt-BR")).toContain("3 sobre 4");
  });
});
