import { DynamicColorIOS, PlatformColor } from "react-native";

import {
  ANDROID_DYNAMIC_ROLES,
  ANDROID_DYNAMIC_ROLES_EXACT,
  IOS_SYSTEM_ROLES,
  ONE_UI_DYNAMIC_ROLES,
  type ColorTokens,
  type DynamicRoleMap,
  type Theme,
} from "@study-platform/theme";

/**
 * Dynamic system colors (authentic themes pass).
 *
 * - Material themes follow the Android 12+ wallpaper palette
 *   (Material You) through the AOSP dynamic tonal resources.
 * - One UI themes follow Samsung's Color Palette accent (same
 *   Android dynamic palettes underneath) while keeping One UI
 *   neutrals.
 * - Liquid Glass follows iOS system colors (systemBlue tint
 *   family + DynamicColorIOS neutrals on the light appearance).
 *
 * Mechanism: React Native core `PlatformColor` /
 * `DynamicColorIOS` — both ship inside Expo Go, so no native
 * module is added. (A library like @pchmn/expo-material3-theme
 * was rejected: its native module is not in Expo Go and would
 * need a dev build; PlatformColor reads the same system
 * resources directly.) Every dynamic value carries the theme's
 * static token as fallback, and any failure returns the static
 * theme untouched — dynamic color can never crash the app or
 * leave a token unresolved on an old OS.
 *
 * Only tokens consumed as plain RN colors are overridden. Area
 * gradients, specular stops and other values parsed as hex/rgba
 * strings keep their static values. Dynamic values must never
 * reach Expo native props (linear-gradient colors, blur/glass
 * style, string-typed navigation options): those reject
 * PlatformColor objects on Android. native-color.ts resolves
 * them to the embedded static fallback at those boundaries;
 * RN surfaces keep following the system palette.
 */

function applyRoles(theme: Theme, roles: DynamicRoleMap): Theme {
  const colors: Record<string, unknown> = { ...theme.colors };
  for (const [token, resource] of Object.entries(roles)) {
    if (!resource || resource === "transparent") continue;
    const fallback = theme.colors[token as keyof ColorTokens];
    colors[token] = PlatformColor(resource, { fallback });
  }
  // PlatformColor values are opaque native color objects; the
  // token type stays string for the static palette, and every
  // consumer of the overridden tokens passes them to RN color
  // props (backgroundColor/color/borderColor/icon color), which
  // accept native color values at runtime.
  return { ...theme, colors: colors as unknown as ColorTokens };
}

export function applyDynamicColors(
  theme: Theme,
  platform: string,
  platformVersion: number | string,
): Theme {
  try {
    const mode = theme.components.dynamicColor;
    if (mode === "none") return theme;
    if (mode === "material-you" || mode === "one-ui") {
      // Dynamic palettes exist on Android 12+ (API 31). Below
      // that the resources do not exist: static palette wins.
      if (platform !== "android") return theme;
      if (typeof platformVersion !== "number" || platformVersion < 31) return theme;
      const roles =
        mode === "material-you"
          ? platformVersion >= 34
            ? ANDROID_DYNAMIC_ROLES_EXACT[theme.dark ? "dark" : "light"]
            : ANDROID_DYNAMIC_ROLES[theme.dark ? "dark" : "light"]
          : ONE_UI_DYNAMIC_ROLES[theme.dark ? "dark" : "light"];
      const dynamic = applyRoles(theme, roles);
      return mode === "material-you" ? applyDynamicAreas(dynamic) : dynamic;
    }
    // ios-system (Liquid Glass): tint family from UIColor system
    // colors, which adapt to light/dark and Increase Contrast.
    if (platform !== "ios") return theme;
    const tinted = applyRoles(theme, IOS_SYSTEM_ROLES);
    if (theme.dark) return tinted;
    // Light glass neutrals follow the iOS label/background
    // hierarchy via DynamicColorIOS (light/dark aware).
    const colors: Record<string, unknown> = { ...tinted.colors };
    colors.onSurface = DynamicColorIOS({ light: "#10243E", dark: "#FFFFFF" });
    colors.onSurfaceMuted = DynamicColorIOS({ light: "#33475E", dark: "#EAF2FF" });
    return { ...tinted, colors: colors as unknown as ColorTokens };
  } catch {
    return theme;
  }
}

/**
 * Reduce Transparency (iOS accessibility; HIG: glass becomes
 * frosted/solid, never bypass with custom opacity): translucent
 * themes resolve to opaque surfaces, no blur, no refraction —
 * the Opaco intensity. The colorful ambient identity stays
 * intact behind the solid glass (Gabriel, sketch 12: reduzir
 * transparência = opaco sem refração, ambient intacto). Same
 * geometry and hierarchy — only the material solidifies.
 */
export function applyReduceTransparency(theme: Theme, reduceTransparency: boolean): Theme {
  if (!reduceTransparency) return theme;
  // One UI 9.0 frosted: island/sheet become opaque neutral
  // surfaces, no blur — same geometry, solid material.
  if (theme.effects.frostedBlur) {
    return {
      ...theme,
      colors: {
        ...theme.colors,
        islandSurface: theme.colors.surfaceElevated,
        sheetSurface: theme.colors.surface,
      },
      effects: { ...theme.effects, frostedBlur: false, blurIntensity: 0 },
    };
  }
  if (!theme.effects.translucent) return theme;
  const solid = theme.dark ? "#101828" : "#F4F7FB";
  const solidHigh = theme.dark ? "#1B2740" : "#FFFFFF";
  return {
    ...theme,
    colors: {
      ...theme.colors,
      surface: solid,
      surfaceElevated: solidHigh,
      surfaceDim: solid,
      surfaceBright: solidHigh,
      surfaceContainerLowest: solid,
      surfaceContainerLow: solid,
      surfaceContainer: solid,
      surfaceContainerHigh: solidHigh,
      surfaceContainerHighest: solidHigh,
      surfaceVariant: solidHigh,
      islandSurface: solidHigh,
      glassSurface: solidHigh,
      chipSurface: solidHigh,
      tonalButton: solidHigh,
      outlinedButtonSurface: solid,
      badgeSurface: solidHigh,
      sheetSurface: solid,
    },
    effects: {
      ...theme.effects,
      translucent: false,
      blurIntensity: 0,
      // ambientColors/ambientOpacity intentionally kept: identity.
    },
  };
}

/**
 * Material area cards follow the wallpaper scheme as container /
 * on-container pairs (never error for planning, never a static
 * rainbow): home/ai primary, study secondary, practice tertiary,
 * planning/settings neutral surface containers. Gradient stops stay
 * static because Material renders flat tonal surfaces; the dynamic
 * container/on/accent values are plain RN colors.
 */
function applyDynamicAreas(theme: Theme): Theme {
  const c = theme.colors;
  const area = (
    base: Theme["areas"]["home"],
    container: string,
    onContainer: string,
    onContainerMuted: string,
    accent: string,
  ) => ({
    ...base,
    container,
    onContainer,
    onContainerMuted,
    accent,
    glassSurface: c.surfaceContainerHighest,
    glassBorder: c.outlineVariant,
    decorative: onContainer,
  });
  return {
    ...theme,
    subjectPalette: [
      c.primary,
      c.secondary,
      c.tertiary,
      c.primary,
      c.secondary,
      c.tertiary,
      c.primary,
      c.secondary,
    ],
    areas: {
      home: area(
        theme.areas.home,
        c.primaryContainer,
        c.onPrimaryContainer,
        c.onPrimaryContainer,
        c.primary,
      ),
      study: area(
        theme.areas.study,
        c.secondaryContainer,
        c.onSecondaryContainer,
        c.onSecondaryContainer,
        c.secondary,
      ),
      practice: area(
        theme.areas.practice,
        c.tertiaryContainer,
        c.onTertiaryContainer,
        c.onTertiaryContainer,
        c.tertiary,
      ),
      planning: area(
        theme.areas.planning,
        c.surfaceContainerHigh,
        c.onSurface,
        c.onSurfaceVariant,
        c.secondary,
      ),
      settings: area(
        theme.areas.settings,
        c.surfaceContainerHigh,
        c.onSurface,
        c.onSurfaceVariant,
        c.onSurfaceVariant,
      ),
      ai: area(
        theme.areas.ai,
        c.primaryContainer,
        c.onPrimaryContainer,
        c.onPrimaryContainer,
        c.primary,
      ),
    },
  };
}
