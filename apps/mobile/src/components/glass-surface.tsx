import { BlurTargetView, BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Platform,
  StyleSheet,
  View,
  type AccessibilityRole,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";

import type { Theme } from "@study-platform/theme";

import { sanitizeNativeViewStyle, staticNativeColor } from "../native-color";
import { useLowEndMode, useTheme } from "../theme-context";
import {
  glassTintToArgbHex,
  isFunctionalGlassLayer,
  shouldUseNativeBlur,
  shouldUseNativeLiquidGlass,
  withAlpha,
  type GlassMaterialLayer,
} from "./glass-logic";
import { isNativeLiquidGlassAvailable, NativeLiquidGlassView } from "./native-liquid-glass";

/**
 * Liquid Glass material (theme authenticity + crash fix 2026-12-22).
 *
 * ROOT CAUSE of the S24+ crash: the previous implementation wrapped
 * the WHOLE app in one BlurTargetView and mounted a BlurView for
 * nearly every surface (cards, chips, buttons, tiles — often nested)
 * INSIDE that target. Dimezis BlurView forbids exactly this: "The
 * BlurTarget may not contain a BlurView that targets the same
 * BlurTarget" — the target snapshot recursively contains the blur
 * views targeting it, which crashes native rendering.
 *
 * Safe architecture now:
 * 1. Each Screen mounts `AmbientBlurTarget`: a BlurTargetView that
 *    contains ONLY the ambient background, as a sibling BEHIND the
 *    screen content. No BlurView ever lives inside its target.
 * 2. Native BlurView is opt-in (`nativeBlur`) for at most two static
 *    surfaces per screen (header action, sticky bar). Every other
 *    glass surface — cards, island, chips, buttons, tiles, fields —
 *    is the translucent fallback: low-alpha surface + specular
 *    highlight over the ambient background. It is genuinely
 *    see-through (content/ambient shows through), just not blurred,
 *    and it cannot crash.
 * 3. Each native-blur surface sits behind an error boundary that
 *    latches to the translucent fallback if rendering ever throws.
 * 4. Android < 31 / no target / non-glass themes: plain token views,
 *    zero blur cost.
 * 5. iOS 26+: the real system material via expo-glass-effect
 *    GlassView (UIGlassEffect — refraction/lensing + specular,
 *    included in Expo Go), gated by BOTH availability checks
 *    (isLiquidGlassAvailable + isGlassEffectAPIAvailable, the
 *    latter guards iOS 26 betas that crash) and the same error
 *    boundary. Reduce Transparency solidifies the theme upstream
 *    (theme-context), so glass never renders against the setting.
 *    Android approximation: translucent tier + specular top rim +
 *    dark refraction edge on EVERY glass surface (island, cards,
 *    buttons, chips), native blur only on the opted-in static
 *    surfaces — dozens of BlurViews in lists caused the crash/lag
 *    history, so the blur budget stays at ~2-3 per screen.
 * 6. Android native Liquid Glass prototype (2026-12-25): only the
 *    island opts in here (Responder has its own pill). In a native
 *    build on Android 13+ the local module captures the real content
 *    behind the island and refracts it with an AGSL SDF lens;
 *    Android 12 gets captured backdrop + GPU blur. Expo Go, low-end,
 *    reduce-transparency/high-contrast and any native failure keep
 *    the translucent fallback above. Cards/chips never opt in.
 * 7. Apple layer criterion (2026-12-26): `material` defaults to
 *    "content" — cards, chips, buttons, fields, lists, tiles,
 *    badges, skeletons and scrolling header controls render the
 *    standard material (neutral, more opaque tokens, one hairline,
 *    no specular rim, no system glass, no native blur). Only the
 *    floating functional layer passes "functional": island, Now
 *    Bar, Responder, sticky bar, sheet shell, floating actions.
 * 8. Drawers + floating buttons (2026-12-27, Gabriel: only the
 *    island followed the Apple standard; drawers and some buttons
 *    should too): sheet shells (GlassSheet), FAB, return pill and
 *    the buttons that live on that floating layer (sheet primary =
 *    glass-prominent tint, sheet close = regular glass circle)
 *    opt into the same native AGSL lens as the island. Content
 *    inside a sheet (chips, cells, rows) stays standard material —
 *    no glass stacked on glass. Expo Go keeps the regular-glass
 *    fallback: near-opaque sheet fill + specular light catch.
 */

type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

/** HIG regular glass variant (adaptive, legible) — never "clear"
    mixed in the same context. */
const GLASS_REGULAR = "regular" as const;

const BlurTargetContext = createContext<BlurTargetRef | null>(null);

/**
 * Per-screen ambient blur target. Renders the background + ambient
 * colors inside a BlurTargetView positioned behind `children`, and
 * provides its ref to opted-in GlassSurfaces among the children.
 * The children are SIBLINGS of the target, never inside it — that
 * separation is what makes native blur safe (see header comment).
 * Mounted in every theme so theme switches never remount screens;
 * in non-glass themes the ambient layer renders nothing.
 */
export function AmbientBlurTarget({
  backgroundColor,
  children,
}: {
  // Dynamic system colors arrive as native color values.
  backgroundColor: ViewStyle["backgroundColor"];
  children: ReactNode;
}) {
  const targetRef = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <BlurTargetContext.Provider value={targetRef}>
      <View style={styles.fill}>
        {/* Dynamic system colors must NOT land on BlurTargetView's
            own style: its native backgroundColor prop rejects
            PlatformColor objects ("ReadableNativeMap cannot be
            cast to double", S24+ Material theme). A plain RN View
            inside the target paints the dynamic background into
            the blur snapshot instead. */}
        <BlurTargetView ref={targetRef} style={styles.ambientTarget}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor }]} />
          <AmbientBackground />
        </BlurTargetView>
        {children}
      </View>
    </BlurTargetContext.Provider>
  );
}

/**
 * Latches a native-blur surface to its translucent fallback if the
 * BlurView subtree ever throws while rendering, so a glass surface
 * can never take the app down with it.
 */
export class GlassBlurBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error("[goStudy] glass blur failed; using translucent fallback", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Soft-shadow style from theme tokens paired with an elevation dp.
 * Perf: the default goStudy theme is flat (elevation tokens 0,
 * shadowOpacity 0 — exactly like the prints), so this returns a
 * bare { elevation: 0 } and no card pays shadow rendering while
 * scrolling. On Android the shadow* props are dropped entirely
 * (elevation alone drives the native shadow; carrying both made
 * HWUI rasterize a second blurred shadow per card) and elevation
 * is capped at 4dp — deeper shadows on dozens of scrolling cards
 * were a concrete lag cause, and 4dp still separates floaters.
 */
export function shadowStyle(theme: Theme, elevationDp: number): ViewStyle {
  if (theme.effects.shadowOpacity <= 0 || elevationDp <= 0) {
    return { elevation: 0 };
  }
  if (Platform.OS === "android") {
    return { elevation: Math.min(elevationDp, 4) };
  }
  return {
    shadowColor: theme.colors.shadow,
    shadowOpacity: theme.effects.shadowOpacity,
    shadowRadius: theme.effects.shadowRadius,
    shadowOffset: { width: 0, height: theme.effects.shadowOffsetY },
  };
}

interface GlassSurfaceProps {
  children?: ReactNode;
  style?: ViewStyle | undefined;
  /**
   * Apple layer criterion. Default "content": standard material,
   * never Liquid Glass, system glass, native blur or specular rim.
   * Only floating navigation/control/presentation surfaces pass
   * "functional" (island, Now Bar, Responder, sticky bar, sheet
   * shell, floating primary action).
   */
  material?: GlassMaterialLayer | undefined;
  /** Multiplier on the theme blur intensity (native-blur surfaces). */
  intensityScale?: number | undefined;
  /**
   * Opt into a real native BlurView. ONLY for static surfaces inside
   * a Screen's AmbientBlurTarget (header action, sticky bar). Every
   * other surface stays translucent fallback — see header comment.
   */
  nativeBlur?: boolean | undefined;
  /**
   * Opt into the local Android AGSL Liquid Glass module. Floating
   * functional layer only (island, Now Bar, FAB, return pill,
   * sheet shell, sheet buttons); never list/card surfaces
   * (capture + shader budget).
   */
  nativeLiquidGlass?: boolean | undefined;
  /** Backdrop blur radius (dp) for the native lens. Sheets pass a
      strong frost (16); small controls keep the 5dp default. */
  glassBlurRadius?: number | undefined;
  /** Lens refraction strength for the native lens (default 1). */
  glassRefraction?: number | undefined;
  /** Specular rim width (dp) for the native lens (default ~1). */
  glassRimWidth?: number | undefined;
  /** Specular top-edge highlight (glass light catch). */
  specular?: boolean | undefined;
  onLayout?: ((event: LayoutChangeEvent) => void) | undefined;
  accessibilityRole?: AccessibilityRole | undefined;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only" | undefined;
}

/**
 * A surface that is glass in the Liquid Glass theme and a plain
 * token-colored view in every other theme. Callers pass their normal
 * surface style (background, radius, border, padding); in glass mode
 * the background token is already low-alpha rgba, so the ambient
 * background (and, for the island, scrolling content) shows through.
 * Native blur only when `nativeBlur` is set and the safety policy in
 * glass-logic allows it; otherwise translucent fallback.
 */
export function GlassSurface({
  children,
  style,
  material = "content",
  intensityScale = 1,
  nativeBlur = false,
  nativeLiquidGlass = false,
  glassBlurRadius = 5,
  glassRefraction = 1,
  glassRimWidth,
  specular = true,
  onLayout,
  accessibilityRole,
  pointerEvents,
}: GlassSurfaceProps) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const blurTarget = useContext(BlurTargetContext);
  const { effects } = theme;
  // nativeLiquidGlass is itself a functional-layer opt-in (island /
  // Now Bar); every other caller must say so explicitly.
  const functional = isFunctionalGlassLayer(material) || nativeLiquidGlass;
  // expo-blur 58.0.7 Android: a BlurView whose intensity never
  // changes after mount may never apply its radius to the blur
  // controller created when the target id lands (expo/expo#55859).
  // Nudging blurReductionFactor once after mount re-applies the
  // radius through the native setter; visually identical (4.5 -> 4).
  const [armed, setArmed] = useState(false);
  const useBlur = shouldUseNativeBlur({
    optIn: nativeBlur && functional,
    translucent: effects.translucent,
    frostedBlur: effects.frostedBlur,
    blurIntensity: effects.blurIntensity,
    hasTarget: blurTarget !== null,
    platform: Platform.OS,
    platformVersion: Platform.Version,
    failed: false, // GlassBlurBoundary latches failures to fallback
    lowEnd,
  });
  // Perf: only blur surfaces pay the armed second render; every
  // other card/chip/button (all themes, low-end) renders once.
  useEffect(() => {
    if (!useBlur) return;
    const frame = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(frame);
  }, [useBlur]);
  // Perf: the specular gradient is one LinearGradient per glass
  // surface; a hub mounts dozens. Only the floating functional
  // layer keeps the light-catch line (island fallback, sticky bar,
  // FAB, return pill, sheet shell, sheet buttons — a handful per
  // screen, never scrolling cards).
  const specularLine =
    effects.translucent && functional && specular && !lowEnd ? (
      <LinearGradient
        colors={["transparent", theme.colors.specular, "transparent"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        pointerEvents="none"
        style={[styles.specular, { height: effects.specularWidth }]}
      />
    ) : null;
  // Specular rim + refraction edge on every glass surface, at
  // zero extra views: bright top border catches the light, dark
  // bottom border reads as the lens edge. (The gradient line
  // above stays only on native-blur surfaces — one LinearGradient
  // per scrolling card was measurable scroll cost.)
  // Single edge owner: the specular/refraction rim is functional
  // glass only, and never stacks on a caller border (double-border
  // bug). Content surfaces keep exactly their standard-material
  // hairline; native glass keeps the shader rim alone.
  const callerBorderWidth = StyleSheet.flatten(style)?.borderWidth;
  const glassRim: ViewStyle | null =
    effects.translucent && functional && specular && !callerBorderWidth
      ? {
          borderTopWidth: Math.max(1, effects.specularWidth),
          borderTopColor: theme.colors.specular,
          borderBottomWidth: 1,
          borderBottomColor: theme.dark ? "rgba(0,0,0,0.35)" : "rgba(16,36,62,0.18)",
        }
      : null;
  // Frosted without blur (low-end): the translucent tint alone
  // would leave sharp content behind the labels, so the same
  // tint solidifies near-opaque. Expo Go keeps the sketched
  // translucency (no blur there either, but full hardware).
  const flatFallback = StyleSheet.flatten(style);
  const solidifiedStyle =
    effects.frostedBlur && lowEnd && typeof flatFallback?.backgroundColor === "string"
      ? { ...flatFallback, backgroundColor: withAlpha(flatFallback.backgroundColor, 0.97) }
      : style;
  const fallback = (
    <View
      style={glassRim ? [solidifiedStyle, glassRim] : solidifiedStyle}
      onLayout={onLayout}
      accessibilityRole={accessibilityRole}
      pointerEvents={pointerEvents}
    >
      {specularLine}
      {children}
    </View>
  );
  // iOS 26 real Liquid Glass: system material with refraction.
  // Both availability checks + error boundary; any miss renders
  // the translucent fallback above. Never set opacity < 1 on a
  // GlassView ancestor (Apple guidance) — press motion scales.
  const useSystemGlass =
    functional &&
    effects.translucent &&
    !lowEnd &&
    Platform.OS === "ios" &&
    isLiquidGlassAvailable() &&
    isGlassEffectAPIAvailable();
  if (useSystemGlass) {
    return (
      <GlassBlurBoundary fallback={fallback}>
        <GlassView
          glassEffectStyle={GLASS_REGULAR}
          colorScheme={theme.dark ? "dark" : "light"}
          onLayout={onLayout}
          accessibilityRole={accessibilityRole}
          pointerEvents={pointerEvents}
          style={sanitizeNativeViewStyle(
            StyleSheet.flatten(glassRim ? [style, glassRim] : style),
            theme.dark,
          )}
        >
          {children}
        </GlassView>
      </GlassBlurBoundary>
    );
  }
  const useNativeLiquidGlass = shouldUseNativeLiquidGlass({
    optIn: nativeLiquidGlass && functional,
    translucent: effects.translucent,
    frostedBlur: effects.frostedBlur,
    platform: Platform.OS,
    platformVersion: Platform.Version,
    lowEnd,
    nativeAvailable: isNativeLiquidGlassAvailable,
    failed: false, // GlassBlurBoundary latches failures to fallback
  });
  if (useNativeLiquidGlass) {
    // Single edge owner (0.3 double-border bug): the AGSL shader
    // draws the only rim. The fallback glassRim (bright top + dark
    // bottom border) and the caller's RN border must NOT stack on
    // top of it — RN borders also inset the absolute native layer,
    // so its rim landed a few px inside the wrapper border and
    // read as a second parallel outline on the S24+. The boundary
    // fallback above keeps style + glassRim, so a native failure
    // still gets its border back.
    const flatStyle = StyleSheet.flatten(style);
    const tint = glassTintToArgbHex(
      staticNativeColor(flatStyle?.backgroundColor, theme.colors.islandSurface, theme.dark),
    );
    // Foreground OUTSIDE the native glass view (0.3 device bug,
    // twice): RN children mounted inside the custom ExpoView never
    // painted on the S24+ (island/Responder icons+labels invisible,
    // touches fine), and guarding the capture traversal did not
    // change that. So the native view is now a childless absolute
    // backdrop layer and the foreground is a plain RN sibling above
    // it. The native coordinator hides this whole wrapper during
    // backdrop capture, so neither layer ghosts into the backdrop.
    const {
      flexDirection,
      alignItems,
      justifyContent,
      gap,
      rowGap,
      columnGap,
      padding,
      paddingHorizontal,
      paddingVertical,
      paddingTop,
      paddingBottom,
      paddingLeft,
      paddingRight,
      paddingStart,
      paddingEnd,
      ...wrapperStyle
    } = flatStyle ?? {};
    return (
      <GlassBlurBoundary fallback={fallback}>
        <View
          onLayout={onLayout}
          accessibilityRole={accessibilityRole}
          pointerEvents={pointerEvents}
          style={sanitizeNativeViewStyle(
            {
              ...wrapperStyle,
              backgroundColor: "transparent",
              // Border zeroed: shader owns the edge (see above).
              // borderRadius/borderCurve stay for clipping.
              borderWidth: 0,
              borderTopWidth: 0,
              borderBottomWidth: 0,
              borderLeftWidth: 0,
              borderRightWidth: 0,
              borderStartWidth: 0,
              borderEndWidth: 0,
              borderColor: "transparent",
            },
            theme.dark,
          )}
        >
          <NativeLiquidGlassView
            cornerRadius={
              typeof flatStyle?.borderRadius === "number" ? flatStyle.borderRadius : 999
            }
            topCornerRadius={
              typeof flatStyle?.borderTopLeftRadius === "number"
                ? flatStyle.borderTopLeftRadius
                : typeof flatStyle?.borderTopRightRadius === "number"
                  ? flatStyle.borderTopRightRadius
                  : typeof flatStyle?.borderRadius === "number"
                    ? flatStyle.borderRadius
                    : 999
            }
            bottomCornerRadius={
              typeof flatStyle?.borderBottomLeftRadius === "number"
                ? flatStyle.borderBottomLeftRadius
                : typeof flatStyle?.borderBottomRightRadius === "number"
                  ? flatStyle.borderBottomRightRadius
                  : typeof flatStyle?.borderRadius === "number"
                    ? flatStyle.borderRadius
                    : 999
            }
            tintColor={tint}
            dark={theme.dark}
            // One UI 9.0 frosted: backdrop blur only — refraction
            // 0 and a hairline rim, never the Liquid Glass lens.
            refraction={effects.frostedBlur ? 0 : glassRefraction}
            blurRadius={effects.frostedBlur ? Math.max(glassBlurRadius, 20) : glassBlurRadius}
            rimWidth={effects.frostedBlur ? 0.5 : glassRimWidth}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View
            style={{
              flexGrow: 1,
              flexShrink: 1,
              alignSelf: "stretch",
              zIndex: 1,
              flexDirection,
              alignItems,
              justifyContent,
              gap,
              rowGap,
              columnGap,
              padding,
              paddingHorizontal,
              paddingVertical,
              paddingTop,
              paddingBottom,
              paddingLeft,
              paddingRight,
              paddingStart,
              paddingEnd,
            }}
          >
            {children}
          </View>
        </View>
      </GlassBlurBoundary>
    );
  }
  if (!useBlur || blurTarget === null) {
    return fallback;
  }
  return (
    <GlassBlurBoundary fallback={fallback}>
      <BlurView
        blurTarget={blurTarget}
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={Math.min(100, Math.round(effects.blurIntensity * intensityScale))}
        blurReductionFactor={armed ? 4 : 4.5}
        tint={effects.blurTint}
        onLayout={onLayout}
        accessibilityRole={accessibilityRole}
        pointerEvents={pointerEvents}
        style={sanitizeNativeViewStyle(
          StyleSheet.flatten(
            glassRim ? [style, styles.blurClip, glassRim] : [style, styles.blurClip],
          ),
          theme.dark,
        )}
      >
        {specularLine}
        {children}
      </BlurView>
    </GlassBlurBoundary>
  );
}

/**
 * Colorful ambient background behind glass screens: a diagonal
 * multi-stop gradient plus soft color blobs, at the theme's ambient
 * opacity over the deep background. This is what shows through the
 * translucent cards/island and gives the blur its color. Renders
 * nothing in themes without ambient colors.
 */
export function AmbientBackground() {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  // Slice 3 M9: ambient gradient + blobs are decorative GPU work;
  // low-end glass sits on the plain background (contrast improves).
  if (lowEnd) return null;
  const { ambientColors, ambientOpacity } = theme.effects;
  if (ambientColors.length === 0 || ambientOpacity <= 0) return null;
  const blobs = [
    { color: ambientColors[0], size: 340, top: -120, left: -110 },
    { color: ambientColors[1] ?? ambientColors[0], size: 300, top: 180, right: -130 },
    { color: ambientColors[2] ?? ambientColors[0], size: 280, bottom: 60, left: -120 },
    { color: ambientColors[3] ?? ambientColors[0], size: 260, bottom: -110, right: -90 },
  ];
  return (
    <View style={styles.ambient} pointerEvents="none">
      <LinearGradient
        colors={[...ambientColors] as [string, string, ...string[]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { opacity: ambientOpacity * 0.55 }]}
      />
      {/* One disc per blob (was three stacked discs each = 12
          translucent layers under every glass screen). */}
      {blobs.map((blob, index) => (
        <View
          key={index}
          pointerEvents="none"
          style={{
            position: "absolute",
            width: blob.size,
            height: blob.size,
            borderRadius: theme.shape.full,
            backgroundColor: blob.color,
            opacity: ambientOpacity * 0.22,
            ...(blob.top !== undefined ? { top: blob.top } : { bottom: blob.bottom ?? 0 }),
            ...(blob.left !== undefined ? { left: blob.left } : { right: blob.right ?? 0 }),
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  ambientTarget: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  blurClip: { overflow: "hidden" },
  specular: {
    position: "absolute",
    top: 0,
    left: 12,
    right: 12,
    zIndex: 1,
  },
  ambient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
});
