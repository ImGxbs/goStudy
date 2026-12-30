/**
 * Ferramentas A · Para agora + grade honesta (Gabriel chose A,
 * 2026-12-29), replacing the equal neutral cards inline in
 * practice.tsx (Simular as a 13-item drawer, meta hiding the
 * subtitle, nothing answering the moment, next-module suggestion
 * on top vanishing on first use, orphan explanation at the end,
 * colliding names/icons, no search, dead first use).
 *
 * Pure catalog + moment logic:
 *  - 23 tools regrouped by intention (5/6/6/6), no orphan
 *    rows; section ids/deep links unchanged. Revisão rápida
 *    joined Revisar 2026-12-29 (Gabriel): its only entry was
 *    the conditional Estudar card, so it was unfindable.
 *  - Hero priority is stable and explainable: due flashcards >
 *    due errors > open mock exam > Reforço automático. The queue
 *    behind the headline is the remaining waiting items, in the
 *    same order, so the headline never swaps without a visible
 *    reason.
 *  - First use (nothing answered/reviewed/saved yet) is its own
 *    state: hero is the ready start (Reforço), grade opens with
 *    "Ou traga o seu" and the full 23 right below.
 *  - Search filters the 23 by name/description, accent-free.
 */
import { normalizeSearchText } from "@study-platform/core";

export type ToolId =
  | "flashcards"
  | "errors"
  | "quickreview"
  | "listen"
  | "anki"
  | "reforco"
  | "bank"
  | "discover"
  | "photo"
  | "material"
  | "mindmap"
  | "exams"
  | "enem"
  | "essay"
  | "leiseca"
  | "concursos"
  | "examples"
  | "school"
  | "calendar"
  | "manipulatives"
  | "packs"
  | "region"
  | "stats";

export type ToolGroupId = "review" | "create" | "simulate" | "organize";

export interface ToolGroup {
  id: ToolGroupId;
  tools: readonly ToolId[];
}

/** Groups: Revisar 5 (incl. Revisão rápida) · 6 · 6 · 6 = 23. */
export const TOOL_GROUPS: readonly ToolGroup[] = [
  { id: "review", tools: ["flashcards", "errors", "quickreview", "listen", "anki"] },
  { id: "create", tools: ["reforco", "bank", "discover", "photo", "material", "mindmap"] },
  { id: "simulate", tools: ["exams", "enem", "essay", "leiseca", "concursos", "examples"] },
  { id: "organize", tools: ["school", "calendar", "manipulatives", "packs", "region", "stats"] },
];

export const TOOL_COUNT = TOOL_GROUPS.reduce((sum, group) => sum + group.tools.length, 0);

/** First-use "Ou traga o seu" starters (sketch A, bottom row). */
export const FIRST_USE_STARTERS: readonly ToolId[] = [
  "photo",
  "discover",
  "material",
  "flashcards",
];

/** Real moment signals; every count comes from the device data. */
export interface ToolsMoment {
  dueFlashcards: number;
  totalFlashcards: number;
  newFlashcards: number;
  /** Errors due today (Caderno de erros); null while loading. */
  dueErrors: number | null;
  totalErrors: number | null;
  examsInProgress: number;
  examsFinished: number;
  averageExamScore: number | null;
  /** Questions saved by the user on this device. */
  savedQuestions: number;
  answered: number;
  accuracy: number | null;
  reviewsToday: number;
}

export type HeroKind = "flashcards" | "errors" | "exam" | "reforco";

export interface ToolsHero {
  kind: HeroKind;
  /** Waiting items behind the headline, same priority order. */
  queue: readonly Exclude<HeroKind, "reforco">[];
  firstUse: boolean;
}

/**
 * Nothing used yet: no answers, no reviews, no saved questions or
 * flashcards, no exams. Seeded subjects/modules do not count —
 * the wall of zeros was the defect.
 */
export function isToolsFirstUse(moment: ToolsMoment): boolean {
  return (
    moment.answered === 0 &&
    moment.reviewsToday === 0 &&
    moment.savedQuestions === 0 &&
    moment.totalFlashcards === 0 &&
    moment.examsFinished === 0 &&
    moment.examsInProgress === 0 &&
    (moment.totalErrors ?? 0) === 0
  );
}

/**
 * Stable priority: due flashcards > due errors > open mock >
 * Reforço. Unknown error count (still loading) never invents a
 * headline — it simply is not waiting yet.
 */
export function toolsHero(moment: ToolsMoment): ToolsHero {
  const waiting: Exclude<HeroKind, "reforco">[] = [];
  if (moment.dueFlashcards > 0) waiting.push("flashcards");
  if ((moment.dueErrors ?? 0) > 0) waiting.push("errors");
  if (moment.examsInProgress > 0) waiting.push("exam");
  const [head, ...queue] = waiting;
  return {
    kind: head ?? "reforco",
    queue,
    firstUse: isToolsFirstUse(moment),
  };
}

/**
 * Accent-free filter over the catalog. `labelOf` supplies the
 * localized title + honest line per tool, so search matches what
 * the user reads. Empty query returns every group untouched;
 * groups with no match disappear (search is the one place hiding
 * is the point, and the count line says how many matched).
 */
export function filterToolGroups(
  query: string,
  labelOf: (id: ToolId) => string,
): { groups: ToolGroup[]; matched: number } {
  const needle = normalizeSearchText(query.trim());
  if (!needle) {
    return { groups: TOOL_GROUPS.map((group) => ({ ...group })), matched: TOOL_COUNT };
  }
  const groups: ToolGroup[] = [];
  let matched = 0;
  for (const group of TOOL_GROUPS) {
    const tools = group.tools.filter((id) => normalizeSearchText(labelOf(id)).includes(needle));
    if (tools.length > 0) {
      groups.push({ id: group.id, tools });
      matched += tools.length;
    }
  }
  return { groups, matched };
}
