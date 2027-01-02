import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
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
  useWindowDimensions,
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
import { ambientColorsFor, mixHex, SHEET_LENS } from "./glass-ambient-logic";
import { GlassSurface, useAmbientState } from "./glass-surface";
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
import {
  morphDragRestThresholds,
  morphReturnVelocity,
  morphSpringSettleMs,
  sanitizeSheetOrigin,
  sheetCheapMaterialActive,
  sheetExpandedActive,
  sheetInternalScrollActive,
  sheetMorphContentLayout,
  sheetMorphTransform,
  SHEET_INTERNAL_SCROLL_QUIET_MS,
  SHEET_MORPH_CONTENT_FADE,
  SHEET_MORPH_REST_DISPLACEMENT,
  SHEET_MORPH_REST_SPEED,
  SHEET_MORPH_VEIL_EXIT_MS,
  type SheetOriginRect,
} from "./sheet-morph-logic";
import { resolveLiquidGlassSignature } from "./liquid-glass-signature-logic";
import { resolveMaterialSignature } from "./material-signature-logic";
import { resolveMinimalistSignature } from "./minimalist-signature-logic";
import { resolveOneUiSignature } from "./oneui-signature-logic";
import { SafeLinearGradient } from "./safe-linear-gradient";
import { acquireSheetPresence, sheetPresenceAnim, useSheetPresenceActive } from "./sheet-presence";

export type { SheetOriginRect };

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
 *
 * Pilot P3 (sheet morph, Gabriel approved the video and chose
 * "barato no gesto"): a caller may pass `origin`, the measured
 * rect of the element that opened the sheet. The shell is then
 * born from that rect on one interruptible theme spring (settle
 * 300-420ms, slight overshoot, never scale(0), never ease-in),
 * content fades in as it expands, and dismiss — drag, veil,
 * Back or × — returns to the origin with the gesture's velocity
 * entering the spring. While the sheet moves (morph, drag,
 * return, close) the material is cheap: tint/blur-only, more
 * opaque, no live refraction; refraction turns on when settled
 * (GlassSurface cheapMaterial, tree shape stable so content
 * never remounts). The island dematerializes under the veil for
 * every open sheet (sheet-presence; the Responder button
 * above it deliberately stays materialized) and
 * rematerializes during the return. Reduced motion is the pilot
 * crossfade (no morph, no slide, island fades only); low-end
 * morphs on timing. Without an origin the Pilot A rise is
 * unchanged — origin wiring is per call site, starting with the
 * past-exam details card and the question-bank filter sheet.
 *
 * Morph fix A+B+C (Gabriel's Praticar → CEFET-RJ video: island
 * white flash, island flicker while scrolling inside the
 * expanded sheet, whole window shrinking into blue-grey on
 * close). The morph scales the whole shell (ScrollView + glass
 * capture inside), and the native capture reads the transformed
 * window, so any other live lens disputes it:
 * A — the return recaptures the origin rect at close start
 *     (`recaptureOrigin`): background touch-scroll is already
 *     locked by the veil, but momentum fling, layout shifts and
 *     keyboard resize move the origin element after capture, and
 *     returning to the stale rect shrank the sheet into empty
 *     blue-grey. A recapture that finds the element gone falls
 *     back to the plain exit instead of morphing to a ghost.
 * B — every mounted sheet holds its lens-budget slot from first
 *     frame through exit (GlassSurface holdLensBudget +
 *     resolveLensBudget eviction): island/top bar/extras are
 *     totally out while it is open, morphing (partial sheets
 *     included), scrolling or returning; only the sheet and the
 *     Responder (primary) may refract. Island presence is
 *     acquired in a layout effect, so it is already
 *     dematerialized/cheap on the first painted frame.
 * C — cheap material also covers internal scroll of the
 *     expanded sheet: refraction only when settled AND the
 *     scroll has stopped (quiet window covers momentum).
 */

type SheetRegistry = {
  set: (id: string, node: ReactNode | null) => void;
};

const SHEET_MORPH_CONTENT_TEST_ID = "sheet-morph-content";
const LIQUID_SHEET_SWEEP_TEST_ID = "liquid-sheet-sweep";
const LIQUID_SHEET_RIM_TEST_ID = "liquid-sheet-rim";
const SHEET_DEPTH_CONTENT_TEST_ID = "sheet-depth-content";
const SHEET_DEPTH_DIM_TEST_ID = "sheet-depth-dim";
const MATERIAL_SHEET_GRABBER_TEST_ID = "material-sheet-grabber";
const SheetHostContext = createContext<SheetRegistry | null>(null);

/**
 * App-root host for glass sheets. Mounted once in the root layout
 * (inside theme/i18n providers); sheets render here, above the
 * navigator, in the app window — never in a Modal window (see
 * header: a Modal backdrop capture sees only the dim layer).
 */
export function GlassSheetHostProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const reduced = useReducedMotion();
  // One UI signature (pilot v3): an open sheet pushes the content
  // behind it in depth — scale/sink/rounded corners/extra dim on
  // the shared sheet-presence progress, reversing as the sheet
  // returns. The wrapper is always mounted (stable tree shape, so
  // switching themes never remounts navigation); every other
  // theme, reduced motion and low-end resolve neutral values, so
  // only the One UI pair recedes. Transform/opacity only, native
  // driver; the sheet material itself stays cheap while moving.
  const oneUiSignature = resolveOneUiSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const depthActive = oneUiSignature.sheetDepthScale < 1;
  // QA B1: the rounded clip exists only while sheet presence is
  // > 0 (including the closing return). Permanently rounding the
  // root layer clipped its corners at rest and exposed the dark
  // window behind it — glaring on One UI light. At rest the layer
  // is square and unclipped; the radius lands with the sheet.
  const presenceActive = useSheetPresenceActive();
  const depthClipped = depthActive && presenceActive;
  // Memoized interpolations: stable animated nodes across host
  // re-renders (sheet map changes), so no stale native children
  // accumulate on the shared presence value.
  const depthStyle = useMemo(
    () => ({
      flex: 1,
      borderRadius: depthClipped ? oneUiSignature.sheetDepthRadiusDp : 0,
      overflow: depthClipped ? ("hidden" as const) : ("visible" as const),
      backgroundColor: depthActive ? theme.colors.background : "transparent",
      transform: [
        {
          scale: sheetPresenceAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [1, oneUiSignature.sheetDepthScale],
            extrapolate: "clamp" as const,
          }),
        },
        {
          translateY: sheetPresenceAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, oneUiSignature.sheetDepthTranslateYDp],
            extrapolate: "clamp" as const,
          }),
        },
      ],
    }),
    [
      depthActive,
      depthClipped,
      oneUiSignature.sheetDepthRadiusDp,
      oneUiSignature.sheetDepthScale,
      oneUiSignature.sheetDepthTranslateYDp,
      theme.colors.background,
    ],
  );
  const depthDimStyle = useMemo(
    () => ({
      position: "absolute" as const,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: "#000000",
      opacity: sheetPresenceAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, oneUiSignature.sheetDepthDimOpacity],
        extrapolate: "clamp" as const,
      }),
    }),
    [oneUiSignature.sheetDepthDimOpacity],
  );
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
        <Animated.View testID={SHEET_DEPTH_CONTENT_TEST_ID} style={depthStyle}>
          {children}
          {/* Extra dim over the receded layer (the sheet veil
              adds its own); pointer-events none so it never
              intercepts touches meant for the sheet. */}
          <Animated.View
            pointerEvents="none"
            testID={SHEET_DEPTH_DIM_TEST_ID}
            style={depthDimStyle}
          />
        </Animated.View>
        {[...sheets.entries()].map(([id, node]) => (
          <View key={id} style={styles.overlay} pointerEvents="box-none">
            {node}
          </View>
        ))}
      </View>
    </SheetHostContext.Provider>
  );
}

/** Node shape captureSheetOrigin can measure (RN 0.88 refs are opaque). */
export interface SheetMeasurableNode {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

/**
 * Measure an origin element for the P3 morph. Resolves null on
 * any failure (unmounted node, no callback within 150ms — the
 * figure-viewer precedent) so opening never hangs: the sheet
 * simply rises instead of morphing.
 */
export function captureSheetOrigin(node: unknown): Promise<SheetOriginRect | null> {
  return new Promise((resolve) => {
    const measurable = node as SheetMeasurableNode | null;
    if (!measurable || typeof measurable.measureInWindow !== "function") {
      resolve(null);
      return;
    }
    let done = false;
    const finish = (rect: SheetOriginRect | null) => {
      if (done) return;
      done = true;
      resolve(rect);
    };
    const timer = setTimeout(() => finish(null), 150);
    try {
      measurable.measureInWindow((x, y, width, height) => {
        clearTimeout(timer);
        finish({ x, y, width, height });
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Origin state for one sheet: `await capture(node)` on the press
 * that opens it, then pass `origin` + `recapture` to GlassSheet.
 * The node is kept so the return morph can recapture the rect at
 * close start (fix A): momentum scroll behind the veil, layout
 * shifts and keyboard resize move the element after the opening
 * capture, and returning to that stale rect shrank the whole
 * window into blue-grey (Gabriel's CEFET-RJ video). Locking the
 * background scroll instead would not cover layout/keyboard
 * moves — and touch-scroll is already locked by the veil — so
 * recapture is the correct minimal fix. `recapture` only
 * measures; it never writes state, so closing cannot re-render
 * the caller or flip the frozen morph tree shape.
 */
export function useSheetOrigin(): {
  origin: SheetOriginRect | null;
  capture: (node: unknown) => Promise<SheetOriginRect | null>;
  recapture: () => Promise<SheetOriginRect | null>;
} {
  const [origin, setOrigin] = useState<SheetOriginRect | null>(null);
  const nodeRef = useRef<unknown>(null);
  const capture = useCallback(async (node: unknown) => {
    nodeRef.current = node;
    const rect = await captureSheetOrigin(node);
    setOrigin(rect);
    return rect;
  }, []);
  const recapture = useCallback(() => captureSheetOrigin(nodeRef.current), []);
  return { origin, capture, recapture };
}

export function GlassSheet({
  visible,
  onClose,
  closeLabel,
  style,
  bodyDraggable,
  closeBlocked,
  scrollOffsetRef,
  origin,
  recaptureOrigin,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  style?: ViewStyle | undefined;
  /**
   * Pilot P3: measured rect of the element that opened the
   * sheet (useSheetOrigin). The sheet morphs from it and returns
   * to it; null/absent keeps the Pilot A rise. Ignored under
   * reduced motion (crossfade only).
   */
  origin?: SheetOriginRect | null | undefined;
  /**
   * Fix A: re-measure the origin element at close start
   * (useSheetOrigin().recapture), so the return lands where the
   * element is NOW, not where it was when captured. Without it
   * the opening rect is reused, as before.
   */
  recaptureOrigin?: (() => Promise<SheetOriginRect | null>) | undefined;
  /**
   * The sheet content has no internal scroll, so the whole body
   * drags the sheet closed (past-exam details). Mutually
   * exclusive with scrollOffsetRef in practice.
   */
  bodyDraggable?: boolean | undefined;
  /**
   * QA Reiniciar agora: while true, EVERY close path (veil,
   * drag, Android back, accessibility close) is refused inside
   * closeFromCurrent — a guarded onClose callback alone cannot
   * stop the exit animation the overlay commits itself.
   */
  closeBlocked?: boolean | undefined;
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
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const reduced = useReducedMotion();
  // Pilot P3 presence: while visible, the island dematerializes
  // under the veil (Responder above it stays). Released the
  // moment closing starts (visible false or unmount in
  // onClose), so the island
  // rematerializes during the return. Timing rides the sheet's
  // own clock: morph settle for origin sheets, Pilot A otherwise.
  const presenceTimingRef = useRef({ enterMs: 260, exitMs: 180 });
  const sheetMotionForPresence = resolveSheetMotion(theme.motion, {
    reducedMotion: reduced,
    lowEnd,
    hasOrigin: origin != null,
  });
  // Minimalist signature scene 3: the sheet fades in place
  // (~180ms), so the island dematerializes on that clock,
  // not the origin-morph settle it refuses to perform.
  const minimalistForPresence = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  presenceTimingRef.current = {
    enterMs: minimalistForPresence.active
      ? minimalistForPresence.sheetFadeMs
      : sheetMotionForPresence.morphMode === "spring"
        ? Math.min(420, Math.round(morphSpringSettleMs(sheetMotionForPresence.morphSpring)))
        : sheetMotionForPresence.morphMode === "timing"
          ? sheetMotionForPresence.morphMs
          : sheetMotionForPresence.enterMs,
    exitMs: minimalistForPresence.active
      ? minimalistForPresence.sheetExitFadeMs
      : sheetMotionForPresence.morphMode === "spring"
        ? 340
        : sheetMotionForPresence.morphMode === "timing"
          ? sheetMotionForPresence.morphExitMs
          : sheetMotionForPresence.exitMs,
  };
  const presenceCurvesRef = useRef({
    enterCurve: sheetMotionForPresence.enterCurve,
    exitCurve: sheetMotionForPresence.exitCurve,
  });
  presenceCurvesRef.current = {
    enterCurve: sheetMotionForPresence.enterCurve,
    exitCurve: sheetMotionForPresence.exitCurve,
  };
  // Layout effect, not passive (fix B): presence must land
  // before the first painted frame of the morph, or the island
  // paints one frame materialized with a live lens disputing
  // the transformed sheet capture — the white flash.
  useLayoutEffect(() => {
    if (!visible) return undefined;
    return acquireSheetPresence({
      ...presenceTimingRef.current,
      ...presenceCurvesRef.current,
    });
  }, [visible]);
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
      closeBlocked={closeBlocked}
      scrollOffsetRef={scrollOffsetRef}
      origin={origin}
      recaptureOrigin={recaptureOrigin}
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
  closeBlocked,
  scrollOffsetRef,
  origin,
  recaptureOrigin,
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
  closeBlocked?: boolean | undefined;
  scrollOffsetRef?: { readonly current: number } | undefined;
  origin?: SheetOriginRect | null | undefined;
  recaptureOrigin?: (() => Promise<SheetOriginRect | null>) | undefined;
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
  const ambient = useAmbientState();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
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
  // Pilot P3 material state: settled open is the only state that
  // pays for refraction; entrance/morph/drag/return/close render
  // the cheap material. dragging mirrors draggingRef for render.
  const [settled, setSettledState] = useState(false);
  const settledRef = useRef(false);
  const setSettled = (next: boolean) => {
    settledRef.current = next;
    setSettledState(next);
  };
  const [dragging, setDragging] = useState(false);
  // Fix C: internal scroll of an expanded sheet is a gesture —
  // cheap material while it moves, refraction only settled +
  // stopped. Activity comes from touch-move capture (immediate)
  // and scrollOffsetRef polling (momentum-accurate stop); the
  // quiet window in sheet-morph-logic decides "stopped".
  const [internalScrolling, setInternalScrolling] = useState(false);
  const internalScrollingRef = useRef(false);
  const lastScrollActivityRef = useRef(0);
  const lastScrollOffsetRef = useRef<number | null>(null);
  const sheetTouchingRef = useRef(false);
  const sheetTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  // Expanded latch: once expanded, internal-scroll tracking
  // (fix C) stays on until unmount, even if a keyboard resize
  // briefly un-expands it. The lens-budget hold (fix B) no
  // longer depends on this latch — every mounted sheet holds.
  const expandedLatchedRef = useRef(false);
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
  // Pilot P3: a sanitized origin turns the entrance/exit into a
  // morph from/to that element; anything degenerate falls back
  // to the Pilot A rise. Reduced motion never morphs.
  // Frozen at the open moment (this overlay mounts when the
  // sheet opens; both origin call sites capture before opening).
  // Origin/morphActive must never flip mid-open: the content
  // wrapper below is conditional on morphActive, so a flip
  // (origin prop recaptured/cleared, window resize re-sanitizing
  // the rect, reduced/low-end toggle) would remount the sheet
  // content and lose its scroll/state. A reopen during the exit
  // keeps the same origin, so the return/reopen stays continuous
  // with the element it is returning to. Motion tokens below
  // stay live (theme voice for curves/springs); only the morph
  // geometry and tree shape are frozen.
  const [frozenMorph] = useState(() => {
    // Minimalist signature scene 3: no origin morph, ever —
    // the sheet appears in place (fade + 8dp settle below),
    // whatever element opened it. Frozen like the morph
    // itself so a theme flip mid-open cannot remount content.
    const minimalistAtOpen = resolveMinimalistSignature({
      themeId: theme.id,
      reducedMotion: reduced,
      lowEnd,
    }).active;
    const frozenOrigin = sanitizeSheetOrigin(origin, {
      width: windowWidth,
      height: windowHeight,
    });
    const frozenMotion = resolveSheetMotion(theme.motion, {
      reducedMotion: reduced,
      lowEnd,
      hasOrigin: frozenOrigin !== null,
    });
    return {
      origin: frozenOrigin,
      active: !minimalistAtOpen && frozenOrigin !== null && frozenMotion.morphMode !== "none",
    };
  });
  // Fix A: the RETURN rect is not frozen. It starts as the
  // opening rect and is recaptured at close start (below), so
  // the return lands where the element is now. Updating it
  // while settled cannot jump: at progress 1 the morph
  // transform is identity whatever the rect. A recapture that
  // finds the element gone/invalid nulls it and the exit falls
  // back to the plain slide/fade — morphActive and the content
  // wrapper stay frozen, so nothing remounts either way.
  const [returnOrigin, setReturnOrigin] = useState<SheetOriginRect | null>(frozenMorph.origin);
  const returnOriginRef = useRef(returnOrigin);
  returnOriginRef.current = returnOrigin;
  const baseSheetMotion = resolveSheetMotion(theme.motion, {
    reducedMotion: reduced,
    lowEnd,
    hasOrigin: frozenMorph.origin !== null,
  });
  // Minimalist signature scene 3+6: fade in place ~180ms
  // with an 8dp settle, out in 140ms, standard curve —
  // identical under reduced motion and low-end (the
  // crossfade is the reduced variant). Drag-to-close keeps
  // the finger's slide-out; only the theatre is refused.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const sheetMotion = minimalistSignature.active
    ? {
        ...baseSheetMotion,
        enterMs: minimalistSignature.sheetFadeMs,
        exitMs: minimalistSignature.sheetExitFadeMs,
        enterCurve: theme.motion.curve.standard,
        exitCurve: theme.motion.curve.standard,
        backdropFraction: 1,
        shellOpacityFraction: 1,
        riseDp: minimalistSignature.sheetSettleDp,
        morphMode: "none" as const,
        morphMs: minimalistSignature.sheetFadeMs,
        morphExitMs: minimalistSignature.sheetExitFadeMs,
      }
    : baseSheetMotion;
  const { enterMs, exitMs, enterCurve, exitCurve } = sheetMotion;
  // Liquid Glass signature scene 1 (materialization): the sheet
  // gains body from the ambient — scale over the existing rise,
  // rim igniting, specular sweep crossing while it forms. Every
  // other theme (One UI included) resolves neutral and renders
  // none of it; reduced motion crossfades only; low-end keeps a
  // whisper of scale/rim without the sweep layer. The morph
  // geometry itself is untouched (origin sheets already grow
  // from their element; they only gain rim + sweep).
  const liquidSignature = resolveLiquidGlassSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  // Material signature scene 1 (container transform): the card
  // morphs into the sheet — top radius 24 -> 36 riding the same
  // morph progress, detail content from 0.35, grabber from 0.4.
  // Progress is native-driver (transform/opacity only), so the
  // radius rides a JS mirror fed by a progress listener, only
  // in the full Material voice; reduced/low-end keep the
  // settled 36dp shape static (crossfade / FLIP scale only).
  // Every other theme resolves neutral and keeps its token
  // radius. Interruption (QA M3): the mirror listener stays
  // attached for the sheet's whole life, whatever the voice,
  // so it always holds the true morph progress. It used to
  // detach outside the full Material voice and snap to the
  // visible state (progress 1 = radius 36) on return, flickering
  // 36 for a frame before the next progress tick corrected it
  // mid-morph — and sticking there if progress had settled.
  // The render gate alone decides whether the animated radius
  // paints; a flip to reduced/low-end still settles the shape
  // to the static 36 in the same frame the voice changes.
  const materialSignature = resolveMaterialSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const materialRadiusMorph =
    materialSignature.active &&
    materialSignature.containerRadiusFromDp < materialSignature.containerRadiusToDp;
  const materialRadiusProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      materialRadiusProgress.setValue(value);
    });
    return () => progress.removeListener(id);
  }, [materialRadiusProgress, progress]);
  const morphActive = frozenMorph.active;
  const morphActiveRef = useRef(morphActive);
  morphActiveRef.current = morphActive;
  // Generation guard for the async close-start recapture: a
  // grab or reopen during the measure wait bumps it, and the
  // pending exit continuation must not fire under the finger /
  // reopened sheet.
  const closeGenerationRef = useRef(0);

  /**
   * Fix A: re-measure the origin element before the return
   * animation starts. Resolves true when the exit may proceed
   * (rect updated, kept on timeout, or nulled when the element
   * is gone), false when a grab/reopen superseded this close.
   * The wait is capped well under the morph band: measure of a
   * mounted node answers in a frame or two, and a silent node
   * must never hold the close hostage (captureSheetOrigin's own
   * 150ms ceiling is the outer bound; 90ms here keeps the
   * opening rect instead).
   */
  const recaptureReturnOrigin = async (generation: number): Promise<boolean> => {
    if (!morphActiveRef.current || !recaptureOrigin || reduced) return true;
    // A synchronous throw from the caller's measure (dead ref,
    // native measure on an unmounted node) is just a failed
    // recapture, like a rejection/timeout: keep the opening rect
    // and let the exit proceed — never stick the overlay.
    let recapture: Promise<SheetOriginRect | null | undefined>;
    try {
      recapture = Promise.resolve(recaptureOrigin()).catch(() => undefined);
    } catch {
      recapture = Promise.resolve(undefined);
    }
    const measured = await Promise.race([
      recapture,
      new Promise<undefined>((resolve) => {
        setTimeout(() => resolve(undefined), 90);
      }),
    ]);
    if (closeGenerationRef.current !== generation) return false;
    if (measured !== undefined) {
      const sanitized = sanitizeSheetOrigin(measured, {
        width: windowWidth,
        height: windowHeight,
      });
      returnOriginRef.current = sanitized;
      setReturnOrigin(sanitized);
    }
    return true;
  };

  const notifyExited = () => {
    if (exitedCalledRef.current) return;
    exitedCalledRef.current = true;
    exitedRef.current();
  };

  /**
   * The caller reopened during a committed exit (visible true
   * again, possibly under the finger): the commit is cancelled
   * and this is a fresh open session — a later close must notify
   * onClose/onExited again, and the host no longer retains the
   * overlay for an exit that will not happen.
   */
  // Sheet mid-flip settle (Minimalist QA low, cheap): a
  // sheet opened with an origin morph in another theme and
  // flipped into Minimalist mid-entrance kept morphing from
  // its origin — the theatre scene 3 refuses. Land settled
  // in place instead (content wrapper stays frozen, so
  // nothing remounts; at progress 1 the morph transform is
  // identity). A caller-driven exit flipping in lands
  // exited the same way. Drag/committed exits keep the
  // finger's/commit's own clock.
  const wasMinimalistRef = useRef(minimalistSignature.active);
  useEffect(() => {
    const flippedIn = minimalistSignature.active && !wasMinimalistRef.current;
    wasMinimalistRef.current = minimalistSignature.active;
    if (!flippedIn || !morphActive || draggingRef.current || committedRef.current) return;
    if (visibleRef.current) {
      progress.stopAnimation();
      progress.setValue(1);
      progressValueRef.current = 1;
      setSettled(true);
    } else if (progressValueRef.current !== 0) {
      progress.stopAnimation();
      progress.setValue(0);
      progressValueRef.current = 0;
      notifyExited();
    }
    // notifyExited/setSettled read refs + stable setters.
  }, [minimalistSignature.active, morphActive, progress]);

  const cancelCommit = () => {
    // Supersede any close still waiting on its origin recapture.
    closeGenerationRef.current += 1;
    committedRef.current = false;
    exitingRef.current = false;
    closeNotifiedRef.current = false;
    exitedCalledRef.current = false;
    retainRef.current = false;
  };

  /**
   * Commit the close and slide out from the current position
   * (replacing the 56dp exit, no double animation). onClose fires
   * at the commitment, once; retention keeps the overlay in the
   * host if the caller unmounts in response. Reduced motion fades
   * 80ms instead of travelling — never a dry cut.
   */
  const closeBlockedRef = useRef(false);
  closeBlockedRef.current = closeBlocked === true;
  const closeFromCurrent = (vy: number) => {
    if (closeBlockedRef.current) return;
    if (exitingRef.current) return;
    committedRef.current = true;
    retainRef.current = true;
    exitingRef.current = true;
    // Moving again: cheap material for the whole return.
    setSettled(false);
    // Fix A: recapture the origin rect before the return starts
    // (a frame or two; capped). onClose still fires at the
    // commitment below, synchronously — only the animation
    // waits, so the return target is where the element is now.
    // A grab/reopen during the wait supersedes this close via
    // the generation guard and the exit never starts.
    const generation = (closeGenerationRef.current += 1);
    void recaptureReturnOrigin(generation).then((proceed) => {
      if (proceed) startExitFromCurrent(vy);
    });
    if (!closeNotifiedRef.current) {
      closeNotifiedRef.current = true;
      onClose();
    }
  };

  const startExitFromCurrent = (vy: number) => {
    const effectiveOrigin = returnOriginRef.current;
    progress.stopAnimation((value) => {
      progressValueRef.current = value;
    });
    if (reduced) {
      Animated.timing(progress, {
        toValue: 0,
        // Minimalist reduced exit = the same 140ms exit
        // crossfade as every other tier (scene 3+6), not
        // the 180ms entrance number.
        duration: minimalistSignature.active
          ? minimalistSignature.sheetExitFadeMs
          : theme.motion.sheet.reducedMs,
        easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) notifyExited();
      });
    } else if (morphActiveRef.current && effectiveOrigin) {
      // Pilot P3 return: progress springs back to the origin
      // rect (recaptured at close start, fix A) with the
      // gesture's velocity entering the spring; the drag offset
      // springs home on the same physics, so a flicked sheet
      // dives toward its card instead of sliding off-screen.
      // Grabbed again mid-return: the finger owns it and
      // releasing re-commits (onRelease).
      const travelDp =
        windowHeight - heightRef.current / 2 - (effectiveOrigin.y + effectiveOrigin.height / 2);
      const velocity = morphReturnVelocity({ vy, travelDp });
      dragY.stopAnimation((displayed) => {
        // Committed while the finger holds the sheet (Back/×/a11y
        // mid-drag, or a grab inside this async callback window):
        // no exit animation starts here — onRelease re-commits
        // from the release position once the finger lets go.
        if (draggingRef.current) return;
        // dragY rest thresholds proportional to the excursion
        // (2% criterion, like progress): the old fixed 0.5dp/5dp/s
        // pair finished 416-650ms in simulation and, since
        // notifyExited waits for the whole parallel, the invisible
        // veil blocked touches long after the sheet was back at
        // its origin. morphDragCloseFinishMs pins the parallel
        // max inside the 300-420ms band.
        const dragRest = morphDragRestThresholds({
          dy: displayed,
          vy,
          spring: sheetMotion.morphSpring,
        });
        const animations: Animated.CompositeAnimation[] =
          sheetMotion.morphMode === "spring"
            ? [
                Animated.spring(progress, {
                  toValue: 0,
                  ...sheetMotion.morphSpring,
                  velocity,
                  restDisplacementThreshold: SHEET_MORPH_REST_DISPLACEMENT,
                  restSpeedThreshold: SHEET_MORPH_REST_SPEED,
                  useNativeDriver: true,
                }),
                Animated.spring(dragY, {
                  toValue: 0,
                  ...sheetMotion.morphSpring,
                  velocity: vy * 1000,
                  restDisplacementThreshold: dragRest.displacement,
                  restSpeedThreshold: dragRest.speed,
                  useNativeDriver: true,
                }),
              ]
            : [
                Animated.timing(progress, {
                  toValue: 0,
                  duration: sheetMotion.morphExitMs,
                  easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
                  useNativeDriver: true,
                }),
                Animated.timing(dragY, {
                  toValue: 0,
                  duration: sheetMotion.morphExitMs,
                  easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
                  useNativeDriver: true,
                }),
              ];
        animations.push(
          Animated.timing(veilDrag, {
            toValue: Math.max(heightRef.current, 1),
            duration: SHEET_MORPH_VEIL_EXIT_MS,
            easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
            useNativeDriver: true,
          }),
        );
        Animated.parallel(animations).start(({ finished }) => {
          if (finished) notifyExited();
        });
      });
    } else {
      dragY.stopAnimation((displayed) => {
        // Finger owns the sheet (grabbed again before the exit
        // started, or Back/×/a11y committed mid-drag): no exit
        // animation starts here; releasing re-commits the close.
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
  };

  /** Spring/timing back to rest with the finger's velocity. */
  const returnToRest = (vy: number) => {
    const finish = ({ finished }: { finished: boolean }) => {
      if (!finished) return;
      currentRawRef.current = 0;
      // Entrance was interrupted by the grab (or the sheet was
      // reopened mid-return): finish rising / morphing, then the
      // material may light (settled). !== 1, not < 1: a grab in
      // the morph overshoot syncs the ref above 1, and that
      // residual must spring home too, not freeze oversized.
      if (visibleRef.current && progressValueRef.current !== 1) {
        const done = ({ finished: completed }: { finished: boolean }) => {
          if (!completed) return;
          progressValueRef.current = 1;
          setSettled(true);
        };
        if (morphActiveRef.current && sheetMotion.morphMode === "spring") {
          Animated.spring(progress, {
            toValue: 1,
            ...sheetMotion.morphSpring,
            velocity: Math.max(0, vy) * 2,
            restDisplacementThreshold: SHEET_MORPH_REST_DISPLACEMENT,
            restSpeedThreshold: SHEET_MORPH_REST_SPEED,
            useNativeDriver: true,
          }).start(done);
        } else {
          const remaining = Math.max(60, enterMs * (1 - progressValueRef.current));
          Animated.timing(progress, {
            toValue: 1,
            duration: remaining,
            easing: Easing.bezier(enterCurve[0], enterCurve[1], enterCurve[2], enterCurve[3]),
            useNativeDriver: true,
          }).start(done);
        }
      } else if (visibleRef.current) {
        setSettled(true);
      }
    };
    if (reduced) {
      // No travel happened; only the lightened veil comes back.
      Animated.timing(veilDrag, {
        toValue: 0,
        duration: minimalistSignature.active
          ? minimalistSignature.sheetFadeMs
          : theme.motion.sheet.reducedMs,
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
      // Reopening supersedes a caller-driven exit still waiting
      // on its origin recapture (fix A). A committed close owns
      // its pending exit and is cancelled via cancelCommit.
      if (!committedRef.current) closeGenerationRef.current += 1;
      closeNotifiedRef.current = false;
      if (committedRef.current) {
        // Reopened during the drag slide-out / morph return:
        // cancel the commit and come back instead of exiting
        // under the new content. The return spring must be
        // stopped and progressValueRef synced to where progress
        // actually is: the ref still reads 1 from the settled
        // open (nothing updates it during the return), so
        // without this returnToRest believed the morph was
        // already complete, lit refraction, and left the return
        // spring running — the sheet stuck mid-morph at its
        // origin while visible. The sync is NOT synchronous:
        // on device the stopAnimation callback is async (native
        // driver getValue round-trip), so the ref still reads
        // stale when returnToRest(0) below runs. That is safe
        // only because returnToRest defers its progress decision
        // to its finish callback, after the drag/veil return
        // animation, by which time the reported value has
        // landed in the ref.
        cancelCommit();
        progress.stopAnimation((value) => {
          progressValueRef.current = value;
        });
        dragY.stopAnimation();
        veilDrag.stopAnimation();
        returnToRest(0);
        return;
      }
      // Already settled open (a height change re-ran this
      // effect): never replay the entrance under the content.
      // Reopening mid-exit has settled=false, so it re-enters
      // from wherever the exit had reached.
      if (settledRef.current && progressValueRef.current >= 1) return;
      // Morph geometry needs the measured sheet height; one
      // invisible frame (progress 0) beats morphing from a
      // guessed rect and jumping when layout lands.
      if (morphActive && sheetHeight <= 0) return;
      setSettled(false);
      const animation =
        morphActive && sheetMotion.morphMode === "spring"
          ? Animated.spring(progress, {
              toValue: 1,
              ...sheetMotion.morphSpring,
              restDisplacementThreshold: SHEET_MORPH_REST_DISPLACEMENT,
              restSpeedThreshold: SHEET_MORPH_REST_SPEED,
              useNativeDriver: true,
            })
          : Animated.timing(progress, {
              toValue: 1,
              duration: morphActive ? sheetMotion.morphMs : enterMs,
              easing: Easing.bezier(enterCurve[0], enterCurve[1], enterCurve[2], enterCurve[3]),
              useNativeDriver: true,
            });
      animation.start(({ finished }) => {
        if (finished) {
          progressValueRef.current = 1;
          // Settled: refraction turns on (barato no gesto ends).
          setSettled(true);
        }
      });
      return () => animation.stop();
    }
    // The caller already knows it closed (×, or our own onClose);
    // grabbing this exit must not notify a second time.
    closeNotifiedRef.current = true;
    // A committed drag/Back/veil close owns its slide-out; the
    // plain 56dp exit only runs for caller-driven closes (×).
    if (committedRef.current) return;
    setSettled(false);
    // Fix A: same close-start recapture as the committed paths;
    // a reopen during the wait bumps the generation and this
    // exit never starts. Recapture finding the element gone
    // (returnOrigin null) downgrades to the plain exit timing.
    const generation = (closeGenerationRef.current += 1);
    let animation: Animated.CompositeAnimation | null = null;
    void recaptureReturnOrigin(generation).then((proceed) => {
      if (!proceed) return;
      const morphExit = morphActive && returnOriginRef.current !== null;
      animation =
        morphExit && sheetMotion.morphMode === "spring"
          ? Animated.spring(progress, {
              toValue: 0,
              ...sheetMotion.morphSpring,
              restDisplacementThreshold: SHEET_MORPH_REST_DISPLACEMENT,
              restSpeedThreshold: SHEET_MORPH_REST_SPEED,
              useNativeDriver: true,
            })
          : Animated.timing(progress, {
              toValue: 0,
              duration: morphExit ? sheetMotion.morphExitMs : exitMs,
              easing: Easing.bezier(exitCurve[0], exitCurve[1], exitCurve[2], exitCurve[3]),
              useNativeDriver: true,
            });
      animation.start(({ finished }) => {
        if (finished) {
          progressValueRef.current = 0;
          notifyExited();
        }
      });
    });
    return () => animation?.stop();
    // returnToRest/notifyExited read refs + current tokens; the
    // effect re-runs on visibility/token/measured-height change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visible,
    enterMs,
    exitMs,
    enterCurve,
    exitCurve,
    progress,
    dragY,
    veilDrag,
    retainRef,
    morphActive,
    sheetHeight,
  ]);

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
      // the sheet is. stopAnimation reports the native value —
      // asynchronously on device (native-driver getValue), so
      // the refs below sync after this handler returns, not in
      // it; the progress decision that reads progressValueRef
      // is deferred to returnToRest's finish, never made
      // synchronously here.
      draggingRef.current = true;
      setDragging(true);
      // A grab supersedes a close still waiting on its origin
      // recapture (fix A): the finger owns the sheet now and
      // releasing re-decides (onRelease).
      closeGenerationRef.current += 1;
      // Barato no gesto: refraction off while the finger owns it.
      setSettled(false);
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
      setDragging(false);
      // The caller closed under the finger (or never reopened a
      // grabbed exit): releasing closes from current position.
      if (!visibleRef.current) {
        // Back/×/a11y may have committed while the finger held
        // the sheet: closeFromCurrent set exitingRef, but its
        // stopAnimation callback saw draggingRef and started no
        // animation (the finger owned the sheet). Release is the
        // first moment the exit can actually run, so clear the
        // stale flag first — otherwise closeFromCurrent
        // early-returns, notifyExited never fires, and the
        // retained overlay blocks the screen forever. onClose
        // still fires once (closeNotifiedRef). A grab inside the
        // async stopAnimation window after a commit lands here
        // too (onGrant already cleared exitingRef; this is a
        // no-op then).
        exitingRef.current = false;
        closeFromCurrent(vy);
        return;
      }
      // Reopened under the finger during a committed exit:
      // visible wins over the stale commit. Cancelling it here
      // (the visibility effect early-returns while dragging)
      // makes this a normal release instead of closing the
      // sheet the caller just reopened and desyncing visible.
      if (committedRef.current) cancelCommit();
      const decision = sheetReleaseDecision({
        dy: currentRawRef.current,
        vy,
        sheetHeightDp: heightRef.current,
      });
      if (decision === "close" && !closeBlockedRef.current) closeFromCurrent(vy);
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
  // Expanded sheet (sketch 06): opaque legibility, tinted by the
  // ambient atmosphere — the family lead hue mixed into the sheet
  // tint at near-opaque alpha, so a tall sheet reads as part of
  // the identity without letting text behind it compete. Partial
  // sheets keep the frosted lens tint (sketch 05: island under
  // the veil, Responder above it stays). Liquid Glass only.
  const expanded = sheetExpandedActive({
    sheetHeight,
    windowHeight,
    declaredHeight: style?.height,
  });
  if (expanded) expandedLatchedRef.current = true;
  const expandedHold = expandedLatchedRef.current;
  const atmosphereTint =
    expanded && theme.effects.translucent
      ? (() => {
          const lead = ambientColorsFor(ambient.family, theme.dark)[0];
          const base = theme.dark ? "#141E32" : "#F8FAFD";
          const mixed = mixHex(base, lead, theme.dark ? 0.28 : 0.18);
          return withAlpha(mixed, theme.dark ? 0.94 : 0.96);
        })()
      : null;
  // Fix C activity tracking. Only glass themes with a live lens
  // pay anything: other themes and low-end are already cheap,
  // so no state flips (and no re-renders) there.
  const internalScrollTracked =
    expandedHold && visible && !lowEnd && (theme.effects.translucent || theme.effects.frostedBlur);
  const markInternalScrollActivity = () => {
    lastScrollActivityRef.current = Date.now();
    if (!internalScrollingRef.current) {
      internalScrollingRef.current = true;
      setInternalScrolling(true);
    }
  };
  // Poll the caller-registered offset while the expanded sheet
  // is open: a change is scroll activity (covers momentum and
  // programmatic scroll the touch capture cannot see), and the
  // quiet window after the last change — finger up — is
  // "stopped". 50ms reading one ref; state flips only on
  // transitions. Without scrollOffsetRef the touch handlers
  // below still mark activity and the same quiet check stops it.
  useEffect(() => {
    if (!internalScrollTracked) {
      if (internalScrollingRef.current) {
        internalScrollingRef.current = false;
        setInternalScrolling(false);
      }
      return undefined;
    }
    lastScrollOffsetRef.current = scrollOffsetRef ? scrollOffsetRef.current : null;
    const timer = setInterval(() => {
      if (scrollOffsetRef) {
        const offset = scrollOffsetRef.current;
        if (lastScrollOffsetRef.current !== null && offset !== lastScrollOffsetRef.current) {
          markInternalScrollActivity();
        }
        lastScrollOffsetRef.current = offset;
      }
      if (
        internalScrollingRef.current &&
        !sheetTouchingRef.current &&
        !sheetInternalScrollActive({
          lastActivityAtMs: lastScrollActivityRef.current,
          nowMs: Date.now(),
          // Without a registered offset there is no momentum
          // signal, so the quiet window stretches to cover a
          // typical fling tail after release.
          quietMs: scrollOffsetRef
            ? SHEET_INTERNAL_SCROLL_QUIET_MS
            : SHEET_INTERNAL_SCROLL_QUIET_MS * 2.5,
        })
      ) {
        internalScrollingRef.current = false;
        setInternalScrolling(false);
      }
    }, 50);
    return () => clearInterval(timer);
    // markInternalScrollActivity reads refs + setState only, so
    // the tracked flag + offset ref are the real dependencies.
  }, [internalScrollTracked, scrollOffsetRef]);
  // Barato no gesto: while moving, the partial sheet is more
  // opaque (pilot: sheet parcial mais opaca) and refraction is
  // off; on settle the frosted lens tint returns and the lens
  // lights. Expanded sheets already carry the atmosphere tint,
  // and their internal scroll counts as moving (fix C).
  const cheapMaterial = sheetCheapMaterialActive({
    settled,
    dragging,
    internalScrolling: expandedHold && internalScrolling,
  });
  const cheapTint = cheapMaterial && (theme.effects.translucent || theme.effects.frostedBlur);
  // Fix A: cheap wins over the atmosphere tint too — expanded
  // sheets morph/scroll with a fully opaque tint so the native
  // backdrop sampled at unscaled bounds stays invisible until
  // the sheet settles and the glass lights.
  const backgroundColor = cheapTint
    ? withAlpha(atmosphereTint ?? theme.colors.sheetSurface, 1)
    : (atmosphereTint ??
      (noBackdropBlur ? withAlpha(theme.colors.sheetSurface, 0.92) : theme.colors.sheetSurface));

  // Backdrop/shell opacity may complete before the rise settles
  // (Liquid Glass token: backdrop 180ms, shell 200ms of the 260ms
  // entrance) so content is legible before the shell lands; other
  // themes keep the fractions at 1 (coupled, as before). Morph:
  // the shell is present from the first frames (it IS the origin
  // element growing), the veil completes mid-morph, and content
  // fades in late (below) so squashed text never reads.
  const backdropOpacity = progress.interpolate({
    inputRange: [0, morphActive ? 0.6 : sheetMotion.backdropFraction],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const shellOpacity = progress.interpolate({
    inputRange: [0, morphActive ? 0.2 : sheetMotion.shellOpacityFraction],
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
        // Fix C: the same capture phase observes internal-scroll
        // gestures without claiming them (the ScrollView keeps
        // the responder); a deliberate move marks scroll activity
        // immediately, release starts the quiet window that
        // offset polling extends through momentum.
        onTouchStartCapture={(event) => {
          zoneRef.current = "body";
          if (internalScrollTracked) {
            sheetTouchingRef.current = true;
            sheetTouchStartRef.current = {
              x: event.nativeEvent.pageX,
              y: event.nativeEvent.pageY,
            };
          }
        }}
        onTouchMoveCapture={(event) => {
          if (!internalScrollTracked || !sheetTouchStartRef.current) return;
          const dx = event.nativeEvent.pageX - sheetTouchStartRef.current.x;
          const dy = event.nativeEvent.pageY - sheetTouchStartRef.current.y;
          // Past tap slop it is a scroll/drag gesture, not a tap:
          // taps inside the sheet must not cheapen the material.
          if (Math.hypot(dx, dy) > 6) markInternalScrollActivity();
        }}
        onTouchEndCapture={() => {
          sheetTouchingRef.current = false;
          sheetTouchStartRef.current = null;
          if (internalScrollingRef.current) {
            lastScrollActivityRef.current = Date.now();
          }
        }}
        onTouchCancelCapture={() => {
          sheetTouchingRef.current = false;
          sheetTouchStartRef.current = null;
          if (internalScrollingRef.current) {
            lastScrollActivityRef.current = Date.now();
          }
        }}
        onLayout={(event) => {
          const { height } = event.nativeEvent.layout;
          heightRef.current = height;
          if (Math.abs(height - sheetHeight) > 0.5) setSheetHeight(height);
        }}
        style={{
          // Caller maxHeight (navigator 82%) caps against the
          // full overlay height here; the sheet itself fills it.
          // Caller height (tall filter sheet) sizes the wrapper;
          // the shell fills it below.
          maxHeight: style?.maxHeight ?? "92%",
          height: style?.height,
          transform:
            morphActive && returnOrigin && sheetHeight > 0
              ? (() => {
                  // Pilot P3 morph: at progress 0 the shell's
                  // visual rect IS the origin rect; progress 1 is
                  // rest. Spring overshoot extrapolates slightly
                  // past rest (the pilot's leve overshoot). The
                  // drag offset adds on top, so grabbing mid-morph
                  // or dragging a settled sheet composes. The rect
                  // is the close-start recapture on the way out
                  // (fix A); null there falls back to the rise
                  // transform below, identity at progress 1 either
                  // way, so the switch never jumps.
                  const morph = sheetMorphTransform({
                    origin: returnOrigin,
                    windowWidth,
                    windowHeight,
                    sheetHeight,
                  });
                  return [
                    {
                      translateX: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [morph.translateX, 0],
                      }),
                    },
                    {
                      translateY: Animated.add(
                        progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [morph.translateY, 0],
                        }),
                        dragY,
                      ),
                    },
                    {
                      scaleX: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [morph.scaleX, 1],
                      }),
                    },
                    {
                      scaleY: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [morph.scaleY, 1],
                      }),
                    },
                  ];
                })()
              : [
                  {
                    // Short rise, not a full-screen slide: the
                    // backdrop snapshot is taken at (near) the
                    // final bounds, so the frosted panel never
                    // carries a stale backdrop up the screen. 56dp
                    // token, bounds untouched. The drag offset adds
                    // on top of the entrance rise.
                    translateY: Animated.add(
                      progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [sheetMotion.riseDp, 0],
                      }),
                      dragY,
                    ),
                  },
                  // Materialization body gain (Liquid Glass only;
                  // neutral themes keep the exact Pilot A rise).
                  ...(liquidSignature.active && liquidSignature.sheetScaleFrom < 1
                    ? [
                        {
                          scale: progress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [liquidSignature.sheetScaleFrom, 1],
                            extrapolate: "clamp" as const,
                          }),
                        },
                      ]
                    : []),
                ],
          opacity: shellDragOpacity,
        }}
      >
        <GlassSurface
          material={FUNCTIONAL_GLASS}
          nativeLiquidGlass
          lensRole={SHEET_LENS}
          cheapMaterial={cheapMaterial}
          // Fix B: every mounted sheet holds its budget slot
          // even while cheap (partial morph, drag, internal
          // scroll, return), so the island/top bar stay totally
          // out — no lens toggling behind the veil — until it
          // unmounts.
          holdLensBudget
          glassBlurRadius={16}
          glassRefraction={1.35}
          glassRimWidth={2}
          style={{
            ...styles.sheet,
            paddingBottom: 20 + insets.bottom,
            // Material container transform: top radius morphs
            // 24 -> 36 with the morph (JS mirror above); reduced/
            // low-end Material keeps the settled 36 static. Other
            // themes keep their token radius exactly.
            borderTopLeftRadius: materialSignature.active
              ? materialRadiusMorph
                ? (materialRadiusProgress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [
                      materialSignature.containerRadiusFromDp,
                      materialSignature.containerRadiusToDp,
                    ],
                    extrapolateLeft: "clamp",
                  }) as unknown as number)
                : materialSignature.containerRadiusToDp
              : theme.shape.large,
            borderTopRightRadius: materialSignature.active
              ? materialRadiusMorph
                ? (materialRadiusProgress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [
                      materialSignature.containerRadiusFromDp,
                      materialSignature.containerRadiusToDp,
                    ],
                    extrapolateLeft: "clamp",
                  }) as unknown as number)
                : materialSignature.containerRadiusToDp
              : theme.shape.large,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            backgroundColor,
            ...style,
            maxHeight: "100%",
            ...(style?.height ? { height: "100%" as const } : null),
          }}
        >
          {/* Grabber: the sheet affordance (Apple sheets),
              decorative for TalkBack — close stays on
              backdrop/back/button/a11y action. */}
          <Animated.View
            pointerEvents="none"
            testID={materialSignature.active ? MATERIAL_SHEET_GRABBER_TEST_ID : undefined}
            style={[
              styles.grabber,
              {
                backgroundColor: theme.colors.divider,
                // Material container transform: the grabber is
                // born as the card becomes a sheet (pilot: from
                // p=0.4). Static in every other voice.
                opacity: materialRadiusMorph
                  ? progress.interpolate({
                      inputRange: [
                        materialSignature.containerGrabberFade[0],
                        materialSignature.containerGrabberFade[1],
                      ],
                      outputRange: [0, 1],
                      extrapolate: "clamp",
                    })
                  : 1,
              },
            ]}
          />
          {morphActive ? (
            // Morph content fade: the shell grows out of the
            // origin element first, content arrives as the sheet
            // nears full size (never squashed text). Same gap the
            // shell gave direct children. Layout comes from
            // sheetMorphContentLayout: flex: 1 only with a
            // declared height (94% filter sheet, bounded internal
            // ScrollView); auto-height sheets (past-exam details)
            // must NOT get flex: 1 — flexBasis: 0 collapses the
            // sheet to a sliver on device (2027-01-01 video).
            <Animated.View
              testID={SHEET_MORPH_CONTENT_TEST_ID}
              style={{
                ...sheetMorphContentLayout(style?.height),
                gap: 14,
                opacity: progress.interpolate({
                  // Material container transform: detail content
                  // arrives earlier (0.35 -> 0.8, pilot detail
                  // from 0.25) while the card shape morphs away;
                  // other voices keep the late P3 window.
                  inputRange: materialRadiusMorph
                    ? [
                        materialSignature.containerContentFade[0],
                        materialSignature.containerContentFade[1],
                      ]
                    : [SHEET_MORPH_CONTENT_FADE[0], SHEET_MORPH_CONTENT_FADE[1]],
                  outputRange: [0, 1],
                  extrapolate: "clamp",
                }),
              }}
            >
              {children}
            </Animated.View>
          ) : (
            children
          )}
          {/* Liquid Glass materialization light (scene 1): the top
              specular rim ignites with progress and a diagonal
              sweep crosses the glass while it forms (opacity sin
              window — dead at rest and during drag, where
              progress stays 1). Plain translucent layers, no new
              lens, no glass-on-glass; clipped to the sheet's top
              radii. Neutral themes mount neither layer. */}
          {liquidSignature.active && liquidSignature.sheetRimOpacity > 0 ? (
            <Animated.View
              pointerEvents="none"
              testID={LIQUID_SHEET_RIM_TEST_ID}
              style={{
                position: "absolute",
                top: 0,
                left: 24,
                right: 24,
                height: 2,
                borderRadius: 1,
                backgroundColor: "#FFFFFF",
                opacity: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, liquidSignature.sheetRimOpacity],
                  extrapolate: "clamp",
                }),
              }}
            />
          ) : null}
          {liquidSignature.active && liquidSignature.sheetSweepPeakOpacity > 0 ? (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                overflow: "hidden",
                borderTopLeftRadius: theme.shape.large,
                borderTopRightRadius: theme.shape.large,
              }}
            >
              <Animated.View
                testID={LIQUID_SHEET_SWEEP_TEST_ID}
                style={{
                  position: "absolute",
                  top: -80,
                  bottom: -80,
                  left: 0,
                  width: 160,
                  opacity: progress.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0, liquidSignature.sheetSweepPeakOpacity, 0],
                    extrapolate: "clamp",
                  }),
                  transform: [
                    {
                      translateX: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-220, windowWidth + 60],
                        extrapolate: "clamp",
                      }),
                    },
                    { rotate: "18deg" },
                  ],
                }}
              >
                <SafeLinearGradient
                  colors={["transparent", "#FFFFFF", "transparent"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{ flex: 1 }}
                />
              </Animated.View>
            </View>
          ) : null}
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
