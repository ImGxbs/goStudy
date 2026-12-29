/**
 * ENEM/SISU A "Nota e próximo passo" (Gabriel chose sketch A,
 * 2026-12-29, with the contextual hero from B when a mock is
 * open): pure decisions for the home surface. No Expo/SQLite/
 * React imports — the component feeds plain records, this module
 * decides which hero leads, which area has the most leverage,
 * what the fixed bar says and which subject an area tap trains.
 *
 * Honesty rules carried over: the estimate is always a range,
 * SISU cutoff/weights/scores are only what the user entered
 * (nothing here invents a cutoff), and an open mock always
 * outranks the last estimate (aberto > nota).
 */
import {
  ENEM_AREAS,
  sisuResult,
  SISU_COMPONENTS,
  type EnemArea,
  type EnemMockRecord,
  type SisuComponent,
  type SisuResult,
  type SisuSimulation,
  type TriEstimate,
} from "./refinement2b-logic";

/* Hero ------------------------------------------------------------------ */

export type EnemSisuHeroKind = "active" | "estimate" | "first";

/** Open mock > last estimate > first time (sketch A + B hero). */
export function enemSisuHeroKind(
  active: EnemMockRecord | null,
  latest: EnemMockRecord | null,
): EnemSisuHeroKind {
  if (active) return "active";
  if (latest?.result?.overall != null) return "estimate";
  return "first";
}

export type EnemActivePart = "awaiting-day2" | "day1" | "day2" | "single" | "quick";

export function enemActivePart(record: EnemMockRecord): EnemActivePart {
  if (record.status === "awaiting_day2") return "awaiting-day2";
  if (record.kind === "quick") return "quick";
  if (record.structure === "single") return "single";
  return record.examIds.day2 ? "day2" : "day1";
}

/* Areas + leverage ------------------------------------------------------ */

export interface EnemAreaRow {
  area: EnemArea;
  estimate: number | null;
  low: number | null;
  high: number | null;
  correct: number;
  total: number;
  /** Bar fill on the 0–1000 scale; 0 when there is no estimate. */
  fraction: number;
}

/** Area rows in official order; a missing area stays missing. */
export function enemAreaRows(result: TriEstimate | null): EnemAreaRow[] {
  return ENEM_AREAS.map((area) => {
    const entry = result?.areas.find((candidate) => candidate.area === area);
    const estimate = entry?.estimate ?? null;
    return {
      area,
      estimate,
      low: entry?.low ?? null,
      high: entry?.high ?? null,
      correct: entry?.correct ?? 0,
      total: entry?.total ?? 0,
      fraction: estimate === null ? 0 : Math.max(0, Math.min(1, estimate / 1000)),
    };
  });
}

export interface EnemLeverage {
  area: EnemArea;
  estimate: number;
  /** SISU weight the user entered for the area (1 when none). */
  weight: number;
  /** True when a user-entered weight above 1 drove the choice. */
  weighted: boolean;
}

/**
 * Area with the most room to move the average: headroom to 1000
 * times the SISU weight the user entered (sketch values: Natureza
 * 598 × peso 2 beats Matemática 585 × peso 1). Without entered
 * weights every weight is 1 and the lowest estimate wins. Ties
 * break toward the lower estimate, then official order.
 */
export function enemLeverageArea(
  result: TriEstimate | null,
  weights?: Partial<Record<SisuComponent, number>> | null,
): EnemLeverage | null {
  let best: (EnemLeverage & { score: number }) | null = null;
  for (const row of enemAreaRows(result)) {
    if (row.estimate === null) continue;
    const entered = weights?.[row.area];
    const weight = entered !== undefined && Number.isFinite(entered) && entered > 0 ? entered : 1;
    const score = weight * Math.max(0, 1000 - row.estimate);
    if (!best || score > best.score || (score === best.score && row.estimate < best.estimate)) {
      best = {
        area: row.area,
        estimate: row.estimate,
        weight,
        weighted: weight > 1,
        score,
      };
    }
  }
  if (!best) return null;
  return { area: best.area, estimate: best.estimate, weight: best.weight, weighted: best.weighted };
}

/* Training destination -------------------------------------------------- */

export interface EnemTrainingCandidate {
  subjectId: string;
  /** Questions of this subject in the profile bank. */
  questionCount: number;
  /** Outcome inside the latest mock, when the subject appeared. */
  mockCorrect: number;
  mockTotal: number;
}

/**
 * Subject an area tap trains (Fixação is per subject): the
 * weakest subject of the area inside the latest mock when it has
 * a real sample (≥3 questions), otherwise the subject with the
 * deepest bank so the session actually fills. Null when the
 * profile has no subject in the area — the caller then falls
 * back honestly instead of naming a destination it cannot open.
 */
export function pickEnemTrainingSubject(
  candidates: readonly EnemTrainingCandidate[],
): string | null {
  if (candidates.length === 0) return null;
  const sampled = candidates.filter((candidate) => candidate.mockTotal >= 3);
  if (sampled.length > 0) {
    const weakest = [...sampled].sort(
      (a, b) =>
        a.mockCorrect / a.mockTotal - b.mockCorrect / b.mockTotal ||
        b.mockTotal - a.mockTotal ||
        b.questionCount - a.questionCount,
    )[0];
    return weakest?.subjectId ?? null;
  }
  const deepest = [...candidates].sort((a, b) => b.questionCount - a.questionCount)[0];
  return deepest?.subjectId ?? null;
}

/* SISU display state ---------------------------------------------------- */

export type SisuDraftSimulation = Omit<SisuSimulation, "id" | "createdAt">;

export type SisuDisplay =
  | {
      kind: "ready";
      source: "draft" | "saved";
      simulation: SisuDraftSimulation;
      result: SisuResult;
    }
  | { kind: "incomplete"; courseName: string }
  | { kind: "none" };

/**
 * What the SISU tile/bar show without retyping: a complete draft
 * wins, then the latest saved simulation (so the gap survives an
 * app restart), then an incomplete draft naming its course, then
 * the honest "no course yet" door. Never invents numbers.
 */
export function sisuDisplay(
  draft: SisuDraftSimulation | null,
  draftCourseName: string,
  saved: readonly SisuSimulation[],
): SisuDisplay {
  if (draft) {
    const result = sisuResult(draft);
    if (result) return { kind: "ready", source: "draft", simulation: draft, result };
  }
  const latestSaved = saved[0];
  if (latestSaved) {
    const result = sisuResult(latestSaved);
    if (result) return { kind: "ready", source: "saved", simulation: latestSaved, result };
  }
  if (draftCourseName.trim()) {
    return { kind: "incomplete", courseName: draftCourseName.trim() };
  }
  return { kind: "none" };
}

/* Fixed bar ------------------------------------------------------------- */

export type EnemSisuBarKind = "active-gap" | "active" | "gap" | "inform" | "first-start";

/**
 * Fixed bar above the island: with a mock open the action is
 * always continue/day 2 and the summary carries the SISU gap
 * when one exists; otherwise the gap leads, an uninformed SISU
 * invites informing course/cutoff, and first time starts quick.
 */
export function enemSisuBarKind(hero: EnemSisuHeroKind, sisu: SisuDisplay): EnemSisuBarKind {
  if (hero === "active") return sisu.kind === "ready" ? "active-gap" : "active";
  if (sisu.kind === "ready") return "gap";
  if (hero === "first" && sisu.kind === "none") return "first-start";
  return "inform";
}

/* Coverage -------------------------------------------------------------- */

export interface EnemCoverageSummary {
  have: number;
  target: number;
  partial: boolean;
}

export function enemCoverageSummary(record: EnemMockRecord): EnemCoverageSummary {
  const have = record.coverage.reduce((sum, entry) => sum + entry.have, 0);
  const target = record.coverage.reduce((sum, entry) => sum + entry.target, 0);
  return { have, target, partial: record.partial || have < target };
}

/* Draft seeding (prefill preserved, never overwritten) ------------------ */

export type SisuScoreFields = Record<SisuComponent, string>;

export const EMPTY_SISU_SCORES: SisuScoreFields = {
  linguagens: "",
  "ciencias-humanas": "",
  "ciencias-natureza": "",
  matematica: "",
  essay: "",
};

export const DEFAULT_SISU_WEIGHTS: SisuScoreFields = {
  linguagens: "1",
  "ciencias-humanas": "1",
  "ciencias-natureza": "1",
  matematica: "1",
  essay: "1",
};

/**
 * Prefill scores from the latest mock estimate — only into a
 * completely empty score set, so anything the user typed is
 * never overwritten (the prefill that already existed and was
 * good, kept and now said in the Ajustar sheet).
 */
export function prefillSisuScores(
  current: SisuScoreFields,
  latest: EnemMockRecord | null,
): { scores: SisuScoreFields; prefilled: boolean } {
  if (!latest?.result) return { scores: current, prefilled: false };
  if (SISU_COMPONENTS.some((component) => current[component].trim())) {
    return { scores: current, prefilled: false };
  }
  const next = { ...current };
  let filled = false;
  for (const area of latest.result.areas) {
    if (area.estimate !== null) {
      next[area.area] = String(area.estimate);
      filled = true;
    }
  }
  if (latest.result.essayScore !== null) {
    next.essay = String(latest.result.essayScore);
    filled = true;
  }
  return { scores: next, prefilled: filled };
}

export interface SisuDraftFields {
  course: string;
  institution: string;
  cutoff: string;
  scores: SisuScoreFields;
  weights: SisuScoreFields;
}

/**
 * Seed an untouched draft from the latest saved simulation so
 * reopening the app shows the gap (and Ajustar opens filled)
 * without retyping. Any typed field blocks the seed.
 */
export function seedSisuDraft(
  current: SisuDraftFields,
  saved: readonly SisuSimulation[],
  scoresArePrefill = false,
): SisuDraftFields | null {
  const latestSaved = saved[0];
  if (!latestSaved) return null;
  // Scores the app itself prefilled from the mock do not block
  // the seed; scores the user typed always do.
  const untouched =
    !current.course.trim() &&
    !current.institution.trim() &&
    !current.cutoff.trim() &&
    (scoresArePrefill || SISU_COMPONENTS.every((component) => !current.scores[component].trim()));
  if (!untouched) return null;
  const scores = { ...EMPTY_SISU_SCORES };
  const weights = { ...DEFAULT_SISU_WEIGHTS };
  for (const component of SISU_COMPONENTS) {
    scores[component] = String(latestSaved.scores[component]);
    weights[component] = String(latestSaved.weights[component]);
  }
  return {
    course: latestSaved.courseName,
    institution: latestSaved.institutionName,
    cutoff: String(latestSaved.cutoffScore),
    scores,
    weights,
  };
}
