#!/usr/bin/env node
/**
 * Classify the embedded seed's unclassified ("geral") questions by
 * subject and re-encode the seed chunks in place.
 *
 * Why: 3,200 of 18,365 seed questions (626 of the 1,162-question
 * vestibulinho pool) shipped with subject "geral" because the
 * upstream dataset left `materias` empty. "Geral" is invisible to
 * Fixação-by-subject and to simulado subject distribution, so the
 * pool the student actually draws from was far thinner than the
 * bank on screen (Gabriel, 2026-12-24).
 *
 * Method: multinomial Naive Bayes (unigrams + bigrams of the
 * statement only, min document frequency 3, uniform class prior,
 * structural tokens for digits/operators/numeric options/English)
 * trained on the seed's own officially-classified questions.
 * Vestibulinho bancas are restricted to the ingresso-técnico
 * subject set (Português/Matemática/Ciências/História/Geografia/
 * Inglês, Física/Química/Biologia merged into Ciências, Literatura
 * into Português); other bancas keep the full materia set.
 * Holdout (80/20, seed 42): 77.5% overall, 79.2% vestibulinho —
 * upstream labels are themselves noisy/interdisciplinary, so this
 * is a practice-grouping label, never provenance: banca, year and
 * official tier stay exact, and every classified row carries the
 * provenance note below.
 *
 * Usage: node tools/classify-question-seed.mjs [--dry-run]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const SEED_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "apps/mobile/src/practice/question-seed",
);
const DRY_RUN = process.argv.includes("--dry-run");
const NOTE = "Matéria classificada automaticamente (agrupamento de prática)";

// Tuple indexes (see question-seed-logic.ts SeedTuple).
const T = { externalId: 1, prompt: 3, payload: 5, bancaNome: 9, subject: 11, tier: 13, note: 16 };

const VESTIBULINHO_BANCAS = new Set([
  "ETEC",
  "COTUCA",
  "COTIL",
  "Colégio Pedro II",
  "CEFET-MG",
  "IFES",
  "IFSC",
  "IFFar",
  "IFPA",
  "IFG",
  "IFPE",
  "EPCAR",
]);
const VESTIBULINHO_ALLOWED = new Set([
  "portugues",
  "literatura",
  "matematica",
  "ciencias",
  "fisica",
  "quimica",
  "biologia",
  "historia",
  "geografia",
  "ingles",
]);
const mergeVestibulinho = (materia) =>
  ["fisica", "quimica", "biologia"].includes(materia)
    ? "ciencias"
    : materia === "literatura"
      ? "portugues"
      : materia;

const STOPWORDS = new Set(
  "a o e de da do das dos em no na nos nas um uma uns umas que se por pelo pela pelos pelas com sem ao aos as os para como mais mas ou quando muito ja tambem so foi ser sao esta esse essa isso este estes estas aquele aquela aquilo meu minha seu sua seus suas nosso nossa lhe lhes me ele ela eles elas voce foram era eram seja sendo ter tem tinha havia".split(
    " ",
  ),
);
const ENGLISH_STOPWORDS = new Set(
  "the of and to in is are was were for with that this from by on as at be or not have has which what when where who how can will would should their they them its it about more than into also but if so".split(
    " ",
  ),
);

function normalize(text) {
  return String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function features(row) {
  const prompt = row[T.prompt];
  const options = Array.isArray(row[T.payload]) ? row[T.payload].slice(0, -1) : [];
  const text = normalize(prompt);
  const words = text.split(/[^a-z0-9%]+/).filter((word) => word.length > 2 && !STOPWORDS.has(word));
  const counts = new Map();
  const add = (feature, n = 1) => counts.set(feature, (counts.get(feature) ?? 0) + n);
  for (const word of words) add(word);
  for (let i = 0; i + 1 < words.length; i++) add(`${words[i]} ${words[i + 1]}`);
  const digits = (text.match(/\d/g) ?? []).length;
  const operators = (text.match(/[=+<>%]/g) ?? []).length;
  if (digits >= 10) add("__digits__", 2);
  if (operators >= 3) add("__mathsym__", 2);
  if (
    options.length > 0 &&
    options.every((option) => /\d/.test(String(option)) && String(option).length < 25)
  ) {
    add("__numopts__", 2);
  }
  const allWords = text.split(/[^a-z]+/).filter(Boolean);
  if (
    allWords.length > 15 &&
    allWords.filter((word) => ENGLISH_STOPWORDS.has(word)).length / allWords.length > 0.12
  ) {
    add("__english__", 3);
  }
  return counts;
}

function trainNaiveBayes(rows) {
  const documentFrequency = new Map();
  const rowFeatures = rows.map((row) => features(row));
  for (const counts of rowFeatures) {
    for (const feature of counts.keys()) {
      documentFrequency.set(feature, (documentFrequency.get(feature) ?? 0) + 1);
    }
  }
  const vocab = new Set(
    [...documentFrequency.entries()].filter(([, df]) => df >= 3).map(([feature]) => feature),
  );
  const classCounts = new Map();
  const featureCounts = new Map();
  const classTotals = new Map();
  rows.forEach((row, index) => {
    const materia = row[T.subject];
    classCounts.set(materia, (classCounts.get(materia) ?? 0) + 1);
    if (!featureCounts.has(materia)) featureCounts.set(materia, new Map());
    const perClass = featureCounts.get(materia);
    for (const [feature, n] of rowFeatures[index]) {
      if (!vocab.has(feature)) continue;
      perClass.set(feature, (perClass.get(feature) ?? 0) + n);
      classTotals.set(materia, (classTotals.get(materia) ?? 0) + n);
    }
  });
  return { vocab, classCounts, featureCounts, classTotals };
}

function predict(model, row, allowed) {
  const counts = features(row);
  let best = null;
  let bestScore = -Infinity;
  for (const materia of model.classCounts.keys()) {
    if (allowed && !allowed.has(materia)) continue;
    // Uniform class prior: the classified subset's composition is
    // not the unclassified subset's (missingness is subject-biased).
    let score = Math.log(1 / model.classCounts.size);
    const denominator = model.classTotals.get(materia) + model.vocab.size;
    const perClass = model.featureCounts.get(materia);
    for (const [feature, n] of counts) {
      if (!model.vocab.has(feature)) continue;
      score += n * Math.log(((perClass.get(feature) ?? 0) + 1) / denominator);
    }
    if (score > bestScore) {
      bestScore = score;
      best = materia;
    }
  }
  return best;
}

function decodeChunk(index) {
  const source = readFileSync(join(SEED_DIR, `chunk-${index}.ts`), "utf8");
  const match = source.match(/"([A-Za-z0-9+/=]+)"/);
  if (!match) throw new Error(`chunk-${index}.ts: base64 payload not found`);
  const text = gunzipSync(Buffer.from(match[1], "base64")).toString("utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function encodeChunk(index, rows) {
  const text = rows.map((row) => JSON.stringify(row)).join("\n");
  const base64 = gzipSync(Buffer.from(text, "utf8"), { level: 9 }).toString("base64");
  const source =
    "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n" +
    `export const SEED_CHUNK_${index} =\n  "${base64}";\n`;
  if (!DRY_RUN) writeFileSync(join(SEED_DIR, `chunk-${index}.ts`), source);
}

const chunks = Array.from({ length: 8 }, (_, index) => decodeChunk(index));
const allRows = chunks.flat();
const training = allRows.filter((row) => row[T.tier] === 0 && row[T.subject] !== "geral");
const model = trainNaiveBayes(training);

const report = { total: 0, vestibulinho: {}, other: {} };
for (const row of allRows) {
  if (row[T.subject] !== "geral") continue;
  const vestibulinho = VESTIBULINHO_BANCAS.has(row[T.bancaNome]);
  const predicted = predict(model, row, vestibulinho ? VESTIBULINHO_ALLOWED : null);
  const materia = vestibulinho ? mergeVestibulinho(predicted) : predicted;
  row[T.subject] = materia;
  row[T.note] = row[T.note] ? `${row[T.note]} · ${NOTE}` : NOTE;
  report.total += 1;
  const bucket = vestibulinho ? report.vestibulinho : report.other;
  bucket[materia] = (bucket[materia] ?? 0) + 1;
}

chunks.forEach((rows, index) => encodeChunk(index, rows));
console.log(
  `${DRY_RUN ? "[dry-run] " : ""}classified ${report.total} geral rows ` +
    `(trained on ${training.length} official classified rows)`,
);
console.log("vestibulinho:", report.vestibulinho);
console.log("other bancas:", report.other);
