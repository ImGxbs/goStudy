import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Text } from "./app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";

import { PressGlow, useHaptics, usePressMotion, useReducedMotion } from "../motion";
import { resolveMotion } from "../motion-logic";
import { islandTintOpacity } from "../session/session-viva-logic";
import { formatClock } from "../services/learning-logic";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { keyboardChromeStyle, useKeyboardChromePhase } from "../ux/keyboard-chrome";
import { islandKeyboardTravelDp } from "../ux/keyboard-chrome-logic";
import { ISLAND_LENS, selectedCapsuleColor, type AmbientFamily } from "./glass-ambient-logic";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { resolveLiquidGlassSignature } from "./liquid-glass-signature-logic";
import {
  minimalistHairlineGeometry,
  resolveMinimalistSignature,
} from "./minimalist-signature-logic";
import { oneUiCollapseAnim } from "./oneui-signature";
import { resolveOneUiSignature } from "./oneui-signature-logic";
import { islandDematerialize } from "./sheet-morph-logic";
import { sheetPresenceAnim, useSheetPresenceOpen } from "./sheet-presence";
import { Icon, type IconName } from "./icon";
import {
  ISLAND_NOW_BAR_GROUPS,
  clampIslandProgress,
  islandProgressA11yNow,
  islandRestHeight,
  islandReverseScale,
  islandTransitionFraction,
  resolveIslandIndicator,
  resolveIslandMotion,
  scaleIslandMotion,
  type IslandMotionSpec,
  type IslandNowBarGroup,
} from "./island-motion-logic";

/**
 * Animated island height (Pilot A2), shared with the Screen shell so
 * the Responder pill follows the island top continuously during the
 * tabs <-> Now Bar morph — same shape, same 12dp gap, no jump and no
 * React re-render per frame (the value lives in styles, never in
 * state). The island owns every write: morph interpolation, settle
 * sync and measured rest heights. Height is a layout property, so
 * this one value runs on the JS driver; every opacity/transform in
 * the morph stays on the native driver. Module-level so it survives
 * the island unmounting (keyboard/focus mode) mid-session.
 */
export const islandHeightAnim = new Animated.Value(60);

const ISLAND_ELEVATION_HALO_TEST_ID = "island-elevation-halo";
const LIQUID_DROPLET_HALO_TEST_ID = "liquid-droplet-halo";
const LIQUID_DROPLET_HIGHLIGHT_TEST_ID = "liquid-droplet-highlight";
const LIQUID_CAPSULE_HUE_TEST_ID = "liquid-capsule-hue";
const LIQUID_ISLAND_TINT_HUE_TEST_ID = "liquid-island-tint-hue";
const MINIMALIST_HAIRLINE_TEST_ID = "minimalist-hairline";
const MINIMALIST_HAIRLINE_GHOST_TEST_ID = "minimalist-hairline-ghost";
const ISLAND_TAB_CONTENT_TEST_ID_SUFFIX = "-content";

const TAB_ICONS: Record<string, { icon: IconName; activeIcon: IconName }> = {
  index: { icon: "home-outline", activeIcon: "home" },
  study: { icon: "book-open-outline", activeIcon: "book-open" },
  practice: { icon: "target", activeIcon: "target" },
  progress: { icon: "trending-up", activeIcon: "trending-up" },
};

/** Area accent tinting the glass per tab (adaptive tint, B). */
const TAB_AREAS: Record<string, "home" | "study" | "practice" | "planning"> = {
  index: "home",
  study: "study",
  practice: "practice",
  progress: "planning",
};

/** Ambient hue family per tab (Liquid Glass identity). */
const TAB_AMBIENT: Record<string, AmbientFamily> = {
  index: "home",
  study: "study",
  practice: "practice",
  progress: "progress",
};

export interface IslandTabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<
    string,
    | { options?: { tabBarLabel?: unknown; title?: string; tabBarAccessibilityLabel?: string } }
    | undefined
  >;
  emitter: {
    emit: (event: { type: string; target: string; canPreventDefault?: boolean }) => {
      defaultPrevented?: boolean;
    };
  };
  navigateToTab: (routeKey: string) => void;
}

interface IslandTabProps {
  testID: string;
  label: string;
  accessibilityLabel: string;
  focused: boolean;
  icons: { icon: IconName; activeIcon: IconName };
  onPress: () => void;
  onLongPress: () => void;
}

const IslandTab = memo(function IslandTab({
  testID,
  label,
  accessibilityLabel,
  focused,
  icons,
  onPress,
  onLongPress,
}: IslandTabProps) {
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  // Minimalist signature: no capsule behind the label, so
  // the focused tab reads in plain ink (onSurface) and the
  // hairline under it carries the selection with weight.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const minimalist = minimalistSignature.active;
  const fadeThrough = useRef(new Animated.Value(1)).current;
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current) {
      // Pilot P2: tab content fades in place — no 8px shift, no
      // icon pop; the droplet capsule carries the travel. Reduced
      // motion keeps the same fade at the 80ms house ceiling (it
      // used to cut instantly); low-end shortens it. The selected
      // colour/weight already switched, so meaning never waits on
      // the fade.
      fadeThrough.setValue(0);
      const animation = Animated.timing(fadeThrough, {
        toValue: 1,
        // Minimalist scene 2+6: the label fade rides the
        // hairline crossfade number (150ms, standard curve),
        // identical under reduced motion and low-end — not
        // the 220/80/160 foundation split.
        duration: minimalist
          ? minimalistSignature.indicatorCrossfadeMs
          : reducedMotion
            ? 80
            : lowEnd
              ? 160
              : theme.motion.transition.fadeThroughMs,
        easing: Easing.bezier(
          ...(minimalist ? theme.motion.curve.standard : theme.motion.curve.decelerate),
        ),
        useNativeDriver: true,
      });
      animation.start();
      wasFocused.current = focused;
      return () => animation.stop();
    }
    // Interruption settle (QA MEDIUM): a theme/reduced/
    // low-end flip mid-fade re-runs this effect after the
    // cleanup stopped the animation and wasFocused already
    // flipped, so nothing restarted it — the label stayed
    // frozen dim. Land at rest instead.
    fadeThrough.stopAnimation();
    fadeThrough.setValue(1);
    wasFocused.current = focused;
  }, [
    fadeThrough,
    focused,
    lowEnd,
    minimalist,
    minimalistSignature.indicatorCrossfadeMs,
    reducedMotion,
    theme,
  ]);
  // Active indicator is the full segment covering icon + label
  // in every theme (Gabriel, 2026-12-24): Material keeps its
  // wide tonal island concept and larger glyph, but the label
  // sits INSIDE the indicator, never below an icon-only pill.
  const expressive = theme.components.expressive;
  const color = minimalist
    ? focused
      ? theme.colors.onSurface
      : theme.colors.onSurfaceMuted
    : focused
      ? theme.colors.onIslandSelected
      : expressive
        ? theme.colors.onSurfaceVariant
        : theme.colors.onSurfaceMuted;
  const labelColor = focused && expressive ? theme.colors.secondary : color;
  const labelSize =
    theme.components.navigationIconSize > 19
      ? Math.max(11, typography.caption)
      : Math.max(11, typography.caption - 1);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        tab: {
          flex: 1,
          minHeight: theme.components.tabMinHeight,
          paddingVertical: 4,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          gap: 1,
          paddingHorizontal: 2,
          overflow: "hidden",
        },
        iconSlot: {
          height: theme.components.navigationIconSlotHeight,
          alignItems: "center",
          justifyContent: "center",
        },
        label: {
          fontSize: labelSize,
          lineHeight: labelSize * 1.15,
          fontWeight: expressive ? (focused ? "700" : "500") : focused ? "700" : "600",
          textAlign: "center",
          maxWidth: "100%",
        },
      }),
    [theme, labelSize, focused, expressive],
  );
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      style={{ flex: 1 }}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="tab"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: focused }}
    >
      <Animated.View style={[styles.tab, press.style]}>
        {expressive ? null : <PressGlow press={press} color={color} />}
        <Animated.View
          testID={testID + ISLAND_TAB_CONTENT_TEST_ID_SUFFIX}
          style={{
            alignItems: "center",
            // Fade only (P2): gentler floor under reduced
            // motion; Minimalist keeps one floor (scene 6).
            opacity: fadeThrough.interpolate({
              inputRange: [0, 1],
              outputRange: [reducedMotion && !minimalist ? 0.55 : 0.35, 1],
            }),
          }}
        >
          <View style={styles.iconSlot}>
            <Icon
              name={focused ? icons.activeIcon : icons.icon}
              size={theme.components.navigationIconSize}
              color={color}
            />
          </View>
          {/* M11: no truncation at large font scales; the tab grows. */}
          <Text style={[styles.label, { color: labelColor }]}>{label}</Text>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

type IslandGroupValues = Record<
  IslandNowBarGroup,
  { opacity: Animated.Value; translateY: Animated.Value }
>;

interface NowBarLayerProps {
  /** Session running: layer is interactive and visible to TalkBack. */
  active: boolean;
  spec: IslandMotionSpec;
  groups: IslandGroupValues;
  buttonScale: Animated.Value;
  /** Measured natural content height (large-font safe target). */
  onMeasure: (height: number) => void;
}

/**
 * Sessão viva Now Bar content (Pilot A2): pulsing dot, session label,
 * timer + continuous progress, pause/resume morph. Rendered inside
 * the single island shell as one of two overlaid layers; the shell
 * drives the group cascade values. This layer subscribes to the
 * nowBar object itself (1s clock ticks re-render only this small
 * subtree, never the shell or the question list) and keeps the last
 * snapshot so the exit cascade has content to fade after the session
 * clears the store.
 */
const NowBarLayer = memo(function NowBarLayer({
  active,
  spec,
  groups,
  buttonScale,
  onMeasure,
}: NowBarLayerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const locale = useUiStore((state) => state.locale);
  const nowBar = useUiStore((state) => state.nowBar);
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const lastSnapshot = useRef(nowBar);
  useEffect(() => {
    if (nowBar) lastSnapshot.current = nowBar;
  }, [nowBar]);
  const data = nowBar ?? lastSnapshot.current;
  const paused = data?.paused ?? false;
  const progressTarget = clampIslandProgress(data?.progress ?? 0);

  // Presentation values initialise settled from the first data, so a
  // remount mid-session (keyboard/focus hide, kept-alive return)
  // shows the Now Bar as-is instead of replaying entrance motion.
  const [pulse] = useState(() => new Animated.Value(1));
  const [pauseAnim] = useState(() => new Animated.Value(paused ? 1 : 0));
  const [progressAnim] = useState(() => new Animated.Value(progressTarget));
  const specRef = useRef(spec);
  specRef.current = spec;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Pause <-> play morph (160ms; reduced 80ms fade, low-end 100ms
  // fade). The real pause state already changed on tap — this is
  // presentation only and never delays the clock freezing.
  const pauseFirstRun = useRef(true);
  useEffect(() => {
    if (pauseFirstRun.current) {
      pauseFirstRun.current = false;
      pauseAnim.setValue(paused ? 1 : 0);
      return;
    }
    const animation = Animated.timing(pauseAnim, {
      toValue: paused ? 1 : 0,
      duration: specRef.current.pauseMorphMs,
      easing: Easing.bezier(...themeRef.current.motion.curve.decelerate),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [pauseAnim, paused]);

  // Continuous progress: exact fraction, scaleX from the left edge,
  // interruptible (a new answer retargets from the current value).
  const progressFirstRun = useRef(true);
  useEffect(() => {
    if (progressFirstRun.current) {
      progressFirstRun.current = false;
      progressAnim.setValue(progressTarget);
      return;
    }
    const animation = Animated.timing(progressAnim, {
      toValue: progressTarget,
      duration: specRef.current.progressMs,
      easing: Easing.bezier(...themeRef.current.motion.curve.decelerate),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progressAnim, progressTarget]);

  // Live dot pulse. Keyed on the pause/constraint booleans only —
  // never on the nowBar object, whose 1s ticks used to restart the
  // loop every second. Pausing fades the pulse back to full opacity
  // instead of cutting it; reduced motion and low-end never pulse.
  const hasData = data !== null;
  useEffect(() => {
    if (!hasData || paused || reducedMotion || lowEnd) {
      const settle = Animated.timing(pulse, {
        toValue: 1,
        duration: reducedMotion ? 80 : 120,
        useNativeDriver: true,
      });
      settle.start();
      return () => settle.stop();
    }
    const halfMs =
      resolveMotion(themeRef.current.motion, "ambient", { reducedMotion: false }).durationMs / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: halfMs, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: halfMs, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [hasData, lowEnd, paused, pulse, reducedMotion]);

  const runningOpacity = useMemo(
    () => pauseAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [pauseAnim],
  );
  const liveDotOpacity = useMemo(
    () => Animated.multiply(runningOpacity, pulse),
    [pulse, runningOpacity],
  );
  const pauseIconScale = useMemo(
    () =>
      pauseAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [1, spec.pauseScaleFrom],
      }),
    [pauseAnim, spec.pauseScaleFrom],
  );
  const playIconScale = useMemo(
    () =>
      pauseAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [spec.pauseScaleFrom, 1],
      }),
    [pauseAnim, spec.pauseScaleFrom],
  );

  if (!data) return null;
  const timeLabel = data.remainingSeconds !== null ? formatClock(data.remainingSeconds) : "--:--";
  const liveFontSize = Math.max(11, typography.caption);
  const liveLineHeight = Math.ceil(liveFontSize * 1.3);
  const liveTextStyle = {
    color: theme.colors.onSurfaceMuted,
    fontSize: liveFontSize,
    lineHeight: liveLineHeight,
    fontWeight: "800" as const,
    letterSpacing: 1,
  };
  const dotStyle = {
    position: "absolute" as const,
    left: 0,
    top: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
  };
  return (
    <View
      pointerEvents={active ? "auto" : "none"}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      style={[StyleSheet.absoluteFill, { justifyContent: "center" }]}
    >
      <View
        onLayout={(event) => onMeasure(event.nativeEvent.layout.height)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          padding: theme.spacing.sm,
          paddingLeft: theme.spacing.md,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={{
            opacity: groups.dot.opacity,
            transform: [{ translateY: groups.dot.translateY }],
          }}
        >
          <View style={{ width: 12, height: 12 }}>
            <Animated.View
              style={{
                ...dotStyle,
                backgroundColor: theme.colors.success,
                opacity: liveDotOpacity,
              }}
            />
            <Animated.View
              style={{
                ...dotStyle,
                backgroundColor: theme.colors.warning,
                opacity: pauseAnim,
              }}
            />
          </View>
        </Animated.View>
        <Animated.View
          style={{
            flex: 1,
            minWidth: 0,
            gap: 2,
            opacity: groups.label.opacity,
            transform: [{ translateY: groups.label.translateY }],
          }}
        >
          {/* AO VIVO <-> PAUSADO fade-through with the pause morph;
              only the current label is exposed to TalkBack. */}
          <View style={{ height: liveLineHeight, justifyContent: "center" }}>
            <Animated.View
              style={{ position: "absolute", left: 0, right: 0, opacity: runningOpacity }}
              accessibilityElementsHidden={paused}
              importantForAccessibility={paused ? "no-hide-descendants" : "auto"}
            >
              <Text style={liveTextStyle}>{t("sessionViva.nowBarLive").toUpperCase()}</Text>
            </Animated.View>
            <Animated.View
              style={{ position: "absolute", left: 0, right: 0, opacity: pauseAnim }}
              accessibilityElementsHidden={!paused}
              importantForAccessibility={!paused ? "no-hide-descendants" : "auto"}
            >
              <Text style={liveTextStyle}>{t("sessionViva.nowBarPaused").toUpperCase()}</Text>
            </Animated.View>
          </View>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.body,
              fontWeight: "800",
            }}
            accessibilityLabel={t("sessionViva.nowBarLabel", {
              label: data.label,
              time: timeLabel,
              percent: formatPercent(progressTarget, locale),
            })}
          >
            {data.label}
          </Text>
          <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption }}>
            {data.detail}
          </Text>
        </Animated.View>
        <Animated.View
          style={{
            alignItems: "flex-end",
            gap: 4,
            minWidth: 76,
            opacity: groups.timer.opacity,
            transform: [{ translateY: groups.timer.translateY }],
          }}
        >
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.heading,
              fontWeight: "800",
              fontVariant: ["tabular-nums"],
            }}
          >
            {timeLabel}
          </Text>
          <View
            style={{
              width: 76,
              height: 6,
              borderRadius: 3,
              backgroundColor: theme.colors.surfaceVariant,
              overflow: "hidden",
            }}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: islandProgressA11yNow(progressTarget) }}
          >
            <Animated.View
              style={{
                height: "100%",
                width: "100%",
                borderRadius: 3,
                backgroundColor: theme.areas.practice.accent,
                transformOrigin: "0% 50%",
                transform: [{ scaleX: progressAnim }],
              }}
            />
          </View>
        </Animated.View>
        <Animated.View
          style={{
            opacity: groups.button.opacity,
            transform: [{ translateY: groups.button.translateY }, { scale: buttonScale }],
          }}
        >
          <Pressable
            {...press.handlers}
            onPress={data.onTogglePause}
            accessibilityRole="button"
            accessibilityLabel={t(paused ? "sessionViva.nowBarResume" : "sessionViva.nowBarPause")}
            style={{ minWidth: 56, minHeight: 56 }}
          >
            <Animated.View
              style={[
                press.style,
                {
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: theme.colors.primary,
                  overflow: "hidden",
                },
              ]}
            >
              <PressGlow press={press} color={theme.colors.onPrimary} />
              <View style={{ width: 26, height: 26 }}>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    opacity: runningOpacity,
                    transform: [{ scale: pauseIconScale }],
                  }}
                >
                  <Icon name="pause" size={26} color={theme.colors.onPrimary} />
                </Animated.View>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    opacity: pauseAnim,
                    transform: [{ scale: playIconScale }],
                  }}
                >
                  <Icon name="play" size={26} color={theme.colors.onPrimary} />
                </Animated.View>
              </View>
            </Animated.View>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
});

interface TabsLayerProps extends IslandTabBarProps {
  /** Session running: tabs are inert and hidden from TalkBack. */
  active: boolean;
  opacity: Animated.Value;
  translateY: Animated.Value;
  onMeasure: (height: number) => void;
}

/**
 * The 4-tab island content as an overlaid layer inside the single
 * shell. Always mounted (even during a session, at opacity 0) so its
 * measured height stays current for the return morph and the droplet
 * indicator already sits on the active tab when the tabs come back —
 * no re-slide, no replay.
 */
const TabsLayer = memo(function TabsLayer({
  state,
  descriptors,
  emitter,
  navigateToTab,
  active,
  opacity,
  translateY,
  onMeasure,
}: TabsLayerProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  const [barWidth, setBarWidth] = useState(0);
  // Pilot P2 droplet: the capsule's two edges in tab units. The
  // leading edge springs to the destination first; the trailing
  // edge waits a beat and follows on a softer spring, so the
  // capsule stretches mid-flight and settles flat (spec + tuning
  // in island-motion-logic). Transform-only, native driver, and a
  // new tap retargets both springs from wherever they are.
  const [edges] = useState(() => ({
    left: new Animated.Value(state.index),
    right: new Animated.Value(state.index + 1),
    capsuleOpacity: new Animated.Value(1),
    ghostOpacity: new Animated.Value(0),
  }));
  const [ghostIndex, setGhostIndex] = useState<number | null>(null);
  const previousIndexRef = useRef(state.index);
  const indicatorSpec = useMemo(
    () => resolveIslandIndicator({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  // Liquid Glass signature scenes 4+5: the droplet carries its
  // glass (specular highlight, area-hue halo, settle bulge) and
  // its hue crossfades with the travel instead of jumping to the
  // new area color. Other themes resolve neutral — the One UI
  // firm capsule and every other voice render exactly as before.
  // The island itself never minimises: geometry untouched.
  const liquidSignature = useMemo(
    () => resolveLiquidGlassSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  // Minimalist signature scene 2: hairline indicator, no
  // capsule, no travel — the old/new hairlines crossfade
  // in place on the same ghost/capsule opacity values the
  // reduced-motion crossfade already drives. Island stays
  // whole, 4 tabs; reduced/low-end identical (scene 6).
  const minimalistSignature = useMemo(
    () => resolveMinimalistSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  const [previousCapsuleColor, setPreviousCapsuleColor] = useState<string | null>(null);
  const capsuleHueOpacity = useRef(new Animated.Value(0)).current;
  const hueIndexRef = useRef(state.index);
  useEffect(() => {
    const target = state.index;
    const previous = previousIndexRef.current;
    previousIndexRef.current = target;
    if (indicatorSpec.mode === "crossfade" || indicatorSpec.mode === "hairline") {
      // Reduced motion: no travel, no stretch — the capsule
      // crossfades from the old tab to the new one (ghost layer
      // below) while the content fades; the selected label/icon
      // colour already carries the meaning. Minimalist hairline
      // rides the same values at its own 150ms (scene 2/6).
      edges.left.setValue(target);
      edges.right.setValue(target + 1);
      if (previous === target) {
        // Theme/constraint flip mid-crossfade: land settled, no
        // ghost capsule left frozen half-visible.
        edges.capsuleOpacity.setValue(1);
        edges.ghostOpacity.setValue(0);
        setGhostIndex(null);
        return;
      }
      setGhostIndex(previous);
      edges.capsuleOpacity.setValue(0);
      edges.ghostOpacity.setValue(1);
      const animation = Animated.parallel([
        Animated.timing(edges.capsuleOpacity, {
          toValue: 1,
          duration: indicatorSpec.crossfadeMs,
          easing: Easing.bezier(...theme.motion.curve.decelerate),
          useNativeDriver: true,
        }),
        Animated.timing(edges.ghostOpacity, {
          toValue: 0,
          duration: indicatorSpec.crossfadeMs,
          easing: Easing.bezier(...theme.motion.curve.decelerate),
          useNativeDriver: true,
        }),
      ]);
      animation.start(({ finished }) => {
        if (finished) setGhostIndex(null);
      });
      return () => animation.stop();
    }
    edges.capsuleOpacity.setValue(1);
    edges.ghostOpacity.setValue(0);
    setGhostIndex(null);
    if (indicatorSpec.mode === "timing") {
      // Low-end / Minimalist: rigid slide, both edges together —
      // shorter and simpler, never erased.
      const easing = Easing.bezier(...theme.motion.curve[indicatorSpec.timingCurveName]);
      const animation = Animated.parallel([
        Animated.timing(edges.left, {
          toValue: target,
          duration: indicatorSpec.timingMs,
          easing,
          useNativeDriver: true,
        }),
        Animated.timing(edges.right, {
          toValue: target + 1,
          duration: indicatorSpec.timingMs,
          easing,
          useNativeDriver: true,
        }),
      ]);
      animation.start();
      return () => animation.stop();
    }
    const movingRight = target >= previous;
    const lead = movingRight ? edges.right : edges.left;
    const tail = movingRight ? edges.left : edges.right;
    const leadTarget = movingRight ? target + 1 : target;
    const tailTarget = movingRight ? target : target + 1;
    const animation = Animated.parallel([
      Animated.spring(lead, {
        toValue: leadTarget,
        ...indicatorSpec.leadSpring,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(indicatorSpec.tailDelayMs),
        Animated.spring(tail, {
          toValue: tailTarget,
          ...indicatorSpec.tailSpring,
          useNativeDriver: true,
        }),
      ]),
    ]);
    animation.start();
    return () => animation.stop();
  }, [edges, indicatorSpec, state.index, theme]);
  // Island inset per theme token (print 5, Material 6...).
  const padding = theme.components.islandPadding;
  // Selected capsule: tinted glass in the area family hue in
  // Liquid Glass (AA matrix in glass-ambient-logic tests); every
  // other theme keeps its islandSelected token byte-identical.
  const capsuleColorFor = (routeName: string) =>
    theme.effects.translucent
      ? selectedCapsuleColor(TAB_AMBIENT[routeName] ?? "home", theme.dark)
      : theme.colors.islandSelected;
  const activeRouteName = state.routes[state.index]?.name ?? "index";
  const selectedColor = capsuleColorFor(activeRouteName);
  const ghostRouteName = ghostIndex !== null ? (state.routes[ghostIndex]?.name ?? "index") : null;
  const tabWidth = barWidth > 0 ? (barWidth - padding * 2) / state.routes.length : 0;
  // Droplet geometry from the two edges: translateX follows the
  // left edge, scaleX is the width in tab units (base width = one
  // tab, origin at the left edge), scaleY squashes as it stretches
  // (ranges mirror islandDropletSquashY in island-motion-logic).
  // Hue crossfade (scene 4): the outgoing area color rides the
  // droplet and fades as the new hue arrives. Reduced motion
  // already crossfades whole capsules (ghost above), so this
  // layer only joins the travelling modes.
  useEffect(() => {
    const previous = hueIndexRef.current;
    hueIndexRef.current = state.index;
    if (
      !liquidSignature.active ||
      liquidSignature.hueCrossfadeMs <= 0 ||
      indicatorSpec.mode === "crossfade" ||
      previous === state.index
    ) {
      // Interruption settle (QA grave): the cleanup stopped any
      // running hue fade, so a theme/reduced/low-end flip mid-
      // crossfade must drop the outgoing layer instead of leaving
      // it mounted over the next theme's capsule forever.
      setPreviousCapsuleColor(null);
      capsuleHueOpacity.setValue(0);
      return undefined;
    }
    setPreviousCapsuleColor(capsuleColorFor(state.routes[previous]?.name ?? "index"));
    capsuleHueOpacity.setValue(1);
    const animation = Animated.timing(capsuleHueOpacity, {
      toValue: 0,
      duration: liquidSignature.hueCrossfadeMs,
      easing: Easing.bezier(...theme.motion.curve.sheet),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setPreviousCapsuleColor(null);
    });
    return () => animation.stop();
    // capsuleColorFor reads theme tokens only; routes are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsuleHueOpacity, indicatorSpec.mode, liquidSignature, state.index, theme]);
  const dropletWidthTabs = useMemo(() => Animated.subtract(edges.right, edges.left), [edges]);
  const dropletTransform = useMemo(() => {
    const widthTabs = dropletWidthTabs;
    return [
      { translateX: Animated.multiply(edges.left, tabWidth) },
      { scaleX: widthTabs },
      {
        scaleY: widthTabs.interpolate({
          inputRange: [0.92, 1, 1.6],
          outputRange: [1 + (1 - indicatorSpec.squashY) * 0.4, 1, indicatorSpec.squashY],
          extrapolate: "clamp",
        }),
      },
      // Settle bulge (scene 5, Liquid Glass only): compression
      // overshoot swells the droplet taller as it lands.
      ...(liquidSignature.dropletSettleBulge > 1
        ? [
            {
              scaleY: widthTabs.interpolate({
                inputRange: [0.92, 1, 1.6],
                outputRange: [liquidSignature.dropletSettleBulge, 1, 1],
                extrapolate: "clamp" as const,
              }),
            },
          ]
        : []),
    ];
  }, [
    dropletWidthTabs,
    edges,
    indicatorSpec.squashY,
    liquidSignature.dropletSettleBulge,
    tabWidth,
  ]);
  return (
    <Animated.View
      pointerEvents={active ? "none" : "auto"}
      accessibilityElementsHidden={active}
      importantForAccessibility={active ? "no-hide-descendants" : "auto"}
      style={[
        StyleSheet.absoluteFill,
        { justifyContent: "center", opacity, transform: [{ translateY }] },
      ]}
    >
      <View
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setBarWidth((previous) => (Math.abs(previous - width) > 0.5 ? width : previous));
          onMeasure(height);
        }}
        style={{ flexDirection: "row", padding, position: "relative" }}
      >
        {tabWidth > 0 && minimalistSignature.active
          ? (() => {
              // Minimalist hairlines: centred under the label,
              // ink only, crossfading in place — the ghost is
              // the outgoing tab's line, never a travelling
              // capsule. Rendered under the tab content.
              const geometry = minimalistHairlineGeometry(tabWidth, minimalistSignature);
              const hairline = (index: number, opacity: Animated.Value, testID: string) => (
                <Animated.View
                  key={testID}
                  pointerEvents="none"
                  testID={testID}
                  style={{
                    position: "absolute",
                    bottom: 3,
                    left: padding + index * tabWidth + geometry.leftDp,
                    width: geometry.widthDp,
                    height: geometry.heightDp,
                    borderRadius: geometry.heightDp / 2,
                    backgroundColor: theme.colors.onSurface,
                    opacity,
                  }}
                />
              );
              return (
                <>
                  {ghostIndex !== null
                    ? hairline(ghostIndex, edges.ghostOpacity, MINIMALIST_HAIRLINE_GHOST_TEST_ID)
                    : null}
                  {hairline(state.index, edges.capsuleOpacity, MINIMALIST_HAIRLINE_TEST_ID)}
                </>
              );
            })()
          : null}
        {tabWidth > 0 &&
        !minimalistSignature.active &&
        ghostIndex !== null &&
        ghostRouteName !== null ? (
          // Reduced-motion crossfade: the old capsule fades out in
          // place (its own family hue) while the new one fades in.
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: padding,
              bottom: padding,
              left: padding + ghostIndex * tabWidth,
              width: tabWidth,
              borderRadius: Math.max(0, theme.shape.island - padding),
              backgroundColor: capsuleColorFor(ghostRouteName),
              opacity: edges.ghostOpacity,
            }}
          />
        ) : null}
        {tabWidth > 0 && liquidSignature.dropletHaloOpacity > 0 ? (
          // Droplet halo (scene 5): area hue breathing with the
          // stretch, plain translucent layer — no blur, no lens.
          <Animated.View
            pointerEvents="none"
            testID={LIQUID_DROPLET_HALO_TEST_ID}
            style={{
              position: "absolute",
              top: padding - 4,
              bottom: padding - 4,
              left: padding,
              width: tabWidth,
              borderRadius: Math.max(0, theme.shape.island - padding) + 4,
              backgroundColor: selectedColor,
              opacity: dropletWidthTabs.interpolate({
                inputRange: [1, 1.45],
                outputRange: [0, liquidSignature.dropletHaloOpacity],
                extrapolate: "clamp",
              }),
              transformOrigin: "0% 50%",
              transform: [...dropletTransform, { scaleY: 1.18 }],
            }}
          />
        ) : null}
        {tabWidth > 0 && !minimalistSignature.active ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: padding,
              bottom: padding,
              left: padding,
              width: tabWidth,
              // Concentric with the island shell (999 - inset stays capsule).
              borderRadius: Math.max(0, theme.shape.island - padding),
              backgroundColor: selectedColor,
              opacity: edges.capsuleOpacity,
              // Droplet scales from its left edge (translateX already
              // carries that edge's position).
              transformOrigin: "0% 50%",
              transform: dropletTransform,
            }}
          />
        ) : null}
        {tabWidth > 0 && liquidSignature.active && previousCapsuleColor !== null ? (
          // Outgoing hue riding the droplet (scene 4).
          <Animated.View
            pointerEvents="none"
            testID={LIQUID_CAPSULE_HUE_TEST_ID}
            style={{
              position: "absolute",
              top: padding,
              bottom: padding,
              left: padding,
              width: tabWidth,
              borderRadius: Math.max(0, theme.shape.island - padding),
              backgroundColor: previousCapsuleColor,
              opacity: capsuleHueOpacity,
              transformOrigin: "0% 50%",
              transform: dropletTransform,
            }}
          />
        ) : null}
        {tabWidth > 0 && liquidSignature.dropletHighlightOpacity > 0 ? (
          // Specular highlight travelling inside the droplet
          // (scene 5), rendered AFTER the outgoing-hue layer so
          // the opaque hue can never bury it mid-crossfade:
          // brightens and shifts toward the leading edge as it
          // stretches; counter-scaled (clamped interpolation,
          // never an unbounded divide) so the catch of light
          // keeps its shape while the capsule deforms.
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: padding,
              bottom: padding,
              left: padding,
              width: tabWidth,
              transformOrigin: "0% 50%",
              transform: dropletTransform,
            }}
          >
            <Animated.View
              pointerEvents="none"
              testID={LIQUID_DROPLET_HIGHLIGHT_TEST_ID}
              style={{
                position: "absolute",
                top: "10%",
                left: "16%",
                width: "36%",
                height: "34%",
                borderRadius: theme.shape.full,
                backgroundColor: "#FFFFFF",
                opacity: Animated.multiply(
                  edges.capsuleOpacity,
                  dropletWidthTabs.interpolate({
                    inputRange: [1, 1.45],
                    outputRange: [
                      liquidSignature.dropletHighlightOpacity * 0.28,
                      liquidSignature.dropletHighlightOpacity,
                    ],
                    extrapolate: "clamp",
                  }),
                ),
                transform: [
                  {
                    translateX: dropletWidthTabs.interpolate({
                      inputRange: [1, 1.45],
                      outputRange: [0, tabWidth * 0.16],
                      extrapolate: "clamp",
                    }),
                  },
                  {
                    scaleX: dropletWidthTabs.interpolate({
                      inputRange: [0.5, 1, 1.6],
                      outputRange: [2, 1, 0.625],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            />
          </Animated.View>
        ) : null}
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options;
          const label =
            typeof options?.tabBarLabel === "string"
              ? options.tabBarLabel
              : (options?.title ?? route.name);
          const focused = state.index === index;
          const icons = TAB_ICONS[route.name] ?? {
            icon: "circle-outline" as IconName,
            activeIcon: "circle" as IconName,
          };
          const onPress = () => {
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              haptics("selection");
              navigateToTab(route.key);
            }
          };
          return (
            <IslandTab
              key={route.key}
              testID={"tab-" + route.name}
              label={label}
              accessibilityLabel={options?.tabBarAccessibilityLabel ?? label}
              focused={focused}
              icons={icons}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: "tabLongPress", target: route.key })}
            />
          );
        })}
      </View>
    </Animated.View>
  );
});

type IslandPhase = "tabs" | "entering" | "nowbar" | "exiting";

/**
 * Floating pill "island" bottom menu (Gabriel's One UI reference):
 * detached from screen edges, icon + visible label per tab. Pilot
 * P2: the selected capsule travels as an elastic droplet (front
 * edge first, elastic tail, squash mid-flight, settle on arrival),
 * tab content fades without sliding, reduced motion crossfades
 * only, and the island stays full on scroll — it never minimises,
 * the Responder keeps its place above it. A whisper of the current
 * area's accent tints the glass (never opaque — transparency is
 * intended).
 *
 * Pilot A2: during a timed session the island morphs into the Now
 * Bar and back in ONE GlassSurface shell that never remounts (the
 * native Liquid Glass capture is never torn down mid-transition).
 * Same width, margin, capsule radius and rest position in both
 * states — only the height interpolates between the two existing
 * resting heights, the two contents crossfade/cascade inside, the
 * tint opacity interpolates between its existing values, and the
 * Responder follows the animated top (islandHeightAnim). The
 * transition keys only on the boolean nowBar !== null, so the 1s
 * clock ticks never restart it; it is interruptible and reverses
 * from its current point with proportional duration. Per-theme
 * durations/curves, reduced-motion crossfade and low-end
 * simplification resolve in island-motion-logic.
 */
export function IslandTabBar({ state, descriptors, emitter, navigateToTab }: IslandTabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Boolean only: setNowBar fires every second (clock), and the shell
  // must neither re-render nor restart the morph on those ticks.
  const active = useUiStore((state) => state.nowBar !== null);
  const setIslandHeight = useUiStore((state) => state.setIslandHeight);
  // Pilot D2: measured rest height (tabs or Now Bar) sizes the
  // keyboard exit travel; the phase drives touch/TalkBack presence.
  const islandHeight = useUiStore((state) => state.islandHeight);
  const keyboardPhase = useKeyboardChromePhase();
  const keyboardHidden = keyboardPhase === "hidden";
  const keyboardVisible = keyboardPhase === "visible";
  // Pilot P3: while a sheet is open the island dematerializes
  // under the veil (fade + slight shrink/sink; reduced motion
  // crossfades only) and rematerializes during the sheet's
  // return. While gone it is untappable, out of the TalkBack
  // tree, and its lens leaves the budget (cheap material). The
  // Responder button above the island deliberately does not
  // dematerialize, so the sheet's lens is not the only live one.
  const sheetOpen = useSheetPresenceOpen();
  // One UI signature (pilot v3): as the viewing-area title
  // collapses, the island gains elevation — a 4dp lift (the
  // Responder above keeps its place and hierarchy; the gap only
  // breathes) plus a deepening shadow halo below. Other themes
  // resolve neutral (lift 0, halo opacity 0), reduced motion
  // crossfades the halo only, low-end lifts less.
  const oneUiSignature = useMemo(
    () => resolveOneUiSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  // Liquid Glass signature scene 4: the island tint refracts the
  // new area color by crossfade instead of jumping. Neutral
  // outside Liquid Glass (One UI tint stays byte-identical).
  const liquidSignature = useMemo(
    () => resolveLiquidGlassSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  const [previousTintColor, setPreviousTintColor] = useState<string | null>(null);
  const tintHueOpacity = useRef(new Animated.Value(0)).current;
  const signatureHaloStyle = useMemo(
    () => ({
      position: "absolute" as const,
      left: 10,
      right: 10,
      top: 10,
      bottom: -2,
      borderRadius: theme.shape.island,
      backgroundColor: "#000000",
      opacity: oneUiCollapseAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, oneUiSignature.islandShadowOpacity],
        extrapolate: "clamp" as const,
      }),
      transform: [
        {
          translateY: oneUiCollapseAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, oneUiSignature.islandShadowSinkDp],
            extrapolate: "clamp" as const,
          }),
        },
      ],
    }),
    [oneUiSignature.islandShadowOpacity, oneUiSignature.islandShadowSinkDp, theme.shape.island],
  );
  const signatureLift = useMemo(
    () =>
      oneUiCollapseAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, oneUiSignature.islandLiftDp],
        extrapolate: "clamp" as const,
      }),
    [oneUiSignature.islandLiftDp],
  );
  const dematerializeStyle = useMemo(() => {
    const at = (presence: number) => islandDematerialize(presence, reducedMotion);
    return {
      opacity: sheetPresenceAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [at(0).opacity, at(1).opacity],
        extrapolate: "clamp" as const,
      }),
      transform: [
        {
          scale: sheetPresenceAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [at(0).scale, at(1).scale],
            extrapolate: "clamp" as const,
          }),
        },
        {
          translateY: sheetPresenceAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [at(0).translateY, at(1).translateY],
            extrapolate: "clamp" as const,
          }),
        },
        // Signature lift composes with the dematerialize sink;
        // both are native-driver transforms on the same node.
        { translateY: signatureLift },
      ],
    };
  }, [reducedMotion, signatureLift]);
  const spec = useMemo(
    () => resolveIslandMotion({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );

  // Animated values initialise settled for the state at mount, so a
  // remount with a session already running (kept-alive return,
  // keyboard/focus hide) shows the Now Bar settled — no replay.
  const [values] = useState(() => {
    const initialSpec = resolveIslandMotion({ themeId: theme.id, reducedMotion, lowEnd });
    const group = () => ({
      opacity: new Animated.Value(active ? 1 : 0),
      translateY: new Animated.Value(active ? 0 : initialSpec.groupShiftDp),
    });
    return {
      tabsOpacity: new Animated.Value(active ? 0 : 1),
      tabsTranslateY: new Animated.Value(active ? initialSpec.groupShiftDp : 0),
      groups: {
        dot: group(),
        label: group(),
        timer: group(),
        button: group(),
      } satisfies IslandGroupValues,
      buttonScale: new Animated.Value(active ? 1 : initialSpec.buttonScaleFrom),
      tintOpacity: new Animated.Value(
        islandTintOpacity({ glassTheme: theme.effects.translucent, nowBar: active, lowEnd }),
      ),
    };
  });

  const [phase, setPhaseState] = useState<IslandPhase>(active ? "nowbar" : "tabs");
  const phaseRef = useRef(phase);
  const setPhase = useCallback((next: IslandPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const specRef = useRef(spec);
  specRef.current = spec;
  const lowEndRef = useRef(lowEnd);
  lowEndRef.current = lowEnd;

  // Measured natural content heights per state (inner rows, so they
  // are independent of the animated shell height). Resting height is
  // measured-or-floor, which keeps large-font targets exact.
  const measuredRef = useRef<{ tabs: number | null; nowBar: number | null }>({
    tabs: null,
    nowBar: null,
  });
  const currentHeightRef = useRef(useUiStore.getState().islandHeight);
  const transitionRef = useRef<{
    startedAt: number;
    fromFraction: number;
    toFraction: number;
    durationMs: number;
    targetHeight: number;
  } | null>(null);
  const compositeRef = useRef<{ stop: () => void } | null>(null);
  const heightCompositeRef = useRef<Animated.CompositeAnimation | null>(null);

  const restHeight = useCallback((toActive: boolean) => {
    return toActive
      ? islandRestHeight(measuredRef.current.nowBar, 72)
      : islandRestHeight(measuredRef.current.tabs, themeRef.current.components.islandMinHeight);
  }, []);

  /** Settled sync: animated height + store height (scroll padding). */
  const syncRest = useCallback(
    (toActive: boolean) => {
      const height = restHeight(toActive);
      islandHeightAnim.setValue(height);
      setIslandHeight(height);
    },
    [restHeight, setIslandHeight],
  );

  /**
   * A fresh measurement landed mid-morph (first entry at large font,
   * rotation): retarget the height interpolation to the exact
   * measured height over the remaining window, so the morph never
   * ends with a layout jump.
   */
  const retargetHeight = useCallback(
    (toActive: boolean) => {
      const transition = transitionRef.current;
      if (!transition) return;
      const target = restHeight(toActive);
      if (Math.abs(target - transition.targetHeight) < 0.5) return;
      transition.targetHeight = target;
      if (specRef.current.heightSnap) {
        islandHeightAnim.setValue(target);
        return;
      }
      const elapsed = Date.now() - transition.startedAt;
      const remainingMs = Math.max(60, transition.durationMs - elapsed);
      heightCompositeRef.current?.stop();
      const animation = Animated.timing(islandHeightAnim, {
        toValue: target,
        duration: remainingMs,
        easing: Easing.bezier(...themeRef.current.motion.curve[specRef.current.curveName]),
        useNativeDriver: false,
      });
      heightCompositeRef.current = animation;
      animation.start();
    },
    [restHeight],
  );

  const handleTabsMeasure = useCallback(
    (height: number) => {
      measuredRef.current.tabs = height;
      if (phaseRef.current === "tabs") syncRest(false);
      else if (phaseRef.current === "exiting") retargetHeight(false);
    },
    [retargetHeight, syncRest],
  );
  const handleNowBarMeasure = useCallback(
    (height: number) => {
      measuredRef.current.nowBar = height;
      if (phaseRef.current === "nowbar") syncRest(true);
      else if (phaseRef.current === "entering") retargetHeight(true);
    },
    [retargetHeight, syncRest],
  );

  const runTransition = useCallback(
    (toActive: boolean) => {
      const currentSpec = specRef.current;
      const currentTheme = themeRef.current;
      compositeRef.current?.stop();
      heightCompositeRef.current?.stop();

      // Current morph fraction, so an interrupted transition reverses
      // from where it is (proportional duration), never completes
      // first and then returns.
      let fraction: number;
      if (phaseRef.current === "tabs") fraction = 0;
      else if (phaseRef.current === "nowbar") fraction = 1;
      else {
        const fromHeight = islandTransitionFraction(
          currentHeightRef.current,
          restHeight(false),
          restHeight(true),
        );
        if (fromHeight !== null) {
          fraction = fromHeight;
        } else if (transitionRef.current) {
          const previous = transitionRef.current;
          const progress = Math.max(
            0,
            Math.min(1, (Date.now() - previous.startedAt) / previous.durationMs),
          );
          fraction =
            previous.fromFraction + (previous.toFraction - previous.fromFraction) * progress;
        } else {
          fraction = toActive ? 0 : 1;
        }
      }
      const remaining = toActive ? 1 - fraction : fraction;
      const scaled = scaleIslandMotion(
        currentSpec,
        islandReverseScale(toActive ? currentSpec.enterMs : currentSpec.exitMs, remaining),
      );
      const totalMs = toActive ? scaled.enterMs : scaled.exitMs;
      const targetHeight = restHeight(toActive);
      setPhase(toActive ? "entering" : "exiting");
      transitionRef.current = {
        startedAt: Date.now(),
        fromFraction: fraction,
        toFraction: toActive ? 1 : 0,
        durationMs: totalMs,
        targetHeight,
      };

      const shellCurve = Easing.bezier(...currentTheme.motion.curve[scaled.curveName]);
      const decelerate = Easing.bezier(...currentTheme.motion.curve.decelerate);
      const accelerate = Easing.bezier(...currentTheme.motion.curve.accelerate);
      const nativeTiming = (
        value: Animated.Value,
        toValue: number,
        duration: number,
        easing: (input: number) => number,
        delay = 0,
      ) =>
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(value, { toValue, duration, easing, useNativeDriver: true }),
        ]);

      // Height: the one layout animation (JS driver, island subtree
      // only — no React state per frame, the question list and the
      // Responder read the value straight from their styles).
      if (scaled.heightSnap) {
        islandHeightAnim.setValue(targetHeight);
      } else {
        const heightAnimation = Animated.timing(islandHeightAnim, {
          toValue: targetHeight,
          duration: totalMs,
          easing: shellCurve,
          useNativeDriver: false,
        });
        heightCompositeRef.current = heightAnimation;
        heightAnimation.start();
      }

      const animations: Animated.CompositeAnimation[] = [];
      const extras: Animated.CompositeAnimation[] = [];
      if (toActive) {
        // Tabs out fast (pointer events already off from 0ms via the
        // active flag); Now Bar groups cascade in behind them.
        animations.push(nativeTiming(values.tabsOpacity, 0, scaled.tabsOutMs, accelerate));
        animations.push(
          nativeTiming(values.tabsTranslateY, scaled.exitShiftDp, scaled.tabsOutMs, accelerate),
        );
        if (fraction === 0) values.buttonScale.setValue(scaled.buttonScaleFrom);
        ISLAND_NOW_BAR_GROUPS.forEach((groupName, index) => {
          const delay = scaled.groupDelaysMs[index] ?? 0;
          animations.push(
            nativeTiming(
              values.groups[groupName].opacity,
              1,
              scaled.groupEnterMs,
              decelerate,
              delay,
            ),
          );
          animations.push(
            nativeTiming(
              values.groups[groupName].translateY,
              0,
              scaled.groupEnterMs,
              decelerate,
              delay,
            ),
          );
        });
        // Pause button scale settles on the theme gentle spring
        // (Material: spatialDefault) outside the main composite, so
        // its tail never delays the settle bookkeeping. It is
        // tappable from the start — animation never blocks the tap.
        extras.push(
          Animated.sequence([
            Animated.delay(scaled.groupDelaysMs[3]),
            scaled.buttonSpring
              ? Animated.spring(values.buttonScale, {
                  toValue: 1,
                  ...currentTheme.motion.spring.gentle,
                  useNativeDriver: true,
                })
              : Animated.timing(values.buttonScale, {
                  toValue: 1,
                  duration: scaled.groupEnterMs,
                  easing: decelerate,
                  useNativeDriver: true,
                }),
          ]),
        );
      } else {
        // Reverse cascade out, tabs rise back in behind it; the
        // indicator already sits on the active tab.
        ISLAND_NOW_BAR_GROUPS.forEach((groupName, index) => {
          const delay = scaled.groupExitDelaysMs[index] ?? 0;
          animations.push(
            nativeTiming(
              values.groups[groupName].opacity,
              0,
              scaled.groupExitMs,
              accelerate,
              delay,
            ),
          );
          animations.push(
            nativeTiming(
              values.groups[groupName].translateY,
              scaled.exitShiftDp,
              scaled.groupExitMs,
              accelerate,
              delay,
            ),
          );
        });
        extras.push(
          nativeTiming(
            values.buttonScale,
            scaled.buttonScaleFrom,
            scaled.groupExitMs,
            accelerate,
            scaled.groupExitDelaysMs[3],
          ),
        );
        animations.push(
          nativeTiming(values.tabsOpacity, 1, scaled.tabsInMs, decelerate, scaled.tabsInDelayMs),
        );
        animations.push(
          nativeTiming(values.tabsTranslateY, 0, scaled.tabsInMs, decelerate, scaled.tabsInDelayMs),
        );
      }
      // Glass tint interpolates between its existing values only
      // (islandTintOpacity); no new opacity, glass stays floating-only.
      animations.push(
        nativeTiming(
          values.tintOpacity,
          islandTintOpacity({
            glassTheme: currentTheme.effects.translucent,
            nowBar: toActive,
            lowEnd: lowEndRef.current,
          }),
          scaled.tintMs,
          shellCurve,
        ),
      );

      const composite = Animated.parallel(animations);
      compositeRef.current = {
        stop: () => {
          composite.stop();
          extras.forEach((extra) => extra.stop());
        },
      };
      extras.forEach((extra) => extra.start());
      composite.start(({ finished }) => {
        if (!finished) return;
        compositeRef.current = null;
        heightCompositeRef.current?.stop();
        heightCompositeRef.current = null;
        transitionRef.current = null;
        setPhase(toActive ? "nowbar" : "tabs");
        syncRest(toActive);
        // Theme/low-end may have changed mid-morph; land the tint on
        // the current target exactly (its animation already finished).
        values.tintOpacity.setValue(
          islandTintOpacity({
            glassTheme: themeRef.current.effects.translucent,
            nowBar: toActive,
            lowEnd: lowEndRef.current,
          }),
        );
        // Park the hidden layer at its entrance offset (invisible),
        // so the next morph rises from below instead of dropping in.
        if (toActive) {
          values.tabsTranslateY.setValue(specRef.current.groupShiftDp);
        } else {
          ISLAND_NOW_BAR_GROUPS.forEach((groupName) => {
            values.groups[groupName].translateY.setValue(specRef.current.groupShiftDp);
          });
          values.buttonScale.setValue(specRef.current.buttonScaleFrom);
        }
      });
    },
    [restHeight, setPhase, syncRest, values],
  );

  // The morph keys only on the boolean. First mount is already
  // settled (values initialised above); only real flips animate.
  const previousActiveRef = useRef(active);
  useEffect(() => {
    if (previousActiveRef.current === active) return;
    previousActiveRef.current = active;
    runTransition(active);
  }, [active, runTransition]);

  // Track the animated height for interruption fractions; stop all
  // motion on unmount (the height value itself persists module-level).
  useEffect(() => {
    const listenerId = islandHeightAnim.addListener(({ value }) => {
      currentHeightRef.current = value;
    });
    return () => {
      islandHeightAnim.removeListener(listenerId);
      compositeRef.current?.stop();
      heightCompositeRef.current?.stop();
    };
  }, []);

  // Theme/low-end change while settled: rest height floor and tint
  // target may move without a content measurement changing.
  useEffect(() => {
    if (phaseRef.current === "tabs" || phaseRef.current === "nowbar") {
      const settledActive = phaseRef.current === "nowbar";
      syncRest(settledActive);
      values.tintOpacity.setValue(
        islandTintOpacity({
          glassTheme: theme.effects.translucent,
          nowBar: settledActive,
          lowEnd,
        }),
      );
    }
  }, [theme.id, theme.effects.translucent, lowEnd, syncRest, values]);

  const { width: windowWidth, fontScale } = useWindowDimensions();
  // One UI 9.0 island: ~82% of the window, centered. At large
  // font scales it widens back toward the margins so the four
  // labels never clip (font 200% gate); other themes keep the
  // margin geometry byte-identical.
  const islandFraction = theme.components.islandWidthFraction;
  const islandInset =
    islandFraction > 0
      ? Math.max(
          theme.components.screenMargin,
          Math.min(
            (windowWidth * (1 - islandFraction)) / 2,
            windowWidth * (fontScale > 1.3 ? 0.04 : 1),
          ),
        )
      : theme.components.islandMargin;
  const activeRoute = state.routes[state.index]?.name ?? "index";
  const tintColor =
    phase === "tabs"
      ? theme.areas[TAB_AREAS[activeRoute] ?? "home"].accent
      : theme.areas.practice.accent;
  const previousTintRef = useRef(tintColor);
  useEffect(() => {
    const previous = previousTintRef.current;
    previousTintRef.current = tintColor;
    if (!liquidSignature.active || liquidSignature.hueCrossfadeMs <= 0 || previous === tintColor) {
      // Interruption settle (QA grave): cleanup stopped the fade,
      // so drop the outgoing tint instead of leaving it mounted
      // over the next theme's island forever.
      setPreviousTintColor(null);
      tintHueOpacity.setValue(0);
      return undefined;
    }
    setPreviousTintColor(previous);
    tintHueOpacity.setValue(1);
    const animation = Animated.timing(tintHueOpacity, {
      toValue: 0,
      duration: liquidSignature.hueCrossfadeMs,
      easing: Easing.bezier(...theme.motion.curve.sheet),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setPreviousTintColor(null);
    });
    return () => animation.stop();
  }, [liquidSignature, theme, tintColor, tintHueOpacity]);
  const islandBottom = Math.max(insets.bottom + 12, theme.components.islandMargin);
  // Pilot D2 keyboard exit/return on an inner wrapper: the outer
  // view carries the JS-driven morph height, so the native-driven
  // translateY/opacity must live on a separate node. Format, rest
  // position and glass shell are untouched; reduced motion fades
  // in place (travel 0). While hidden the island is untappable
  // and out of the TalkBack tree; on return it re-enters the tree
  // immediately and touch only once settled.
  const chromeStyle = useMemo(
    () =>
      keyboardChromeStyle({
        travelDp: reducedMotion
          ? 0
          : islandKeyboardTravelDp(
              Math.max(islandHeight, theme.components.islandMinHeight),
              islandBottom,
            ),
        delayFraction: 0,
        reducedMotion,
      }),
    [islandHeight, islandBottom, reducedMotion, theme.components.islandMinHeight],
  );

  return (
    <Animated.View
      style={{
        position: "absolute",
        // Floating island per theme concept; corners are a symmetric
        // capsule (shape.island 999 + circular curve) so top/bottom
        // radii always match. Width, margin and rest position are
        // the approved geometry in both states; only height moves.
        left: islandInset,
        right: islandInset,
        bottom: islandBottom,
        // Floor guard for the first frame before measurement syncs;
        // both resting heights already sit at or above it.
        minHeight: theme.components.islandMinHeight,
        height: islandHeightAnim,
      }}
    >
      <Animated.View
        style={[{ flex: 1 }, dematerializeStyle]}
        pointerEvents={sheetOpen ? "none" : "auto"}
        accessibilityElementsHidden={sheetOpen}
        importantForAccessibility={sheetOpen ? "no-hide-descendants" : "auto"}
      >
        <Animated.View
          style={[{ flex: 1 }, chromeStyle]}
          pointerEvents={keyboardVisible ? "auto" : "none"}
          accessibilityElementsHidden={keyboardHidden}
          importantForAccessibility={keyboardHidden ? "no-hide-descendants" : "auto"}
        >
          {/* One UI signature shadow halo: deepens and sinks as
              the title collapses (elevation gain). Opacity/
              transform only, never blur; neutral (invisible) in
              every other theme and at rest. */}
          <Animated.View
            pointerEvents="none"
            testID={ISLAND_ELEVATION_HALO_TEST_ID}
            style={signatureHaloStyle}
          />
          <GlassSurface
            nativeLiquidGlass
            lensRole={ISLAND_LENS}
            cheapMaterial={sheetOpen}
            style={{
              flex: 1,
              backgroundColor: theme.colors.islandSurface,
              borderRadius: theme.shape.island,
              borderCurve: "circular",
              borderWidth: theme.components.navigationBorderWidth,
              borderColor: theme.colors.islandBorder,
              overflow: "hidden",
              ...shadowStyle(theme, theme.elevation.level3),
            }}
            intensityScale={1.35}
            accessibilityRole="tablist"
          >
            {/* Adaptive tint behind the glass: current area accent at a
              whisper opacity so vivid cards passing underneath never
              fight the labels. The glass stays translucent. Print
              island is solid: no tint overlay outside the translucent
              glass theme (also one less layer). */}
            {theme.effects.translucent ? (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  backgroundColor: tintColor,
                  opacity: values.tintOpacity,
                }}
              />
            ) : null}
            {theme.effects.translucent && liquidSignature.active && previousTintColor !== null ? (
              <Animated.View
                pointerEvents="none"
                testID={LIQUID_ISLAND_TINT_HUE_TEST_ID}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  backgroundColor: previousTintColor,
                  opacity: Animated.multiply(values.tintOpacity, tintHueOpacity),
                }}
              />
            ) : null}
            <TabsLayer
              state={state}
              descriptors={descriptors}
              emitter={emitter}
              navigateToTab={navigateToTab}
              active={active}
              opacity={values.tabsOpacity}
              translateY={values.tabsTranslateY}
              onMeasure={handleTabsMeasure}
            />
            {active || phase !== "tabs" ? (
              <NowBarLayer
                active={active}
                spec={spec}
                groups={values.groups}
                buttonScale={values.buttonScale}
                onMeasure={handleNowBarMeasure}
              />
            ) : null}
          </GlassSurface>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}
