/**
 * Settings → Online discovery (keyless default, YouTube BYOK optional): key add/replace/remove
 * (masked, secure storage only), test connection, quota/refresh/
 * privacy explanations, and where to get a free key. The app works
 * fully without any of this.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  Alert,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { isDiscoveryError } from "@study-platform/discovery";

import { discoveryErrorMessageKey } from "../../services/discovery-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import {
  deleteYouTubeKey,
  getYouTubeKeyStatus,
  storeYouTubeKey,
  testYouTubeConnection,
  type KeyStatus,
} from "../../services/discovery-service";
import { GlassIconTile } from "../gradient-surface";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Icon } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";

const NO_CAPITALIZE = "none" as const;

export function YouTubeSettingsSection() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const [keyStatus, setKeyStatus] = useState<KeyStatus>({ configured: false, masked: null });
  const [keyInput, setKeyInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const abort = useAbortOnUnmount();

  const refresh = useCallback(async () => {
    setKeyStatus(await getYouTubeKeyStatus());
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  const onSaveKey = async () => {
    setMessage(null);
    setError(null);
    const saved = await storeYouTubeKey(keyInput).catch(() => false);
    if (!saved) {
      setError(t("discovery.keyInvalid"));
      return;
    }
    setKeyInput("");
    await refresh();
    setMessage(t("discovery.keySaved"));
  };

  const onRemoveKey = async () => {
    await deleteYouTubeKey().catch(() => undefined);
    setKeyInput("");
    await refresh();
    setMessage(t("discovery.keyRemoved"));
    setError(null);
  };

  const onTest = async () => {
    setTesting(true);
    setMessage(null);
    setError(null);
    try {
      if (keyInput.trim()) {
        const saved = await storeYouTubeKey(keyInput);
        if (!saved) {
          setError(t("discovery.keyInvalid"));
          return;
        }
        setKeyInput("");
        await refresh();
      }
      await testYouTubeConnection(abort.start());
      setMessage(t("discovery.testOk"));
    } catch (caught) {
      if (isCancellation(caught)) return;
      setError(
        t(
          isDiscoveryError(caught)
            ? discoveryErrorMessageKey(caught.code)
            : "discovery.errorUnavailable",
        ),
      );
    } finally {
      setTesting(false);
    }
  };

  const ui = StyleSheet.create({
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    body: {
      color: theme.areas.study.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      flexShrink: 1,
    },
    notice: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    divider: { height: 1, backgroundColor: theme.colors.divider },
  });

  return (
    <Card backgroundColor={theme.areas.study.container}>
      <GlassIconTile area={theme.areas.study} icon="youtube" />
      <SectionHeader
        icon="compass-outline"
        title={t("discovery.settingsTitle")}
        subtitle={t("discovery.settingsBody")}
      />
      <View style={ui.chips}>
        <Chip icon="check-circle-outline" tone="success" label={t("discovery.keylessActive")} />
        {keyStatus.configured && keyStatus.masked ? (
          <Chip
            icon="key"
            tone="success"
            label={t("discovery.keyConfigured", { masked: keyStatus.masked })}
          />
        ) : null}
      </View>
      <View style={ui.notice}>
        <Icon name="information-outline" size={22} color={theme.areas.study.accent} />
        <Text style={ui.body}>{t("discovery.keylessNote")}</Text>
      </View>
      <TextField
        label={t("discovery.optionalKey")}
        helper={t("discovery.settingsBody")}
        icon="key-outline"
        value={keyInput}
        onChangeText={setKeyInput}
        placeholder={t("discovery.keyPlaceholder")}
        secureTextEntry
        autoCapitalize={NO_CAPITALIZE}
        autoCorrect={false}
      />
      <View style={styles.actions}>
        <AppButton
          label={keyStatus.configured ? t("discovery.replaceKey") : t("discovery.saveKey")}
          icon="key-outline"
          variant="primary"
          onPress={() => void onSaveKey()}
          disabled={!keyInput.trim()}
        />
        <AppButton
          label={testing ? t("discovery.testing") : t("discovery.testConnection")}
          icon="check-network-outline"
          variant="tonal"
          busy={testing}
          onPress={() => void onTest()}
          disabled={testing || (!keyStatus.configured && !keyInput.trim())}
        />
        {keyStatus.configured ? (
          <AppButton
            label={t("discovery.removeKey")}
            icon="key-remove"
            variant="danger"
            onPress={() =>
              Alert.alert(t("discovery.removeKey"), t("discovery.keyNotConfigured"), [
                { text: t("ui.cancel") },
                { text: t("discovery.removeKey"), onPress: () => void onRemoveKey() },
              ])
            }
          />
        ) : null}
      </View>
      {message ? (
        <View style={ui.notice}>
          <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
          <Text style={[styles.success, { flex: 1 }]}>{message}</Text>
        </View>
      ) : null}
      {error ? (
        <View style={ui.notice}>
          <Icon name="alert-circle-outline" size={22} color={theme.colors.error} />
          <Text style={[styles.error, { flex: 1 }]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        </View>
      ) : null}

      <View style={ui.divider} />
      <View style={ui.notice}>
        <Icon name="help-circle-outline" size={22} color={theme.areas.study.accent} />
        <Text style={ui.body}>{t("discovery.whereToGetKey")}</Text>
      </View>
      <View style={ui.notice}>
        <Icon name="information-outline" size={22} color={theme.areas.study.accent} />
        <Text style={ui.body}>{t("discovery.quotaNote")}</Text>
      </View>
      <View style={ui.notice}>
        <Icon name="refresh" size={22} color={theme.areas.study.accent} />
        <Text style={ui.body}>{t("discovery.refreshNote")}</Text>
      </View>
      <SectionHeader icon="shield-lock-outline" title={t("discovery.privacyTitle")} />
      <Text style={ui.body}>{t("discovery.privacyBody")}</Text>
      <View style={ui.notice}>
        <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
        <Text style={ui.body}>{t("discovery.worksWithout")}</Text>
      </View>
    </Card>
  );
}
