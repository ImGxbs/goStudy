/**
 * Pure decisions for the theme-change transition (Pilot C B, front 3),
 * kept free of React Native imports so they are unit-testable like the
 * other *-logic modules. The component layer (ThemeTransitionVeil in
 * theme-context.tsx) only renders what these functions return.
 *
 * Principle: the theme state swaps instantly (tokens, check/ring,
 * accessibility, persistence are correct on frame zero); only the
 * perception is animated. A root veil in the PREVIOUS theme's
 * background color starts at 0.60 opacity over the already-swapped
 * new theme and fades to 0, so surfaces crossfade without a screen
 * snapshot, without interpolating colors in hundreds of components,
 * and without ever showing a blank frame. Touch is never blocked
 * (pointerEvents="none") and a new tap mid-fade retargets from the
 * current veil value in the intermediate theme's color.
 *
 * Duration/curve follow the DESTINATION theme's voice, reusing the
 * curve tokens that already exist per theme (packages/theme is not
 * touched): Minimalist 300ms standard, goStudy/One UI 340ms One UI
 * path, Material 380ms emphasized (color/opacity are Google
 * "effects": no overshoot), Liquid Glass 420ms Apple sheet curve.
 * Reduced motion collapses to the app-wide 80ms fade ceiling;
 * low-end keeps only the veil crossfade at 200ms (sheet.lowEndMs).
 */
import type { CubicBezier, MotionTokens } from "@study-platform/theme";

/** Veil opacity on the swap frame: present, never blanking content. */
export const THEME_VEIL_PEAK_OPACITY = 0.6;
/** Reduced-motion ceiling, same as effectiveDurationMs / sheet.reducedMs. */
export const THEME_TRANSITION_REDUCED_MS = 80;
/** Low-end veil-only duration, same as sheet.lowEndMs in every theme. */
export const THEME_TRANSITION_LOW_END_MS = 200;
/**
 * No veil for theme changes that land while the cold start is still
 * settling: restoring the stored theme on launch (and remounting
 * after the error boundary's safe-theme fallback) must not replay a
 * transition nobody asked for. The cold-start fade already covers
 * that swap. A tap inside this window still swaps instantly, it
 * just skips the veil.
 */
export const THEME_TRANSITION_BOOT_SETTLE_MS = 1200;
/**
 * No veil for a change delivered right after returning to the
 * foreground: an OS light/dark flip made while backgrounded must
 * not replay on return. A picker tap inside this short window
 * still swaps instantly, it just skips the veil.
 */
export const THEME_TRANSITION_FOREGROUND_SETTLE_MS = 500;

export type ThemeFamily = "gostudy" | "one-ui" | "liquid-glass" | "material" | "minimalist";

/**
 * Classify a RESOLVED theme id into its design family. The "system"
 * pseudo-theme never reaches here (resolveTheme returns the concrete
 * One UI / Liquid Glass pair), and unknown ids fall back to the
 * goStudy voice rather than guessing a foreign one. This single map
 * is the only place family branching lives — components consume the
 * resolved spec, never the family.
 */
export function classifyThemeFamily(resolvedThemeId: string): ThemeFamily {
  if (resolvedThemeId.startsWith("one-ui")) return "one-ui";
  if (resolvedThemeId.startsWith("liquid-glass")) return "liquid-glass";
  if (resolvedThemeId.startsWith("material")) return "material";
  if (resolvedThemeId.startsWith("minimalist")) return "minimalist";
  return "gostudy";
}

type CurveName = keyof MotionTokens["curve"];

const FAMILY_VOICE: Record<ThemeFamily, { durationMs: number; curve: CurveName }> = {
  minimalist: { durationMs: 300, curve: "standard" },
  gostudy: { durationMs: 340, curve: "oneUi" },
  "one-ui": { durationMs: 340, curve: "oneUi" },
  material: { durationMs: 380, curve: "emphasized" },
  "liquid-glass": { durationMs: 420, curve: "sheet" },
};

export interface ThemeTransitionSpec {
  family: ThemeFamily;
  durationMs: number;
  curveName: CurveName;
  /** Destination theme's own token for curveName. */
  curve: CubicBezier;
  veilPeakOpacity: number;
  /** "veil" normally; the constrained variants are veil-only too. */
  variant: "veil" | "veil-reduced" | "veil-low-end";
  /**
   * Picker swatch emphasis on the newly selected swatch: a subtle
   * scale settle normally, an opacity-only fade under reduced
   * motion, and nothing extra on low-end (veil only; the check and
   * ring themselves still appear instantly with the state swap).
   */
  swatchEmphasis: "scale" | "fade" | "none";
}

/**
 * Resolve the transition for a destination theme. `motion` must be
 * the DESTINATION theme's motion tokens, so the curve values stay
 * owned by packages/theme (e.g. Liquid Glass's sheet curve is the
 * Apple [0.32, 0.72, 0, 1] only in that theme's tokens).
 */
export function resolveThemeTransition(
  destinationThemeId: string,
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd?: boolean },
): ThemeTransitionSpec {
  const family = classifyThemeFamily(destinationThemeId);
  const voice = FAMILY_VOICE[family];
  const base = {
    family,
    curveName: voice.curve,
    curve: motion.curve[voice.curve],
    veilPeakOpacity: THEME_VEIL_PEAK_OPACITY,
  };
  if (options.reducedMotion) {
    return {
      ...base,
      durationMs: Math.min(voice.durationMs, THEME_TRANSITION_REDUCED_MS),
      variant: "veil-reduced",
      swatchEmphasis: "fade",
    };
  }
  if (options.lowEnd) {
    return {
      ...base,
      durationMs: THEME_TRANSITION_LOW_END_MS,
      variant: "veil-low-end",
      swatchEmphasis: "none",
    };
  }
  return { ...base, durationMs: voice.durationMs, variant: "veil", swatchEmphasis: "scale" };
}

/**
 * Identity of the painted theme for change detection: resolved id +
 * appearance + static background. High-contrast flips that change
 * the background count as a visible change (veil is welcome there);
 * reduce-transparency / dynamic-color object churn with the same
 * static background does not retrigger.
 */
export function themeTransitionSignature(
  resolvedThemeId: string,
  dark: boolean,
  staticBackground: string,
): string {
  return `${resolvedThemeId}|${dark ? "dark" : "light"}|${staticBackground}`;
}

export type ThemeTransitionAppState = "active" | "background" | "inactive" | "unknown";

/**
 * Whether a signature change should animate. Only a visible,
 * foreground change after the boot/foreground settle windows does.
 * Everything else (first render, stored-theme restore, OS flip
 * delivered after backgrounding, error-boundary safe theme — the
 * veil is unmounted while the fallback shows, so its remount lands
 * in the boot window) swaps instantly with no veil and no replay:
 * the caller records the new signature either way.
 */
export function shouldAnimateThemeTransition(options: {
  signatureChanged: boolean;
  appState: ThemeTransitionAppState;
  msSinceMount: number;
  /** Null when the app has not returned from background since mount. */
  msSinceForeground: number | null;
}): boolean {
  if (!options.signatureChanged) return false;
  if (options.appState !== "active") return false;
  if (options.msSinceMount < THEME_TRANSITION_BOOT_SETTLE_MS) return false;
  if (
    options.msSinceForeground !== null &&
    options.msSinceForeground < THEME_TRANSITION_FOREGROUND_SETTLE_MS
  ) {
    return false;
  }
  return true;
}

/** Cubic-bezier easing output y for input x (both 0..1, monotonic). */
export function cubicBezierY(curve: CubicBezier, x: number): number {
  const clampedX = Math.min(1, Math.max(0, x));
  if (clampedX === 0) return 0;
  if (clampedX === 1) return 1;
  const axis = (p1: number, p2: number, t: number) => {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  };
  // Invert x(t) by bisection (x is monotonic for these curves),
  // then read y at that parameter.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (axis(curve[0], curve[2], mid) < clampedX) low = mid;
    else high = mid;
  }
  return axis(curve[1], curve[3], (low + high) / 2);
}

/**
 * Veil opacity `elapsedMs` into a fade from `peakOpacity` to 0.
 * The native driver owns the real animation; this analytic value is
 * what an interrupting tap retargets from, so no JS listener has to
 * sample a native-driven value.
 */
export function veilOpacityAt(options: {
  elapsedMs: number;
  durationMs: number;
  peakOpacity: number;
  curve: CubicBezier;
}): number {
  if (options.durationMs <= 0) return 0;
  const progress = Math.min(1, Math.max(0, options.elapsedMs / options.durationMs));
  return options.peakOpacity * (1 - cubicBezierY(options.curve, progress));
}

export interface ThemeTransitionRetarget {
  /** Opacity the new veil starts from (never jumps back to peak). */
  startOpacity: number;
  /** Remaining fade time, scaled by how much veil is left. */
  durationMs: number;
}

/**
 * Interruptible retarget: tapping another swatch mid-fade starts the
 * new veil (in the intermediate theme's background color, chosen by
 * the caller) from the CURRENT opacity, with the destination
 * duration scaled by the fraction of veil remaining — no queue, no
 * lock, no pop back to peak.
 */
export function retargetThemeTransition(options: {
  currentOpacity: number;
  spec: ThemeTransitionSpec;
}): ThemeTransitionRetarget {
  const peak = options.spec.veilPeakOpacity;
  const startOpacity = Math.min(peak, Math.max(0, options.currentOpacity));
  return {
    startOpacity,
    durationMs: peak > 0 ? Math.round(options.spec.durationMs * (startOpacity / peak)) : 0,
  };
}
