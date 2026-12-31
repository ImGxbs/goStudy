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
/** A clear is removing packs; checks must not resurrect them. */
let clearing = false;
let lastCheckedAt: string | null = null;
let running: Promise<ContentPackSnapshot> | null = null;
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

async function fetchWithTimeout(url: string, accept: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { headers: { Accept: accept }, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sha256Hex(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
}

/** Download one pack file into staging; hash + size must match. */
async function downloadPackFile(staging: Directory, file: ContentPackFile): Promise<string> {
  const response = await fetchWithTimeout(CONTENT_PACK_BASE_URL + file.path, "text/plain");
  if (!response.ok) throw new Error(`content pack download ${response.status}: ${file.path}`);
  const text = await response.text();
  if (new TextEncoder().encode(text).length !== file.bytes) {
    throw new Error(`content pack size mismatch: ${file.path}`);
  }
  if ((await sha256Hex(text)) !== file.sha256) {
    throw new Error(`content pack hash mismatch: ${file.path}`);
  }
  await contentPackFile(staging, file.path).write(text);
  return text;
}

/**
 * Download + validate one pack into staging, then move it into
 * place. Row validation reuses the seed decoder gates: every
 * declared row must decode (annulled included), or the pack is
 * rejected whole — never partially applied.
 */
async function installPack(pack: ContentPackDescriptor): Promise<void> {
  const staging = contentPackStagingDirectory(pack.version);
  if (staging.exists) staging.delete();
  staging.create({ intermediates: true });
  try {
    let decodedRows = 0;
    let countableRows = 0;
    for (const chunk of pack.chunks) {
      const text = await downloadPackFile(staging, chunk);
      const candidates = decodeQuestionSeedPart(text.trim());
      decodedRows += candidates.length;
      countableRows += candidates.filter((candidate) => !candidate.annulled).length;
    }
    if (decodedRows !== pack.rows || countableRows !== pack.countableRows) {
      throw new Error(`content pack row mismatch v${pack.version}: ${decodedRows}/${pack.rows}`);
    }
    if (pack.pastExamsIndex) await downloadPackFile(staging, pack.pastExamsIndex);
    if (pack.boards) {
      const boardsText = await downloadPackFile(staging, pack.boards);
      if (!parseContentPackBoards(boardsText)) {
        throw new Error(`content pack boards malformed v${pack.version}`);
      }
    }
    if (pack.counts) {
      const countsText = await downloadPackFile(staging, pack.counts);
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

async function runCheck(manual: boolean): Promise<ContentPackSnapshot> {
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
      status = "up-to-date";
      await checkAppUpdate(manual);
      return loadContentPackSnapshot();
    }
    status = "downloading";
    notify();
    for (const pack of missing) await installPack(pack);
    const next: ActiveContentPacks = {
      version: manifest.version,
      totalQuestions: manifest.totalQuestions,
      updatedAt: manifest.generatedAt,
      packs: manifest.packs,
    };
    await saveActiveContentPacks(next);
    // Decoded seed/caches must not keep serving the old bank.
    releaseQuestionSeedMemory();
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

/** Manual check (explicit tap; mobile data allowed). */
export function checkContentPacksNow(): Promise<ContentPackSnapshot> {
  if (clearing) return Promise.resolve(loadContentPackSnapshot());
  running ??= runCheck(true).finally(() => {
    running = null;
  });
  return running;
}

/**
 * Automatic check on app open/foreground: Wi-Fi/Ethernet only,
 * data-saver respected, throttled. Silent on every failure.
 */
export function maybeAutoCheckContentPacks(): Promise<ContentPackSnapshot> {
  if (clearing) return Promise.resolve(loadContentPackSnapshot());
  if (
    lastCheckedAt &&
    Date.now() - Date.parse(lastCheckedAt) < AUTO_CHECK_MIN_INTERVAL_MS &&
    status !== "waiting-wifi"
  ) {
    return Promise.resolve(loadContentPackSnapshot());
  }
  running ??= runCheck(false).finally(() => {
    running = null;
  });
  return running;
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
    if (running) await running.catch(() => undefined);
    const result = clearInstalledContentPacksStorage();
    releaseQuestionSeedMemory();
    status = "idle";
    notify();
    return result;
  } finally {
    clearing = false;
  }
}
