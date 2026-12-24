/**
 * `.studyprofile` format v1 (Stage 2, decisions D7/D8).
 *
 * ZIP bundle: manifest.json + manifest.sha256 + profile.json +
 * Stage 4 content, Stage 5 learning, and Stage 7 planning
 * collection files (subjects/.../questions/flashcards/tasks/...).
 * Format version stays 1: new collection files are additive and
 * optional on read, so Stage 2/3/4/5/6 files still import.
 * Compact exports carry questions/lists/flashcards (with scheduling
 * state) and tasks/goals; attempts/exams/flashcard reviews and
 * study sessions are full-backup history
 * (docs/STUDYPROFILE_FORMAT.md) and are stripped from compact files.
 * Optional password encryption for full backups: the whole inner ZIP
 * is encrypted with AES-256-GCM, key derived with Argon2id
 * (scrypt accepted on read as fallback), parameters in an unencrypted
 * outer header (encryption.json + payload.bin inside an outer ZIP).
 *
 * Pure JS only (fflate, @noble/ciphers, @noble/hashes) so it runs in
 * Hermes/Expo Go and Tauri without native modules. No hand-rolled
 * cipher: AES-GCM and Argon2id come from audited noble libraries.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";

import {
  ProfileCollectionSchema,
  type ProfileCollection,
  type RandomBytes,
} from "@study-platform/core";

export const FORMAT_VERSION = 1;
export const PROFILE_FILE_EXTENSION = ".studyprofile";

const MAX_TOTAL_UNCOMPRESSED = 64 * 1024 * 1024;
const MAX_ENTRY_UNCOMPRESSED = 32 * 1024 * 1024;
const COLLECTION_FILES = {
  categories: "categories.json",
  subjects: "subjects.json",
  topics: "topics.json",
  lessons: "lessons.json",
  playlists: "playlists.json",
  playlistItems: "playlist_items.json",
  tags: "tags.json",
  tagAssignments: "tag_assignments.json",
  notes: "notes.json",
  questions: "questions.json",
  questionLists: "question_lists.json",
  questionListItems: "question_list_items.json",
  attempts: "attempts.json",
  exams: "exams.json",
  examQuestions: "exam_questions.json",
  flashcards: "flashcards.json",
  flashcardReviews: "flashcard_reviews.json",
  tasks: "tasks.json",
  goals: "goals.json",
  studySessions: "study_sessions.json",
  // Refinement 1 R1.9: essay submissions + corrections. Additive and
  // optional on read (older files lack it); carried by compact and
  // full exports like notes, since the text is the student's own.
  essays: "essays.json",
} as const;
type ContentCollectionKey = keyof typeof COLLECTION_FILES;

/** History collections only a full backup carries (compact strips). */
const FULL_ONLY_COLLECTIONS: readonly ContentCollectionKey[] = [
  "attempts",
  "exams",
  "examQuestions",
  "flashcardReviews",
  "studySessions",
];

const PLAIN_ENTRIES = new Set([
  "manifest.json",
  "manifest.sha256",
  "profile.json",
  ...Object.values(COLLECTION_FILES),
]);
const ENCRYPTED_ENTRIES = new Set(["encryption.json", "payload.bin"]);

export type ExportKind = "compact" | "full";

export type ProfileFileErrorCode =
  | "INVALID_FILE"
  | "CORRUPTED"
  | "UNSUPPORTED_VERSION"
  | "PASSWORD_REQUIRED"
  | "WRONG_PASSWORD"
  | "ENCRYPTION_ONLY_FULL";

export class ProfileFileError extends Error {
  constructor(
    readonly code: ProfileFileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProfileFileError";
    // Extending built-ins breaks `instanceof` under some Hermes/Babel
    // transpilation paths; restore the prototype chain explicitly so
    // callers can reliably distinguish typed file errors on device.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const ManifestSchema = z.object({
  magic: z.literal("studyprofile"),
  formatVersion: z.number().int().positive(),
  exportKind: z.enum(["compact", "full"]),
  exportedAt: z.string().datetime({ offset: true }),
  appVersion: z.string(),
  schemaVersion: z.number().int().positive(),
  profile: z.object({ id: z.string(), displayName: z.string() }).nullable(),
  originDeviceId: z.string(),
  collections: z.record(
    z.string(),
    z.object({ file: z.string(), count: z.number().int().nonnegative(), sha256: z.string() }),
  ),
  encryption: z.null(),
  // Refinement 2 R2.7: present only on shared-module files (a
  // .studyprofile subset: one subject/module, no profile/preferences).
  // Additive + optional: older files lack it, older apps strip it.
  share: z
    .object({
      kind: z.literal("module"),
      subjectName: z.string().max(200),
      topicName: z.string().max(200).nullable(),
    })
    .nullable()
    .optional(),
});
export type Manifest = z.infer<typeof ManifestSchema>;

const EncryptionHeaderSchema = z.object({
  magic: z.literal("studyprofile"),
  formatVersion: z.number().int().positive(),
  encryption: z.object({
    cipher: z.literal("aes-256-gcm"),
    kdf: z.enum(["argon2id", "scrypt"]),
    salt: z.string(),
    nonce: z.string(),
    params: z.record(z.string(), z.number()),
  }),
});

export interface ParsedProfileFile {
  manifest: Manifest;
  collection: ProfileCollection;
  encrypted: boolean;
}

/* ---------------- helpers ---------------- */

/** SHA-256 (hex) of a whole .studyprofile file, for verify-on-write. */
export function profileFileSha256(bytes: Uint8Array): string {
  return sha256Hex(bytes);
}

function sha256Hex(bytes: Uint8Array): string {
  return [...sha256(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : B64[c & 63];
  }
  return out;
}
function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = B64.indexOf(char);
    if (value < 0) throw new ProfileFileError("CORRUPTED", "Invalid base64 in header");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function unzipChecked(bytes: Uint8Array, allowed: Set<string>): Record<string, Uint8Array> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new ProfileFileError("INVALID_FILE", "Not a valid .studyprofile file (bad ZIP)");
  }
  let total = 0;
  for (const [name, data] of Object.entries(entries)) {
    if (name.includes("..") || name.startsWith("/") || name.includes("\\")) {
      throw new ProfileFileError("CORRUPTED", `Unsafe ZIP entry: ${name}`);
    }
    if (!allowed.has(name)) {
      throw new ProfileFileError("CORRUPTED", `Unexpected ZIP entry: ${name}`);
    }
    if (data.length > MAX_ENTRY_UNCOMPRESSED) {
      throw new ProfileFileError("CORRUPTED", `ZIP entry too large: ${name}`);
    }
    total += data.length;
    if (total > MAX_TOTAL_UNCOMPRESSED) {
      throw new ProfileFileError("CORRUPTED", "File too large when uncompressed");
    }
  }
  return entries;
}

function parseJson(bytes: Uint8Array, what: string): unknown {
  try {
    return JSON.parse(strFromU8(bytes)) as unknown;
  } catch {
    throw new ProfileFileError("CORRUPTED", `Invalid JSON in ${what}`);
  }
}

/* ---------------- export ---------------- */

export interface ExportOptions {
  collection: ProfileCollection;
  exportKind: ExportKind;
  /** R2.7 shared-module marker written into the manifest. */
  share?: { kind: "module"; subjectName: string; topicName: string | null };
  appVersion: string;
  schemaVersion: number;
  originDeviceId: string;
  activeProfileId?: string | null;
  password?: string;
  randomBytes: RandomBytes;
  exportedAt?: Date;
}

/** Argon2id parameters (OWASP first recommendation): 19 MiB, t=2, p=1. */
export const ARGON2_PARAMS = { m: 19456, t: 2, p: 1, dkLen: 32 } as const;

export function exportProfileFile(options: ExportOptions): Uint8Array {
  if (options.password && options.exportKind !== "full") {
    throw new ProfileFileError(
      "ENCRYPTION_ONLY_FULL",
      "Password encryption is only available for full backups",
    );
  }
  const parsed = ProfileCollectionSchema.parse(options.collection);
  const collection: ProfileCollection =
    options.exportKind === "full"
      ? parsed
      : {
          ...parsed,
          ...Object.fromEntries(FULL_ONLY_COLLECTIONS.map((key) => [key, []])),
        };
  const active =
    collection.profiles.find((p) => p.id === options.activeProfileId && !p.deletedAt) ??
    collection.profiles.find((p) => !p.deletedAt) ??
    null;

  const profileJson = strToU8(
    JSON.stringify({
      profiles: collection.profiles,
      preferences: collection.preferences,
      devices: collection.devices,
    }),
  );
  const contentJson = Object.fromEntries(
    (Object.keys(COLLECTION_FILES) as ContentCollectionKey[]).map((key) => [
      key,
      strToU8(JSON.stringify(collection[key])),
    ]),
  ) as Record<ContentCollectionKey, Uint8Array>;
  const manifest: Manifest = {
    magic: "studyprofile",
    formatVersion: FORMAT_VERSION,
    exportKind: options.exportKind,
    exportedAt: (options.exportedAt ?? new Date()).toISOString(),
    appVersion: options.appVersion,
    schemaVersion: options.schemaVersion,
    profile: active ? { id: active.id, displayName: active.displayName } : null,
    originDeviceId: options.originDeviceId,
    collections: {
      profile: {
        file: "profile.json",
        count: collection.profiles.length,
        sha256: sha256Hex(profileJson),
      },
      ...Object.fromEntries(
        (Object.keys(COLLECTION_FILES) as ContentCollectionKey[]).map((key) => [
          key,
          {
            file: COLLECTION_FILES[key],
            count: collection[key].length,
            sha256: sha256Hex(contentJson[key]),
          },
        ]),
      ),
    },
    encryption: null,
    ...(options.share ? { share: options.share } : {}),
  };
  const manifestJson = strToU8(JSON.stringify(manifest, null, 2));
  const innerZip = zipSync({
    "manifest.json": manifestJson,
    "manifest.sha256": strToU8(sha256Hex(manifestJson)),
    "profile.json": profileJson,
    ...Object.fromEntries(
      (Object.keys(COLLECTION_FILES) as ContentCollectionKey[]).map((key) => [
        COLLECTION_FILES[key],
        contentJson[key],
      ]),
    ),
  });

  if (!options.password) return innerZip;

  const salt = options.randomBytes(16);
  const nonce = options.randomBytes(12);
  const key = argon2id(strToU8(options.password), salt, { ...ARGON2_PARAMS });
  const ciphertext = gcm(key, nonce).encrypt(innerZip);
  const header = {
    magic: "studyprofile",
    formatVersion: FORMAT_VERSION,
    encryption: {
      cipher: "aes-256-gcm",
      kdf: "argon2id",
      salt: toBase64(salt),
      nonce: toBase64(nonce),
      params: { m: ARGON2_PARAMS.m, t: ARGON2_PARAMS.t, p: ARGON2_PARAMS.p },
    },
  };
  return zipSync({
    "encryption.json": strToU8(JSON.stringify(header, null, 2)),
    "payload.bin": ciphertext,
  });
}

/* ---------------- import / inspect ---------------- */

export function isEncryptedProfileFile(bytes: Uint8Array): boolean {
  try {
    const entries = unzipSync(bytes);
    return "encryption.json" in entries;
  } catch {
    return false;
  }
}

function decryptOuter(bytes: Uint8Array, password: string | undefined): Uint8Array {
  const entries = unzipChecked(bytes, ENCRYPTED_ENTRIES);
  const headerBytes = entries["encryption.json"];
  const payload = entries["payload.bin"];
  if (!headerBytes || !payload) {
    throw new ProfileFileError("CORRUPTED", "Encrypted file is missing header or payload");
  }
  const header = EncryptionHeaderSchema.safeParse(parseJson(headerBytes, "encryption.json"));
  if (!header.success) throw new ProfileFileError("CORRUPTED", "Invalid encryption header");
  if (header.data.formatVersion > FORMAT_VERSION) {
    throw new ProfileFileError(
      "UNSUPPORTED_VERSION",
      `Format version ${header.data.formatVersion} is newer than supported (${FORMAT_VERSION})`,
    );
  }
  if (!password) {
    throw new ProfileFileError("PASSWORD_REQUIRED", "This backup is password-encrypted");
  }
  const { kdf, salt, nonce, params } = header.data.encryption;
  const saltBytes = fromBase64(salt);
  // KDF parameters come from the (untrusted) file header: bound them
  // before deriving, so a hostile/corrupt header cannot force a huge
  // allocation or an untyped noble error on device.
  const bounded = (value: number | undefined, fallback: number, min: number, max: number) => {
    const resolved = value ?? fallback;
    if (!Number.isInteger(resolved) || resolved < min || resolved > max) {
      throw new ProfileFileError("CORRUPTED", "Invalid encryption parameters in header");
    }
    return resolved;
  };
  let key: Uint8Array;
  try {
    key =
      kdf === "argon2id"
        ? argon2id(strToU8(password), saltBytes, {
            m: bounded(params.m, ARGON2_PARAMS.m, 8, 262144),
            t: bounded(params.t, ARGON2_PARAMS.t, 1, 10),
            p: bounded(params.p, ARGON2_PARAMS.p, 1, 8),
            dkLen: 32,
          })
        : scrypt(strToU8(password), saltBytes, {
            N: bounded(params.N, 32768, 2, 1048576),
            r: bounded(params.r, 8, 1, 32),
            p: bounded(params.p, 1, 1, 8),
            dkLen: 32,
          });
  } catch (error) {
    if (error instanceof ProfileFileError) throw error;
    throw new ProfileFileError("CORRUPTED", "Could not derive key from encryption header");
  }
  try {
    return gcm(key, fromBase64(nonce)).decrypt(payload);
  } catch {
    throw new ProfileFileError("WRONG_PASSWORD", "Wrong password or corrupted encrypted backup");
  }
}

/** Parse + validate a .studyprofile file. Writes nothing. */
export function inspectProfileFile(bytes: Uint8Array, password?: string): ParsedProfileFile {
  const encrypted = isEncryptedProfileFile(bytes);
  const plainBytes = encrypted ? decryptOuter(bytes, password) : bytes;
  const entries = unzipChecked(plainBytes, PLAIN_ENTRIES);
  const manifestBytes = entries["manifest.json"];
  const manifestChecksum = entries["manifest.sha256"];
  const profileBytes = entries["profile.json"];
  if (!manifestBytes || !manifestChecksum || !profileBytes) {
    throw new ProfileFileError("CORRUPTED", "Missing manifest or profile collection");
  }
  if (strFromU8(manifestChecksum).trim() !== sha256Hex(manifestBytes)) {
    throw new ProfileFileError("CORRUPTED", "Manifest checksum mismatch");
  }
  const manifestResult = ManifestSchema.safeParse(parseJson(manifestBytes, "manifest.json"));
  if (!manifestResult.success) {
    throw new ProfileFileError("CORRUPTED", "Invalid manifest");
  }
  const manifest = manifestResult.data;
  if (manifest.formatVersion > FORMAT_VERSION) {
    throw new ProfileFileError(
      "UNSUPPORTED_VERSION",
      `Format version ${manifest.formatVersion} is newer than supported (${FORMAT_VERSION})`,
    );
  }
  const expected = manifest.collections.profile?.sha256;
  if (!expected || expected !== sha256Hex(profileBytes)) {
    throw new ProfileFileError("CORRUPTED", "Profile collection checksum mismatch");
  }
  const assembled: Record<string, unknown> = {
    ...(parseJson(profileBytes, "profile.json") as Record<string, unknown>),
  };
  // Stage 4/5 collection files: optional so older files (which do
  // not carry them) still import; when the manifest lists one, its
  // presence and checksum are mandatory.
  for (const key of Object.keys(COLLECTION_FILES) as ContentCollectionKey[]) {
    const file = COLLECTION_FILES[key];
    const bytes = entries[file];
    const listed = manifest.collections[key];
    if (!bytes) {
      if (listed) {
        throw new ProfileFileError("CORRUPTED", `Missing collection file: ${file}`);
      }
      continue;
    }
    if (!listed || listed.sha256 !== sha256Hex(bytes)) {
      throw new ProfileFileError("CORRUPTED", `Collection checksum mismatch: ${file}`);
    }
    assembled[key] = parseJson(bytes, file);
  }
  const collectionResult = ProfileCollectionSchema.safeParse(assembled);
  if (!collectionResult.success) {
    throw new ProfileFileError("CORRUPTED", "Invalid profile collection data");
  }
  return { manifest, collection: collectionResult.data, encrypted };
}

/* ---------------- preview ---------------- */

export interface CollectionPreview {
  incoming: number;
  inserted: number;
  updated: number;
  unchanged: number;
  deleted: number;
}

export interface ImportPreview {
  profiles: CollectionPreview;
  preferences: CollectionPreview;
  devices: CollectionPreview;
  categories: CollectionPreview;
  subjects: CollectionPreview;
  topics: CollectionPreview;
  lessons: CollectionPreview;
  playlists: CollectionPreview;
  playlistItems: CollectionPreview;
  tags: CollectionPreview;
  tagAssignments: CollectionPreview;
  notes: CollectionPreview;
  questions: CollectionPreview;
  questionLists: CollectionPreview;
  questionListItems: CollectionPreview;
  attempts: CollectionPreview;
  exams: CollectionPreview;
  examQuestions: CollectionPreview;
  flashcards: CollectionPreview;
  flashcardReviews: CollectionPreview;
  tasks: CollectionPreview;
  goals: CollectionPreview;
  studySessions: CollectionPreview;
  essays: CollectionPreview;
}

function previewById<T extends { id: string; updatedAt: string; deletedAt: string | null }>(
  incoming: T[],
  current: T[],
): CollectionPreview {
  const byId = new Map(current.map((x) => [x.id, x]));
  const preview: CollectionPreview = {
    incoming: incoming.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    deleted: 0,
  };
  for (const item of incoming) {
    const local = byId.get(item.id);
    if (!local) {
      preview.inserted++;
      if (item.deletedAt) preview.deleted++;
    } else if (item.updatedAt > local.updatedAt) {
      preview.updated++;
      if (item.deletedAt && !local.deletedAt) preview.deleted++;
    } else preview.unchanged++;
  }
  return preview;
}

/**
 * Preview for append-only history (attempts, flashcard reviews):
 * unknown ids insert, known ids are always unchanged — merge never
 * updates history records.
 */
function previewAppendOnly<T extends { id: string; deletedAt: string | null }>(
  incoming: T[],
  current: T[],
): CollectionPreview {
  const known = new Set(current.map((x) => x.id));
  const preview: CollectionPreview = {
    incoming: incoming.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    deleted: 0,
  };
  for (const item of incoming) {
    if (!known.has(item.id)) {
      preview.inserted++;
      if (item.deletedAt) preview.deleted++;
    } else preview.unchanged++;
  }
  return preview;
}

/**
 * Preview for history the user can delete (study sessions): unknown
 * ids insert; a newer incoming tombstone updates (deletes) a live
 * local record; anything else is unchanged. Mirrors applyImport.
 */
function previewHistoryWithTombstones<
  T extends { id: string; updatedAt: string; deletedAt: string | null },
>(incoming: T[], current: T[]): CollectionPreview {
  const byId = new Map(current.map((x) => [x.id, x]));
  const preview: CollectionPreview = {
    incoming: incoming.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    deleted: 0,
  };
  for (const item of incoming) {
    const local = byId.get(item.id);
    if (!local) {
      preview.inserted++;
      if (item.deletedAt) preview.deleted++;
    } else if (item.deletedAt && !local.deletedAt && item.updatedAt > local.updatedAt) {
      preview.updated++;
      preview.deleted++;
    } else preview.unchanged++;
  }
  return preview;
}

/** What a merge would do, without writing anything. */
export function previewMerge(
  incoming: ProfileCollection,
  current: ProfileCollection,
): ImportPreview {
  const prefKey = (p: { profileId: string; key: string }) => `${p.profileId}:${p.key}`;
  const currentPrefs = new Map(current.preferences.map((p) => [prefKey(p), p]));
  const preferences: CollectionPreview = {
    incoming: incoming.preferences.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    deleted: 0,
  };
  for (const pref of incoming.preferences) {
    const local = currentPrefs.get(prefKey(pref));
    if (!local) preferences.inserted++;
    else if (pref.updatedAt > local.updatedAt) preferences.updated++;
    else preferences.unchanged++;
  }
  return {
    profiles: previewById(incoming.profiles, current.profiles),
    devices: previewById(incoming.devices, current.devices),
    preferences,
    categories: previewById(incoming.categories, current.categories),
    subjects: previewById(incoming.subjects, current.subjects),
    topics: previewById(incoming.topics, current.topics),
    lessons: previewById(incoming.lessons, current.lessons),
    playlists: previewById(incoming.playlists, current.playlists),
    playlistItems: previewById(incoming.playlistItems, current.playlistItems),
    tags: previewById(incoming.tags, current.tags),
    tagAssignments: previewById(incoming.tagAssignments, current.tagAssignments),
    notes: previewById(incoming.notes, current.notes),
    questions: previewById(incoming.questions, current.questions),
    questionLists: previewById(incoming.questionLists, current.questionLists),
    questionListItems: previewById(incoming.questionListItems, current.questionListItems),
    attempts: previewAppendOnly(incoming.attempts, current.attempts),
    exams: previewById(incoming.exams, current.exams),
    examQuestions: previewById(incoming.examQuestions, current.examQuestions),
    flashcards: previewById(incoming.flashcards, current.flashcards),
    flashcardReviews: previewAppendOnly(incoming.flashcardReviews, current.flashcardReviews),
    tasks: previewById(incoming.tasks, current.tasks),
    goals: previewById(incoming.goals, current.goals),
    studySessions: previewHistoryWithTombstones(incoming.studySessions, current.studySessions),
    essays: previewById(incoming.essays, current.essays),
  };
}

/** Suggested file name for an export. */
export function profileFileName(displayName: string, exportKind: ExportKind): string {
  const slug =
    displayName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "profile";
  return `${slug}-${exportKind}${PROFILE_FILE_EXTENSION}`;
}

/* ---------------- verify-on-write (pre-APK M2) ---------------- */

export interface ProfileFileVerification {
  /** SHA-256 (hex) of the exact bytes verified. */
  sha256: string;
  byteLength: number;
  encrypted: boolean;
  manifest: Manifest;
}

/**
 * Verify bytes read back from storage after a backup/export write:
 * full parse + manifest/collection hash validation (the same checks
 * import performs), plus the whole-file SHA-256 the caller records.
 * Throws ProfileFileError on any mismatch — a torn or truncated
 * write must never be reported as a successful backup.
 */
export function verifyProfileFileBytes(
  bytes: Uint8Array,
  password?: string,
): ProfileFileVerification {
  const parsed = inspectProfileFile(bytes, password);
  return {
    sha256: sha256Hex(bytes),
    byteLength: bytes.length,
    encrypted: parsed.encrypted,
    manifest: parsed.manifest,
  };
}
