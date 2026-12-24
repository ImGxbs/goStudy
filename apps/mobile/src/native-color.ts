import type { ColorValue, ViewStyle } from "react-native";

/**
 * Dynamic system colors (RN PlatformColor / DynamicColorIOS) are
 * opaque native objects. Plain RN style props (View/Text
 * backgroundColor, color, borderColor...) resolve them, but Expo
 * native views (expo-linear-gradient `colors`, expo-blur
 * BlurTargetView/BlurView style, expo-glass-effect GlassView style)
 * and string-typed navigation options do NOT: Android throws
 * "ReadableNativeMap cannot be cast to Double" (Gabriel's S24+,
 * Material theme, 2026-12-24).
 *
 * Rule: dynamic color only flows to RN style props. Every native
 * prop gets the static fallback the dynamic value was created
 * with (applyDynamicColors always embeds it), so the surface
 * keeps its intended static color while surrounding RN surfaces
 * follow the system palette.
 */

interface DynamicColorShape {
  fallback?: unknown;
  dynamic?: { light?: unknown; dark?: unknown };
}

function processedNumberToHex(value: number): string {
  const argb = value >>> 0;
  const a = (argb >>> 24) & 0xff;
  const r = (argb >>> 16) & 0xff;
  const g = (argb >>> 8) & 0xff;
  const b = argb & 0xff;
  const hex = (channel: number) => channel.toString(16).padStart(2, "0");
  return a === 0xff ? `#${hex(r)}${hex(g)}${hex(b)}` : `rgba(${r},${g},${b},${a / 255})`;
}

/**
 * Resolve any ColorValue to a plain string safe for native props
 * that cannot take PlatformColor/DynamicColorIOS objects.
 * Strings pass through; dynamic objects yield their embedded
 * static fallback (or the DynamicColorIOS light/dark stop);
 * anything unresolvable yields `fallback`.
 */
export function staticNativeColor(
  color: ColorValue | undefined,
  fallback = "transparent",
  dark = false,
): string {
  if (typeof color === "string") return color;
  if (typeof color === "number") return processedNumberToHex(color);
  if (color && typeof color === "object") {
    const shape = color as DynamicColorShape;
    if (typeof shape.fallback === "string") return shape.fallback;
    const stop = dark ? shape.dynamic?.dark : shape.dynamic?.light;
    if (typeof stop === "string") return stop;
    if (typeof stop === "number") return processedNumberToHex(stop);
  }
  return fallback;
}

/** Gradient stops for expo-linear-gradient: strings only, always. */
export function staticGradientColors(
  colors: readonly ColorValue[],
  fallback = "transparent",
  dark = false,
): [string, string, ...string[]] {
  const stops = colors.map((color) => staticNativeColor(color, fallback, dark));
  if (stops.length === 0) return [fallback, fallback];
  if (stops.length === 1) return [stops[0] as string, stops[0] as string];
  return stops as [string, string, ...string[]];
}

const NATIVE_STYLE_COLOR_KEYS = [
  "backgroundColor",
  "borderColor",
  "borderTopColor",
  "borderBottomColor",
  "borderLeftColor",
  "borderRightColor",
  "borderStartColor",
  "borderEndColor",
  "shadowColor",
] as const;

/**
 * Copy of a flattened style with every dynamic color replaced by
 * its static fallback, for Expo native views (BlurView,
 * GlassView, LinearGradient) whose style color props reject
 * PlatformColor objects on Android.
 */
export function sanitizeNativeViewStyle(
  style: ViewStyle | null | undefined,
  dark = false,
): ViewStyle | undefined {
  if (!style) return undefined;
  let next: ViewStyle | null = null;
  for (const key of NATIVE_STYLE_COLOR_KEYS) {
    const value = style[key];
    if (value !== undefined && typeof value !== "string") {
      next ??= { ...style };
      (next as Record<string, unknown>)[key] = staticNativeColor(
        value as ColorValue,
        "transparent",
        dark,
      );
    }
  }
  return next ?? style;
}
