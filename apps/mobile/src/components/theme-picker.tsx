import { LinearGradient } from "expo-linear-gradient";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { SYSTEM_THEME_ID, resolveTheme, themes, type Theme } from "@study-platform/theme";

import { usePressMotion } from "../motion";
import { useTheme, useTypography } from "../theme-context";
import { Icon } from "./icon";

/**
 * Stage 10 theme picker: each option is a live mini-preview (hero,
 * two area cards, island) rendered from that theme's own tokens, so
 * the user sees the character before tapping. Tapping applies
 * instantly via the UI store; persistence is the caller's job.
 * Selection is check icon + border + accessibility state, never
 * color alone. Appearance only — structure never changes.
 */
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
  const options: { id: string; nameKey: string; descriptionKey: string; preview: Theme }[] = [
    {
      id: SYSTEM_THEME_ID,
      nameKey: "settings.themeSystem",
      descriptionKey: "settings.themeSystemDesc",
      preview: resolveTheme(SYSTEM_THEME_ID, systemDark),
    },
    ...themes.map((theme) => ({
      id: theme.id,
      nameKey: theme.nameKey,
      descriptionKey: theme.descriptionKey,
      preview: theme,
    })),
  ];
  return (
    <View style={styles.grid}>
      {options.map((option) => (
        <ThemeOption
          key={option.id}
          label={t(option.nameKey)}
          description={t(option.descriptionKey)}
          preview={option.preview}
          selected={option.id === selectedId}
          onPress={() => onSelect(option.id)}
        />
      ))}
    </View>
  );
}

function ThemeOption({
  label,
  description,
  preview,
  selected,
  onPress,
}: {
  label: string;
  description: string;
  preview: Theme;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  const c = preview.colors;
  return (
    <Animated.View style={[styles.optionWrap, press.style]}>
      <Pressable
        onPress={onPress}
        {...press.handlers}
        accessibilityRole="button"
        accessibilityState={{ selected, checked: selected }}
        accessibilityLabel={[label, description].join(". ")}
        style={[
          styles.option,
          {
            backgroundColor: theme.colors.surface,
            borderColor: selected ? theme.colors.primary : theme.colors.divider,
            borderWidth: selected ? 2 : 1,
            borderRadius: theme.shape.large,
          },
        ]}
      >
        {/* Mini mock: canvas, hero gradient, two cards, island. */}
        <View
          style={[
            styles.mock,
            { backgroundColor: c.background, borderRadius: preview.shape.medium },
          ]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {preview.effects.ambientColors.length > 0 ? (
            <LinearGradient
              colors={[...preview.effects.ambientColors] as [string, string, ...string[]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.mockAmbient, { opacity: preview.effects.ambientOpacity }]}
            />
          ) : null}
          <LinearGradient
            colors={[preview.areas.home.gradient[0], preview.areas.home.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.mockHero, { borderRadius: preview.shape.card }]}
          >
            <View
              style={[
                styles.mockTile,
                {
                  backgroundColor: preview.areas.home.glassSurface,
                  borderColor: preview.areas.home.glassBorder,
                  borderRadius: preview.shape.small,
                },
              ]}
            >
              <Icon name="play" size={14} color={preview.areas.home.onContainer} />
            </View>
            <View
              style={[
                styles.mockBar,
                { backgroundColor: preview.areas.home.onContainer, width: "62%" },
              ]}
            />
            <View
              style={[
                styles.mockBarThin,
                { backgroundColor: preview.areas.home.onContainerMuted, width: "42%" },
              ]}
            />
          </LinearGradient>
          <View style={styles.mockRow}>
            <LinearGradient
              colors={[preview.areas.study.gradient[0], preview.areas.study.gradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.mockCard, { borderRadius: preview.shape.card }]}
            />
            <LinearGradient
              colors={[preview.areas.practice.gradient[0], preview.areas.practice.gradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.mockCard, { borderRadius: preview.shape.card }]}
            />
          </View>
          <View
            style={[
              styles.mockIsland,
              {
                backgroundColor: c.islandSurface,
                borderColor: c.islandBorder,
                borderWidth: preview.components.navigationBorderWidth,
                borderRadius: preview.shape.island,
              },
            ]}
          >
            <View style={[styles.mockSegment, { backgroundColor: c.islandSelected }]} />
            <View style={[styles.mockDot, { backgroundColor: c.onSurfaceMuted }]} />
            <View style={[styles.mockDot, { backgroundColor: c.onSurfaceMuted }]} />
            <View style={[styles.mockDot, { backgroundColor: c.onSurfaceMuted }]} />
          </View>
        </View>
        <View style={styles.texts}>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label,
              fontWeight: "700",
            }}
          >
            {label}
          </Text>
          <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption }}>
            {description}
          </Text>
        </View>
        {selected ? (
          <View style={[styles.check, { backgroundColor: theme.colors.primary }]}>
            <Icon name="check" size={16} color={theme.colors.onPrimary} />
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  // maxWidth: 9 options = odd last row; without the cap it grew
  // into a full-width giant preview.
  optionWrap: { width: "47%", flexGrow: 1, maxWidth: "49%" },
  option: {
    minHeight: 48,
    padding: 10,
    gap: 8,
  },
  mock: { padding: 8, gap: 6, overflow: "hidden" },
  mockAmbient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  mockHero: { padding: 8, gap: 5, minHeight: 64, justifyContent: "flex-end" },
  mockTile: {
    width: 24,
    height: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  mockBar: { height: 7, borderRadius: 4 },
  mockBarThin: { height: 5, borderRadius: 3 },
  mockRow: { flexDirection: "row", gap: 6 },
  mockCard: { flex: 1, height: 34 },
  mockIsland: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  mockSegment: { width: 26, height: 12, borderRadius: 999 },
  mockDot: { width: 8, height: 8, borderRadius: 999 },
  // No paddingRight: the check badge overlays the mock corner,
  // not the texts; reserving 22dp squeezed label/description.
  texts: { gap: 2 },
  check: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
});
