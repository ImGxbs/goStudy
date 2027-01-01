#!/usr/bin/env node
/**
 * Build a content delta pack (Gabriel, 2026-12-27): new board
 * questions reach installed apps without a new APK.
 *
 * Usage:
 *   node tools/build-content-pack.mjs --init
 *   node tools/build-content-pack.mjs --rows rows.jsonl [--rows more.jsonl]
 *        [--tombstones ids.txt] [--boards boards.json]
 *        [--version N] [--min-app 1.3.1] [--replace]
 *
 * --boards carries board format metadata (expected slots,
 * duration, first number, board order, license attribution)
 * so a new board arrives whole without an app code branch.
 * --replace rebuilds the current version in place; only for a
 * pack that has not been published yet.
 *
 * Rows are seed tuples, one JSON array per line — the exact
 * format of apps/mobile/src/practice/question-seed/chunk-*.ts
 * (see docs/CONTENT-PACKS.md). The tool validates every row
 * against the decoder gates, dedupes against the embedded seed
 * and prior packs (a row whose externalId is also tombstoned is
 * a replacement), and writes:
 *   content/packs/<version>/chunk-<i>.txt   gzip+base64 tuples
 *   content/packs/<version>/past-exams.jsonl
 *   content/packs/<version>/counts.json
 *   content/packs/<version>/boards.json   (with --boards)
 *   content/manifest.json                   updated, hashes pinned
 *
 * After generating: run the past-exams gate + content-pack tests,
 * Gabriel tests, then push content/ (figures first, as always).
 * Installed apps pick the pack up on Wi-Fi; no build, no release.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = join(root, "content");
const manifestPath = join(contentDir, "manifest.json");
const seedDir = join(root, "apps/mobile/src/practice/question-seed");

const providers = ["expanded-bank", "mmmlu", "oab", "poscomp", "official-archive"];
const subjectNames = new Set([
  "matematica",
  "matematica-ef",
  "raciocinio-logico",
  "fisica",
  "quimica",
  "biologia",
  "ciencias",
  "ciencias-ef",
  "portugues",
  "portugues-ef",
  "literatura",
  "historia",
  "historia-ef",
  "geografia",
  "geografia-ef",
  "filosofia",
  "sociologia",
  "ingles",
  "ingles-ef",
  "espanhol",
  "frances",
  "artes",
  "informatica",
  "administracao",
  "economia",
  "contabilidade",
  "direito-constitucional",
  "direito-administrativo",
  "direito-penal",
  "direito-civil",
  "etica-profissional",
  "direito-processual-civil",
  "direito-processual-penal",
  "direito-do-trabalho",
  "direito-empresarial",
  "direito-tributario-financeiro",
  "direitos-especiais",
  "filosofia-do-direito",
  "area-linguagens",
  "area-ciencias-humanas",
  "area-ciencias-natureza",
  "area-matematica",
  "area-unb-humanidades",
  "area-unb-natureza-matematica",
]);

function normalizeSearchText(value) {
  return value
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
function fnv1a(value, seed) {
  let hash = seed >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
function countKey(value) {
  const first = fnv1a(value, 0x811c9dc5).padStart(7, "0");
  const second = (Number.parseInt(fnv1a(value, 0x01000193), 36) & 0xfff)
    .toString(36)
    .padStart(3, "0");
  return first + second;
}
function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Mirror of tupleToCandidate gates (question-seed-logic.ts). */
function validSeedTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length < 17) return false;
  if (!providers[tuple[0]]) return false;
  if (typeof tuple[1] !== "string" || !tuple[1].trim()) return false;
  if (tuple[2] !== 0 && tuple[2] !== 1) return false;
  if (typeof tuple[3] !== "string" || !tuple[3].trim() || tuple[3].length > 10_000) return false;
  if (![0, 1, 2].includes(tuple[4])) return false;
  // License indices mirror SEED_LICENSES (append-only). Index
  // 12 (CEFET-MG, 2026-12-30) only decodes in builds after
  // 0.4: a pack targeting installed 0.4 must keep license
  // <= 11 or the app rejects the whole pack (decoded rows
  // !== declared rows); use 12 only with a minAppVersion
  // naming a build that registers it.
  if (!Number.isInteger(tuple[7]) || tuple[7] < 0 || tuple[7] > 12) return false;
  if (tuple[19] !== undefined && tuple[19] !== null && tuple[19] !== "annulled") return false;
  const annulled = tuple[19] === "annulled";
  if (tuple[2] === 0) {
    if (!Array.isArray(tuple[5]) || tuple[5].length < 3) return false;
    const options = tuple[5].slice(0, -1);
    const correctIndex = tuple[5].at(-1);
    if (
      options.length < 2 ||
      options.length > 10 ||
      options.some((o) => typeof o !== "string" || !o.trim() || o.trim().length > 2000) ||
      (annulled
        ? correctIndex !== null
        : !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
    )
      return false;
    const also = tuple[20] ?? [];
    if (
      annulled
        ? also.length > 0
        : !Array.isArray(also) ||
          new Set(also).size !== also.length ||
          also.some(
            (i) => !Number.isInteger(i) || i < 0 || i >= options.length || i === correctIndex,
          )
    )
      return false;
  } else if (annulled || typeof tuple[5] !== "boolean") return false;
  if (!subjectNames.has(tuple[11])) return false;
  if (tuple[15] !== null && !subjectNames.has(tuple[15])) return false;
  if (tuple[18] != null && tuple[18] !== "area-only") return false;
  if (tuple[10] !== null && (!Number.isInteger(tuple[10]) || tuple[10] < 1900 || tuple[10] > 2100))
    return false;
  return true;
}

function hasPastExamRef(externalId) {
  if (!/^(expanded|official):/.test(externalId)) return false;
  const match = externalId.match(/^(.*)-q0*(\d+)([a-z])?(?:-|$)/i);
  if (!match) return false;
  const number = Number(match[2]);
  return Number.isInteger(number) && number >= 1 && number <= 300;
}

/** Reuse the counts tool's merged-question mirror verbatim. */
function loadIsMergedQuestion() {
  const source = readFileSync(join(root, "tools/build-question-seed-counts.mjs"), "utf8");
  const start = source.indexOf("function isMergedQuestion");
  const end = source.indexOf("/** Mirror of parsePastExamRef", start);
  if (start < 0 || end < 0) throw new Error("isMergedQuestion not found in counts tool");
  return new Function(`${source.slice(start, end)}; return isMergedQuestion;`)();
}
const isMergedQuestion = loadIsMergedQuestion();

function bancaCodeByNome() {
  const source = readFileSync(join(root, "packages/discovery/src/expanded-bank.ts"), "utf8");
  const start = source.indexOf("export const EXPANDED_BANCAS");
  const end = source.indexOf("const BANCA_BY_CODE", start);
  const map = new Map();
  for (const match of source
    .slice(start, end)
    .matchAll(/code:\s*"([^"]+)",\s*nome:\s*"([^"]+)"/g)) {
    map.set(match[2], match[1]);
  }
  return map;
}
const bancaCodes = bancaCodeByNome();

function tierOf(tuple) {
  const providerId = providers[tuple[0]];
  return providerId === "expanded-bank" || providerId === "official-archive"
    ? "official"
    : "unofficial";
}

function bucketOf(tuple) {
  const materias =
    tuple[17] && subjectNames.has(tuple[17]) && tuple[17] !== tuple[11]
      ? [tuple[11], tuple[17]]
      : [tuple[11]];
  return {
    tier: tierOf(tuple),
    type: tuple[2] === 0 ? "multiple_choice" : "true_false",
    banca: tuple[9] ? (bancaCodes.get(tuple[9]) ?? null) : null,
    materias,
    catalogSubjectId: tuple[15],
  };
}
function encodeBucket(bucket, count) {
  return [
    bucket.tier === "official" ? "0" : "1",
    bucket.type === "multiple_choice" ? "0" : "1",
    bucket.banca ?? "",
    bucket.materias.join("+"),
    bucket.catalogSubjectId ?? "",
    count,
  ].join(",");
}

function decodeChunkText(text) {
  return gunzipSync(Buffer.from(text.trim(), "base64")).toString("utf8");
}

/** All currently shipped rows: embedded seed + prior packs. */
function loadExistingRows(manifest) {
  const byId = new Map();
  const promptHashes = new Set();
  const add = (tuple) => {
    if (!validSeedTuple(tuple)) return;
    byId.set(tuple[1], tuple);
    promptHashes.add(countKey(normalizeSearchText(tuple[3])));
  };
  for (const name of readdirSync(seedDir).sort()) {
    if (!/^chunk-\d+\.ts$/.test(name)) continue;
    const match = readFileSync(join(seedDir, name), "utf8").match(/"([A-Za-z0-9+/=]+)"/);
    if (!match) throw new Error(`${name}: base64 payload not found`);
    for (const line of decodeChunkText(match[1]).split("\n")) {
      if (line) add(JSON.parse(line));
    }
  }
  const embeddedTotal = byId.size;
  for (const pack of manifest.packs) {
    for (const tombstone of pack.tombstones) byId.delete(tombstone.externalId);
    for (const chunk of pack.chunks) {
      const text = readFileSync(join(contentDir, chunk.path), "utf8");
      for (const line of decodeChunkText(text).split("\n")) {
        if (line) add(JSON.parse(line));
      }
    }
  }
  return { byId, promptHashes, embeddedTotal };
}

function readManifest() {
  if (!existsSync(manifestPath)) return null;
  return JSON.parse(readFileSync(manifestPath, "utf8"));
}

function writeManifest(manifest) {
  mkdirSync(contentDir, { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Mirror of parseContentPackBoards (content-pack-logic.ts). */
function validBoards(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (!Array.isArray(value.boards) || value.boards.length === 0 || value.boards.length > 200)
    return false;
  const seen = new Set();
  for (const entry of value.boards) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const {
      bancaNome,
      groupKey,
      yearFrom,
      yearTo,
      expected,
      durationMinutes,
      firstNumber,
      boardOrder,
      licenseAttribution,
      level,
    } = entry;
    if (typeof bancaNome !== "string" || !bancaNome.trim() || bancaNome.length > 80) return false;
    if (groupKey != null && (typeof groupKey !== "string" || !/^[a-z0-9-]+$/.test(groupKey)))
      return false;
    for (const year of [yearFrom, yearTo]) {
      if (year != null && (!Number.isInteger(year) || year < 1900 || year > 2100)) return false;
    }
    if (yearFrom != null && yearTo != null && yearFrom > yearTo) return false;
    if (!Number.isInteger(expected) || expected < 1 || expected > 300) return false;
    if (
      durationMinutes !== null &&
      (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440)
    )
      return false;
    if (!Number.isInteger(firstNumber) || firstNumber < 1 || firstNumber > 300) return false;
    if (boardOrder != null && (!Number.isInteger(boardOrder) || boardOrder < 0)) return false;
    if (
      licenseAttribution != null &&
      (typeof licenseAttribution !== "string" || licenseAttribution.length > 300)
    )
      return false;
    if (level != null && (typeof level !== "string" || !level.trim() || level.length > 40))
      return false;
    const key = `${bancaNome}|${groupKey ?? ""}|${yearFrom ?? ""}|${yearTo ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

const args = process.argv.slice(2);
const optionValues = (name) =>
  args.flatMap((arg, index) => (arg === name && args[index + 1] ? [args[index + 1]] : []));
const option = (name) => optionValues(name).at(-1) ?? null;

if (args.includes("--init")) {
  if (readManifest()) throw new Error("content/manifest.json already exists");
  const { embeddedTotal } = loadExistingRows({ packs: [] });
  writeManifest({
    schemaVersion: 1,
    version: 0,
    generatedAt: new Date().toISOString(),
    totalQuestions: embeddedTotal,
    minAppVersion: option("--min-app") ?? "1.3.1",
    packs: [],
  });
  console.log(`manifest initialized: version 0, ${embeddedTotal} embedded questions`);
  process.exit(0);
}

const manifest = readManifest();
if (!manifest) throw new Error("content/manifest.json missing — run with --init first");
const rowFiles = optionValues("--rows");
if (rowFiles.length === 0) throw new Error("--rows <tuples.jsonl> is required");
const replace = args.includes("--replace");
const version = Number(option("--version") ?? manifest.version + 1);
if (
  !Number.isInteger(version) ||
  version < 1 ||
  (replace ? version !== manifest.version : version <= manifest.version)
) {
  throw new Error(
    replace
      ? `--replace rebuilds current version ${manifest.version} (unpublished packs only)`
      : `--version must be > current ${manifest.version}`,
  );
}
// Rebuilding an unpublished pack: existing-row checks and the
// bank total start from the manifest without that pack.
const basePacks = replace
  ? manifest.packs.filter((pack) => pack.version !== version)
  : manifest.packs;
const replacedPack = replace ? manifest.packs.find((pack) => pack.version === version) : null;
const baseTotal = replacedPack
  ? manifest.totalQuestions - replacedPack.rows + replacedPack.tombstones.length
  : manifest.totalQuestions;

const tombstoneIds = optionValues("--tombstones").flatMap((path) =>
  readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean),
);
const tombstoneSet = new Set(tombstoneIds);

const rows = [];
for (const path of rowFiles) {
  for (const [index, line] of readFileSync(path, "utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    const tuple = JSON.parse(line);
    if (!validSeedTuple(tuple)) throw new Error(`${path}:${index + 1}: invalid seed tuple`);
    rows.push(tuple);
  }
}
if (rows.length === 0 && tombstoneIds.length === 0) throw new Error("nothing to pack");

const boardsPath = option("--boards");
let boardsData = null;
if (boardsPath) {
  boardsData = JSON.parse(readFileSync(boardsPath, "utf8"));
  if (!validBoards(boardsData)) throw new Error(`${boardsPath}: invalid board metadata`);
  const rowBancas = new Set(rows.map((tuple) => tuple[9]).filter(Boolean));
  for (const entry of boardsData.boards) {
    if (!rowBancas.has(entry.bancaNome)) {
      throw new Error(`${boardsPath}: board ${entry.bancaNome} has no rows in this pack`);
    }
  }
}

const existing = loadExistingRows({ packs: basePacks });
const seenIds = new Set();
for (const tuple of rows) {
  if (seenIds.has(tuple[1])) throw new Error(`duplicate externalId in pack: ${tuple[1]}`);
  seenIds.add(tuple[1]);
  if (existing.byId.has(tuple[1]) && !tombstoneSet.has(tuple[1])) {
    throw new Error(`already shipped (tombstone it to replace): ${tuple[1]}`);
  }
  const promptHash = countKey(normalizeSearchText(tuple[3]));
  if (
    existing.promptHashes.has(promptHash) &&
    !tombstoneSet.has(tuple[1]) &&
    ![...tombstoneSet].some((id) => {
      const old = existing.byId.get(id);
      return old && countKey(normalizeSearchText(old[3])) === promptHash;
    })
  ) {
    throw new Error(`prompt already shipped under another id: ${tuple[1]}`);
  }
}

const tombstones = tombstoneIds.map((externalId) => {
  const old = existing.byId.get(externalId);
  if (!old) throw new Error(`tombstone target not shipped: ${externalId}`);
  return {
    externalId,
    promptHash: countKey(normalizeSearchText(old[3])),
    bucket: old[19] === "annulled" ? null : encodeBucket(bucketOf(old), 1),
  };
});

// Chunks of ~2000 rows, gzip+base64 exactly like embedded chunks.
const packDir = join(contentDir, "packs", String(version));
mkdirSync(packDir, { recursive: true });
const chunkFiles = [];
const ROWS_PER_CHUNK = 2000;
for (let start = 0, index = 0; start < rows.length; start += ROWS_PER_CHUNK, index += 1) {
  const slice = rows.slice(start, start + ROWS_PER_CHUNK);
  const text = gzipSync(
    Buffer.from(slice.map((tuple) => JSON.stringify(tuple)).join("\n"), "utf8"),
  ).toString("base64");
  const name = `chunk-${index}.txt`;
  writeFileSync(join(packDir, name), text);
  chunkFiles.push({ path: `packs/${version}/${name}`, sha256: sha256(text), bytes: text.length });
}
if (chunkFiles.length === 0) {
  // Tombstone-only pack still needs one (empty) chunk file.
  const text = gzipSync(Buffer.from("", "utf8")).toString("base64");
  writeFileSync(join(packDir, "chunk-0.txt"), text);
  chunkFiles.push({
    path: `packs/${version}/chunk-0.txt`,
    sha256: sha256(text),
    bytes: text.length,
  });
}

// Past-exam delta index.
const pastExamLines = [];
rows.forEach((tuple, rowIndex) => {
  if (
    tierOf(tuple) === "official" &&
    tuple[9] &&
    hasPastExamRef(tuple[1]) &&
    !isMergedQuestion(tuple[3], tuple[2] === 0 ? tuple[5].slice(0, -1) : undefined)
  ) {
    pastExamLines.push(
      JSON.stringify({
        externalId: tuple[1],
        chunkIndex: Math.floor(rowIndex / ROWS_PER_CHUNK),
        bancaNome: tuple[9],
        year: tuple[10] ?? null,
        sourceUrl: tuple[8] ?? null,
        annulled: tuple[19] === "annulled",
      }),
    );
  }
});
if (boardsData) {
  // Every past-exam group in the pack that matches a format
  // must fit inside it; overflow means metadata or rows lie.
  const groupCounts = new Map();
  for (const line of pastExamLines) {
    const slot = JSON.parse(line);
    const groupKey = slot.externalId
      .replace(/^(expanded|official):/, "")
      .replace(/-q0*\d+[a-z]?(?:-.*)?$/i, "");
    const key = `${slot.bancaNome}|${groupKey}|${slot.year}`;
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of groupCounts) {
    const [bancaNome, groupKey, yearText] = key.split("|");
    const year = Number(yearText) || null;
    const matches = boardsData.boards.filter(
      (entry) =>
        entry.bancaNome === bancaNome &&
        (entry.groupKey
          ? entry.groupKey === groupKey
          : (entry.yearFrom == null || (year !== null && year >= entry.yearFrom)) &&
            (entry.yearTo == null || (year !== null && year <= entry.yearTo))),
    );
    const format = matches.sort(
      (a, b) => Number(Boolean(b.groupKey)) - Number(Boolean(a.groupKey)),
    )[0];
    if (format && count > format.expected) {
      throw new Error(
        `board metadata: ${groupKey} has ${count} slots > expected ${format.expected}`,
      );
    }
  }
}
let pastExamsIndex = null;
if (pastExamLines.length > 0) {
  const text = `${pastExamLines.join("\n")}\n`;
  writeFileSync(join(packDir, "past-exams.jsonl"), text);
  pastExamsIndex = {
    path: `packs/${version}/past-exams.jsonl`,
    sha256: sha256(text),
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

// Count-bucket delta (same encoding as question-seed-counts).
const buckets = [];
const bucketIndexByKey = new Map();
const externalEntries = [];
const promptEntries = [];
const rowBucketIndexes = [];
let countableRows = 0;
for (const tuple of rows) {
  if (tuple[19] === "annulled") continue;
  const bucket = bucketOf(tuple);
  const key = [
    bucket.tier,
    bucket.type,
    bucket.banca ?? "",
    bucket.materias.join(","),
    bucket.catalogSubjectId ?? "",
  ].join("|");
  let bucketIndex = bucketIndexByKey.get(key);
  if (bucketIndex === undefined) {
    bucketIndex = buckets.length;
    bucketIndexByKey.set(key, bucketIndex);
    buckets.push({ ...bucket, count: 0 });
  }
  buckets[bucketIndex].count += 1;
  externalEntries.push([countKey(tuple[1]), countableRows]);
  promptEntries.push([countKey(normalizeSearchText(tuple[3])), countableRows]);
  rowBucketIndexes.push(bucketIndex);
  countableRows += 1;
}
const encodeIndex = (entries) =>
  entries
    .sort(([aKey, aRow], [bKey, bRow]) => (aKey < bKey ? -1 : aKey > bKey ? 1 : aRow - bRow))
    .map(([key, row]) => key + row.toString(36).padStart(3, "0"))
    .join("");
const countsText = JSON.stringify({
  buckets: buckets.map((bucket) => encodeBucket(bucket, bucket.count)).join(";"),
  rowBuckets: rowBucketIndexes.map((index) => index.toString(36).padStart(2, "0")).join(""),
  externalIndex: encodeIndex(externalEntries),
  promptIndex: encodeIndex(promptEntries),
});
writeFileSync(join(packDir, "counts.json"), countsText);
const counts = {
  path: `packs/${version}/counts.json`,
  sha256: sha256(countsText),
  bytes: Buffer.byteLength(countsText, "utf8"),
};

let boards = null;
if (boardsData) {
  const text = `${JSON.stringify(boardsData, null, 2)}\n`;
  writeFileSync(join(packDir, "boards.json"), text);
  boards = {
    path: `packs/${version}/boards.json`,
    sha256: sha256(text),
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

const replaced = rows.filter((tuple) => existing.byId.has(tuple[1])).length;
// Replacements net out: the tombstone subtracts the old row,
// the new row adds back. Net change is rows - tombstones.
const totalQuestions = baseTotal - tombstones.length + rows.length;
const pack = {
  version,
  rows: rows.length,
  countableRows,
  chunks: chunkFiles,
  pastExamsIndex,
  counts,
  boards,
  tombstones,
};
writeManifest({
  schemaVersion: 1,
  version,
  generatedAt: new Date().toISOString(),
  totalQuestions,
  minAppVersion: option("--min-app") ?? manifest.minAppVersion ?? "1.3.1",
  packs: [...basePacks, pack],
});
console.log(
  `pack v${version}: ${rows.length} rows (${countableRows} countable, ${replaced} replacements, ` +
    `${tombstones.length} tombstones, ${pastExamLines.length} past-exam slots) -> total ${totalQuestions}`,
);
