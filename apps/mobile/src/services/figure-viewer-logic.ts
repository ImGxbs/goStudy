/**
 * Pure geometry + motion resolution for the fullscreen figure
 * viewer (animation Pilot A3, approved package A).
 *
 * The viewer is a manual shared-element transition on RN Animated
 * (native driver): the Modal copy is laid out once at the final
 * `contain` rect and flown with transform translate/scale
 * (transformOrigin "0 0") between the measured inline rect and
 * that final rect. No Reanimated/Gesture Handler, no third copy:
 * the flying copy IS the existing Modal copy, and the inline
 * figure is hidden (opacity 0, never unmounted) during a flight
 * so two figures are never visible at once.
 *
 * Everything decidable without a device lives here so it can be
 * unit-tested: contain rects, origin trust, focal double-tap
 * zoom framing + the scroll offsets that reproduce it in the
 * nested-ScrollView layout, and the per-theme durations/curves
 * from the Pilot A3 report table.
 */

export interface FigureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Double-tap zoom target (matches toggledZoomScale in rich-text-logic). */
export const FIGURE_ZOOM_SCALE = 2.5;
/** Fade used when the origin cannot be trusted (report §3). */
export const FIGURE_FALLBACK_FADE_MS = 160;
/** Reduced-motion ceiling: fade only, never a flight. */
export const FIGURE_REDUCED_FADE_MS = 80;
/**
 * How far the inline figure may have moved between open and close
 * for the return flight to still land on it. The background is
 * locked by the Modal, so real movement means a reflow behind it;
 * beyond this the viewer fades instead of flying to a stale rect.
 */
export const FIGURE_ORIGIN_TRUST_TOLERANCE_DP = 32;

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** Aspect (width/height) sanitized for rect math; 4:3 fallback. */
export function safeFigureAspect(aspectRatio: number): number {
  return finitePositive(aspectRatio) ? aspectRatio : 4 / 3;
}

/**
 * The rect an image with `aspectRatio` occupies when contained
 * (resizeMode="contain") inside `frame`. Used both for the final
 * fullscreen rect (frame = window) and for the figure actually
 * displayed inside its inline frame, which may letterbox when the
 * frame height is capped.
 */
export function containRectInFrame(frame: FigureRect, aspectRatio: number): FigureRect {
  const aspect = safeFigureAspect(aspectRatio);
  const width = Math.max(0, frame.width);
  const height = Math.max(0, frame.height);
  if (width === 0 || height === 0) return { x: frame.x, y: frame.y, width: 0, height: 0 };
  const containedWidth = Math.min(width, height * aspect);
  const containedHeight = containedWidth / aspect;
  return {
    x: frame.x + (width - containedWidth) / 2,
    y: frame.y + (height - containedHeight) / 2,
    width: containedWidth,
    height: containedHeight,
  };
}

/** Final fullscreen rect: contain in the whole window. */
export function fullscreenContainRect(
  windowWidth: number,
  windowHeight: number,
  aspectRatio: number,
): FigureRect {
  return containRectInFrame({ x: 0, y: 0, width: windowWidth, height: windowHeight }, aspectRatio);
}

/**
 * True when a measured origin rect can anchor a flight: finite,
 * non-trivial size, and at least half of it on screen. A figure
 * mostly offscreen (or unmeasurable) degrades to the short fade —
 * never fly from/to a rect the student cannot see.
 */
export function isUsableOriginRect(
  rect: FigureRect | null | undefined,
  windowWidth: number,
  windowHeight: number,
): rect is FigureRect {
  if (!rect) return false;
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return false;
  if (rect.width < 24 || rect.height < 24) return false;
  if (!finitePositive(windowWidth) || !finitePositive(windowHeight)) return false;
  const visibleWidth = Math.min(rect.x + rect.width, windowWidth) - Math.max(rect.x, 0);
  const visibleHeight = Math.min(rect.y + rect.height, windowHeight) - Math.max(rect.y, 0);
  if (visibleWidth <= 0 || visibleHeight <= 0) return false;
  const visibleFraction = (visibleWidth * visibleHeight) / (rect.width * rect.height);
  return visibleFraction >= 0.5;
}

/**
 * Close-time trust check: the re-measured inline rect must still
 * be usable and essentially where it was at open (small reflows
 * are fine — the flight lands on the re-measured rect, which is
 * never stale; a big move means the content changed behind the
 * Modal and the viewer fades instead).
 */
export function originStillTrustworthy(
  openedAt: FigureRect | null | undefined,
  current: FigureRect | null | undefined,
  windowWidth: number,
  windowHeight: number,
): current is FigureRect {
  if (!isUsableOriginRect(current, windowWidth, windowHeight)) return false;
  if (!openedAt) return false;
  const moved = Math.max(Math.abs(current.x - openedAt.x), Math.abs(current.y - openedAt.y));
  if (moved > FIGURE_ORIGIN_TRUST_TOLERANCE_DP) return false;
  const widthRatio = current.width / openedAt.width;
  const heightRatio = current.height / openedAt.height;
  return widthRatio >= 0.9 && widthRatio <= 1.1 && heightRatio >= 0.9 && heightRatio <= 1.1;
}

/**
 * Transform that makes an element laid out at `dest` (with
 * transformOrigin "0 0") visually occupy `rect`. Both rects share
 * the figure aspect, so one uniform scale is exact.
 */
export function rectTransform(
  rect: FigureRect,
  dest: FigureRect,
): { translateX: number; translateY: number; scale: number } {
  const scale = dest.width > 0 ? rect.width / dest.width : 1;
  return { translateX: rect.x - dest.x, translateY: rect.y - dest.y, scale };
}

export interface ZoomFraming {
  /** Screen rect the figure occupies at the zoomed scale. */
  rect: FigureRect;
  /** Nested-ScrollView offsets reproducing that framing in layout. */
  scrollX: number;
  scrollY: number;
}

/**
 * Focal double-tap zoom framing: the tapped point stays under the
 * finger as far as the scrollable range allows. The end framing
 * is computed (and clamped) FIRST so the overlay animation lands
 * exactly where the layout swap + scrollTo will put the figure —
 * clamping moves the anchor only when the finger point cannot
 * stay fixed without leaving a gap at an edge.
 *
 * Layout model (existing viewer): the image box is
 * window*scale, the figure is contained/centered inside it, and
 * nested ScrollViews pan the box. At scale 2.5 the box exceeds
 * the window on both axes, so no centering offset applies.
 */
export function zoomInFraming(
  windowWidth: number,
  windowHeight: number,
  aspectRatio: number,
  tapX: number,
  tapY: number,
  scale: number = FIGURE_ZOOM_SCALE,
): ZoomFraming {
  const dest = fullscreenContainRect(windowWidth, windowHeight, aspectRatio);
  const safeScale = finitePositive(scale) ? scale : FIGURE_ZOOM_SCALE;
  const zoomedWidth = dest.width * safeScale;
  const zoomedHeight = dest.height * safeScale;
  // Tap fraction inside the figure, clamped: taps in the black
  // letterbox anchor to the nearest figure edge.
  const fractionX = dest.width > 0 ? Math.min(1, Math.max(0, (tapX - dest.x) / dest.width)) : 0.5;
  const fractionY = dest.height > 0 ? Math.min(1, Math.max(0, (tapY - dest.y) / dest.height)) : 0.5;
  const clampAxis = (ideal: number, zoomedSize: number, windowSize: number): number => {
    if (zoomedSize <= windowSize) return (windowSize - zoomedSize) / 2;
    return Math.min(0, Math.max(windowSize - zoomedSize, ideal));
  };
  const x = clampAxis(tapX - fractionX * zoomedWidth, zoomedWidth, windowWidth);
  const y = clampAxis(tapY - fractionY * zoomedHeight, zoomedHeight, windowHeight);
  // Figure inset inside the zoomed layout box.
  const insetX = (windowWidth * safeScale - zoomedWidth) / 2;
  const insetY = (windowHeight * safeScale - zoomedHeight) / 2;
  return {
    rect: { x, y, width: zoomedWidth, height: zoomedHeight },
    scrollX: insetX - x,
    scrollY: insetY - y,
  };
}

/**
 * Figure screen rect from the measured layout-box rect (the
 * Pressable wrapping the fullscreen image, measured in window
 * coordinates so scroll offsets are already accounted for). The
 * figure is contained/centered inside the box at any scale.
 */
export function figureRectFromBox(
  box: FigureRect,
  windowWidth: number,
  windowHeight: number,
  aspectRatio: number,
  scale: number,
): FigureRect | null {
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite)) return null;
  const safeScale = finitePositive(scale) ? scale : 1;
  // A measured box far from the expected layout size means the
  // measurement cannot be trusted (mid-layout, pinch transform);
  // callers degrade to fade / computed framing instead.
  const expectedWidth = windowWidth * safeScale;
  const expectedHeight = windowHeight * safeScale;
  if (Math.abs(box.width - expectedWidth) > 4 || Math.abs(box.height - expectedHeight) > 4) {
    return null;
  }
  const dest = fullscreenContainRect(windowWidth, windowHeight, aspectRatio);
  return {
    x: box.x + (box.width - dest.width * safeScale) / 2,
    y: box.y + (box.height - dest.height * safeScale) / 2,
    width: dest.width * safeScale,
    height: dest.height * safeScale,
  };
}

export type FigureCurveName =
  "oneUi" | "emphasized" | "decelerate" | "accelerate" | "standard" | "sheet";

export interface FigureViewerMotion {
  /** Open flight duration; fade duration when mode is fade. */
  openMs: number;
  openCurve: FigureCurveName;
  /** Backdrop darkening completes at this point of the opening. */
  backdropMs: number;
  /** Close flight duration. */
  closeMs: number;
  closeCurve: FigureCurveName;
  /** Backdrop clearing duration on close (accelerate voice). */
  closeBackdropMs: number;
  /** Double-tap zoom duration. */
  zoomMs: number;
  zoomCurve: FigureCurveName;
  /** Close X entrance: starts at this fraction of the flight. */
  closeButtonDelayFraction: number;
  closeButtonInMs: number;
  /** Close X rise distance; 0 = fade only. */
  closeButtonRiseDp: number;
  /** Close X exit fade; runs first on close. */
  closeButtonOutMs: number;
  /** Untrustworthy-origin fade. */
  fallbackFadeMs: number;
  reducedMotion: boolean;
  lowEnd: boolean;
}

type ThemeFamily = "oneUi" | "liquidGlass" | "material" | "minimalist";

function themeFamily(themeId: string): ThemeFamily {
  if (themeId.startsWith("liquid-glass")) return "liquidGlass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  // initial-dark / one-ui-* / unknown: the goStudy One UI voice.
  return "oneUi";
}

/**
 * Per-theme durations/curves from the Pilot A3 report table (§3),
 * resolved over the theme's existing curve tokens (no new token).
 * Reduced motion collapses everything to a ≤80ms fade; low-end
 * shortens to 220/180/200ms timing with a fade-only X.
 */
export function resolveFigureViewerMotion(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd: boolean },
): FigureViewerMotion {
  const family = themeFamily(themeId);
  const base: FigureViewerMotion = {
    openMs: 320,
    openCurve: "oneUi",
    backdropMs: 256,
    closeMs: 260,
    closeCurve: "oneUi",
    closeBackdropMs: 260,
    zoomMs: 280,
    zoomCurve: "decelerate",
    closeButtonDelayFraction: 0.55,
    closeButtonInMs: 160,
    closeButtonRiseDp: 8,
    closeButtonOutMs: 100,
    fallbackFadeMs: FIGURE_FALLBACK_FADE_MS,
    reducedMotion: options.reducedMotion,
    lowEnd: options.lowEnd,
  };
  if (family === "liquidGlass") {
    Object.assign(base, {
      openMs: 340,
      openCurve: "sheet",
      backdropMs: 180,
      closeMs: 260,
      closeCurve: "sheet",
      closeBackdropMs: 180,
      zoomMs: 300,
      zoomCurve: "sheet",
      closeButtonInMs: 180,
    } satisfies Partial<FigureViewerMotion>);
  } else if (family === "material") {
    Object.assign(base, {
      openMs: 340,
      openCurve: "emphasized",
      backdropMs: 340,
      closeMs: 280,
      closeCurve: "accelerate",
      closeBackdropMs: 280,
      zoomMs: 300,
      zoomCurve: "emphasized",
    } satisfies Partial<FigureViewerMotion>);
  } else if (family === "minimalist") {
    Object.assign(base, {
      openMs: 260,
      openCurve: "standard",
      backdropMs: 260,
      closeMs: 200,
      closeCurve: "standard",
      closeBackdropMs: 200,
      zoomMs: 220,
      zoomCurve: "standard",
      closeButtonInMs: 120,
      closeButtonRiseDp: 0,
    } satisfies Partial<FigureViewerMotion>);
  }
  if (options.lowEnd) {
    // Weak device: shorter timing, fade-only X, fixed corner
    // radius (component side). Curves keep the theme voice.
    base.openMs = 220;
    base.backdropMs = Math.min(base.backdropMs, 220);
    base.closeMs = 180;
    base.closeBackdropMs = Math.min(base.closeBackdropMs, 180);
    base.zoomMs = 200;
    base.closeButtonRiseDp = 0;
  }
  if (options.reducedMotion) {
    base.openMs = FIGURE_REDUCED_FADE_MS;
    base.backdropMs = FIGURE_REDUCED_FADE_MS;
    base.closeMs = FIGURE_REDUCED_FADE_MS;
    base.closeBackdropMs = FIGURE_REDUCED_FADE_MS;
    base.zoomMs = FIGURE_REDUCED_FADE_MS;
    base.closeButtonDelayFraction = 0;
    base.closeButtonInMs = FIGURE_REDUCED_FADE_MS;
    base.closeButtonRiseDp = 0;
    base.closeButtonOutMs = FIGURE_REDUCED_FADE_MS;
    base.fallbackFadeMs = FIGURE_REDUCED_FADE_MS;
  }
  return base;
}
