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
  | { kind: "text"; text: string }
  | {
      kind: "image";
      url: string;
      alt: string | null;
      /** Declared pixel size from `![alt|800x600](url)` / title, when present. */
      width?: number;
      height?: number;
    };

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i;

/** True when a URL plausibly points at an image. */
export function isImageUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && IMAGE_EXTENSION.test(url.trim());
}

/**
 * True when RN's Image can actually render this remote figure:
 * https only (cleartext is blocked on device) and never SVG
 * (RN core has no SVG decoder; ENEM import strips those upstream).
 */
export function isRenderableImageUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https:\/\//i.test(trimmed) && isImageUrl(trimmed) && !/\.svg(?:[?#].*)?$/i.test(trimmed);
}

/** Reserved frame aspect before the figure loads (no layout jump). */
export const DEFAULT_IMAGE_ASPECT_RATIO = 4 / 3;
export const MIN_IMAGE_ASPECT_RATIO = 0.4;
export const MAX_IMAGE_ASPECT_RATIO = 2.5;
/**
 * Loaded aspect within this relative distance of the reserved frame
 * keeps the reserved height exactly (zero jump); a figure far from
 * the reservation adopts its real aspect once, for legibility.
 */
export const IMAGE_ASPECT_KEEP_TOLERANCE = 0.15;

export function clampImageAspectRatio(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return DEFAULT_IMAGE_ASPECT_RATIO;
  return Math.min(MAX_IMAGE_ASPECT_RATIO, Math.max(MIN_IMAGE_ASPECT_RATIO, ratio));
}

export interface DeclaredImageSize {
  alt: string | null;
  width?: number;
  height?: number;
}

const ALT_SIZE_SUFFIX = /^(.*?)\s*\|\s*(\d{1,5})\s*[x×]\s*(\d{1,5})\s*$/i;
const TITLE_SIZE = /(?:^|\s)(\d{1,5})\s*[x×]\s*(\d{1,5})\s*$/i;

function validSize(width: number, height: number): boolean {
  return width >= 8 && height >= 8 && width <= 20000 && height <= 20000;
}

/**
 * Parse declared dimensions encoded in markdown alt/title:
 * `![gráfico|800x600](url)`, `![|800x600](url)` or
 * `![gráfico](url "800x600")`. The size suffix never leaks into the
 * accessibility label; undeclared/invalid sizes leave alt untouched.
 */
export function parseDeclaredImageSize(
  rawAlt: string,
  rawTitle?: string | null,
): DeclaredImageSize {
  const alt = rawAlt.trim();
  const fromAlt = ALT_SIZE_SUFFIX.exec(alt);
  if (fromAlt) {
    const width = Number(fromAlt[2]);
    const height = Number(fromAlt[3]);
    if (validSize(width, height)) {
      const cleanAlt = (fromAlt[1] ?? "").trim();
      return { alt: cleanAlt.length > 0 ? cleanAlt : null, width, height };
    }
  }
  const fromTitle = rawTitle ? TITLE_SIZE.exec(rawTitle.trim()) : null;
  if (fromTitle) {
    const width = Number(fromTitle[1]);
    const height = Number(fromTitle[2]);
    if (validSize(width, height)) {
      return { alt: alt.length > 0 ? alt : null, width, height };
    }
  }
  return { alt: alt.length > 0 ? alt : null };
}

/** Aspect to reserve before load: declared size, else 4:3. */
export function reservedImageAspectRatio(width?: number, height?: number): number {
  if (width && height && validSize(width, height)) {
    return clampImageAspectRatio(width / height);
  }
  return DEFAULT_IMAGE_ASPECT_RATIO;
}

/**
 * Frame aspect once the real pixels are known. Close to the
 * reservation -> keep it (height never moves); far -> adopt the
 * measured aspect (clamped) in a single adjustment so tall/wide
 * figures stay legible instead of letterboxed tiny.
 */
export function frameAspectAfterLoad(
  reservedAspect: number,
  measuredWidth: number,
  measuredHeight: number,
): number {
  const reserved = clampImageAspectRatio(reservedAspect);
  if (!(measuredWidth > 0) || !(measuredHeight > 0)) return reserved;
  const measured = clampImageAspectRatio(measuredWidth / measuredHeight);
  const relativeDiff = Math.abs(measured - reserved) / reserved;
  return relativeDiff <= IMAGE_ASPECT_KEEP_TOLERANCE ? reserved : measured;
}

/** Reserved frame height for a container width (capped). */
export function reservedImageHeight(
  containerWidth: number,
  maxHeight: number,
  aspectRatio: number,
): number {
  const cap = Number.isFinite(maxHeight) && maxHeight > 0 ? maxHeight : RICH_TEXT_IMAGE_MAX_HEIGHT;
  if (!(containerWidth > 0)) return Math.min(180, cap);
  return Math.min(containerWidth / clampImageAspectRatio(aspectRatio), cap);
}

/** Double-tap zoom toggle for the fullscreen viewer (Android). */
export function toggledZoomScale(current: number): number {
  return current > 1.05 ? 1 : 2.5;
}

/**
 * Fullscreen image size at a zoom scale. The viewer lays the image
 * out at this size inside nested scroll views so a zoomed figure
 * can actually pan to its edges on Android (a transform scale
 * alone clips with no way to reach the corners).
 */
export function zoomedImageSize(
  windowWidth: number,
  windowHeight: number,
  scale: number,
): { width: number; height: number } {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return {
    width: Math.max(0, windowWidth) * safeScale,
    height: Math.max(0, windowHeight) * safeScale,
  };
}

// Markdown image: ![alt](url) or ![alt](url "title")
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*<?(https?:\/\/[^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g;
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
    const declared = parseDeclaredImageSize(match[1] ?? "", match[3] ?? null);
    segments.push({
      kind: "image",
      url,
      alt: declared.alt,
      ...(declared.width && declared.height
        ? { width: declared.width, height: declared.height }
        : null),
    });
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
  return parseRichText(input).some(
    (segment) => segment.kind === "image" && isRenderableImageUrl(segment.url),
  );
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
