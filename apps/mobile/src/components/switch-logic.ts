/**
 * Sliding switch decisions (Pilot B2), pure so the per-theme voice,
 * geometry and degradation rules are unit-tested; list-row only
 * renders what these return. One Animated.Value of progress
 * (0 = off, 1 = on) drives translateX + layered opacity on the
 * native driver — colors never interpolate as backgroundColor.
 *
 * goStudy: the print theme ships switchStyle "none" (text-only
 * row). Pilot B proposed a brand switch instead (g gradient track,
 * white thumb, spark on) and Gabriel approved implementing the
 * pilot without answering that decision, so the proposed option is
 * what resolveSwitchVisualStyle returns for the brand theme
 * (brandGradientEnabled is goStudy-only). Reverting to text-only
 * is dropping that one branch.
 */
import type {
  ComponentTokens,
  CubicBezier,
  MotionTokens,
  SpringTokens,
} from "@study-platform/theme";

export type SwitchVisualStyle = "one-ui" | "material" | "ios" | "flat" | "gostudy";

/** Geometry is unchanged from the dry switch: 52x32, padding 3. */
export const SWITCH_GEOMETRY = {
  trackWidth: 52,
  trackHeight: 32,
  padding: 3,
  /** Thumb box; Material scales inside it (16 off -> 24 on). */
  thumbBox: 24,
} as const;

/** Check/spark emerge mid-slide, never born ready at the end. */
export const SWITCH_GLYPH_INPUT = [0.35, 0.85] as const;
export const SWITCH_GLYPH_SCALE = [0.6, 1] as const;

/** Liquid Glass thumb stretch: peak mid-way, 1 at both ends. */
export const SWITCH_DEFORM_INPUT = [0, 0.5, 1] as const;
export const SWITCH_DEFORM_SCALE_X = [1, 1.08, 1] as const;
export const SWITCH_DEFORM_SCALE_Y = [1, 0.96, 1] as const;

/**
 * Which switch visual a theme gets. "none" + brand gradient is the
 * goStudy print theme: it now gets the proposed g-gradient switch
 * (see header). A hypothetical future "none" theme without the
 * brand gradient stays text-only.
 */
export function resolveSwitchVisualStyle(
  switchStyle: ComponentTokens["switchStyle"],
  brandGradientEnabled: boolean,
): SwitchVisualStyle | null {
  if (switchStyle !== "none") return switchStyle;
  return brandGradientEnabled ? "gostudy" : null;
}

/** Border as today: 2dp Material/Minimalist, 1dp the rest. */
export function switchBorderWidth(style: SwitchVisualStyle): number {
  return style === "material" || style === "flat" ? 2 : 1;
}

/**
 * Left edge of the 24dp thumb box at rest (off). Material's box is
 * shifted left by half the growth (24-16)/2 so the scaled-down
 * 16dp handle sits exactly where the old dry layout put it
 * (border + padding), and its center travels the full 22dp.
 */
export function switchThumbBoxLeft(
  style: SwitchVisualStyle,
  handleOff: number,
  handleOn: number,
): number {
  const base = switchBorderWidth(style) + SWITCH_GEOMETRY.padding;
  if (style !== "material") return base;
  return base - Math.max(0, handleOn - handleOff) / 2;
}

/**
 * translateX travel off -> on, landing the thumb box at
 * trackWidth - border - padding - box. Interpolations clamp to
 * [0, travel], so spring overshoot never pushes the thumb out of
 * the track.
 */
export function switchThumbTravel(
  style: SwitchVisualStyle,
  handleOff: number,
  handleOn: number,
): number {
  const onLeft =
    SWITCH_GEOMETRY.trackWidth -
    switchBorderWidth(style) -
    SWITCH_GEOMETRY.padding -
    SWITCH_GEOMETRY.thumbBox;
  return Math.max(0, onLeft - switchThumbBoxLeft(style, handleOff, handleOn));
}

export interface ResolvedSwitchMotion {
  kind: "spring" | "timing";
  /** Set when kind is "spring" (theme token, never a literal). */
  spring: SpringTokens | null;
  /** Set when kind is "timing". */
  durationMs: number | null;
  curve: CubicBezier | null;
  /** Liquid Glass mid-slide stretch (off on low-end/reduced). */
  deform: boolean;
  /** Check/spark scale 0.6 -> 1 (fade only on low-end/reduced). */
  glyphScale: boolean;
  /** Material handle growth 16 -> 24 during the slide. */
  thumbGrowth: boolean;
  /** Reduced motion: 80ms crossfade, thumb does not slide. */
  crossfade: boolean;
}

function timing(
  durationMs: number,
  curve: CubicBezier,
  flags: Partial<ResolvedSwitchMotion> = {},
): ResolvedSwitchMotion {
  return {
    kind: "timing",
    spring: null,
    durationMs,
    curve,
    deform: false,
    glyphScale: false,
    thumbGrowth: false,
    crossfade: false,
    ...flags,
  };
}

function spring(
  tokens: SpringTokens,
  flags: Partial<ResolvedSwitchMotion> = {},
): ResolvedSwitchMotion {
  return {
    kind: "spring",
    spring: tokens,
    durationMs: null,
    curve: null,
    deform: false,
    glyphScale: false,
    thumbGrowth: false,
    crossfade: false,
    ...flags,
  };
}

/** Low-end keeps the theme's curve voice at a flat 120ms. */
function lowEndCurve(style: SwitchVisualStyle, motion: MotionTokens): CubicBezier {
  switch (style) {
    case "one-ui":
    case "gostudy":
      return motion.curve.oneUi;
    case "ios":
      return motion.curve.sheet;
    case "flat":
      return motion.curve.standard;
    case "material":
      return motion.curve.emphasized;
  }
}

/**
 * Per-theme switch voice (Pilot B2 spec), resolved from existing
 * motion tokens: Material spatialFast (33.94/800/1), One UI press
 * (18/420/0.9), Liquid Glass press (22/340/1) + deform, Minimalist
 * 150ms standard timing (no bounce), goStudy pop (11/320/0.8).
 * Low-end: 120ms timing, no deform, glyph fade only, Material
 * growth kept (transform, cheap). Reduced: 80ms crossfade.
 */
export function resolveSwitchMotion(
  style: SwitchVisualStyle,
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedSwitchMotion {
  if (options.reducedMotion) {
    return timing(80, motion.curve[motion.intent.selection.curve], { crossfade: true });
  }
  if (options.lowEnd) {
    return timing(120, lowEndCurve(style, motion), {
      thumbGrowth: style === "material",
    });
  }
  switch (style) {
    case "material":
      return spring(motion.scheme.spatialFast, { glyphScale: true, thumbGrowth: true });
    case "one-ui":
      return spring(motion.spring.press);
    case "ios":
      return spring(motion.spring.press, { deform: true });
    case "flat":
      return timing(150, motion.curve.standard);
    case "gostudy":
      return spring(motion.spring.pop, { glyphScale: true });
  }
}

/**
 * Material pressed handle (switchHandlePressed, 28dp): grows while
 * the row is pressed, settles back on release. Same spatialFast
 * physics as the slide; low-end shortens to the 120ms timing;
 * reduced motion does not grow at all (null = stay at rest size).
 */
export function resolveSwitchPressedMotion(
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ResolvedSwitchMotion | null {
  if (options.reducedMotion) return null;
  if (options.lowEnd) return timing(120, motion.curve.emphasized);
  return spring(motion.scheme.spatialFast);
}
