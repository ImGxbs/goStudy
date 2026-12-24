/**
 * React wiring for the central back registry (see back-registry.ts).
 *
 * `useBackHandler(priority, handler, enabled)` registers `handler`
 * only while its screen is focused (expo-router useFocusEffect), so
 * a still-mounted but unfocused tab — or a tab under a pushed stack
 * screen — never consumes a back press meant for what is on screen.
 * The handler closure is read through a ref, so callers can pass an
 * inline closure over current state without re-registering (and
 * without changing their place in the priority stack) every render;
 * re-registration happens on focus and when `enabled`/priority
 * change, which also makes the newly focused screen the newest in
 * its tier.
 *
 * One shared BackHandler listener dispatches into the registry and
 * exists only while at least one handler is registered. When no
 * handler consumes the press it returns false and React Navigation
 * applies its default: stack pop, tab history (backBehavior
 * "history"), then exit.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { BackHandler } from "react-native";

import { backRegistry, type BackHandlerFn, type BackPriority } from "./back-registry";

let listenerCount = 0;
let subscription: { remove: () => void } | null = null;

function retainBackListener(): () => void {
  listenerCount += 1;
  if (subscription === null) {
    subscription = BackHandler.addEventListener("hardwareBackPress", () => backRegistry.dispatch());
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    listenerCount -= 1;
    if (listenerCount <= 0) {
      listenerCount = 0;
      subscription?.remove();
      subscription = null;
    }
  };
}

export interface UseBackHandlerOptions {
  /** Register only while true (e.g. a session is actually open). */
  enabled?: boolean;
  /**
   * Default true: register only while the screen is focused. Set
   * false only for overlays rendered outside a screen (the focus
   * overlay in the tabs layout), which gate themselves instead.
   */
  focusAware?: boolean;
}

export function useBackHandler(
  priority: BackPriority,
  handler: BackHandlerFn,
  options: UseBackHandlerOptions = {},
): void {
  const { enabled = true, focusAware = true } = options;
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const register = useCallback(() => {
    if (!enabled) return undefined;
    const unregister = backRegistry.register(priority, () => handlerRef.current());
    const release = retainBackListener();
    return () => {
      unregister();
      release();
    };
  }, [enabled, priority]);

  // Both hooks always run (rules of hooks); exactly one registers.
  useFocusEffect(useCallback(() => (focusAware ? register() : undefined), [focusAware, register]));
  useEffect(() => (focusAware ? undefined : register()), [focusAware, register]);
}
