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
 * Figure quarantine (Gabriel, 2026-12-24): images are hosted
 * externally and download on demand, never preinstalled. 186
 * figure-dependent rows were quarantined (docs/FIGURE-QUARANTINE.md)
 * until hosted crops reinstate them — seed is now 18,250
 * (official 11,181, unofficial 7,069, ETEC-own 883).
 *
 * Figure rescue + final audit (Gabriel, 2026-12-24): official-exam
 * crops hosted at the public repo root (download on demand, 168
 * figures in tools/figure-rescue-manifest.json) reinstated 35
 * quarantined rows and enriched 86 more — 18,285. The all-question
 * audit (docs/SEED-AUDIT-18250.md) then repaired 55 rows
 * deterministically (key/options/images untouched, idempotent
 * re-run) and quarantined 7 IME rows whose prompt was only
 * "Valor: 0,x" (stem lost) — seed is now 18,278 (official 11,209,
 * unofficial 7,069, ETEC-own 883, vestibulinho pool 1,935; 150
 * rows carry 166 root-hosted figure refs, 163 unique).
 *
 * Support-text audit (Gabriel, 2026-12-24): a simulado stem reading
 * only "De acordo com a fábula," shipped without its fable. The
 * missing-base detector now knows genre nouns/feminine article/
 * deictic forms; range texto-base is shared with every covered
 * sibling (5 rows), 5 COTUCA rows were rescued with the base text
 * transcribed from the official exam (tools/base-text-rescue.json),
 * and 112 unresolvable rows were quarantined. A full-seed
 * classifier audit then found 817 truly-missing-base rows in the
 * original seed (foreign-language deictics, Texto N booklet
 * references, highlighted terms, PAS/UnB assertions); the detector
 * grew those patterns and 434 implicit rows are quarantined by
 * list (tools/base-text-quarantine.json) — 900 more rows out,
 * seed is now 17,266 (official 10,203, unofficial 7,063,
 * ETEC-own 871, vestibulinho pool 1,855). Saved local rows are
 * quarantined at draw time by hasMissingBaseText in
 * practice-logic.
 *
 * Subject audit (Gabriel, 2026-12-24): manual stratified sample
 * found ~9.1% clearly wrong subjects. MMMLU macro/microeconomics
 * (618) moved Administracao -> Economia; 177 rows reclassified by
 * a calibrated logistic model (tools/reclassify-question-seed.py,
 * docs/QUESTION-SUBJECT-AUDIT.md); 225 ambiguous auto-classified
 * rows quarantined (tools/subject-quarantine.json) — seed is now
 * 17,041 (official 9,978, unofficial 7,063).
 *
 * Figure-dependency audit (Gabriel, 2026-12-25): broad + hidden +
 * residual keyword/context passes classified 3,130 candidates
 * semantically (attached 150, missing-required 436, uncertain 70,
 * visual-transcribed 419, visual-optional 248, no-visual 1,807;
 * docs/QUESTION-FIGURE-AUDIT-2026-12-25.md). Official-figure
 * rescue (exact sourceUrl crops + ENEM API fallback, every new
 * crop visually QA'd) rescued 47 of the 506 missing/uncertain
 * rows; the other 459 were quarantined out of the seed by exact
 * list. Same evening Gabriel authorized a one-by-one rescue +
 * hosting: 458 returned (official figure crops / exact prompt
 * repairs, every crop QA'd; tools/apply-figure-rescue-2026-12-25.py)
 * and 1 stays out, officially annulled by IFES. Gabriel then asked
 * for the same rescue on the other no-image discards from earlier
 * audits: the 151 FIGURE_QUARANTINE rows still absent (186 listed
 * 2026-12-24, 35 reinstated that day) all returned 2026-12-25
 * (149 QA'd official figures + text repairs; hosting authorized;
 * tools/apply-figure-rescue-prior-audits.py). Seed is now 17,191
 * (official 10,128, unofficial 7,063; 684 imaged rows, 732 prompt
 * figure refs; figures hosted in the public repo, downloaded on
 * demand with permanent cache).
 *
 * Subject package (Gabriel approved 2026-12-25): deterministic
 * allowed sets per board, principal+secondary (tuple field 18),
 * abstention quarantine (tools/subject-quarantine-2026-12-25.json,
 * 2,050 rows: OAB outside the 4 catalog subjects 399, FUVEST
 * simulado 50, low-confidence interdisciplinary/ETEC/Ciencias),
 * 1,089 relabeled. Seed is now 15,141 (official 8,477,
 * unofficial 6,664; ETEC-own 380 high-confidence).
 *
 * Idea 8 recovery (Gabriel authorized 2026-12-25): 711 of the
 * 2,050 quarantined rows return with proven classification only
 * (docs/QUESTION-SUBJECT-AUDIT.md): OAB 397 in 8 grouped seed-only
 * subjects (discipline proven by block+content, exact discipline
 * in provenanceNote; 2 low-confidence stay out), ENCCEJA EF
 * Ciências 5 unconditional, and 309 restricted area-only rows
 * (ENEM 35, ENCCEJA EM 8, UnB 266; tuple field 19
 * "area-only") whose discipline is unproven — they live in the
 * seed/bank under their proven area, never in Fixação/subject
 * pools/stats. Remaining quarantine 1,339. Seed is now 15,852
 * (official 8,791, unofficial 7,061).
 *
 * Priority past exams completed (Gabriel, 2026-12-26): ETEC
 * 2027/1, 2026/2, 2026/1 and 2025/1 re-extracted from the
 * official cadernos + gabaritos and editorially recovered slot
 * by slot (figures cropped from the official PDFs, base texts
 * attached, subject read per question; EF disciplines collapse
 * to ciencias/portugues with the specific discipline as
 * secondary). The 75 partial rows of these editions were
 * replaced by the complete 200 (50/50 each, docs/PAST-EXAMS-
 * 0.3.1.md); their 100 subject-quarantine ids were recovered,
 * quarantine now 1,239. Seed is now 15,977 (official 8,916,
 * unofficial 7,061).
 *
 * Remaining ETEC exams completed (Gabriel, 2026-12-26): the
 * other 21 editions (2025/2 new; 2024/2-2013/1) completed the
 * same way — 305 partial rows replaced by 1,040 complete slots
 * (2023/1 is 40 questions, the one format exception; 2020/1
 * Q23 and 2017/2 Q30-Q31 are officially annulled and ship with
 * a null correctIndex + tuple field 20 "annulled", never a fake
 * key). All 25 ETEC editions are now complete booklets
 * (1,240 rows). Their 389 subject-quarantine ids were
 * recovered, quarantine now 850. Seed is now 16,712 (official
 * 9,651 incl. 3 annulled, unofficial 7,061); practice counts
 * exclude the annulled slots (16,709 countable).
 *
 * ENEM exams completed (Gabriel, 2026-12-26): blue booklets
 * 2009-2026, both days, foreign-language variants as separate
 * booklets (2009 English-only), re-extracted from official INEP
 * PDFs + gabaritos with emphasis and figure crops; 700 partial
 * rows replaced by 3,325 complete slots (11 annulled). Seed is
 * now 19,337 (official 12,276 incl. 15 annulled, unofficial
 * 7,061); practice counts exclude annulled (19,322 countable).
 *
 * FUVEST exams completed (Gabriel, 2026-12-26): 1ª fase
 * objective booklets 2005-2027 (2005-2006: 100 questions,
 * 2007-2026: 90, 2027: 80; canonical version V/K/V1 by era),
 * re-extracted from official FUVEST PDFs + gabaritos with
 * emphasis and figure crops; 628 partial rows replaced by
 * 2,080 complete slots (5 annulled; 2024 prova K Q9 accepts
 * D and E, tuple field 21). Seed is now 20,789 (official
 * 13,728 incl. 20 annulled, unofficial 7,061); practice
 * counts exclude annulled (20,769 countable).
 *
 * COTUCA exams completed (Gabriel, 2026-12-26): objective
 * booklets 2009-2020 (36 questions, 5 alternatives), 2022
 * (24/4, the format exception), 2023/2024/2025/2027 (36/4),
 * re-extracted from official COTUCA PDFs + page-1 quadro
 * gabaritos with emphasis and figure crops; 225 partial rows
 * (190 slots + 35 sub-item duplicates) replaced by 600
 * complete slots (2020 Q19 annulled). 2007/2008 are
 * discursive, 2021 had no exam, 2026 is absent from the
 * official archive. Seed is now 21,164 (official 14,103 incl.
 * 21 annulled, unofficial 7,061); practice counts exclude
 * annulled (21,143 countable). COTUCA rows live in chunk 13.
 *
 * UNICAMP exams completed (Gabriel, 2026-12-26): regular 1ª
 * fase objective 2011-2027 (48 questions 2011-2014, 90
 * 2015-2020, two distinct 72-question exams in 2021, 72
 * 2022-2027; 4 alternatives, canonical Q-pair version) plus
 * Vestibular Indígena 2019-2026 (50 questions), re-extracted
 * from official COMVEST PDFs + gabaritos with emphasis and
 * figure crops; 439 partial rows replaced by 1,708 complete
 * slots (26 booklets, 7 annulled). Seed is now 22,433
 * (official 15,372 incl. 28 annulled, unofficial 7,061);
 * practice counts exclude annulled (22,405 countable).
 * UNICAMP rows live in chunk 14.
 *
 * COTIL exams completed (Gabriel, 2026-12-26): objective
 * booklets 2016-2019 (50 questions, 180 min; 2016 with 5
 * alternatives, 2017-2019 with 4), 2023 (40/4/180) and
 * 2024-2026 (48/4/210), re-extracted from official COTIL PDFs
 * + official gabaritos with emphasis and figure crops; 110
 * partial rows replaced by 384 complete slots (2023 Q23
 * annulled; 2018 Q36 accepts a and b). 2021/2022 had no exam
 * (histórico escolar); 2020 is absent from the official
 * archive. Seed is now 22,707 (official 15,646 incl. 29
 * annulled, unofficial 7,061); practice counts exclude
 * annulled (22,678 countable). COTIL rows live in chunk 15.
 *
 * EsPCEx exams completed (Gabriel, 2026-12-26): every
 * application year 2005-2026, 48 catalog booklets (2005
 * Física/Química/Idioma as Inglês+Espanhol variants sharing
 * common slots 1-28), 2,117 stored rows / 2,103 slots per
 * variant set, re-extracted from official booklets +
 * gabaritos with emphasis and figure crops (2023/2024
 * scanned, text via OCR); 835 partial rows replaced
 * (11 annulled). Seed is now 23,989 (official 16,928 incl.
 * 40 annulled, unofficial 7,061); practice counts exclude
 * annulled (23,949 countable). EsPCEx rows live in chunk 16.
 *
 * UPE completion (Gabriel, 2026-12-26): SSA1/SSA2/SSA3 dia 1+2,
 * processo 2013-2027 (90 booklets), re-extracted from official
 * booklets + definitive gabaritos with emphasis and figure
 * crops; 855 partial rows replaced by 4,464 rows (125 annulled,
 * 3 double-answer). Retry of the 4 partial catalog entries
 * (same day, Gabriel): 2026 SSA2 dia 2 complete 45/45 and
 * 2025 SSA3 dia 1 complete Ingles/Espanhol 45/45 by visual
 * transcription of the official scans, contaminated neighbours
 * repaired the same way; 2022 SSA2 dia 2 gained the 7
 * text-complete slots from the official UPE mirror; Gabriel
 * then supplied a complete re-typeset copy (2026-12-26):
 * Q1-30 re-extracted clean from it (the official text layer
 * garbles them), the 9 figure slots completed with crops
 * from the copy, booklet complete 46/46, UPE 135/135.
 * UPE is now 4,493 rows (126 annulled). Seed is now 27,627
 * (official 20,566 incl. 166 annulled, unofficial 7,061);
 * practice counts exclude annulled (27,461 countable).
 * UPE rows live in chunk 17, license index 11.
 */
import { inflateRaw, normalizeSearchText, type Question, type Subject } from "@study-platform/core";
import {
  EXPANDED_BANCAS,
  isMergedQuestion,
  type QuestionCandidate,
} from "@study-platform/discovery";

import { decodeBase64 } from "../services/base64";
import { mergeSeedCandidates } from "./content-pack-logic";
import { seedCountKey } from "./seed-count-logic";
import { existingExternalIds } from "../services/discovery-logic";

export const QUESTION_SEED_COUNT = 27_627;
export const QUESTION_SEED_OFFICIAL_COUNT = 20_566;
export const QUESTION_SEED_UNOFFICIAL_COUNT = 7_061;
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
   * Restricted area-only surface (idea 8, tuple field 19): area
   * proven, discipline unproven — excluded from subject pools,
   * Fixação and per-subject stats (fill-logic candidateMaterias).
   */
  restrictedSurface?: boolean;
  /**
   * Officially annulled booklet slot (tuple field 20): payload
   * correctIndex is null. Occupies its past-exam slot only —
   * excluded from the virtual bank, drawn modes and counts.
   */
  annulled?: boolean;
  /**
   * Compact duplicate hash of the normalized prompt, precomputed
   * once at decode. The normalized prompt itself used to be
   * retained per row — a second ~10M-char copy of every stem that
   * helped OOM-crash Expo Go at 22k rows (2026-12-26). Dedup only
   * ever compares equality, so the 44-bit hash (same key as the
   * counts index) is enough; search normalizes on demand into a
   * bounded cache instead of priming one haystack per row.
   */
  promptHash?: string;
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
  economia: "Economia",
  contabilidade: "Contabilidade",
  "direito-constitucional": "Direito Constitucional",
  "direito-administrativo": "Direito Administrativo",
  "direito-penal": "Direito Penal",
  "direito-civil": "Direito Civil",
  // Grouped OAB subjects (idea 8, seed-only like economia/frances:
  // synthetic bank subjects, never catalog subjects; the exact OAB
  // discipline rides in each row's provenanceNote).
  "etica-profissional": "Ética Profissional",
  "direito-processual-civil": "Direito Processual Civil",
  "direito-processual-penal": "Direito Processual Penal",
  "direito-do-trabalho": "Direito do Trabalho",
  "direito-empresarial": "Direito Empresarial",
  "direito-tributario-financeiro": "Direito Tributário e Financeiro",
  "direitos-especiais": "Direitos Especiais",
  "filosofia-do-direito": "Filosofia do Direito",
  // Restricted area-only subjects (idea 8): proven exam area /
  // macro part, unproven discipline. Bank grouping only.
  "area-linguagens": "Linguagens (área)",
  "area-ciencias-humanas": "Ciências Humanas (área)",
  "area-ciencias-natureza": "Ciências da Natureza (área)",
  "area-matematica": "Matemática (área)",
  "area-unb-humanidades": "Humanidades (UnB, área)",
  "area-unb-natureza-matematica": "Natureza e Matemática (UnB, área)",
  geral: "Geral",
};

/** Display name for a restricted row's proven area (bank grouping). */
const RESTRICTED_AREA_NAMES: Record<string, string> = {
  linguagens: "Linguagens (área)",
  ciencias_humanas: "Ciências Humanas (área)",
  ciencias_natureza: "Ciências da Natureza (área)",
  matematica: "Matemática (área)",
  unb_humanidades: "Humanidades (UnB, área)",
  unb_natureza_matematica: "Natureza e Matemática (UnB, área)",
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
  // Restricted rows group under their proven area, never under a
  // guessed discipline (idea 8), whatever the subject slug says.
  if (candidate.restrictedSurface) {
    return (
      (candidate.area ? RESTRICTED_AREA_NAMES[candidate.area] : undefined) ??
      "Área da prova (disciplina não provada)"
    );
  }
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
  "Prova oficial ENEM (INEP) · direitos da banca · estudo com atribuição",
  "Prova oficial FUVEST · direitos da banca · estudo com atribuição",
  "Prova oficial COTUCA · direitos da banca · estudo com atribuição",
  "Prova oficial UNICAMP (Comvest) · direitos da banca · estudo com atribuição",
  "Prova oficial COTIL · direitos da banca · estudo com atribuição",
  "Prova oficial EsPCEx · direitos da banca · estudo com atribuição",
  "Prova oficial UPE (SSA) · direitos da banca · estudo com atribuição",
  // Index 12 (2026-12-30): CEFET-MG covers expressly allow
  // reproduction "apenas para fins didáticos, desde que citada
  // a fonte". Append-only, but installed 0.4 does not know this
  // index: a tuple carrying it is quarantined at decode there,
  // and a content pack containing such rows is rejected whole
  // (decoded rows !== declared rows). A pack targeting 0.4
  // must therefore keep license <= 11 (the 444 embedded
  // CEFET-MG rows use index 2) and carry the didactic-
  // reproduction notice in attribution/provenance; rows move
  // to index 12 only via a later tombstone-replacement pack
  // gated by minAppVersion, or seed consolidation in an APK
  // that already carries this registration.
  "Prova oficial CEFET-MG · reprodução apenas para fins didáticos, citada a fonte",
] as const;
const SEED_DIFFICULTIES = ["easy", "medium", "hard"] as const;

type SeedTuple = [
  provider: number,
  externalId: string,
  type: number,
  prompt: string,
  difficulty: number,
  payload: (string | number | null)[] | boolean,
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
  secondarySubject?: string | null,
  /** Field 19 (idea 8): "area-only" = restricted surface. */
  restrictedSurface?: string | null,
  /** Field 20 (past exams): "annulled" = officially voided slot. */
  annulled?: string | null,
  /** Field 21 (past exams): extra officially accepted indices. */
  alsoCorrectIndices?: number[] | null,
];

/**
 * Validate one seed tuple (audit 2026-12-24): invalid rows are
 * skipped, never fabricated into official/medium/true-false
 * defaults. Provider/tier must agree — an unofficial provider
 * claiming official tier is demoted to unofficial (marking and
 * dedup key off tier), and vice versa.
 */
function tupleToCandidate(tuple: SeedTuple): SeedCandidate | null {
  if (!Array.isArray(tuple) || tuple.length < 17) return null;
  const providerId = SEED_PROVIDERS[tuple[0]];
  const difficulty = SEED_DIFFICULTIES[tuple[4]];
  const license = SEED_LICENSES[tuple[7]];
  if (!providerId || !difficulty || !license) return null;
  if (typeof tuple[1] !== "string" || tuple[1].trim().length === 0) return null;
  if (typeof tuple[3] !== "string" || tuple[3].trim().length === 0 || tuple[3].length > 10_000) {
    return null;
  }
  if (tuple[2] !== 0 && tuple[2] !== 1) return null;
  const type = tuple[2] === 0 ? "multiple_choice" : "true_false";
  // Annulled flag (past exams): unknown flags quarantine the
  // row, and the flag must agree with a null correctIndex —
  // neither a keyless row without the flag nor a flagged row
  // carrying a key ever decodes.
  if (tuple[19] !== undefined && tuple[19] !== null && tuple[19] !== "annulled") return null;
  const annulled = tuple[19] === "annulled";
  let payload: Question["payload"];
  if (type === "multiple_choice") {
    if (!Array.isArray(tuple[5]) || tuple[5].length < 3) return null;
    const options = tuple[5].slice(0, -1);
    const correctIndex = tuple[5].at(-1);
    if (
      options.length < 2 ||
      options.length > 10 ||
      // Mirror the question schema (optionText max 2000): a row
      // whose option swallowed following booklet pages (ENEM Q45
      // + redação instructions, 2026-12-26) must quarantine at
      // decode, never reach materialization and kill the whole
      // booklet opening with a schema throw.
      options.some(
        (option) =>
          typeof option !== "string" || option.trim().length === 0 || option.trim().length > 2_000,
      ) ||
      (annulled
        ? correctIndex !== null
        : !Number.isInteger(correctIndex) ||
          (correctIndex as number) < 0 ||
          (correctIndex as number) >= options.length)
    ) {
      return null;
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
      return null;
    }
    payload = {
      options: options as string[],
      correctIndex: annulled ? null : (correctIndex as number),
      ...(also.length > 0 ? { alsoCorrectIndices: also } : {}),
    };
  } else if (annulled) {
    return null;
  } else {
    if (typeof tuple[5] !== "boolean") return null;
    payload = { correct: tuple[5] };
  }
  // Subject gate (audit 2026-12-24): unknown subject/catalog labels
  // are quarantined at decode, never masked as "Geral".
  if (!(tuple[11] in SEED_SUBJECT_NAMES) || tuple[11] === "geral") return null;
  if (tuple[15] !== null && !(tuple[15] in SEED_SUBJECT_NAMES)) return null;
  // Unknown restricted-surface flags quarantine the row: a flag we
  // cannot interpret must never silently become a subject pool row.
  if (tuple[18] !== undefined && tuple[18] !== null && tuple[18] !== "area-only") return null;
  if (
    tuple[10] !== null &&
    (!Number.isInteger(tuple[10]) || tuple[10] < 1900 || tuple[10] > 2100)
  ) {
    return null;
  }
  const officialProvider = providerId === "expanded-bank" || providerId === "official-archive";
  return {
    promptHash: seedCountKey(normalizeSearchText(tuple[3])),
    merged: isMergedQuestion(
      tuple[3],
      type === "multiple_choice" ? (payload as { options: string[] }).options : undefined,
    ),
    providerId,
    externalId: tuple[1],
    type,
    prompt: tuple[3],
    difficulty,
    payload,
    attribution: tuple[6],
    license,
    sourceUrl: tuple[8],
    bancaNome: tuple[9],
    year: tuple[10],
    subjects:
      tuple[17] && tuple[17] in SEED_SUBJECT_NAMES && tuple[17] !== tuple[11]
        ? [tuple[11], tuple[17]]
        : [tuple[11]],
    area: tuple[12],
    provenanceTier: officialProvider ? "official" : "unofficial",
    sourceName: tuple[14],
    catalogSubjectId: tuple[15],
    provenanceNote: tuple[16],
    restrictedSurface: tuple[18] === "area-only",
    annulled,
  };
}

function parseSeedLine(line: string): SeedCandidate | null {
  try {
    return tupleToCandidate(JSON.parse(line) as SeedTuple);
  } catch {
    return null;
  }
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
    if (line) {
      const candidate = parseSeedLine(line);
      if (candidate) rows.push(candidate);
    }
  }
  return rows;
}

let cachedCandidates: SeedCandidate[] | null = null;
let cachedLoad: Promise<SeedCandidate[]> | null = null;
/**
 * Bumped by releaseQuestionSeedMemory(): a decode that was in
 * flight when memory was released still resolves for its caller,
 * but must not re-retain the full bank behind their back.
 */
let seedCacheGeneration = 0;
let seedBankCache: { key: string; bank: SeedBank } | null = null;

const SEED_CHUNK_LOADERS: (() => Promise<Record<string, string>>)[] = [
  () => import("./question-seed/chunk-0"),
  () => import("./question-seed/chunk-1"),
  () => import("./question-seed/chunk-2"),
  () => import("./question-seed/chunk-3"),
  () => import("./question-seed/chunk-4"),
  () => import("./question-seed/chunk-5"),
  () => import("./question-seed/chunk-6"),
  () => import("./question-seed/chunk-7"),
  () => import("./question-seed/chunk-8"),
  () => import("./question-seed/chunk-9"),
  () => import("./question-seed/chunk-10"),
  () => import("./question-seed/chunk-11"),
  () => import("./question-seed/chunk-12"),
  () => import("./question-seed/chunk-13"),
  () => import("./question-seed/chunk-14"),
  () => import("./question-seed/chunk-15"),
  () => import("./question-seed/chunk-16"),
  () => import("./question-seed/chunk-17"),
];

export const QUESTION_SEED_CHUNK_COUNT = SEED_CHUNK_LOADERS.length;

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Chunk imports are split bundles: in Expo Go each one is fetched
 * from the dev server on first use, so a tunnel drop mid-load
 * (2026-12-26: chunks 0-5 arrived, the tunnel closed, and Provas
 * anteriores latched its generic error) rejects the import even
 * though the seed itself is fine. Retry with backoff spanning a
 * tunnel restart (~12-19s) instead of failing the whole catalog;
 * in a release build the import is local and succeeds first try.
 */
export const SEED_CHUNK_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 12_000] as const;

export async function loadSeedChunkWithRetry<T>(
  load: () => Promise<T>,
  delaysMs: readonly number[] = SEED_CHUNK_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      lastError = error;
      const delay = delaysMs[attempt];
      if (delay === undefined) break;
      await sleep(delay);
    }
  }
  throw lastError;
}

/**
 * Lazily load + decode the embedded seed (once per app run).
 * Parts decode one at a time with a yield between them so the
 * bank screen stays responsive while the full bank materializes.
 */
export async function loadQuestionSeedCandidates(options?: {
  /** Rows parsed between UI yields; low-end warmup uses fewer. */
  sliceSize?: number;
}): Promise<SeedCandidate[]> {
  if (cachedCandidates) return cachedCandidates;
  // Bank/session/warmup can ask at the same time; one shared
  // decode, never two full-bank parses racing on the JS thread.
  // The first caller sets the slice size, so low-end warmup starts
  // early with small slices instead of freezing in large ones.
  if (!cachedLoad) {
    const generation = seedCacheGeneration;
    cachedLoad = loadQuestionSeedCandidatesOnce(options?.sliceSize)
      .then((candidates) => {
        if (generation === seedCacheGeneration) cachedCandidates = candidates;
        return candidates;
      })
      .catch((error) => {
        if (generation === seedCacheGeneration) cachedLoad = null;
        throw error;
      });
  }
  return cachedLoad;
}

/**
 * Drop every module-level seed retention (decoded candidates +
 * virtual bank). The decoded bank is ~32M chars of strings; it
 * must not ride along for the whole app run after the surface
 * that needed it (bank / session fill) is gone — that retention
 * is what OOM-crashed Expo Go when Provas anteriores then tried
 * to decode on top of it (2026-12-26). Callers holding the array
 * keep working; the next load re-decodes.
 */
export function releaseQuestionSeedMemory(): void {
  seedCacheGeneration += 1;
  cachedCandidates = null;
  cachedLoad = null;
  seedBankCache = null;
}

/** Background warmup for session/bank; never blocks the hub. */
export function warmQuestionSeedCandidates(lowEnd = false): void {
  void loadQuestionSeedCandidates({ sliceSize: lowEnd ? 100 : 250 }).catch(() => undefined);
}

async function loadQuestionSeedCandidatesOnce(sliceSize = 250): Promise<SeedCandidate[]> {
  const rowsPerSlice = Math.max(50, Math.min(400, Math.floor(sliceSize) || 250));
  const embedded: SeedCandidate[] = [];
  const candidates = embedded;
  for (const load of SEED_CHUNK_LOADERS) {
    const module = await loadSeedChunkWithRetry(load);
    await yieldToUi();
    const lines = decodeSeedPartLines(Object.values(module)[0] as string);
    // Parse + index in slices with yields: one chunk is ~2.3k rows
    // of JSON.parse/normalize/regex, which used to freeze the UI
    // (and the island animation) for the whole chunk. Low-end
    // warmup uses 100-row slices so a weak phone stays responsive.
    for (let start = 0; start < lines.length; start += rowsPerSlice) {
      const end = Math.min(lines.length, start + rowsPerSlice);
      for (let index = start; index < end; index += 1) {
        const line = lines[index];
        if (line) {
          const candidate = parseSeedLine(line);
          if (candidate) candidates.push(candidate);
        }
      }
      await yieldToUi();
    }
  }
  // Content packs (2026-12-27): downloaded delta boards merge
  // over the embedded bank; tombstones/replacements apply in
  // pack order. A corrupt pack file reads as no pack — the
  // embedded bank always stands on its own.
  // Dynamic import: the store pulls expo-file-system, which must
  // stay out of this module's static graph (logic tests, hub
  // cold start). Packs are an async surface anyway.
  try {
    const { loadActiveContentPacks, loadContentPackChunkTexts } =
      await import("./content-pack-store");
    const active = loadActiveContentPacks();
    if (!active) return embedded;
    const packSources = [];
    for (const pack of active.packs) {
      const packCandidates: SeedCandidate[] = [];
      for (const chunkText of await loadContentPackChunkTexts(pack)) {
        packCandidates.push(...decodeQuestionSeedPart(chunkText));
        await yieldToUi();
      }
      packSources.push({ tombstones: pack.tombstones, candidates: packCandidates });
    }
    return mergeSeedCandidates(embedded, packSources);
  } catch {
    return embedded;
  }
}

/** A seed row addressed by the past-exam index (chunk + external id). */
export interface SeedCandidateRef {
  externalId: string;
  chunkIndex: number;
  /** Set when the slot lives in a downloaded content pack. */
  packVersion?: number | undefined;
}

/**
 * Decode ONLY the rows a past-exam booklet needs, from only the
 * chunk(s) holding them (a complete booklet lives in 1 chunk,
 * partials in at most 3). The rest of each chunk is scanned by
 * external id without JSON-parsing prompts, nothing is retained
 * in the full-bank cache, and a ref whose row vanished (stale
 * index) simply yields no candidate — the slot is reported
 * dropped, never filled with a wrong question.
 */
export async function loadQuestionSeedCandidatesByRef(
  refs: readonly SeedCandidateRef[],
): Promise<Map<string, SeedCandidate>> {
  const wanted = new Map<string, SeedCandidate>();
  if (refs.length === 0) return wanted;
  if (cachedCandidates) {
    const wantedIds = new Set(refs.map((ref) => ref.externalId));
    for (const candidate of cachedCandidates) {
      if (wantedIds.has(candidate.externalId) && !wanted.has(candidate.externalId)) {
        wanted.set(candidate.externalId, candidate);
      }
    }
    // Never return early on a partial cache hit (Gabriel,
    // 2026-12-31: CEFET-MG would not open): the cache may be
    // the embedded-only bank while the entry's slots live in a
    // content pack (or the merged bank while the entry is the
    // embedded partial). Refs the cache does not hold fall
    // through to pack/embedded chunk decode below.
    if (refs.every((ref) => wanted.has(ref.externalId))) return wanted;
  }
  const store = await import("./content-pack-store").catch(() => null);
  const loadContentPackChunkText = store?.loadContentPackChunkText;
  // QA 2026-12-31: pack refs used to rescan the whole chunk
  // per ref (60-90 refs x 660 lines of regex+JSON.parse on the
  // JS thread when opening a CEFET/IFSC booklet). Group by
  // chunk, one pass, yields like the embedded branch.
  const packRefsByChunk = new Map<string, { packVersion: number; chunkIndex: number; ids: Set<string> }>();
  for (const ref of refs) {
    if (ref.packVersion === undefined || wanted.has(ref.externalId)) continue;
    const key = `${ref.packVersion}:${ref.chunkIndex}`;
    const group = packRefsByChunk.get(key) ?? {
      packVersion: ref.packVersion,
      chunkIndex: ref.chunkIndex,
      ids: new Set<string>(),
    };
    group.ids.add(ref.externalId);
    packRefsByChunk.set(key, group);
  }
  for (const group of packRefsByChunk.values()) {
    const text = loadContentPackChunkText
      ? await loadContentPackChunkText(group.packVersion, group.chunkIndex)
      : null;
    if (!text) continue;
    await yieldToUi();
    const lines = decodeSeedPartLines(text);
    let scanned = 0;
    for (const line of lines) {
      if (!line) continue;
      const idMatch = line.match(/^\[\s*\d+\s*,\s*("(?:\\.|[^"\\])*")/);
      if (!idMatch) continue;
      let externalId: string;
      try {
        externalId = JSON.parse(idMatch[1]!) as string;
      } catch {
        continue;
      }
      if (!group.ids.has(externalId) || wanted.has(externalId)) continue;
      const candidate = parseSeedLine(line);
      if (candidate && candidate.externalId === externalId) {
        wanted.set(externalId, candidate);
      }
      scanned += 1;
      if (scanned % 25 === 0) await yieldToUi();
    }
    await yieldToUi();
  }
  const refsByChunk = new Map<number, Set<string>>();
  for (const ref of refs) {
    if (ref.packVersion !== undefined) continue;
    // An explicitly referenced embedded slot decodes even if a
    // pack tombstoned it: the catalog already filters the
    // current state, and an entry built before a reinstall
    // must still open its partial booklet (2026-12-31).
    if (wanted.has(ref.externalId)) continue;
    const ids = refsByChunk.get(ref.chunkIndex) ?? new Set<string>();
    ids.add(ref.externalId);
    refsByChunk.set(ref.chunkIndex, ids);
  }
  for (const [chunkIndex, ids] of [...refsByChunk.entries()].sort((a, b) => a[0] - b[0])) {
    const load = SEED_CHUNK_LOADERS[chunkIndex];
    if (!load) continue;
    const module = await loadSeedChunkWithRetry(load);
    await yieldToUi();
    const lines = decodeSeedPartLines(Object.values(module)[0] as string);
    let scanned = 0;
    for (const line of lines) {
      if (!line) continue;
      // Tuple JSON starts [provider,"externalId",...]: read the id
      // without parsing the prompt/options of unwanted rows.
      // Tuple lines are JSON with generator-dependent spacing
      // (`[4,"id"` compact vs `[4, "id"` spaced, 2026-12-26:
      // the spaced form matched nothing, every booklet decoded
      // zero rows and failed to open) — allow whitespace.
      const idMatch = line.match(/^\[\s*\d+\s*,\s*("(?:\\.|[^"\\])*")/);
      if (!idMatch) continue;
      let externalId: string;
      try {
        externalId = JSON.parse(idMatch[1]!) as string;
      } catch {
        continue;
      }
      if (!ids.has(externalId) || wanted.has(externalId)) continue;
      const candidate = parseSeedLine(line);
      if (candidate && candidate.externalId === externalId) {
        wanted.set(externalId, candidate);
      }
      scanned += 1;
      if (scanned % 50 === 0) await yieldToUi();
    }
    await yieldToUi();
  }
  return wanted;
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
    seedCountKey([...savedExternalIds].sort().join("|")),
    savedExternalIds.size,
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
    const key = candidate.restrictedSurface
      ? `restricted:${candidate.area ?? "area"}`
      : (candidate.catalogSubjectId ?? candidate.subjects[0] ?? "geral");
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

  // Within-seed + local dedup (audit 2026-12-24): duplicate
  // external ids or same stem+options rows enter the virtual bank
  // once, official copy winning; a seed copy of a locally saved
  // question (same stem+options) is excluded even when its
  // external id differs. Key keeps raw options so sign variants
  // ("-2" vs "2") stay distinct.
  // Compact hash keys only: the previous prompt+options string
  // keys materialized ~16M chars retained in the winner map for
  // the whole build (memory audit 2026-12-26).
  let noPromptCount = 0;
  const dedupKey = (prompt: string | undefined, payload: Question["payload"]): string => {
    if (!prompt) return `\u0000no-prompt-${noPromptCount++}`;
    const options =
      payload && "options" in payload ? [...payload.options].sort().join("\u0001") : "";
    return `${seedCountKey(normalizeSearchText(prompt))}\u0000${seedCountKey(options)}`;
  };
  const localKeys = new Set(
    input.localQuestions.map((question) => dedupKey(question.prompt, question.payload)),
  );
  const winnerByKey = new Map<string, SeedCandidate>();
  const winnerByExternalId = new Map<string, SeedCandidate>();
  for (const candidate of input.candidates) {
    // Annulled slots live only in their past-exam booklet: the
    // bank pool (and every draw from it) never sees them.
    if (candidate.annulled) continue;
    if (savedExternalIds.has(candidate.externalId) || candidate.merged) continue;
    const key = candidate.promptHash
      ? `${candidate.promptHash}\u0000${seedCountKey(candidate.type === "multiple_choice" ? [...(candidate.payload as { options: string[] }).options].sort().join("\u0001") : "")}`
      : dedupKey(candidate.prompt, candidate.payload);
    if (localKeys.has(key)) continue;
    const rank = candidate.provenanceTier === "official" ? 0 : 1;
    const byKey = winnerByKey.get(key);
    if (!byKey || rank < (byKey.provenanceTier === "official" ? 0 : 1)) {
      winnerByKey.set(key, candidate);
    }
    const byId = winnerByExternalId.get(candidate.externalId);
    if (!byId || rank < (byId.provenanceTier === "official" ? 0 : 1)) {
      winnerByExternalId.set(candidate.externalId, candidate);
    }
  }
  const winners = new Set<SeedCandidate>([
    ...[...winnerByKey.values()].filter(
      (candidate) => winnerByExternalId.get(candidate.externalId) === candidate,
    ),
  ]);

  for (const candidate of input.candidates) {
    if (!winners.has(candidate)) continue;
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
): QuestionCandidate & { promptHash?: string; merged?: boolean } {
  return {
    promptHash: seed.promptHash,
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
    // Renderable figure in prompt OR alternatives, markdown or bare
    // (legacy ENEM imports); http/SVG never count as an image.
    hasImages: [
      seed.prompt,
      ...(seed.type === "multiple_choice" ? (seed.payload as { options: string[] }).options : []),
    ].some((text) =>
      /https:\/\/[^\s"')\]]+\.(?:png|jpe?g|gif|webp|bmp)(?:[?#][^\s"')\]]*)?/i.test(text),
    ),
    banca: seedBancaCode(seed),
    bancaNome: seed.bancaNome ?? undefined,
    year: seed.year ?? undefined,
    subjects: seed.subjects,
    area: seed.area ?? undefined,
    provenanceTier: seed.provenanceTier ?? undefined,
    sourceName: seed.sourceName ?? undefined,
    catalogSubjectId: seed.catalogSubjectId ?? undefined,
    provenanceNote: seed.provenanceNote ?? undefined,
    restrictedSurface: seed.restrictedSurface ?? undefined,
    annulled: seed.annulled ?? undefined,
  } as QuestionCandidate;
}

/**
 * Merged bank pool: local saved + virtual seed, local first.
 * Annulled booklet slots (materialized by a past-exam session)
 * never enter the bank pool — no gabarito exists to practice.
 */
export function mergeBankPool(
  localQuestions: readonly Question[],
  seedQuestions: readonly Question[],
): Question[] {
  return [...localQuestions, ...seedQuestions].filter(
    (question) =>
      !(
        question.type === "multiple_choice" &&
        (question.payload as { correctIndex?: unknown }).correctIndex === null
      ),
  );
}
