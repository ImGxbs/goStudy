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
export interface NativeBlurInput {
  /** Surface explicitly opted into native blur (static surfaces only). */
  optIn: boolean;
  /** Theme is translucent (Liquid Glass). */
  translucent: boolean;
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
  if (!input.translucent || input.blurIntensity <= 0) return false;
  if (!input.hasTarget) return false;
  if (input.platform === "android") {
    return typeof input.platformVersion === "number" && input.platformVersion >= 31;
  }
  return input.platform === "ios";
}

/** Theme the error boundary offers as a one-tap crash-loop escape. */
export const SAFE_FALLBACK_THEME_ID = "initial-dark";

/** Offer the safe-theme escape only when a non-safe theme is active. */
export function shouldOfferSafeTheme(themeId: string): boolean {
  return themeId !== SAFE_FALLBACK_THEME_ID;
}
