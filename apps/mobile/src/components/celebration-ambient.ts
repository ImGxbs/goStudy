/**
 * Pilot P6 ambient response: one shared Animated pulse (0 =
 * calm, 1 = warm response) consumed by AmbientBackground in
 * glass-surface.tsx, which overlays a contained warm-gold layer
 * over the Liquid Glass ambient while it runs. Module-level
 * like sheetPresenceAnim: the hero triggers it, the background
 * (a sibling layer, never a parent of the hero) reads it, and
 * nothing remounts.
 *
 * The pulse rises, holds briefly and calms inside the ~1.2s
 * celebration core — it never loops and never stays lit. Skip /
 * unmount settles it back to calm quickly. Reduced motion and
 * low-end never trigger it (the hero resolves that; the ambient
 * layer is off on low-end anyway).
 */
import { useSyncExternalStore } from "react";
import { Animated, Easing } from "react-native";

/** 0 = ambient calm, 1 = warm response at full strength. */
export const celebrationAmbientAnim = new Animated.Value(0);

let currentAnimation: Animated.CompositeAnimation | null = null;

// QA 2027-01-01: the warm layer mounts only while the pulse
// runs — at rest it must not add a permanent gradient layer
// over the P4 ambient crossfade budget.
let active = false;
const listeners = new Set<() => void>();
function setActive(next: boolean) {
  if (active === next) return;
  active = next;
  listeners.forEach((listener) => listener());
}
export function useCelebrationAmbientActive(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => active,
    () => false,
  );
}

function stopCurrent() {
  currentAnimation?.stop();
  currentAnimation = null;
}

/**
 * Respond then calm inside `coreMs`: rise over the first 30%,
 * hold, and return to calm by the end of the core. Re-triggering
 * replaces the running pulse from its current value.
 */
export function triggerCelebrationAmbient(coreMs: number): void {
  stopCurrent();
  setActive(true);
  const total = Math.max(0, coreMs);
  const animation = Animated.sequence([
    Animated.timing(celebrationAmbientAnim, {
      toValue: 1,
      duration: total * 0.3,
      easing: Easing.bezier(0.32, 0.72, 0, 1),
      useNativeDriver: true,
    }),
    Animated.delay(total * 0.25),
    Animated.timing(celebrationAmbientAnim, {
      toValue: 0,
      duration: total * 0.45,
      easing: Easing.bezier(0.32, 0.72, 0, 1),
      useNativeDriver: true,
    }),
  ]);
  currentAnimation = animation;
  animation.start(({ finished }) => {
    if (finished && currentAnimation === animation) {
      currentAnimation = null;
      setActive(false);
    }
  });
}

/** Skip/unmount: back to calm quickly, never a stuck warm layer. */
export function settleCelebrationAmbient(): void {
  stopCurrent();
  const animation = Animated.timing(celebrationAmbientAnim, {
    toValue: 0,
    duration: 150,
    easing: Easing.bezier(0.32, 0.72, 0, 1),
    useNativeDriver: true,
  });
  currentAnimation = animation;
  animation.start(({ finished }) => {
    if (finished && currentAnimation === animation) {
      currentAnimation = null;
      setActive(false);
    }
  });
}
