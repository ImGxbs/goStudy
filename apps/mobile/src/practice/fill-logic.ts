/**
 * Pure fill planning for Praticar session preparation.
 *
 * Draw order (Gabriel's direction, 2026-12-22/23): local bank
 * first, then the expanded official question bank (right banca
 * for the track/subject), then ENEM API, then the unofficial
 * banks (MMMLU/OAB/POSCOMP/Trivia API, labeled "banco não
 * oficial"), then Open Trivia DB, and AI only as the last resort
 * under its unchanged 10% session cap. The expanded bank is keyless and wide, so a
 * normal session never needs AI, rate limits, or API keys.
 *
 * Query minimization: the dataset endpoint is slow, so each mode
 * plans at most ONE expanded-bank batch query (up to 100 rows
 * upstream, up to 60 accepted candidates returned) — Fixação
 * excepted: it plans one targeted query per dataset materia the
 * subject maps to (Ciências EF = ciencias/biologia/fisica/
 * quimica), run in order only while needs stay open, because a
 * primary-materia-only query silently missed every question the
 * dataset classified under a sibling materia.
 *
 * Bank-first (Gabriel, 2026-12-23): the local bank is checked
 * before any extraction and only the missing questions are
 * extracted/saved. Fixação therefore plans need + a small dedup
 * reserve (never the old 45-candidate cache surplus): reserve
 * candidates are saved only if a need is still open after the
 * assigned saves (dedup can block an assigned candidate), and
 * the rest are dropped, not banked. bankFirstReport below
 * records checked/present/new per institution for the session.
 */
import type { Difficulty } from "@study-platform/core";
import {
  ALL_PRACTICE_BANCAS,
  mmmluSubjectsForCatalog,
  triviaCategoriesForCatalog,
  certoErradoBancasForTrack,
  EASY_BANCAS,
  ENEM_AREA_FOR_MATERIA,
  HARD_BANCAS,
  MEDIUM_BANCAS,
  bancasForTrack,
  guessMateria,
  materiaForCatalogSubject,
  materiaKeywordScore,
  materiasForCatalogSubject,
  type EnemDiscipline,
  type QuestionCandidate,
} from "@study-platform/discovery";

import {
  FIXATION_COUNT,
  FIXATION_SHORT_COUNT,
  fixationQuotaFor,
  quotaDeficit,
  type PracticeMode,
} from "./practice-logic";
import { seedCountKey } from "./seed-count-logic";

/* Fixação loading-loop fix (2026-12-23, external ETEC user) -------
 * A vestibulinho Fixação used to sit on the spinner for the whole
 * 150s prepare budget: the expanded plan asked for 45 candidates
 * (cache surplus) and the provider kept walking slow batches
 * chasing that surplus on a thin pool, the difficulty needs could
 * exceed the session's open slots (quota deficit after easy
 * substitution), and the unsatisfiable 5/4/1 ladder (ingresso-
 * técnico bancas are all easy-tier) pushed the remainder into the
 * slow keyless-AI chain. The constants + helpers below bound every
 * leg; preparation always ends with questions or an honest partial
 * / empty state, never an open-ended spinner. */

/** Total watchdog for one Fixação preparation (all sources). */
export const FIXATION_PREPARE_BUDGET_MS = 75_000;
/** Expanded-bank leg cap inside Fixação (one slow batch + margin). */
export const FIXATION_EXPANDED_CAP_MS = 40_000;
/** AI leg cap inside Fixação; at most one generation. */
export const FIXATION_AI_CAP_MS = 30_000;
export const FIXATION_AI_MAX_CALLS = 1;
/**
 * With at least this many questions already in hand, Fixação does
 * not burn the AI chain for slots AI cannot complete anyway (the
 * 10% cap allows 1 AI question in a 10-question session, so at
 * 5-8 in hand AI still leaves a partial; at 9 it completes the
 * session and must run — skipping there was one cause of
 * 9-question Fixação sessions).
 */
export const FIXATION_AI_SKIP_AT = 5;

/**
 * Difficulty needs for Fixação, capped at the session's OPEN slots.
 * Quota deficit alone overstates the need after substitution (8
 * easy drawn => deficit medium 4 + hard 1, but only 2 slots), which
 * sent the fill chain hunting questions the session could not use.
 * Allocation follows the ladder (easy, then medium, then hard).
 * `relaxHard` (vestibulinho: official pool is easy-tier, the hard
 * slot is unsatisfiable there) folds the hard need into medium so
 * a last-resort AI generation is asked for a level-appropriate
 * question instead of a hard one.
 */
export function planFixationNeeds(
  drawn: readonly { difficulty: Difficulty }[],
  options: { relaxHard?: boolean; count?: number | undefined } = {},
): { difficulty: Difficulty; count: number }[] {
  const target = options.count === FIXATION_SHORT_COUNT ? FIXATION_SHORT_COUNT : FIXATION_COUNT;
  const missing = Math.max(0, target - drawn.length);
  if (missing === 0) return [];
  const deficit = quotaDeficit(drawn, fixationQuotaFor(target));
  const needs: { difficulty: Difficulty; count: number }[] = [];
  let left = missing;
  for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
    if (left <= 0) break;
    const count = Math.min(deficit[difficulty], left);
    if (count <= 0) continue;
    const effective = difficulty === "hard" && options.relaxHard ? "medium" : difficulty;
    const existing = needs.find((need) => need.difficulty === effective);
    if (existing) existing.count += count;
    else needs.push({ difficulty: effective, count });
    left -= count;
  }
  return needs;
}

/**
 * True when the AI leg must not run for this Fixação session:
 * a usable partial exists AND the AI allowance cannot complete
 * the session. At have + allowance >= 10 the single capped AI
 * question is exactly the missing one, so it runs.
 */
export function shouldSkipFixationAi(
  have: number,
  aiAllowance = 1,
  target: number = FIXATION_COUNT,
): boolean {
  // Short corrective session (target 5): the same logic scaled —
  // skip only with a usable partial AI cannot complete (have 3,
  // allowance 1 -> 4 < 5 skip; have 4 -> AI completes, run).
  const skipAt = target === FIXATION_SHORT_COUNT ? 3 : FIXATION_AI_SKIP_AT;
  return have >= skipAt && have + Math.max(0, aiAllowance) < target;
}

/* Novelty fill trigger (repetition fix, part A) -----------------------
 * A full session built from already-seen questions is not "ready"
 * in ANY mode (previously only Simulado fetched fresh questions;
 * Fixação/Revisar/Desafie-se/Dia silently reshuffled repeats when
 * the local fresh pool ran out). The service counts drawn repeats
 * against the unified history (attempts + exposure registry +
 * planned daily sets, minus intentional-return exemptions) and
 * expresses them as ordinary fill needs, so replacements arrive
 * through the exact same official-first, vestibulinho-restricted
 * chain as a shortfall — novelty never bypasses a track guard,
 * and seen questions stay the oldest-first refill when sources
 * cannot supply fresh ones. AI generation is skipped for a
 * novelty-only fill of an already-full session (service): AI is
 * the last resort for completing a session, not a novelty
 * substitute for an official question the student has seen. */

export interface NoveltyReplacementGroup {
  subjectId: string;
  difficulty: Difficulty;
  count: number;
}

/**
 * Group repeat questions into per-subject/difficulty replacement
 * counts, preserving first-seen order. Matching the repeat's own
 * subject+difficulty keeps the session's variety and difficulty
 * shape when fresh replacements land.
 */
export function groupNoveltyReplacements(
  repeats: readonly { subjectId: string; difficulty: Difficulty }[],
): NoveltyReplacementGroup[] {
  const groups = new Map<string, NoveltyReplacementGroup>();
  for (const repeat of repeats) {
    const key = `${repeat.subjectId}:${repeat.difficulty}`;
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, { subjectId: repeat.subjectId, difficulty: repeat.difficulty, count: 1 });
  }
  return [...groups.values()];
}

/* Subject adjacency (final local top-up) ------------------------------
 * When the chosen subject's pool is genuinely exhausted after
 * extraction, Fixação tops up from adjacent subjects in the local
 * bank (labeled by subject name on the question + a session
 * notice) instead of starting partial. Adjacency is curricular,
 * same school level only: História<->Geografia (ciências
 * humanas), Português<->Redação/Literatura (linguagens),
 * Ciências EF is already classification-adjacent upstream
 * (biologia/fisica/quimica materias), Matemática has no honest
 * adjacent at fundamental level and stays partial rather than
 * padding with an unrelated subject. */
const ADJACENT_CATALOG_SUBJECTS: Record<string, readonly string[]> = {
  "historia-ef": ["geografia-ef"],
  "geografia-ef": ["historia-ef"],
  "portugues-ef": ["redacao-ef"],
  "redacao-ef": ["portugues-ef"],
  "ingles-ef": ["portugues-ef"],
  historia: ["geografia", "filosofia", "sociologia"],
  geografia: ["historia"],
  filosofia: ["sociologia", "historia"],
  sociologia: ["filosofia", "historia"],
  portugues: ["literatura", "redacao"],
  literatura: ["portugues"],
  redacao: ["portugues", "literatura"],
  fisica: ["quimica", "biologia"],
  quimica: ["fisica", "biologia"],
  biologia: ["quimica", "fisica"],
  ingles: ["portugues"],
  espanhol: ["portugues"],
};

/** Adjacent catalog subjects for the Fixação local top-up. */
export function adjacentCatalogSubjects(catalogSubjectId: string | null): readonly string[] {
  if (!catalogSubjectId) return [];
  return ADJACENT_CATALOG_SUBJECTS[catalogSubjectId] ?? [];
}

/* Bank-first report (Gabriel, 2026-12-23) -----------------------------
 * Checked = local-bank questions examined for the subject before
 * extraction; present = usable ones already banked (deduped,
 * eligible for the draw); missing = open slots extraction may
 * fill; new = questions actually created during preparation
 * (replacements of banked copies and dedup-blocked candidates
 * are NOT new). Per institution = grouped by banca display name,
 * so an ETEC session reports ETEC present/new separately from
 * each similar-pool institution instead of one blended count. */
export interface BankFirstInstitution {
  /** Banca display name, or null for own/manual/AI questions. */
  institution: string | null;
  present: number;
  newCount: number;
}

export interface BankFirstReport {
  target: number;
  checked: number;
  present: number;
  missing: number;
  newCount: number;
  byInstitution: BankFirstInstitution[];
}

export function bankFirstReport(input: {
  target: number;
  checked: number;
  present: readonly { banca?: string | null }[];
  added: readonly { banca?: string | null }[];
  /** Open slots extraction was asked to fill (draw-based: a bank
   * full of hard questions still misses easy/medium slots). */
  missing?: number;
}): BankFirstReport {
  const byInstitution = new Map<string | null, BankFirstInstitution>();
  const entryFor = (banca: string | null | undefined): BankFirstInstitution => {
    const key = banca?.trim() ? banca.trim() : null;
    const existing = byInstitution.get(key);
    if (existing) return existing;
    const created: BankFirstInstitution = { institution: key, present: 0, newCount: 0 };
    byInstitution.set(key, created);
    return created;
  };
  for (const question of input.present) entryFor(question.banca).present += 1;
  for (const question of input.added) entryFor(question.banca).newCount += 1;
  return {
    target: input.target,
    checked: input.checked,
    present: input.present.length,
    missing:
      input.missing ?? Math.max(0, input.target - Math.min(input.present.length, input.target)),
    newCount: input.added.length,
    byInstitution: [...byInstitution.values()].sort(
      (a, b) =>
        b.present + b.newCount - (a.present + a.newCount) ||
        (a.institution ?? "").localeCompare(b.institution ?? ""),
    ),
  };
}

/** Fill sources in order; AI is always last. */
export const FILL_ORDER = ["expanded", "enem", "unofficial", "opentdb", "ai"] as const;
export type FillSource = (typeof FILL_ORDER)[number];

/** What a mode still needs, per subject/difficulty. */
export interface FillNeed {
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  difficulty: Difficulty | "any";
  /** Difficulty to request from AI when difficulty is "any". */
  aiDifficulty?: Difficulty;
  count: number;
  enemDiscipline: EnemDiscipline | null;
  catalogSubjectId: string | null;
  keyword: string | null;
}

export interface ExpandedQueryPlan {
  bancas: readonly string[];
  materia: string | null;
  keyword: string | null;
  difficulty: Difficulty | null;
  count: number;
  /**
   * Stop fetching once this many accepted candidates are in hand;
   * `count` above it is cache surplus only (see port.minCount).
   * Undefined = fetch until `count` (bulk plans, where assignment
   * by materia can waste candidates).
   */
  minCount?: number | undefined;
  seed: string;
  /** targeted = one subject; topic = one module; bulk = assign by materia. */
  kind: "targeted" | "topic" | "bulk";
  /**
   * Strict plans are multiple choice. Certo/errado exists only as
   * the capped fill plan from planCertoErradoQuery (<=20% of the
   * session, vestibulares/ensino-medio only); somatória has no
   * plan at all (no multi-select type yet, never faked as MC).
   */
  formato: "multipla_escolha" | "certo_errado";
  /**
   * Accepted surplus beyond assigned needs. Bulk/daily/review/
   * simulado plans cache it under its subject; Fixação plans use
   * it only as a dedup reserve (saved solely into still-open
   * needs, bank-first: only the missing are extracted).
   */
  surplusCap: number;
  /**
   * Hard cap on candidates this plan may ASSIGN to needs (certo/
   * errado session cap), however many the batch returned.
   * Undefined = needs alone bound assignment.
   */
  maxAssigned?: number | undefined;
  /**
   * Last-resort gate relaxation (planLastResortExpandedQueries
   * only): exactly one of minYear 2000 / minConfidence 70 is set,
   * never both, never on a strict plan.
   */
  minYear?: number | undefined;
  minConfidence?: number | undefined;
  /**
   * Slice 8: banca codes preferred in assignment (institution's
   * own questions first, similar vestibulinho pool after).
   */
  preferredBancas?: readonly string[] | undefined;
}

/**
 * Plan the expanded-bank queries for a mode (one, except Fixação
 * which plans one targeted query per mapped materia — see the
 * header; the service runs them in order and stops as soon as
 * needs close). Returns [] when the bank has nothing honest to
 * offer (e.g. Fixação in Direito, which has no official
 * objective coverage upstream) — preparation then falls through
 * to ENEM/OpenTDB/AI.
 */
export function planExpandedQueries(
  mode: PracticeMode,
  needs: readonly FillNeed[],
  options: { trackId?: string | null; seed: string },
): ExpandedQueryPlan[] {
  const active = needs.filter((need) => need.count > 0);
  if (active.length === 0) return [];
  const total = active.reduce((sum, need) => sum + need.count, 0);
  // Slice 8: a vestibulinho goal restricts EVERY mode's fill to
  // the institution's pool (own banca first, similar ingresso
  // técnico after) — ENEM/vestibular questions are the wrong
  // school level for a 9th-grader, in Fixação as much as Simulado.
  const vestibulinho = (options.trackId ?? "").startsWith("vestibulinho-");
  const poolBancas = vestibulinho ? bancasForTrack(options.trackId ?? "") : null;

  switch (mode) {
    case "fixation": {
      // Every materia the catalog subject maps to, primary first:
      // Ciências EF questions are classified ciencias/biologia/
      // fisica/quimica upstream, and a ciencias-only query missed
      // the sibling-classified majority of the pool. Plans run
      // sequentially in the service and stop once needs close, so
      // a subject the primary materia fills pays for one query.
      const materias = materiasForCatalogSubject(active[0]!.catalogSubjectId);
      if (materias.length === 0) return [];
      // Bank-first: extract only the missing. `count` is the need
      // plus a small dedup reserve (candidates the save path may
      // block as duplicates of banked questions); reserve
      // candidates are saved only into still-open needs and the
      // rest dropped — no 45-question cache surplus chasing.
      const reserve = Math.min(5, Math.max(2, total));
      return materias.map((materia, index) => ({
        bancas: poolBancas ?? ALL_PRACTICE_BANCAS,
        preferredBancas: poolBancas ?? undefined,
        materia,
        keyword: null,
        difficulty: null,
        count: total + reserve,
        // Stop fetching once need + a 2-candidate dedup buffer is
        // selected; the reserve above that is whatever the batch
        // already brought, never a reason to walk more batches.
        minCount: total + 2,
        seed: index === 0 ? options.seed : `${options.seed}:${materia}`,
        kind: "targeted" as const,
        formato: "multipla_escolha" as const,
        surplusCap: reserve,
      }));
    }
    case "challenge": {
      const need = active[0]!;
      const materia = materiaForCatalogSubject(need.catalogSubjectId);
      if (!materia) return [];
      return [
        {
          bancas: poolBancas ? [...poolBancas, "obmep"] : HARD_BANCAS,
          preferredBancas: poolBancas ?? undefined,
          materia,
          keyword: need.topicName,
          difficulty: "hard",
          count: Math.max(10, need.count * 2),
          seed: options.seed,
          kind: "topic",
          formato: "multipla_escolha",
          surplusCap: 0,
        },
      ];
    }
    case "daily":
      if (!active.some((need) => materiaForCatalogSubject(need.catalogSubjectId))) return [];
      return [
        {
          bancas: poolBancas ?? [...EASY_BANCAS, ...MEDIUM_BANCAS],
          preferredBancas: poolBancas ?? undefined,
          materia: null,
          keyword: null,
          difficulty: null,
          count: 30,
          seed: options.seed,
          kind: "bulk",
          formato: "multipla_escolha",
          surplusCap: 10,
        },
      ];
    case "review":
      if (!active.some((need) => materiaForCatalogSubject(need.catalogSubjectId))) return [];
      return [
        {
          bancas: poolBancas ?? ALL_PRACTICE_BANCAS,
          preferredBancas: poolBancas ?? undefined,
          materia: null,
          keyword: null,
          difficulty: null,
          count: Math.min(60, Math.max(20, total * 2)),
          seed: options.seed,
          kind: "bulk",
          formato: "multipla_escolha",
          surplusCap: 10,
        },
      ];
    case "simulado": {
      if (!active.some((need) => materiaForCatalogSubject(need.catalogSubjectId))) return [];
      return [
        {
          bancas: bancasForTrack(options.trackId ?? ""),
          preferredBancas: poolBancas ?? undefined,
          materia: null,
          keyword: null,
          difficulty: null,
          count: Math.min(60, total + 15),
          seed: options.seed,
          kind: "bulk",
          formato: "multipla_escolha",
          surplusCap: 15,
        },
      ];
    }
  }
}

/* Certo/errado capped fill + last-resort relaxation ------------------
 * Bank-maximization audit 2026-12-23 (docs/BANK-EXPANSION-AUDIT.md):
 * the gated certo/errado pool (UnB 2,220 + PAS UnB 2,439 = 4,659
 * server upper bound; accepted standalone yield is far lower) is
 * the largest no-new-type expansion, wired ONLY as a capped fill
 * after the strict multiple-choice leg comes up short. Gate
 * relaxation is small (+261 year>=2000, +246 confidence>=70 gated
 * MC) and exists ONLY as final legs before unofficial/AI. */

/** Certo/errado share cap: at most 20% of the session target. */
export function certoErradoCap(targetCount: number): number {
  if (!Number.isFinite(targetCount) || targetCount <= 0) return 0;
  return Math.floor(targetCount * 0.2);
}

/**
 * Plan the capped certo/errado fill, or null when it must not run:
 * track is not vestibulares/ensino-medio (concursos excluded —
 * UnB/PAS items are vestibular questions, never relabeled as
 * concursos; vestibulinho/ENEM excluded by level/format),
 * Desafie-se (hard multiple-choice module work), no open needs, or
 * the session already holds its 20% certo/errado share.
 * Ensino-medio draws PAS UnB only (seriado); vestibulares draws
 * UnB + PAS UnB. Surplus is never cached: banking certo/errado
 * surplus would let later local draws exceed the cap.
 */
export function planCertoErradoQuery(
  mode: PracticeMode,
  needs: readonly FillNeed[],
  options: {
    trackId?: string | null;
    seed: string;
    targetCount: number;
    /** Certo/errado questions already in the drawn session. */
    alreadyDrawnCertoErrado?: number;
  },
): ExpandedQueryPlan | null {
  if (mode === "challenge") return null;
  const bancas = certoErradoBancasForTrack(options.trackId);
  if (bancas.length === 0) return null;
  const active = needs.filter((need) => need.count > 0);
  if (active.length === 0) return null;
  const allowance = Math.min(
    certoErradoCap(options.targetCount) - (options.alreadyDrawnCertoErrado ?? 0),
    active.reduce((sum, need) => sum + need.count, 0),
  );
  if (allowance <= 0) return null;
  const targeted = mode === "fixation";
  const materia = targeted ? materiaForCatalogSubject(active[0]!.catalogSubjectId) : null;
  if (targeted && !materia) return null;
  if (!targeted && !active.some((need) => materiaForCatalogSubject(need.catalogSubjectId))) {
    return null;
  }
  return {
    bancas,
    materia,
    keyword: null,
    difficulty: null,
    // Bulk assignment by materia wastes candidates, so fetch a
    // buffer above the allowance; minCount stops the slow batches
    // once allowance + dedup buffer is in hand. Assignment itself
    // is hard-capped at the allowance (maxAssigned).
    count: Math.min(30, allowance * 2 + 4),
    minCount: allowance + 2,
    seed: `${options.seed}:certo-errado`,
    kind: targeted ? "targeted" : "bulk",
    formato: "certo_errado",
    surplusCap: 0,
    maxAssigned: allowance,
  };
}

/**
 * Plan the last-resort relaxed legs, in order: (1) year >= 2000
 * with confidence still >= 80, then (2) confidence >= 70 with year
 * still >= 2005. One gate at a time, never both; the service runs
 * each only while needs remain after strict official + ENEM, i.e.
 * as the final official legs before unofficial/AI. Never for
 * Desafie-se or the ENEM simulado core. Bancas/kind mirror the
 * mode's strict plan (track pool for simulado, subject pool for
 * Fixação, vestibulinho pool stays level-restricted); surplus is
 * never cached, so relaxed rows cannot flood later local draws.
 * Year relaxation gains nothing for vestibulares/ensino-medio/
 * vestibulinho upstream (+0) and confidence gains are small
 * everywhere — these legs exist for thin pools (concursos
 * year +171, ensino-fundamental year +90 gated MC), not as
 * coverage, and every admitted row carries a provenance note.
 */
export function planLastResortExpandedQueries(
  mode: PracticeMode,
  needs: readonly FillNeed[],
  options: { trackId?: string | null; seed: string },
): ExpandedQueryPlan[] {
  if (mode === "challenge" || options.trackId === "enem") return [];
  const active = needs.filter((need) => need.count > 0);
  if (active.length === 0) return [];
  const base = planExpandedQueries(mode, active, options)[0];
  if (!base) return [];
  const total = active.reduce((sum, need) => sum + need.count, 0);
  const shared: ExpandedQueryPlan = {
    ...base,
    formato: "multipla_escolha",
    count: Math.min(60, total + 5),
    minCount: total,
    surplusCap: 0,
    maxAssigned: total,
  };
  return [
    { ...shared, seed: `${options.seed}:last-resort-year`, minYear: 2000 },
    { ...shared, seed: `${options.seed}:last-resort-confidence`, minConfidence: 70 },
  ];
}

/**
 * Materias a candidate can be assigned under (declared or guessed).
 * Restricted area-only rows (idea 8: proven area, unproven
 * discipline) have NO assignable materia — the guessed primary
 * subject recorded in provenance must never pollute Fixação,
 * subject assignment or per-subject stats.
 */
export function candidateMaterias(candidate: QuestionCandidate): string[] {
  if (candidate.restrictedSurface) return [];
  const declared = candidate.subjects ?? [];
  if (declared.length > 0) return [...declared];
  const guessed = guessMateria(candidate.prompt);
  return guessed ? [guessed] : [];
}

function needMatchesCandidate(need: FillNeed, candidate: QuestionCandidate): boolean {
  // Restricted rows match no subject need, not even through the
  // area+keyword path below: there is no banca/area-only simulado
  // surface in the fill logic, so they stay seed/bank-only.
  if (candidate.restrictedSurface) return false;
  const needMaterias = materiasForCatalogSubject(need.catalogSubjectId);
  if (needMaterias.length === 0) return false;
  const candidateList = candidateMaterias(candidate);
  if (candidateList.some((materia) => needMaterias.includes(materia))) return true;
  // ENEM rows declare area, not materia: area match plus keyword
  // support places the question in the right subject of the area.
  if (candidate.area) {
    return needMaterias.some(
      (materia) =>
        ENEM_AREA_FOR_MATERIA[materia] === candidate.area &&
        materiaKeywordScore(candidate.prompt, materia) >= 1,
    );
  }
  return false;
}

export interface ExpandedAssignment {
  /** Candidates assigned per need index (fills that need's quota). */
  perNeed: Map<number, QuestionCandidate[]>;
  /** Surplus to cache under a need's subject (does not fill quota). */
  surplus: { needIndex: number; candidates: QuestionCandidate[] }[];
  unassigned: number;
}

/**
 * Assign accepted candidates to fill needs. Targeted/topic plans
 * are already subject-filtered upstream, so assignment is by
 * difficulty; bulk plans assign by materia/area to the right
 * subject. Surplus (accepted beyond quota) is cached under its
 * subject up to the plan cap — except topic plans, where off-module
 * surplus would pollute the module pool and is dropped.
 */
export function assignExpandedCandidates(
  rawCandidates: readonly QuestionCandidate[],
  needs: readonly FillNeed[],
  plan: ExpandedQueryPlan,
): ExpandedAssignment {
  // Slice 8: institution's own questions fill quotas first;
  // similar-pool questions only take the remaining slots.
  const preferred = plan.preferredBancas ?? [];
  const candidates =
    preferred.length === 0
      ? rawCandidates
      : [...rawCandidates].sort((a, b) => {
          const rank = (candidate: QuestionCandidate) => {
            const index = candidate.banca ? preferred.indexOf(candidate.banca) : -1;
            return index === -1 ? preferred.length : index;
          };
          return rank(a) - rank(b);
        });
  const perNeed = new Map<number, QuestionCandidate[]>();
  const surplusByNeed = new Map<number, QuestionCandidate[]>();
  const remaining = needs.map((need) => Math.max(0, need.count));
  let surplusTotal = 0;
  let assignedTotal = 0;
  let unassigned = 0;

  const push = (map: Map<number, QuestionCandidate[]>, index: number, c: QuestionCandidate) => {
    const list = map.get(index) ?? [];
    list.push(c);
    map.set(index, list);
  };

  for (const candidate of candidates) {
    // Restricted area-only rows are never assigned to a subject
    // need (targeted/topic plans included) nor cached as surplus.
    // Annulled booklet slots (no gabarito) likewise never assign.
    if (candidate.restrictedSurface || candidate.annulled) {
      unassigned += 1;
      continue;
    }
    const matching = needs
      .map((need, index) => ({ need, index }))
      .filter(({ need }) => plan.kind !== "bulk" || needMatchesCandidate(need, candidate));
    if (matching.length === 0) {
      unassigned += 1;
      continue;
    }
    const withRoom = matching.filter(({ index }) => remaining[index]! > 0);
    const exact = withRoom.find(
      ({ need }) => need.difficulty === "any" || need.difficulty === candidate.difficulty,
    );
    const chosen = exact ?? withRoom[0];
    if (chosen && (plan.maxAssigned === undefined || assignedTotal < plan.maxAssigned)) {
      push(perNeed, chosen.index, candidate);
      remaining[chosen.index]! -= 1;
      assignedTotal += 1;
      continue;
    }
    if (surplusTotal < plan.surplusCap) {
      push(surplusByNeed, matching[0]!.index, candidate);
      surplusTotal += 1;
    } else {
      unassigned += 1;
    }
  }

  return {
    perNeed,
    surplus: [...surplusByNeed.entries()].map(([needIndex, list]) => ({
      needIndex,
      candidates: list,
    })),
    unassigned,
  };
}

/* Unofficial banks (2026-12-23) ----------------------------------------
 * Fill after official (expanded + ENEM), before OpenTDB/AI. Every
 * candidate is declared unofficial and labeled "Não oficial ·
 * {source}"; dedup vs the official bank runs in the save path and
 * the official copy wins. Track guards: never vestibulinho core
 * (wrong level/context) and never ENEM-simulado core (not ENEM
 * style) for MMMLU/Trivia — OAB/POSCOMP subjects do not occur in
 * those tracks either, so the whole leg is skipped there. */

export type UnofficialProviderId = "mmmlu" | "oab" | "poscomp" | "trivia-api";

export interface UnofficialFillPlan {
  providerId: UnofficialProviderId;
  catalogSubjectId: string;
  /** Indexes into the needs array this plan can fill. */
  needIndexes: number[];
  /** Total open slots across those needs at plan time. */
  count: number;
  difficulty: Difficulty | null;
  keyword: string | null;
}

const DIREITO_CATALOG = new Set([
  "direito-constitucional",
  "direito-administrativo",
  "direito-penal",
  "direito-civil",
]);

/** Providers that honestly cover a catalog subject, in fill order. */
export function unofficialProvidersForCatalog(
  catalogSubjectId: string | null,
): UnofficialProviderId[] {
  if (!catalogSubjectId) return [];
  if (DIREITO_CATALOG.has(catalogSubjectId)) return ["oab"];
  if (catalogSubjectId === "informatica") return ["mmmlu", "poscomp"];
  const providers: UnofficialProviderId[] = [];
  if (mmmluSubjectsForCatalog(catalogSubjectId).length > 0) providers.push("mmmlu");
  if (triviaCategoriesForCatalog(catalogSubjectId).length > 0) providers.push("trivia-api");
  return providers;
}

/**
 * Plan the unofficial leg: one grouped call per provider+catalog
 * subject (needs still open after official), pt-BR sources before
 * the English Trivia API. Empty for vestibulinho fills and for
 * ENEM simulado core. The service re-checks remaining counts
 * before each call, so a second provider for the same subject
 * (POSCOMP after MMMLU) only runs when slots are still open.
 */
export function planUnofficialFill(
  mode: PracticeMode,
  needs: readonly FillNeed[],
  options: { trackId?: string | null },
): UnofficialFillPlan[] {
  const trackId = options.trackId ?? "";
  if (trackId.startsWith("vestibulinho-")) return [];
  if (mode === "simulado" && trackId === "enem") return [];
  const grouped = new Map<string, UnofficialFillPlan>();
  needs.forEach((need, index) => {
    if (need.count <= 0 || !need.catalogSubjectId) return;
    for (const providerId of unofficialProvidersForCatalog(need.catalogSubjectId)) {
      const key = `${providerId}:${need.catalogSubjectId}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.needIndexes.push(index);
        existing.count += need.count;
        if (existing.difficulty !== need.difficulty) existing.difficulty = null;
        existing.keyword = existing.keyword ?? need.keyword;
      } else {
        grouped.set(key, {
          providerId,
          catalogSubjectId: need.catalogSubjectId,
          needIndexes: [index],
          count: need.count,
          difficulty: need.difficulty === "any" ? null : need.difficulty,
          keyword: need.keyword,
        });
      }
    }
  });
  const order: UnofficialProviderId[] = ["mmmlu", "oab", "poscomp", "trivia-api"];
  return [...grouped.values()].sort(
    (a, b) => order.indexOf(a.providerId) - order.indexOf(b.providerId),
  );
}

/* Embedded seed leg (Gabriel, 2026-12-24) ------------------------------
 * The full gated bank ships inside the app (question-seed), so
 * Praticar fills from it BEFORE any network leg: official seed
 * first (same gates/provenance as the expanded-bank fetch, banca
 * pool of the plan enforced exactly — vestibulinho stays
 * ingresso-técnico, never ENEM/vestibular/unofficial), unofficial
 * seed only inside the unofficial leg (planUnofficialFill guards:
 * never vestibulinho, never ENEM-simulado core). Works offline and
 * under data-saver; only assigned questions are saved (no surplus
 * caching, no mass insert), so repeat sessions keep drawing fresh
 * seed questions until the pool is genuinely exhausted. */

/**
 * Deterministic rotation with each hash computed once
 * (decorate-sort-undecorate): the comparator used to re-hash
 * string-concatenated ids on every comparison.
 */
function rotateSeedCandidates(eligible: QuestionCandidate[], seed: string): QuestionCandidate[] {
  return eligible
    .map((candidate) => ({ candidate, hash: seedHash(`${seed}:${candidate.externalId}`) }))
    .sort((a, b) => a.hash - b.hash)
    .map((entry) => entry.candidate);
}

function seedHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Select seed candidates for one expanded-bank plan: official tier
 * only, banca inside the plan pool, formato match (certo/errado
 * plans take true/false rows, strict plans multiple choice),
 * materia match for targeted/topic plans, need match for bulk
 * plans, excluding banked/flagged external ids and prompts.
 * Deterministically rotated by the plan seed so sessions vary
 * without randomness; capped so assignment stays cheap.
 */
export function selectSeedCandidates(
  candidates: readonly QuestionCandidate[],
  needs: readonly FillNeed[],
  plan: ExpandedQueryPlan,
  options: {
    excludeExternalIds: ReadonlySet<string>;
    excludePromptHashes: ReadonlySet<string>;
    normalizePrompt: (prompt: string) => string;
    cap?: number;
  },
): QuestionCandidate[] {
  const bancas = new Set(plan.bancas);
  const wantedType = plan.formato === "certo_errado" ? "true_false" : "multiple_choice";
  const eligible = candidates.filter((candidate) => {
    if ((candidate as { merged?: boolean }).merged) return false;
    // Annulled booklet slots have no gabarito: never fill/draw.
    if (candidate.annulled) return false;
    if (candidate.restrictedSurface) return false;
    if (candidate.provenanceTier !== "official") return false;
    if (!candidate.banca || !bancas.has(candidate.banca)) return false;
    if (candidate.type !== wantedType) return false;
    if (options.excludeExternalIds.has(candidate.externalId)) return false;
    if (
      options.excludePromptHashes.has(
        (candidate as { promptHash?: string }).promptHash ??
          seedCountKey(options.normalizePrompt(candidate.prompt)),
      )
    ) {
      return false;
    }
    if (plan.kind === "bulk") {
      return needs.some((need) => need.count > 0 && needMatchesCandidate(need, candidate));
    }
    if (plan.materia) return candidateMaterias(candidate).includes(plan.materia);
    return true;
  });
  return rotateSeedCandidates(eligible, plan.seed).slice(
    0,
    options.cap ?? Math.max(60, plan.count * 3),
  );
}

/**
 * Select unofficial seed candidates for one unofficial plan:
 * unofficial tier only, provider and catalog subject match
 * (declared catalog id, or materia mapping for the subject),
 * excluding banked/flagged. Labeled "Não oficial · {source}" by
 * the save path like every unofficial candidate.
 */
export function selectUnofficialSeedCandidates(
  candidates: readonly QuestionCandidate[],
  plan: UnofficialFillPlan,
  options: {
    excludeExternalIds: ReadonlySet<string>;
    excludePromptHashes: ReadonlySet<string>;
    normalizePrompt: (prompt: string) => string;
    seed: string;
    cap?: number;
  },
): QuestionCandidate[] {
  const materias = materiasForCatalogSubject(plan.catalogSubjectId);
  const eligible = candidates.filter((candidate) => {
    if ((candidate as { merged?: boolean }).merged) return false;
    // Annulled booklet slots have no gabarito: never fill/draw.
    if (candidate.annulled) return false;
    if (candidate.restrictedSurface) return false;
    if (candidate.provenanceTier !== "unofficial") return false;
    if (candidate.providerId !== plan.providerId) return false;
    if (options.excludeExternalIds.has(candidate.externalId)) return false;
    if (
      options.excludePromptHashes.has(
        (candidate as { promptHash?: string }).promptHash ??
          seedCountKey(options.normalizePrompt(candidate.prompt)),
      )
    ) {
      return false;
    }
    if (candidate.catalogSubjectId) return candidate.catalogSubjectId === plan.catalogSubjectId;
    return candidateMaterias(candidate).some((materia) => materias.includes(materia));
  });
  return rotateSeedCandidates(eligible, options.seed).slice(
    0,
    options.cap ?? Math.max(40, plan.count * 3),
  );
}
