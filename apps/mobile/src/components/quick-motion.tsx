import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { useReducedMotion } from "../motion";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { Text } from "./app-text";
import { Icon } from "./icon";
import {
  elasticStretch,
  sliderFraction,
  sliderValueAt,
  statusProgress,
  stepperState,
  type AsyncStatus,
} from "./quick-motion-logic";
import { SafeLinearGradient } from "./safe-linear-gradient";

const WHITE = "#FFFFFF";
const CHECKBOX_ROLE = "checkbox" as const;
const ADJUSTABLE_ROLE = "adjustable" as const;
export const LOADING_STATUS = "loading" as const;
export const RIGHT_EDGE = "right" as const;

function useStill() {
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  return reduced || lowEnd;
}

/** Async status ring: idle dot, determinate arc segments, check/error. */
export function StatusMark({
  status,
  progress,
  label,
  size = 28,
  color: colorOverride,
  trackColor,
  decorative = false,
}: {
  status: AsyncStatus;
  progress?: number | undefined;
  label: string;
  size?: number;
  /** Ring color on filled surfaces (busy button); theme primary otherwise. */
  color?: Exclude<ColorValue, number> | undefined;
  trackColor?: Exclude<ColorValue, number> | undefined;
  /** Inside a button that already carries busy state: stay silent. */
  decorative?: boolean;
}) {
  const theme = useTheme();
  const still = useStill();
  const spin = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const previous = useRef(status);
  useEffect(() => {
    if (status !== "loading" || still) return;
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin, status, still]);
  useEffect(() => {
    if (previous.current === status) return;
    previous.current = status;
    if (still || status === "loading") return;
    pop.setValue(0.72);
    const animation = Animated.spring(pop, {
      toValue: 1,
      friction: 5,
      tension: 180,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [pop, status, still]);
  const color =
    colorOverride ??
    (status === "success"
      ? theme.colors.success
      : status === "error"
        ? theme.colors.error
        : theme.colors.primary);
  const track = trackColor ?? theme.colors.surfaceContainerHighest;
  const fraction = statusProgress(status, progress);
  return (
    <Animated.View
      {...(decorative
        ? {
            accessibilityElementsHidden: true,
            importantForAccessibility: "no-hide-descendants" as const,
          }
        : {
            accessibilityRole: "progressbar" as const,
            accessibilityLabel: label,
            accessibilityValue: { min: 0, max: 100, now: Math.round(fraction * 100) },
            accessibilityLiveRegion: "polite" as const,
          })}
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ scale: pop }],
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 3,
          borderColor: track,
          borderTopColor: color,
          borderRightColor: fraction > 0.25 ? color : track,
          borderBottomColor: fraction > 0.5 ? color : track,
          borderLeftColor: fraction > 0.75 ? color : track,
          transform: [
            {
              rotate:
                status === "loading" && !still
                  ? spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] })
                  : "0deg",
            },
          ],
        }}
      />
      {status === "success" ? <Icon name="check" size={size * 0.58} color={color} /> : null}
      {status === "error" ? <Icon name="close" size={size * 0.58} color={color} /> : null}
      {status === "idle" ? (
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      ) : null}
    </Animated.View>
  );
}

/**
 * Busy ring for a button/icon that is working (Pilot D3): the
 * house StatusMark instead of the system spinner, in a fixed
 * 22dp box so the label/icon beside it never shifts. The host
 * button carries accessibilityState.busy, so the ring itself is
 * decorative (one announcement, from the button). Still under
 * reduced motion / low-end, like every StatusMark.
 */
export function BusyRing({
  label,
  color,
  trackColor,
}: {
  label: string;
  color?: Exclude<ColorValue, number> | undefined;
  trackColor?: Exclude<ColorValue, number> | undefined;
}) {
  return (
    <View
      style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StatusMark
        status={LOADING_STATUS}
        label={label}
        size={22}
        color={color}
        trackColor={trackColor}
        decorative
      />
    </View>
  );
}

/** Compact async chip; fill only reflects caller-supplied real progress. */
export function CallChip({
  status,
  label,
  progress,
  elapsedLabel,
}: {
  status: AsyncStatus;
  label: string;
  progress?: number | undefined;
  elapsedLabel?: string | undefined;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const still = useStill();
  const fraction = statusProgress(status, progress);
  const animated = useRef(new Animated.Value(fraction)).current;
  useEffect(() => {
    const animation = still
      ? Animated.timing(animated, { toValue: fraction, duration: 120, useNativeDriver: true })
      : Animated.spring(animated, {
          toValue: fraction,
          friction: 8,
          tension: 120,
          useNativeDriver: true,
        });
    animation.start();
    return () => animation.stop();
  }, [animated, fraction, still]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={[label, elapsedLabel].filter(Boolean).join(", ")}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      accessibilityLiveRegion="polite"
      style={{
        minHeight: 40,
        alignSelf: "flex-start",
        maxWidth: "100%",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: theme.shape.full,
        overflow: "hidden",
        backgroundColor: theme.colors.surfaceContainerHighest,
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              status === "error" ? theme.colors.errorContainer : theme.colors.chipSelectedSurface,
            transformOrigin: "left center",
            transform: [{ scaleX: animated }],
          },
        ]}
      />
      <StatusMark status={status} progress={progress} label={label} size={22} />
      <Text
        style={{
          color: theme.colors.onSurface,
          fontSize: typography.label,
          fontWeight: "700",
          flexShrink: 1,
        }}
      >
        {label}
        {elapsedLabel ? ` · ${elapsedLabel}` : ""}
      </Text>
    </View>
  );
}

/** Checkbox whose fill/check spring in; label strike is caller-rendered. */
export function SpringCheck({
  checked,
  label,
  onPress,
  size = 28,
}: {
  checked: boolean;
  label: string;
  onPress?: (() => void) | undefined;
  size?: number;
}) {
  const theme = useTheme();
  const still = useStill();
  const progress = useRef(new Animated.Value(checked ? 1 : 0)).current;
  useEffect(() => {
    const animation = still
      ? Animated.timing(progress, {
          toValue: checked ? 1 : 0,
          duration: 100,
          useNativeDriver: true,
        })
      : Animated.spring(progress, {
          toValue: checked ? 1 : 0,
          friction: 6,
          tension: 190,
          useNativeDriver: true,
        });
    animation.start();
    return () => animation.stop();
  }, [checked, progress, still]);
  const visual = (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 9,
        borderWidth: 2,
        borderColor: checked ? theme.colors.success : theme.colors.outline,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: theme.colors.success,
            opacity: progress,
            transform: [
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
            ],
          },
        ]}
      />
      <Animated.View
        style={{
          opacity: progress,
          transform: [
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.12] }) },
            {
              rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ["-18deg", "0deg"] }),
            },
          ],
        }}
      >
        <Icon name="check" size={size * 0.72} color={WHITE} />
      </Animated.View>
    </View>
  );
  if (!onPress) return visual;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole={CHECKBOX_ROLE}
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
    >
      {visual}
    </Pressable>
  );
}

/** Cheap edge fade (no BlurView) for carousels/lists/island breathing room. */
export function GradualBlur({
  edge = "right",
  size = 36,
  color,
  style,
}: {
  edge?: "left" | "right" | "top" | "bottom";
  size?: number;
  color?: string | undefined;
  style?: StyleProp<ViewStyle> | undefined;
}) {
  const theme = useTheme();
  const fade = color ?? theme.colors.background;
  const horizontal = edge === "left" || edge === "right";
  return (
    <SafeLinearGradient
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      colors={edge === "left" || edge === "top" ? [fade, "transparent"] : ["transparent", fade]}
      start={{ x: 0, y: 0 }}
      end={horizontal ? { x: 1, y: 0 } : { x: 0, y: 1 }}
      style={[
        {
          position: "absolute",
          zIndex: 2,
          ...(horizontal
            ? { top: 0, bottom: 0, width: size, [edge]: 0 }
            : { left: 0, right: 0, height: size, [edge]: 0 }),
        },
        style,
      ]}
    />
  );
}

/** Touch + TalkBack-adjustable slider with elastic edge stretch. */
export function ElasticSlider({
  value,
  min,
  max,
  step,
  label,
  valueLabel,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  valueLabel: string;
  onChange: (value: number) => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const still = useStill();
  const [width, setWidth] = useState(1);
  const [dragging, setDragging] = useState(false);
  const fraction = sliderFraction(value, min, max);
  const animated = useRef(new Animated.Value(fraction)).current;
  useEffect(() => {
    const animation = still
      ? Animated.timing(animated, { toValue: fraction, duration: 100, useNativeDriver: true })
      : Animated.spring(animated, {
          toValue: fraction,
          friction: 8,
          tension: 170,
          useNativeDriver: true,
        });
    animation.start();
    return () => animation.stop();
  }, [animated, fraction, still]);
  const emitAt = useCallback(
    (x: number) => onChange(sliderValueAt(x / Math.max(1, width), min, max, step)),
    [max, min, onChange, step, width],
  );
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          setDragging(true);
          emitAt(event.nativeEvent.locationX);
        },
        onPanResponderMove: (event) => emitAt(event.nativeEvent.locationX),
        onPanResponderRelease: () => setDragging(false),
        onPanResponderTerminate: () => setDragging(false),
      }),
    // emitAt closes over current geometry/value domain.
    [emitAt],
  );
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  const stretch = elasticStretch(fraction, dragging, still);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.body,
            fontWeight: "700",
            flexShrink: 1,
          }}
        >
          {label}
        </Text>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.body,
            fontWeight: "700",
          }}
        >
          {valueLabel}
        </Text>
      </View>
      <View
        {...responder.panHandlers}
        onLayout={onLayout}
        accessible
        accessibilityRole={ADJUSTABLE_ROLE}
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: valueLabel }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "increment") {
            onChange(sliderValueAt(sliderFraction(value + step, min, max), min, max, step));
          } else if (event.nativeEvent.actionName === "decrement") {
            onChange(sliderValueAt(sliderFraction(value - step, min, max), min, max, step));
          }
        }}
        style={{ minHeight: 48, justifyContent: "center" }}
      >
        <Animated.View style={{ transform: [{ scaleX: stretch }] }}>
          <View
            style={{
              // One UI 9.0 thick slider track (token); legacy 10
              // elsewhere.
              height: theme.components.sliderTrackHeight || 10,
              borderRadius: (theme.components.sliderTrackHeight || 10) / 2,
              overflow: "hidden",
              backgroundColor: theme.colors.surfaceContainerHighest,
            }}
          >
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: theme.colors.primary,
                  transformOrigin: "left center",
                  transform: [{ scaleX: animated }],
                },
              ]}
            />
          </View>
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top:
                -(
                  (theme.components.sliderThumbSize || 28) -
                  (theme.components.sliderTrackHeight || 10)
                ) / 2,
              width: theme.components.sliderThumbSize || 28,
              height: theme.components.sliderThumbSize || 28,
              borderRadius: (theme.components.sliderThumbSize || 28) / 2,
              // Apple transient exception: only while being
              // manipulated may an in-content thumb take on glass;
              // at rest it is a standard filled thumb. The track
              // and row never become glass.
              backgroundColor:
                dragging && theme.effects.translucent
                  ? theme.dark
                    ? "rgba(255,255,255,0.82)"
                    : "rgba(255,255,255,0.92)"
                  : theme.components.sliderTrackHeight > 0
                    ? // One UI 9.0 circular white thumb on the blue fill.
                      "#FFFFFF"
                    : theme.colors.primary,
              borderWidth: theme.components.sliderTrackHeight > 0 ? 1 : 3,
              borderColor:
                dragging && theme.effects.translucent
                  ? theme.colors.specular
                  : theme.components.sliderTrackHeight > 0
                    ? theme.colors.outlineVariant
                    : theme.colors.background,
              transform: [
                {
                  translateX: animated.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, Math.max(0, width - (theme.components.sliderThumbSize || 28))],
                  }),
                },
                { scale: dragging && !still ? 1.14 : 1 },
              ],
            }}
          />
        </Animated.View>
      </View>
    </View>
  );
}

export interface StepperStep {
  id: string;
  label: string;
}

/** Compact learning-path stepper; current step is icon+text, never color-only. */
export function Stepper({
  steps,
  current,
  accessibilityLabel,
}: {
  steps: readonly StepperStep[];
  current: number;
  accessibilityLabel: string;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const still = useStill();
  const animated = useRef(new Animated.Value(current)).current;
  useEffect(() => {
    const animation = still
      ? Animated.timing(animated, { toValue: current, duration: 120, useNativeDriver: true })
      : Animated.spring(animated, {
          toValue: current,
          friction: 8,
          tension: 140,
          useNativeDriver: true,
        });
    animation.start();
    return () => animation.stop();
  }, [animated, current, still]);
  if (steps.length === 0) return null;
  const bounded = Math.min(steps.length - 1, Math.max(0, current));
  return (
    <View accessibilityLabel={accessibilityLabel} style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {steps.map((step, index) => {
          const state = stepperState(index, bounded);
          return (
            <View
              key={step.id}
              style={{
                flex: index === steps.length - 1 ? 0 : 1,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <Animated.View
                style={{
                  width: state === "current" ? 34 : 28,
                  height: state === "current" ? 34 : 28,
                  borderRadius: 17,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor:
                    state === "done"
                      ? theme.colors.success
                      : state === "current"
                        ? theme.colors.primary
                        : theme.colors.surfaceContainerHighest,
                  borderWidth: state === "current" ? 3 : 1,
                  borderColor:
                    state === "current"
                      ? theme.colors.chipSelectedSurface
                      : theme.colors.outlineVariant,
                  transform: [
                    {
                      scale: animated.interpolate({
                        inputRange: [index - 1, index, index + 1],
                        outputRange: [1, still ? 1 : 1.08, 1],
                        extrapolate: "clamp",
                      }),
                    },
                  ],
                }}
              >
                {state === "done" ? (
                  <Icon name="check" size={17} color={WHITE} />
                ) : (
                  <Text
                    style={{
                      color: state === "current" ? "#FFFFFF" : theme.colors.onSurfaceMuted,
                      fontWeight: "800",
                      fontSize: 13,
                    }}
                  >
                    {index + 1}
                  </Text>
                )}
              </Animated.View>
              {index < steps.length - 1 ? (
                <View
                  style={{
                    flex: 1,
                    height: 4,
                    marginHorizontal: 5,
                    borderRadius: 2,
                    overflow: "hidden",
                    backgroundColor: theme.colors.surfaceContainerHighest,
                  }}
                >
                  <Animated.View
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        backgroundColor: theme.colors.success,
                        transformOrigin: "left center",
                        transform: [
                          {
                            scaleX: animated.interpolate({
                              inputRange: [index, index + 1],
                              outputRange: [0, 1],
                              extrapolate: "clamp",
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={{
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.label,
          fontWeight: "700",
        }}
      >
        {[[bounded + 1, steps.length].join("/"), steps[bounded]!.label].join(" · ")}
      </Text>
    </View>
  );
}
