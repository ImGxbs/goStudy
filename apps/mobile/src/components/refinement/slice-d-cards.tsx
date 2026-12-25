/**
 * Refinement 2 Slice D surfaces: R2.6 global search (grouped,
 * deep-linked, answers never in snippets), R2.5 automatic backup
 * settings + gentle stale reminder, R2.7 share-module button,
 * R2.17 FSRS settings/migration, R2.19 YouTube metadata refresh
 * status. Base UI style, icon+text (never color alone), reduced
 * motion safe (shared controls settle instantly).
 */
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  FSRS_RETENTION_OPTIONS,
  isUnofficialQuestion,
  questionSourceName,
  type ProvenanceTier,
} from "@study-platform/core";
import type { GlobalSearchResults } from "@study-platform/db";

import {
  BACKUP_INTERVAL_OPTIONS,
  BACKUP_RETENTION_OPTIONS,
  plainSnippet,
  type AutoBackupConfig,
  type SchedulingSettings,
} from "../../refinement/refinement2d-logic";
import {
  dismissBackupReminder,
  exportModuleShare,
  globalSearch,
  loadAutoBackupConfig,
  loadBackupReminder,
  loadLastMetadataRefresh,
  loadSchedulingSettings,
  migrateToFsrs,
  optimizeFsrsParameters,
  pickBackupFolder,
  refreshStaleYouTubeMetadata,
  runBackupNow,
  saveSchedulingSettings,
  setBackupPassword,
  updateAutoBackupConfig,
  type MetadataRefreshSummary,
} from "../../refinement/refinement2d-service";
import {
  clearDiagnostics,
  exportDiagnosticsToCacheFile,
  loadDiagnosticEntries,
} from "../../services/diagnostics-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { runVideoHealthRepair, type VideoHealthSummary } from "../../services/video-health-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ElasticSlider } from "../quick-motion";
import { EmptyState } from "../empty-state";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

function useSliceDStyles() {
  const theme = useTheme();
  const typography = useTypography();
  return StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    group: { gap: theme.spacing.sm },
  });
}

const formatWhen = (iso: string | null, locale: string): string =>
  iso
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(iso),
      )
    : "—";

/* ------------------------------------------------------------------ */
/* R2.6 Global search                                                  */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 10;

export function GlobalSearchSection() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useSliceDStyles();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResults | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);

  const runSearch = useCallback(
    async (nextOffset: number, append: boolean) => {
      if (!query.trim()) return;
      setBusy(true);
      try {
        const page = await globalSearch(query, PAGE_SIZE, nextOffset);
        setSearched(true);
        setOffset(nextOffset);
        setResults((previous) => {
          if (!append || !previous || !page) return page;
          return {
            subjects: [...previous.subjects, ...page.subjects],
            modules: [...previous.modules, ...page.modules],
            lessons: [...previous.lessons, ...page.lessons],
            notes: [...previous.notes, ...page.notes],
            questions: [...previous.questions, ...page.questions],
            flashcards: [...previous.flashcards, ...page.flashcards],
            tasks: [...previous.tasks, ...page.tasks],
            hasMore: page.hasMore,
          };
        });
      } catch {
        Alert.alert(t("refinement2d.searchFailed"));
      } finally {
        setBusy(false);
      }
    },
    [query, t],
  );

  const total = results
    ? results.subjects.length +
      results.modules.length +
      results.lessons.length +
      results.notes.length +
      results.questions.length +
      results.flashcards.length +
      results.tasks.length
    : 0;
  const anyMore = results ? Object.values(results.hasMore).some(Boolean) : false;

  return (
    <View style={styles.group}>
      <Card>
        <SectionHeader
          title={t("refinement2d.searchTitle")}
          icon="magnify"
          subtitle={t("refinement2d.searchSubtitle")}
        />
        <TextField
          label={t("refinement2d.searchTitle")}
          icon="magnify"
          value={query}
          onChangeText={setQuery}
          placeholder={t("refinement2d.searchPlaceholder")}
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={() => void runSearch(0, false)}
        />
        <View style={styles.rowActions}>
          <AppButton
            label={t("refinement2d.searchButton")}
            variant="primary"
            icon="magnify"
            busy={busy}
            disabled={!query.trim()}
            onPress={() => void runSearch(0, false)}
          />
        </View>
        <Text style={styles.body}>{t("refinement2d.searchAnswersHidden")}</Text>
      </Card>

      {searched && total === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("refinement2d.searchTitle")}
          body={t("refinement2d.searchEmpty")}
        />
      ) : null}

      {results && results.subjects.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupSubjects")} icon="book-open" />
          <Card>
            {results.subjects.map((subject) => (
              <ListRow
                key={subject.id}
                label={subject.name}
                icon={profileSubjectIcon(subject)}
                onPress={() =>
                  router.navigate({ pathname: "/study", params: { subjectId: subject.id } })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.modules.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupModules")} icon="file-tree" />
          <Card>
            {results.modules.map((topic) => (
              <ListRow
                key={topic.id}
                label={topic.name}
                subtitle={results.subjects.find((s) => s.id === topic.subjectId)?.name}
                icon={profileModuleIcon(
                  results.subjects.find((s) => s.id === topic.subjectId)?.name ?? "",
                  topic.name,
                )}
                onPress={() =>
                  router.navigate({ pathname: "/study", params: { subjectId: topic.subjectId } })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.lessons.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupLessons")} icon="play-box-multiple" />
          <Card>
            {results.lessons.map((lesson) => (
              <ListRow
                key={lesson.id}
                label={lesson.title}
                subtitle={lesson.description ? plainSnippet(lesson.description, 90) : undefined}
                icon="play-box-multiple"
                onPress={() =>
                  router.navigate({
                    pathname: "/study",
                    params: {
                      ...(lesson.subjectId ? { subjectId: lesson.subjectId } : {}),
                      lessonId: lesson.id,
                    },
                  })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.notes.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupNotes")} icon="note-text-outline" />
          <Card>
            {results.notes.map((note) => (
              <ListRow
                key={note.id}
                label={note.title}
                subtitle={plainSnippet(note.body, 90)}
                icon="note-text-outline"
                onPress={() =>
                  router.navigate({ pathname: "/study", params: { section: "notes" } })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.questions.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupQuestions")} icon="help-circle-outline" />
          <Card>
            {results.questions.map((question) => (
              <ListRow
                key={question.id}
                // Statement only: the search query never selects the
                // payload/answer, so nothing here can leak it.
                label={plainSnippet(question.prompt)}
                subtitle={
                  // Unofficial marking everywhere (Gabriel
                  // 2026-12-23): banca alone would imply official.
                  isUnofficialQuestion({
                    source: question.source,
                    aiProvider: question.aiProvider,
                    provenanceTier: question.provenanceTier as ProvenanceTier | null,
                    sourceName: question.sourceName,
                  })
                    ? t("provenance.unofficialSource", {
                        source:
                          questionSourceName({
                            aiProvider: question.aiProvider,
                            sourceName: question.sourceName,
                            banca: question.banca,
                          }) ??
                          question.banca ??
                          "",
                      })
                    : question.banca
                      ? t("refinement2d.questionMeta", {
                          banca: question.banca,
                          year: question.examYear ?? "",
                        })
                      : undefined
                }
                icon="help-circle-outline"
                onPress={() =>
                  router.navigate({
                    pathname: "/practice",
                    params: { section: "bank", questionId: question.id },
                  })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.flashcards.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupFlashcards")} icon="cards-outline" />
          <Card>
            {results.flashcards.map((card) => (
              <ListRow
                key={card.id}
                // Front only; the back stays hidden until review.
                label={plainSnippet(card.front)}
                icon="cards-outline"
                onPress={() =>
                  router.navigate({ pathname: "/practice", params: { section: "flashcards" } })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {results && results.tasks.length > 0 ? (
        <View style={styles.group}>
          <SectionHeader title={t("refinement2d.groupTasks")} icon="calendar-check-outline" />
          <Card>
            {results.tasks.map((task) => (
              <ListRow
                key={task.id}
                label={task.title}
                subtitle={task.description ? plainSnippet(task.description, 90) : undefined}
                icon={task.recurrence ? "calendar-sync-outline" : "calendar-check-outline"}
                onPress={() =>
                  router.navigate({ pathname: "/progress", params: { section: "agenda" } })
                }
              />
            ))}
          </Card>
        </View>
      ) : null}

      {anyMore ? (
        <AppButton
          label={t("refinement2d.searchMore")}
          icon="chevron-down"
          busy={busy}
          onPress={() => void runSearch(offset + PAGE_SIZE, true)}
        />
      ) : null}
    </View>
  );
}

/** Discreet search entry (Home/Estudar hub; no new tab). */
export function GlobalSearchEntryCard() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Card>
      <ListRow
        label={t("refinement2d.searchTitle")}
        subtitle={t("refinement2d.searchSubtitle")}
        icon="magnify"
        onPress={() => router.navigate({ pathname: "/study", params: { section: "search" } })}
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* R2.5 Backup settings + reminder                                     */
/* ------------------------------------------------------------------ */

export function BackupReminderCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useSliceDStyles();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadBackupReminder()
      .then((state) => {
        if (!cancelled) setShow(state.show);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  if (!show) return null;
  return (
    <Card>
      <SectionHeader title={t("refinement2d.backupReminderTitle")} icon="cloud-off-outline" />
      <Text style={styles.body}>{t("refinement2d.backupReminderBody")}</Text>
      <View style={styles.rowActions}>
        <AppButton
          compact
          label={t("refinement2d.backupReminderAction")}
          variant="primary"
          icon="folder-outline"
          onPress={() => router.push({ pathname: "/settings", params: { section: "data" } })}
        />
        <AppButton
          compact
          label={t("refinement2d.backupReminderDismiss")}
          variant="ghost"
          onPress={() => {
            setShow(false);
            void dismissBackupReminder().catch(() => undefined);
          }}
        />
      </View>
    </Card>
  );
}

export function BackupSettingsCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useSliceDStyles();
  const locale = useUiStore((state) => state.locale);
  const [config, setConfig] = useState<AutoBackupConfig | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const refresh = useCallback(async () => {
    setConfig(await loadAutoBackupConfig());
    setLoadFailed(false);
  }, []);
  useEffect(() => {
    refresh().catch(() => setLoadFailed(true));
  }, [refresh]);

  if (!config) {
    return loadFailed ? (
      <Card>
        <SectionHeader title={t("refinement2d.backupTitle")} icon="backup-restore" />
        <Text style={styles.body}>{t("refinement2d.backupFailed")}</Text>
        <AppButton
          label={t("practice.modes.retry")}
          icon="refresh"
          variant="tonal"
          onPress={() => refresh().catch(() => setLoadFailed(true))}
        />
      </Card>
    ) : null;
  }
  const update = (changes: Partial<AutoBackupConfig>) => {
    void updateAutoBackupConfig(changes)
      .then(setConfig)
      .catch(() => setMessage(t("refinement2d.backupFailed")));
  };

  return (
    <Card>
      <SectionHeader
        title={t("refinement2d.backupTitle")}
        icon="backup-restore"
        subtitle={t("refinement2d.backupBody")}
      />
      <View style={styles.chips}>
        <Chip
          icon={config.enabled ? "check-circle-outline" : "pause-circle-outline"}
          tone={config.enabled ? "success" : "neutral"}
          label={t(config.enabled ? "refinement2d.backupEnabled" : "refinement2d.backupDisabled")}
        />
        <Chip icon="folder-outline" label={config.folderName ?? t("refinement2d.backupNoFolder")} />
        <Chip
          icon="history"
          label={
            config.lastBackupAt
              ? t("refinement2d.backupLast", { date: formatWhen(config.lastBackupAt, locale) })
              : t("refinement2d.backupNever")
          }
        />
        {config.encrypted ? (
          <Chip icon="lock-outline" tone="primary" label={t("refinement2d.backupEncrypted")} />
        ) : null}
      </View>
      {config.lastError ? <Text style={styles.body}>{t("refinement2d.backupFailed")}</Text> : null}
      {message ? <Text style={styles.body}>{message}</Text> : null}
      <Text style={styles.body}>{t("refinement2d.backupForegroundNote")}</Text>

      <View style={styles.rowActions}>
        <AppButton
          compact
          label={t("refinement2d.backupPickFolder")}
          icon="folder-open-outline"
          variant="primary"
          busy={busy}
          onPress={() => {
            setBusy(true);
            pickBackupFolder()
              .then((next) => {
                if (next) setConfig(next);
              })
              .catch(() => undefined)
              .finally(() => setBusy(false));
          }}
        />
        <AppButton
          compact
          label={t("refinement2d.backupNow")}
          icon="content-save-outline"
          busy={busy}
          disabled={!config.folderUri}
          onPress={() => {
            setBusy(true);
            runBackupNow()
              .then(async (result) => {
                setMessage(
                  result.ok
                    ? t("refinement2d.backupDone", { file: result.fileName ?? "" })
                    : t("refinement2d.backupFailed"),
                );
                await refresh();
              })
              .catch(() => setMessage(t("refinement2d.backupFailed")))
              .finally(() => setBusy(false));
          }}
        />
        <AppButton
          compact
          label={t(config.enabled ? "refinement2d.backupDisable" : "refinement2d.backupEnable")}
          icon="power"
          variant="ghost"
          onPress={() => update({ enabled: !config.enabled })}
        />
      </View>

      <Text style={styles.body}>{t("refinement2d.backupInterval")}</Text>
      <View style={styles.chips}>
        {BACKUP_INTERVAL_OPTIONS.map((days) => (
          <Chip
            key={days}
            label={t("refinement2d.backupIntervalDays", { count: days })}
            selected={config.intervalDays === days}
            onPress={() => update({ intervalDays: days })}
          />
        ))}
      </View>
      <Text style={styles.body}>{t("refinement2d.backupRetention")}</Text>
      <View style={styles.chips}>
        {BACKUP_RETENTION_OPTIONS.map((count) => (
          <Chip
            key={count}
            label={t("refinement2d.backupRetentionCount", { count })}
            selected={config.retention === count}
            onPress={() => update({ retention: count })}
          />
        ))}
      </View>

      <TextField
        label={t("refinement2d.backupPassword")}
        icon="lock-outline"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        placeholder={t("refinement2d.backupPassword")}
      />
      <View style={styles.rowActions}>
        <AppButton
          compact
          label={t("refinement2d.backupPasswordSet")}
          icon="lock-outline"
          disabled={password.length < 4}
          onPress={() => {
            void setBackupPassword(password)
              .then(async () => {
                setPassword("");
                await refresh();
              })
              .catch(() => setMessage(t("refinement2d.backupFailed")));
          }}
        />
        {config.encrypted ? (
          <AppButton
            compact
            label={t("refinement2d.backupPasswordClear")}
            icon="lock-off-outline"
            variant="ghost"
            onPress={() => {
              void setBackupPassword(null)
                .then(refresh)
                .catch(() => setMessage(t("refinement2d.backupFailed")));
            }}
          />
        ) : null}
        <AppButton
          compact
          label={t("refinement2d.backupRestore")}
          icon="restore"
          variant="tonal"
          onPress={() => router.push("/profiles")}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* R2.7 Share module button                                            */
/* ------------------------------------------------------------------ */

export function ShareModuleButton({
  subjectId,
  topicId,
  label,
}: {
  subjectId: string;
  topicId: string | null;
  label?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <AppButton
      label={label ?? t(topicId ? "refinement2d.shareModule" : "refinement2d.shareSubject")}
      icon="share-variant-outline"
      busy={busy}
      onPress={() => {
        setBusy(true);
        exportModuleShare(subjectId, topicId)
          .then(async (result) => {
            if (!result) {
              Alert.alert(t("refinement2d.shareFailed"));
              return;
            }
            if (await Sharing.isAvailableAsync()) {
              await Sharing.shareAsync(result.uri, { mimeType: "application/octet-stream" });
            } else {
              Alert.alert(t("refinement2d.shareFailed"));
            }
          })
          .catch(() => Alert.alert(t("refinement2d.shareFailed")))
          .finally(() => setBusy(false));
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* R2.17 FSRS settings                                                 */
/* ------------------------------------------------------------------ */

export function FsrsSettingsCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useSliceDStyles();
  const [settings, setSettings] = useState<SchedulingSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadSettings = useCallback(() => {
    loadSchedulingSettings()
      .then((loaded) => {
        setSettings(loaded);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(() => {
    loadSettings();
  }, [loadSettings]);
  if (!settings) {
    return loadFailed ? (
      <Card>
        <SectionHeader title={t("refinement2d.fsrsTitle")} icon="cards-outline" />
        <Text style={styles.body}>{t("refinement2d.fsrsMigrationFailed")}</Text>
        <AppButton
          label={t("practice.modes.retry")}
          icon="refresh"
          variant="tonal"
          onPress={loadSettings}
        />
      </Card>
    ) : null;
  }

  const chooseRetention = (retention: number) => {
    const previous = settings;
    const next = { ...settings, retention };
    setSettings(next);
    void saveSchedulingSettings(next).catch(() => {
      // Optimistic UI must not lie about what was persisted.
      setSettings(previous);
      setMessage(t("refinement2d.fsrsMigrationFailed"));
    });
  };

  const confirmMigrate = () => {
    Alert.alert(
      t("refinement2d.fsrsMigrateConfirmTitle"),
      t("refinement2d.fsrsMigrateConfirmBody"),
      [
        { text: t("ui.cancel") },
        {
          text: t("refinement2d.fsrsMigrateBackupFirst"),
          onPress: () => router.push("/profiles"),
        },
        {
          text: t("refinement2d.fsrsMigrate"),
          onPress: () => {
            setBusy(true);
            migrateToFsrs(settings.retention)
              .then(async (result) => {
                setMessage(
                  result.ok
                    ? t("refinement2d.fsrsMigrated", { count: result.migrated })
                    : t("refinement2d.fsrsMigrationFailed"),
                );
                setSettings(await loadSchedulingSettings());
              })
              .catch(() => setMessage(t("refinement2d.fsrsMigrationFailed")))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  return (
    <Card>
      <SectionHeader
        title={t("refinement2d.fsrsTitle")}
        icon="cards-outline"
        subtitle={t("refinement2d.fsrsBody")}
      />
      <View style={styles.chips}>
        <Chip
          icon="brain"
          tone={settings.algorithm === "fsrs" ? "success" : "neutral"}
          label={t(
            settings.algorithm === "fsrs"
              ? "refinement2d.fsrsCurrentFsrs"
              : "refinement2d.fsrsCurrentSm2",
          )}
        />
      </View>
      <Text style={styles.body}>{t("refinement2d.fsrsRetention")}</Text>
      <ElasticSlider
        label={t("refinement2d.fsrsRetention")}
        value={settings.retention}
        min={FSRS_RETENTION_OPTIONS[0]}
        max={FSRS_RETENTION_OPTIONS[FSRS_RETENTION_OPTIONS.length - 1]!}
        step={0.05}
        valueLabel={t("refinement2d.fsrsRetentionValue", {
          percent: Math.round(settings.retention * 100),
        })}
        onChange={chooseRetention}
      />
      {settings.algorithm === "fsrs" ? (
        <View style={styles.group}>
          <Text style={styles.body}>
            {settings.fittedParameters
              ? t("content.fsrsFitted", { count: settings.fittedReviewCount })
              : t("content.fsrsDefaults")}
          </Text>
          <Text style={styles.body}>{t("content.leechBody")}</Text>
          <AppButton
            label={t("content.fsrsOptimize")}
            icon="tune"
            variant="tonal"
            busy={busy}
            onPress={() => {
              setBusy(true);
              optimizeFsrsParameters()
                .then(async (outcome) => {
                  setMessage(
                    outcome.fitted
                      ? t("content.fsrsOptimized", {
                          reviews: outcome.reviews,
                          leeches: outcome.leechCount,
                        })
                      : outcome.reason === "insufficient-sample"
                        ? t("content.fsrsInsufficient", { reviews: outcome.reviews })
                        : t("content.fsrsNoImprovement", { leeches: outcome.leechCount }),
                  );
                  setSettings(await loadSchedulingSettings());
                })
                .catch(() => setMessage(t("refinement2d.fsrsMigrationFailed")))
                .finally(() => setBusy(false));
            }}
          />
        </View>
      ) : null}
      {message ? <Text style={styles.body}>{message}</Text> : null}
      {settings.algorithm !== "fsrs" ? (
        <View style={styles.rowActions}>
          <AppButton
            label={t("refinement2d.fsrsMigrate")}
            icon="swap-horizontal"
            variant="primary"
            busy={busy}
            onPress={confirmMigrate}
          />
        </View>
      ) : (
        <Text style={styles.body}>{t("refinement2d.fsrsOneWay")}</Text>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* R2.19 YouTube metadata refresh                                      */
/* ------------------------------------------------------------------ */

export function YouTubeRefreshCard() {
  const { t } = useTranslation();
  const styles = useSliceDStyles();
  const locale = useUiStore((state) => state.locale);
  const [summary, setSummary] = useState<MetadataRefreshSummary | null>(null);
  const [health, setHealth] = useState<VideoHealthSummary | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadLastMetadataRefresh()
      .then(setSummary)
      .catch((error) => logBestEffortFailure("metadata_summary_read_failed", error));
  }, []);
  return (
    <Card>
      <SectionHeader
        title={t("refinement2d.youtubeTitle")}
        icon="youtube"
        subtitle={t("refinement2d.youtubeBody")}
      />
      <Text style={styles.body}>
        {summary
          ? t("refinement2d.youtubeLast", {
              date: formatWhen(summary.at, locale),
              checked: summary.checked,
              updated: summary.updated,
              unavailable: summary.unavailable,
            })
          : t("refinement2d.youtubeNever")}
      </Text>
      <Text style={styles.body}>{t("settings.videoHealthBody")}</Text>
      {health ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t("settings.videoHealthResult", {
            probed: health.probed,
            replaced: health.replaced,
            suspect: health.counts?.suspect ?? health.suspect,
          })}
        </Text>
      ) : null}
      <View style={styles.rowActions}>
        <AppButton
          label={t("refinement2d.youtubeRefreshNow")}
          icon="refresh"
          busy={busy}
          onPress={() => {
            setBusy(true);
            // Metadata refresh + dead-video probe/replacement in
            // one explicit tap; both budget-capped and keyless.
            void (async () => {
              const result = await refreshStaleYouTubeMetadata({ force: true }).catch((error) => {
                logBestEffortFailure("metadata_refresh_manual_failed", error);
                return null;
              });
              if (result) setSummary(result);
              const healthResult = await runVideoHealthRepair(locale, { force: true }).catch(
                (error) => {
                  logBestEffortFailure("video_health_manual_failed", error);
                  return null;
                },
              );
              if (healthResult) setHealth(healthResult);
            })().finally(() => setBusy(false));
          }}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Pre-APK M10 local diagnostics                                       */
/* ------------------------------------------------------------------ */

/**
 * Local-only error log card: shows how many sanitized records are
 * stored on device and exports them ONLY on explicit tap (share
 * sheet). No SDK, no server, no automatic sending, no study content
 * or keys (entries are redacted at write time).
 */
export function DiagnosticsSettingsCard() {
  const { t } = useTranslation();
  const styles = useSliceDStyles();
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    loadDiagnosticEntries()
      .then((entries) => setCount(entries.length))
      .catch(() => setCount(0));
  }, []);
  useEffect(reload, [reload]);
  return (
    <Card>
      <SectionHeader
        title={t("diagnostics.title")}
        icon="stethoscope"
        subtitle={t("diagnostics.body")}
      />
      <Text style={styles.body}>
        {count === 0 ? t("diagnostics.empty") : t("diagnostics.count", { count: count ?? 0 })}
      </Text>
      <View style={styles.rowActions}>
        <AppButton
          compact
          label={t("diagnostics.export")}
          icon="share-variant"
          busy={busy}
          disabled={count === 0}
          onPress={() => {
            setBusy(true);
            exportDiagnosticsToCacheFile()
              .then(async (uri) => {
                if (await Sharing.isAvailableAsync()) {
                  await Sharing.shareAsync(uri, { mimeType: "application/json" });
                }
              })
              .catch(() => undefined)
              .finally(() => setBusy(false));
          }}
        />
        <AppButton
          compact
          label={t("diagnostics.clear")}
          icon="delete-outline"
          variant="danger"
          disabled={count === 0}
          onPress={() => {
            Alert.alert(t("diagnostics.clearConfirmTitle"), t("diagnostics.clearConfirmBody"), [
              { text: t("recovery.cancel"), style: "cancel" },
              {
                text: t("diagnostics.clear"),
                style: "destructive",
                onPress: () => {
                  void clearDiagnostics().then(reload);
                },
              },
            ]);
          }}
        />
      </View>
    </Card>
  );
}
