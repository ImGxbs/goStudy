/**
 * Sticky header + return-pill scroll interpolation (animation
 * package D, front D4, approved after the pilot report in
 * your_files/animacoes-piloto-d/sticky/relatorio.md).
 *
 * Both overlays live in the Screen shell and have exactly one
 * consumer today: the subject-lessons screen (sticky "Módulo
 * atual · {nome}", pill "Voltar à aula atual"). Before D4 they
 * mounted/unmounted dry at a binary threshold. Now opacity and
 * translateY are a pure function of the scroll offset — an
 * Animated.Value fed by Animated.event on the native driver,
 * interpolated in screen.tsx — so dragging slowly, stopping
 * mid-band or reversing undoes exactly, with zero re-render per
 * frame. This module owns the pure decisions: per-theme voice
 * (band/offset/curve over the motion tokens the themes already
 * carry — no new token), the anchor's distance beyond the
 * viewport edge, the mount gates with hysteresis, the pill's
 * touch/TalkBack gate and the interpolation input ranges.
 *
 * Degradation is proportional, never a dry cut, and reduced
 * motion and low-end are separate voices here (they used to be
 * one fused boolean in this shell): reduced keeps a short
 * opacity-only band, low-end a wider opacity-only band; the
 * surface still follows the finger, it just does not travel on
 * its own. Reduced wins over low-end.
 */
import type { MotionTokens } from "@study-platform/theme";

export type ScrollOverlayThemeFamily =
  "goStudy" | "oneUi" | "liquidGlass" | "material" | "minimalist";
export type ScrollOverlayCurveName = keyof MotionTokens["curve"];

export function scrollOverlayThemeFamily(themeId: string): ScrollOverlayThemeFamily {
  if (themeId.startsWith("liquid-glass")) return "liquidGlass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "oneUi";
  // initial-dark (the goStudy print theme) and anything unknown.
  return "goStudy";
}

export interface ScrollOverlayVoice {
  /** Scroll band (dp) over which the sticky fades/settles in. */
  stickyBandDp: number;
  /** Sticky translateY (dp) at band start; 0 when settled. */
  stickyTranslateYDp: number;
  /** Scroll band (dp) beyond the edge over which the pill fades in. */
  pillBandDp: number;
  /** Pill translateY (dp) at band start; 0 when settled. */
  pillTranslateYDp: number;
  /** Existing theme curve shaping opacity inside the band. */
  curve: ScrollOverlayCurveName;
}

/**
 * Pilot table: band / offset per theme, voiced like the rest of
 * the house — One UI travels deeper, Liquid Glass is contained
 * (glass only on the floating layer that already exists, list
 * content stays neutral), Material keeps the top-app-bar/FAB
 * displacement contained, Minimalist is flat and short.
 */
const THEME_VOICE: Record<
  ScrollOverlayThemeFamily,
  Omit<ScrollOverlayVoice, "curve"> & { curve: ScrollOverlayCurveName }
> = {
  goStudy: {
    stickyBandDp: 56,
    stickyTranslateYDp: -14,
    pillBandDp: 72,
    pillTranslateYDp: 18,
    curve: "decelerate",
  },
  oneUi: {
    stickyBandDp: 64,
    stickyTranslateYDp: -16,
    pillBandDp: 80,
    pillTranslateYDp: 20,
    curve: "oneUi",
  },
  liquidGlass: {
    stickyBandDp: 48,
    stickyTranslateYDp: -10,
    pillBandDp: 64,
    pillTranslateYDp: 14,
    curve: "sheet",
  },
  material: {
    stickyBandDp: 56,
    stickyTranslateYDp: -8,
    pillBandDp: 64,
    pillTranslateYDp: 16,
    curve: "decelerate",
  },
  minimalist: {
    stickyBandDp: 40,
    stickyTranslateYDp: -6,
    pillBandDp: 48,
    pillTranslateYDp: 10,
    curve: "standard",
  },
};

/** Reduced motion: short opacity-only bands, no own travel. */
export const REDUCED_STICKY_BAND_DP = 24;
export const REDUCED_PILL_BAND_DP = 32;
/** Low-end: wider opacity-only bands (alpha is native and cheap;
 * the real cost was the glass, already off on weak hardware). */
export const LOW_END_STICKY_BAND_DP = 40;
export const LOW_END_PILL_BAND_DP = 56;

export function resolveScrollOverlayVoice(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd: boolean },
): ScrollOverlayVoice {
  const voice = THEME_VOICE[scrollOverlayThemeFamily(themeId)];
  if (options.reducedMotion) {
    return {
      ...voice,
      stickyBandDp: REDUCED_STICKY_BAND_DP,
      stickyTranslateYDp: 0,
      pillBandDp: REDUCED_PILL_BAND_DP,
      pillTranslateYDp: 0,
    };
  }
  if (options.lowEnd) {
    return {
      ...voice,
      stickyBandDp: LOW_END_STICKY_BAND_DP,
      stickyTranslateYDp: 0,
      pillBandDp: LOW_END_PILL_BAND_DP,
      pillTranslateYDp: 0,
    };
  }
  return voice;
}

/* Anchor distance ------------------------------------------------------- */

/**
 * Signed distance (dp) of the anchor row beyond the viewport
 * edge, in either direction: positive once the row has fully
 * left (above: scrollY past its bottom; below: its top past the
 * viewport bottom), negative while any part is visible — the
 * magnitude is then how far the scroll still has to travel for
 * the row to leave by the nearer edge. Null when the geometry
 * is unknown (no viewport measured yet, non-finite anchor), so
 * callers keep the pill unmounted instead of guessing.
 * Companion to isAnchorOffScreen in ux-logic (distance > 0 is
 * the same "fully off-screen" fact, with the crossing depth).
 */
export function anchorOffScreenDistanceDp(input: {
  anchorY: number;
  anchorHeight?: number | undefined;
  scrollY: number;
  viewportHeight: number;
}): number | null {
  const { anchorY, scrollY, viewportHeight } = input;
  if (!Number.isFinite(anchorY) || !Number.isFinite(scrollY) || viewportHeight <= 0) {
    return null;
  }
  const height = input.anchorHeight ?? 64;
  const beyondTop = scrollY - (anchorY + height);
  const beyondBottom = anchorY - (scrollY + viewportHeight);
  return Math.max(beyondTop, beyondBottom);
}

/* Mount gates (hysteresis) ---------------------------------------------- */

/**
 * Mount margin (dp) before the band starts, so the glass surface
 * exists before the first visible frame — and the hysteresis
 * gap: unmounting waits this much again past the mount point,
 * so oscillating on the threshold never remounts the glass.
 * Inside the margin the surface is fully transparent, inert
 * (pointerEvents none) and out of the accessibility tree.
 */
export const OVERLAY_MOUNT_MARGIN_DP = 8;

/**
 * Sticky mount gate. The band is centered on the existing
 * threshold (`showAfterY`): opacity runs 0→1 between
 * showAfterY − band/2 and showAfterY + band/2, crossfading with
 * the module header it replaces. Mounts 8dp before the band,
 * unmounts 8dp past that mount point on the way back.
 * A non-finite showAfterY (header not measured yet) never mounts.
 */
export function stickyMountGate(
  previousMounted: boolean,
  scrollY: number,
  showAfterY: number,
  bandDp: number,
): boolean {
  if (!Number.isFinite(showAfterY) || !Number.isFinite(scrollY)) return false;
  const mountAt = showAfterY - bandDp / 2 - OVERLAY_MOUNT_MARGIN_DP;
  return previousMounted ? scrollY >= mountAt - OVERLAY_MOUNT_MARGIN_DP : scrollY >= mountAt;
}

/**
 * Pill mount gate on the signed anchor distance: mounts 8dp
 * before the anchor fully leaves, unmounts 8dp past that point
 * on the way back. Unknown distance never mounts.
 */
export function pillMountGate(previousMounted: boolean, distanceDp: number | null): boolean {
  if (distanceDp === null) return false;
  return previousMounted
    ? distanceDp >= -2 * OVERLAY_MOUNT_MARGIN_DP
    : distanceDp >= -OVERLAY_MOUNT_MARGIN_DP;
}

/* Pill touch / TalkBack gate --------------------------------------------- */

/**
 * The pill only becomes touchable and focusable halfway through
 * its band: never tap or focus something nearly invisible, never
 * wait for 100% to be able to go back.
 */
export const PILL_TOUCH_GATE_FRACTION = 0.5;

export function pillInteractiveGate(distanceDp: number | null, bandDp: number): boolean {
  return distanceDp !== null && distanceDp >= bandDp * PILL_TOUCH_GATE_FRACTION;
}

/* Interpolation ranges ---------------------------------------------------- */

/**
 * Sticky input range on scrollY: the band centered on the
 * threshold. Null when the threshold is not measured yet.
 * Outputs are opacity [0, 1] and translateY [voice offset, 0],
 * clamped on both sides by the caller.
 */
export function stickyInterpolationRange(
  showAfterY: number,
  bandDp: number,
): [number, number] | null {
  if (!Number.isFinite(showAfterY) || bandDp <= 0) return null;
  return [showAfterY - bandDp / 2, showAfterY + bandDp / 2];
}

/**
 * Pill input range on scrollY, covering both exits: fully
 * present when the anchor is a band below the viewport, fading
 * out as it enters, transparent while any part is visible,
 * fading back in once it has left by the top. The caller builds
 * one interpolation per exit segment ([0]→[1] and [2]→[3]) and
 * adds them — the supports are disjoint, so the sum is the
 * progress — because a single multi-segment interpolation would
 * apply the theme easing in scroll direction and mirror the
 * opacity distribution on the below exit (nearly invisible at
 * the 50% touch gate). Progress is distance beyond the edge
 * over the band, eased the same way on both exits; translateY
 * derives from that progress, always rising from below because
 * the pill lives at the bottom. Null without real geometry.
 * The range is strictly increasing whenever viewport + anchor
 * height > 0, which the guard guarantees.
 */
export function pillInterpolationRange(input: {
  anchorY: number;
  anchorHeight?: number | undefined;
  viewportHeight: number;
  bandDp: number;
}): [number, number, number, number] | null {
  const { anchorY, viewportHeight, bandDp } = input;
  if (!Number.isFinite(anchorY) || viewportHeight <= 0 || bandDp <= 0) return null;
  const height = input.anchorHeight ?? 64;
  const belowZero = anchorY - viewportHeight;
  const aboveZero = anchorY + height;
  return [belowZero - bandDp, belowZero, aboveZero, aboveZero + bandDp];
}
