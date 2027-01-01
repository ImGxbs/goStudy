/**
 * OTA bootstrap guard (2027-01-01): APK 0.4.1 shipped with
 * expo.modules.updates.ENABLED=false and no UPDATE_URL /
 * RUNTIME_VERSION / code-signing meta-data because
 * `expo prebuild` was never re-run after expo-updates entered
 * app.json — every OTA patch was undeliverable while the JS
 * blamed Expo Go. This test fails whenever the generated
 * AndroidManifest/strings drift from app.json again.
 * Fix drift with `npx expo prebuild --platform android`,
 * never by editing the manifest by hand.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(relative: string): string {
  return readFileSync(path.join(mobileRoot, relative), "utf8");
}

const appJson = JSON.parse(read("app.json")) as {
  expo: {
    runtimeVersion?: { policy?: string } | string;
    updates?: {
      url?: string;
      enabled?: boolean;
      checkAutomatically?: string;
      fallbackToCacheTimeout?: number;
      codeSigningCertificate?: string;
      codeSigningMetadata?: Record<string, string>;
    };
  };
};
const updates = appJson.expo.updates ?? {};
const manifest = read("android/app/src/main/AndroidManifest.xml");
const strings = read("android/app/src/main/res/values/strings.xml");

function metaData(name: string): string | null {
  const match = manifest.match(
    new RegExp(`android:name="${name.replace(/\./g, "\\.")}"\\s+android:value="([^"]*)"`),
  );
  return match?.[1] !== undefined ? decodeXml(match[1]) : null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&#xD;/g, "\r")
    .replace(/&#xA;/g, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

const CHECK_ON_LAUNCH: Record<string, string> = {
  NEVER: "NEVER",
  ON_LOAD: "ALWAYS",
  WIFI_ONLY: "WIFI_ONLY",
  ON_ERROR_RECOVERY: "ERROR_RECOVERY_ONLY",
};

describe("OTA native config matches app.json (prebuild sync)", () => {
  it("ENABLED mirrors updates.enabled", () => {
    expect(metaData("expo.modules.updates.ENABLED")).toBe(String(updates.enabled ?? true));
  });

  it("check-on-launch mirrors checkAutomatically (NEVER: JS owns policy)", () => {
    expect(metaData("expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH")).toBe(
      CHECK_ON_LAUNCH[updates.checkAutomatically ?? "ON_LOAD"],
    );
  });

  it("launch wait mirrors fallbackToCacheTimeout", () => {
    expect(metaData("expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS")).toBe(
      String(updates.fallbackToCacheTimeout ?? 0),
    );
  });

  it("update URL mirrors updates.url", () => {
    expect(metaData("expo.modules.updates.EXPO_UPDATE_URL")).toBe(updates.url ?? null);
  });

  it("runtime version is wired to the fingerprint string resource", () => {
    expect(metaData("expo.modules.updates.EXPO_RUNTIME_VERSION")).toBe(
      "@string/expo_runtime_version",
    );
    const runtime = appJson.expo.runtimeVersion;
    const expected =
      typeof runtime === "object" && runtime?.policy === "fingerprint"
        ? "file:fingerprint"
        : runtime;
    expect(strings).toContain(
      `<string name="expo_runtime_version" translatable="false">${expected}</string>`,
    );
  });

  it("code-signing certificate and metadata mirror app.json", () => {
    const certPath = (updates.codeSigningCertificate ?? "").replace(/^\.\//, "");
    const cert = read(certPath).replace(/\r\n/g, "\n").trim();
    expect(
      (metaData("expo.modules.updates.CODE_SIGNING_CERTIFICATE") ?? "")
        .replace(/\r\n/g, "\n")
        .trim(),
    ).toBe(cert);
    expect(JSON.parse(metaData("expo.modules.updates.CODE_SIGNING_METADATA") ?? "null")).toEqual(
      updates.codeSigningMetadata,
    );
  });
});
