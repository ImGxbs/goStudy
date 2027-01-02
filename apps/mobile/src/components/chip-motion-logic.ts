/**
 * Pilot B3: chip + segmented selection continuity (pure decisions).
 *
 * One selection progress (0 = unselected, 1 = selected) per chip
 * drives background/border crossfade, border-radius morph, the
 * check slot (animated width 0 -> 26dp, reveal-by-clip where the
 * theme voice draws) and text color/weight fade-through. The
 * segmented control shares the idea: one fractional position
 * drives thumb geometry and every segment's content, so the
 * content can never arrive before the thumb.
 *
 * No new tokens: durations/curves/springs below only name the
 * existing theme motion tokens (selection intent, curve names,
 * spring names, scheme.spatialFast). Theme voice is read from the
 * theme id + existing component tokens, so the Minimalist no-pop
 * voice needs no theme-token edit.
 */

export type ChipVoice = "gostudy" | "oneui" | "liquid-glass" | "material" | "minimalist";

export type ChipCurveName = "emphasized" | "oneUi" | "sheet" | "standard";
export type ChipSpringName = "pop" | "press";

/** How the check enters: clipped reveal, plain fade, or crossfade. */
export type CheckMode = "reveal" | "fade" | "crossfade";

export interface ChipSelectionMotion {
  voice: ChipVoice;
  /** Progress driver: timing on the theme curve, or Material spring. */
  kind: "timing" | "spring";
  /** Timing duration (also the nominal window for check timing). */
  durationMs: number;
  curve: ChipCurveName;
  checkMode: CheckMode;
  /** Check window inside the progress, in ms of the nominal duration. */
  checkDelayMs: number;
  checkMs: number;
  /** Slot width animates with progress (false = final width now). */
  slotAnimated: boolean;
  /** Border radius morphs with progress (Material 12 -> full). */
  radiusMorph: boolean;
  /** Selection pop (native driver); null = no pop in this voice/tier. */
  pop: { deviation: number; spring: ChipSpringName } | null;
  reduced: boolean;
  lowEnd: boolean;
}

/**
 * Voice from existing identity only: id prefixes are the theme
 * family names already used across the app (liquid-glass*,
 * material-*, minimalist-*, one-ui-*); component tokens back them
 * up (glass chip style, expressive) so a renamed id still reads
 * its geometry. Anything else is the goStudy print voice.
 */
export function chipVoiceFor(themeId: string, chipStyle: string, expressive: boolean): ChipVoice {
  if (themeId.startsWith("liquid-glass") || chipStyle === "glass") return "liquid-glass";
  if (themeId.startsWith("material") || expressive) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "oneui";
  return "gostudy";
}

const VOICE_TABLE: Record<
  ChipVoice,
  {
    kind: "timing" | "spring";
    durationMs: number;
    curve: ChipCurveName;
    checkMode: CheckMode;
    checkDelayMs: number;
    checkMs: number;
    pop: { deviation: number; spring: ChipSpringName } | null;
  }
> = {
  // Selection intent as-is: 180ms emphasized, check reveal 140ms
  // starting 20ms in, pop spring deviation 0.02.
  gostudy: {
    kind: "timing",
    durationMs: 180,
    curve: "emphasized",
    checkMode: "reveal",
    checkDelayMs: 20,
    checkMs: 140,
    pop: { deviation: 0.02, spring: "pop" },
  },
  // One UI path curve, same 180ms; check reveal 140ms from the start.
  oneui: {
    kind: "timing",
    durationMs: 180,
    curve: "oneUi",
    checkMode: "reveal",
    checkDelayMs: 0,
    checkMs: 140,
    pop: { deviation: 0.02, spring: "pop" },
  },
  // Apple sheet curve 200ms; the check fades/scales in place (glass
  // does not "draw"), tint overlay carries the color; calm pop on
  // the theme press spring, deviation 0.01.
  "liquid-glass": {
    kind: "timing",
    durationMs: 200,
    curve: "sheet",
    checkMode: "fade",
    checkDelayMs: 0,
    checkMs: 200,
    pop: { deviation: 0.01, spring: "press" },
  },
  // M3 Expressive: spatialFast spring on the single progress
  // (chip and segmented), radius morph, weight 500 -> 700
  // fade-through, pop deviation 0.01 as today.
  material: {
    kind: "spring",
    durationMs: 180,
    curve: "emphasized",
    checkMode: "reveal",
    checkDelayMs: 0,
    checkMs: 180,
    pop: { deviation: 0.01, spring: "pop" },
  },
  // Flat voice: 140ms standard, check fade 120ms, and NO pop —
  // the inherited selection spring is exactly what this theme
  // must not do. Achieved here, without a theme-token edit.
  minimalist: {
    kind: "timing",
    durationMs: 140,
    curve: "standard",
    checkMode: "fade",
    checkDelayMs: 0,
    checkMs: 120,
    pop: null,
  },
};

/**
 * Resolve the selection motion for a voice + device tier.
 * Priority: reduced motion > low-end > full voice.
 * - Reduced: 80ms crossfade (the system ceiling + the selection
 *   intent's declared reducedVariant); final slot width/radius
 *   immediately, no pop, no reveal, no morph.
 * - Low-end (NOT merged with reduced): 120ms timing on the theme
 *   curve, no pop, no reveal (check fades), radius morph kept but
 *   short. Shorter, never a dry cut.
 */
export function resolveChipSelectionMotion(
  voice: ChipVoice,
  options: { reducedMotion: boolean; lowEnd: boolean },
): ChipSelectionMotion {
  const base = VOICE_TABLE[voice];
  // Minimalist scene 6: the flat voice already IS the
  // reduced/low-end variant, so its numbers (140/120) do
  // not split by tier. Reduced still keeps the check slot
  // static (no layout travel) below.
  const minimalist = voice === "minimalist";
  if (options.reducedMotion) {
    return {
      voice,
      kind: "timing",
      durationMs: minimalist ? base.durationMs : 80,
      curve: base.curve,
      checkMode: "crossfade",
      checkDelayMs: 0,
      checkMs: minimalist ? base.checkMs : 80,
      slotAnimated: false,
      radiusMorph: false,
      pop: null,
      reduced: true,
      lowEnd: options.lowEnd,
    };
  }
  if (options.lowEnd) {
    return {
      voice,
      kind: "timing",
      durationMs: minimalist ? base.durationMs : 120,
      curve: base.curve,
      checkMode: "fade",
      checkDelayMs: 0,
      checkMs: minimalist ? base.checkMs : 120,
      slotAnimated: true,
      radiusMorph: voice === "material",
      pop: null,
      reduced: false,
      lowEnd: true,
    };
  }
  return {
    voice,
    kind: base.kind,
    durationMs: base.durationMs,
    curve: base.curve,
    checkMode: base.checkMode,
    checkDelayMs: base.checkDelayMs,
    checkMs: base.checkMs,
    slotAnimated: true,
    radiusMorph: voice === "material",
    pop: base.pop,
    reduced: false,
    lowEnd: false,
  };
}

/** Segmented (Material) thumb+content motion, same tier rules. */
export interface SegmentedMotion {
  kind: "timing" | "spring";
  durationMs: number;
  curve: ChipCurveName;
  /** Reduced: thumb crossfades in place instead of sliding. */
  thumbCrossfade: boolean;
  reduced: boolean;
  lowEnd: boolean;
}

export function resolveSegmentedMotion(options: {
  reducedMotion: boolean;
  lowEnd: boolean;
  /** Samsung segmented rides the One UI path curve, no spring. */
  voice?: "material" | "one-ui";
}): SegmentedMotion {
  const oneUi = options.voice === "one-ui";
  if (options.reducedMotion) {
    return {
      kind: "timing",
      durationMs: 80,
      curve: oneUi ? "oneUi" : "emphasized",
      thumbCrossfade: true,
      reduced: true,
      lowEnd: options.lowEnd,
    };
  }
  if (options.lowEnd) {
    // Weak phone: thumb and content together in 140ms timing
    // (today low-end was ignored here and got the full spring).
    return {
      kind: "timing",
      durationMs: 140,
      curve: oneUi ? "oneUi" : "emphasized",
      thumbCrossfade: false,
      reduced: false,
      lowEnd: true,
    };
  }
  if (oneUi) {
    // One UI 9.0 capsule slide: 260ms on the Samsung path curve,
    // interruptible from the current position like the thumb.
    return {
      kind: "timing",
      durationMs: 260,
      curve: "oneUi",
      thumbCrossfade: false,
      reduced: false,
      lowEnd: false,
    };
  }
  return {
    kind: "spring",
    durationMs: 180,
    curve: "emphasized",
    thumbCrossfade: false,
    reduced: false,
    lowEnd: false,
  };
}

/**
 * Check-slot full width: icon 18 + 8 trailing space = 26dp at
 * regular size (Gabriel's slot decision: animated 0 -> 26, not
 * always reserved). Small chips scale with their 15dp icon.
 */
export function checkSlotWidth(iconSize: number): number {
  return iconSize + 8;
}

export interface InterpolationRanges {
  inputRange: number[];
  outputRange: number[];
}

/**
 * Slot-width ranges over selection progress. The check window
 * (delay + duration) maps onto progress so deselect is the exact
 * reverse of select: the same function of the same value.
 * `full` is the slot width (26 regular); with a leading icon the
 * slot is constant and callers skip this entirely.
 */
export function slotWidthRanges(motion: ChipSelectionMotion, full: number): InterpolationRanges {
  const start = motion.durationMs > 0 ? motion.checkDelayMs / motion.durationMs : 0;
  const end =
    motion.durationMs > 0
      ? Math.min(1, (motion.checkDelayMs + motion.checkMs) / motion.durationMs)
      : 1;
  if (start <= 0 && end >= 1) {
    return { inputRange: [0, 1], outputRange: [0, full] };
  }
  const inputRange = [0];
  const outputRange = [0];
  if (start > 0) {
    inputRange.push(start);
    outputRange.push(0);
  }
  inputRange.push(end);
  outputRange.push(full);
  if (end < 1) {
    inputRange.push(1);
    outputRange.push(full);
  }
  return { inputRange, outputRange };
}

/** Check glyph opacity over progress (fade-in window = check window). */
export function checkOpacityRanges(motion: ChipSelectionMotion): InterpolationRanges {
  const slot = slotWidthRanges(motion, 1);
  return { inputRange: slot.inputRange, outputRange: slot.outputRange };
}

/**
 * Check glyph scale: 0.8 -> 1 while it reveals/fades. Fade-only
 * tiers (low-end, minimalist) keep scale 1 — fade means fade.
 * Liquid Glass keeps the gentle scale (its voice), reduced none.
 */
export function checkScaleRanges(motion: ChipSelectionMotion): InterpolationRanges {
  const from =
    !motion.lowEnd && (motion.checkMode === "reveal" || motion.voice === "liquid-glass") ? 0.8 : 1;
  if (motion.reduced || from === 1) {
    return { inputRange: [0, 1], outputRange: [1, 1] };
  }
  const slot = slotWidthRanges(motion, 1);
  return {
    inputRange: slot.inputRange,
    outputRange: slot.outputRange.map((value) => from + (1 - from) * value),
  };
}

/**
 * Text fade-through: opacity dips to ~0.65 at mid-progress, where
 * the font weight (and any dynamic color that cannot interpolate)
 * swaps. One Text, never duplicated for the screen reader.
 */
export const FADE_THROUGH_RANGES: InterpolationRanges = {
  inputRange: [0, 0.5, 1],
  outputRange: [1, 0.65, 1],
};

/** Past-midpoint is where weight/color swaps land. */
export function pastMidpoint(progress: number): boolean {
  return progress >= 0.5;
}

/**
 * Segment selection amount from the shared fractional position:
 * 1 at the segment, 0 one stop away. Content (check slot, color,
 * weight) is a pure function of thumb position — desync is
 * impossible by construction.
 */
export function segmentAmountAt(position: number, index: number): number {
  return Math.max(0, 1 - Math.abs(position - index));
}

export function segmentAmountRanges(index: number, full: number): InterpolationRanges {
  return { inputRange: [index - 1, index, index + 1], outputRange: [0, full, 0] };
}

/** Nearest segment index for a fractional position (weight swap). */
export function nearestSegmentIndex(position: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(position)));
}

/**
 * Reduced-motion thumb crossfade opacities over the fractional
 * position travelling from -> to: the old thumb fades out in
 * place, the new one fades in; neither slides.
 */
export function thumbCrossfadeRanges(
  from: number,
  to: number,
): { fromOpacity: InterpolationRanges; toOpacity: InterpolationRanges } {
  if (from === to) {
    return {
      fromOpacity: { inputRange: [from, from + 1], outputRange: [0, 0] },
      toOpacity: { inputRange: [to, to + 1], outputRange: [1, 1] },
    };
  }
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const forward = to > from;
  return {
    fromOpacity: { inputRange: [low, high], outputRange: forward ? [1, 0] : [0, 1] },
    toOpacity: { inputRange: [low, high], outputRange: forward ? [0, 1] : [1, 0] },
  };
}
