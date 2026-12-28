import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import { recoveryActionsFor, type DatabaseRecoveryState } from "../services/db-recovery-logic";
import {
  exportRawDatabaseToCacheFile,
  fileNeedsPassword,
  quarantineAndStartFresh,
  restoreBackupDuringRecovery,
  retryDatabaseOpen,
} from "../services/profile-service";
import { useTheme, useTypography } from "../theme-context";
import { notifyKeyboardChromeFocus } from "../ux/keyboard-chrome";
import { AppBrandIcon } from "./app-brand-icon";
import { AppButton } from "./app-button";
import { Card } from "./card";
import { SectionHeader } from "./section-header";

/**
 * Pre-APK M3 recovery screen: shown instead of the app when the
 * local database fails its open-time integrity check or a migration
 * fails — never a crash loop. Exits: restore a .studyprofile backup,
 * export the raw database, or start fresh quarantining the corrupt
 * file (renamed, kept on device). A too-new database only offers
 * raw export + retry (updating the app is the fix).
 */
export function DatabaseRecoveryScreen({
  recovery,
  onRecovered,
}: {
  recovery: DatabaseRecoveryState;
  onRecovered: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [busy, setBusy] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const actions = recoveryActionsFor(recovery.kind);

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
    } catch {
      Alert.alert(t("recovery.failed"));
    } finally {
      setBusy(null);
    }
  };

  const pickBackup = () =>
    run("restore", async () => {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      if (await fileNeedsPassword(asset.uri)) {
        setPickedUri(asset.uri);
        setNeedsPassword(true);
        return;
      }
      await restoreBackupDuringRecovery(asset.uri);
      onRecovered();
    });

  const restoreWithPassword = () =>
    run("restore", async () => {
      if (!pickedUri) return;
      await restoreBackupDuringRecovery(pickedUri, password || undefined);
      onRecovered();
    });

  const exportRaw = () =>
    run("export", async () => {
      const uri = await exportRawDatabaseToCacheFile();
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "application/octet-stream" });
      }
    });

  const startFresh = () => {
    Alert.alert(t("recovery.startFreshConfirmTitle"), t("recovery.startFreshConfirmBody"), [
      { text: t("recovery.cancel"), style: "cancel" },
      {
        text: t("recovery.confirm"),
        style: "destructive",
        onPress: () =>
          void run("fresh", async () => {
            await quarantineAndStartFresh();
            onRecovered();
          }),
      },
    ]);
  };

  const retry = () =>
    run("retry", async () => {
      const state = await retryDatabaseOpen();
      if (!state) onRecovered();
    });

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 20, gap: 16, paddingBottom: 48 },
    title: {
      fontSize: typography.headline,
      lineHeight: typography.headline * typography.lineHeightMultiplier,
      fontWeight: "700",
      color: theme.colors.onSurface,
    },
    body: {
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      color: theme.colors.onSurfaceVariant ?? theme.colors.onSurface,
    },
    note: {
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
      color: theme.colors.onSurfaceMuted,
    },
    option: { gap: 8 },
    input: {
      minHeight: 52,
      borderRadius: theme.shape.medium,
      borderWidth: 1,
      borderColor: theme.colors.outline,
      color: theme.colors.onSurface,
      paddingHorizontal: 16,
      fontFamily: typography.fontFamily,
      fontSize: typography.body,
    },
  });

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <AppBrandIcon size={64} />
        <Text style={styles.title} accessibilityRole="header">
          {t("recovery.title")}
        </Text>
        <Text style={styles.body}>
          {recovery.kind === "too_new" ? t("recovery.bodyTooNew") : t("recovery.body")}
        </Text>
        {recovery.rollbackCopyName ? (
          <Text style={styles.note}>{t("recovery.rollbackNote")}</Text>
        ) : null}

        {actions.restoreBackup ? (
          <Card>
            <View style={styles.option}>
              <SectionHeader icon="backup-restore" title={t("recovery.restoreBackup")} />
              <Text style={styles.note}>{t("recovery.restoreBackupNote")}</Text>
              {needsPassword ? (
                <>
                  <TextInput
                    style={styles.input}
                    value={password}
                    onChangeText={setPassword}
                    // Pilot D2: same focus trigger as TextField,
                    // so this raw input is not the late-exit path.
                    onFocus={notifyKeyboardChromeFocus}
                    secureTextEntry
                    accessibilityLabel={t("recovery.passwordLabel")}
                    placeholder={t("recovery.passwordPlaceholder")}
                    placeholderTextColor={theme.colors.onSurfaceMuted}
                  />
                  <AppButton
                    label={busy === "restore" ? t("recovery.working") : t("recovery.restoreBackup")}
                    variant="primary"
                    busy={busy === "restore"}
                    disabled={busy !== null}
                    onPress={restoreWithPassword}
                  />
                </>
              ) : (
                <AppButton
                  label={busy === "restore" ? t("recovery.working") : t("recovery.restoreBackup")}
                  variant="primary"
                  busy={busy === "restore"}
                  disabled={busy !== null}
                  onPress={pickBackup}
                />
              )}
            </View>
          </Card>
        ) : null}

        {actions.exportRawDatabase ? (
          <Card>
            <View style={styles.option}>
              <SectionHeader icon="database-export-outline" title={t("recovery.exportRaw")} />
              <Text style={styles.note}>{t("recovery.exportRawNote")}</Text>
              <AppButton
                label={busy === "export" ? t("recovery.working") : t("recovery.exportRaw")}
                busy={busy === "export"}
                disabled={busy !== null}
                onPress={exportRaw}
              />
            </View>
          </Card>
        ) : null}

        {actions.startFreshQuarantining ? (
          <Card>
            <View style={styles.option}>
              <SectionHeader icon="restart" title={t("recovery.startFresh")} />
              <Text style={styles.note}>{t("recovery.startFreshNote")}</Text>
              <AppButton
                label={busy === "fresh" ? t("recovery.working") : t("recovery.startFresh")}
                variant="danger"
                busy={busy === "fresh"}
                disabled={busy !== null}
                onPress={startFresh}
              />
            </View>
          </Card>
        ) : null}

        {actions.retryOpen ? (
          <AppButton
            label={busy === "retry" ? t("recovery.working") : t("recovery.retry")}
            variant="ghost"
            busy={busy === "retry"}
            disabled={busy !== null}
            onPress={retry}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
