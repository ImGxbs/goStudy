/**
 * Theory item 1 — orçamento de ênfase (Von Restorff + 60-30-10 +
 * hierarchy): ONE vivid gradient hero per screen; everything else
 * is neutral surface + area tint, so "gradient = do now" keeps
 * meaning. Hub content uses at most 3 type sizes and 3 contrast
 * levels. Pure logic, unit-tested; the runtime budget lives in
 * gradient-surface.tsx (EmphasisBudgetProvider, mounted by Screen)
 * and the shared cards claim/demote through it.
 */

/** Vivid gradient surfaces allowed to co-render on one screen. */
export const MAX_VIVID_PER_SCREEN = 1;

/** Hub content type tiers (screen title + reading text excluded:
 * the title is chrome, question text is reading typography). */
export const MAX_HUB_TYPE_SIZES = 3;
export const MAX_HUB_CONTRAST_LEVELS = 3;

/**
 * Claim priority when several vivid surfaces mount on one screen:
 * a real hero beats a vivid feature card, which beats a bare
 * gradient surface (carousel card, skeleton). Ties keep mount
 * order, so the first "do now" surface the student sees wins.
 */
export type EmphasisClaimKind = "hero" | "feature" | "surface";

export const EMPHASIS_PRIORITY: Record<EmphasisClaimKind, number> = {
  hero: 2,
  feature: 1,
  surface: 0,
};

export interface EmphasisClaim {
  id: string;
  kind: EmphasisClaimKind;
  /** Mount order within the screen (lower = earlier). */
  order: number;
}

/** The single vivid winner among claims, or null when none claim. */
export function vividWinnerId(claims: readonly EmphasisClaim[]): string | null {
  let winner: EmphasisClaim | null = null;
  for (const claim of claims) {
    if (
      winner === null ||
      EMPHASIS_PRIORITY[claim.kind] > EMPHASIS_PRIORITY[winner.kind] ||
      (EMPHASIS_PRIORITY[claim.kind] === EMPHASIS_PRIORITY[winner.kind] &&
        claim.order < winner.order)
    ) {
      winner = claim;
    }
  }
  return winner?.id ?? null;
}

/** Whether this claim renders vivid (true) or demoted neutral+tint. */
export function claimIsVivid(claims: readonly EmphasisClaim[], id: string): boolean {
  return vividWinnerId(claims) === id;
}

/**
 * The 3 hub type tiers, derived from theme typography so every
 * theme/font scale keeps its voice: hero title, content
 * (section/card/row titles + body), meta (captions, badges,
 * eyebrows). Shared hub components read sizes from here instead
 * of inventing intermediate sizes (17/15/14/12 collapses to
 * content/meta; weight + contrast carry the sub-hierarchy).
 */
export interface HubTypeTiers {
  hero: number;
  content: number;
  meta: number;
}

export function hubTypeTiers(typography: {
  heading: number;
  body: number;
  caption: number;
}): HubTypeTiers {
  return { hero: typography.heading + 4, content: typography.body, meta: typography.caption + 1 };
}

/** Distinct sizes a set of hub styles uses (guard helper). */
export function distinctTypeSizes(sizes: readonly number[]): number {
  return new Set(sizes.map((size) => Math.round(size * 10) / 10)).size;
}
