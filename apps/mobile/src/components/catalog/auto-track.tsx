/**
 * Zero-marking goal picker + assembly status. The ONE question:
 * "O que você quer conquistar?" — tapping a track card auto-adds
 * every subject/module and starts progressive assembly. There are
 * no subject/module checkboxes in this flow, by design.
 */
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { CATALOG_TRACKS } from "../../catalog/catalog-data";
import { firstLessonTitleForTrack } from "../../first-win/first-win-logic";
import { catalogName, moduleCount, trackSubjects } from "../../catalog/catalog-logic";
import type { AssemblyProgress } from "../../catalog/auto-track-logic";
import { FeedbackPulse } from "../../motion";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Card } from "../card";
import { Chip } from "../chip";
import { FeatureCard } from "../feature-card";
import { CardRow } from "../hub";
import { ProgressBar } from "../progress-bar";
import { useAreaSurface } from "../gradient-surface";
import { SectionHeader } from "../section-header";

export interface GoalPickerProps {
  /** Existing profile with subjects: "Completar minha trilha". */
  completing?: boolean;
  busyTrackId?: string | null;
  currentTrackId?: string | null;
  onChooseGoal: (trackId: string) => void;
}

export function GoalPicker({
  completing = false,
  busyTrackId = null,
  currentTrackId = null,
  onChooseGoal,
}: GoalPickerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.lg },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
  });
  // Slice 8: vestibulinho institutions render grouped under
  // their own age-appropriate section, one tap each, never mixed
  // into the main goal cards.
  const mainTracks = CATALOG_TRACKS.filter((entry) => entry.group !== "vestibulinhos");
  const vestibulinhoTracks = CATALOG_TRACKS.filter((entry) => entry.group === "vestibulinhos");
  const rowsOf = (tracks: typeof CATALOG_TRACKS) => {
    const rows = [];
    for (let index = 0; index < tracks.length; index += 2) {
      rows.push(tracks.slice(index, index + 2));
    }
    return rows;
  };
  const renderRows = (rows: ReturnType<typeof rowsOf>) =>
    rows.map((row) => (
      <CardRow key={row.map((entry) => entry.id).join("-")}>
        {row.map((entry) => {
          const entries = trackSubjects(entry);
          const isCurrent = entry.id === currentTrackId;
          const isBusy = entry.id === busyTrackId;
          // Primeira vitória: the choice already names where
          // studying starts (the track's first prebuilt lesson).
          const firstLesson = firstLessonTitleForTrack(entry.id);
          return (
            <FeatureCard
              key={entry.id}
              variant={isCurrent || isBusy ? "vivid" : "compact"}
              area={theme.areas[entry.area]}
              icon={entry.icon}
              title={catalogName(entry.name, locale)}
              subtitle={
                firstLesson
                  ? `${catalogName(entry.description, locale)}\n${t("firstWin.firstLesson", { title: firstLesson })}`
                  : catalogName(entry.description, locale)
              }
              meta={
                isBusy
                  ? t("catalog.statusPreparing")
                  : isCurrent
                    ? t("autoTrack.currentGoal", { track: catalogName(entry.name, locale) })
                    : t("catalog.trackMeta", {
                        subjects: t("catalog.subjectsCount", { count: entries.length }),
                        modules: t("catalog.modulesCount", { count: moduleCount(entries) }),
                      })
              }
              onPress={busyTrackId ? undefined : () => onChooseGoal(entry.id)}
              testID={"onboarding-goal-" + entry.id}
            />
          );
        })}
      </CardRow>
    ));
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t(completing ? "autoTrack.completeMyTrack" : "autoTrack.goalQuestion")}
        icon="compass-outline"
        subtitle={t(completing ? "autoTrack.completeMyTrackBody" : "autoTrack.goalSubtitle")}
      />
      {renderRows(rowsOf(mainTracks))}
      <SectionHeader
        title={t("vestibulinho.sectionTitle")}
        icon="school-outline"
        subtitle={t("vestibulinho.sectionSubtitle")}
      />
      {renderRows(rowsOf(vestibulinhoTracks))}
      <Text style={styles.body}>{t("firstWin.canChangeLater")}</Text>
      <Text style={styles.body}>{t("catalog.privacyNote")}</Text>
    </View>
  );
}

export interface AssemblyStatusProps {
  progress: AssemblyProgress;
  assembling: boolean;
  /** "hero": no card shell, for inside the catalog goal hero
   * (Catálogo A); body text follows the area surface tokens. */
  variant?: "card" | "hero";
}

/** Honest "preparando X de Y" status; never blocks watching. */
export function AssemblyStatus({ progress, assembling, variant = "card" }: AssemblyStatusProps) {
  const surfaceArea = useAreaSurface();
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = StyleSheet.create({
    card: { gap: theme.spacing.sm },
    body: {
      color: surfaceArea ? surfaceArea.onContainerMuted : theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    row: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  });
  if (progress.totalModules === 0) return null;
  const label = progress.complete
    ? t("autoTrack.allReady")
    : t("autoTrack.preparingModules", {
        done: progress.watchableModules,
        total: progress.totalModules,
      });
  const content = (
    <View style={styles.card}>
      <View style={styles.row}>
        <FeedbackPulse signal="pop" signalKey={label} haptic={false}>
          <Chip
            label={label}
            icon={progress.complete ? "check-circle-outline" : "progress-clock"}
            tone={progress.complete ? "success" : "primary"}
          />
        </FeedbackPulse>
        {assembling && !progress.complete ? (
          <Chip label={t("catalog.statusPreparing")} icon="refresh" tone="warning" />
        ) : null}
      </View>
      <ProgressBar
        value={progress.watchableModules / progress.totalModules}
        accessibilityLabel={t("autoTrack.preparingLabel", {
          done: progress.watchableModules,
          total: progress.totalModules,
        })}
        color={theme.colors.success}
      />
      {!progress.complete ? <Text style={styles.body}>{t("autoTrack.preparingBody")}</Text> : null}
    </View>
  );
  return variant === "hero" ? content : <Card>{content}</Card>;
}
