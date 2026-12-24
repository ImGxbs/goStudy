/**
 * Slice 7 accessibility preset transforms over the active theme.
 * Pure token overrides: alto contraste maximizes text/background
 * contrast on every neutral surface (muted text becomes full
 * strength, outlines become visible) while keeping the theme's
 * identity hues for accents; leitura fácil is applied in
 * useTypography (larger type + taller line height).
 */
import type { Theme } from "@study-platform/theme";

export function applyHighContrast(theme: Theme): Theme {
  const dark = theme.dark;
  const bg = dark ? "#000000" : "#FFFFFF";
  const fg = dark ? "#FFFFFF" : "#000000";
  const muted = dark ? "#F5F5F5" : "#1A1A1A";
  const outline = dark ? "#FFFFFF" : "#000000";
  const areas = Object.fromEntries(
    Object.entries(theme.areas).map(([key, area]) => [
      key,
      {
        ...area,
        // Flatten vivid gradients: one solid, maximally readable stop.
        gradient: [area.container, area.container] as const,
        onContainerMuted: area.onContainer,
        decorative: "transparent",
      },
    ]),
  ) as Theme["areas"];
  return {
    ...theme,
    areas,
    colors: {
      ...theme.colors,
      background: bg,
      surface: bg,
      surfaceElevated: bg,
      surfaceVariant: bg,
      surfaceDim: bg,
      surfaceBright: bg,
      surfaceContainerLowest: bg,
      surfaceContainerLow: bg,
      surfaceContainer: bg,
      surfaceContainerHigh: bg,
      surfaceContainerHighest: bg,
      onSurface: fg,
      onSurfaceMuted: muted,
      onSurfaceVariant: fg,
      outline,
      outlineVariant: outline,
      divider: outline,
      islandSurface: bg,
      islandBorder: outline,
      glassSurface: bg,
      glassBorder: outline,
      onGlass: fg,
      badgeSurface: bg,
      onBadgeSurface: fg,
    },
    effects: {
      ...theme.effects,
      blurIntensity: 0,
      translucent: false,
      decorativeIconOpacity: 0,
      decorativeShapeOpacity: 0,
    },
  };
}
