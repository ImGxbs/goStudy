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
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ViewStyle,
} from "react-native";
import { Text } from "./app-text";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { useFocusEffect, usePathname } from "expo-router";

import { goStudyBrand } from "@study-platform/theme";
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
import { keyboardChromeStyle, useKeyboardChromePhase } from "../ux/keyboard-chrome";
import {
  KEYBOARD_CHROME_FAB_DELAY,
  KEYBOARD_CHROME_FAB_TRAVEL_DP,
} from "../ux/keyboard-chrome-logic";
import { focusedFieldScrollY, shouldHideFloatingActions } from "../ux/keyboard-logic";
import { useKeyboardHeight } from "../ux/use-keyboard";
import {
  anchorOffScreenDistanceDp,
  pillInteractiveGate,
  pillInterpolationRange,
  pillMountGate,
  resolveScrollOverlayVoice,
  stickyInterpolationRange,
  stickyMountGate,
} from "../ux/sticky-pill-logic";
import { anchorScrollY, scrollPolicy, scrollStateKey as makeScrollStateKey } from "../ux/ux-logic";
import { AnswerPill } from "./answer-pill";
import { AppBrandIcon } from "./app-brand-icon";
import { FUNCTIONAL_GLASS } from "./glass-logic";
import { ambientFamilyForPathname, PRIMARY_LENS, TOPBAR_LENS } from "./glass-ambient-logic";
import {
  AmbientBlurTarget,
  AmbientFamilyProvider,
  GlassSurface,
  shadowStyle,
} from "./glass-surface";
import { EmphasisBudgetProvider } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { ICON_SIZES, registryIcon } from "./icon-registry";
import { islandHeightAnim } from "./island-tab-bar";
import { publishOneUiCollapse } from "./oneui-signature";
import {
  ONEUI_COLLAPSE_RANGE,
  ONEUI_HEADER_FADE_RANGE,
  resolveOneUiSignature,
} from "./oneui-signature-logic";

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

/**
 * Bottom-bar host (One UI 9.0 bottom search): a section registers
 * ONE memoized node (stable element identity — re-registering a
 * fresh element every render would loop Screen -> section ->
 * register). The shell floats it above the island, exactly where
 * the Responder pill sits, and reserves scroll padding for it.
 */
const ScreenBottomBarContext = createContext<{
  register: (node: ReactNode | null) => void;
} | null>(null);

export function useScreenBottomBar(node: ReactNode | null, enabled: boolean) {
  const host = useContext(ScreenBottomBarContext);
  useEffect(() => {
    if (!host || !enabled || node === null) return undefined;
    host.register(node);
    return () => host.register(null);
  }, [host, node, enabled]);
}

/** Anchor measurement for children of Screen (null outside a shell). */
export function useScreenScroll(): ScreenScrollApi | null {
  return useContext(ScreenScrollContext);
}

/**
 * Chrome handed to a section that owns scrolling through a
 * virtualized list (FlashList) instead of the shell ScrollView
 * (`scrollMode="child"`). The section renders `header` as its
 * ListHeaderComponent so the title scrolls away exactly as in
 * shell mode, applies `contentContainerStyle` so margins/island
 * clearance stay identical, and forwards scroll/layout events so
 * restore, sticky bar and return pill keep working. It registers
 * its scroller so scrollToField/scrollToTop reach the list.
 */
export interface ScreenListChrome {
  header: ReactNode;
  contentContainerStyle: ViewStyle;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onContentSizeChange: (width: number, height: number) => void;
  onLayout: (event: LayoutChangeEvent) => void;
  registerScroller: (scroller: ((y: number, animated: boolean) => void) | null) => void;
}

const ScreenListChromeContext = createContext<ScreenListChrome | null>(null);

/** List chrome in `scrollMode="child"`; null in shell-scroll mode. */
export function useScreenListChrome(): ScreenListChrome | null {
  return useContext(ScreenListChromeContext);
}

interface ScreenProps {
  title: string;
  /** Small greeting line above the title (Home reference layout). */
  eyebrow?: string | undefined;
  subtitle?: string | undefined;
  /** Non-interactive status chip beside the header action (streak). */
  headerChip?: { icon: IconName; label: string } | undefined;
  /** Show definitive gS icon before title (Home brand header). */
  showBrandIcon?: boolean | undefined;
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
  /**
   * "screen" (default): shell ScrollView owns scrolling.
   * "child": the child owns scrolling through a virtualized list
   * (FlashList) fed by useScreenListChrome — a same-direction list
   * nested in the shell ScrollView would render every row, so the
   * long-list sections (question bank, flashcards) opt in here.
   * Visual identity, island/Responder overlays and scroll
   * restore/anchoring semantics are preserved by the chrome.
   */
  scrollMode?: "screen" | "child" | undefined;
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
  showBrandIcon = false,
  children,
  fab,
  transitionKey,
  headerAction,
  backAction,
  anchored = false,
  anchor = null,
  returnPill = null,
  stickyHeader = null,
  scrollMode = "screen",
}: ScreenProps) {
  const childScroll = scrollMode === "child";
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
  // Island itself is unchanged; the settled measured height only
  // sizes the scroll bottom padding so content such as Questões
  // offline can scroll fully clear of it at any font scale. The
  // Responder gap reads islandHeightAnim instead (continuous during
  // the morph); padding intentionally updates once per morph, never
  // per frame, so the question list never re-renders mid-transition.
  const islandHeight = Math.max(
    nowBarActive ? 72 : theme.components.islandMinHeight,
    measuredIslandHeight,
  );
  const fabPress = usePressMotion({ haptic: "light" });
  const headerPress = usePressMotion({ haptic: "selection" });
  const backPress = usePressMotion({ haptic: "selection" });
  const { transition } = theme.motion;
  // Pilot P1: entrance cascade identity for once-per-surface.
  const entranceOnceKey = pathname + ":" + (transitionKey ?? "root");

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
  // Child-scroll mode: the section's virtualized list registers
  // its scroller here; every shell scroll (restore, anchor,
  // scroll-to-field, return pill) dispatches through it.
  const childScrollerRef = useRef<((y: number, animated: boolean) => void) | null>(null);
  const scrollToOffsetY = useCallback((y: number, animated: boolean) => {
    if (childScrollerRef.current) childScrollerRef.current(y, animated);
    else scrollRef.current?.scrollTo({ y, animated });
  }, []);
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
  // D4 sticky/pill: mounted gates only (with hysteresis, see
  // sticky-pill-logic) — inside the band, opacity/translateY are
  // interpolated from scrollYAnim on the native driver, so the
  // crossing follows the finger with zero re-render per frame.
  // pillInteractive is the 50% touch/TalkBack gate.
  const [pillMounted, setPillMounted] = useState(false);
  const [pillInteractive, setPillInteractive] = useState(false);
  const [stickyMounted, setStickyMounted] = useState(false);
  const scrollYAnim = useRef(new Animated.Value(0)).current;
  // Latest overlay gate updater, for the anchor-landing timer
  // (defined below the landing effect).
  const updateOverlaysRef = useRef<((scrollY: number, includePill?: boolean) => void) | null>(null);
  // Anchor identity whose landing scroll already happened; the
  // pill gate stays frozen until then so it cannot flash at
  // scrollY 0 in the 60ms before the anchored open lands.
  const landedScrollNonce = useRef<string | null>(null);
  const pillPress = usePressMotion({ haptic: "light" });
  // One UI signature (pilot v3): viewing/interaction collapse
  // progress is published for the island elevation gain. Only the
  // One UI pair resolves active; the collapsed bar above keeps
  // its low-end opt-out, the island lift/shadow still simplify.
  // A running session hides the header, so it publishes rest.
  const oneUiSignature = useMemo(
    () => resolveOneUiSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  const publishCollapse = oneUiSignature.active && !hideHeader;
  const publishCollapseRef = useRef(publishCollapse);
  publishCollapseRef.current = publishCollapse;
  // Tab/section focus: republish this screen's own offset so a
  // collapsed tab never leaves the island elevated over a hub at
  // the top (kept-alive tabs share the one progress value).
  useFocusEffect(
    useCallback(() => {
      if (publishCollapseRef.current) publishOneUiCollapse(scrollYRef.current);
    }, []),
  );
  // A running session owns the header: the island (Now Bar) rests
  // unelevated instead of keeping the last collapsed elevation.
  useEffect(() => {
    if (oneUiSignature.active && hideHeader) publishOneUiCollapse(0);
  }, [oneUiSignature.active, hideHeader]);
  useEffect(() => {
    if (lastScrollKey.current === scrollStateKey) return;
    lastScrollKey.current = scrollStateKey;
    setPillMounted(false);
    setPillInteractive(false);
    setStickyMounted(false);
    // The new section starts at top/anchor/restore; drop the old
    // offset so no overlay interpolates from a stale position
    // before the landing/restore scroll event lands.
    scrollYRef.current = 0;
    scrollYAnim.setValue(0);
    if (publishCollapseRef.current) publishOneUiCollapse(0);
    if (policy !== "restore") {
      pendingRestore.current = null;
      if (policy === "top") scrollToOffsetY(0, false);
      return;
    }
    const offset = loadScrollOffset(scrollStateKey);
    pendingRestore.current = offset > 0 ? { key: scrollStateKey, offset } : null;
    if (offset === 0) {
      scrollToOffsetY(0, false);
    }
  }, [scrollStateKey, policy, scrollToOffsetY, scrollYAnim]);
  const restoreScroll = (contentHeight: number) => {
    const pending = pendingRestore.current;
    if (!pending || pending.key !== scrollStateKey) return;
    if (contentHeight <= pending.offset) return; // content still loading
    pendingRestore.current = null;
    scrollToOffsetY(pending.offset, false);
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
      const targetY = anchorScrollY({
        anchorY: current.y,
        viewportHeight: viewportHeightRef.current,
        contentHeight: contentHeightRef.current,
      });
      scrollToOffsetY(targetY, false);
      // D4: the landing may not emit a scroll event (already
      // there); sync the animated value and gates to the target
      // so sticky/pill settle exactly where the list landed.
      scrollYRef.current = targetY;
      scrollYAnim.setValue(targetY);
      landedScrollNonce.current = anchor.nonce;
      if (publishCollapseRef.current) publishOneUiCollapse(targetY);
      updateOverlaysRef.current?.(targetY);
    }, 60);
    return () => clearTimeout(timer);
  }, [anchor, scrollToOffsetY, scrollYAnim]);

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
              // Shell mode: surface sits below the content
              // paddingTop inside the scroll content. Child mode:
              // surface is the viewport, so content Y is the
              // current offset plus the on-screen position.
              y: childScroll
                ? scrollYRef.current + pageY - surfacePageY
                : pageY - surfacePageY + theme.spacing.lg,
              height,
              nonce: "",
            });
          });
        });
      }),
    [theme.spacing.lg, childScroll],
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
            scrollToOffsetY(target, !reduced);
          }
        });
      }, 280);
    },
    [measureAnchor, reduced, scrollToOffsetY],
  );
  const scrollToTop = useCallback(
    (animated = true) => {
      scrollToOffsetY(0, animated && !reduced);
    },
    [reduced, scrollToOffsetY],
  );
  const scrollApi = useMemo<ScreenScrollApi>(
    () => ({ measureAnchor, viewportHeight, scrollToField, scrollToTop }),
    [measureAnchor, viewportHeight, scrollToField, scrollToTop],
  );
  const keyboardHeight = useKeyboardHeight();
  const hideFloating = shouldHideFloatingActions(keyboardHeight);
  // Pilot D2: FAB/return pill stay mounted and leave/return on the
  // shared keyboard-chrome progress (lagging the island by 8%),
  // instead of unmounting in a dry cut after the keyboard rises.
  // Reduced motion (not low-end) fades in place: travel 0.
  // hideFloating now only gates the iOS Responder yield below.
  const keyboardPhase = useKeyboardChromePhase();
  const keyboardHidden = keyboardPhase === "hidden";
  const keyboardVisible = keyboardPhase === "visible";
  const chromeStyle = useMemo(
    () =>
      keyboardChromeStyle({
        travelDp: reducedMotion ? 0 : KEYBOARD_CHROME_FAB_TRAVEL_DP,
        delayFraction: KEYBOARD_CHROME_FAB_DELAY,
        reducedMotion,
      }),
    [reducedMotion],
  );

  // D4 overlay voice: band/offset/curve per theme over existing
  // motion tokens; reduced and low-end are separate opacity-only
  // voices here (the fused `reduced` above still owns section
  // transitions and scroll-to-field/top).
  const overlayVoice = useMemo(
    () => resolveScrollOverlayVoice(theme.id, { reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  // One UI 9.0 expandable app bar: the large title scrolls away
  // (viewing area) and a compact frosted bar fades in. Low-end
  // keeps the plain large title (no per-scroll interpolation).
  const collapsingTitle = theme.components.collapsingTitle && !lowEnd && !hideHeader;
  const [bottomBar, setBottomBar] = useState<ReactNode | null>(null);
  const bottomBarHost = useMemo(
    () => ({ register: (node: ReactNode | null) => setBottomBar(node) }),
    [],
  );
  const hasReturnPill = returnPill !== null;
  const stickyShowAfterY = stickyHeader?.showAfterY;
  const hasScrollOverlays = hasReturnPill || stickyHeader !== null;
  // Gate updates only: mount/unmount with hysteresis and the
  // pill's 50% touch/TalkBack gate. The visible crossing itself
  // is native interpolation of scrollYAnim (below), so this runs
  // on scroll events but re-renders only when a gate flips.
  const updateOverlays = useCallback(
    (scrollY: number, includePill = true) => {
      if (includePill) {
        const current = anchorRef.current;
        const distance =
          hasReturnPill && current !== null
            ? anchorOffScreenDistanceDp({
                anchorY: current.y,
                anchorHeight: current.height,
                scrollY,
                viewportHeight: viewportHeightRef.current,
              })
            : null;
        setPillMounted((previous) => pillMountGate(previous, distance));
        const interactive = pillInteractiveGate(distance, overlayVoice.pillBandDp);
        setPillInteractive((previous) => (previous === interactive ? previous : interactive));
      }
      setStickyMounted((previous) =>
        stickyShowAfterY === undefined
          ? false
          : stickyMountGate(previous, scrollY, stickyShowAfterY, overlayVoice.stickyBandDp),
      );
    },
    [hasReturnPill, stickyShowAfterY, overlayVoice],
  );
  updateOverlaysRef.current = updateOverlays;
  // Measurement landing, theme voice or viewport change can move
  // the gates without a scroll event; recompute at the current
  // offset. The pill gate waits for the anchor landing scroll
  // (see landedScrollNonce) so it cannot flash before it.
  const anchorY = anchor?.y;
  const anchorHeight = anchor?.height;
  const anchorNonce = anchor?.nonce;
  useEffect(() => {
    const pillReady = anchorNonce === undefined || landedScrollNonce.current === anchorNonce;
    updateOverlays(scrollYRef.current, pillReady);
  }, [updateOverlays, viewportHeight, anchorY, anchorHeight, anchorNonce]);

  // D4 interpolations: opacity/translateY as a function of the
  // scroll offset, native driver, theme curve shaping the band.
  // Sticky band centered on showAfterY (crossfade with the module
  // header); pill band measured in dp beyond the viewport edge,
  // either direction, always rising from below. Null ranges
  // (unmeasured geometry) fall back to settled values at render;
  // the mount gates keep those surfaces unmounted meanwhile.
  const overlayCurve = theme.motion.curve[overlayVoice.curve];
  const overlayEasing = useMemo(
    () => Easing.bezier(overlayCurve[0], overlayCurve[1], overlayCurve[2], overlayCurve[3]),
    [overlayCurve],
  );
  const stickyOpacity = useMemo(() => {
    const range =
      stickyShowAfterY === undefined
        ? null
        : stickyInterpolationRange(stickyShowAfterY, overlayVoice.stickyBandDp);
    return range
      ? scrollYAnim.interpolate({
          inputRange: range,
          outputRange: [0, 1],
          easing: overlayEasing,
          extrapolate: "clamp",
        })
      : null;
  }, [scrollYAnim, stickyShowAfterY, overlayVoice.stickyBandDp, overlayEasing]);
  const stickyTranslateY = useMemo(() => {
    const range =
      stickyShowAfterY === undefined
        ? null
        : stickyInterpolationRange(stickyShowAfterY, overlayVoice.stickyBandDp);
    return range
      ? scrollYAnim.interpolate({
          inputRange: range,
          outputRange: [overlayVoice.stickyTranslateYDp, 0],
          easing: overlayEasing,
          extrapolate: "clamp",
        })
      : null;
  }, [
    scrollYAnim,
    stickyShowAfterY,
    overlayVoice.stickyBandDp,
    overlayVoice.stickyTranslateYDp,
    overlayEasing,
  ]);
  // Pill progress per exit segment, added (disjoint supports):
  // the below exit runs the easing mirrored, so opacity at a
  // given distance beyond the edge is the same whichever side
  // the anchor left by — in particular the 50% touch gate never
  // opens on a nearly invisible pill. See sticky-pill-logic.
  const overlayEasingMirrored = useMemo(
    () => (progress: number) => 1 - overlayEasing(1 - progress),
    [overlayEasing],
  );
  const pillProgress = useMemo(() => {
    const range =
      anchorY === undefined
        ? null
        : pillInterpolationRange({
            anchorY,
            anchorHeight,
            viewportHeight,
            bandDp: overlayVoice.pillBandDp,
          });
    if (!range) return null;
    const belowExit = scrollYAnim.interpolate({
      inputRange: [range[0], range[1]],
      outputRange: [1, 0],
      easing: overlayEasingMirrored,
      extrapolate: "clamp",
    });
    const aboveExit = scrollYAnim.interpolate({
      inputRange: [range[2], range[3]],
      outputRange: [0, 1],
      easing: overlayEasing,
      extrapolate: "clamp",
    });
    return Animated.add(belowExit, aboveExit);
  }, [
    scrollYAnim,
    anchorY,
    anchorHeight,
    viewportHeight,
    overlayVoice.pillBandDp,
    overlayEasing,
    overlayEasingMirrored,
  ]);
  const pillTranslateY = useMemo(
    () =>
      pillProgress
        ? Animated.multiply(Animated.subtract(1, pillProgress), overlayVoice.pillTranslateYDp)
        : null,
    [pillProgress, overlayVoice.pillTranslateYDp],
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
        theme.motion.curve[theme.motion.intent.transition.curve],
      );
      return () => animation.stop();
    }
    return undefined;
    // animateTo reads current tokens; re-running on theme identity
    // alone would replay transitions, so deps are the signals only.
  }, [exiting, sectionExit, transitionKey]);

  // Enter phase: section key changed (or deep-link first mount into
  // a section). Start present-but-offset and settle with the theme's
  // transition curve (Pilot P1: no One UI leak). The exit phase already dimmed the old surface, so the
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
      theme.motion.curve[theme.motion.intent.transition.curve],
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
          // island + gap + Responder pill + breathing room. The
          // setup summary bar is taller (texts + action), so it
          // reserves its own height instead.
          paddingBottom: footer
            ? islandBottom +
              islandHeight +
              12 +
              (footer.summaryTitle
                ? Math.max(76, theme.components.responderHeight + 24)
                : theme.components.responderHeight) +
              32
            : islandBottom + islandHeight + 32 + (bottomBar ? 72 : 0),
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
          backgroundColor: theme.colors.surfaceElevated,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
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
          backgroundColor: theme.colors.surfaceElevated,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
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
          backgroundColor: theme.colors.surfaceElevated,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
          overflow: "hidden" as const,
        },
        footerPosition: {
          position: "absolute",
          left: theme.components.screenMargin,
          right: theme.components.screenMargin,
          // Bottom is set inline from islandHeightAnim (Pilot A2):
          // the Responder keeps its shape and 12dp gap and follows
          // the island top continuously during the Now Bar morph,
          // with no per-frame re-render of this shell.
        },
        // Setup B summary bar: floating functional layer above the
        // island (glass criterion), selection + recipe on the
        // left, the Começar pill on the right — as sketched.
        summaryBar: {
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          padding: theme.spacing.sm + 4,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: theme.colors.islandSurface,
          borderWidth: theme.components.navigationBorderWidth,
          borderColor: theme.colors.islandBorder,
          overflow: "hidden" as const,
          ...shadowStyle(theme, theme.elevation.level3),
        },
        summaryTexts: { flex: 1, minWidth: 0, gap: 2, paddingLeft: theme.spacing.xs },
        summaryTitle: {
          color: theme.colors.onSurface,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        summarySubtitle: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.caption,
          lineHeight: typography.caption * typography.lineHeightMultiplier,
          fontVariant: ["tabular-nums"] as const,
        },
        summaryAction: {
          minHeight: Math.max(52, theme.components.responderHeight),
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.shape.button,
          overflow: "hidden" as const,
          // Two-action summary bars share the row with the texts:
          // shrink + fit the label instead of squeezing a sibling
          // into a vertical letter stack (Gabriel, 2026-12-30).
          flexShrink: 1,
          minWidth: 0,
        },
        summaryActionLabel: {
          color: theme.colors.onFilledButton,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        // Timer C+ secondary (Encerrar): tonal pill, same 52dp
        // floor as the primary, never competing with it.
        summarySecondary: {
          minHeight: Math.max(52, theme.components.responderHeight),
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.xs,
          paddingHorizontal: theme.spacing.sm,
          borderRadius: theme.shape.button,
          backgroundColor: theme.colors.surfaceContainerHigh,
          overflow: "hidden" as const,
          flexShrink: 1,
          minWidth: 0,
        },
        summarySecondaryLabel: {
          color: theme.colors.onSurface,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        // Primeira vitória B: two-pill fixed bar (Explorar quiet
        // tonal + primary pill) when a footer carries a secondary
        // without summary texts. Absent everywhere else, so the
        // Responder/setup bars render exactly as before.
        footerPillRow: {
          flexDirection: "row",
          alignItems: "stretch",
          gap: theme.spacing.sm,
          width: "100%",
        },
        // Exam bar fix (Gabriel device photo, 2026-12-30):
        // Anterior/Finalizar were flexShrink:0 with 24dp padding
        // and took the row, leaving the flex:1/minWidth:0 primary
        // ~70dp; its 48dp of pill padding left ~22dp of text, so
        // "Próxima" wrapped letter by letter. Every slot now
        // shares the row proportionally and labels fit on one
        // line; no slot can starve a sibling.
        footerPillSlot: { flex: 1, minWidth: 0 },
        footerPillPrimary: { flex: 1.1, minWidth: 0 },
        footerPillSecondary: {
          minHeight: Math.max(52, theme.components.responderHeight),
          flex: 1,
          alignSelf: "stretch",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 2,
          paddingHorizontal: theme.spacing.sm,
          borderRadius: theme.shape.button,
          backgroundColor: theme.colors.surfaceContainerHigh,
          overflow: "hidden" as const,
          minWidth: 0,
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
        // D4: position on the animated wrapper (opacity/translateY
        // animate the whole surface, blur included — blur intensity
        // itself is never animated); geometry/material unchanged.
        stickyPosition: {
          position: "absolute",
          top: insets.top + theme.spacing.sm,
          left: theme.spacing.md,
          right: theme.spacing.md,
        },
        stickyBar: {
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
        // One UI 9.0 collapsed app bar: compact frosted capsule,
        // no solid bar; the large title owns the resting state.
        collapsedBarPosition: {
          position: "absolute",
          top: insets.top + theme.spacing.sm,
          left: theme.components.screenMargin,
          right: theme.components.screenMargin,
        },
        collapsedBar: {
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
        collapsedTitle: {
          color: theme.colors.onSurface,
          fontSize: typography.body + 1,
          lineHeight: (typography.body + 1) * 1.2,
          fontWeight: "700",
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
      bottomBar,
    ],
  );
  // Shared by the shell ScrollView and a child virtualized list
  // (scrollMode="child" forwards its events through the chrome).
  const handleLayout = (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    viewportHeightRef.current = height;
    // Guard: layout fires on keyboard/rotation churn;
    // only a real height change re-renders the shell.
    setViewportHeight((previous) => (Math.abs(previous - height) > 1 ? height : previous));
  };
  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const scrollY = event.nativeEvent.contentOffset.y;
    scrollYRef.current = scrollY;
    // Child-list mode has no Animated.event; feed the collapsed
    // bar interpolation from the plain handler there.
    if (childScroll && collapsingTitle) scrollYAnim.setValue(scrollY);
    // One UI signature: the island elevation follows the same
    // scroll progress as the collapsing title (native-driver
    // interpolation of the shared value; this is one setValue
    // per scroll event, like the sheet drag precedent).
    if (publishCollapse) publishOneUiCollapse(scrollY);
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
  };
  // D4: with sticky/pill present, the scroll offset also feeds
  // scrollYAnim on the native driver (same pattern as the Home
  // flashcard carousel); handleScroll stays as the JS listener
  // for gates/restore. The listener reads the latest closure
  // through a ref so the native event mapping is created once.
  // Screens without overlays keep the plain handler untouched.
  // CRITICAL: Animated.event with useNativeDriver returns an
  // AnimatedEvent OBJECT, not a callable handler — only an
  // Animated component (Animated.ScrollView below) knows how to
  // attach it. Handing it to a plain ScrollView/FlashList makes
  // RN call it as a function on scroll ("Object is not a
  // function", _handleScroll). The child list chrome therefore
  // always receives the plain handleScroll.
  const scrollListenerRef = useRef(handleScroll);
  scrollListenerRef.current = handleScroll;
  const animatedHandleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollYAnim } } }], {
        useNativeDriver: true,
        listener: (event: NativeSyntheticEvent<NativeScrollEvent>) =>
          scrollListenerRef.current(event),
      }),
    [scrollYAnim],
  );
  const onScroll = hasScrollOverlays || collapsingTitle ? animatedHandleScroll : handleScroll;
  const handleContentSizeChange = (_width: number, height: number) => {
    contentHeightRef.current = height;
    restoreScroll(height);
  };
  const registerScroller = useCallback(
    (scroller: ((y: number, animated: boolean) => void) | null) => {
      childScrollerRef.current = scroller;
    },
    [],
  );

  // Title block shared by both scroll modes: rendered directly in
  // shell mode, handed to the child's list header in child mode so
  // it scrolls away identically.
  const headerContent = (
    <>
      {hideHeader ? null : eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      {hideHeader ? null : headerAction || backAction || headerChip || showBrandIcon ? (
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
                <GlassSurface style={styles.backButton}>
                  <Icon
                    name={registryIcon("back")}
                    size={ICON_SIZES.row}
                    color={theme.colors.onSurface}
                  />
                </GlassSurface>
              </Animated.View>
            </Pressable>
          ) : null}
          {showBrandIcon ? <AppBrandIcon size={48} /> : null}
          <Text style={[styles.title, styles.titleInRow]} accessibilityRole="header">
            {title}
          </Text>
          {headerChip ? (
            <View accessible accessibilityLabel={headerChip.label}>
              <GlassSurface style={styles.headerChip}>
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
                <GlassSurface style={styles.headerAction}>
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
    </>
  );
  // One UI signature: the large header crossfades (and, outside
  // reduced motion, shrinks slightly from its top-left) as it
  // collapses into the frosted bar — the two crossfade over the
  // same scroll band. Other themes render the header untouched.
  const headerNode = collapsingTitle ? (
    <Animated.View
      style={{
        gap: 12,
        opacity: scrollYAnim.interpolate({
          inputRange: [...ONEUI_HEADER_FADE_RANGE],
          outputRange: [1, 0],
          extrapolate: "clamp",
        }),
        transform: [
          {
            scale: scrollYAnim.interpolate({
              inputRange: [...ONEUI_HEADER_FADE_RANGE],
              outputRange: [1, oneUiSignature.headerScaleTo],
              extrapolate: "clamp",
            }),
          },
        ],
        transformOrigin: "0% 0%",
      }}
    >
      {headerContent}
    </Animated.View>
  ) : (
    headerContent
  );
  const listChrome: ScreenListChrome = {
    header: headerNode,
    contentContainerStyle: styles.content,
    // Plain handler only: FlashList is not an Animated component
    // and cannot consume the native AnimatedEvent object.
    onScroll: handleScroll,
    onContentSizeChange: handleContentSizeChange,
    onLayout: handleLayout,
    registerScroller,
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      {/* Ambient background lives inside a BlurTargetView SIBLING
          behind the content (never wrapping it): native blur is
          opt-in for the header action + sticky bar only, every
          other glass surface is translucent fallback. Wrapping the
          content in the target crashed Liquid Glass (recursive
          native blur) — see glass-surface.tsx. */}
      {/* Ambient identity: hue family follows the area/tab and
          calms (desaturates/dims) while answering or in a timed
          session — reading stays on near-opaque cards, the color
          lives at the edges. Other themes ignore the provider. */}
      <AmbientFamilyProvider
        family={ambientFamilyForPathname(pathname)}
        calm={activeChrome !== null || nowBarActive}
      >
        <AmbientBlurTarget backgroundColor={theme.colors.background}>
          {/* Android: behavior stays undefined on purpose — the
            manifest runs adjustResize, so the window (and this
            ScrollView's viewport) already shrinks above the
            keyboard; KeyboardAvoidingView "height"/"padding" on
            top of that double-shrinks and breaks the island
            bottom padding. iOS has no adjustResize, so it gets
            "padding". Scroll-to-focused (TextField) covers the
            rest on both platforms. */}
          <ScreenBottomBarContext.Provider value={bottomBarHost}>
            <KeyboardAvoidingView
              style={styles.fill}
              behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
              {childScroll ? (
                <Animated.View
                  ref={(node) => {
                    surfaceRef.current = node as unknown as MeasurableNode | null;
                  }}
                  style={[styles.fill, { opacity, transform: [{ translateX }, { scale }] }]}
                >
                  <EntranceCascadeProvider suppressed={suppressCascade} onceKey={entranceOnceKey}>
                    <ScreenScrollContext.Provider value={scrollApi}>
                      <ScreenListChromeContext.Provider value={listChrome}>
                        <EmphasisBudgetProvider>{children}</EmphasisBudgetProvider>
                      </ScreenListChromeContext.Provider>
                    </ScreenScrollContext.Provider>
                  </EntranceCascadeProvider>
                </Animated.View>
              ) : (
                <Animated.ScrollView
                  ref={scrollRef}
                  style={styles.scroll}
                  contentContainerStyle={styles.content}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  // D4: 16 only while sticky/pill interpolate from the
                  // offset (subject lessons today); every other screen
                  // keeps 64. The JS listener body is gate-guarded, so
                  // the cost is the call, not re-renders. QA B2: the
                  // One UI collapse publish alone never tightens the
                  // throttle on low-end — it keeps 64 there (the
                  // island elevation still updates, coarsely, which
                  // is the low-end simplification), so weak hardware
                  // does not pay a 16ms JS scroll stream on every
                  // One UI screen for a shadow halo.
                  scrollEventThrottle={
                    hasScrollOverlays || collapsingTitle || (publishCollapse && !lowEnd) ? 16 : 64
                  }
                  onLayout={handleLayout}
                  onScroll={onScroll}
                  onContentSizeChange={handleContentSizeChange}
                >
                  <Animated.View
                    ref={(node) => {
                      surfaceRef.current = node as unknown as MeasurableNode | null;
                    }}
                    style={[styles.surface, { opacity, transform: [{ translateX }, { scale }] }]}
                  >
                    {headerNode}
                    <EntranceCascadeProvider suppressed={suppressCascade} onceKey={entranceOnceKey}>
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
                </Animated.ScrollView>
              )}
            </KeyboardAvoidingView>
          </ScreenBottomBarContext.Provider>
          {collapsingTitle ? (
            // Collapsed app bar: duplicated visual context (the
            // large title is already in the accessibility tree), so
            // it stays out of TalkBack and never takes touch.
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.collapsedBarPosition,
                {
                  opacity: scrollYAnim.interpolate({
                    inputRange: [...ONEUI_COLLAPSE_RANGE],
                    outputRange: [0, 1],
                    extrapolate: "clamp",
                  }),
                  // Signature settle: rises the last 8dp and
                  // scales from 0.985 into place; reduced motion
                  // resolves both to neutral (crossfade only).
                  // Blur intensity itself is never animated.
                  transform: [
                    {
                      translateY: scrollYAnim.interpolate({
                        inputRange: [...ONEUI_COLLAPSE_RANGE],
                        outputRange: [oneUiSignature.barTranslateYDp, 0],
                        extrapolate: "clamp",
                      }),
                    },
                    {
                      scale: scrollYAnim.interpolate({
                        inputRange: [...ONEUI_COLLAPSE_RANGE],
                        outputRange: [oneUiSignature.barScaleFrom, 1],
                        extrapolate: "clamp",
                      }),
                    },
                  ],
                },
              ]}
            >
              <GlassSurface
                material={FUNCTIONAL_GLASS}
                nativeBlur
                nativeLiquidGlass
                lensRole={TOPBAR_LENS}
                style={styles.collapsedBar}
                pointerEvents="none"
              >
                <Text style={styles.collapsedTitle} numberOfLines={1}>
                  {title}
                </Text>
              </GlassSurface>
            </Animated.View>
          ) : null}
          {bottomBar && !footer ? (
            // One UI 9.0 bottom search: floats above the island in
            // the Responder slot; with the keyboard up the window
            // shrinks (adjustResize) and it rides above the keys.
            <Animated.View
              style={[
                styles.footerPosition,
                {
                  bottom:
                    keyboardHeight > 0 ? 12 : Animated.add(islandBottom + 12, islandHeightAnim),
                },
              ]}
            >
              {bottomBar}
            </Animated.View>
          ) : null}
          {stickyHeader && stickyMounted ? (
            // D4: duplicated visual context (the module name is
            // already readable in the list header), so the sticky
            // stays out of the accessibility tree always — mounted
            // early, a focusable invisible text would be a defect.
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.stickyPosition,
                {
                  opacity: stickyOpacity ?? 1,
                  transform: [{ translateY: stickyTranslateY ?? 0 }],
                },
              ]}
            >
              <GlassSurface
                material={FUNCTIONAL_GLASS}
                style={styles.stickyBar}
                intensityScale={1.2}
                nativeBlur
                pointerEvents="none"
              >
                {stickyHeader.content}
              </GlassSurface>
            </Animated.View>
          ) : null}
          {returnPill && pillMounted && anchor && !footer ? (
            <Pressable
              {...pillPress.handlers}
              style={styles.returnPillPosition}
              // D4 50% gate: before it the pill is mounted but inert
              // and out of the accessibility tree — never touch or
              // focus something nearly invisible. No live region, no
              // focus steal when it appears. Pilot D2 composes the
              // keyboard gate on top: untappable from the exit's
              // first frame until the return settles, out of the
              // TalkBack tree while hidden behind the keyboard.
              pointerEvents={pillInteractive && keyboardVisible ? "auto" : "none"}
              accessibilityElementsHidden={!pillInteractive || keyboardHidden}
              importantForAccessibility={
                pillInteractive && !keyboardHidden ? "auto" : "no-hide-descendants"
              }
              onPress={() =>
                scrollToOffsetY(
                  anchorScrollY({
                    anchorY: anchor.y,
                    viewportHeight: viewportHeightRef.current,
                    contentHeight: contentHeightRef.current,
                  }),
                  // D4 decision: system animated scroll is cheap;
                  // low-end gets it back, only reduced motion jumps.
                  !reducedMotion,
                )
              }
              accessibilityRole="button"
              accessibilityLabel={returnPill.label}
            >
              <Animated.View
                style={{
                  // D4 scroll progress x D2 keyboard progress: either
                  // one can hide the pill; travels compose.
                  opacity: Animated.multiply(pillProgress ?? 1, chromeStyle.opacity),
                  transform: [{ translateY: pillTranslateY ?? 0 }, ...chromeStyle.transform],
                }}
              >
                <Animated.View style={pillPress.style}>
                  <GlassSurface
                    material={FUNCTIONAL_GLASS}
                    nativeLiquidGlass
                    style={styles.returnPill}
                  >
                    <Icon name={returnPill.icon} size={22} color={theme.colors.onFilledButton} />
                    <Text style={styles.returnPillLabel}>{returnPill.label}</Text>
                  </GlassSurface>
                </Animated.View>
              </Animated.View>
            </Pressable>
          ) : null}
          {/* iOS has no adjustResize: the keyboard would cover the
            fixed pill, so it yields while typing there. Android
            shrinks the window and the pill rides above it. */}
          {footer && !(Platform.OS === "ios" && hideFloating) ? (
            footer.summaryTitle ? (
              // Setup B: the summary bar leaves/returns with the
              // island while searching (keyboard chrome, Pilot D2)
              // instead of covering the results; the Responder pill
              // below keeps its own always-on rule.
              // Split nodes (same pattern as the island shell): the
              // outer view carries the JS-driven animated `bottom`
              // (islandHeightAnim), the inner carries the
              // native-driven keyboard chrome (opacity/transform).
              // Mixing them on one node makes the native animated
              // module reject `bottom` ("Style property 'bottom' is
              // not supported by native animated module").
              <Animated.View
                pointerEvents={keyboardVisible ? "auto" : "none"}
                accessibilityElementsHidden={keyboardHidden}
                importantForAccessibility={keyboardHidden ? "no-hide-descendants" : "auto"}
                style={[
                  styles.footerPosition,
                  { bottom: Animated.add(islandBottom + 12, islandHeightAnim) },
                ]}
              >
                <Animated.View
                  style={{
                    opacity: chromeStyle.opacity,
                    transform: chromeStyle.transform,
                  }}
                >
                  <GlassSurface
                    material={FUNCTIONAL_GLASS}
                    nativeLiquidGlass
                    lensRole={PRIMARY_LENS}
                    style={styles.summaryBar}
                  >
                    {footer.onSummaryPress ? (
                      <Pressable
                        testID={footer.summaryTestID}
                        onPress={footer.onSummaryPress}
                        accessibilityRole="button"
                        accessibilityLabel={
                          footer.summaryAccessibilityLabel ??
                          [footer.summaryTitle, footer.summarySubtitle].filter(Boolean).join(". ")
                        }
                        style={({ pressed }) => [
                          styles.summaryTexts,
                          { minHeight: 48, justifyContent: "center", opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <Text style={styles.summaryTitle} numberOfLines={1}>
                          {footer.summaryTitle}
                        </Text>
                        {footer.summarySubtitle ? (
                          <Text style={styles.summarySubtitle} numberOfLines={2}>
                            {footer.summarySubtitle}
                          </Text>
                        ) : null}
                      </Pressable>
                    ) : (
                      <View
                        style={styles.summaryTexts}
                        accessible
                        accessibilityLabel={[footer.summaryTitle, footer.summarySubtitle]
                          .filter(Boolean)
                          .join(". ")}
                      >
                        <Text style={styles.summaryTitle} numberOfLines={1}>
                          {footer.summaryTitle}
                        </Text>
                        {footer.summarySubtitle ? (
                          <Text style={styles.summarySubtitle} numberOfLines={2}>
                            {footer.summarySubtitle}
                          </Text>
                        ) : null}
                      </View>
                    )}
                    {footer.secondary ? (
                      <Pressable
                        testID={footer.secondary.testID}
                        onPress={footer.secondary.onPress}
                        disabled={footer.secondary.disabled || footer.busy}
                        accessibilityRole="button"
                        accessibilityLabel={footer.secondary.label}
                        accessibilityState={{
                          disabled: footer.secondary.disabled || footer.busy,
                          busy: footer.busy,
                        }}
                        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
                      >
                        <View style={styles.summarySecondary}>
                          {footer.secondary.actionIcon ? (
                            <Icon
                              name={footer.secondary.actionIcon as IconName}
                              size={20}
                              color={theme.colors.onSurface}
                            />
                          ) : null}
                          <Text
                            style={styles.summarySecondaryLabel}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {footer.secondary.actionLabel ?? footer.secondary.label}
                          </Text>
                        </View>
                      </Pressable>
                    ) : null}
                    <Pressable
                      {...fabPress.handlers}
                      testID={footer.testID}
                      onPress={footer.onPress}
                      disabled={footer.disabled || footer.busy}
                      accessibilityRole="button"
                      accessibilityLabel={footer.label}
                      accessibilityState={{
                        disabled: footer.disabled || footer.busy,
                        busy: footer.busy,
                      }}
                    >
                      <Animated.View
                        style={[
                          styles.summaryAction,
                          {
                            backgroundColor: footer.disabled
                              ? theme.colors.surfaceContainerHighest
                              : theme.colors.filledButton,
                          },
                          fabPress.style,
                        ]}
                      >
                        {theme.effects.brandGradientEnabled && !footer.disabled ? (
                          <>
                            <LinearGradient
                              colors={[goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={StyleSheet.absoluteFill}
                              pointerEvents="none"
                            />
                            <View
                              style={[
                                StyleSheet.absoluteFill,
                                { backgroundColor: goStudyBrand.pillTextVeil },
                              ]}
                              pointerEvents="none"
                            />
                          </>
                        ) : null}
                        <Icon
                          name={(footer.actionIcon as IconName | undefined) ?? "play"}
                          size={20}
                          color={
                            footer.disabled
                              ? theme.colors.onSurfaceMuted
                              : theme.colors.onFilledButton
                          }
                        />
                        <Text
                          style={[
                            styles.summaryActionLabel,
                            footer.disabled ? { color: theme.colors.onSurfaceMuted } : null,
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {footer.actionLabel ?? footer.label}
                        </Text>
                      </Animated.View>
                    </Pressable>
                  </GlassSurface>
                </Animated.View>
              </Animated.View>
            ) : (
              <Animated.View
                style={[
                  styles.footerPosition,
                  { bottom: Animated.add(islandBottom + 12, islandHeightAnim) },
                ]}
              >
                {footer.secondary ? (
                  // Primeira vitória B two-pill bar: quiet tonal
                  // secondary (Explorar) beside the primary pill,
                  // same fixed slot above the island.
                  <View style={styles.footerPillRow}>
                    <Pressable
                      testID={footer.secondary.testID}
                      onPress={footer.secondary.onPress}
                      disabled={footer.secondary.disabled || footer.busy}
                      accessibilityRole="button"
                      accessibilityLabel={footer.secondary.label}
                      accessibilityState={{
                        disabled: footer.secondary.disabled || footer.busy,
                        busy: footer.busy,
                      }}
                      style={({ pressed }) => [
                        styles.footerPillSlot,
                        { opacity: pressed ? 0.75 : 1 },
                      ]}
                    >
                      <GlassSurface
                        material={FUNCTIONAL_GLASS}
                        nativeLiquidGlass
                        style={styles.footerPillSecondary}
                      >
                        {footer.secondary.actionIcon ? (
                          <Icon
                            name={footer.secondary.actionIcon as IconName}
                            size={18}
                            color={
                              footer.secondary.disabled
                                ? theme.colors.onSurfaceMuted
                                : theme.colors.onSurface
                            }
                          />
                        ) : null}
                        <Text
                          style={[
                            styles.summarySecondaryLabel,
                            footer.secondary.disabled
                              ? { color: theme.colors.onSurfaceMuted }
                              : null,
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {footer.secondary.actionLabel ?? footer.secondary.label}
                        </Text>
                      </GlassSurface>
                    </Pressable>
                    <View style={styles.footerPillPrimary}>
                      <AnswerPill
                        compact
                        label={footer.label}
                        accessibilityLabel={footer.accessibilityLabel}
                        busy={footer.busy}
                        disabled={footer.disabled}
                        onPress={footer.onPress}
                      />
                    </View>
                    {footer.tertiary ? (
                      // Exam bar (Responder A+C+B): Anterior ·
                      // Próxima · Finalizar above the island.
                      <Pressable
                        testID={footer.tertiary.testID}
                        onPress={footer.tertiary.onPress}
                        disabled={footer.tertiary.disabled || footer.busy}
                        accessibilityRole="button"
                        accessibilityLabel={footer.tertiary.label}
                        accessibilityState={{
                          disabled: footer.tertiary.disabled || footer.busy,
                          busy: footer.busy,
                        }}
                        style={({ pressed }) => [
                          styles.footerPillSlot,
                          { opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <GlassSurface
                          material={FUNCTIONAL_GLASS}
                          nativeLiquidGlass
                          style={styles.footerPillSecondary}
                        >
                          {footer.tertiary.actionIcon ? (
                            <Icon
                              name={footer.tertiary.actionIcon as IconName}
                              size={18}
                              color={
                                footer.tertiary.disabled
                                  ? theme.colors.onSurfaceMuted
                                  : theme.colors.onSurface
                              }
                            />
                          ) : null}
                          <Text
                            style={[
                              styles.summarySecondaryLabel,
                              footer.tertiary.disabled
                                ? { color: theme.colors.onSurfaceMuted }
                                : null,
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {footer.tertiary.actionLabel ?? footer.tertiary.label}
                          </Text>
                        </GlassSurface>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <AnswerPill
                    label={footer.label}
                    accessibilityLabel={footer.accessibilityLabel}
                    busy={footer.busy}
                    disabled={footer.disabled}
                    onPress={footer.onPress}
                  />
                )}
              </Animated.View>
            )
          ) : null}
          {fab && !footer ? (
            <Pressable
              {...fabPress.handlers}
              style={styles.fabPosition}
              // Pilot D2 keyboard gate (see return pill above).
              pointerEvents={keyboardVisible ? "auto" : "none"}
              accessibilityElementsHidden={keyboardHidden}
              importantForAccessibility={keyboardHidden ? "no-hide-descendants" : "auto"}
              onPress={fab.onPress}
              accessibilityRole="button"
              accessibilityLabel={fab.label}
            >
              <Animated.View
                style={{
                  // Press motion x D2 keyboard progress, composed.
                  opacity: Animated.multiply(fabPress.style.opacity, chromeStyle.opacity),
                  transform: [...fabPress.style.transform, ...chromeStyle.transform],
                }}
              >
                <GlassSurface material={FUNCTIONAL_GLASS} nativeLiquidGlass style={styles.fab}>
                  <Icon name={fab.icon} size={22} color={theme.colors.onFilledButton} />
                  <Text style={styles.fabLabel}>{fab.label}</Text>
                </GlassSurface>
              </Animated.View>
            </Pressable>
          ) : null}
        </AmbientBlurTarget>
      </AmbientFamilyProvider>
    </SafeAreaView>
  );
}
