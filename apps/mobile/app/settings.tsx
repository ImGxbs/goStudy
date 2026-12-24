import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Share, StyleSheet, Text, useColorScheme, View } from "react-native";
import { useTranslation } from "react-i18next";

import { FONT_SCALE_OPTIONS, nearestFontScale } from "@study-platform/core";
import { SUPPORTED_LOCALES, type Locale } from "@study-platform/i18n";
import { SYSTEM_THEME_ID, themes } from "@study-platform/theme";

import { AiSettingsSection } from "../src/components/ai/ai-settings-section";
import { YouTubeSettingsSection } from "../src/components/discovery/youtube-settings-section";
import { AppButton } from "../src/components/app-button";
import { Card } from "../src/components/card";
import { DataSaverSettingsCard } from "../src/components/data-saver-card";
import { OfflinePackCard } from "../src/components/practice/offline-pack-card";
import { AccessibilityPresetsCard, WidgetCard } from "../src/components/product/slice7-cards";
import { useSectionParam } from "../src/components/hub";
import { Icon } from "../src/components/icon";
import { Notice } from "../src/components/learning/shared";
import { ListRow, NavGroup } from "../src/components/list-row";
import { Screen } from "../src/components/screen";
import { ThemePicker } from "../src/components/theme-picker";
import {
  BackupSettingsCard,
  DiagnosticsSettingsCard,
  FsrsSettingsCard,
  YouTubeRefreshCard,
} from "../src/components/refinement/slice-d-cards";
import { IfThenPlanSettingsCard } from "../src/components/retention/retention-cards";
import { exportFirstWinFunnelText } from "../src/first-win/first-win-service";
import { listProfiles } from "../src/services/profile-service";
import { FONT_SCALE_LABEL_KEYS, type AppSettings } from "../src/services/settings-logic";
import { applyStoredSettings, saveSettings } from "../src/services/settings-service";
import { useUiStore } from "../src/store/ui-store";
import { useTheme, useTypography } from "../src/theme-context";

const LOCALE_LABEL_KEYS: Record<Locale, string> = {
  "pt-BR": "settings.languagePtBr",
  "en-US": "settings.languageEnUs",
};

/** Hub section ids — Home shortcuts deep-link with these exact values. */
const SETTINGS_SECTIONS = [
  "language",
  "theme",
  "font",
  "profile",
  "ai",
  "discovery",
  "accessibility",
  "credits",
  // Slice D: automatic backup, FSRS scheduling, YouTube refresh.
  "data",
  // Primeira vitória: preview replay + local funnel export.
  "firstwin",
  // Theory item 2: if–then plan + today's rest, one-tap editable.
  "plan",
] as const;

const CREDITS_ICON = "bank-outline";

/** Deep-section header titles (Direction A): title = section. */
const SETTINGS_SECTION_TITLES: Record<(typeof SETTINGS_SECTIONS)[number], string> = {
  language: "settings.language",
  theme: "settings.theme",
  font: "settings.fontScale",
  profile: "settings.profile",
  ai: "ai.settingsTitle",
  discovery: "discovery.settingsTitle",
  accessibility: "settings.accessibility",
  credits: "settings.credits",
  data: "refinement2d.dataTitle",
  firstwin: "firstWin.settingsTitle",
  plan: "retention.planSettingsTitle",
};

const CREDIT_SOURCES = [
  {
    icon: "bank-outline",
    titleKey: "settings.creditsExpandedTitle",
    bodyKey: "settings.creditsExpandedBody",
  },
  {
    icon: "school-outline",
    titleKey: "settings.creditsEnemTitle",
    bodyKey: "settings.creditsEnemBody",
  },
  {
    icon: "help-circle-outline",
    titleKey: "settings.creditsOpentdbTitle",
    bodyKey: "settings.creditsOpentdbBody",
  },
  {
    icon: "translate",
    titleKey: "settings.creditsMmmluTitle",
    bodyKey: "settings.creditsMmmluBody",
  },
  {
    icon: "help-circle-outline",
    titleKey: "settings.creditsTriviaTitle",
    bodyKey: "settings.creditsTriviaBody",
  },
  {
    icon: "scale-balance",
    titleKey: "settings.creditsOabTitle",
    bodyKey: "settings.creditsOabBody",
  },
  {
    icon: "laptop",
    titleKey: "settings.creditsPoscompTitle",
    bodyKey: "settings.creditsPoscompBody",
  },
  {
    icon: "youtube",
    titleKey: "settings.creditsYoutubeTitle",
    bodyKey: "settings.creditsYoutubeBody",
  },
  { icon: "creation", titleKey: "settings.creditsAiTitle", bodyKey: "settings.creditsAiBody" },
] as const;

/**
 * Settings system (Stage 3; AI BYOK section Stage 6): language, theme
 * (registry-driven), font scale, active profile. Changes apply
 * immediately via the UI store and persist to device meta + active
 * profile preferences.
 *
 * UI pass 2 (card hub): opens as a 2-column grid of cards
 * (Idioma, Tema, Tamanho da fonte, Perfil, IA), each showing its
 * current value; tapping one opens only that section (route param
 * `section`) with a back-to-hub bar — no long page to scroll hunting.
 * Presentation/navigation only; changes/persistence untouched.
 *
 * Declutter (Gabriel approved 2026-12-22): Settings is no longer a
 * tab — it is a stack screen pushed over the tabs (gear on Home,
 * Progresso > Mais, deep links like /settings?section=discovery).
 * The hub shows a back row (ui.back) that pops the stack, falling
 * back to Início if it was somehow opened with no history.
 */
export default function SettingsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const themeId = useUiStore((state) => state.themeId);
  const fontScale = useUiStore((state) => state.fontScale);
  const setLocale = useUiStore((state) => state.setLocale);
  const setThemeId = useUiStore((state) => state.setThemeId);
  const setFontScale = useUiStore((state) => state.setFontScale);
  const reduceMotion = useUiStore((state) => state.reduceMotion);
  const setReduceMotion = useUiStore((state) => state.setReduceMotion);
  const hapticsEnabled = useUiStore((state) => state.hapticsEnabled);
  const setHapticsEnabled = useUiStore((state) => state.setHapticsEnabled);
  const feedbackSoundEnabled = useUiStore((state) => state.feedbackSoundEnabled);
  const setFeedbackSoundEnabled = useUiStore((state) => state.setFeedbackSoundEnabled);
  const { section, open, close } = useSectionParam(SETTINGS_SECTIONS);
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const [activeProfileName, setActiveProfileName] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      applyStoredSettings().catch(() => undefined);
      listProfiles()
        .then((result) => {
          if (cancelled) return;
          const active = result.profiles.find((profile) => profile.id === result.activeId);
          setActiveProfileName(active?.displayName ?? null);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const persist = (changes: Partial<AppSettings>) => {
    // The UI already applied the change; a failed write would
    // silently revert on restart, so say so.
    void saveSettings(changes)
      .then(() => setInlineError(null))
      .catch(() => setInlineError(t("profiles.errorGeneric")));
  };

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.xl },
    options: { gap: theme.spacing.xs },
    note: {
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      flexShrink: 1,
    },
    notice: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    preview: {
      backgroundColor: theme.colors.surfaceVariant,
      borderRadius: theme.shape.medium,
      padding: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    previewText: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    creditTitle: {
      color: theme.areas.study.onContainer,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    previewHeading: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
  });

  const systemDark = useColorScheme() !== "light";
  const currentTheme = themes.find((option) => option.id === themeId);
  const currentThemeLabel =
    themeId === SYSTEM_THEME_ID
      ? t("settings.themeSystem")
      : currentTheme
        ? t(currentTheme.nameKey)
        : undefined;
  const currentFontLabelKey = FONT_SCALE_LABEL_KEYS[String(nearestFontScale(fontScale))];

  if (section !== null) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={t(SETTINGS_SECTION_TITLES[section])}
        backAction={{ label: t("hub.backToHub"), onPress: close }}
      >
        <View style={styles.sections}>
          {inlineError ? (
            <Notice tone="error" icon="alert-circle-outline" text={inlineError} />
          ) : null}
          {section === "language" ? (
            <Card backgroundColor={theme.areas.home.container}>
              <View style={styles.options}>
                {SUPPORTED_LOCALES.map((option) => (
                  <ListRow
                    key={option}
                    icon="translate"
                    label={t(LOCALE_LABEL_KEYS[option])}
                    selected={option === locale}
                    onPress={() => {
                      setLocale(option);
                      persist({ locale: option });
                    }}
                  />
                ))}
              </View>
            </Card>
          ) : null}

          {section === "theme" ? (
            <Card backgroundColor={theme.areas.practice.container}>
              <ThemePicker
                selectedId={themeId}
                systemDark={systemDark}
                onSelect={(nextThemeId) => {
                  setThemeId(nextThemeId);
                  persist({ themeId: nextThemeId });
                }}
              />
              <View style={styles.notice}>
                <Icon name="information-outline" size={22} color={theme.areas.practice.accent} />
                <Text style={[styles.note, { color: theme.areas.practice.onContainerMuted }]}>
                  {t("settings.themeNote")}
                </Text>
              </View>
            </Card>
          ) : null}

          {section === "font" ? (
            <Card backgroundColor={theme.areas.planning.container}>
              <View style={styles.options}>
                {FONT_SCALE_OPTIONS.map((option) => {
                  const labelKey = FONT_SCALE_LABEL_KEYS[String(option)];
                  return (
                    <ListRow
                      key={option}
                      icon="format-size"
                      label={labelKey ? t(labelKey) : String(option)}
                      selected={option === nearestFontScale(fontScale)}
                      onPress={() => {
                        setFontScale(option);
                        persist({ fontScale: option });
                      }}
                    />
                  );
                })}
              </View>
              <View style={styles.preview} accessibilityLabel={t("settings.fontScaleNote")}>
                <Text style={styles.previewHeading}>{t("settings.fontScale")}</Text>
                <Text style={styles.previewText}>{t("settings.fontScaleNote")}</Text>
              </View>
            </Card>
          ) : null}

          {section === "profile" ? (
            <Card backgroundColor={theme.areas.settings.container}>
              {/* Name as subtitle: as right-side value, a long
                  profile name squeezed label+value into mid-word
                  wraps at font scale 1.3. */}
              <ListRow
                icon="account-outline"
                label={t("settings.activeProfile")}
                subtitle={activeProfileName ?? t("settings.activeProfileNone")}
                onPress={() => router.push("/profiles")}
                accessibilityLabel={t("settings.manageProfiles")}
              />
              <AppButton
                label={t("settings.manageProfiles")}
                icon="account-edit-outline"
                variant="tonal"
                onPress={() => router.push("/profiles")}
              />
            </Card>
          ) : null}

          {section === "accessibility" ? (
            <>
              <AccessibilityPresetsCard />
              <Card backgroundColor={theme.areas.settings.container}>
                <View style={styles.options}>
                  <ListRow
                    icon="motion-pause-outline"
                    label={t("settings.reduceMotion")}
                    subtitle={t("settings.reduceMotionNote")}
                    value={t(reduceMotion ? "settings.motionOn" : "settings.motionOff")}
                    selected={reduceMotion}
                    onPress={() => {
                      setReduceMotion(!reduceMotion);
                      persist({ reduceMotion: !reduceMotion });
                    }}
                  />
                  <ListRow
                    icon="vibrate"
                    label={t("settings.haptics")}
                    value={t(hapticsEnabled ? "settings.motionOn" : "settings.motionOff")}
                    selected={hapticsEnabled}
                    onPress={() => {
                      setHapticsEnabled(!hapticsEnabled);
                      persist({ hapticsEnabled: !hapticsEnabled });
                    }}
                  />
                  <ListRow
                    icon="volume-high"
                    label={t("sessionViva.feedbackSound")}
                    subtitle={t("sessionViva.feedbackSoundNote")}
                    value={t(feedbackSoundEnabled ? "settings.motionOn" : "settings.motionOff")}
                    selected={feedbackSoundEnabled}
                    onPress={() => {
                      setFeedbackSoundEnabled(!feedbackSoundEnabled);
                      persist({ feedbackSoundEnabled: !feedbackSoundEnabled });
                    }}
                  />
                </View>
              </Card>
            </>
          ) : null}

          {section === "data" ? (
            <>
              <DataSaverSettingsCard />
              <OfflinePackCard />
              <BackupSettingsCard />
              <FsrsSettingsCard />
              <YouTubeRefreshCard />
              <DiagnosticsSettingsCard />
              <WidgetCard />
            </>
          ) : null}
          {section === "firstwin" ? (
            <Card backgroundColor={theme.areas.practice.container}>
              <Text style={[styles.note, { color: theme.areas.practice.onContainerMuted }]}>
                {t("firstWin.replayBody")}
              </Text>
              <AppButton
                label={t("firstWin.replayCta")}
                icon="play-outline"
                variant="tonal"
                onPress={() =>
                  router.push({ pathname: "/first-win" as never, params: { preview: "1" } })
                }
              />
              <Text style={[styles.note, { color: theme.areas.practice.onContainerMuted }]}>
                {t("firstWin.exportBody")}
              </Text>
              <AppButton
                label={t("firstWin.exportFunnel")}
                icon="share-variant-outline"
                variant="secondary"
                onPress={() =>
                  void exportFirstWinFunnelText()
                    .then(async (text) => {
                      if (text) await Share.share({ message: text });
                      else setInlineError(t("firstWin.funnelEmpty"));
                    })
                    .catch(() => setInlineError(t("profiles.errorGeneric")))
                }
              />
            </Card>
          ) : null}
          {section === "plan" ? <IfThenPlanSettingsCard /> : null}
          {section === "ai" ? <AiSettingsSection /> : null}
          {section === "discovery" ? <YouTubeSettingsSection /> : null}
          {section === "credits" ? (
            <Card backgroundColor={theme.areas.study.container}>
              {CREDIT_SOURCES.map((source) => (
                <View key={source.titleKey} style={styles.options}>
                  {/* Label-tier title: five heading-tier SectionHeaders
                      made credits read as five competing heroes. */}
                  <Text style={styles.creditTitle} accessibilityRole="header">
                    {t(source.titleKey)}
                  </Text>
                  <Text style={[styles.note, { color: theme.areas.study.onContainerMuted }]}>
                    {t(source.bodyKey)}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      transitionKey={section ?? "hub"}
      title={t("settings.heading")}
      subtitle={t("settings.subtitle")}
      backAction={{ label: t("ui.back"), onPress: goBack }}
    >
      <View style={styles.sections}>
        {inlineError ? (
          <Notice tone="error" icon="alert-circle-outline" text={inlineError} />
        ) : null}
        {/* Grouped navigation rows (Direction A): pure navigation
            with a current value is a 56dp ListRow, not a compact
            card; each row tints with its area accent. */}
        <NavGroup>
          <ListRow
            area={theme.areas.home}
            icon="translate"
            label={t("settings.language")}
            value={t(LOCALE_LABEL_KEYS[locale])}
            onPress={() => open("language")}
          />
          <ListRow
            area={theme.areas.practice}
            icon="palette-outline"
            label={t("settings.theme")}
            value={currentThemeLabel}
            onPress={() => open("theme")}
          />
          <ListRow
            area={theme.areas.planning}
            icon="format-size"
            label={t("settings.fontScale")}
            value={currentFontLabelKey ? t(currentFontLabelKey) : undefined}
            onPress={() => open("font")}
          />
          <ListRow
            area={theme.areas.settings}
            icon="account-outline"
            label={t("settings.profile")}
            subtitle={activeProfileName ?? t("settings.activeProfileNone")}
            onPress={() => open("profile")}
          />
          <ListRow
            area={theme.areas.settings}
            icon="motion-play-outline"
            label={t("settings.accessibility")}
            subtitle={t(reduceMotion ? "settings.reduceMotion" : "settings.haptics")}
            onPress={() => open("accessibility")}
          />
          <ListRow
            area={theme.areas.ai}
            icon="creation"
            label={t("ai.settingsTitle")}
            subtitle={t("ai.title")}
            onPress={() => open("ai")}
          />
          <ListRow
            area={theme.areas.study}
            icon="youtube"
            label={t("discovery.settingsTitle")}
            subtitle={t("discovery.lessonsTitle")}
            onPress={() => open("discovery")}
          />
          <ListRow
            area={theme.areas.settings}
            icon="backup-restore"
            label={t("refinement2d.dataTitle")}
            subtitle={t("refinement2d.dataSubtitle")}
            onPress={() => open("data")}
          />
          <ListRow
            area={theme.areas.planning}
            icon="clock-outline"
            label={t("retention.planSettingsTitle")}
            subtitle={t("retention.planSettingsSubtitle")}
            onPress={() => open("plan")}
          />
          <ListRow
            area={theme.areas.practice}
            icon="trophy-outline"
            label={t("firstWin.settingsTitle")}
            subtitle={t("firstWin.settingsSubtitle")}
            onPress={() => open("firstwin")}
          />
          <ListRow
            area={theme.areas.practice}
            icon={CREDITS_ICON}
            label={t("settings.credits")}
            subtitle={t("settings.creditsSubtitle")}
            onPress={() => open("credits")}
          />
        </NavGroup>

        <View style={styles.notice}>
          <Icon name="content-save-outline" size={22} color={theme.colors.primary} />
          <Text style={[styles.note, { color: theme.colors.onSurfaceMuted }]}>
            {t("settings.persistenceNote")}
          </Text>
        </View>
      </View>
    </Screen>
  );
}
