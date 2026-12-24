import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { memo } from "react";
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import { SYSTEM_THEME_ID, goStudyBrand, themes } from "@study-platform/theme";

import { useTheme } from "../theme-context";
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
 * border + accessibility state, never color alone.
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
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[label, description].join(". ")}
      style={styles.swatchWrap}
    >
      <View
        style={[
          styles.swatch,
          selected
            ? { borderWidth: 2, borderColor: theme.colors.onSurface }
            : { borderWidth: 2, borderColor: "transparent" },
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
          <View style={styles.check}>
            <Icon name="check" size={16} color={CHECK_COLOR} />
          </View>
        ) : null}
      </View>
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
