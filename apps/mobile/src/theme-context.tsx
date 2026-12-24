import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";

import { getTheme, resolveTheme, type Theme, type TypographyTokens } from "@study-platform/theme";

import { applyHighContrast } from "./product/slice7-theme";
import { resolveLowEnd } from "./services/device-profile-logic";
import { useUiStore } from "./store/ui-store";

const ThemeContext = createContext<Theme>(getTheme("initial-dark"));

export function ThemeProvider({ children }: { children: ReactNode }) {
  const themeId = useUiStore((state) => state.themeId);
  // Stage 10: "system" follows the OS light/dark setting live; every
  // other id resolves to its fixed token set. Switching is a pure
  // re-render with new tokens — no restart, no navigation change.
  // Pre-APK M5: app.json userInterfaceStyle=automatic + the
  // expo-system-ui plugin make useColorScheme() reflect the OS in
  // the standalone APK (forced "dark" masked it; Expo Go could not
  // prove it). The root-view background follows the active theme so
  // transitions/overscroll never reveal the native default.
  const systemDark = useColorScheme() !== "light";
  // Slice 7 alto contraste preset: maximal-contrast token override
  // over whichever theme is active (identity hues kept for accents).
  const highContrast = useUiStore((state) => state.highContrast);
  const theme = useMemo(() => {
    const resolved = resolveTheme(themeId, systemDark);
    return highContrast ? applyHighContrast(resolved) : resolved;
  }, [themeId, systemDark, highContrast]);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.colors.background).catch(() => undefined);
  }, [theme.colors.background]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * Theme typography with the user's in-app font scale applied to every
 * size (Stage 3). React Native still applies the OS font scale on top
 * (allowFontScaling stays at its default true), so both multiply.
 */
export function useTypography(): TypographyTokens {
  const theme = useTheme();
  const fontScale = useUiStore((state) => state.fontScale);
  // Slice 7 leitura fácil: at least the large scale + taller lines,
  // without overwriting the student's own font-size choice.
  const easyReading = useUiStore((state) => state.easyReading);
  return useMemo(() => {
    const t = theme.typography;
    const scale = easyReading ? Math.max(fontScale, 1.15) : fontScale;
    // Display tiers cap their in-app growth: at fontScale 1.3 a
    // 36sp display would otherwise reach ~47sp before the OS scale
    // multiplies again. Reading/body sizes scale fully — that is
    // the accessibility intent — display only needs to stay loud.
    // Heading caps too: it titles half-width grid cards, where
    // 19sp x 1.3 broke single words ("Flashcards") mid-word.
    const displayScale = Math.min(scale, 1.15);
    return {
      ...t,
      lineHeightMultiplier: easyReading
        ? Math.max(t.lineHeightMultiplier, 1.55)
        : t.lineHeightMultiplier,
      readingLineHeightMultiplier: easyReading
        ? Math.max(t.readingLineHeightMultiplier, 1.55)
        : t.readingLineHeightMultiplier,
      display: t.display * displayScale,
      title: t.title * displayScale,
      heading: t.heading * displayScale,
      body: t.body * scale,
      label: t.label * scale,
      caption: t.caption * scale,
      headline: t.headline * displayScale,
      questionStem: t.questionStem * scale,
      questionAlternative: t.questionAlternative * scale,
      questionBaseText: t.questionBaseText * scale,
      questionMeta: t.questionMeta * scale,
    };
  }, [theme, fontScale, easyReading]);
}

/**
 * Slice 3 M9: effective low-end mode (manual override + weak-device
 * detection). Components use it to drop native blur, heavy
 * animation and decorative effects automatically on weak hardware.
 */
export function useLowEndMode(): boolean {
  const mode = useUiStore((state) => state.lowEndMode);
  const deviceWeak = useUiStore((state) => state.deviceWeak);
  return resolveLowEnd(mode, deviceWeak);
}
