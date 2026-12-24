/**
 * App-wide text in the print font: Noto Sans (the exact family the
 * print generator tools/visual-identity-preview.py draws with),
 * bundled offline in assets/fonts (SIL OFL 1.1, subset latin +
 * punctuation + math symbols, ~107 KB per weight).
 *
 * React Native cannot pick a weight file from fontFamily +
 * fontWeight for custom fonts, so this wrapper maps the requested
 * weight to the real Noto Sans file: 400 Regular, 500 Medium,
 * 600 SemiBold, 700+ Bold — the weights the prints use. A style
 * that sets its own fontFamily (math notation) is respected.
 */
import { StyleSheet, Text as RNText, type TextProps } from "react-native";

export const PRINT_FONT = {
  regular: "NotoSans",
  medium: "NotoSans-Medium",
  semiBold: "NotoSans-SemiBold",
  bold: "NotoSans-Bold",
} as const;

function familyForWeight(weight: unknown): string {
  const numeric =
    weight === "bold" ? 700 : weight === "normal" || weight == null ? 400 : Number(weight);
  if (Number.isNaN(numeric) || numeric < 500) return PRINT_FONT.regular;
  if (numeric < 600) return PRINT_FONT.medium;
  if (numeric < 700) return PRINT_FONT.semiBold;
  return PRINT_FONT.bold;
}

export function Text({ style, ...props }: TextProps) {
  const flat = StyleSheet.flatten(style) ?? {};
  const ownFamily =
    typeof flat.fontFamily === "string" && !flat.fontFamily.startsWith("NotoSans")
      ? flat.fontFamily
      : null;
  return (
    <RNText
      {...props}
      style={[
        style,
        ownFamily
          ? null
          : { fontFamily: familyForWeight(flat.fontWeight), fontWeight: "normal" as const },
      ]}
    />
  );
}
