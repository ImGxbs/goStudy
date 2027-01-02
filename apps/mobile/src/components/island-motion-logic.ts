/**
 * Pilot A2 — island morphing into the Now Bar: pure timing/geometry
 * decisions for the tabs <-> Now Bar transition, kept free of React
 * Native imports so they are unit-testable like the other *-logic
 * modules. The component (island-tab-bar.tsx) owns the Animated
 * values; this module only resolves how long each phase runs, in
 * which order, and how an interrupted transition rescales.
 *
 * Inviolable geometry (Gabriel): the approved island format never
 * changes — same width, margin, capsule radius and rest position.
 * Only the height interpolates between the two heights that already
 * exist (tab island x Now Bar), and the Responder above it keeps its
 * shape and 12dp gap, following the island top continuously.
 *
 * Reduced motion and low-end are SEPARATE constraints (report
 * finding 6): reduced motion is an accessibility preference and
 * collapses to a single <=80ms crossfade with no displacement,
 * scale, cascade or pulse; a weak phone keeps the same transition,
 * only shorter and simplified (no cascade, timing only, no spring).
 */

export type IslandThemeFamily = "base" | "one-ui" | "liquid-glass" | "material" | "minimalist";

/** Theme voice for the morph, from the theme id (light/dark share it). */
export function islandThemeFamily(themeId: string): IslandThemeFamily {
  if (themeId.startsWith("one-ui")) return "one-ui";
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  // initial-dark (print) keeps the base voice. One UI split out
  // for its signature capsule (below); its Now Bar morph table
  // entry intentionally mirrors base, so only the capsule voice
  // changes.
  return "base";
}

export type IslandCurveName = "oneUi" | "sheet" | "emphasized" | "standard";

/** Now Bar content groups, in entrance cascade order. */
export const ISLAND_NOW_BAR_GROUPS = ["dot", "label", "timer", "button"] as const;
export type IslandNowBarGroup = (typeof ISLAND_NOW_BAR_GROUPS)[number];

export interface IslandMotionSpec {
  family: IslandThemeFamily;
  /** Tabs -> Now Bar total (height interpolation window). */
  enterMs: number;
  /** Now Bar -> tabs total; leaving is faster than entering. */
  exitMs: number;
  /** Theme curve for the shell height interpolation. */
  curveName: IslandCurveName;
  /** Entrance: tab content fades/slides out over this window. */
  tabsOutMs: number;
  /** Return: tab content starts fading in after this delay... */
  tabsInDelayMs: number;
  /** ...over this window (tabsInDelayMs + tabsInMs === exitMs). */
  tabsInMs: number;
  /** Entrance cascade delays per group (dot, label, timer, button). */
  groupDelaysMs: readonly [number, number, number, number];
  /** Return cascade delays per group (reverse: button leaves first). */
  groupExitDelaysMs: readonly [number, number, number, number];
  /** Per-group entrance fade/shift window. */
  groupEnterMs: number;
  /** Per-group exit fade/shift window. */
  groupExitMs: number;
  /** Entrance rise distance for Now Bar groups (dp); 0 = fade only. */
  groupShiftDp: number;
  /** Exit drift for tab content / Now Bar groups (dp, negative = up). */
  exitShiftDp: number;
  /** Pause button entrance scale start; 1 = no scale (flat themes). */
  buttonScaleFrom: number;
  /** Pause button scale settles with the theme gentle spring. */
  buttonSpring: boolean;
  /** Glass tint opacity interpolation window (values unchanged). */
  tintMs: number;
  /** Progress bar slide to the new fraction (continuous, no rounding). */
  progressMs: number;
  /** Pause <-> play icon morph window. */
  pauseMorphMs: number;
  /** Pause/play icon crossfade scale start; 1 = fade only. */
  pauseScaleFrom: number;
  /**
   * Reduced motion: the shell height assumes its final value at the
   * start of the crossfade instead of interpolating (the resting
   * geometry is identical; the fade covers the swap).
   */
  heightSnap: boolean;
  /** True when groups cascade; false = one shared fade (low-end). */
  cascade: boolean;
}

const FAMILY_TABLE: Record<
  IslandThemeFamily,
  {
    enterMs: number;
    exitMs: number;
    curveName: IslandCurveName;
    groupShiftDp: number;
    buttonScaleFrom: number;
  }
> = {
  // Print (initial-dark): the current default voice.
  base: { enterMs: 340, exitMs: 280, curveName: "oneUi", groupShiftDp: 8, buttonScaleFrom: 0.92 },
  // One UI 9.0 signature: Now Bar morph unchanged from base.
  "one-ui": {
    enterMs: 340,
    exitMs: 280,
    curveName: "oneUi",
    groupShiftDp: 8,
    buttonScaleFrom: 0.92,
  },
  // Liquid Glass: Apple sheet curve already adopted in Pilot A.
  "liquid-glass": {
    enterMs: 360,
    exitMs: 300,
    curveName: "sheet",
    groupShiftDp: 8,
    buttonScaleFrom: 0.92,
  },
  // Material 3 Expressive: emphasized curve; the gentle spring token
  // already carries spatialDefault physics for the pause button.
  material: {
    enterMs: 350,
    exitMs: 300,
    curveName: "emphasized",
    groupShiftDp: 8,
    buttonScaleFrom: 0.92,
  },
  // Minimalist: shorter, no button scale, smaller shift — flat stays flat.
  minimalist: {
    enterMs: 240,
    exitMs: 200,
    curveName: "standard",
    groupShiftDp: 6,
    buttonScaleFrom: 1,
  },
};

/**
 * Resolve the morph spec for a theme under device constraints.
 * Reduced motion wins over low-end (it is the stricter, preference
 * based variant); low-end never collapses into the reduced variant.
 */
export function resolveIslandMotion(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): IslandMotionSpec {
  const family = islandThemeFamily(options.themeId);
  const base = FAMILY_TABLE[family];
  if (options.reducedMotion) {
    // Single 80ms crossfade (effectiveDurationMs ceiling), no
    // displacement, no scale, no cascade, no pulse (component-side).
    return {
      family,
      enterMs: 80,
      exitMs: 80,
      curveName: base.curveName,
      tabsOutMs: 80,
      tabsInDelayMs: 0,
      tabsInMs: 80,
      groupDelaysMs: [0, 0, 0, 0],
      groupExitDelaysMs: [0, 0, 0, 0],
      groupEnterMs: 80,
      groupExitMs: 80,
      groupShiftDp: 0,
      exitShiftDp: 0,
      buttonScaleFrom: 1,
      buttonSpring: false,
      tintMs: 80,
      progressMs: 80,
      pauseMorphMs: 80,
      pauseScaleFrom: 1,
      heightSnap: true,
      cascade: false,
    };
  }
  if (options.lowEnd) {
    // Shorter and simplified, not erased: tabs out in 60ms, then the
    // Now Bar groups enter together in one 140ms fade (200ms total);
    // return mirrors it in 170ms. Timing only, no spring/scale.
    return {
      family,
      enterMs: 200,
      exitMs: 170,
      curveName: base.curveName,
      tabsOutMs: 60,
      tabsInDelayMs: 60,
      tabsInMs: 110,
      groupDelaysMs: [60, 60, 60, 60],
      groupExitDelaysMs: [0, 0, 0, 0],
      groupEnterMs: 140,
      groupExitMs: 90,
      groupShiftDp: 6,
      exitShiftDp: -6,
      buttonScaleFrom: 1,
      buttonSpring: false,
      tintMs: 140,
      progressMs: 250,
      pauseMorphMs: 100,
      pauseScaleFrom: 1,
      heightSnap: false,
      cascade: false,
    };
  }
  // Cascade windows are specified against the base 340/280ms totals.
  // Shorter families (minimalist 240/200) compress them
  // proportionally so the last group still lands inside the total;
  // longer families (liquid glass/material) keep the base windows
  // and let the shell height finish last.
  const enterFactor = Math.min(1, base.enterMs / 340);
  const exitFactor = Math.min(1, base.exitMs / 280);
  const enterWindow = (ms: number) => Math.round(ms * enterFactor);
  const exitWindow = (ms: number) => Math.round(ms * exitFactor);
  const tabsInDelayMs = exitWindow(95);
  return {
    family,
    enterMs: base.enterMs,
    exitMs: base.exitMs,
    curveName: base.curveName,
    tabsOutMs: enterWindow(100),
    tabsInDelayMs,
    tabsInMs: base.exitMs - tabsInDelayMs,
    // 70ms base + the existing 30ms stagger token between groups:
    // dot -> label -> timer/progress -> pause button. The short
    // overlap with the tabs exit means the island is never empty and
    // never shows both contents legible at once.
    groupDelaysMs: [enterWindow(70), enterWindow(100), enterWindow(130), enterWindow(160)],
    // Reverse cascade on return: button -> timer -> label -> dot.
    groupExitDelaysMs: [exitWindow(60), exitWindow(40), exitWindow(20), 0],
    groupEnterMs: enterWindow(180),
    groupExitMs: exitWindow(110),
    groupShiftDp: base.groupShiftDp,
    exitShiftDp: -6,
    buttonScaleFrom: base.buttonScaleFrom,
    buttonSpring: base.buttonScaleFrom < 1,
    tintMs: enterWindow(240),
    progressMs: 450,
    pauseMorphMs: 160,
    pauseScaleFrom: 0.82,
    heightSnap: false,
    cascade: true,
  };
}

/** Clamp a session progress fraction to 0..1 (non-finite reads as 0). */
export function clampIslandProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Accessibility value for the progressbar: the rounded TARGET percent.
 * The visual bar slides to the exact fraction; TalkBack announces the
 * destination once, never per animation frame.
 */
export function islandProgressA11yNow(value: number): number {
  return Math.round(clampIslandProgress(value) * 100);
}

/**
 * Resting island height for one state: the measured real content
 * height, never below the state's floor (islandMinHeight for tabs,
 * 72 for the Now Bar). At large font scales the measured content is
 * taller than the floor, and the morph must target that measured
 * height — targeting the fixed floor would end with a layout jump.
 */
export function islandRestHeight(measured: number | null | undefined, floor: number): number {
  const safeFloor = Number.isFinite(floor) && floor > 0 ? floor : 0;
  if (measured === null || measured === undefined || !Number.isFinite(measured)) {
    return safeFloor;
  }
  return Math.max(safeFloor, measured);
}

/**
 * How far the morph currently is between the two resting heights
 * (0 = tabs, 1 = Now Bar), derived from the animated height value.
 * Null when the two heights coincide (fraction is meaningless; the
 * caller falls back to elapsed time). Used to reverse an interrupted
 * transition from its current point with proportional duration.
 */
export function islandTransitionFraction(
  height: number,
  tabsHeight: number,
  nowBarHeight: number,
): number | null {
  if (!Number.isFinite(height) || !Number.isFinite(tabsHeight) || !Number.isFinite(nowBarHeight)) {
    return null;
  }
  const span = nowBarHeight - tabsHeight;
  if (Math.abs(span) < 0.5) return null;
  return Math.max(0, Math.min(1, (height - tabsHeight) / span));
}

/**
 * Scale factor for reversing mid-transition: the remaining distance
 * fraction, floored so a barely-started morph still crossfades
 * visibly instead of snapping, capped at the full duration.
 */
export function islandReverseScale(fullMs: number, remainingFraction: number): number {
  if (!Number.isFinite(fullMs) || fullMs <= 0) return 1;
  const fraction = Number.isFinite(remainingFraction)
    ? Math.max(0, Math.min(1, remainingFraction))
    : 1;
  return Math.max(Math.min(1, 60 / fullMs), Math.min(1, fraction));
}

/**
 * A spec with every window/delay scaled by `factor` (interrupted
 * reversal). Durations keep a small floor so no phase becomes a
 * zero-length cut; geometry (shifts, scales) is untouched.
 */
export function scaleIslandMotion(spec: IslandMotionSpec, factor: number): IslandMotionSpec {
  const safe = Number.isFinite(factor) ? Math.max(0, Math.min(1, factor)) : 1;
  if (safe >= 1) return spec;
  const duration = (ms: number) => Math.max(40, Math.round(ms * safe));
  const delay = (ms: number) => Math.round(ms * safe);
  const delays = (
    values: readonly [number, number, number, number],
  ): readonly [number, number, number, number] => [
    delay(values[0]),
    delay(values[1]),
    delay(values[2]),
    delay(values[3]),
  ];
  return {
    ...spec,
    enterMs: duration(spec.enterMs),
    exitMs: duration(spec.exitMs),
    tabsOutMs: duration(spec.tabsOutMs),
    tabsInDelayMs: delay(spec.tabsInDelayMs),
    tabsInMs: duration(spec.tabsInMs),
    groupDelaysMs: delays(spec.groupDelaysMs),
    groupExitDelaysMs: delays(spec.groupExitDelaysMs),
    groupEnterMs: duration(spec.groupEnterMs),
    groupExitMs: duration(spec.groupExitMs),
    tintMs: duration(spec.tintMs),
  };
}

/* Pilot P2 — droplet indicator -------------------------------------
 * The selected capsule travels between tabs as an elastic droplet:
 * the leading edge shoots to the destination first, the trailing
 * edge hesitates a beat and follows on a softer spring, stretching
 * the capsule mid-flight and settling flat on arrival ("a frente
 * chega antes, a cauda acompanha e assenta"). The component keeps
 * two Animated values — the capsule's left and right edges in tab
 * units — and derives translateX/scaleX/scaleY from them, so the
 * whole droplet is transform-only on the native driver and a new
 * tap retargets both springs mid-flight (interruptible, never
 * queued). Tab content crossfades without sliding (motion-logic
 * tabSceneRanges); the island never minimises on scroll and the
 * Responder keeps its place above it (Gabriel over Apple).
 *
 * Springs were tuned by simulating the step response: adjacent-tab
 * stretch ~1.55x (Liquid Glass), ~1.45x (base/One UI 9.0), ~1.56x
 * with contained ~4% overshoot and 0.86 squash (Material
 * signature, pilot approved 2027-01-02); the leading edge
 * reaches 90% in ~85-115ms and the tail settles within 2% of a tab
 * in ~210-235ms, inside the <300ms common-UI ceiling. Minimalist
 * signature replaces the capsule with a hairline crossfade in
 * place (same under reduced/low-end); other families' low-end
 * keeps a short rigid timing slide; reduced motion is a
 * crossfade only — no travel, no stretch, the selected
 * label/icon colour carries the meaning.
 */

export interface IslandSpringTokens {
  damping: number;
  stiffness: number;
  mass: number;
}

export interface IslandIndicatorSpec {
  family: IslandThemeFamily;
  /**
   * droplet = two-edge springs; timing = rigid slide;
   * crossfade = reduced; hairline = Minimalist signature
   * (2dp line under the active label, crossfades in place,
   * never travels, no capsule — reduced/low-end identical).
   */
  mode: "droplet" | "timing" | "crossfade" | "hairline";
  /** Leading-edge spring (front arrives first). */
  leadSpring: IslandSpringTokens;
  /** Trailing-edge spring (elastic tail). */
  tailSpring: IslandSpringTokens;
  /** Beat the tail waits before following; 0 outside droplet mode. */
  tailDelayMs: number;
  /** Vertical squash at full stretch; 1 = no squash. */
  squashY: number;
  /** Rigid-slide duration in timing mode. */
  timingMs: number;
  /** Theme curve for the timing slide. */
  timingCurveName: IslandCurveName;
  /** Reduced-motion crossfade window (house 80ms ceiling). */
  crossfadeMs: number;
}

const INDICATOR_TABLE: Record<
  IslandThemeFamily,
  {
    mode: "droplet" | "timing" | "hairline";
    leadSpring: IslandSpringTokens;
    tailSpring: IslandSpringTokens;
    tailDelayMs: number;
    squashY: number;
    timingMs: number;
    timingCurveName: IslandCurveName;
  }
> = {
  // Print (initial-dark): clear droplet, contained squash.
  base: {
    mode: "droplet",
    leadSpring: { damping: 36, stiffness: 600, mass: 1 },
    tailSpring: { damping: 33, stiffness: 400, mass: 1 },
    tailDelayMs: 35,
    squashY: 0.95,
    timingMs: 220,
    timingCurveName: "oneUi",
  },
  // One UI 9.0 signature capsule (pilot v3, Gabriel approved):
  // short overshoot, firm landing. Near-rigid travel — the tail
  // follows after 15ms on a stiff spring, so stretch peaks ~1.24x
  // (vs ~1.45x base droplet), squash is a whisper (0.98), the
  // leading edge overshoots ~2.9% of a tab and both edges settle
  // within 2% in ~212ms (spring ODE simulation, pinned in tests).
  // Samsung's capsule lands; it does not wobble like a droplet.
  "one-ui": {
    mode: "droplet",
    leadSpring: { damping: 40, stiffness: 720, mass: 1 },
    tailSpring: { damping: 38, stiffness: 560, mass: 1 },
    tailDelayMs: 15,
    squashY: 0.98,
    timingMs: 220,
    timingCurveName: "oneUi",
  },
  // Liquid Glass ambient: the most elastic voice — fastest front,
  // longest stretch, deepest squash, like Apple's tab droplet.
  "liquid-glass": {
    mode: "droplet",
    leadSpring: { damping: 38, stiffness: 800, mass: 1 },
    tailSpring: { damping: 34, stiffness: 460, mass: 1 },
    tailDelayMs: 35,
    squashY: 0.93,
    timingMs: 220,
    timingCurveName: "sheet",
  },
  // Material 3 Expressive signature (pilot approved 2027-01-02):
  // Spatial with contained overshoot. The lead spring is damped
  // to zeta 0.72 (stiffness 800, spatialFast tempo) so it passes
  // the target tab by ~3.7% — the pilot's ~4% — instead of
  // spatialFast's raw 9.3%; spatialDefault trails after 35ms,
  // stretching the capsule to ~1.56 tabs while it squashes to
  // 0.86 (pilot: width +55%, height -14%), both edges settling
  // within 2% in ~227ms (spring ODE simulation, pinned in
  // tests). The island never minimises; it settles firm.
  material: {
    mode: "droplet",
    leadSpring: { damping: 40.73, stiffness: 800, mass: 1 },
    tailSpring: { damping: 31.19, stiffness: 380, mass: 1 },
    tailDelayMs: 35,
    squashY: 0.86,
    timingMs: 220,
    timingCurveName: "emphasized",
  },
  // Minimalist signature (pilot approved 2027-01-02):
  // containment — no capsule at all. A 2dp hairline under
  // the active label crossfades in place (~150ms); nothing
  // travels, stretches or squashes, and the island stays
  // whole with all 4 labels. Springs are inert placeholders.
  minimalist: {
    mode: "hairline",
    leadSpring: { damping: 30, stiffness: 320, mass: 1 },
    tailSpring: { damping: 30, stiffness: 320, mass: 1 },
    tailDelayMs: 0,
    squashY: 1,
    timingMs: 150,
    timingCurveName: "standard",
  },
};

/**
 * Resolve the indicator spec for a theme under device constraints.
 * Reduced motion wins over low-end; low-end keeps the travel as a
 * short rigid timing slide (220ms, the pre-P2 low-end behaviour) —
 * it simplifies the droplet, it does not erase the motion.
 */
export function resolveIslandIndicator(options: {
  themeId: string;
  reducedMotion: boolean;
  lowEnd: boolean;
}): IslandIndicatorSpec {
  const family = islandThemeFamily(options.themeId);
  const base = INDICATOR_TABLE[family];
  if (family === "minimalist") {
    // Scene 6: reduced motion (and low-end) is the same
    // hairline crossfade — there is no travel to remove.
    return { family, ...base, crossfadeMs: base.timingMs };
  }
  if (options.reducedMotion) {
    return {
      family,
      mode: "crossfade",
      leadSpring: base.leadSpring,
      tailSpring: base.tailSpring,
      tailDelayMs: 0,
      squashY: 1,
      timingMs: 0,
      timingCurveName: base.timingCurveName,
      crossfadeMs: 80,
    };
  }
  if (options.lowEnd) {
    return {
      family,
      mode: "timing",
      leadSpring: base.leadSpring,
      tailSpring: base.tailSpring,
      tailDelayMs: 0,
      squashY: 1,
      timingMs: 220,
      timingCurveName: "standard",
      crossfadeMs: 80,
    };
  }
  return { family, ...base, crossfadeMs: 80 };
}

/**
 * Droplet vertical squash for a capsule width in tab units: flat
 * (1) at rest width, squashing toward `squashY` as the capsule
 * stretches to ~1.6 tabs, with a slight bulge if a reversal
 * compresses it below rest width before it settles. Pure mirror of
 * the component's interpolation ranges, for unit tests.
 */
export function islandDropletSquashY(widthTabs: number, squashY: number): number {
  if (!Number.isFinite(widthTabs) || !Number.isFinite(squashY)) return 1;
  const squash = Math.min(1, Math.max(0.85, squashY));
  if (widthTabs <= 0.92) return 1 + (1 - squash) * 0.4;
  if (widthTabs < 1) {
    const t = (widthTabs - 0.92) / 0.08;
    return 1 + (1 - squash) * 0.4 * (1 - t);
  }
  if (widthTabs >= 1.6) return squash;
  const t = (widthTabs - 1) / 0.6;
  return 1 - (1 - squash) * t;
}
