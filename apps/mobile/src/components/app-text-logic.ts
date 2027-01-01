/**
 * Per-theme font resolution (slice 4, authentic themes).
 *
 * The goStudy print theme speaks in the bundled Noto Sans (exact
 * print font, offline). Every other theme declares its own
 * `typography.fontFamily` token — "System" for One UI (the Samsung
 * system face on Galaxy devices), Material (Roboto on Android),
 * Liquid Glass (SF on iOS, system on Android) and minimalist — and
 * must NOT be forced into Noto Sans: the print font leaking into
 * every theme made them all read as the print theme.
 *
 * A style that sets its own fontFamily (math notation) always
 * wins, in every theme.
 */

export const PRINT_FONT = {
  regular: "NotoSans",
  medium: "NotoSans-Medium",
  semiBold: "NotoSans-SemiBold",
  bold: "NotoSans-Bold",
} as const;

function printFamilyForWeight(weight: unknown): string {
  const numeric =
    weight === "bold" ? 700 : weight === "normal" || weight == null ? 400 : Number(weight);
  if (Number.isNaN(numeric) || numeric < 500) return PRINT_FONT.regular;
  if (numeric < 600) return PRINT_FONT.medium;
  if (numeric < 700) return PRINT_FONT.semiBold;
  return PRINT_FONT.bold;
}

/**
 * Clamp a literal fontWeight to the theme's cap (One UI 9.0:
 * 700 — the print 800 hierarchy never renders there). "bold"
 * counts as 700 and stays; numeric strings above the cap land
 * on it. Returns undefined when nothing needs clamping.
 */
export function cappedFontWeight(
  styleFontWeight: unknown,
  maxFontWeight: number,
): string | undefined {
  const numeric =
    styleFontWeight === "bold"
      ? 700
      : styleFontWeight === "normal" || styleFontWeight == null
        ? 400
        : Number(styleFontWeight);
  if (Number.isNaN(numeric) || numeric <= maxFontWeight) return undefined;
  return String(maxFontWeight);
}

export interface ResolvedTextFont {
  /** Undefined = platform system face; fontWeight then applies. */
  fontFamily: string | undefined;
  /**
   * "normal" only when a weight-specific print file carries the
   * weight (RN cannot synthesize it); undefined keeps the style's
   * own fontWeight for system/custom families.
   */
  fontWeight: "normal" | undefined;
}

export function resolveTextFont(
  themeFontFamily: string,
  styleFontFamily: unknown,
  styleFontWeight: unknown,
): ResolvedTextFont {
  // Math notation / explicit families are respected verbatim.
  if (typeof styleFontFamily === "string" && !styleFontFamily.startsWith("NotoSans")) {
    return { fontFamily: styleFontFamily, fontWeight: undefined };
  }
  if (themeFontFamily === PRINT_FONT.regular) {
    return { fontFamily: printFamilyForWeight(styleFontWeight), fontWeight: "normal" };
  }
  if (themeFontFamily && themeFontFamily !== "System") {
    return { fontFamily: themeFontFamily, fontWeight: undefined };
  }
  // "System": no family override — the platform face (One UI Sans
  // on Samsung, Roboto for Material, SF for Liquid Glass on iOS)
  // renders with the style's fontWeight.
  return { fontFamily: undefined, fontWeight: undefined };
}
