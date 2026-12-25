/**
 * Stage 2 application service: local profiles in SQLite plus
 * .studyprofile export/import. Screens call this; they never touch
 * SQLite or the file format directly.
 *
 * Pre-APK slice 1 hardening:
 * - M1: profile switching goes through the profile guard (drain
 *   queues, generation bump, stale writes abort).
 * - M2: export snapshots are transactional (packages/db) and the
 *   written file is verified by read-back (hash + full parse)
 *   before it is renamed into place.
 * - M3: open-time integrity check, pre-migration rollback copy and
 *   a recovery state (restore backup / export raw DB / fresh start
 *   quarantining the corrupt file) instead of a crash loop.
 */
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { EncodingType, readAsStringAsync } from "expo-file-system/legacy";
import { Platform } from "react-native";

import { nowIso, uuidv7, type DatabaseDriver, type Profile } from "@study-platform/core";
import {
  applyImport,
  DATABASE_NAME,
  databaseUserVersion,
  DeviceRepository,
  exportSnapshot,
  integrityCheck,
  MetaRepository,
  META_KEYS,
  migrate,
  ProfileRepository,
  quickIntegrityCheck,
  SCHEMA_VERSION,
  type ApplyImportResult,
} from "@study-platform/db";
import {
  exportProfileFile,
  inspectProfileFile,
  isEncryptedProfileFile,
  previewMerge,
  profileFileName,
  profileFileSha256,
  verifyProfileFileBytes,
  type ExportKind,
  type ImportPreview,
  type ParsedProfileFile,
} from "@study-platform/profile";

import { openDatabaseWithHandle, type DatabaseHandle } from "../adapters/expo-sqlite-driver";
import { decodeBase64 } from "./base64";
import {
  classifyDatabaseOpenError,
  databaseSidecarNames,
  isRollbackCopyName,
  quarantineDatabaseName,
  rollbackCopyName,
  type DatabaseRecoveryState,
} from "./db-recovery-logic";
import { logDiagnostic } from "./diagnostics-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  invalidateProfileGeneration,
  noteActiveProfile,
  performProfileSwitch,
} from "./profile-guard";

/**
 * Read a picked file's bytes. Primary path is the SDK 58 File API;
 * if that rejects (e.g. an unexpected picker URI shape on device),
 * fall back to the legacy base64 read, which accepts file:// and
 * content:// URIs. The fallback error is the one that propagates.
 */
/** Shared with the Anki .apkg importer (same picker URI shapes). */
export async function readFileBytes(uri: string): Promise<Uint8Array> {
  try {
    return await new File(uri).bytes();
  } catch (primaryError) {
    console.error("[profiles] File.bytes() failed, trying legacy read", uri, primaryError);
    const base64 = await readAsStringAsync(uri, { encoding: EncodingType.Base64 });
    return decodeBase64(base64);
  }
}

const APP_VERSION = "1.0.0";
const randomBytes = (length: number) => Crypto.getRandomBytes(length);

export class DatabaseRecoveryError extends Error {
  readonly code = "DB_RECOVERY_REQUIRED" as const;
  constructor(readonly recovery: DatabaseRecoveryState) {
    super(`Database recovery required (${recovery.kind})`);
    this.name = "DatabaseRecoveryError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

let driverPromise: Promise<DatabaseDriver> | null = null;
let handle: DatabaseHandle | null = null;
let thisDeviceId: string | null = null;
let recoveryState: DatabaseRecoveryState | null = null;
const recoveryListeners = new Set<(state: DatabaseRecoveryState | null) => void>();

export function getDatabaseRecoveryState(): DatabaseRecoveryState | null {
  return recoveryState;
}

export function subscribeDatabaseRecovery(
  listener: (state: DatabaseRecoveryState | null) => void,
): () => void {
  recoveryListeners.add(listener);
  return () => recoveryListeners.delete(listener);
}

function setRecoveryState(state: DatabaseRecoveryState | null): void {
  recoveryState = state;
  for (const listener of [...recoveryListeners]) {
    try {
      listener(state);
    } catch {
      // Listener failures must not break recovery.
    }
  }
}

function fileUriForPath(path: string): string {
  return path.startsWith("file://") ? path : `file://${path}`;
}

/** Best-effort removal of older pre-migration rollback copies. */
function pruneRollbackCopies(keepName: string): void {
  try {
    if (!handle) return;
    const parent = new File(fileUriForPath(handle.databasePath)).parentDirectory;
    for (const entry of parent.list()) {
      if (entry.name !== keepName && isRollbackCopyName(entry.name)) {
        try {
          entry.delete();
        } catch {
          // A copy we cannot delete stays; it is small and named.
        }
      }
    }
  } catch {
    // Listing the database directory is best-effort.
  }
}

async function openAndPrepare(): Promise<DatabaseDriver> {
  handle = await openDatabaseWithHandle();
  const driver = handle.driver;
  const foundVersion = await databaseUserVersion(driver).catch(() => null);
  // M3: integrity check on open (existing databases only; a fresh
  // empty file has nothing to check and migrates from scratch).
  if (foundVersion !== null && foundVersion > 0) {
    let healthy = false;
    try {
      healthy = await quickIntegrityCheck(driver);
    } catch {
      healthy = false;
    }
    if (!healthy) {
      const state: DatabaseRecoveryState = {
        kind: "integrity_failed",
        detail: "quick_check/foreign_key_check failed on open",
        rollbackCopyName: null,
        foundVersion,
      };
      setRecoveryState(state);
      logDiagnostic("error", "db_integrity_failed", undefined, state.detail);
      throw new DatabaseRecoveryError(state);
    }
  }
  let rollbackName: string | null = null;
  try {
    await migrate(driver, undefined, {
      beforeMigrate: async ({ fromVersion, toVersion }) => {
        // M3: rollback copy BEFORE the first pending migration.
        rollbackName = rollbackCopyName(fromVersion, toVersion);
        await handle?.backupTo(rollbackName);
        pruneRollbackCopies(rollbackName);
        logDiagnostic(
          "info",
          "db_pre_migration_copy",
          undefined,
          `schema v${fromVersion} -> v${toVersion}`,
        );
      },
    });
  } catch (error) {
    const kind = classifyDatabaseOpenError(error) === "too_new" ? "too_new" : "migration_failed";
    const state: DatabaseRecoveryState = {
      kind,
      detail: error instanceof Error ? error.message : "migration failed",
      rollbackCopyName: rollbackName,
      foundVersion,
    };
    setRecoveryState(state);
    logDiagnostic("error", "db_migration_failed", error);
    throw new DatabaseRecoveryError(state);
  }
  const meta = new MetaRepository(driver);
  let deviceId = await meta.get(META_KEYS.thisDeviceId);
  if (!deviceId) {
    deviceId = uuidv7(Date.now(), randomBytes(10));
    const now = nowIso();
    await new DeviceRepository(driver).upsert({
      id: deviceId,
      label: Platform.OS === "android" ? "Android device" : Platform.OS,
      platform: Platform.OS,
      firstSeenAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      originDeviceId: deviceId,
    });
    await meta.set(META_KEYS.thisDeviceId, deviceId);
  }
  thisDeviceId = deviceId;
  noteActiveProfile((await meta.get(META_KEYS.activeProfileId)) || null);
  setRecoveryState(null);
  return driver;
}

async function db(): Promise<DatabaseDriver> {
  if (!driverPromise) {
    driverPromise = openAndPrepare().catch((error: unknown) => {
      // Never cache a rejected open forever (crash loop): the next
      // call retries, and the recovery gate offers real exits.
      driverPromise = null;
      if (error instanceof DatabaseRecoveryError) throw error;
      const state: DatabaseRecoveryState = {
        kind: classifyDatabaseOpenError(error),
        detail: error instanceof Error ? error.message : "database open failed",
        rollbackCopyName: null,
        foundVersion: null,
      };
      setRecoveryState(state);
      logDiagnostic("error", "db_open_failed", error);
      throw new DatabaseRecoveryError(state);
    });
  }
  return driverPromise;
}

/**
 * Trigger database open for the root gate. Resolves with the
 * recovery state (null = healthy) instead of throwing.
 */
export async function ensureDatabaseReady(): Promise<DatabaseRecoveryState | null> {
  try {
    await db();
    return null;
  } catch {
    return recoveryState;
  }
}

/** Shared database handle for sibling services (Stage 3 settings). */
export async function getAppDatabase(): Promise<DatabaseDriver> {
  return db();
}

export function getThisDeviceId(): string | null {
  return thisDeviceId;
}

/* ------------------------------------------------------------------ */
/* M3 recovery actions                                                 */
/* ------------------------------------------------------------------ */

async function closeHandle(): Promise<void> {
  const current = handle;
  handle = null;
  driverPromise = null;
  thisDeviceId = null;
  if (current) await current.close().catch(() => undefined);
}

/** Export the raw database file (cache copy) for the share sheet. */
export async function exportRawDatabaseToCacheFile(): Promise<string> {
  const file = new File(Paths.cache, "gostudy-database-raw.db");
  if (file.exists) file.delete();
  file.create();
  if (handle) {
    try {
      await file.write(await handle.serialize());
      return file.uri;
    } catch {
      // Fall through to the on-disk copy below.
    }
  }
  // Database could not be opened/serialized: copy the file as-is.
  const path = handle?.databasePath;
  if (!path) throw new Error("Database file location unknown");
  const source = new File(fileUriForPath(path));
  await file.write(await source.bytes());
  return file.uri;
}

/**
 * Quarantine the corrupt database (rename, never delete — WAL/SHM
 * sidecars travel with it) and start with a fresh empty database.
 * The normal no-profile flow takes over from there.
 */
export async function quarantineAndStartFresh(): Promise<void> {
  const path = handle?.databasePath ?? null;
  await closeHandle();
  if (path) {
    const quarantineName = quarantineDatabaseName(DATABASE_NAME, new Date());
    const main = new File(fileUriForPath(path));
    if (main.exists) main.rename(quarantineName);
    for (const sidecar of databaseSidecarNames(DATABASE_NAME)) {
      const sidecarFile = new File(fileUriForPath(`${path}${sidecar.slice(DATABASE_NAME.length)}`));
      if (sidecarFile.exists) {
        sidecarFile.rename(`${quarantineName}${sidecar.slice(DATABASE_NAME.length)}`);
      }
    }
    logDiagnostic("warn", "db_quarantined", undefined, quarantineName);
  }
  noteActiveProfile(null);
  invalidateProfileGeneration();
  setRecoveryState(null);
  await db();
}

/**
 * Restore a .studyprofile backup during recovery: the file is
 * fully parsed/verified BEFORE anything is quarantined, then the
 * corrupt database is quarantined, a fresh one created and the
 * backup applied as a replace.
 */
export async function restoreBackupDuringRecovery(uri: string, password?: string): Promise<void> {
  const bytes = await readFileBytes(uri);
  const parsed = inspectProfileFile(bytes, password);
  await quarantineAndStartFresh();
  const driver = await db();
  await applyImport(driver, parsed.collection, "replace");
  if (!(await integrityCheck(driver))) {
    throw new Error("Integrity check failed after recovery restore");
  }
  const { profiles, activeId } = await listProfiles();
  const next = profiles.some((p) => p.id === activeId) ? activeId : (profiles[0]?.id ?? null);
  await performProfileSwitch(next, async () => {
    await new MetaRepository(driver).set(META_KEYS.activeProfileId, next ?? "");
  });
  logDiagnostic("info", "db_recovery_restored");
}

/** Retry opening (e.g. after a transient storage failure). */
export async function retryDatabaseOpen(): Promise<DatabaseRecoveryState | null> {
  await closeHandle();
  return ensureDatabaseReady();
}

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

export async function listProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
  const driver = await db();
  const [profiles, activeId] = await Promise.all([
    new ProfileRepository(driver).list(),
    new MetaRepository(driver).get(META_KEYS.activeProfileId),
  ]);
  noteActiveProfile(activeId || null);
  return { profiles, activeId: activeId || null };
}

export async function createProfile(displayName: string): Promise<Profile> {
  const driver = await db();
  const now = nowIso();
  const profile: Profile = {
    id: uuidv7(Date.now(), randomBytes(10)),
    displayName: displayName.trim(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: thisDeviceId ?? "unknown-device",
  };
  await new ProfileRepository(driver).upsert(profile);
  await selectProfile(profile.id);
  return profile;
}

/** M1: switching drains queues and stales every outstanding token. */
export async function selectProfile(profileId: string): Promise<void> {
  const driver = await db();
  await performProfileSwitch(profileId, async () => {
    await new MetaRepository(driver).set(META_KEYS.activeProfileId, profileId);
  });
}

export async function deleteProfile(profileId: string): Promise<void> {
  const driver = await db();
  const meta = new MetaRepository(driver);
  const activeId = await meta.get(META_KEYS.activeProfileId);
  if (activeId === profileId) {
    const remaining = (await new ProfileRepository(driver).list()).filter(
      (profile) => profile.id !== profileId,
    );
    const next = remaining[0]?.id ?? null;
    await performProfileSwitch(next, async () => {
      await new ProfileRepository(driver).softDelete(profileId, nowIso());
      await meta.set(META_KEYS.activeProfileId, next ?? "");
    });
    return;
  }
  await new ProfileRepository(driver).softDelete(profileId, nowIso());
  // Profile lists/loaders must not keep showing the deleted profile.
  invalidateProfileGeneration();
}

/* ------------------------------------------------------------------ */
/* Export / import                                                     */
/* ------------------------------------------------------------------ */

/**
 * Write bytes to a cache file transactionally (M2): temp file,
 * read-back verification (whole-file hash + full manifest/collection
 * parse), then rename into place. A torn write throws and leaves
 * any previous file untouched.
 */
export async function writeVerifiedProfileFileToCache(
  fileName: string,
  bytes: Uint8Array,
  password?: string,
): Promise<string> {
  const expectedSha256 = profileFileSha256(bytes);
  const temp = new File(Paths.cache, `${fileName}.tmp-${Date.now()}`);
  if (temp.exists) temp.delete();
  temp.create();
  try {
    await temp.write(bytes);
    const readBack = await temp.bytes();
    const verification = verifyProfileFileBytes(readBack, password);
    if (verification.sha256 !== expectedSha256) {
      throw new Error("Export verification failed: written file hash mismatch");
    }
    const final = new File(Paths.cache, fileName);
    if (final.exists) final.delete();
    temp.rename(fileName);
    return final.uri;
  } catch (error) {
    try {
      if (temp.exists) temp.delete();
    } catch {
      // Temp cleanup is best-effort.
    }
    logDiagnostic("error", "export_verify_failed", error);
    throw error;
  }
}

/** Build a .studyprofile file in cache; returns its URI for sharing. */
export async function exportToCacheFile(
  exportKind: ExportKind,
  password?: string,
): Promise<string> {
  const token = captureProfileToken();
  const driver = await db();
  // M2: single-transaction snapshot (see exportSnapshot).
  const collection = await exportSnapshot(driver);
  const activeId =
    token.profileId ?? (await new MetaRepository(driver).get(META_KEYS.activeProfileId));
  const bytes = exportProfileFile({
    collection,
    exportKind,
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    originDeviceId: thisDeviceId ?? "unknown-device",
    activeProfileId: activeId,
    ...(password ? { password } : {}),
    randomBytes,
  });
  const active = collection.profiles.find((p) => p.id === activeId);
  assertProfileTokenCurrent(token);
  return writeVerifiedProfileFileToCache(
    profileFileName(active?.displayName ?? "profile", exportKind),
    bytes,
    password,
  );
}

export interface ImportCandidate {
  parsed: ParsedProfileFile;
  preview: ImportPreview;
}

export async function readImportCandidate(
  uri: string,
  password?: string,
): Promise<ImportCandidate> {
  const bytes = await readFileBytes(uri);
  const parsed = inspectProfileFile(bytes, password);
  const driver = await db();
  const current = await exportSnapshot(driver);
  return { parsed, preview: previewMerge(parsed.collection, current) };
}

export async function fileNeedsPassword(uri: string): Promise<boolean> {
  const bytes = await readFileBytes(uri);
  return isEncryptedProfileFile(bytes);
}

export async function applyImportCandidate(
  candidate: ImportCandidate,
  mode: "merge" | "replace",
): Promise<ApplyImportResult> {
  const driver = await db();
  // M1: import rewrites data under existing profile ids — every
  // outstanding token/loader is stale from here on.
  invalidateProfileGeneration();
  const result = await applyImport(driver, candidate.parsed.collection, mode);
  if (!(await integrityCheck(driver))) {
    throw new Error("Integrity check failed after import");
  }
  // Keep an active profile selected if possible.
  const { profiles, activeId } = await listProfiles();
  const next = profiles.some((p) => p.id === activeId) ? activeId : (profiles[0]?.id ?? null);
  await performProfileSwitch(next, async () => {
    await new MetaRepository(driver).set(META_KEYS.activeProfileId, next ?? "");
  });
  return result;
}
