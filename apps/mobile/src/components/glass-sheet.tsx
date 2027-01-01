import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useHaptics, useReducedMotion } from "../motion";
import { resolveSheetMotion } from "../motion-logic";
import { BACK_PRIORITY } from "../navigation/back-registry";
import { useBackHandler } from "../navigation/use-back-handler";
import { useLowEndMode, useTheme } from "../theme-context";
import { FUNCTIONAL_GLASS, withAlpha } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { isNativeLiquidGlassAvailable } from "./native-liquid-glass";
import {
  canSheetDragFromZone,
  crossedSheetCloseThreshold,
  resistedSheetDragOffset,
  SHEET_CLOSE_CORNER_DP,
  SHEET_HANDLE_HEIGHT_DP,
  SHEET_LOW_END_RETURN_MS,
  SHEET_SHELL_FADE_FRACTION,
  SHEET_VEIL_CLEAR_FRACTION,
  sheetCloseDurationMs,
  sheetReleaseDecision,
  shouldActivateSheetDrag,
  type SheetDragZone,
} from "./sheet-drag-logic";

/**
 * Drawer/sheet shell (Gabriel 2026-12-27: drawers must follow the
 * same Apple standard as the island).
 *
 * ROOT CAUSE of "Não está liquid glass, apenas o botão azul ficou"
 * (device, APK): the sheet lived in an RN <Modal>, i.e. a SEPARATE
 * Android window. The native backdrop capture draws the glass
 * view's own window root, so inside the Modal it captured only
 * the dim layer over the erased background — a uniform near-black
 * bitmap. Refracting a uniform color is invisible, and the 0.92
 * sheet tint painted over the rest; only the saturated blue
 * prominent button (tint + rim) read as glass. The island works
 * because it lives in the app window, over real content.
 *
 * Fix: the sheet is portaled to a host at the app root, in the
 * SAME window as the content behind it, so the capture contains
 * the dimmed app and the lens has something to refract. The tint
 * dropped to a frosted 0.68/0.72 with a strong 16dp backdrop
 * blur (legibility from blur, not alpha) and a wider rim.
 *
 * Apple criterion: a sheet is floating functional layer, so in
 * the Liquid Glass theme its shell is regular Liquid Glass — the
 * same native AGSL lens as the island in a native build. Regular,
 * never clear: a drawer is large and text-heavy. Content inside
 * the sheet (chips, cells, rows) stays standard material — no
 * glass stacked on glass; only the sheet's own primary/close
 * buttons take glass styles. Expo Go / low-end have no backdrop
 * blur, so there the tint alpha is boosted back to near-opaque
 * (question text must not read through). Other themes keep their
 * token sheet surface, so hierarchy never changes with the theme.
 *
 * Pilot B1 (drag to close, Gabriel approved): PanResponder +
 * Animated only, no new dependency (runs in Expo Go, no rebuild).
 * The 48dp handle strip always drags (except the × corner); the
 * body drags only when the caller declared no internal scroll
 * (`bodyDraggable`) or registered its scroll offset
 * (`scrollOffsetRef`) and that scroll is at the top — scrolled
 * content owns the gesture. Decisions live in sheet-drag-logic.
 * Honest cost: move events arrive on the JS thread (setValue per
 * move, like the expanded flashcard), so on a 120Hz panel the
 * follow is sampled by touch-event rate, not vsync; transform/
 * opacity themselves stay on the native driver. Dragging the
 * glass shell down the screen may also carry a stale backdrop
 * capture in Liquid Glass — only the APK on device answers that.
 */

type SheetRegistry = {
  set: (id: string, node: ReactNode | null) => void;
};

const SheetHostContext = createContext<SheetRegistry | null>(null);

/**
 * App-root host for glass sheets. Mounted once in the root layout
 * (inside theme/i18n providers); sheets render here, above the
 * navigator, in the app window — never in a Modal window (see
 * header: a Modal backdrop capture sees only the dim layer).
 */
export function GlassSheetHostProvider({ children }: { children: ReactNode }) {
  const [sheets, setSheets] = useState<ReadonlyMap<string, ReactNode>>(new Map());
  const registryRef = useRef<SheetRegistry>({
    set: (id, node) => {
      setSheets((previous) => {
        if (node === null && !previous.has(id)) return previous;
        const next = new Map(previous);
        if (node === null) next.delete(id);
        else next.set(id, node);
        return next;
      });
    },
  });
  return (
    <SheetHostContext.Provider value={registryRef.current}>
      <View style={styles.host}>
        {children}
        {[...sheets.entries()].map(([id, node]) => (
          <View key={id} style={styles.overlay} pointerEvents="box-none">
            {node}
          </View>
        ))}
      </View>
    </SheetHostContext.Provider>
  );
}

export function GlassSheet({
  visible,
  onClose,
  closeLabel,
  style,
  bodyDraggable,
  scrollOffsetRef,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  style?: ViewStyle | undefined;
  /**
   * The sheet content has no internal scroll, so the whole body
   * drags the sheet closed (past-exam details). Mutually
   * exclusive with scrollOffsetRef in practice.
   */
  bodyDraggable?: boolean | undefined;
  /**
   * Caller-registered internal scroll offset (onScroll writes
   * contentOffset.y here): the body drags only while it is <= 0.
   * Without either prop, only the handle drags.
   */
  scrollOffsetRef?: { readonly current: number } | undefined;
  children: ReactNode;
}) {
  const host = useContext(SheetHostContext);
  const id = useId();
  // Keep the sheet mounted through its exit animation.
  const [mounted, setMounted] = useState(visible);
  // A committed drag/Back/veil close retains the overlay in the
  // host even if the caller unmounts this component in onClose
  // (past-exam details render the sheet conditionally): the
  // slide-out must finish, then onExited removes it from the host.
  const retainRef = useRef(false);
  // SheetOverlay registers its close-from-current-position here so
  // Android Back closes from wherever the sheet currently is.
  const requestCloseRef = useRef<((vy: number) => void) | null>(null);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      retainRef.current = false;
    }
  }, [visible]);
  // Android back closes the sheet first (the Modal used to own
  // this via onRequestClose; in-window overlays register instead).
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      if (requestCloseRef.current) requestCloseRef.current(0);
      else onClose();
      return true;
    },
    { enabled: visible },
  );

  const overlay = mounted ? (
    <SheetOverlay
      visible={visible}
      onClose={onClose}
      closeLabel={closeLabel}
      style={style}
      bodyDraggable={bodyDraggable}
      scrollOffsetRef={scrollOffsetRef}
      retainRef={retainRef}
      requestCloseRef={requestCloseRef}
      onExited={() => {
        host?.set(id, null);
        setMounted(false);
      }}
    >
      {children}
    </SheetOverlay>
  ) : null;

  // Portal into the app-root host. The element is re-registered on
  // every render so sheet content always sees fresh caller state;
  // its tree position in the host is stable, so scroll/state
  // inside the sheet survives re-renders. A retained close skips
  // the cleanup removal: the host node outlives this component
  // until the overlay reports it exited.
  useEffect(() => {
    if (!host) return;
    host.set(id, overlay);
    return () => {
      if (!retainRef.current) host.set(id, null);
    };
  });

  if (host) return null;
  // No host (isolated render): inline overlay, same window.
  return overlay ? (
    <View style={styles.overlay} pointerEvents="box-none">
      {overlay}
    </View>
  ) : null;
}

function SheetOverlay({
  visible,
  onClose,
  closeLabel,
  style,
  bodyDraggable,
  scrollOffsetRef,
  retainRef,
  requestCloseRef,
  onExited,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  style?: ViewStyle | undefined;
  bodyDraggable?: boolean | undefined;
  scrollOffsetRef?: { readonly current: number } | undefined;
  retainRef: { current: boolean };
  requestCloseRef: { current: ((vy: number) => void) | null };
  onExited: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  // Displayed drag offset (resisted upward); drives translateY
  // and the shell fade. veilDrag is the raw finger travel; it
  // drives the veil lightening, including under reduced motion
  // where the shell itself never follows the finger.
  const dragY = useRef(new Animated.Value(0)).current;
  const veilDrag = useRef(new Animated.Value(0)).current;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [sheetHeight, setSheetHeight] = useState(0);
  const heightRef = useRef(0);
  const progressValueRef = useRef(0);
  const currentRawRef = useRef(0);
  const dragBaseRawRef = useRef(0);
  const grantDyRef = useRef(0);
  const draggingRef = useRef(false);
  const zoneRef = useRef<SheetDragZone>("body");
  const crossedRef = useRef(false);
  // Close committed (drag release / Back / veil / a11y): the
  // slide-out owns the exit, the visible effect must not also run
  // the 56dp progress exit, and a grab mid-exit can only delay it
  // (the caller already closed; releasing closes from current).
  const committedRef = useRef(false);
  const exitingRef = useRef(false);
  const closeNotifiedRef = useRef(false);
  const exitedCalledRef = useRef(false);
  // Pilot A: the gaveta resolves the sheet token by theme (Liquid
  // Glass 260ms sheet curve / 180ms accelerate out; Material 300ms
  // emphasized-decelerate / 200ms emphasized-accelerate; goStudy/
  // One UI 260ms One UI curve / 160ms out; reduced = 80ms fade with
  // no rise; low-end entrance capped at 200ms). No theme-id branch
  // here — the token carries the voice. The old 280/200 with no
  // easing fell back to RN easeInOut, whose slow start was the
  // perceived slowness (~26% of the travel at 100ms vs ~90% now).
  const sheetMotion = resolveSheetMotion(theme.motion, {
    reducedMotion: reduced,
    lowEnd,
  });
  const { enterMs, exitMs, enterCurve, exitCurve } = sheetMotion;

  const notifyExited = () => {
    if (exitedCalledRef.current) return;
    exitedCalledRef.current = true;
    exitedRef.current();
  };

  /**
   * Commit the close and slide out from the current position
   * (replacing the 56dp exit, no double animation). onClose fires
   * at the commitment, once; retention keeps the overlay in the
   * host if the caller unmounts in response. Reduced motion fades
   * 80ms instead of travelling — never a dry cut.
   */
  const closeFromCurrent = (vy: number) => {
    if (exitingRef.current) return;
    committedRef.current = true;
    retainRef.current = true;
    exitingRef.current = true;
    progress.stopAnimation((value) => {
      progressValueRef.current = value;
    });
    if (reduced) {
      Animated.timing(progress, {
        toValue: 0,
        duration: theme.motion.sheet.reducedMs,
        easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) notifyExited();
      });
    } else {
      dragY.stopAnimation((displayed) => {
        // Grabbed again before the exit started: the finger owns
        // the sheet; releasing re-commits the close.
        if (draggingRef.current) return;
        const height = Math.max(heightRef.current, 1);
        const duration = sheetCloseDurationMs({
          remainingDp: height - displayed,
          vy,
          exitMs,
          lowEnd,
        });
        const easing = Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]);
        Animated.parallel([
          Animated.timing(dragY, { toValue: height, duration, easing, useNativeDriver: true }),
          Animated.timing(veilDrag, { toValue: height, duration, easing, useNativeDriver: true }),
        ]).start(({ finished }) => {
          if (finished) notifyExited();
        });
      });
    }
    if (!closeNotifiedRef.current) {
      closeNotifiedRef.current = true;
      onClose();
    }
  };

  /** Spring/timing back to rest with the finger's velocity. */
  const returnToRest = (vy: number) => {
    const finish = ({ finished }: { finished: boolean }) => {
      if (!finished) return;
      currentRawRef.current = 0;
      // Entrance was interrupted by the grab: finish rising.
      if (visibleRef.current && progressValueRef.current < 1) {
        const remaining = Math.max(60, enterMs * (1 - progressValueRef.current));
        Animated.timing(progress, {
          toValue: 1,
          duration: remaining,
          easing: Easing.bezier(enterCurve[0], enterCurve[1], enterCurve[2], enterCurve[3]),
          useNativeDriver: true,
        }).start(({ finished: done }) => {
          if (done) progressValueRef.current = 1;
        });
      }
    };
    if (reduced) {
      // No travel happened; only the lightened veil comes back.
      Animated.timing(veilDrag, {
        toValue: 0,
        duration: theme.motion.sheet.reducedMs,
        easing: Easing.bezier(
          theme.motion.curve.decelerate[0],
          theme.motion.curve.decelerate[1],
          theme.motion.curve.decelerate[2],
          theme.motion.curve.decelerate[3],
        ),
        useNativeDriver: true,
      }).start(finish);
      return;
    }
    if (lowEnd) {
      // Weak phone: timing instead of spring (constrained tier),
      // same decelerate voice, shorter — never dry.
      const curve = theme.motion.curve.decelerate;
      const easing = Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
      Animated.parallel([
        Animated.timing(dragY, {
          toValue: 0,
          duration: SHEET_LOW_END_RETURN_MS,
          easing,
          useNativeDriver: true,
        }),
        Animated.timing(veilDrag, {
          toValue: 0,
          duration: SHEET_LOW_END_RETURN_MS,
          easing,
          useNativeDriver: true,
        }),
      ]).start(finish);
      return;
    }
    // Theme return spring with the finger's initial velocity
    // (Animated.spring velocity is dp/second; vy is dp/ms).
    const spring = {
      ...theme.motion.sheet.returnSpring,
      velocity: vy * 1000,
      restDisplacementThreshold: 0.5,
      restSpeedThreshold: 5,
      useNativeDriver: true,
    };
    Animated.parallel([
      Animated.spring(dragY, { toValue: 0, ...spring }),
      Animated.spring(veilDrag, { toValue: 0, ...spring }),
    ]).start(finish);
  };

  // Back/veil/a11y close from the current position (Pilot B1).
  requestCloseRef.current = (vy: number) => closeFromCurrent(vy);
  useEffect(
    () => () => {
      requestCloseRef.current = null;
    },
    [requestCloseRef],
  );

  useEffect(() => {
    if (draggingRef.current) return;
    if (visible) {
      closeNotifiedRef.current = false;
      if (committedRef.current) {
        // Reopened during the drag slide-out: cancel the commit
        // and come back instead of exiting under the new content.
        committedRef.current = false;
        exitingRef.current = false;
        closeNotifiedRef.current = false;
        exitedCalledRef.current = false;
        retainRef.current = false;
        dragY.stopAnimation();
        veilDrag.stopAnimation();
        returnToRest(0);
      }
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration: enterMs,
        easing: Easing.bezier(enterCurve[0], enterCurve[1], enterCurve[2], enterCurve[3]),
        useNativeDriver: true,
      });
      animation.start(({ finished }) => {
        if (finished) progressValueRef.current = 1;
      });
      return () => animation.stop();
    }
    // The caller already knows it closed (×, or our own onClose);
    // grabbing this exit must not notify a second time.
    closeNotifiedRef.current = true;
    // A committed drag/Back/veil close owns its slide-out; the
    // plain 56dp exit only runs for caller-driven closes (×).
    if (committedRef.current) return;
    const animation = Animated.timing(progress, {
      toValue: 0,
      duration: exitMs,
      easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) {
        progressValueRef.current = 0;
        notifyExited();
      }
    });
    return () => animation.stop();
    // returnToRest/notifyExited read refs + current tokens; the
    // effect re-runs on visibility/token change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, enterMs, exitMs, enterCurve, exitCurve, progress, dragY, veilDrag, retainRef]);

  // One PanResponder for the sheet's life, latest handlers by ref
  // (expanded-flashcard precedent). Capture-phase move claim: the
  // sheet decides before the internal ScrollView/cells, but only
  // claims a deliberate downward drag from an allowed zone, so
  // taps, horizontal gestures and scrolled content are untouched.
  const handlersRef = useRef<{
    canClaim: (dx: number, dy: number) => boolean;
    onGrant: (dy: number) => void;
    onMove: (dy: number) => void;
    onRelease: (vy: number) => void;
  }>({
    canClaim: () => false,
    onGrant: () => {},
    onMove: () => {},
    onRelease: () => {},
  });
  handlersRef.current = {
    canClaim: (dx, dy) =>
      shouldActivateSheetDrag(dx, dy) &&
      canSheetDragFromZone({
        zone: zoneRef.current,
        bodyDraggable,
        scrollOffsetY: scrollOffsetRef ? scrollOffsetRef.current : null,
      }),
    onGrant: (dy) => {
      // Interruptible: grabbing during entrance, return or exit
      // stops the animation and the finger takes over from where
      // the sheet is. stopAnimation reports the native value.
      draggingRef.current = true;
      crossedRef.current = false;
      exitingRef.current = false;
      grantDyRef.current = dy;
      dragBaseRawRef.current = currentRawRef.current;
      progress.stopAnimation((value) => {
        progressValueRef.current = value;
      });
      veilDrag.stopAnimation((raw) => {
        dragBaseRawRef.current = raw;
        currentRawRef.current = raw;
      });
      dragY.stopAnimation();
    },
    onMove: (dy) => {
      const raw = dragBaseRawRef.current + (dy - grantDyRef.current);
      const previous = currentRawRef.current;
      currentRawRef.current = raw;
      veilDrag.setValue(raw);
      // Reduced motion: the shell never follows, only the veil.
      if (!reduced) dragY.setValue(resistedSheetDragOffset(raw));
      // One light tick crossing the decision point, per drag.
      if (
        !crossedRef.current &&
        crossedSheetCloseThreshold({
          previousDy: previous,
          dy: raw,
          sheetHeightDp: heightRef.current,
        })
      ) {
        crossedRef.current = true;
        haptics("selection");
      }
    },
    onRelease: (vy) => {
      draggingRef.current = false;
      // Already committed (grabbed mid-exit) or the caller closed
      // under the finger: releasing closes from current position.
      if (committedRef.current || !visibleRef.current) {
        closeFromCurrent(vy);
        return;
      }
      const decision = sheetReleaseDecision({
        dy: currentRawRef.current,
        vy,
        sheetHeightDp: heightRef.current,
      });
      if (decision === "close") closeFromCurrent(vy);
      else returnToRest(vy);
    },
  };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) =>
        handlersRef.current.canClaim(gesture.dx, gesture.dy),
      onPanResponderGrant: (_event, gesture) => handlersRef.current.onGrant(gesture.dy),
      onPanResponderMove: (_event, gesture) => handlersRef.current.onMove(gesture.dy),
      onPanResponderRelease: (_event, gesture) => handlersRef.current.onRelease(gesture.vy),
      // Second finger / termination = release with velocity 0.
      onPanResponderTerminate: () => handlersRef.current.onRelease(0),
    }),
  ).current;

  // Without the native lens (Expo Go, low-end) there is no
  // backdrop blur, so the frosted tint alone would let question
  // text read through — boost it back to near-opaque there. iOS
  // keeps the token: system GlassView provides the real material.
  const noBackdropBlur =
    (theme.effects.translucent || theme.effects.frostedBlur) &&
    Platform.OS !== "ios" &&
    (!isNativeLiquidGlassAvailable || lowEnd);
  const backgroundColor = noBackdropBlur
    ? withAlpha(theme.colors.sheetSurface, 0.92)
    : theme.colors.sheetSurface;

  // Backdrop/shell opacity may complete before the rise settles
  // (Liquid Glass token: backdrop 180ms, shell 200ms of the 260ms
  // entrance) so content is legible before the shell lands; other
  // themes keep the fractions at 1 (coupled, as before).
  const backdropOpacity = progress.interpolate({
    inputRange: [0, sheetMotion.backdropFraction],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const shellOpacity = progress.interpolate({
    inputRange: [0, sheetMotion.shellOpacityFraction],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  // Drag factors (Pilot B1): the veil lightens proportionally —
  // alpha 0.38 x (1 - clamp(dy / 0.6 height)), clear at 60% of
  // the travel — and the shell stays opaque until 60%, then
  // fades as it exits. Same progress, multiplied; no new state.
  const rangeHeight = sheetHeight > 0 ? sheetHeight : 600;
  const veilOpacity = Animated.multiply(
    backdropOpacity,
    veilDrag.interpolate({
      inputRange: [0, SHEET_VEIL_CLEAR_FRACTION * rangeHeight],
      outputRange: [1, 0],
      extrapolate: "clamp",
    }),
  );
  const shellDragOpacity = reduced
    ? shellOpacity
    : Animated.multiply(
        shellOpacity,
        dragY.interpolate({
          inputRange: [0, SHEET_SHELL_FADE_FRACTION * rangeHeight, rangeHeight],
          outputRange: [1, 1, 0],
          extrapolate: "clamp",
        }),
      );

  return (
    <View
      style={styles.fill}
      accessibilityViewIsModal
      accessibilityActions={[{ name: "close", label: closeLabel }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "close") closeFromCurrent(0);
      }}
    >
      <Animated.View style={[styles.fill, { opacity: veilOpacity }]}>
        <Pressable
          style={styles.backdrop}
          onPress={visible ? () => closeFromCurrent(0) : undefined}
          accessibilityLabel={closeLabel}
        />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        // Zone reset in the capture phase; the handle strip marks
        // itself in the bubble phase (see handleZone below).
        onTouchStartCapture={() => {
          zoneRef.current = "body";
        }}
        onLayout={(event) => {
          const { height } = event.nativeEvent.layout;
          heightRef.current = height;
          if (Math.abs(height - sheetHeight) > 0.5) setSheetHeight(height);
        }}
        style={{
          // Caller maxHeight (navigator 82%) caps against the
          // full overlay height here; the sheet itself fills it.
          maxHeight: style?.maxHeight ?? "92%",
          transform: [
            {
              // Short rise, not a full-screen slide: the backdrop
              // snapshot is taken at (near) the final bounds, so
              // the frosted panel never carries a stale backdrop
              // up the screen. 56dp token, bounds untouched. The
              // drag offset adds on top of the entrance rise.
              translateY: Animated.add(
                progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [sheetMotion.riseDp, 0],
                }),
                dragY,
              ),
            },
          ],
          opacity: shellDragOpacity,
        }}
      >
        <GlassSurface
          material={FUNCTIONAL_GLASS}
          nativeLiquidGlass
          glassBlurRadius={16}
          glassRefraction={1.35}
          glassRimWidth={2}
          style={{
            ...styles.sheet,
            paddingBottom: 20 + insets.bottom,
            borderTopLeftRadius: theme.shape.large,
            borderTopRightRadius: theme.shape.large,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            backgroundColor,
            ...style,
            maxHeight: "100%",
          }}
        >
          {/* Grabber: the sheet affordance (Apple sheets),
              decorative for TalkBack — close stays on
              backdrop/back/button/a11y action. */}
          <View
            pointerEvents="none"
            style={[styles.grabber, { backgroundColor: theme.colors.divider }]}
          />
          {children}
          {/* Handle zone (Pilot B1): the top 48dp strip always
              drags, except the × corner on the right, which stays
              a button. Transparent and decorative; it reserves the
              strip, so callers keep interactive content out of the
              top 48dp except the close corner. */}
          <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            onTouchStart={() => {
              zoneRef.current = "handle";
            }}
            style={styles.handleZone}
          />
        </GlassSurface>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { flex: 1 },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
  fill: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // Lighter than the old 0.55: the dim is part of the captured
    // backdrop, and crushing it to near-black left the lens
    // nothing colorful to refract (device, 2026-12-27).
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  sheet: {
    padding: 20,
    gap: 14,
  },
  grabber: {
    alignSelf: "center",
    width: 44,
    height: 5,
    borderRadius: 3,
    marginBottom: 2,
  },
  handleZone: {
    position: "absolute",
    top: 0,
    left: 0,
    right: SHEET_CLOSE_CORNER_DP,
    height: SHEET_HANDLE_HEIGHT_DP,
  },
});
