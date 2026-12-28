/**
 * Pilot D2 — shared keyboard-chrome runtime: ONE Animated progress
 * (0 = island/FAB/pill visible at rest, 1 = hidden behind the
 * keyboard) consumed by every floating bottom surface, so they
 * leave and return on a single clock instead of in separate
 * renders. Module-level like islandHeightAnim: it survives the
 * island unmounting (focus mode) and nothing here unmounts for
 * the keyboard — the native Liquid Glass capture and the Now Bar
 * morph state are preserved across open/close.
 *
 * Triggers (pure decisions in keyboard-chrome-logic.ts): the
 * field's onFocus starts the exit before the keyboard rises
 * (Android has no will event), keyboardDidShow confirms it,
 * keyboardDidHide starts the themed return; iOS willShow/
 * willHide drive it with the event's own duration/easing. A
 * watchdog returns the chrome if focus never brings a keyboard
 * (hardware keyboard), so it is never stuck hidden.
 *
 * Only transform/opacity on the native driver; the glass shell
 * and its content are never touched, and the Responder above the
 * island does not participate (Android: intact above the
 * keyboard, 12dp gap unchanged).
 */
import { useEffect, useSyncExternalStore } from "react";
import { Animated, Easing, Keyboard, type KeyboardEvent } from "react-native";

import { getTheme, type CubicBezier, type MotionTokens } from "@study-platform/theme";

import {
  KEYBOARD_CHROME_INITIAL_STATE,
  KEYBOARD_CHROME_WATCHDOG_MS,
  iosKeyboardDurationMs,
  isKeyboardChromeSettled,
  keyboardChromeOpacityRange,
  nextKeyboardChrome,
  resolveKeyboardChromeMotion,
  type KeyboardChromeEvent,
  type KeyboardChromeState,
} from "./keyboard-chrome-logic";

/** Shared progress: 0 visible at rest, 1 hidden behind keyboard. */
export const keyboardChromeProgress = new Animated.Value(0);

/**
 * Presence for touch/accessibility, separate from the animated
 * progress: "hidden" from the first frame of the exit (nothing
 * invisible is tappable or in the TalkBack tree), "returning"
 * re-enters the accessibility tree as the return starts but stays
 * untappable until settled, "visible" is fully at rest.
 */
export type KeyboardChromePhase = "visible" | "hidden" | "returning";

interface KeyboardChromeConfig {
  themeId: string;
  motion: MotionTokens;
  reducedMotion: boolean;
  lowEnd: boolean;
}

// Defaults cover fields focused before the tabs layout mounts
// (db recovery): no chrome exists there yet, and the watchdog
// returns the progress on its own.
let config: KeyboardChromeConfig = {
  themeId: "initial-dark",
  motion: getTheme("initial-dark").motion,
  reducedMotion: false,
  lowEnd: false,
};
let state: KeyboardChromeState = KEYBOARD_CHROME_INITIAL_STATE;
let phase: KeyboardChromePhase = "visible";
let watchdog: ReturnType<typeof setTimeout> | null = null;
let listenersInstalled = false;
const phaseListeners = new Set<() => void>();

function setPhase(next: KeyboardChromePhase): void {
  if (phase === next) return;
  phase = next;
  phaseListeners.forEach((listener) => listener());
}

// Touch comes back as soon as the return settles (progress
// <= 0.02), without waiting for the spring's rest thresholds.
keyboardChromeProgress.addListener(({ value }) => {
  if (phase === "returning" && isKeyboardChromeSettled(value)) {
    setPhase("visible");
  }
});

function bezier(curve: CubicBezier) {
  return Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
}

/** iOS keyboard easing names -> RN easing (theme curve otherwise). */
function iosEasing(easing: KeyboardEvent["easing"], fallback: CubicBezier) {
  switch (easing) {
    case "easeIn":
      return Easing.in(Easing.ease);
    case "easeOut":
      return Easing.out(Easing.ease);
    case "easeInEaseOut":
      return Easing.inOut(Easing.ease);
    case "linear":
      return Easing.linear;
    default:
      // "keyboard" and anything unknown: the theme voice.
      return bezier(fallback);
  }
}

function animate(action: "hide" | "return", iosEvent?: KeyboardEvent): void {
  const spec = resolveKeyboardChromeMotion(config.themeId, config.motion, config);
  // Starting a new animation on the same value stops the running
  // one and retargets from the current progress — reopening
  // mid-return reverses in place, never queues.
  if (action === "hide") {
    setPhase("hidden");
    Animated.timing(keyboardChromeProgress, {
      toValue: 1,
      duration: iosEvent
        ? iosKeyboardDurationMs(iosEvent.duration, spec.exit.durationMs)
        : spec.exit.durationMs,
      easing: iosEvent ? iosEasing(iosEvent.easing, spec.exit.curve) : bezier(spec.exit.curve),
      useNativeDriver: true,
    }).start();
    return;
  }
  setPhase("returning");
  const onSettled = ({ finished }: { finished: boolean }) => {
    if (finished && state.target === 0) setPhase("visible");
  };
  if (iosEvent) {
    // iOS: accompany the keyboard's own descent.
    const curve =
      spec.return.kind === "timing" ? spec.return.curve : config.motion.curve.decelerate;
    Animated.timing(keyboardChromeProgress, {
      toValue: 0,
      duration: iosKeyboardDurationMs(
        iosEvent.duration,
        spec.return.kind === "timing" ? spec.return.durationMs : 300,
      ),
      easing: iosEasing(iosEvent.easing, curve),
      useNativeDriver: true,
    }).start(onSettled);
  } else if (spec.return.kind === "spring") {
    Animated.spring(keyboardChromeProgress, {
      toValue: 0,
      ...spec.return.spring,
      useNativeDriver: true,
    }).start(onSettled);
  } else {
    Animated.timing(keyboardChromeProgress, {
      toValue: 0,
      duration: spec.return.durationMs,
      easing: bezier(spec.return.curve),
      useNativeDriver: true,
    }).start(onSettled);
  }
}

function handle(event: KeyboardChromeEvent, iosEvent?: KeyboardEvent): void {
  const decision = nextKeyboardChrome(state, event);
  state = decision.state;
  if (decision.watchdog === "arm") {
    if (watchdog !== null) clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      watchdog = null;
      handle({ type: "watchdog" });
    }, KEYBOARD_CHROME_WATCHDOG_MS);
  } else if (decision.watchdog === "clear" && watchdog !== null) {
    clearTimeout(watchdog);
    watchdog = null;
  }
  if (decision.action !== "none") {
    animate(decision.action, iosEvent);
  }
}

function ensureKeyboardListeners(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;
  Keyboard.addListener("keyboardWillShow", (event) => handle({ type: "willShow" }, event));
  Keyboard.addListener("keyboardDidShow", (event) =>
    handle({ type: "didShow", height: event.endCoordinates?.height ?? 0 }),
  );
  Keyboard.addListener("keyboardWillHide", (event) => handle({ type: "willHide" }, event));
  Keyboard.addListener("keyboardDidHide", () => handle({ type: "didHide" }));
}

/**
 * A field gained focus: start the exit now, before the keyboard
 * rises over the chrome. Idempotent while the keyboard is open
 * (switching fields is a no-op); the watchdog covers focus that
 * never brings a soft keyboard.
 */
export function notifyKeyboardChromeFocus(): void {
  ensureKeyboardListeners();
  handle({ type: "focus" });
}

/**
 * Mounted once by the tabs layout (island owner), which already
 * resolves theme/reduced/low-end: keeps the shared runtime voiced
 * by the current theme. The listeners themselves install once and
 * live for the app session, like the progress value.
 */
export function useKeyboardChromeController(next: KeyboardChromeConfig): void {
  const { themeId, motion, reducedMotion, lowEnd } = next;
  useEffect(() => {
    config = { themeId, motion, reducedMotion, lowEnd };
    ensureKeyboardListeners();
  }, [themeId, motion, reducedMotion, lowEnd]);
}

/** Presence phase for pointerEvents/accessibility (see above). */
export function useKeyboardChromePhase(): KeyboardChromePhase {
  return useSyncExternalStore(
    (onStoreChange) => {
      phaseListeners.add(onStoreChange);
      return () => {
        phaseListeners.delete(onStoreChange);
      };
    },
    () => phase,
    () => phase,
  );
}

export interface KeyboardChromeStyle {
  opacity: Animated.AnimatedInterpolation<number>;
  transform: { translateY: Animated.AnimatedInterpolation<number> }[];
}

/**
 * Wrapper style for one floating surface. Only translateY +
 * opacity, native driver; rest geometry is untouched. The island
 * passes delay 0 (its spring return may overshoot slightly above
 * rest — extrapolation extends below 0); FAB/pill pass the 0.08
 * lag with the left side clamped, so they follow the island out
 * and the same lag inverts the reading order on the way back.
 * Reduced motion passes travelDp 0 and fades in place.
 */
export function keyboardChromeStyle(options: {
  travelDp: number;
  delayFraction: number;
  reducedMotion: boolean;
}): KeyboardChromeStyle {
  const opacityRange = keyboardChromeOpacityRange(options.reducedMotion);
  return {
    opacity: keyboardChromeProgress.interpolate({
      inputRange: [opacityRange[0], opacityRange[1]],
      outputRange: [1, 0],
      extrapolate: "clamp",
    }),
    transform: [
      {
        translateY: keyboardChromeProgress.interpolate({
          inputRange: [options.delayFraction, 1],
          outputRange: [0, options.travelDp],
          extrapolateLeft: options.delayFraction > 0 ? "clamp" : "extend",
          extrapolateRight: "clamp",
        }),
      },
    ],
  };
}
