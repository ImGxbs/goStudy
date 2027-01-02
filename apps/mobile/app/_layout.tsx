import {
  DarkTheme,
  Stack,
  ThemeProvider as NavigationThemeProvider,
  usePathname,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, View } from "react-native";
import { I18nextProvider } from "react-i18next";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { changeLocale, initI18n } from "@study-platform/i18n";
import { getTheme } from "@study-platform/theme";

import { DatabaseRecoveryScreen } from "../src/components/db-recovery-screen";
import { ambientFamilyForPathname } from "../src/components/glass-ambient-logic";
import { GlassSheetHostProvider } from "../src/components/glass-sheet";
import { AmbientFamilyProvider, LensBudgetProvider } from "../src/components/glass-surface";
import { AppErrorBoundary } from "../src/components/error-boundary";
import { trackPathname } from "../src/components/hub";
import { effectiveDurationMs } from "../src/motion-logic";
import { ReducedMotionProvider, useReducedMotion } from "../src/motion";
import {
  installGlobalDiagnosticsHandler,
  logDiagnostic,
  logBestEffortFailure,
} from "../src/services/diagnostics-service";
import type { DatabaseRecoveryState } from "../src/services/db-recovery-logic";
import { applyDeviceProfile } from "../src/services/device-profile-service";
import { ensureDatabaseReady, subscribeDatabaseRecovery } from "../src/services/profile-service";
import { applyStoredSettings } from "../src/services/settings-service";
import {
  refreshStaleYouTubeMetadata,
  runAutoBackupIfDue,
} from "../src/refinement/refinement2d-service";
import { runVideoHealthRepair } from "../src/services/video-health-service";
import { repairExistingLessonLines } from "../src/catalog/module-prep-service";
import { maybeAutoTopUpOfflinePack } from "../src/practice/offline-pack-service";
import { maybeAutoCheckContentPacks } from "../src/practice/content-pack-service";
import { maybeAutoCheckOta } from "../src/services/ota-update-service";
import { useUiStore } from "../src/store/ui-store";
import { ThemeProvider, ThemeTransitionVeil, useLowEndMode, useTheme } from "../src/theme-context";
import { loadPrintFonts } from "../src/fonts";
import { staticNativeColor } from "../src/native-color";

const i18n = initI18n();
loadPrintFonts();

/**
 * Anchor the root stack on the tabs: a cold start / deep link into
 * /settings, /ai or /profiles gets (tabs) underneath, so back from
 * there lands in the app instead of exiting.
 */
export const unstable_settings = {
  anchor: "(tabs)",
};

// Painted before the stored theme resolves, so the very first frame
// (and anything a transition reveals underneath) is already the app
// background instead of the platform default white.
const bootBackground = getTheme("initial-dark").colors.background;

function RootNavigator() {
  const theme = useTheme();
  // M3: database recovery gate — integrity/migration failure shows
  // the recovery screen instead of a crash loop.
  const [recovery, setRecovery] = useState<DatabaseRecoveryState | null>(null);
  useEffect(() => {
    // Slice 3 M9: weak-device detection (RAM/API) for automatic
    // low-end mode; manual override in Settings > Dados wins.
    applyDeviceProfile();
    installGlobalDiagnosticsHandler();
    logDiagnostic("info", "app_boot");
    const unsubscribe = subscribeDatabaseRecovery(setRecovery);
    void ensureDatabaseReady().then(setRecovery);
    // No boot warmup of the embedded seed (COTUCA reload audit
    // 2026-12-26): at 21k questions the decoded candidates are
    // retained for the whole run, and decoding at 350 ms competed
    // with first interactions for JS thread + heap in Expo Go.
    // The Praticar hub warms on mount (precomputed counts keep the
    // hub itself instant), so intent still starts decode early.
    return () => {
      unsubscribe();
    };
  }, []);
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const pathname = usePathname();
  const locale = useUiStore((state) => state.locale);
  // Backstop for the pinned footer chrome (setup summary bar /
  // session Responder): owners apply it only while focused, but
  // kept-alive frozen tabs may not run blur cleanups — chrome
  // whose pathname no longer matches the route is stale and must
  // never render on another screen (Gabriel, 2026-12-28). The
  // owner re-applies it when its screen regains focus.
  const questionChromePathname = useUiStore((state) => state.questionChrome?.pathname ?? null);
  const setQuestionChrome = useUiStore((state) => state.setQuestionChrome);
  useEffect(() => {
    if (questionChromePathname !== null && questionChromePathname !== pathname) {
      setQuestionChrome(null);
    }
  }, [pathname, questionChromePathname, setQuestionChrome]);
  // Cold start: fade/settle in from the black splash instead of
  // popping. Runs once on mount; later navigation has its own
  // transitions and never replays this.
  const coldStart = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    // Resolve the system reduce-motion setting first (it loads
    // asynchronously) so a reduced-motion cold start is a short
    // fade, not the full settle.
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((systemReduced) => {
        if (cancelled) return;
        animation = Animated.timing(coldStart, {
          toValue: 1,
          duration: effectiveDurationMs(
            theme.motion.transition.coldStartMs,
            reduced || systemReduced,
          ),
          easing: Easing.bezier(...theme.motion.curve.decelerate),
          useNativeDriver: true,
        });
        animation.start();
      });
    return () => {
      cancelled = true;
      animation?.stop();
    };
    // Mount only: token/reduced changes must not replay the fade.
  }, []);
  // A route change during a hub <-> section exit phase cancels the
  // pending section swap (see useSectionParam).
  useEffect(() => {
    trackPathname(pathname);
  }, [pathname]);

  // Restore stored settings on launch (Stage 3): active profile
  // preferences win, device-level meta is the fallback.
  useEffect(() => {
    applyStoredSettings().catch((error) =>
      logBestEffortFailure("stored_settings_apply_failed", error),
    );
  }, []);

  // Slice D foreground work (R2.5/R2.19): Expo Go has no reliable
  // background scheduler, so a due automatic backup and the 30-day
  // YouTube metadata refresh run on app open / return to foreground.
  // All session-guarded and budget-capped; failures log to
  // diagnostics (M12) instead of vanishing silently.
  useEffect(() => {
    // Perf: background jobs must not compete with first frame /
    // Home loaders for SQLite+network. Defer past interactions and
    // stagger them; each is session-guarded and budget-capped.
    let deferred: ReturnType<typeof setTimeout>[] = [];
    const runForegroundWork = () => {
      deferred.forEach(clearTimeout);
      deferred = [
        setTimeout(() => {
          void runAutoBackupIfDue().catch((error) =>
            logBestEffortFailure("auto_backup_failed", error),
          );
        }, 1500),
        setTimeout(() => {
          void refreshStaleYouTubeMetadata().catch((error) =>
            logBestEffortFailure("metadata_refresh_failed", error),
          );
        }, 4000),
        setTimeout(() => {
          // APK 0.1: existing profiles receive the repaired
          // catalog-v3 lesson lines once, preserving progress
          // (idempotent, version-gated, offline).
          void repairExistingLessonLines(useUiStore.getState().locale).catch((error) =>
            logBestEffortFailure("lesson_line_repair_failed", error),
          );
        }, 2500),
        setTimeout(() => {
          // Offline question pack: foreground-chunked top-up toward
          // the usable target. Wi-Fi/Ethernet only, paused/target/
          // backoff gated inside; resumes after kills/backgrounding
          // from persisted state. No background claim (Expo Go).
          void maybeAutoTopUpOfflinePack().catch((error) =>
            logBestEffortFailure("offline_pack_topup_failed", error),
          );
        }, 9000),
        setTimeout(() => {
          // Content packs + app-update prompt: Wi-Fi-only,
          // throttled, silent; new boards land without an APK.
          void maybeAutoCheckContentPacks().catch((error) =>
            logBestEffortFailure("content_pack_auto_check_failed", error),
          );
          // OTA patch: throttled, Wi-Fi only, applies next launch.
          void maybeAutoCheckOta().catch((error) =>
            logBestEffortFailure("ota_auto_check_failed", error),
          );
        }, 11000),
        setTimeout(() => {
          // Pre-APK: dead-video probe + silent replacement for the
          // prebuilt lessons (session budget, offline-safe).
          void runVideoHealthRepair(useUiStore.getState().locale).catch((error) =>
            logBestEffortFailure("video_health_failed", error),
          );
        }, 7000),
      ];
    };
    // First run also deferred: timers above already stagger past
    // the first frame + Home loaders.
    const interaction = setTimeout(runForegroundWork, 0);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") runForegroundWork();
    });
    return () => {
      clearTimeout(interaction);
      deferred.forEach(clearTimeout);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    void changeLocale(locale);
  }, [locale]);

  // React Navigation paints its own scene/container backgrounds from
  // this theme (native-stack container, tab scenes, headers). Without
  // a provider it falls back to the light DefaultTheme
  // (background rgb(242,242,242), card white), which flashed white
  // between screens during tab shifts and stack transitions even
  // though every screen itself is black. Map it onto the app theme.
  const navigationTheme = useMemo(
    () => ({
      ...DarkTheme,
      dark: theme.dark,
      colors: {
        ...DarkTheme.colors,
        // Navigation theme colors are string-typed native
        // options: dynamic system colors resolve to their
        // static fallback here (RN surfaces stay dynamic).
        primary: staticNativeColor(theme.colors.primary, "#913CFF", theme.dark),
        background: staticNativeColor(theme.colors.background, "#0B0714", theme.dark),
        card: staticNativeColor(theme.colors.surface, "#150F1F", theme.dark),
        text: staticNativeColor(theme.colors.onSurface, "#FFFFFF", theme.dark),
        border: staticNativeColor(theme.colors.divider, "#3A3E49", theme.dark),
        notification: staticNativeColor(theme.colors.error, "#FF5A5A", theme.dark),
      },
    }),
    [theme],
  );

  if (recovery) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <StatusBar style={theme.dark ? "light" : "dark"} />
        <DatabaseRecoveryScreen recovery={recovery} onRecovered={() => setRecovery(null)} />
      </View>
    );
  }

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        {/* expo-status-bar (SDK 58, edge-to-edge) has no
            backgroundColor prop; the bar sits over the black root
            view, and app.json + Stack options pin its colors. */}
        <StatusBar style={theme.dark ? "light" : "dark"} />
        <Animated.View
          style={{
            flex: 1,
            opacity: coldStart,
            transform: [
              {
                scale: coldStart.interpolate({ inputRange: [0, 1], outputRange: [0.995, 1] }),
              },
            ],
          }}
        >
          <Stack
            screenOptions={{
              headerShown: false,
              // Smooth-transition pass: ios_from_right gives One UI
              // depth on Android — the incoming screen slides over
              // while the previous one parallaxes back (-30%) instead
              // of both screens sliding full-width like a carousel
              // (slide_from_right, the dry feel). Duration/gesture
              // options are iOS-facing in react-native-screens
              // (Android uses its native fragment animations and the
              // system back gesture); they are set for parity.
              // Reduced motion: plain fade.
              animation: reduced || lowEnd ? "fade" : "ios_from_right",
              animationDuration: effectiveDurationMs(
                theme.motion.transition.sectionEnterMs + 40,
                reduced,
              ),
              gestureEnabled: true,
              fullScreenGestureEnabled: true,
              contentStyle: {
                backgroundColor: staticNativeColor(theme.colors.background, "#0B0714", theme.dark),
              },
              headerStyle: {
                backgroundColor: staticNativeColor(theme.colors.surface, "#150F1F", theme.dark),
              },
              headerTintColor: staticNativeColor(theme.colors.onSurface, "#FFFFFF", theme.dark),
              statusBarStyle: theme.dark ? "light" : "dark",
              statusBarBackgroundColor: staticNativeColor(
                theme.colors.background,
                "#0B0714",
                theme.dark,
              ),
              navigationBarColor: staticNativeColor(theme.colors.background, "#0B0714", theme.dark),
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="profiles" />
            <Stack.Screen name="ai" />
            {/* Settings left the tab bar in the declutter pass; it is
                pushed over the tabs (gear / Progresso > Mais) and
                router.back() returns to wherever it was opened. */}
            <Stack.Screen name="settings" />
          </Stack>
        </Animated.View>
      </View>
    </NavigationThemeProvider>
  );
}

/**
 * Pilot C B front 3: root theme-change veil. Lives inside the
 * reduced-motion provider (so it reads the same signal as the rest
 * of the app) and as a sibling above the glass-sheet host, so the
 * crossfade covers navigation and sheets alike. It never captures
 * touch (pointerEvents="none" inside) and renders nothing while no
 * theme change is settling.
 */
function ThemeTransitionVeilHost() {
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  return <ThemeTransitionVeil reducedMotion={reduced} lowEnd={lowEnd} />;
}

/**
 * Liquid Glass ambient identity + lens budget at the root, so the
 * island, screens and portaled sheets share one area family and
 * one 3-lens budget. Calm while answering/timed (question chrome
 * or Now Bar). Other themes ignore both providers.
 */
function AmbientRootProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const calm = useUiStore(
    (state) =>
      (state.questionChrome !== null && state.questionChrome.pathname === pathname) ||
      state.nowBar !== null,
  );
  return (
    <LensBudgetProvider>
      <AmbientFamilyProvider family={ambientFamilyForPathname(pathname)} calm={calm}>
        {children}
      </AmbientFamilyProvider>
    </LensBudgetProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: bootBackground }}>
      <I18nextProvider i18n={i18n}>
        <AppErrorBoundary>
          <ThemeProvider>
            <ReducedMotionProvider>
              {/* No app-wide blur target: wrapping navigation in a
                BlurTargetView put every BlurView inside its own
                target and crashed Liquid Glass. Each Screen mounts
                a sibling ambient target instead (glass-surface). */}
              {/* Glass sheets portal here, in the app window: in
                  an RN Modal (separate window) the native glass
                  backdrop capture saw only the dim layer and the
                  sheet rendered as flat opaque paint (device,
                  2026-12-27). */}
              <AmbientRootProvider>
                <View style={{ flex: 1 }}>
                  <GlassSheetHostProvider>
                    <RootNavigator />
                  </GlassSheetHostProvider>
                  <ThemeTransitionVeilHost />
                </View>
              </AmbientRootProvider>
            </ReducedMotionProvider>
          </ThemeProvider>
        </AppErrorBoundary>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
