import { Children, isValidElement, memo, useMemo, type ReactNode } from "react";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";

import { usePressMotion } from "../motion";
import { switchAccessibilityState } from "./accessibility-logic";

import type { AreaTokens } from "@study-platform/theme";

import { useLowEndMode, useTheme, useTypography } from "../theme-context";
import { GlassSurface } from "./glass-surface";
import { useAreaSurface } from "./gradient-surface";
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
   * Boolean setting row (slice 4): announces as a switch, so
   * TalkBack speaks on/off from `selected` alongside the visible
   * Ativado/Desativado value. Spoken only, zero visual change.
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
                    ? theme.effects.gradientEnabled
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
      {toggle && theme.components.switchStyle !== "none" ? (
        <ThemeSwitch on={selected ?? false} />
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
      {...press.handlers}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      onPress={onPress}
      accessibilityRole={toggle ? "switch" : "button"}
      accessibilityLabel={accessibilityLabel ?? [label, subtitle, value].filter(Boolean).join(": ")}
      accessibilityState={
        toggle
          ? switchAccessibilityState(selected ?? false)
          : selected === undefined
            ? undefined
            : { selected }
      }
    >
      <Animated.View style={[styles.row, press.style]}>{content}</Animated.View>
    </Pressable>
  );
});

/**
 * Authentic switch visual for toggle rows, per theme system:
 * One UI pill switch (blue track), MD3 switch (52x32, outline
 * track off / primary track + check thumb on), iOS switch
 * (51x31, system green), minimalist flat hairline. The print
 * theme keeps its text-only row (switchStyle "none"). Meaning is
 * never color alone: the Ativado/Desativado value text and the
 * switch accessibility state stay.
 */
function ThemeSwitch({ on }: { on: boolean }) {
  const theme = useTheme();
  const style = theme.components.switchStyle;
  const trackOn = style === "ios" ? "#34C759" : theme.colors.filledButton;
  const trackOff =
    style === "material" ? theme.colors.surfaceContainerHighest : theme.colors.surfaceVariant;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 52,
        height: 32,
        borderRadius: theme.shape.full,
        borderCurve: theme.effects.cornerCurve,
        backgroundColor: on ? trackOn : trackOff,
        borderWidth: style === "material" || style === "flat" ? 2 : 1,
        borderColor: on ? trackOn : style === "flat" ? theme.colors.outline : theme.colors.outline,
        justifyContent: "center",
        paddingHorizontal: 3,
        alignItems: on ? "flex-end" : "flex-start",
        flexShrink: 0,
      }}
    >
      <View
        style={{
          width:
            style === "material"
              ? on
                ? theme.components.switchHandleOn
                : theme.components.switchHandleOff
              : 24,
          height:
            style === "material"
              ? on
                ? theme.components.switchHandleOn
                : theme.components.switchHandleOff
              : 24,
          borderRadius: 12,
          backgroundColor: on
            ? style === "material"
              ? theme.colors.onFilledButton
              : "#FFFFFF"
            : style === "material"
              ? theme.colors.outline
              : "#FFFFFF",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {on && style === "material" ? (
          <Icon name="check" size={16} color={theme.colors.filledButton} />
        ) : null}
      </View>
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
