#!/usr/bin/env node
/**
 * Hosted-figure gate (Gabriel, CEFET-MG figure fix 2026-12-31).
 *
 * Every goStudy-hosted figure reference — seed rows use
 * `main/<sha>.webp`, content-pack rows use
 * `main/figures/<sha>.webp` — must resolve offline to a file that
 * will actually be there when the app downloads it:
 *
 *   1. a non-empty base64-text copy
 *      `<hosting>/figures/<sha>.webp.b64.txt` (the fallback
 *      hostedFigureB64Urls points at), or
 *   2. an embedded/root asset `figures/<sha>.webp` in this repo
 *      (or `apps/mobile/assets/**\/<sha>.webp`).
 *
 * Sources checked, always the latest of each:
 *   - embedded seed: apps/mobile/src/practice/question-seed/chunk-*.ts
 *   - latest content pack in content/manifest.json (its chunks)
 *   - latest rows file: tools/*\/rows-v<N>.jsonl with the highest N
 *     (today tools/cefetmg-complete-2026-12-30/rows-v3.jsonl);
 *     override with one or more --rows <path>.
 *
 * Offline and deterministic: no network, sorted output, exit 1
 * listing every unresolved sha (capped at 50 lines). Non-hosted
 * external image URLs are counted and reported but do not fail
 * the gate — they were never hosted figures (legacy banca/clipart
 * links); hosting them is a separate rescue front.
 *
 * Run (from the repo root):
 *   node tools/hosted-figure-gate.mjs
 *   node tools/hosted-figure-gate.mjs --hosting ~/workspace/gostudy-figures-hosting
 *   GOSTUDY_FIGURES_HOSTING=<dir> node tools/hosted-figure-gate.mjs
 *
 * The hosting dir defaults to ~/workspace/gostudy-figures-hosting
 * (the local mirror of the repo's figures/ b64 copies). If it is
 * missing the gate fails rather than passing unverified.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
let hostingDir =
  process.env.GOSTUDY_FIGURES_HOSTING ?? join(homedir(), "workspace", "gostudy-figures-hosting");
const rowsOverride = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--hosting" && args[i + 1]) hostingDir = args[(i += 1)];
  else if (args[i] === "--rows" && args[i + 1]) rowsOverride.push(args[(i += 1)]);
  else if (args[i] === "--help" || args[i] === "-h") {
    console.log("Usage: node tools/hosted-figure-gate.mjs [--hosting <dir>] [--rows <path> ...]");
    process.exit(0);
  } else {
    console.error(`hosted-figure-gate: unknown argument ${args[i]}`);
    process.exit(2);
  }
}
if (hostingDir.startsWith("~/")) hostingDir = join(homedir(), hostingDir.slice(2));

const HOSTED_REF =
  /https:\/\/raw\.githubusercontent\.com\/ImGxbs\/goStudy\/main\/(?:figures\/)?([0-9a-f]{64})\.webp\b/gi;
const EXTERNAL_IMAGE_REF =
  /https?:\/\/[^\s"'\)\]<>]+\.(?:png|jpe?g|gif|webp|bmp|svg)(?:\?[^\s"'\)\]<>]*)?/gi;

function decodeGzipBase64(text) {
  return gunzipSync(Buffer.from(text.replace(/\s+/g, ""), "base64")).toString("utf8");
}

/** Figure refs in one decoded text: hosted shas + external count. */
function extractRefs(text) {
  const hosted = [];
  for (const match of text.matchAll(HOSTED_REF)) hosted.push(match[1].toLowerCase());
  let external = 0;
  for (const match of text.matchAll(EXTERNAL_IMAGE_REF)) {
    if (!/raw\.githubusercontent\.com\/ImGxbs\/goStudy\//i.test(match[0])) external += 1;
  }
  return { hosted, external };
}

function seedSource() {
  const dir = join(root, "apps/mobile/src/practice/question-seed");
  const files = readdirSync(dir)
    .filter((name) => /^chunk-\d+\.ts$/.test(name))
    .sort((a, b) => Number(a.slice(6, -3)) - Number(b.slice(6, -3)));
  let text = "";
  for (const file of files) {
    const b64 = [...readFileSync(join(dir, file), "utf8").matchAll(/"([A-Za-z0-9+/=]+)"/g)]
      .map((match) => match[1])
      .join("");
    text += decodeGzipBase64(b64);
  }
  return { label: `seed (${files.length} chunks)`, text };
}

function latestPackSource() {
  const manifest = JSON.parse(readFileSync(join(root, "content/manifest.json"), "utf8"));
  const pack = [...manifest.packs].sort((a, b) => b.version - a.version)[0];
  if (!pack) return null;
  let text = "";
  for (const chunk of pack.chunks) {
    text += decodeGzipBase64(readFileSync(join(root, "content", chunk.path), "utf8"));
  }
  return { label: `content pack v${pack.version} (${pack.chunks.length} chunk(s))`, text };
}

function latestRowsSource() {
  if (rowsOverride.length > 0) {
    return rowsOverride.map((path) => ({
      label: `rows ${relative(root, resolve(root, path))}`,
      text: readFileSync(resolve(root, path), "utf8"),
    }));
  }
  const candidates = [];
  for (const entry of readdirSync(join(root, "tools"), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of readdirSync(join(root, "tools", entry.name))) {
      const match = /^rows-v(\d+)\.jsonl$/.exec(name);
      if (match)
        candidates.push({ version: Number(match[1]), path: join("tools", entry.name, name) });
    }
  }
  candidates.sort((a, b) => b.version - a.version || a.path.localeCompare(b.path));
  if (candidates.length === 0) return [];
  const latest = candidates[0];
  return [
    { label: `latest rows ${latest.path}`, text: readFileSync(join(root, latest.path), "utf8") },
  ];
}

/** Shas with a non-empty b64 copy in the hosting mirror. */
function hostedB64Shas() {
  const dir = join(hostingDir, "figures");
  if (!existsSync(dir)) return null;
  const shas = new Set();
  for (const name of readdirSync(dir)) {
    const match = /^([0-9a-f]{64})\.webp\.b64\.txt$/i.exec(name);
    if (match && statSync(join(dir, name)).size > 0) shas.add(match[1].toLowerCase());
  }
  return shas;
}

/** Shas present as a binary asset in the repo (root figures/ or app assets). */
function embeddedShas() {
  const shas = new Set();
  const scan = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) scan(join(dir, entry.name));
      else {
        const match = /^([0-9a-f]{64})\.webp$/i.exec(entry.name);
        if (match && statSync(join(dir, entry.name)).size > 0) shas.add(match[1].toLowerCase());
      }
    }
  };
  scan(join(root, "figures"));
  scan(join(root, "apps/mobile/assets"));
  return shas;
}

const b64Shas = hostedB64Shas();
const embedded = embeddedShas();
const sources = [seedSource(), latestPackSource(), ...latestRowsSource()].filter(Boolean);

let failed = false;
if (b64Shas === null) {
  failed = true;
  console.error(
    `hosted-figure-gate: hosting figures dir not found: ${join(hostingDir, "figures")}\n` +
      "  Pass --hosting <dir> or set GOSTUDY_FIGURES_HOSTING; refusing to pass unverified.",
  );
}

const union = new Set();
for (const source of sources) {
  const { hosted, external } = extractRefs(source.text);
  const unique = new Set(hosted);
  for (const sha of unique) union.add(sha);
  const viaB64 = [...unique].filter((sha) => b64Shas?.has(sha)).length;
  const viaEmbeddedOnly = [...unique].filter(
    (sha) => !b64Shas?.has(sha) && embedded.has(sha),
  ).length;
  const unresolved = [...unique].filter((sha) => !b64Shas?.has(sha) && !embedded.has(sha)).sort();
  console.log(
    `${source.label}: ${hosted.length} hosted refs, ${unique.size} unique, ` +
      `${viaB64} via b64, ${viaEmbeddedOnly} via embedded only, ` +
      `${unresolved.length} unresolved, ${external} external image refs (not gated)`,
  );
  if (unresolved.length > 0) {
    failed = true;
    for (const sha of unresolved.slice(0, 50)) console.error(`  unresolved ${sha}.webp`);
    if (unresolved.length > 50) console.error(`  ... and ${unresolved.length - 50} more`);
  }
}

const unionUnresolved = [...union].filter((sha) => !b64Shas?.has(sha) && !embedded.has(sha)).length;
console.log(
  `union: ${union.size} unique hosted figures, ${unionUnresolved} unresolved ` +
    `(hosting b64 files: ${b64Shas?.size ?? "missing"}, embedded assets: ${embedded.size})`,
);
console.log(failed ? "hosted-figure-gate: FAIL" : "hosted-figure-gate: OK");
process.exit(failed ? 1 : 0);
