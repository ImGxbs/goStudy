/**
 * Pre-APK M3 — database failure recovery (pure logic).
 *
 * The app must never crash-loop on a corrupt/migrating database:
 * open-time integrity failure or a failed migration puts the app in
 * a recovery state with three honest exits — restore a .studyprofile
 * backup, export the raw database file, or start fresh while the
 * corrupt file is quarantined (renamed, never deleted).
 */

export type DatabaseRecoveryKind =
  "integrity_failed" | "migration_failed" | "too_new" | "open_failed";

export interface DatabaseRecoveryState {
  kind: DatabaseRecoveryKind;
  /** Sanitized-ish detail for diagnostics/UI; never study content. */
  detail: string;
  /** Pre-migration rollback copy file name, when one was taken. */
  rollbackCopyName: string | null;
  /** Schema version found on disk, when known. */
  foundVersion: number | null;
}

export function classifyDatabaseOpenError(error: unknown): DatabaseRecoveryKind {
  const name =
    typeof error === "object" && error !== null
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (name === "DatabaseTooNewError" || /newer than this app supports/i.test(message)) {
    return "too_new";
  }
  if (/integrity|malformed|corrupt|not a database|disk image/i.test(message)) {
    return "integrity_failed";
  }
  return "open_failed";
}

function stamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
  );
}

/** Quarantined corrupt database name: kept on device, never deleted. */
export function quarantineDatabaseName(databaseName: string, now: Date): string {
  const base = databaseName.replace(/\.db$/i, "");
  return `${base}-quarantine-${stamp(now)}.db`;
}

/** Pre-migration rollback copy name (one per version jump). */
export function rollbackCopyName(fromVersion: number, toVersion: number): string {
  return `study-platform-pre-migration-v${fromVersion}-to-v${toVersion}.db`;
}

export function isRollbackCopyName(name: string): boolean {
  return /^study-platform-pre-migration-v\d+-to-v\d+\.db$/.test(name);
}

/** Sidecar files that must travel with the main database file. */
export function databaseSidecarNames(databaseName: string): string[] {
  return [`${databaseName}-wal`, `${databaseName}-shm`];
}

export interface RecoveryActions {
  restoreBackup: boolean;
  exportRawDatabase: boolean;
  startFreshQuarantining: boolean;
  retryOpen: boolean;
}

/**
 * Which exits are safe per failure kind. A too-new database (app
 * downgrade) must not be quarantined/replaced by this older build —
 * updating the app is the fix; raw export stays available.
 */
export function recoveryActionsFor(kind: DatabaseRecoveryKind): RecoveryActions {
  if (kind === "too_new") {
    return {
      restoreBackup: false,
      exportRawDatabase: true,
      startFreshQuarantining: false,
      retryOpen: true,
    };
  }
  return {
    restoreBackup: true,
    exportRawDatabase: true,
    startFreshQuarantining: true,
    retryOpen: true,
  };
}
