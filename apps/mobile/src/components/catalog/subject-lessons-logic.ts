/**
 * Matéria B+ (Gabriel chose B, approved B+, 2026-12-29, "segue o padrão do
 * gS"): the module grade fuses what used to be two lists — the
 * lesson modules and "Domínio dos módulos" — into one card per
 * module. This pure plan decides each card's single state from
 * lessons + practice errors + mastery, so the card never shows
 * two disagreeing systems (the old screen had Geometria as the
 * current module while Razão/proporção was "Aprendendo 24%").
 */
import type { MasteryState } from "../../refinement/refinement-logic";

export type ModuleCardKind =
  "current" | "review" | "preparing" | "mastered" | "completed" | "learning" | "notStarted";

export interface ModuleCardInput {
  lessonsTotal: number;
  lessonsWatched: number;
  /** Module holding the current (next/highlighted) lesson. */
  isCurrent: boolean;
  /** Practice errors in this module ask for review. */
  needsReview: boolean;
  /** No lessons yet and assembly is still expected/running. */
  preparing: boolean;
  /** Fused mastery (lessons + practice accuracy), when loaded. */
  mastery: { state: MasteryState; score: number } | null;
  /** Placement/mastery suggestion: start here. */
  suggested: boolean;
}

export interface ModuleCardPlan {
  kind: ModuleCardKind;
  /** Ring + "você está aqui" seal; only the current module. */
  isCurrent: boolean;
  /** Amber review flag, kept even on the current module. */
  needsReview: boolean;
  /** "Sugerido agora" flag (never on mastered/current). */
  suggested: boolean;
  /** Mastery score to fuse into the meta line, or null to hide. */
  masteryScore: number | null;
}

export function moduleCardPlan(input: ModuleCardInput): ModuleCardPlan {
  const mastered = input.mastery?.state === "mastered";
  const allWatched = input.lessonsTotal > 0 && input.lessonsWatched >= input.lessonsTotal;
  // Review only while there is something to fix: a mastered or
  // fully watched module keeps its earned state.
  const needsReview = input.needsReview && !mastered && !allWatched;
  const kind: ModuleCardKind =
    input.lessonsTotal === 0 && input.preparing
      ? "preparing"
      : input.isCurrent
        ? "current"
        : needsReview
          ? "review"
          : mastered
            ? "mastered"
            : allWatched
              ? "completed"
              : input.mastery?.state === "learning" || input.lessonsWatched > 0
                ? "learning"
                : "notStarted";
  return {
    kind,
    isCurrent: input.isCurrent && kind !== "preparing",
    needsReview,
    suggested: input.suggested && !mastered && !input.isCurrent && kind !== "preparing",
    // A 0% score on an untouched module is noise; show the fused
    // domain only once there is evidence (or an explicit state).
    masteryScore:
      input.mastery && (input.mastery.score > 0 || mastered) ? input.mastery.score : null,
  };
}
