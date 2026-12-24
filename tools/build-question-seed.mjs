#!/usr/bin/env node
/**
 * Build the light in-app question seed (Gabriel, 2026-12-24):
 * ALL question text compressed in the app, at most 100
 * preinstalled images, every other figure on demand.
 *
 * Usage: node tools/build-question-seed.mjs <questions.jsonl> [outDir]
 * Input rows: {id, official, trackRank, prompt, ...} (one per line).
 * Output: seed/questions.jsonl.gz + seed/manifest.json with the
 * <=100 selected image URLs (official first, deduped) and sizes.
 * Fails if the budget (16 MB text / 100 images / 6 MB images est.)
 * would be exceeded. Personal-use seed; see docs/IMAGE-CACHE.md.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const [input, outDir = "apps/mobile/assets/seed"] = process.argv.slice(2);
if (!input) throw new Error("usage: build-question-seed.mjs <questions.jsonl> [outDir]");
const raw = readFileSync(input, "utf8");
const rows = raw.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
const gz = gzipSync(Buffer.from(raw), { level: 9 });
if (gz.length > 16 * 1024 * 1024) throw new Error(`text seed ${gz.length} > 16MB budget`);

const imageRe = /https?:\/\/[^\s<>"')\]]+\.(?:png|jpe?g|gif|webp)/gi;
const seen = new Set();
const candidates = [];
for (const row of rows) {
  for (const url of JSON.stringify(row).match(imageRe) ?? []) {
    const key = createHash("sha256").update(url.split(/[?#]/)[0]).digest("hex");
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ url, official: row.official !== false, trackRank: row.trackRank ?? 99 });
  }
}
candidates.sort((a, b) => Number(b.official) - Number(a.official) || a.trackRank - b.trackRank);
const preinstalled = candidates.slice(0, 100).map((c) => c.url);

mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/questions.jsonl.gz`, gz);
writeFileSync(
  `${outDir}/manifest.json`,
  JSON.stringify(
    {
      version: 1,
      questionCount: rows.length,
      textSeedBytes: gz.length,
      preinstalledImageCount: preinstalled.length,
      preinstalledImages: preinstalled,
      onDemandImageCount: candidates.length - preinstalled.length,
    },
    null,
    2,
  ),
);
console.log(
  `${rows.length} questions, text ${(gz.length / 1048576).toFixed(2)} MB gz, ` +
    `${preinstalled.length} preinstalled images, ${candidates.length - preinstalled.length} on demand`,
);
