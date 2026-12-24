import * as SQLite from "expo-sqlite";

import type { DatabaseDriver, SqlValue } from "@study-platform/core";
import { DATABASE_NAME } from "@study-platform/db";

/**
 * expo-sqlite implementation of the core DatabaseDriver port, plus
 * the raw handle the M3 recovery flow needs (file path, close,
 * serialize for raw export, online backup for the pre-migration
 * rollback copy). Screens/services still only see DatabaseDriver.
 */
export interface DatabaseHandle {
  driver: DatabaseDriver;
  databasePath: string;
  close(): Promise<void>;
  serialize(): Promise<Uint8Array>;
  /** Online-backup copy into another database file in the same directory. */
  backupTo(databaseName: string): Promise<void>;
}

export async function openDatabaseWithHandle(
  databaseName: string = DATABASE_NAME,
): Promise<DatabaseHandle> {
  const db = await SQLite.openDatabaseAsync(databaseName);
  await db.execAsync("PRAGMA journal_mode = WAL;");
  await db.execAsync("PRAGMA foreign_keys = ON;");
  // Perf: WAL-safe durability + bigger page cache + memory temp
  // store; standard mobile SQLite tuning, no behavior change.
  await db.execAsync("PRAGMA synchronous = NORMAL;");
  await db.execAsync("PRAGMA cache_size = -8000;");
  await db.execAsync("PRAGMA temp_store = MEMORY;");

  const wrap = (conn: SQLite.SQLiteDatabase): DatabaseDriver => ({
    exec: (sql) => conn.execAsync(sql),
    run: async (sql, params: readonly SqlValue[] = []) => {
      await conn.runAsync(sql, [...params]);
    },
    query: async <T>(sql: string, params: readonly SqlValue[] = []) =>
      conn.getAllAsync<T>(sql, [...params]),
    transaction: async (work) => {
      let result: Awaited<ReturnType<typeof work>> | undefined;
      await conn.withExclusiveTransactionAsync(async (txn) => {
        result = await work(wrap(txn as unknown as SQLite.SQLiteDatabase));
      });
      return result as Awaited<ReturnType<typeof work>>;
    },
  });
  return {
    driver: wrap(db),
    databasePath: db.databasePath,
    close: () => db.closeAsync(),
    serialize: () => db.serializeAsync(),
    backupTo: async (destDatabaseName) => {
      const dest = await SQLite.openDatabaseAsync(destDatabaseName);
      try {
        await SQLite.backupDatabaseAsync({ sourceDatabase: db, destDatabase: dest });
      } finally {
        await dest.closeAsync().catch(() => undefined);
      }
    },
  };
}

/** expo-sqlite implementation of the core DatabaseDriver port. */
export async function openDatabase(): Promise<DatabaseDriver> {
  return (await openDatabaseWithHandle()).driver;
}
