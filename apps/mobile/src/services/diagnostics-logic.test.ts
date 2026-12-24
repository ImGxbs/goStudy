/**
 * Pre-APK M10: local diagnostics ring buffer, privacy-safe.
 */
import { describe, expect, it } from "vitest";

import {
  appendDiagnostic,
  buildDiagnosticsExport,
  DIAGNOSTICS_MAX_ENTRIES,
  DIAGNOSTICS_MAX_MESSAGE_CHARS,
  makeDiagnosticEntry,
  parseDiagnostics,
  sanitizeDiagnosticText,
  sanitizeStack,
} from "./diagnostics-logic";

describe("M10 diagnostics logic", () => {
  it("redacts keys, tokens, emails, URL queries, paths and blobs", () => {
    const dirty =
      "failed api_key=sk-abcdefgh12345678 Bearer abc.def.ghi " +
      "user gabriel@example.com https://api.example.com/v1?key=secret123 " +
      "/data/user/0/app.gostudy/files/study.db " +
      "AIzaSyA1234567890abcdefghij blob " +
      "A".repeat(64);
    const clean = sanitizeDiagnosticText(dirty, 500);
    expect(clean).not.toContain("sk-abcdefgh");
    expect(clean).not.toContain("abc.def.ghi");
    expect(clean).not.toContain("gabriel@example.com");
    expect(clean).not.toContain("secret123");
    expect(clean).not.toContain("/data/user/0");
    expect(clean).not.toContain("AIzaSyA");
    expect(clean).not.toContain("A".repeat(64));
    expect(clean).toContain("[redacted");
  });

  it("truncates messages and keeps only stack function names", () => {
    const entry = makeDiagnosticEntry({
      level: "error",
      code: "render_error",
      error: new Error("x".repeat(1000)),
    });
    expect(entry.message.length).toBeLessThanOrEqual(DIAGNOSTICS_MAX_MESSAGE_CHARS);
    const stack = sanitizeStack(
      "Error: boom\n    at renderScreen (/data/user/0/app/index.js:1:2)\n    at commitWork (https://x/y?token=abc:3:4)",
    );
    expect(stack).toContain("renderScreen");
    expect(stack).not.toContain("/data/user");
    expect(stack).not.toContain("token=abc");
  });

  it("ring buffer drops oldest beyond the cap", () => {
    let entries = [] as ReturnType<typeof makeDiagnosticEntry>[];
    for (let i = 0; i < DIAGNOSTICS_MAX_ENTRIES + 25; i += 1) {
      entries = appendDiagnostic(
        entries,
        makeDiagnosticEntry({ level: "info", code: `c${i}`, message: `m${i}` }),
      );
    }
    expect(entries).toHaveLength(DIAGNOSTICS_MAX_ENTRIES);
    expect(entries[0]?.code).toBe("c25");
    expect(entries[entries.length - 1]?.code).toBe(`c${DIAGNOSTICS_MAX_ENTRIES + 24}`);
  });

  it("parse tolerates malformed storage and re-sanitizes", () => {
    expect(parseDiagnostics(null)).toEqual([]);
    expect(parseDiagnostics("not json")).toEqual([]);
    expect(parseDiagnostics("{}")).toEqual([]);
    const parsed = parseDiagnostics(
      JSON.stringify([
        { at: "2026-12-22T00:00:00.000Z", level: "bogus", code: "x", message: "token=abc123" },
        { nope: true },
      ]),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.level).toBe("error");
    expect(parsed[0]?.message).not.toContain("abc123");
  });

  it("export payload carries only diagnostics metadata", () => {
    const entries = [makeDiagnosticEntry({ level: "error", code: "db_recovery", message: "m" })];
    const payload = buildDiagnosticsExport({
      entries,
      appVersion: "0.1.0",
      platform: "android",
      exportedAt: new Date("2026-12-22T12:00:00.000Z"),
    });
    expect(payload).toMatchObject({
      app: "goStudy",
      kind: "local-diagnostics",
      entryCount: 1,
      appVersion: "0.1.0",
      platform: "android",
    });
    expect(Object.keys(payload).sort()).toEqual(
      ["app", "appVersion", "entries", "entryCount", "exportedAt", "kind", "platform"].sort(),
    );
  });
});
