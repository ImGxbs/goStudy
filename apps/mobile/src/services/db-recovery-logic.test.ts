/**
 * Pre-APK M3: database recovery classification and safe exits.
 */
import { describe, expect, it } from "vitest";

import {
  classifyDatabaseOpenError,
  databaseSidecarNames,
  isRollbackCopyName,
  quarantineDatabaseName,
  recoveryActionsFor,
  rollbackCopyName,
} from "./db-recovery-logic";

describe("M3 db recovery logic", () => {
  it("classifies open failures", () => {
    const tooNew = new Error("Database schema v99 is newer than this app supports (v12)");
    tooNew.name = "DatabaseTooNewError";
    expect(classifyDatabaseOpenError(tooNew)).toBe("too_new");
    expect(classifyDatabaseOpenError(new Error("database disk image is malformed"))).toBe(
      "integrity_failed",
    );
    expect(classifyDatabaseOpenError(new Error("file is not a database"))).toBe("integrity_failed");
    expect(classifyDatabaseOpenError(new Error("permission denied"))).toBe("open_failed");
    expect(classifyDatabaseOpenError(null)).toBe("open_failed");
  });

  it("quarantine/rollback/sidecar names are stable and recognizable", () => {
    const now = new Date("2026-12-22T13:45:30.000Z");
    expect(quarantineDatabaseName("study-platform.db", now)).toBe(
      "study-platform-quarantine-20261222-134530.db",
    );
    expect(rollbackCopyName(11, 12)).toBe("study-platform-pre-migration-v11-to-v12.db");
    expect(isRollbackCopyName(rollbackCopyName(1, 12))).toBe(true);
    expect(isRollbackCopyName("study-platform.db")).toBe(false);
    expect(isRollbackCopyName(quarantineDatabaseName("study-platform.db", now))).toBe(false);
    expect(databaseSidecarNames("study-platform.db")).toEqual([
      "study-platform.db-wal",
      "study-platform.db-shm",
    ]);
  });

  it("too-new database cannot be quarantined or overwritten by old build", () => {
    expect(recoveryActionsFor("too_new")).toEqual({
      restoreBackup: false,
      exportRawDatabase: true,
      startFreshQuarantining: false,
      retryOpen: true,
    });
    for (const kind of ["integrity_failed", "migration_failed", "open_failed"] as const) {
      expect(recoveryActionsFor(kind)).toEqual({
        restoreBackup: true,
        exportRawDatabase: true,
        startFreshQuarantining: true,
        retryOpen: true,
      });
    }
  });
});
