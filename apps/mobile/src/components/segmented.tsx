import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { usePressMotion, useReducedMotion } from "../motion";
import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { resolveTextFont } from "./app-text-logic";
import {
  checkSlotWidth,
  FADE_THROUGH_RANGES,
  nearestSegmentIndex,
  resolveSegmentedMotion,
  segmentAmountRanges,
  thumbCrossfadeRanges,
} from "./chip-motion-logic";
import { Chip } from "./chip";
import { dedupeOptionsByValue } from "./option-dedupe";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

interface SegmentedProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}

/**
 * Horizontally scrollable single-choice control. Material 3 renders
 * the authentic segmented button: one outlined full-radius container
 * with dividers, selected segment in secondaryContainer with a check
 * icon. Other themes use free chips (glass chips in Liquid Glass,
 * filled pills in One UI/goStudy, flat outlined in minimalist) —
 * those inherit the chip selection continuity directly.
 *
 * Pilot B3 (Material): ONE fractional position value drives the
 * thumb (x/width) and every segment's content — check slot width
 * 0 -> 26dp, check/icon crossfade, text color and 500 -> 700
 * weight fade-through are all pure functions of thumb position,
 * so content can never arrive before the thumb. Segment widths
 * are measured once with the check slot at final width (and the
 * bold label) and then frozen, so the thumb target never moves
 * while the slot opens. The thumb is born settled on the
 * selected segment (position starts at its index; it only paints
 * once layouts exist, already in place — no flight from x=0).
 * Retargeting mid-slide continues from the current position, no
 * queue. Low-end: thumb + content together in 140ms timing.
 * Reduced motion: 80ms crossfade, thumb fades in place instead
 * of sliding, final slot width immediately.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: SegmentedProps<T>) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const { fontScale } = useWindowDimensions();
  // Duplicate values collided on key={option.value} (device console
  // error 2026-12-24); first occurrence wins, as in ChipRow.
  const uniqueOptions = dedupeOptionsByValue(options);
  const foundIndex = uniqueOptions.findIndex((option) => option.value === value);
  const selectedFound = foundIndex >= 0;
  const selectedIndex = Math.max(0, foundIndex);
  const oneUi = theme.components.segmentedStyle === "one-ui";
  const motion = resolveSegmentedMotion({
    reducedMotion: reduced,
    lowEnd,
    voice: oneUi ? "one-ui" : "material",
  });
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // The single fractional position, born settled on the selected
  // segment. Only a real selection change animates it.
  const position = useRef(new Animated.Value(selectedIndex)).current;
  const lastIndex = useRef(selectedIndex);
  const [fromIndex, setFromIndex] = useState(selectedIndex);
  const [nearest, setNearest] = useState(selectedFound ? selectedIndex : -1);
  const nearestRef = useRef(selectedFound ? selectedIndex : -1);
  const countRef = useRef(uniqueOptions.length);
  countRef.current = uniqueOptions.length;
  useEffect(() => {
    const id = position.addListener(({ value: current }) => {
      const next = nearestSegmentIndex(current, countRef.current);
      if (next !== nearestRef.current) {
        nearestRef.current = next;
        setNearest(next);
      }
    });
    return () => position.removeListener(id);
  }, [position]);
  useEffect(() => {
    if (!selectedFound) {
      nearestRef.current = -1;
      setNearest(-1);
      return undefined;
    }
    if (lastIndex.current === selectedIndex) return undefined;
    setFromIndex(lastIndex.current);
    lastIndex.current = selectedIndex;
    const current = motionRef.current;
    const currentTheme = themeRef.current;
    // Interruptible retarget from wherever the thumb currently is.
    const animation =
      current.kind === "spring"
        ? Animated.spring(position, {
            toValue: selectedIndex,
            ...currentTheme.motion.scheme.spatialFast,
            useNativeDriver: false,
          })
        : Animated.timing(position, {
            toValue: selectedIndex,
            duration: current.durationMs,
            easing: Easing.bezier(
              currentTheme.motion.curve[current.curve][0],
              currentTheme.motion.curve[current.curve][1],
              currentTheme.motion.curve[current.curve][2],
              currentTheme.motion.curve[current.curve][3],
            ),
            useNativeDriver: false,
          });
    animation.start();
    return () => animation.stop();
  }, [selectedFound, selectedIndex, position]);

  // Layouts + frozen final widths. Segments first measure with
  // the check slot at full width and the bold label (the final
  // selected geometry); once every segment has measured, widths
  // freeze and the slot animates inside the fixed segment, so
  // onLayout never chases a moving thumb target. A new option
  // set / label / font scale re-measures.
  const measureSignature = `${fontScale}|${uniqueOptions
    .map((option) => `${option.value}:${option.label}:${option.icon ?? ""}`)
    .join("|")}`;
  const [layoutState, setLayoutState] = useState<{
    signature: string;
    layouts: Record<string, { x: number; width: number }>;
  }>({ signature: measureSignature, layouts: {} });
  const layouts = layoutState.signature === measureSignature ? layoutState.layouts : {};
  const measured =
    uniqueOptions.length > 0 &&
    uniqueOptions.every((option) => layouts[option.value] !== undefined);
  const recordLayout = (optionValue: string, x: number, width: number) => {
    setLayoutState((current) => {
      const base = current.signature === measureSignature ? current.layouts : {};
      if (base[optionValue]?.x === x && base[optionValue]?.width === width) return current;
      return {
        signature: measureSignature,
        layouts: { ...base, [optionValue]: { x, width } },
      };
    });
  };

  const styles = StyleSheet.create({
    // Transparent over the ambient glass background; explicit theme
    // background elsewhere so no default-white layer shows under chips.
    scroll: {
      backgroundColor: theme.effects.translucent ? "transparent" : theme.colors.background,
    },
    row: { flexDirection: "row", gap: theme.spacing.sm, paddingVertical: theme.spacing.xs },
    // Chips variant: the inner radiogroup row carries the gap;
    // the scroll container must not double the vertical padding.
    segmentedRow: { flexDirection: "row", paddingVertical: theme.spacing.xs },
    segmented: oneUi
      ? {
          // Samsung segmented: grouped neutral track, the sliding
          // capsule inset by the track padding, no outline.
          flexDirection: "row",
          borderWidth: 0,
          backgroundColor: theme.colors.surfaceVariant,
          borderRadius: theme.shape.full,
          overflow: "hidden",
        }
      : {
          flexDirection: "row",
          borderWidth: 1,
          borderColor: theme.colors.outline,
          borderRadius: theme.shape.full,
          overflow: "hidden",
        },
  });
  if (theme.components.segmentedStyle === "segmented" || oneUi) {
    const clamp = { extrapolate: "clamp" as const };
    const indices = uniqueOptions.map((_, index) => index);
    const thumbStyle = (index: number) => {
      const layout = layouts[uniqueOptions[index]?.value ?? ""];
      return {
        position: "absolute" as const,
        top: oneUi ? 4 : 0,
        bottom: oneUi ? 4 : 0,
        left: (layout?.x ?? 0) + (oneUi ? 2 : 0),
        width: Math.max(0, (layout?.width ?? 0) - (oneUi ? 4 : 0)),
        borderRadius: oneUi ? theme.shape.full : 0,
        backgroundColor: oneUi ? theme.colors.islandSelected : theme.colors.secondaryContainer,
      };
    };
    let thumbs: ReactNode = null;
    if (measured && selectedFound && uniqueOptions.length > 0) {
      if (motion.thumbCrossfade) {
        // Reduced motion: old thumb fades out in place, new fades
        // in; neither slides. Content crossfades on the same value.
        const ranges = thumbCrossfadeRanges(fromIndex, selectedIndex);
        thumbs = (
          <>
            {fromIndex !== selectedIndex ? (
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  ...thumbStyle(fromIndex),
                  opacity: position.interpolate({ ...ranges.fromOpacity, ...clamp }),
                }}
              />
            ) : null}
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                ...thumbStyle(selectedIndex),
                opacity: position.interpolate({ ...ranges.toOpacity, ...clamp }),
              }}
            />
          </>
        );
      } else {
        // Thumb geometry is the same position value the segment
        // content reads: one progress, no desync possible.
        const left =
          uniqueOptions.length === 1
            ? (layouts[uniqueOptions[0]?.value ?? ""]?.x ?? 0) + (oneUi ? 2 : 0)
            : position.interpolate({
                inputRange: indices,
                outputRange: uniqueOptions.map(
                  (option) => (layouts[option.value]?.x ?? 0) + (oneUi ? 2 : 0),
                ),
                ...clamp,
              });
        const width =
          uniqueOptions.length === 1
            ? Math.max(0, (layouts[uniqueOptions[0]?.value ?? ""]?.width ?? 0) - (oneUi ? 4 : 0))
            : position.interpolate({
                inputRange: indices,
                outputRange: uniqueOptions.map((option) =>
                  Math.max(0, (layouts[option.value]?.width ?? 0) - (oneUi ? 4 : 0)),
                ),
                ...clamp,
              });
        thumbs = (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: oneUi ? 4 : 0,
              bottom: oneUi ? 4 : 0,
              left,
              width,
              borderRadius: oneUi ? theme.shape.full : 0,
              backgroundColor: oneUi
                ? theme.colors.islandSelected
                : theme.colors.secondaryContainer,
              transform: [{ scaleX: lowEnd || oneUi ? 1 : 1.015 }],
            }}
          />
        );
      }
    }
    return (
      <ScrollView
        style={styles.scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.segmentedRow}
        accessibilityLabel={accessibilityLabel}
      >
        <View style={styles.segmented} accessibilityRole="radiogroup">
          {thumbs}
          {uniqueOptions.map((option, index) => (
            <Segment
              key={option.value}
              option={option}
              index={index}
              selected={option.value === value}
              nearest={nearest === index}
              first={index === 0}
              position={position}
              measuring={!measured}
              frozenWidth={measured ? layouts[option.value]?.width : undefined}
              reduced={reduced}
              lowEnd={lowEnd}
              oneUi={oneUi}
              onPress={() => onChange(option.value)}
              onLayout={(x, width) => recordLayout(option.value, x, width)}
            />
          ))}
        </View>
      </ScrollView>
    );
  }
  return (
    <ScrollView
      style={styles.scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.row} accessibilityRole="radiogroup">
        {uniqueOptions.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            icon={option.icon}
            selected={option.value === value}
            accessibilityRole="radio"
            onPress={() => onChange(option.value)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function Segment<T extends string>({
  option,
  index,
  selected,
  nearest,
  first,
  position,
  measuring,
  frozenWidth,
  reduced,
  lowEnd,
  oneUi,
  onPress,
  onLayout,
}: {
  option: SegmentOption<T>;
  index: number;
  selected: boolean;
  /** Thumb is closer to this segment than any other (weight swap). */
  nearest: boolean;
  first: boolean;
  position: Animated.Value;
  /** First layout pass: slot at final width + bold label. */
  measuring: boolean;
  frozenWidth: number | undefined;
  reduced: boolean;
  lowEnd: boolean;
  /** Samsung segmented: neutral capsule, no check slot. */
  oneUi: boolean;
  onPress: () => void;
  onLayout: (x: number, width: number) => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const area = useAreaSurface();
  const press = usePressMotion({ haptic: "selection" });
  const [pressed, setPressed] = useState(false);
  const clamp = { extrapolate: "clamp" as const };
  const slotFull = checkSlotWidth(18);
  const fgUnselected = oneUi
    ? theme.colors.onSurfaceMuted
    : area
      ? area.onContainer
      : theme.colors.onSurface;
  const fgSelected = oneUi ? theme.colors.onIslandSelected : theme.colors.onSecondaryContainer;
  // Dynamic PlatformColor stops cannot interpolate on the JS
  // driver; they swap when the thumb passes the midpoint, under
  // the fade-through dip, with the 500 -> 700 weight.
  const dynamicTextColor = typeof fgUnselected !== "string" || typeof fgSelected !== "string";
  const amountRanges = segmentAmountRanges(index, 1);
  const checkOpacity = oneUi ? 0 : position.interpolate({ ...amountRanges, ...clamp });
  const iconOpacity = oneUi
    ? 1
    : position.interpolate({
        inputRange: amountRanges.inputRange,
        outputRange: [1, 0, 1],
        ...clamp,
      });
  const checkScale =
    reduced || lowEnd
      ? 1
      : position.interpolate({
          inputRange: amountRanges.inputRange,
          outputRange: [0.8, 1, 0.8],
          ...clamp,
        });
  // Slot width is the segment amount at final width. Reduced
  // motion takes the final width immediately (crossfade only);
  // measuring holds every slot at final width for the freeze.
  const slotWidth = oneUi
    ? option.icon
      ? slotFull
      : 0
    : measuring
      ? slotFull
      : option.icon
        ? slotFull
        : reduced
          ? selected
            ? slotFull
            : 0
          : position.interpolate({ ...segmentAmountRanges(index, slotFull), ...clamp });
  const slotMarginRight = oneUi
    ? option.icon
      ? -theme.spacing.xs
      : 0
    : measuring || option.icon || reduced
      ? selected || measuring || option.icon
        ? -theme.spacing.xs
        : 0
      : position.interpolate({
          inputRange: amountRanges.inputRange,
          outputRange: [0, -theme.spacing.xs, 0],
          ...clamp,
        });
  const weight = measuring || nearest ? "700" : "500";
  const textColor = dynamicTextColor
    ? nearest
      ? fgSelected
      : fgUnselected
    : position.interpolate({
        inputRange: amountRanges.inputRange,
        outputRange: [fgUnselected, fgSelected, fgUnselected],
        ...clamp,
      });
  // Fade-through dip as a function of amount: entering and
  // leaving segments both dip at amount 0.5, where weight swaps.
  const textOpacity = position.interpolate({
    inputRange: [index - 1, index - 0.5, index, index + 0.5, index + 1],
    outputRange: [
      FADE_THROUGH_RANGES.outputRange[0] ?? 1,
      FADE_THROUGH_RANGES.outputRange[1] ?? 0.65,
      FADE_THROUGH_RANGES.outputRange[2] ?? 1,
      FADE_THROUGH_RANGES.outputRange[1] ?? 0.65,
      FADE_THROUGH_RANGES.outputRange[0] ?? 1,
    ],
    ...clamp,
  });
  const resolvedFont = resolveTextFont(theme.typography.fontFamily, undefined, weight);
  const glyphColor = nearest ? fgSelected : fgUnselected;
  const styles = StyleSheet.create({
    segment: {
      // MD3 segmented button container height 40dp; Samsung
      // capsule segment 44dp inside the padded track. The 48dp
      // touch target is restored with hitSlop on the Pressable.
      minHeight: oneUi ? 52 : 40,
      width: frozenWidth,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.xs,
      backgroundColor: "transparent",
      borderLeftWidth: first || oneUi ? 0 : 1,
      borderLeftColor: theme.colors.outline,
    },
    stateLayer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: theme.colors.statePressed,
    },
    label: {
      fontSize: typography.label,
      fontWeight: weight,
      letterSpacing: typography.letterSpacingLabel,
    },
  });
  return (
    <Pressable
      hitSlop={{ top: oneUi ? 0 : 4, bottom: oneUi ? 0 : 4 }}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      onPressIn={() => {
        setPressed(true);
        press.handlers.onPressIn();
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
      }}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={option.label}
      accessibilityState={{ selected, checked: selected }}
      onLayout={(event) => onLayout(event.nativeEvent.layout.x, event.nativeEvent.layout.width)}
    >
      <View style={styles.segment}>
        {pressed && !theme.components.expressive ? (
          <View style={styles.stateLayer} pointerEvents="none" />
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={{
            width: slotWidth,
            height: 18,
            marginRight: slotMarginRight,
            flexShrink: 0,
            position: "relative",
            overflow: reduced || lowEnd ? "visible" : "hidden",
          }}
        >
          {option.icon ? (
            <Animated.View
              style={{ position: "absolute", left: 0, top: 0, opacity: iconOpacity }}
              pointerEvents="none"
            >
              <Icon name={option.icon} size={18} color={glyphColor} />
            </Animated.View>
          ) : null}
          <Animated.View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              opacity: checkOpacity,
              transform: [{ scale: checkScale }],
            }}
            pointerEvents="none"
          >
            <Icon name="check" size={18} color={glyphColor} />
          </Animated.View>
        </Animated.View>
        <Animated.Text
          style={[
            styles.label,
            {
              color: textColor,
              opacity: measuring ? 1 : textOpacity,
              fontFamily: resolvedFont.fontFamily,
              ...(resolvedFont.fontWeight !== undefined
                ? { fontWeight: resolvedFont.fontWeight }
                : null),
            },
          ]}
        >
          {option.label}
        </Animated.Text>
      </View>
    </Pressable>
  );
}
