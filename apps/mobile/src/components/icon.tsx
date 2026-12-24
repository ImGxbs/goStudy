import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";

import { useTheme } from "../theme-context";

export type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

interface IconProps {
  name: IconName;
  size?: number;
  color?: Exclude<ColorValue, number>;
}

/** Decorative icon; meaning is always carried by adjacent text/labels. */
export function Icon({ name, size = 24, color }: IconProps) {
  const theme = useTheme();
  return (
    <MaterialCommunityIcons
      name={name}
      size={size}
      color={color ?? theme.colors.onSurface}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
