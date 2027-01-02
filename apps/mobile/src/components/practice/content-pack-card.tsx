/**
 * Content-pack status + non-blocking app-update prompt
 * (Gabriel, 2026-12-27), shown inside the Offline section.
 * One glance: bank size, content version, update state, manual
 * check. A newer app release is a dismissible notice with a
 * link — never a modal, never a gate on studying.
 *
 * "Limpar banco local" moved to Meus dados A+B risk zone
 * (Gabriel, 2026-12-31) — its only address is there now.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  checkContentPacksNow,
  dismissAppUpdate,
  loadContentPackSnapshot,
  subscribeContentPacks,
  type ContentPackSnapshot,
} from "../../practice/content-pack-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import {
  checkOtaNow,
  dismissOtaNotice,
  loadOtaSnapshot,
  restartOtaNow,
  subscribeOta,
  type OtaSnapshot,
} from "../../services/ota-update-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { SectionHeader } from "../section-header";

const BANK_ICON = "database-outline" as const;
const REFRESH_ICON = "refresh" as const;
const OPEN_ICON = "open-in-new" as const;
export function ContentPackCard() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [snapshot, setSnapshot] = useState<ContentPackSnapshot>(() => loadContentPackSnapshot());
  const [busy, setBusy] = useState(false);
  const [ota, setOta] = useState<OtaSnapshot>(() => loadOtaSnapshot());
  const [otaBusy, setOtaBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const mounted = useRef(true);

  const refresh = useCallback(() => {
    if (mounted.current) setSnapshot(loadContentPackSnapshot());
  }, []);

  useEffect(() => {
    mounted.current = true;
    refresh();
    const unsubscribe = subscribeContentPacks(refresh);
    const unsubscribeOta = subscribeOta(() => {
      if (mounted.current) setOta(loadOtaSnapshot());
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      unsubscribeOta();
    };
  }, [refresh]);

  const runCheck = () => {
    setBusy(true);
    void checkContentPacksNow()
      .catch((error) => logBestEffortFailure("content_pack_card_check_failed", error))
      .finally(() => {
        if (mounted.current) setBusy(false);
        refresh();
      });
  };

  const statusKey =
    snapshot.status === "checking"
      ? "contentPack.statusChecking"
      : snapshot.status === "downloading"
        ? "contentPack.statusDownloading"
        : snapshot.status === "up-to-date"
          ? "contentPack.statusUpToDate"
          : snapshot.status === "updated"
            ? "contentPack.statusUpdated"
            : snapshot.status === "waiting-wifi"
              ? "contentPack.statusWaitingWifi"
              : snapshot.status === "error"
                ? "contentPack.statusError"
                : snapshot.status === "needs-newer-app"
                  ? "contentPack.statusNeedsNewerApp"
                  : null;

  const otaStatusKey =
    ota.status === "checking"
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
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.colors.divider,
      marginVertical: theme.spacing.xs,
    },
  });

  const count = new Intl.NumberFormat(i18n.language).format(snapshot.totalQuestions);
  const updatedDate = snapshot.updatedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "short" }).format(
        new Date(snapshot.updatedAt),
      )
    : null;

  return (
    <View style={styles.group}>
      <View style={styles.divider} />
      <SectionHeader icon={BANK_ICON} title={t("contentPack.title")} />
      <Text style={styles.strong} accessibilityLiveRegion="polite">
        {t("contentPack.count", { count })}
      </Text>
      <Text style={styles.body}>
        {snapshot.version > 0
          ? t("contentPack.version", { version: snapshot.version })
          : t("contentPack.embedded")}
        {updatedDate ? ` · ${t("contentPack.updatedAt", { date: updatedDate })}` : ""}
      </Text>
      {statusKey ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t(statusKey)}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.action}>
          <AppButton
            label={t("contentPack.check")}
            icon={REFRESH_ICON}
            variant="tonal"
            busy={busy}
            onPress={runCheck}
          />
        </View>
      </View>
      {snapshot.appUpdate ? (
        <View style={styles.group}>
          <Text style={styles.strong}>
            {t("contentPack.appUpdateTitle", { version: snapshot.appUpdate.version })}
          </Text>
          <Text style={styles.body}>
            {t("contentPack.appUpdateBody", { current: snapshot.appVersion })}
          </Text>
          <View style={styles.actions}>
            <View style={styles.action}>
              <AppButton
                label={t("contentPack.appUpdateAction")}
                icon={OPEN_ICON}
                variant="primary"
                onPress={() =>
                  void Linking.openURL(snapshot.appUpdate!.url).catch((error) =>
                    logBestEffortFailure("app_update_open_failed", error),
                  )
                }
              />
            </View>
            <View style={styles.action}>
              <AppButton
                label={t("contentPack.appUpdateDismiss")}
                variant="ghost"
                onPress={() => void dismissAppUpdate(snapshot.appUpdate!.version).then(refresh)}
              />
            </View>
          </View>
        </View>
      ) : null}
      <View style={styles.divider} />
      <SectionHeader icon={REFRESH_ICON} title={t("contentPack.otaTitle")} />
      {ota.restartAvailable && ota.pendingUpdateId !== ota.dismissedUpdateId ? (
        <View style={styles.group}>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t("contentPack.otaReady")}
          </Text>
          <View style={styles.actions}>
            <View style={styles.action}>
              <AppButton
                label={t("contentPack.otaRestartNow")}
                icon={REFRESH_ICON}
                variant="cta"
                busy={restarting}
                disabled={otaBusy}
                onPress={() => {
                  setRestarting(true);
                  void restartOtaNow()
                    .then((result) => {
                      if (result !== "restarting" && mounted.current) {
                        setRestarting(false);
                        setOta(loadOtaSnapshot());
                      }
                    })
                    .catch(() => {
                      if (mounted.current) setRestarting(false);
                    });
                }}
              />
            </View>
            <View style={styles.action}>
              <AppButton
                label={t("contentPack.otaDismiss")}
                variant="ghost"
                disabled={restarting}
                onPress={() => {
                  dismissOtaNotice();
                  setOta(loadOtaSnapshot());
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
      {otaStatusKey ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t(otaStatusKey)}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.action}>
          <AppButton
            label={t("contentPack.otaCheck")}
            icon={REFRESH_ICON}
            variant="tonal"
            busy={otaBusy}
            disabled={restarting}
            onPress={() => {
              setOtaBusy(true);
              void checkOtaNow()
                .catch((error) => logBestEffortFailure("ota_card_check_failed", error))
                .finally(() => {
                  if (mounted.current) {
                    setOtaBusy(false);
                    setOta(loadOtaSnapshot());
                  }
                });
            }}
          />
        </View>
      </View>
    </View>
  );
}
