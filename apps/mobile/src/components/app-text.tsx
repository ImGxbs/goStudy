/**
 * App-wide text in the ACTIVE THEME's font (slice 4).
 *
 * The goStudy print theme uses Noto Sans (the exact family the
 * print generator tools/visual-identity-preview.py draws with),
 * bundled offline in assets/fonts (SIL OFL 1.1, subset latin +
 * punctuation + math symbols, ~107 KB per weight), mapping the
 * requested weight to the real file: 400 Regular, 500 Medium,
 * 600 SemiBold, 700+ Bold — the weights the prints use.
 *
 * Authentic themes keep their own voice instead of inheriting the
 * print font: their typography token declares "System", so One UI
 * reads in the Samsung system face, Material in Roboto, Liquid
 * Glass in SF/system, minimalist in the system face. A style that
 * sets its own fontFamily (math notation) is always respected.
 * Resolution rules live in app-text-logic (unit-tested).
 */
import { StyleSheet, Text as RNText, type TextProps } from "react-native";

import { useTheme } from "../theme-context";
import { PRINT_FONT, resolveTextFont } from "./app-text-logic";

export { PRINT_FONT };

export function Text({ style, ...props }: TextProps) {
  const theme = useTheme();
  const flat = StyleSheet.flatten(style) ?? {};
  const resolved = resolveTextFont(theme.typography.fontFamily, flat.fontFamily, flat.fontWeight);
  return (
    <RNText
      {...props}
      style={[
        style,
        {
          // Always present (possibly undefined = system face) so a
          // stray print-family in a style cannot leak into an
          // authentic theme; fontWeight only when the print file
          // carries the weight itself.
          fontFamily: resolved.fontFamily,
          ...(resolved.fontWeight !== undefined ? { fontWeight: resolved.fontWeight } : null),
        },
      ]}
    />
  );
}
