import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { extractPdfText, inflateRaw, orderPdfPageLines } from "../src/index";

/** Minimal synthetic PDF with one content stream (no real exam text). */
function makePdf(contentStream: string, compress = true): Uint8Array {
  const streamBytes = compress
    ? deflateSync(Buffer.from(contentStream, "latin1"))
    : Buffer.from(contentStream, "latin1");
  const header = `%PDF-1.4\n1 0 obj\n<< /Type /Page /Contents 2 0 R /Resources << /Font << /F1 3 0 R >> >> >>\nendobj\n2 0 obj\n<< /Length ${streamBytes.length}${compress ? " /Filter /FlateDecode" : ""} >>\nstream\n`;
  const footer = `\nendstream\nendobj\n3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\ntrailer\n%%EOF`;
  return new Uint8Array(
    Buffer.concat([Buffer.from(header, "latin1"), streamBytes, Buffer.from(footer, "latin1")]),
  );
}

describe("core PDF text extraction (Slice 3)", () => {
  it("inflates raw deflate", () => {
    const original = Buffer.from("goStudy ".repeat(200), "utf8");
    const compressed = deflateSync(original);
    expect(Buffer.from(inflateRaw(new Uint8Array(compressed.subarray(2)))).equals(original)).toBe(
      true,
    );
  });

  it("extracts positioned Tj text in reading order", () => {
    const content = [
      "BT /F1 12 Tf 40 700 Td (Primeira linha do caderno) Tj ET",
      "BT /F1 12 Tf 40 680 Td (Segunda linha do caderno) Tj ET",
    ].join("\n");
    const extraction = extractPdfText(makePdf(content));
    expect(extraction.imageOnly).toBe(false);
    expect(extraction.text).toContain("Primeira linha do caderno");
    expect(extraction.text.indexOf("Primeira")).toBeLessThan(extraction.text.indexOf("Segunda"));
  });

  it("scales Td advances by the Tm font scale (ETEC word positioning)", () => {
    // ETEC/PDFium shape: Tf size 1, Tm scale 10, Td word advances in
    // em units. Without scaling, every word clusters at the margin
    // and two columns interleave.
    const content = [
      "BT /F1 1 Tf 10 0 0 10 40 700 Tm (Palavra) Tj 4.5 0 Td (seguinte) Tj ET",
      "BT /F1 1 Tf 10 0 0 10 320 700 Tm (Coluna) Tj 3.5 0 Td (direita) Tj ET",
      "BT /F1 1 Tf 10 0 0 10 40 680 Tm (Outra) Tj 3 0 Td (linha) Tj ET",
      "BT /F1 1 Tf 10 0 0 10 320 680 Tm (Mais) Tj 2.5 0 Td (texto) Tj ET",
      "BT /F1 1 Tf 10 0 0 10 40 660 Tm (Fim) Tj 2 0 Td (esquerda) Tj ET",
      "BT /F1 1 Tf 10 0 0 10 320 660 Tm (Fim) Tj 2 0 Td (direita) Tj ET",
    ].join("\n");
    const extraction = extractPdfText(makePdf(content));
    expect(extraction.text).toContain("Palavra seguinte");
    expect(extraction.text).toContain("Coluna direita");
  });

  it("orders two-column pages left column fully, then right", () => {
    const line = (x: number, y: number, text: string) => ({
      x,
      y,
      fontSize: 11,
      text,
      endX: x + text.length * 5,
    });
    const lines = [
      line(43, 700, "Texto base linha um"),
      line(309, 700, "03 Terceira questao aqui"),
      line(43, 680, "Texto base linha dois"),
      line(309, 680, "(A) alternativa um"),
      line(43, 660, "01 Primeira questao aqui"),
      line(309, 660, "(B) alternativa dois"),
      line(43, 640, "(A) opcao um"),
      line(309, 640, "04 Quarta questao aqui"),
      line(43, 620, "(B) opcao dois"),
      line(309, 620, "(A) alternativa tres"),
      line(43, 600, "02 Segunda questao aqui"),
      line(309, 600, "(B) alternativa quatro"),
    ];
    const ordered = orderPdfPageLines(lines);
    expect(ordered.indexOf("01 Primeira questao aqui")).toBeLessThan(
      ordered.indexOf("03 Terceira questao aqui"),
    );
    expect(ordered.indexOf("02 Segunda questao aqui")).toBeLessThan(
      ordered.indexOf("03 Terceira questao aqui"),
    );
  });

  it("reports image-only PDFs honestly", () => {
    const extraction = extractPdfText(makePdf("q 100 0 0 100 0 0 cm /Im1 Do Q"));
    expect(extraction.imageOnly).toBe(true);
    expect(extraction.text).toBe("");
    expect(extractPdfText(new Uint8Array(Buffer.from("hello"))).imageOnly).toBe(true);
  });
});
