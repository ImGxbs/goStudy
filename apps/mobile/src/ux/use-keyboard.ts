/**
 * Slice 3 M7 — keyboard visibility for floating bottom actions.
 * Samsung Keyboard and Gboard both emit the standard RN Keyboard
 * events; `keyboardDidShow/Hide` carry the final height on Android
 * (adjustResize), `keyboardWillShow/Hide` cover iOS. Height 0 =
 * closed. Pure decisions live in keyboard-logic.ts.
 */
import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event) => {
      setHeight(event.endCoordinates?.height ?? 0);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
