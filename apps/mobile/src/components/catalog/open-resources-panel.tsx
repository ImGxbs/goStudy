/**
 * Lab + open theory for a module (clean-room inspiration from
 * FMHY-listed platforms): PhET simulations download once from
 * PhET itself and then run offline in an in-app WebView; open
 * theory opens at its source. Source, license and attribution
 * are always visible — nothing is copied into the app.
 */
import { useState } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useTranslation } from "react-i18next";

import {
  openResourcesForProfileModule,
  phetSimFileUrl,
  type OpenResource,
} from "../../catalog/open-resources";
import {
  cachedOpenResourceBytes,
  cachedOpenResourceUri,
  ensureOpenResourceCached,
  removeCachedOpenResource,
} from "../../services/open-resource-cache";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { CallChip, LOADING_STATUS } from "../quick-motion";
import { ListRow } from "../list-row";
import { Notice } from "../learning/shared";
import { SectionHeader } from "../section-header";
import type { IconName } from "../icon";

const LAB_ICON: IconName = "flask-outline";
const THEORY_ICON: IconName = "book-open-outline";
const WEB_ICON: IconName = "web";

export function OpenResourcesPanel({
  subjectName,
  moduleName,
}: {
  subjectName: string;
  moduleName: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const insets = useSafeAreaInsets();
  const locale = useUiStore((state) => state.locale);
  const resources = openResourcesForProfileModule(subjectName, moduleName);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [playing, setPlaying] = useState<{ resource: OpenResource; uri: string } | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const [webFailed, setWebFailed] = useState(false);

  if (resources.length === 0) return null;

  const styles = StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    modal: { flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top },
    modalBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
    },
    modalTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      fontWeight: "700",
      flexShrink: 1,
    },
    web: { flex: 1, backgroundColor: "#ffffff" },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing.md },
  });

  const openSim = (resource: OpenResource, uri: string) => {
    setWebLoading(true);
    setWebFailed(false);
    setPlaying({ resource, uri });
  };

  const downloadAndOpen = async (resource: OpenResource) => {
    setBusyId(resource.id);
    setFailedId(null);
    try {
      const uri = await ensureOpenResourceCached(resource, locale);
      setVersion((value) => value + 1);
      if (uri) openSim(resource, uri);
      else setFailedId(resource.id);
    } finally {
      setBusyId(null);
    }
  };

  const sourceLabel = (resource: OpenResource) =>
    t(
      resource.source === "phet"
        ? "openResources.sourcePhet"
        : resource.source === "openstax"
          ? "openResources.sourceOpenstax"
          : resource.source === "libretexts"
            ? "openResources.sourceLibretexts"
            : "openResources.sourceWikiversidade",
    );

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <SectionHeader title={t("openResources.title")} icon={LAB_ICON} />
      <Text style={styles.body}>{t("openResources.subtitle")}</Text>
      {resources.map((resource) => {
        const cachedUri =
          resource.kind === "simulation" ? cachedOpenResourceUri(resource, locale) : null;
        const cachedBytes =
          resource.kind === "simulation" ? cachedOpenResourceBytes(resource, locale) : 0;
        void version;
        const subtitle = [
          t(resource.kind === "simulation" ? "openResources.simulation" : "openResources.theory"),
          sourceLabel(resource),
          resource.description[locale === "en-US" ? "en-US" : "pt-BR"],
        ].join(" · ");
        return (
          <View key={resource.id} style={{ gap: theme.spacing.xs }}>
            <ListRow
              label={resource.title[locale === "en-US" ? "en-US" : "pt-BR"]}
              subtitle={subtitle}
              icon={resource.kind === "simulation" ? LAB_ICON : THEORY_ICON}
            />
            <Text style={styles.body}>
              {resource.kind === "simulation"
                ? cachedUri
                  ? t("openResources.downloaded", {
                      size: (cachedBytes / (1024 * 1024)).toFixed(1),
                    })
                  : t("openResources.notDownloaded")
                : t("openResources.attribution", {
                    attribution: resource.attribution,
                    license: resource.license,
                  })}
            </Text>
            {resource.kind === "simulation" ? (
              <Text style={styles.body}>
                {t("openResources.attribution", {
                  attribution: resource.attribution,
                  license: resource.license,
                })}
              </Text>
            ) : null}
            {failedId === resource.id ? (
              <Notice tone="warning" icon="wifi-off" text={t("openResources.downloadFailed")} />
            ) : null}
            <View style={styles.actions}>
              {resource.kind === "simulation" ? (
                cachedUri ? (
                  <>
                    <AppButton
                      label={t("openResources.openOffline")}
                      variant="primary"
                      icon="play"
                      onPress={() => openSim(resource, cachedUri)}
                    />
                    <AppButton
                      label={t("openResources.removeDownload")}
                      variant="ghost"
                      icon="delete-outline"
                      onPress={() => {
                        removeCachedOpenResource(resource, locale);
                        setVersion((value) => value + 1);
                      }}
                    />
                  </>
                ) : (
                  <>
                    {busyId === resource.id ? (
                      <CallChip status={LOADING_STATUS} label={t("openResources.downloading")} />
                    ) : null}
                    <AppButton
                      label={t(
                        busyId === resource.id
                          ? "openResources.downloading"
                          : "openResources.downloadOffline",
                      )}
                      variant="primary"
                      icon="download-outline"
                      busy={busyId === resource.id}
                      onPress={() => void downloadAndOpen(resource)}
                    />
                    <AppButton
                      label={t("openResources.openOnline")}
                      variant="secondary"
                      icon={WEB_ICON}
                      onPress={() => openSim(resource, phetSimFileUrl(resource.phetSimId!, locale))}
                    />
                  </>
                )
              ) : (
                <AppButton
                  label={t("openResources.openAtSource")}
                  variant="secondary"
                  icon="open-in-new"
                  onPress={() => void Linking.openURL(resource.sourceUrl)}
                />
              )}
            </View>
          </View>
        );
      })}

      <Modal
        visible={playing !== null}
        animationType="slide"
        onRequestClose={() => setPlaying(null)}
      >
        <View style={styles.modal}>
          <View style={styles.modalBar}>
            <Text style={styles.modalTitle} numberOfLines={1}>
              {playing?.resource.title[locale === "en-US" ? "en-US" : "pt-BR"]}
            </Text>
            <Chip label={t("openResources.close")} icon="close" onPress={() => setPlaying(null)} />
          </View>
          {playing && !webFailed ? (
            <WebView
              source={{ uri: playing.uri }}
              style={styles.web}
              javaScriptEnabled
              domStorageEnabled
              allowFileAccess
              originWhitelist={["*"]}
              onLoadEnd={() => setWebLoading(false)}
              onError={() => {
                setWebLoading(false);
                setWebFailed(true);
              }}
            />
          ) : null}
          {webLoading && !webFailed ? (
            <View style={[styles.center, StyleSheet.absoluteFill]} pointerEvents="none">
              <CallChip status={LOADING_STATUS} label={t("openResources.loading")} />
            </View>
          ) : null}
          {webFailed && playing ? (
            <View style={styles.center}>
              <Notice tone="warning" icon="alert-outline" text={t("openResources.loadFailed")} />
              <AppButton
                label={t("openResources.openAtSource")}
                variant="primary"
                icon="open-in-new"
                onPress={() => void Linking.openURL(playing.resource.sourceUrl)}
              />
            </View>
          ) : null}
          {playing ? (
            <Text style={[styles.body, { padding: theme.spacing.md }]}>
              {t("openResources.attribution", {
                attribution: playing.resource.attribution,
                license: playing.resource.license,
              })}
            </Text>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
