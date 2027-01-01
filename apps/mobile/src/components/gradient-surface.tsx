import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

import type { AreaTokens } from "@study-platform/theme";

import { useLowEndMode, useTheme } from "../theme-context";
import { claimIsVivid, type EmphasisClaim, type EmphasisClaimKind } from "./emphasis-logic";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icon";
import { accentBadge } from "./ui-rhythm";

/**
 * Slice 3 M6: components rendered ON an area gradient must use the
 * area's onContainer/onContainerMuted tokens — the neutral
 * onSurfaceMuted fails AA on vivid gradients (measured 2.75-4.02).
 * GradientSurface provides the area; neutral Card resets it to
 * null so nested neutral surfaces keep neutral tokens.
 */
export const AreaSurfaceContext = createContext<AreaTokens | null>(null);

export function useAreaSurface(): AreaTokens | null {
  return useContext(AreaSurfaceContext);
}

/* Emphasis budget (theory item 1) ----------------------------------
 * One vivid gradient hero per screen; the rest demote to neutral +
 * area tint so "gradient = do now" (Von Restorff) keeps meaning.
 * Screen mounts one provider per surface; overlays that become
 * their own screen (expanded flashcard) mount a fresh provider.
 * Vivid cards claim a slot (hero > feature > bare surface, then
 * mount order — see emphasis-logic); losers render demoted.
 * Outside a provider (isolated trees) everything stays vivid.
 */
interface EmphasisBudget {
  claims: readonly EmphasisClaim[];
  register: (claim: Omit<EmphasisClaim, "order">) => void;
  unregister: (id: string) => void;
}

const EmphasisBudgetContext = createContext<EmphasisBudget | null>(null);

export function EmphasisBudgetProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState<readonly EmphasisClaim[]>([]);
  const orderRef = useRef(0);
  const register = useCallback((claim: Omit<EmphasisClaim, "order">) => {
    const order = orderRef.current;
    orderRef.current += 1;
    setClaims((previous) =>
      previous.some((entry) => entry.id === claim.id)
        ? previous
        : [...previous, { ...claim, order }],
    );
  }, []);
  const unregister = useCallback((id: string) => {
    setClaims((previous) => previous.filter((entry) => entry.id !== id));
  }, []);
  const value = useMemo(() => ({ claims, register, unregister }), [claims, register, unregister]);
  return <EmphasisBudgetContext.Provider value={value}>{children}</EmphasisBudgetContext.Provider>;
}

/**
 * Claim the screen's vivid slot. Returns true when this surface is
 * the one vivid hero; false means render neutral + area tint.
 * `kind: null` = supporting surface, never claims. Registration is
 * a layout effect so demotion lands before paint; until registered
 * the claim is optimistic-vivid (no demoted flash for the winner).
 */
export function useEmphasisClaim(kind: EmphasisClaimKind | null): boolean {
  const budget = useContext(EmphasisBudgetContext);
  const id = useId();
  const register = budget?.register;
  const unregister = budget?.unregister;
  useLayoutEffect(() => {
    if (!register || !unregister || kind === null) return;
    register({ id, kind });
    return () => unregister(id);
  }, [register, unregister, id, kind]);
  if (!budget || kind === null) return kind !== null;
  if (!budget.claims.some((claim) => claim.id === id)) return true;
  return claimIsVivid(budget.claims, id);
}

interface GradientSurfaceProps {
  area: AreaTokens;
  children: ReactNode;
  style?: ViewStyle | undefined;
  /** Oversized translucent icon bleeding off the lower-right edge. */
  decorativeIcon?: IconName | undefined;
  decorativeSize?: number | undefined;
  /** Corner radius override (hero uses shape.hero, cards shape.card). */
  radius?: number | undefined;
  /**
   * Emphasis budget: "supporting" surfaces never claim the vivid
   * slot and always render neutral + area tint (stack peeks,
   * secondary cards). Default claims as a bare surface.
   */
  emphasis?: "hero" | "supporting" | undefined;
  /** Parent card already claimed; pass its verdict, don't re-claim. */
  vivid?: boolean | undefined;
  gradient?: readonly [string, string] | undefined;
}

/**
 * Area card surface, authentic per theme (theme.components.cardStyle):
 * - goStudy "gradient": vivid diagonal gradient, decorative shapes
 *   and oversized icon (Gabriel's approved mockup, preserved).
 * - One UI "pastel": same structure, soft pastel/deep-calm stops,
 *   squircle radius, soft shadow.
 * - Liquid Glass "glass": translucent vivid tint (see-through) +
 *   specular highlight; ambient background shows through.
 * - Material 3 "tonal": flat tonal container, MD3 large radius,
 *   no gradient, no decoration.
 * - Minimalist "flat": flat gray, hairline border, nothing else.
 */
export function GradientSurface({
  area,
  children,
  style,
  decorativeIcon,
  decorativeSize = 132,
  radius,
  emphasis = "hero",
  vivid: vividProp,
  gradient,
}: GradientSurfaceProps) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const claimed = useEmphasisClaim(
    vividProp !== undefined || emphasis === "supporting" ? null : "surface",
  );
  const vivid = emphasis === "supporting" ? false : (vividProp ?? claimed);
  const { effects, components } = theme;
  // Slice 3 M9: decorative shapes/icons are pure cost on weak
  // hardware; the gradient itself (static, cheap) stays.
  const showDecoration = !lowEnd && effects.gradientEnabled && effects.decorativeShapeOpacity > 0;
  const demotedBadge = accentBadge(theme, area.accent);
  // Memoized: StyleSheet.create on every render of every card
  // was measurable JS-thread work during scroll/navigation.
  const styles = useMemo(
    () =>
      StyleSheet.create({
        surface: {
          borderRadius: radius ?? theme.shape.card,
          borderCurve: effects.cornerCurve,
          overflow: "hidden",
          backgroundColor: area.container,
          ...(components.cardStyle === "flat"
            ? { borderWidth: effects.cardBorderWidth, borderColor: theme.colors.divider }
            : null),
        },
        // Print decorative circles, bottom-right bleed: large
        // 260px=117dp at white 10%, small 150px=67dp at white 8%
        // (0.8x the theme's shape opacity), offsets -70px/-40px.
        circleLarge: {
          position: "absolute",
          width: 117,
          height: 117,
          borderRadius: theme.shape.full,
          right: -31,
          bottom: -31,
          backgroundColor: area.decorative,
          opacity: effects.decorativeShapeOpacity,
        },
        circleSmall: {
          position: "absolute",
          width: 67,
          height: 67,
          borderRadius: theme.shape.full,
          right: -18,
          bottom: -18,
          backgroundColor: area.decorative,
          opacity: effects.decorativeShapeOpacity * 0.8,
        },
        decorativeIcon: {
          position: "absolute",
          right: -26,
          bottom: -30,
          opacity: effects.decorativeIconOpacity,
          transform: [{ rotate: "-8deg" }],
        },
        content: { flex: 1 },
        // Demoted by the emphasis budget: neutral surface + area tint
        // wash + accent hairline, no gradient/decoration. Text polarity
        // still matches (onContainer is light on dark themes, dark on
        // light ones — AA verified in the emphasis guard test), and
        // the area context resets so nested rows use neutral tokens.
        demoted: {
          borderRadius: radius ?? theme.shape.card,
          borderCurve: effects.cornerCurve,
          overflow: "hidden" as const,
          backgroundColor: theme.colors.surfaceContainerLow,
          borderWidth: Math.max(1, effects.cardBorderWidth),
          borderColor: demotedBadge.borderColor,
        },
        demotedTint: {
          position: "absolute" as const,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: demotedBadge.backgroundColor,
        },
      }),
    [
      theme,
      area,
      radius,
      components.cardStyle,
      effects,
      demotedBadge.backgroundColor,
      demotedBadge.borderColor,
    ],
  );
  const decorations = showDecoration ? (
    <>
      <View style={styles.circleLarge} pointerEvents="none" />
      <View style={styles.circleSmall} pointerEvents="none" />
      {decorativeIcon && decorativeSize > 0 && effects.decorativeIconOpacity > 0 ? (
        <View style={styles.decorativeIcon} pointerEvents="none">
          <Icon name={decorativeIcon} size={decorativeSize} color={area.decorative} />
        </View>
      ) : null}
    </>
  ) : null;
  if (!vivid) {
    return (
      <GlassSurface style={{ ...styles.demoted, ...style }}>
        <View style={styles.demotedTint} pointerEvents="none" />
        <AreaSurfaceContext.Provider value={null}>
          <View style={styles.content}>{children}</View>
        </AreaSurfaceContext.Provider>
      </GlassSurface>
    );
  }
  if (components.cardStyle === "glass") {
    return (
      <GlassSurface style={{ ...styles.surface, ...style }}>
        <LinearGradient
          colors={[gradient?.[0] ?? area.gradient[0], gradient?.[1] ?? area.gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {decorations}
        <AreaSurfaceContext.Provider value={area}>
          <View style={styles.content}>{children}</View>
        </AreaSurfaceContext.Provider>
      </GlassSurface>
    );
  }
  if (!effects.gradientEnabled) {
    // One UI 9.0 neutral focus block: opaque neutral surface
    // (area.container is the neutral token there), no gradient,
    // no decoration; color lives in the icon tile/accent only.
    // The area context still carries onContainer/onContainerMuted,
    // which are the neutral ink/muted pair in this theme.
    return (
      <View style={[styles.surface, style]}>
        <AreaSurfaceContext.Provider value={area}>
          <View style={styles.content}>{children}</View>
        </AreaSurfaceContext.Provider>
      </View>
    );
  }
  return (
    <LinearGradient
      colors={[gradient?.[0] ?? area.gradient[0], gradient?.[1] ?? area.gradient[1]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.surface, style]}
    >
      {decorations}
      <AreaSurfaceContext.Provider value={area}>
        <View style={styles.content}>{children}</View>
      </AreaSurfaceContext.Provider>
    </LinearGradient>
  );
}

/** Icon tile: glass in goStudy/Liquid Glass, tonal/flat elsewhere. */
export function GlassIconTile({
  area,
  icon,
  // Print glass tile: 92px = 42dp, glyph ~44px = 21dp, radius
  // 28px = 13 (theme.shape.tile), white 18% / border 30%.
  size = 42,
  iconSize = 21,
}: {
  area?: AreaTokens | undefined;
  icon: IconName;
  size?: number;
  iconSize?: number;
}) {
  const theme = useTheme();
  // One UI 9.0: saturated Settings-style tile, white glyph — the
  // one place area color survives on a neutral focus block.
  const neutralTile = theme.components.cardStyle === "neutral" && area !== undefined;
  const tileStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: theme.shape.tile,
    borderCurve: theme.effects.cornerCurve,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    backgroundColor: neutralTile ? area.accent : (area?.glassSurface ?? theme.colors.glassSurface),
    borderWidth: neutralTile ? 0 : theme.effects.glassBorderWidth,
    borderColor: area?.glassBorder ?? theme.colors.glassBorder,
    overflow: "hidden",
  };
  const glyph = (
    <Icon
      name={icon}
      size={iconSize}
      color={neutralTile ? "#FFFFFF" : (area?.onContainer ?? theme.colors.onGlass)}
    />
  );
  if (theme.effects.translucent) {
    return (
      <GlassSurface style={tileStyle} intensityScale={0.7}>
        {glyph}
      </GlassSurface>
    );
  }
  return <View style={tileStyle}>{glyph}</View>;
}
