/**
 * Content-pack updater + non-blocking app-update check
 * (Gabriel, 2026-12-27).
 *
 * Content: on app open/foreground (Wi-Fi/Ethernet only, data-
 * saver respected, throttled) the app fetches the small manifest
 * from the public repo; a newer version downloads only the
 * missing delta packs, verifies SHA-256 + row counts, and
 * activates by pointer swap. Any failure keeps the embedded /
 * previous bank and stays silent — studying never blocks on an
 * update. Manual "Verificar atualizações" (Offline card) may use
 * mobile data because the student explicitly asked.
 *
 * App update: recent GitHub releases are checked at most daily
 * on the same pass; a newer version surfaces as a dismissible
 * card in the Offline section, never a modal or gate.
 */
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Directory } from "expo-file-system";

import { getPackNetworkState, isNetworkFillBlocked } from "../services/data-saver-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  APP_RELEASES_API_URL,
  CONTENT_PACK_BASE_URL,
  CONTENT_PACK_MANIFEST_URL,
  compareVersions,
  missingPacks,
  parseContentManifest,
  parseContentPackBoards,
  parseLatestAppRelease,
  releaseVersionFromAppVersion,
  type ActiveContentPacks,
  type AppUpdateInfo,
  type ContentManifest,
  type ContentPackDescriptor,
  type ContentPackFile,
} from "./content-pack-logic";
import {
  clearInstalledContentPacksStorage,
  contentPackDirectory,
  contentPackFile,
  contentPackStagingDirectory,
  loadActiveContentPacks,
  loadAppUpdateState,
  loadContentPackPeekState,
  saveContentPackPeekState,
  saveActiveContentPacks,
  saveAppUpdateState,
} from "./content-pack-store";
import {
  decodeQuestionSeedPart,
  QUESTION_SEED_COUNT,
  releaseQuestionSeedMemory,
} from "./question-seed-logic";

export type ContentPackStatus =
  | "idle"
  | "checking"
  | "downloading"
  | "up-to-date"
  | "updated"
  | "waiting-wifi"
  | "error"
  | "needs-newer-app";

export interface ContentPackSnapshot {
  status: ContentPackStatus;
  /** Installed content version (0 = embedded only). */
  version: number;
  totalQuestions: number;
  updatedAt: string | null;
  lastCheckedAt: string | null;
  appUpdate: AppUpdateInfo | null;
  appVersion: string;
}

const AUTO_CHECK_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
const APP_UPDATE_CHECK_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 30_000;

let status: ContentPackStatus = "idle";
/** Newer pack seen by a peek, not yet downloaded (offer sheet A). */
let pendingOffer: ContentPackOffer | null = null;
let downloadAbort: AbortController | null = null;

export interface ContentPackOffer {
  version: number;
  totalQuestions: number;
  /** Rows the missing packs carry. */
  rows: number;
  /** Bytes to download (all files of missing packs). */
  bytes: number;
}

export function loadContentPackOffer(): ContentPackOffer | null {
  return pendingOffer;
}

function packFiles(pack: ContentPackDescriptor): ContentPackFile[] {
  return [
    ...pack.chunks,
    ...(pack.pastExamsIndex ? [pack.pastExamsIndex] : []),
    ...(pack.boards ? [pack.boards] : []),
    ...(pack.counts ? [pack.counts] : []),
  ];
}
/** A clear is removing packs; checks must not resurrect them. */
let clearing = false;
let lastCheckedAt: string | null = null;
let running: Promise<ContentPackSnapshot> | null = null;
let peeking: Promise<ContentPackOffer | null> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeContentPacks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentAppVersion(): string {
  return Constants.expoConfig?.version ?? "0.0.0";
}

export function loadContentPackSnapshot(): ContentPackSnapshot {
  const active = loadActiveContentPacks();
  const updateState = loadAppUpdateState();
  const available =
    updateState.available && updateState.available.version !== updateState.dismissedVersion
      ? updateState.available
      : null;
  return {
    status,
    version: active?.version ?? 0,
    totalQuestions: active?.totalQuestions ?? QUESTION_SEED_COUNT,
    updatedAt: active?.updatedAt ?? null,
    lastCheckedAt,
    appUpdate: available,
    appVersion: releaseVersionFromAppVersion(currentAppVersion()),
  };
}

async function fetchWithTimeout(
  url: string,
  accept: string,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort);
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { headers: { Accept: accept }, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

async function sha256Hex(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
}

/** Download one pack file into staging; hash + size must match. */
async function downloadPackFile(
  staging: Directory,
  file: ContentPackFile,
  onBytes?: (bytes: number) => void,
): Promise<string> {
  const response = await fetchWithTimeout(
    CONTENT_PACK_BASE_URL + file.path,
    "text/plain",
    downloadAbort?.signal,
  );
  if (!response.ok) throw new Error(`content pack download ${response.status}: ${file.path}`);
  const text = await response.text();
  if (new TextEncoder().encode(text).length !== file.bytes) {
    throw new Error(`content pack size mismatch: ${file.path}`);
  }
  if ((await sha256Hex(text)) !== file.sha256) {
    throw new Error(`content pack hash mismatch: ${file.path}`);
  }
  await contentPackFile(staging, file.path).write(text);
  onBytes?.(file.bytes);
  return text;
}

/**
 * Download + validate one pack into staging, then move it into
 * place. Row validation reuses the seed decoder gates: every
 * declared row must decode (annulled included), or the pack is
 * rejected whole — never partially applied.
 */
async function installPack(
  pack: ContentPackDescriptor,
  onBytes?: (bytes: number) => void,
): Promise<void> {
  const staging = contentPackStagingDirectory(pack.version);
  if (staging.exists) staging.delete();
  staging.create({ intermediates: true });
  try {
    let decodedRows = 0;
    let countableRows = 0;
    for (const chunk of pack.chunks) {
      const text = await downloadPackFile(staging, chunk, onBytes);
      const candidates = decodeQuestionSeedPart(text.trim());
      decodedRows += candidates.length;
      countableRows += candidates.filter((candidate) => !candidate.annulled).length;
    }
    if (decodedRows !== pack.rows || countableRows !== pack.countableRows) {
      throw new Error(`content pack row mismatch v${pack.version}: ${decodedRows}/${pack.rows}`);
    }
    if (pack.pastExamsIndex) await downloadPackFile(staging, pack.pastExamsIndex, onBytes);
    if (pack.boards) {
      const boardsText = await downloadPackFile(staging, pack.boards, onBytes);
      if (!parseContentPackBoards(boardsText)) {
        throw new Error(`content pack boards malformed v${pack.version}`);
      }
    }
    if (pack.counts) {
      const countsText = await downloadPackFile(staging, pack.counts, onBytes);
      const counts = JSON.parse(countsText) as Record<string, unknown>;
      if (
        typeof counts.buckets !== "string" ||
        typeof counts.rowBuckets !== "string" ||
        typeof counts.externalIndex !== "string" ||
        typeof counts.promptIndex !== "string"
      ) {
        throw new Error(`content pack counts malformed v${pack.version}`);
      }
    }
    const target = contentPackDirectory(pack.version);
    if (target.exists) target.delete();
    await staging.move(target);
  } catch (error) {
    try {
      if (staging.exists) staging.delete();
    } catch {
      // Staging is never read; a leftover is harmless.
    }
    throw error;
  }
}

async function checkAppUpdate(force: boolean): Promise<void> {
  const state = loadAppUpdateState();
  const now = Date.now();
  if (
    !force &&
    state.lastCheckedAt &&
    now - Date.parse(state.lastCheckedAt) < APP_UPDATE_CHECK_MIN_INTERVAL_MS
  ) {
    return;
  }
  try {
    const response = await fetchWithTimeout(APP_RELEASES_API_URL, "application/vnd.github+json");
    if (!response.ok) return;
    const available = parseLatestAppRelease(
      await response.json(),
      releaseVersionFromAppVersion(currentAppVersion()),
    );
    await saveAppUpdateState({
      lastCheckedAt: new Date(now).toISOString(),
      dismissedVersion: state.dismissedVersion,
      available,
    });
  } catch (error) {
    logBestEffortFailure("app_update_check_failed", error);
  }
}

export async function dismissAppUpdate(version: string): Promise<void> {
  const state = loadAppUpdateState();
  await saveAppUpdateState({ ...state, dismissedVersion: version });
  notify();
}

/**
 * Best-effort saved-row refresh (dynamic import: the refresh
 * service pulls the learning graph, which must stay out of this
 * module's static imports — _layout loads it at cold start).
 */
async function refreshSavedPackRows(force = false): Promise<void> {
  try {
    const active = loadActiveContentPacks();
    if (!active) return;
    const { lastRefreshedPackVersion } = loadContentPackPeekState();
    // Lag fix (Gabriel, 2026-12-31): once a pack version has
    // healed the saved rows, never re-decode/re-compare for it
    // again. A newer pack re-runs over only its own rows.
    // Manual check forces at least the newest pack, so a
    // transient failure (or a watermark advanced by an older
    // build) can always be healed by tapping Verificar.
    if (!force && lastRefreshedPackVersion >= active.version) return;
    const since = force
      ? Math.min(lastRefreshedPackVersion, active.version - 1)
      : lastRefreshedPackVersion;
    const { refreshSavedRowsFromInstalledPacks } = await import("./pack-row-refresh-service");
    const result = await refreshSavedRowsFromInstalledPacks(since);
    // QA 2026-12-31: a failed refresh must not advance the
    // watermark, or the heal would never retry.
    if (result.ok) {
      await saveContentPackPeekState({ lastRefreshedPackVersion: active.version });
    }
  } catch (error) {
    logBestEffortFailure("pack_row_refresh_failed", error);
  }
}

async function runCheck(
  manual: boolean,
  onProgress?: (downloadedBytes: number, totalBytes: number) => void,
): Promise<ContentPackSnapshot> {
  status = "checking";
  notify();
  try {
    if (!manual) {
      const [network, fillBlocked] = await Promise.all([
        getPackNetworkState(),
        isNetworkFillBlocked(),
      ]);
      if (!network.unmetered || fillBlocked) {
        status = "waiting-wifi";
        return loadContentPackSnapshot();
      }
    }
    const response = await fetchWithTimeout(CONTENT_PACK_MANIFEST_URL, "application/json");
    if (!response.ok) throw new Error(`content manifest ${response.status}`);
    const manifest: ContentManifest | null = parseContentManifest(await response.json());
    if (!manifest) throw new Error("content manifest invalid");
    lastCheckedAt = new Date().toISOString();
    await saveContentPackPeekState({ lastPeekAt: lastCheckedAt });
    if (compareVersions(manifest.minAppVersion, currentAppVersion()) > 0) {
      status = "needs-newer-app";
      await checkAppUpdate(manual);
      return loadContentPackSnapshot();
    }
    const active = loadActiveContentPacks();
    const missing = missingPacks(
      manifest,
      (active?.packs ?? []).map((pack) => pack.version),
    );
    if (missing.length === 0) {
      // Fix A (2026-12-31): heal saved rows materialized from a
      // defective older pack even when the corrected pack is
      // already installed (it arrived before this code did).
      await refreshSavedPackRows(manual);
      status = "up-to-date";
      await checkAppUpdate(manual);
      return loadContentPackSnapshot();
    }
    status = "downloading";
    notify();
    const totalBytes = missing.reduce(
      (sum, pack) => sum + packFiles(pack).reduce((fileSum, file) => fileSum + file.bytes, 0),
      0,
    );
    let downloadedBytes = 0;
    onProgress?.(0, totalBytes);
    downloadAbort = new AbortController();
    try {
      for (const pack of missing) {
        await installPack(pack, (bytes) => {
          downloadedBytes += bytes;
          onProgress?.(downloadedBytes, totalBytes);
        });
      }
    } finally {
      downloadAbort = null;
    }
    pendingOffer = null;
    const next: ActiveContentPacks = {
      version: manifest.version,
      totalQuestions: manifest.totalQuestions,
      updatedAt: manifest.generatedAt,
      packs: manifest.packs,
    };
    await saveActiveContentPacks(next);
    // Decoded seed/caches must not keep serving the old bank.
    releaseQuestionSeedMemory();
    // Fix A (2026-12-31): saved rows materialized from the older
    // pack get the corrected content in place (same id, progress
    // preserved) — the local copy must not shadow the fix.
    await refreshSavedPackRows();
    status = "updated";
    await checkAppUpdate(manual);
    return loadContentPackSnapshot();
  } catch (error) {
    logBestEffortFailure("content_pack_check_failed", error);
    status = "error";
    return loadContentPackSnapshot();
  } finally {
    notify();
  }
}

/**
 * Manual check (explicit tap; mobile data allowed): downloads
 * and installs right away — the tap is the consent. The offer
 * sheet passes onProgress for its progress bar.
 */
export function checkContentPacksNow(
  onProgress?: (downloadedBytes: number, totalBytes: number) => void,
): Promise<ContentPackSnapshot> {
  if (clearing) return Promise.resolve(loadContentPackSnapshot());
  running ??= (async () => {
    if (peeking) await peeking.catch(() => null);
    return runCheck(true, onProgress);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Cancel an in-flight pack download (offer sheet). */
export function cancelContentPackDownload(): void {
  downloadAbort?.abort();
}

/**
 * Peek (offer sheet A, 2026-12-31): fetch the manifest on
 * Wi-Fi/Ethernet only and record a pending offer instead of
 * downloading — the student decides Baixar agora/Depois/Recusar
 * on Home entry. Offline/no update: no offer, total silence.
 * Already up to date still heals saved rows (fix A).
 */
export function peekContentPacks(): Promise<ContentPackOffer | null> {
  // QA 2026-12-31: one peek at a time; clear/manual wait it out
  // so a peek cannot resurrect peek-state after a clear or run
  // a second refresh beside the manual check.
  peeking ??= peekContentPacksInner().finally(() => {
    peeking = null;
  });
  return peeking;
}

async function peekContentPacksInner(): Promise<ContentPackOffer | null> {
  if (clearing || running) return pendingOffer;
  // Persistent 6h throttle (lag fix, Gabriel 2026-12-31): the
  // sheet peeks on every Home focus; the manifest fetch +
  // up-to-date row refresh must not repeat per focus or per
  // app restart. Manual "Verificar atualizações" bypasses via
  // checkContentPacksNow. A pending offer already found stays.
  const { lastPeekAt } = loadContentPackPeekState();
  const lastPeekMs = lastPeekAt ? Date.parse(lastPeekAt) : Number.NaN;
  if (Number.isFinite(lastPeekMs) && Date.now() - lastPeekMs < AUTO_CHECK_MIN_INTERVAL_MS) {
    return pendingOffer;
  }
  try {
    const [network, fillBlocked] = await Promise.all([
      getPackNetworkState(),
      isNetworkFillBlocked(),
    ]);
    if (!network.unmetered || fillBlocked) {
      status = "waiting-wifi";
      notify();
      return null;
    }
    const response = await fetchWithTimeout(CONTENT_PACK_MANIFEST_URL, "application/json");
    if (!response.ok) throw new Error(`content manifest ${response.status}`);
    const manifest: ContentManifest | null = parseContentManifest(await response.json());
    if (!manifest) throw new Error("content manifest invalid");
    lastCheckedAt = new Date().toISOString();
    await saveContentPackPeekState({ lastPeekAt: lastCheckedAt });
    await checkAppUpdate(false);
    if (compareVersions(manifest.minAppVersion, currentAppVersion()) > 0) {
      status = "needs-newer-app";
      pendingOffer = null;
      notify();
      return null;
    }
    const active = loadActiveContentPacks();
    const missing = missingPacks(
      manifest,
      (active?.packs ?? []).map((pack) => pack.version),
    );
    if (missing.length === 0) {
      pendingOffer = null;
      await refreshSavedPackRows();
      status = "up-to-date";
      notify();
      return null;
    }
    pendingOffer = {
      version: manifest.version,
      totalQuestions: manifest.totalQuestions,
      rows: missing.reduce((sum, pack) => sum + pack.rows, 0),
      bytes: missing.reduce(
        (sum, pack) => sum + packFiles(pack).reduce((fileSum, file) => fileSum + file.bytes, 0),
        0,
      ),
    };
    status = "idle";
    notify();
    return pendingOffer;
  } catch (error) {
    logBestEffortFailure("content_pack_peek_failed", error);
    status = "error";
    notify();
    return null;
  }
}

/**
 * Automatic check on app open/foreground: Wi-Fi/Ethernet only,
 * data-saver respected, throttled. Since the offer sheet
 * (2026-12-31) this only peeks — downloading waits for the
 * student's Baixar agora (or the manual check in Meus dados).
 */
export async function maybeAutoCheckContentPacks(): Promise<ContentPackSnapshot> {
  if (clearing) return loadContentPackSnapshot();
  const persistedPeekAt = loadContentPackPeekState().lastPeekAt;
  const effectiveLastCheckedAt = lastCheckedAt ?? persistedPeekAt;
  if (
    effectiveLastCheckedAt &&
    Date.now() - Date.parse(effectiveLastCheckedAt) < AUTO_CHECK_MIN_INTERVAL_MS &&
    status !== "waiting-wifi"
  ) {
    return loadContentPackSnapshot();
  }
  await peekContentPacks();
  return loadContentPackSnapshot();
}

/**
 * "Limpar banco local": remove downloaded packs and return to
 * the embedded factory bank. Waits out an in-flight check so a
 * download cannot re-activate packs mid-clear, blocks new
 * checks while clearing, drops decoded seed memory (it may hold
 * the merged pack bank) and notifies subscribers. Packs are
 * re-downloadable via checkContentPacksNow.
 */
export async function clearInstalledContentPacks(): Promise<{
  bytesFreed: number;
  directoriesRemoved: number;
  failures: number;
}> {
  clearing = true;
  try {
    if (peeking) await peeking.catch(() => null);
    if (running) await running.catch(() => undefined);
    const result = clearInstalledContentPacksStorage();
    releaseQuestionSeedMemory();
    pendingOffer = null;
    status = "idle";
    notify();
    return result;
  } finally {
    clearing = false;
  }
}
