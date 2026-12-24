/**
 * R2.8: useState that survives section/tab switches. The value is
 * seeded from the bounded session store (section-state-logic) and
 * written back on every change, so unmounting a hub section (the
 * conditional-render navigation) no longer resets filters, search
 * text or in-progress drafts. Session-only: app restart starts
 * fresh; entries expire and are LRU-capped in the store.
 *
 * Keys must be stable and namespaced per section, e.g.
 * "bank:search". Values must be plain data (no functions/class
 * instances) — Sets should be stored as arrays by the caller.
 */
import { useCallback, useRef, useState, type SetStateAction } from "react";

import { sectionStateStore } from "./section-state-logic";

export function usePreservedState<T>(
  key: string,
  initial: T | (() => T),
): [T, (next: SetStateAction<T>) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = sectionStateStore.get<T>(key);
    if (stored !== undefined) return stored;
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });
  const valueRef = useRef(value);
  valueRef.current = value;

  const set = useCallback(
    (next: SetStateAction<T>) => {
      const resolved =
        typeof next === "function" ? (next as (prev: T) => T)(valueRef.current) : next;
      valueRef.current = resolved;
      sectionStateStore.set(key, resolved);
      setValue(resolved);
    },
    [key],
  );

  return [value, set];
}
