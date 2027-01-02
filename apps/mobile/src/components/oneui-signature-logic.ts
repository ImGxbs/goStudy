/**
 * One UI 9.0 signature animations (Gabriel approved pilot v3,
 * 2027-01-02): the theme's characteristic motion, layered over the
 * P1-P6 foundation without touching any other theme's voice.
 *
 * 1. Viewing / interaction — the large title collapses into the
 *    frosted compact bar as the viewing area scrolls (the bar and
 *    its blur already shipped with the One UI theme; the signature
 *    adds the large header crossfading/shrinking out and the island
 *    gaining elevation — a small lift plus a deepening shadow halo —
 *    on the same scroll progress). Hierarchy is untouched: 4 tabs,
 *    Responder above the island, island never minimises.
 * 2. Sheet pushes content in depth — while a sheet is open the app
 *    content behind it recedes (scale + sink + rounded corners +
 *    extra dim) on the shared sheet-presence progress, so the sheet
 *    reads as pushing the previous layer back, One UI style.
 * 3. Capsule settles firm — the island selection capsule travels
 *    with a short overshoot and a firm landing (springs in
 *    island-motion-logic, family "one-ui"): near-rigid, minimal
 *    stretch/squash, unlike the Liquid Glass droplet.
 * 4. Reduced motion — the same state changes, crossfade only: no
 *    lift, no depth scale/sink, no capsule travel (the capsule
 *    crossfade already shipped in P2). Opacity is the only thing
 *    that moves.
 *
 * Cheap in the gesture: every value here is transform/opacity on
 * the native driver; blur intensity is never animated (the frosted
 * bar's blur is static, only its opacity/transform interpolate),
 * and the sheet material stays cheap while moving (P3 rule).
 * Low-end simplifies instead of erasing: no root depth scale (a
 * full-screen raster), a smaller island lift, and the collapsing
 * bar keeps its existing low-end opt-out.
 *
 * Pure decisions only (no React Native imports) so every number is
 * unit-testable; screen/island-tab-bar/glass-sheet render what
 * comes back. Distances are dp.
 */

/** Scroll band (dp) over which the large title collapses. */
export const ONEUI_COLLAPSE_RANGE: readonly [number, number] = [48, 96];
/** Large header crossfade band: starts before the bar, ends with it. */
export const ONEUI_HEADER_FADE_RANGE: readonly [number, number] = [32, 88];

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Only the One UI 9.0 pair (light/dark) carries the signature. */
export function isOneUiSignatureTheme(themeId: string): boolean {
  return themeId.startsWith("one-ui");
}

/** Collapse progress 0..1 for a scroll offset (viewing area). */
export function oneUiCollapseProgress(scrollY: number): number {
  const [start, end] = ONEUI_COLLAPSE_RANGE;
  if (!Number.isFinite(scrollY)) return 0;
  return clamp01((scrollY - start) / (end - start));
}

export interface OneUiSignatureSpec {
  /** True only for the One UI pair; every other theme is neutral. */
  active: boolean;
  /** Reduced motion: crossfade only, no displacement anywhere. */
  crossfadeOnly: boolean;
  /** Compact frosted bar entrance offset (dp, negative = from above). */
  barTranslateYDp: number;
  /** Compact bar scale at collapse start (settles to 1). */
  barScaleFrom: number;
  /** Large header scale at full collapse (shrinks as it fades). */
  headerScaleTo: number;
  /** Island lift at full collapse (dp, negative = up). */
  islandLiftDp: number;
  /** Island shadow halo opacity at full collapse. */
  islandShadowOpacity: number;
  /** Shadow halo sink at full collapse (dp below its rest offset). */
  islandShadowSinkDp: number;
  /** Content scale behind an open sheet (1 = no depth push). */
  sheetDepthScale: number;
  /** Content sink behind an open sheet (dp). */
  sheetDepthTranslateYDp: number;
  /** Extra dim over the receded content (over the sheet veil). */
  sheetDepthDimOpacity: number;
  /** Corner radius of the receded content layer (dp). */
  sheetDepthRadiusDp: number;
}

const NEUTRAL: OneUiSignatureSpec = {
  active: false,
  crossfadeOnly: false,
  barTranslateYDp: 0,
  barScaleFrom: 1,
  headerScaleTo: 1,
  islandLiftDp: 0,
  islandShadowOpacity: 0,
  islandShadowSinkDp: 0,
  sheetDepthScale: 1,
  sheetDepthTranslateYDp: 0,
  sheetDepthDimOpacity: 0,
  sheetDepthRadiusDp: 0,
};

/**
 * Resolve the signature for a theme under device constraints.
 * Reduced motion wins over low-end (preference over hardware),
 * matching the P1-P6 foundation. Non-One-UI themes always resolve
 * neutral, so consumers can render unconditionally and only the
 * One UI pair ever moves.
 */
export function resolveOneUiSignature(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): OneUiSignatureSpec {
  if (!isOneUiSignatureTheme(options.themeId)) return NEUTRAL;
  if (options.reducedMotion) {
    // Crossfade only: the bar/header/island shadow fade between
    // the same two states, nothing travels, scales or sinks. The
    // sheet depth push is displacement, so it is off entirely —
    // the existing veil crossfade carries the sheet entrance.
    return {
      ...NEUTRAL,
      active: true,
      crossfadeOnly: true,
      islandShadowOpacity: 0.32,
    };
  }
  if (options.lowEnd) {
    // Simplified, not erased: transform/opacity only, no
    // full-screen depth raster, smaller lift. The collapsing bar
    // itself keeps its existing low-end opt-out in Screen.
    return {
      ...NEUTRAL,
      active: true,
      barTranslateYDp: -8,
      barScaleFrom: 0.99,
      headerScaleTo: 0.98,
      islandLiftDp: -2,
      islandShadowOpacity: 0.26,
      islandShadowSinkDp: 4,
    };
  }
  return {
    active: true,
    crossfadeOnly: false,
    barTranslateYDp: -8,
    barScaleFrom: 0.985,
    headerScaleTo: 0.96,
    islandLiftDp: -4,
    islandShadowOpacity: 0.38,
    islandShadowSinkDp: 8,
    // Pilot v3 receded to 0.93/+26dp; 0.95/+18dp keeps the push
    // readable on device while the origin-morph return (which
    // recaptures its rect under the receded layer) stays close
    // to the element it returns to.
    sheetDepthScale: 0.95,
    sheetDepthTranslateYDp: 18,
    sheetDepthDimOpacity: 0.18,
    sheetDepthRadiusDp: 36,
  };
}

/** Island elevation at a collapse progress (pure mirror for tests). */
export function oneUiIslandElevation(
  progress: number,
  spec: OneUiSignatureSpec,
): { liftDp: number; shadowOpacity: number; shadowSinkDp: number } {
  const p = clamp01(progress);
  return {
    liftDp: spec.islandLiftDp * p || 0,
    shadowOpacity: spec.islandShadowOpacity * p,
    shadowSinkDp: spec.islandShadowSinkDp * p,
  };
}

/** Content depth behind a sheet at a presence progress (0..1). */
export function oneUiSheetDepth(
  presence: number,
  spec: OneUiSignatureSpec,
): { scale: number; translateYDp: number; dimOpacity: number } {
  const p = clamp01(presence);
  return {
    scale: 1 - (1 - spec.sheetDepthScale) * p,
    translateYDp: spec.sheetDepthTranslateYDp * p || 0,
    dimOpacity: spec.sheetDepthDimOpacity * p,
  };
}
