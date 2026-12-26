import { describe, expect, it } from "vitest";

import {
  DEFAULT_IMAGE_ASPECT_RATIO,
  frameAspectAfterLoad,
  hasInlineFormatting,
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
  richTextImageMaxHeight,
  richTextPlain,
  toggledZoomScale,
  zoomedImageSize,
  RICH_TEXT_IMAGE_MAX_HEIGHT,
  RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT,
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
