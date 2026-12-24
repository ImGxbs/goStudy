import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "../src/components/app-text";
import { useTranslation } from "react-i18next";

import type { Profile } from "@study-platform/core";
import { ProfileFileError, type ExportKind } from "@study-platform/profile";

import { AppButton } from "../src/components/app-button";
import { Card } from "../src/components/card";
import { Chip } from "../src/components/chip";
import { EmptyState } from "../src/components/empty-state";
import { Icon } from "../src/components/icon";
import { Notice } from "../src/components/learning/shared";
import { ListRow } from "../src/components/list-row";
import { Screen } from "../src/components/screen";
import { SectionHeader } from "../src/components/section-header";
import { TextField } from "../src/components/text-field";
import {
  applyImportCandidate,
  createProfile,
  deleteProfile,
  exportToCacheFile,
  fileNeedsPassword,
  listProfiles,
  readImportCandidate,
  selectProfile,
  type ImportCandidate,
} from "../src/services/profile-service";
import { syncAllReminders } from "../src/services/planning-service";
import { applyStoredSettings } from "../src/services/settings-service";
import { sectionStateStore } from "../src/store/section-state-logic";
import {
  applyModuleShare,
  isModuleShareFile,
  previewModuleShare,
} from "../src/refinement/refinement2d-service";
import { GlassIconTile } from "../src/components/gradient-surface";
import { BACK_PRIORITY } from "../src/navigation/back-registry";
import { useBackHandler } from "../src/navigation/use-back-handler";
import { useTheme, useTypography } from "../src/theme-context";

/**
 * Stage 2 profile management: create/list/select/delete local
 * profiles, export .studyprofile (compact / full / encrypted full),
 * import with preview + merge/replace. Data persists in SQLite.
 */
export default function ProfilesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [candidate, setCandidate] = useState<ImportCandidate | null>(null);
  const [pendingUri, setPendingUri] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const result = await listProfiles();
    setProfiles(result.profiles);
    setActiveId(result.activeId);
    setLoaded(true);
  }, []);

  /**
   * The active profile changed (select/create/delete/import):
   * per-profile settings (locale/theme/font) must apply now, not on
   * next restart; reminders must follow the new profile's tasks;
   * and preserved section state (filters, drafts, scroll offsets —
   * keyed without a profile) must not leak the previous profile's
   * subject/question ids into this one.
   */
  const onActiveProfileChanged = useCallback(async () => {
    sectionStateStore.clear();
    setCandidate(null);
    setNeedsPassword(false);
    setPendingUri(null);
    await applyStoredSettings().catch(() => undefined);
    await syncAllReminders().catch(() => undefined);
  }, []);

  useEffect(() => {
    refresh().catch(() => setFeedback({ tone: "error", text: t("profiles.errorGeneric") }));
  }, [refresh, t]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFeedback(null);
    try {
      await work();
    } catch (error) {
      // Duck-type as well as instanceof: extending Error can break
      // instanceof under Hermes/Babel, which would mask typed file
      // errors (wrong password, corrupted) as generic failures.
      const code =
        error instanceof ProfileFileError
          ? error.code
          : error instanceof Error && error.name === "ProfileFileError"
            ? (error as Error & { code?: string }).code
            : undefined;
      console.error("[profiles]", code ?? "UNKNOWN", error);
      const key =
        code === "WRONG_PASSWORD" || code === "PASSWORD_REQUIRED"
          ? "profiles.errorWrongPassword"
          : code === "UNSUPPORTED_VERSION"
            ? "profiles.errorUnsupported"
            : code
              ? "profiles.errorCorrupted"
              : "profiles.errorGeneric";
      const detail =
        __DEV__ && error instanceof Error
          ? `\n\n[dev] ${code ?? error.name}: ${error.message}`
          : "";
      setFeedback({ tone: "error", text: `${t(key)}${detail}` });
    } finally {
      setBusy(false);
    }
  };

  const onCreate = () =>
    run(async () => {
      if (!name.trim()) return;
      await createProfile(name);
      setName("");
      await onActiveProfileChanged();
      await refresh();
    });

  const onExport = (kind: ExportKind, encrypted: boolean) =>
    run(async () => {
      const uri = await exportToCacheFile(kind, encrypted ? password : undefined);
      if (encrypted) setPassword("");
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "application/octet-stream" });
      } else {
        // Never a silent dead end: the file exists but cannot leave.
        setFeedback({ tone: "error", text: t("profiles.errorGeneric") });
      }
    });

  const onImportPick = () =>
    run(async () => {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.[0]) return;
      const uri = result.assets[0].uri;
      if (await fileNeedsPassword(uri)) {
        setPendingUri(uri);
        setNeedsPassword(true);
        return;
      }
      setCandidate(await readImportCandidate(uri));
    });

  const onUnlockImport = () =>
    run(async () => {
      if (!pendingUri) return;
      setCandidate(await readImportCandidate(pendingUri, password));
      setPassword("");
      setNeedsPassword(false);
      setPendingUri(null);
    });

  // Leaving (Android back or the on-screen back button): an open
  // import preview / password prompt is cancelled first (same as
  // its cancel button); otherwise pop the stack, falling back to
  // Home on a cold deep link instead of exiting.
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const requestLeave = () => {
    if (candidate !== null) {
      setCandidate(null);
      return;
    }
    if (needsPassword) {
      setNeedsPassword(false);
      setPendingUri(null);
      return;
    }
    goBack();
  };
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      requestLeave();
      return true;
    },
    { enabled: candidate !== null || needsPassword },
  );

  const onApplyImport = (mode: "merge" | "replace") =>
    run(async () => {
      if (!candidate) return;
      await applyImportCandidate(candidate, mode);
      // Import may change the active profile/settings/tasks.
      await onActiveProfileChanged();
      setPassword("");
      await refresh();
      setFeedback({ tone: "success", text: t("profiles.importDone") });
    });

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.md },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      flexShrink: 1,
    },
    heroBody: {
      color: theme.areas.home.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    notice: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    warning: {
      color: theme.colors.warning,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
      flexShrink: 1,
    },
    divider: { height: 1, backgroundColor: theme.colors.divider },
    choice: {
      backgroundColor: theme.colors.surfaceElevated,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
      gap: theme.spacing.sm,
    },
  });

  return (
    <Screen
      title={t("profiles.heading")}
      backAction={{ label: t("profiles.back"), onPress: requestLeave }}
    >
      <View style={styles.sections}>
        {feedback ? (
          <Notice
            tone={feedback.tone}
            icon={feedback.tone === "success" ? "check-circle-outline" : "alert-circle-outline"}
            text={feedback.text}
            actionLabel={feedback.tone === "error" ? t("practice.modes.retry") : undefined}
            onAction={
              feedback.tone === "error"
                ? () =>
                    refresh()
                      .then(() => setFeedback(null))
                      .catch(() => undefined)
                : undefined
            }
          />
        ) : null}
        <Card backgroundColor={theme.areas.home.container}>
          <GlassIconTile area={theme.areas.home} icon="account-plus-outline" />
          <SectionHeader icon="account-plus-outline" title={t("profiles.create")} />
          <Text style={styles.heroBody}>{t("profiles.body")}</Text>
          <TextField
            label={t("profiles.namePlaceholder")}
            icon="account-outline"
            value={name}
            onChangeText={setName}
            placeholder={t("profiles.namePlaceholder")}
            autoCapitalize="words"
          />
          <AppButton
            label={t("profiles.create")}
            icon="account-plus-outline"
            variant="primary"
            disabled={busy || !name.trim()}
            onPress={onCreate}
          />
        </Card>

        {!loaded ? (
          <View style={styles.chips}>
            <Chip icon="timer-sand" tone="primary" label={t("profiles.loading")} />
          </View>
        ) : profiles.length === 0 ? (
          <EmptyState
            icon="account-outline"
            title={t("profiles.empty")}
            body={t("profiles.body")}
          />
        ) : (
          profiles.map((profile) => {
            const active = profile.id === activeId;
            return (
              <Card
                key={profile.id}
                backgroundColor={active ? theme.areas.settings.container : undefined}
              >
                <ListRow icon="account-outline" label={profile.displayName} selected={active} />
                {active ? (
                  <View style={styles.chips}>
                    <Chip icon="check" tone="success" label={t("profiles.active")} />
                  </View>
                ) : null}
                <View style={styles.sections}>
                  {!active ? (
                    <AppButton
                      label={t("profiles.select")}
                      icon="account-check-outline"
                      variant="tonal"
                      disabled={busy}
                      onPress={() =>
                        run(async () => {
                          await selectProfile(profile.id);
                          await onActiveProfileChanged();
                          await refresh();
                        })
                      }
                    />
                  ) : null}
                  <AppButton
                    label={t("profiles.delete")}
                    icon="trash-can-outline"
                    variant="danger"
                    disabled={busy}
                    onPress={() =>
                      Alert.alert(t("profiles.delete"), profile.displayName, [
                        { text: t("ui.cancel") },
                        {
                          text: t("profiles.delete"),
                          onPress: () =>
                            void run(async () => {
                              await deleteProfile(profile.id);
                              await onActiveProfileChanged();
                              await refresh();
                            }),
                        },
                      ])
                    }
                  />
                </View>
              </Card>
            );
          })
        )}

        {/* Import password/preview render ABOVE the export card:
            they used to append below it, off-screen after picking
            a file, so the next step looked like nothing happened. */}
        {needsPassword ? (
          <Card backgroundColor={theme.areas.settings.container}>
            <SectionHeader icon="lock-outline" title={t("profiles.passwordPlaceholder")} />
            <TextField
              label={t("profiles.passwordPlaceholder")}
              helper={t("profiles.passwordWarning")}
              icon="lock-outline"
              value={password}
              onChangeText={setPassword}
              placeholder={t("profiles.passwordPlaceholder")}
              secureTextEntry
              testID="profile-import-password"
              autoFocus
            />
            <AppButton
              label={t("profiles.import")}
              icon="lock-open-outline"
              variant="primary"
              disabled={busy || password.length === 0}
              onPress={onUnlockImport}
            />
            <AppButton
              label={t("profiles.cancel")}
              icon="close"
              variant="ghost"
              disabled={busy}
              onPress={() => {
                setNeedsPassword(false);
                setPendingUri(null);
              }}
            />
          </Card>
        ) : null}

        {candidate && isModuleShareFile(candidate.parsed) ? (
          <Card>
            <SectionHeader
              icon="share-variant-outline"
              title={t("refinement2d.shareImportTitle")}
              subtitle={t("refinement2d.shareImportBody", {
                subject: previewModuleShare(candidate.parsed).subjectName,
              })}
            />
            <ListRow
              icon="book-open"
              label={t("refinement2d.shareImportCounts", {
                lessons: previewModuleShare(candidate.parsed).lessons,
                questions: previewModuleShare(candidate.parsed).questions,
                flashcards: previewModuleShare(candidate.parsed).flashcards,
              })}
            />
            <View style={styles.chips}>
              {previewModuleShare(candidate.parsed).officialQuestions > 0 ? (
                <Chip
                  icon="bank-outline"
                  tone="primary"
                  label={t("refinement2d.shareImportOfficial", {
                    count: previewModuleShare(candidate.parsed).officialQuestions,
                  })}
                />
              ) : null}
              {previewModuleShare(candidate.parsed).aiQuestions +
                previewModuleShare(candidate.parsed).aiFlashcards >
              0 ? (
                <Chip
                  icon="creation"
                  label={t("refinement2d.shareImportAi", {
                    count:
                      previewModuleShare(candidate.parsed).aiQuestions +
                      previewModuleShare(candidate.parsed).aiFlashcards,
                  })}
                />
              ) : null}
            </View>
            <Text style={styles.body}>{t("refinement2d.shareImportNote")}</Text>
            <AppButton
              label={t("refinement2d.shareImportAction")}
              icon="download-outline"
              variant="primary"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  const counts = await applyModuleShare(candidate.parsed);
                  setCandidate(null);
                  await refresh();
                  Alert.alert(
                    t("refinement2d.shareImported", {
                      added: counts?.added ?? 0,
                      deduped: counts?.deduped ?? 0,
                    }),
                  );
                })
              }
            />
            <AppButton
              label={t("profiles.cancel")}
              icon="close"
              variant="ghost"
              disabled={busy}
              onPress={() => setCandidate(null)}
            />
          </Card>
        ) : candidate ? (
          <Card>
            <SectionHeader icon="file-eye-outline" title={t("profiles.previewTitle")} />
            <ListRow
              icon="account-outline"
              label={t("profiles.previewBody", {
                name: candidate.parsed.manifest.profile?.displayName ?? "",
                kind: t(
                  candidate.parsed.manifest.exportKind === "full"
                    ? "profiles.kindFull"
                    : "profiles.kindCompact",
                ),
                date: candidate.parsed.manifest.exportedAt.slice(0, 10),
              })}
            />
            <ListRow
              icon="account-multiple-outline"
              label={t("profiles.previewCounts", {
                inserted: candidate.preview.profiles.inserted,
                updated: candidate.preview.profiles.updated,
                unchanged: candidate.preview.profiles.unchanged,
              })}
            />
            <ListRow
              icon="calendar-outline"
              label={t("profiles.previewPlanning", {
                tasks: candidate.preview.tasks.incoming,
                goals: candidate.preview.goals.incoming,
                sessions: candidate.preview.studySessions.incoming,
                essays: candidate.preview.essays.incoming,
              })}
            />
            <View style={styles.choice}>
              <Icon name="source-merge" size={26} color={theme.colors.primary} />
              <AppButton
                label={t("profiles.merge")}
                icon="source-merge"
                variant="primary"
                disabled={busy}
                onPress={() => onApplyImport("merge")}
              />
            </View>
            <View style={styles.choice}>
              <Icon name="alert-outline" size={26} color={theme.colors.warning} />
              <View style={styles.notice}>
                <Icon name="alert-circle-outline" size={22} color={theme.colors.warning} />
                <Text style={styles.warning}>{t("profiles.replaceWarning")}</Text>
              </View>
              <AppButton
                label={t("profiles.replace")}
                icon="trash-can-outline"
                variant="danger"
                disabled={busy}
                onPress={() =>
                  Alert.alert(t("profiles.replace"), t("profiles.replaceWarning"), [
                    { text: t("ui.cancel") },
                    {
                      text: t("profiles.replace"),
                      onPress: () => onApplyImport("replace"),
                    },
                  ])
                }
              />
            </View>
            <AppButton
              label={t("profiles.cancel")}
              icon="close"
              variant="ghost"
              disabled={busy}
              onPress={() => setCandidate(null)}
            />
          </Card>
        ) : null}

        <Card>
          <SectionHeader
            icon="folder-account-outline"
            title={t("profiles.import")}
            subtitle={t("profiles.body")}
          />
          <AppButton
            label={t("profiles.exportCompact")}
            icon="archive-outline"
            variant="secondary"
            disabled={busy || !activeId}
            onPress={() => onExport("compact", false)}
          />
          <AppButton
            label={t("profiles.exportFull")}
            icon="share-variant-outline"
            variant="tonal"
            disabled={busy || !activeId}
            onPress={() => onExport("full", false)}
          />
          <View style={styles.divider} />
          <TextField
            label={t("profiles.passwordPlaceholder")}
            icon="lock-outline"
            value={password}
            onChangeText={setPassword}
            placeholder={t("profiles.passwordPlaceholder")}
            secureTextEntry
          />
          <View style={styles.notice}>
            <Icon name="alert-outline" size={22} color={theme.colors.warning} />
            <Text style={styles.warning}>{t("profiles.passwordWarning")}</Text>
          </View>
          <AppButton
            label={t("profiles.exportEncrypted")}
            icon="lock-outline"
            variant="secondary"
            disabled={busy || !activeId || password.length === 0}
            onPress={() => onExport("full", true)}
          />
          <View style={styles.divider} />
          <AppButton
            label={t("profiles.import")}
            icon="download-outline"
            variant="primary"
            disabled={busy}
            onPress={onImportPick}
          />
          {busy ? (
            <View style={styles.chips}>
              <Chip icon="timer-sand" tone="primary" label={t("profiles.loading")} />
            </View>
          ) : null}
        </Card>
      </View>
    </Screen>
  );
}
