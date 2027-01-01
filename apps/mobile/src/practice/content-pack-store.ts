/**
 * Content-pack on-device storage (Gabriel, 2026-12-27).
 *
 * Layout under documentDirectory/content-packs/:
 *   active.json          pointer: installed pack descriptors
 *   pack-<version>/      immutable validated pack files
 *   staging-<version>/   download in progress (never read)
 *   update-state.json    app-update prompt bookkeeping
 *
 * Activation is a pointer swap: pack directories are validated
 * in staging, moved into place, and only then active.json is
 * replaced (write temp + move). A crash or bad download at any
 * point leaves the previous pointer — and the embedded bank —
 * untouched. Readers treat every failure as "no packs".
 */
import { Directory, File, Paths } from "expo-file-system";

import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  parseContentManifest,
  parseContentPackOffer,
  type ActiveContentPacks,
  type AppUpdateInfo,
  type ContentPackDescriptor,
  type ContentPackOffer,
} from "./content-pack-logic";
import type { PrecomputedSeedCounts } from "./seed-count-logic";

function packsDirectory(): Directory {
  const dir = new Directory(Paths.document, "content-packs");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function contentPackDirectory(version: number): Directory {
  return new Directory(packsDirectory(), `pack-${version}`);
}

export function contentPackStagingDirectory(version: number): Directory {
  return new Directory(packsDirectory(), `staging-${version}`);
}

function fileNameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

export function contentPackFile(directory: Directory, path: string): File {
  return new File(directory, fileNameOf(path));
}

let activeCache: ActiveContentPacks | null | undefined;

/** Installed packs pointer, or null when none/corrupt. */
export function loadActiveContentPacks(): ActiveContentPacks | null {
  if (activeCache !== undefined) return activeCache;
  try {
    const file = new File(packsDirectory(), "active.json");
    if (!file.exists) {
      activeCache = null;
      return null;
    }
    const raw = JSON.parse(file.textSync()) as Record<string, unknown>;
    // Reuse manifest validation: the pointer stores a manifest-
    // shaped record (schemaVersion/version/packs + totals).
    const manifest = parseContentManifest({
      schemaVersion: raw.schemaVersion,
      version: raw.version,
      generatedAt: raw.updatedAt ?? raw.generatedAt,
      totalQuestions: raw.totalQuestions,
      minAppVersion: raw.minAppVersion ?? "0.0.0",
      packs: raw.packs,
    });
    if (!manifest || manifest.version === 0) {
      activeCache = null;
      return null;
    }
    // Every referenced pack directory must exist; a partial
    // state (storage purge, interrupted move) reads as no packs
    // rather than a half-applied bank.
    for (const pack of manifest.packs) {
      if (!contentPackDirectory(pack.version).exists) {
        activeCache = null;
        return null;
      }
    }
    activeCache = {
      version: manifest.version,
      totalQuestions: manifest.totalQuestions,
      updatedAt: manifest.generatedAt,
      packs: manifest.packs,
    };
    return activeCache;
  } catch (error) {
    logBestEffortFailure("content_pack_active_read_failed", error);
    activeCache = null;
    return null;
  }
}

/** Atomically replace the active pointer (temp file + move). */
export async function saveActiveContentPacks(active: ActiveContentPacks): Promise<void> {
  const dir = packsDirectory();
  const temp = new File(dir, "active.json.tmp");
  if (temp.exists) temp.delete();
  await temp.write(
    JSON.stringify({
      schemaVersion: 1,
      version: active.version,
      updatedAt: active.updatedAt ?? new Date().toISOString(),
      totalQuestions: active.totalQuestions,
      minAppVersion: "0.0.0",
      packs: active.packs,
    }),
  );
  const target = new File(dir, "active.json");
  if (target.exists) target.delete();
  await temp.move(target);
  activeCache = active;
}

export function forgetActiveContentPacksCache(): void {
  activeCache = undefined;
}

/* Clear local bank (Gabriel, 2026-12-31) --------------------------- */

export interface ContentPackStorageUsage {
  /** Bytes of pack/staging directories + the active pointer. */
  bytes: number;
  directories: number;
  hasPointer: boolean;
}

function directoryBytes(directory: Directory): number {
  let total = 0;
  for (const entry of directory.list()) {
    if (entry instanceof File) total += entry.size ?? 0;
    else if (entry instanceof Directory) total += directoryBytes(entry);
  }
  return total;
}

function packDirectories(): Directory[] {
  return packsDirectory()
    .list()
    .filter(
      (entry): entry is Directory =>
        entry instanceof Directory &&
        (entry.name.startsWith("pack-") || entry.name.startsWith("staging-")),
    );
}

/** Real on-disk pack footprint, stale staging included. */
export function contentPackStorageUsage(): ContentPackStorageUsage {
  try {
    const directories = packDirectories();
    const pointer = new File(packsDirectory(), "active.json");
    const bytes =
      directories.reduce((sum, directory) => sum + directoryBytes(directory), 0) +
      (pointer.exists ? (pointer.size ?? 0) : 0);
    return { bytes, directories: directories.length, hasPointer: pointer.exists };
  } catch (error) {
    logBestEffortFailure("content_pack_usage_read_failed", error);
    return { bytes: 0, directories: 0, hasPointer: false };
  }
}

export interface ContentPackClearStorageResult {
  bytesFreed: number;
  directoriesRemoved: number;
  /** Directories that could not be deleted (retryable leftovers). */
  failures: number;
}

/**
 * Remove every downloaded pack, returning to the embedded bank.
 * Order is the safety contract: the active pointer goes first
 * (readers immediately fall back to the seed — never a
 * half-applied bank), the cache is forgotten, and only then are
 * pack/staging directories deleted best-effort. A pointer
 * deletion failure throws with the bank untouched; a directory
 * failure leaves inert files a later clear retries.
 * update-state.json (app-update bookkeeping) is kept.
 */
export function clearInstalledContentPacksStorage(): ContentPackClearStorageResult {
  const before = contentPackStorageUsage();
  const dir = packsDirectory();
  // peek-state.json goes too: after a clear + reinstall of the
  // same pack version, preserved touched rows may still hold
  // defective content, so the refresh watermark must reset.
  for (const name of ["active.json", "active.json.tmp", "peek-state.json"]) {
    const file = new File(dir, name);
    if (file.exists) file.delete();
  }
  forgetActiveContentPacksCache();
  let directoriesRemoved = 0;
  let failures = 0;
  for (const directory of packDirectories()) {
    try {
      directory.delete();
      directoriesRemoved += 1;
    } catch (error) {
      failures += 1;
      logBestEffortFailure("content_pack_directory_delete_failed", error);
    }
  }
  forgetActiveContentPacksCache();
  const after = contentPackStorageUsage();
  return {
    bytesFreed: Math.max(0, before.bytes - after.bytes),
    directoriesRemoved,
    failures,
  };
}

/** Raw base64-gzip chunk texts of one installed pack. */
export async function loadContentPackChunkTexts(pack: ContentPackDescriptor): Promise<string[]> {
  const dir = contentPackDirectory(pack.version);
  const texts: string[] = [];
  for (const chunk of pack.chunks) {
    texts.push((await contentPackFile(dir, chunk.path).text()).trim());
  }
  return texts;
}

/** One chunk text of one installed pack (past-exam decode). */
export async function loadContentPackChunkText(
  packVersion: number,
  chunkIndex: number,
): Promise<string | null> {
  const active = loadActiveContentPacks();
  const pack = active?.packs.find((entry) => entry.version === packVersion);
  const chunk = pack?.chunks[chunkIndex];
  if (!pack || !chunk) return null;
  try {
    return (await contentPackFile(contentPackDirectory(packVersion), chunk.path).text()).trim();
  } catch (error) {
    logBestEffortFailure("content_pack_chunk_read_failed", error);
    return null;
  }
}

export async function loadContentPackPastExamIndexText(
  pack: ContentPackDescriptor,
): Promise<string | null> {
  if (!pack.pastExamsIndex) return null;
  try {
    return await contentPackFile(
      contentPackDirectory(pack.version),
      pack.pastExamsIndex.path,
    ).text();
  } catch (error) {
    logBestEffortFailure("content_pack_index_read_failed", error);
    return null;
  }
}

export async function loadContentPackBoardsText(
  pack: ContentPackDescriptor,
): Promise<string | null> {
  if (!pack.boards) return null;
  try {
    return await contentPackFile(contentPackDirectory(pack.version), pack.boards.path).text();
  } catch (error) {
    logBestEffortFailure("content_pack_boards_read_failed", error);
    return null;
  }
}

export async function loadContentPackCounts(
  pack: ContentPackDescriptor,
): Promise<PrecomputedSeedCounts | null> {
  if (!pack.counts) return null;
  try {
    const raw = JSON.parse(
      await contentPackFile(contentPackDirectory(pack.version), pack.counts.path).text(),
    ) as Record<string, unknown>;
    if (
      typeof raw.buckets !== "string" ||
      typeof raw.rowBuckets !== "string" ||
      typeof raw.externalIndex !== "string" ||
      typeof raw.promptIndex !== "string"
    ) {
      return null;
    }
    return {
      buckets: raw.buckets,
      rowBuckets: raw.rowBuckets,
      externalIndex: raw.externalIndex,
      promptIndex: raw.promptIndex,
    };
  } catch (error) {
    logBestEffortFailure("content_pack_counts_read_failed", error);
    return null;
  }
}

/* Peek / row-refresh bookkeeping (lag fix, Gabriel 2026-12-31) --- */
/**
 * Persistent throttle + refresh watermark. The offer sheet peeks
 * on every Home focus; without this the manifest fetch AND the
 * saved-row refresh (decode every installed pack, compare every
 * saved question, synchronously) ran on every return to Home —
 * severe lag that grew with each pack. lastPeekAt throttles
 * repeat peeks inside a session to 6h — a cold launch always
 * peeks the cheap manifest (2027-01-01), manual check bypasses;
 * pendingOffer persists the discovered pack across restarts;
 * lastRefreshedPackVersion makes the row refresh run once per
 * pack version, only over packs newer than the watermark.
 */
export interface ContentPackPeekState {
  lastPeekAt: string | null;
  lastRefreshedPackVersion: number;
  /** Discovered-but-not-downloaded pack; persisted so the offer
   * sheet survives a restart (revalidated on hydrate). */
  pendingOffer: ContentPackOffer | null;
}

const EMPTY_PEEK_STATE: ContentPackPeekState = {
  lastPeekAt: null,
  lastRefreshedPackVersion: 0,
  pendingOffer: null,
};

export function loadContentPackPeekState(): ContentPackPeekState {
  try {
    const file = new File(packsDirectory(), "peek-state.json");
    if (!file.exists) return EMPTY_PEEK_STATE;
    const raw = JSON.parse(file.textSync()) as Partial<ContentPackPeekState>;
    return {
      lastPeekAt: typeof raw.lastPeekAt === "string" ? raw.lastPeekAt : null,
      lastRefreshedPackVersion:
        typeof raw.lastRefreshedPackVersion === "number" &&
        Number.isFinite(raw.lastRefreshedPackVersion)
          ? Math.max(0, Math.floor(raw.lastRefreshedPackVersion))
          : 0,
      pendingOffer: parseContentPackOffer(raw.pendingOffer),
    };
  } catch {
    return EMPTY_PEEK_STATE;
  }
}

export async function saveContentPackPeekState(
  patch: Partial<ContentPackPeekState>,
): Promise<void> {
  try {
    const next = { ...loadContentPackPeekState(), ...patch };
    await new File(packsDirectory(), "peek-state.json").write(JSON.stringify(next));
  } catch (error) {
    logBestEffortFailure("content_pack_peek_state_write_failed", error);
  }
}

/* App-update prompt bookkeeping ------------------------------------ */

export interface AppUpdateState {
  lastCheckedAt: string | null;
  dismissedVersion: string | null;
  available: AppUpdateInfo | null;
}

const EMPTY_UPDATE_STATE: AppUpdateState = {
  lastCheckedAt: null,
  dismissedVersion: null,
  available: null,
};

export function loadAppUpdateState(): AppUpdateState {
  try {
    const file = new File(packsDirectory(), "update-state.json");
    if (!file.exists) return EMPTY_UPDATE_STATE;
    const raw = JSON.parse(file.textSync()) as Partial<AppUpdateState>;
    return {
      lastCheckedAt: typeof raw.lastCheckedAt === "string" ? raw.lastCheckedAt : null,
      dismissedVersion: typeof raw.dismissedVersion === "string" ? raw.dismissedVersion : null,
      available:
        raw.available &&
        typeof raw.available.version === "string" &&
        typeof raw.available.url === "string"
          ? raw.available
          : null,
    };
  } catch {
    return EMPTY_UPDATE_STATE;
  }
}

export async function saveAppUpdateState(state: AppUpdateState): Promise<void> {
  try {
    const file = new File(packsDirectory(), "update-state.json");
    await file.write(JSON.stringify(state));
  } catch (error) {
    logBestEffortFailure("app_update_state_write_failed", error);
  }
}
