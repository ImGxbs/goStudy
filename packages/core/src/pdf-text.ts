/**
 * Pure-JS PDF text extraction (no native dependency, Expo Go safe).
 *
 * Hermes has no zlib and the bundle ships no PDF library, so this
 * is a small scoped extractor:
 * - FlateDecode streams via an own DEFLATE inflate;
 * - indirect objects, including objects compressed inside object
 *   streams (/ObjStm, used by COTIL/FAETEC cadernos);
 * - per-page font resources with ToUnicode CMaps (bfchar/bfrange),
 *   so CID/Type0 fonts whose glyph codes are not WinAnsi decode to
 *   real text instead of garble;
 * - text positioning (Tm/Td/TD/T*) so runs carry x/y and pages can
 *   be ordered column-aware: two-column cadernos (FAETEC/IFSP) read
 *   left column top-to-bottom, then right column, instead of
 *   interleaving lines across the gutter.
 *
 * Honest limits: scanned/image PDFs yield no text (callers must
 * gate on that — e.g. COTIL image-only gabaritos are a blocker,
 * never guessed), encrypted PDFs are unsupported, and exotic
 * encodings without a ToUnicode map fall back to WinAnsi bytes.
 * Figure content is not extracted; question parsers reject
 * figure-dependent items through the missing-context gate.
 */

/* DEFLATE inflate (RFC 1951) ------------------------------------------ */

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

class BitReader {
  private pos = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  bits(count: number): number {
    if (this.pos > this.bytes.length * 8 + 16) throw new Error("deflate stream truncated");
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.bytes[this.pos >> 3] ?? 0;
      value |= ((byte >> (this.pos & 7)) & 1) << i;
      this.pos++;
    }
    return value;
  }
  alignByte(): void {
    this.pos = Math.ceil(this.pos / 8) * 8;
  }
  byte(): number {
    const value = this.bytes[this.pos >> 3] ?? 0;
    this.pos += 8;
    return value;
  }
}

interface Huffman {
  counts: number[];
  symbols: number[];
}

function buildHuffman(lengths: readonly number[]): Huffman {
  const counts = new Array<number>(16).fill(0);
  for (const length of lengths) if (length > 0) counts[length] = (counts[length] ?? 0) + 1;
  const offsets = new Array<number>(16).fill(0);
  for (let i = 1; i < 16; i++) offsets[i] = (offsets[i - 1] ?? 0) + (counts[i - 1] ?? 0);
  const symbols = new Array<number>(lengths.filter((l) => l > 0).length).fill(0);
  lengths.forEach((length, symbol) => {
    if (length > 0) {
      symbols[offsets[length] as number] = symbol;
      offsets[length] = (offsets[length] as number) + 1;
    }
  });
  return { counts, symbols };
}

function decodeSymbol(reader: BitReader, huffman: Huffman): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let length = 1; length <= 15; length++) {
    code |= reader.bits(1);
    const count = huffman.counts[length] ?? 0;
    if (code - first < count) return huffman.symbols[index + (code - first)] as number;
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error("invalid huffman code");
}

/** Raw DEFLATE inflate, capped output to bound memory. */
export function inflateRaw(bytes: Uint8Array, maxOutput = 16_000_000): Uint8Array {
  const reader = new BitReader(bytes);
  // Growable typed array, never a JS number[]: inflating the 4.1 MB
  // seed chunk as numbers allocated ~33 MB before the copy.
  let capacity = Math.min(maxOutput, Math.max(1024, bytes.length * 3));
  let buffer = new Uint8Array(capacity);
  let outLength = 0;
  const pushByte = (byte: number) => {
    if (outLength >= maxOutput) throw new Error("inflated stream too large");
    if (outLength === capacity) {
      capacity = Math.min(maxOutput, capacity * 2);
      const next = new Uint8Array(capacity);
      next.set(buffer);
      buffer = next;
    }
    buffer[outLength] = byte;
    outLength += 1;
  };
  for (;;) {
    const finalBlock = reader.bits(1) === 1;
    const type = reader.bits(2);
    if (type === 0) {
      reader.alignByte();
      const length = reader.byte() | (reader.byte() << 8);
      reader.byte();
      reader.byte();
      for (let i = 0; i < length; i++) pushByte(reader.byte());
    } else {
      let litHuffman: Huffman;
      let distHuffman: Huffman;
      if (type === 1) {
        const litLengths = [
          ...new Array<number>(144).fill(8),
          ...new Array<number>(112).fill(9),
          ...new Array<number>(24).fill(7),
          ...new Array<number>(8).fill(8),
        ];
        litHuffman = buildHuffman(litLengths);
        distHuffman = buildHuffman(new Array<number>(30).fill(5));
      } else if (type === 2) {
        const hlit = reader.bits(5) + 257;
        const hdist = reader.bits(5) + 1;
        const hclen = reader.bits(4) + 4;
        const clenLengths = new Array<number>(19).fill(0);
        for (let i = 0; i < hclen; i++) clenLengths[CLEN_ORDER[i] as number] = reader.bits(3);
        const clenHuffman = buildHuffman(clenLengths);
        const lengths: number[] = [];
        while (lengths.length < hlit + hdist) {
          const symbol = decodeSymbol(reader, clenHuffman);
          if (symbol < 16) lengths.push(symbol);
          else if (symbol === 16) {
            const repeat = 3 + reader.bits(2);
            const previous = lengths[lengths.length - 1] ?? 0;
            for (let i = 0; i < repeat; i++) lengths.push(previous);
          } else if (symbol === 17) {
            const repeat = 3 + reader.bits(3);
            for (let i = 0; i < repeat; i++) lengths.push(0);
          } else {
            const repeat = 11 + reader.bits(7);
            for (let i = 0; i < repeat; i++) lengths.push(0);
          }
        }
        litHuffman = buildHuffman(lengths.slice(0, hlit));
        distHuffman = buildHuffman(lengths.slice(hlit));
      } else {
        throw new Error("invalid deflate block type");
      }
      for (;;) {
        const symbol = decodeSymbol(reader, litHuffman);
        if (symbol < 256) {
          pushByte(symbol);
        } else if (symbol === 256) {
          break;
        } else {
          const lengthIndex = symbol - 257;
          const length =
            (LENGTH_BASE[lengthIndex] as number) + reader.bits(LENGTH_EXTRA[lengthIndex] as number);
          const distSymbol = decodeSymbol(reader, distHuffman);
          const distance =
            (DIST_BASE[distSymbol] as number) + reader.bits(DIST_EXTRA[distSymbol] as number);
          if (distance > outLength) throw new Error("invalid deflate distance");
          for (let i = 0; i < length; i++) pushByte(buffer[outLength - distance] as number);
        }
      }
    }
    if (finalBlock) break;
  }
  return buffer.slice(0, outLength);
}

/* PDF object layer ------------------------------------------------------ */

function latin1(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return text;
}

interface PdfObject {
  /** Dictionary / body text before any stream. */
  body: string;
  /** Raw (still filtered) stream bytes, or null. Decoded lazily
   * via streamOf: image/font streams are never inflated. */
  streamRaw: Uint8Array | null;
  streamDecoded?: Uint8Array | null | undefined;
}

function streamOf(object: PdfObject | undefined): Uint8Array | null {
  if (!object?.streamRaw) return null;
  if (object.streamDecoded !== undefined) return object.streamDecoded;
  try {
    object.streamDecoded = decodeStream(object.body, object.streamRaw);
  } catch {
    object.streamDecoded = null;
  }
  return object.streamDecoded;
}

function decodeStream(dict: string, streamBytes: Uint8Array): Uint8Array | null {
  if (/FlateDecode/.test(dict)) {
    // zlib wrapper: 2 header bytes + deflate + adler32. Some
    // producers emit raw deflate; try wrapped first, then raw.
    try {
      return inflateRaw(streamBytes.subarray(2));
    } catch {
      return inflateRaw(streamBytes);
    }
  }
  if (/\/Filter/.test(dict)) return null;
  return streamBytes;
}

/**
 * Scan every indirect object (`N G obj ... endobj`), inflating
 * streams and expanding object streams so page/font dictionaries
 * compressed inside /ObjStm are visible. Later definitions win
 * (incremental updates append newer revisions).
 */
function parseObjects(bytes: Uint8Array): Map<number, PdfObject> {
  const raw = latin1(bytes);
  const objects = new Map<number, PdfObject>();
  const pendingLengths: { num: number; dataStart: number; lengthRef: number }[] = [];
  const objectPattern = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;
  while ((match = objectPattern.exec(raw)) !== null) {
    const num = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    // Bounded window: dictionaries are small; scanning the whole
    // file per object (through MBs of image data) is quadratic.
    const window = raw.slice(bodyStart, bodyStart + 32768);
    const windowStream = window.indexOf("stream");
    const windowEnd = window.indexOf("endobj");
    let endIndex = windowEnd >= 0 ? bodyStart + windowEnd : -1;
    let streamIndex = windowStream >= 0 ? bodyStart + windowStream : -1;
    if (endIndex < 0 && streamIndex < 0) {
      endIndex = raw.indexOf("endobj", bodyStart);
      if (endIndex < 0) break;
      const offset = raw.slice(bodyStart, endIndex).indexOf("stream");
      streamIndex = offset >= 0 ? bodyStart + offset : -1;
    }
    const dictBeforeStream = streamIndex > bodyStart ? raw.slice(bodyStart, streamIndex) : "";
    const hasStream =
      streamIndex > bodyStart &&
      (endIndex < 0 || streamIndex < endIndex) &&
      !dictBeforeStream.includes("endobj") &&
      raw.slice(streamIndex - 3, streamIndex) !== "end" &&
      />>\s*$/.test(dictBeforeStream.trimEnd().slice(-4));
    if (!hasStream) {
      if (endIndex < 0) endIndex = raw.indexOf("endobj", bodyStart);
      if (endIndex < 0) break;
      objects.set(num, { body: raw.slice(bodyStart, endIndex), streamRaw: null });
      objectPattern.lastIndex = endIndex + 6;
      continue;
    }
    let dataStart = streamIndex + 6;
    if (raw[dataStart] === "\r") dataStart++;
    if (raw[dataStart] === "\n") dataStart++;
    const dict = raw.slice(bodyStart, streamIndex);
    // Prefer the declared /Length: stream data may itself contain
    // the bytes "endstream" (images), which would truncate early.
    const lengthMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    const lengthRef = dict.match(/\/Length\s+(\d+)\s+\d+\s+R/)?.[1];
    let dataEnd: number;
    if (lengthMatch && dataStart + Number(lengthMatch[1]) <= raw.length) {
      dataEnd = dataStart + Number(lengthMatch[1]);
    } else {
      const endStream = raw.indexOf("endstream", dataStart);
      if (endStream < 0) break;
      dataEnd = endStream;
      if (raw[dataEnd - 1] === "\n") dataEnd--;
      if (raw[dataEnd - 1] === "\r") dataEnd--;
    }
    objects.set(num, { body: dict, streamRaw: bytes.subarray(dataStart, dataEnd) });
    if (lengthRef) pendingLengths.push({ num, dataStart, lengthRef: Number(lengthRef) });
    const afterStream = raw.indexOf("endobj", dataEnd);
    objectPattern.lastIndex = afterStream > 0 ? afterStream + 6 : dataEnd;
  }
  // Resolve indirect /Length references (IFSC): the fallback
  // endstream scan may have truncated compressed data that happens
  // to contain the bytes "endstream".
  for (const pending of pendingLengths) {
    const length = Number(objects.get(pending.lengthRef)?.body.trim());
    const object = objects.get(pending.num);
    if (object && Number.isFinite(length) && length > 0) {
      object.streamRaw = bytes.subarray(pending.dataStart, pending.dataStart + length);
      object.streamDecoded = undefined;
    }
  }
  // Expand object streams: header pairs "num offset" then bodies.
  for (const object of [...objects.values()]) {
    const objStm = /\/Type\s*\/ObjStm/.test(object.body) ? streamOf(object) : null;
    if (!objStm) continue;
    const count = Number(object.body.match(/\/N\s+(\d+)/)?.[1] ?? 0);
    const first = Number(object.body.match(/\/First\s+(\d+)/)?.[1] ?? 0);
    if (!count || !first) continue;
    const text = latin1(objStm);
    const header = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < count; i++) {
      const num = header[i * 2];
      const offset = header[i * 2 + 1];
      if (num === undefined || offset === undefined || Number.isNaN(num)) continue;
      const start = first + offset;
      const nextOffset = header[i * 2 + 3];
      const end = nextOffset !== undefined ? first + nextOffset : text.length;
      if (!objects.has(num)) {
        objects.set(num, { body: text.slice(start, end), streamRaw: null });
      }
    }
  }
  return objects;
}

/* ToUnicode CMaps ------------------------------------------------------- */

interface FontInfo {
  /** Glyph code -> unicode text. */
  toUnicode: Map<number, string> | null;
  /** Identity ToUnicode (code == unicode code point, ETEC/PDFium). */
  identityUnicode?: boolean;
  /** Bytes per glyph code (2 for CID/Type0, else 1). */
  codeBytes: 1 | 2;
  baseFont: string;
}

function hexToUnicodeText(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  let text = "";
  for (let i = 0; i + 3 < clean.length + 1 && i + 4 <= clean.length; i += 4) {
    text += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
  }
  // Odd trailing byte (single-byte destination): keep it.
  if (clean.length % 4 === 2 && clean.length >= 2) {
    text += String.fromCharCode(parseInt(clean.slice(-2), 16));
  }
  return text;
}

function parseToUnicode(stream: Uint8Array): {
  map: Map<number, string>;
  codeBytes: 1 | 2;
  identity: boolean;
} {
  const text = latin1(stream);
  const map = new Map<number, string>();
  let codeBytes: 1 | 2 = 1;
  let identity = false;
  const noteCode = (hex: string) => {
    if (hex.replace(/\s+/g, "").length >= 4) codeBytes = 2;
  };
  for (const section of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of (section[1] ?? "").matchAll(/<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>/g)) {
      noteCode(pair[1] ?? "");
      map.set(parseInt((pair[1] ?? "").replace(/\s+/g, ""), 16), hexToUnicodeText(pair[2] ?? ""));
    }
  }
  for (const section of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = section[1] ?? "";
    // <lo> <hi> <dstStart>
    for (const range of body.matchAll(
      /<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>/g,
    )) {
      noteCode(range[1] ?? "");
      const lo = parseInt((range[1] ?? "").replace(/\s+/g, ""), 16);
      const hi = parseInt((range[2] ?? "").replace(/\s+/g, ""), 16);
      const dst = parseInt((range[3] ?? "").replace(/\s+/g, ""), 16);
      if (lo === dst && hi - lo > 4096) {
        identity = true;
        continue;
      }
      if (hi - lo > 4096) continue;
      for (let code = lo; code <= hi; code++) {
        map.set(code, String.fromCharCode(dst + (code - lo)));
      }
    }
    // <lo> <hi> [<dst1> <dst2> ...]
    for (const range of body.matchAll(/<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*\[([^\]]*)\]/g)) {
      noteCode(range[1] ?? "");
      const lo = parseInt((range[1] ?? "").replace(/\s+/g, ""), 16);
      const destinations = [...(range[3] ?? "").matchAll(/<([0-9A-Fa-f\s]+)>/g)];
      destinations.forEach((destination, index) => {
        map.set(lo + index, hexToUnicodeText(destination[1] ?? ""));
      });
    }
  }
  return { map, codeBytes, identity };
}

/* Font resolution ------------------------------------------------------- */

function refsIn(text: string): number[] {
  return [...text.matchAll(/(\d+)\s+\d+\s+R/g)].map((match) => Number(match[1]));
}

function fontInfo(objects: Map<number, PdfObject>, fontObjectNum: number): FontInfo {
  const object = objects.get(fontObjectNum);
  const body = object?.body ?? "";
  const baseFont = body.match(/\/BaseFont\s*\/([^\s/<>[\]()]+)/)?.[1] ?? "";
  const isType0 = /\/Subtype\s*\/Type0/.test(body);
  let toUnicode: Map<number, string> | null = null;
  let identityUnicode = false;
  let codeBytes: 1 | 2 = isType0 ? 2 : 1;
  const toUnicodeRef = body.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/)?.[1];
  if (toUnicodeRef) {
    const cmapObject = objects.get(Number(toUnicodeRef));
    const cmapStream = streamOf(cmapObject);
    if (cmapStream) {
      const parsed = parseToUnicode(cmapStream);
      toUnicode = parsed.map;
      identityUnicode = parsed.identity;
      codeBytes = isType0 ? 2 : parsed.codeBytes;
    }
  }
  return { toUnicode, identityUnicode, codeBytes, baseFont };
}

/**
 * Resource name -> object number for one category (/Font,
 * /XObject) in a resources body (inline or referenced dict).
 */
function resourceRefs(
  objects: Map<number, PdfObject>,
  resourcesBody: string | null,
  category: string,
): Map<string, number> {
  const refs = new Map<string, number>();
  if (!resourcesBody) return refs;
  const start = resourcesBody.indexOf(`/${category}`);
  if (start < 0) return refs;
  const section = resourcesBody.slice(start);
  const refMatch = section.match(new RegExp(`^/${category}\\s+(\\d+)\\s+\\d+\\s+R`));
  let scoped: string;
  if (refMatch) {
    scoped = objects.get(Number(refMatch[1]))?.body ?? "";
  } else {
    // Inline dict: scope ends at the next resource category key
    // (search past this category's own key at position 0).
    const rest = section.slice(category.length + 1);
    const end = rest.search(
      /\/(Font|XObject|ExtGState|ColorSpace|Pattern|Shading|Properties|ProcSet)\b/,
    );
    scoped = end >= 0 ? rest.slice(0, end) : rest;
  }
  for (const entry of scoped.matchAll(/\/([A-Za-z0-9_+-]+)\s+(\d+)\s+\d+\s+R/g)) {
    const name = entry[1] as string;
    if (name !== category && !refs.has(name)) refs.set(name, Number(entry[2]));
  }
  return refs;
}

function resourcesBodyOf(objects: Map<number, PdfObject>, ownerBody: string): string | null {
  const ref = ownerBody.match(/\/Resources\s+(\d+)\s+\d+\s+R/)?.[1];
  if (ref) return objects.get(Number(ref))?.body ?? null;
  const inline = ownerBody.indexOf("/Resources");
  return inline >= 0 ? ownerBody.slice(inline) : null;
}

/**
 * Font resource name -> FontInfo for one page. Resources may be
 * inline, referenced, or inherited from the /Parent chain.
 */
function ownerFonts(objects: Map<number, PdfObject>, ownerBody: string): Map<string, FontInfo> {
  const fonts = new Map<string, FontInfo>();
  let body: string | null = ownerBody;
  for (let depth = 0; depth < 6 && body; depth++) {
    for (const [name, num] of resourceRefs(objects, resourcesBodyOf(objects, body), "Font")) {
      if (!fonts.has(name)) fonts.set(name, fontInfo(objects, num));
    }
    if (fonts.size > 0) break;
    const parentRef: string | undefined = body.match(/\/Parent\s+(\d+)\s+\d+\s+R/)?.[1];
    body = parentRef ? (objects.get(Number(parentRef))?.body ?? null) : null;
  }
  return fonts;
}

/* Content stream interpretation ----------------------------------------- */

/** WinAnsi-ish byte -> char (pt-BR accents share Latin-1 points). */
function pdfByteChar(byte: number): string {
  const winAnsi: Record<number, string> = {
    0x80: "€",
    0x85: "…",
    0x91: "‘",
    0x92: "’",
    0x93: "“",
    0x94: "”",
    0x95: "•",
    0x96: "–",
    0x97: "—",
    0xa0: " ",
  };
  return winAnsi[byte] ?? String.fromCharCode(byte);
}

function decodeGlyphBytes(bytes: number[], font: FontInfo | null): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      text += String.fromCharCode(((bytes[i] as number) << 8) | (bytes[i + 1] as number));
    }
    return text;
  }
  if (font?.toUnicode) {
    let text = "";
    if (font.codeBytes === 2) {
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const code = ((bytes[i] as number) << 8) | (bytes[i + 1] as number);
        text +=
          font.toUnicode.get(code) ??
          (font.identityUnicode && code > 0 ? String.fromCharCode(code) : "");
      }
      if (bytes.length % 2 === 1) {
        text += font.toUnicode.get(bytes[bytes.length - 1] as number) ?? "";
      }
    } else {
      for (const byte of bytes) text += font.toUnicode.get(byte) ?? pdfByteChar(byte);
    }
    return text;
  }
  if (font?.codeBytes === 2) {
    // CID font without ToUnicode: glyph codes are not text. Emit
    // nothing rather than garble that could pass quality gates.
    return "";
  }
  return bytes.map(pdfByteChar).join("");
}

/** Parse a PDF literal string starting at `start` (the '(' index). */
function parseLiteralStringBytes(content: string, start: number): { bytes: number[]; end: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = start + 1;
  while (i < content.length && depth > 0) {
    const char = content[i] as string;
    if (char === "\\") {
      const next = content[i + 1] ?? "";
      const escapes: Record<string, number> = {
        n: 10,
        r: 13,
        t: 9,
        b: 8,
        f: 12,
        "(": 40,
        ")": 41,
        "\\": 92,
      };
      if (next in escapes) {
        bytes.push(escapes[next] as number);
        i += 2;
      } else if (/[0-7]/.test(next)) {
        let octal = "";
        let j = i + 1;
        while (j < content.length && octal.length < 3 && /[0-7]/.test(content[j] as string)) {
          octal += content[j];
          j++;
        }
        bytes.push(parseInt(octal, 8) & 0xff);
        i = j;
      } else if (next === "\n" || next === "\r") {
        i += 2;
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
        i += 2;
      }
    } else if (char === "(") {
      depth++;
      bytes.push(40);
      i++;
    } else if (char === ")") {
      depth--;
      if (depth > 0) bytes.push(41);
      i++;
    } else {
      bytes.push(char.charCodeAt(0) & 0xff);
      i++;
    }
  }
  return { bytes, end: i };
}

function parseHexStringBytes(hex: string): number[] {
  const clean = hex.replace(/\s+/g, "");
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) bytes.push(parseInt(padded.slice(i, i + 2), 16));
  return bytes;
}

export interface PdfTextRun {
  page: number;
  x: number;
  y: number;
  fontSize: number;
  text: string;
}

interface Operand {
  kind: "string" | "number" | "name" | "array" | "other";
  bytes?: number[];
  value?: number;
  name?: string;
  items?: Operand[];
}

/**
 * Interpret one content stream: track text matrix position and
 * current font, emit a run per Tj/TJ/'/".
 */
interface ContentContext {
  objects: Map<number, PdfObject>;
  /** XObject resource name -> object number for this owner. */
  xobjects: Map<string, number>;
  /** Current transformation matrix [a b c d e f]. */
  ctm: [number, number, number, number, number, number];
  depth: number;
}

function contentStreamRuns(
  content: string,
  fonts: Map<string, FontInfo>,
  page: number,
  context?: ContentContext,
): PdfTextRun[] {
  const runs: PdfTextRun[] = [];
  let stack: Operand[] = [];
  let x = 0;
  let y = 0;
  let lineX = 0;
  let lineY = 0;
  let tfSize = 10;
  // Text matrix scale (Tm a/d): Td operands are in unscaled text
  // space, so a word advance of 4.255 under a 9.6-scale Tm moves
  // ~41pt, while under an identity Tm it moves 4.255pt (ETEC vs
  // gabarito producers). Effective font size = Tf size x Tm scale.
  let tmScaleX = 1;
  let tmScaleY = 1;
  const fontSize = () => tfSize * Math.max(Math.abs(tmScaleY), 0.01);
  let leading = 0;
  let font: FontInfo | null = null;
  let i = 0;
  let ctm: [number, number, number, number, number, number] = context?.ctm ?? [1, 0, 0, 1, 0, 0];
  const graphicsStack: (typeof ctm)[] = [];

  const showText = (bytesList: number[][]) => {
    const text = bytesList.map((bytes) => decodeGlyphBytes(bytes, font)).join("");
    if (text) {
      runs.push({
        page,
        x: ctm[0] * x + ctm[2] * y + ctm[4],
        y: ctm[1] * x + ctm[3] * y + ctm[5],
        fontSize: fontSize() * Math.max(Math.abs(ctm[0]), Math.abs(ctm[3]), 0.01),
        text,
      });
    }
    // Advance x roughly so same-line runs order and gap detection
    // work even when the producer positions every word absolutely
    // (x is then reset by the next Tm/Td anyway).
    x += text.length * fontSize() * 0.5;
  };

  while (i < content.length) {
    const char = content[i] as string;
    if (char === "(") {
      const parsed = parseLiteralStringBytes(content, i);
      stack.push({ kind: "string", bytes: parsed.bytes });
      i = parsed.end;
      continue;
    }
    if (char === "<" && content[i + 1] !== "<") {
      const end = content.indexOf(">", i);
      if (end > i) {
        stack.push({ kind: "string", bytes: parseHexStringBytes(content.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (char === "[" || char === "]") {
      if (char === "[") stack.push({ kind: "other", name: "[" });
      else {
        const items: Operand[] = [];
        while (stack.length > 0) {
          const item = stack.pop() as Operand;
          if (item.kind === "other" && item.name === "[") break;
          items.unshift(item);
        }
        stack.push({ kind: "array", items });
      }
      i++;
      continue;
    }
    if (char === "/") {
      let j = i + 1;
      while (j < content.length && /[^\s/<>[\](){}%]/.test(content[j] as string)) j++;
      stack.push({ kind: "name", name: content.slice(i + 1, j) });
      i = j;
      continue;
    }
    if (char === "%") {
      const end = content.indexOf("\n", i);
      i = end < 0 ? content.length : end + 1;
      continue;
    }
    if (/[-+0-9.]/.test(char)) {
      let j = i;
      while (j < content.length && /[-+0-9.]/.test(content[j] as string)) j++;
      const value = Number(content.slice(i, j));
      if (Number.isFinite(value)) stack.push({ kind: "number", value });
      i = j;
      continue;
    }
    if (/[A-Za-z'"]/.test(char)) {
      let j = i;
      while (j < content.length && /[A-Za-z0-9'"]/.test(content[j] as string)) j++;
      let operator = content.slice(i, j);
      if (operator === "T" && content[j] === "*") {
        operator = "T*";
        j++;
      }
      const numbers = stack.filter((op) => op.kind === "number").map((op) => op.value as number);
      switch (operator) {
        case "BT":
          x = 0;
          y = 0;
          lineX = 0;
          lineY = 0;
          tmScaleX = 1;
          tmScaleY = 1;
          break;
        case "Tf": {
          const name = stack.find((op) => op.kind === "name")?.name;
          if (name) font = fonts.get(name) ?? font;
          if (numbers.length > 0) tfSize = Math.abs(numbers[numbers.length - 1] as number) || 10;
          break;
        }
        case "Tm":
          if (numbers.length >= 6) {
            x = numbers[4] as number;
            y = numbers[5] as number;
            lineX = x;
            lineY = y;
            tmScaleX = numbers[0] as number;
            tmScaleY = numbers[3] as number;
          }
          break;
        case "Td":
        case "TD":
          if (numbers.length >= 2) {
            lineX += (numbers[numbers.length - 2] as number) * tmScaleX;
            lineY += (numbers[numbers.length - 1] as number) * tmScaleY;
            x = lineX;
            y = lineY;
            if (operator === "TD") leading = -(numbers[numbers.length - 1] as number) * tmScaleY;
          }
          break;
        case "TL":
          if (numbers.length > 0) leading = numbers[numbers.length - 1] as number;
          break;
        case "T*":
          lineY -= leading || fontSize() * 1.2;
          x = lineX;
          y = lineY;
          break;
        case "Tj":
        case "'":
        case '"': {
          if (operator !== "Tj") {
            lineY -= leading || fontSize() * 1.2;
            x = lineX;
            y = lineY;
          }
          const strings = stack.filter((op) => op.kind === "string");
          if (strings.length > 0) showText(strings.map((op) => op.bytes as number[]));
          break;
        }
        case "TJ": {
          const array = stack.find((op) => op.kind === "array");
          if (array?.items) {
            const parts: number[][] = [];
            for (const item of array.items) {
              if (item.kind === "string") parts.push(item.bytes as number[]);
              else if (item.kind === "number" && (item.value as number) < -200) {
                parts.push([0x20]);
              }
            }
            showText(parts);
          }
          break;
        }
        case "q":
          graphicsStack.push([...ctm] as typeof ctm);
          break;
        case "Q":
          ctm = graphicsStack.pop() ?? ctm;
          break;
        case "cm":
          if (numbers.length >= 6) {
            const m = numbers.slice(-6) as [number, number, number, number, number, number];
            ctm = [
              m[0] * ctm[0] + m[1] * ctm[2],
              m[0] * ctm[1] + m[1] * ctm[3],
              m[2] * ctm[0] + m[3] * ctm[2],
              m[2] * ctm[1] + m[3] * ctm[3],
              m[4] * ctm[0] + m[5] * ctm[2] + ctm[4],
              m[4] * ctm[1] + m[5] * ctm[3] + ctm[5],
            ];
          }
          break;
        case "Do": {
          // Form XObject (ETEC cadernos draw each page through
          // /TPLn forms with their own resources): recurse with
          // the form's fonts/XObjects under the current CTM.
          const name = stack.find((op) => op.kind === "name")?.name;
          const num = name && context ? context.xobjects.get(name) : undefined;
          const form = num !== undefined && context ? context.objects.get(num) : undefined;
          if (
            context &&
            form &&
            streamOf(form) &&
            context.depth < 4 &&
            /\/Subtype\s*\/Form/.test(form.body)
          ) {
            const formResources = resourcesBodyOf(context.objects, form.body);
            const formFonts = ownerFonts(context.objects, form.body);
            runs.push(
              ...contentStreamRuns(
                latin1(streamOf(form) as Uint8Array),
                formFonts.size > 0 ? formFonts : fonts,
                page,
                {
                  objects: context.objects,
                  xobjects: resourceRefs(context.objects, formResources, "XObject"),
                  ctm,
                  depth: context.depth + 1,
                },
              ),
            );
          }
          break;
        }
        default:
          break;
      }
      stack = [];
      i = j;
      continue;
    }
    i++;
  }
  return runs;
}

/* Column-aware line ordering -------------------------------------------- */

export interface PdfLine {
  x: number;
  y: number;
  fontSize: number;
  text: string;
  endX?: number;
}

function runsToLines(runs: readonly PdfTextRun[]): PdfLine[] {
  // Some producers draw every string twice (shadow/emboss pass at a
  // sub-point offset, e.g. ETEC/PDFium): identical text at nearly
  // the same position is one run, not two.
  const seen = new Set<string>();
  const unique = runs.filter((run) => {
    const key = `${Math.round(run.x)}:${Math.round(run.y)}:${run.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const sorted = [...unique].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfLine[] = [];
  const byYBucket = new Map<number, PdfLine[]>();
  for (const run of sorted) {
    const tolerance = Math.max(2, run.fontSize * 0.45);
    const bucket = Math.round(run.y / 4);
    let line: PdfLine | undefined;
    for (let b = bucket - 2; b <= bucket + 2 && !line; b++) {
      // A run far to the right of a line's end is the other
      // column, not a continuation of this line (FAETEC/IFSP
      // two-column cadernos): it starts its own line segment.
      line = (byYBucket.get(b) ?? []).find(
        (candidate) =>
          Math.abs(candidate.y - run.y) <= tolerance &&
          run.x >= candidate.x - 4 &&
          run.x - (candidate.endX ?? candidate.x) < 30,
      );
    }
    const entry: PdfLine & { runs: PdfTextRun[] } = (line as
      (PdfLine & { runs: PdfTextRun[] }) | undefined) ?? {
      x: run.x,
      y: run.y,
      fontSize: run.fontSize,
      text: "",
      runs: [],
    };
    if (!line) {
      lines.push(entry as PdfLine);
      const list = byYBucket.get(bucket) ?? [];
      list.push(entry as PdfLine);
      byYBucket.set(bucket, list);
    }
    entry.runs.push(run);
    entry.x = Math.min(entry.x, run.x);
    entry.endX = Math.max(entry.endX ?? 0, run.x + run.text.length * run.fontSize * 0.42);
    entry.fontSize = Math.max(entry.fontSize, run.fontSize);
  }
  for (const line of lines as (PdfLine & { runs: PdfTextRun[] })[]) {
    const ordered = [...line.runs].sort((a, b) => a.x - b.x);
    let text = "";
    let previousEnd: number | null = null;
    for (const run of ordered) {
      const gap = previousEnd === null ? 0 : run.x - previousEnd;
      if (text && !text.endsWith(" ") && !run.text.startsWith(" ") && gap > run.fontSize * 0.18) {
        text += " ";
      }
      text += run.text;
      previousEnd = run.x + run.text.length * run.fontSize * 0.42;
    }
    line.text = text.replace(/[ \t]+/g, " ").trim();
    delete (line as { runs?: PdfTextRun[] }).runs;
  }
  return lines.filter((line) => line.text.length > 0);
}

/**
 * Order one page's lines for reading. Two-column pages (a clear
 * vertical gutter with substantial text on both sides) read the
 * left column fully, then the right; full-width lines (headers,
 * texto-base spanning both columns) keep their vertical position
 * relative to the column blocks they precede. Single-column pages
 * are plain top-to-bottom.
 */
export function orderPdfPageLines(lines: readonly PdfLine[]): string[] {
  if (lines.length === 0) return [];
  const minX = Math.min(...lines.map((line) => line.x));
  // Page width from line ENDS, not starts: with starts only, a
  // two-column page looks half as wide and ordinary left-column
  // lines get misread as full-width band breaks (FAETEC).
  const maxX = Math.max(
    ...lines.map((line) => line.endX ?? line.x + line.text.length * line.fontSize * 0.42),
  );
  const width = Math.max(1, maxX - minX);
  // Candidate gutter: the midpoint band where few lines start.
  const gutter = minX + width / 2;
  const left = lines.filter((line) => line.x < gutter - width * 0.08);
  const right = lines.filter((line) => line.x > gutter - width * 0.08);
  const twoColumn =
    width > 180 && left.length >= 6 && right.length >= 6 && right.length >= lines.length * 0.25;
  const byY = (a: PdfLine, b: PdfLine) => b.y - a.y || a.x - b.x;
  if (!twoColumn) return [...lines].sort(byY).map((line) => line.text);
  // Split into vertical bands at full-width lines (starting at the
  // left margin but long enough to cross the gutter): each band
  // reads left column then right column.
  const isFullWidth = (line: PdfLine) =>
    line.x < gutter - width * 0.08 &&
    (line.endX ?? line.x + line.text.length * line.fontSize * 0.42) > gutter + width * 0.32;
  const sorted = [...lines].sort(byY);
  const out: string[] = [];
  let band: PdfLine[] = [];
  const flushBand = () => {
    const bandLeft = band.filter((line) => line.x <= gutter - width * 0.08).sort(byY);
    const bandRight = band.filter((line) => line.x > gutter - width * 0.08).sort(byY);
    // Only reorder when the band really has two columns; a lone
    // right-indented line keeps vertical order.
    if (bandLeft.length >= 3 && bandRight.length >= 3) {
      out.push(...bandLeft.map((line) => line.text), ...bandRight.map((line) => line.text));
    } else {
      out.push(...[...band].sort(byY).map((line) => line.text));
    }
    band = [];
  };
  for (const line of sorted) {
    if (isFullWidth(line) && band.length > 0) {
      flushBand();
      out.push(line.text);
    } else if (isFullWidth(line)) {
      out.push(line.text);
    } else {
      band.push(line);
    }
  }
  flushBand();
  return out;
}

/* Whole-document extraction ---------------------------------------------- */

export interface PdfTextExtraction {
  /** Column-aware reading-order text, pages separated by blank line. */
  text: string;
  pages: number;
  /** Pages that yielded any text. */
  textPages: number;
  /** Content streams decoded. */
  decodedStreams: number;
  /** True when no page yielded text (scanned/image-only PDF). */
  imageOnly: boolean;
}

/**
 * Extract text from a whole PDF. Page order follows the /Pages
 * tree when resolvable, else object order. Image-only PDFs return
 * empty text with `imageOnly: true` — callers report the blocker
 * honestly instead of inventing content.
 */
export function extractPdfText(bytes: Uint8Array): PdfTextExtraction {
  const empty: PdfTextExtraction = {
    text: "",
    pages: 0,
    textPages: 0,
    decodedStreams: 0,
    imageOnly: true,
  };
  if (bytes.length < 5 || latin1(bytes.subarray(0, 5)) !== "%PDF-") return empty;
  const objects = parseObjects(bytes);

  const pageNums: number[] = [];
  for (const [num, object] of objects) {
    if (/\/Type\s*\/Page(?![a-zA-Z])/.test(object.body)) pageNums.push(num);
  }
  // Order pages by the /Kids arrays when available.
  const kidOrder: number[] = [];
  for (const object of objects.values()) {
    if (!/\/Type\s*\/Pages(?![a-zA-Z])/.test(object.body)) continue;
    const kids = object.body.match(/\/Kids\s*\[([^\]]*)\]/)?.[1];
    if (kids) kidOrder.push(...refsIn(kids));
  }
  const orderedPages = [
    ...kidOrder.filter((num) => pageNums.includes(num)),
    ...pageNums.filter((num) => !kidOrder.includes(num)),
  ];

  let decodedStreams = 0;
  const pageTexts: string[] = [];
  const processPage = (pageBody: string, pageIndex: number): string => {
    const fonts = ownerFonts(objects, pageBody);
    const contentsMatch = pageBody.match(/\/Contents\s+(\d+)\s+\d+\s+R/)?.[1];
    const contentsArray = pageBody.match(/\/Contents\s*\[([^\]]*)\]/)?.[1];
    const contentNums = contentsArray
      ? refsIn(contentsArray)
      : contentsMatch
        ? [Number(contentsMatch)]
        : [];
    const runs: PdfTextRun[] = [];
    for (const num of contentNums) {
      const object = objects.get(num);
      const stream = streamOf(object);
      if (!stream) continue;
      decodedStreams++;
      runs.push(
        ...contentStreamRuns(latin1(stream), fonts, pageIndex, {
          objects,
          xobjects: resourceRefs(objects, resourcesBodyOf(objects, pageBody), "XObject"),
          ctm: [1, 0, 0, 1, 0, 0],
          depth: 0,
        }),
      );
    }
    return orderPdfPageLines(runsToLines(runs)).join("\n");
  };

  if (orderedPages.length > 0) {
    orderedPages.forEach((num, index) => {
      pageTexts.push(processPage(objects.get(num)?.body ?? "", index));
    });
  } else {
    // No page tree (exotic producer): every text-bearing stream in
    // object order, fonts unknown (WinAnsi fallback).
    let index = 0;
    for (const object of objects.values()) {
      // Fallback only: skip image/font streams by dictionary shape.
      if (/\/Subtype\s*\/(Image|Type1C|CIDFontType0C)/.test(object.body)) continue;
      const stream = streamOf(object);
      if (!stream) continue;
      const content = latin1(stream);
      if (!/\b(Tj|TJ|BT)\b/.test(content)) continue;
      decodedStreams++;
      const runs = contentStreamRuns(content, new Map(), index++);
      pageTexts.push(orderPdfPageLines(runsToLines(runs)).join("\n"));
    }
  }

  const textPages = pageTexts.filter((page) => page.trim().length > 0).length;
  const text = pageTexts
    .map((page) => page.trim())
    .filter(Boolean)
    .join("\n\n");
  return {
    text,
    pages: orderedPages.length > 0 ? orderedPages.length : pageTexts.length,
    textPages,
    decodedStreams,
    imageOnly: textPages === 0,
  };
}

/**
 * Legacy single-stream helper (kept for existing callers/tests):
 * shown text of one content stream, WinAnsi fonts assumed.
 */
export function pdfContentStreamText(content: string): string {
  const runs = contentStreamRuns(content, new Map(), 0);
  return runs.map((run) => run.text).join("");
}
