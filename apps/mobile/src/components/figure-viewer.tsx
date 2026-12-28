/**
 * Fullscreen figure viewer with manual shared-element flight
 * (animation Pilot A3, approved package A).
 *
 * One implementation for every figure that opens fullscreen:
 * rich-text question figures and post-attempt support diagrams
 * share the same motion language instead of the old slide
 * (rich-text) / dry cut (support-diagram).
 *
 * Technique (no new dependency — no Reanimated/Gesture Handler):
 * measureInWindow on tap, Modal animationType="none" transparent
 * + statusBarTranslucent so Modal coordinates match window
 * coordinates, and the existing Modal copy laid out at the final
 * contain rect flown with Animated transform translate/scale on
 * the native driver (transformOrigin "0 0"). The backdrop
 * darkens progressively, the inline figure is hidden (opacity 0,
 * never unmounted) during a flight so two figures are never
 * visible, and the close X fades/rises in from ~55% of the
 * flight and exits first on close. Close returns to the origin
 * rect only when a re-measure proves it still trustworthy;
 * otherwise (or when the origin was unmeasurable/offscreen) a
 * short fade — never a flight to a stale rect. Double-tap zoom
 * animates 1x<->2.5x anchored at the tapped point via an overlay
 * copy, then swaps to the existing nested-ScrollView layout +
 * scrollTo for pan; iOS pinch (maximumZoomScale) is untouched.
 * Reduced motion: fade ≤80ms, no flight. Low-end: 220/180/200ms
 * timing, fixed corner radius, fade-only X.
 *
 * Memory: the flying/zooming overlay IS the Modal copy — during
 * a flight or zoom the scroll layout is unmounted, so the count
 * stays inline + one Modal copy, exactly as before A3. The only
 * overlap is the 1-2 frame settle after a zoom, where the
 * overlay covers the freshly laid-out scroll copy (same source,
 * shared decoded bitmap) until its scroll offset is applied, so
 * the swap cannot jump.
 */
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  findNodeHandle,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ImageSourcePropType,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  containRectInFrame,
  FIGURE_ZOOM_SCALE,
  figureRectFromBox,
  fullscreenContainRect,
  isUsableOriginRect,
  originStillTrustworthy,
  rectTransform,
  resolveFigureViewerMotion,
  zoomInFraming,
  type FigureCurveName,
  type FigureRect,
  type FigureViewerMotion,
} from "../services/figure-viewer-logic";
import { useReducedMotion } from "../motion";
import { useLowEndMode, useTheme } from "../theme-context";
import { FUNCTIONAL_GLASS } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { Icon } from "./icon";

type ViewerPhase = "closed" | "opening" | "open" | "closing" | "zooming";
type ViewerMode = "flight" | "fade";

interface OverlayFlight {
  from: FigureRect;
  to: FigureRect;
}

interface PendingSettle {
  scale: number;
  scrollX: number;
  scrollY: number;
}

/**
 * RN 0.88 ref instances are opaque element types; like the rest
 * of the app (screen.tsx MeasurableNode), the viewer stores the
 * node through a callback ref and narrows it to what it calls.
 */
export interface FigureMeasurableNode {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

interface FigureScrollableNode {
  scrollTo: (options: { x?: number; y?: number; animated?: boolean }) => void;
}

export interface FigureViewerController {
  /** Attach to the inline figure frame/pressable (measured + refocused). */
  originRef: (node: unknown) => void;
  /** True while a flight owns the figure: hide inline (opacity 0). */
  inlineHidden: boolean;
  /** Open fullscreen (measures the origin first). Safe to call repeatedly. */
  open: () => void;
  // Internal render state, consumed by FigureFullscreenViewer.
  phase: ViewerPhase;
  mode: ViewerMode;
  overlay: OverlayFlight | null;
  zoomScale: number;
  scrollMounted: boolean;
  progress: Animated.Value;
  backdropOpacity: Animated.Value;
  closeButtonProgress: Animated.Value;
  imageOpacity: Animated.Value;
  motion: FigureViewerMotion;
  destRect: FigureRect;
  windowWidth: number;
  windowHeight: number;
  closeRef: (node: unknown) => void;
  wrapperRef: (node: unknown) => void;
  outerScrollRef: (node: unknown) => void;
  innerScrollRef: (node: unknown) => void;
  close: () => void;
  handleBack: () => void;
  handleFigurePress: (event: GestureResponderEvent) => void;
  handlePinchScroll: (zoomScale: number | undefined) => void;
}

function measureInWindow(node: FigureMeasurableNode | null): Promise<FigureRect | null> {
  return new Promise((resolve) => {
    if (!node || typeof node.measureInWindow !== "function") {
      resolve(null);
      return;
    }
    let done = false;
    const finish = (rect: FigureRect | null) => {
      if (done) return;
      done = true;
      resolve(rect);
    };
    // A node unmounted mid-measure may never call back; the
    // viewer must still open (fade) instead of hanging.
    const timer = setTimeout(() => finish(null), 150);
    try {
      node.measureInWindow((x, y, width, height) => {
        clearTimeout(timer);
        finish({ x, y, width, height });
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function focusNode(node: FigureMeasurableNode | null): void {
  // Best-effort screen-reader focus (no existing app pattern):
  // to the X on open, back to the figure on close. Delayed so
  // the Modal mount/unmount has settled first.
  setTimeout(() => {
    try {
      const handle = node
        ? findNodeHandle(node as unknown as Parameters<typeof findNodeHandle>[0])
        : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    } catch {
      // Focus is an enhancement; never break the viewer for it.
    }
  }, 60);
}

export function useFigureViewer(options: { aspectRatio: number }): FigureViewerController {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const window = useWindowDimensions();
  const motion = resolveFigureViewerMotion(theme.id, { reducedMotion, lowEnd });
  const destRect = fullscreenContainRect(window.width, window.height, options.aspectRatio);

  const [phase, setPhase] = useState<ViewerPhase>("closed");
  const [mode, setMode] = useState<ViewerMode>("fade");
  const [overlay, setOverlay] = useState<OverlayFlight | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [settling, setSettling] = useState(false);
  const [zoomKind, setZoomKind] = useState<"overlay" | "fade" | null>(null);

  const originNodeRef = useRef<FigureMeasurableNode | null>(null);
  const closeNodeRef = useRef<FigureMeasurableNode | null>(null);
  const wrapperNodeRef = useRef<FigureMeasurableNode | null>(null);
  const outerScrollNodeRef = useRef<FigureScrollableNode | null>(null);
  const innerScrollNodeRef = useRef<FigureScrollableNode | null>(null);
  const originRef = (node: unknown) => {
    originNodeRef.current = node as FigureMeasurableNode | null;
  };
  const closeRef = (node: unknown) => {
    closeNodeRef.current = node as FigureMeasurableNode | null;
  };
  const wrapperRef = (node: unknown) => {
    wrapperNodeRef.current = node as FigureMeasurableNode | null;
  };
  const outerScrollRef = (node: unknown) => {
    outerScrollNodeRef.current = node as FigureScrollableNode | null;
  };
  const innerScrollRef = (node: unknown) => {
    innerScrollNodeRef.current = node as FigureScrollableNode | null;
  };

  const progress = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const closeButtonProgress = useRef(new Animated.Value(0)).current;
  const imageOpacity = useRef(new Animated.Value(1)).current;

  const phaseRef = useRef<ViewerPhase>("closed");
  const lockRef = useRef(false);
  const generationRef = useRef(0);
  const runningRef = useRef<Animated.CompositeAnimation | null>(null);
  const openedOriginRef = useRef<FigureRect | null>(null);
  const pinchZoomRef = useRef(1);
  const lastTapRef = useRef(0);
  const pendingSettleRef = useRef<PendingSettle | null>(null);
  const zoomStartRef = useRef<PendingSettle | null>(null);
  const aspectRef = useRef(options.aspectRatio);
  aspectRef.current = options.aspectRatio;
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const windowRef = useRef(window);
  windowRef.current = window;
  const zoomScaleRef = useRef(zoomScale);
  zoomScaleRef.current = zoomScale;

  const setPhaseBoth = (next: ViewerPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const curve = (name: FigureCurveName) => {
    const bezier = theme.motion.curve[name];
    return Easing.bezier(bezier[0], bezier[1], bezier[2], bezier[3]);
  };
  const curveRef = useRef(curve);
  curveRef.current = curve;

  const stopRunning = () => {
    generationRef.current += 1;
    runningRef.current?.stop();
    runningRef.current = null;
  };

  /** Run a parallel animation; callback only if not interrupted. */
  const runAnimations = (animations: Animated.CompositeAnimation[], onDone: () => void): void => {
    const generation = generationRef.current;
    const composite = Animated.parallel(animations);
    runningRef.current = composite;
    composite.start(({ finished }) => {
      if (runningRef.current === composite) runningRef.current = null;
      if (finished && generationRef.current === generation) onDone();
    });
  };

  const timing = (
    value: Animated.Value,
    toValue: number,
    duration: number,
    curveName: FigureCurveName,
    delay = 0,
  ) =>
    Animated.timing(value, {
      toValue,
      duration: Math.max(0, duration),
      delay,
      easing: curveRef.current(curveName),
      useNativeDriver: true,
    });

  const finishClose = () => {
    setOverlay(null);
    setZoomKind(null);
    setSettling(false);
    setZoomScale(1);
    pinchZoomRef.current = 1;
    imageOpacity.setValue(1);
    lockRef.current = false;
    setPhaseBoth("closed");
    focusNode(originNodeRef.current);
  };

  const open = () => {
    if (phaseRef.current !== "closed" || lockRef.current) return;
    lockRef.current = true;
    const generation = generationRef.current;
    void (async () => {
      const frame = await measureInWindow(originNodeRef.current);
      if (generationRef.current !== generation || phaseRef.current !== "closed") return;
      const { width: windowWidth, height: windowHeight } = windowRef.current;
      const dest = fullscreenContainRect(windowWidth, windowHeight, aspectRef.current);
      const displayed = frame ? containRectInFrame(frame, aspectRef.current) : null;
      openedOriginRef.current = displayed;
      const currentMotion = motionRef.current;
      const useFlight =
        !currentMotion.reducedMotion && isUsableOriginRect(displayed, windowWidth, windowHeight);
      setMode(useFlight ? "flight" : "fade");
      setOverlay({ from: useFlight && displayed ? displayed : dest, to: dest });
      setZoomScale(1);
      pinchZoomRef.current = 1;
      progress.setValue(0);
      backdropOpacity.setValue(0);
      closeButtonProgress.setValue(0);
      imageOpacity.setValue(1);
      setPhaseBoth("opening");
      runAnimations(
        [
          timing(progress, 1, currentMotion.openMs, currentMotion.openCurve),
          timing(backdropOpacity, 1, currentMotion.backdropMs, currentMotion.openCurve),
          timing(
            closeButtonProgress,
            1,
            currentMotion.closeButtonInMs,
            "decelerate",
            currentMotion.openMs * currentMotion.closeButtonDelayFraction,
          ),
        ],
        () => {
          setOverlay(null);
          lockRef.current = false;
          setPhaseBoth("open");
          focusNode(closeNodeRef.current);
        },
      );
    })();
  };

  /** Android back during opening: reverse from the current position. */
  const reverseOpening = () => {
    stopRunning();
    const currentMotion = motionRef.current;
    setPhaseBoth("closing");
    progress.stopAnimation((current) => {
      const fraction = Math.min(1, Math.max(0, current));
      runAnimations(
        [
          timing(
            progress,
            0,
            Math.max(80, currentMotion.closeMs * fraction),
            currentMotion.closeCurve,
          ),
          timing(
            backdropOpacity,
            0,
            Math.max(80, currentMotion.closeBackdropMs * fraction),
            "accelerate",
          ),
          timing(closeButtonProgress, 0, currentMotion.closeButtonOutMs, "accelerate"),
        ],
        finishClose,
      );
    });
  };

  const close = () => {
    if (phaseRef.current !== "open" || lockRef.current) return;
    lockRef.current = true;
    const generation = generationRef.current;
    void (async () => {
      const [frame, box] = await Promise.all([
        measureInWindow(originNodeRef.current),
        measureInWindow(wrapperNodeRef.current),
      ]);
      if (generationRef.current !== generation || phaseRef.current !== "open") return;
      const { width: windowWidth, height: windowHeight } = windowRef.current;
      const dest = fullscreenContainRect(windowWidth, windowHeight, aspectRef.current);
      const scale = zoomScaleRef.current;
      const currentFigure = box
        ? figureRectFromBox(box, windowWidth, windowHeight, aspectRef.current, scale)
        : scale === 1
          ? dest
          : null;
      const displayedOrigin = frame ? containRectInFrame(frame, aspectRef.current) : null;
      const currentMotion = motionRef.current;
      const useFlight =
        !currentMotion.reducedMotion &&
        pinchZoomRef.current <= 1.05 &&
        currentFigure !== null &&
        originStillTrustworthy(openedOriginRef.current, displayedOrigin, windowWidth, windowHeight);
      setMode(useFlight ? "flight" : "fade");
      // Flight: overlay copy flies current->origin. Fade: no
      // overlay swap — the scroll copy itself fades out in place
      // (also correct under an iOS pinch, whose framing an
      // overlay at the contain rect would not match), while the
      // inline figure is revealed behind the clearing backdrop.
      setOverlay(
        useFlight && currentFigure && displayedOrigin
          ? { from: currentFigure, to: displayedOrigin }
          : null,
      );
      progress.setValue(0);
      setPhaseBoth("closing");
      runAnimations(
        [
          useFlight
            ? timing(progress, 1, currentMotion.closeMs, currentMotion.closeCurve)
            : timing(imageOpacity, 0, currentMotion.closeMs, currentMotion.closeCurve),
          timing(
            backdropOpacity,
            0,
            currentMotion.closeBackdropMs,
            currentMotion.closeCurve === "standard" ? "standard" : "accelerate",
          ),
          // The X exits first: gone well before the figure lands.
          timing(closeButtonProgress, 0, currentMotion.closeButtonOutMs, "accelerate"),
        ],
        finishClose,
      );
    })();
  };

  /** After a zoom overlay lands: mount layout, apply scroll, drop overlay. */
  useEffect(() => {
    if (!settling) return;
    let cancelled = false;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      const pending = pendingSettleRef.current;
      if (pending) {
        innerScrollNodeRef.current?.scrollTo({ x: pending.scrollX, animated: false });
        outerScrollNodeRef.current?.scrollTo({ y: pending.scrollY, animated: false });
      }
      secondFrame = requestAnimationFrame(() => {
        if (cancelled) return;
        pendingSettleRef.current = null;
        zoomStartRef.current = null;
        setOverlay(null);
        setZoomKind(null);
        setSettling(false);
        lockRef.current = false;
        setPhaseBoth("open");
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [settling]);

  const settleZoom = (pending: PendingSettle) => {
    pendingSettleRef.current = pending;
    setZoomScale(pending.scale);
    setSettling(true);
  };

  const startOverlayZoom = (
    from: FigureRect,
    to: FigureRect,
    pending: PendingSettle,
    start: PendingSettle,
  ) => {
    const currentMotion = motionRef.current;
    zoomStartRef.current = start;
    setZoomKind("overlay");
    setOverlay({ from, to });
    progress.setValue(0);
    setPhaseBoth("zooming");
    runAnimations([timing(progress, 1, currentMotion.zoomMs, currentMotion.zoomCurve)], () =>
      settleZoom(pending),
    );
  };

  /** Reduced motion zoom: fade between scales, never a flight. */
  const startFadeZoom = (pending: PendingSettle) => {
    const currentMotion = motionRef.current;
    // Reduced motion: the ≤80ms zoom budget. Otherwise this is
    // the unmeasurable-framing fallback: a 160ms fade swap.
    const totalMs = currentMotion.reducedMotion
      ? currentMotion.zoomMs
      : currentMotion.fallbackFadeMs;
    const half = Math.max(1, totalMs / 2);
    setZoomKind("fade");
    setPhaseBoth("zooming");
    const generation = generationRef.current;
    const fadeOut = timing(imageOpacity, 0, half, "standard");
    runningRef.current = fadeOut;
    fadeOut.start(({ finished }) => {
      if (!finished || generationRef.current !== generation) return;
      setZoomScale(pending.scale);
      requestAnimationFrame(() => {
        innerScrollNodeRef.current?.scrollTo({ x: pending.scrollX, animated: false });
        outerScrollNodeRef.current?.scrollTo({ y: pending.scrollY, animated: false });
        const fadeIn = timing(imageOpacity, 1, half, "standard");
        runningRef.current = fadeIn;
        fadeIn.start(({ finished: fadeInFinished }) => {
          if (!fadeInFinished || generationRef.current !== generation) return;
          setZoomKind(null);
          lockRef.current = false;
          setPhaseBoth("open");
        });
      });
    });
  };

  const toggleZoom = (event: GestureResponderEvent) => {
    if (phaseRef.current !== "open" || lockRef.current) return;
    lockRef.current = true;
    const generation = generationRef.current;
    const { width: windowWidth, height: windowHeight } = windowRef.current;
    const dest = fullscreenContainRect(windowWidth, windowHeight, aspectRef.current);
    const currentMotion = motionRef.current;
    if (zoomScaleRef.current === 1) {
      // At 1x the layout box fills the window, so the press
      // location is the screen point to anchor the zoom on.
      const tapX = event.nativeEvent.locationX;
      const tapY = event.nativeEvent.locationY;
      const framing = zoomInFraming(windowWidth, windowHeight, aspectRef.current, tapX, tapY);
      const pending: PendingSettle = {
        scale: FIGURE_ZOOM_SCALE,
        scrollX: framing.scrollX,
        scrollY: framing.scrollY,
      };
      if (currentMotion.reducedMotion || pinchZoomRef.current > 1.05) startFadeZoom(pending);
      else {
        startOverlayZoom(dest, framing.rect, pending, { scale: 1, scrollX: 0, scrollY: 0 });
      }
      return;
    }
    void (async () => {
      const box = await measureInWindow(wrapperNodeRef.current);
      if (generationRef.current !== generation || phaseRef.current !== "open") return;
      const current = box
        ? figureRectFromBox(box, windowWidth, windowHeight, aspectRef.current, FIGURE_ZOOM_SCALE)
        : null;
      const pending: PendingSettle = { scale: 1, scrollX: 0, scrollY: 0 };
      if (currentMotion.reducedMotion || pinchZoomRef.current > 1.05 || !current) {
        // Unmeasurable current framing: fade swap, never jump-cut
        // from a guessed rect.
        startFadeZoom(pending);
        return;
      }
      const insetX = (windowWidth * FIGURE_ZOOM_SCALE - dest.width * FIGURE_ZOOM_SCALE) / 2;
      const insetY = (windowHeight * FIGURE_ZOOM_SCALE - dest.height * FIGURE_ZOOM_SCALE) / 2;
      startOverlayZoom(current, dest, pending, {
        scale: FIGURE_ZOOM_SCALE,
        scrollX: insetX - current.x,
        scrollY: insetY - current.y,
      });
    })();
  };

  const handleFigurePress = (event: GestureResponderEvent) => {
    if (phaseRef.current !== "open" || lockRef.current) return;
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      toggleZoom(event);
    } else {
      lastTapRef.current = now;
    }
  };

  /** Android back during zoom: cancel back to the pre-zoom framing. */
  const cancelZoom = () => {
    if (zoomKind !== "overlay" || settling) return;
    const start = zoomStartRef.current;
    if (!start) return;
    stopRunning();
    const currentMotion = motionRef.current;
    progress.stopAnimation((current) => {
      const fraction = Math.min(1, Math.max(0, current));
      runAnimations(
        [
          timing(
            progress,
            0,
            Math.max(80, currentMotion.zoomMs * fraction),
            currentMotion.zoomCurve,
          ),
        ],
        () => settleZoom(start),
      );
    });
  };

  const handleBack = () => {
    switch (phaseRef.current) {
      case "opening":
        reverseOpening();
        break;
      case "open":
        close();
        break;
      case "zooming":
        cancelZoom();
        break;
      default:
        // closing/closed: already on the way out, ignore.
        break;
    }
  };

  const handlePinchScroll = (nextZoomScale: number | undefined) => {
    if (typeof nextZoomScale === "number" && nextZoomScale > 0) {
      pinchZoomRef.current = nextZoomScale;
    }
  };

  // Never leave animations running past unmount.
  useEffect(
    () => () => {
      generationRef.current += 1;
      runningRef.current?.stop();
    },
    [],
  );

  const scrollMounted =
    phase === "open" ||
    (phase === "zooming" && (settling || zoomKind === "fade")) ||
    // Fade close keeps the scroll copy mounted to fade in place;
    // a reversed fade opening still has its overlay instead.
    (phase === "closing" && mode === "fade" && overlay === null);

  return {
    originRef,
    inlineHidden: phase !== "closed" && mode === "flight",
    open,
    phase,
    mode,
    overlay,
    zoomScale,
    scrollMounted,
    progress,
    backdropOpacity,
    closeButtonProgress,
    imageOpacity,
    motion,
    destRect,
    windowWidth: window.width,
    windowHeight: window.height,
    closeRef,
    wrapperRef,
    outerScrollRef,
    innerScrollRef,
    close,
    handleBack,
    handleFigurePress,
    handlePinchScroll,
  };
}

export interface FigureFullscreenViewerProps {
  controller: FigureViewerController;
  source: ImageSourcePropType;
  label: string;
  closeLabel: string;
  zoomHint: string;
  /** Backdrop color at full opacity (figure: black; diagram: its navy). */
  backdropColor?: string;
  /** Fixed corner radius during flight/zoom (never animated). */
  cornerRadius?: number;
  /** Close button surface style (must carry the 48dp target). */
  closeButtonStyle?: ViewStyle;
  closeIconColor: string;
  /** Render the X on functional glass (rich-text figure). */
  glassClose?: boolean;
}

export function FigureFullscreenViewer({
  controller,
  source,
  label,
  closeLabel,
  zoomHint,
  backdropColor = "#000000",
  cornerRadius = 12,
  closeButtonStyle,
  closeIconColor,
  glassClose = false,
}: FigureFullscreenViewerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    phase,
    mode,
    overlay,
    zoomScale,
    scrollMounted,
    progress,
    backdropOpacity,
    closeButtonProgress,
    imageOpacity,
    motion,
    destRect,
    windowWidth,
    windowHeight,
  } = controller;

  if (phase === "closed") return null;

  const fromTransform = overlay ? rectTransform(overlay.from, destRect) : null;
  const toTransform = overlay ? rectTransform(overlay.to, destRect) : null;
  const overlayTransform =
    fromTransform && toTransform
      ? [
          {
            translateX: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [fromTransform.translateX, toTransform.translateX],
            }),
          },
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [fromTransform.translateY, toTransform.translateY],
            }),
          },
          {
            scale: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [fromTransform.scale, toTransform.scale],
            }),
          },
        ]
      : [];

  const styles = StyleSheet.create({
    root: { flex: 1 },
    backdrop: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: backdropColor,
    },
    scroll: { flex: 1 },
    scrollContent: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    overlay: {
      position: "absolute",
      left: destRect.x,
      top: destRect.y,
      width: destRect.width,
      height: destRect.height,
      borderRadius: cornerRadius,
      overflow: "hidden",
      transformOrigin: "0 0",
    },
    overlayImage: { width: "100%", height: "100%" },
    closeButtonPosition: {
      position: "absolute",
      // statusBarTranslucent: keep the X below the status bar,
      // matching its pre-A3 position under the Modal window.
      top: insets.top + theme.spacing.sm,
      right: theme.spacing.md,
    },
    closePressable: {
      minWidth: 48,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
    },
  });

  const isOpen = phase === "open";
  const closeIcon = <Icon name="close" size={26} color={closeIconColor} />;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={controller.handleBack}
      accessibilityViewIsModal
    >
      <View style={styles.root}>
        <Animated.View
          style={[styles.backdrop, { opacity: backdropOpacity }]}
          pointerEvents={isOpen ? "none" : "auto"}
        />
        {scrollMounted ? (
          <ScrollView
            ref={controller.outerScrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            maximumZoomScale={3}
            minimumZoomScale={1}
            centerContent
            bouncesZoom
            onScroll={
              Platform.OS === "ios"
                ? (event) => controller.handlePinchScroll(event.nativeEvent.zoomScale)
                : undefined
            }
            scrollEventThrottle={100}
          >
            <ScrollView ref={controller.innerScrollRef} horizontal centerContent>
              <Animated.View style={{ opacity: imageOpacity }}>
                <Pressable
                  ref={controller.wrapperRef}
                  onPress={controller.handleFigurePress}
                  accessibilityRole="image"
                  accessibilityLabel={label}
                  accessibilityHint={zoomHint}
                >
                  <Image
                    source={source}
                    style={{
                      width: windowWidth * zoomScale,
                      height: windowHeight * zoomScale,
                    }}
                    resizeMode="contain"
                    accessibilityLabel={label}
                  />
                </Pressable>
              </Animated.View>
            </ScrollView>
          </ScrollView>
        ) : null}
        {overlay ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.overlay,
              {
                opacity: mode === "fade" && phase !== "zooming" ? progress : 1,
                transform: overlayTransform,
              },
            ]}
          >
            <Image
              source={source}
              style={styles.overlayImage}
              resizeMode="contain"
              accessibilityLabel={label}
            />
          </Animated.View>
        ) : null}
        <Animated.View
          style={[
            styles.closeButtonPosition,
            {
              opacity: closeButtonProgress,
              transform: [
                {
                  translateY: closeButtonProgress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [motion.closeButtonRiseDp, 0],
                  }),
                },
              ],
            },
          ]}
          pointerEvents={isOpen ? "auto" : "none"}
          // Invisible until it fades in: keep it out of the
          // accessibility tree until the viewer has landed.
          accessibilityElementsHidden={!isOpen}
          importantForAccessibility={isOpen ? "auto" : "no-hide-descendants"}
        >
          <Pressable
            ref={controller.closeRef}
            onPress={controller.close}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            style={styles.closePressable}
            hitSlop={8}
          >
            {glassClose ? (
              <GlassSurface material={FUNCTIONAL_GLASS} nativeLiquidGlass style={closeButtonStyle}>
                {closeIcon}
              </GlassSurface>
            ) : (
              <View style={closeButtonStyle}>{closeIcon}</View>
            )}
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}
