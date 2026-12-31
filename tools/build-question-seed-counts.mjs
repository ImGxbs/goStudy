#!/usr/bin/env node
/**
 * Build the precomputed Praticar seed indexes.
 *
 * The Praticar hub used to decode all embedded seed questions just
 * to display setup counts, and Provas anteriores decoded the whole
 * seed again just to group official booklets. At 22k rows that
 * retention (21.8M chars of prompt/option/provenance text, plus a
 * normalized copy of every prompt) OOM-crashed Expo Go on the
 * S24+ (2026-12-26). These generated indexes carry only aggregate
 * count buckets, compact duplicate keys, and past-exam slot
 * metadata (external id + chunk), so both surfaces paint without
 * decoding the bank; starting a booklet decodes only its chunk(s).
 * Full seed decode is reserved for bank/session fill work.
 *
 * Run after every seed chunk change:
 *   node tools/build-question-seed-counts.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedDir = join(root, "apps/mobile/src/practice/question-seed");
const outPath = join(root, "apps/mobile/src/practice/question-seed-counts.ts");
const pastExamsOutPath = join(root, "apps/mobile/src/practice/past-exams-index.ts");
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

/**
 * Mirror of tupleToCandidate's gates in question-seed-logic.ts:
 * a row the runtime would quarantine at decode must not enter
 * either generated index. Annulled booklet slots (field 20, null
 * correctIndex) are valid seed rows; only the practice counts
 * exclude them.
 */
function validSeedTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length < 17) return false;
  if (!providers[tuple[0]]) return false;
  if (typeof tuple[1] !== "string" || !tuple[1].trim()) return false;
  if (tuple[2] !== 0 && tuple[2] !== 1) return false;
  if (typeof tuple[3] !== "string" || !tuple[3].trim() || tuple[3].length > 10_000) return false;
  if (![0, 1, 2].includes(tuple[4])) return false;
  // License indices mirror SEED_LICENSES (append-only; 12 =
  // CEFET-MG didactic reproduction, registered 2026-12-30).
  if (![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(tuple[7])) return false;
  if (tuple[19] !== undefined && tuple[19] !== null && tuple[19] !== "annulled") return false;
  const annulled = tuple[19] === "annulled";
  if (tuple[2] === 0) {
    if (!Array.isArray(tuple[5]) || tuple[5].length < 3) return false;
    const options = tuple[5].slice(0, -1);
    const correctIndex = tuple[5].at(-1);
    if (
      options.length < 2 ||
      options.length > 10 ||
      // Mirror optionText max 2000 (question schema): an option
      // that swallowed following booklet pages must not enter
      // either index (ENEM Q45 + redação, 2026-12-26).
      options.some(
        (option) => typeof option !== "string" || !option.trim() || option.trim().length > 2000,
      ) ||
      (annulled
        ? correctIndex !== null
        : !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
    ) {
      return false;
    }
    const also = tuple[20] ?? [];
    if (
      annulled
        ? also.length > 0
        : !Array.isArray(also) ||
          new Set(also).size !== also.length ||
          also.some(
            (index) =>
              !Number.isInteger(index) ||
              index < 0 ||
              index >= options.length ||
              index === correctIndex,
          )
    ) {
      return false;
    }
  } else if (annulled || typeof tuple[5] !== "boolean") {
    return false;
  }
  if (!subjectNames.has(tuple[11])) return false;
  if (tuple[15] !== null && !subjectNames.has(tuple[15])) return false;
  if (tuple[18] != null && tuple[18] !== "area-only") return false;
  if (
    tuple[10] !== null &&
    (!Number.isInteger(tuple[10]) || tuple[10] < 1900 || tuple[10] > 2100)
  ) {
    return false;
  }
  return true;
}

function validTuple(tuple) {
  // Practice-countable rows only: annulled slots live in their
  // booklet, so setup counts must never promise them.
  return validSeedTuple(tuple) && tuple[19] == null;
}

/**
 * Mirror of mergedQuestionReason in packages/discovery
 * expanded-bank.ts (the runtime excludes merged rows from the
 * past-exam catalog). Keep in sync; past-exams-logic.test.ts
 * compares the generated index catalog against the full-seed
 * catalog, so drift fails tests instead of shipping silently.
 */
function isMergedQuestion(prompt, options) {
  const opts = options ?? [];
  const statement = prompt
    .replace(/^\s*(?:a\s+)?quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\s*[-–—:.]?\s*/i, "")
    .replace(/para responder [àa]s quest[õo]es[^.\n]*/gi, "")
    .replace(/quest[õo]es de n[úu]meros?\s*\d+\s*(?:a|e)\s*\d+/gi, "")
    .replace(/para responder [àa] \*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    .replace(/responda [àa] \*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    .replace(/\b(?:na|da|a)\s+\*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
    .replace(/serv\w+ de base [àa] \*{0,2}quest[aã]o\s*0*\d{1,3}\*{0,2}/gi, "");
  if (/\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i.test(statement)) return true;
  if (
    opts.some((option) =>
      /\bquest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\b/i.test(
        option
          .replace(/\b(?:na|da|a)\s+\*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, "")
          .replace(/serv\w+ de base [àa] \*{0,2}quest[aã]o\s*0*\d{1,3}\*{0,2}/gi, ""),
      ),
    )
  )
    return true;
  const markers = [...statement.matchAll(/(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.)[ \t]+/g)].map(
    (match) => match[1].toLowerCase(),
  );
  let run = 0;
  let expected = "a";
  for (const letter of markers) {
    if (letter === expected) {
      run++;
      expected = String.fromCharCode(expected.charCodeAt(0) + 1);
      if (run >= 4) return true;
    } else if (letter === "a") {
      run = 1;
      expected = "b";
    }
  }
  const text = [prompt, ...opts].join("\n");
  if (/\bVESTIBULINHO\b[\s\S]{0,60}?\b(?:semestre|20\d\d)\b/i.test(text)) return true;
  if (/•\s*\d{1,3}\s*•|\bP[ÁA]G\.?\s*\d{1,3}\s*\/\s*\d{1,3}\b/i.test(text)) return true;
  const optionTail =
    /\n[ \t]*(?:TEXTO\s+(?:[IVX]+|\d+)|Texto para (?:as|a) quest|Folha de Respostas|COMANDO\b|DIRETORIA\b|F[ÍI]SICA\s*\n|QU[ÍI]MICA\s*\n|MATEM[ÁA]TICA\s*\n)/i;
  if (opts.some((option) => optionTail.test(option))) return true;
  const spacingGlyphs = text.match(/(?:^|[\s(])=(?=[A-Za-zÀ-ÿ(])/g) ?? [];
  if (spacingGlyphs.length >= 3) return true;
  if (prompt.length > 6_000 && markers.length >= 1) return true;
  return false;
}

/** Mirror of parsePastExamRef in past-exams-logic.ts. */
function hasPastExamRef(externalId) {
  if (!/^(expanded|official):/.test(externalId)) return false;
  const match = externalId.match(/^(.*)-q0*(\d+)([a-z])?(?:-|$)/i);
  if (!match) return false;
  const number = Number(match[2]);
  return Number.isInteger(number) && number >= 1 && number <= 300;
}

const bancaCodes = bancaCodeByNome();
const buckets = [];
const bucketIndexByKey = new Map();
const externalEntries = [];
const promptEntries = [];
const rowBucketIndexes = [];
let total = 0;
let seedTotal = 0;

// Past-exam slot index: official, non-merged rows whose external
// id carries edition + original number. Dictionaries keep the
// repeated banca names / source URLs out of every entry.
const pastExamBancas = [];
const pastExamBancaIndex = new Map();
const pastExamSources = [];
const pastExamSourceIndex = new Map();
const pastExamEntries = [];
function dictionaryIndex(dictionary, indexByValue, value) {
  let index = indexByValue.get(value);
  if (index === undefined) {
    index = dictionary.length;
    indexByValue.set(value, index);
    dictionary.push(value);
  }
  return index;
}

const chunkIndexes = readdirSync(seedDir)
  .map((name) => name.match(/^chunk-(\d+)\.ts$/)?.[1])
  .filter((value) => value !== undefined)
  .map(Number)
  .sort((a, b) => a - b);
if (chunkIndexes.length === 0) throw new Error("no seed chunks found");

for (const chunkIndex of chunkIndexes) {
  const source = readFileSync(join(seedDir, `chunk-${chunkIndex}.ts`), "utf8");
  const match = source.match(/"([A-Za-z0-9+/=]+)"/);
  if (!match) throw new Error(`chunk-${chunkIndex}: base64 payload not found`);
  const raw = gunzipSync(Buffer.from(match[1], "base64")).toString("utf8");
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const tuple = JSON.parse(line);
    if (!validSeedTuple(tuple)) continue;
    seedTotal += 1;
    const providerId = providers[tuple[0]];
    const tier =
      providerId === "expanded-bank" || providerId === "official-archive"
        ? "official"
        : "unofficial";
    if (
      tier === "official" &&
      tuple[9] &&
      hasPastExamRef(tuple[1]) &&
      !isMergedQuestion(tuple[3], tuple[2] === 0 ? tuple[5].slice(0, -1) : undefined)
    ) {
      pastExamEntries.push(
        [
          chunkIndex,
          dictionaryIndex(pastExamBancas, pastExamBancaIndex, tuple[9]),
          tuple[10] ?? 0,
          tuple[8] ? dictionaryIndex(pastExamSources, pastExamSourceIndex, tuple[8]) : -1,
          tuple[19] === "annulled" ? 1 : 0,
          tuple[1],
        ].join("\t"),
      );
    }
    if (!validTuple(tuple)) continue;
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

const pastExamsOutput = `/**
 * GENERATED by tools/build-question-seed-counts.mjs — do not edit.
 *
 * Precomputed past-exam slot index (Gabriel, 2026-12-26): Provas
 * anteriores used to decode all ${seedTotal.toLocaleString("en-US")} embedded questions
 * (21.8M chars of text retained) just to group official booklets,
 * which OOM-crashed Expo Go. This index carries only slot
 * metadata — chunk, banca, year, source, annulled flag, external
 * id — so the catalog paints without touching the seed chunks;
 * starting a booklet decodes only the chunk(s) holding its slots.
 * Regenerate after every seed chunk change (same command as the
 * counts index).
 */
/** Valid seed rows at generation time (staleness guard for tests). */
export const PAST_EXAM_INDEX_SEED_TOTAL = ${seedTotal};
export const PAST_EXAM_INDEX_CHUNKS = ${chunkIndexes.length};
export const PAST_EXAM_INDEX_BANCAS: readonly string[] = ${JSON.stringify(pastExamBancas)};
export const PAST_EXAM_INDEX_SOURCES: readonly string[] = ${JSON.stringify(pastExamSources)};
/** One slot per line: chunk\\tbancaIndex\\tyear\\tsourceIndex\\tannulled\\texternalId */
export const PAST_EXAM_INDEX_ENTRIES = ${JSON.stringify(pastExamEntries.join("\n"))};
`;

writeFileSync(pastExamsOutPath, pastExamsOutput);
console.log(`${total} questions, ${buckets.length} buckets -> ${outPath}`);
console.log(
  `${pastExamEntries.length} past-exam slots (seed ${seedTotal}, ${chunkIndexes.length} chunks) -> ${pastExamsOutPath}`,
);
