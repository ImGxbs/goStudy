/**
 * In-app question seed (Gabriel, 2026-12-24): ALL usable bank
 * questions ship inside the app — the filter screen must show the
 * full bank, not only the handful already saved locally (the
 * 154-question screenshot that prompted this).
 *
 * The seed is the gated candidate set generated from the same
 * sources/gates as the runtime fetch (official expanded bank +
 * MMMLU/OAB/POSCOMP unofficial, marked), gzip+base64 in generated
 * chunks (~4.1 MB), decoded lazily once when the bank screen or a
 * Praticar fill needs it and kept in memory as virtual questions.
 * Rows the upstream dataset left unclassified ("geral", 626 of the
 * vestibulinho pool) carry a subject classified offline by
 * tools/classify-question-seed.mjs (Naive Bayes over the seed's own
 * classified official rows; grouping label only, provenance note
 * attached). Nothing is inserted
 * into SQLite up front (19k rows would slow every practice load);
 * a seed question is materialized through the normal save path
 * (dedup, official-wins, provenance) only when the student starts
 * solving it, so attempts/bookmarks keep working on real rows.
 *
 * ETEC expansion (Gabriel, 2026-12-24): chunk-8 adds 934 official
 * ETEC questions extracted build-time from 24 official cadernos
 * (2013-2027, official gabaritos, union of runtime/pdftotext
 * parses, deduped against the seed — 13 already present), taking
 * ETEC-own seed questions from 32 to 966. Runtime extraction
 * stays as the update path for future editions.
 *
 * Formatting audit (Gabriel, 2026-12-24): all 19,299 rows audited
 * (tools/audit-question-seed.mjs, docs/QUESTION-SEED-AUDIT.md);
 * 4,458 rows repaired deterministically, 11 web-rescued with exact
 * question+key verification, 863 quarantined (merged, duplicate/
 * fragment alternatives, missing base/figure, answer leak,
 * annulled) — seed is now 18,436 (ETEC-own 899).
 *
 * Figures: gated seed questions carry no figure dependency (the
 * missing-context gate rejects them), so zero images are
 * preinstalled — within Gabriel's "at most 100" budget. Questions
 * with figures still arrive via runtime fetch and their images
 * download on demand into the permanent cache (image-cache).
 */
import { inflateRaw, normalizeSearchText, type Question, type Subject } from "@study-platform/core";
import {
  EXPANDED_BANCAS,
  isMergedQuestion,
  type QuestionCandidate,
} from "@study-platform/discovery";

import { decodeBase64 } from "../services/base64";
import { primePromptHaystack } from "../refinement/refinement2a-logic";
import { existingExternalIds } from "../services/discovery-logic";

export const QUESTION_SEED_COUNT = 18_436;
export const QUESTION_SEED_OFFICIAL_COUNT = 11_367;
export const QUESTION_SEED_UNOFFICIAL_COUNT = 7_069;
const SEED_EPOCH = "2026-12-24T00:00:00.000Z";

/** Compact seed row (candidate minus repeated explanation text). */
export interface SeedCandidate {
  providerId: string;
  externalId: string;
  type: "multiple_choice" | "true_false";
  prompt: string;
  difficulty: Question["difficulty"];
  payload: Question["payload"];
  attribution: string;
  license: string;
  sourceUrl: string | null;
  bancaNome: string | null;
  year: number | null;
  subjects: string[];
  area: string | null;
  provenanceTier: "official" | "unofficial" | null;
  sourceName: string | null;
  catalogSubjectId: string | null;
  provenanceNote: string | null;
  /**
   * Precomputed once at decode (perf, Gabriel 2026-12-24 lag):
   * normalized prompt for dedup against local rows and the
   * merged-question quarantine flag. Counts/bank used to
   * re-normalize + re-run the merged regex over all ~18k prompts
   * on every Praticar/bank load, freezing the JS thread.
   */
  promptKey?: string;
  merged?: boolean;
}

/** Materia/catalog id -> display subject name (pt-BR). */
export const SEED_SUBJECT_NAMES: Record<string, string> = {
  matematica: "Matemática",
  "matematica-ef": "Matemática",
  "raciocinio-logico": "Raciocínio Lógico",
  fisica: "Física",
  quimica: "Química",
  biologia: "Biologia",
  ciencias: "Ciências",
  "ciencias-ef": "Ciências",
  portugues: "Português",
  "portugues-ef": "Português",
  literatura: "Literatura",
  historia: "História",
  "historia-ef": "História",
  geografia: "Geografia",
  "geografia-ef": "Geografia",
  filosofia: "Filosofia",
  sociologia: "Sociologia",
  ingles: "Inglês",
  "ingles-ef": "Inglês",
  espanhol: "Espanhol",
  frances: "Francês",
  artes: "Artes",
  informatica: "Informática",
  administracao: "Administração",
  contabilidade: "Contabilidade",
  "direito-constitucional": "Direito Constitucional",
  "direito-administrativo": "Direito Administrativo",
  "direito-penal": "Direito Penal",
  "direito-civil": "Direito Civil",
  geral: "Geral",
};

/**
 * Fallback subject names when the student's track has no exact
 * subject: an EF student sees Física/Química/Biologia under
 * Ciências and Literatura under Português instead of new subjects.
 */
const SEED_SUBJECT_ALIASES: Record<string, string[]> = {
  fisica: ["Ciências"],
  quimica: ["Ciências"],
  biologia: ["Ciências"],
  literatura: ["Português"],
  "raciocinio-logico": ["Matemática"],
};

export function seedSubjectName(candidate: SeedCandidate): string {
  const key = candidate.catalogSubjectId ?? candidate.subjects[0] ?? "geral";
  return SEED_SUBJECT_NAMES[key] ?? SEED_SUBJECT_NAMES.geral!;
}

// Append-only: indices are persisted inside the seed chunks.
const SEED_PROVIDERS = ["expanded-bank", "mmmlu", "oab", "poscomp", "official-archive"] as const;
const SEED_LICENSES = [
  "MIT (OpenAI)",
  "Direitos da banca (OAB/FGV) · estudo não comercial",
  "Banco de Questões (bsvaz) · prova oficial, direitos da banca · não comercial",
  "Direitos dos organizadores (POSCOMP) · estudo não comercial",
  "Prova oficial ETEC · direitos da banca · estudo com atribuição",
] as const;
const SEED_DIFFICULTIES = ["easy", "medium", "hard"] as const;

type SeedTuple = [
  provider: number,
  externalId: string,
  type: number,
  prompt: string,
  difficulty: number,
  payload: (string | number)[] | boolean,
  attribution: string,
  license: number,
  sourceUrl: string | null,
  bancaNome: string | null,
  year: number | null,
  subject: string,
  area: string | null,
  tier: number,
  sourceName: string | null,
  catalogSubjectId: string | null,
  provenanceNote: string | null,
];

function tupleToCandidate(tuple: SeedTuple): SeedCandidate {
  const type = tuple[2] === 0 ? "multiple_choice" : "true_false";
  const payload =
    type === "multiple_choice"
      ? {
          options: (tuple[5] as (string | number)[]).slice(0, -1) as string[],
          correctIndex: (tuple[5] as (string | number)[]).at(-1) as number,
        }
      : { correct: tuple[5] as boolean };
  return {
    promptKey: normalizeSearchText(tuple[3]),
    merged: isMergedQuestion(
      tuple[3],
      type === "multiple_choice" ? (payload as { options: string[] }).options : undefined,
    ),
    providerId: SEED_PROVIDERS[tuple[0]] ?? "expanded-bank",
    externalId: tuple[1],
    type,
    prompt: tuple[3],
    difficulty: SEED_DIFFICULTIES[tuple[4]] ?? "medium",
    payload: payload as Question["payload"],
    attribution: tuple[6],
    license: SEED_LICENSES[tuple[7]] ?? "",
    sourceUrl: tuple[8],
    bancaNome: tuple[9],
    year: tuple[10],
    subjects: [tuple[11]],
    area: tuple[12],
    provenanceTier: tuple[13] === 0 ? "official" : "unofficial",
    sourceName: tuple[14],
    catalogSubjectId: tuple[15],
    provenanceNote: tuple[16],
  };
}

/** Decode one gzip+base64 seed part (tuple rows) into candidates. */
function decodeSeedPartLines(chunk: string): string[] {
  const gz = decodeBase64(chunk);
  // gzip header is 10 bytes (no extra fields in our generated seed);
  // inflateRaw reads the raw DEFLATE stream and ignores the trailer.
  const raw = inflateRaw(gz.subarray(10), 16_000_000);
  return new TextDecoder("utf-8").decode(raw).split("\n");
}

export function decodeQuestionSeedPart(chunk: string): SeedCandidate[] {
  const rows: SeedCandidate[] = [];
  for (const line of decodeSeedPartLines(chunk)) {
    if (line) rows.push(tupleToCandidate(JSON.parse(line) as SeedTuple));
  }
  return rows;
}

let cachedCandidates: SeedCandidate[] | null = null;
let cachedLoad: Promise<SeedCandidate[]> | null = null;

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Lazily load + decode the embedded seed (once per app run).
 * Parts decode one at a time with a yield between them so the
 * bank screen stays responsive while the full bank materializes.
 */
export async function loadQuestionSeedCandidates(): Promise<SeedCandidate[]> {
  if (cachedCandidates) return cachedCandidates;
  // Praticar counts and the bank can ask at the same time; one
  // shared decode, never two 18k parses racing on the JS thread.
  cachedLoad ??= loadQuestionSeedCandidatesOnce().catch((error) => {
    cachedLoad = null;
    throw error;
  });
  return cachedLoad;
}

async function loadQuestionSeedCandidatesOnce(): Promise<SeedCandidate[]> {
  const loaders = [
    () => import("./question-seed/chunk-0"),
    () => import("./question-seed/chunk-1"),
    () => import("./question-seed/chunk-2"),
    () => import("./question-seed/chunk-3"),
    () => import("./question-seed/chunk-4"),
    () => import("./question-seed/chunk-5"),
    () => import("./question-seed/chunk-6"),
    () => import("./question-seed/chunk-7"),
    () => import("./question-seed/chunk-8"),
  ];
  const candidates: SeedCandidate[] = [];
  for (const load of loaders) {
    const module = await load();
    await yieldToUi();
    const lines = decodeSeedPartLines(Object.values(module)[0] as string);
    // Parse + index in slices with yields: one chunk is ~2.3k rows
    // of JSON.parse/normalize/regex, which used to freeze the UI
    // (and the island animation) for the whole chunk.
    for (let start = 0; start < lines.length; start += 400) {
      for (const line of lines.slice(start, start + 400)) {
        if (line) candidates.push(tupleToCandidate(JSON.parse(line) as SeedTuple));
      }
      await yieldToUi();
    }
  }
  cachedCandidates = candidates;
  return cachedCandidates;
}

export function isSeedQuestionId(id: string): boolean {
  return id.startsWith("seed:");
}

export interface SeedBank {
  /** Virtual questions for every seed candidate not already saved. */
  questions: Question[];
  /** Synthetic subjects for seed subjects the student does not have. */
  subjects: Subject[];
  /** Candidate lookup for materializing a seed question on solve. */
  candidateBySeedId: Map<string, { candidate: SeedCandidate; subjectName: string }>;
}

/**
 * Build the virtual seed bank against the student's subjects:
 * exact name match first, alias second, synthetic subject last.
 * Candidates already saved locally (provenance ref) are excluded
 * so the merged pool never double-counts.
 */
let seedBankCache: { key: string; bank: SeedBank } | null = null;

export function buildSeedBank(input: {
  candidates: readonly SeedCandidate[];
  subjects: readonly Subject[];
  localQuestions: readonly Question[];
  profileId: string;
}): SeedBank {
  const savedExternalIds = existingExternalIds([...input.localQuestions]);
  // Perf: the bank screen rebuilds on every data reload (new array
  // identities); the virtual 18k bank only changes when subjects
  // or the saved-question set change.
  const cacheKey = [
    input.profileId,
    input.candidates.length,
    input.subjects.map((subject) => `${subject.id}:${subject.name}`).join("|"),
    [...savedExternalIds].sort().join("|"),
  ].join("::");
  if (seedBankCache?.key === cacheKey) return seedBankCache.bank;
  const localByName = new Map(
    input.subjects.map((subject) => [normalizeSearchText(subject.name), subject]),
  );
  const synthetic = new Map<string, Subject>();
  // ~30 distinct subject keys across 18k rows: resolve once each
  // instead of normalizing the subject name per candidate.
  const resolvedByKey = new Map<string, { id: string; name: string }>();
  const questions: Question[] = [];
  const candidateBySeedId = new Map<string, { candidate: SeedCandidate; subjectName: string }>();

  const resolveSubject = (candidate: SeedCandidate): { id: string; name: string } => {
    const key = candidate.catalogSubjectId ?? candidate.subjects[0] ?? "geral";
    const cached = resolvedByKey.get(key);
    if (cached) return cached;
    const resolved = resolveSubjectUncached(candidate, key);
    resolvedByKey.set(key, resolved);
    return resolved;
  };

  const resolveSubjectUncached = (
    candidate: SeedCandidate,
    key: string,
  ): { id: string; name: string } => {
    const name = seedSubjectName(candidate);
    const exact = localByName.get(normalizeSearchText(name));
    if (exact) return { id: exact.id, name: exact.name };
    for (const alias of SEED_SUBJECT_ALIASES[key] ?? []) {
      const aliased = localByName.get(normalizeSearchText(alias));
      if (aliased) return { id: aliased.id, name: aliased.name };
    }
    const syntheticId = `seed-subject:${normalizeSearchText(name).replace(/ /g, "-")}`;
    if (!synthetic.has(syntheticId)) {
      synthetic.set(syntheticId, {
        id: syntheticId,
        profileId: input.profileId,
        categoryId: null,
        name,
        colorToken: null,
        icon: null,
        sortOrder: 10_000 + synthetic.size,
        archivedAt: null,
        isFavorite: false,
        createdAt: SEED_EPOCH,
        updatedAt: SEED_EPOCH,
        deletedAt: null,
        originDeviceId: "question-seed",
      });
    }
    return { id: syntheticId, name };
  };

  for (const candidate of input.candidates) {
    if (savedExternalIds.has(candidate.externalId)) continue;
    if (
      candidate.merged ??
      isMergedQuestion(
        candidate.prompt,
        candidate.type === "multiple_choice"
          ? (candidate.payload as { options: string[] }).options
          : undefined,
      )
    ) {
      continue;
    }
    const subject = resolveSubject(candidate);
    const id = `seed:${candidate.externalId}`;
    candidateBySeedId.set(id, { candidate, subjectName: subject.name });
    const virtualQuestion = {
      id,
      profileId: input.profileId,
      subjectId: subject.id,
      topicId: null,
      prompt: candidate.prompt,
      // Same provenance block candidateProvenanceLines builds,
      // without allocating a full candidate per seed row.
      explanation: [
        `${candidate.attribution} · ${candidate.license}`,
        ...(candidate.provenanceNote?.trim() ? [candidate.provenanceNote.trim()] : []),
        ...(candidate.sourceUrl ? [`Fonte: ${candidate.sourceUrl}`] : []),
        `ref:${candidate.externalId}`,
      ].join("\n"),
      difficulty: candidate.difficulty,
      source: "imported",
      aiProvider: candidate.providerId,
      aiModel: candidate.license,
      sortOrder: 0,
      bookmarked: false,
      personalNote: null,
      editedAt: null,
      qualityFlaggedAt: null,
      banca: candidate.bancaNome,
      examYear: candidate.year,
      provenanceTier: candidate.provenanceTier,
      sourceName: candidate.sourceName,
      orgao: null,
      cargo: null,
      area: candidate.area,
      createdAt: SEED_EPOCH,
      updatedAt: SEED_EPOCH,
      deletedAt: null,
      originDeviceId: "question-seed",
      type: candidate.type,
      payload: candidate.payload,
    } as Question;
    if (candidate.promptKey) primePromptHaystack(virtualQuestion, candidate.promptKey);
    questions.push(virtualQuestion);
  }
  const bank = { questions, subjects: [...synthetic.values()], candidateBySeedId };
  seedBankCache = { key: cacheKey, bank };
  return bank;
}

const BANCA_CODE_BY_NOME = new Map(EXPANDED_BANCAS.map((banca) => [banca.nome, banca.code]));

/** Dataset banca code for a seed candidate (null for unofficial). */
export function seedBancaCode(seed: SeedCandidate): string | null {
  return seed.bancaNome ? (BANCA_CODE_BY_NOME.get(seed.bancaNome) ?? null) : null;
}

/** Rehydrate a full candidate for the normal save path. */
export function seedCandidateToCandidate(
  seed: SeedCandidate,
): QuestionCandidate & { promptKey?: string; merged?: boolean } {
  return {
    promptKey: seed.promptKey,
    merged: seed.merged,
    providerId: seed.providerId,
    externalId: seed.externalId,
    type: seed.type,
    prompt: seed.prompt,
    explanation: null,
    difficulty: seed.difficulty,
    payload: seed.payload,
    category: seed.subjects[0] ?? null,
    attribution: seed.attribution,
    license: seed.license,
    sourceUrl: seed.sourceUrl,
    hasImages: false,
    banca: seedBancaCode(seed),
    bancaNome: seed.bancaNome ?? undefined,
    year: seed.year ?? undefined,
    subjects: seed.subjects,
    area: seed.area ?? undefined,
    provenanceTier: seed.provenanceTier ?? undefined,
    sourceName: seed.sourceName ?? undefined,
    catalogSubjectId: seed.catalogSubjectId ?? undefined,
    provenanceNote: seed.provenanceNote ?? undefined,
  } as QuestionCandidate;
}

/** Merged bank pool: local saved + virtual seed, local first. */
export function mergeBankPool(
  localQuestions: readonly Question[],
  seedQuestions: readonly Question[],
): Question[] {
  return [...localQuestions, ...seedQuestions];
}
