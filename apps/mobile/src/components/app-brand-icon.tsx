import { Image, StyleSheet, type StyleProp, type ImageStyle } from "react-native";

/**
 * Definitive gS app icon for in-app brand surfaces.
 *
 * Expo Go always keeps Expo Go's own launcher icon; this component is
 * what goStudy can control before the 0.3 APK: Home header, Settings
 * profile/about card, recovery and error screens all render the same
 * asset configured as the native icon/splash in app.json.
 */
export function AppBrandIcon({
  size = 48,
  style,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      source={require("../../assets/icon.png")}
      style={[styles.icon, { width: size, height: size, borderRadius: size * 0.24 }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const styles = StyleSheet.create({
  icon: { flexShrink: 0 },
});
