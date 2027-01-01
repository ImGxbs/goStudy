/**
 * Liquid Glass safety policy (crash fix, 2026-12-22).
 *
 * Native Android blur (expo-blur / Dimezis BlurView) is only safe
 * when ALL of these hold:
 * - the surface explicitly opts in (`nativeBlur`) — list cards,
 *   chips, buttons, tiles and fields never mount a BlurView;
 * - a BlurTargetView exists as a SIBLING of the content (the target
 *   contains only the ambient background, never the BlurView that
 *   targets it — Dimezis: "The BlurTarget may not contain a
 *   BlurView that targets the same BlurTarget"; violating this is
 *   recursive native rendering and crashes the app);
 * - Android 12+ (API 31+, RenderNode path) or iOS;
 * - the surface has not already failed once (error boundary latch).
 *
 * Everything else renders the translucent fallback: low-alpha
 * surface + specular highlight over the ambient background, which
 * is genuinely see-through without any native blur view.
 */
/**
 * Apple material criterion (HIG Materials / Liquid Glass): glass
 * belongs only to the floating functional layer (navigation,
 * controls and presentation above content). Everything that
 * presents information or scrolls with the content uses a standard
 * material, however rounded or interactive it is.
 */
export type GlassMaterialLayer = "content" | "functional";

/** JSX-literal-free opt-in for floating functional surfaces. */
export const FUNCTIONAL_GLASS: GlassMaterialLayer = "functional";

export function isFunctionalGlassLayer(layer: GlassMaterialLayer): boolean {
  return layer === "functional";
}

export interface NativeBlurInput {
  /** Surface explicitly opted into native blur (static surfaces only). */
  optIn: boolean;
  /** Theme is translucent (Liquid Glass). */
  translucent: boolean;
  /** Theme is One UI 9.0 frosted (blur, no refraction/specular). */
  frostedBlur?: boolean;
  /** Theme blur intensity token; 0 disables native blur. */
  blurIntensity: number;
  /** A sibling ambient BlurTargetView is mounted for this screen. */
  hasTarget: boolean;
  platform: string;
  /** Android API level (Platform.Version); ignored off Android. */
  platformVersion: number | string;
  /** This surface already threw once; never retry native blur. */
  failed: boolean;
  /** Slice 3 M9: low-end mode disables native blur entirely. */
  lowEnd?: boolean;
}

export function shouldUseNativeBlur(input: NativeBlurInput): boolean {
  if (!input.optIn || input.failed || input.lowEnd) return false;
  if ((!input.translucent && !input.frostedBlur) || input.blurIntensity <= 0) return false;
  if (!input.hasTarget) return false;
  if (input.platform === "android") {
    return typeof input.platformVersion === "number" && input.platformVersion >= 31;
  }
  return input.platform === "ios";
}

export interface NativeLiquidGlassInput {
  /** Only the island and Responder opt in; cards never do. */
  optIn: boolean;
  translucent: boolean;
  /**
   * One UI 9.0 frosted: same backdrop capture + blur, refraction
   * forced to 0 by the caller — frosted, never a lens.
   */
  frostedBlur?: boolean;
  platform: string;
  platformVersion: number | string;
  lowEnd?: boolean;
  /** False in Expo Go, where local native code cannot load. */
  nativeAvailable: boolean;
  failed: boolean;
}

/**
 * Android 13+ gets the AGSL refraction lens; Android 12 gets the
 * same captured backdrop with GPU blur only. Everything else keeps
 * the translucent fallback. Low-end mode never pays capture cost.
 */
export function shouldUseNativeLiquidGlass(input: NativeLiquidGlassInput): boolean {
  if (!input.optIn || (!input.translucent && !input.frostedBlur) || input.lowEnd || input.failed)
    return false;
  if (!input.nativeAvailable || input.platform !== "android") return false;
  return typeof input.platformVersion === "number" && input.platformVersion >= 31;
}

/** Convert a theme color string to #AARRGGBB for Color.parseColor. */
export function glassTintToArgbHex(color: string, fallback = "#96020612"): string {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1];
  if (hex) {
    if (hex.length === 3) {
      const [r, g, b] = hex.split("");
      return `#ff${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    return (hex.length === 6 ? `#ff${hex}` : `#${hex}`).toLowerCase();
  }
  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.exec(
      value,
    );
  if (!rgba) return fallback;
  const channel = (raw: string) =>
    Math.max(0, Math.min(255, Number(raw)))
      .toString(16)
      .padStart(2, "0");
  const alpha = Math.round(Math.max(0, Math.min(1, Number(rgba[4] ?? 1))) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${alpha}${channel(rgba[1] ?? "0")}${channel(rgba[2] ?? "0")}${channel(rgba[3] ?? "0")}`;
}

/** Theme the error boundary offers as a one-tap crash-loop escape. */
export const SAFE_FALLBACK_THEME_ID = "initial-dark";

/** Offer the safe-theme escape only when a non-safe theme is active. */
export function shouldOfferSafeTheme(themeId: string): boolean {
  return themeId !== SAFE_FALLBACK_THEME_ID;
}

/**
 * Replace the alpha of an rgba()/hex color, keeping its RGB.
 * Used by GlassSheet: the frosted sheet tint (0.68) relies on the
 * native backdrop blur for legibility, so where no blur exists
 * (Expo Go, low-end) the same tint is boosted to near-opaque.
 * Unparseable colors pass through unchanged.
 */
export function withAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.exec(
      color.trim(),
    );
  if (rgba) return `rgba(${rgba[1]},${rgba[2]},${rgba[3]},${clamped})`;
  const hex = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim())?.[1];
  if (hex) {
    const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16);
    return `rgba(${channel(0)},${channel(2)},${channel(4)},${clamped})`;
  }
  return color;
}
