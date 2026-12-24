/**
 * Refinement 2 Slice B pure logic (R2.1 ENEM mock/quick mock/SISU,
 * R2.13 commented questions, R2.15 match game). No Expo/SQLite/React
 * imports: services feed plain records, this module decides areas,
 * draws, estimates, commentary origin and game state.
 *
 * Honesty rules encoded here:
 * - TRI is a rough estimate only. Real TRI needs INEP item
 *   parameters, which are not available; the estimate maps a
 *   difficulty-weighted proportion correct onto a plausible ENEM
 *   scale and always carries an uncertainty range.
 * - SISU cutoffs/weights/scores are user-entered (approved Q6).
 *   Nothing here embeds a dated cutoff table or scrapes anything.
 * - Commentary origin is never upgraded: AI text stays AI, an
 *   edited official question's explanation becomes "user", and
 *   only an unedited official question with an attached explanation
 *   from its source counts as official commentary.
 */
import {
  isOfficialQuestion,
  isUnofficialQuestion,
  normalizeSearchText,
  type Difficulty,
  type Flashcard,
  type Question,
} from "@study-platform/core";

import { leiSecaCommentaryFor } from "../content/slice6-logic";
import { dedupPool, isDrawablePoolQuestion, shuffleSeeded } from "../practice/practice-logic";
import type { AiCache } from "./ai-tools-logic";
import { commentaryText } from "./refinement2a-logic";

/* ------------------------------------------------------------------ */
/* R2.1 ENEM structure                                                 */
/* ------------------------------------------------------------------ */

export type EnemArea = "linguagens" | "ciencias-humanas" | "ciencias-natureza" | "matematica";

export const ENEM_AREAS: readonly EnemArea[] = [
  "linguagens",
  "ciencias-humanas",
  "ciencias-natureza",
  "matematica",
];

/** Official ENEM day structure (INEP): day 1 and day 2 areas. */
export const ENEM_DAY_AREAS: Record<1 | 2, readonly EnemArea[]> = {
  1: ["linguagens", "ciencias-humanas"],
  2: ["ciencias-natureza", "matematica"],
};

/** Questions per area in the real ENEM (45 each, 180 total). */
export const ENEM_QUESTIONS_PER_AREA = 45;
/**
 * Official timing: day 1 (Linguagens + Ciências Humanas + redação)
 * 5h30; day 2 (Ciências da Natureza + Matemática) 5h.
 */
export const ENEM_DAY_TIME_LIMIT_SECONDS: Record<1 | 2, number> = {
  1: 5.5 * 60 * 60,
  2: 5 * 60 * 60,
};

/** Quick mock: 15 questions, ~30 minutes (2 min/question). */
export const QUICK_MOCK_COUNT = 15;
export const QUICK_MOCK_TIME_LIMIT_SECONDS = 30 * 60;
/** Quick-mock area split (sums to 15, every area present). */
export const QUICK_MOCK_PER_AREA: Record<EnemArea, number> = {
  linguagens: 4,
  "ciencias-humanas": 4,
  "ciencias-natureza": 4,
  matematica: 3,
};

export type EnemMockKind = "full" | "quick";
export type EnemMockStructure = "two-day" | "single";

export function enemTargetPerArea(kind: EnemMockKind): Record<EnemArea, number> {
  if (kind === "quick") return { ...QUICK_MOCK_PER_AREA };
  return {
    linguagens: ENEM_QUESTIONS_PER_AREA,
    "ciencias-humanas": ENEM_QUESTIONS_PER_AREA,
    "ciencias-natureza": ENEM_QUESTIONS_PER_AREA,
    matematica: ENEM_QUESTIONS_PER_AREA,
  };
}

/** Dataset `area` value for expanded-bank queries (underscore form). */
export function datasetAreaValue(area: EnemArea): string {
  return area.replace(/-/g, "_");
}

/**
 * Normalize a declared area/discipline value from any source
 * (expanded bank "ciencias_humanas", ENEM API "ciencias-humanas",
 * free labels) to an EnemArea, or null when it declares none.
 * Matemática is only returned for an explicit matematica value —
 * never guessed from other areas.
 */
export function normalizeEnemArea(value: string | null | undefined): EnemArea | null {
  if (!value) return null;
  const normalized = normalizeSearchText(value).replace(/[\s_]+/g, "-");
  if (normalized === "linguagens" || normalized.startsWith("linguagens-")) return "linguagens";
  if (normalized === "ciencias-humanas" || normalized === "humanas") return "ciencias-humanas";
  if (normalized === "ciencias-natureza" || normalized === "natureza") {
    return "ciencias-natureza";
  }
  if (normalized === "matematica") return "matematica";
  return null;
}

/**
 * ENEM area of a bank question: the source-declared `area` field
 * wins; otherwise the subject's catalog ENEM discipline (resolved
 * by the caller into `subjectAreaById`). Null when neither exists —
 * such questions never enter an ENEM mock under a guessed area.
 */
export function questionEnemArea(
  question: Pick<Question, "area" | "subjectId">,
  subjectAreaById: ReadonlyMap<string, EnemArea | null>,
): EnemArea | null {
  return normalizeEnemArea(question.area) ?? subjectAreaById.get(question.subjectId) ?? null;
}

export interface EnemCoverageEntry {
  area: EnemArea;
  have: number;
  target: number;
  /** True when the pool could not fill this area's official quota. */
  partial: boolean;
}

export interface EnemDraw<T> {
  /** Questions in official order: day 1 areas, then day 2 areas. */
  questions: T[];
  areaByQuestionId: Record<string, EnemArea>;
  coverage: EnemCoverageEntry[];
  /** True when any area is below its official quota. */
  partial: boolean;
  totalTarget: number;
}

/**
 * Draw an ENEM-format mock from a classified pool. Multiple-choice
 * only (the official format); each area fills up to its quota from
 * a seeded shuffle, areas never borrow from each other, and a short
 * area stays short — coverage reports it honestly instead of
 * padding the mock with off-area questions.
 */
/**
 * ENEM-mock eligible pool (audit 2026-12-24): official tier only
 * (AI/unofficial/own/manual never count as ENEM material, so fill
 * triggers honestly), structurally drawable, deduped by id/stem.
 */
export function enemMockPool(questions: readonly Question[]): Question[] {
  return dedupPool(
    questions.filter(
      (question) =>
        question.type === "multiple_choice" &&
        isOfficialQuestion(question) &&
        isDrawablePoolQuestion(question),
    ),
  ).pool;
}

export function drawEnemMock<T extends Pick<Question, "id" | "type" | "area" | "subjectId">>(
  pool: readonly T[],
  subjectAreaById: ReadonlyMap<string, EnemArea | null>,
  kind: EnemMockKind,
  seed: string,
): EnemDraw<T> {
  const targets = enemTargetPerArea(kind);
  const byArea = new Map<EnemArea, T[]>();
  for (const area of ENEM_AREAS) byArea.set(area, []);
  for (const question of pool) {
    if (question.type !== "multiple_choice") continue;
    const area = questionEnemArea(question, subjectAreaById);
    if (area) byArea.get(area)?.push(question);
  }
  const questions: T[] = [];
  const areaByQuestionId: Record<string, EnemArea> = {};
  const coverage: EnemCoverageEntry[] = [];
  for (const day of [1, 2] as const) {
    for (const area of ENEM_DAY_AREAS[day]) {
      const picked = shuffleSeeded(byArea.get(area) ?? [], `${seed}:${area}`).slice(
        0,
        targets[area],
      );
      for (const question of picked) {
        questions.push(question);
        areaByQuestionId[question.id] = area;
      }
      coverage.push({
        area,
        have: picked.length,
        target: targets[area],
        partial: picked.length < targets[area],
      });
    }
  }
  return {
    questions,
    areaByQuestionId,
    coverage,
    partial: coverage.some((entry) => entry.partial),
    totalTarget: ENEM_AREAS.reduce((sum, area) => sum + targets[area], 0),
  };
}

/** Local pool counts per ENEM area (MC only), for fill planning. */
export function enemPoolCounts<T extends Pick<Question, "type" | "area" | "subjectId">>(
  pool: readonly T[],
  subjectAreaById: ReadonlyMap<string, EnemArea | null>,
): Record<EnemArea, number> {
  const counts: Record<EnemArea, number> = {
    linguagens: 0,
    "ciencias-humanas": 0,
    "ciencias-natureza": 0,
    matematica: 0,
  };
  for (const question of pool) {
    if (question.type !== "multiple_choice") continue;
    const area = questionEnemArea(question, subjectAreaById);
    if (area) counts[area] += 1;
  }
  return counts;
}

/* TRI-aware rough estimate ------------------------------------------- */

/**
 * Difficulty weights for the estimate: a correct hard question is
 * worth more than a correct easy one and missing an easy one costs
 * more — the direction TRI moves, without INEP item parameters.
 * Stored difficulty is itself an estimate for bank questions, which
 * is one more reason the result is labeled a rough estimate.
 */
export const TRI_DIFFICULTY_WEIGHT: Record<Difficulty, number> = {
  easy: 0.8,
  medium: 1,
  hard: 1.25,
};

export interface TriAreaInput {
  area: EnemArea;
  /** Per-question outcome; unanswered counts as not correct. */
  outcomes: readonly { difficulty: Difficulty; isCorrect: boolean }[];
}

export interface TriAreaEstimate {
  area: EnemArea;
  correct: number;
  total: number;
  /** Rough estimate on the 0–1000 ENEM scale; null with no questions. */
  estimate: number | null;
  low: number | null;
  high: number | null;
}

export interface TriEstimate {
  areas: TriAreaEstimate[];
  /** Mean of the area estimates present; null when none. */
  overall: number | null;
  overallLow: number | null;
  overallHigh: number | null;
  /** Essay score (0–1000) when a corrected essay is linked. */
  essayScore: number | null;
  /** Mean of areas + essay (the SISU-style average), when both exist. */
  overallWithEssay: number | null;
}

/**
 * Map a difficulty-weighted proportion correct onto a plausible
 * ENEM area scale. Anchors from published ENEM score distributions:
 * 0% lands near the observed floor (~300), ~50% near the mean
 * (~510), 100% near a strong-but-not-maximum ~820 (real maxima vary
 * by area/year and can exceed this; TRI also rewards consistency,
 * which a proportion cannot see). Uncertainty widens sharply for
 * small samples (quick mock / partial areas).
 */
export function triAreaEstimate(input: TriAreaInput): TriAreaEstimate {
  const total = input.outcomes.length;
  const correct = input.outcomes.filter((outcome) => outcome.isCorrect).length;
  if (total === 0) {
    return { area: input.area, correct: 0, total: 0, estimate: null, low: null, high: null };
  }
  let weightedCorrect = 0;
  let weightedTotal = 0;
  for (const outcome of input.outcomes) {
    const weight = TRI_DIFFICULTY_WEIGHT[outcome.difficulty];
    weightedTotal += weight;
    if (outcome.isCorrect) weightedCorrect += weight;
  }
  const proportion = weightedTotal > 0 ? weightedCorrect / weightedTotal : 0;
  const estimate = Math.round(300 + 520 * Math.pow(proportion, 1.3));
  const halfWidth = Math.round(40 + 120 / Math.sqrt(total));
  return {
    area: input.area,
    correct,
    total,
    estimate,
    low: Math.max(0, estimate - halfWidth),
    high: Math.min(1000, estimate + halfWidth),
  };
}

export function triEstimate(
  inputs: readonly TriAreaInput[],
  essayScore: number | null = null,
): TriEstimate {
  const areas = ENEM_AREAS.map((area) =>
    triAreaEstimate(inputs.find((input) => input.area === area) ?? { area, outcomes: [] }),
  );
  const present = areas.filter((entry) => entry.estimate !== null);
  const mean = (values: number[]) =>
    values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  const overall = mean(present.map((entry) => entry.estimate as number));
  const essay =
    essayScore !== null && Number.isFinite(essayScore)
      ? Math.max(0, Math.min(1000, Math.round(essayScore)))
      : null;
  return {
    areas,
    overall,
    overallLow: mean(present.map((entry) => entry.low as number)),
    overallHigh: mean(present.map((entry) => entry.high as number)),
    essayScore: essay,
    overallWithEssay:
      overall !== null && essay !== null
        ? Math.round(
            (present.reduce((sum, entry) => sum + (entry.estimate as number), 0) + essay) /
              (present.length + 1),
          )
        : null,
  };
}

/* Mock records (portable preference) ---------------------------------- */

export type EnemMockStatus = "in_progress" | "awaiting_day2" | "finished" | "abandoned";

export interface EnemMockRecord {
  id: string;
  kind: EnemMockKind;
  structure: EnemMockStructure;
  status: EnemMockStatus;
  /** Exam entity per part; day2 is created only when day 2 starts. */
  examIds: { day1: string | null; day2: string | null; single: string | null };
  /** Drawn question ids per part (day2 ids wait here until started). */
  questionIds: { day1: string[]; day2: string[]; single: string[] };
  areaByQuestionId: Record<string, EnemArea>;
  coverage: EnemCoverageEntry[];
  partial: boolean;
  startedAt: string;
  finishedAt: string | null;
  /** R1.9 essay linked to the day-1 essay slot, when the user links it. */
  essaySubmissionId: string | null;
  essayScore: number | null;
  result: TriEstimate | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
const stringOrNull = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;
const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

function parseCoverage(value: unknown): EnemCoverageEntry[] {
  if (!Array.isArray(value)) return [];
  const out: EnemCoverageEntry[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const area = normalizeEnemArea(typeof entry.area === "string" ? entry.area : null);
    if (!area) continue;
    const have = numberOrNull(entry.have) ?? 0;
    const target = numberOrNull(entry.target) ?? 0;
    out.push({ area, have, target, partial: have < target });
  }
  return out;
}

function parseTriEstimate(value: unknown): TriEstimate | null {
  if (!isRecord(value) || !Array.isArray(value.areas)) return null;
  const areas: TriAreaEstimate[] = [];
  for (const entry of value.areas) {
    if (!isRecord(entry)) continue;
    const area = normalizeEnemArea(typeof entry.area === "string" ? entry.area : null);
    if (!area) continue;
    areas.push({
      area,
      correct: numberOrNull(entry.correct) ?? 0,
      total: numberOrNull(entry.total) ?? 0,
      estimate: numberOrNull(entry.estimate),
      low: numberOrNull(entry.low),
      high: numberOrNull(entry.high),
    });
  }
  if (areas.length === 0) return null;
  return {
    areas,
    overall: numberOrNull(value.overall),
    overallLow: numberOrNull(value.overallLow),
    overallHigh: numberOrNull(value.overallHigh),
    essayScore: numberOrNull(value.essayScore),
    overallWithEssay: numberOrNull(value.overallWithEssay),
  };
}

/** Tolerant parse of the portable `enemMocks` preference; junk drops. */
export function parseEnemMocks(value: unknown): EnemMockRecord[] {
  if (!Array.isArray(value)) return [];
  const out: EnemMockRecord[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) continue;
    const examIds = isRecord(entry.examIds) ? entry.examIds : {};
    const questionIds = isRecord(entry.questionIds) ? entry.questionIds : {};
    const areaByQuestionId: Record<string, EnemArea> = {};
    if (isRecord(entry.areaByQuestionId)) {
      for (const [id, area] of Object.entries(entry.areaByQuestionId)) {
        const normalized = normalizeEnemArea(typeof area === "string" ? area : null);
        if (normalized) areaByQuestionId[id] = normalized;
      }
    }
    const status: EnemMockStatus =
      entry.status === "awaiting_day2" ||
      entry.status === "finished" ||
      entry.status === "abandoned"
        ? entry.status
        : "in_progress";
    out.push({
      id: entry.id,
      kind: entry.kind === "quick" ? "quick" : "full",
      structure: entry.structure === "single" ? "single" : "two-day",
      status,
      examIds: {
        day1: stringOrNull(examIds.day1),
        day2: stringOrNull(examIds.day2),
        single: stringOrNull(examIds.single),
      },
      questionIds: {
        day1: stringArray(questionIds.day1),
        day2: stringArray(questionIds.day2),
        single: stringArray(questionIds.single),
      },
      areaByQuestionId,
      coverage: parseCoverage(entry.coverage),
      partial: entry.partial === true,
      startedAt: typeof entry.startedAt === "string" ? entry.startedAt : "",
      finishedAt: stringOrNull(entry.finishedAt),
      essaySubmissionId: stringOrNull(entry.essaySubmissionId),
      essayScore: numberOrNull(entry.essayScore),
      result: parseTriEstimate(entry.result),
    });
  }
  return out;
}

/** Keep the newest mocks; an in-progress one is never pruned away. */
export function upsertEnemMock(
  mocks: readonly EnemMockRecord[],
  record: EnemMockRecord,
  cap = 20,
): EnemMockRecord[] {
  const next = [record, ...mocks.filter((entry) => entry.id !== record.id)];
  if (next.length <= cap) return next;
  const active = next.filter(
    (entry) => entry.status === "in_progress" || entry.status === "awaiting_day2",
  );
  const rest = next.filter((entry) => !active.includes(entry));
  return [...active, ...rest.slice(0, Math.max(0, cap - active.length))];
}

export function activeEnemMock(mocks: readonly EnemMockRecord[]): EnemMockRecord | null {
  return (
    mocks.find((entry) => entry.status === "in_progress" || entry.status === "awaiting_day2") ??
    null
  );
}

export function latestFinishedEnemMock(mocks: readonly EnemMockRecord[]): EnemMockRecord | null {
  return (
    mocks.find((entry) => entry.status === "finished" && entry.result?.overall != null) ?? null
  );
}

/* SISU simulator (user-entered cutoffs only, approved Q6) ------------- */

export type SisuComponent = EnemArea | "essay";
export const SISU_COMPONENTS: readonly SisuComponent[] = [...ENEM_AREAS, "essay"];

export interface SisuSimulation {
  id: string;
  courseName: string;
  institutionName: string;
  /** User-entered cutoff score (0–1000); never a built-in table. */
  cutoffScore: number;
  /** User-entered component weights (SISU weights vary by course). */
  weights: Record<SisuComponent, number>;
  /** User-entered/confirmed scores per component (0–1000). */
  scores: Record<SisuComponent, number>;
  createdAt: string;
}

export interface SisuResult {
  /** Weighted average of the entered scores with the entered weights. */
  weightedAverage: number;
  /** weightedAverage - cutoff; positive = above the entered cutoff. */
  gap: number;
  status: "above" | "close" | "below";
  /** Per-component contribution to the weighted average. */
  contributions: { component: SisuComponent; score: number; weight: number; points: number }[];
  totalWeight: number;
}

const clampScore = (value: number) => Math.max(0, Math.min(1000, value));

/**
 * SISU arithmetic over user-entered inputs only. Returns null when
 * the inputs cannot produce a meaningful result (no positive
 * weight, cutoff outside 0–1000) instead of inventing numbers.
 */
export function sisuResult(
  simulation: Omit<SisuSimulation, "id" | "createdAt">,
): SisuResult | null {
  if (!Number.isFinite(simulation.cutoffScore)) return null;
  if (simulation.cutoffScore < 0 || simulation.cutoffScore > 1000) return null;
  let totalWeight = 0;
  let weightedSum = 0;
  const contributions: SisuResult["contributions"] = [];
  for (const component of SISU_COMPONENTS) {
    const weight = simulation.weights[component];
    const score = simulation.scores[component];
    if (!Number.isFinite(weight) || !Number.isFinite(score) || weight < 0) return null;
    if (score < 0 || score > 1000) return null;
    totalWeight += weight;
    weightedSum += clampScore(score) * weight;
    contributions.push({ component, score, weight, points: 0 });
  }
  if (totalWeight <= 0) return null;
  const weightedAverage = Math.round((weightedSum / totalWeight) * 10) / 10;
  for (const contribution of contributions) {
    contribution.points =
      Math.round(((contribution.score * contribution.weight) / totalWeight) * 10) / 10;
  }
  const gap = Math.round((weightedAverage - simulation.cutoffScore) * 10) / 10;
  return {
    weightedAverage,
    gap,
    status: gap >= 0 ? "above" : gap >= -15 ? "close" : "below",
    contributions,
    totalWeight,
  };
}

/** Tolerant parse of the portable `sisuSimulations` preference. */
export function parseSisuSimulations(value: unknown): SisuSimulation[] {
  if (!Array.isArray(value)) return [];
  const out: SisuSimulation[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) continue;
    if (typeof entry.courseName !== "string" || !entry.courseName.trim()) continue;
    const weightsRaw = isRecord(entry.weights) ? entry.weights : {};
    const scoresRaw = isRecord(entry.scores) ? entry.scores : {};
    const weights = {} as Record<SisuComponent, number>;
    const scores = {} as Record<SisuComponent, number>;
    let valid = true;
    for (const component of SISU_COMPONENTS) {
      const weight = numberOrNull(weightsRaw[component]);
      const score = numberOrNull(scoresRaw[component]);
      if (weight === null || score === null) {
        valid = false;
        break;
      }
      weights[component] = weight;
      scores[component] = score;
    }
    const cutoffScore = numberOrNull(entry.cutoffScore);
    if (!valid || cutoffScore === null) continue;
    const simulation: SisuSimulation = {
      id: entry.id,
      courseName: entry.courseName.trim(),
      institutionName:
        typeof entry.institutionName === "string" ? entry.institutionName.trim() : "",
      cutoffScore,
      weights,
      scores,
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
    };
    if (sisuResult(simulation)) out.push(simulation);
  }
  return out.slice(0, 30);
}

/* ------------------------------------------------------------------ */
/* R2.13 Commented questions                                           */
/* ------------------------------------------------------------------ */

export type CommentaryOrigin = "official" | "unofficial" | "lei-seca" | "ai" | "user";

export interface CommentaryEntry {
  origin: CommentaryOrigin;
  text: string;
  keyPoints: string[];
  /** AI provider/model when origin is "ai" and known. */
  providerId: string | null;
  model: string | null;
  createdAt: string | null;
}

const AI_PROVIDER_IDS = ["pollinations", "gemini", "openrouter"];

/**
 * Origin of the explanation attached to the question itself.
 * Official only for an unedited official question whose source
 * shipped the explanation (today's keyless sources ship none, so
 * this is rare and never fabricated); AI for AI-sourced questions
 * or explanations applied from an AI provider; user otherwise —
 * including edited official copies, whose text the user may have
 * rewritten and which must not be presented as official.
 */
export function attachedCommentaryOrigin(
  question: Pick<Question, "source" | "aiProvider" | "editedAt" | "provenanceTier">,
): CommentaryOrigin {
  if (isOfficialQuestion(question)) {
    return question.editedAt ? "user" : "official";
  }
  // Unofficial-bank explanation: labeled as such, never "official"
  // and never passed off as the student's own text.
  if (isUnofficialQuestion(question)) {
    return question.editedAt ? "user" : "unofficial";
  }
  if (
    question.source === "ai" ||
    (question.aiProvider !== null && AI_PROVIDER_IDS.includes(question.aiProvider))
  ) {
    return "ai";
  }
  return "user";
}

/**
 * Cached AI tutor explanations (R1.10) for one question, newest
 * first, deduplicated by text. These live in the device-local AI
 * cache, so after the first generation they open offline. The
 * cache key shape is `tutor:{questionId}:{mode}:{chosen}:{locale}`.
 */
export function cachedTutorCommentary(cache: AiCache, questionId: string): CommentaryEntry[] {
  const prefix = `tutor:${questionId}:`;
  const entries: CommentaryEntry[] = [];
  const seenTexts = new Set<string>();
  const matching = Object.entries(cache)
    .filter(([key, entry]) => key.startsWith(prefix) && entry.kind === "tutor")
    .sort((a, b) => b[1].createdAt.localeCompare(a[1].createdAt));
  for (const [, entry] of matching) {
    const payload = entry.payload as { explanation?: unknown; keyPoints?: unknown } | null;
    const text = typeof payload?.explanation === "string" ? payload.explanation.trim() : "";
    if (!text || seenTexts.has(text)) continue;
    seenTexts.add(text);
    entries.push({
      origin: "ai",
      text,
      keyPoints: Array.isArray(payload?.keyPoints)
        ? payload.keyPoints.filter((point): point is string => typeof point === "string")
        : [],
      providerId: entry.providerId,
      model: entry.model,
      createdAt: entry.createdAt,
    });
  }
  return entries;
}

/**
 * All commentary available for a question, attached explanation
 * first, then cached AI tutor explanations. Personal notes
 * (R2.12) are deliberately not commentary and never appear here.
 */
export function commentaryEntries(question: Question, cache: AiCache): CommentaryEntry[] {
  const entries: CommentaryEntry[] = [];
  const attached = commentaryText(question);
  if (attached) {
    entries.push({
      origin: attachedCommentaryOrigin(question),
      text: attached,
      keyPoints: [],
      providerId: attachedCommentaryOrigin(question) === "ai" ? question.aiProvider : null,
      model: attachedCommentaryOrigin(question) === "ai" ? question.aiModel : null,
      createdAt: null,
    });
  }
  // Slice 6 layered commentary: lei-seca-grounded layer (official
  // article excerpt) sits between official and AI-cached layers.
  const grounded = leiSecaCommentaryFor(question);
  if (grounded && !entries.some((existing) => existing.text === grounded.text)) {
    entries.push({
      origin: "lei-seca",
      text: grounded.text,
      keyPoints: [grounded.attribution],
      providerId: null,
      model: null,
      createdAt: null,
    });
  }
  for (const entry of cachedTutorCommentary(cache, question.id)) {
    if (!entries.some((existing) => existing.text === entry.text)) entries.push(entry);
  }
  const order: Record<CommentaryOrigin, number> = {
    official: 0,
    unofficial: 1,
    "lei-seca": 2,
    ai: 3,
    user: 4,
  };
  return entries.sort((a, b) => order[a.origin] - order[b.origin]);
}

export interface CommentaryCoverage {
  has: boolean;
  origins: CommentaryOrigin[];
}

/** Coverage indicator data (safe pre-attempt: presence + origin only). */
export function commentaryCoverage(question: Question, cache: AiCache): CommentaryCoverage {
  const entries = commentaryEntries(question, cache);
  return {
    has: entries.length > 0,
    origins: [...new Set(entries.map((entry) => entry.origin))],
  };
}

/** Question ids with any commentary (attached or cached AI), for filters. */
export function commentaryQuestionIds(questions: readonly Question[], cache: AiCache): Set<string> {
  const ids = new Set<string>();
  for (const question of questions) {
    if (commentaryText(question) !== null) ids.add(question.id);
  }
  for (const [key, entry] of Object.entries(cache)) {
    if (entry.kind !== "tutor" || !key.startsWith("tutor:")) continue;
    const questionId = key.split(":")[1];
    if (questionId) ids.add(questionId);
  }
  return ids;
}

/* ------------------------------------------------------------------ */
/* R2.15 Match game                                                    */
/* ------------------------------------------------------------------ */

export const MATCH_MIN_PAIRS = 4;
export const MATCH_MAX_PAIRS = 8;

export interface MatchDeck {
  /** Deck identity: the flashcard subject id. */
  deckKey: string;
  subjectId: string;
  cards: Flashcard[];
}

/** Decks are subjects with enough usable cards to play. */
export function matchDecks(cards: readonly Flashcard[]): MatchDeck[] {
  const bySubject = new Map<string, Flashcard[]>();
  for (const card of cards) {
    if (card.deletedAt) continue;
    const list = bySubject.get(card.subjectId) ?? [];
    list.push(card);
    bySubject.set(card.subjectId, list);
  }
  return [...bySubject.entries()]
    .filter(([, list]) => usableMatchCards(list).length >= MATCH_MIN_PAIRS)
    .map(([subjectId, list]) => ({ deckKey: subjectId, subjectId, cards: list }))
    .sort((a, b) => b.cards.length - a.cards.length);
}

/**
 * Cards that can form unambiguous pairs: non-empty front/back and
 * no duplicate front or back (normalized) inside the deck.
 */
export function usableMatchCards(cards: readonly Flashcard[]): Flashcard[] {
  const fronts = new Set<string>();
  const backs = new Set<string>();
  const out: Flashcard[] = [];
  for (const card of cards) {
    const front = normalizeSearchText(card.front);
    const back = normalizeSearchText(card.back);
    if (!front || !back || fronts.has(front) || backs.has(back)) continue;
    fronts.add(front);
    backs.add(back);
    out.push(card);
  }
  return out;
}

export interface MatchTile {
  /** `${cardId}:front` or `${cardId}:back`. */
  tileId: string;
  cardId: string;
  side: "front" | "back";
  text: string;
}

export interface MatchRound {
  cards: Flashcard[];
  tiles: MatchTile[];
}

/**
 * One round: due cards first (the game doubles as review), then a
 * seeded shuffle, capped at MATCH_MAX_PAIRS; tiles shuffled so the
 * pairing is never positional.
 */
export function buildMatchRound(
  deckCards: readonly Flashcard[],
  seed: string,
  nowIso: string,
  maxPairs: number = MATCH_MAX_PAIRS,
): MatchRound {
  const usable = usableMatchCards(deckCards);
  const due = usable.filter((card) => card.dueAt <= nowIso);
  const rest = usable.filter((card) => card.dueAt > nowIso);
  const ordered = [...shuffleSeeded(due, `${seed}:due`), ...shuffleSeeded(rest, `${seed}:rest`)];
  const cards = ordered.slice(0, Math.max(0, Math.min(maxPairs, MATCH_MAX_PAIRS)));
  const tiles = shuffleSeeded(
    cards.flatMap((card) => [
      { tileId: `${card.id}:front`, cardId: card.id, side: "front" as const, text: card.front },
      { tileId: `${card.id}:back`, cardId: card.id, side: "back" as const, text: card.back },
    ]),
    `${seed}:tiles`,
  );
  return { cards, tiles };
}

export interface MatchGameState {
  selectedTileId: string | null;
  matchedCardIds: string[];
  /** Cards the player paired wrongly at least once (return to review). */
  wrongCardIds: string[];
  mistakes: number;
  attempts: number;
}

export const EMPTY_MATCH_STATE: MatchGameState = {
  selectedTileId: null,
  matchedCardIds: [],
  wrongCardIds: [],
  mistakes: 0,
  attempts: 0,
};

/**
 * Pure tap reducer. First tap selects; second tap on the matching
 * opposite side locks the pair; a wrong pairing records both cards
 * as wrong (they return to review sooner) and clears the selection.
 * Tapping the selected tile again deselects; matched tiles ignore
 * taps. Same-side taps just move the selection.
 */
export function matchTap(
  state: MatchGameState,
  tiles: readonly MatchTile[],
  tileId: string,
): MatchGameState {
  const tile = tiles.find((entry) => entry.tileId === tileId);
  if (!tile || state.matchedCardIds.includes(tile.cardId)) return state;
  if (state.selectedTileId === tileId) return { ...state, selectedTileId: null };
  if (!state.selectedTileId) return { ...state, selectedTileId: tileId };
  const selected = tiles.find((entry) => entry.tileId === state.selectedTileId);
  if (!selected || selected.side === tile.side) {
    return { ...state, selectedTileId: tileId };
  }
  const attempts = state.attempts + 1;
  if (selected.cardId === tile.cardId) {
    return {
      ...state,
      selectedTileId: null,
      matchedCardIds: [...state.matchedCardIds, tile.cardId],
      attempts,
    };
  }
  const wrongCardIds = [...new Set([...state.wrongCardIds, selected.cardId, tile.cardId])];
  return {
    ...state,
    selectedTileId: null,
    wrongCardIds,
    mistakes: state.mistakes + 1,
    attempts,
  };
}

export function matchComplete(state: MatchGameState, totalPairs: number): boolean {
  return totalPairs > 0 && state.matchedCardIds.length >= totalPairs;
}

/* Best times (portable preference) ------------------------------------ */

export interface MatchBestTime {
  seconds: number;
  pairs: number;
  achievedAt: string;
}

export type MatchBestTimes = Record<string, MatchBestTime>;

/** Tolerant parse of the portable `matchBestTimes` preference. */
export function parseMatchBestTimes(value: unknown): MatchBestTimes {
  if (!isRecord(value)) return {};
  const out: MatchBestTimes = {};
  for (const [deckKey, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    const seconds = numberOrNull(entry.seconds);
    const pairs = numberOrNull(entry.pairs);
    if (seconds === null || pairs === null || seconds <= 0 || pairs <= 0) continue;
    out[deckKey] = {
      seconds,
      pairs: Math.trunc(pairs),
      achievedAt: typeof entry.achievedAt === "string" ? entry.achievedAt : "",
    };
  }
  return out;
}

/**
 * Record a finished timed round. A best time only improves with
 * the same number of pairs faster, or a larger round completed
 * (more pairs is the harder achievement); untimed rounds never
 * touch best times (caller enforces, `timed` guards here too).
 */
export function recordMatchBestTime(
  bestTimes: MatchBestTimes,
  deckKey: string,
  result: { seconds: number; pairs: number; timed: boolean; achievedAt: string },
): { bestTimes: MatchBestTimes; isNewBest: boolean } {
  if (!result.timed || result.seconds <= 0 || result.pairs <= 0) {
    return { bestTimes, isNewBest: false };
  }
  const existing = bestTimes[deckKey];
  const isNewBest =
    !existing ||
    result.pairs > existing.pairs ||
    (result.pairs === existing.pairs && result.seconds < existing.seconds);
  if (!isNewBest) return { bestTimes, isNewBest: false };
  return {
    bestTimes: {
      ...bestTimes,
      [deckKey]: {
        seconds: Math.round(result.seconds * 10) / 10,
        pairs: result.pairs,
        achievedAt: result.achievedAt,
      },
    },
    isNewBest: true,
  };
}

/** i18n keys for area labels (UI maps these through t()). */
export const ENEM_AREA_LABEL_KEYS: Record<EnemArea, string> = {
  linguagens: "refinement2b.areaLinguagens",
  "ciencias-humanas": "refinement2b.areaCienciasHumanas",
  "ciencias-natureza": "refinement2b.areaCienciasNatureza",
  matematica: "refinement2b.areaMatematica",
};
