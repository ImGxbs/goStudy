/**
 * Settings → AI section: automatic keyless AI is the default and
 * needs nothing here. Provider/model/BYOK live behind an
 * "Advanced (optional)" disclosure, out of the study path: provider selection, model
 * (presets + free text), API key add/replace/remove (masked, secure
 * storage only), test connection, privacy explanation, and where to
 * get a free key. The app works fully without any of this.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { AI_PROVIDERS, getProvider, isAIError } from "@study-platform/ai";

import { aiErrorMessageKey, type AiSettings } from "../../services/ai-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import {
  deleteApiKey,
  getKeyStatus,
  loadAiSettings,
  saveAiSettings,
  storeApiKey,
  testAiConnection,
  type KeyStatus,
} from "../../services/ai-service";
import { GlassIconTile } from "../gradient-surface";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Icon } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { Segmented, type SegmentOption } from "../segmented";
import { TextField } from "../text-field";

const NO_CAPITALIZE = "none" as const;

/** Labeled single-choice picker (segmented chips with check state). */
function Picker({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: SegmentOption<string>[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const styles = useLearningStyles();
  return (
    <View style={styles.actions}>
      <Text style={styles.label}>{label}</Text>
      <Segmented
        accessibilityLabel={label}
        options={options}
        value={selected}
        onChange={onSelect}
      />
    </View>
  );
}

export function AiSettingsSection() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [keyStatus, setKeyStatus] = useState<KeyStatus>({ configured: false, masked: null });
  const [keyInput, setKeyInput] = useState("");
  const [modelInput, setModelInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const abort = useAbortOnUnmount();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const providerId = settings?.providerId ?? "pollinations";
  const provider = getProvider(providerId);
  const model = settings?.models[providerId] ?? provider?.defaultModel ?? "";
  const keyless = !(provider?.capabilities.requiresApiKey ?? true);

  const refresh = useCallback(async (forProvider?: string) => {
    const loaded = await loadAiSettings();
    setSettings(loaded);
    setModelInput(loaded.models[forProvider ?? loaded.providerId] ?? "");
    setKeyStatus(await getKeyStatus(forProvider ?? loaded.providerId));
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  const persist = (next: AiSettings) => {
    setSettings(next);
    void saveAiSettings(next).catch(() => undefined);
  };

  const selectProvider = (nextProviderId: string) => {
    if (!settings) return;
    setMessage(null);
    setError(null);
    setKeyInput("");
    persist({ ...settings, providerId: nextProviderId });
    setModelInput(settings.models[nextProviderId] ?? "");
    getKeyStatus(nextProviderId)
      .then(setKeyStatus)
      .catch(() => undefined);
  };

  const selectModel = (nextModel: string) => {
    if (!settings || !nextModel.trim()) return;
    setModelInput(nextModel);
    persist({
      ...settings,
      models: { ...settings.models, [providerId]: nextModel.trim() },
    });
  };

  const onSaveKey = async () => {
    setMessage(null);
    setError(null);
    const saved = await storeApiKey(providerId, keyInput).catch(() => false);
    if (!saved) {
      setError(t("ai.keyInvalid"));
      return;
    }
    setKeyInput("");
    setKeyStatus(await getKeyStatus(providerId));
    setMessage(t("ai.keySaved"));
  };

  const onRemoveKey = async () => {
    await deleteApiKey(providerId).catch(() => undefined);
    setKeyInput("");
    setKeyStatus(await getKeyStatus(providerId));
    setMessage(t("ai.keyRemoved"));
    setError(null);
  };

  const onTest = async () => {
    setTesting(true);
    setMessage(null);
    setError(null);
    try {
      // A freshly typed (unsaved) key is saved first so test uses it.
      if (keyInput.trim()) {
        const saved = await storeApiKey(providerId, keyInput);
        if (!saved) {
          setError(t("ai.keyInvalid"));
          return;
        }
        setKeyInput("");
        setKeyStatus(await getKeyStatus(providerId));
      }
      await testAiConnection(providerId, modelInput.trim() || model, abort.start());
      setMessage(t("ai.testOk"));
    } catch (caught) {
      if (!isCancellation(caught)) {
        setError(t(isAIError(caught) ? aiErrorMessageKey(caught.code) : "ai.errorUnavailable"));
      }
    } finally {
      setTesting(false);
    }
  };

  const ui = StyleSheet.create({
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    body: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      flexShrink: 1,
    },
    notice: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    divider: { height: 1, backgroundColor: theme.colors.divider },
  });

  return (
    <Card backgroundColor={theme.areas.ai.container}>
      <GlassIconTile area={theme.areas.ai} icon="creation" />
      <SectionHeader
        icon="creation"
        title={t("ai.settingsTitle")}
        subtitle={t("ai.settingsBody")}
      />
      <AppButton
        label={t("ai.autoAdvanced")}
        icon="chevron-down"
        expanded={advancedOpen}
        variant="ghost"
        onPress={() => setAdvancedOpen((open) => !open)}
      />
      <Text style={ui.body}>{t("ai.autoAdvancedBody")}</Text>
      {/* Pilot D1: advanced block + key help are one logical
          accordion split by the always-visible divider. */}
      <AccordionReveal
        expanded={advancedOpen}
        groupId="ai-advanced"
        spacing={theme.spacing.sm}
        contentStyle={{ gap: theme.spacing.sm }}
      >
        <>
          <Picker
            label={t("ai.provider")}
            options={AI_PROVIDERS.map((option) => ({
              value: option.id,
              label: t(option.displayNameKey),
              icon: "robot-outline" as const,
            }))}
            selected={providerId}
            onSelect={selectProvider}
          />
          <TextField
            label={t("ai.model")}
            helper={t("ai.modelHint")}
            icon="robot-outline"
            value={modelInput}
            onChangeText={setModelInput}
            onBlur={() => selectModel(modelInput)}
            placeholder={t("ai.modelPlaceholder")}
            autoCapitalize={NO_CAPITALIZE}
            autoCorrect={false}
          />
          {provider && provider.modelPresets.length > 0 ? (
            <Segmented
              accessibilityLabel={t("ai.model")}
              options={provider.modelPresets.map((preset) => ({ value: preset, label: preset }))}
              value={model}
              onChange={selectModel}
            />
          ) : null}

          <View style={ui.divider} />
          <View style={ui.chips}>
            <Chip
              icon={keyless || keyStatus.configured ? "check-circle-outline" : "key-outline"}
              tone={keyless || keyStatus.configured ? "success" : "warning"}
              label={
                keyless
                  ? t("ai.keylessActive")
                  : keyStatus.configured && keyStatus.masked
                    ? t("ai.keyConfigured", { masked: keyStatus.masked })
                    : t("ai.keyNotConfigured")
              }
            />
          </View>
          {keyless ? (
            <View style={ui.notice}>
              <Icon name="information-outline" size={22} color={theme.areas.ai.accent} />
              <Text style={ui.body}>{t("ai.keylessNote")}</Text>
            </View>
          ) : (
            <TextField
              label={t("ai.optionalKey")}
              helper={t("ai.settingsBody")}
              icon="key-outline"
              value={keyInput}
              onChangeText={setKeyInput}
              placeholder={t("ai.keyPlaceholder")}
              secureTextEntry
              autoCapitalize={NO_CAPITALIZE}
              autoCorrect={false}
            />
          )}
          <View style={styles.actions}>
            {!keyless ? (
              <AppButton
                label={keyStatus.configured ? t("ai.replaceKey") : t("ai.saveKey")}
                icon="key-outline"
                variant="primary"
                onPress={() => void onSaveKey()}
                disabled={!keyInput.trim()}
              />
            ) : null}
            <AppButton
              label={testing ? t("ai.testing") : t("ai.testConnection")}
              icon="check-network-outline"
              variant="tonal"
              busy={testing}
              onPress={() => void onTest()}
              disabled={testing || (!keyless && !keyStatus.configured && !keyInput.trim())}
            />
            {!keyless && keyStatus.configured ? (
              <AppButton
                label={t("ai.removeKey")}
                icon="key-remove"
                variant="danger"
                onPress={() =>
                  Alert.alert(t("ai.removeKey"), t("ai.keyNotConfigured"), [
                    { text: t("ui.cancel") },
                    { text: t("ai.removeKey"), onPress: () => void onRemoveKey() },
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
        </>
      </AccordionReveal>
      <View style={ui.divider} />
      <AccordionReveal expanded={advancedOpen} groupId="ai-advanced" spacing={theme.spacing.sm}>
        {!keyless ? (
          <View style={ui.notice}>
            <Icon name="help-circle-outline" size={22} color={theme.areas.ai.accent} />
            <Text style={ui.body}>
              {providerId === "openrouter"
                ? t("ai.whereToGetKeyOpenRouter")
                : t("ai.whereToGetKeyGemini")}
            </Text>
          </View>
        ) : null}
      </AccordionReveal>
      <View style={ui.notice}>
        <Icon name="information-outline" size={22} color={theme.areas.ai.accent} />
        <Text style={ui.body}>{t("ai.freeTierNote")}</Text>
      </View>
      <SectionHeader icon="shield-lock-outline" title={t("ai.privacyTitle")} />
      <Text style={ui.body}>{t("ai.privacyBody")}</Text>
      <View style={ui.notice}>
        <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
        <Text style={ui.body}>{t("ai.worksWithoutAi")}</Text>
      </View>
    </Card>
  );
}
