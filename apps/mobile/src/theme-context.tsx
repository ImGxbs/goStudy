import * as SystemUI from "expo-system-ui";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Platform,
  StyleSheet,
  useColorScheme,
  type AppStateStatus,
} from "react-native";

import {
  getTheme,
  resolveTheme,
  type CubicBezier,
  type Theme,
  type TypographyTokens,
} from "@study-platform/theme";

import { applyDynamicColors, applyReduceTransparency } from "./dynamic-colors";
import { staticNativeColor } from "./native-color";
import { applyHighContrast } from "./product/slice7-theme";
import { resolveLowEnd } from "./services/device-profile-logic";
import { useUiStore } from "./store/ui-store";
import {
  resolveThemeTransition,
  retargetThemeTransition,
  shouldAnimateThemeTransition,
  themeTransitionSignature,
  veilOpacityAt,
  type ThemeTransitionAppState,
} from "./theme-transition-logic";

const ThemeContext = createContext<Theme>(getTheme("initial-dark"));

export function ThemeProvider({ children }: { children: ReactNode }) {
  const themeId = useUiStore((state) => state.themeId);
  // Stage 10: "system" follows the OS light/dark setting live; every
  // other id resolves to its fixed token set. Switching is a pure
  // re-render with new tokens — no restart, no navigation change.
  // Pilot C B front 3: the state still swaps instantly; only the
  // perception is animated, by ThemeTransitionVeil below (root veil
  // in the previous background color fading over the new theme).
  // Pre-APK M5: app.json userInterfaceStyle=automatic + the
  // expo-system-ui plugin make useColorScheme() reflect the OS in
  // the standalone APK (forced "dark" masked it; Expo Go could not
  // prove it). The root-view background follows the active theme so
  // transitions/overscroll never reveal the native default.
  const systemDark = useColorScheme() !== "light";
  // Slice 7 alto contraste preset: maximal-contrast token override
  // over whichever theme is active (identity hues kept for accents).
  const highContrast = useUiStore((state) => state.highContrast);
  // HIG Reduce Transparency: Liquid Glass solidifies (opaque
  // surfaces, no blur/refraction; ambient identity intact)
  // instead of bypassing the setting
  // with custom opacity. iOS-only signal; false elsewhere.
  const [reduceTransparency, setReduceTransparency] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduceTransparency,
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  const theme = useMemo(() => {
    // System pseudo-theme follows OS appearance + platform design
    // language; dynamic system colors (Material You wallpaper
    // palette, One UI palette accent, iOS system colors) layer
    // over the static tokens with graceful fallback (Expo Go safe:
    // RN core PlatformColor, no native module).
    const resolved = resolveTheme(themeId, systemDark, Platform.OS);
    const dynamic = applyDynamicColors(resolved, Platform.OS, Platform.Version);
    const material = applyReduceTransparency(dynamic, reduceTransparency);
    return highContrast ? applyHighContrast(material) : material;
  }, [themeId, systemDark, highContrast, reduceTransparency]);
  useEffect(() => {
    // Dynamic background is a native color value, not a hex string;
    // expo-system-ui only accepts strings, so skip it then (the
    // screen shell already paints the dynamic background).
    if (typeof theme.colors.background !== "string") return;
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
    const scaleType = (scaleMap: typeof t.scale) =>
      Object.fromEntries(
        Object.entries(scaleMap).map(([role, style]) => {
          const factor =
            role.startsWith("display") || role.startsWith("headline") || role === "titleLarge"
              ? displayScale
              : scale;
          return [
            role,
            { ...style, fontSize: style.fontSize * factor, lineHeight: style.lineHeight * factor },
          ];
        }),
      ) as typeof t.scale;
    return {
      ...t,
      scale: scaleType(t.scale),
      emphasizedScale: scaleType(t.emphasizedScale),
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

/* Pilot C B front 3: theme-change veil -------------------------------
 * Mounted once at the root (app/_layout.tsx), above navigation and
 * glass sheets, pointerEvents="none" so touch is never blocked and
 * the picker stays tappable mid-fade. The theme state has already
 * swapped when this paints: the veil is the PREVIOUS theme's static
 * background at 0.60 opacity fading to 0 with the destination
 * theme's duration/curve (theme-transition-logic). Content stays
 * neutral/opaque under it — no glass is added, so no glass-on-glass
 * when entering/leaving Liquid Glass; its material mounts/unmounts
 * with the swap and the veil covers the pop. Hero/island morph is
 * deliberately not done here: hero and island are not on screen at
 * picker-tap time (Settings stacks over the tabs), and the island
 * stays exactly as approved; emphasis lands on the visible swatch
 * instead (theme-picker.tsx).
 *
 * The error boundary replaces this whole subtree with its fallback,
 * so the safe-theme fallback never animates: on retry this remounts
 * and the boot-settle guard suppresses the first change. Stored-
 * theme restore on launch and OS flips delivered after backgrounding
 * are suppressed the same way (shouldAnimateThemeTransition).
 */

interface ThemeVeil {
  id: string;
  /** Previous (or intermediate, when interrupted) static background. */
  color: string;
  startOpacity: number;
  durationMs: number;
  curve: CubicBezier;
  startedAtMs: number;
  /**
   * "armed" paints the static start opacity in the same commit as
   * the theme swap (no un-veiled frame); the effect then hands over
   * to the native-driven Animated value at the same opacity.
   */
  phase: "armed" | "running";
}

interface ThemeVeilState {
  signature: string;
  /** Static background of the currently painted theme. */
  background: string;
  veil: ThemeVeil | null;
}

function normalizeAppState(
  status: AppStateStatus | string | null | undefined,
): ThemeTransitionAppState {
  return status === "active" || status === "background" || status === "inactive"
    ? status
    : "unknown";
}

export function ThemeTransitionVeil({
  reducedMotion,
  lowEnd,
}: {
  reducedMotion: boolean;
  lowEnd: boolean;
}) {
  const theme = useTheme();
  // Dynamic system colors are not interpolable and expo native views
  // reject them; the veil paints the static fallback, like the
  // navigation theme in _layout.
  const background = staticNativeColor(
    theme.colors.background,
    theme.dark ? "#0B0714" : "#FFFFFF",
    theme.dark,
  );
  const signature = themeTransitionSignature(theme.id, theme.dark, background);
  const [appState, setAppState] = useState<ThemeTransitionAppState>(() =>
    normalizeAppState(AppState.currentState),
  );
  const mountedAtRef = useRef(Date.now());
  const foregroundAtRef = useRef<number | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const [state, setState] = useState<ThemeVeilState>(() => ({
    signature,
    background,
    veil: null,
  }));

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const normalized = normalizeAppState(next);
      if (normalized === "active") foregroundAtRef.current = Date.now();
      setAppState(normalized);
    });
    return () => subscription.remove();
  }, []);

  // Adjust state during render (React's derived-state pattern) so the
  // veil is part of the same commit as the swapped theme — an effect
  // would paint one un-veiled frame of the new theme first.
  if (state.signature !== signature) {
    const now = Date.now();
    const animate = shouldAnimateThemeTransition({
      signatureChanged: true,
      appState,
      msSinceMount: now - mountedAtRef.current,
      msSinceForeground: foregroundAtRef.current === null ? null : now - foregroundAtRef.current,
    });
    let veil: ThemeVeil | null = null;
    if (animate) {
      const spec = resolveThemeTransition(theme.id, theme.motion, {
        reducedMotion,
        lowEnd,
      });
      // Interruptible: a tap mid-fade retargets from the veil's
      // current analytic opacity, in the intermediate theme's
      // background color (state.background), never back to peak.
      const retarget = state.veil
        ? retargetThemeTransition({
            currentOpacity: veilOpacityAt({
              elapsedMs: now - state.veil.startedAtMs,
              durationMs: state.veil.durationMs,
              peakOpacity: state.veil.startOpacity,
              curve: state.veil.curve,
            }),
            spec,
          })
        : { startOpacity: spec.veilPeakOpacity, durationMs: spec.durationMs };
      if (retarget.durationMs > 0 && retarget.startOpacity > 0.001) {
        veil = {
          id: `${signature}@${now}`,
          color: state.background,
          startOpacity: retarget.startOpacity,
          durationMs: retarget.durationMs,
          curve: spec.curve,
          startedAtMs: now,
          phase: "armed",
        };
      }
    }
    // Record the new signature either way: a suppressed change
    // (boot restore, background OS flip) must not replay later.
    setState({ signature, background, veil });
  }

  const veil = state.veil;
  useEffect(() => {
    if (!veil) {
      animationRef.current?.stop();
      animationRef.current = null;
      return;
    }
    if (veil.phase !== "armed") return;
    animationRef.current?.stop();
    opacity.setValue(veil.startOpacity);
    const animation = Animated.timing(opacity, {
      toValue: 0,
      duration: veil.durationMs,
      easing: Easing.bezier(veil.curve[0], veil.curve[1], veil.curve[2], veil.curve[3]),
      useNativeDriver: true,
    });
    animationRef.current = animation;
    setState((previous) =>
      previous.veil?.id === veil.id
        ? { ...previous, veil: { ...previous.veil, phase: "running" } }
        : previous,
    );
    animation.start(({ finished }) => {
      // An interrupted animation reports finished=false and the
      // newer veil (different id) owns the overlay by then.
      if (!finished) return;
      setState((previous) =>
        previous.veil?.id === veil.id ? { ...previous, veil: null } : previous,
      );
    });
  }, [veil, opacity]);

  useEffect(
    () => () => {
      animationRef.current?.stop();
    },
    [],
  );

  if (!veil) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: veil.color,
          opacity: veil.phase === "armed" ? veil.startOpacity : opacity,
          zIndex: 999,
        },
      ]}
    />
  );
}
