import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { AccessibilityRole, LayoutChangeEvent, ViewStyle } from "react-native";

/**
 * JS bridge for the local Android Liquid Glass module.
 *
 * Expo Go cannot load local native code, so availability is probed
 * with requireOptionalNativeModule first. requireNativeView alone
 * would return a placeholder component for a missing module and only
 * fail/warn at render time; it is therefore called only when the
 * native module is actually present in a development/release build.
 */

export interface NativeLiquidGlassViewProps {
  children?: ReactNode;
  style?: ViewStyle | undefined;
  cornerRadius: number;
  /** Drawer shells round only the top corners; bottom stays square
      against the screen edge. Defaults to cornerRadius. */
  topCornerRadius?: number | undefined;
  bottomCornerRadius?: number | undefined;
  tintColor: string;
  dark: boolean;
  refraction?: number | undefined;
  blurRadius?: number | undefined;
  rimWidth?: number | undefined;
  onLayout?: ((event: LayoutChangeEvent) => void) | undefined;
  accessibilityRole?: AccessibilityRole | undefined;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only" | undefined;
}

type NativeLiquidGlassComponent = ComponentType<NativeLiquidGlassViewProps>;

function loadNativeLiquidGlassView(): NativeLiquidGlassComponent | null {
  try {
    const nativeModule = requireOptionalNativeModule("GoStudyLiquidGlass");
    if (!nativeModule) return null;
    return requireNativeView<NativeLiquidGlassViewProps>(
      "GoStudyLiquidGlass",
      "GoStudyLiquidGlassView",
    );
  } catch {
    return null;
  }
}

const NativeLiquidGlassViewComponent = loadNativeLiquidGlassView();

export const isNativeLiquidGlassAvailable = NativeLiquidGlassViewComponent !== null;

export function NativeLiquidGlassView(props: NativeLiquidGlassViewProps) {
  if (!NativeLiquidGlassViewComponent) return null;
  return <NativeLiquidGlassViewComponent {...props} />;
}
