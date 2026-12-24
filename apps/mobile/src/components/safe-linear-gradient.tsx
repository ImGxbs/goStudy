import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import type { ComponentProps } from "react";
import { StyleSheet, type ColorValue } from "react-native";

import { sanitizeNativeViewStyle, staticGradientColors } from "../native-color";
import { useTheme } from "../theme-context";

type ExpoGradientProps = ComponentProps<typeof ExpoLinearGradient>;

export interface SafeLinearGradientProps extends Omit<ExpoGradientProps, "colors"> {
  /** Dynamic system colors are welcome here; they resolve to their
      static fallback before reaching the native view. */
  colors: readonly ColorValue[];
}

/**
 * The ONLY LinearGradient in the app. expo-linear-gradient's
 * native `colors` prop (and its style color props) reject RN
 * PlatformColor/DynamicColorIOS objects on Android —
 * "ReadableNativeMap cannot be cast to Double" (Gabriel's S24+,
 * Material theme primary gradient, 2026-12-24). This wrapper
 * sanitizes stops + style to plain strings; surrounding RN
 * surfaces keep the dynamic system color.
 */
export function SafeLinearGradient({ colors, style, ...rest }: SafeLinearGradientProps) {
  const theme = useTheme();
  return (
    <ExpoLinearGradient
      {...rest}
      colors={staticGradientColors(colors, "transparent", theme.dark)}
      style={sanitizeNativeViewStyle(StyleSheet.flatten(style), theme.dark)}
    />
  );
}
