/**
 * Stem paragraph classification for question typography.
 *
 * Official-exam stems mix an instruction ("Leia o trecho...") with
 * a texto-base (quoted passage, source line). Rendering both at
 * one size/weight made long stems a wall of display type; the
 * stem card renders instruction paragraphs at the stem size and
 * base-text paragraphs one step down inside an inset block.
 *
 * A paragraph is base text when it opens with a quote mark, or
 * when it follows a quoted paragraph and looks like a source
 * attribution (short, contains a year or an all-caps author), or
 * when it is a long passage (>280 chars) after the first
 * paragraph. The first paragraph is base text only if quoted.
 */
export interface StemParagraph {
  text: string;
  kind: "instruction" | "baseText";
}

const QUOTE_OPENERS = ["“", '"', "«", "‘", "'"];
const ATTRIBUTION_YEAR = /\b(1[5-9]\d{2}|20\d{2})\b/;

export function splitStemParagraphs(prompt: string): StemParagraph[] {
  const paragraphs = prompt
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (paragraphs.length === 0) return [{ text: prompt, kind: "instruction" }];
  let seenBaseText = false;
  return paragraphs.map((text, index) => {
    const quoted = QUOTE_OPENERS.some((opener) => text.startsWith(opener));
    const attribution =
      seenBaseText &&
      text.length <= 160 &&
      (ATTRIBUTION_YEAR.test(text) || /^[A-ZÀ-Ú]{3,}[,.]/.test(text));
    const longPassage = index > 0 && text.length > 280;
    const kind = quoted || attribution || longPassage ? "baseText" : "instruction";
    if (kind === "baseText") seenBaseText = true;
    return { text, kind };
  });
}
