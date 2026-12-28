/**
 * Pilot D2 — keyboard x floating chrome (island/FAB/return pill):
 * pure motion/geometry/state decisions, kept free of React Native
 * imports so they are unit-testable like the other *-logic modules.
 * The runtime (keyboard-chrome.ts) owns the shared Animated
 * progress (0 = visible at rest, 1 = hidden behind the keyboard)
 * and the Keyboard listeners; this module only resolves how each
 * theme leaves/returns and what each keyboard event means.
 *
 * Inviolable geometry (Gabriel): the approved island format never
 * changes — same width, margin, capsule and rest position in every
 * theme. Only translateY + opacity animate on the way out/in (no
 * scale, which would deform the capsule), nothing unmounts (the
 * native Liquid Glass capture is never torn down per keyboard),
 * and the Responder above the island is untouched (Android: it
 * keeps riding above the keyboard with its 12dp gap).
 *
 * Android via plain RN has no "will" event and no keyboard
 * progress, so the exit is triggered by the field's onFocus —
 * which fires before the keyboard rises — and keyboardDidShow
 * only confirms it. The return can only start at keyboardDidHide
 * (keyboard already down); the theme spring/timing removes the
 * pop, but there is a brief empty base while the keyboard descends.
 * iOS does emit willShow/willHide with duration/easing, and those
 * drive the same progress there. No native insets, no new
 * dependency (Gabriel's decision: pure JS, Expo Go + APK alike).
 *
 * Reduced motion and low-end are SEPARATE constraints: reduced
 * (accessibility preference) is an 80ms fade in place both ways,
 * no travel, no spring; a weak phone keeps the travel (transform/
 * opacity on the native driver is cheap) in short timing without
 * spring — never a dry cut. Reduced wins over low-end.
 */
import type { CubicBezier, MotionTokens, SpringTokens } from "@study-platform/theme";

import { classifyThemeFamily, type ThemeFamily } from "../theme-transition-logic";
import { isKeyboardOpen } from "./keyboard-logic";

/** Focus without a confirming DidShow returns the chrome after this. */
export const KEYBOARD_CHROME_WATCHDOG_MS = 700;
/** FAB/pill exit travel: base 100 + insets.bottom, height >= 52. */
export const KEYBOARD_CHROME_FAB_TRAVEL_DP = 128;
/** FAB/pill follow the island with this progress lag (island first). */
export const KEYBOARD_CHROME_FAB_DELAY = 0.08;
/** Opacity 1 -> 0 across this progress window (floating keyboards). */
export const KEYBOARD_CHROME_OPACITY_RANGE: readonly [number, number] = [0.15, 0.75];
/** Touch re-enables once the return has settled to this progress. */
export const KEYBOARD_CHROME_SETTLE_PROGRESS = 0.02;
/** Weak phone: short timing, no spring, never a dry cut. */
export const KEYBOARD_CHROME_LOW_END_EXIT_MS = 160;
export const KEYBOARD_CHROME_LOW_END_RETURN_MS = 200;

type CurveName = keyof MotionTokens["curve"];

interface FamilyVoice {
  exitMs: number;
  exitCurve: CurveName;
  /** Return voice: theme spring, or timing on the theme curve. */
  returnSpring: "gentle" | "sheetReturn" | null;
  returnMs: number;
  returnCurve: CurveName;
}

/**
 * Per-theme voice (pilot D2 table). Exit is always faster than the
 * return (house pattern: accelerate out, decelerate/spring in).
 * Durations are the pilot's; curves/springs are the existing theme
 * tokens (Liquid Glass exit = its sheet.exitMs 180, Material exit
 * = its sheet.exitMs 200, Minimalist exit = sheet.exitMs 160).
 */
const FAMILY_VOICE: Record<ThemeFamily, FamilyVoice> = {
  // goStudy print: gentle spring (damping 24, stiffness 260,
  // zeta ~0.74) — slight overshoot, settles in ~300ms.
  gostudy: {
    exitMs: 200,
    exitCurve: "accelerate",
    returnSpring: "gentle",
    returnMs: 300,
    returnCurve: "oneUi",
  },
  // One UI: Samsung depth, no overshoot — timing on the One UI path.
  "one-ui": {
    exitMs: 200,
    exitCurve: "accelerate",
    returnSpring: null,
    returnMs: 300,
    returnCurve: "oneUi",
  },
  // Liquid Glass: the drawer return spring (28/300, zeta ~0.81,
  // calm, no bounce). Glass stays only on the floating functional
  // layer that already has it; no glass is added to content.
  "liquid-glass": {
    exitMs: 180,
    exitCurve: "accelerate",
    returnSpring: "sheetReturn",
    returnMs: 300,
    returnCurve: "sheet",
  },
  // Material 3 Expressive: gentle = spatialDefault (31.19/380,
  // zeta 0.80); exit is emphasized-accelerate (curve.accelerate).
  material: {
    exitMs: 200,
    exitCurve: "accelerate",
    returnSpring: "gentle",
    returnMs: 300,
    returnCurve: "sheet",
  },
  // Minimalist: flat stays flat — standard curve both ways, no
  // overshoot; same travel distance, contained rhythm.
  minimalist: {
    exitMs: 160,
    exitCurve: "standard",
    returnSpring: null,
    returnMs: 220,
    returnCurve: "standard",
  },
};

export type KeyboardChromeReturn =
  | { kind: "spring"; spring: SpringTokens }
  | { kind: "timing"; durationMs: number; curve: CubicBezier };

export interface KeyboardChromeMotion {
  family: ThemeFamily;
  variant: "normal" | "reduced" | "low-end";
  /** False only under reduced motion: fade in place, zero travel. */
  travel: boolean;
  exit: { durationMs: number; curve: CubicBezier };
  return: KeyboardChromeReturn;
}

/**
 * Resolve the exit/return motion for a theme. `motion` must be the
 * theme's own tokens so curve/spring values stay owned by
 * packages/theme (no new token). Reduced wins over low-end.
 */
export function resolveKeyboardChromeMotion(
  themeId: string,
  motion: MotionTokens,
  options: { reducedMotion: boolean; lowEnd: boolean },
): KeyboardChromeMotion {
  const family = classifyThemeFamily(themeId);
  const voice = FAMILY_VOICE[family];
  if (options.reducedMotion) {
    // sheet.reducedMs is 80 in every theme (house reduced ceiling).
    const fade = { durationMs: motion.sheet.reducedMs, curve: motion.curve.standard };
    return {
      family,
      variant: "reduced",
      travel: false,
      exit: fade,
      return: { kind: "timing", ...fade },
    };
  }
  if (options.lowEnd) {
    return {
      family,
      variant: "low-end",
      travel: true,
      exit: { durationMs: KEYBOARD_CHROME_LOW_END_EXIT_MS, curve: motion.curve[voice.exitCurve] },
      return: {
        kind: "timing",
        durationMs: KEYBOARD_CHROME_LOW_END_RETURN_MS,
        curve: motion.curve[voice.returnCurve],
      },
    };
  }
  return {
    family,
    variant: "normal",
    travel: true,
    exit: { durationMs: voice.exitMs, curve: motion.curve[voice.exitCurve] },
    return:
      voice.returnSpring === null
        ? { kind: "timing", durationMs: voice.returnMs, curve: motion.curve[voice.returnCurve] }
        : {
            kind: "spring",
            spring:
              voice.returnSpring === "gentle" ? motion.spring.gentle : motion.sheet.returnSpring,
          },
  };
}

/**
 * Island exit travel: its measured height + its bottom offset +
 * 16dp, so it ends fully behind the keyboard in the shrunk window
 * without changing its rest position. Non-finite inputs read as 0
 * (the opacity window still hides it if geometry ever surprises).
 */
export function islandKeyboardTravelDp(islandHeight: number, islandBottom: number): number {
  const height = Number.isFinite(islandHeight) ? Math.max(0, islandHeight) : 0;
  const bottom = Number.isFinite(islandBottom) ? Math.max(0, islandBottom) : 0;
  return height + bottom + 16;
}

/**
 * Opacity window over the shared progress. Normal/low-end fade
 * across 0.15-0.75 so nothing sits half-visible over content with
 * a floating/split keyboard; reduced fades across the whole 80ms.
 */
export function keyboardChromeOpacityRange(reducedMotion: boolean): readonly [number, number] {
  return reducedMotion ? [0, 1] : KEYBOARD_CHROME_OPACITY_RANGE;
}

/** Return has settled enough for touch to come back. */
export function isKeyboardChromeSettled(progress: number): boolean {
  return Number.isFinite(progress) && progress <= KEYBOARD_CHROME_SETTLE_PROGRESS;
}

/**
 * iOS willShow/willHide carry the keyboard's own duration; use it
 * when sane, else the theme duration. Android never sends these.
 */
export function iosKeyboardDurationMs(duration: number | undefined, fallbackMs: number): number {
  return duration !== undefined && Number.isFinite(duration) && duration > 0
    ? duration
    : fallbackMs;
}

export type KeyboardChromeEvent =
  | { type: "focus" }
  | { type: "willShow" }
  | { type: "didShow"; height: number }
  | { type: "willHide" }
  | { type: "didHide" }
  | { type: "watchdog" };

export interface KeyboardChromeState {
  /** Where the progress is headed: 0 visible, 1 hidden. */
  target: 0 | 1;
  /** A real keyboard is confirmed on screen (DidShow/WillShow). */
  confirmed: boolean;
}

export const KEYBOARD_CHROME_INITIAL_STATE: KeyboardChromeState = {
  target: 0,
  confirmed: false,
};

export interface KeyboardChromeDecision {
  state: KeyboardChromeState;
  action: "hide" | "return" | "none";
  /** (Re)arm from now, clear, or leave the pending watchdog alone. */
  watchdog: "arm" | "clear" | "keep";
}

/**
 * One state machine for every trigger, so island/FAB/pill share a
 * single clock and every path is idempotent/interruptible:
 * - focus starts the exit before the keyboard rises (Android) and
 *   arms the watchdog in case no keyboard ever comes (hardware
 *   keyboard, focus without soft input);
 * - DidShow/WillShow confirm (idempotent retarget — covers the
 *   raw TextInput in db recovery and slow keyboards);
 * - switching fields with the keyboard open is a no-op;
 * - DidHide returns (Android); WillHide returns with the keyboard
 *   (iOS) and the later DidHide is a no-op;
 * - reopening mid-return reverses from the current progress.
 */
export function nextKeyboardChrome(
  state: KeyboardChromeState,
  event: KeyboardChromeEvent,
): KeyboardChromeDecision {
  switch (event.type) {
    case "focus": {
      if (state.target === 1) {
        // Already out (or leaving): only re-arm while unconfirmed,
        // so the watchdog measures from the latest focus.
        return { state, action: "none", watchdog: state.confirmed ? "clear" : "arm" };
      }
      return {
        state: { target: 1, confirmed: state.confirmed },
        action: "hide",
        watchdog: state.confirmed ? "clear" : "arm",
      };
    }
    case "willShow":
      return {
        state: { target: 1, confirmed: true },
        action: state.target === 1 ? "none" : "hide",
        watchdog: "clear",
      };
    case "didShow": {
      // Below the 80dp threshold is a closing/animating artifact
      // (keyboard-logic); it neither confirms nor cancels.
      if (!isKeyboardOpen(event.height)) {
        return { state, action: "none", watchdog: "keep" };
      }
      return {
        state: { target: 1, confirmed: true },
        action: state.target === 1 ? "none" : "hide",
        watchdog: "clear",
      };
    }
    case "willHide":
    case "didHide":
      return {
        state: { target: 0, confirmed: false },
        action: state.target === 1 ? "return" : "none",
        watchdog: "clear",
      };
    case "watchdog":
      if (state.target === 1 && !state.confirmed) {
        return { state: { target: 0, confirmed: false }, action: "return", watchdog: "clear" };
      }
      return { state, action: "none", watchdog: "clear" };
  }
}
