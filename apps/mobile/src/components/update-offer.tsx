/**
 * Update sheet A on Home entry (Gabriel, 2026-12-31): bank pack
 * + OTA patch + new app release in one glass sheet —
 * Baixar agora / Depois / Recusar esta. Downloading shows
 * progress and "Estudar enquanto baixa" closes the sheet while
 * the download continues; Depois/Recusar leave the discreet
 * waiting card with badge (address also in Meus dados).
 * Offline or no update: renders nothing. Lives only on Home,
 * so it can never interrupt a session/exam.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import {
  cancelUpdateOfferDownload,
  acknowledgeUpdateOfferDone,
  downloadUpdateOffer,
  loadUpdateOfferSnapshot,
  peekUpdateOffer,
  refuseUpdateOffer,
  snoozeUpdateOffer,
  subscribeUpdateOffer,
  type UpdateOfferSnapshot,
} from "../services/update-offer-service";
import { restartOtaNow } from "../services/ota-update-service";
import { useTheme, useTypography } from "../theme-context";
import { AppButton } from "./app-button";
import { GlassSheet } from "./glass-sheet";
import { Icon } from "./icon";

const DOWNLOAD_ICON = "download" as const;

function formatMb(bytes: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / 1_000_000);
}

export function UpdateOffer() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [snapshot, setSnapshot] = useState<UpdateOfferSnapshot>(() => loadUpdateOfferSnapshot());
  const [sheetClosed, setSheetClosed] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartFailed, setRestartFailed] = useState(false);

  useEffect(() => subscribeUpdateOffer(() => setSnapshot(loadUpdateOfferSnapshot())), []);
  useFocusEffect(
    useCallback(() => {
      setSheetClosed(false);
      setRestartFailed(false);
      void peekUpdateOffer().then(setSnapshot);
    }, []),
  );

  const { offer, decision, phase, progress } = snapshot;
  const downloading = phase === "downloading";
  const showSheet =
    !sheetClosed &&
    (downloading || phase === "done" || phase === "error" || phase === "cancelled"
      ? true
      : decision === "sheet");
  const showWaitingCard =
    offer !== null && (decision === "waiting-card" || (downloading && sheetClosed));

  if (!offer && !downloading && phase !== "done") return null;

  const styles = StyleSheet.create({
    title: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      fontWeight: "700",
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    strong: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "600",
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingVertical: theme.spacing.sm,
    },
    rowText: { flex: 1, minWidth: 0 },
    actions: { flexDirection: "row", gap: theme.spacing.sm, marginTop: theme.spacing.sm },
    action: { flex: 1 },
    track: {
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.colors.divider,
      overflow: "hidden",
      marginVertical: theme.spacing.sm,
    },
    fill: {
      height: "100%",
      borderRadius: 4,
      backgroundColor: theme.colors.primary,
      width: `${Math.round((progress ?? 0) * 100)}%`,
    },
    card: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.divider,
      borderRadius: 20,
      padding: theme.spacing.md,
      marginBottom: theme.spacing.md,
    },
    badge: {
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: theme.colors.error,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 6,
    },
    badgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  });

  const offerLines = offer ? (
    <>
      {offer.bankVersion !== null ? (
        <View style={styles.row}>
          <Icon name="database-outline" size={26} color={theme.colors.primary} />
          <View style={styles.rowText}>
            <Text style={styles.strong}>
              {t("updateOffer.bankTitle", { version: offer.bankVersion })}
            </Text>
            <Text style={styles.body}>
              {t("updateOffer.bankBody", {
                rows: new Intl.NumberFormat(i18n.language).format(offer.bankRows),
                size: formatMb(offer.bankBytes, i18n.language),
              })}
            </Text>
          </View>
        </View>
      ) : null}
      {offer.otaUpdateId ? (
        <View style={styles.row}>
          <Icon name="refresh" size={26} color={theme.colors.primary} />
          <View style={styles.rowText}>
            <Text style={styles.strong}>{t("updateOffer.otaTitle")}</Text>
            <Text style={styles.body}>{t("updateOffer.otaBody")}</Text>
          </View>
        </View>
      ) : null}
      {offer.appVersion ? (
        <View style={styles.row}>
          <Icon name="open-in-new" size={26} color={theme.colors.primary} />
          <View style={styles.rowText}>
            <Text style={styles.strong}>
              {t("updateOffer.appTitle", { version: offer.appVersion })}
            </Text>
            <Text style={styles.body}>{t("updateOffer.appBody")}</Text>
          </View>
        </View>
      ) : null}
    </>
  ) : null;

  return (
    <>
      {showWaitingCard && offer ? (
        <View style={styles.card} accessibilityLiveRegion="polite">
          <View style={styles.badge}>
            <Text style={styles.badgeText}>1</Text>
          </View>
          <View style={styles.rowText}>
            <Text style={styles.strong}>{t("updateOffer.waitingTitle")}</Text>
            <Text style={styles.body}>
              {downloading
                ? t("updateOffer.downloadingBody", {
                    percent: Math.round((progress ?? 0) * 100),
                  })
                : t("updateOffer.waitingBody")}
            </Text>
          </View>
          {!downloading ? (
            <AppButton
              label={t("updateOffer.download")}
              variant="cta"
              compact
              onPress={() => {
                setSheetClosed(false);
                void downloadUpdateOffer();
              }}
            />
          ) : null}
        </View>
      ) : null}
      <GlassSheet
        visible={showSheet}
        onClose={() => {
          if (restarting) return;
          if (!downloading && decision === "sheet") snoozeUpdateOffer();
          setSheetClosed(true);
        }}
        closeLabel={t("updateOffer.later")}
        closeBlocked={restarting}
        bodyDraggable
      >
        <View>
          <Text style={styles.title} accessibilityRole="header">
            {downloading
              ? t("updateOffer.downloadingTitle")
              : phase === "done"
                ? t("updateOffer.doneTitle")
                : t("updateOffer.title")}
          </Text>
          <Text style={styles.body}>
            {downloading
              ? t("updateOffer.downloadingHint")
              : phase === "done"
                ? t("updateOffer.doneBody")
                : phase === "error" || phase === "cancelled"
                  ? t("updateOffer.errorBody")
                  : t("updateOffer.subtitle")}
          </Text>
          {offerLines}
          {downloading || phase === "done" ? (
            <>
              <View
                style={styles.track}
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: Math.round((progress ?? 0) * 100) }}
              >
                <View style={styles.fill} />
              </View>
              {snapshot.totalBytes > 0 ? (
                <Text style={styles.body} accessibilityLiveRegion="polite">
                  {t("updateOffer.progress", {
                    percent: Math.round((progress ?? 0) * 100),
                    downloaded: formatMb(snapshot.downloadedBytes, i18n.language),
                    total: formatMb(snapshot.totalBytes, i18n.language),
                  })}
                </Text>
              ) : null}
              <Text style={styles.body}>{t("updateOffer.verifying")}</Text>
            </>
          ) : null}
          {downloading ? (
            <>
              <View style={styles.actions}>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.studyWhileDownloading")}
                    variant="cta"
                    onPress={() => setSheetClosed(true)}
                  />
                </View>
              </View>
              <View style={styles.actions}>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.cancelDownload")}
                    variant="danger"
                    onPress={cancelUpdateOfferDownload}
                  />
                </View>
              </View>
            </>
          ) : phase === "done" ? (
            <>
              {restartFailed ? (
                <Text style={styles.body} accessibilityLiveRegion="polite">
                  {t("updateOffer.restartError")}
                </Text>
              ) : null}
              {snapshot.restartAvailable ? (
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <AppButton
                      label={t("updateOffer.restartNow")}
                      icon="refresh"
                      variant="cta"
                      busy={restarting}
                      onPress={() => {
                        setRestarting(true);
                        setRestartFailed(false);
                        void restartOtaNow()
                          .then((result) => {
                            // "restarting" = reload posted; stay busy
                            // until the process dies, never flash error.
                            if (result !== "restarting") {
                              setRestartFailed(true);
                              setRestarting(false);
                            }
                          })
                          .catch(() => {
                            setRestartFailed(true);
                            setRestarting(false);
                          });
                      }}
                    />
                  </View>
                </View>
              ) : null}
              <View style={styles.actions}>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.doneAction")}
                    variant={snapshot.restartAvailable ? "secondary" : "cta"}
                    disabled={restarting}
                    onPress={() => {
                      setSheetClosed(true);
                      acknowledgeUpdateOfferDone();
                    }}
                  />
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={styles.actions}>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.downloadNow")}
                    icon={DOWNLOAD_ICON}
                    variant="cta"
                    onPress={() => void downloadUpdateOffer()}
                  />
                </View>
              </View>
              <View style={styles.actions}>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.later")}
                    variant="secondary"
                    onPress={() => {
                      snoozeUpdateOffer();
                      setSheetClosed(true);
                    }}
                  />
                </View>
                <View style={styles.action}>
                  <AppButton
                    label={t("updateOffer.refuse")}
                    variant="danger"
                    onPress={() => {
                      refuseUpdateOffer();
                      setSheetClosed(true);
                    }}
                  />
                </View>
              </View>
            </>
          )}
        </View>
      </GlassSheet>
    </>
  );
}
