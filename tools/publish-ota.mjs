#!/usr/bin/env node
/**
 * Publish an OTA patch into updates/ (Gabriel, 2026-12-30).
 *
 *   node tools/publish-ota.mjs [--message "..."] [--runtime <fp>]
 *   node tools/publish-ota.mjs --rollback [--runtime <fp>]
 *   node tools/publish-ota.mjs --no-update [--runtime <fp>]
 *
 * Exports the Android JS bundle, builds the Expo Updates
 * manifest with asset hashes/keys, signs the exact manifest
 * bytes RSA-SHA256 with the private key OUTSIDE the repo
 * (~/workspace/gostudy-signing/ota/private-key.pem, or
 * GOSTUDY_OTA_PRIVATE_KEY), and writes updates/<runtime>/android/
 * + updates/assets/. Pushing updates/ to GitHub is a separate
 * authorization, as always.
 *
 * Refuses when the native fingerprint changed vs --runtime:
 * that means native code changed and a new APK is required.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mobile = path.join(root, "apps/mobile");
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const message = argValue("--message") ?? "OTA patch";
const ASSET_BASE =
  process.env.GOSTUDY_OTA_ASSET_BASE ??
  "https://raw.githubusercontent.com/ImGxbs/goStudy/main/updates/assets";

function resolveRuntime() {
  const explicit = argValue("--runtime");
  const out = execFileSync(
    "node",
    [
      path.join(mobile, "node_modules/expo-updates/bin/cli.js"),
      "runtimeversion:resolve",
      "--platform",
      "android",
    ],
    { cwd: mobile, encoding: "utf8" },
  );
  const resolved = JSON.parse(out.trim().split("\n").at(-1)).runtimeVersion;
  if (explicit && explicit !== resolved) {
    console.error(
      `REFUSED: native fingerprint changed.\n  target runtime:  ${explicit}\n  current runtime: ${resolved}\nNative code changed — build a new APK instead of an OTA patch.`,
    );
    process.exit(2);
  }
  return resolved;
}

function privateKey() {
  const keyPath =
    process.env.GOSTUDY_OTA_PRIVATE_KEY ??
    path.join(os.homedir(), "workspace/gostudy-signing/ota/private-key.pem");
  if (!fs.existsSync(keyPath)) {
    console.error(`REFUSED: OTA private key not found at ${keyPath} (never commit it).`);
    process.exit(2);
  }
  return fs.readFileSync(keyPath, "utf8");
}

export function signStructured(body, keyPem) {
  const signature = crypto.sign("sha256", Buffer.from(body), keyPem).toString("base64");
  return `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"`;
}

export function assetEntry(filePath, contentType, fileExtension) {
  const bytes = fs.readFileSync(filePath);
  const key = crypto.createHash("md5").update(bytes).digest("hex");
  const hash = crypto.createHash("sha256").update(bytes).digest("base64url");
  return {
    entry: { hash, key, contentType, fileExtension, url: `${ASSET_BASE}/${key}` },
    bytes,
    key,
  };
}

function writeSigned(dir, name, body, keyPem) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.json`), body);
  fs.writeFileSync(path.join(dir, `${name}.sig`), signStructured(body, keyPem) + "\n");
}

function main() {
  const runtime = resolveRuntime();
  const keyPem = privateKey();
  const dir = path.join(root, "updates", runtime, "android");

  if (args.includes("--rollback")) {
    const body = JSON.stringify({
      type: "rollBackToEmbedded",
      parameters: { commitTime: new Date().toISOString() },
    });
    writeSigned(dir, "rollback", body, keyPem);
    for (const f of ["manifest.json", "manifest.sig"]) {
      fs.rmSync(path.join(dir, f), { force: true });
    }
    console.log(`Rollback directive written for runtime ${runtime}. Push updates/ to activate.`);
    return;
  }
  if (args.includes("--no-update")) {
    const body = JSON.stringify({ type: "noUpdateAvailable", parameters: {} });
    writeSigned(dir, "noupdate", body, keyPem);
    console.log(`Signed no-update directive written for runtime ${runtime}.`);
    return;
  }

  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "gostudy-ota-"));
  execFileSync("npx", ["expo", "export", "--platform", "android", "--output-dir", dist], {
    cwd: mobile,
    stdio: "inherit",
  });
  const metadata = JSON.parse(fs.readFileSync(path.join(dist, "metadata.json"), "utf8"));
  const fileMetadata = metadata.fileMetadata.android;
  const assetsDir = path.join(root, "updates/assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const collect = (relative, contentType) => {
    const ext = path.extname(relative) || null;
    const { entry, bytes, key } = assetEntry(path.join(dist, relative), contentType, ext);
    fs.writeFileSync(path.join(assetsDir, key), bytes);
    return entry;
  };
  const launchAsset = collect(fileMetadata.bundle, "application/javascript");
  const assets = (fileMetadata.assets ?? []).map((asset) =>
    collect(
      asset.path,
      asset.ext === "ttf" || asset.ext === "otf" ? "font/ttf" : "application/octet-stream",
    ),
  );
  const appConfig = JSON.parse(
    execFileSync("npx", ["expo", "config", "--type", "public", "--json"], {
      cwd: mobile,
      encoding: "utf8",
    }),
  );
  const manifest = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    runtimeVersion: runtime,
    launchAsset,
    assets,
    metadata: { message },
    extra: { expoClient: appConfig },
  };
  const body = JSON.stringify(manifest);
  writeSigned(dir, "manifest", body, keyPem);
  writeSigned(
    dir,
    "noupdate",
    JSON.stringify({ type: "noUpdateAvailable", parameters: {} }),
    keyPem,
  );
  for (const f of ["rollback.json", "rollback.sig"]) {
    fs.rmSync(path.join(dir, f), { force: true });
  }
  console.log(
    `OTA patch ${manifest.id} for runtime ${runtime}: ${assets.length} assets + bundle.\n` +
      `Written under updates/. Push updates/ (separate authorization) to publish.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
