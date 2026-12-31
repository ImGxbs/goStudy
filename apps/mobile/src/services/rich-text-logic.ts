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
    }
  | ({ kind: "table" } & RichTable);

/** Column alignment declared by the separator row (`:--`, `:-:`, `--:`). */
export type RichTableAlignment = "left" | "center" | "right" | null;

/**
 * A GitHub-flavored markdown table lifted out of the text so it can
 * render as a real table (school style) instead of literal pipes.
 * Cells keep their raw inline markup (`**bold**`, `*italic*`, math)
 * for the renderer's inline/math pass; the separator row is consumed
 * into `alignments` and never shown.
 */
export interface RichTable {
  header: string[];
  rows: string[][];
  alignments: RichTableAlignment[];
}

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
 * Split one markdown table row into trimmed cells, or null when the
 * line carries no unescaped pipe outside a code span. Outer pipes
 * are optional (`a | b` and `| a | b |` both split to two cells);
 * `\|` is a literal pipe inside a cell and a pipe inside backticks
 * (`` `a|b` ``) never delimits.
 */
export function splitRichTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (trimmed.length === 0) return null;
  const cells: string[] = [];
  let cell = "";
  let inCode = false;
  let sawPipe = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i] ?? "";
    if (ch === "\\" && trimmed[i + 1] === "|") {
      cell += "|";
      i += 1;
      continue;
    }
    if (ch === "`") inCode = !inCode;
    if (ch === "|" && !inCode) {
      sawPipe = true;
      cells.push(cell);
      cell = "";
      continue;
    }
    cell += ch;
  }
  if (!sawPipe) return null;
  cells.push(cell);
  // Drop the empty artifacts of the optional outer pipes only: a
  // genuinely empty first/last cell (`|  | **Área** |`, ENEM 2021)
  // is kept because the outer pipe was already consumed as the
  // delimiter that produced that empty cell.
  if (trimmed.startsWith("|")) cells.shift();
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) cells.pop();
  return cells.map((value) => value.trim());
}

const TABLE_SEPARATOR_CELL = /^:?-+:?$/;

function tableAlignments(cells: string[]): RichTableAlignment[] | null {
  const alignments: RichTableAlignment[] = [];
  for (const cell of cells) {
    if (!TABLE_SEPARATOR_CELL.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    alignments.push(left && right ? "center" : right ? "right" : left ? "left" : null);
  }
  return alignments;
}

/**
 * A table starting at `lines[start]`, or null. Recognition is
 * deliberately strict so booklet math keeps its pipes literal
 * (`|x|`, `{x ∈ IR | x > 1}`, determinant bars): a header row AND
 * the very next line a separator row (`|---|---|`, `--- | ---:`)
 * with the same cell count, at least one non-empty header cell,
 * and no image markup in any cell (an imaged cell keeps the old
 * text+figure rendering instead of a broken table). Body rows are
 * the following pipe lines, padded/truncated to the header width
 * (GFM); a blank or pipe-less line ends the table.
 */
function parseRichTableAt(
  lines: string[],
  start: number,
): { table: RichTable; nextIndex: number } | null {
  const headerLine = lines[start] ?? "";
  const separatorLine = lines[start + 1];
  if (separatorLine === undefined) return null;
  const header = splitRichTableRow(headerLine);
  const separator = splitRichTableRow(separatorLine);
  if (!header || !separator || header.length === 0) return null;
  if (header.length !== separator.length) return null;
  // One column only in the explicit outer-pipe form (`| a |` /
  // `|---|`); a bare `a` over `---` is a heading/rule, not a table.
  if (
    header.length === 1 &&
    !(headerLine.trim().startsWith("|") && separatorLine.trim().startsWith("|"))
  ) {
    return null;
  }
  if (header.every((cell) => cell.length === 0)) return null;
  const alignments = tableAlignments(separator);
  if (!alignments) return null;
  const rows: string[][] = [];
  let index = start + 2;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim().startsWith("![")) break;
    const cells = splitRichTableRow(line);
    if (!cells) break;
    if (tableAlignments(cells) && cells.length === header.length) break;
    rows.push(Array.from({ length: header.length }, (_, column) => cells[column] ?? ""));
    index += 1;
  }
  const imaged = [...header, ...rows.flat()].some(
    (cell) =>
      cell.includes("![") || /https?:\/\/\S+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#]\S*)?/i.test(cell),
  );
  if (imaged) return null;
  return { table: { header, rows, alignments }, nextIndex: index };
}

/** True when the text carries at least one markdown table. */
export function hasRichTables(input: string): boolean {
  return parseRichText(input).some((segment) => segment.kind === "table");
}

/**
 * Minimum column widths (dp) for the table layout: columns share
 * the available width equally (flex) but never shrink below what
 * their longest word needs, so a wide table (8 columns in the
 * bank) scrolls horizontally instead of crushing cells. Short
 * numeric columns stay narrow; a long prose column earns more.
 */
export function richTableColumnMinWidths(table: RichTable): number[] {
  return table.header.map((_, column) => {
    let longestWord = 0;
    let longestCell = 0;
    for (const cell of [
      table.header[column] ?? "",
      ...table.rows.map((row) => row[column] ?? ""),
    ]) {
      const plain = stripInlineFormatting(cell);
      longestCell = Math.max(longestCell, plain.length);
      for (const word of plain.split(/\s+/)) longestWord = Math.max(longestWord, word.length);
    }
    const byWord = 28 + longestWord * 7.5;
    const byCell = longestCell <= 12 ? 56 + longestCell * 4 : 104;
    return Math.round(Math.min(208, Math.max(64, byWord, byCell)));
  });
}

const NUMERIC_CELL =
  /^[+-]?(?:\d{1,3}(?:[ .]\d{3})+|\d+)(?:[.,]\d+)?\s*(?:%|°C|°|kg|g|mg|km|cm|mm|m|h|min|s)?$/;

/**
 * Effective cell alignment: the separator declaration wins; with
 * no declaration, plain numbers sit right (school tables align
 * figures) and everything else reads left. Headers center unless
 * the separator declared otherwise.
 */
export function richTableCellAlignment(
  table: RichTable,
  column: number,
  cell: string,
  header = false,
): "left" | "center" | "right" {
  const declared = table.alignments[column] ?? null;
  if (declared) return declared;
  if (header) return "center";
  return NUMERIC_CELL.test(stripInlineFormatting(cell).trim()) ? "right" : "left";
}

/** Body rows kept in a numberOfLines preview (carousel/folded text). */
export const RICH_TABLE_PREVIEW_ROWS = 2;

/**
 * Preview contexts (carousel card, folded base text) show the
 * header plus the first rows and report how many body rows are
 * hidden, mirroring the preview image cap: the full table belongs
 * to the opened question. Non-preview tables pass through whole.
 */
export function richTablePreview(
  table: RichTable,
  preview: boolean,
): { rows: string[][]; hiddenRows: number } {
  if (!preview || table.rows.length <= RICH_TABLE_PREVIEW_ROWS) {
    return { rows: table.rows, hiddenRows: 0 };
  }
  return {
    rows: table.rows.slice(0, RICH_TABLE_PREVIEW_ROWS),
    hiddenRows: table.rows.length - RICH_TABLE_PREVIEW_ROWS,
  };
}

/**
 * Split text into text/image segments. Malformed markdown (missing
 * closing paren, non-http target) stays as plain text; non-image
 * URLs stay as plain text. Adjacent text segments are merged and
 * surrounding blank lines around images are trimmed.
 */
function parseTextAndImages(input: string): RichTextSegment[] {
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
      (segment) => segment.kind !== "text" || segment.text.trim().length > 0 || merged.length === 1,
    );
}

/**
 * Split text into text/image/table segments. Markdown tables are
 * lifted out line-wise first (21 questions in the shipped seed
 * carry one; before this they showed literal pipes), and the text
 * between tables keeps the exact image parsing above. Text with
 * no table parses byte-identically to the pre-table behavior.
 */
export function parseRichText(input: string): RichTextSegment[] {
  if (!input) return [];
  if (!input.includes("|") || !input.includes("-")) return parseTextAndImages(input);
  const lines = input.split("\n");
  const segments: RichTextSegment[] = [];
  let textLines: string[] = [];
  const flushText = () => {
    if (textLines.length === 0) return;
    segments.push(...parseTextAndImages(textLines.join("\n")));
    textLines = [];
  };
  let index = 0;
  while (index < lines.length) {
    const parsed = parseRichTableAt(lines, index);
    if (parsed) {
      flushText();
      segments.push({ kind: "table", ...parsed.table });
      index = parsed.nextIndex;
    } else {
      textLines.push(lines[index] ?? "");
      index += 1;
    }
  }
  flushText();
  return segments;
}

/** True when the text embeds at least one renderable image. */
export function hasRichImages(input: string): boolean {
  return parseRichText(input).some(
    (segment) => segment.kind === "image" && isRenderableImageUrl(segment.url),
  );
}

/**
 * Inline emphasis exactly as printed in the exam booklet (Gabriel,
 * 2026-12-26: questions must be 100% faithful — bold, italic, etc.).
 *
 * Canonical storage is lightweight markdown/HTML already present in
 * parts of the seed: `**bold**`, `*italic*`, `_italic_`, `__bold__`,
 * `***both***`, `<b>/<strong>`, `<i>/<em>`, `<u>` underline,
 * `~~strike~~` and `` `code` ``. The PDF extractor now emits the
 * markdown forms from span font/flags so future extractions keep
 * the emphasis instead of flattening it.
 *
 * Guards keep non-emphasis text literal: multiplication (`0,5*m*2`
 * style spacing, `2 * 3`), fill-in blanks (`_____`), system labels
 * like `(**)`, snake_case identifiers and unmatched markers all
 * stay plain text — a wrong italic is as unfaithful as a lost one.
 */
export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
}

type InlineStyle = Omit<InlineRun, "text">;

interface InlineToken {
  open: string;
  close: string;
  style: InlineStyle;
  /** Single-char delimiters need word-boundary guards (math/blanks). */
  guarded?: boolean;
}

const INLINE_TOKENS: InlineToken[] = [
  { open: "***", close: "***", style: { bold: true, italic: true } },
  { open: "___", close: "___", style: { bold: true, italic: true }, guarded: true },
  { open: "**", close: "**", style: { bold: true } },
  { open: "__", close: "__", style: { bold: true }, guarded: true },
  { open: "~~", close: "~~", style: { strike: true } },
  { open: "*", close: "*", style: { italic: true }, guarded: true },
  { open: "_", close: "_", style: { italic: true }, guarded: true },
  { open: "`", close: "`", style: { code: true }, guarded: true },
];

const HTML_INLINE: Record<string, InlineStyle> = {
  b: { bold: true },
  strong: { bold: true },
  i: { italic: true },
  em: { italic: true },
  u: { underline: true },
  s: { strike: true },
  del: { strike: true },
  code: { code: true },
};

const MAX_INLINE_SPAN = 2000;
const OPEN_BEFORE = /[\s([{"'“‘«—–-]/;
const CLOSE_AFTER = /[\s)\]}"'”’».,;:!?—–-]/;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
}

/** Opener position is plausible emphasis, not math/blank/identifier. */
function validOpen(input: string, index: number, token: InlineToken): boolean {
  const after = input[index + token.open.length];
  if (after === undefined || /\s/.test(after)) return false;
  // `(**)` system labels and footnote `palavra**` are not emphasis:
  // content never starts with closing punctuation, and a marker
  // glued to a word on the left is a footnote/power, not an opener.
  if (/[)\]}.,;:!?%]/.test(after)) return false;
  if (isWordChar(input[index - 1])) return false;
  // A longer run of the same delimiter is a blank/rule, not emphasis.
  if (input[index - 1] === token.open[0] || after === token.open[0]) return false;
  if (!token.guarded) return true;
  const before = input[index - 1];
  if (before !== undefined && !OPEN_BEFORE.test(before)) return false;
  return true;
}

/** Closer position ends emphasis; content must carry real text. */
function validClose(
  input: string,
  index: number,
  token: InlineToken,
  contentStart: number,
): boolean {
  const content = input.slice(contentStart, index);
  if (content.length === 0 || content.length > MAX_INLINE_SPAN) return false;
  if (!/[\p{L}\p{N}]/u.test(content)) return false;
  // Markdown emphasis here is per-line (the extractor wraps each
  // line): a span crossing lines is two footnote/pointer markers
  // pairing up (POSCOMP `**r`, PAS `(**)`), not printed emphasis.
  if (content.includes("\n")) return false;
  const before = input[index - 1];
  if (before === undefined || /\s/.test(before)) return false;
  if (input[index + token.close.length] === token.close[0]) return false;
  if (!token.guarded) return true;
  const after = input[index + token.close.length];
  if (after !== undefined && !CLOSE_AFTER.test(after)) return false;
  if (isWordChar(before) && isWordChar(after)) return false;
  return true;
}

function mergeRuns(runs: InlineRun[]): InlineRun[] {
  const merged: InlineRun[] = [];
  for (const run of runs) {
    if (run.text.length === 0) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(run.bold) &&
      Boolean(prev.italic) === Boolean(run.italic) &&
      Boolean(prev.underline) === Boolean(run.underline) &&
      Boolean(prev.strike) === Boolean(run.strike) &&
      Boolean(prev.code) === Boolean(run.code)
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function parseInlineInto(input: string, style: InlineStyle, runs: InlineRun[]): void {
  let i = 0;
  let plainStart = 0;
  const flushPlain = (end: number) => {
    if (end > plainStart) {
      runs.push({ text: input.slice(plainStart, end).replace(/\\([*_~`<])/g, "$1"), ...style });
    }
  };
  while (i < input.length) {
    if (input[i] === "\\" && /[*_~`<]/.test(input[i + 1] ?? "")) {
      i += 2;
      continue;
    }
    // HTML inline tags (<b>, <i>, <u>, ...) + <br>.
    if (input[i] === "<") {
      const tag = /^<(\/?)([a-z]+)>/i.exec(input.slice(i, i + 12));
      const name = tag?.[2]?.toLowerCase();
      if (tag && name === "br" && !tag[1]) {
        flushPlain(i);
        runs.push({ text: "\n", ...style });
        i += tag[0].length;
        plainStart = i;
        continue;
      }
      if (tag && name && HTML_INLINE[name] && !tag[1]) {
        const closeTag = `</${name}>`;
        const closeIndex = input.toLowerCase().indexOf(closeTag, i + tag[0].length);
        if (closeIndex > i && closeIndex - i <= MAX_INLINE_SPAN) {
          flushPlain(i);
          parseInlineInto(
            input.slice(i + tag[0].length, closeIndex),
            { ...style, ...HTML_INLINE[name] },
            runs,
          );
          i = closeIndex + closeTag.length;
          plainStart = i;
          continue;
        }
      }
      i += 1;
      continue;
    }
    let matched = false;
    for (const token of INLINE_TOKENS) {
      if (!input.startsWith(token.open, i) || !validOpen(input, i, token)) continue;
      const contentStart = i + token.open.length;
      let searchFrom = contentStart;
      let closeIndex = -1;
      while (searchFrom < input.length) {
        const candidate = input.indexOf(token.close, searchFrom);
        if (candidate < 0) break;
        if (validClose(input, candidate, token, contentStart)) {
          closeIndex = candidate;
          break;
        }
        searchFrom = candidate + 1;
      }
      if (closeIndex < 0) continue;
      flushPlain(i);
      parseInlineInto(input.slice(contentStart, closeIndex), { ...style, ...token.style }, runs);
      i = closeIndex + token.close.length;
      plainStart = i;
      matched = true;
      break;
    }
    if (!matched) i += 1;
  }
  flushPlain(input.length);
}

/**
 * Parse inline emphasis into styled runs. Text without valid
 * emphasis returns a single plain run, byte-identical.
 */
export function parseInlineFormatting(input: string): InlineRun[] {
  if (!input) return [];
  const runs: InlineRun[] = [];
  parseInlineInto(input, {}, runs);
  return mergeRuns(runs);
}

/** True when the text carries at least one styled run. */
export function hasInlineFormatting(input: string): boolean {
  return parseInlineFormatting(input).some(
    (run) => run.bold || run.italic || run.underline || run.strike || run.code,
  );
}

/**
 * Emphasis as real HTML for Anki export (#html:true / .apkg fields):
 * markers become <b>/<i>/<u>/<s>/<code>, everything else escaped,
 * newlines become <br>. Cloze {{c1::...}} syntax passes through.
 */
export function inlineFormattingToHtml(input: string): string {
  const escape = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return parseInlineFormatting(input.trim())
    .map((run) => {
      let html = escape(run.text).replace(/\r?\n/g, "<br>");
      if (run.code) html = `<code>${html}</code>`;
      if (run.strike) html = `<s>${html}</s>`;
      if (run.underline) html = `<u>${html}</u>`;
      if (run.italic) html = `<i>${html}</i>`;
      if (run.bold) html = `<b>${html}</b>`;
      return html;
    })
    .join("");
}

/** Emphasis markers removed, words untouched (labels, TTS, search). */
export function stripInlineFormatting(input: string): string {
  return parseInlineFormatting(input)
    .map((run) => run.text)
    .join("");
}

/** Plain-text rendering with image references removed (for labels). */
/** Table as speakable plain text: header, then each row's cells. */
export function richTablePlainText(table: RichTable): string {
  return [table.header, ...table.rows]
    .map((row) =>
      row
        .map((cell) => stripInlineFormatting(cell).trim())
        .filter((cell) => cell.length > 0)
        .join(", "),
    )
    .filter((row) => row.length > 0)
    .join("; ");
}

export function richTextPlain(input: string): string {
  return parseRichText(input)
    .flatMap((segment) => {
      if (segment.kind === "text") return [stripInlineFormatting(segment.text)];
      if (segment.kind === "table") return [richTablePlainText(segment)];
      return [];
    })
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
