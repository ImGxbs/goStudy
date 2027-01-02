import { Tabs } from "expo-router";
import { Easing } from "react-native";
import { useTranslation } from "react-i18next";

import { IslandTabBar, type IslandTabBarProps } from "../../src/components/island-tab-bar";
import { resolveMinimalistSignature } from "../../src/components/minimalist-signature-logic";
import { FocusOverlay } from "../../src/components/refinement/slice-c-cards";
import { useUiStore } from "../../src/store/ui-store";
import { effectiveDurationMs } from "../../src/motion-logic";
import { tabSceneStyleInterpolator, useReducedMotion } from "../../src/motion";
import { useLowEndMode, useTheme } from "../../src/theme-context";
import { useKeyboardChromeController } from "../../src/ux/keyboard-chrome";

/**
 * Fixed main navigation (declutter, Gabriel approved 2026-12-22):
 * Início, Estudar, Praticar, Progresso — floating pill island tab
 * bar (UI pass, Gabriel's One UI
 * reference). Hierarchy never changes with theme.
 *
 * Pilot P2: tab switches crossfade in place — content fades, it
 * never slides; only the island's droplet indicator travels. The
 * custom overlapping crossfade runs over the motion-token duration
 * with the theme curve, instead of the stock "shift" preset whose
 * 150ms full crossfade dipped both scenes to half-transparent over
 * black (the dry cut Gabriel reported). The previous scene stays
 * attached underneath during the transition; rapid tab tapping
 * retargets the same animated values, so it never queues or
 * glitches. Reduced motion: short plain crossfade at the 80ms
 * house ceiling. Low-end keeps the overlap fade, only shorter —
 * it is not reduced motion. The island never minimises on scroll.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  // P2 fade duration per constraint: reduced motion caps at the
  // 80ms house ceiling; low-end keeps the overlap fade at 180ms
  // (opacity-only, no overdraw); capable panels use the token.
  // Minimalist signature scene 2+6: the tab crossfade is
  // the contained ~150ms fade, identical under reduced
  // motion and low-end; the hairline swaps in place.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const tabFadeMs = minimalistSignature.active
    ? minimalistSignature.indicatorCrossfadeMs
    : reduced
      ? effectiveDurationMs(theme.motion.transition.tabMs, true)
      : lowEnd
        ? Math.min(theme.motion.transition.tabMs, 180)
        : theme.motion.transition.tabMs;
  // R2.4 total focus: island hidden, overlay above the (still
  // mounted) screens so exiting restores the exact previous UI.
  const focusMode = useUiStore((state) => state.focusMode);
  // Pilot D2: with adjustResize the island would ride up above the
  // keyboard and cover the focused field, so it leaves with the
  // keyboard and returns with the theme voice — animated on the
  // shared keyboard-chrome progress, never unmounted (the glass
  // capture survives). Only focus mode still unmounts it. This
  // layout owns the island, so it also voices the controller.
  useKeyboardChromeController({
    themeId: theme.id,
    motion: theme.motion,
    reducedMotion: reduced,
    lowEnd,
  });
  const hideIsland = focusMode;
  const tab = (labelKey: string) => ({
    title: t(labelKey),
    tabBarLabel: t(labelKey),
    tabBarAccessibilityLabel: t(labelKey),
  });
  return (
    <>
      <Tabs
        // Back returns through visited tabs in reverse order
        // (history), not always to Home (the firstRoute default).
        // Deeper levels (sections, sessions, overlays) register
        // handlers in src/navigation and consume back first.
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          // Perf: freeze off-screen tab scenes so their timers,
          // animations and re-renders stop competing with the
          // visible tab at 120Hz (Gabriel reported lag).
          freezeOnBlur: true,
          animation: "shift",
          sceneStyleInterpolator: tabSceneStyleInterpolator(reduced),
          transitionSpec: {
            animation: "timing",
            config: {
              duration: tabFadeMs,
              easing: Easing.bezier(...theme.motion.curve[theme.motion.intent.transition.curve]),
            },
          },
          // The transition crossfades scenes in place (P2);
          // without an explicit scene background the layer underneath
          // is React Navigation's default light theme, which flashed
          // white between tabs. Pin every scene (and the tab-bar
          // container behind the floating island) to the app
          // background so transitions reveal black, never white.
          sceneStyle: { backgroundColor: theme.colors.background },
          tabBarStyle: {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.background,
            elevation: 0,
          },
        }}
        tabBar={(props) =>
          hideIsland ? null : <IslandTabBar {...(props as unknown as IslandTabBarProps)} />
        }
      >
        <Tabs.Screen name="index" options={tab("tabs.dashboard")} />
        <Tabs.Screen name="study" options={tab("tabs.study")} />
        <Tabs.Screen name="practice" options={tab("tabs.practice")} />
        <Tabs.Screen name="progress" options={tab("tabs.progress")} />
      </Tabs>
      {focusMode ? <FocusOverlay /> : null}
    </>
  );
}
