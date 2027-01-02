/**
 * Minimalist signature animations (Gabriel approved pilot,
 * 2027-01-02): containment as the signature — almost nothing,
 * on purpose. Layered over the P1-P6 foundation without
 * touching any other theme's voice. Six scenes from the pilot
 * generator (assinatura-minimalist-piloto/
 * gerar-piloto-minimalist.py):
 *
 * 1. Contained entry — everything appears at once, fade only
 *    (~150ms), zero displacement, zero stagger, no hero
 *    scale. Hierarchy is typography + hairlines.
 * 2. Tab change — the island is always whole (4 tabs, full
 *    labels, never minimises) and the indicator is a 2dp
 *    hairline under the active label. It does not travel:
 *    the old hairline fades out in place while the new one
 *    fades in (~150ms crossfade). No capsule.
 * 3. Sheet without theatre — the sheet appears in place:
 *    fade ~180ms with an 8dp settle, no origin morph, no
 *    overshoot, whatever element opened it.
 * 4. Minimal press — surfaces that own their colours
 *    (chip/app-button) invert only the ink (~120ms); every
 *    other pressable dips opacity to the contained floor
 *    on the same timing, so no press is ever dead. Size,
 *    shape and position never change. No scale, no depth,
 *    no glow, no bloom.
 * 5. Calm Responder — selection and correctness change ink
 *    and weight only; the Responder above the island
 *    crossfades to its lit ink in ~120ms and session
 *    progress is a 2dp hairline. Nothing pops, nothing
 *    scales; the answer is never revealed before the
 *    attempt.
 * 6. Reduced motion — the same crossfade. The signature is
 *    already fade-only, so reduced motion resolves the
 *    exact same numbers: containment is the design, not
 *    the patch. Low-end too — a fade is already the
 *    cheapest voice a weak phone can render.
 *
 * Cheap in the gesture: opacity (and the sheet's 8dp
 * settle) on the native driver; no blur is animated and no
 * ambient is added — ambient remains Liquid Glass identity
 * only. Pure decisions only (no React Native imports) so
 * every number is unit-testable; motion/island-tab-bar/
 * glass-sheet/answer-pill/answer-session render what comes
 * back. Distances are dp, durations ms.
 */

/** Only the Minimalist pair (dark/light) carries the signature. */
export function isMinimalistSignatureTheme(themeId: string): boolean {
  return themeId.startsWith("minimalist");
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export interface MinimalistSignatureSpec {
  /** True only for the Minimalist pair; every other theme neutral. */
  active: boolean;
  /**
   * Fade-only voice: true whenever active (normal, reduced
   * and low-end alike) — nothing travels, scales or morphs.
   */
  crossfadeOnly: boolean;
  /* Scene 1 — contained entry. */
  /** Whole-surface fade window; everything at once. */
  entryFadeMs: number;
  /** Entry rise distance; 0 = zero displacement. */
  entryRiseDp: number;
  /** Entry stagger step; 0 = no cascade. */
  entryStaggerMs: number;
  /* Scene 2 — hairline indicator, island always whole. */
  /** Hairline width under the active label (dp). */
  indicatorHairlineWidthDp: number;
  /** Hairline thickness (dp). */
  indicatorHairlineHeightDp: number;
  /** Old/new hairline crossfade window; neither travels. */
  indicatorCrossfadeMs: number;
  /* Scene 3 — sheet in place. */
  /** Sheet fade window (no origin morph). */
  sheetFadeMs: number;
  /** Sheet settle distance while fading in (dp). */
  sheetSettleDp: number;
  /** Sheet fade-out window; leaving is faster than entering. */
  sheetExitFadeMs: number;
  /* Scene 4 — press ink invert / contained dip only. */
  /** Ink inversion (or opacity dip) window on press. */
  pressInkMs: number;
  /** Press scale; 1 = size never changes. */
  pressScale: number;
  /**
   * Opacity floor for pressables WITHOUT ink inversion
   * (cards, rows, tiles, island tabs, Responder): the one
   * contained state signal they get. Ink-inverting
   * surfaces stay at 1 — the inversion is their signal,
   * never both at once.
   */
  pressOpacityFloor: number;
  /* Scene 5 — calm Responder + hairline progress. */
  /** Disabled -> lit ink crossfade window (<200ms sanctuary). */
  responderCalmMs: number;
  /** Session progress hairline thickness (dp). */
  progressHairlineHeightDp: number;
}

const NEUTRAL: MinimalistSignatureSpec = {
  active: false,
  crossfadeOnly: false,
  entryFadeMs: 0,
  entryRiseDp: 0,
  entryStaggerMs: 0,
  indicatorHairlineWidthDp: 0,
  indicatorHairlineHeightDp: 0,
  indicatorCrossfadeMs: 0,
  sheetFadeMs: 0,
  sheetSettleDp: 0,
  sheetExitFadeMs: 0,
  pressInkMs: 0,
  pressScale: 1,
  pressOpacityFloor: 1,
  responderCalmMs: 0,
  progressHairlineHeightDp: 0,
};

/**
 * The one Minimalist voice. Reduced motion and low-end
 * resolve these exact numbers (scene 6): the crossfade IS
 * the reduced variant, so there is nothing to switch off
 * and no second timing table to drift.
 */
const CONTAINED: MinimalistSignatureSpec = {
  active: true,
  crossfadeOnly: true,
  // Pilot: entry fade ~150ms, zero displacement, all at once.
  entryFadeMs: 150,
  entryRiseDp: 0,
  entryStaggerMs: 0,
  // Pilot island(): 30x2 hairline under the active label,
  // crossfade ~150ms, no travel, no capsule.
  indicatorHairlineWidthDp: 30,
  indicatorHairlineHeightDp: 2,
  indicatorCrossfadeMs: 150,
  // Pilot sheet: fade ~180ms + 8dp settle, in place.
  sheetFadeMs: 180,
  sheetSettleDp: 8,
  sheetExitFadeMs: 140,
  // Pilot press: ink swaps in ~120ms, geometry intact.
  // Surfaces without an ink swap dip to 0.8 on the same
  // timing — clearly felt, still contained (no scale).
  pressInkMs: 120,
  pressScale: 1,
  pressOpacityFloor: 0.8,
  // Pilot Responder: ink crossfade ~120ms; progress hairline 2dp.
  responderCalmMs: 120,
  progressHairlineHeightDp: 2,
};

/**
 * Resolve the signature for a theme under device constraints.
 * Non-Minimalist themes always resolve neutral, so consumers
 * can render unconditionally and only the Minimalist pair
 * ever speaks this voice. Reduced/low-end intentionally do
 * not alter the numbers (scene 6).
 */
export function resolveMinimalistSignature(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): MinimalistSignatureSpec {
  if (!isMinimalistSignatureTheme(options.themeId)) return NEUTRAL;
  return CONTAINED;
}

/**
 * Any signature fade at progress p: pure opacity, clamped,
 * monotonic, settles at exactly 1. No overshoot exists in
 * this voice, so progress past 1 (a spring elsewhere) can
 * never push opacity past full.
 */
export function minimalistFadeOpacity(progress: number): number {
  return clamp01(progress);
}

/**
 * Hairline indicator geometry for a tab: centred under the
 * label, width capped so it never touches the neighbouring
 * tabs on narrow islands. Pure mirror of the island render,
 * for unit tests.
 */
export function minimalistHairlineGeometry(
  tabWidthDp: number,
  spec: MinimalistSignatureSpec,
): { widthDp: number; heightDp: number; leftDp: number } {
  const tabWidth = Number.isFinite(tabWidthDp) && tabWidthDp > 0 ? tabWidthDp : 0;
  const widthDp = Math.min(spec.indicatorHairlineWidthDp, tabWidth);
  return {
    widthDp,
    heightDp: spec.indicatorHairlineHeightDp,
    leftDp: (tabWidth - widthDp) / 2,
  };
}

/**
 * Press opacity floor for one surface: ink-inverting
 * surfaces (chip/app-button) never dip — the inversion is
 * the whole signal. Every other pressable dips to the
 * contained floor so the press is never dead. Neutral
 * (non-Minimalist) specs never dip here; their own press
 * tokens own the floor.
 */
export function minimalistPressOpacityFloor(
  spec: MinimalistSignatureSpec,
  inkInvert: boolean,
): number {
  if (!spec.active || inkInvert) return 1;
  return spec.pressOpacityFloor;
}
