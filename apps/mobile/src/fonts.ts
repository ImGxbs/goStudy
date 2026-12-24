/**
 * Loads the bundled print font (Noto Sans, SIL OFL 1.1) offline.
 * Called once from the root layout; text renders in the system
 * font for the first frames and swaps when loaded — never blocks
 * startup, never touches the network.
 */
import { loadAsync } from "expo-font";

import { PRINT_FONT } from "./components/app-text";
import notoBold from "../assets/fonts/NotoSans-Bold.ttf";
import notoMedium from "../assets/fonts/NotoSans-Medium.ttf";
import notoRegular from "../assets/fonts/NotoSans-Regular.ttf";
import notoSemiBold from "../assets/fonts/NotoSans-SemiBold.ttf";

let started = false;

export function loadPrintFonts(): void {
  if (started) return;
  started = true;
  void loadAsync({
    [PRINT_FONT.regular]: notoRegular,
    [PRINT_FONT.medium]: notoMedium,
    [PRINT_FONT.semiBold]: notoSemiBold,
    [PRINT_FONT.bold]: notoBold,
  }).catch(() => {
    // Font is presentation only: system font remains fully usable.
  });
}
