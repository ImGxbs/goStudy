/**
 * Real card-stack physics for flashcards (Gabriel, 2026-12-22:
 * "animação de um card passando pro outro, como se fosse realmente
 * uma pilha de cartas"). Pure logic so the gesture decisions and
 * stack geometry are unit-tested; the component only wires these
 * numbers into native-driver Animated transforms (sampled at the
 * display refresh rate — 60/90/120/144Hz, identical feel).
 *
 * Deck semantics, same directions the app already used:
 * - drag/swipe left past the threshold (or flick) throws the top
 *   card off and the next card rises from the stack;
 * - drag/swipe right brings the previous card back onto the stack;
 * - below the threshold the card springs back to rest.
 */
import type { FlashcardGrade } from "@study-platform/core";

/** Drag distance (dp) that commits a throw/return on release. */
export const STACK_THROW_THRESHOLD = 96;
/** Flick velocity (dp/ms, PanResponder vx) that commits early. */
export const STACK_FLICK_VELOCITY = 0.55;
/** Minimum drag before a flick counts (avoids accidental taps). */
export const STACK_FLICK_MIN_DISTANCE = 32;
/** Rotation of the top card per dp dragged, capped (degrees). */
export const STACK_ROTATION_PER_DP = 0.055;
export const STACK_MAX_ROTATION = 14;
/** Vertical follow factor: the card trails the finger loosely. */
export const STACK_VERTICAL_FOLLOW = 0.35;

/**
 * Horizontal travel that takes a centered card completely past
 * either screen edge, including its rotation. The old fixed
 * 0.92 * windowWidth stopped with a visible wedge of the outgoing
 * card still on screen (Gabriel's 2026-12-25 video), which then
 * vanished abruptly when the stack reset.
 */
export function stackThrowDistance(windowWidth: number, cardWidth: number): number {
  return (windowWidth + cardWidth) / 2 + 56;
}

export type StackReleaseAction = "next" | "previous" | "return";

/**
 * Decide what a released drag does. `hasNext`/`hasPrevious` clamp
 * the deck ends: dragging past the last card just springs back.
 */
export function stackReleaseAction(
  dx: number,
  vx: number,
  hasNext: boolean,
  hasPrevious: boolean,
): StackReleaseAction {
  const flickLeft = vx <= -STACK_FLICK_VELOCITY && dx <= -STACK_FLICK_MIN_DISTANCE;
  const flickRight = vx >= STACK_FLICK_VELOCITY && dx >= STACK_FLICK_MIN_DISTANCE;
  if (hasNext && (dx <= -STACK_THROW_THRESHOLD || flickLeft)) return "next";
  if (hasPrevious && (dx >= STACK_THROW_THRESHOLD || flickRight)) return "previous";
  return "return";
}

/** Top-card rotation while dragging: follows the finger, capped. */
export function stackDragRotation(dx: number): number {
  const raw = dx * STACK_ROTATION_PER_DP;
  return Math.min(STACK_MAX_ROTATION, Math.max(-STACK_MAX_ROTATION, raw));
}

/**
 * Grade throws: "again"/"hard" toss the card to the left (it comes
 * back soon), "good"/"easy" toss it to the right (done with it) —
 * either way the next card rises from the stack.
 */
export function gradeThrowDirection(grade: FlashcardGrade): -1 | 1 {
  return grade === "again" || grade === "hard" ? -1 : 1;
}

export interface StackLayer {
  /** 1 = directly under the top card, 2 = under that. */
  depth: number;
  scale: number;
  translateY: number;
  rotateDeg: number;
  opacity: number;
}

/**
 * Resting geometry of the cards peeking behind the top card:
 * each deeper card is a touch smaller, lower, rotated the other
 * way and dimmer, so the pile reads as physical depth.
 */
export function stackLayer(depth: number): StackLayer {
  if (depth <= 1) {
    return { depth: 1, scale: 0.955, translateY: 14, rotateDeg: -2.2, opacity: 0.92 };
  }
  return { depth: 2, scale: 0.915, translateY: 26, rotateDeg: 3.4, opacity: 0.78 };
}

/** How many cards peek behind the top card for a given remainder. */
export function stackPeekCount(remainingAfterTop: number): number {
  return Math.min(2, Math.max(0, remainingAfterTop));
}

/**
 * Progress (0..1) of the card under the top rising into place as
 * the top card is dragged away: it starts rising with the drag and
 * is fully risen once the top card passes the throw threshold.
 */
export function stackRiseProgress(dx: number): number {
  return Math.min(1, Math.abs(dx) / (STACK_THROW_THRESHOLD * 1.6));
}
