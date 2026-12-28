/**
 * Pure motion decisions for the Home flashcard carousel depth +
 * expanded open/close continuity (animation package C, front C1,
 * approved after the pilot report in
 * your_files/animacoes-piloto-c/carrossel/relatorio.md).
 *
 * The carousel row, snap and content are unchanged: the snapped
 * card stays fully present, neighbors recede continuously with
 * scroll distance (scale/opacity/translateY only, native driver),
 * and the expanded card flies from the tapped card's measured
 * rect to its centered rect and back — one progress value, so
 * opening/closing retarget from wherever they are instead of
 * queueing. No new theme token: per-theme voices below resolve
 * over the curves/springs the themes already carry.
 *
 * Degradation is proportional, never a dry cut: low-end keeps an
 * opacity-only recede and short timing flights (no spring);
 * reduced motion keeps the row flat and swaps travel for an
 * 80ms fade. Reduced wins over low-end.
 */
import type { MotionTokens } from "@study-platform/theme";

export type CarouselThemeFamily = "goStudy" | "oneUi" | "liquidGlass" | "material" | "minimalist";
export type CarouselCurveName = keyof MotionTokens["curve"];
export type CarouselSpringName = "gentle" | "spatialDefault" | "spatialFast";

export function carouselThemeFamily(themeId: string): CarouselThemeFamily {
  if (themeId.startsWith("liquid-glass")) return "liquidGlass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "oneUi";
  // initial-dark (the goStudy print theme) and anything unknown.
  return "goStudy";
}

/* ------------------------------------------------------------------ */
/* Neighbor recede (depth while scrolling)                             */
/* ------------------------------------------------------------------ */

export interface CarouselDepth {
  mode: "full" | "opacity-only" | "none";
  /** Neighbor scale one snap step away from the snapped card. */
  neighborScale: number;
  /** Neighbor opacity one snap step away. */
  neighborOpacity: number;
  /** Neighbor downward shift (dp) one snap step away. */
  neighborTranslateY: number;
}

/** Pilot table: neighbor recede per theme (scale / opacity). */
const NEIGHBOR_RECEDE: Record<CarouselThemeFamily, { scale: number; opacity: number }> = {
  goStudy: { scale: 0.94, opacity: 0.7 },
  oneUi: { scale: 0.95, opacity: 0.74 },
  // Contained: the card is opaque content (Apple criterion), the
  // recede is depth, never new glass.
  liquidGlass: { scale: 0.96, opacity: 0.78 },
  material: { scale: 0.95, opacity: 0.72 },
  // Almost opacity only.
  minimalist: { scale: 0.97, opacity: 0.82 },
};

/** Neighbor drop at one step of distance (pilot spec). */
export const CAROUSEL_NEIGHBOR_TRANSLATE_Y = 6;
/** Low-end recede: opacity only, gentler floor (less composition). */
export const CAROUSEL_LOW_END_NEIGHBOR_OPACITY = 0.78;

export function resolveCarouselDepth(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd: boolean },
): CarouselDepth {
  if (options.reducedMotion) {
    // Flat row, exactly as before C1.
    return { mode: "none", neighborScale: 1, neighborOpacity: 1, neighborTranslateY: 0 };
  }
  if (options.lowEnd) {
    return {
      mode: "opacity-only",
      neighborScale: 1,
      neighborOpacity: CAROUSEL_LOW_END_NEIGHBOR_OPACITY,
      neighborTranslateY: 0,
    };
  }
  const recede = NEIGHBOR_RECEDE[carouselThemeFamily(themeId)];
  return {
    mode: "full",
    neighborScale: recede.scale,
    neighborOpacity: recede.opacity,
    neighborTranslateY: CAROUSEL_NEIGHBOR_TRANSLATE_Y,
  };
}

/**
 * Scroll offsets at which card `index` is one step before, exactly
 * on, and one step after its snap point — the interpolation input
 * range (extrapolate clamp on the component side). Step is the
 * snap interval (card width + gap); a degenerate step collapses
 * to a unit range so interpolation never divides by zero.
 */
export function carouselSnapRange(index: number, step: number): [number, number, number] {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const center = safeIndex * safeStep;
  return [center - safeStep, center, center + safeStep];
}

export interface CarouselDepthOutputs {
  scale: [number, number, number];
  opacity: [number, number, number];
  translateY: [number, number, number];
}

/** Interpolation outputs matching `carouselSnapRange`. */
export function carouselDepthOutputs(depth: CarouselDepth): CarouselDepthOutputs {
  return {
    scale: [depth.neighborScale, 1, depth.neighborScale],
    opacity: [depth.neighborOpacity, 1, depth.neighborOpacity],
    translateY: [depth.neighborTranslateY, 0, depth.neighborTranslateY],
  };
}

/**
 * The recede values at a concrete scroll offset — the same linear,
 * clamped interpolation the component wires into Animated, kept
 * pure so the continuity (no step at the snap point, symmetric
 * neighbors, clamped beyond one step) is unit-testable.
 */
export function carouselDepthAt(
  scrollX: number,
  index: number,
  step: number,
  depth: CarouselDepth,
): { scale: number; opacity: number; translateY: number } {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const safeScroll = Number.isFinite(scrollX) ? scrollX : 0;
  const ratio = Math.min(1, Math.abs(safeScroll - safeIndex * safeStep) / safeStep);
  return {
    scale: 1 + (depth.neighborScale - 1) * ratio,
    opacity: 1 + (depth.neighborOpacity - 1) * ratio,
    translateY: depth.neighborTranslateY * ratio,
  };
}

/**
 * Press scale per theme (pilot table): the theme's own press
 * token — 0.97 goStudy/One UI/Liquid Glass, 0.99 Material —
 * except Minimalist, whose press is opacity only. The downward
 * drop follows the theme token too (Material's is already 0);
 * Minimalist drops nothing.
 */
export function resolveCarouselPress(
  themeId: string,
  themePressScale: number,
): { scale: number; drop: boolean } {
  if (carouselThemeFamily(themeId) === "minimalist") return { scale: 1, drop: false };
  const scale =
    Number.isFinite(themePressScale) && themePressScale > 0 && themePressScale <= 1
      ? themePressScale
      : 0.97;
  return { scale, drop: true };
}

/* ------------------------------------------------------------------ */
/* Origin rect + flight transform                                      */
/* ------------------------------------------------------------------ */

export interface CarouselOriginRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * True when a measured rect can anchor the flight: finite,
 * non-trivial, no larger than the window, and at least partly on
 * screen. A neighbor peek tapped at the row's edge is mostly
 * offscreen yet still a real origin — the flight starts from
 * where the finger was. Anything else falls back to the centered
 * entrance; the open never breaks on a bad measurement.
 */
export function isUsableCarouselOriginRect(
  rect: CarouselOriginRect | null | undefined,
  windowWidth: number,
  windowHeight: number,
): rect is CarouselOriginRect {
  if (!rect) return false;
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return false;
  if (rect.width < 24 || rect.height < 24) return false;
  if (!Number.isFinite(windowWidth) || !Number.isFinite(windowHeight)) return false;
  if (windowWidth <= 0 || windowHeight <= 0) return false;
  if (rect.width > windowWidth || rect.height > windowHeight) return false;
  const intersects =
    rect.x + rect.width > 0 &&
    rect.x < windowWidth &&
    rect.y + rect.height > 0 &&
    rect.y < windowHeight;
  return intersects;
}

export interface OriginFlightTransform {
  translateX: number;
  translateY: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Transform that places the expanded card (laid out at its final
 * centered rect, transform origin at its center) exactly over the
 * origin rect: translate by the center delta, scale each axis by
 * the size ratio. Progress 0 renders this, progress 1 identity.
 * Returns null for degenerate rects (caller falls back centered).
 */
export function originFlightTransform(
  origin: CarouselOriginRect,
  finalRect: CarouselOriginRect,
): OriginFlightTransform | null {
  const values = [
    origin.x,
    origin.y,
    origin.width,
    origin.height,
    finalRect.x,
    finalRect.y,
    finalRect.width,
    finalRect.height,
  ];
  if (!values.every(Number.isFinite)) return null;
  if (origin.width <= 0 || origin.height <= 0 || finalRect.width <= 0 || finalRect.height <= 0) {
    return null;
  }
  return {
    translateX: origin.x + origin.width / 2 - (finalRect.x + finalRect.width / 2),
    translateY: origin.y + origin.height / 2 - (finalRect.y + finalRect.height / 2),
    scaleX: origin.width / finalRect.width,
    scaleY: origin.height / finalRect.height,
  };
}

/**
 * Flight transform at a progress value — the linear interpolation
 * the component wires into Animated. Progress is deliberately not
 * clamped: a spring may overshoot past 1 and the card settles
 * through its final rect instead of stopping dead on it.
 */
export function flightTransformAt(
  flight: OriginFlightTransform,
  progress: number,
): OriginFlightTransform {
  const p = Number.isFinite(progress) ? progress : 0;
  return {
    // + 0 normalizes -0 at rest.
    translateX: flight.translateX * (1 - p) + 0,
    translateY: flight.translateY * (1 - p) + 0,
    scaleX: flight.scaleX + (1 - flight.scaleX) * p,
    scaleY: flight.scaleY + (1 - flight.scaleY) * p,
  };
}

/**
 * Origin rect adjusted to where the row will rest: tapped while
 * the row still slides, the card's measured position is mid-flight
 * — the snap target (nearest snap offset) is where it lands under
 * the modal, so the flight starts/ends there instead.
 */
export function snapAdjustedOriginRect(
  rect: CarouselOriginRect,
  scrollX: number,
  step: number,
): CarouselOriginRect {
  if (!Number.isFinite(scrollX) || !Number.isFinite(step) || step <= 0) return rect;
  const snapScroll = Math.max(0, Math.round(scrollX / step) * step);
  // Scrolling further moves the card left by the same amount.
  return { ...rect, x: rect.x - (snapScroll - scrollX) };
}

/* ------------------------------------------------------------------ */
/* Open / close motion per theme                                       */
/* ------------------------------------------------------------------ */

export type ExpandedOpenMode = "flight" | "center-scale" | "fade";
export type ExpandedCloseMode = "return" | "center-scale" | "fade-center";

/** Centered entrance (no origin): the pre-C1 scale-in, kept. */
export const CENTERED_ENTRANCE_SCALE_FROM = 0.82;
/** Reduced motion: fade only, at the house ceiling. */
export const EXPANDED_REDUCED_FADE_MS = 80;
/** Low-end flights: short timing, no spring. */
export const EXPANDED_LOW_END_OPEN_MS = 200;
export const EXPANDED_LOW_END_CLOSE_MS = 160;

export function resolveExpandedOpenMode(options: {
  hasOrigin: boolean;
  reducedMotion: boolean;
}): ExpandedOpenMode {
  if (options.reducedMotion) return "fade";
  return options.hasOrigin ? "flight" : "center-scale";
}

/**
 * How the expanded card leaves. It returns to the origin card
 * only when that card is still the one on top and still in the
 * row: after a grade is recorded the card leaves the row, and
 * after navigating the top card is a different card — both fade
 * at center instead of chasing a card that is not there
 * (Gabriel's pilot decision: close after a note = fade center).
 * Without an origin (review contexts) it reverses the centered
 * entrance. Reduced motion always fades.
 */
export function resolveExpandedCloseMode(options: {
  hasOrigin: boolean;
  graded: boolean;
  navigatedAway: boolean;
  reducedMotion: boolean;
}): ExpandedCloseMode {
  if (options.reducedMotion) return "fade-center";
  if (options.graded || options.navigatedAway) return "fade-center";
  return options.hasOrigin ? "return" : "center-scale";
}

export type ExpandedProgressAnimation =
  | { kind: "spring"; spring: CarouselSpringName; nominalMs: number }
  | { kind: "timing"; durationMs: number; curve: CarouselCurveName; nominalMs: number };

export interface ExpandedFlightMotion {
  family: CarouselThemeFamily;
  open: ExpandedProgressAnimation;
  close: ExpandedProgressAnimation;
}

/** Pilot table: opening/closing voice per theme (existing tokens). */
const FLIGHT_MOTION: Record<
  CarouselThemeFamily,
  { open: ExpandedProgressAnimation; close: ExpandedProgressAnimation }
> = {
  // Spring gentle (24/260) in, 220ms accelerate out.
  goStudy: {
    open: { kind: "spring", spring: "gentle", nominalMs: 300 },
    close: { kind: "timing", durationMs: 220, curve: "accelerate", nominalMs: 220 },
  },
  // Timing 300ms on the One UI curve in, 200ms accelerate out.
  oneUi: {
    open: { kind: "timing", durationMs: 300, curve: "oneUi", nominalMs: 300 },
    close: { kind: "timing", durationMs: 200, curve: "accelerate", nominalMs: 200 },
  },
  // 300ms on the Apple sheet curve in, 180ms sheet-exit out.
  liquidGlass: {
    open: { kind: "timing", durationMs: 300, curve: "sheet", nominalMs: 300 },
    close: { kind: "timing", durationMs: 180, curve: "accelerate", nominalMs: 180 },
  },
  // M3 physics: spatialDefault in, spatialFast back.
  material: {
    open: { kind: "spring", spring: "spatialDefault", nominalMs: 300 },
    close: { kind: "spring", spring: "spatialFast", nominalMs: 200 },
  },
  // Contained timing on the standard curve, no overshoot.
  minimalist: {
    open: { kind: "timing", durationMs: 220, curve: "standard", nominalMs: 220 },
    close: { kind: "timing", durationMs: 160, curve: "standard", nominalMs: 160 },
  },
};

/** Theme curve kept when a spring degrades to low-end timing. */
const LOW_END_OPEN_CURVE: Record<CarouselThemeFamily, CarouselCurveName> = {
  goStudy: "decelerate",
  oneUi: "oneUi",
  liquidGlass: "sheet",
  material: "decelerate",
  minimalist: "standard",
};

const LOW_END_CLOSE_CURVE: Record<CarouselThemeFamily, CarouselCurveName> = {
  goStudy: "accelerate",
  oneUi: "accelerate",
  liquidGlass: "accelerate",
  material: "accelerate",
  minimalist: "standard",
};

export function resolveExpandedFlightMotion(
  themeId: string,
  options: { reducedMotion: boolean; lowEnd: boolean },
): ExpandedFlightMotion {
  const family = carouselThemeFamily(themeId);
  if (options.reducedMotion) {
    // Fade at center, no spatial travel (fixes the old instant
    // swap, which sat below the house ≤80ms fade standard).
    return {
      family,
      open: {
        kind: "timing",
        durationMs: EXPANDED_REDUCED_FADE_MS,
        curve: "decelerate",
        nominalMs: EXPANDED_REDUCED_FADE_MS,
      },
      close: {
        kind: "timing",
        durationMs: EXPANDED_REDUCED_FADE_MS,
        curve: "accelerate",
        nominalMs: EXPANDED_REDUCED_FADE_MS,
      },
    };
  }
  if (options.lowEnd) {
    // Short timing on the theme's own curves, no spring physics
    // on a weak phone — shorter and simpler, never a dry cut.
    return {
      family,
      open: {
        kind: "timing",
        durationMs: EXPANDED_LOW_END_OPEN_MS,
        curve: LOW_END_OPEN_CURVE[family],
        nominalMs: EXPANDED_LOW_END_OPEN_MS,
      },
      close: {
        kind: "timing",
        durationMs: EXPANDED_LOW_END_CLOSE_MS,
        curve: LOW_END_CLOSE_CURVE[family],
        nominalMs: EXPANDED_LOW_END_CLOSE_MS,
      },
    };
  }
  const motion = FLIGHT_MOTION[family];
  return { family, open: motion.open, close: motion.close };
}

/**
 * Duration for retargeting the progress mid-flight (interruptible
 * open/close): proportional to the remaining travel so reversing
 * at halfway takes half the time, never a queued full replay.
 * Zero travel is zero duration — the caller finishes at once.
 */
export function proportionalDurationMs(
  nominalMs: number,
  fromProgress: number,
  toProgress: number,
): number {
  if (!Number.isFinite(nominalMs) || nominalMs <= 0) return 0;
  const from = Number.isFinite(fromProgress) ? fromProgress : 0;
  const to = Number.isFinite(toProgress) ? toProgress : 0;
  const distance = Math.abs(to - from);
  if (distance <= 0.001) return 0;
  return Math.max(1, Math.round(nominalMs * distance));
}

/** Backdrop darkness at a progress (its color already carries 0.9). */
export function backdropOpacityAt(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}

/**
 * TalkBack label for a carousel card, position included
 * ("Matemática. 3 de 12. Toque para expandir") — the position
 * segment is localized by the caller through the existing
 * progressShort string; empty segments drop out.
 */
export function carouselCardAccessibilityLabel(
  subjectLabel: string,
  positionLabel: string,
  expandLabel: string,
): string {
  return [subjectLabel, positionLabel, expandLabel]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(". ");
}
