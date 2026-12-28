/**
 * Notice + NoticeSlot (Pilot D3): inline feedback that only
 * animates when the student's action caused it.
 *
 * - origin="static" (hint, empty state, review entry): born
 *   settled, no fade, no haptic, no live announcement; still in
 *   the reading order with icon + text (never color alone).
 * - origin="action" (saved, validation failed, network failed,
 *   hint revealed): theme-voiced entrance, one polite
 *   announcement, haptic by tone, retry touchable from frame
 *   zero. No auto-dismiss, no toast, no glass — a notice is
 *   neutral content in the flow, never the floating layer.
 * - Layout: inside a NoticeSlot the geometry is already
 *   reserved and the result swaps in place; outside, the height
 *   opens 0 -> measured with the fade so what is below slides
 *   instead of jumping. Height is the one JS-driver animation
 *   here, so reduced motion and low-end skip it (dry height +
 *   fade on top) — the slot is their main path.
 */
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Easing,
  PixelRatio,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";

import { useHaptics, usePressMotion, useReducedMotion } from "../../motion";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { Icon, type IconName } from "../icon";
import { ICON_SIZES, registryIcon } from "../icon-registry";
import { InlineLoading } from "../skeleton";
import { typeRoles } from "../ui-rhythm";
import {
  NOTICE_EXIT_MS,
  noticeSlotMinHeight,
  resolveNoticeMotion,
  resolveNoticeOrigin,
  type NoticeEmphasis,
  type NoticeOrigin,
  type NoticeTone,
} from "./notice-logic";

export type { NoticeEmphasis, NoticeOrigin, NoticeTone };

/** True inside a NoticeSlot: geometry reserved, swap in place. */
const NoticeSlotContext = createContext(false);
/** True for the copy a slot is fading out: settled and silent. */
const NoticeExitingContext = createContext(false);

export interface NoticeProps {
  tone: NoticeTone;
  icon: IconName;
  text: string;
  /**
   * "static" = born with the screen (settled, silent);
   * "action" = surfaced because of a tap/async result (entrance,
   * haptic, one polite announcement). Defaults: primary caption
   * static, banner action — override where that guesses wrong.
   */
  origin?: NoticeOrigin | undefined;
  /** Pilot A answer choreography (correct 150+60, wrong seal). */
  feedbackSignal?: "correct" | "wrong" | null | undefined;
  /**
   * Informational notices demote to a caption line (icon + muted
   * text, no container) so banners mean feedback. Defaults to
   * "caption" for tone="primary", "banner" otherwise.
   */
  emphasis?: NoticeEmphasis | undefined;
  /** Inline recovery action (e.g. retry) — never a native Alert. */
  actionLabel?: string | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
  testID?: string | undefined;
}

interface NoticeContent {
  tone: NoticeTone;
  icon: IconName;
  text: string;
  caption: boolean;
  actionLabel?: string | undefined;
}

function bezier(curve: readonly [number, number, number, number]) {
  return Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
}

export function Notice(props: NoticeProps) {
  const { tone, icon, text, feedbackSignal, emphasis, actionLabel, onAction, testID } = props;
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const inSlot = useContext(NoticeSlotContext);
  const isExitingCopy = useContext(NoticeExitingContext);
  const haptics = useHaptics();
  const press = usePressMotion({ haptic: "selection" });

  const caption = (emphasis ?? (tone === "primary" ? "caption" : "banner")) === "caption";
  const origin = isExitingCopy
    ? "static"
    : resolveNoticeOrigin({ tone, emphasis, origin: props.origin });
  const decision = resolveNoticeMotion(theme.motion, theme.id, {
    tone,
    origin,
    reducedMotion,
    lowEnd,
    followsGesture: feedbackSignal ?? null,
    inSlot,
  });

  const signature = [origin, tone, text, actionLabel ?? "", feedbackSignal ?? ""].join("|");
  const opacity = useRef(new Animated.Value(decision.animate ? decision.fromOpacity : 1)).current;
  const translateY = useRef(new Animated.Value(decision.riseDp)).current;
  const heightAnim = useRef(new Animated.Value(0)).current;
  const exitOpacity = useRef(new Animated.Value(1)).current;
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [heightSettled, setHeightSettled] = useState(!decision.animateHeight);
  const [exiting, setExiting] = useState<NoticeContent | null>(null);
  const previous = useRef<{ signature: string; content: NoticeContent } | null>(null);
  const announcedFor = useRef<string | null>(null);
  const measuredFor = useRef<string | null>(null);
  const contentRef = useRef<{
    measure: (callback: (x: number, y: number, width: number, height: number) => void) => void;
  } | null>(null);

  // Tone/text swap in the same point: keep the old copy as a
  // silent overlay fading out over the new entrance (crossfade),
  // instead of a dry unmount/remount.
  if (previous.current && previous.current.signature !== signature) {
    const old = previous.current.content;
    previous.current = { signature, content: { tone, icon, text, caption, actionLabel } };
    if (origin === "action" && exiting?.text !== old.text) {
      // Render-phase state adjustment (React pattern): schedule
      // the overlay without an extra effect round-trip.
      setExiting(old);
      setHeightSettled(!decision.animateHeight);
      setMeasuredHeight(null);
      measuredFor.current = null;
    }
  } else if (!previous.current) {
    previous.current = { signature, content: { tone, icon, text, caption, actionLabel } };
  }

  useEffect(() => {
    if (!exiting) return;
    exitOpacity.setValue(1);
    const fade = Animated.timing(exitOpacity, {
      toValue: 0,
      duration: reducedMotion ? 80 : NOTICE_EXIT_MS,
      easing: bezier(theme.motion.curve.accelerate),
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) setExiting(null);
    });
    return () => fade.stop();
    // Exit runs once per swapped-out copy.
  }, [exiting]);

  // Measure once per text (swap included, even at the same
  // height, where onLayout alone might not fire again).
  useEffect(() => {
    contentRef.current?.measure((_x, _y, _width, height) => {
      if (height > 0) {
        measuredFor.current = signature;
        setMeasuredHeight(Math.ceil(height));
      }
    });
  }, [signature]);

  const onContentLayout = (event: LayoutChangeEvent) => {
    const height = Math.ceil(event.nativeEvent.layout.height);
    if (height <= 0) return;
    if (measuredFor.current === signature && measuredHeight === height) return;
    measuredFor.current = signature;
    setMeasuredHeight(height);
  };

  useEffect(() => {
    if (!decision.animate) {
      opacity.setValue(1);
      translateY.setValue(0);
      setHeightSettled(true);
      return;
    }
    // Height opening waits for the one measurement of this text;
    // fade/rise start together with it so below slides as one.
    if (decision.animateHeight && measuredHeight === null) return;
    // A later re-measure (rotation, font scale) only syncs the
    // height; the entrance never replays for the same surfacing.
    if (announcedFor.current === signature) {
      if (measuredHeight !== null) heightAnim.setValue(measuredHeight);
      return;
    }
    if (announcedFor.current !== signature) {
      announcedFor.current = signature;
      if (decision.haptic) haptics(decision.haptic);
    }
    opacity.setValue(decision.fromOpacity);
    translateY.setValue(decision.riseDp);
    const animations: Animated.CompositeAnimation[] = [];
    if (decision.spring) {
      animations.push(
        Animated.spring(opacity, {
          toValue: 1,
          ...decision.spring,
          useNativeDriver: true,
        }),
      );
      if (decision.riseDp > 0 && decision.riseSpring) {
        animations.push(
          Animated.spring(translateY, {
            toValue: 0,
            ...decision.riseSpring,
            useNativeDriver: true,
          }),
        );
      }
    } else {
      const duration = decision.durationMs ?? 0;
      animations.push(
        Animated.timing(opacity, {
          toValue: 1,
          duration,
          delay: decision.delayMs,
          easing: bezier(decision.curve),
          useNativeDriver: true,
        }),
      );
      if (decision.riseDp > 0) {
        animations.push(
          Animated.timing(translateY, {
            toValue: 0,
            duration,
            delay: decision.delayMs,
            easing: bezier(decision.curve),
            useNativeDriver: true,
          }),
        );
      }
    }
    if (decision.animateHeight && measuredHeight !== null) {
      // First surfacing opens from 0; a swap animates from the
      // height the previous copy occupied to the new measure.
      const from = exiting ? heightAnim : null;
      if (!from) heightAnim.setValue(0);
      animations.push(
        Animated.timing(heightAnim, {
          toValue: measuredHeight,
          duration: decision.durationMs ?? 200,
          delay: decision.delayMs,
          easing: bezier(decision.curve),
          useNativeDriver: false,
        }),
      );
    }
    const entrance = Animated.parallel(animations);
    entrance.start(({ finished }) => {
      if (finished) setHeightSettled(true);
    });
    return () => entrance.stop();
    // Decision is re-derived per render; the surfacing identity
    // (signature + its one measurement) is what replays it.
  }, [signature, measuredHeight]);

  const palette = {
    primary: { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
    success: { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    warning: { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer },
  }[tone];

  const renderContent = (content: NoticeContent, interactive: boolean) => {
    const contentPalette = {
      primary: { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
      success: { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
      warning: { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
      error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer },
    }[content.tone];
    return (
      <View
        style={
          content.caption
            ? {
                flexDirection: "row" as const,
                alignItems: "center" as const,
                gap: theme.spacing.xs,
                paddingVertical: theme.spacing.xs,
              }
            : {
                flexDirection: "row" as const,
                alignItems: "center" as const,
                gap: theme.spacing.sm,
                backgroundColor: contentPalette.bg,
                borderRadius: theme.shape.large,
                padding: theme.spacing.md,
              }
        }
      >
        <Icon
          name={content.icon}
          size={content.caption ? ICON_SIZES.meta : ICON_SIZES.feature}
          color={content.caption ? theme.colors.onSurfaceMuted : contentPalette.fg}
        />
        <Text
          style={
            content.caption
              ? {
                  flex: 1,
                  flexShrink: 1,
                  minWidth: 0,
                  color: theme.colors.onSurfaceMuted,
                  ...typeRoles(typography).meta,
                }
              : {
                  flex: 1,
                  flexShrink: 1,
                  minWidth: 0,
                  color: contentPalette.fg,
                  fontSize: typography.body,
                  lineHeight: typography.body * typography.lineHeightMultiplier,
                  fontWeight: "600" as const,
                }
          }
        >
          {content.text}
        </Text>
        {interactive && actionLabel && onAction ? (
          <Pressable
            {...press.handlers}
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            style={{
              minHeight: 48,
              minWidth: 48,
              flexDirection: "row" as const,
              alignItems: "center" as const,
              justifyContent: "center" as const,
            }}
          >
            <Animated.View
              style={[
                {
                  minHeight: 48,
                  minWidth: 48,
                  flexDirection: "row" as const,
                  alignItems: "center" as const,
                  gap: theme.spacing.xs,
                  paddingHorizontal: theme.spacing.sm,
                },
                press.style,
              ]}
            >
              <Icon
                name={registryIcon("retry")}
                size={ICON_SIZES.meta}
                color={caption ? theme.colors.primary : palette.fg}
              />
              <Text
                style={{
                  color: caption ? theme.colors.primary : palette.fg,
                  fontSize: typography.label,
                  lineHeight: typography.label * typography.lineHeightMultiplier,
                  fontWeight: "800" as const,
                }}
              >
                {actionLabel}
              </Text>
            </Animated.View>
          </Pressable>
        ) : null}
        {!content.caption &&
        (content.tone === "error" || (feedbackSignal === "wrong" && content.tone === "warning")) ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: theme.shape.large,
              borderWidth: 2,
              borderColor: theme.colors.warning,
            }}
          />
        ) : null}
      </View>
    );
  };

  const opening = decision.animateHeight && !heightSettled;
  return (
    // Split nodes: the outer view carries the JS-driven animated
    // height, the inner the native-driven opacity/translateY.
    // Mixing them on one node makes the native animated module
    // reject `height`.
    <Animated.View
      testID={testID}
      accessibilityLiveRegion={decision.liveRegion}
      style={opening ? { height: heightAnim, overflow: "hidden" as const } : undefined}
    >
      <Animated.View style={{ opacity, transform: [{ translateY }] }}>
        <View
          ref={(node) => {
            contentRef.current = node as unknown as typeof contentRef.current;
          }}
          onLayout={onContentLayout}
        >
          {renderContent({ tone, icon, text, caption, actionLabel }, true)}
        </View>
      </Animated.View>
      {exiting ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, { opacity: exitOpacity }]}
        >
          {renderContent(exiting, false)}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

interface NoticeSlotProps {
  /** Result notice (or null). Swaps in place, never pushes below. */
  children?: ReactNode;
  /** Waiting for the result: static skeleton bars + label. */
  loading?: boolean;
  loadingLabel?: string | undefined;
  /** Idle content hosted instead of a blank reserved area. */
  idle?: ReactNode;
  /**
   * True (default): geometry reserved up front, idle hosts help
   * text. False: no permanent blank — the slot opens smoothly
   * when a result/loading surfaces, crossfades swaps, and
   * collapses after the exit fade when the state clears.
   */
  reserved?: boolean;
  emphasis?: NoticeEmphasis;
  testID?: string | undefined;
}

function slotChildSignature(children: ReactNode): string | null {
  if (Array.isArray(children)) {
    const parts = children.map((child) => slotChildSignature(child)).filter(Boolean);
    return parts.length > 0 ? parts.join("||") : null;
  }
  if (!isValidElement(children)) return children ? "node" : null;
  const element = children as ReactElement<Record<string, unknown>>;
  const props = element.props;
  const parts = [element.key ?? "", props.tone ?? "", props.text ?? "", props.origin ?? ""];
  return parts.join("|");
}

/**
 * Reserved feedback slot (Pilot D3): where there is a wait or a
 * message/error pair, the geometry is reserved up front (real
 * one-line height from live tokens, scaled by the OS font
 * scale), the wait shows static skeleton bars after 250ms, and
 * the result swaps in place — content below does not move 1dp.
 * Clearing fades the old copy out over 120ms inside the slot;
 * swapping tone/text crossfades the same way. No auto-dismiss:
 * the slot never hides a result on a timer.
 */
export function NoticeSlot({
  children,
  loading = false,
  loadingLabel,
  idle,
  reserved = true,
  emphasis = "banner",
  testID,
}: NoticeSlotProps) {
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const theme = useTheme();
  const typography = useTypography();
  const { t } = useTranslation();
  const minHeight = noticeSlotMinHeight({
    emphasis,
    spacingMd: theme.spacing.md,
    spacingXs: theme.spacing.xs,
    bodyLineHeight: typography.body * typography.lineHeightMultiplier,
    metaLineHeight: typeRoles(typography).meta.lineHeight,
    fontScale: PixelRatio.getFontScale(),
  });

  const signature = loading ? "loading" : slotChildSignature(children);
  const [exiting, setExiting] = useState<{ signature: string; node: ReactNode } | null>(null);
  const previous = useRef<{ signature: string | null; node: ReactNode }>({
    signature: null,
    node: null,
  });
  const exitOpacity = useRef(new Animated.Value(1)).current;
  const heightAnim = useRef(new Animated.Value(0)).current;
  const [contentHeight, setContentHeight] = useState(0);
  const firstMeasure = useRef(signature !== null);

  if (previous.current.signature !== signature) {
    const old = previous.current;
    previous.current = { signature, node: loading ? null : children };
    if (old.node && old.signature !== null && old.signature !== "loading") {
      setExiting({ signature: old.signature, node: old.node });
    }
  } else if (!loading) {
    previous.current.node = children;
  }

  useEffect(() => {
    if (!exiting) return;
    exitOpacity.setValue(1);
    const fade = Animated.timing(exitOpacity, {
      toValue: 0,
      duration: reducedMotion ? 80 : NOTICE_EXIT_MS,
      easing: bezier(theme.motion.curve.accelerate),
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (!finished) return;
      if (reserved || signature) {
        setExiting(null);
        return;
      }
      // Cleared with nothing replacing it: collapse the slot in
      // the same gesture, never a dry height jump.
      if (reducedMotion || lowEnd) {
        heightAnim.setValue(0);
        setExiting(null);
        return;
      }
      Animated.timing(heightAnim, {
        toValue: 0,
        duration: reducedMotion ? 80 : NOTICE_EXIT_MS,
        easing: bezier(theme.motion.curve.accelerate),
        useNativeDriver: false,
      }).start(({ finished: collapsed }) => {
        if (collapsed) setExiting(null);
      });
    });
    return () => fade.stop();
  }, [exiting]);

  // Non-reserved opening: height 0 -> measured with the child's
  // fade; swaps retarget to the new measure. First measure (a
  // notice born with the screen) settles instantly, no opening.
  useEffect(() => {
    if (reserved || !signature || contentHeight <= 0) return;
    if (firstMeasure.current || reducedMotion || lowEnd) {
      firstMeasure.current = false;
      heightAnim.setValue(contentHeight);
      return;
    }
    const opening = Animated.timing(heightAnim, {
      toValue: contentHeight,
      duration: theme.motion.intent.selection.durationMs,
      easing: bezier(theme.motion.curve.decelerate),
      useNativeDriver: false,
    });
    opening.start();
    return () => opening.stop();
  }, [reserved, signature, contentHeight]);

  const mainContent = loading ? (
    <InlineLoading label={loadingLabel ?? t("ui.loading")} />
  ) : children ? (
    children
  ) : exiting ? null : (
    (idle ?? null)
  );
  return (
    <NoticeSlotContext.Provider value>
      <Animated.View
        testID={testID}
        style={
          reserved
            ? { minHeight, justifyContent: "center" as const }
            : { height: heightAnim, overflow: "hidden" as const, justifyContent: "center" as const }
        }
      >
        <View
          onLayout={(event) => {
            const height = Math.ceil(event.nativeEvent.layout.height);
            if (height > 0 && height !== contentHeight) setContentHeight(height);
          }}
        >
          {mainContent}
        </View>
        {exiting ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, { opacity: exitOpacity, justifyContent: "center" }]}
          >
            <NoticeExitingContext.Provider value>{exiting.node}</NoticeExitingContext.Provider>
          </Animated.View>
        ) : null}
      </Animated.View>
    </NoticeSlotContext.Provider>
  );
}
