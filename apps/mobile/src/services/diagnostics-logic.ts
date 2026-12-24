/**
 * Pre-APK M10 — privacy-respecting local diagnostics (pure logic).
 *
 * A bounded ring buffer of crash/error entries kept ONLY on device:
 * no SDK, no server, no automatic sending. Export happens solely on
 * an explicit user tap in Settings. Entries are sanitized before
 * storage so study content, API keys and personal data cannot ride
 * along: messages are truncated and secret-shaped substrings are
 * redacted; stack traces keep only function names, never arguments
 * or file contents.
 */

export type DiagnosticLevel = "error" | "warn" | "info";

export interface DiagnosticEntry {
  at: string;
  level: DiagnosticLevel;
  /** Stable machine code, e.g. "render_error", "db_recovery". */
  code: string;
  /** Sanitized, truncated message. Never study content or keys. */
  message: string;
  /** Sanitized stack summary (function names only), when available. */
  stack?: string;
}

export const DIAGNOSTICS_MAX_ENTRIES = 200;
export const DIAGNOSTICS_MAX_MESSAGE_CHARS = 300;
export const DIAGNOSTICS_MAX_STACK_CHARS = 600;

const REDACTIONS: readonly { pattern: RegExp; replacement: string }[] = [
  // Bearer tokens / Authorization headers.
  { pattern: /bearer\s+[A-Za-z0-9._~+/=-]+/gi, replacement: "Bearer [redacted]" },
  // Common API-key shapes (OpenAI/Gemini/OpenRouter/GitHub/YouTube…).
  {
    pattern: /\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{10,})\b/g,
    replacement: "[redacted-key]",
  },
  {
    pattern: /\b(api[_-]?key|apikey|password|passwd|secret|token)\s*[:=]\s*\S+/gi,
    replacement: "$1=[redacted]",
  },
  // Email addresses.
  { pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, replacement: "[redacted-email]" },
  // URL query strings (may carry keys / signed params); keep origin+path.
  { pattern: /(https?:\/\/[^\s?#]+)\?[^\s#]*/g, replacement: "$1?[redacted]" },
  // Long opaque blobs (base64/hex secrets, encrypted payloads).
  { pattern: /\b[A-Za-z0-9+/=_-]{48,}\b/g, replacement: "[redacted-blob]" },
  // Absolute file paths (may embed user/device names); keep basename.
  { pattern: /(?:\/[\w.@-]+){2,}\/([\w.@-]+)/g, replacement: "…/$1" },
];

export function sanitizeDiagnosticText(text: string, maxChars: number): string {
  let out = text.replace(/\s+/g, " ").trim();
  for (const { pattern, replacement } of REDACTIONS) {
    out = out.replace(pattern, replacement);
  }
  if (out.length > maxChars) out = `${out.slice(0, maxChars - 1)}…`;
  return out;
}

/**
 * Reduce a stack trace to function names + line numbers. File paths,
 * bundle URLs and any inline data are dropped.
 */
export function sanitizeStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const frames: string[] = [];
  for (const line of stack.split("\n").slice(1, 13)) {
    const match = /at\s+([^\s(]+)/.exec(line.trim());
    if (!match?.[1]) continue;
    const name = match[1].replace(/[^\w.$<>[\]]/g, "").slice(0, 80);
    if (name) frames.push(name);
  }
  if (frames.length === 0) return undefined;
  return sanitizeDiagnosticText(frames.join(" <- "), DIAGNOSTICS_MAX_STACK_CHARS);
}

export function makeDiagnosticEntry(input: {
  level: DiagnosticLevel;
  code: string;
  error?: unknown;
  message?: string;
  at?: Date;
}): DiagnosticEntry {
  const error = input.error;
  const rawMessage =
    input.message ??
    (error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : "unknown error");
  const entry: DiagnosticEntry = {
    at: (input.at ?? new Date()).toISOString(),
    level: input.level,
    code: sanitizeDiagnosticText(input.code, 64) || "unknown",
    message: sanitizeDiagnosticText(rawMessage, DIAGNOSTICS_MAX_MESSAGE_CHARS),
  };
  const stack = sanitizeStack(error instanceof Error ? error.stack : undefined);
  if (stack) entry.stack = stack;
  return entry;
}

/** Append to the ring buffer, dropping the oldest beyond the cap. */
export function appendDiagnostic(
  entries: readonly DiagnosticEntry[],
  entry: DiagnosticEntry,
  maxEntries: number = DIAGNOSTICS_MAX_ENTRIES,
): DiagnosticEntry[] {
  const next = [...entries, entry];
  return next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
}

export function parseDiagnostics(raw: string | null): DiagnosticEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is DiagnosticEntry =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as DiagnosticEntry).at === "string" &&
          typeof (entry as DiagnosticEntry).code === "string" &&
          typeof (entry as DiagnosticEntry).message === "string",
      )
      .slice(-DIAGNOSTICS_MAX_ENTRIES)
      .map((entry) => ({
        at: entry.at,
        level: entry.level === "warn" || entry.level === "info" ? entry.level : "error",
        code: sanitizeDiagnosticText(entry.code, 64),
        message: sanitizeDiagnosticText(entry.message, DIAGNOSTICS_MAX_MESSAGE_CHARS),
        ...(entry.stack
          ? { stack: sanitizeDiagnosticText(entry.stack, DIAGNOSTICS_MAX_STACK_CHARS) }
          : {}),
      }));
  } catch {
    return [];
  }
}

export interface DiagnosticsExport {
  app: "goStudy";
  kind: "local-diagnostics";
  exportedAt: string;
  appVersion: string;
  platform: string;
  entryCount: number;
  entries: DiagnosticEntry[];
}

/** The exact payload the user shares on explicit tap — nothing more. */
export function buildDiagnosticsExport(input: {
  entries: readonly DiagnosticEntry[];
  appVersion: string;
  platform: string;
  exportedAt?: Date;
}): DiagnosticsExport {
  return {
    app: "goStudy",
    kind: "local-diagnostics",
    exportedAt: (input.exportedAt ?? new Date()).toISOString(),
    appVersion: input.appVersion,
    platform: input.platform,
    entryCount: input.entries.length,
    entries: [...input.entries],
  };
}
