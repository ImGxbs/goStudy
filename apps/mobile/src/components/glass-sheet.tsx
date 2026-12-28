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
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useReducedMotion } from "../motion";
import { resolveSheetMotion } from "../motion-logic";
import { BACK_PRIORITY } from "../navigation/back-registry";
import { useBackHandler } from "../navigation/use-back-handler";
import { useLowEndMode, useTheme } from "../theme-context";
import { FUNCTIONAL_GLASS, withAlpha } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { isNativeLiquidGlassAvailable } from "./native-liquid-glass";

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
  children,
}: {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  style?: ViewStyle | undefined;
  children: ReactNode;
}) {
  const host = useContext(SheetHostContext);
  const id = useId();
  // Keep the sheet mounted through its exit animation.
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);
  // Android back closes the sheet first (the Modal used to own
  // this via onRequestClose; in-window overlays register instead).
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      onClose();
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
      onExited={() => setMounted(false)}
    >
      {children}
    </SheetOverlay>
  ) : null;

  // Portal into the app-root host. The element is re-registered on
  // every render so sheet content always sees fresh caller state;
  // its tree position in the host is stable, so scroll/state
  // inside the sheet survives re-renders.
  useEffect(() => {
    if (!host) return;
    host.set(id, overlay);
    return () => host.set(id, null);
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
  onExited,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  style?: ViewStyle | undefined;
  onExited: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  const lowEnd = useLowEndMode();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;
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

  useEffect(() => {
    const curve = visible ? enterCurve : exitCurve;
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? enterMs : exitMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) exitedRef.current();
    });
    return () => animation.stop();
  }, [visible, enterMs, exitMs, enterCurve, exitCurve, progress]);

  // Without the native lens (Expo Go, low-end) there is no
  // backdrop blur, so the frosted tint alone would let question
  // text read through — boost it back to near-opaque there. iOS
  // keeps the token: system GlassView provides the real material.
  const noBackdropBlur =
    theme.effects.translucent && Platform.OS !== "ios" && (!isNativeLiquidGlassAvailable || lowEnd);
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

  return (
    <View style={styles.fill} accessibilityViewIsModal>
      <Animated.View style={[styles.fill, { opacity: backdropOpacity }]}>
        <Pressable
          style={styles.backdrop}
          onPress={visible ? onClose : undefined}
          accessibilityLabel={closeLabel}
        />
      </Animated.View>
      <Animated.View
        style={{
          // Caller maxHeight (navigator 82%) caps against the
          // full overlay height here; the sheet itself fills it.
          maxHeight: style?.maxHeight ?? "92%",
          transform: [
            {
              // Short rise, not a full-screen slide: the backdrop
              // snapshot is taken at (near) the final bounds, so
              // the frosted panel never carries a stale backdrop
              // up the screen. 56dp token, bounds untouched.
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [sheetMotion.riseDp, 0],
              }),
            },
          ],
          opacity: shellOpacity,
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
              backdrop/back/button. */}
          <View
            pointerEvents="none"
            style={[styles.grabber, { backgroundColor: theme.colors.divider }]}
          />
          {children}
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
});
