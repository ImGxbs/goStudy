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
// True from the first acquire until the exit animation actually
// lands at 0 — i.e. while presence is (or is becoming) > 0. The
// open count flips the moment closing starts, but the animated
// value is still > 0 through the whole return; consumers that
// must not outlive the sheet (the One UI depth clip, QA B1) or
// must not vanish mid-return key off this instead.
let presenceActive = false;
let currentAnimation: Animated.CompositeAnimation | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function animateTo(target: 0 | 1, durationMs: number, curve: CubicBezier) {
  currentAnimation?.stop();
  if (target === 1 && !presenceActive) {
    presenceActive = true;
    notify();
  }
  const animation = Animated.timing(sheetPresenceAnim, {
    toValue: target,
    duration: Math.max(0, durationMs),
    easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
    useNativeDriver: true,
  });
  currentAnimation = animation;
  animation.start(({ finished }) => {
    if (!finished || currentAnimation !== animation) return;
    currentAnimation = null;
    if (target === 0 && presenceActive) {
      presenceActive = false;
      notify();
    }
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

/**
 * True while sheet presence is > 0, including the closing return
 * after the last release (useSheetPresenceOpen already reads
 * false then). The One UI depth layer rounds/clips only while
 * this holds, so no sheet means square, unclipped content — no
 * permanent dark corners over a light theme (QA B1) — and the
 * corners survive until the receded layer is back at scale 1.
 */
export function useSheetPresenceActive(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
    () => presenceActive,
    () => presenceActive,
  );
}
