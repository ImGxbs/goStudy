/**
 * Offline question pack card (Praticar home + Settings > Dados).
 *
 * Shows, in one glance: usable/target count, pack size vs cap,
 * honest status (downloading / waiting for Wi-Fi / paused / ready),
 * and 1-tap download-now / pause / resume / clear. Download-now on
 * mobile data first shows the estimated size and asks — automatic
 * download never uses mobile data. No question content or answers
 * are ever rendered here.
 */
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  clearOfflinePack,
  downloadOfflinePackNow,
  loadOfflinePackSnapshot,
  maybeAutoTopUpOfflinePack,
  pauseOfflinePack,
  resumeOfflinePack,
  subscribeOfflinePack,
  type OfflinePackSnapshot,
} from "../../practice/offline-pack-service";
import { formatCacheSize } from "../../services/device-profile-logic";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EMPTY_STATE_ART, EmptyStateIllustration } from "../empty-state";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { ContentPackCard } from "./content-pack-card";

const PACK_ICON = "cloud-download-outline" as const;
const DOWNLOAD_ICON = "download" as const;
const PAUSE_ICON = "pause" as const;
const PLAY_ICON = "play" as const;
const CLEAR_ICON = "delete-outline" as const;

export function OfflinePackCard({
  compact = false,
  headless = false,
}: {
  compact?: boolean;
  /** Mount only for the Wi-Fi-gated top-up check (Praticar slim
   * row collapsed); renders nothing. */
  headless?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const [snapshot, setSnapshot] = useState<OfflinePackSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(() => {
    loadOfflinePackSnapshot()
      .then((loaded) => {
        if (mounted.current) setSnapshot(loaded);
      })
      .catch((error) => logBestEffortFailure("offline_pack_card_load_failed", error));
  }, []);

  useEffect(() => {
    mounted.current = true;
    refresh();
    // Mounting Praticar/Settings is a top-up opportunity (goal just
    // chosen, Wi-Fi just reconnected, pack consumed). The service
    // gates on Wi-Fi/pause/target/backoff, so this is cheap and
    // never spends mobile data.
    void maybeAutoTopUpOfflinePack()
      .catch((error) => logBestEffortFailure("offline_pack_auto_topup_failed", error))
      .finally(refresh);
    const unsubscribe = subscribeOfflinePack(refresh);
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [refresh]);

  const sizeLabel = useCallback(
    (bytes: number): string => {
      const { value, unit } = formatCacheSize(bytes);
      const formatted = new Intl.NumberFormat(i18n.language, {
        maximumFractionDigits: 1,
      }).format(value);
      return `${formatted} ${unit}`;
    },
    [i18n.language],
  );

  if (!snapshot || headless) return null;

  const statusKey = !snapshot.hasGoal
    ? "offlinePack.statusNoGoal"
    : snapshot.running || snapshot.status === "downloading"
      ? "offlinePack.statusDownloading"
      : snapshot.paused
        ? "offlinePack.statusPaused"
        : snapshot.status === "ready"
          ? "offlinePack.statusReady"
          : snapshot.status === "error"
            ? "offlinePack.statusError"
            : snapshot.status === "exhausted"
              ? "offlinePack.statusExhausted"
              : snapshot.status === "capped"
                ? "offlinePack.statusCapped"
                : snapshot.network.unmetered
                  ? "offlinePack.statusPending"
                  : "offlinePack.statusPendingWifi";
  const remaining = Math.max(0, snapshot.target - snapshot.usableCount);
  const canDownload = snapshot.hasGoal && remaining > 0 && !snapshot.running;
  // "Offline em dia" (Piloto C B) only for the real ready state:
  // target met, nothing left. Exhausted (no new questions for
  // this goal) and capped (storage limit) are not "em dia" and
  // keep their own honest status copy, without the art/CTA.
  const offlineReady =
    snapshot.hasGoal &&
    snapshot.status === "ready" &&
    remaining === 0 &&
    !snapshot.running &&
    !snapshot.paused;

  const runAction = (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    void action()
      .catch((error) => logBestEffortFailure("offline_pack_action_failed", error))
      .finally(() => {
        if (mounted.current) setBusy(false);
        refresh();
      });
  };

  const onDownloadNow = () => {
    if (snapshot.needsMobileConsent) {
      Alert.alert(
        t("offlinePack.mobileConfirmTitle"),
        t("offlinePack.mobileConfirmBody", {
          download: sizeLabel(snapshot.estimatedDownloadBytes),
        }),
        [
          { text: t("practice.cancel"), style: "cancel" },
          {
            text: t("offlinePack.mobileConfirmAction"),
            onPress: () => runAction(downloadOfflinePackNow),
          },
        ],
      );
      return;
    }
    runAction(downloadOfflinePackNow);
  };

  const onClear = () => {
    Alert.alert(
      t("offlinePack.clearConfirmTitle"),
      t("offlinePack.clearConfirmBody", { count: snapshot.clearableCount }),
      [
        { text: t("practice.cancel"), style: "cancel" },
        {
          text: t("offlinePack.clear"),
          style: "destructive",
          onPress: () =>
            runAction(async () => {
              const result = await clearOfflinePack();
              if (mounted.current) {
                setMessage(
                  t("offlinePack.clearDone", {
                    removed: result.removed,
                    preserved: result.preserved,
                  }),
                );
              }
            }),
        },
      ],
    );
  };

  const styles = StyleSheet.create({
    group: { gap: theme.spacing.sm },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    strong: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    action: { flexGrow: 1, flexBasis: 140 },
  });

  return (
    <Card
      accessibilityLabel={t("offlinePack.accessibility", {
        usable: snapshot.usableCount,
        target: snapshot.target,
      })}
    >
      <SectionHeader
        icon={PACK_ICON}
        title={t("offlinePack.title")}
        subtitle={compact ? undefined : t("offlinePack.subtitle")}
      />
      <View style={styles.group}>
        {offlineReady ? (
          <>
            <EmptyStateIllustration id={EMPTY_STATE_ART.offline} height={compact ? 96 : 120} />
            <Text style={styles.strong} accessibilityRole="header">
              {t("emptyStates.offlineTitle")}
            </Text>
          </>
        ) : null}
        <Text style={styles.strong} accessibilityLiveRegion="polite">
          {t("offlinePack.count", { usable: snapshot.usableCount, target: snapshot.target })}
        </Text>
        <ProgressBar
          value={snapshot.target > 0 ? snapshot.usableCount / snapshot.target : 0}
          accessibilityLabel={t("offlinePack.count", {
            usable: snapshot.usableCount,
            target: snapshot.target,
          })}
        />
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {offlineReady
            ? t("emptyStates.offlineBody", {
                usable: snapshot.usableCount,
                target: snapshot.target,
              })
            : t(statusKey)}
        </Text>
        <Text style={styles.body}>
          {t("offlinePack.packCount", {
            count: snapshot.packCount,
            size: sizeLabel(snapshot.packBytes),
            cap: sizeLabel(snapshot.capBytes),
          })}
        </Text>
        {remaining > 0 && snapshot.hasGoal ? (
          <Text style={styles.body}>
            {t("offlinePack.estimate", {
              download: sizeLabel(snapshot.estimatedDownloadBytes),
              stored: sizeLabel(snapshot.estimatedStoredBytes),
            })}
          </Text>
        ) : null}
        {!compact ? (
          <>
            <Text style={styles.body}>{t("offlinePack.officialNote")}</Text>
            <Text style={styles.body}>{t("offlinePack.foregroundNote")}</Text>
          </>
        ) : null}
        {message ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {message}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {offlineReady ? (
            <View style={styles.action}>
              <AppButton
                label={t("emptyStates.offlineAction")}
                icon={PLAY_ICON}
                variant="primary"
                onPress={() =>
                  router.navigate({
                    pathname: "/practice",
                    params: { section: "daily", nonce: String(Date.now()) },
                  })
                }
              />
            </View>
          ) : null}
          {snapshot.running ? (
            <View style={styles.action}>
              <AppButton
                label={t("offlinePack.pause")}
                icon={PAUSE_ICON}
                variant="tonal"
                busy={busy}
                onPress={() => runAction(pauseOfflinePack)}
              />
            </View>
          ) : snapshot.paused ? (
            <View style={styles.action}>
              <AppButton
                label={t("offlinePack.resume")}
                icon={PLAY_ICON}
                variant="primary"
                busy={busy}
                disabled={!snapshot.hasGoal}
                onPress={() => runAction(resumeOfflinePack)}
              />
            </View>
          ) : canDownload ? (
            <View style={styles.action}>
              <AppButton
                label={t("offlinePack.downloadNow")}
                icon={DOWNLOAD_ICON}
                variant="primary"
                busy={busy}
                onPress={onDownloadNow}
              />
            </View>
          ) : null}
          {!snapshot.running && !snapshot.paused && snapshot.hasGoal && remaining > 0 ? (
            <View style={styles.action}>
              <AppButton
                label={t("offlinePack.pause")}
                icon={PAUSE_ICON}
                variant="ghost"
                busy={busy}
                onPress={() => runAction(pauseOfflinePack)}
              />
            </View>
          ) : null}
          {snapshot.packCount > 0 && !snapshot.running ? (
            <View style={styles.action}>
              <AppButton
                label={t("offlinePack.clear")}
                icon={CLEAR_ICON}
                variant="ghost"
                busy={busy}
                disabled={snapshot.clearableCount === 0}
                onPress={onClear}
              />
            </View>
          ) : null}
        </View>
        <ContentPackCard />
      </View>
    </Card>
  );
}
