/**
 * Pre-APK Slice 3 (M7) — pure keyboard geometry decisions.
 *
 * Android runs with `adjustResize` (see AndroidManifest), so the
 * window — and with it every absolutely-positioned bottom surface
 * (island tab bar, FAB, return pill) — shrinks/moves up above the
 * keyboard instead of being covered by it. Left alone, those
 * surfaces land ON TOP of the focused field and its bottom actions
 * (essay, annotation, search, edits, photo transcription,
 * settings). The policy here: while the keyboard is open, floating
 * bottom actions hide (they return on dismiss), and the focused
 * field is scrolled fully into the visible viewport with margin.
 * Samsung Keyboard and Gboard both report through the same RN
 * Keyboard events; font scale 1.3 only makes fields taller, which
 * the scroll math already accounts for via measured heights.
 */

/** Keyboard heights below this are a closing/animating artifact. */
export const KEYBOARD_OPEN_THRESHOLD_PX = 80;

export function isKeyboardOpen(height: number): boolean {
  return Number.isFinite(height) && height >= KEYBOARD_OPEN_THRESHOLD_PX;
}

/** Floating bottom actions (island/FAB/pill) hide while typing. */
export function shouldHideFloatingActions(keyboardHeight: number): boolean {
  return isKeyboardOpen(keyboardHeight);
}

export interface FocusedFieldScrollInput {
  /** Field top in scroll-content coordinates. */
  fieldY: number;
  fieldHeight: number;
  /** Current scroll offset. */
  scrollY: number;
  /** Visible scroll viewport height (already shrunk by adjustResize). */
  viewportHeight: number;
  contentHeight: number;
  /** Breathing room kept below/above the field. */
  margin?: number;
}

/**
 * Scroll offset that makes the focused field fully visible, or null
 * when it already is (no jump). A field taller than the viewport
 * (multiline essay at font 1.3) aligns its top with margin so the
 * writing start/caret area is visible instead of its bottom.
 */
export function focusedFieldScrollY(input: FocusedFieldScrollInput): number | null {
  const margin = input.margin ?? 24;
  const viewport = Math.max(0, input.viewportHeight);
  if (viewport === 0) return null;
  const maxScroll = Math.max(0, input.contentHeight - viewport);
  const visibleTop = input.scrollY;
  const visibleBottom = input.scrollY + viewport;
  const fieldBottom = input.fieldY + input.fieldHeight;
  let target: number | null = null;
  if (input.fieldHeight + margin * 2 >= viewport) {
    // Taller than the viewport: show the top of the field.
    target = input.fieldY - margin;
  } else if (fieldBottom + margin > visibleBottom) {
    target = fieldBottom + margin - viewport;
  } else if (input.fieldY - margin < visibleTop) {
    target = input.fieldY - margin;
  }
  if (target === null) return null;
  const clamped = Math.min(maxScroll, Math.max(0, target));
  return Math.abs(clamped - input.scrollY) < 1 ? null : clamped;
}
