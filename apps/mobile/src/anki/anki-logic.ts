/**
 * Anki .apkg support — pure logic (no Expo / React Native imports).
 *
 * An .apkg is a ZIP holding a legacy-schema SQLite collection
 * (`collection.anki21`, older `collection.anki2`), a `media` JSON
 * manifest and numbered media files. This module owns everything
 * that does not need a SQLite driver or the device: safe unzip
 * (fflate, MIT), HTML field cleanup, cloze/template mapping, deck
 * and tag sanitizing, scheduling conversion both ways, and the
 * small SHA-1 Anki needs for note checksums/guids.
 *
 * Media honesty rule: goStudy flashcards are text-only, so media
 * references are never silently dropped — they become a visible
 * placeholder in the card text and are counted in the import
 * result. Media files themselves are not extracted (and never
 * written to disk, so zip-slip has nowhere to land).
 */
import { unzipSync, zipSync } from "fflate";

import { normalizeSearchText, type FlashcardState } from "@study-platform/core";

import { inlineFormattingToHtml } from "../services/rich-text-logic";

/* ------------------------------------------------------------------ */
/* Errors + limits                                                     */
/* ------------------------------------------------------------------ */

export type AnkiErrorCode =
  "not_apkg" | "too_large" | "unsupported_schema" | "corrupt_collection" | "empty_export";

export class AnkiError extends Error {
  constructor(
    readonly code: AnkiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AnkiError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Picked .apkg bytes cap (media-heavy decks stay importable). */
export const MAX_APKG_BYTES = 256 * 1024 * 1024;
/** Uncompressed collection SQLite cap (zip-bomb guard). */
export const MAX_COLLECTION_BYTES = 128 * 1024 * 1024;
/** `media` manifest cap; it is only counted, never trusted. */
export const MAX_MEDIA_MANIFEST_BYTES = 8 * 1024 * 1024;
/** Zip entry count cap (real decks: notes DB + media files). */
export const MAX_ZIP_ENTRIES = 100_000;
/** Cards read from one collection (insert loop stays bounded). */
export const MAX_IMPORT_CARDS = 100_000;

/* ------------------------------------------------------------------ */
/* Parsed card shape shared by format/import/UI                        */
/* ------------------------------------------------------------------ */

export interface AnkiScheduling {
  state: FlashcardState;
  dueAt: string;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  lastReviewedAt: string | null;
  stability: number | null;
  difficultyState: number | null;
}

export interface ParsedAnkiCard {
  front: string;
  back: string;
  /** Raw Anki deck name, e.g. "Biologia::Citologia". */
  deckName: string;
  tags: string[];
  scheduling: AnkiScheduling;
  /** Media references found in this card's fields (not imported). */
  mediaRefs: number;
  /** True when the card was suspended/buried in Anki. */
  suspended: boolean;
}

export interface ApkgContents {
  /** Which collection entry was used. */
  collectionEntry: "collection.anki21" | "collection.anki2";
  collectionBytes: Uint8Array;
  /** Media files listed in the manifest / present in the zip. */
  mediaFiles: number;
  /** Entries ignored for unsafe names or duplicates. */
  ignoredEntries: number;
}

/* ------------------------------------------------------------------ */
/* Zip handling                                                        */
/* ------------------------------------------------------------------ */

/**
 * A zip entry name is safe when it is a plain relative path: no
 * absolute paths, no `..` segments, no backslash separators, no
 * drive letters, no NUL. We never write entries to disk, but
 * unsafe names are still refused so nothing downstream can be
 * tricked into treating them as paths.
 */
export function isSafeZipEntryName(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("\\")) return false;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return false;
  return name.split("/").every((segment) => segment !== ".." && segment !== "");
}

const COLLECTION_ENTRIES = ["collection.anki21", "collection.anki2"] as const;

/**
 * Open an .apkg in memory. Only the collection database and the
 * media manifest are decompressed; media payloads are counted
 * from zip headers, never inflated. Throws AnkiError with a
 * stable code the UI maps to pt-BR/en-US copy.
 */
export function unpackApkg(bytes: Uint8Array): ApkgContents {
  if (bytes.length > MAX_APKG_BYTES) {
    throw new AnkiError("too_large", `Arquivo .apkg maior que ${MAX_APKG_BYTES} bytes`);
  }
  // ZIP local-file-header magic; anything else is not an .apkg.
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new AnkiError("not_apkg", "Arquivo não é um .apkg (ZIP) válido");
  }
  let entryCount = 0;
  let ignoredEntries = 0;
  let mediaFiles = 0;
  let hasNewSchemaOnly = false;
  const seen = new Set<string>();
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new AnkiError("too_large", "Arquivo .apkg com entradas demais");
        }
        const name = file.name;
        if (!isSafeZipEntryName(name) || seen.has(name)) {
          ignoredEntries += 1;
          return false;
        }
        seen.add(name);
        if (name === "collection.anki21b") hasNewSchemaOnly = true;
        if ((COLLECTION_ENTRIES as readonly string[]).includes(name)) {
          if (file.originalSize > MAX_COLLECTION_BYTES) {
            throw new AnkiError("too_large", "Coleção do .apkg grande demais");
          }
          return true;
        }
        if (name === "media") {
          return file.originalSize <= MAX_MEDIA_MANIFEST_BYTES;
        }
        // Numbered media payloads (and anything else): count only.
        if (/^\d+$/.test(name)) mediaFiles += 1;
        return false;
      },
    });
  } catch (error) {
    if (error instanceof AnkiError) throw error;
    throw new AnkiError("not_apkg", "Não foi possível abrir o .apkg");
  }
  const entry = COLLECTION_ENTRIES.find((name) => unzipped[name]);
  if (!entry) {
    // Modern Anki can export only collection.anki21b (zstd-compressed
    // new schema). Without a zstd decoder we say so plainly instead
    // of pretending the file is corrupt.
    if (hasNewSchemaOnly) {
      throw new AnkiError(
        "unsupported_schema",
        "Este .apkg usa o formato novo do Anki; exporte com suporte a versões antigas",
      );
    }
    throw new AnkiError("not_apkg", "O .apkg não contém a coleção de cartões");
  }
  const collectionBytes = unzipped[entry] as Uint8Array;
  if (collectionBytes.length > MAX_COLLECTION_BYTES) {
    throw new AnkiError("too_large", "Coleção do .apkg grande demais");
  }
  // The manifest maps "0" -> "file.png"; count it when the zip
  // headers alone under-report (e.g. manifest without payloads).
  const manifest = unzipped["media"];
  if (manifest && mediaFiles === 0) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(manifest)) as unknown;
      if (parsed && typeof parsed === "object") {
        mediaFiles = Object.keys(parsed as Record<string, unknown>).length;
      }
    } catch {
      // A broken manifest only affects the media count, not import.
    }
  }
  return { collectionEntry: entry, collectionBytes, mediaFiles, ignoredEntries };
}

/**
 * Pack a collection SQLite image as an .apkg Anki can import:
 * the same legacy-schema database under both entry names (newer
 * Anki prefers .anki21, older reads .anki2) plus an empty media
 * manifest — goStudy cards carry no media files.
 */
export function packApkg(collectionBytes: Uint8Array): Uint8Array {
  return zipSync(
    {
      "collection.anki21": collectionBytes,
      "collection.anki2": collectionBytes,
      media: new TextEncoder().encode("{}"),
    },
    { level: 6 },
  );
}

/* ------------------------------------------------------------------ */
/* Field HTML -> goStudy text                                          */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
};

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export interface CleanedField {
  text: string;
  mediaRefs: number;
}

/**
 * Convert one Anki field (HTML) to goStudy plain text. Cloze
 * markers {{c1::...}} survive verbatim (goStudy uses the same
 * syntax); images/sounds become a visible placeholder and are
 * counted, never silently dropped.
 */
export function cleanAnkiField(raw: string): CleanedField {
  let mediaRefs = 0;
  let text = raw ?? "";
  text = text.replace(/\[sound:([^\]]+)\]/gi, (_whole, name: string) => {
    mediaRefs += 1;
    return ` [áudio: ${name.trim()}] `;
  });
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    mediaRefs += 1;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim();
    return src ? ` [imagem: ${src}] ` : " [imagem] ";
  });
  text = text
    .replace(
      /<(b|strong|i|em|u|s|del|code)>([\s\S]*?)<\/\1>/gi,
      (_whole, tag: string, inner: string) => {
        const marker =
          tag.toLowerCase() === "b" || tag.toLowerCase() === "strong"
            ? "**"
            : tag.toLowerCase() === "u"
              ? "<u>"
              : tag.toLowerCase() === "s" || tag.toLowerCase() === "del"
                ? "~~"
                : tag.toLowerCase() === "code"
                  ? "`"
                  : "*";
        const close = marker === "<u>" ? "</u>" : marker;
        const core = inner.replace(/<[^>]+>/g, "").trim();
        if (!core) return inner;
        const lead = /^\s/.test(inner) ? " " : "";
        const trail = /\s$/.test(inner) ? " " : "";
        return `${lead}${marker}${core}${close}${trail}`;
      },
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "");
  text = decodeHtmlEntities(text);
  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { text, mediaRefs };
}

/** Escape goStudy text back into an Anki HTML field. */
export function escapeAnkiField(text: string): string {
  return inlineFormattingToHtml(text);
}

/* ------------------------------------------------------------------ */
/* Cloze + templates                                                   */
/* ------------------------------------------------------------------ */

const CLOZE_RE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

export function clozeIndexes(text: string): number[] {
  const indexes = new Set<number>();
  for (const match of text.matchAll(CLOZE_RE)) {
    const index = Number(match[1]);
    if (Number.isInteger(index) && index >= 1) indexes.add(index);
  }
  return [...indexes].sort((a, b) => a - b);
}

/**
 * Front for one cloze card: the target deletion stays hidden as
 * {{c1::answer::hint}} (goStudy blanks it until reveal); other
 * deletions are filled in, exactly like Anki renders the card.
 */
export function clozeFrontFor(text: string, targetIndex: number): string {
  return text.replace(CLOZE_RE, (_whole, index: string, answer: string, hint?: string) => {
    if (Number(index) === targetIndex) {
      return hint?.trim() ? `{{c1::${answer.trim()}::${hint.trim()}}}` : `{{c1::${answer.trim()}}}`;
    }
    return answer.trim();
  });
}

export function clozeAnswersFor(text: string, targetIndex: number): string[] {
  const answers: string[] = [];
  for (const match of text.matchAll(CLOZE_RE)) {
    if (Number(match[1]) === targetIndex && match[2]?.trim()) answers.push(match[2].trim());
  }
  return answers;
}

/**
 * Field names a card template references, in order, ignoring
 * Anki modifiers ({{type:Front}}, {{hint:Extra}}, {{#Tags}}…)
 * and the special {{FrontSide}}.
 */
export function templateFieldRefs(template: string): string[] {
  const refs: string[] = [];
  for (const match of (template ?? "").matchAll(/\{\{([^{}]+)\}\}/g)) {
    let name = (match[1] ?? "").trim();
    if (name.startsWith("#") || name.startsWith("/") || name.startsWith("^")) continue;
    const colon = name.lastIndexOf(":");
    if (colon >= 0) name = name.slice(colon + 1).trim();
    if (!name || name === "FrontSide" || name === "Tags" || name === "Type" || name === "Deck") {
      continue;
    }
    if (!refs.includes(name)) refs.push(name);
  }
  return refs;
}

/* ------------------------------------------------------------------ */
/* Deck / tag names                                                    */
/* ------------------------------------------------------------------ */

/**
 * Deck "Matemática::Álgebra::Funções" -> subject "Matemática",
 * topic "Álgebra › Funções". The built-in Default deck maps to
 * the caller-provided fallback label (localized in the UI layer).
 */
export function splitDeckName(
  deckName: string,
  fallbackSubject: string,
): { subject: string; topic: string | null } {
  const segments = (deckName ?? "")
    .split("::")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const first = segments[0];
  if (!first || first === "Default") return { subject: fallbackSubject, topic: null };
  const topic = segments.slice(1).join(" › ").slice(0, 200).trim();
  return { subject: first.slice(0, 200), topic: topic || null };
}

/** goStudy subject/topic -> Anki deck name (no "::" inside parts). */
export function deckNameFor(subject: string, topic: string | null): string {
  const clean = (value: string) =>
    value.replace(/::/g, " : ").replace(/\s+/g, " ").trim() || "goStudy";
  return topic ? `${clean(subject)}::${clean(topic)}` : clean(subject);
}

/** Anki tags cannot contain spaces; goStudy tags cap at 80 chars. */
export function sanitizeImportedTag(tag: string): string | null {
  const cleaned = tag.trim().replace(/\s+/g, "_").slice(0, 80);
  return cleaned || null;
}

export function sanitizeExportedTag(tag: string): string | null {
  const cleaned = tag.trim().replace(/\s+/g, "_").replace(/::/g, ":");
  return cleaned || null;
}

/** Dedup identity for a card: normalized front + back. */
export function ankiDedupKey(front: string, back: string): string {
  return `${normalizeSearchText(front)}\u0000${normalizeSearchText(back)}`;
}

/* ------------------------------------------------------------------ */
/* Scheduling conversion                                               */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
export const clampEase = (value: number) =>
  Math.min(2.8, Math.max(1.3, Number.isFinite(value) && value > 0 ? value : 2.5));

export interface AnkiCardRowScheduling {
  type: number;
  queue: number;
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  /** FSRS memory state from cards.data, when present. */
  stability: number | null;
  difficultyState: number | null;
  lastReviewedAtMs: number | null;
}

/**
 * Anki card row -> goStudy scheduling. `crtSeconds` is the
 * collection creation time Anki counts review due days from;
 * `now` anchors new/learning cards. Suspended/buried cards come
 * back as new (content preserved, nothing hidden forever).
 */
export function schedulingFromAnki(
  row: AnkiCardRowScheduling,
  crtSeconds: number,
  now: Date,
): { scheduling: AnkiScheduling; suspended: boolean } {
  const suspended = row.queue < 0;
  const easeFactor = clampEase(row.factor > 0 ? row.factor / 1000 : 2.5);
  const base = {
    easeFactor,
    repetitions: Math.max(0, Math.floor(row.reps) || 0),
    lapses: Math.max(0, Math.floor(row.lapses) || 0),
    lastReviewedAt:
      row.lastReviewedAtMs && row.lastReviewedAtMs > 0
        ? new Date(row.lastReviewedAtMs).toISOString()
        : null,
    stability: row.stability,
    difficultyState: row.difficultyState,
  };
  if (suspended || row.type === 0) {
    // New-card due is a position; keep order via a ms offset.
    const positionMs = Math.min(Math.max(0, row.due || 0), 3_600_000);
    return {
      suspended,
      scheduling: {
        ...base,
        state: "new",
        dueAt: new Date(now.getTime() + positionMs).toISOString(),
        intervalDays: 0,
        repetitions: suspended ? base.repetitions : 0,
      },
    };
  }
  if (row.type === 2) {
    const dueMs = crtSeconds > 0 ? (crtSeconds + row.due * 86_400) * 1000 : now.getTime();
    return {
      suspended,
      scheduling: {
        ...base,
        state: "review",
        dueAt: new Date(dueMs).toISOString(),
        intervalDays: Math.min(36_500, Math.max(1, row.ivl || 1)),
      },
    };
  }
  // Learning (1) / relearning (3). queue 3 = day-learning, due in
  // days since crt; otherwise due is a unix timestamp in seconds.
  const dueMs =
    row.queue === 3 && crtSeconds > 0
      ? (crtSeconds + row.due * 86_400) * 1000
      : row.due > 1_000_000_000
        ? row.due * 1000
        : now.getTime();
  return {
    suspended,
    scheduling: {
      ...base,
      state: row.type === 3 ? "relearning" : "learning",
      dueAt: new Date(dueMs).toISOString(),
      intervalDays: row.ivl > 0 ? Math.min(36_500, row.ivl) : 0,
    },
  };
}

export interface AnkiCardExportScheduling {
  type: number;
  queue: number;
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  left: number;
  data: string;
}

/** goStudy scheduling -> Anki card row fields for export. */
export function schedulingToAnki(
  card: Pick<
    AnkiScheduling,
    "state" | "dueAt" | "intervalDays" | "easeFactor" | "repetitions" | "lapses"
  > & { stability: number | null; difficultyState: number | null },
  crtSeconds: number,
  newPosition: number,
): AnkiCardExportScheduling {
  const factor = Math.round(clampEase(card.easeFactor) * 1000);
  const data =
    card.stability !== null && card.difficultyState !== null
      ? JSON.stringify({ s: card.stability, d: card.difficultyState })
      : "";
  const common = {
    factor,
    reps: Math.max(0, Math.floor(card.repetitions) || 0),
    lapses: Math.max(0, Math.floor(card.lapses) || 0),
    left: 0,
    data,
  };
  const dueMs = Date.parse(card.dueAt);
  if (card.state === "new") {
    return { ...common, type: 0, queue: 0, due: newPosition, ivl: 0 };
  }
  if (card.state === "review") {
    const dueDays = Number.isFinite(dueMs) ? Math.round((dueMs / 1000 - crtSeconds) / 86_400) : 0;
    return {
      ...common,
      type: 2,
      queue: 2,
      due: dueDays,
      ivl: Math.min(36_500, Math.max(1, Math.round(card.intervalDays) || 1)),
    };
  }
  const intervalSeconds = Math.max(60, Math.round(card.intervalDays * 86_400) || 600);
  return {
    ...common,
    type: card.state === "relearning" ? 3 : 1,
    queue: 1,
    due: Number.isFinite(dueMs) ? Math.floor(dueMs / 1000) : Math.floor(Date.now() / 1000),
    ivl: -intervalSeconds,
  };
}

/** Local-midnight collection creation time, like Anki's crt. */
export function collectionCrtSeconds(now: Date): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor(midnight.getTime() / 1000);
}

export { DAY_MS };

/* ------------------------------------------------------------------ */
/* SHA-1 (note checksum + deterministic guid)                          */
/* ------------------------------------------------------------------ */

const SHA1_K = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6] as const;

/** Small self-contained SHA-1 over UTF-8 bytes (hex digest). */
export function sha1Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 9 + 63) >> // + 0x80 + 8-byte length, round to 64
    6) <<
    6) as number;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000));

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (value: number, bits: number) => (value << bits) | (value >>> (32 - bits));

  for (let chunk = 0; chunk < paddedLength; chunk += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(chunk + i * 4);
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(
        (w[i - 3] as number) ^ (w[i - 8] as number) ^ (w[i - 14] as number) ^ (w[i - 16] as number),
        1,
      );
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = SHA1_K[0];
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = SHA1_K[1];
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = SHA1_K[2];
      } else {
        f = b ^ c ^ d;
        k = SHA1_K[3];
      }
      const temp = (rotl(a, 5) + f + e + k + (w[i] as number)) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Anki note checksum: first 8 hex digits of sha1(sort field). */
export function ankiChecksum(sortField: string): number {
  return Number.parseInt(sha1Hex(sortField).slice(0, 8), 16);
}

const GUID_ALPHABET =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";

/**
 * Deterministic note guid from content: re-exporting the same
 * card yields the same guid, so Anki updates instead of
 * duplicating on re-import.
 */
export function ankiGuid(seed: string): string {
  const hex = sha1Hex(seed);
  let guid = "";
  for (let i = 0; i < 10; i++) {
    const byte = Number.parseInt(hex.slice(i * 4, i * 4 + 4), 16);
    guid += GUID_ALPHABET[byte % GUID_ALPHABET.length];
  }
  return guid;
}
