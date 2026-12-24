import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { Text } from "./app-text";
import { usePathname } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import {
  effectiveDurationMs,
  sectionTransitionDirection,
  shouldSuppressEntranceCascade,
} from "../motion-logic";
import { EntranceCascadeProvider, usePressMotion, useReducedMotion } from "../motion";
import { loadScrollOffset, saveScrollOffset } from "../store/section-state-logic";
import { useUiStore } from "../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { focusedFieldScrollY, shouldHideFloatingActions } from "../ux/keyboard-logic";
import { useKeyboardHeight } from "../ux/use-keyboard";
import {
  anchorScrollY,
  isAnchorOffScreen,
  scrollPolicy,
  scrollStateKey as makeScrollStateKey,
} from "../ux/ux-logic";
import { AnswerPill } from "./answer-pill";
import { AmbientBlurTarget, GlassSurface, shadowStyle } from "./glass-surface";
import { EmphasisBudgetProvider } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { ICON_SIZES, registryIcon } from "./icon-registry";

export interface FabAction {
  label: string;
  icon: IconName;
  onPress: () => void;
}

export interface HeaderAction {
  icon: IconName;
  /** Accessibility label (icon-only button), e.g. declutter.settingsOpen. */
  label: string;
  onPress: () => void;
}

/** Measured anchor row (current lesson) in scroll-content coords. */
export interface ScreenAnchor {
  y: number;
  height: number;
  /** Changes when the anchor identity changes (subject/lesson). */
  nonce: string;
}

export interface MeasurableNode {
  measure: (
    callback: (
      x: number,
      y: number,
      width: number,
      height: number,
      pageX: number,
      pageY: number,
    ) => void,
  ) => void;
}

export interface ScreenScrollApi {
  /** Measure a node into scroll-content coordinates (for anchoring). */
  measureAnchor: (node: MeasurableNode | null) => Promise<ScreenAnchor | null>;
  viewportHeight: number;
  /**
   * M7 scroll-to-focused: bring a focused field fully into the
   * (keyboard-shrunk) viewport. No-op when already visible.
   */
  scrollToField: (node: MeasurableNode | null) => void;
  /** Scroll back to the top (form-first reorder, new section). */
  scrollToTop: (animated?: boolean) => void;
}

const ScreenScrollContext = createContext<ScreenScrollApi | null>(null);

/** Anchor measurement for children of Screen (null outside a shell). */
export function useScreenScroll(): ScreenScrollApi | null {
  return useContext(ScreenScrollContext);
}

interface ScreenProps {
  title: string;
  /** Small greeting line above the title (Home reference layout). */
  eyebrow?: string | undefined;
  subtitle?: string | undefined;
  /** Non-interactive status chip beside the header action (streak). */
  headerChip?: { icon: IconName; label: string } | undefined;
  children: ReactNode;
  /**
   * Optional circular glass/island icon button at the top-right of
   * the title row (declutter pass: settings gear). >=48dp target,
   * press motion + selection haptic, label carried by accessibility.
   */
  headerAction?: HeaderAction | undefined;
  /**
   * Direction A deep-section header: back integrated into the
   * title row (title = section name, no hub subtitle, no separate
   * back pill row). One more content row above the fold.
   */
  backAction?: { label: string; onPress: () => void } | undefined;
  /** Floating primary action (extended FAB, icon + label). */
  fab?: FabAction;
  /**
   * Changing this key plays the hub <-> section transition
   * (forward into a section, reverse back to the hub). The outgoing
   * phase is driven by the section-exit state set in useSectionParam
   * before the param swaps; this shell plays the incoming settle.
   */
  transitionKey?: string | undefined;
  /**
   * UX refinement: this surface anchors to a measured row (current
   * lesson) instead of restoring scroll. `anchored` is known before
   * measurement lands; `anchor` carries the measured position.
   */
  anchored?: boolean | undefined;
  anchor?: ScreenAnchor | null | undefined;
  /** Floating pill shown while the anchor is off-screen. */
  returnPill?: { label: string; icon: IconName } | null | undefined;
  /** Sticky overlay bar shown once scrolled past `showAfterY`. */
  stickyHeader?: { content: ReactNode; showAfterY: number } | null | undefined;
}

/**
 * Screen shell: black One UI background, large title, keyboard-safe
 * scrolling, bottom padding that clears the floating island tab bar,
 * optional extended FAB for the primary action.
 *
 * Smooth-transition pass: the whole surface (title + subtitle +
 * content) moves as one. Exit phase dims/slides/scales the outgoing
 * section away (One UI depth); the incoming section settles in from
 * a partial-opacity floor with direction-aware slide and subtle
 * scale, overlapping where the old surface faded — never a dry cut,
 * never full transparency over the background, never blocking
 * touch. Card entrances inside are suppressed while the surface
 * transition carries the motion (no double cascade).
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  headerChip,
  children,
  fab,
  transitionKey,
  headerAction,
  backAction,
  anchored = false,
  anchor = null,
  returnPill = null,
  stickyHeader = null,
}: ScreenProps) {
  const theme = useTheme();
  const typography = useTypography();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // M9: section slide/scale is heavy animation on weak hardware;
  // low-end keeps the short fade only.
  const reduced = reducedMotion || lowEnd;
  const pathname = usePathname();
  const sectionExit = useUiStore((state) => state.sectionExit);
  // Slice 1 question chrome: a running practice session owns the
  // header (single header) and pins Responder above the island.
  // Pathname-scoped: kept-alive tabs never show another tab's pill.
  const questionChrome = useUiStore((state) => state.questionChrome);
  const nowBarActive = useUiStore((state) => state.nowBar !== null);
  const measuredIslandHeight = useUiStore((state) => state.islandHeight);
  const activeChrome =
    questionChrome && questionChrome.pathname === pathname ? questionChrome : null;
  const hideHeader = activeChrome?.hideHeader ?? false;
  const footer = activeChrome?.footer ?? null;
  // Island geometry (island-tab-bar) per theme: print margin 25 /
  // 60 tall, MD3 16/80, One UI 20/64, Liquid Glass 16/64,
  // minimalist 16/56; 72dp floor when morphed into the Now Bar.
  const islandBottom = Math.max(insets.bottom + 12, theme.components.islandMargin);
  // Island itself is unchanged; measured height only sizes the
  // scroll bottom padding (and Responder gap) so content such as
  // Questões offline can scroll fully clear of it at any font scale.
  const islandHeight = Math.max(
    nowBarActive ? 72 : theme.components.islandMinHeight,
    measuredIslandHeight,
  );
  const fabPress = usePressMotion({ haptic: "light" });
  const headerPress = usePressMotion({ haptic: "selection" });
  const backPress = usePressMotion({ haptic: "selection" });
  const { transition } = theme.motion;

  const opacity = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const previousKey = useRef(transitionKey);

  // R2.8 Preserve section state + UX refinement scroll policy:
  // hubs always land on the hero (top), anchored surfaces (subject
  // lessons) open at the current lesson, other sections restore
  // their offset. Restore keys include the entity via transitionKey
  // (e.g. subject-lessons:<id>) — never one shared key per kind.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const surfaceRef = useRef<MeasurableNode | null>(null);
  const scrollStateKey = makeScrollStateKey(pathname, transitionKey);
  const policy = scrollPolicy({ transitionKey, hasAnchor: anchored });
  const pendingRestore = useRef<{ key: string; offset: number } | null>(null);
  const lastScrollKey = useRef<string | null>(null);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const scrollYRef = useRef(0);
  const lastSavedOffsetRef = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [pillVisible, setPillVisible] = useState(false);
  const [stickyVisible, setStickyVisible] = useState(false);
  const pillPress = usePressMotion({ haptic: "light" });
  useEffect(() => {
    if (lastScrollKey.current === scrollStateKey) return;
    lastScrollKey.current = scrollStateKey;
    setPillVisible(false);
    setStickyVisible(false);
    if (policy !== "restore") {
      pendingRestore.current = null;
      if (policy === "top") scrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    const offset = loadScrollOffset(scrollStateKey);
    pendingRestore.current = offset > 0 ? { key: scrollStateKey, offset } : null;
    if (offset === 0) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [scrollStateKey, policy]);
  const restoreScroll = (contentHeight: number) => {
    const pending = pendingRestore.current;
    if (!pending || pending.key !== scrollStateKey) return;
    if (contentHeight <= pending.offset) return; // content still loading
    pendingRestore.current = null;
    scrollRef.current?.scrollTo({ y: pending.offset, animated: false });
  };

  // Anchor landing: once per anchor identity, place the current
  // lesson at ~35% of the viewport (Duolingo-style anchored open).
  // Later y updates (layout shifts) only feed the pill math.
  const anchorRef = useRef<ScreenAnchor | null>(null);
  anchorRef.current = anchor;
  const landedNonce = useRef<string | null>(null);
  useEffect(() => {
    if (!anchor || landedNonce.current === anchor.nonce) return;
    landedNonce.current = anchor.nonce;
    const timer = setTimeout(() => {
      const current = anchorRef.current;
      if (!current || current.nonce !== anchor.nonce) return;
      scrollRef.current?.scrollTo({
        y: anchorScrollY({
          anchorY: current.y,
          viewportHeight: viewportHeightRef.current,
          contentHeight: contentHeightRef.current,
        }),
        animated: false,
      });
    }, 60);
    return () => clearTimeout(timer);
  }, [anchor]);

  const measureAnchor = useCallback(
    (node: MeasurableNode | null): Promise<ScreenAnchor | null> =>
      new Promise((resolve) => {
        const surface = surfaceRef.current;
        if (!node || !surface) {
          resolve(null);
          return;
        }
        surface.measure((_sx, _sy, _sw, _sh, _spx, surfacePageY) => {
          node.measure((_x, _y, _w, height, _px, pageY) => {
            resolve({
              // Surface sits below the content paddingTop.
              y: pageY - surfacePageY + theme.spacing.lg,
              height,
              nonce: "",
            });
          });
        });
      }),
    [theme.spacing.lg],
  );
  const scrollToField = useCallback(
    (node: MeasurableNode | null) => {
      if (!node) return;
      // Let the keyboard finish resizing the window (Samsung/Gboard
      // animation) before measuring, or the math uses the old
      // viewport and the field lands under the keyboard.
      setTimeout(() => {
        void measureAnchor(node).then((anchor) => {
          if (!anchor) return;
          const target = focusedFieldScrollY({
            fieldY: anchor.y,
            fieldHeight: anchor.height,
            scrollY: scrollYRef.current,
            viewportHeight: viewportHeightRef.current,
            contentHeight: contentHeightRef.current,
          });
          if (target !== null) {
            scrollRef.current?.scrollTo({ y: target, animated: !reduced });
          }
        });
      }, 280);
    },
    [measureAnchor, reduced],
  );
  const scrollToTop = useCallback(
    (animated = true) => {
      scrollRef.current?.scrollTo({ y: 0, animated: animated && !reduced });
    },
    [reduced],
  );
  const scrollApi = useMemo<ScreenScrollApi>(
    () => ({ measureAnchor, viewportHeight, scrollToField, scrollToTop }),
    [measureAnchor, viewportHeight, scrollToField, scrollToTop],
  );
  const keyboardHeight = useKeyboardHeight();
  const hideFloating = shouldHideFloatingActions(keyboardHeight);

  const updateOverlays = useCallback(
    (scrollY: number) => {
      const current = anchorRef.current;
      const showPill =
        returnPill !== null &&
        current !== null &&
        isAnchorOffScreen({
          anchorY: current.y,
          anchorHeight: current.height,
          scrollY,
          viewportHeight: viewportHeightRef.current,
        });
      setPillVisible((previous) => (previous === showPill ? previous : showPill));
      const showSticky = stickyHeader !== null && scrollY > stickyHeader.showAfterY;
      setStickyVisible((previous) => (previous === showSticky ? previous : showSticky));
    },
    [returnPill, stickyHeader],
  );
  const firstMount = useRef(true);
  const exitNonce = useRef<number | null>(null);
  const [suppressCascade, setSuppressCascade] = useState(() =>
    shouldSuppressEntranceCascade({ firstMount: true, transitionKey, keyChanged: false }),
  );

  const animateTo = (
    to: { opacity: number; translateX: number; scale: number },
    durationMs: number,
    curve: readonly [number, number, number, number],
  ) => {
    const config = {
      duration: effectiveDurationMs(durationMs, reduced),
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true as const,
    };
    const animation = Animated.parallel([
      Animated.timing(opacity, { toValue: to.opacity, ...config }),
      Animated.timing(translateX, { toValue: to.translateX, ...config }),
      Animated.timing(scale, { toValue: to.scale, ...config }),
    ]);
    animation.start();
    return animation;
  };

  // Exit phase: useSectionParam sets sectionExit (matching this
  // tab's pathname) before swapping the param. Dim + slide away in
  // the travel direction, accelerating out (M3 asymmetry). If the
  // exit is cancelled (tab switch mid-exit), settle back.
  const exiting =
    transitionKey !== undefined && sectionExit !== null && sectionExit.pathname === pathname;
  useEffect(() => {
    if (exiting && sectionExit && exitNonce.current !== sectionExit.nonce) {
      exitNonce.current = sectionExit.nonce;
      const animation = animateTo(
        {
          opacity: transition.outgoingOpacityFloor,
          translateX: reduced ? 0 : -sectionExit.direction * transition.sectionSlideDistance * 0.45,
          scale: reduced ? 1 : 0.992,
        },
        transition.sectionExitMs,
        theme.motion.curve.accelerate,
      );
      return () => animation.stop();
    }
    if (!exiting && exitNonce.current !== null && previousKey.current === transitionKey) {
      // Exit cancelled without a section swap: return to settled.
      exitNonce.current = null;
      const animation = animateTo(
        { opacity: 1, translateX: 0, scale: 1 },
        transition.sectionEnterMs,
        theme.motion.curve.oneUi,
      );
      return () => animation.stop();
    }
    return undefined;
    // animateTo reads current tokens; re-running on theme identity
    // alone would replay transitions, so deps are the signals only.
  }, [exiting, sectionExit, transitionKey]);

  // Enter phase: section key changed (or deep-link first mount into
  // a section). Start present-but-offset and settle with the One UI
  // curve. The exit phase already dimmed the old surface, so the
  // incoming floor reads as overlap, not a dip.
  useEffect(() => {
    const keyChanged = previousKey.current !== transitionKey;
    const direction = sectionTransitionDirection(previousKey.current, transitionKey);
    const hadExitPhase = exitNonce.current !== null;
    const isFirst = firstMount.current;
    firstMount.current = false;
    if (!keyChanged && !isFirst) return;
    previousKey.current = transitionKey;
    exitNonce.current = null;
    const suppress = shouldSuppressEntranceCascade({
      firstMount: isFirst,
      transitionKey,
      keyChanged,
    });
    setSuppressCascade(suppress);
    if (transitionKey === undefined) return;
    if (isFirst && !keyChanged && transitionKey === "hub") {
      // Hub first arrival: tab crossfade + card cascade own the
      // motion; the surface itself starts settled.
      return;
    }
    // After an exit phase the old surface dimmed to its floor, so
    // the incoming surface starts there too (no opacity jump at the
    // swap frame). Without an exit (deep link, reduced motion) it
    // starts at the higher incoming floor over the tab crossfade.
    opacity.setValue(
      hadExitPhase
        ? transition.outgoingOpacityFloor
        : reduced
          ? 0.8
          : transition.incomingOpacityFloor,
    );
    translateX.setValue(reduced ? 0 : direction * transition.sectionSlideDistance);
    scale.setValue(reduced ? 1 : transition.scaleFrom);
    const animation = animateTo(
      { opacity: 1, translateX: 0, scale: 1 },
      transition.sectionEnterMs,
      theme.motion.curve.oneUi,
    );
    // Re-enable entrances for content that mounts later (async
    // loads) once the surface has settled.
    const timer = setTimeout(
      () => setSuppressCascade(false),
      effectiveDurationMs(transition.sectionEnterMs, reduced) + 50,
    );
    return () => {
      animation.stop();
      clearTimeout(timer);
    };
  }, [transitionKey]);

  // Liquid Glass: the colorful ambient background sits behind the
  // scroll content and every shell layer above it is transparent, so
  // translucent cards/island blur and reveal it. Other themes paint
  // the app background on every layer so no scroll/overscroll/
  // transition frame can reveal a default white surface underneath.
  const shellBackground = theme.effects.translucent ? "transparent" : theme.colors.background;
  const hasBackAction = backAction !== undefined;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        safeArea: { flex: 1, backgroundColor: theme.colors.background },
        fill: { flex: 1, backgroundColor: shellBackground },
        scroll: { backgroundColor: shellBackground },
        content: {
          backgroundColor: shellBackground,
          // Screen margin per theme: print 25dp (56px), One UI 24,
          // Liquid Glass/minimalist 20, MD3 16.
          paddingHorizontal: theme.components.screenMargin,
          paddingTop: theme.spacing.lg,
          // With the fixed Responder pill, content ends above it:
          // island + gap + Responder pill + breathing room.
          paddingBottom: footer
            ? islandBottom + islandHeight + 12 + theme.components.responderHeight + 32
            : islandBottom + islandHeight + 32,
        },
        surface: { gap: 12 },
        eyebrow: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.label,
          letterSpacing: typography.letterSpacingBody,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "600",
        },
        headerChip: {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: 20,
          borderRadius: theme.shape.full,
          backgroundColor: theme.colors.islandSurface,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          overflow: "hidden" as const,
        },
        headerChipLabel: {
          color: theme.colors.onSurface,
          fontSize: typography.body,
          fontWeight: "800",
          fontVariant: ["tabular-nums"],
        },
        subtitle: {
          color: theme.colors.onSurfaceMuted,
          // Print screen subtitle 32px = 14dp, muted #B8BDC9.
          fontSize: typography.label,
          letterSpacing: typography.letterSpacingBody,
          lineHeight: typography.label * typography.lineHeightMultiplier,
        },
        title: {
          color: theme.colors.onSurface,
          // Deep sections title at the title tier (section names are
          // longer than hub names); hubs keep the display tier.
          fontSize: hasBackAction ? typography.title : typography.display,
          fontWeight: "800",
          letterSpacing: typography.letterSpacingDisplay,
          lineHeight: (hasBackAction ? typography.title : typography.display) * 1.12,
        },
        backButton: {
          width: 48,
          height: 48,
          minWidth: 48,
          minHeight: 48,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.islandSurface,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          overflow: "hidden" as const,
        },
        titleRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
        },
        titleInRow: { flex: 1, minWidth: 0 },
        headerAction: {
          width: 48,
          height: 48,
          minWidth: 48,
          minHeight: 48,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.islandSurface,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          overflow: "hidden" as const,
        },
        footerPosition: {
          position: "absolute",
          left: theme.components.screenMargin,
          right: theme.components.screenMargin,
          bottom: islandBottom + islandHeight + 12,
        },
        fabPosition: {
          position: "absolute",
          right: theme.components.screenMargin,
          // Long en-US labels at font 1.3 wrap inside the pill
          // instead of running off the left edge.
          maxWidth: "88%",
          bottom: 100 + insets.bottom,
        },
        fab: {
          // Extended FAB: MD3 56dp; print 56; other themes follow
          // their button height with a 52 floor.
          minHeight: Math.max(52, theme.components.buttonHeight, theme.components.responderHeight),
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
          borderRadius: theme.shape.button,
          backgroundColor: theme.colors.filledButton,
          ...shadowStyle(theme, theme.elevation.level3),
        },
        fabLabel: {
          color: theme.colors.onFilledButton,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
          flexShrink: 1,
          minWidth: 0,
        },
        returnPillPosition: {
          position: "absolute",
          alignSelf: "center",
          maxWidth: "92%",
          bottom: 100 + insets.bottom,
        },
        returnPill: {
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
          borderRadius: theme.shape.button,
          backgroundColor: theme.colors.filledButton,
          ...shadowStyle(theme, theme.elevation.level3),
        },
        returnPillLabel: {
          color: theme.colors.onFilledButton,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
          flexShrink: 1,
          minWidth: 0,
        },
        stickyBar: {
          position: "absolute",
          top: insets.top + theme.spacing.sm,
          left: theme.spacing.md,
          right: theme.spacing.md,
          minHeight: 52,
          justifyContent: "center",
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.island,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: theme.colors.islandSurface,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          overflow: "hidden" as const,
          ...shadowStyle(theme, theme.elevation.level3),
        },
      }),
    [
      theme,
      typography,
      shellBackground,
      hasBackAction,
      insets.bottom,
      insets.top,
      footer,
      islandBottom,
      islandHeight,
    ],
  );
  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      {/* Ambient background lives inside a BlurTargetView SIBLING
          behind the content (never wrapping it): native blur is
          opt-in for the header action + sticky bar only, every
          other glass surface is translucent fallback. Wrapping the
          content in the target crashed Liquid Glass (recursive
          native blur) — see glass-surface.tsx. */}
      <AmbientBlurTarget backgroundColor={theme.colors.background}>
        {/* Android: behavior stays undefined on purpose — the
            manifest runs adjustResize, so the window (and this
            ScrollView's viewport) already shrinks above the
            keyboard; KeyboardAvoidingView "height"/"padding" on
            top of that double-shrinks and breaks the island
            bottom padding. iOS has no adjustResize, so it gets
            "padding". Scroll-to-focused (TextField) covers the
            rest on both platforms. */}
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={64}
            onLayout={(event) => {
              const height = event.nativeEvent.layout.height;
              viewportHeightRef.current = height;
              // Guard: layout fires on keyboard/rotation churn;
              // only a real height change re-renders the shell.
              setViewportHeight((previous) =>
                Math.abs(previous - height) > 1 ? height : previous,
              );
            }}
            onScroll={(event) => {
              const scrollY = event.nativeEvent.contentOffset.y;
              scrollYRef.current = scrollY;
              updateOverlays(scrollY);
              // Ignore scroll events fired by the restore itself while
              // a restore for this section is still pending. Hubs and
              // anchored surfaces never restore, so they never save.
              if (policy !== "restore") return;
              if (pendingRestore.current?.key === scrollStateKey) return;
              // Perf: persisting the offset is a store write;
              // 24dp granularity is plenty for restore and cuts
              // writes during a fling by an order of magnitude.
              if (Math.abs(scrollY - lastSavedOffsetRef.current) < 24) return;
              lastSavedOffsetRef.current = scrollY;
              saveScrollOffset(scrollStateKey, scrollY);
            }}
            onContentSizeChange={(_width, height) => {
              contentHeightRef.current = height;
              restoreScroll(height);
            }}
          >
            <Animated.View
              ref={(node) => {
                surfaceRef.current = node as unknown as MeasurableNode | null;
              }}
              style={[styles.surface, { opacity, transform: [{ translateX }, { scale }] }]}
            >
              {hideHeader ? null : eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
              {hideHeader ? null : headerAction || backAction || headerChip ? (
                <View style={styles.titleRow}>
                  {backAction ? (
                    <Pressable
                      {...backPress.handlers}
                      onPress={backAction.onPress}
                      accessibilityRole="button"
                      accessibilityLabel={backAction.label}
                      hitSlop={4}
                    >
                      <Animated.View style={backPress.style}>
                        <GlassSurface style={styles.backButton} intensityScale={1.2} nativeBlur>
                          <Icon
                            name={registryIcon("back")}
                            size={ICON_SIZES.row}
                            color={theme.colors.onSurface}
                          />
                        </GlassSurface>
                      </Animated.View>
                    </Pressable>
                  ) : null}
                  <Text style={[styles.title, styles.titleInRow]} accessibilityRole="header">
                    {title}
                  </Text>
                  {headerChip ? (
                    <View accessible accessibilityLabel={headerChip.label}>
                      <GlassSurface style={styles.headerChip} intensityScale={1.2} nativeBlur>
                        <Icon name={headerChip.icon} size={20} color={theme.colors.warning} />
                        <Text style={styles.headerChipLabel}>{headerChip.label}</Text>
                      </GlassSurface>
                    </View>
                  ) : null}
                  {headerAction ? (
                    <Pressable
                      {...headerPress.handlers}
                      onPress={headerAction.onPress}
                      accessibilityRole="button"
                      accessibilityLabel={headerAction.label}
                      hitSlop={4}
                    >
                      <Animated.View style={headerPress.style}>
                        <GlassSurface style={styles.headerAction} intensityScale={1.2} nativeBlur>
                          <Icon name={headerAction.icon} size={24} color={theme.colors.onSurface} />
                        </GlassSurface>
                      </Animated.View>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.title} accessibilityRole="header">
                  {title}
                </Text>
              )}
              {!hideHeader && subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
              <EntranceCascadeProvider suppressed={suppressCascade}>
                <ScreenScrollContext.Provider value={scrollApi}>
                  {/* Emphasis budget (theory item 1): one vivid
                      gradient hero per screen surface; section
                      swaps remount children, so claims follow the
                      visible section. Island stays outside — its
                      transparency is intended, never budgeted. */}
                  <EmphasisBudgetProvider>
                    <View style={styles.surface}>{children}</View>
                  </EmphasisBudgetProvider>
                </ScreenScrollContext.Provider>
              </EntranceCascadeProvider>
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
        {stickyHeader && stickyVisible ? (
          <GlassSurface
            style={styles.stickyBar}
            intensityScale={1.2}
            nativeBlur
            pointerEvents="none"
          >
            {stickyHeader.content}
          </GlassSurface>
        ) : null}
        {returnPill && pillVisible && anchor && !hideFloating && !footer ? (
          <Pressable
            {...pillPress.handlers}
            style={styles.returnPillPosition}
            onPress={() =>
              scrollRef.current?.scrollTo({
                y: anchorScrollY({
                  anchorY: anchor.y,
                  viewportHeight: viewportHeightRef.current,
                  contentHeight: contentHeightRef.current,
                }),
                animated: !reduced,
              })
            }
            accessibilityRole="button"
            accessibilityLabel={returnPill.label}
          >
            <Animated.View style={[styles.returnPill, pillPress.style]}>
              <Icon name={returnPill.icon} size={22} color={theme.colors.onFilledButton} />
              <Text style={styles.returnPillLabel}>{returnPill.label}</Text>
            </Animated.View>
          </Pressable>
        ) : null}
        {/* iOS has no adjustResize: the keyboard would cover the
            fixed pill, so it yields while typing there. Android
            shrinks the window and the pill rides above it. */}
        {footer && !(Platform.OS === "ios" && hideFloating) ? (
          <View style={styles.footerPosition}>
            <AnswerPill
              label={footer.label}
              busy={footer.busy}
              disabled={footer.disabled}
              onPress={footer.onPress}
            />
          </View>
        ) : null}
        {fab && !hideFloating && !footer ? (
          <Pressable
            {...fabPress.handlers}
            style={styles.fabPosition}
            onPress={fab.onPress}
            accessibilityRole="button"
            accessibilityLabel={fab.label}
          >
            <Animated.View style={[styles.fab, fabPress.style]}>
              <Icon name={fab.icon} size={22} color={theme.colors.onFilledButton} />
              <Text style={styles.fabLabel}>{fab.label}</Text>
            </Animated.View>
          </Pressable>
        ) : null}
      </AmbientBlurTarget>
    </SafeAreaView>
  );
}
