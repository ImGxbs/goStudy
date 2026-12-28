/**
 * Owns the pinned Screen footer (session Responder / setup summary
 * bar) for exactly as long as this surface is focused. Tabs stay
 * mounted under freezeOnBlur, so applying chrome on mount and
 * clearing only on unmount leaked the setup bar onto other
 * screens when Gabriel switched tabs with a setup open
 * (2026-12-28). Focus applies (and re-applies on return, in case
 * the root backstop cleared it while away); blur/unmount clears
 * only if the store still holds this owner's chrome, so a setup
 * handing over to a session never clears the session's pill.
 * Extracted from practice-modes for Explorar (2026-12-28).
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useUiStore, type QuestionChrome } from "../store/ui-store";

export function useOwnedQuestionChrome(chrome: QuestionChrome) {
  const setQuestionChrome = useUiStore((state) => state.setQuestionChrome);
  const [focused, setFocused] = useState(false);
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;
  const ownedRef = useRef<QuestionChrome | null>(null);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      ownedRef.current = chromeRef.current;
      setQuestionChrome(chromeRef.current);
      return () => setFocused(false);
    }, [setQuestionChrome]),
  );
  useEffect(() => {
    if (!focused) return;
    ownedRef.current = chrome;
    setQuestionChrome(chrome);
  }, [chrome, focused, setQuestionChrome]);
  // Layout effect: blur/unmount cleanup must land synchronously,
  // before the next screen paints — a passive cleanup can trail
  // a frame behind and flash the bar on the incoming screen.
  useLayoutEffect(() => {
    if (!focused) return;
    return () => {
      if (ownedRef.current && useUiStore.getState().questionChrome === ownedRef.current) {
        setQuestionChrome(null);
      }
      ownedRef.current = null;
    };
  }, [focused, setQuestionChrome]);
}
