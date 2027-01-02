/**
 * Domain core (Stage 2): profile/preference/device entities, Zod
 * schemas, UUIDv7 identity, and ports. Pure TypeScript — no React,
 * Expo, Tauri, or SQLite driver imports (see docs/ARCHITECTURE.md).
 */
import { z } from "zod";

import {
  AttemptSchema,
  ExamQuestionSchema,
  ExamSchema,
  FlashcardReviewSchema,
  FlashcardSchema,
  QuestionListItemSchema,
  QuestionListSchema,
  QuestionSchema,
} from "./learning";
import { EssaySubmissionSchema } from "./essay";
import { GoalSchema, StudySessionSchema, TaskSchema } from "./planning";

export * from "./deadline";
export * from "./essay";
export * from "./learning";
export * from "./planning";
export * from "./pdf-text";
export * from "./question-dedup";

export const LocaleSchema = z.enum(["pt-BR", "en-US"]);
export type Locale = z.infer<typeof LocaleSchema>;

const isoDateTime = z.string().datetime({ offset: true });

export const ProfileSchema = z.object({
  id: z.string().min(1),
  displayName: z.string().trim().min(1).max(120),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
});
export type Profile = z.infer<typeof ProfileSchema>;

/** Per-key preference; last-writer-wins per key on merge. */
export const PreferenceSchema = z.object({
  profileId: z.string().min(1),
  key: z.string().min(1).max(120),
  value: z.unknown(),
  updatedAt: isoDateTime,
  originDeviceId: z.string().min(1),
});
export type Preference = z.infer<typeof PreferenceSchema>;

export const DeviceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(120),
  platform: z.string().min(1).max(60),
  firstSeenAt: isoDateTime,
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
});
export type Device = z.infer<typeof DeviceSchema>;

/* ------------------------------------------------------------------ */
/* Content organization (Stage 4)                                      */
/* ------------------------------------------------------------------ */

const mergeFields = {
  id: z.string().min(1),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.nullable(),
  originDeviceId: z.string().min(1),
};
const name = z.string().trim().min(1).max(200);
const sortOrder = z.number().int().min(0).max(1_000_000);

export const CategorySchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  name,
  colorToken: z.string().max(60).nullable(),
  sortOrder,
});
export type Category = z.infer<typeof CategorySchema>;

export const SubjectSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  categoryId: z.string().min(1).nullable(),
  name,
  colorToken: z.string().max(60).nullable(),
  icon: z.string().max(60).nullable(),
  sortOrder,
  archivedAt: isoDateTime.nullable(),
  isFavorite: z.boolean(),
});
export type Subject = z.infer<typeof SubjectSchema>;

export const TopicSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  subjectId: z.string().min(1),
  parentTopicId: z.string().min(1).nullable(),
  name,
  sortOrder,
  isFavorite: z.boolean(),
});
export type Topic = z.infer<typeof TopicSchema>;

export const LessonKindSchema = z.enum(["video", "article", "document", "link", "other"]);
export type LessonKind = z.infer<typeof LessonKindSchema>;

export const LessonSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  subjectId: z.string().min(1).nullable(),
  topicId: z.string().min(1).nullable(),
  categoryId: z.string().min(1).nullable(),
  title: name,
  kind: LessonKindSchema,
  url: z.string().max(2048).nullable(),
  description: z.string().max(5000).nullable(),
  durationSeconds: z.number().int().min(0).max(604800).nullable(),
  thumbnailUrl: z.string().max(2048).nullable(),
  provider: z.string().min(1).max(60),
  providerRef: z.string().max(200).nullable(),
  isFavorite: z.boolean(),
  lastOpenedAt: isoDateTime.nullable(),
  completedAt: isoDateTime.nullable(),
  sortOrder,
  /* Refinement 2 R2.19: when stored YouTube metadata (title/
   * duration/thumbnail) was last refreshed or re-checked. Null =
   * never refreshed; staleness then counts from createdAt. Additive
   * with default so older .studyprofile files import unchanged. */
  metadataRefreshedAt: isoDateTime.nullable().default(null),
  /* Pre-APK dead-video repair: keyless oEmbed health of the video.
   * unknown = never probed; ok = last probe answered; suspect =
   * one definitive gone/private answer (awaiting confirmation);
   * dead = confirmed gone, awaiting/undergoing silent replacement.
   * Additive with defaults so older .studyprofile files import
   * unchanged. Progress fields are never touched by repair. */
  videoHealth: z.enum(["unknown", "ok", "suspect", "dead"]).default("unknown"),
  videoHealthCheckedAt: isoDateTime.nullable().default(null),
  videoHealthFailures: z.number().int().min(0).max(1000).default(0),
  /** Provider ref of the dead video this lesson was repaired from. */
  videoReplacedFromRef: z.string().max(200).nullable().default(null),
  videoReplacedAt: isoDateTime.nullable().default(null),
});
export type Lesson = z.infer<typeof LessonSchema>;
export type VideoHealth = Lesson["videoHealth"];

/** Defaults for the R2.19 + dead-video lesson fields. */
export const LESSON_FIELD_DEFAULTS = {
  metadataRefreshedAt: null,
  videoHealth: "unknown",
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
} as const;

export const PlaylistSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  name,
  description: z.string().max(2000).nullable(),
  isFavorite: z.boolean(),
});
export type Playlist = z.infer<typeof PlaylistSchema>;

export const PlaylistItemSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  playlistId: z.string().min(1),
  lessonId: z.string().min(1),
  sortOrder,
});
export type PlaylistItem = z.infer<typeof PlaylistItemSchema>;

export const TagSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  colorToken: z.string().max(60).nullable(),
});
export type Tag = z.infer<typeof TagSchema>;

export const TaggableEntityTypeSchema = z.enum([
  "subject",
  "topic",
  "lesson",
  "note",
  "playlist",
  // Refinement 2 R2.18: questions and flashcards become taggable.
  // Additive enum extension; existing assignments are preserved by
  // the v6 migration (tag_assignment CHECK rebuild).
  "question",
  "flashcard",
]);
export type TaggableEntityType = z.infer<typeof TaggableEntityTypeSchema>;

export const TagAssignmentSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  tagId: z.string().min(1),
  entityType: TaggableEntityTypeSchema,
  entityId: z.string().min(1),
});
export type TagAssignment = z.infer<typeof TagAssignmentSchema>;

export const NoteSchema = z.object({
  ...mergeFields,
  profileId: z.string().min(1),
  subjectId: z.string().min(1).nullable(),
  topicId: z.string().min(1).nullable(),
  lessonId: z.string().min(1).nullable(),
  title: name,
  body: z.string().max(100_000),
  isFavorite: z.boolean(),
});
export type Note = z.infer<typeof NoteSchema>;

/**
 * Diacritics-insensitive search normalization (pt-BR essential):
 * "Matemática" and "matematica" normalize identically. Stored in a
 * `search_text` column per searchable table (see docs/DATABASE.md).
 */
export function normalizeSearchText(value: string): string {
  return value
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Zero codepoints of Unicode decimal-digit blocks. Official-exam PDF
 * text layers built with equation-editor symbol fonts routinely map
 * ASCII digits into Indic blocks: the COTIL 2018 question Gabriel
 * photographed stored its alternatives as "√ହ\nହ" (Oriya digits,
 * U+0B66 block) for √5⁄5, which rendered as mirrored/tofu glyphs.
 * Every block below is a positional 0-9 run, so digit = cp - zero.
 */
const DIGIT_BLOCK_ZEROS = [
  0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66,
  0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90,
  0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
  0x104a0, 0x10d30, 0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650, 0x116c0,
  0x11730, 0x118e0, 0x11950, 0x11c50, 0x11d50, 0x11da0, 0x11f50, 0x16a60, 0x16ac0, 0x16b50, 0x1d7ce,
  0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0x1e140, 0x1e2f0,
];

/** Vulgar fractions and fraction slash from PDF text layers. */
const VULGAR_FRACTIONS: Record<string, string> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅕": "1/5",
  "⅖": "2/5",
  "⅗": "3/5",
  "⅘": "4/5",
  "⅙": "1/6",
  "⅚": "5/6",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
  "⁄": "/",
};

/**
 * Normalize math glyphs that PDF text layers / equation editors emit
 * into the plain forms the renderer understands: Indic-block digits
 * (ହ -> 5), mathematical alphanumeric letters/digits (𝑥 -> x,
 * 𝑐𝑚 -> cm, 𝟓 -> 5), fullwidth forms, vulgar fractions. Prose,
 * accents and ordinals (1ª/2º) pass through untouched: NFKC is
 * applied per character only inside the mathematical/fullwidth
 * ranges, never to the whole string.
 */
export function normalizeMathGlyphs(value: string): string {
  let out = "";
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    const zero = DIGIT_BLOCK_ZEROS.find((z) => cp >= z && cp <= z + 9);
    if (zero !== undefined) {
      out += String(cp - zero);
      continue;
    }
    // Equation-editor symbol-font encoding seen in COTIL PDFs:
    // ASCII digits land on Oriya LETTERS U+0B34-U+0B3D (଴=0, ଵ=1,
    // ଶ=2, ସ=4, ହ=5, ଺=6, ଽ=9), not the Oriya digit block.
    // Real Oriya prose never appears in pt-BR exams.
    if (cp >= 0x0b34 && cp <= 0x0b3d) {
      out += String(cp - 0x0b34);
      continue;
    }
    const vulgar = VULGAR_FRACTIONS[ch];
    if (vulgar) {
      out += vulgar;
      continue;
    }
    // Superscript/subscript digits (⁵⁄₅, x², H₂O): fold to ASCII;
    // the renderer re-raises/re-lowers them from context.
    const scriptDigit = "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(ch);
    if (scriptDigit >= 0) {
      out += String(scriptDigit);
      continue;
    }
    const subDigit = "₀₁₂₃₄₅₆₇₈₉".indexOf(ch);
    if (subDigit >= 0) {
      out += String(subDigit);
      continue;
    }
    // Symbol-font private-use encoding (COTIL com_respostas):
    // U+F061-U+F064 are the alternative markers a-d, U+F03D is =,
    // U+F020 space — the PUA block mirrors ASCII (cp - 0xF000).
    if (cp >= 0xf020 && cp <= 0xf07e) {
      out += String.fromCharCode(cp - 0xf000);
      continue;
    }
    // Mathematical alphanumeric symbols + fullwidth: per-char NFKC
    // folds 𝑥/𝑐𝑚/Ａ/５ to ASCII without touching prose elsewhere.
    if ((cp >= 0x1d400 && cp <= 0x1d7ff) || (cp >= 0xff01 && cp <= 0xff5e)) {
      out += ch.normalize("NFKC");
      continue;
    }
    out += ch;
  }
  return out;
}

export interface VideoLinkInfo {
  provider: string;
  providerRef: string | null;
  thumbnailUrl: string | null;
}

/**
 * Identify a manually registered video/lesson link. No network, no
 * API key: YouTube ids are parsed from the URL shape only; anything
 * else stays a generic manual link. Discovery via official APIs is
 * an optional BYOK port (decision D10), never required.
 */
export function parseLessonUrl(rawUrl: string): VideoLinkInfo | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
  let videoId: string | null = null;
  if (host === "youtu.be") videoId = url.pathname.split("/").filter(Boolean)[0] ?? null;
  else if (host === "youtube.com" || host === "music.youtube.com") {
    if (url.pathname === "/watch") videoId = url.searchParams.get("v");
    else {
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live")
        videoId = parts[1] ?? null;
    }
  }
  if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
    return {
      provider: "youtube",
      providerRef: videoId,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
  return { provider: "manual", providerRef: null, thumbnailUrl: null };
}

/**
 * Portable collections. Stage 4/5 arrays default to [] so older
 * files (which lack them) still import unchanged.
 */
export const ProfileCollectionSchema = z.object({
  profiles: z.array(ProfileSchema),
  preferences: z.array(PreferenceSchema),
  devices: z.array(DeviceSchema),
  categories: z.array(CategorySchema).default([]),
  subjects: z.array(SubjectSchema).default([]),
  topics: z.array(TopicSchema).default([]),
  lessons: z.array(LessonSchema).default([]),
  playlists: z.array(PlaylistSchema).default([]),
  playlistItems: z.array(PlaylistItemSchema).default([]),
  tags: z.array(TagSchema).default([]),
  tagAssignments: z.array(TagAssignmentSchema).default([]),
  notes: z.array(NoteSchema).default([]),
  questions: z.array(QuestionSchema).default([]),
  questionLists: z.array(QuestionListSchema).default([]),
  questionListItems: z.array(QuestionListItemSchema).default([]),
  attempts: z.array(AttemptSchema).default([]),
  exams: z.array(ExamSchema).default([]),
  examQuestions: z.array(ExamQuestionSchema).default([]),
  flashcards: z.array(FlashcardSchema).default([]),
  flashcardReviews: z.array(FlashcardReviewSchema).default([]),
  // Stage 7 planning. Tasks/goals are compact-export content;
  // study sessions are full-backup history (see profile package).
  tasks: z.array(TaskSchema).default([]),
  goals: z.array(GoalSchema).default([]),
  studySessions: z.array(StudySessionSchema).default([]),
  // Refinement 1 R1.9: ENEM essay submissions + AI corrections.
  // Additive with default [] so older files import unchanged.
  essays: z.array(EssaySubmissionSchema).default([]),
});
export type ProfileCollection = z.infer<typeof ProfileCollectionSchema>;

export const EMPTY_COLLECTION: ProfileCollection = {
  profiles: [],
  preferences: [],
  devices: [],
  categories: [],
  subjects: [],
  topics: [],
  lessons: [],
  playlists: [],
  playlistItems: [],
  tags: [],
  tagAssignments: [],
  notes: [],
  questions: [],
  questionLists: [],
  questionListItems: [],
  attempts: [],
  exams: [],
  examQuestions: [],
  flashcards: [],
  flashcardReviews: [],
  tasks: [],
  goals: [],
  studySessions: [],
  essays: [],
};

/** Well-known preference keys (Stage 2 foundation; Stage 3 settings). */
export const PREFERENCE_KEYS = {
  locale: "locale",
  themeId: "themeId",
  fontScale: "fontScale",
  // Stage 6 AI selection (provider/model only — API keys live solely
  // in secure storage, never in preferences/exports).
  aiProvider: "aiProvider",
  aiModelGemini: "aiModelGemini",
  aiModelOpenRouter: "aiModelOpenRouter",
  // Stage 7 Pomodoro configuration + reminder opt-in (portable
  // preferences; the OS notification permission itself is per-device).
  pomodoroFocusMinutes: "pomodoroFocusMinutes",
  pomodoroBreakMinutes: "pomodoroBreakMinutes",
  pomodoroLongBreakMinutes: "pomodoroLongBreakMinutes",
  pomodoroCycles: "pomodoroCycles",
  remindersEnabled: "remindersEnabled",
  // Refinement 1 (R1.5-R1.7): portable per-profile JSON preferences.
  // Additive keys only — older .studyprofile files simply lack them,
  // and older apps ignore unknown preference keys on import.
  studyGoal: "studyGoal",
  moduleMasteryOverrides: "moduleMasteryOverrides",
  placementResults: "placementResults",
  reverseSchedule: "reverseSchedule",
  // Refinement 2 R2.20: motion/haptics toggles persist like other
  // settings (device meta + profile preference dual-write). Additive
  // keys; older files lack them and defaults apply.
  reduceMotion: "reduceMotion",
  hapticsEnabled: "hapticsEnabled",
  // Sessão viva (UI direction B): optional feedback sound, off by
  // default. Additive key; older files lack it and default applies.
  feedbackSoundEnabled: "feedbackSoundEnabled",
  // Refinement 2 Slice B (R2.1/R2.15): portable per-profile JSON
  // preferences. Additive keys only — older .studyprofile files
  // simply lack them, older apps ignore them on import. SISU
  // cutoffs inside sisuSimulations are user-entered only (Q6).
  enemMocks: "enemMocks",
  sisuSimulations: "sisuSimulations",
  matchBestTimes: "matchBestTimes",
  // Refinement 2 Slice C (R2.2/R2.3/R2.9/R2.11): portable
  // per-profile JSON preferences. Additive keys only — older
  // .studyprofile files simply lack them, older apps ignore them.
  // No schema migration: watch progress, read-aloud rate, guided
  // first-opening state and the daily goal all ride preferences.
  lessonWatchProgress: "lessonWatchProgress",
  readAloudRate: "readAloudRate",
  onboardingState: "onboardingState",
  dailyGoal: "dailyGoal",
  dailyGoalCelebrated: "dailyGoalCelebrated",
  // Refinement 2 Slice D (R2.17): flashcard scheduling algorithm +
  // FSRS retention target. Portable per-profile preference; the
  // backup folder/schedule (R2.5) is device-local (schema_meta)
  // because a SAF folder URI only exists on this device.
  scheduling: "scheduling",
  // Pre-APK Slice 3 (M9 + data saver): low-end override
  // ("auto"|"on"|"off") and Wi-Fi-only network fills. Additive
  // keys; older files lack them and defaults apply.
  lowEndMode: "lowEndMode",
  wifiOnlyFills: "wifiOnlyFills",
  // Liquid Glass ambient (2027-01-01): glass intensity
  // ("clear"|"balanced"|"opaque"), glass only — ambient identity
  // is never stored. Additive key; older files lack it.
  glassIntensity: "glassIntensity",
  // Pre-APK Slice 5 (retention): implementation-intention preset,
  // planned rest weekdays and weekly consistency target. Additive
  // key; older files lack it and defaults apply. Notification decay
  // and the micro-session itself are device-local (schema_meta).
  retentionSettings: "retentionSettings",
  // Pre-APK Slice 7 (product): saved bank filter presets, hours/day
  // capacity, accessibility presets and school-hours window.
  // Additive key; older files lack it and defaults apply. The widget
  // snapshot itself is device-local (schema_meta).
  slice7Settings: "slice7Settings",
  // Pre-APK Slice 9 (big bets): regional UF choice and worked-example
  // fading-ladder progress per concept. Additive key; older files
  // lack it and defaults apply.
  slice9Settings: "slice9Settings",
  // Knowledge Web 0.3: portable personal exploration state only
  // (catalog IDs, filters, history, preferences, unresolved refs).
  // The global knowledge package is never stored in a profile.
  knowledgeWebState: "knowledgeWebState",
  // Repetition fix (Gabriel, 2026-12-25): persistent question
  // exposure registry (which questions were already shown, how many
  // times, last shown) so draws stop repeating across sessions and
  // devices. Portable per-profile JSON preference, capped/pruned by
  // question-exposure-logic; additive key, older files lack it and
  // the registry simply starts empty. No schema migration.
  questionExposureState: "questionExposureState",
  // Buscar C+ (Gabriel, 2026-12-29): recent global-search terms,
  // per profile, capped by search-logic. Additive key; older
  // files lack it and recents simply start empty.
  searchRecents: "searchRecents",
} as const;

/* ------------------------------------------------------------------ */
/* Font scale (Stage 3 settings)                                       */
/* ------------------------------------------------------------------ */

/** In-app font scale options offered in Settings (multipliers). */
export const FONT_SCALE_OPTIONS = [0.9, 1, 1.15, 1.3] as const;
export const DEFAULT_FONT_SCALE = 1;
export const MIN_FONT_SCALE = 0.9;
export const MAX_FONT_SCALE = 1.3;

/**
 * Validate an untrusted stored font scale (preference JSON, meta
 * string, imported file). Non-numeric/non-finite values fall back to
 * the default; numbers are clamped to the supported range. The OS
 * font scale still applies on top in the UI layer.
 */
export function clampFontScale(value: unknown): number {
  const parsed = typeof value === "string" ? (value.trim() === "" ? NaN : Number(value)) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return DEFAULT_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, parsed));
}

/** Nearest offered option, for highlighting the current selection. */
export function nearestFontScale(value: number): number {
  return FONT_SCALE_OPTIONS.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best,
  );
}

/* ------------------------------------------------------------------ */
/* UUIDv7 (RFC 9562, decision D6)                                      */
/* ------------------------------------------------------------------ */

function defaultRandomBytes(length: number): Uint8Array {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    return cryptoObj.getRandomValues(new Uint8Array(length));
  }
  // Hermes/Expo Go: the app injects expo-crypto bytes via the
  // `randomBytes` parameter. Math.random is only a last-resort
  // uniqueness fallback, never used for secrets.
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

/**
 * Generate a UUIDv7: 48-bit millisecond timestamp + version/variant +
 * random bits. Time-ordered, merge-safe, generated in core (never by
 * the database).
 */
export function uuidv7(
  timestampMs: number = Date.now(),
  randomBytes: Uint8Array = defaultRandomBytes(10),
): string {
  if (randomBytes.length < 10) throw new Error("uuidv7 needs at least 10 random bytes");
  const bytes = new Uint8Array(16);
  let ts = timestampMs;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes.set(randomBytes.subarray(0, 10), 6);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70; // version 7
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10xx
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUIDV7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidv7(value: string): boolean {
  return UUIDV7_RE.test(value);
}

export function uuidv7TimestampMs(value: string): number {
  if (!isUuidv7(value)) throw new Error(`Not a UUIDv7: ${value}`);
  return parseInt(value.replace(/-/g, "").slice(0, 12), 16);
}

export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}

/* ------------------------------------------------------------------ */
/* Ports                                                               */
/* ------------------------------------------------------------------ */

export type SqlValue = string | number | null;

/**
 * Database port (decision D5). Implemented by expo-sqlite on Android,
 * the Tauri SQLite plugin on Windows (Stage 12), and node:sqlite in
 * tests. packages/db imports no concrete driver.
 */
export interface DatabaseDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  query<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  transaction<T>(work: (tx: DatabaseDriver) => Promise<T>): Promise<T>;
  /**
   * Pre-APK M1 (cross-profile write isolation): when set, this driver
   * is scoped to one profile. Repositories refuse writes whose entity
   * (or referenced parent entity) belongs to another profile, and the
   * app-level guard refuses writes after the active profile changed.
   * Unscoped drivers (migrations, import apply, tests) omit it.
   */
  readonly profileScopeId?: string | null;
}

/** Randomness port; the app injects expo-crypto, tests inject fixed bytes. */
export type RandomBytes = (length: number) => Uint8Array;
