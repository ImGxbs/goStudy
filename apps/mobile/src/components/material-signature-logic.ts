/**
 * Material signature animations (Gabriel approved pilot,
 * 2027-01-02): Material 3 Expressive's characteristic motion,
 * layered over the P1-P6 foundation without touching any other
 * theme's voice. Six scenes from the pilot generator
 * (assinatura-material-piloto/gerar-piloto-material.py):
 *
 * 1. Container transform — the tapped card itself morphs
 *    (position, size and top radius 24 -> 36) into the detail
 *    sheet on the P3 origin FLIP; card content leaves early
 *    (Effects), detail content arrives from progress 0.35,
 *    grabber fades in from 0.4. Spatial overshoot is contained
 *    (sheet morphSpring zeta 0.80, ~1.4%); opacity never
 *    overshoots (Effects rule).
 * 2. Spatial indicator — the wide tonal island's capsule
 *    stretches to ~1.55 tabs, squashes to 0.86 and settles with
 *    ~4% contained overshoot (springs in island-motion-logic,
 *    family "material"). The island NEVER minimises: always
 *    whole, 4 tabs with full labels; Responder above it.
 * 3. Expressive press — connected button group: the pressed
 *    segment expands x1.30 and its shape morphs (radius halves,
 *    height x0.93, tonal ripple), neighbours compress to absorb
 *    exactly that expansion (QA M1: a fixed x0.84 only conserved
 *    total width at 3 equal segments; 2 grew +7%, 4 shrank
 *    -4.5%, 10 shrank -11.4%). The shrink is distributed over
 *    the neighbours in proportion to their widths, so the group
 *    total is constant for any count/widths at any progress.
 * 4. Expressive cascade — cards enter staggered (45ms step),
 *    rising 52dp (hero 46dp) on spatialDefault physics and
 *    settling firm; opacity (Effects) clamps, never overshoots.
 * 5. Calm Responder — sanctuary: choosing an alternative
 *    crossfades the Responder above the island to its lit tonal
 *    fill in 160ms (<200ms), label colour crossfading in
 *    lockstep (QA M2), no bounce, no sweep, no halo; the
 *    answer is never revealed before the attempt.
 * 6. Reduced motion — the same state changes, crossfade only:
 *    nothing travels, stretches, expands or morphs. Opacity is
 *    the only thing that moves (80ms house ceiling).
 *
 * Cheap in the gesture: transform/opacity on the native driver
 * everywhere except the button-group layout widths and the
 * sheet radius mirror, which ride the JS driver only while
 * they move (segmented position already does). Low-end
 * simplifies instead of erasing: no radius mirror, half press
 * expansion, cascade settled (Entrance rule), shorter calm
 * crossfade, rigid indicator timing (island rule).
 *
 * Pure decisions only (no React Native imports) so every number
 * is unit-testable; glass-sheet/segmented/motion/answer-pill
 * render what comes back. Distances are dp, durations ms.
 */

/** Only the Material pair (dark/light) carries the signature. */
export function isMaterialSignatureTheme(themeId: string): boolean {
  return themeId.startsWith("material");
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export interface MaterialSignatureSpec {
  /** True only for the Material pair; every other theme neutral. */
  active: boolean;
  /** Reduced motion: crossfade only, no displacement anywhere. */
  crossfadeOnly: boolean;
  /** Crossfade window under reduced motion (house ceiling). */
  crossfadeMs: number;
  /* Scene 1 — container transform card -> sheet. */
  /** Sheet top radius at morph start (the card's shape). */
  containerRadiusFromDp: number;
  /** Sheet top radius settled (pilot dst radius). */
  containerRadiusToDp: number;
  /** Detail content fade window over morph progress. */
  containerContentFade: readonly [number, number];
  /** Grabber fade window over morph progress. */
  containerGrabberFade: readonly [number, number];
  /* Scene 2 — Spatial indicator (springs in island-motion-logic). */
  /** Capsule peak width in tab units mid-flight. */
  indicatorStretchPeak: number;
  /** Capsule vertical squash at full stretch. */
  indicatorSquashY: number;
  /** Leading-edge overshoot past the target tab (contained). */
  indicatorOvershoot: number;
  /* Scene 3 — expressive press (connected button group). */
  /** Pressed segment width factor at full press. */
  pressExpandFactor: number;
  /**
   * Pilot neighbour factor (x0.84 at 3 segments). Reference
   * only: the rendered neighbour factor is derived by
   * materialPressWidthFactors so total width is conserved for
   * any segment count (QA M1).
   */
  pressNeighborFactor: number;
  /**
   * Floor for the derived neighbour factor. A pressed segment
   * far wider than its neighbours cannot expand the full
   * x1.30 without crushing them; expansion yields at this
   * floor instead, so conservation holds and no neighbour
   * collapses below half width (its label clips inside).
   */
  pressNeighborFloorFactor: number;
  /** Pressed segment height factor at full press. */
  pressHeightFactor: number;
  /** Pressed radius as a fraction of its rest radius. */
  pressRadiusFactor: number;
  /** Tonal ripple peak opacity inside the pressed segment. */
  pressRippleOpacity: number;
  /** Press-in window (emphasized timing, no overshoot in). */
  pressInMs: number;
  /* Scene 4 — expressive cascade. */
  /** Stagger step between cascade items. */
  cascadeStaggerMs: number;
  /** Card rise distance (dp). */
  cascadeRiseDp: number;
  /** Hero rise distance (dp). */
  cascadeHeroRiseDp: number;
  /* Scene 5 — calm Responder (sanctuary: <200ms, no bounce). */
  /** Disabled -> lit tonal crossfade window. */
  responderCalmMs: number;
}

const NEUTRAL: MaterialSignatureSpec = {
  active: false,
  crossfadeOnly: false,
  crossfadeMs: 80,
  containerRadiusFromDp: 0,
  containerRadiusToDp: 0,
  containerContentFade: [0.7, 0.95],
  containerGrabberFade: [0, 0],
  indicatorStretchPeak: 1,
  indicatorSquashY: 1,
  indicatorOvershoot: 0,
  pressExpandFactor: 1,
  pressNeighborFactor: 1,
  pressNeighborFloorFactor: 1,
  pressHeightFactor: 1,
  pressRadiusFactor: 1,
  pressRippleOpacity: 0,
  pressInMs: 0,
  cascadeStaggerMs: 0,
  cascadeRiseDp: 0,
  cascadeHeroRiseDp: 0,
  responderCalmMs: 0,
};

/**
 * Resolve the signature for a theme under device constraints.
 * Reduced motion wins over low-end (preference over hardware),
 * matching the P1-P6 foundation and the One UI / Liquid Glass
 * signatures. Non-Material themes always resolve neutral, so
 * consumers can render unconditionally and only the Material
 * pair ever moves.
 */
export function resolveMaterialSignature(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): MaterialSignatureSpec {
  if (!isMaterialSignatureTheme(options.themeId)) return NEUTRAL;
  if (options.reducedMotion) {
    // Crossfade only: sheet, indicator, button group, cascade
    // and Responder swap state by opacity at the 80ms ceiling.
    // The settled sheet shape (36dp top radius) is the final
    // state, so it is simply there — it never morphs.
    return {
      ...NEUTRAL,
      active: true,
      crossfadeOnly: true,
      crossfadeMs: 80,
      containerRadiusFromDp: 36,
      containerRadiusToDp: 36,
      responderCalmMs: 80,
    };
  }
  if (options.lowEnd) {
    // Simplified, not erased (A04): no JS radius mirror (the
    // FLIP scale still morphs the perceived shape), half the
    // press expansion on timing, cascade settled by the
    // Entrance low-end rule, rigid indicator timing.
    return {
      ...NEUTRAL,
      active: true,
      containerRadiusFromDp: 36,
      containerRadiusToDp: 36,
      pressExpandFactor: 1.15,
      pressNeighborFactor: 0.92,
      pressNeighborFloorFactor: 0.5,
      pressHeightFactor: 0.97,
      pressRadiusFactor: 0.75,
      pressRippleOpacity: 0.14,
      pressInMs: 100,
      responderCalmMs: 120,
    };
  }
  return {
    active: true,
    crossfadeOnly: false,
    crossfadeMs: 80,
    // Pilot: card radius 24 morphs to sheet radius 36; detail
    // content from p=0.25 (0.35 here — the FLIP scale squashes
    // text the pilot drew unscaled), grabber from p=0.4.
    containerRadiusFromDp: 24,
    containerRadiusToDp: 36,
    containerContentFade: [0.35, 0.8],
    containerGrabberFade: [0.4, 0.8],
    // Pilot island(): width x(1+0.55), height x(1-0.14),
    // spatial() overshoot ~4% past the target.
    indicatorStretchPeak: 1.55,
    indicatorSquashY: 0.86,
    indicatorOvershoot: 0.04,
    // Pilot press: pressed x1.30 wide, x0.93 tall, radius
    // 32 -> 16; neighbours x0.84; ripple white 0.22.
    pressExpandFactor: 1.3,
    pressNeighborFactor: 0.84,
    pressNeighborFloorFactor: 0.5,
    pressHeightFactor: 0.93,
    pressRadiusFactor: 0.5,
    pressRippleOpacity: 0.22,
    pressInMs: 140,
    // Pilot cascade: 0.13 stagger step against a 0.55 item
    // window (~45ms against the spatialDefault settle), cards
    // rise 52dp, hero 46dp.
    cascadeStaggerMs: 45,
    cascadeRiseDp: 52,
    cascadeHeroRiseDp: 46,
    // Pilot Responder: Effects crossfade compressed into the
    // sanctuary budget — 160ms, no bounce anywhere.
    responderCalmMs: 160,
  };
}

/**
 * Sheet top radius at morph progress p (Spatial: a spring
 * overshoot past 1 carries the radius a whisper past 36 and
 * settles firm; progress below 0 clamps to the card shape).
 */
export function materialContainerRadius(progress: number, spec: MaterialSignatureSpec): number {
  const p = Number.isFinite(progress) ? Math.max(0, progress) : 0;
  return spec.containerRadiusFromDp + (spec.containerRadiusToDp - spec.containerRadiusFromDp) * p;
}

/**
 * Full-press width factor per segment, conserving the group
 * total for any count and any widths (QA M1). The pressed
 * segment's expansion delta is absorbed by the neighbours,
 * each shrinking by the same fraction of its own width (shrink
 * distributed in proportion to width). Equal widths: 2 segments
 * -> neighbour x0.70, 3 -> x0.85 (pilot x0.84), 4 -> x0.90,
 * 10 -> x0.967, pressed x1.30 throughout. If the neighbours
 * cannot absorb the full delta without dropping below the
 * floor factor, expansion yields instead — conservation and
 * the floor both hold. A lone segment never expands (nothing
 * to absorb it). Because every width then moves linearly with
 * press progress, the total is constant at every progress,
 * including release-spring overshoot past rest.
 */
export function materialPressWidthFactors(
  widths: readonly number[],
  pressedIndex: number,
  spec: MaterialSignatureSpec,
): number[] {
  const factors = widths.map(() => 1);
  const clean = widths.map((width) => (Number.isFinite(width) && width > 0 ? width : 0));
  const pressedWidth = clean[pressedIndex] ?? 0;
  if (widths.length < 2 || pressedWidth <= 0 || spec.pressExpandFactor <= 1) return factors;
  const neighborTotal = clean.reduce(
    (sum, width, index) => (index === pressedIndex ? sum : sum + width),
    0,
  );
  if (neighborTotal <= 0) return factors;
  const floor = Math.min(1, Math.max(0, spec.pressNeighborFloorFactor));
  const delta = Math.min((spec.pressExpandFactor - 1) * pressedWidth, (1 - floor) * neighborTotal);
  if (delta <= 0) return factors;
  return clean.map((width, index) =>
    index === pressedIndex ? 1 + delta / pressedWidth : width > 0 ? 1 - delta / neighborTotal : 1,
  );
}

/**
 * Button-group press geometry at press progress p, given the
 * segment's full-press width factor from
 * materialPressWidthFactors. Spatial values (width/height/
 * radius) may ride a release-spring overshoot slightly past
 * rest; the ripple opacity is Effects and clamps — it never
 * overshoots.
 */
export function materialPressGeometry(
  progress: number,
  spec: MaterialSignatureSpec,
  options: { pressed: boolean; widthFactor: number },
): { widthFactor: number; heightFactor: number; radiusFactor: number; rippleOpacity: number } {
  const p = Number.isFinite(progress) ? progress : 0;
  const fullWidthFactor = Number.isFinite(options.widthFactor) ? options.widthFactor : 1;
  if (!options.pressed) {
    return {
      widthFactor: 1 + (fullWidthFactor - 1) * p,
      heightFactor: 1,
      radiusFactor: 1,
      rippleOpacity: 0,
    };
  }
  return {
    widthFactor: 1 + (fullWidthFactor - 1) * p,
    heightFactor: 1 + (spec.pressHeightFactor - 1) * p,
    radiusFactor: 1 + (spec.pressRadiusFactor - 1) * p,
    rippleOpacity: spec.pressRippleOpacity * clamp01(p),
  };
}

/** Cascade delay/rise for the item at `index` (capped stagger). */
export function materialCascadeItem(
  index: number,
  spec: MaterialSignatureSpec,
  options: { hero: boolean; maxStaggered: number },
): { delayMs: number; riseDp: number } {
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const cap = Number.isFinite(options.maxStaggered) ? Math.max(0, options.maxStaggered) : 0;
  return {
    delayMs: Math.min(safeIndex, cap) * spec.cascadeStaggerMs,
    riseDp: options.hero ? spec.cascadeHeroRiseDp : spec.cascadeRiseDp,
  };
}

/**
 * Calm Responder crossfade at progress p: pure Effects —
 * opacity only, clamped, monotonic, settles at exactly 1.
 * No scale, no sweep, no bounce (sanctuary).
 */
export function materialResponderCalmOpacity(progress: number): number {
  return clamp01(progress);
}

/**
 * Calm Responder foreground crossfade at progress p (QA M2):
 * the lit label fades in over the disabled label in exact
 * lockstep with the background layer — never ahead of it (the
 * old instant fg swap flashed the lit colour at full strength
 * over the still-disabled surface), never behind it (disabled
 * fg lingering on the lit fill). Same clamped Effects curve,
 * so fg and bg arrive together at exactly 1.
 */
export function materialResponderCalmForegroundOpacity(progress: number): number {
  return clamp01(progress);
}
