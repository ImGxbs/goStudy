import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";

import { PressGlow, useHaptics, usePressMotion, useReducedMotion } from "../motion";
import { resolveMotion } from "../motion-logic";
import {
  ISLAND_FADE_THROUGH_PX,
  islandJellyScaleX,
  islandTintOpacity,
} from "../session/session-viva-logic";
import { formatClock } from "../services/learning-logic";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface, shadowStyle } from "./glass-surface";
import { Icon, type IconName } from "./icon";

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
  const reduced = reducedMotion || lowEnd;
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const pop = useRef(new Animated.Value(1)).current;
  const fadeThrough = useRef(new Animated.Value(1)).current;
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current && !reduced) {
      pop.setValue(
        1 - resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).maxScaleDeviation,
      );
      fadeThrough.setValue(0);
      const animation = Animated.parallel([
        Animated.spring(pop, {
          toValue: 1,
          ...resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).spring,
          useNativeDriver: true,
        }),
        // Sessão viva: content fade-through with an 8px shift.
        Animated.timing(fadeThrough, {
          toValue: 1,
          duration: theme.motion.transition.fadeThroughMs,
          useNativeDriver: true,
        }),
      ]);
      animation.start();
      wasFocused.current = focused;
      return () => animation.stop();
    }
    wasFocused.current = focused;
  }, [fadeThrough, focused, pop, reduced, theme]);
  // MD3 navigation bar: indicator pill sits behind the icon only;
  // the label stays onSurface. Segment themes color both.
  const pill = theme.components.navigationIndicator === "pill";
  const color = focused ? theme.colors.onIslandSelected : theme.colors.onSurfaceMuted;
  const labelColor = pill && focused ? theme.colors.onSurface : color;
  // Print island tab: icon glyph 42px = 19dp, label 25px =
  // 11dp (bold only when selected, muted otherwise). MD3 pill
  // themes keep their 32dp icon slot + caption label.
  const labelSize = pill ? Math.max(11, typography.caption) : Math.max(11, typography.caption - 1);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        tab: {
          flex: 1,
          minHeight: 50,
          paddingVertical: 4,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          gap: 1,
          paddingHorizontal: 2,
          overflow: "hidden",
        },
        iconSlot: {
          height: pill ? 32 : 24,
          alignItems: "center",
          justifyContent: "center",
        },
        label: {
          fontSize: labelSize,
          lineHeight: labelSize * 1.15,
          fontWeight: focused ? "700" : "600",
          textAlign: "center",
          maxWidth: "100%",
        },
      }),
    [theme, pill, labelSize, focused],
  );
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      style={{ flex: 1 }}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="tab"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: focused }}
    >
      <Animated.View style={[styles.tab, press.style]}>
        <PressGlow press={press} color={color} />
        <Animated.View
          style={{
            alignItems: "center",
            opacity: fadeThrough.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [
              {
                translateY: fadeThrough.interpolate({
                  inputRange: [0, 1],
                  outputRange: [reduced ? 0 : ISLAND_FADE_THROUGH_PX, 0],
                }),
              },
            ],
          }}
        >
          <Animated.View style={[styles.iconSlot, { transform: [{ scale: pop }] }]}>
            <Icon
              name={focused ? icons.activeIcon : icons.icon}
              size={pill ? 23 : 19}
              color={color}
            />
          </Animated.View>
          {/* M11: no truncation at large font scales; the tab grows. */}
          <Text style={[styles.label, { color: labelColor }]}>{label}</Text>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

/**
 * Sessão viva Now Bar: during a timed session (simulado/Desafie-se)
 * the island morphs into a live pill — pulsing dot, session label,
 * timer + progress, pause/resume — and morphs back to the 4 tabs
 * when the session ends. Same glass, same place; transparency is
 * intended, tint only adapts.
 */
function NowBar() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const locale = useUiStore((state) => state.locale);
  const nowBar = useUiStore((state) => state.nowBar);
  const setIslandHeight = useUiStore((state) => state.setIslandHeight);
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const pulse = useRef(new Animated.Value(1)).current;
  const paused = nowBar?.paused ?? false;
  useEffect(() => {
    if (reduced || paused || !nowBar) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.35,
          duration:
            resolveMotion(theme.motion, "ambient", { reducedMotion: reduced }).durationMs / 2,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration:
            resolveMotion(theme.motion, "ambient", { reducedMotion: reduced }).durationMs / 2,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [nowBar, paused, pulse, reduced]);
  if (!nowBar) return null;
  const progress = Math.max(0, Math.min(1, nowBar.progress));
  const timeLabel =
    nowBar.remainingSeconds !== null ? formatClock(nowBar.remainingSeconds) : "--:--";
  const tintOpacity = islandTintOpacity({
    glassTheme: theme.effects.translucent,
    nowBar: true,
    lowEnd,
  });
  return (
    <GlassSurface
      style={{
        position: "absolute",
        left: 25,
        right: 25,
        bottom: Math.max(insets.bottom + 12, 25),
        backgroundColor: theme.colors.islandSurface,
        borderRadius: theme.shape.island,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: theme.components.navigationBorderWidth,
        borderColor: theme.colors.islandBorder,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        padding: theme.spacing.sm,
        paddingLeft: theme.spacing.md,
        overflow: "hidden",
        ...shadowStyle(theme, theme.elevation.level3),
      }}
      intensityScale={1.35}
      accessibilityRole="tablist"
      onLayout={(event) => setIslandHeight(event.nativeEvent.layout.height)}
    >
      {theme.effects.translucent ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: theme.areas.practice.accent,
            opacity: tintOpacity,
          }}
        />
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={{
          width: 12,
          height: 12,
          borderRadius: 6,
          backgroundColor: paused ? theme.colors.warning : theme.colors.success,
          opacity: paused || reduced ? 1 : pulse,
        }}
      />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: Math.max(11, typography.caption),
            fontWeight: "800",
            letterSpacing: 1,
          }}
        >
          {t(paused ? "sessionViva.nowBarPaused" : "sessionViva.nowBarLive").toUpperCase()}
        </Text>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.body,
            fontWeight: "800",
          }}
          accessibilityLabel={t("sessionViva.nowBarLabel", {
            label: nowBar.label,
            time: timeLabel,
            percent: formatPercent(progress, locale),
          })}
        >
          {nowBar.label}
        </Text>
        <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption }}>
          {nowBar.detail}
        </Text>
      </View>
      <View style={{ alignItems: "flex-end", gap: 4, minWidth: 76 }}>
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
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
        >
          <View
            style={{
              height: "100%",
              width: `${Math.round(progress * 100)}%`,
              borderRadius: 3,
              backgroundColor: theme.areas.practice.accent,
            }}
          />
        </View>
      </View>
      <Pressable
        {...press.handlers}
        onPress={nowBar.onTogglePause}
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
          <Icon name={paused ? "play" : "pause"} size={26} color={theme.colors.onPrimary} />
        </Animated.View>
      </Pressable>
    </GlassSurface>
  );
}

/**
 * Floating pill "island" bottom menu (Gabriel's One UI reference):
 * detached from screen edges, icon + visible label per tab. Sessão
 * viva: the selected indicator slides with a spring + jelly stretch
 * (widest mid-flight), tab content fade-throughs with an 8px shift,
 * a whisper of the current area's accent tints the glass (never
 * opaque — transparency is intended), and during a timed session
 * the island morphs into the Now Bar, back to 4 tabs after.
 * Reduced motion: instant segment. Authentic per theme: Liquid
 * Glass = blurred translucent glass with specular edge (content
 * scrolls visibly underneath); Material 3 = surfaceContainer bar,
 * no border, secondaryContainer indicator pill behind the icon;
 * One UI/goStudy = vivid full segment; minimalist = flat hairline
 * bar with inverted segment.
 */
export function IslandTabBar({ state, descriptors, emitter, navigateToTab }: IslandTabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const reduced = reducedMotion || lowEnd;
  const haptics = useHaptics();
  const nowBar = useUiStore((state) => state.nowBar);
  const setIslandHeight = useUiStore((state) => state.setIslandHeight);
  const [barWidth, setBarWidth] = useState(0);
  const indicator = useRef(new Animated.Value(state.index)).current;
  useEffect(() => {
    if (reduced) {
      indicator.setValue(state.index);
      return;
    }
    const animation = Animated.spring(indicator, {
      toValue: state.index,
      ...resolveMotion(theme.motion, "transition", { reducedMotion: reduced }).spring,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [indicator, reduced, state.index, theme]);
  // Print selected-segment inset: 10px = 5dp on every side.
  const padding = 5;
  const tabWidth = barWidth > 0 ? (barWidth - padding * 2) / state.routes.length : 0;
  const pill = theme.components.navigationIndicator === "pill";
  // MD3 active indicator: 64x32 pill centered behind the icon.
  const pillWidth = Math.min(64, Math.max(0, tabWidth - theme.spacing.sm));
  const activeRoute = state.routes[state.index]?.name ?? "index";
  const tintOpacity = islandTintOpacity({
    glassTheme: theme.effects.translucent,
    nowBar: false,
    lowEnd,
  });
  // Jelly: scaleX peaks mid-flight between tabs (pure logic in
  // session-viva-logic, sampled here via interpolation ranges).
  const jellyInput: number[] = [];
  const jellyOutput: number[] = [];
  for (let index = 0; index < state.routes.length; index += 1) {
    jellyInput.push(index);
    jellyOutput.push(islandJellyScaleX(index, reduced));
    if (index < state.routes.length - 1) {
      jellyInput.push(index + 0.5);
      jellyOutput.push(islandJellyScaleX(index + 0.5, reduced));
    }
  }
  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: {
          position: "absolute",
          // Print island: 56px = 25dp side/bottom margin,
          // 134px = 60dp tall (50dp tab + 5dp inset x2).
          left: 25,
          right: 25,
          minHeight: 60,
          bottom: Math.max(insets.bottom + 12, 25),
          backgroundColor: theme.colors.islandSurface,
          borderRadius: theme.shape.island,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          flexDirection: "row",
          padding,
          overflow: "hidden",
          ...shadowStyle(theme, theme.elevation.level3),
        },
        indicator: pill
          ? {
              position: "absolute",
              top: padding + 4,
              height: 32,
              left: padding + (tabWidth - pillWidth) / 2,
              width: pillWidth,
              borderRadius: theme.shape.full,
              backgroundColor: theme.colors.islandSelected,
            }
          : {
              position: "absolute",
              top: padding,
              bottom: padding,
              left: padding,
              width: tabWidth,
              borderRadius: theme.shape.full,
              backgroundColor: theme.colors.islandSelected,
            },
      }),
    [theme, insets.bottom, padding, pill, tabWidth, pillWidth],
  );
  if (nowBar) return <NowBar />;
  return (
    <GlassSurface
      style={styles.wrapper}
      intensityScale={1.35}
      accessibilityRole="tablist"
      onLayout={(event) => {
        setBarWidth(event.nativeEvent.layout.width);
        setIslandHeight(event.nativeEvent.layout.height);
      }}
    >
      {/* Adaptive tint behind the glass: current area accent at a
          whisper opacity so vivid cards passing underneath never
          fight the labels. The glass stays translucent. */}
      {/* Print island is solid #24262D: no tint overlay outside
          the translucent glass theme (also one less layer). */}
      {theme.effects.translucent ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: theme.areas[TAB_AREAS[activeRoute] ?? "home"].accent,
            opacity: tintOpacity,
          }}
        />
      ) : null}
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.indicator,
            {
              transform: [
                {
                  translateX: indicator.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, tabWidth],
                  }),
                },
                {
                  scaleX:
                    jellyInput.length > 1
                      ? indicator.interpolate({
                          inputRange: jellyInput,
                          outputRange: jellyOutput,
                          extrapolate: "clamp",
                        })
                      : 1,
                },
              ],
            },
          ]}
        />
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
    </GlassSurface>
  );
}
