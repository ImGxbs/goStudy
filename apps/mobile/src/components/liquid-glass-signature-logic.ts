/**
 * Liquid Glass signature animations (Gabriel approved pilot,
 * 2027-01-02): the theme's characteristic motion, layered over the
 * P1-P6 foundation without touching any other theme's voice. The
 * colorful ambient is the identity (not an iOS theme); glass is
 * the functional lens over it. Six scenes from the pilot:
 *
 * 1. Materialization — a sheet is born from the ambient: it gains
 *    body (scale 0.94 -> 1 over the existing rise/morph), its rim
 *    ignites and a specular sweep crosses the glass while it
 *    forms. The cheap opaque tint during the gesture (P3 rule)
 *    is the frost; refraction still lights only once settled.
 * 2. Card becomes hero — extends the P3 morph to navigation: the
 *    tapped board card travels and grows into the board page's
 *    hero header, rim brightening on the way, page content
 *    arriving after it. No dry cut.
 * 3. Responder ignites — choosing an alternative lights the
 *    Responder above the island: a halo is born, light sweeps
 *    left to right with a bright front, and it settles with a
 *    whisper of growth. Sanctuary rules: under 200ms, no bounce,
 *    no shake, no confetti — the answer is never revealed early.
 * 4. Ambient by area — switching tabs crosses the ambient hue
 *    (blobs drift against each other through the crossfade) and
 *    the glass refracts the new color: capsule and island tint
 *    crossfade their hue with the droplet instead of jumping.
 * 5. Droplet capsule — the P2 droplet gains its glass: a specular
 *    highlight travels inside it, a halo of the area hue breathes
 *    with the stretch, and it settles with a small bulge. The
 *    island NEVER minimises on scroll: always whole, 4 tabs with
 *    full labels (Gabriel over Apple).
 * 6. Reduced motion — the same state changes, crossfade only:
 *    nothing travels, stretches, sweeps or grows. Opacity is the
 *    only thing that moves (80ms house ceiling).
 *
 * Cheap in the gesture: every value here is transform/opacity on
 * the native driver; blur intensity is never animated and no new
 * live lens is created (budget stays max 3, no glass-on-glass —
 * highlights/halos are plain translucent layers). Low-end
 * simplifies instead of erasing: no sweep/halo/highlight layers,
 * shorter travels, crossfades kept (A04 criterion).
 *
 * Pure decisions only (no React Native imports) so every number
 * is unit-testable; glass-sheet/past-exams/answer-pill/
 * island-tab-bar/glass-surface render what comes back.
 * Distances are dp, durations ms.
 */

/** Only the Liquid Glass pair (dark/light) carries the signature. */
export function isLiquidGlassSignatureTheme(themeId: string): boolean {
  return themeId.startsWith("liquid-glass");
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export interface LiquidGlassSignatureSpec {
  /** True only for the Liquid Glass pair; every other theme neutral. */
  active: boolean;
  /** Reduced motion: crossfade only, no displacement anywhere. */
  crossfadeOnly: boolean;
  /** Crossfade window under reduced motion (house ceiling). */
  crossfadeMs: number;
  /* Scene 1 — materialization (sheet). */
  /** Sheet scale at progress 0 for a non-origin sheet (gains body). */
  sheetScaleFrom: number;
  /** Specular sweep band peak opacity (0 = no sweep layer). */
  sheetSweepPeakOpacity: number;
  /** Rim overlay opacity once materialized (ignites with progress). */
  sheetRimOpacity: number;
  /* Scene 2 — card becomes hero. */
  /** Hero morph duration, inside the 300-420ms sheet band. */
  heroMorphMs: number;
  /** Page content fade delay after the morph starts. */
  heroContentDelayMs: number;
  /** Page content rise while fading in (dp). */
  heroContentRiseDp: number;
  /* Scene 3 — Responder ignites (sanctuary: <200ms, no bounce). */
  responderIgniteMs: number;
  /** Halo peak opacity behind the pill (0 = no halo layer). */
  responderHaloOpacity: number;
  /** Settle growth at the end of ignition (1 = none). */
  responderGrowScale: number;
  /** Light front width sweeping the pill (dp). */
  responderFrontWidthDp: number;
  /* Scene 4 — ambient by area. */
  /** Ambient crossfade duration (identity crossing, not UI chrome). */
  ambientCrossfadeMs: number;
  /** Blob drift through the crossfade (dp, each layer opposite). */
  ambientDriftDp: number;
  /** Capsule/island-tint hue crossfade riding the droplet. */
  hueCrossfadeMs: number;
  /* Scene 5 — droplet capsule (island never minimises). */
  /** Specular highlight peak opacity inside the droplet. */
  dropletHighlightOpacity: number;
  /** Area-hue halo peak opacity around the droplet. */
  dropletHaloOpacity: number;
  /** Extra settle bulge factor at full compression (1 = none). */
  dropletSettleBulge: number;
}

const NEUTRAL: LiquidGlassSignatureSpec = {
  active: false,
  crossfadeOnly: false,
  crossfadeMs: 80,
  sheetScaleFrom: 1,
  sheetSweepPeakOpacity: 0,
  sheetRimOpacity: 0,
  heroMorphMs: 0,
  heroContentDelayMs: 0,
  heroContentRiseDp: 0,
  responderIgniteMs: 0,
  responderHaloOpacity: 0,
  responderGrowScale: 1,
  responderFrontWidthDp: 0,
  ambientCrossfadeMs: 450,
  ambientDriftDp: 0,
  hueCrossfadeMs: 0,
  dropletHighlightOpacity: 0,
  dropletHaloOpacity: 0,
  dropletSettleBulge: 1,
};

/**
 * Resolve the signature for a theme under device constraints.
 * Reduced motion wins over low-end (preference over hardware),
 * matching the P1-P6 foundation and the One UI signature.
 * Non-Liquid-Glass themes always resolve neutral, so consumers
 * can render unconditionally and only the Liquid Glass pair
 * ever moves.
 */
export function resolveLiquidGlassSignature(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): LiquidGlassSignatureSpec {
  if (!isLiquidGlassSignatureTheme(options.themeId)) return NEUTRAL;
  if (options.reducedMotion) {
    // Crossfade only: sheet/hero/responder/ambient/capsule swap
    // state by opacity at the 80ms ceiling. No scale, sweep,
    // travel, stretch, halo growth or drift anywhere; the hue
    // crossfades are opacity, so they stay (shortened).
    return {
      ...NEUTRAL,
      active: true,
      crossfadeOnly: true,
      crossfadeMs: 80,
      heroMorphMs: 80,
      responderIgniteMs: 80,
      ambientCrossfadeMs: 80,
      hueCrossfadeMs: 80,
    };
  }
  if (options.lowEnd) {
    // Simplified, not erased (A04): transform/opacity only, the
    // extra light layers (sweep, halos, highlight) are dropped,
    // travels shorten. The ambient itself is already off on
    // low-end (glass-surface), so drift stays 0.
    return {
      ...NEUTRAL,
      active: true,
      sheetScaleFrom: 0.98,
      sheetRimOpacity: 0.35,
      heroMorphMs: 260,
      heroContentDelayMs: 60,
      heroContentRiseDp: 6,
      responderIgniteMs: 160,
      responderFrontWidthDp: 28,
      hueCrossfadeMs: 180,
    };
  }
  return {
    active: true,
    crossfadeOnly: false,
    crossfadeMs: 80,
    // Pilot: sheet born at 0.94 scale, rim 110 -> 190 alpha,
    // sweep peak ~64/255 white.
    sheetScaleFrom: 0.94,
    sheetSweepPeakOpacity: 0.25,
    sheetRimOpacity: 0.55,
    heroMorphMs: 340,
    heroContentDelayMs: 110,
    heroContentRiseDp: 14,
    // Pilot ignition compressed into the sanctuary budget:
    // 180ms total, halo born with the light, +2.2% settle grow.
    responderIgniteMs: 180,
    responderHaloOpacity: 0.45,
    responderGrowScale: 1.022,
    responderFrontWidthDp: 36,
    ambientCrossfadeMs: 450,
    ambientDriftDp: 14,
    hueCrossfadeMs: 260,
    dropletHighlightOpacity: 0.65,
    dropletHaloOpacity: 0.35,
    dropletSettleBulge: 1.05,
  };
}

/**
 * Specular sweep opacity at sheet progress p: born and dies with
 * the materialization (sin window), so the layer only exists
 * while the glass forms or dematerializes — never at rest, never
 * during a drag (progress stays 1 there).
 */
export function liquidSheetSweepOpacity(progress: number, peak: number): number {
  const p = clamp01(progress);
  return Math.sin(Math.PI * p) * Math.max(0, peak);
}

/**
 * Responder ignition at progress p (0 = just enabled, 1 = lit):
 * the light front position as a fraction of the pill width, the
 * halo strength (born with the light, then resting), and the
 * settle growth (a single small swell at the end, no bounce —
 * it returns to exactly 1).
 */
export function liquidResponderIgnition(
  progress: number,
  spec: LiquidGlassSignatureSpec,
): { frontFraction: number; haloOpacity: number; growScale: number } {
  const p = clamp01(progress);
  const swell = p > 0.72 ? Math.sin((Math.PI * (p - 0.72)) / 0.28) : 0;
  return {
    frontFraction: p,
    haloOpacity: spec.responderHaloOpacity * p,
    growScale: 1 + (spec.responderGrowScale - 1) * swell,
  };
}

/**
 * Droplet glass at a capsule width in tab units (1 = rest):
 * highlight and halo breathe with the stretch (full at ~1.45
 * tabs, the Liquid Glass adjacent-tab peak), the highlight
 * travels toward the leading edge, and compression below rest
 * (the settle overshoot) bulges the capsule taller. Pure mirror
 * of the component interpolations, for unit tests.
 */
export function liquidDropletGlass(
  widthTabs: number,
  spec: LiquidGlassSignatureSpec,
): {
  highlightOpacity: number;
  haloOpacity: number;
  highlightShiftFraction: number;
  bulgeY: number;
} {
  const width = Number.isFinite(widthTabs) ? widthTabs : 1;
  const stretch = clamp01((width - 1) / 0.45);
  const compression = clamp01((1 - width) / 0.08);
  return {
    highlightOpacity: spec.dropletHighlightOpacity * (0.28 + 0.72 * stretch),
    haloOpacity: spec.dropletHaloOpacity * stretch,
    highlightShiftFraction: 0.16 * stretch,
    bulgeY: 1 + (spec.dropletSettleBulge - 1) * compression,
  };
}

/** Window-coordinate rect (measureInWindow), like SheetOriginRect. */
export interface LiquidHeroRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Card -> hero morph geometry: the hero-sized overlay scaled and
 * translated so its visual rect IS the card rect at progress 0
 * and the hero rect at progress 1 (same FLIP math as the P3
 * sheet morph). Scales floored, never 0; degenerate rects
 * resolve null and the caller falls back to a plain fade.
 */
export function liquidHeroMorphTransform(options: {
  from: LiquidHeroRect;
  to: LiquidHeroRect;
}): { scaleX: number; scaleY: number; translateX: number; translateY: number } | null {
  const { from, to } = options;
  const values = [from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height];
  if (!values.every(Number.isFinite)) return null;
  if (from.width < 24 || from.height < 24 || to.width < 24 || to.height < 24) return null;
  return {
    scaleX: Math.min(1, Math.max(0.05, from.width / to.width)),
    scaleY: Math.min(1, Math.max(0.05, from.height / to.height)),
    translateX: from.x + from.width / 2 - (to.x + to.width / 2),
    translateY: from.y + from.height / 2 - (to.y + to.height / 2),
  };
}
