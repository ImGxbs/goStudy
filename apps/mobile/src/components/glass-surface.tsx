import { BlurTargetView, BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import {
  Component,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  type AccessibilityRole,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";

import type { Theme } from "@study-platform/theme";

import { sanitizeNativeViewStyle, staticNativeColor } from "../native-color";
import { useReducedMotion } from "../motion";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme } from "../theme-context";
import {
  ambientColorsFor,
  ambientOpacityScale,
  applyGlassIntensityToTint,
  GLASS_INTENSITY_PARAMS,
  resolveLensBudget,
  type AmbientFamily,
  type LensEntry,
  type LensRole,
} from "./glass-ambient-logic";
import {
  glassTintToArgbHex,
  isFunctionalGlassLayer,
  shouldUseNativeBlur,
  shouldUseNativeLiquidGlass,
  withAlpha,
  type GlassMaterialLayer,
} from "./glass-logic";
import { celebrationAmbientAnim, useCelebrationAmbientActive } from "./celebration-ambient";
import { resolveLiquidGlassSignature } from "./liquid-glass-signature-logic";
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
 * Ambient identity state (Liquid Glass ambient, Gabriel
 * 2027-01-01): which area family paints the colorful background,
 * whether it is calm (answering/exam: desaturated, dimmer, still
 * edges) and an optional subject color leading the family. The
 * Screen shell provides it from the route + question chrome;
 * island/sheet read it to tint their glass from the same family.
 * Other themes ignore it (no ambient colors, no cost).
 */
export interface AmbientState {
  family: AmbientFamily;
  calm: boolean;
  subjectColor?: string | null;
}

const AmbientContext = createContext<AmbientState>({ family: "home", calm: false });

export function AmbientFamilyProvider({
  family,
  calm,
  subjectColor,
  children,
}: AmbientState & { children: ReactNode }) {
  const value = useMemo(
    () => ({ family, calm, subjectColor: subjectColor ?? null }),
    [family, calm, subjectColor],
  );
  return <AmbientContext.Provider value={value}>{children}</AmbientContext.Provider>;
}

export function useAmbientState(): AmbientState {
  return useContext(AmbientContext);
}

/**
 * Inside-sheet downgrade: a functional glass surface provides
 * this to its children, so buttons/chips living ON glass render
 * tint+rim only — no glass-on-glass, no second lens, no stacked
 * blur (disciplined glass, sketch 05/06).
 */
const InsideGlassContext = createContext(false);

/**
 * Lens budget registry (max 3 live refraction lenses: island,
 * primary action, top bar; while a sheet holds a slot, only
 * sheet + primary — fix B). Mounted once at the app root;
 * surfaces past the budget degrade to cheap blur-only. Without
 * a provider (isolated renders/tests) every candidate is
 * allowed, exactly as before.
 */
interface LensBudgetActions {
  register: (id: string, role: LensRole) => void;
  unregister: (id: string) => void;
}

// Actions and the allowed set MUST live in separate contexts.
// Registration changes `allowed`; if the effect that registers
// depended on an object whose identity changes with `allowed`,
// its cleanup would unregister, change `allowed` again, and
// re-register forever (Maximum update depth, S24+ 2027-01-01).
const LensBudgetActionsContext = createContext<LensBudgetActions | null>(null);
const LensBudgetAllowedContext = createContext<ReadonlySet<string> | null>(null);

export function LensBudgetProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<readonly LensEntry[]>([]);
  const seqRef = useRef(0);
  const register = useCallback((id: string, role: LensRole) => {
    setEntries((previous) => {
      const existing = previous.find((entry) => entry.id === id);
      if (existing && existing.role === role) return previous;
      const seq = existing ? existing.seq : (seqRef.current += 1);
      return [...previous.filter((entry) => entry.id !== id), { id, role, seq }];
    });
  }, []);
  const unregister = useCallback((id: string) => {
    setEntries((previous) =>
      previous.some((entry) => entry.id === id)
        ? previous.filter((entry) => entry.id !== id)
        : previous,
    );
  }, []);
  const allowed = useMemo(() => resolveLensBudget(entries), [entries]);
  // register/unregister are stable useCallbacks, so this object
  // identity never changes across registrations.
  const actions = useMemo(() => ({ register, unregister }), [register, unregister]);
  return (
    <LensBudgetActionsContext.Provider value={actions}>
      <LensBudgetAllowedContext.Provider value={allowed}>
        {children}
      </LensBudgetAllowedContext.Provider>
    </LensBudgetActionsContext.Provider>
  );
}

/**
 * Register a live-lens candidate and learn whether the budget
 * allows it. Layout-effect registration lands before paint.
 * No provider = allowed (isolated renders/tests, as before).
 */
export function useLensBudget(role: LensRole, candidate: boolean): boolean {
  const actions = useContext(LensBudgetActionsContext);
  const allowed = useContext(LensBudgetAllowedContext);
  const lensId = useId();
  useLayoutEffect(() => {
    if (!actions || !candidate) return undefined;
    actions.register(lensId, role);
    return () => actions.unregister(lensId);
  }, [actions, candidate, lensId, role]);
  return !actions || (allowed?.has(lensId) ?? false);
}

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
  /**
   * Lens-budget role for nativeLiquidGlass surfaces. Island,
   * primary action and sheet/top-bar win the 3 live lenses;
   * everything else degrades to blur-only when the budget is full.
   */
  lensRole?: LensRole | undefined;
  /**
   * Pilot P3 "barato no gesto" (Gabriel's choice): while the
   * surface moves (sheet morph/drag/return, island under an open
   * sheet) the material is tint/blur-only — no live refraction
   * capture. Native lens renders refraction 0 (the frosted
   * blur-only path), iOS system glass switches to style "none",
   * and the surface leaves the lens budget; refraction turns on
   * when the caller reports settled. Toggling NEVER changes the
   * tree shape, so sheet content/scroll/form state cannot remount
   * when the lens lights. Expo Go fallback is already cheap.
   */
  cheapMaterial?: boolean | undefined;
  /**
   * Fix B (mounted sheet): keep holding the lens-budget slot
   * while cheapMaterial renders refraction 0. A sheet is cheap
   * during its morph (partial sheets included), drag, internal
   * scroll and return, but its slot must stay occupied the
   * whole time — otherwise the island/top bar re-enter the
   * budget behind the veil, dispute the window capture against
   * the transformed sheet and flash. Registration only; the
   * material itself stays cheap.
   */
  holdLensBudget?: boolean | undefined;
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
  lensRole = "other",
  cheapMaterial = false,
  holdLensBudget = false,
  specular = true,
  onLayout,
  accessibilityRole,
  pointerEvents,
}: GlassSurfaceProps) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const blurTarget = useContext(BlurTargetContext);
  const insideGlass = useContext(InsideGlassContext);
  // Intensity controls ONLY Liquid Glass (translucent) glass:
  // Claro/Equilibrado/Opaco. One UI frosted and every other theme
  // never read it, so their material is byte-identical.
  const glassIntensity = useUiStore((state) => state.glassIntensity);
  const intensity = theme.effects.translucent
    ? GLASS_INTENSITY_PARAMS[glassIntensity]
    : GLASS_INTENSITY_PARAMS.balanced;
  const opaqueGlass = theme.effects.translucent && !intensity.lens;
  const { effects } = theme;
  // nativeLiquidGlass is itself a functional-layer opt-in (island /
  // Now Bar); every other caller must say so explicitly.
  const functional = isFunctionalGlassLayer(material) || nativeLiquidGlass;
  // Glass-on-glass is forbidden: nested functional surfaces keep
  // tint+rim only (inside-sheet buttons, sheet close/primary).
  // Liquid Glass only: One UI frosted keeps its sheet buttons
  // exactly as shipped (its material is blur, not a lens).
  const downgraded = functional && insideGlass && theme.effects.translucent;
  const lensCandidate =
    nativeLiquidGlass &&
    functional &&
    !downgraded &&
    !opaqueGlass &&
    // Cheap surfaces leave the budget, unless they hold their
    // slot on purpose (mounted sheet, fix B): registered, so
    // island/top bar stay evicted, but refraction stays 0 below.
    (!cheapMaterial || holdLensBudget) &&
    theme.effects.translucent;
  const lensAllowed = useLensBudget(lensRole, lensCandidate);
  // expo-blur 58.0.7 Android: a BlurView whose intensity never
  // changes after mount may never apply its radius to the blur
  // controller created when the target id lands (expo/expo#55859).
  // Nudging blurReductionFactor once after mount re-applies the
  // radius through the native setter; visually identical (4.5 -> 4).
  const [armed, setArmed] = useState(false);
  const useBlur = shouldUseNativeBlur({
    optIn: nativeBlur && functional && !downgraded && !opaqueGlass,
    translucent: effects.translucent,
    frostedBlur: effects.frostedBlur,
    blurIntensity: effects.blurIntensity * intensity.blurScale,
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
  // Intensity tint: clearer/opaque glass, AA scrim floor inside
  // applyGlassIntensityToTint. Only functional translucent glass;
  // content surfaces and other themes keep their exact tokens.
  const flatStyleInput = StyleSheet.flatten(style);
  // Fix A (morph glitch, device video 2027-01-01): while cheap
  // (morph/drag/return/internal scroll) the tint is FULLY opaque.
  // The native backdrop bounds ignore the morph scale, so the
  // captured backdrop samples below the visual sheet and the
  // wrong-sampled region showed through the 0.92 tint as a white
  // flash. Alpha 1 paints over it; glass lights on settle, as
  // "barato no gesto" always promised. Bypasses intensity (Claro
  // would cap alpha at 0.97 and leak the bad sample again).
  const cheapOpaque =
    cheapMaterial &&
    functional &&
    (effects.translucent || effects.frostedBlur) &&
    typeof flatStyleInput?.backgroundColor === "string";
  const effectiveStyle: ViewStyle | undefined = cheapOpaque
    ? {
        ...flatStyleInput,
        backgroundColor: withAlpha(flatStyleInput.backgroundColor as string, 1),
      }
    : functional && effects.translucent && typeof flatStyleInput?.backgroundColor === "string"
      ? {
          ...flatStyleInput,
          backgroundColor: applyGlassIntensityToTint(
            flatStyleInput.backgroundColor,
            glassIntensity,
            theme.dark,
          ),
        }
      : style;
  const flatFallback = StyleSheet.flatten(effectiveStyle);
  const solidifiedStyle =
    effects.frostedBlur && lowEnd && typeof flatFallback?.backgroundColor === "string"
      ? { ...flatFallback, backgroundColor: withAlpha(flatFallback.backgroundColor, 0.97) }
      : effectiveStyle;
  const wrappedChildren = functional ? (
    <InsideGlassContext.Provider value>{children}</InsideGlassContext.Provider>
  ) : (
    children
  );
  // Animated.View (not View) so a caller may pass a JS-driver
  // animated radius — the Material container transform morphs
  // the sheet's top radius 24 -> 36. Static styles render
  // identically in every theme.
  const fallback = (
    <Animated.View
      style={glassRim ? [solidifiedStyle, glassRim] : solidifiedStyle}
      onLayout={onLayout}
      accessibilityRole={accessibilityRole}
      pointerEvents={pointerEvents}
    >
      {specularLine}
      {wrappedChildren}
    </Animated.View>
  );
  // iOS 26 real Liquid Glass: system material with refraction.
  // Both availability checks + error boundary; any miss renders
  // the translucent fallback above. Never set opacity < 1 on a
  // GlassView ancestor (Apple guidance) — press motion scales.
  const useSystemGlass =
    functional &&
    !downgraded &&
    !opaqueGlass &&
    effects.translucent &&
    !lowEnd &&
    Platform.OS === "ios" &&
    isLiquidGlassAvailable() &&
    isGlassEffectAPIAvailable();
  // Barato no gesto: style "none" is tint-only (the style
  // background carries it), animated so the lens lights softly
  // on settle instead of popping. Same tree shape; memoized so
  // re-renders never restart the material animation.
  const systemGlassStyle = useMemo(
    () =>
      cheapMaterial
        ? { style: "none" as const, animate: true, animationDuration: 0.18 }
        : { style: GLASS_REGULAR, animate: true, animationDuration: 0.18 },
    [cheapMaterial],
  );
  if (useSystemGlass) {
    return (
      <GlassBlurBoundary fallback={fallback}>
        <GlassView
          glassEffectStyle={systemGlassStyle}
          colorScheme={theme.dark ? "dark" : "light"}
          onLayout={onLayout}
          accessibilityRole={accessibilityRole}
          pointerEvents={pointerEvents}
          style={sanitizeNativeViewStyle(
            StyleSheet.flatten(glassRim ? [effectiveStyle, glassRim] : effectiveStyle),
            theme.dark,
          )}
        >
          {wrappedChildren}
        </GlassView>
      </GlassBlurBoundary>
    );
  }
  const useNativeLiquidGlass = shouldUseNativeLiquidGlass({
    optIn: nativeLiquidGlass && functional && !downgraded && !opaqueGlass,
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
    const flatStyle = StyleSheet.flatten(effectiveStyle);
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
            // Budget excess = cheap blur-only (refraction 0, the
            // One UI frosted path); intensity scales the lens.
            refraction={
              effects.frostedBlur || !lensAllowed || cheapMaterial
                ? 0
                : glassRefraction * intensity.refractionScale
            }
            blurRadius={effects.frostedBlur ? 12 : glassBlurRadius * intensity.blurScale}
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
            {wrappedChildren}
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
            glassRim
              ? [effectiveStyle, styles.blurClip, glassRim]
              : [effectiveStyle, styles.blurClip],
          ),
          theme.dark,
        )}
      >
        {specularLine}
        {wrappedChildren}
      </BlurView>
    </GlassBlurBoundary>
  );
}

/**
 * Colorful ambient background behind glass screens: the goStudy
 * identity the glass lens floats over (Gabriel, sketches
 * 2027-01-01). The hue family follows the area/tab (AmbientState
 * from the Screen shell), crossfading on change; calm while
 * answering/exam (desaturated + dimmer, still edges, never behind
 * reading text — reading cards are near-opaque standard material).
 * One pre-composed memoized layer per stop set (gradient + 4 soft
 * blobs, shared geometry); crossfade keeps at most two layers and
 * only during the transition. Renders nothing in themes without
 * ambient colors; Reduce Transparency keeps it (identity intact,
 * glass opaque) because dynamic-colors no longer strips it.
 * Low-end: plain background, as before.
 */
const AmbientLayer = memo(function AmbientLayer({
  colors,
  opacity,
  fullRadius,
}: {
  colors: readonly [string, string, string, string];
  opacity: number;
  fullRadius: number;
}) {
  const blobs = [
    { color: colors[0], size: 340, top: -120, left: -110 },
    { color: colors[1], size: 300, top: 180, right: -130 },
    { color: colors[2], size: 280, bottom: 60, left: -120 },
    { color: colors[3], size: 260, bottom: -110, right: -90 },
  ] as const;
  return (
    <View style={styles.ambient} pointerEvents="none">
      <LinearGradient
        colors={[...colors] as [string, string, ...string[]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { opacity: opacity * 0.55 }]}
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
            borderRadius: fullRadius,
            backgroundColor: blob.color,
            opacity: opacity * 0.22,
            ...("top" in blob ? { top: blob.top } : { bottom: blob.bottom }),
            ...("left" in blob ? { left: blob.left } : { right: blob.right }),
          }}
        />
      ))}
    </View>
  );
});

export function AmbientBackground() {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const reducedMotion = useReducedMotion();
  const ambient = useAmbientState();
  const { ambientColors, ambientOpacity } = theme.effects;
  const hasAmbient = !lowEnd && ambientColors.length > 0 && ambientOpacity > 0;
  // Family stops only in the translucent identity theme (and its
  // reduce-transparency solid variant, which keeps ambientColors);
  // any other theme with ambient tokens keeps its own stops.
  const stops = useMemo<readonly [string, string, string, string] | null>(() => {
    if (!hasAmbient) return null;
    if (theme.id === "liquid-glass" || theme.id === "liquid-glass-light") {
      return ambientColorsFor(ambient.family, theme.dark, {
        calm: ambient.calm,
        subjectColor: ambient.subjectColor,
      });
    }
    const [a, b, c, d] = ambientColors;
    return [a ?? "#000000", b ?? a ?? "#000000", c ?? a ?? "#000000", d ?? a ?? "#000000"];
  }, [hasAmbient, theme.id, theme.dark, ambient, ambientColors]);
  const opacity = ambientOpacity * ambientOpacityScale(ambient.calm);
  const stopsKey = stops ? stops.join("|") : "";
  const celebrationActive = useCelebrationAmbientActive();
  // Liquid Glass signature scene 4: through the area crossfade
  // the ambient blobs drift against each other (outgoing layer
  // slides one way, incoming settles from the other), so the
  // color visibly crosses instead of dissolving in place.
  // Transform-only on the existing fade; reduced motion and
  // low-end resolve drift 0 (crossfade only / no ambient).
  const liquidSignature = resolveLiquidGlassSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const ambientDriftDp = liquidSignature.ambientDriftDp;
  // Spec constant consumed (was dead): Liquid Glass crosses at
  // its signature duration (450ms, 80ms reduced); other ambient
  // themes keep the house 450/80 pair byte-identical.
  const ambientCrossfadeMs = liquidSignature.active
    ? liquidSignature.ambientCrossfadeMs
    : reducedMotion
      ? 80
      : 450;
  const [previous, setPrevious] = useState<{
    stops: readonly [string, string, string, string];
    opacity: number;
  } | null>(null);
  const fade = useRef(new Animated.Value(1)).current;
  const lastKeyRef = useRef(stopsKey);
  const lastStopsRef = useRef(stops);
  const lastOpacityRef = useRef(opacity);
  // Mirror + generation counter: an interrupted crossfade (rapid
  // A-B-C, reduced/low-end toggle mid-fade) must never leave the
  // previous layer mounted or the fade stuck below 1, and a stale
  // completion callback must never clear a newer transition.
  const previousRef = useRef<typeof previous>(null);
  const transitionRef = useRef(0);
  const setPreviousLayer = useCallback((layer: typeof previous) => {
    previousRef.current = layer;
    setPrevious(layer);
  }, []);
  useEffect(() => {
    if (stopsKey === lastKeyRef.current) {
      // Same stops: only reduced/low-end toggled (or a re-render
      // with a fresh stops identity/opacity). The cleanup stopped
      // any running fade, so settle it and drop the previous
      // layer instead of leaving both stuck mid-crossfade.
      if (previousRef.current) {
        transitionRef.current += 1;
        fade.setValue(1);
        setPreviousLayer(null);
      }
      return undefined;
    }
    const from = lastStopsRef.current;
    const fromOpacity = lastOpacityRef.current;
    lastKeyRef.current = stopsKey;
    if (!from || !stops || lowEnd) {
      transitionRef.current += 1;
      setPreviousLayer(null);
      fade.setValue(1);
      return undefined;
    }
    // Rapid A-B-C: the newest target crossfades over the layer it
    // replaced (B), replacing any older previous layer — at most
    // two layers ever mount, and only the latest fade can clear.
    const transition = (transitionRef.current += 1);
    setPreviousLayer({ stops: from, opacity: fromOpacity });
    fade.setValue(0);
    const animation = Animated.timing(fade, {
      toValue: 1,
      // Pilot P4: the ambient calms by crossfade as the session
      // starts; reduced motion keeps the crossfade, just at the
      // 80ms house ceiling — never a dry swap, and the calm
      // ambient is static while answering either way.
      duration: ambientCrossfadeMs,
      easing: Easing.bezier(0.32, 0.72, 0, 1),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && transitionRef.current === transition) {
        setPreviousLayer(null);
      }
    });
    return () => animation.stop();
    // stops/opacity are read through refs (synced below) so an
    // identity/opacity-only change cannot interrupt the fade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopsKey, reducedMotion, lowEnd, fade, setPreviousLayer, ambientCrossfadeMs]);
  // Ref sync runs after the transition effect above (declaration
  // order), so a stops change still sees the outgoing stops as
  // `from`, while same-key renders keep the refs current.
  useEffect(() => {
    lastStopsRef.current = stops;
    lastOpacityRef.current = opacity;
  });
  if (!stops) return null;
  return (
    <View style={styles.ambient} pointerEvents="none">
      {previous ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              // Overscan by the drift (QA leve): the layer is
              // wider than the screen, so sliding it never
              // exposes a bare strip at the trailing edge.
              left: -ambientDriftDp,
              right: -ambientDriftDp,
              transform: [
                {
                  translateX: fade.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, ambientDriftDp],
                    extrapolate: "clamp",
                  }),
                },
              ],
            },
          ]}
          pointerEvents="none"
        >
          <AmbientLayer
            colors={previous.stops}
            opacity={previous.opacity}
            fullRadius={theme.shape.full}
          />
        </Animated.View>
      ) : null}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            left: -ambientDriftDp,
            right: -ambientDriftDp,
            opacity: fade,
            transform: [
              {
                translateX: fade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-ambientDriftDp, 0],
                  extrapolate: "clamp",
                }),
              },
            ],
          },
        ]}
        pointerEvents="none"
      >
        <AmbientLayer colors={stops} opacity={opacity} fullRadius={theme.shape.full} />
      </Animated.View>
      {/* Pilot P6: the ambient responds warm for ~1.2s when a
          simulado/booklet finishes, then calms (celebration-
          ambient.ts). One contained gold layer over the identity
          stops, Liquid Glass only, opacity on the native driver;
          at rest the pulse is 0 and the layer is unmounted. Reduced/low-end never trigger it. */}
      {celebrationActive && (theme.id === "liquid-glass" || theme.id === "liquid-glass-light") ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: celebrationAmbientAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0, theme.dark ? 0.34 : 0.22],
                extrapolate: "clamp",
              }),
            },
          ]}
        >
          <LinearGradient
            colors={["#F59E0B", "#DB2777", "#0D9488"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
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
