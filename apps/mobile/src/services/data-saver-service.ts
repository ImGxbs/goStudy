/**
 * Pre-APK Slice 3 (data saver, Brazilian reality) — Wi-Fi-only fill
 * gate + cache inventory/clear.
 *
 * Gate: automatic network fills (practice top-up, module prep,
 * placement/ENEM fill, dead-video probes, metadata refresh) check
 * `isNetworkFillBlocked()` before spending data. Explicit user
 * actions never check it. The network read (expo-network) is
 * keyless and cached for a few seconds so a fill chain does not
 * poll the radio; a failed read blocks only when Wi-Fi-only is on
 * (protect the franchise), never otherwise.
 *
 * Cache: only regenerable caches are clearable — lesson-search
 * results, the current profile's AI cache, discovery metadata
 * (channel memory, refresh/health summaries) and temporary export
 * files. Slice 7 also REPORTS sizes for study content (downloaded
 * question bank, lesson metadata, summaries/flashcards) so the
 * student sees where space goes, but those rows are informational
 * only (`clearable: false`): study content is user data and is
 * NEVER deleted here.
 */
import { Directory, File, Paths } from "expo-file-system";
import * as Network from "expo-network";

import {
  FlashcardRepository,
  LessonRepository,
  MetaRepository,
  META_KEYS,
  NoteRepository,
  QuestionRepository,
} from "@study-platform/db";

import { useUiStore } from "../store/ui-store";
import {
  isNetworkFillAllowed,
  normalizeNetworkType,
  utf8ByteLength,
  type FillNetworkType,
} from "./device-profile-logic";
import { logBestEffortFailure } from "./diagnostics-service";
import { captureProfileToken, resolveProfileContext } from "./profile-guard";
import { getAppDatabase } from "./profile-service";

const NETWORK_STATE_TTL_MS = 5_000;
let networkStateCache: { at: number; allowed: boolean } | null = null;

/** True when Wi-Fi-only fills is on and the network is not Wi-Fi. */
export async function isNetworkFillBlocked(): Promise<boolean> {
  const wifiOnlyFills = useUiStore.getState().wifiOnlyFills;
  if (!wifiOnlyFills) return false;
  const now = Date.now();
  if (networkStateCache && now - networkStateCache.at < NETWORK_STATE_TTL_MS) {
    return !networkStateCache.allowed;
  }
  let allowed = false;
  try {
    const state = await Network.getNetworkStateAsync();
    allowed = isNetworkFillAllowed({
      wifiOnlyFills,
      networkType: normalizeNetworkType(state.type),
      isConnected: state.isConnected ?? null,
    });
  } catch (error) {
    logBestEffortFailure("network_state_read_failed", error);
    allowed = false;
  }
  networkStateCache = { at: now, allowed };
  return !allowed;
}

/** Test/settings hook: forget the cached network verdict. */
export function resetNetworkFillGateCache(): void {
  networkStateCache = null;
}

export interface PackNetworkState {
  networkType: FillNetworkType;
  isConnected: boolean | null;
  /** Wi-Fi/Ethernet: a large proactive download may run automatically. */
  unmetered: boolean;
  wifiOnlyFills: boolean;
}

/**
 * Current network kind for the offline question pack. The pack is
 * stricter than ordinary fills (automatic download only on
 * Wi-Fi/Ethernet, whatever the toggle says), so it needs the raw
 * type, not just the fill verdict. A failed read reports "unknown"
 * (treated as metered: protect the franchise, defer to Wi-Fi).
 */
export async function getPackNetworkState(): Promise<PackNetworkState> {
  const wifiOnlyFills = useUiStore.getState().wifiOnlyFills;
  try {
    const state = await Network.getNetworkStateAsync();
    const networkType = normalizeNetworkType(state.type);
    return {
      networkType,
      isConnected: state.isConnected ?? null,
      unmetered: networkType === "wifi" || networkType === "ethernet",
      wifiOnlyFills,
    };
  } catch (error) {
    logBestEffortFailure("pack_network_state_read_failed", error);
    return { networkType: "unknown", isConnected: null, unmetered: false, wifiOnlyFills };
  }
}

/* ------------------------------------------------------------------ */
/* Cache inventory + clear                                             */
/* ------------------------------------------------------------------ */

export type CacheCategoryId =
  | "lessonSearch"
  | "aiCache"
  | "discoveryMeta"
  | "tempExports"
  | "questionBank"
  | "lessonsMeta"
  | "notesCards";

export interface CacheCategory {
  id: CacheCategoryId;
  /** Bytes currently held (best-effort measure; content rows estimated). */
  bytes: number;
  /** Entries/files counted. */
  count: number;
  /** False for study-content rows: size shown, never clearable here. */
  clearable: boolean;
}

const LESSON_SEARCH_CACHE_PREFIX = "lesson_search_cache:";
const TEMP_EXPORT_PREFIX = "gostudy-";

function tempExportFiles(): File[] {
  try {
    return new Directory(Paths.cache)
      .list()
      .filter((entry): entry is File => entry instanceof File)
      .filter((file) => file.name.startsWith(TEMP_EXPORT_PREFIX));
  } catch (error) {
    logBestEffortFailure("cache_temp_list_failed", error);
    return [];
  }
}

const DISCOVERY_META_KEYS = (profileId: string) => [
  `lesson_channels:${profileId}`,
  `${META_KEYS.youtubeRefreshPrefix}${profileId}`,
  `${META_KEYS.videoHealthPrefix}${profileId}`,
];

/** Sizes per category; study content is reported, never clearable. */
export async function loadCacheInventory(): Promise<CacheCategory[]> {
  const token = captureProfileToken();
  const ctx = await resolveProfileContext(getAppDatabase, token).catch(() => null);
  const driver = ctx?.driver ?? (await getAppDatabase());
  const meta = new MetaRepository(driver);
  const lessonEntries = await meta.listByPrefix(LESSON_SEARCH_CACHE_PREFIX).catch(() => []);
  let aiBytes = 0;
  let aiCount = 0;
  let discoveryBytes = 0;
  let discoveryCount = 0;
  let bankBytes = 0;
  let bankCount = 0;
  let lessonsBytes = 0;
  let lessonsCount = 0;
  let notesCardsBytes = 0;
  let notesCardsCount = 0;
  if (ctx) {
    const raw = await meta.get(`${META_KEYS.aiCachePrefix}${ctx.profileId}`).catch(() => null);
    if (raw) {
      aiBytes = utf8ByteLength(raw);
      aiCount = 1;
    }
    for (const key of DISCOVERY_META_KEYS(ctx.profileId)) {
      const value = await meta.get(key).catch(() => null);
      if (value) {
        discoveryBytes += utf8ByteLength(value);
        discoveryCount += 1;
      }
    }
    // Study-content sizes (informational): estimated from the stored
    // text of the current profile only, through the scoped driver.
    const [questions, lessons, notes, cards] = await Promise.all([
      new QuestionRepository(driver).listFiltered(ctx.profileId).catch(() => []),
      new LessonRepository(driver).listForProfile(ctx.profileId).catch(() => []),
      new NoteRepository(driver).list(ctx.profileId).catch(() => []),
      new FlashcardRepository(driver).listFiltered(ctx.profileId).catch(() => []),
    ]);
    bankCount = questions.length;
    bankBytes = questions.reduce(
      (sum, q) =>
        sum +
        utf8ByteLength(q.prompt) +
        utf8ByteLength(q.explanation ?? "") +
        utf8ByteLength(JSON.stringify(q.payload)),
      0,
    );
    lessonsCount = lessons.length;
    lessonsBytes = lessons.reduce(
      (sum, lesson) =>
        sum +
        utf8ByteLength(lesson.title) +
        utf8ByteLength(lesson.description ?? "") +
        utf8ByteLength(lesson.url ?? "") +
        utf8ByteLength(lesson.thumbnailUrl ?? ""),
      0,
    );
    notesCardsCount = notes.length + cards.length;
    notesCardsBytes =
      notes.reduce((sum, note) => sum + utf8ByteLength(note.title) + utf8ByteLength(note.body), 0) +
      cards.reduce((sum, card) => sum + utf8ByteLength(card.front) + utf8ByteLength(card.back), 0);
  }
  const tempFiles = tempExportFiles();
  return [
    {
      id: "lessonSearch",
      bytes: lessonEntries.reduce((sum, entry) => sum + utf8ByteLength(entry.value), 0),
      count: lessonEntries.length,
      clearable: true,
    },
    { id: "aiCache", bytes: aiBytes, count: aiCount, clearable: true },
    { id: "discoveryMeta", bytes: discoveryBytes, count: discoveryCount, clearable: true },
    {
      id: "tempExports",
      bytes: tempFiles.reduce((sum, file) => sum + (file.size || 0), 0),
      count: tempFiles.length,
      clearable: true,
    },
    { id: "questionBank", bytes: bankBytes, count: bankCount, clearable: false },
    { id: "lessonsMeta", bytes: lessonsBytes, count: lessonsCount, clearable: false },
    { id: "notesCards", bytes: notesCardsBytes, count: notesCardsCount, clearable: false },
  ];
}

/**
 * Clear one cache category. Profile-scoped driver for the AI cache
 * (M1: never another profile's); lesson-search cache is device-wide
 * and regenerable. Returns entries removed.
 */
export async function clearCacheCategory(id: CacheCategoryId): Promise<number> {
  // Study content is never clearable here, whatever the caller asks.
  if (id === "questionBank" || id === "lessonsMeta" || id === "notesCards") return 0;
  const token = captureProfileToken();
  if (id === "tempExports") {
    let removed = 0;
    for (const file of tempExportFiles()) {
      try {
        if (file.exists) {
          file.delete();
          removed += 1;
        }
      } catch (error) {
        logBestEffortFailure("cache_temp_delete_failed", error);
      }
    }
    return removed;
  }
  const ctx = await resolveProfileContext(getAppDatabase, token);
  const driver = ctx?.driver ?? (await getAppDatabase());
  const meta = new MetaRepository(driver);
  if (id === "aiCache") {
    if (!ctx) return 0;
    await meta.delete(`${META_KEYS.aiCachePrefix}${ctx.profileId}`);
    return 1;
  }
  if (id === "discoveryMeta") {
    if (!ctx) return 0;
    let removed = 0;
    for (const key of DISCOVERY_META_KEYS(ctx.profileId)) {
      await meta.delete(key);
      removed += 1;
    }
    return removed;
  }
  const entries = await meta.listByPrefix(LESSON_SEARCH_CACHE_PREFIX);
  for (const entry of entries) {
    await meta.delete(entry.key);
  }
  return entries.length;
}
