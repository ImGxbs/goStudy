/**
 * Pure decisions for the Pilot P3 sheet morph (Gabriel approved
 * the video and chose "barato no gesto"): a sheet with an origin
 * element is born from that element's real rect and returns to it
 * on dismiss with the gesture's velocity entering the spring;
 * the island dematerializes under the veil (the Responder button
 * above it deliberately does not); the
 * material stays cheap (tint/blur-only, no live refraction) while
 * the sheet moves and the refraction turns on when it settles.
 * Kept free of React Native imports so every number is
 * unit-testable; glass-sheet/island-tab-bar only render what
 * comes back. Distances are dp, velocities dp/ms (PanResponder).
 */
import type { SpringTokens } from "@study-platform/theme";

/** Origin element rect in window coordinates (measureInWindow). */
export interface SheetOriginRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Sheet band from the animation plan: morph settle lives here. */
export const SHEET_MORPH_MIN_MS = 300;
export const SHEET_MORPH_MAX_MS = 420;
/**
 * Rest thresholds for the morph progress spring (progress units,
 * progress/second). The displacement threshold IS the settle
 * definition morphSpringSettleMs uses (2% criterion), so the
 * spring actually finishes inside the 300-420ms band the token
 * promises. The old 0.002/0.02 pair was far stricter than the
 * settle definition: simulating the spring ODE, every theme
 * finished at 557-612ms — the veil kept blocking touches ~200ms
 * after the sheet had visually returned to its origin, and
 * refraction only lit ~580ms into the open. With 0.02/0.2 the
 * same simulation finishes at 304-387ms per theme (pinned by
 * morphSpringFinishMs tests); the snap to the exact end value
 * is at most the 2% residual the settle definition allows.
 */
export const SHEET_MORPH_REST_DISPLACEMENT = 0.02;
export const SHEET_MORPH_REST_SPEED = 0.2;
/** Veil timing that rides the morph return parallel (glass-sheet). */
export const SHEET_MORPH_VEIL_EXIT_MS = 200;
/** Never scale(0): the morph floor keeps a visible sliver. */
export const SHEET_MORPH_MIN_SCALE = 0.05;
/** Content fades in over this progress window (shell leads).
    Late on purpose (fix A): at 0.45 scaleY is still ~0.6 and
    squashed text read on device; by 0.7 the shell is near rest. */
export const SHEET_MORPH_CONTENT_FADE: readonly [number, number] = [0.7, 0.95];
/** Island dematerialize: fade + slight shrink + sink (pilot). */
export const ISLAND_DEMATERIALIZE_SCALE = 0.95;
export const ISLAND_DEMATERIALIZE_SINK_DP = 8;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);

/**
 * Validate/clamp a measured origin against the window. A rect
 * that is degenerate, non-finite or (mostly) off-screen is no
 * origin at all: the sheet falls back to the Pilot A rise
 * instead of morphing from nowhere. Partially off-screen rects
 * (card half-scrolled) clamp into the window, keeping at least
 * a 24dp sliver so the morph still reads as that element.
 */
export function sanitizeSheetOrigin(
  origin: SheetOriginRect | null | undefined,
  window: { width: number; height: number },
): SheetOriginRect | null {
  if (!origin) return null;
  const { x, y, width, height } = origin;
  if (![x, y, width, height, window.width, window.height].every(Number.isFinite)) return null;
  if (width < 24 || height < 24 || window.width <= 0 || window.height <= 0) return null;
  // Mostly off-screen: the element is gone, morphing from a
  // clamped ghost would lie about where the sheet came from.
  const visibleWidth = Math.min(x + width, window.width) - Math.max(x, 0);
  const visibleHeight = Math.min(y + height, window.height) - Math.max(y, 0);
  if (visibleWidth < width * 0.4 || visibleHeight < height * 0.4) return null;
  const clampedWidth = Math.min(width, window.width);
  const clampedHeight = Math.min(height, window.height);
  return {
    x: clamp(x, 0, Math.max(0, window.width - clampedWidth)),
    y: clamp(y, 0, Math.max(0, window.height - clampedHeight)),
    width: clampedWidth,
    height: clampedHeight,
  };
}

export interface SheetMorphTransform {
  scaleX: number;
  scaleY: number;
  translateX: number;
  translateY: number;
}

/**
 * Transform at morph progress 0 (progress 1 is identity): the
 * full-size sheet shell, scaled about its center and translated
 * so its visual rect IS the origin rect. The sheet is anchored
 * to the window bottom at full window width, so its rest center
 * is (windowWidth/2, windowHeight - sheetHeight/2). Scales are
 * floored, never 0; a floored axis keeps the center aligned, so
 * the shell still grows out of the element's middle.
 */
export function sheetMorphTransform(options: {
  origin: SheetOriginRect;
  windowWidth: number;
  windowHeight: number;
  sheetHeight: number;
}): SheetMorphTransform {
  const sheetWidth = Math.max(1, finite(options.windowWidth, 1));
  const sheetHeight = Math.max(1, finite(options.sheetHeight, 1));
  const originCenterX = options.origin.x + options.origin.width / 2;
  const originCenterY = options.origin.y + options.origin.height / 2;
  const restCenterX = sheetWidth / 2;
  const restCenterY = finite(options.windowHeight) - sheetHeight / 2;
  return {
    scaleX: clamp(options.origin.width / sheetWidth, SHEET_MORPH_MIN_SCALE, 1),
    scaleY: clamp(options.origin.height / sheetHeight, SHEET_MORPH_MIN_SCALE, 1),
    translateX: originCenterX - restCenterX,
    translateY: originCenterY - restCenterY,
  };
}

/**
 * Spring settle estimate (2% criterion) for the morph band
 * guard: t = -ln(0.02) / (zeta * wn). Every theme's morphSpring
 * must land inside 300-420ms; the tests pin that per theme.
 */
export function morphSpringSettleMs(spring: SpringTokens): number {
  const mass = Math.max(0.01, finite(spring.mass, 1));
  const stiffness = Math.max(1, finite(spring.stiffness, 1));
  const wn = Math.sqrt(stiffness / mass);
  const zeta = finite(spring.damping) / (2 * Math.sqrt(stiffness * mass));
  if (zeta <= 0) return Number.POSITIVE_INFINITY;
  return (3.912 / (zeta * wn)) * 1000;
}

/**
 * When the morph progress spring actually finishes: simulate
 * the same closed-form damped-oscillator ODE React Native's
 * SpringAnimation evaluates, with the real rest thresholds
 * glass-sheet passes (SHEET_MORPH_REST_*), and return the first
 * time both rest conditions hold. This is the number the band
 * guard must pin — morphSpringSettleMs is only the 2% envelope
 * estimate, and a stricter rest pair silently finishes far
 * outside the band (see the constants above). Defaults are the
 * entrance (0 -> 1 from rest); pass from/to/velocity for the
 * return. Frame quantization on device can only delay the
 * detected finish by under one frame, never advance it.
 */
export function morphSpringFinishMs(
  spring: SpringTokens,
  options?: {
    from?: number;
    to?: number;
    velocity?: number;
    /** Rest thresholds in the animated value's own units. */
    restDisplacement?: number;
    restSpeed?: number;
  },
): number {
  const mass = Math.max(0.01, finite(spring.mass, 1));
  const stiffness = Math.max(1, finite(spring.stiffness, 1));
  const damping = finite(spring.damping);
  const from = finite(options?.from ?? 0);
  const to = finite(options?.to ?? 1, 1);
  // RN SpringAnimation sign convention: v0 = -initialVelocity,
  // x0 = toValue - startPosition, oscillation about the target.
  const v0 = -finite(options?.velocity ?? 0);
  const x0 = to - from;
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const omega0 = Math.sqrt(stiffness / mass);
  const stepSeconds = 0.0005;
  for (let t = stepSeconds; t <= 5; t += stepSeconds) {
    let position: number;
    let velocity: number;
    if (zeta < 1) {
      const omega1 = omega0 * Math.sqrt(1 - zeta * zeta);
      const envelope = Math.exp(-zeta * omega0 * t);
      position =
        to -
        envelope *
          (((v0 + zeta * omega0 * x0) / omega1) * Math.sin(omega1 * t) + x0 * Math.cos(omega1 * t));
      velocity =
        zeta *
          omega0 *
          envelope *
          ((Math.sin(omega1 * t) * (v0 + zeta * omega0 * x0)) / omega1 +
            x0 * Math.cos(omega1 * t)) -
        envelope *
          (Math.cos(omega1 * t) * (v0 + zeta * omega0 * x0) - omega1 * x0 * Math.sin(omega1 * t));
    } else {
      const envelope = Math.exp(-omega0 * t);
      position = to - envelope * (x0 + (v0 + omega0 * x0) * t);
      velocity = envelope * (v0 * (t * omega0 - 1) + t * x0 * omega0 * omega0);
    }
    if (
      Math.abs(to - position) <= (options?.restDisplacement ?? SHEET_MORPH_REST_DISPLACEMENT) &&
      Math.abs(velocity) <= (options?.restSpeed ?? SHEET_MORPH_REST_SPEED)
    ) {
      return t * 1000;
    }
  }
  return Number.POSITIVE_INFINITY;
}

/** Damping ratio of a spring token (overshoot voice guard). */
export function springZeta(spring: SpringTokens): number {
  const mass = Math.max(0.01, finite(spring.mass, 1));
  const stiffness = Math.max(1, finite(spring.stiffness, 1));
  return finite(spring.damping) / (2 * Math.sqrt(stiffness * mass));
}

/**
 * Initial progress velocity for the return-to-origin spring:
 * the finger's downward velocity (dp/ms) over the vertical
 * travel back to the origin center, as progress/second, always
 * closing (<= 0) and bounded so a hard flick accelerates the
 * return without teleporting it. vy 0 (veil/Back/×) starts from
 * rest; the spring itself carries the ~340ms close.
 */
export function morphReturnVelocity(options: { vy: number; travelDp: number }): number {
  const travel = Math.max(120, Math.abs(finite(options.travelDp)));
  const velocity = (-Math.max(0, finite(options.vy)) * 1000) / travel;
  return velocity === 0 ? 0 : clamp(velocity, -6, 0);
}

/**
 * Rest thresholds for the dragY spring that rides the morph
 * return (displayed offset in dp, springing home to 0 with the
 * finger's velocity). The old fixed 0.5dp / 5dp-per-second pair
 * was far stricter than the 2% settle definition the progress
 * spring uses: simulating the full drag-close parallel, dragY
 * finished at 416-650ms while progress finished at ~300-390ms,
 * and since notifyExited waits for the whole parallel, the
 * invisible veil kept blocking touches ~100-290ms after the
 * sheet had visually returned to its origin.
 *
 * Proportional instead, on the same 2% criterion: thresholds
 * scale with the spring's effective excursion amplitude
 * hypot(dy, vy/omega) — the initial offset plus the extra
 * travel the flick's velocity buys before the spring turns it
 * around. Scaling with dy alone is not enough: a hard flick
 * from a short drag (dy 40, vy 2-3) excursions far past dy and
 * a dy-only pair still finishes past 500ms. With amplitude
 * scaling the ODE is scale-invariant, so the finish time holds
 * for any flick strength; the floors (1dp, 5dp/s) keep a
 * near-rest close from snapping more than a hair. The residual
 * snap is at most 2% of the excursion, at a moment when
 * progress is already ~0 and the shell is transparent.
 */
export function morphDragRestThresholds(options: {
  /** Displayed drag offset at release, dp (dragY stopAnimation value). */
  dy: number;
  /** Finger velocity at release, dp/ms (PanResponder). */
  vy: number;
  spring: SpringTokens;
}): { displacement: number; speed: number } {
  const mass = Math.max(0.01, finite(options.spring.mass, 1));
  const stiffness = Math.max(1, finite(options.spring.stiffness, 1));
  const omega = Math.sqrt(stiffness / mass);
  const amplitude = Math.hypot(finite(options.dy), (finite(options.vy) * 1000) / omega);
  return {
    displacement: Math.max(1, SHEET_MORPH_REST_DISPLACEMENT * amplitude),
    speed: Math.max(5, SHEET_MORPH_REST_SPEED * amplitude),
  };
}

/**
 * When a morph drag-close actually unblocks the screen:
 * glass-sheet runs progress, dragY and the veil timing in one
 * Animated.parallel and notifyExited waits for all of them, so
 * the finish is the MAX of the three — simulating progress
 * alone (the old band test) hid dragY finishing far outside
 * the 300-420ms band. Progress starts settled (1, the worst
 * case; a grab mid-entrance returns from less) with the
 * gesture velocity morphReturnVelocity feeds it; dragY starts
 * at the displayed offset with the finger's raw velocity and
 * the proportional rest thresholds above.
 */
export function morphDragCloseFinishMs(
  spring: SpringTokens,
  options: { dy: number; vy: number; travelDp: number },
): number {
  const progressMs = morphSpringFinishMs(spring, {
    from: 1,
    to: 0,
    velocity: morphReturnVelocity({ vy: options.vy, travelDp: options.travelDp }),
  });
  const dragRest = morphDragRestThresholds({ dy: options.dy, vy: options.vy, spring });
  const dragMs = morphSpringFinishMs(spring, {
    from: finite(options.dy),
    to: 0,
    velocity: finite(options.vy) * 1000,
    restDisplacement: dragRest.displacement,
    restSpeed: dragRest.speed,
  });
  return Math.max(progressMs, dragMs, SHEET_MORPH_VEIL_EXIT_MS);
}

/**
 * Island dematerialize at sheet presence p (0 = no sheet, 1 =
 * sheet open): fade + slight shrink + sink under the veil, so
 * the island never competes with the open sheet (the Responder
 * button above the island stays materialized). Reduced motion
 * is the pilot crossfade: opacity only, no scale, no sink.
 */
export function islandDematerialize(
  presence: number,
  reducedMotion: boolean,
): { opacity: number; scale: number; translateY: number } {
  const p = clamp(finite(presence), 0, 1);
  if (reducedMotion) return { opacity: 1 - p, scale: 1, translateY: 0 };
  return {
    opacity: 1 - p,
    scale: 1 - (1 - ISLAND_DEMATERIALIZE_SCALE) * p,
    translateY: ISLAND_DEMATERIALIZE_SINK_DP * p,
  };
}

/**
 * "Barato no gesto": the cheap material (tint/blur-only, no live
 * refraction capture) covers every moving state — morphing in,
 * dragging, returning, closing — and refraction turns on only
 * once the sheet has settled open. Settled is the only state
 * that may pay for the lens.
 *
 * Fix C (CEFET-RJ expanded sheet, Gabriel's video): scrolling
 * INSIDE a settled expanded sheet is also a gesture. The native
 * capture reads the whole window root, so a live lens over a
 * scrolling sheet recaptures against moving content and the
 * island/sheet flicker; the material stays cheap while the
 * internal scroll moves and refraction returns only once the
 * sheet is settled AND the scroll has stopped (quiet window
 * below, so momentum tail does not relight the lens mid-fling).
 */
export function sheetCheapMaterialActive(options: {
  settled: boolean;
  dragging: boolean;
  /** Internal scroll of an expanded sheet is moving (fix C). */
  internalScrolling?: boolean;
}): boolean {
  return !options.settled || options.dragging || options.internalScrolling === true;
}

/**
 * Quiet window after the last internal-scroll activity before
 * the expanded sheet may refract again (fix C). Long enough to
 * cover the momentum tail between offset updates, short enough
 * that the lens relights promptly once the list truly stops.
 */
export const SHEET_INTERNAL_SCROLL_QUIET_MS = 180;

/** True while internal-scroll activity is inside the quiet window. */
export function sheetInternalScrollActive(options: {
  lastActivityAtMs: number;
  nowMs: number;
  quietMs?: number;
}): boolean {
  const quietMs = options.quietMs ?? SHEET_INTERNAL_SCROLL_QUIET_MS;
  return finite(options.nowMs) - finite(options.lastActivityAtMs) < quietMs;
}

/**
 * Expanded sheet (sketch 06): taller than 72% of the window.
 * Measured height is authoritative; a declared caller height
 * (the filter sheet's 94%) counts before first layout, so the
 * lens-budget hold (fix B) is already in place on the first
 * painted frame instead of after measurement.
 */
export const SHEET_EXPANDED_FRACTION = 0.72;

/**
 * Layout of the morph content wrapper (Gabriel's device video,
 * 2027-01-01: the past-exam details sheet settled as a ~65dp
 * sliver at the bottom, content cut off below the screen).
 *
 * The wrapper exists only to fade content in late during the
 * morph. With a declared caller height (the question-bank
 * filter sheet's 94%) it must fill the shell — flex: 1 — so an
 * internal ScrollView stays bounded. In an auto-height sheet
 * (past-exam details declares no height) flex: 1 implies
 * flexBasis: 0 in Yoga, so the wrapper contributes ZERO to the
 * shell's intrinsic height: the sheet measures padding +
 * grabber + gap only and the content overflows below the
 * window. Auto-height therefore gets flexShrink: 1 with no
 * flexBasis: content counts toward intrinsic height, and the
 * wrapper can still shrink under the shell's maxHeight cap.
 * Jest does not run Yoga, so this decision is pinned here and
 * by component tests over both origin call-site shapes.
 */
export function sheetMorphContentLayout(declaredHeight: unknown): {
  flex?: 1;
  flexShrink?: 1;
  minHeight: 0;
} {
  const declared =
    (typeof declaredHeight === "number" && declaredHeight > 0) ||
    (typeof declaredHeight === "string" &&
      declaredHeight.trim() !== "" &&
      declaredHeight.trim() !== "auto");
  return declared ? { flex: 1, minHeight: 0 } : { flexShrink: 1, minHeight: 0 };
}

export function sheetExpandedActive(options: {
  sheetHeight: number;
  windowHeight: number;
  /** Caller style height: dp number or percent string ("94%"). */
  declaredHeight?: unknown;
}): boolean {
  const windowHeight = finite(options.windowHeight);
  if (windowHeight > 0 && finite(options.sheetHeight) / windowHeight > SHEET_EXPANDED_FRACTION) {
    return true;
  }
  const declared = options.declaredHeight;
  if (typeof declared === "number") {
    return windowHeight > 0 && declared / windowHeight > SHEET_EXPANDED_FRACTION;
  }
  if (typeof declared === "string" && declared.trim().endsWith("%")) {
    const percent = Number.parseFloat(declared);
    return Number.isFinite(percent) && percent / 100 > SHEET_EXPANDED_FRACTION;
  }
  return false;
}
