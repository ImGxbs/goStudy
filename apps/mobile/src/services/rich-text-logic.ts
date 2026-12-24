/**
 * Pure parser for question/flashcard text that may embed images.
 *
 * Storage reality: ENEM import historically stripped markdown image
 * syntax down to a bare URL inside the prompt, and alternative files
 * became bare URLs as option text. Newer imports keep markdown. The
 * renderer therefore understands both forms, plus bare image URLs
 * anywhere in the text, so already-saved questions display correctly
 * without a data migration.
 */
export type RichTextSegment =
  { kind: "text"; text: string } | { kind: "image"; url: string; alt: string | null };

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i;

/** True when a URL plausibly points at an image. */
export function isImageUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && IMAGE_EXTENSION.test(url.trim());
}

// Markdown image: ![alt](url) or ![alt](url "title")
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*<?(https?:\/\/[^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
// Bare http(s) URL; trailing sentence punctuation is not part of it.
const BARE_URL = /https?:\/\/[^\s<>"')\]]+/g;

function pushText(segments: RichTextSegment[], text: string): void {
  if (text.length > 0) segments.push({ kind: "text", text });
}

function pushTextWithBareImages(segments: RichTextSegment[], text: string): void {
  let lastIndex = 0;
  for (const match of text.matchAll(BARE_URL)) {
    const raw = match[0];
    const url = raw.replace(/[.,;:!?]+$/, "");
    if (!isImageUrl(url)) continue;
    const start = match.index ?? 0;
    pushText(segments, text.slice(lastIndex, start));
    segments.push({ kind: "image", url, alt: null });
    lastIndex = start + url.length;
  }
  pushText(segments, text.slice(lastIndex));
}

/**
 * Split text into text/image segments. Malformed markdown (missing
 * closing paren, non-http target) stays as plain text; non-image
 * URLs stay as plain text. Adjacent text segments are merged and
 * surrounding blank lines around images are trimmed.
 */
export function parseRichText(input: string): RichTextSegment[] {
  if (!input) return [];
  const segments: RichTextSegment[] = [];
  let lastIndex = 0;
  for (const match of input.matchAll(MARKDOWN_IMAGE)) {
    const url = match[2] ?? "";
    if (!isImageUrl(url)) continue;
    const start = match.index ?? 0;
    pushTextWithBareImages(segments, input.slice(lastIndex, start));
    const alt = (match[1] ?? "").trim();
    segments.push({ kind: "image", url, alt: alt.length > 0 ? alt : null });
    lastIndex = start + match[0].length;
  }
  pushTextWithBareImages(segments, input.slice(lastIndex));

  const merged: RichTextSegment[] = [];
  for (const segment of segments) {
    const previous = merged[merged.length - 1];
    if (segment.kind === "text" && previous?.kind === "text") {
      previous.text += segment.text;
    } else {
      merged.push(segment.kind === "text" ? { ...segment } : segment);
    }
  }
  // Trim blank-line padding hugging images so layout stays tight.
  return merged
    .map((segment, index) => {
      if (segment.kind !== "text") return segment;
      let text = segment.text;
      if (merged[index - 1]?.kind === "image") text = text.replace(/^\s*\n\s*\n?/, "\n");
      if (merged[index + 1]?.kind === "image") text = text.replace(/\n\s*\n?\s*$/, "\n");
      return { kind: "text" as const, text };
    })
    .filter(
      (segment) =>
        segment.kind === "image" || segment.text.trim().length > 0 || merged.length === 1,
    );
}

/** True when the text embeds at least one renderable image. */
export function hasRichImages(input: string): boolean {
  return parseRichText(input).some((segment) => segment.kind === "image");
}

/** Plain-text rendering with image references removed (for labels). */
export function richTextPlain(input: string): string {
  return parseRichText(input)
    .filter(
      (segment): segment is Extract<RichTextSegment, { kind: "text" }> => segment.kind === "text",
    )
    .map((segment) => segment.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Default image height cap in a full (non-preview) rendering. */
export const RICH_TEXT_IMAGE_MAX_HEIGHT = 440;
/** Image height cap when numberOfLines marks a preview context. */
export const RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT = 120;

/**
 * Effective image height cap: an explicit maxImageHeight always
 * wins; a numberOfLines preview (carousel card, bank row) caps at
 * the preview height so one figure cannot blow the preview up to
 * full-question size; otherwise the full cap applies unchanged.
 */
export function richTextImageMaxHeight(
  numberOfLines?: number | undefined,
  maxImageHeight?: number | undefined,
): number {
  if (maxImageHeight !== undefined && Number.isFinite(maxImageHeight) && maxImageHeight > 0) {
    return maxImageHeight;
  }
  return numberOfLines ? RICH_TEXT_PREVIEW_IMAGE_MAX_HEIGHT : RICH_TEXT_IMAGE_MAX_HEIGHT;
}

/**
 * Preview contexts keep at most the first image (capped); extra
 * figures belong to the full question opened from the preview.
 * Non-preview segment lists pass through untouched.
 */
export function limitPreviewImages(
  segments: RichTextSegment[],
  preview: boolean,
): RichTextSegment[] {
  if (!preview) return segments;
  let seenImage = false;
  return segments.filter((segment) => {
    if (segment.kind !== "image") return true;
    if (seenImage) return false;
    seenImage = true;
    return true;
  });
}
