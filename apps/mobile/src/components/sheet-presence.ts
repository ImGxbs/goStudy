/**
 * Pilot P3 sheet presence: one shared Animated progress (0 = no
 * sheet, 1 = a sheet is open) consumed by the island so it
 * dematerializes under the veil — the open sheet is the only
 * glass (no glass-on-glass, and the island's lens leaves the
 * budget while it is gone). Module-level like islandHeightAnim
 * and keyboardChromeProgress: it survives the island unmounting
 * (keyboard/focus mode) and nothing remounts for a sheet.
 *
 * GlassSheet acquires presence while visible and releases it the
 * moment closing starts (visible flips false / unmount), so the
 * island rematerializes DURING the sheet's return, not after it.
 * Stacked sheets count: presence only leaves when the last one
 * releases. Interruptible: a release mid-entrance reverses from
 * the current value on the exit clock, never completes first.
 */
import { useSyncExternalStore } from "react";
import { Animated, Easing } from "react-native";

import type { CubicBezier } from "@study-platform/theme";

/** 0 = no sheet open (island materialized), 1 = sheet open. */
export const sheetPresenceAnim = new Animated.Value(0);

export interface SheetPresenceTiming {
  enterMs: number;
  exitMs: number;
  enterCurve: CubicBezier;
  exitCurve: CubicBezier;
}

let openCount = 0;
let currentAnimation: Animated.CompositeAnimation | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function animateTo(target: 0 | 1, durationMs: number, curve: CubicBezier) {
  currentAnimation?.stop();
  const animation = Animated.timing(sheetPresenceAnim, {
    toValue: target,
    duration: Math.max(0, durationMs),
    easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
    useNativeDriver: true,
  });
  currentAnimation = animation;
  animation.start(({ finished }) => {
    if (finished && currentAnimation === animation) currentAnimation = null;
  });
}

/**
 * Acquire sheet presence; returns the release function. The
 * first acquire drives the island out on the sheet's enter
 * clock; the last release brings it back on the exit clock.
 * Release is idempotent.
 */
export function acquireSheetPresence(timing: SheetPresenceTiming): () => void {
  openCount += 1;
  if (openCount === 1) {
    animateTo(1, timing.enterMs, timing.enterCurve);
    notify();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openCount = Math.max(0, openCount - 1);
    if (openCount === 0) {
      animateTo(0, timing.exitMs, timing.exitCurve);
      notify();
    }
  };
}

/** True while any sheet is open (touch/a11y/material decisions). */
export function useSheetPresenceOpen(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
    () => openCount > 0,
    () => openCount > 0,
  );
}
