/**
 * Meus dados A+B merged sketch (Gabriel chose A+B, approved
 * the merged sketch, "Implementa" 2026-12-31): storage hero
 * with real measured segments (Banco/Figuras/Offline/Cache)
 * + bank state + Verificar atualizações, hub grid by task
 * (Cache/Backup/Aprendizagem/Aparelho), risk zone separated
 * at the end with Limpar banco local (its only address —
 * moved from Praticar → Offline), factory/empty hero that is
 * never empty, cache detail largest-first, confirmation with
 * Cancel first (inside ClearLocalBankSection).
 *
 * Every previous action keeps a home: cache categories +
 * Wi-Fi (Cache), offline pack + content pack (Cache →
 * Questões offline/Banco), backup (Backup), FSRS + YouTube
 * (Aprendizagem), diagnostics + widget + low-end (Aparelho).
 * Real counts/sizes only — segment math in my-data-logic.
 *
 * "Verificar correções" (OTA) lives on this main screen beside
 * "Verificar atualizações" (Gabriel, 2027-01-01): buried inside
 * Cache → Banco → bottom of the offline card, he never found it
 * and the update sheet could not be forced. The detail copy in
 * ContentPackCard stays as context there.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { usePressMotion } from "../../motion";
import {
  checkContentPacksNow,
  loadContentPackSnapshot,
  subscribeContentPacks,
  type ContentPackSnapshot,
} from "../../practice/content-pack-service";
import {
  loadOfflinePackSnapshot,
  subscribeOfflinePack,
  type OfflinePackSnapshot,
} from "../../practice/offline-pack-service";
import { loadAutoBackupConfig } from "../../refinement/refinement2d-service";
import {
  clearCacheCategory,
  loadCacheInventory,
  type CacheCategory,
} from "../../services/data-saver-service";
import { formatCacheSize } from "../../services/device-profile-logic";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import {
  checkOtaNow,
  loadOtaSnapshot,
  restartOtaNow,
  subscribeOta,
  type OtaSnapshot,
} from "../../services/ota-update-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { CacheCategoryRows, LowEndModeSection, WifiOnlyToggleRow } from "../data-saver-card";
import { GradientSurface } from "../gradient-surface";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { ListRow } from "../list-row";
import { OfflinePackCard } from "../practice/offline-pack-card";
import { ClearLocalBankSection } from "../practice/clear-local-bank-section";
import { loadLocalBankClearSummary } from "../../practice/clear-local-bank-service";
import { WidgetCard } from "../product/slice7-cards";
import {
  BackupSettingsCard,
  DiagnosticsSettingsCard,
  FsrsSettingsCard,
  YouTubeRefreshCard,
} from "../refinement/slice-d-cards";
import {
  clearableCacheBytes,
  sortLargestFirst,
  summarizeStorage,
  type StorageSegmentId,
} from "./my-data-logic";

const HERO_EMPHASIS = "hero" as const;
const CLEAR_ALL_TEST_ID = "my-data-clear-all-cache";
const CHECK_TEST_ID = "my-data-check-updates";
const OTA_CHECK_TEST_ID = "my-data-check-ota";
const OTA_RESTART_TEST_ID = "my-data-restart-ota";
const BACK_TEST_ID = "my-data-back";
const WIFI_TEST_ID = "my-data-wifi-adjust";
const RISK_TEST_ID = "my-data-risk-zone";
const segmentTestId = (id: StorageSegmentId) => `my-data-segment-${id}`;
const tileTestId = (id: MyDataDetail) => `my-data-tile-${id}`;

type MyDataDetail = "cache" | "backup" | "learning" | "device" | "offline";

const SEGMENT_LABEL_KEYS: Record<StorageSegmentId, string> = {
  bank: "myData.segmentBank",
  figures: "myData.segmentFigures",
  offline: "myData.segmentOffline",
  cache: "myData.segmentCache",
};

export function MyDataSection() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const wifiOnlyFills = useUiStore((state) => state.wifiOnlyFills);
  const [detail, setDetail] = useState<MyDataDetail | null>(null);
  const [content, setContent] = useState<ContentPackSnapshot>(() => loadContentPackSnapshot());
  const [offline, setOffline] = useState<OfflinePackSnapshot | null>(null);
  const [inventory, setInventory] = useState<CacheCategory[]>([]);
  const [backupEnabled, setBackupEnabled] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [ota, setOta] = useState<OtaSnapshot>(() => loadOtaSnapshot());
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaRestarting, setOtaRestarting] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [riskOpen, setRiskOpen] = useState(false);
  const [clearedOnce, setClearedOnce] = useState(false);
  const [wifiOpen, setWifiOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const mounted = useRef(true);

  const refreshOffline = useCallback(() => {
    loadOfflinePackSnapshot()
      .then((loaded) => {
        if (mounted.current) setOffline(loaded);
      })
      .catch((error) => logBestEffortFailure("my_data_offline_load_failed", error));
  }, []);
  const refreshInventory = useCallback(() => {
    loadCacheInventory()
      .then((loaded) => {
        if (mounted.current) setInventory(loaded);
      })
      .catch((error) => logBestEffortFailure("my_data_cache_load_failed", error));
  }, []);
  const refreshAll = useCallback(() => {
    if (mounted.current) setContent(loadContentPackSnapshot());
    refreshOffline();
    refreshInventory();
    setRefreshKey((key) => key + 1);
  }, [refreshInventory, refreshOffline]);

  useEffect(() => {
    mounted.current = true;
    refreshAll();
    loadAutoBackupConfig()
      .then((config) => {
        if (mounted.current) setBackupEnabled(config.enabled);
      })
      .catch(() => undefined);
    const unsubscribeContent = subscribeContentPacks(() => {
      if (mounted.current) setContent(loadContentPackSnapshot());
    });
    const unsubscribeOffline = subscribeOfflinePack(refreshOffline);
    const unsubscribeOta = subscribeOta(() => {
      if (mounted.current) setOta(loadOtaSnapshot());
    });
    return () => {
      mounted.current = false;
      unsubscribeContent();
      unsubscribeOffline();
      unsubscribeOta();
    };
  }, [refreshAll, refreshOffline]);

  const fetchedCounts = useMemo(
    () => ({
      fetchedClearable: offline?.clearableCount ?? 0,
      fetchedPreserved: offline?.preservedCount ?? 0,
      fetchedClearableBytes: offline?.clearableBytes ?? 0,
    }),
    [offline],
  );

  // Pack/figure bytes come from the clear summary's disk read
  // (same numbers the risk zone shows — one measurement).
  const disk = useMemo(() => {
    const summary = loadLocalBankClearSummary(fetchedCounts);
    return {
      packBytes: summary.packBytes,
      figureBytes: summary.figureBytes,
      figureCount: summary.figureCount,
    };
    // refreshKey forces a fresh disk read after checks/clears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchedCounts, refreshKey]);

  const storage = summarizeStorage({
    packBytes: disk.packBytes,
    figureBytes: disk.figureBytes,
    offlinePackBytes: offline?.packBytes ?? 0,
    cacheBytes: clearableCacheBytes(inventory),
  });
  const isFactory =
    content.version === 0 &&
    disk.packBytes === 0 &&
    disk.figureCount === 0 &&
    fetchedCounts.fetchedClearable === 0;

  const formatCount = (value: number) => new Intl.NumberFormat(i18n.language).format(value);
  const sizeLabel = (bytes: number): string => {
    const { value, unit } = formatCacheSize(bytes);
    const formatted = new Intl.NumberFormat(i18n.language, {
      maximumFractionDigits: 1,
    }).format(value);
    return `${formatted} ${unit}`;
  };
  const segmentBytes = (id: StorageSegmentId) =>
    storage.segments.find((segment) => segment.id === id)?.bytes ?? 0;
  const segmentColors: Record<StorageSegmentId, string> = {
    bank: theme.areas.practice.accent,
    figures: theme.areas.study.accent,
    offline: theme.areas.home.accent,
    cache: theme.areas.planning.accent,
  };

  const runCheck = () => {
    setChecking(true);
    void checkContentPacksNow()
      .catch((error) => logBestEffortFailure("my_data_check_failed", error))
      .finally(() => {
        if (mounted.current) setChecking(false);
        refreshAll();
      });
  };

  const runOtaCheck = () => {
    setOtaChecking(true);
    void checkOtaNow()
      .catch((error) => logBestEffortFailure("my_data_ota_check_failed", error))
      .finally(() => {
        if (mounted.current) {
          setOtaChecking(false);
          setOta(loadOtaSnapshot());
        }
      });
  };

  const otaStatusKey =
    ota.restartAvailable && ota.pendingUpdateId !== ota.dismissedUpdateId
      ? "contentPack.otaReady"
      : ota.status === "checking"
        ? "contentPack.otaChecking"
        : ota.status === "downloading"
          ? "contentPack.otaDownloading"
          : ota.status === "up-to-date"
            ? "contentPack.otaUpToDate"
            : ota.status === "waiting-wifi"
              ? "contentPack.otaWaitingWifi"
              : ota.status === "not-configured"
                ? "contentPack.otaNotConfigured"
                : ota.status === "unavailable-expo-go"
                  ? "contentPack.otaUnavailableExpoGo"
                  : ota.status === "unavailable-disabled"
                    ? "contentPack.otaUnavailableDisabled"
                    : ota.status === "error"
                      ? "contentPack.otaError"
                      : null;

  const clearAllCache = () => {
    const clearable = inventory.filter((category) => category.clearable && category.bytes > 0);
    Alert.alert(
      t("myData.clearAllCacheTitle"),
      t("myData.clearAllCacheBody", { size: sizeLabel(clearableCacheBytes(inventory)) }),
      [
        { text: t("contentPack.clearCancel"), style: "cancel" },
        {
          text: t("myData.clearAllCache"),
          style: "destructive",
          onPress: () => {
            setClearingCache(true);
            void Promise.all(clearable.map((category) => clearCacheCategory(category.id)))
              .catch((error) => logBestEffortFailure("my_data_clear_cache_failed", error))
              .finally(() => {
                if (mounted.current) setClearingCache(false);
                refreshInventory();
              });
          },
        },
      ],
    );
  };

  const styles = StyleSheet.create({
    group: { gap: 14 },
    hero: { padding: 18, gap: theme.spacing.sm },
    eyebrow: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    heroRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      justifyContent: "space-between",
      gap: theme.spacing.md,
    },
    heroTotal: {
      color: theme.areas.ai.onContainer,
      fontSize: typography.heading + 14,
      lineHeight: (typography.heading + 14) * 1.1,
      fontWeight: "800",
      flexShrink: 1,
    },
    heroState: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.caption + 1,
      lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
      fontWeight: "600",
      flexShrink: 1,
      textAlign: "right",
    },
    bar: { flexDirection: "row", gap: 4, height: 14 },
    barSegment: { borderRadius: 7, minWidth: 10 },
    legend: { flexDirection: "row", gap: 4 },
    legendItem: { flex: 1, minWidth: 0, gap: 1 },
    legendLabel: {
      color: theme.areas.ai.onContainer,
      fontSize: typography.caption,
      fontWeight: "800",
    },
    legendSize: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.caption,
      fontWeight: "500",
    },
    sectionLabel: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    sectionHint: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      fontWeight: "500",
    },
    labelRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.md,
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    risk: {
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: 1,
      borderColor: theme.colors.error,
      backgroundColor: theme.colors.errorContainer,
      padding: 16,
      gap: theme.spacing.sm,
    },
    riskTitle: {
      color: theme.colors.onErrorContainer,
      fontSize: typography.label + 2,
      fontWeight: "800",
    },
    riskBody: {
      color: theme.colors.onErrorContainer,
      fontSize: typography.caption + 1,
      fontWeight: "500",
    },
  });

  const heroState = isFactory
    ? t("myData.heroFactory", { count: formatCount(content.totalQuestions) })
    : offline
      ? t("myData.heroBank", {
          count: formatCount(content.totalQuestions),
          version: content.version,
          usable: formatCount(offline.usableCount),
          target: formatCount(offline.target),
        })
      : t("myData.heroBankNoOffline", {
          count: formatCount(content.totalQuestions),
          version: content.version,
        });

  const hero = (cacheDetail: boolean) => (
    <GradientSurface
      area={theme.areas.ai}
      decorativeIcon="database-outline"
      vivid
      emphasis={HERO_EMPHASIS}
    >
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>{t("myData.storage")}</Text>
        <View style={styles.heroRow}>
          <Text style={styles.heroTotal}>{sizeLabel(storage.totalBytes)}</Text>
          <Text style={styles.heroState}>
            {cacheDetail ? t("myData.cacheHeroNote") : heroState}
          </Text>
        </View>
        {storage.isEmpty ? (
          <>
            <View style={styles.bar}>
              <View style={[styles.barSegment, { flex: 1, backgroundColor: segmentColors.bank }]} />
            </View>
            <View style={styles.legend}>
              <View style={styles.legendItem}>
                <Text style={styles.legendLabel}>{t("myData.factorySegment")}</Text>
                <Text style={styles.legendSize}>{t("myData.factorySegmentNote")}</Text>
              </View>
            </View>
          </>
        ) : (
          <>
            <View
              style={styles.bar}
              accessible
              accessibilityLabel={t("myData.storageA11y", {
                total: sizeLabel(storage.totalBytes),
                bank: sizeLabel(segmentBytes("bank")),
                figures: sizeLabel(segmentBytes("figures")),
                offline: sizeLabel(segmentBytes("offline")),
                cache: sizeLabel(segmentBytes("cache")),
              })}
            >
              {storage.segments
                .filter((segment) => segment.bytes > 0)
                .map((segment) => (
                  <View
                    key={segment.id}
                    style={[
                      styles.barSegment,
                      {
                        flex: Math.max(segment.share, 0.04),
                        backgroundColor: segmentColors[segment.id],
                      },
                    ]}
                  />
                ))}
            </View>
            <View style={styles.legend}>
              {storage.segments.map((segment) => (
                <View key={segment.id} style={styles.legendItem}>
                  <Text style={styles.legendLabel} numberOfLines={1}>
                    {t(SEGMENT_LABEL_KEYS[segment.id])}
                  </Text>
                  <Text style={styles.legendSize} numberOfLines={1}>
                    {sizeLabel(segment.bytes)}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}
        {cacheDetail ? (
          <AppButton
            label={t("myData.clearAllCache")}
            variant="cta"
            busy={clearingCache}
            disabled={clearableCacheBytes(inventory) === 0}
            testID={CLEAR_ALL_TEST_ID}
            onPress={clearAllCache}
          />
        ) : (
          <>
            <AppButton
              label={isFactory ? t("myData.downloadPack") : t("contentPack.check")}
              icon={isFactory ? "download" : "refresh"}
              variant="cta"
              busy={checking}
              testID={CHECK_TEST_ID}
              onPress={runCheck}
            />
            <AppButton
              label={t("contentPack.otaCheck")}
              icon="refresh"
              variant="tonal"
              busy={otaChecking}
              disabled={otaRestarting}
              testID={OTA_CHECK_TEST_ID}
              accessibilityHint={t("contentPack.otaTitle")}
              onPress={runOtaCheck}
            />
            {otaStatusKey ? (
              <Text style={styles.heroState} accessibilityLiveRegion="polite">
                {t(otaStatusKey)}
              </Text>
            ) : null}
            {ota.restartAvailable ? (
              <AppButton
                label={t("contentPack.otaRestartNow")}
                icon="refresh"
                variant="cta"
                busy={otaRestarting}
                disabled={otaChecking}
                testID={OTA_RESTART_TEST_ID}
                onPress={() => {
                  setOtaRestarting(true);
                  void restartOtaNow()
                    .then((result) => {
                      if (result !== "restarting" && mounted.current) {
                        setOtaRestarting(false);
                        setOta(loadOtaSnapshot());
                      }
                    })
                    .catch((error) => {
                      logBestEffortFailure("my_data_ota_restart_failed", error);
                      if (mounted.current) setOtaRestarting(false);
                    });
                }}
              />
            ) : null}
          </>
        )}
        {!cacheDetail && content.status === "error" ? (
          <Text style={styles.heroState} accessibilityLiveRegion="polite">
            {t("contentPack.statusError")}
          </Text>
        ) : null}
        {!cacheDetail && content.status === "up-to-date" ? (
          <Text style={styles.heroState} accessibilityLiveRegion="polite">
            {t("contentPack.statusUpToDate")}
          </Text>
        ) : null}
      </View>
    </GradientSurface>
  );

  const backRow = (subtitleKey: string) => (
    <View style={styles.labelRow}>
      <Pressable
        testID={BACK_TEST_ID}
        onPress={() => setDetail(null)}
        accessibilityRole="button"
        accessibilityLabel={t("myData.back")}
        style={{ minHeight: 48, justifyContent: "center" }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Icon name="chevron-left" size={22} color={theme.colors.onSurface} />
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 2,
              fontWeight: "800",
            }}
          >
            {t("myData.back")}
          </Text>
        </View>
      </Pressable>
      <Text style={styles.sectionHint}>{t(subtitleKey)}</Text>
    </View>
  );

  if (detail === "cache") {
    const segmentRows = sortLargestFirst(storage.segments.map((segment) => ({ ...segment })));
    return (
      <View style={styles.group}>
        {backRow("myData.cacheSubtitle")}
        {hero(true)}
        <View style={styles.labelRow}>
          <Text style={styles.sectionLabel}>{t("myData.byCategory")}</Text>
          <Text style={styles.sectionHint}>{t("myData.largestFirst")}</Text>
        </View>
        <Card>
          {segmentRows.map((segment) => (
            <View key={segment.id} testID={segmentTestId(segment.id)}>
              <ListRow
                icon={
                  segment.id === "bank"
                    ? "database-outline"
                    : segment.id === "figures"
                      ? "image-outline"
                      : segment.id === "offline"
                        ? "cloud-download-outline"
                        : "cached"
                }
                label={
                  segment.id === "bank"
                    ? t("myData.bankRow")
                    : segment.id === "figures"
                      ? t("myData.figuresRow")
                      : segment.id === "offline"
                        ? t("myData.offlineRow")
                        : t("myData.cache")
                }
                subtitle={
                  segment.id === "bank"
                    ? t("myData.bankRowNote", { size: sizeLabel(segment.bytes) })
                    : segment.id === "figures"
                      ? t("myData.figuresRowNote", { size: sizeLabel(segment.bytes) })
                      : segment.id === "offline"
                        ? t("myData.offlineRowNote", {
                            size: sizeLabel(segment.bytes),
                            usable: formatCount(offline?.usableCount ?? 0),
                            target: formatCount(offline?.target ?? 0),
                          })
                        : sizeLabel(segment.bytes)
                }
                onPress={
                  segment.id === "bank" || segment.id === "offline"
                    ? () => setDetail("offline")
                    : segment.id === "figures"
                      ? () => {
                          setDetail(null);
                          setRiskOpen(true);
                        }
                      : undefined
                }
              />
            </View>
          ))}
        </Card>
        <Card>
          <Text style={styles.body}>{t("dataSaver.cacheNote")}</Text>
          <CacheCategoryRows
            inventory={inventory.filter((category) => category.id !== "questionBank")}
            onChanged={refreshInventory}
          />
          <Text style={styles.body}>{t("myData.contentRowsNote")}</Text>
        </Card>
        <Card>
          <ListRow
            icon="wifi"
            label={t(wifiOnlyFills ? "myData.wifiOn" : "myData.wifiOff")}
            subtitle={t(wifiOnlyFills ? "myData.wifiNote" : "myData.wifiOffNote")}
            value={t("myData.adjust")}
            testID={WIFI_TEST_ID}
            onPress={() => setWifiOpen((open) => !open)}
          />
          {wifiOpen ? <WifiOnlyToggleRow /> : null}
        </Card>
      </View>
    );
  }

  if (detail === "offline") {
    return (
      <View style={styles.group}>
        {backRow("myData.offlineSubtitle")}
        <OfflinePackCard />
      </View>
    );
  }
  if (detail === "backup") {
    return (
      <View style={styles.group}>
        {backRow("myData.backupSubtitle")}
        <BackupSettingsCard />
      </View>
    );
  }
  if (detail === "learning") {
    return (
      <View style={styles.group}>
        {backRow("myData.learningSubtitle")}
        <FsrsSettingsCard />
        <YouTubeRefreshCard />
      </View>
    );
  }
  if (detail === "device") {
    return (
      <View style={styles.group}>
        {backRow("myData.deviceSubtitle")}
        <DiagnosticsSettingsCard />
        <WidgetCard />
        <Card>
          <LowEndModeSection />
        </Card>
      </View>
    );
  }

  const tiles: {
    id: MyDataDetail;
    icon: IconName;
    title: string;
    value: string;
    container: string;
    onContainer: string;
    onContainerMuted: string;
  }[] = [
    {
      id: "cache",
      icon: "cached",
      title: t("myData.cache"),
      value:
        storage.totalBytes > 0
          ? t("myData.cacheValue", { size: sizeLabel(storage.totalBytes) })
          : t("myData.cacheEmptyValue"),
      container: theme.areas.study.container,
      onContainer: theme.areas.study.onContainer,
      onContainerMuted: theme.areas.study.onContainerMuted,
    },
    {
      id: "backup",
      icon: "backup-restore",
      title: t("myData.backup"),
      value: t(backupEnabled ? "myData.backupOn" : "myData.backupOff"),
      container: theme.areas.practice.container,
      onContainer: theme.areas.practice.onContainer,
      onContainerMuted: theme.areas.practice.onContainerMuted,
    },
    {
      id: "learning",
      icon: "school-outline",
      title: t("myData.learning"),
      value: t("myData.learningValue"),
      container: theme.areas.home.container,
      onContainer: theme.areas.home.onContainer,
      onContainerMuted: theme.areas.home.onContainerMuted,
    },
    {
      id: "device",
      icon: "cellphone",
      title: t("myData.device"),
      value: t("myData.deviceValue"),
      container: theme.areas.planning.container,
      onContainer: theme.areas.planning.onContainer,
      onContainerMuted: theme.areas.planning.onContainerMuted,
    },
  ];

  return (
    <View style={styles.group}>
      <Text style={styles.body}>{t("myData.subtitle")}</Text>
      {hero(false)}
      <View style={styles.labelRow}>
        <Text style={styles.sectionLabel}>{t("myData.byTask")}</Text>
        <Text style={styles.sectionHint}>{t("myData.tapTask")}</Text>
      </View>
      {[tiles.slice(0, 2), tiles.slice(2, 4)].map((row) => (
        <CardRow key={row.map((tile) => tile.id).join("-")}>
          {row.map((tile) => (
            <MyDataTile key={tile.id} tile={tile} onPress={() => setDetail(tile.id)} />
          ))}
        </CardRow>
      ))}
      {isFactory && !clearedOnce ? (
        <Card>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 2,
              fontWeight: "800",
            }}
          >
            {t("myData.factoryNoteTitle")}
          </Text>
          <Text style={styles.body}>{t("myData.factoryNoteBody")}</Text>
        </Card>
      ) : (
        <View style={styles.risk}>
          <Pressable
            testID={RISK_TEST_ID}
            onPress={() => setRiskOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: riskOpen }}
            accessibilityLabel={[t("myData.riskZone"), t("myData.riskBody")].join(". ")}
            style={{ minHeight: 48, justifyContent: "center" }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="alert-outline" size={20} color={theme.colors.onErrorContainer} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.riskTitle}>{t("myData.riskZone")}</Text>
                <Text style={styles.riskBody}>{t("myData.riskBody")}</Text>
              </View>
              <Icon
                name={riskOpen ? "chevron-up" : "chevron-down"}
                size={20}
                color={theme.colors.onErrorContainer}
              />
            </View>
          </Pressable>
          {riskOpen ? (
            <ClearLocalBankSection
              fetchedCounts={fetchedCounts}
              refreshKey={refreshKey}
              onCleared={() => {
                setClearedOnce(true);
                refreshAll();
              }}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

function MyDataTile({
  tile,
  onPress,
}: {
  tile: {
    id: MyDataDetail;
    icon: IconName;
    title: string;
    value: string;
    container: string;
    onContainer: string;
    onContainerMuted: string;
  };
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={tileTestId(tile.id)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[tile.title, tile.value].join(". ")}
      style={{ flex: 1, minWidth: 0, minHeight: 132 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <View
          style={{
            flex: 1,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            backgroundColor: tile.container,
            padding: 16,
            justifyContent: "space-between",
            gap: theme.spacing.md,
          }}
        >
          <Icon name={tile.icon} size={24} color={tile.onContainer} />
          <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={{
                color: tile.onContainer,
                fontSize: typography.label + 4,
                lineHeight: (typography.label + 4) * 1.2,
                fontWeight: "800",
              }}
            >
              {tile.title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: tile.onContainerMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                fontWeight: "500",
              }}
            >
              {tile.value}
            </Text>
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}
