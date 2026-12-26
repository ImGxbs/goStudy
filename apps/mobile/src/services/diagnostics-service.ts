/**
 * Pre-APK M10 — local diagnostics persistence + capture.
 *
 * Stored in a plain JSON file in the document directory (NOT in
 * SQLite, so it survives — and can explain — a corrupt database).
 * Nothing leaves the device except through the explicit Settings
 * export tap. All writes are serialized; failures are swallowed so
 * diagnostics can never break studying.
 */
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import {
  appendDiagnostic,
  buildDiagnosticsExport,
  makeDiagnosticEntry,
  parseDiagnostics,
  type DiagnosticEntry,
  type DiagnosticLevel,
} from "./diagnostics-logic";

const APP_VERSION = "1.0.0";
const FILE_NAME = "gostudy-diagnostics.json";

let entries: DiagnosticEntry[] | null = null;
let writeChain: Promise<void> = Promise.resolve();
let globalHandlerInstalled = false;

function diagnosticsFile(): File {
  return new File(Paths.document, FILE_NAME);
}

async function loadEntries(): Promise<DiagnosticEntry[]> {
  if (entries) return entries;
  try {
    const file = diagnosticsFile();
    entries = file.exists ? parseDiagnostics(await file.text()) : [];
  } catch {
    entries = [];
  }
  return entries;
}

let persistScheduled = false;

function persist(): Promise<void> {
  // Coalesce (COTUCA audit 2026-12-26): rapid question navigation
  // queued one full-file rewrite per breadcrumb. Latest snapshot
  // wins; a write already in flight re-checks for newer entries.
  if (persistScheduled) return writeChain;
  persistScheduled = true;
  writeChain = writeChain.then(async () => {
    persistScheduled = false;
    try {
      const file = diagnosticsFile();
      if (!file.exists) file.create();
      await file.write(JSON.stringify(entries ?? []));
    } catch {
      // Diagnostics must never surface as an app failure.
    }
  });
  return writeChain;
}

/** Record one sanitized entry. Fire-and-forget safe. */
export function logDiagnostic(
  level: DiagnosticLevel,
  code: string,
  error?: unknown,
  message?: string,
): void {
  void (async () => {
    const current = await loadEntries();
    entries = appendDiagnostic(
      current,
      makeDiagnosticEntry({ level, code, error, ...(message ? { message } : {}) }),
    );
    await persist();
  })().catch(() => undefined);
}

export async function loadDiagnosticEntries(): Promise<DiagnosticEntry[]> {
  return [...(await loadEntries())];
}

export async function clearDiagnostics(): Promise<void> {
  entries = [];
  await persist();
}

/**
 * Build the export file in cache and return its URI for the share
 * sheet. Called only from the explicit Settings tap.
 */
export async function exportDiagnosticsToCacheFile(): Promise<string> {
  const payload = buildDiagnosticsExport({
    entries: await loadEntries(),
    appVersion: APP_VERSION,
    platform: Platform.OS,
  });
  const file = new File(Paths.cache, "gostudy-diagnostics-export.json");
  if (file.exists) file.delete();
  file.create();
  await file.write(JSON.stringify(payload, null, 2));
  return file.uri;
}

/**
 * Capture uncaught JS errors into the local log, chaining the
 * previous handler so React Native's own reporting is unchanged.
 */
export function installGlobalDiagnosticsHandler(): void {
  if (globalHandlerInstalled) return;
  globalHandlerInstalled = true;
  const errorUtils = (
    globalThis as {
      ErrorUtils?: {
        getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void;
        setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
      };
    }
  ).ErrorUtils;
  if (!errorUtils?.setGlobalHandler) return;
  const previous = errorUtils.getGlobalHandler?.();
  errorUtils.setGlobalHandler((error, isFatal) => {
    logDiagnostic("error", isFatal ? "uncaught_fatal" : "uncaught_error", error);
    previous?.(error, isFatal);
  });
}

/**
 * Pre-APK M12 — silent-catch audit helper. Best-effort work that
 * fails must leave evidence in the local diagnostics ring instead
 * of vanishing, while expected aborts (user cancel, profile
 * switch stale-write guard) stay silent: they are not failures.
 * User-relevant failures still surface in the UI at the call site;
 * this only guarantees they are also diagnosable afterwards.
 */
export function isExpectedAbort(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  const name = (error as { name?: unknown }).name;
  return code === "cancelled" || code === "STALE_PROFILE" || name === "AbortError";
}

export function logBestEffortFailure(code: string, error: unknown): void {
  if (isExpectedAbort(error)) return;
  logDiagnostic("warn", code, error);
}

/** Await best-effort work; on failure log to diagnostics, return fallback. */
export async function bestEffort<T>(
  code: string,
  work: Promise<T> | (() => Promise<T>),
  fallback: T,
): Promise<T> {
  try {
    return await (typeof work === "function" ? work() : work);
  } catch (error) {
    logBestEffortFailure(code, error);
    return fallback;
  }
}
