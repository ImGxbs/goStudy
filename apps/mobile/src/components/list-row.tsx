import { Children, isValidElement, memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import { usePressMotion, useReducedMotion } from "../motion";
import { switchAccessibilityState } from "./accessibility-logic";
import {
  SWITCH_DEFORM_INPUT,
  SWITCH_DEFORM_SCALE_X,
  SWITCH_DEFORM_SCALE_Y,
  SWITCH_GEOMETRY,
  SWITCH_GLYPH_INPUT,
  SWITCH_GLYPH_SCALE,
  resolveSwitchMotion,
  resolveSwitchPressedMotion,
  resolveSwitchVisualStyle,
  switchBorderWidth,
  switchThumbBoxLeft,
  switchThumbTravel,
  type SwitchVisualStyle,
} from "./switch-logic";

import { goStudyBrand, type AreaTokens } from "@study-platform/theme";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { useAreaSurface } from "./gradient-surface";
import { AccordionChevron } from "./accordion";
import { Icon, type IconName } from "./icon";
import { registryIcon } from "./icon-registry";
import { RHYTHM, TABULAR_NUMBERS, accentBadge, typeRoles } from "./ui-rhythm";

interface ListRowProps {
  label: string;
  value?: string | undefined;
  subtitle?: string | undefined;
  icon?: IconName | undefined;
  onPress?: (() => void | Promise<void>) | undefined;
  selected?: boolean | undefined;
  /**
   * Accordion row (Pilot D1): announced expanded/collapsed and
   * the trailing chevron rotates instead of pointing right.
   */
  expanded?: boolean | undefined;
  /**
   * Boolean setting row (slice 4): announces as a switch, so
   * TalkBack speaks on/off from `selected` alongside the visible
   * Ativado/Desativado value, and shows the theme's sliding switch
   * visual (Pilot B2) beside that text.
   */
  toggle?: boolean | undefined;
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
  /**
   * Direction A: tint badge/icon/value with this area's accent on
   * neutral surfaces (no gradient). Inside an area card the
   * surface context already tints; this is for hub navigation.
   */
  area?: AreaTokens | undefined;
}

/**
 * Scannable row: optional icon badge, label + muted subtitle, value
 * and chevron when interactive. >=56dp, selection via state + check.
 * Navigation rows group inside NavGroup (one surface, hairline
 * dividers) instead of each becoming its own card.
 */
export const ListRow = memo(function ListRow({
  label,
  value,
  subtitle,
  icon,
  onPress,
  selected,
  expanded,
  toggle = false,
  accessibilityLabel,
  testID,
  area: areaProp,
}: ListRowProps) {
  const theme = useTheme();
  const typography = useTypography();
  const lowEnd = useLowEndMode();
  const surfaceArea = useAreaSurface();
  const area = areaProp ?? surfaceArea;
  const roles = typeRoles(typography);
  const badgeTint = area && !surfaceArea ? accentBadge(theme, area.accent) : null;
  const press = usePressMotion({ haptic: "selection" });
  const reducedMotion = useReducedMotion();
  const switchStyle = resolveSwitchVisualStyle(
    theme.components.switchStyle,
    theme.effects.brandGradientEnabled,
  );
  // Material pressed handle (Pilot B2): 0 at rest, 1 while the row
  // is pressed; ThemeSwitch maps it to switchHandlePressed (28dp).
  // Animated.Value, not state, so pressing never re-renders the row.
  const switchPressed = useRef(new Animated.Value(0)).current;
  const animateSwitchPressed = (toValue: number) => {
    if (!toggle || switchStyle !== "material") return;
    const pressedMotion = resolveSwitchPressedMotion(theme.motion, {
      reducedMotion,
      lowEnd,
    });
    if (!pressedMotion) return;
    if (pressedMotion.kind === "spring" && pressedMotion.spring) {
      Animated.spring(switchPressed, {
        toValue,
        ...pressedMotion.spring,
        useNativeDriver: true,
      }).start();
    } else if (pressedMotion.durationMs !== null && pressedMotion.curve) {
      const curve = pressedMotion.curve;
      Animated.timing(switchPressed, {
        toValue,
        duration: pressedMotion.durationMs,
        easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
        useNativeDriver: true,
      }).start();
    }
  };
  // M6: on an area gradient, neutral muted fails AA — area tokens win.
  const labelColor = surfaceArea ? surfaceArea.onContainer : theme.colors.onSurface;
  const mutedColor = surfaceArea ? surfaceArea.onContainerMuted : theme.colors.onSurfaceMuted;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          backgroundColor:
            theme.components.expressive && selected ? theme.colors.primaryContainer : "transparent",
          minHeight: theme.components.expressive ? 56 : RHYTHM.navRowHeight,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.components.expressive ? 16 : 14,
          paddingVertical: theme.components.expressive ? 8 : 12,
          paddingHorizontal: theme.components.expressive ? 16 : 0,
        },
        badge: {
          // Print row tile: 96px = 43dp, radius 28px = 13dp,
          // filled with the area gradient (see render below).
          width: theme.components.expressive ? 40 : 43,
          height: theme.components.expressive ? 40 : 43,
          borderRadius: theme.components.expressive ? theme.shape.full : theme.shape.tile,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: badgeTint && !selected ? 1 : 0,
          borderColor: badgeTint?.borderColor ?? "transparent",
          backgroundColor: selected
            ? theme.colors.chipSelectedSurface
            : area && !surfaceArea && theme.components.cardStyle === "neutral"
              ? // One UI 9.0 Settings tile: saturated area color,
                // white glyph; the row surface stays neutral.
                area.accent
              : area && !surfaceArea && theme.effects.gradientEnabled
                ? area.container
                : // Material/minimalist: tonal wash, never a vivid
                  // saturated container tile (slice 4).
                  (badgeTint?.backgroundColor ?? theme.colors.surfaceContainerHighest),
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        texts: { flexGrow: 1, flexShrink: 1, flexBasis: "52%", minWidth: 0, gap: 2 },
        label: { color: labelColor, ...roles.cardTitle },
        subtitle: { color: mutedColor, ...roles.meta, ...TABULAR_NUMBERS },
        value: {
          color: area && !surfaceArea ? area.accent : mutedColor,
          ...roles.cardTitle,
          ...TABULAR_NUMBERS,
          // A long value (en-US) must not starve the label into
          // syllable wraps; it wraps inside its own half instead.
          flexShrink: 1,
          flexBasis: "30%",
          minWidth: 0,
          maxWidth: "34%",
          textAlign: "right",
        },
      }),
    [
      theme,
      roles,
      badgeTint?.backgroundColor,
      badgeTint?.borderColor,
      selected,
      area,
      surfaceArea,
      labelColor,
      mutedColor,
    ],
  );
  const content = (
    <>
      {icon ? (
        area && !surfaceArea && !selected && !lowEnd && theme.effects.gradientEnabled ? (
          <LinearGradient
            colors={[area.gradient[0], area.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.badge}
          >
            <Icon name={icon} size={21} color={area.onContainer} />
          </LinearGradient>
        ) : (
          <View style={styles.badge}>
            <Icon
              name={selected ? registryIcon("check") : icon}
              size={21}
              color={
                selected
                  ? theme.colors.onChipSelectedSurface
                  : area && !surfaceArea
                    ? theme.components.cardStyle === "neutral"
                      ? "#FFFFFF"
                      : theme.effects.gradientEnabled
                        ? area.onContainer
                        : area.accent
                    : theme.colors.onSurfaceVariant
              }
            />
          </View>
        )
      ) : null}
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {toggle && switchStyle ? (
        <ThemeSwitch on={selected ?? false} style={switchStyle} pressed={switchPressed} />
      ) : expanded !== undefined ? (
        <AccordionChevron expanded={expanded} size={21} color={mutedColor} />
      ) : onPress ? (
        <Icon name={registryIcon("chevron")} size={21} color={mutedColor} />
      ) : null}
    </>
  );
  // No per-row Entrance: a hub mounts dozens of rows and each
  // Animated.View + timing competed with first scroll; the
  // parent card/section cascade carries the entrance motion.
  if (!onPress) {
    return <View style={styles.row}>{content}</View>;
  }
  return (
    <Pressable
      testID={testID}
      onPressIn={(event) => {
        animateSwitchPressed(1);
        press.handlers.onPressIn(event);
      }}
      onPressOut={() => {
        animateSwitchPressed(0);
        press.handlers.onPressOut();
      }}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      onPress={onPress}
      accessibilityRole={toggle ? "switch" : "button"}
      accessibilityLabel={accessibilityLabel ?? [label, subtitle, value].filter(Boolean).join(": ")}
      accessibilityState={
        toggle
          ? switchAccessibilityState(selected ?? false)
          : selected === undefined && expanded === undefined
            ? undefined
            : {
                ...(selected !== undefined ? { selected } : null),
                ...(expanded !== undefined ? { expanded } : null),
              }
      }
    >
      <Animated.View style={[styles.row, press.style]}>{content}</Animated.View>
    </Pressable>
  );
});

/** RNTL selector for the decorative switch visual (not UI text). */
const SWITCH_VISUAL_TEST_ID = "list-row-switch";
/** goStudy spark glyph on the white thumb when on (Pilot B2). */
const SWITCH_SPARK_ICON: IconName = "star-four-points";

/**
 * Authentic switch visual for toggle rows, per theme system, now
 * sliding (Pilot B2): One UI pill switch (blue track, press
 * spring), MD3 switch (spatialFast spring, handle grows 16 -> 24
 * during the slide, 28 while pressed, check emerges mid-way), iOS
 * switch (system green, calm spring + light mid-slide stretch, no
 * glass on the track — content layer, Apple criterion),
 * minimalist flat hairline (150ms timing, no bounce) and the
 * goStudy brand switch (g gradient track #FF2D96 -> #913CFF, white
 * thumb, spark on; proposed in the pilot and implemented on
 * approval without the text-only decision being answered — see
 * switch-logic). Meaning is never color alone: the
 * Ativado/Desativado value text and the switch accessibility
 * state stay, the row remains the touch target, and this visual
 * stays hidden from accessibility. No new haptic: the row's
 * selection haptic on press-in remains the only one.
 *
 * Mechanics: one Animated.Value of progress (0 off, 1 on),
 * initialized at the current state so mounting never animates.
 * Toggling retargets from the current value (interruptible, no
 * queue; RN spring restarts with zero velocity on reversal, the
 * accepted pilot limit). Thumb translateX and every color ride
 * transform/opacity layers clamped to the track, so the whole
 * slide runs on the native driver at the display refresh rate.
 * Low-end: 120ms timing, no stretch, glyph fade only, Material
 * growth kept. Reduced motion: 80ms crossfade, no slide.
 */
function ThemeSwitch({
  on,
  style,
  pressed,
}: {
  on: boolean;
  style: SwitchVisualStyle;
  /** 0 at rest, 1 while the row is pressed (Material handle). */
  pressed: Animated.Value;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const resolved = resolveSwitchMotion(style, theme.motion, { reducedMotion, lowEnd });
  // Latest voice for the toggle effect without re-running it (and
  // stopping a running slide) on unrelated re-renders.
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const progress = useRef(new Animated.Value(on ? 1 : 0)).current;
  const previousOn = useRef(on);
  useEffect(() => {
    if (previousOn.current === on) return;
    previousOn.current = on;
    const motion = resolvedRef.current;
    const toValue = on ? 1 : 0;
    const animation =
      motion.kind === "spring" && motion.spring
        ? Animated.spring(progress, { toValue, ...motion.spring, useNativeDriver: true })
        : Animated.timing(progress, {
            toValue,
            duration: motion.durationMs ?? 150,
            easing: motion.curve
              ? Easing.bezier(motion.curve[0], motion.curve[1], motion.curve[2], motion.curve[3])
              : undefined,
            useNativeDriver: true,
          });
    animation.start();
    // Cleanup stops the running slide; the next effect retargets
    // the same value from wherever the thumb currently is.
    return () => animation.stop();
  }, [on, progress]);

  const { switchHandleOff, switchHandleOn, switchHandlePressed } = theme.components;
  const borderWidth = switchBorderWidth(style);
  const travel = switchThumbTravel(style, switchHandleOff, switchHandleOn);
  const trackOff =
    style === "material" ? theme.colors.surfaceContainerHighest : theme.colors.surfaceVariant;
  const trackOn =
    style === "ios"
      ? "#34C759"
      : style === "one-ui"
        ? // Samsung switch blue (#0381FE dark / #0068CC light text
          // shade reads as the same blue on the track).
          theme.colors.primary
        : theme.colors.filledButton;
  const thumbOff = style === "material" ? theme.colors.outline : "#FFFFFF";
  const thumbOn = style === "material" ? theme.colors.onFilledButton : "#FFFFFF";

  // Effects (color/opacity) clamp: spring overshoot is spatial
  // only and must never push opacity or the thumb past the ends.
  const progressClamped = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const translateX = resolved.crossfade
    ? on
      ? travel
      : 0
    : progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, travel],
        extrapolate: "clamp",
      });
  // Reduced motion: the thumb fades in at its new end while the
  // track color crosses; it never travels.
  const thumbOpacity = resolved.crossfade
    ? on
      ? progressClamped
      : Animated.subtract(1, progressClamped)
    : 1;

  const offScale = switchHandleOn > 0 ? switchHandleOff / switchHandleOn : 1;
  const baseScale =
    style !== "material"
      ? 1
      : resolved.thumbGrowth
        ? progress.interpolate({
            inputRange: [0, 1],
            outputRange: [offScale, 1],
            extrapolate: "clamp",
          })
        : on
          ? 1
          : offScale;
  // Pressed handle reaches switchHandlePressed (28dp) from either
  // end: scale = base + pressed * (pressedScale - base).
  const thumbScale =
    style === "material"
      ? Animated.add(
          baseScale,
          Animated.multiply(
            pressed,
            Animated.subtract(switchHandlePressed / switchHandleOn, baseScale),
          ),
        )
      : baseScale;
  const deformScaleX = progress.interpolate({
    inputRange: [...SWITCH_DEFORM_INPUT],
    outputRange: resolved.deform ? [...SWITCH_DEFORM_SCALE_X] : [1, 1, 1],
    extrapolate: "clamp",
  });
  const deformScaleY = progress.interpolate({
    inputRange: [...SWITCH_DEFORM_INPUT],
    outputRange: resolved.deform ? [...SWITCH_DEFORM_SCALE_Y] : [1, 1, 1],
    extrapolate: "clamp",
  });

  const glyphOpacity = resolved.crossfade
    ? progressClamped
    : progress.interpolate({
        inputRange: [...SWITCH_GLYPH_INPUT],
        outputRange: [0, 1],
        extrapolate: "clamp",
      });
  const glyphScale = resolved.glyphScale
    ? progress.interpolate({
        inputRange: [...SWITCH_GLYPH_INPUT],
        outputRange: [...SWITCH_GLYPH_SCALE],
        extrapolate: "clamp",
      })
    : 1;

  return (
    <View
      testID={SWITCH_VISUAL_TEST_ID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: SWITCH_GEOMETRY.trackWidth,
        height: SWITCH_GEOMETRY.trackHeight,
        flexShrink: 0,
      }}
    >
      {/* Off track, then the on-track layer (color or g gradient)
          crossfading over it, border included, via opacity only.
          Layers carry the border so thumb coordinates stay in
          plain track space. */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: theme.shape.full,
          borderCurve: theme.effects.cornerCurve,
          borderWidth,
          borderColor: theme.colors.outline,
          backgroundColor: trackOff,
        }}
      />
      <Animated.View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: theme.shape.full,
          borderCurve: theme.effects.cornerCurve,
          borderWidth,
          borderColor: style === "gostudy" ? "transparent" : trackOn,
          backgroundColor: style === "gostudy" ? "transparent" : trackOn,
          opacity: progressClamped,
          overflow: "hidden",
        }}
      >
        {style === "gostudy" ? (
          <LinearGradient
            colors={[goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </Animated.View>
      <Animated.View
        style={{
          position: "absolute",
          left: switchThumbBoxLeft(style, switchHandleOff, switchHandleOn),
          top: (SWITCH_GEOMETRY.trackHeight - SWITCH_GEOMETRY.thumbBox) / 2,
          width: SWITCH_GEOMETRY.thumbBox,
          height: SWITCH_GEOMETRY.thumbBox,
          borderRadius: SWITCH_GEOMETRY.thumbBox / 2,
          backgroundColor: thumbOff,
          opacity: thumbOpacity,
          transform:
            style === "ios"
              ? [{ translateX }, { scaleX: deformScaleX }, { scaleY: deformScaleY }]
              : [{ translateX }, { scale: thumbScale }],
        }}
      >
        {thumbOn !== thumbOff ? (
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: SWITCH_GEOMETRY.thumbBox / 2,
              backgroundColor: thumbOn,
              opacity: progressClamped,
            }}
          />
        ) : null}
        {style === "material" || style === "gostudy" ? (
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: "center",
              justifyContent: "center",
              opacity: glyphOpacity,
              transform: [{ scale: glyphScale }],
            }}
          >
            {style === "material" ? (
              <Icon name="check" size={16} color={theme.colors.filledButton} />
            ) : (
              <Icon name={SWITCH_SPARK_ICON} size={14} color={goStudyBrand.sGradient[0]} />
            )}
          </Animated.View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/**
 * Grouped navigation (Direction A list density): rows share one
 * neutral surface with hairline dividers inset past the badge,
 * instead of a grid of identical compact cards. Each row keeps
 * its 56dp floor and >=48dp target; compact cards remain only
 * where live meta earns the bigger surface.
 */
export function NavGroup({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  // Identity prints: each navigation row is its own dark card with
  // breathing room, not one grouped surface with hairlines.
  const expressive = theme.components.expressive;
  // One UI 9.0 grouped list (Samsung Settings): ONE neutral
  // surface, rows separated by hairlines inset past the badge.
  if (theme.components.groupedList) {
    return (
      <GlassSurface
        style={{
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: 0,
          backgroundColor: theme.colors.surfaceContainerLow,
          paddingHorizontal: 16,
          overflow: "hidden",
        }}
      >
        {items.map((child, index) => (
          <View key={child.key}>
            {index > 0 ? (
              <View
                pointerEvents="none"
                style={{
                  height: 1,
                  marginLeft: 57,
                  backgroundColor: theme.colors.divider,
                }}
              />
            ) : null}
            {child}
          </View>
        ))}
      </GlassSurface>
    );
  }
  return (
    <View style={{ gap: expressive ? 2 : 12 }}>
      {items.map((child, index) => (
        <GlassSurface
          key={child.key}
          style={{
            // Print row card: radius 44px = 20dp, flat surface,
            // 16dp side inset, row itself carries the 75dp floor.
            borderTopLeftRadius: expressive
              ? index === 0
                ? theme.components.listOuterRadius
                : theme.components.listInnerRadius
              : theme.shape.card,
            borderTopRightRadius: expressive
              ? index === 0
                ? theme.components.listOuterRadius
                : theme.components.listInnerRadius
              : theme.shape.card,
            borderBottomLeftRadius: expressive
              ? index === items.length - 1
                ? theme.components.listOuterRadius
                : theme.components.listInnerRadius
              : theme.shape.card,
            borderBottomRightRadius: expressive
              ? index === items.length - 1
                ? theme.components.listOuterRadius
                : theme.components.listInnerRadius
              : theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
            backgroundColor: theme.colors.surfaceContainerLow,
            paddingHorizontal: expressive ? 0 : 16,
            overflow: "hidden",
          }}
        >
          {child}
        </GlassSurface>
      ))}
    </View>
  );
}
