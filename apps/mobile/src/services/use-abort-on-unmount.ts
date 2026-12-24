/**
 * M4 UI cancellation: an AbortController whose in-flight fetch
 * aborts when the owning component unmounts (exit/tab switch).
 * `start()` begins a fresh operation; `cancel()` aborts it
 * explicitly (cancel button / Android back).
 */
import { useCallback, useEffect, useRef } from "react";

export function useAbortOnUnmount(): {
  start: () => AbortSignal;
  cancel: () => void;
} {
  const ref = useRef<AbortController | null>(null);
  useEffect(() => () => ref.current?.abort(), []);
  const start = useCallback(() => {
    ref.current?.abort();
    const controller = new AbortController();
    ref.current = controller;
    return controller.signal;
  }, []);
  const cancel = useCallback(() => ref.current?.abort(), []);
  return { start, cancel };
}

/** True for deliberate cancellation (exit/back/profile switch). */
export function isCancellation(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  return code === "cancelled" || code === "STALE_PROFILE";
}
