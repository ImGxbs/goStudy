#!/usr/bin/env node
/**
 * Build the precomputed Praticar seed-count index.
 *
 * The Praticar hub used to decode all embedded seed questions just
 * to display setup counts. This generated index carries only the
 * aggregate buckets plus compact duplicate keys, so counts can be
 * adjusted for locally saved copies without decoding the bank.
 * Full seed decode is reserved for bank/session work and warmup.
 *
 * Run after every seed chunk change:
 *   node tools/build-question-seed-counts.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedDir = join(root, "apps/mobile/src/practice/question-seed");
const outPath = join(root, "apps/mobile/src/practice/question-seed-counts.ts");
const expandedBankPath = join(root, "packages/discovery/src/expanded-bank.ts");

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
  // Idea 8 grouped OAB (seed-only) + restricted area-only slugs.
  // Area slugs match no catalog materia, so restricted rows never
  // inflate Fixação/subject/track setup counts.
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

function bancaCodeByNome() {
  const source = readFileSync(expandedBankPath, "utf8");
  const start = source.indexOf("export const EXPANDED_BANCAS");
  const end = source.indexOf("const BANCA_BY_CODE", start);
  if (start < 0 || end < 0) throw new Error("EXPANDED_BANCAS not found");
  const block = source.slice(start, end);
  const map = new Map();
  for (const match of block.matchAll(/code:\s*"([^"]+)",\s*nome:\s*"([^"]+)"/g)) {
    map.set(match[2], match[1]);
  }
  if (map.size === 0) throw new Error("No bancas parsed");
  return map;
}

function normalizeSearchText(value) {
  // Mirror @study-platform/core normalizeSearchText exactly:
  // emphasis HTML tags (<u>/<b>/<i>) must not tokenize as words,
  // or prompt duplicate keys diverge from the runtime.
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

function validTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length < 17) return false;
  if (!providers[tuple[0]]) return false;
  if (typeof tuple[1] !== "string" || !tuple[1].trim()) return false;
  if (tuple[2] !== 0 && tuple[2] !== 1) return false;
  if (typeof tuple[3] !== "string" || !tuple[3].trim() || tuple[3].length > 10_000) return false;
  if (![0, 1, 2].includes(tuple[4])) return false;
  if (![0, 1, 2, 3, 4, 5, 6, 7].includes(tuple[7])) return false;
  if (tuple[2] === 0) {
    if (!Array.isArray(tuple[5]) || tuple[5].length < 3) return false;
    const options = tuple[5].slice(0, -1);
    const correctIndex = tuple[5].at(-1);
    if (
      options.length < 2 ||
      options.length > 10 ||
      options.some((option) => typeof option !== "string" || !option.trim()) ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= options.length
    ) {
      return false;
    }
  } else if (typeof tuple[5] !== "boolean") {
    return false;
  }
  if (!subjectNames.has(tuple[11])) return false;
  if (tuple[15] !== null && !subjectNames.has(tuple[15])) return false;
  if (tuple[18] != null && tuple[18] !== "area-only") return false;
  // Annulled past-exam slots (field 20, null correctIndex) are
  // not practice-countable: they live only in their booklet, so
  // setup counts must never promise them. (The correctIndex
  // check above already rejects them; this keeps it explicit
  // and rejects a flagged row carrying a key too.)
  if (tuple[19] != null) return false;
  if (
    tuple[10] !== null &&
    (!Number.isInteger(tuple[10]) || tuple[10] < 1900 || tuple[10] > 2100)
  ) {
    return false;
  }
  return true;
}

const bancaCodes = bancaCodeByNome();
const buckets = [];
const bucketIndexByKey = new Map();
const externalEntries = [];
const promptEntries = [];
const rowBucketIndexes = [];
let total = 0;

for (let chunkIndex = 0; chunkIndex < 14; chunkIndex++) {
  const source = readFileSync(join(seedDir, `chunk-${chunkIndex}.ts`), "utf8");
  const match = source.match(/"([A-Za-z0-9+/=]+)"/);
  if (!match) throw new Error(`chunk-${chunkIndex}: base64 payload not found`);
  const raw = gunzipSync(Buffer.from(match[1], "base64")).toString("utf8");
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const tuple = JSON.parse(line);
    if (!validTuple(tuple)) continue;
    const providerId = providers[tuple[0]];
    const tier =
      providerId === "expanded-bank" || providerId === "official-archive"
        ? "official"
        : "unofficial";
    const type = tuple[2] === 0 ? "multiple_choice" : "true_false";
    const banca = tuple[9] ? (bancaCodes.get(tuple[9]) ?? null) : null;
    const materias =
      tuple[17] && subjectNames.has(tuple[17]) && tuple[17] !== tuple[11]
        ? [tuple[11], tuple[17]]
        : [tuple[11]];
    const catalogSubjectId = tuple[15];
    const bucketKey = [tier, type, banca ?? "", materias.join(","), catalogSubjectId ?? ""].join(
      "|",
    );
    let bucketIndex = bucketIndexByKey.get(bucketKey);
    if (bucketIndex === undefined) {
      bucketIndex = buckets.length;
      bucketIndexByKey.set(bucketKey, bucketIndex);
      buckets.push([tier, type, banca, materias, catalogSubjectId, 0]);
    }
    buckets[bucketIndex][5] += 1;
    externalEntries.push([countKey(tuple[1]), total]);
    promptEntries.push([countKey(normalizeSearchText(tuple[3])), total]);
    rowBucketIndexes.push(bucketIndex);
    total += 1;
  }
}

function encodeIndex(entries) {
  return entries
    .sort(([aKey, aRow], [bKey, bRow]) => (aKey < bKey ? -1 : aKey > bKey ? 1 : aRow - bRow))
    .map(([key, row]) => key + row.toString(36).padStart(3, "0"))
    .join("");
}

function encodeBuckets() {
  return buckets
    .map(([tier, type, banca, materias, catalogSubjectId, count]) =>
      [
        tier === "official" ? "0" : "1",
        type === "multiple_choice" ? "0" : "1",
        banca ?? "",
        materias.join("+"),
        catalogSubjectId ?? "",
        count,
      ].join(","),
    )
    .join(";");
}

const output = `/**
 * GENERATED by tools/build-question-seed-counts.mjs — do not edit.
 *
 * Precomputed Praticar seed counts (Gabriel, 2026-12-25): the hub
 * must paint instantly on a cold start, including low-end phones,
 * without decoding ${total.toLocaleString("en-US")} embedded questions just to show
 * setup counts (annulled past-exam slots excluded — they are
 * booklet-only, never practice). Buckets are adjusted for
 * locally saved duplicates through compact external-id/prompt
 * hash indexes. The full seed
 * still decodes only for bank/session work (background warmup).
 */
export const QUESTION_SEED_COUNT_TOTAL = ${total};
/** tier,type,banca,materias(+joined),catalogSubjectId,count;... */
export const QUESTION_SEED_COUNT_BUCKETS = ${JSON.stringify(encodeBuckets())};
/** Fixed-width base36 bucket index (2 chars) per seed row. */
export const QUESTION_SEED_ROW_BUCKETS = ${JSON.stringify(rowBucketIndexes.map((index) => index.toString(36).padStart(2, "0")).join(""))};
/** Fixed-width entries: 10-char duplicate hash + 3-char seed row. */
export const QUESTION_SEED_EXTERNAL_COUNT_INDEX = ${JSON.stringify(encodeIndex(externalEntries))};
export const QUESTION_SEED_PROMPT_COUNT_INDEX = ${JSON.stringify(encodeIndex(promptEntries))};
`;

writeFileSync(outPath, output);
console.log(`${total} questions, ${buckets.length} buckets -> ${outPath}`);
