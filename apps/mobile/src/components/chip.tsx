import { useEffect, useRef, useState, memo } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text as RNText, View } from "react-native";
import { useTranslation } from "react-i18next";

import {
  radioAccessibilityState,
  spokenLabel,
  switchAccessibilityState,
  validRadioPosition,
  type RadioPosition,
} from "./accessibility-logic";
import { resolveTextFont } from "./app-text-logic";
import {
  checkOpacityRanges,
  checkScaleRanges,
  checkSlotWidth,
  chipVoiceFor,
  FADE_THROUGH_RANGES,
  pastMidpoint,
  resolveChipSelectionMotion,
  slotWidthRanges,
} from "./chip-motion-logic";

import { usePressMotion, useReducedMotion } from "../motion";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { AccordionChevron } from "./accordion";
import { GlassSurface } from "./glass-surface";
import { resolveMinimalistSignature } from "./minimalist-signature-logic";
import { TABULAR_NUMBERS } from "./ui-rhythm";
import { Icon, type IconName } from "./icon";

const MINIMALIST_CHIP_INK_TEST_ID = "minimalist-chip-ink";
const MINIMALIST_CHIP_INK_LABEL_TEST_ID = "minimalist-chip-ink-label";

interface ChipProps {
  label: string;
  icon?: IconName | undefined;
  selected?: boolean | undefined;
  /**
   * Accordion toggle (Pilot D1): announced expanded/collapsed,
   * and the slot shows the single rotating chevron instead of
   * the icon->check selection crossfade.
   */
  expanded?: boolean | undefined;
  /** False snaps the chevron (programmatic expand/collapse). */
  animateExpanded?: boolean | undefined;
  tone?: "neutral" | "primary" | "success" | "warning" | "error";
  onPress?: (() => void | Promise<void>) | undefined;
  /** Slice 7: long-press secondary action (e.g. delete a saved preset). */
  onLongPress?: (() => void) | undefined;
  accessibilityLabel?: string | undefined;
  /**
   * Segmented/matching single-choice chips announce as radios
   * (checked + position); boolean setting chips announce as
   * switches (on/off). Spoken only, zero visual change.
   */
  accessibilityRole?: "button" | "radio" | "switch" | undefined;
  position?: RadioPosition | undefined;
  /** Compact meta chip (question subject/topic/banca rows): smaller
      type and padding so metadata never competes with the stem.
      Non-interactive meta chips may be under 48dp; interactive
      small chips keep the 48dp target. */
  size?: "regular" | "small" | undefined;
}

/**
 * Selectable filter/state chip ONLY (Direction A chip diet):
 * metadata that cannot be tapped is a MetaLine caption, statistics
 * are StatTiles, question meta is QuestionMetaLine. Do not add new
 * non-interactive chips for labels/counts.
 *
 * Authentic per theme: MD3 outlined chip
 * (transparent + outline, small 8 radius, selected =
 * secondaryContainer), Liquid Glass blurred glass chip, One UI /
 * goStudy filled pill, minimalist flat outlined. Selected state
 * uses container + check icon + accessibilityState — never color
 * alone. Pressed state layer (MD3 10%) overlays the chip.
 * Interactive chips are at least 48dp tall.
 *
 * Pilot B3 selection continuity: ONE Animated.Value progress
 * (0 unselected, 1 selected, JS driver) drives the selected
 * surface crossfade (tint overlay in Liquid Glass — the chip is
 * content material, never functional glass), border, Material
 * radius morph 12 -> full, the check slot width 0 -> 26dp
 * (Gabriel's slot decision: animated slot, not always reserved;
 * reveal-by-clip where the voice draws, fade where it does not),
 * icon crossfade in the same slot, and text color + weight
 * fade-through (opacity dip ~0.65 at mid-progress, weight swaps
 * there, single accessible Text). Deselect is the exact reverse
 * of the same value; retargeting mid-flight never queues and
 * never resets. Mount and non-interactive tone chips render
 * settled. The pop stays a separate native-driver spring as
 * before, except Minimalist has none and Liquid Glass is calmer.
 * Crossfade layers (not color interpolation) carry bg/border so
 * dynamic PlatformColor tokens (Material You / One UI) keep
 * following the system palette instead of snapping to their
 * static fallback with a per-frame JS-driver warning.
 */
export const Chip = memo(function Chip({
  label,
  icon,
  selected = false,
  expanded,
  animateExpanded = true,
  tone = "neutral",
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityRole = "button",
  position,
  size = "regular",
}: ChipProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Ink-inverting surface (scene 4): no opacity dip on top.
  const press = usePressMotion({ haptic: "selection", inkInvert: true });
  const [pressed, setPressed] = useState(false);
  // Minimalist signature scene 4: press inverts the ink
  // only (~120ms) — geometry never changes (usePressMotion
  // already refuses scale/depth/glow in this voice). One
  // progress drives the inverted surface and the inverted
  // label in lockstep, so fg is never ahead of bg.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const inkProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!minimalistSignature.active) {
      inkProgress.stopAnimation();
      inkProgress.setValue(0);
      return undefined;
    }
    const animation = Animated.timing(inkProgress, {
      toValue: pressed ? 1 : 0,
      duration: minimalistSignature.pressInkMs,
      easing: Easing.bezier(...theme.motion.curve.standard),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [inkProgress, minimalistSignature.active, minimalistSignature.pressInkMs, pressed, theme]);
  const interactive = onPress !== undefined;
  const voice = chipVoiceFor(theme.id, theme.components.chipStyle, theme.components.expressive);
  const motion = resolveChipSelectionMotion(voice, { reducedMotion, lowEnd });
  // Latest motion/theme for effects that must not restart (and
  // thereby stop) an in-flight animation on unrelated re-renders.
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // The single selection progress. Born settled at the initial
  // state; only a real selection change animates it.
  const progress = useRef(new Animated.Value(selected ? 1 : 0)).current;
  const [pastMid, setPastMid] = useState(selected);
  const pastMidRef = useRef(selected);
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      const next = pastMidpoint(value);
      if (next !== pastMidRef.current) {
        pastMidRef.current = next;
        setPastMid(next);
      }
    });
    return () => progress.removeListener(id);
  }, [progress]);
  const lastTarget = useRef(selected);
  useEffect(() => {
    if (!interactive) {
      // Non-interactive tone chips are settled signifiers: snap,
      // never animate, even if the prop changes under them.
      lastTarget.current = selected;
      progress.setValue(selected ? 1 : 0);
      return undefined;
    }
    if (lastTarget.current === selected) return undefined;
    lastTarget.current = selected;
    const current = motionRef.current;
    const currentTheme = themeRef.current;
    const toValue = selected ? 1 : 0;
    // Interruptible retarget: a new animation on the same value
    // starts from wherever the value currently is. No queue, no
    // setValue reset; the final state is always the last touch.
    const animation =
      current.kind === "spring"
        ? Animated.spring(progress, {
            toValue,
            ...currentTheme.motion.scheme.spatialFast,
            useNativeDriver: false,
          })
        : Animated.timing(progress, {
            toValue,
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
  }, [selected, interactive, progress]);

  // Selection pop: becoming selected springs in (native driver,
  // as before). Minimalist/low-end/reduced have no pop; Liquid
  // Glass pops calmer on its press spring. Deselect never pops.
  const pop = useRef(new Animated.Value(1)).current;
  const wasSelected = useRef(selected);
  useEffect(() => {
    const becoming = selected && !wasSelected.current;
    wasSelected.current = selected;
    const popConfig = motionRef.current.pop;
    if (!becoming || !interactive || !popConfig) return undefined;
    pop.setValue(1 - popConfig.deviation);
    const animation = Animated.spring(pop, {
      toValue: 1,
      ...themeRef.current.motion.spring[popConfig.spring],
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [selected, interactive, pop]);

  const tones = {
    neutral: { bg: theme.colors.chipSurface, fg: theme.colors.onChipSurface },
    primary: { bg: theme.colors.chipSelectedSurface, fg: theme.colors.onChipSelectedSurface },
    success: { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    warning: { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer },
  } as const;
  const unselectedPalette = tones[tone];
  const selectedPalette = tones.primary;
  // Press inversion swaps the CURRENT ink/paper pair: an
  // unselected outlined chip fills with ink, a selected ink
  // chip empties back to paper. Meaning (selected check +
  // accessibility state) never waits on the fade.
  const inkInverted = selected
    ? { bg: theme.colors.background, fg: theme.colors.onSurface }
    : { bg: theme.colors.onSurface, fg: theme.colors.background };
  // Border voices as before: expressive selected drops the outline
  // (container fill carries it), glass keeps its hairline, filled
  // chips border in their own selected fill.
  const baseBorder =
    theme.components.chipStyle === "glass" ? theme.colors.glassBorder : theme.colors.chipBorder;
  const selectedBorder = theme.components.expressive
    ? "transparent"
    : theme.components.chipStyle === "glass"
      ? theme.colors.glassBorder
      : theme.colors.chipSelectedSurface;

  const iconSize = size === "small" ? 15 : 18;
  const slotFull = checkSlotWidth(iconSize);
  const slotRanges = slotWidthRanges(motion, slotFull);
  const clamp = { extrapolate: "clamp" as const };
  // With a leading icon the slot is constant and check/icon
  // crossfade inside it; without one the slot itself opens
  // 0 -> 26dp and neighbours slide with the layout.
  const slotWidth = icon
    ? slotFull
    : motion.slotAnimated
      ? progress.interpolate({ ...slotRanges, ...clamp })
      : selected
        ? slotFull
        : 0;
  // Net layout contribution stays icon + gap (22dp regular), the
  // approved final geometry: the 26dp slot carries 8dp of
  // trailing space and gives the 4dp row gap back.
  const slotMarginRight = icon
    ? -theme.spacing.xs
    : motion.slotAnimated
      ? progress.interpolate({
          inputRange: slotRanges.inputRange,
          outputRange: slotRanges.outputRange.map(
            (width) => (-theme.spacing.xs * width) / slotFull,
          ),
          ...clamp,
        })
      : selected
        ? -theme.spacing.xs
        : 0;
  const checkOpacity = progress.interpolate({ ...checkOpacityRanges(motion), ...clamp });
  const checkScale = progress.interpolate({ ...checkScaleRanges(motion), ...clamp });
  const iconOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
    ...clamp,
  });
  const overlayOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    ...clamp,
  });
  const radius = motion.radiusMorph
    ? progress.interpolate({
        inputRange: [0, 1],
        outputRange: [theme.shape.chip, theme.components.chipSelectedRadius],
        ...clamp,
      })
    : selected && theme.components.expressive
      ? theme.components.chipSelectedRadius
      : theme.shape.chip;

  // Text: color interpolates when both stops are plain strings;
  // dynamic PlatformColor stops cannot interpolate on the JS
  // driver, so they swap at mid-progress under the fade-through
  // dip, together with the Material 500 -> 700 weight swap.
  const weightChanges = theme.components.expressive && size === "regular";
  const baseWeight = size === "small" ? "600" : theme.components.chipLabelWeight;
  const selectedWeight = weightChanges ? "700" : baseWeight;
  const currentWeight = pastMid ? selectedWeight : baseWeight;
  const fgUnselected = unselectedPalette.fg;
  const fgSelected = selectedPalette.fg;
  const dynamicTextColor = typeof fgUnselected !== "string" || typeof fgSelected !== "string";
  const textColor = dynamicTextColor
    ? pastMid
      ? fgSelected
      : fgUnselected
    : progress.interpolate({
        inputRange: [0, 1],
        outputRange: [fgUnselected, fgSelected],
        ...clamp,
      });
  const textOpacity =
    weightChanges || dynamicTextColor
      ? progress.interpolate({ ...FADE_THROUGH_RANGES, ...clamp })
      : 1;
  const resolvedFont = resolveTextFont(theme.typography.fontFamily, undefined, currentWeight);
  const labelStyle = {
    fontSize: size === "small" ? typography.questionMeta : typography.label,
    fontWeight: currentWeight,
    letterSpacing: typography.letterSpacingLabel,
    lineHeight:
      (size === "small" ? typography.questionMeta : typography.label) *
      typography.lineHeightMultiplier,
    flexShrink: 1,
    minWidth: 0,
    ...TABULAR_NUMBERS,
  } as const;
  const glyphColor = pastMid ? fgSelected : fgUnselected;
  const iconColor =
    !pastMid && theme.components.expressive ? theme.colors.onSurfaceVariant : glyphColor;

  const renderSlot = (glyph: typeof glyphColor, iconGlyph: typeof glyphColor = glyph) => (
    <Animated.View
      style={{
        width: slotWidth,
        height: iconSize,
        marginRight: slotMarginRight,
        flexShrink: 0,
        position: "relative",
        // Reveal-by-clip only where the voice draws; fade voices
        // (and reduced crossfade, whose width is already final)
        // let the glyph fade in place without being clipped.
        // Accordion chevron rotates: never clip its diagonal.
        overflow: expanded === undefined && motion.checkMode === "reveal" ? "hidden" : "visible",
      }}
    >
      {expanded !== undefined ? (
        <View style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
          <AccordionChevron
            expanded={expanded}
            animate={animateExpanded}
            size={iconSize}
            color={glyph}
          />
        </View>
      ) : (
        <>
          {icon ? (
            <Animated.View
              style={{ position: "absolute", left: 0, top: 0, opacity: iconOpacity }}
              pointerEvents="none"
            >
              <Icon name={icon} size={iconSize} color={iconGlyph} />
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
            <Icon name="check" size={iconSize} color={glyph} />
          </Animated.View>
        </>
      )}
    </Animated.View>
  );
  const slotNode = renderSlot(glyphColor, iconColor);

  // Material weight fade-through reserves the bold label width
  // from the start, so the mid-progress weight swap cannot push
  // the layout. The reserve copy is invisible and hidden from
  // accessibility — one accessible Text, as before.
  const labelNode = weightChanges ? (
    <View style={{ flexShrink: 1, minWidth: 0, position: "relative" }}>
      <RNText
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          labelStyle,
          {
            fontWeight: selectedWeight,
            fontFamily: resolveTextFont(theme.typography.fontFamily, undefined, selectedWeight)
              .fontFamily,
            opacity: 0,
          },
        ]}
      >
        {label}
      </RNText>
      <Animated.Text
        style={[
          labelStyle,
          {
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            color: textColor,
            opacity: textOpacity,
            fontFamily: resolvedFont.fontFamily,
            ...(resolvedFont.fontWeight !== undefined
              ? { fontWeight: resolvedFont.fontWeight }
              : null),
          },
        ]}
      >
        {label}
      </Animated.Text>
    </View>
  ) : (
    <Animated.Text
      style={[
        labelStyle,
        {
          color: textColor,
          opacity: textOpacity,
          fontFamily: resolvedFont.fontFamily,
          ...(resolvedFont.fontWeight !== undefined
            ? { fontWeight: resolvedFont.fontWeight }
            : null),
        },
      ]}
    >
      {label}
    </Animated.Text>
  );

  const inner = (
    <Animated.View
      style={{
        alignSelf: "flex-start",
        maxWidth: "100%",
        borderRadius: radius,
        borderCurve: theme.effects.cornerCurve,
        overflow: "hidden",
      }}
    >
      {/* Base surface + selected crossfade layer. In Liquid Glass
          the selected layer is the blue tint over the content
          material; the chip itself never gets functional glass. */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: unselectedPalette.bg,
            borderWidth: 1,
            borderColor: baseBorder,
            borderRadius: radius,
            borderCurve: theme.effects.cornerCurve,
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: selectedPalette.bg,
            borderWidth: 1,
            borderColor: selectedBorder,
            borderRadius: radius,
            borderCurve: theme.effects.cornerCurve,
            opacity: overlayOpacity,
          },
        ]}
      />
      {minimalistSignature.active && interactive ? (
        <Animated.View
          pointerEvents="none"
          testID={MINIMALIST_CHIP_INK_TEST_ID}
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: inkInverted.bg,
              borderWidth: 1,
              borderColor: theme.colors.onSurface,
              borderRadius: radius,
              borderCurve: theme.effects.cornerCurve,
              opacity: inkProgress,
            },
          ]}
        />
      ) : null}
      <GlassSurface
        intensityScale={0.8}
        style={{
          // Per-theme chip geometry: print interactive 48 (target
          // = visual, unchanged), MD3 outlined 32, One UI 40,
          // Liquid Glass 40 capsule, minimalist 36. Interactive
          // chips under 48 keep the target via hitSlop below.
          minHeight: size === "small" ? 28 : theme.components.chipHeight,
          // Short labels ("Sim"/"OK") still get a 48dp-wide target.
          minWidth: onPress ? 48 : undefined,
          justifyContent: "center",
          maxWidth: "100%",
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          paddingHorizontal: size === "small" ? 12 : theme.components.chipPaddingHorizontal,
          paddingVertical: theme.spacing.xs,
          backgroundColor: "transparent",
        }}
      >
        {pressed && theme.components.stateLayer && !theme.components.expressive ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: theme.colors.statePressed,
            }}
          />
        ) : null}
        {minimalistSignature.active && interactive ? (
          <View style={{ position: "relative" }}>
            {slotNode}
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ position: "absolute", left: 0, top: 0, opacity: inkProgress }}
            >
              {renderSlot(inkInverted.fg)}
            </Animated.View>
          </View>
        ) : (
          slotNode
        )}
        {minimalistSignature.active && interactive ? (
          <View style={{ flexShrink: 1, minWidth: 0, position: "relative" }}>
            {labelNode}
            <Animated.Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
              testID={MINIMALIST_CHIP_INK_LABEL_TEST_ID}
              style={[
                labelStyle,
                {
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  color: inkInverted.fg,
                  opacity: inkProgress,
                  fontFamily: resolvedFont.fontFamily,
                  ...(resolvedFont.fontWeight !== undefined
                    ? { fontWeight: resolvedFont.fontWeight }
                    : null),
                },
              ]}
            >
              {label}
            </Animated.Text>
          </View>
        ) : (
          labelNode
        )}
      </GlassSurface>
    </Animated.View>
  );

  const radioPosition = accessibilityRole === "radio" ? validRadioPosition(position) : null;
  const popTransform = {
    alignSelf: "flex-start" as const,
    maxWidth: "100%" as const,
    transform: [
      {
        scaleX: pop.interpolate({
          inputRange: [0.9, 1],
          outputRange: [1.06, 1],
          extrapolate: "clamp" as const,
        }),
      },
      { scaleY: pop },
    ],
  };
  if (!onPress) {
    return <Animated.View style={popTransform}>{inner}</Animated.View>;
  }
  return (
    <Animated.View style={popTransform}>
      <Pressable
        onPressIn={(event) => {
          setPressed(true);
          press.handlers.onPressIn(event);
        }}
        onPressOut={() => {
          setPressed(false);
          press.handlers.onPressOut();
        }}
        android_ripple={
          theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
        }
        hitSlop={size === "small" ? 10 : Math.max(0, (48 - theme.components.chipHeight) / 2)}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={spokenLabel([
          accessibilityLabel ?? label,
          radioPosition ? t("practice.alternativePosition", radioPosition) : null,
        ])}
        accessibilityState={
          accessibilityRole === "radio"
            ? radioAccessibilityState(selected)
            : accessibilityRole === "switch"
              ? switchAccessibilityState(selected)
              : { selected, ...(expanded !== undefined ? { expanded } : null) }
        }
      >
        <Animated.View style={press.style}>{inner}</Animated.View>
      </Pressable>
    </Animated.View>
  );
});
