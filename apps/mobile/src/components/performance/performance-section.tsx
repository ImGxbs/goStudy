/**
 * Desempenho A+ (Gabriel approved 2026-12-27): summary that acts,
 * then one page per destination — the old ~14 stacked blocks in
 * a single scroll are gone. Screen 1 (no scroll): period selector
 * (7/30/90, drives every accuracy number on the screen), accuracy
 * hero with trend + one-line reading, the most urgent weak point
 * with a direct Train-5, and a 2x2 grid of destinations with
 * their key number already visible (Estou melhorando? / Matérias
 * e módulos / O que já conquistei? / Estou lembrando?). Tapping
 * the weak card (or Ver ranking) opens "Onde erro mais" with
 * Módulo/Matéria/Banca/Nível tabs, urgency ranking and the
 * low-evidence block outside the ranking. Week/level/streak are
 * NOT repeated here — they live on the Progresso A+C hub; the
 * full blocks (evolution, exams, planned, daily goal, module
 * progress, level/XP/achievements, retention/consistency/first
 * win) live inside their destination, nothing was dropped.
 * Every number is real local data (performance-service period
 * slices); no evidence = honest empty state, never an invented %.
 * Island untouched; Liquid Glass stays on the floating layer.
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";

import { achievementGesture } from "../../celebration-logic";
import { FeedbackPulse } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import {
  moduleCoverage,
  rankAccuracyGroups,
  subjectReading,
  type AchievementId,
} from "../../services/performance-logic";
import type {
  ModuleGroup,
  NamedGroup,
  PerformanceData,
  PerformancePeriodData,
} from "../../services/performance-service";
import { nextAchievement, trustedWeakPoints } from "../../services/progress-hub-logic";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EMPTY_STATE_ART, EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GlassIconTile } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { CardRow, SectionBack } from "../hub";
import { Icon, type IconName } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { Segmented } from "../segmented";
import { StatTile, StatTileGrid } from "../stat-tile";
import { FirstWinWeekCard } from "../first-win/first-win-week-card";
import { DailyGoalCard } from "../refinement/slice-c-cards";
import { RetentionProgressSection } from "../retention/retention-cards";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const ACHIEVEMENT_ICONS: Record<AchievementId, IconName> = {
  "first-question": "help-circle-outline",
  "questions-100": "counter",
  "questions-500": "counter",
  "questions-1000": "counter",
  "correct-50": "check-circle-outline",
  "correct-250": "check-circle-outline",
  "accuracy-80": "target",
  "first-exam": "clipboard-text-outline",
  "exams-5": "clipboard-text-outline",
  "exam-80": "medal-outline",
  "streak-3": "fire",
  "streak-7": "fire",
  "streak-30": "fire",
  "lessons-10": "play-circle-outline",
  "lessons-50": "play-circle-outline",
  "reviews-100": "cards-outline",
  "module-completed": "flag-checkered",
  "daily-7": "calendar-check",
  "study-10h": "clock-outline",
  "level-5": "star-outline",
  "level-10": "star",
};

export const ACHIEVEMENT_KEYS: Record<AchievementId, string> = {
  "first-question": "performance.achFirstQuestion",
  "questions-100": "performance.achQuestions100",
  "questions-500": "performance.achQuestions500",
  "questions-1000": "performance.achQuestions1000",
  "correct-50": "performance.achCorrect50",
  "correct-250": "performance.achCorrect250",
  "accuracy-80": "performance.achAccuracy80",
  "first-exam": "performance.achFirstExam",
  "exams-5": "performance.achExams5",
  "exam-80": "performance.achExam80",
  "streak-3": "performance.achStreak3",
  "streak-7": "performance.achStreak7",
  "streak-30": "performance.achStreak30",
  "lessons-10": "performance.achLessons10",
  "lessons-50": "performance.achLessons50",
  "reviews-100": "performance.achReviews100",
  "module-completed": "performance.achModuleCompleted",
  "daily-7": "performance.achDaily7",
  "study-10h": "performance.achStudy10h",
  "level-5": "performance.achLevel5",
  "level-10": "performance.achLevel10",
};

export type PerformanceDestination =
  "weak" | "improving" | "modules" | "achievements" | "retention";
type WeakTab = "module" | "subject" | "origin" | "difficulty";
type PeriodKey = "7" | "30" | "90";

export function PerformanceSection({
  data,
  destination: controlledDestination,
  onDestinationChange,
}: {
  data: PerformanceData;
  /**
   * Controlled destination: entry points that name a destination
   * (the Progresso hub's Conquistas card, Home's achievement
   * notice) land straight on that page instead of the summary.
   * Omit for the summary-first internal navigation.
   */
  destination?: PerformanceDestination | null;
  onDestinationChange?: (destination: PerformanceDestination | null) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [periodKey, setPeriodKey] = useState<PeriodKey>("30");
  const [internalDestination, setInternalDestination] = useState<PerformanceDestination | null>(
    null,
  );
  const destination =
    controlledDestination !== undefined ? controlledDestination : internalDestination;
  const setDestination = (next: PerformanceDestination | null) => {
    if (controlledDestination === undefined) setInternalDestination(next);
    onDestinationChange?.(next);
  };
  const [weakTab, setWeakTab] = useState<WeakTab>("module");

  // Android back unwinds exactly one level: destination page ->
  // summary -> (hub handler) Progresso.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setDestination(null);
      return true;
    },
    { enabled: destination !== null },
  );

  const percent = (value: number | null) => (value !== null ? formatPercent(value, locale) : "—");
  const periodDays = Number(periodKey) as 7 | 30 | 90;
  // Real service always provides period slices; the fallback only
  // keeps older fixtures rendering instead of crashing.
  const period: PerformancePeriodData = data.periods?.[periodDays] ?? {
    days: periodDays,
    overall: data.overall,
    trend: null,
    bySubject: data.bySubject,
    byModule: data.byModule.map((group) => ({
      ...group,
      subjectId: data.moduleProgress.find((entry) => entry.moduleId === group.key)?.subjectId ?? "",
      subjectName:
        data.moduleProgress.find((entry) => entry.moduleId === group.key)?.subjectName ?? "",
    })),
    byOrigin: data.byOrigin,
    byDifficulty: data.byDifficulty,
    weakSubjects: data.weakSubjects,
    weakModules: data.weakModules,
    examTrend: data.examTrend,
    retention: data.retention,
  };
  const buckets = data.evolution[periodDays] ?? [];
  const maxMinutes = Math.max(1, ...buckets.map((bucket) => bucket.studyMinutes));
  const chartSummary = buckets
    .map((bucket) =>
      t("performance.bucketDetail", {
        date: bucket.startKey,
        percent: percent(bucket.accuracy),
        answered: bucket.answered,
        minutes: bucket.studyMinutes,
      }),
    )
    .join(". ");

  const originName = (group: NamedGroup): string => {
    switch (group.key) {
      case "originEnem":
        return t("performance.originEnem");
      case "originOpentdb":
        return t("performance.originOpentdb");
      case "originAi":
        return t("performance.originAi");
      case "originImported":
        return t("performance.originImported");
      case "originManual":
        return t("performance.originManual");
      default:
        return group.name;
    }
  };
  const difficultyName = (group: NamedGroup): string =>
    group.key === "easy"
      ? t("performance.difficultyEasy")
      : group.key === "hard"
        ? t("performance.difficultyHard")
        : t("performance.difficultyMedium");

  // Fresh-session nonce: a Train-5 tap always starts a new
  // restricted session, even if Praticar kept the old one mounted.
  // No weak-point evidence yet: 1 tap generates evidence in
  // Questões do dia instead of opening the empty ranking.
  const practiceDaily = () =>
    router.navigate({
      pathname: "/practice",
      params: { section: "daily", nonce: String(Date.now()) },
    });

  const train5 = (subjectId: string, moduleId?: string) => {
    if (!subjectId) return;
    router.navigate({
      pathname: "/practice",
      params: {
        section: "fixation",
        moduleSubjectId: subjectId,
        ...(moduleId ? { moduleTopicId: moduleId } : {}),
        count: "5",
        nonce: String(Date.now()),
      },
    });
  };

  const trendText = (trend: number | null, long = false): string | null => {
    if (trend === null) return null;
    const points = Math.round(Math.abs(trend) * 100);
    if (points === 0)
      return t(long ? "performance.summaryTrendStable" : "performance.trendStableShort");
    return t(
      long
        ? trend > 0
          ? "performance.summaryTrendUp"
          : "performance.summaryTrendDown"
        : trend > 0
          ? "performance.trendRisingShort"
          : "performance.trendFallingShort",
      { points },
    );
  };

  const local = StyleSheet.create({
    stack: { gap: 13 },
    periodRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
    },
    periodApplies: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "500",
      flexShrink: 1,
    },
    eyebrow: {
      color: theme.colors.error,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    cardTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    cardMeta: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "500",
    },
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
    },
    actionsRow: { flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" },
    trail: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "600",
    },
    destTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      lineHeight: typography.title * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    chart: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 4,
      height: 120,
      paddingTop: theme.spacing.sm,
    },
    barColumn: { flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%" },
    bar: {
      width: "70%",
      minHeight: 4,
      borderRadius: theme.shape.small,
      backgroundColor: theme.colors.success,
    },
    barEmpty: { backgroundColor: theme.colors.surfaceVariant },
    minutesBar: {
      width: "70%",
      minHeight: 2,
      borderRadius: theme.shape.small,
      backgroundColor: theme.colors.primary,
      marginTop: 2,
    },
    heroTitle: {
      color: theme.areas.ai.onContainer,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    heroBody: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    achievementGrid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    achievement: { width: "48%", flexGrow: 1, maxWidth: "49%" },
    rankRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
    rankMain: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  });

  const destinationHeader = (title: string) => (
    <View style={local.stack}>
      <SectionBack label={t("performance.backToPerformance")} onBack={() => setDestination(null)} />
      <View>
        <Text style={local.trail}>{t("performance.trail", { destination: title })}</Text>
        <Text style={local.destTitle} accessibilityRole="header">
          {title}
        </Text>
      </View>
    </View>
  );

  /* Destination: Onde erro mais ------------------------------------ */
  const renderWeak = () => {
    const groups: (NamedGroup | ModuleGroup)[] =
      weakTab === "module"
        ? period.byModule
        : weakTab === "subject"
          ? period.bySubject
          : weakTab === "origin"
            ? period.byOrigin
            : period.byDifficulty;
    const { ranked, lowEvidence } = rankAccuracyGroups(groups, new Date());
    const nameOf = (group: NamedGroup) =>
      weakTab === "origin"
        ? originName(group)
        : weakTab === "difficulty"
          ? difficultyName(group)
          : group.name;
    const improvementOf = (group: NamedGroup): number | null => {
      const point =
        weakTab === "module"
          ? period.weakModules.find((entry) => entry.key === group.key)
          : weakTab === "subject"
            ? period.weakSubjects.find((entry) => entry.key === group.key)
            : undefined;
      return point?.improvement ?? null;
    };
    return (
      <View style={styles.sections}>
        {destinationHeader(t("performance.weakDestinationTitle"))}
        <Segmented
          accessibilityLabel={t("performance.weakDestinationTitle")}
          value={weakTab}
          onChange={setWeakTab}
          options={[
            { value: "module", label: t("performance.weakTabModule") },
            { value: "subject", label: t("performance.weakTabSubject") },
            { value: "origin", label: t("performance.weakTabOrigin") },
            { value: "difficulty", label: t("performance.weakTabDifficulty") },
          ]}
        />
        <Text style={local.cardMeta}>{t("performance.weakRankingHint", { days: periodDays })}</Text>
        {ranked.length === 0 ? (
          <EmptyState
            illustration={EMPTY_STATE_ART.weakEvidence}
            illustrationHeight={132}
            title={t("performance.summaryWeakLowTitle")}
            body={t("emptyStates.weakEvidenceBody")}
            actionLabel={t("emptyStates.practiceDailyAction")}
            actionIcon="play"
            onAction={practiceDaily}
          />
        ) : (
          ranked.map((group) => {
            const detail = [
              t("performance.groupDetail", {
                percent: percent(group.accuracy),
                correct: group.correct,
                answered: group.answered,
              }),
              trendText(improvementOf(group)),
              weakTab === "module" && (group as ModuleGroup).subjectName
                ? (group as ModuleGroup).subjectName
                : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const trainable =
              weakTab === "subject" || (weakTab === "module" && (group as ModuleGroup).subjectId);
            return (
              <Card key={group.key}>
                <View style={local.rankRow}>
                  <View style={local.rankMain}>
                    <Text style={local.cardTitle}>{nameOf(group)}</Text>
                    <Text style={local.cardMeta}>{detail}</Text>
                    {group.accuracy !== null ? (
                      <ProgressBar
                        value={group.accuracy}
                        accessibilityLabel={[nameOf(group), detail].join(": ")}
                        color={
                          group.accuracy < 0.6
                            ? theme.colors.error
                            : group.accuracy < 0.8
                              ? theme.colors.warning
                              : theme.colors.success
                        }
                        seenKey={["weak", weakTab, group.key].join(":")}
                      />
                    ) : null}
                  </View>
                  {trainable ? (
                    <AppButton
                      compact
                      label={t("performance.train5")}
                      variant="primary"
                      onPress={() =>
                        weakTab === "module"
                          ? train5((group as ModuleGroup).subjectId, group.key)
                          : train5(group.key)
                      }
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
        {lowEvidence.length > 0 ? (
          <Card>
            <SectionHeader
              title={t("performance.weakLowEvidenceTitle")}
              icon="help-circle-outline"
            />
            {lowEvidence.map((group) => (
              <Text key={group.key} style={styles.body}>
                {t("performance.weakLowEvidenceDetail", {
                  name: nameOf(group),
                  count: group.answered,
                })}
              </Text>
            ))}
          </Card>
        ) : null}
      </View>
    );
  };

  /* Destination: Estou melhorando? --------------------------------- */
  const renderImproving = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destImprovingTitle"))}
      <Card>
        <SectionHeader
          title={t("performance.evolutionTitle")}
          icon="chart-line"
          area={theme.areas.home}
        />
        <Text style={styles.body}>{t("performance.evolutionBody")}</Text>
        <Segmented
          accessibilityLabel={t("performance.summaryPeriodLabel")}
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: "7", label: t("performance.period7") },
            { value: "30", label: t("performance.period30") },
            { value: "90", label: t("performance.period90") },
          ]}
        />
        {buckets.every((bucket) => bucket.answered === 0 && bucket.studyMinutes === 0) ? (
          <Text style={styles.body}>{t("performance.chartEmpty")}</Text>
        ) : (
          <>
            <View
              style={local.chart}
              accessibilityRole="image"
              accessibilityLabel={t("performance.chartAccuracyLabel", { summary: chartSummary })}
            >
              {buckets.map((bucket) => (
                <View key={bucket.startKey} style={local.barColumn}>
                  <View
                    style={[
                      local.bar,
                      bucket.accuracy === null ? local.barEmpty : null,
                      { height: `${Math.max(4, (bucket.accuracy ?? 0) * 72)}%` },
                    ]}
                  />
                  <View
                    style={[
                      local.minutesBar,
                      { height: `${Math.max(2, (bucket.studyMinutes / maxMinutes) * 20)}%` },
                    ]}
                  />
                </View>
              ))}
            </View>
            <Text style={styles.caption}>
              {[buckets[0]?.startKey, buckets[buckets.length - 1]?.startKey]
                .filter(Boolean)
                .join(" – ")}
            </Text>
          </>
        )}
      </Card>

      <Card>
        <SectionHeader
          title={t("performance.examTitle")}
          icon="clipboard-text-outline"
          area={theme.areas.planning}
        />
        {period.examTrend.finished === 0 ? (
          <Text style={styles.body}>{t("performance.examEmpty")}</Text>
        ) : (
          <>
            <StatTileGrid>
              <StatTile
                value={percent(period.examTrend.averageScore)}
                label={t("performance.examAverageLabel")}
                icon="chart-line"
                area={theme.areas.planning}
                accessibilityLabel={t("performance.examAverage", {
                  percent: percent(period.examTrend.averageScore),
                })}
              />
              <StatTile
                value={percent(period.examTrend.bestScore)}
                label={t("performance.examBestLabel")}
                icon="medal-outline"
                area={theme.areas.ai}
                accessibilityLabel={t("performance.examBest", {
                  percent: percent(period.examTrend.bestScore),
                })}
              />
            </StatTileGrid>
            {period.examTrend.trend !== null && Math.abs(period.examTrend.trend) >= 0.01 ? (
              <MetaLine
                parts={[
                  period.examTrend.trend > 0
                    ? t("performance.examTrendUp", {
                        points: Math.round(period.examTrend.trend * 100),
                      })
                    : t("performance.examTrendDown", {
                        points: Math.round(period.examTrend.trend * 100),
                      }),
                ]}
              />
            ) : null}
            <Text style={styles.body}>
              {t("performance.examCount", { count: period.examTrend.finished })}
            </Text>
            {period.examTrend.history.slice(-5).map((entry) => (
              <ListRow
                key={[entry.finishedAt, entry.name].join("-")}
                label={entry.name}
                value={percent(entry.score)}
              />
            ))}
          </>
        )}
      </Card>

      <DailyGoalCard performance={data} editable />

      <Card>
        <SectionHeader title={t("performance.plannedTitle")} icon="calendar-week-outline" />
        {data.plannedVsStudiedWeek.length === 0 ? (
          <Text style={styles.body}>{t("performance.plannedEmpty")}</Text>
        ) : (
          data.plannedVsStudiedWeek.map((row, index) => (
            <ListRow
              key={[row.subjectName, index].join("-")}
              icon={row.subjectName ? profileSubjectIcon({ name: row.subjectName }) : undefined}
              label={row.subjectName || t("performance.noSubject")}
              subtitle={t("performance.plannedDetail", {
                planned: row.plannedMinutes,
                studied: row.studiedMinutes,
              })}
            />
          ))
        )}
      </Card>
    </View>
  );

  /* Destination: Matérias e módulos -------------------------------- */
  const renderModules = () => {
    const coverage = moduleCoverage(data.moduleProgress);
    const inProgress = data.moduleProgress.filter(
      (module) => module.lessonsCompleted > 0 && module.lessonsCompleted < module.lessonsTotal,
    );
    const completed = data.moduleProgress.filter(
      (module) => module.lessonsTotal > 0 && module.lessonsCompleted >= module.lessonsTotal,
    );
    const notStarted = data.moduleProgress.filter((module) => module.lessonsCompleted === 0);
    const moduleRow = (module: (typeof data.moduleProgress)[number]) => {
      const detail = t("performance.moduleDetail", {
        done: module.lessonsCompleted,
        total: module.lessonsTotal,
        answered: module.answered,
      });
      const fraction = module.lessonsTotal > 0 ? module.lessonsCompleted / module.lessonsTotal : 0;
      return (
        <View key={module.moduleId} style={styles.actions}>
          <ListRow
            icon={profileModuleIcon(module.subjectName, module.moduleName)}
            label={module.moduleName}
            subtitle={[module.subjectName, detail].join(" · ")}
            value={percent(fraction)}
          />
          <ProgressBar
            value={fraction}
            accessibilityLabel={[module.moduleName, detail].join(": ")}
            seenKey={["module", module.moduleId].join(":")}
          />
        </View>
      );
    };
    return (
      <View style={styles.sections}>
        {destinationHeader(t("performance.destModulesTitle"))}
        {data.moduleProgress.length === 0 ? (
          <EmptyState
            icon="layers-outline"
            title={t("performance.destModulesTitle")}
            body={t("performance.modulesEmpty")}
          />
        ) : (
          <>
            <Card>
              <Text style={local.cardTitle}>
                {t("performance.modulesCoverage", {
                  started: coverage.started,
                  total: coverage.total,
                  completed: coverage.completed,
                })}
              </Text>
              <ProgressBar
                value={coverage.total > 0 ? coverage.started / coverage.total : 0}
                accessibilityLabel={t("performance.modulesCoverage", {
                  started: coverage.started,
                  total: coverage.total,
                  completed: coverage.completed,
                })}
              />
            </Card>
            {inProgress.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesInProgressTitle")}
                  icon="play-circle-outline"
                />
                {inProgress.map(moduleRow)}
              </Card>
            ) : null}
            {completed.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesCompletedTitle")}
                  icon="check-circle-outline"
                />
                {completed.map(moduleRow)}
              </Card>
            ) : null}
            {notStarted.length > 0 ? (
              <Card>
                <SectionHeader
                  title={t("performance.modulesNotStartedTitle")}
                  icon="layers-outline"
                />
                <Text style={styles.body}>
                  {t("performance.modulesNotStartedCount", { count: notStarted.length })}
                </Text>
                {notStarted.slice(0, 10).map(moduleRow)}
              </Card>
            ) : null}
          </>
        )}
      </View>
    );
  };

  /* Destination: O que já conquistei? ------------------------------ */
  const renderAchievements = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destAchievementsTitle"))}
      {/* Achievements first: this page is where the Conquistas
          card lands, so the grid is visible without scrolling
          past level/XP (Gabriel, 2026-12-27). */}
      <Card>
        <SectionHeader title={t("performance.achievementsTitle")} icon="medal-outline" />
        <Text style={styles.body}>{t("performance.achievementsBody")}</Text>
        <View style={local.achievementGrid}>
          {data.achievementStates.map((state) => {
            const progressLabel = state.unlocked
              ? t("performance.achievementDone")
              : t("performance.achievementProgress", {
                  progress: state.progress,
                  target: state.target,
                });
            return (
              <View key={state.id} style={[styles.subCard, local.achievement]}>
                <GlassIconTile
                  area={state.unlocked ? theme.areas.ai : theme.areas.settings}
                  icon={ACHIEVEMENT_ICONS[state.id]}
                />
                <Text style={styles.label}>{t(ACHIEVEMENT_KEYS[state.id])}</Text>
                <Text style={styles.caption}>{progressLabel}</Text>
                <ProgressBar
                  value={state.target > 0 ? state.progress / state.target : 0}
                  accessibilityLabel={[t(ACHIEVEMENT_KEYS[state.id]), progressLabel].join(": ")}
                  color={state.unlocked ? theme.colors.success : theme.colors.primary}
                />
              </View>
            );
          })}
        </View>
      </Card>

      <Card area={theme.areas.ai} decorativeIcon="star-outline">
        <GlassIconTile area={theme.areas.ai} icon="star-outline" />
        <Text style={local.heroTitle} accessibilityRole="header">
          {t("performance.levelTitle", { level: data.level.level })}
        </Text>
        <Text style={local.heroBody}>
          {[
            t("performance.xpTotal", { count: data.xp.total }),
            t("performance.xpProgress", {
              current: data.level.xpInLevel,
              target: data.level.xpForNextLevel,
            }),
          ].join(" · ")}
        </Text>
        <ProgressBar
          value={data.level.progress}
          accessibilityLabel={t("performance.xpProgress", {
            current: data.level.xpInLevel,
            target: data.level.xpForNextLevel,
          })}
        />
        <MetaLine
          color={theme.areas.ai.onContainerMuted}
          parts={[
            [
              t("performance.streakTitle"),
              t("performance.streakDays", { count: data.streak.current }),
            ].join(": "),
            t("performance.streakLongest", { count: data.streak.longest }),
          ]}
        />
        <Text style={local.heroBody}>
          {data.streak.activeToday
            ? t("performance.streakActiveToday")
            : data.retentionSummary.weekly.todayIsRest
              ? t("retention.restTodayKept")
              : t("performance.streakPendingToday")}{" "}
          {t("performance.streakFreeze")}{" "}
          {data.freezeAvailable
            ? t("refinement2c.streakFreezeAvailable")
            : t("refinement2c.streakFreezeUsed")}
        </Text>
      </Card>

      <Card>
        <SectionHeader title={t("performance.xpBreakdownTitle")} icon="star-outline" />
        {(
          [
            ["performance.xpAnswers", data.xp.fromAnswers],
            ["performance.xpLessons", data.xp.fromLessons],
            ["performance.xpReviews", data.xp.fromReviews],
            ["performance.xpSessions", data.xp.fromSessions],
            ["performance.xpExams", data.xp.fromExams],
            ["performance.xpDaily", data.xp.fromDaily],
          ] as const
        ).map(([key, value]) => (
          <ListRow key={key} label={t(key)} value={t("performance.xpValue", { count: value })} />
        ))}
      </Card>
    </View>
  );

  /* Destination: Estou lembrando? ---------------------------------- */
  const renderRetention = () => (
    <View style={styles.sections}>
      {destinationHeader(t("performance.destRetentionTitle"))}
      <Card>
        <SectionHeader
          title={t("performance.retentionTitle")}
          icon="cards-outline"
          area={theme.areas.practice}
        />
        {period.retention.reviews === 0 ? (
          <Text style={styles.body}>{t("performance.retentionEmpty")}</Text>
        ) : (
          <>
            <Text style={styles.heading}>
              {t("performance.retentionValue", { percent: percent(period.retention.retention) })}
            </Text>
            <ProgressBar
              value={period.retention.retention ?? 0}
              accessibilityLabel={t("performance.retentionValue", {
                percent: percent(period.retention.retention),
              })}
              color={theme.colors.success}
            />
            <Text style={styles.body}>
              {t("performance.retentionDetail", { count: period.retention.reviews })}
            </Text>
          </>
        )}
        {data.dueFlashcards > 0 ? (
          <>
            <Text style={local.cardTitle}>
              {t("performance.retentionDueTitle", { count: data.dueFlashcards })}
            </Text>
            <AppButton
              label={t("performance.retentionDueCta")}
              icon="cards-outline"
              variant="primary"
              onPress={() =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "flashcards", start: "1", nonce: String(Date.now()) },
                })
              }
            />
          </>
        ) : null}
      </Card>
      <RetentionProgressSection
        performance={data}
        onOpenSession={(kind) =>
          router.navigate({ pathname: "/practice", params: { section: "micro", kind } })
        }
      />
      <FirstWinWeekCard variant="progress" />
    </View>
  );

  if (destination === "weak") return renderWeak();
  if (destination === "improving") return renderImproving();
  if (destination === "modules") return renderModules();
  if (destination === "achievements") return renderAchievements();
  if (destination === "retention") return renderRetention();

  /* Screen 1: resumo que age --------------------------------------- */
  const reading = subjectReading(period.bySubject);
  const readingText =
    reading.strongest && reading.weakest
      ? t("performance.summaryReading", {
          strong: reading.strongest.name,
          weak: reading.weakest.name,
        })
      : reading.strongest
        ? t("performance.summaryReadingStrong", { strong: reading.strongest.name })
        : null;
  const trusted = trustedWeakPoints({
    weakSubjects: period.weakSubjects.map((point) => ({
      kind: "subject" as const,
      key: point.key,
      name: point.name,
      subjectId: point.key,
      subjectName: point.name,
      accuracy: point.accuracy,
      answered: point.answered,
      improvement: point.improvement,
      lowEvidence: point.lowEvidence,
      score: point.score,
    })),
    weakModules: period.weakModules.map((point) => ({
      kind: "module" as const,
      key: point.key,
      name: point.name,
      subjectId: point.subjectId,
      subjectName: point.subjectName,
      accuracy: point.accuracy,
      answered: point.answered,
      improvement: point.improvement,
      lowEvidence: point.lowEvidence,
      score: point.score,
    })),
  });
  const weak = trusted[0] ?? null;
  const hasLowEvidenceWeak =
    period.weakSubjects.some((point) => point.lowEvidence) ||
    period.weakModules.some((point) => point.lowEvidence);
  const coverage = moduleCoverage(data.moduleProgress);
  const unlocked = data.achievementStates.filter((state) => state.unlocked).length;
  const unlockGesture = achievementGesture(data.newlyUnlocked);
  const next = nextAchievement(data.achievementStates);
  const improvingMeta =
    period.examTrend.finished > 0
      ? [
          t("performance.destImprovingSub"),
          t("performance.destImprovingExamMeta", {
            percent: percent(period.examTrend.averageScore),
          }),
          period.examTrend.trend !== null && Math.abs(period.examTrend.trend) >= 0.01
            ? trendText(period.examTrend.trend)
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : period.trend !== null
        ? [
            t("performance.destImprovingSub"),
            t("performance.destImprovingTrendMeta", {
              points: `${period.trend >= 0 ? "+" : "−"}${Math.round(Math.abs(period.trend) * 100)}`,
            }),
          ].join(" · ")
        : [t("performance.destImprovingSub"), t("performance.destImprovingNoExam")].join(" · ");

  return (
    <View style={local.stack}>
      {unlockGesture ? (
        // Pilot C B proportional celebrations: a common unlock is
        // feedback (300ms) + medal at +60ms; only a "marco maior"
        // (large/long target — never called rare, offline there is
        // no population data) gets the celebration ceiling (520ms).
        // Several unlocks together: one gesture at the highest
        // level, every name stays as text. Reduced motion keeps
        // the static medal seal + text; never re-celebrates
        // (syncAchievements upstream).
        <FeedbackPulse signal={unlockGesture.signal} signalKey={data.newlyUnlocked.join(",")}>
          <Card area={theme.areas.ai} decorativeIcon="medal-outline">
            <FeedbackPulse
              signal="pop"
              signalKey={data.newlyUnlocked.join(",")}
              haptic={false}
              delayMs={unlockGesture.medalDelayMs}
            >
              <GlassIconTile area={theme.areas.ai} icon="medal-outline" />
            </FeedbackPulse>
            <Text style={local.heroTitle} accessibilityRole="header">
              {data.newlyUnlocked.length === 1
                ? t("performance.achievementUnlocked")
                : t("performance.achievementsUnlockedMany", {
                    count: data.newlyUnlocked.length,
                  })}
            </Text>
            {unlockGesture.level === "major" ? (
              <Text style={local.heroBody}>{t("performance.achievementMajor")}</Text>
            ) : null}
            <Text style={local.heroBody}>
              {data.newlyUnlocked.map((id) => t(ACHIEVEMENT_KEYS[id])).join(" · ")}
            </Text>
          </Card>
        </FeedbackPulse>
      ) : null}

      <View style={local.periodRow}>
        <Segmented
          accessibilityLabel={t("performance.summaryPeriodLabel")}
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: "7", label: t("performance.period7") },
            { value: "30", label: t("performance.period30") },
            { value: "90", label: t("performance.period90") },
          ]}
        />
        <Text style={local.periodApplies}>{t("performance.summaryPeriodApplies")}</Text>
      </View>

      {period.overall.accuracy === null ? (
        <HeroCard
          area={theme.areas.ai}
          icon="chart-line"
          eyebrow={t("performance.summaryNoAccuracyEyebrow")}
          title={t("performance.summaryNoAccuracyTitle")}
          subtitle={t("performance.summaryNoAccuracyBody")}
          ctaLabel={t("performance.summaryNoAccuracyCta")}
          onPress={() =>
            router.navigate({
              pathname: "/practice",
              params: { section: "daily", nonce: String(Date.now()) },
            })
          }
        />
      ) : (
        <HeroCard
          area={theme.areas.ai}
          icon="chart-line"
          eyebrow={t("performance.summaryHeroEyebrow", { days: periodDays })}
          title={t("performance.accuracyValue", { percent: percent(period.overall.accuracy) })}
          subtitle={[
            t("performance.summaryHeroQuestions", { count: period.overall.answered }),
            trendText(period.trend, true),
            readingText,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() => setDestination("improving")}
        />
      )}

      {weak ? (
        <Card>
          <Text style={local.eyebrow}>{t("performance.summaryWeakEyebrow")}</Text>
          <View style={local.rowBetween}>
            <Text style={[local.cardTitle, { flexShrink: 1 }]}>
              {t("performance.weakActionTitle", {
                name: weak.name,
                percent: percent(weak.accuracy),
              })}
            </Text>
            <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
          </View>
          <Text style={local.cardMeta}>
            {[
              t("declutter.progressWeakQuestions", { count: weak.answered }),
              trendText(weak.improvement),
              weak.kind === "module" && weak.subjectName ? weak.subjectName : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <ProgressBar
            value={weak.accuracy}
            accessibilityLabel={t("declutter.progressWeakTitle", {
              name: weak.name,
              percent: percent(weak.accuracy),
            })}
            color={theme.colors.error}
            seenKey={["weak", weak.kind, weak.key].join(":")}
          />
          <View style={local.actionsRow}>
            <AppButton
              compact
              label={t("performance.train5")}
              icon="target"
              variant="primary"
              onPress={() =>
                weak.kind === "module" ? train5(weak.subjectId, weak.key) : train5(weak.subjectId)
              }
            />
            <AppButton
              compact
              label={t("performance.summarySeeRanking")}
              variant="ghost"
              onPress={() => setDestination("weak")}
            />
          </View>
        </Card>
      ) : period.overall.accuracy !== null ? (
        hasLowEvidenceWeak ? (
          // No evidence: illustrated invite to generate it by
          // practicing, not a tap into the empty ranking. With
          // evidence and no weak point (below) the ranking is
          // real, so that card keeps opening it.
          <EmptyState
            illustration={EMPTY_STATE_ART.weakEvidence}
            illustrationHeight={132}
            title={t("performance.summaryWeakLowTitle")}
            body={t("emptyStates.weakEvidenceBody")}
            actionLabel={t("emptyStates.practiceDailyAction")}
            actionIcon="play"
            onAction={practiceDaily}
          />
        ) : (
          <Card onPress={() => setDestination("weak")}>
            <Text style={local.eyebrow}>{t("performance.summaryWeakEyebrow")}</Text>
            <View style={local.rowBetween}>
              <Text style={[local.cardTitle, { flexShrink: 1 }]}>
                {t("performance.summaryWeakNoneTitle")}
              </Text>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </View>
            <Text style={local.cardMeta}>{t("performance.summaryWeakNoneBody")}</Text>
          </Card>
        )
      ) : null}

      <CardRow>
        <FeatureCard
          area={theme.areas.planning}
          icon="chart-line"
          title={t("performance.destImprovingTitle")}
          meta={improvingMeta}
          onPress={() => setDestination("improving")}
        />
        <FeatureCard
          area={theme.areas.study}
          icon="layers-outline"
          title={t("performance.destModulesTitle")}
          meta={[
            t("performance.destModulesSub"),
            coverage.total > 0
              ? t("performance.destModulesMeta", {
                  started: coverage.started,
                  total: coverage.total,
                })
              : t("performance.destModulesEmpty"),
          ].join(" · ")}
          onPress={() => setDestination("modules")}
        />
      </CardRow>
      <CardRow>
        <FeatureCard
          area={theme.areas.ai}
          icon="medal-outline"
          title={t("performance.destAchievementsTitle")}
          meta={[
            t("performance.destAchievementsSub"),
            t("performance.destAchievementsMeta", { count: unlocked }),
            next
              ? t(
                  unlocked > 0
                    ? "performance.destAchievementsNext"
                    : "performance.destAchievementsFirst",
                  { name: t(ACHIEVEMENT_KEYS[next.id as AchievementId]) },
                )
              : t("declutter.progressAchievementsAll"),
          ].join(" · ")}
          onPress={() => setDestination("achievements")}
        />
        <FeatureCard
          area={theme.areas.practice}
          icon="cards-outline"
          title={t("performance.destRetentionTitle")}
          meta={[
            t("performance.destRetentionSub"),
            period.retention.retention !== null
              ? t("performance.destRetentionMeta", {
                  percent: percent(period.retention.retention),
                })
              : t("performance.destRetentionEmpty"),
            data.dueFlashcards > 0
              ? t("performance.destRetentionDue", { count: data.dueFlashcards })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() => setDestination("retention")}
        />
      </CardRow>
    </View>
  );
}
