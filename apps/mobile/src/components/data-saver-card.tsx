/**
 * Pre-APK Slice 3 — Settings > Dados: data-saver + performance.
 *
 * Wi-Fi-only fills toggle, low-end mode override (auto/on/off with
 * the detection verdict shown honestly), and per-category cache
 * sizes with clear. Study content is never listed or cleared.
 * Changes apply immediately via the UI store and persist through
 * the same dual-write settings path as theme/font.
 */
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import {
  clearCacheCategory,
  loadCacheInventory,
  resetNetworkFillGateCache,
  type CacheCategory,
  type CacheCategoryId,
} from "../services/data-saver-service";
import { formatCacheSize, LOW_END_MODES, type LowEndMode } from "../services/device-profile-logic";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { saveSettings } from "../services/settings-service";
import { useUiStore } from "../store/ui-store";
import { useTheme, useTypography } from "../theme-context";
import { AppButton } from "./app-button";
import { Card } from "./card";
import { Chip } from "./chip";
import { ListRow } from "./list-row";
import { SectionHeader } from "./section-header";

const CACHE_LABEL_KEYS: Record<CacheCategoryId, string> = {
  lessonSearch: "dataSaver.cacheLessonSearch",
  aiCache: "dataSaver.cacheAi",
  discoveryMeta: "dataSaver.cacheDiscoveryMeta",
  tempExports: "dataSaver.cacheTemp",
  questionBank: "dataSaver.cacheQuestionBank",
  lessonsMeta: "dataSaver.cacheLessonsMeta",
  notesCards: "dataSaver.cacheNotesCards",
};

const LOW_END_LABEL_KEYS: Record<LowEndMode, string> = {
  auto: "dataSaver.lowEndAuto",
  on: "dataSaver.lowEndOn",
  off: "dataSaver.lowEndOff",
};

export function DataSaverSettingsCard() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const wifiOnlyFills = useUiStore((state) => state.wifiOnlyFills);
  const setWifiOnlyFills = useUiStore((state) => state.setWifiOnlyFills);
  const lowEndMode = useUiStore((state) => state.lowEndMode);
  const setLowEndMode = useUiStore((state) => state.setLowEndMode);
  const deviceWeak = useUiStore((state) => state.deviceWeak);
  const [inventory, setInventory] = useState<CacheCategory[]>([]);
  const [clearing, setClearing] = useState<CacheCategoryId | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    loadCacheInventory()
      .then(setInventory)
      .catch((error) => logBestEffortFailure("cache_inventory_failed", error));
  }, []);
  useEffect(refresh, [refresh]);

  const persist = (changes: Parameters<typeof saveSettings>[0]) => {
    void saveSettings(changes).catch(() => Alert.alert(t("profiles.errorGeneric")));
  };

  const sizeLabel = (category: CacheCategory): string => {
    if (category.bytes === 0) return t("dataSaver.cacheEmpty");
    const { value, unit } = formatCacheSize(category.bytes);
    const formatted = new Intl.NumberFormat(i18n.language, {
      maximumFractionDigits: 1,
    }).format(value);
    return t("dataSaver.cacheSize", { size: `${formatted} ${unit}`, count: category.count });
  };

  const confirmClear = (category: CacheCategory) => {
    Alert.alert(t("dataSaver.cacheClearConfirmTitle"), t("dataSaver.cacheClearConfirmBody"), [
      { text: t("practice.cancel"), style: "cancel" },
      {
        text: t("dataSaver.cacheClear"),
        style: "destructive",
        onPress: () => {
          setClearing(category.id);
          clearCacheCategory(category.id)
            .then(() => {
              setMessage(t("dataSaver.cacheCleared"));
              refresh();
            })
            .catch((error) => logBestEffortFailure("cache_clear_failed", error))
            .finally(() => setClearing(null));
        },
      },
    ]);
  };

  const styles = StyleSheet.create({
    group: { gap: theme.spacing.sm },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    cacheRow: { gap: theme.spacing.xs },
  });

  return (
    <Card>
      <SectionHeader
        icon="speedometer"
        title={t("dataSaver.title")}
        subtitle={t("dataSaver.subtitle")}
      />
      <View style={styles.group}>
        <ListRow
          icon="wifi"
          label={t("dataSaver.wifiOnly")}
          subtitle={t("dataSaver.wifiOnlyNote")}
          value={t(wifiOnlyFills ? "dataSaver.wifiOnlyOn" : "dataSaver.wifiOnlyOff")}
          selected={wifiOnlyFills}
          toggle
          onPress={() => {
            const next = !wifiOnlyFills;
            setWifiOnlyFills(next);
            resetNetworkFillGateCache();
            persist({ wifiOnlyFills: next });
          }}
        />
        <Text style={styles.body}>{t("dataSaver.lowEnd")}</Text>
        <Text style={styles.body}>{t("dataSaver.lowEndNote")}</Text>
        <View style={styles.chips}>
          {LOW_END_MODES.map((mode) => (
            <Chip
              key={mode}
              label={t(LOW_END_LABEL_KEYS[mode])}
              selected={lowEndMode === mode}
              onPress={() => {
                setLowEndMode(mode);
                persist({ lowEndMode: mode });
              }}
            />
          ))}
        </View>
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t(
            deviceWeak === null
              ? "dataSaver.lowEndDetectedUnknown"
              : deviceWeak
                ? "dataSaver.lowEndDetectedWeak"
                : "dataSaver.lowEndDetectedOk",
          )}
        </Text>
      </View>
      <View style={styles.group}>
        <SectionHeader icon="database-outline" title={t("dataSaver.cacheTitle")} />
        <Text style={styles.body}>{t("dataSaver.cacheNote")}</Text>
        <Text style={styles.body}>{t("dataSaver.cacheContentNote")}</Text>
        {inventory.map((category) => (
          <View key={category.id} style={styles.cacheRow}>
            <ListRow
              icon="cached"
              label={t(CACHE_LABEL_KEYS[category.id])}
              value={sizeLabel(category)}
            />
            {category.clearable ? (
              <AppButton
                label={t("dataSaver.cacheClear")}
                icon="delete-outline"
                variant="ghost"
                busy={clearing === category.id}
                disabled={category.bytes === 0}
                onPress={() => confirmClear(category)}
              />
            ) : null}
          </View>
        ))}
        {message ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {message}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}
