/**
 * R1.11 photo of a question -> step-by-step solution.
 *
 * Automatic AI: snap/pick and the app solves immediately through
 * the keyless chain vision link (best-effort) and saves the
 * extracted question to the bank by itself. Transcription appears
 * only as fallback when vision fails. The image itself is never
 * stored.
 */
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { ActivityIndicator, Image, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { PhotoSolutionDraft } from "@study-platform/ai";

import {
  savePhotoSolutionToBank,
  solvePhotoWithAi,
  type AiToolResult,
} from "../../refinement/ai-tools-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { useUiStore } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Notice, TextField, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { aiErrorText } from "./ai-tools";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

interface PickedPhoto {
  uri: string;
  /** Base64 data URL, only built for vision providers. */
  dataUrl: string | null;
}

export function PhotoSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [transcribed, setTranscribed] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useAbortOnUnmount();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [needsTranscription, setNeedsTranscription] = useState(false);
  const [outcome, setOutcome] = useState<AiToolResult<PhotoSolutionDraft> | null>(null);

  const pick = async (fromCamera: boolean) => {
    setError(null);
    setSaved(null);
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError(t("aiTools.photoPermissionDenied"));
        return;
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.7,
        base64: true,
      };
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const picked: PickedPhoto = {
        uri: asset.uri,
        dataUrl: asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : null,
      };
      setPhoto(picked);
      setOutcome(null);
      // Automatic: solving starts on pick, no extra tap/form.
      await solve(picked.dataUrl, null);
    } catch {
      setError(t("aiTools.photoPickError"));
    }
  };

  const solve = async (imageDataUrl: string | null, transcribedText: string | null) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = await solvePhotoWithAi({
        signal: abort.start(),
        imageDataUrl,
        transcribedText,
        subjectName: t("aiTools.photoSubjectFallback"),
        locale,
      });
      setOutcome(result);
      setNeedsTranscription(false);
      // Automatic save to the bank (image itself never stored).
      try {
        await savePhotoSolutionToBank(
          result.result,
          { providerId: result.providerId, model: result.model },
          t("aiTools.photoSubjectFallback"),
        );
        setSaved(t("aiTools.photoSavedBank"));
      } catch (error) {
        // Solution still shows even if saving fails.
        logBestEffortFailure("photo_solution_save_failed", error);
      }
    } catch (caught) {
      if (isCancellation(caught)) return;
      // Vision failed: transcription is the minimal fallback.
      if (imageDataUrl && !transcribedText) setNeedsTranscription(true);
      setError(aiErrorText(caught, t));
    } finally {
      setBusy(false);
    }
  };

  const canSolve = transcribed.trim().length >= 10;
  const draft = outcome?.result ?? null;

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("aiTools.photoTitle")}
        icon="camera-outline"
        subtitle={t("aiTools.photoSubtitle")}
      />
      <Card>
        <View style={styles.actions}>
          {/* Slice 4 guardrail nudge: attempt first, AI after. The
              solved question is saved to the bank for practice. */}
          <Notice
            tone="primary"
            icon="lightbulb-outline"
            text={t("learningScience.hintAttemptFirst")}
          />
          {/* Stacked, not 2-column: inside card padding a half-width
              button leaves ~78dp of label room, so "Fotografar
              questão" wraps mid-word at font scale 1.3. */}
          <AppButton
            label={t("aiTools.photoCamera")}
            icon="camera-outline"
            variant="primary"
            onPress={() => void pick(true)}
          />
          <AppButton
            label={t("aiTools.photoGallery")}
            icon="image-outline"
            variant="tonal"
            onPress={() => void pick(false)}
          />
          {photo ? (
            <>
              <Image
                source={{ uri: photo.uri }}
                style={{
                  width: "100%",
                  height: 220,
                  borderRadius: theme.shape.large,
                  // Letterbox bands get a surface instead of showing
                  // the card through a contain-fit portrait photo.
                  backgroundColor: theme.colors.surfaceVariant,
                }}
                resizeMode="contain"
                accessibilityLabel={t("aiTools.photoSelected")}
              />
              <Text style={styles.caption} accessibilityLiveRegion="polite">
                {t("aiTools.photoSelected")}
              </Text>
            </>
          ) : null}
          {needsTranscription ? (
            <>
              <Notice
                tone="warning"
                icon="information-outline"
                text={t("aiTools.photoVisionUnavailable")}
              />
              <TextField
                label={t("aiTools.photoTranscribeTitle")}
                value={transcribed}
                onChangeText={setTranscribed}
                placeholder={t("aiTools.photoTranscribePlaceholder")}
                multiline
              />
              <AppButton
                label={t("aiTools.photoSolve")}
                icon="robot-outline"
                variant="primary"
                busy={busy}
                disabled={!canSolve}
                onPress={() => void solve(null, transcribed.trim())}
              />
            </>
          ) : null}
          {busy ? (
            <View style={styles.rowActions}>
              <ActivityIndicator color={theme.colors.primary} size="small" />
              <Text
                style={[styles.body, { flex: 1, minWidth: 0 }]}
                accessibilityLiveRegion="polite"
              >
                {t("aiTools.photoSolving")}
              </Text>
            </View>
          ) : null}
          {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          <Text style={styles.caption}>{t("aiTools.photoPrivacy")}</Text>
        </View>
      </Card>

      {draft && outcome ? (
        <Card>
          <View style={styles.actions}>
            <View style={styles.rowActions}>
              <Chip label={t("aiTools.aiLabel")} icon="robot-outline" tone="primary" />
              {draft.subjectGuess ? (
                <Chip
                  label={draft.subjectGuess}
                  icon={profileSubjectIcon({ name: draft.subjectGuess })}
                />
              ) : null}
              {draft.topicGuess ? (
                <Chip
                  label={draft.topicGuess}
                  icon={profileModuleIcon(draft.subjectGuess ?? "", draft.topicGuess)}
                />
              ) : null}
            </View>
            <SectionHeader title={t("aiTools.photoExtracted")} icon="text-box-outline" />
            <RichText text={draft.extractedText} style={styles.body} />
            {draft.options.map((option, index) => (
              <RichText
                key={index}
                text={[String.fromCharCode(65 + index) + ")", option].join(" ")}
                style={styles.body}
              />
            ))}
            <SectionHeader title={t("aiTools.photoSteps")} icon="format-list-numbered" />
            {draft.steps.map((step, index) => (
              <RichText
                key={index}
                text={[String(index + 1) + ".", step].join(" ")}
                style={styles.body}
              />
            ))}
            <SectionHeader title={t("aiTools.photoFinalAnswer")} icon="check-circle-outline" />
            <RichText text={draft.finalAnswer} style={styles.label} />
            {saved ? <Notice tone="success" icon="check" text={saved} /> : null}
            <View style={styles.rowActions}>
              <AppButton
                label={t("aiTools.regenerate")}
                icon="refresh"
                variant="ghost"
                busy={busy}
                onPress={() => void solve(photo?.dataUrl ?? null, transcribed.trim() || null)}
              />
            </View>
          </View>
        </Card>
      ) : null}
    </View>
  );
}
