/**
 * Pure decisions for dragging the GlassSheet (gaveta) closed —
 * Pilot B1, approved spec in
 * your_files/animacoes-piloto-b/gaveta/relatorio.md. Kept free of
 * React Native imports so every threshold is unit-testable; the
 * component only feeds gesture values in and renders what comes
 * back. Distances are dp, velocities dp/ms (PanResponder units).
 */

/** Handle strip height (touch target); the grabber stays 44x5. */
export const SHEET_HANDLE_HEIGHT_DP = 48;
/** Right corner kept clear of the handle so the × stays a button. */
export const SHEET_CLOSE_CORNER_DP = 72;
/** Downward travel before the drag claims the gesture. */
export const SHEET_DRAG_ACTIVATION_DP = 10;
/** The gesture must be this much more vertical than horizontal. */
export const SHEET_DRAG_AXIS_RATIO = 1.4;
/** Upward drag resistance (the sheet is already full size). */
export const SHEET_UPWARD_RESISTANCE = 0.25;
export const SHEET_UPWARD_CAP_DP = -24;
/** Close past this distance, or 35% of the sheet height if less. */
export const SHEET_CLOSE_DISTANCE_DP = 140;
export const SHEET_CLOSE_HEIGHT_FRACTION = 0.35;
/** Downward flick that closes even from a short drag. */
export const SHEET_FLICK_VELOCITY = 0.55;
export const SHEET_FLICK_MIN_DP = 24;
/** Upward flick: the most recent intent wins, sheet returns. */
export const SHEET_RETURN_FLICK_VELOCITY = -0.4;
/** Veil alpha at rest; lightens to 0 at 60% of the sheet height. */
export const SHEET_VEIL_ALPHA = 0.38;
export const SHEET_VEIL_CLEAR_FRACTION = 0.6;
/** Shell stays fully opaque until this fraction, then fades out. */
export const SHEET_SHELL_FADE_FRACTION = 0.6;
/** Low-end: return timing and exit cap (shorter, never a dry cut). */
export const SHEET_LOW_END_RETURN_MS = 180;
export const SHEET_LOW_END_EXIT_CAP_MS = 160;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);

/**
 * Claim the gesture only for a deliberate downward drag: past the
 * activation distance and clearly more vertical than horizontal,
 * so taps and horizontal gestures are never stolen.
 */
export function shouldActivateSheetDrag(dx: number, dy: number): boolean {
  return dy > SHEET_DRAG_ACTIVATION_DP && dy > SHEET_DRAG_AXIS_RATIO * Math.abs(dx);
}

export type SheetDragZone = "handle" | "body";

/**
 * Which zone a touch starting `offsetFromTopDp` below the sheet's
 * top edge (and `offsetFromRightDp` from its right edge) belongs
 * to. The handle strip drags always — except the × corner, which
 * is body (so its button keeps working; body rules then apply).
 */
export function sheetDragZoneForTouch(options: {
  offsetFromTopDp: number;
  offsetFromRightDp: number;
}): SheetDragZone {
  const inHandle =
    options.offsetFromTopDp >= 0 &&
    options.offsetFromTopDp < SHEET_HANDLE_HEIGHT_DP &&
    options.offsetFromRightDp >= SHEET_CLOSE_CORNER_DP;
  return inHandle ? "handle" : "body";
}

/**
 * The handle always drags. The body drags only when the caller
 * declared no internal scroll (`bodyDraggable`) or registered its
 * scroll offset and that scroll is at the top; scrolled content
 * owns the gesture 100%, no exceptions. Without any registration
 * only the handle drags (safe default for future callers).
 */
export function canSheetDragFromZone(options: {
  zone: SheetDragZone;
  bodyDraggable?: boolean | undefined;
  /** Registered internal scroll offset; null/undefined = none. */
  scrollOffsetY?: number | null;
}): boolean {
  if (options.zone === "handle") return true;
  if (options.bodyDraggable) return true;
  if (options.scrollOffsetY === null || options.scrollOffsetY === undefined) return false;
  return options.scrollOffsetY <= 0;
}

/** Distance that commits the close; protects short sheets. */
export function sheetCloseThresholdDp(sheetHeightDp: number): number {
  if (!Number.isFinite(sheetHeightDp) || sheetHeightDp <= 0) return SHEET_CLOSE_DISTANCE_DP;
  return Math.min(SHEET_CLOSE_DISTANCE_DP, SHEET_CLOSE_HEIGHT_FRACTION * sheetHeightDp);
}

/**
 * Displayed offset for a raw drag: 1:1 downward, elastic
 * resistance upward with a hard cap (never stretches, never
 * reveals background above the sheet).
 */
export function resistedSheetDragOffset(rawDy: number): number {
  const dy = finite(rawDy);
  if (dy >= 0) return dy;
  return Math.max(dy * SHEET_UPWARD_RESISTANCE, SHEET_UPWARD_CAP_DP);
}

/** Inverse of resistedSheetDragOffset (grabbing mid-animation). */
export function rawSheetDragOffset(displayedDy: number): number {
  const dy = finite(displayedDy);
  if (dy >= 0) return dy;
  return Math.max(dy, SHEET_UPWARD_CAP_DP) / SHEET_UPWARD_RESISTANCE;
}

export type SheetReleaseDecision = "close" | "return";

/**
 * Release decision. An upward flick returns even past the
 * distance threshold (most recent intent wins); otherwise close
 * past the threshold or on a downward flick from a real drag.
 */
export function sheetReleaseDecision(options: {
  dy: number;
  vy: number;
  sheetHeightDp: number;
}): SheetReleaseDecision {
  const dy = finite(options.dy);
  const vy = finite(options.vy);
  if (vy <= SHEET_RETURN_FLICK_VELOCITY) return "return";
  if (dy >= sheetCloseThresholdDp(options.sheetHeightDp)) return "close";
  if (vy >= SHEET_FLICK_VELOCITY && dy > SHEET_FLICK_MIN_DP) return "close";
  return "return";
}

/** True when this move crosses the close threshold (haptic tick). */
export function crossedSheetCloseThreshold(options: {
  previousDy: number;
  dy: number;
  sheetHeightDp: number;
}): boolean {
  const threshold = sheetCloseThresholdDp(options.sheetHeightDp);
  return options.previousDy < threshold && options.dy >= threshold;
}

/**
 * Slide-out duration from the current position: fast flicks leave
 * fast with no velocity jump, bounded so it is never a dry cut
 * and never slower than the theme exit + 60ms (low-end: 160ms).
 */
export function sheetCloseDurationMs(options: {
  remainingDp: number;
  vy: number;
  exitMs: number;
  lowEnd?: boolean;
}): number {
  const remaining = Math.max(0, finite(options.remainingDp));
  const speed = Math.max(finite(options.vy), 0.8);
  const cap = options.lowEnd
    ? Math.min(SHEET_LOW_END_EXIT_CAP_MS, options.exitMs + 60)
    : options.exitMs + 60;
  return clamp(remaining / speed, 120, Math.max(120, cap));
}

/** Veil alpha while dragging: 0.38 at rest, clear at 60% height. */
export function sheetVeilAlpha(dy: number, sheetHeightDp: number): number {
  if (!Number.isFinite(sheetHeightDp) || sheetHeightDp <= 0) return SHEET_VEIL_ALPHA;
  const travelled = clamp(finite(dy) / (SHEET_VEIL_CLEAR_FRACTION * sheetHeightDp), 0, 1);
  return SHEET_VEIL_ALPHA * (1 - travelled);
}

/** Veil opacity factor (alpha / rest alpha) for Animated.multiply. */
export function sheetVeilFactor(dy: number, sheetHeightDp: number): number {
  return sheetVeilAlpha(dy, sheetHeightDp) / SHEET_VEIL_ALPHA;
}

/**
 * Shell opacity factor while dragging: fully opaque (content
 * legible) until 60% of the height, then fades to 0 as it exits.
 */
export function sheetShellOpacityFactor(dy: number, sheetHeightDp: number): number {
  if (!Number.isFinite(sheetHeightDp) || sheetHeightDp <= 0) return 1;
  const fadeStart = SHEET_SHELL_FADE_FRACTION * sheetHeightDp;
  if (finite(dy) <= fadeStart) return 1;
  return clamp(1 - (finite(dy) - fadeStart) / (sheetHeightDp - fadeStart), 0, 1);
}
