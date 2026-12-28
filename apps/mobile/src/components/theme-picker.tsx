import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { memo, useLayoutEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import { SYSTEM_THEME_ID, goStudyBrand, themes } from "@study-platform/theme";

import { useReducedMotion } from "../motion";
import { useLowEndMode, useTheme } from "../theme-context";
import { resolveThemeTransition } from "../theme-transition-logic";
import { Icon } from "./icon";

/**
 * Theme picker, exact print geometry (generator
 * screen_configuracoes, PW920 / 2.23): four gradient swatches in
 * a row — goStudy (g gradient), Liquid Glass, Material 3, One
 * UI — 67dp tall, radius 16, 9dp gap, white 2dp border + check
 * on the selected swatch, 12sp label below (bold white when
 * selected, muted otherwise). The remaining real themes (system,
 * light variants, minimalist) follow in the same swatch grid so
 * nothing real is lost. Tapping applies instantly via the UI
 * store; persistence is the caller's job. Selection is check +
 * border + accessibility state, never color alone. Pilot C B
 * front 3: the root veil (theme-context) crossfades the surfaces
 * while the newly selected swatch settles with a subtle scale /
 * check fade in the destination theme's voice — hero and island
 * are under the Settings stack at tap time, so the visible swatch
 * carries the emphasis. State, check and ring are correct on
 * frame zero; only the settle is animated, and it never blocks
 * the next tap.
 *
 * Perf: one gradient per swatch (the old live mini-mock mounted
 * ~10 views and 3 gradients per option), memoized options, and
 * module-level geometry styles.
 */
interface SwatchOption {
  id: string;
  labelKey: string;
  descriptionKey: string;
  gradient: readonly [string, string];
}

const CHECK_COLOR = "#FFFFFF";

const PRINT_SWATCHES: SwatchOption[] = [
  {
    id: "initial-dark",
    labelKey: "settings.themeGoStudy",
    descriptionKey: "settings.themeGoStudyDesc",
    gradient: goStudyBrand.gGradient,
  },
  {
    id: "liquid-glass",
    labelKey: "settings.themeLiquidGlass",
    descriptionKey: "settings.themeLiquidGlassDesc",
    gradient: ["#1D4ED8", "#DB2777"],
  },
  {
    id: "material-dark",
    labelKey: "settings.themeMaterial3",
    descriptionKey: "settings.themeMaterialDarkDesc",
    gradient: ["#6750A4", "#D0BCFF"],
  },
  {
    id: "one-ui-dark",
    labelKey: "settings.themeOneUi",
    descriptionKey: "settings.themeOneUiDarkDesc",
    gradient: ["#0B57D0", "#7FB8FF"],
  },
];

export function ThemePicker({
  selectedId,
  systemDark,
  onSelect,
}: {
  selectedId: string;
  systemDark: boolean;
  onSelect: (themeId: string) => void;
}) {
  const { t } = useTranslation();
  const printIds = new Set(PRINT_SWATCHES.map((option) => option.id));
  const rest: SwatchOption[] = [
    {
      id: SYSTEM_THEME_ID,
      labelKey: "settings.themeSystem",
      descriptionKey: "settings.themeSystemDesc",
      gradient: systemDark ? ["#0B57D0", "#7FB8FF"] : ["#7FB8FF", "#DCEBFF"],
    },
    ...themes
      .filter((theme) => !printIds.has(theme.id))
      .map((theme) => ({
        id: theme.id,
        labelKey: theme.nameKey,
        descriptionKey: theme.descriptionKey,
        gradient: theme.areas.home.gradient,
      })),
  ];
  const renderRow = (options: SwatchOption[]) => (
    <View style={styles.row}>
      {options.map((option) => (
        <ThemeSwatch
          key={option.id}
          label={t(option.labelKey)}
          description={t(option.descriptionKey)}
          gradient={option.gradient}
          selected={option.id === selectedId}
          onPress={() => onSelect(option.id)}
        />
      ))}
      {/* Keep swatch width identical on a short last row. */}
      {options.length < 4
        ? Array.from({ length: 4 - options.length }, (_, index) => (
            <View key={index} style={styles.spacer} />
          ))
        : null}
    </View>
  );
  return (
    <View style={styles.grid}>
      {renderRow(PRINT_SWATCHES)}
      {renderRow(rest.slice(0, 4))}
      {rest.length > 4 ? renderRow(rest.slice(4)) : null}
    </View>
  );
}

const ThemeSwatch = memo(function ThemeSwatch({
  label,
  description,
  gradient,
  selected,
  onPress,
}: {
  label: string;
  description: string;
  gradient: readonly [string, string];
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Settle progress for the newly selected swatch: 1 = settled.
  // Starts settled so opening Settings never replays the emphasis;
  // only a false -> true selection change animates it.
  const settle = useRef(new Animated.Value(1)).current;
  const wasSelected = useRef(selected);
  // Layout effect: reset/start before paint, so the check never
  // flashes fully settled for one frame before the fade.
  useLayoutEffect(() => {
    const becameSelected = selected && !wasSelected.current;
    wasSelected.current = selected;
    if (!selected) {
      settle.stopAnimation();
      settle.setValue(1);
      return;
    }
    if (!becameSelected) return;
    // theme is already the destination theme (state swaps first),
    // so its id/motion carry the destination voice.
    const spec = resolveThemeTransition(theme.id, theme.motion, {
      reducedMotion: reduced,
      lowEnd,
    });
    if (spec.swatchEmphasis === "none") {
      settle.setValue(1);
      return;
    }
    settle.stopAnimation();
    settle.setValue(0);
    const animation = Animated.timing(settle, {
      toValue: 1,
      duration: spec.durationMs,
      easing: Easing.bezier(spec.curve[0], spec.curve[1], spec.curve[2], spec.curve[3]),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // theme/reduced/lowEnd are read at selection time on purpose:
    // later token churn must not replay the settle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, settle]);
  const spec = resolveThemeTransition(theme.id, theme.motion, {
    reducedMotion: reduced,
    lowEnd,
  });
  const scaleEmphasis = spec.swatchEmphasis === "scale";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[label, description].join(". ")}
      style={styles.swatchWrap}
    >
      <Animated.View
        style={[
          styles.swatch,
          selected
            ? { borderWidth: 2, borderColor: theme.colors.onSurface }
            : { borderWidth: 2, borderColor: "transparent" },
          scaleEmphasis
            ? {
                transform: [
                  {
                    scale: settle.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1],
                    }),
                  },
                ],
              }
            : null,
        ]}
      >
        <LinearGradient
          colors={[gradient[0], gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {selected ? (
          <Animated.View
            style={[
              styles.check,
              {
                opacity: settle,
                transform: scaleEmphasis
                  ? [
                      {
                        scale: settle.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.6, 1],
                        }),
                      },
                    ]
                  : [],
              },
            ]}
          >
            <Icon name="check" size={16} color={CHECK_COLOR} />
          </Animated.View>
        ) : null}
      </Animated.View>
      <Text
        style={[
          styles.label,
          {
            color: selected ? theme.colors.onSurface : theme.colors.onSurfaceMuted,
            fontWeight: selected ? "700" : "400",
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  grid: { gap: 16 },
  row: { flexDirection: "row", gap: 9 },
  swatchWrap: { flex: 1, minWidth: 0, gap: 8 },
  spacer: { flex: 1 },
  swatch: {
    height: 67,
    borderRadius: 16,
    overflow: "hidden",
  },
  check: { position: "absolute", top: 6, right: 8 },
  label: { fontSize: 12, textAlign: "center" },
});
