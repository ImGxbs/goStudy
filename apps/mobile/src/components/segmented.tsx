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

import type { CubicBezier, SpringTokens } from "@study-platform/theme";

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
import {
  materialPressWidthFactors,
  resolveMaterialSignature,
  type MaterialSignatureSpec,
} from "./material-signature-logic";
import { dedupeOptionsByValue } from "./option-dedupe";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";

const MATERIAL_SEGMENTED_THUMB_TEST_ID = "material-segmented-thumb";
const MATERIAL_SEGMENT_PRESSED_TEST_ID = "material-segment-pressed";
const MATERIAL_SEGMENT_NEIGHBOR_TEST_ID = "material-segment-neighbor";
const MATERIAL_SEGMENT_PRESS_LAYER_TEST_ID = "material-segment-press-layer";

/**
 * Whole Material press voice frozen at press-in (R2): the
 * resolved spec (expand, neighbour floor, height, radius,
 * ripple, press-in window) plus the release mode and the
 * curve/spring it animates with. A low-end flip mid-press
 * changes none of it; the next press freezes the new voice.
 */
interface FrozenMaterialPress {
  spec: MaterialSignatureSpec;
  lowEnd: boolean;
  curve: CubicBezier;
  spatialDefault: SpringTokens;
}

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
  // Material signature scene 3 (expressive press): connected
  // button group — the pressed segment expands x1.30, morphs
  // its shape (radius halves, height x0.93, tonal ripple) and
  // neighbours compress by exactly enough to absorb the
  // expansion, so the group total width is conserved for any
  // segment count (QA M1; materialPressWidthFactors), all on
  // one press progress (JS driver, like the thumb position).
  // Reduced motion: no geometry at all (selection crossfade
  // only). Low-end: half expansion. Other themes resolve
  // neutral and never press-morph. Interruption settle (Liquid
  // Glass QA lesson): a theme/reduced flip mid-press stops the
  // animation, zeroes the progress and clears the pressed
  // index, so switching back cannot resurrect a stuck
  // expansion — that settle is instant by design (QA M3,
  // documented): the incoming voice has no press morph to
  // animate through, and the whole UI changes in the same
  // frame. A low-end flip keeps the morph, so the WHOLE press
  // voice is frozen at press-in below (R2: expand + neighbour
  // floor + height + radius + ripple + press-in window +
  // release mode/curve/spring, not just the expand factor)
  // and no geometry can snap mid-press; the next press uses
  // the new voice. A double-tap across segments mid-release
  // retargets through rest (R1): progress animates to 0
  // quickly under the old segment's frozen voice before the
  // new segment expands — never setValue(0), which teleported
  // widths up to ~27dp in one frame.
  const materialSignature = resolveMaterialSignature({
    themeId: theme.id,
    reducedMotion: reduced,
    lowEnd,
  });
  const materialPressActive = materialSignature.active && !materialSignature.crossfadeOnly;
  const pressProgress = useRef(new Animated.Value(0)).current;
  const [pressedIndex, setPressedIndex] = useState(-1);
  const pressedIndexRef = useRef(-1);
  const [pressFrozen, setPressFrozen] = useState<FrozenMaterialPress | null>(null);
  const pressFrozenRef = useRef<FrozenMaterialPress | null>(null);
  // Segment waiting for the retarget-to-rest (R1), with the
  // voice frozen at ITS press-in; applied only at progress 0,
  // where swapping voices cannot snap any geometry.
  const pendingPressRef = useRef<{ index: number; frozen: FrozenMaterialPress } | null>(null);
  const freezePress = (): FrozenMaterialPress => ({
    spec: materialSignature,
    lowEnd,
    curve: theme.motion.curve.emphasized,
    spatialDefault: theme.motion.scheme.spatialDefault,
  });
  const applyFrozen = (frozen: FrozenMaterialPress | null) => {
    pressFrozenRef.current = frozen;
    setPressFrozen(frozen);
  };
  const clearPress = () => {
    pendingPressRef.current = null;
    pressedIndexRef.current = -1;
    setPressedIndex(-1);
    applyFrozen(null);
  };
  useEffect(() => {
    if (materialPressActive) return undefined;
    pressProgress.stopAnimation();
    pressProgress.setValue(0);
    pendingPressRef.current = null;
    pressedIndexRef.current = -1;
    setPressedIndex(-1);
    pressFrozenRef.current = null;
    setPressFrozen(null);
    return undefined;
  }, [materialPressActive, pressProgress]);
  const expandPress = (index: number, frozen: FrozenMaterialPress) => {
    pressedIndexRef.current = index;
    setPressedIndex(index);
    applyFrozen(frozen);
    Animated.timing(pressProgress, {
      toValue: 1,
      duration: frozen.spec.pressInMs,
      easing: Easing.bezier(...frozen.curve),
      useNativeDriver: false,
    }).start();
  };
  const releasePress = (index: number) => {
    // Spatial release under the frozen voice: contained
    // overshoot past rest, settles firm (low-end timing
    // instead of spring physics — decided at press-in, R2,
    // so a low-end flip mid-press cannot swap the release).
    const frozen = pressFrozenRef.current ?? freezePress();
    const animation = frozen.lowEnd
      ? Animated.timing(pressProgress, {
          toValue: 0,
          duration: frozen.spec.pressInMs,
          easing: Easing.bezier(...frozen.curve),
          useNativeDriver: false,
        })
      : Animated.spring(pressProgress, {
          toValue: 0,
          ...frozen.spatialDefault,
          useNativeDriver: false,
        });
    animation.start(({ finished }) => {
      if (finished && pressedIndexRef.current === index && pendingPressRef.current === null) {
        clearPress();
      }
    });
  };
  const handleSegmentPressIn = (index: number) => {
    if (!materialPressActive) return;
    const current = pressedIndexRef.current;
    if (current < 0) {
      expandPress(index, freezePress());
      return;
    }
    if (pendingPressRef.current !== null) {
      if (index === current) {
        // Finger back on the segment still morphing: cancel
        // the retarget and re-expand from the current
        // progress under its frozen voice — continuous.
        pendingPressRef.current = null;
        expandPress(index, pressFrozenRef.current ?? freezePress());
      } else if (index !== pendingPressRef.current.index) {
        // Third segment mid-retarget: the newest finger wins,
        // still passing through rest before expanding.
        pendingPressRef.current = { index, frozen: freezePress() };
      }
      return;
    }
    if (index === current) {
      // Re-press of the same segment mid-release: continue
      // from the current progress and keep the frozen voice,
      // so no factor can snap at a non-zero progress (R2).
      expandPress(index, pressFrozenRef.current ?? freezePress());
      return;
    }
    // Double-tap across segments mid-release (or a second
    // finger while the first is down): animate progress to
    // rest quickly — half the press-in window — under the old
    // segment's frozen voice, then expand the new segment
    // from rest under the voice frozen at its press-in. Widths
    // pass through rest continuously; the group total is
    // conserved at every progress either way.
    const oldFrozen = pressFrozenRef.current ?? freezePress();
    pendingPressRef.current = { index, frozen: freezePress() };
    Animated.timing(pressProgress, {
      toValue: 0,
      duration: Math.max(1, Math.round(oldFrozen.spec.pressInMs / 2)),
      easing: Easing.bezier(...oldFrozen.curve),
      useNativeDriver: false,
    }).start(({ finished }) => {
      const pending = pendingPressRef.current;
      if (!finished || pending === null) return;
      pendingPressRef.current = null;
      expandPress(pending.index, pending.frozen);
    });
  };
  const handleSegmentPressOut = (index: number) => {
    if (!materialPressActive) return;
    const pending = pendingPressRef.current;
    if (pending !== null) {
      // A stale finger lifting off the old segment must not
      // release the retarget under the new finger.
      if (index !== pending.index) return;
      // The new finger lifted before its expansion began:
      // cancel it and let the old morph settle to rest.
      pendingPressRef.current = null;
      releasePress(pressedIndexRef.current);
      return;
    }
    // A stale finger lifting off a segment that is no longer
    // the pressed one (double-tap switch) must not release the
    // new segment's morph under the other finger.
    if (pressedIndexRef.current !== index) return;
    releasePress(index);
  };
  // Rendered press geometry reads the frozen voice while a
  // press lives (R2); idle falls back to the live spec, which
  // no segment renders at progress 0 / no pressed index.
  const pressSpec = pressFrozen?.spec ?? materialSignature;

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
      // Frozen once every segment measured (the comment above):
      // the Material press morph animates segment widths, and
      // those layout events must never move the thumb target.
      if (
        current.signature === measureSignature &&
        uniqueOptions.every((option) => base[option.value] !== undefined)
      ) {
        return current;
      }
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
    // Full-press width factor per segment (QA M1): derived
    // from the frozen widths so the group total is conserved;
    // thumb and segment widths below read the same factors.
    const pressWidthFactors =
      materialPressActive && pressedIndex >= 0
        ? materialPressWidthFactors(
            uniqueOptions.map((option) => layouts[option.value]?.width ?? 0),
            pressedIndex,
            pressSpec,
          )
        : uniqueOptions.map(() => 1);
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
      } else if (materialPressActive && pressedIndex >= 0) {
        // Material expressive press: segment widths morph, so
        // the thumb rides the effective (pressed) geometry —
        // each segment's left/width as a function of press
        // progress, blended by triangular weights of the same
        // fractional position. At press progress 0 this equals
        // the frozen geometry exactly, so entering/leaving the
        // press never jumps the thumb.
        const factorFor = (index: number) => pressWidthFactors[index] ?? 1;
        const effective = uniqueOptions.map((option, index) => {
          const layout = layouts[option.value] ?? { x: 0, width: 0 };
          const shiftBefore = uniqueOptions
            .slice(0, index)
            .reduce(
              (sum, before, beforeIndex) =>
                sum + (layouts[before.value]?.width ?? 0) * (factorFor(beforeIndex) - 1),
              0,
            );
          return {
            left: Animated.add(layout.x, Animated.multiply(pressProgress, shiftBefore)),
            width: Animated.add(
              layout.width,
              Animated.multiply(pressProgress, layout.width * (factorFor(index) - 1)),
            ),
          };
        });
        const blend = (pick: (entry: (typeof effective)[number]) => Animated.AnimatedAddition) =>
          effective.reduce<Animated.AnimatedAddition | null>((sum, entry, index) => {
            const weight =
              uniqueOptions.length === 1
                ? 1
                : position.interpolate({
                    inputRange: [index - 1, index, index + 1],
                    outputRange: [0, 1, 0],
                    ...clamp,
                  });
            const term = Animated.multiply(weight, pick(entry));
            return sum === null ? term : Animated.add(sum, term);
          }, null);
        thumbs = (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID={MATERIAL_SEGMENTED_THUMB_TEST_ID}
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: blend((entry) => entry.left) ?? 0,
              width: blend((entry) => entry.width) ?? 0,
              borderRadius: 0,
              backgroundColor: theme.colors.secondaryContainer,
            }}
          />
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
              pressProgress={materialPressActive ? pressProgress : null}
              pressRole={
                !materialPressActive || pressedIndex < 0
                  ? null
                  : pressedIndex === index
                    ? "pressed"
                    : "neighbor"
              }
              pressWidthFactor={pressWidthFactors[index] ?? 1}
              pressHeightFactor={pressSpec.pressHeightFactor}
              pressRadiusFactor={pressSpec.pressRadiusFactor}
              pressRippleOpacity={pressSpec.pressRippleOpacity}
              onPressInSegment={() => handleSegmentPressIn(index)}
              onPressOutSegment={() => handleSegmentPressOut(index)}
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
  pressProgress,
  pressRole,
  pressWidthFactor,
  pressHeightFactor,
  pressRadiusFactor,
  pressRippleOpacity,
  onPressInSegment,
  onPressOutSegment,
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
  /** Material expressive press progress; null outside Material. */
  pressProgress: Animated.Value | null;
  pressRole: "pressed" | "neighbor" | null;
  /** Full-press width factor (conserving; QA M1). */
  pressWidthFactor: number;
  pressHeightFactor: number;
  pressRadiusFactor: number;
  pressRippleOpacity: number;
  onPressInSegment: () => void;
  onPressOutSegment: () => void;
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
        onPressInSegment();
      }}
      onPressOut={() => {
        setPressed(false);
        press.handlers.onPressOut();
        onPressOutSegment();
      }}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={option.label}
      accessibilityState={{ selected, checked: selected }}
      onLayout={(event) => onLayout(event.nativeEvent.layout.x, event.nativeEvent.layout.width)}
    >
      <Animated.View
        testID={
          pressRole === "pressed"
            ? MATERIAL_SEGMENT_PRESSED_TEST_ID
            : pressRole === "neighbor"
              ? MATERIAL_SEGMENT_NEIGHBOR_TEST_ID
              : undefined
        }
        style={[
          styles.segment,
          // Material expressive press: layout width morphs on
          // the shared press progress (pressed expands,
          // neighbours compress); frozen width is the rest
          // geometry, so progress 0 is byte-identical.
          pressProgress !== null && pressRole !== null && frozenWidth !== undefined
            ? {
                width: pressProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [frozenWidth, frozenWidth * pressWidthFactor],
                }),
                // QA M1: a compressed neighbour clips its own
                // content — an exact-fit selected neighbour
                // (check slot + label) leaked past its borders
                // while squeezed. At progress 0 the content
                // fits exactly, so clipping toggles invisibly.
                ...(pressRole === "neighbor" ? { overflow: "hidden" as const } : null),
              }
            : null,
        ]}
      >
        {pressed && !theme.components.expressive ? (
          <View style={styles.stateLayer} pointerEvents="none" />
        ) : null}
        {pressProgress !== null && pressRole === "pressed" ? (
          // Pressed shape morph: tonal fill born with the press,
          // radius halves (20 -> 10 on the 40dp segment, pilot
          // 32 -> 16), height squashes x0.93, white tonal
          // ripple (Effects opacity, clamped) inside it.
          <Animated.View
            pointerEvents="none"
            testID={MATERIAL_SEGMENT_PRESS_LAYER_TEST_ID}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: theme.colors.primaryContainer,
              opacity: pressProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 1],
                ...clamp,
              }),
              borderRadius: pressProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [20, 20 * pressRadiusFactor],
              }),
              transform: [
                {
                  scaleY: pressProgress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1, pressHeightFactor],
                  }),
                },
              ],
            }}
          >
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                borderRadius: 20 * pressRadiusFactor,
                backgroundColor: "#FFFFFF",
                opacity: pressProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, pressRippleOpacity],
                  ...clamp,
                }),
              }}
            />
          </Animated.View>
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
          // QA M1: while compressed as a neighbour the label
          // truncates on one line inside the clip above (the
          // check slot keeps its width) instead of wrapping or
          // leaking past the segment borders.
          numberOfLines={pressRole === "neighbor" ? 1 : undefined}
          style={[
            styles.label,
            pressRole === "neighbor" ? { flexShrink: 1, minWidth: 0 } : null,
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
      </Animated.View>
    </Pressable>
  );
}
