import { describe, expect, it } from "vitest";

import {
  DEFAULT_IMAGE_ASPECT_RATIO,
  frameAspectAfterLoad,
  hasInlineFormatting,
  hasRichTables,
  inlineFormattingToHtml,
  hasRichImages,
  parseInlineFormatting,
  stripInlineFormatting,
  isImageUrl,
  isRenderableImageUrl,
  limitPreviewImages,
  parseDeclaredImageSize,
  parseRichText,
  reservedImageAspectRatio,
  reservedImageHeight,
  richTableCellAlignment,
  richTableColumnMinWidths,
  richTablePlainText,
  richTablePreview,
  richTextImageMaxHeight,
  richTextPlain,
  splitRichTableRow,
  toggledZoomScale,
  zoomedImageSize,
  RICH_TABLE_PREVIEW_ROWS,
  RICH_TEXT_IMAGE_MAX_HEIGHT,
  RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT,
  type RichTable,
} from "./rich-text-logic";

describe("parseRichText", () => {
  it("returns plain text untouched when there is no image", () => {
    expect(parseRichText("Quanto é 2 + 2?")).toEqual([{ kind: "text", text: "Quanto é 2 + 2?" }]);
    expect(parseRichText("")).toEqual([]);
    expect(hasRichImages("sem imagem")).toBe(false);
  });

  it("parses markdown images with alt text", () => {
    expect(parseRichText("Observe: ![gráfico](https://example.com/g.png) e responda.")).toEqual([
      { kind: "text", text: "Observe: " },
      { kind: "image", url: "https://example.com/g.png", alt: "gráfico" },
      { kind: "text", text: " e responda." },
    ]);
  });

  it("parses bare image URLs left by legacy ENEM import", () => {
    const segments = parseRichText("Observe o gráfico. https://example.com/g.png\n\nA função é");
    expect(segments).toContainEqual({ kind: "image", url: "https://example.com/g.png", alt: null });
    expect(richTextPlain("Observe o gráfico. https://example.com/g.png A função é")).toBe(
      "Observe o gráfico. A função é",
    );
  });

  it("handles an option that is only an image URL", () => {
    expect(parseRichText("https://example.com/alt-a.jpg")).toEqual([
      { kind: "image", url: "https://example.com/alt-a.jpg", alt: null },
    ]);
  });

  it("handles multiple images and query strings", () => {
    const segments = parseRichText("![a](https://x.com/1.png?w=800) meio https://x.com/2.webp fim");
    expect(segments.filter((s) => s.kind === "image")).toHaveLength(2);
    expect(segments[0]).toMatchObject({ url: "https://x.com/1.png?w=800" });
  });

  it("keeps non-image URLs and malformed markdown as text", () => {
    expect(parseRichText("Veja https://example.com/artigo para mais.")).toEqual([
      { kind: "text", text: "Veja https://example.com/artigo para mais." },
    ]);
    const malformed = "![grafico](https://example.com/g.png";
    expect(hasRichImages(malformed)).toBe(true); // bare URL still recovered
    expect(parseRichText("![x](notaurl)")).toEqual([{ kind: "text", text: "![x](notaurl)" }]);
  });

  it("does not swallow trailing sentence punctuation", () => {
    const segments = parseRichText("Veja https://example.com/g.png.");
    expect(segments).toContainEqual({ kind: "image", url: "https://example.com/g.png", alt: null });
  });

  it("isImageUrl accepts image extensions only", () => {
    expect(isImageUrl("https://x.com/a.PNG")).toBe(true);
    expect(isImageUrl("https://x.com/a.pdf")).toBe(false);
    expect(isImageUrl("ftp://x.com/a.png")).toBe(false);
  });
});

describe("preview image caps", () => {
  it("full rendering keeps the default cap, previews cap lower", () => {
    expect(richTextImageMaxHeight()).toBe(RICH_TEXT_IMAGE_MAX_HEIGHT);
    expect(richTextImageMaxHeight(3)).toBe(RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT);
    expect(richTextImageMaxHeight(3, 80)).toBe(80);
    expect(richTextImageMaxHeight(undefined, 200)).toBe(200);
    expect(richTextImageMaxHeight(3, 0)).toBe(RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT);
  });

  it("previews keep only the first image; full text keeps all", () => {
    const segments = parseRichText(
      "Veja ![a](https://x.com/a.png) e ![b](https://x.com/b.png) fim",
    );
    expect(segments.filter((s) => s.kind === "image")).toHaveLength(2);
    const preview = limitPreviewImages(segments, true);
    expect(preview.filter((s) => s.kind === "image")).toHaveLength(1);
    expect(limitPreviewImages(segments, false)).toBe(segments);
  });
});

describe("declared image dimensions + reserved frame", () => {
  it("parses ![alt|800x600](url) and strips the size from the label", () => {
    expect(parseRichText("Veja ![gráfico|800x600](https://x.com/g.png) fim")).toContainEqual({
      kind: "image",
      url: "https://x.com/g.png",
      alt: "gráfico",
      width: 800,
      height: 600,
    });
    expect(parseDeclaredImageSize("|1024x768")).toEqual({
      alt: null,
      width: 1024,
      height: 768,
    });
    expect(parseDeclaredImageSize("mapa | 640 x 480")).toEqual({
      alt: "mapa",
      width: 640,
      height: 480,
    });
  });

  it("parses dimensions from the markdown title", () => {
    expect(parseRichText('![gráfico](https://x.com/g.png "800x600")')).toContainEqual({
      kind: "image",
      url: "https://x.com/g.png",
      alt: "gráfico",
      width: 800,
      height: 600,
    });
  });

  it("ignores invalid sizes and leaves alt untouched", () => {
    expect(parseDeclaredImageSize("gráfico|0x600")).toEqual({ alt: "gráfico|0x600" });
    expect(parseDeclaredImageSize("gráfico")).toEqual({ alt: "gráfico" });
    expect(parseRichText("![gráfico](https://x.com/g.png)")).toContainEqual({
      kind: "image",
      url: "https://x.com/g.png",
      alt: "gráfico",
    });
  });

  it("reserves declared aspect, else 4:3, clamped", () => {
    expect(reservedImageAspectRatio(800, 600)).toBeCloseTo(4 / 3);
    expect(reservedImageAspectRatio(600, 800)).toBeCloseTo(0.75);
    expect(reservedImageAspectRatio()).toBe(DEFAULT_IMAGE_ASPECT_RATIO);
    expect(reservedImageAspectRatio(4000, 100)).toBe(2.5);
    expect(reservedImageAspectRatio(100, 4000)).toBe(0.4);
  });

  it("keeps reserved height when loaded aspect is close (no jump)", () => {
    // 4:3 reserved, real 820x600 (~2.5% off): frame does not move.
    expect(frameAspectAfterLoad(4 / 3, 820, 600)).toBe(4 / 3);
    expect(frameAspectAfterLoad(4 / 3, 800, 600)).toBe(4 / 3);
    // Far aspect adopts the measured one once, clamped.
    expect(frameAspectAfterLoad(4 / 3, 600, 1200)).toBe(0.5);
    expect(frameAspectAfterLoad(4 / 3, 3000, 500)).toBe(2.5);
    // Garbage measurements keep the reservation.
    expect(frameAspectAfterLoad(4 / 3, 0, 0)).toBe(4 / 3);
  });

  it("reserved height follows width and the cap", () => {
    expect(reservedImageHeight(360, 440, 4 / 3)).toBe(270);
    expect(reservedImageHeight(360, 120, 4 / 3)).toBe(120);
    expect(reservedImageHeight(0, 440, 4 / 3)).toBe(180);
    expect(reservedImageHeight(0, 120, 4 / 3)).toBe(120);
  });

  it("only https raster figures are renderable on device", () => {
    expect(isRenderableImageUrl("https://x.com/a.png")).toBe(true);
    expect(isRenderableImageUrl("http://x.com/a.png")).toBe(false);
    expect(isRenderableImageUrl("https://x.com/a.svg")).toBe(false);
    expect(isRenderableImageUrl("https://x.com/broken-image.svg")).toBe(false);
  });

  it("double-tap zoom toggles between 1x and 2.5x", () => {
    expect(toggledZoomScale(1)).toBe(2.5);
    expect(toggledZoomScale(2.5)).toBe(1);
    expect(zoomedImageSize(400, 800, 2.5)).toEqual({ width: 1000, height: 2000 });
    expect(zoomedImageSize(400, 800, 1)).toEqual({ width: 400, height: 800 });
    expect(zoomedImageSize(400, 800, Number.NaN)).toEqual({ width: 400, height: 800 });
  });
});

describe("parseInlineFormatting (booklet emphasis)", () => {
  it("parses bold, italic, underline and both, as stored in the seed", () => {
    expect(parseInlineFormatting("**Certa manhã**, as irmãs")).toEqual([
      { text: "Certa manhã", bold: true },
      { text: ", as irmãs" },
    ]);
    expect(parseInlineFormatting("o termo <u>eles</u> refere-se")).toEqual([
      { text: "o termo " },
      { text: "eles", underline: true },
      { text: " refere-se" },
    ]);
    expect(parseInlineFormatting("***muito*** e *leve* e _que_")).toEqual([
      { text: "muito", bold: true, italic: true },
      { text: " e " },
      { text: "leve", italic: true },
      { text: " e " },
      { text: "que", italic: true },
    ]);
    expect(parseInlineFormatting("<b>DISAGREES</b> <i>Poesias</i>")).toEqual([
      { text: "DISAGREES", bold: true },
      { text: " " },
      { text: "Poesias", italic: true },
    ]);
  });

  it("nests emphasis and tolerates seed artifacts", () => {
    expect(parseInlineFormatting("**_uma_** para sua irmã")).toEqual([
      { text: "uma", bold: true, italic: true },
      { text: " para sua irmã" },
    ]);
    // Footnote glosses (`**tolo **`) are not bold.
    expect(parseInlineFormatting("**tolo **, cara de bobo")).toEqual([
      { text: "**tolo **, cara de bobo" },
    ]);
    expect(parseInlineFormatting("**não** é verdadeira")).toEqual([
      { text: "não", bold: true },
      { text: " é verdadeira" },
    ]);
  });

  it("keeps math, blanks and identifiers literal (no false italic)", () => {
    for (const literal of [
      "0,5*m*(2GM/R)",
      "2 * 3 * 4",
      "grupo das _____ . Nesse grupo",
      "o sistema (**) a seguir",
      "sistema (*) vira (**) depois",
      "int **r, a = -1;\np = &a; r = &p;\nc = **r;",
      "distopia**. **Distopia: falta de esperança",
      "variável nome_do_aluno aqui",
      "sem fechamento **negrito",
      "a * b",
    ]) {
      expect(parseInlineFormatting(literal)).toEqual([{ text: literal }]);
      expect(hasInlineFormatting(literal)).toBe(false);
    }
  });

  it("strips markers for labels/TTS without touching words", () => {
    expect(stripInlineFormatting("**Certa manhã**, <u>eles</u> *viram*")).toBe(
      "Certa manhã, eles viram",
    );
    expect(richTextPlain("**Certa manhã** https://x.com/a.png")).toBe("Certa manhã");
    expect(hasInlineFormatting("**Certa manhã**")).toBe(true);
  });
});

describe("inlineFormattingToHtml (Anki export)", () => {
  it("converts emphasis to HTML and escapes the rest", () => {
    expect(inlineFormattingToHtml("**Certa** e <u>eles</u> & *viram*\nlinha")).toBe(
      "<b>Certa</b> e <u>eles</u> &amp; <i>viram</i><br>linha",
    );
    expect(inlineFormattingToHtml("{{c1::**resposta**}}")).toBe("{{c1::<b>resposta</b>}}");
    expect(inlineFormattingToHtml("2 * 3 < 7")).toBe("2 * 3 &lt; 7");
  });
});

describe("markdown tables", () => {
  // Real bank shape (ENEM 2021, seed chunk-10): bold headers,
  // right-aligned numeric columns, prose before and after.
  const ENEM =
    "Distâncias médias dos planetas ao Sol\n\n" +
    "| **Planetas** | **Distância média ao Sol (u.a.)** | **Densidade relativa média** |\n" +
    "| --- | ---: | ---: |\n" +
    "| Mercúrio | 0,39 | 5,6 |\n" +
    "| Terra | 1,0 | 5,5 |\n\n" +
    "u.a. = 150 000 000 km.";

  it("lifts a table out of the stem, keeping cell markup raw", () => {
    expect(parseRichText(ENEM)).toEqual([
      { kind: "text", text: "Distâncias médias dos planetas ao Sol\n" },
      {
        kind: "table",
        header: [
          "**Planetas**",
          "**Distância média ao Sol (u.a.)**",
          "**Densidade relativa média**",
        ],
        alignments: [null, "right", "right"],
        rows: [
          ["Mercúrio", "0,39", "5,6"],
          ["Terra", "1,0", "5,5"],
        ],
      },
      { kind: "text", text: "\nu.a. = 150 000 000 km." },
    ]);
    expect(hasRichTables(ENEM)).toBe(true);
    expect(hasRichTables("sem tabela | aqui")).toBe(false);
  });

  it("accepts no-outer-pipe rows, alignments and empty header cells", () => {
    const segments = parseRichText("Nome | Nota\n:-- | :-:\nAna | 9,5\nBia | 8");
    expect(segments).toEqual([
      {
        kind: "table",
        header: ["Nome", "Nota"],
        alignments: ["left", "center"],
        rows: [
          ["Ana", "9,5"],
          ["Bia", "8"],
        ],
      },
    ]);
    // ENEM 2021 fios: first header cell is genuinely empty.
    const fios = parseRichText("|  | **Área** |\n| --- | ---: |\n| **Fio 1** | 9 |");
    expect(fios[0]).toMatchObject({
      kind: "table",
      header: ["", "**Área**"],
      rows: [["**Fio 1**", "9"]],
    });
  });

  it("pads short body rows and truncates long ones (GFM)", () => {
    const segments = parseRichText("| A | B | C |\n|---|---|---|\n| 1 | 2 |\n| 1 | 2 | 3 | 4 |");
    expect(segments[0]).toMatchObject({
      rows: [
        ["1", "2", ""],
        ["1", "2", "3"],
      ],
    });
  });

  it("keeps escaped and code-span pipes inside cells", () => {
    expect(splitRichTableRow("| a \\| b | `x|y` |")).toEqual(["a | b", "`x|y`"]);
    expect(splitRichTableRow("sem pipe")).toBeNull();
    expect(splitRichTableRow("   ")).toBeNull();
  });

  it("never turns booklet math pipes into a table", () => {
    for (const literal of [
      "O conjunto { x ∈ IR | −5 < x < 1 } é",
      "f(x) = 2|−x + 2| − |x − 1| − 4",
      "| A | B |\n| 1 | 2 |", // no separator row
      "| A | B |\n|---|---|---|", // separator wider than header
      "Título\n---\ntexto", // heading/rule, no pipes
      "|  |  |\n|---|---|", // empty header
      "a | b\n- | - | -", // mismatched counts
    ]) {
      expect(parseRichText(literal).some((s) => s.kind === "table")).toBe(false);
    }
  });

  it("a table ends at a blank line, prose, or a figure line", () => {
    const segments = parseRichText(
      "| A | B |\n|---|---|\n| 1 | 2 |\n\nDepois | isto é prosa\n![figura](https://x.com/f.png)",
    );
    expect(segments.map((s) => s.kind)).toEqual(["table", "text", "image"]);
    const imaged = parseRichText("| A | B |\n|---|---|\n| ![f](https://x.com/f.png) | 2 |");
    expect(imaged.some((s) => s.kind === "table")).toBe(false);
    expect(imaged.some((s) => s.kind === "image")).toBe(true);
  });

  it("plain text speaks the table instead of dropping or piping it", () => {
    expect(richTextPlain(ENEM)).toBe(
      "Distâncias médias dos planetas ao Sol Planetas, Distância média ao Sol (u.a.), " +
        "Densidade relativa média; Mercúrio, 0,39, 5,6; Terra, 1,0, 5,5 u.a. = 150 000 000 km.",
    );
    const table: RichTable = {
      header: ["", "Área"],
      alignments: [null, "right"],
      rows: [["Fio 1", "9"]],
    };
    expect(richTablePlainText(table)).toBe("Área; Fio 1, 9");
  });

  it("column minimums: numeric columns narrow, prose columns wider, capped", () => {
    const table: RichTable = {
      header: ["Planetas", "Distância média ao Sol (u.a.)", "Valor"],
      alignments: [null, "right", null],
      rows: [["Mercúrio", "0,39", "150 000 000"]],
    };
    const widths = richTableColumnMinWidths(table);
    expect(widths).toHaveLength(3);
    expect(widths[0]).toBeGreaterThanOrEqual(64);
    expect(widths[1]).toBeGreaterThan(widths[0] ?? 0);
    for (const width of widths) expect(width).toBeLessThanOrEqual(208);
    // 8-column bank table must overflow a phone card (scrolls).
    const wide: RichTable = {
      header: ["", "A", "+", "B", "→", "C", "+", "D"],
      alignments: Array(8).fill(null),
      rows: [["1ª experiência", "15 g", "", "x g", "", "19 g", "", "9 g"]],
    };
    expect(richTableColumnMinWidths(wide).reduce((a, b) => a + b, 0)).toBeGreaterThan(360);
  });

  it("alignment: separator wins, numbers right, header centers", () => {
    const table: RichTable = {
      header: ["Nome", "Nota", "Obs"],
      alignments: [null, null, "center"],
      rows: [["Ana", "9,5", "ok"]],
    };
    expect(richTableCellAlignment(table, 0, "Ana")).toBe("left");
    expect(richTableCellAlignment(table, 1, "9,5")).toBe("right");
    expect(richTableCellAlignment(table, 1, "96,5 %")).toBe("right");
    expect(richTableCellAlignment(table, 2, "ok")).toBe("center");
    expect(richTableCellAlignment(table, 0, "Nome", true)).toBe("center");
    expect(richTableCellAlignment(table, 1, "3,9 a 5,0 milhões/mm³")).toBe("left");
  });

  it("previews keep header rows capped and report hidden rows", () => {
    const table: RichTable = {
      header: ["A"],
      alignments: [null],
      rows: [["1"], ["2"], ["3"], ["4"]],
    };
    expect(richTablePreview(table, false)).toEqual({ rows: table.rows, hiddenRows: 0 });
    const preview = richTablePreview(table, true);
    expect(preview.rows).toHaveLength(RICH_TABLE_PREVIEW_ROWS);
    expect(preview.hiddenRows).toBe(2);
  });
});
