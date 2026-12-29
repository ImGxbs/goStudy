/**
 * Configurações — sketch B "Grade de ajustes" (Gabriel chose B,
 * 2026-12-29, "segue os padrões do app"): wide theme hero with the
 * current theme checked (tap opens a GlassSheet with all 9 options
 * at full name — the old 4-column swatch grid truncated them), a
 * 2xN vivid grade with the real value on every tile (Fonte/Idioma,
 * Meus dados/IA, Descoberta/Plano, 1ª vitória/Sobre), Perfil as a
 * quiet pill, and the fixed Movimento e vibração bar above the
 * island (setup B pattern, focus-owned, pathname /settings).
 * No floating gear — the island is the floating layer. Sections
 * behind the tiles open unchanged; nothing was removed.
 */
import { useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { SYSTEM_THEME_ID, themes, type AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";

const PROFILE_TEST_ID = "settings-profile-pill";
const THEME_HERO_TEST_ID = "settings-theme-hero";
const tileTestId = (id: SettingsHubSection) => `settings-tile-${id}`;
const themeTestId = (id: string) => `settings-theme-${id}`;

export type SettingsHubSection =
  | "font"
  | "language"
  | "data"
  | "ai"
  | "discovery"
  | "plan"
  | "firstwin"
  | "credits"
  | "profile"
  | "accessibility";

interface SettingsHubProps {
  themeId: string;
  systemDark: boolean;
  onSelectTheme: (themeId: string) => void;
  /** Real current values shown on the tiles/bar. */
  fontValue: string;
  languageValue: string;
  motionSummary: string;
  appVersion: string;
  onOpen: (section: SettingsHubSection) => void;
}

interface ThemeOption {
  id: string;
  nameKey: string;
  descriptionKey: string;
  gradient: readonly [string, string];
}

function themeOptions(systemDark: boolean): ThemeOption[] {
  return [
    ...themes.map((option) => ({
      id: option.id,
      nameKey: option.nameKey,
      descriptionKey: option.descriptionKey,
      gradient: option.areas.home.gradient,
    })),
    {
      id: SYSTEM_THEME_ID,
      nameKey: "settings.themeSystem",
      descriptionKey: "settings.themeSystemDesc",
      gradient: systemDark ? ["#0B57D0", "#7FB8FF"] : ["#7FB8FF", "#DCEBFF"],
    },
  ];
}

function Tile({
  area,
  icon,
  title,
  value,
  testID,
  neutral = false,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  value: string;
  testID: string;
  neutral?: boolean | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const titleColor = neutral ? theme.colors.onSurface : area.onContainer;
  const valueColor = neutral ? theme.colors.onSurfaceMuted : area.onContainerMuted;
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, value].join(". ")}
      style={{ flex: 1, minWidth: 0, minHeight: 132 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface
          area={area}
          decorativeIcon={icon}
          vivid={!neutral}
          emphasis={neutral ? "supporting" : undefined}
          style={{ flex: 1 }}
        >
          <View
            style={{
              flex: 1,
              paddingHorizontal: 16,
              paddingVertical: 16,
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <GlassIconTile area={area} icon={icon} />
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: titleColor,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {title}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: valueColor,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "500",
                }}
              >
                {value}
              </Text>
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}

export function SettingsHub({
  themeId,
  systemDark,
  onSelectTheme,
  fontValue,
  languageValue,
  motionSummary,
  appVersion,
  onOpen,
}: SettingsHubProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [themeSheet, setThemeSheet] = useState(false);
  const profilePress = usePressMotion({ haptic: "light" });
  const themePress = usePressMotion({ haptic: "light" });
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  const options = themeOptions(systemDark);
  const current = options.find((option) => option.id === themeId) ?? options[0]!;
  const currentName = t(current.nameKey);

  // Fixed Movimento bar above the island (setup B pattern).
  // Focus-owned + pathname-scoped: never leaks to another screen.
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/settings",
      hideHeader: false,
      footer: {
        label: t("settings.motionVibration"),
        actionLabel: t("declutter.settingsAdjust"),
        actionIcon: "motion-pause-outline",
        summaryTitle: t("settings.motionVibration"),
        summarySubtitle: motionSummary,
        busy: false,
        disabled: false,
        testID: "settings-motion-bar",
        onPress: () => openRef.current("accessibility"),
      },
    }),
    [motionSummary, t],
  );
  useOwnedQuestionChrome(chrome);

  const rows: {
    id: SettingsHubSection;
    area: AreaTokens;
    icon: IconName;
    title: string;
    value: string;
    neutral?: boolean;
  }[][] = [
    [
      {
        id: "font",
        area: theme.areas.home,
        icon: "format-title",
        title: t("declutter.settingsFont"),
        value: fontValue,
      },
      {
        id: "language",
        area: theme.areas.planning,
        icon: "translate",
        title: t("settings.language"),
        value: languageValue,
      },
    ],
    [
      {
        id: "data",
        area: theme.areas.study,
        icon: "database-outline",
        title: t("settings.myData"),
        value: t("declutter.settingsDataValue"),
      },
      {
        id: "ai",
        area: theme.areas.ai,
        icon: "creation",
        title: t("declutter.settingsAi"),
        value: t("declutter.settingsAiValue"),
      },
    ],
    [
      {
        id: "discovery",
        area: theme.areas.settings,
        icon: "compass-outline",
        title: t("declutter.settingsDiscovery"),
        value: t("declutter.settingsDiscoveryValue"),
      },
      {
        id: "plan",
        area: theme.areas.planning,
        icon: "calendar-check-outline",
        title: t("declutter.settingsPlan"),
        value: t("declutter.settingsPlanValue"),
      },
    ],
    [
      {
        id: "firstwin",
        area: theme.areas.study,
        icon: "star-outline",
        title: t("declutter.settingsFirstWin"),
        value: t("declutter.settingsFirstWinValue"),
      },
      {
        id: "credits",
        area: theme.areas.settings,
        icon: "information-outline",
        title: t("declutter.settingsAbout"),
        value: t("declutter.settingsVersionValue", { version: appVersion }),
        neutral: true,
      },
    ],
  ];

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <Pressable
          {...profilePress.handlers}
          testID={PROFILE_TEST_ID}
          onPress={() => onOpen("profile")}
          accessibilityRole="button"
          accessibilityLabel={t("settings.profile")}
          style={{ minHeight: 48 }}
        >
          <Animated.View
            style={[
              profilePress.style,
              {
                minHeight: 48,
                borderRadius: theme.shape.full,
                borderCurve: theme.effects.cornerCurve,
                borderWidth: theme.effects.cardBorderWidth,
                borderColor: theme.effects.translucent
                  ? theme.colors.glassBorder
                  : theme.colors.outlineVariant,
                backgroundColor: theme.colors.surfaceContainerLow,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 20,
                paddingVertical: 10,
              },
            ]}
          >
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label,
                fontWeight: "800",
              }}
            >
              {t("settings.profile")}
            </Text>
            <Icon name="chevron-right" size={18} color={theme.colors.onSurfaceMuted} />
          </Animated.View>
        </Pressable>
      </View>

      <Pressable
        {...themePress.handlers}
        testID={THEME_HERO_TEST_ID}
        onPress={() => setThemeSheet(true)}
        accessibilityRole="button"
        accessibilityLabel={[
          t("settings.theme"),
          currentName,
          t("declutter.settingsThemeCount", { count: options.length }),
        ].join(". ")}
        style={{ minHeight: 132 }}
      >
        <Animated.View style={themePress.style}>
          <GradientSurface area={theme.areas.ai} decorativeIcon="palette-outline" vivid>
            <View style={{ padding: 18, gap: theme.spacing.sm }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: theme.spacing.md,
                }}
              >
                <Text
                  style={{
                    color: theme.areas.ai.onContainerMuted,
                    fontSize: typography.caption,
                    fontWeight: "800",
                    letterSpacing: 1,
                    textTransform: "uppercase",
                  }}
                >
                  {t("settings.theme")}
                </Text>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{ flexDirection: "row", gap: 6 }}
                >
                  {options.map((option) => (
                    <View
                      key={option.id}
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 5,
                        backgroundColor: option.gradient[0],
                        borderWidth: option.id === themeId ? 2 : 0,
                        borderColor: theme.areas.ai.onContainer,
                      }}
                    />
                  ))}
                </View>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
                <Text
                  numberOfLines={2}
                  style={{
                    flexShrink: 1,
                    minWidth: 0,
                    color: theme.areas.ai.onContainer,
                    fontSize: typography.heading + 6,
                    lineHeight: (typography.heading + 6) * 1.15,
                    fontWeight: "800",
                  }}
                >
                  {currentName}
                </Text>
                <Icon name="check" size={24} color={theme.areas.ai.onContainer} />
              </View>
              <Text
                style={{
                  color: theme.areas.ai.onContainerMuted,
                  fontSize: typography.label,
                  fontWeight: "500",
                }}
              >
                {t("declutter.settingsThemeCount", { count: options.length })}
              </Text>
            </View>
          </GradientSurface>
        </Animated.View>
      </Pressable>

      {rows.map((row) => (
        <CardRow key={row.map((tile) => tile.id).join("-")}>
          {row.map((tile) => (
            <Tile
              key={tile.id}
              area={tile.area}
              icon={tile.icon}
              title={tile.title}
              value={tile.value}
              neutral={tile.neutral}
              testID={tileTestId(tile.id)}
              onPress={() => onOpen(tile.id)}
            />
          ))}
        </CardRow>
      ))}

      <GlassSheet
        visible={themeSheet}
        onClose={() => setThemeSheet(false)}
        closeLabel={t("settings.theme")}
      >
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 10, paddingBottom: 8 }}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {t("settings.theme")}
            </Text>
            {options.map((option) => {
              const selected = option.id === themeId;
              return (
                <Pressable
                  key={option.id}
                  testID={themeTestId(option.id)}
                  onPress={() => {
                    onSelectTheme(option.id);
                    setThemeSheet(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected, checked: selected }}
                  accessibilityLabel={[t(option.nameKey), t(option.descriptionKey)].join(". ")}
                  style={{ minHeight: 56 }}
                >
                  <View
                    style={{
                      minHeight: 56,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 14,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: theme.shape.medium,
                      borderCurve: theme.effects.cornerCurve,
                      borderWidth: selected ? 2 : theme.effects.cardBorderWidth,
                      borderColor: selected ? theme.colors.primary : theme.colors.outlineVariant,
                      backgroundColor: theme.colors.surfaceContainerLow,
                    }}
                  >
                    <LinearGradient
                      colors={[option.gradient[0], option.gradient[1]]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={{ width: 44, height: 44, borderRadius: 12 }}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text
                        style={{
                          color: theme.colors.onSurface,
                          fontSize: typography.label + 2,
                          fontWeight: "800",
                        }}
                      >
                        {t(option.nameKey)}
                      </Text>
                      <Text
                        style={{
                          color: theme.colors.onSurfaceMuted,
                          fontSize: typography.caption + 1,
                          fontWeight: "500",
                        }}
                      >
                        {t(option.descriptionKey)}
                      </Text>
                    </View>
                    {selected ? <Icon name="check" size={22} color={theme.colors.primary} /> : null}
                  </View>
                </Pressable>
              );
            })}
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
              }}
            >
              {t("settings.themeNote")}
            </Text>
          </View>
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
