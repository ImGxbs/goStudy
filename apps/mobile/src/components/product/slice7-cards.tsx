/**
 * Slice 7 product surfaces: mind maps from summaries, widget
 * preparation card (Settings), accessibility presets and the
 * capacity-aware hours/day plan card. Modo escola moved to
 * components/school (A · Pacote pronto, 2026-12-29) and Anki/
 * cloze to components/card-vault (C · Cofre dos cartões,
 * 2026-12-29); the WidgetCard stays here and in Configurações,
 * out of the school screen.
 *
 * All offline/keyless: device TTS over on-device text (never
 * YouTube audio), answers only post-attempt or behind an explicit
 * reveal tap, 4 tabs preserved (sections live in Praticar ›
 * Ferramentas / Settings / Progresso).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  capacityPlan,
  EXTRA_TIME_OPTIONS,
  HOURS_PER_DAY_OPTIONS,
  mindMapFromSummary,
  type Slice7Settings,
  type WidgetSnapshot,
} from "../../product/slice7-logic";
import {
  loadSlice7Data,
  loadSlice7Settings,
  loadWidgetSnapshot,
  refreshWidgetSnapshot,
  saveSlice7Settings,
  type Slice7Data,
} from "../../product/slice7-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";

function useSlice7Data() {
  const [data, setData] = useState<Slice7Data | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const next = await loadSlice7Data().catch((error) => {
      logBestEffortFailure("slice7_data_load_failed", error);
      return null;
    });
    setData(next);
    setLoaded(true);
    return next;
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loaded, reload, setData };
}

const bulletLine = (text: string) => ["•", text].join(" ");

const hoursOptionLabel = (option: number) => `${String(option).replace(".", ",")}h`;

/* ------------------------------------------------------------------ */
/* Widget preparation (standalone-only, honest in Expo Go)             */
/* ------------------------------------------------------------------ */

export function WidgetCard() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot | null>(null);

  const refresh = useCallback(async () => {
    const next = await refreshWidgetSnapshot();
    if (next) setSnapshot(next);
  }, []);
  useEffect(() => {
    loadWidgetSnapshot()
      .then((stored) => {
        if (stored) setSnapshot(stored);
        else void refresh();
      })
      .catch(() => undefined);
  }, [refresh]);

  return (
    <Card>
      <SectionHeader
        title={t("slice7.widgetTitle")}
        icon="widgets-outline"
        subtitle={t("slice7.widgetSubtitle")}
      />
      <View style={styles.actions}>
        <Notice tone="primary" icon="information-outline" text={t("slice7.widgetHonest")} />
        {snapshot ? (
          <>
            <Text style={styles.body}>{t("slice7.widgetDue", { count: snapshot.dueCards })}</Text>
            <Text style={styles.body}>
              {t(snapshot.dailyDone ? "slice7.widgetDailyDone" : "slice7.widgetDailyPending")}
            </Text>
            {snapshot.nextLessonTitle ? (
              <Text style={styles.body}>
                {t("slice7.widgetNextLesson", { title: snapshot.nextLessonTitle })}
              </Text>
            ) : null}
            <Text style={styles.caption}>
              {t("slice7.widgetUpdated", {
                when: snapshot.updatedAt.slice(0, 16).replace("T", " "),
              })}
            </Text>
          </>
        ) : null}
        <AppButton
          label={t("slice7.widgetRefresh")}
          icon="refresh"
          variant="tonal"
          onPress={() => void refresh()}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Mind map from a summary                                             */
/* ------------------------------------------------------------------ */

export function MindMapSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const { data, loaded } = useSlice7Data();
  const notes = useMemo(
    () => (data?.notes ?? []).filter((note) => !note.deletedAt && note.body.trim()),
    [data],
  );
  const [noteId, setNoteId] = useState<string | null>(null);
  const note = notes.find((entry) => entry.id === noteId) ?? notes[0] ?? null;
  const map = note ? mindMapFromSummary(note) : null;

  const local = StyleSheet.create({
    center: {
      alignSelf: "center",
      backgroundColor: theme.colors.primaryContainer,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
    },
    centerText: {
      color: theme.colors.onPrimaryContainer,
      fontSize: typography.heading,
      fontWeight: "700",
      textAlign: "center",
    },
    branches: { gap: theme.spacing.sm },
    branch: {
      borderLeftWidth: 3,
      borderLeftColor: theme.colors.primary,
      paddingLeft: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    branchLabel: { color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" },
    leaf: { color: theme.colors.onSurfaceMuted, fontSize: typography.body },
  });

  if (!loaded) return null;
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice7.mindMapTitle")}
        icon="sitemap-outline"
        subtitle={t("slice7.mindMapSubtitle")}
      />
      {!note || !map ? (
        <EmptyState
          icon="sitemap-outline"
          title={t("slice7.mindMapTitle")}
          body={t("slice7.mindMapEmpty")}
        />
      ) : (
        <Card>
          <View style={styles.actions}>
            <ChipRow
              label={t("slice7.mindMapPick")}
              options={notes.slice(0, 12).map((entry) => ({
                value: entry.id,
                label: entry.title.slice(0, 40),
                icon: "note-text-outline" as const,
              }))}
              selected={note.id}
              onSelect={setNoteId}
            />
            <View
              accessible
              accessibilityLabel={[
                map.center,
                ...map.branches.map((branch) => `${branch.label}: ${branch.children.join(", ")}`),
              ].join(". ")}
            >
              <View style={local.center}>
                <Text style={local.centerText}>{map.center}</Text>
              </View>
              <View style={local.branches}>
                {map.branches.map((branch, branchIndex) => (
                  <View key={branchIndex} style={local.branch}>
                    <Text style={local.branchLabel}>{branch.label}</Text>
                    {branch.children.map((child, childIndex) => (
                      <Text key={childIndex} style={local.leaf}>
                        {bulletLine(child)}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </View>
        </Card>
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Accessibility presets (Settings › Acessibilidade)                   */
/* ------------------------------------------------------------------ */

export function AccessibilityPresetsCard() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<Slice7Settings | null>(null);

  useEffect(() => {
    loadSlice7Settings()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  const update = async (next: Slice7Settings) => {
    setSettings(next);
    await saveSlice7Settings(next).catch((error) =>
      logBestEffortFailure("slice7_settings_save_failed", error),
    );
  };

  if (!settings) return null;
  const accessibility = settings.accessibility;
  const toggle = (key: "easyReading" | "highContrast" | "readForMe") =>
    void update({
      ...settings,
      accessibility: { ...accessibility, [key]: !accessibility[key] },
    });

  return (
    <Card>
      <View style={styles.actions}>
        <ListRow
          icon="book-open-variant"
          label={t("slice7.easyReading")}
          subtitle={t("slice7.easyReadingNote")}
          value={t(accessibility.easyReading ? "slice7.on" : "slice7.off")}
          selected={accessibility.easyReading}
          toggle
          onPress={() => toggle("easyReading")}
        />
        <ListRow
          icon="contrast-box"
          label={t("slice7.highContrast")}
          subtitle={t("slice7.highContrastNote")}
          value={t(accessibility.highContrast ? "slice7.on" : "slice7.off")}
          selected={accessibility.highContrast}
          toggle
          onPress={() => toggle("highContrast")}
        />
        <ListRow
          icon="volume-high"
          label={t("slice7.readForMe")}
          subtitle={t("slice7.readForMeNote")}
          value={t(accessibility.readForMe ? "slice7.on" : "slice7.off")}
          selected={accessibility.readForMe}
          toggle
          onPress={() => toggle("readForMe")}
        />
        <Text style={styles.label}>{t("slice7.extraTime")}</Text>
        <Text style={styles.body}>{t("slice7.extraTimeNote")}</Text>
        <View style={styles.rowActions}>
          {EXTRA_TIME_OPTIONS.map((percent) => (
            <Chip
              key={percent}
              label={
                percent === 0 ? t("slice7.extraTimeNone") : t("slice7.extraTimeOption", { percent })
              }
              icon="timer-outline"
              selected={accessibility.extraTimePercent === percent}
              onPress={() =>
                void update({
                  ...settings,
                  accessibility: { ...accessibility, extraTimePercent: percent },
                })
              }
            />
          ))}
        </View>
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Capacity-aware hours/day plan (Progresso › meta)                    */
/* ------------------------------------------------------------------ */

export function CapacityPlanCard({
  modulesTotal,
  studyDays,
}: {
  modulesTotal: number;
  studyDays: number;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<Slice7Settings | null>(null);

  useEffect(() => {
    loadSlice7Settings()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  if (!settings || modulesTotal === 0) return null;
  const hours = settings.hoursPerDay;
  const plan = hours ? capacityPlan({ modulesTotal, studyDays, hoursPerDay: hours }) : null;

  return (
    <Card>
      <SectionHeader title={t("slice7.capacityTitle")} icon="clock-outline" />
      <View style={styles.actions}>
        <Text style={styles.body}>{t("slice7.capacityQuestion")}</Text>
        <View style={styles.rowActions}>
          {HOURS_PER_DAY_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={hoursOptionLabel(option)}
              icon="clock-outline"
              selected={hours === option}
              onPress={() => {
                const next = { ...settings, hoursPerDay: option };
                setSettings(next);
                void saveSlice7Settings(next).catch((error) =>
                  logBestEffortFailure("slice7_settings_save_failed", error),
                );
              }}
            />
          ))}
        </View>
        {plan && hours ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {plan.fits
              ? t("slice7.capacityFits", {
                  modulesText: t("slice7.capacityModules", {
                    count: plan.modulesTotal,
                  }),
                  daysText: t("slice7.capacityDays", { count: plan.studyDays }),
                  minutes: plan.requiredMinutesPerDay,
                })
              : `${t("slice7.capacityRescope", {
                  hours: String(hours).replace(".", ","),
                  fit: plan.modulesFit,
                  modules: plan.modulesTotal,
                  deferred: plan.modulesDeferred,
                })} ${t("slice7.capacitySuggested", {
                  hours: String(plan.suggestedHoursPerDay).replace(".", ","),
                })}`}
          </Text>
        ) : null}
        <Text style={styles.caption}>{t("slice7.capacityNote")}</Text>
      </View>
    </Card>
  );
}
