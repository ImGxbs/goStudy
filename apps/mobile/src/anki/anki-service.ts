/**
 * Anki .apkg device service: document picker bytes in, share
 * sheet out. The collection database is opened with
 * expo-sqlite's deserialize (import) and built in a throwaway
 * database + serialize (export) — the app's own database is
 * only touched through the profile-guarded driver, in one
 * transaction, by applyAnkiImport.
 */
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as SQLite from "expo-sqlite";

import { uuidv7, type DatabaseDriver, type SqlValue } from "@study-platform/core";

import { logBestEffortFailure } from "../services/diagnostics-service";
import { captureProfileToken, requireProfileContext } from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId, readFileBytes } from "../services/profile-service";
import { readAnkiCollection, writeAnkiCollection } from "./anki-format";
import { applyAnkiImport, collectAnkiExport, type AnkiImportOutcome } from "./anki-import";
import { AnkiError, packApkg, unpackApkg } from "./anki-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

/** Minimal DatabaseDriver over a raw expo-sqlite handle. */
function wrapSqlite(db: SQLite.SQLiteDatabase): DatabaseDriver {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params: readonly SqlValue[] = []) => {
      await db.runAsync(sql, [...params]);
    },
    query: async <T>(sql: string, params: readonly SqlValue[] = []) =>
      db.getAllAsync<T>(sql, [...params]),
    transaction: async (work) => {
      let result: Awaited<ReturnType<typeof work>> | undefined;
      await db.withExclusiveTransactionAsync(async (txn) => {
        result = await work(wrapSqlite(txn as unknown as SQLite.SQLiteDatabase));
      });
      return result as Awaited<ReturnType<typeof work>>;
    },
  };
}

export interface ApkgImportResult extends AnkiImportOutcome {
  totalCards: number;
  skippedInvalid: number;
  skippedOverLimit: number;
  mediaRefs: number;
  mediaFiles: number;
  suspended: number;
  deckNames: string[];
}

/**
 * One-tap import: pick result URI -> cards in the active
 * profile. No preview/confirmation step (automation-first);
 * the result counts say exactly what happened.
 */
export async function importApkgFromUri(
  uri: string,
  fallbackSubject: string,
): Promise<ApkgImportResult> {
  const token = captureProfileToken();
  const bytes = await readFileBytes(uri);
  const contents = unpackApkg(bytes);
  let parsed;
  const collectionDb = await SQLite.deserializeDatabaseAsync(contents.collectionBytes).catch(() => {
    throw new AnkiError("corrupt_collection", "A coleção do .apkg está ilegível");
  });
  try {
    parsed = await readAnkiCollection(wrapSqlite(collectionDb));
  } finally {
    await collectionDb.closeAsync().catch(() => undefined);
  }
  const ctx = await requireProfileContext(getAppDatabase, token);
  const outcome = await applyAnkiImport(ctx.driver, {
    profileId: ctx.profileId,
    deviceId: getThisDeviceId() ?? "unknown-device",
    cards: parsed.cards,
    fallbackSubject,
    newId,
  });
  return {
    ...outcome,
    totalCards: parsed.totalCards,
    skippedInvalid: parsed.skippedInvalid,
    skippedOverLimit: parsed.skippedOverLimit,
    mediaRefs: parsed.mediaRefs,
    mediaFiles: contents.mediaFiles,
    suspended: parsed.suspended,
    deckNames: parsed.deckNames,
  };
}

export interface ApkgExportResult {
  uri: string;
  cards: number;
  decks: number;
  bytes: number;
}

/** Build gostudy-flashcards.apkg in cache; returns its URI. */
export async function exportApkgToCacheFile(): Promise<ApkgExportResult> {
  const token = captureProfileToken();
  const ctx = await requireProfileContext(getAppDatabase, token);
  const exportCards = await collectAnkiExport(ctx.driver, ctx.profileId);
  if (exportCards.length === 0) {
    throw new AnkiError("empty_export", "Nenhum flashcard para exportar");
  }
  const tempName = `gostudy-anki-export-${Date.now()}.db`;
  const tempDb = await SQLite.openDatabaseAsync(tempName);
  let collectionBytes: Uint8Array;
  let decks = 0;
  try {
    const written = await writeAnkiCollection(wrapSqlite(tempDb), exportCards);
    decks = written.decks;
    // A plain rollback-journal file serializes cleanly; WAL
    // sidecars would not travel inside the .apkg.
    await tempDb.execAsync("PRAGMA journal_mode = DELETE;");
    collectionBytes = await tempDb.serializeAsync();
  } finally {
    await tempDb.closeAsync().catch(() => undefined);
    await SQLite.deleteDatabaseAsync(tempName).catch((error: unknown) =>
      logBestEffortFailure("anki_export_temp_cleanup_failed", error),
    );
  }
  const apkgBytes = packApkg(collectionBytes);
  // Read-back sanity: the packed file must unpack to a collection.
  unpackApkg(apkgBytes);
  const file = new File(Paths.cache, "gostudy-flashcards.apkg");
  if (file.exists) file.delete();
  file.create();
  await file.write(apkgBytes);
  return { uri: file.uri, cards: exportCards.length, decks, bytes: apkgBytes.length };
}

/** Export and open the share sheet. False when sharing is unavailable. */
export async function shareApkgExport(): Promise<ApkgExportResult & { shared: boolean }> {
  const result = await exportApkgToCacheFile();
  if (!(await Sharing.isAvailableAsync())) return { ...result, shared: false };
  await Sharing.shareAsync(result.uri, {
    mimeType: "application/octet-stream",
    dialogTitle: "gostudy-flashcards.apkg",
  });
  return { ...result, shared: true };
}
