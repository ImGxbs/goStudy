/**
 * Stage 8 Performance section (in the Planejamento hub, deep-linked
 * from Home): evolution chart, accuracy by subject/module/banca/
 * difficulty, weak points with concrete next actions, exam trend,
 * flashcard retention, planned vs studied, module progress, XP
 * breakdown and achievements. All numbers come from real local
 * records via performance-service; charts are native Views with a
 * full text equivalent for screen readers. Non-competitive: no
 * ranking, no punishment, freeze day protects the streak.
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { memo } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import { goStudyBrand } from "@study-platform/theme";

import { FeedbackPulse, usePressMotion } from "../../motion";
import type { AchievementId } from "../../services/performance-logic";
import type { NamedGroup, PerformanceData } from "../../services/performance-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Card } from "../card";
import { GradientProgressBar } from "../home-layout-sections";
import { MetaLine } from "../meta-line";
import { StatTile, StatTileGrid } from "../stat-tile";
import { EmptyState } from "../empty-state";
import { GlassIconTile } from "../gradient-surface";
import { Icon, type IconName } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { Segmented } from "../segmented";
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

const ACHIEVEMENT_KEYS: Record<AchievementId, string> = {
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

function GroupList({
  title,
  icon,
  groups,
  nameOf,
  iconOf,
}: {
  title: string;
  icon: IconName;
  groups: NamedGroup[];
  nameOf?: (group: NamedGroup) => string;
  iconOf?: (group: NamedGroup) => IconName;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const theme = useTheme();
  const visible = groups.filter((group) => group.answered > 0).slice(0, 8);
  return (
    <Card>
      <SectionHeader title={title} icon={icon} />
      {visible.length === 0 ? (
        <Text style={styles.body}>{t("performance.groupEmpty")}</Text>
      ) : (
        visible.map((group) => {
          const percent = group.accuracy !== null ? formatPercent(group.accuracy, locale) : "—";
          const detail = t("performance.groupDetail", {
            percent,
            correct: group.correct,
            answered: group.answered,
          });
          const groupName = nameOf ? nameOf(group) : group.name;
          const groupLabel = [groupName, detail].join(": ");
          return (
            <View key={group.key} style={styles.actions}>
              {/* Detail as subtitle, not right-side value: a long
                  subject/module name + "85% · 17/20" value squeezed
                  both into mid-word wraps at font scale 1.3. */}
              <ListRow label={groupName} subtitle={detail} icon={iconOf?.(group)} />
              {group.accuracy !== null ? (
                <ProgressBar
                  value={group.accuracy}
                  accessibilityLabel={groupLabel}
                  color={theme.colors.success}
                />
              ) : null}
            </View>
          );
        })
      )}
    </Card>
  );
}

export function PerformanceSection({ data }: { data: PerformanceData }) {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [period, setPeriod] = useState<"7" | "30" | "90">("30");

  const percent = (value: number | null) => (value !== null ? formatPercent(value, locale) : "—");
  const buckets = data.evolution[Number(period) as 7 | 30 | 90];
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

  const local = StyleSheet.create({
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
    // Level/achievement cards sit below retention + daily goal;
    // title tier (28) made two extra heroes compete. Heading is
    // enough for a secondary card.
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
    // maxWidth stops the odd last achievement (21 items) from
    // stretching into a full-width, mostly-empty card.
    achievement: { width: "48%", flexGrow: 1, maxWidth: "49%" },
  });

  if (!data.hasAnyData) {
    return (
      <View style={styles.sections}>
        {/* Primeira vitória: today's plan leads, not a 0% empty state. */}
        <FirstWinWeekCard variant="progress" />
        <RetentionProgressSection
          performance={data}
          onOpenSession={(kind) =>
            router.navigate({ pathname: "/practice", params: { section: "micro", kind } })
          }
        />
        <DailyGoalCard performance={data} editable />
        <EmptyState
          icon="chart-line"
          title={t("performance.emptyTitle")}
          body={t("performance.emptyBody")}
        />
      </View>
    );
  }

  return (
    <View style={styles.sections}>
      <FirstWinWeekCard variant="progress" />
      {/* Slice 5: weekly consistency + presence headline first;
          XP/streak below stay secondary, freeze preserved. */}
      <RetentionProgressSection
        performance={data}
        onOpenSession={(kind) =>
          router.navigate({ pathname: "/practice", params: { section: "micro", kind } })
        }
      />
      <DailyGoalCard performance={data} editable />
      {data.newlyUnlocked.length > 0 ? (
        <FeedbackPulse signal="correct" signalKey={data.newlyUnlocked.join(",")}>
          <Card area={theme.areas.ai} decorativeIcon="medal-outline">
            <GlassIconTile area={theme.areas.ai} icon="medal-outline" />
            <Text style={local.heroTitle} accessibilityRole="header">
              {data.newlyUnlocked.length === 1
                ? t("performance.achievementUnlocked")
                : t("performance.achievementsUnlockedMany", {
                    count: data.newlyUnlocked.length,
                  })}
            </Text>
            <Text style={local.heroBody}>
              {data.newlyUnlocked.map((id) => t(ACHIEVEMENT_KEYS[id])).join(" · ")}
            </Text>
          </Card>
        </FeedbackPulse>
      ) : null}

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
        {/* Secondary by design (theory item 3): the flexible
            "X de 7 dias" + total hero leads above; streak/freeze
            are a detail here, with rest-aware, guilt-free copy. */}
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
        <SectionHeader
          title={t("performance.evolutionTitle")}
          icon="chart-line"
          area={theme.areas.home}
        />
        <Text style={styles.body}>{t("performance.evolutionBody")}</Text>
        <Segmented
          accessibilityLabel={t("performance.evolutionTitle")}
          value={period}
          onChange={setPeriod}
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
              accessibilityLabel={t("performance.chartAccuracyLabel", {
                summary: chartSummary,
              })}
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
            {/* Visual caption is just the date range; the full
                per-bucket summary (7-13 buckets, ~10 caption lines)
                stays as the chart's accessibilityLabel above. */}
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
          title={t("performance.weakTitle")}
          icon="target"
          area={theme.areas.practice}
        />
        <Text style={styles.body}>{t("performance.weakBody")}</Text>
        {data.weakSubjects.length === 0 && data.weakModules.length === 0 ? (
          <Text style={styles.body}>{t("performance.weakEmpty")}</Text>
        ) : (
          <>
            {data.weakSubjects.map((point) => (
              <ListRow
                key={["subject", point.key].join("-")}
                icon={profileSubjectIcon({ name: point.name })}
                label={point.name}
                subtitle={[
                  t("performance.weakDetail", {
                    percent: percent(point.accuracy),
                    answered: point.answered,
                  }),
                  point.lowEvidence ? t("performance.weakLowEvidence") : null,
                  point.improvement !== null && Math.abs(point.improvement) >= 0.03
                    ? point.improvement > 0
                      ? t("performance.weakImproving", {
                          points: Math.round(point.improvement * 100),
                        })
                      : t("performance.weakWorsening", {
                          points: Math.round(point.improvement * 100),
                        })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() => router.navigate({ pathname: "/practice" })}
              />
            ))}
            {data.weakModules.map((point) => (
              <ListRow
                key={["module", point.key].join("-")}
                icon={profileModuleIcon(point.subjectName, point.name)}
                label={point.name}
                subtitle={[
                  point.subjectName,
                  t("performance.weakDetail", {
                    percent: percent(point.accuracy),
                    answered: point.answered,
                  }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() =>
                  router.navigate({
                    pathname: "/practice",
                    params: {
                      section: "bank",
                      moduleSubjectId: point.subjectId,
                      moduleTopicId: point.key,
                    },
                  })
                }
              />
            ))}
          </>
        )}
      </Card>

      <GroupList
        title={t("performance.bySubjectTitle")}
        icon="bookshelf"
        groups={data.bySubject}
        iconOf={(group) => profileSubjectIcon({ name: group.name })}
      />
      <GroupList
        title={t("performance.byModuleTitle")}
        icon="layers-outline"
        groups={data.byModule}
        iconOf={(group) =>
          profileModuleIcon(
            data.moduleProgress.find((entry) => entry.moduleId === group.key)?.subjectName ?? "",
            group.name,
          )
        }
      />
      <GroupList
        title={t("performance.byOriginTitle")}
        icon="school-outline"
        groups={data.byOrigin}
        nameOf={originName}
      />
      <GroupList
        title={t("performance.byDifficultyTitle")}
        icon="signal-cellular-outline"
        groups={data.byDifficulty}
        nameOf={difficultyName}
      />

      <Card>
        <SectionHeader
          title={t("performance.examTitle")}
          icon="clipboard-text-outline"
          area={theme.areas.planning}
        />
        {data.examTrend.finished === 0 ? (
          <Text style={styles.body}>{t("performance.examEmpty")}</Text>
        ) : (
          <>
            <StatTileGrid>
              <StatTile
                value={percent(data.examTrend.averageScore)}
                label={t("performance.examAverageLabel")}
                icon="chart-line"
                area={theme.areas.planning}
                accessibilityLabel={t("performance.examAverage", {
                  percent: percent(data.examTrend.averageScore),
                })}
              />
              <StatTile
                value={percent(data.examTrend.bestScore)}
                label={t("performance.examBestLabel")}
                icon="medal-outline"
                area={theme.areas.ai}
                accessibilityLabel={t("performance.examBest", {
                  percent: percent(data.examTrend.bestScore),
                })}
              />
            </StatTileGrid>
            {data.examTrend.trend !== null && Math.abs(data.examTrend.trend) >= 0.01 ? (
              <MetaLine
                parts={[
                  data.examTrend.trend > 0
                    ? t("performance.examTrendUp", {
                        points: Math.round(data.examTrend.trend * 100),
                      })
                    : t("performance.examTrendDown", {
                        points: Math.round(data.examTrend.trend * 100),
                      }),
                ]}
              />
            ) : null}
            <Text style={styles.body}>
              {t("performance.examCount", { count: data.examTrend.finished })}
            </Text>
            {data.examTrend.history.slice(-5).map((entry) => (
              <ListRow
                key={[entry.finishedAt, entry.name].join("-")}
                label={entry.name}
                value={percent(entry.score)}
              />
            ))}
          </>
        )}
      </Card>

      <Card>
        <SectionHeader
          title={t("performance.retentionTitle")}
          icon="cards-outline"
          area={theme.areas.practice}
        />
        {data.retention.reviews === 0 ? (
          <Text style={styles.body}>{t("performance.retentionEmpty")}</Text>
        ) : (
          <>
            <Text style={styles.heading}>
              {t("performance.retentionValue", { percent: percent(data.retention.retention) })}
            </Text>
            <ProgressBar
              value={data.retention.retention ?? 0}
              accessibilityLabel={t("performance.retentionValue", {
                percent: percent(data.retention.retention),
              })}
              color={theme.colors.success}
            />
            <Text style={styles.body}>
              {t("performance.retentionDetail", { count: data.retention.reviews })}
            </Text>
          </>
        )}
      </Card>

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

      <Card>
        <SectionHeader title={t("performance.modulesTitle")} icon="layers-outline" />
        {data.moduleProgress.length === 0 ? (
          <Text style={styles.body}>{t("performance.modulesEmpty")}</Text>
        ) : (
          data.moduleProgress.slice(0, 10).map((module) => {
            const detail = t("performance.moduleDetail", {
              done: module.lessonsCompleted,
              total: module.lessonsTotal,
              answered: module.answered,
            });
            // Sessão viva macro layer: module % is the lessons
            // fraction the bar shows (accuracy stays in detail via
            // answered count), fixed place in Progresso.
            const moduleFraction =
              module.lessonsTotal > 0 ? module.lessonsCompleted / module.lessonsTotal : 0;
            return (
              <View key={module.moduleId} style={styles.actions}>
                <ListRow
                  icon={profileModuleIcon(module.subjectName, module.moduleName)}
                  label={module.moduleName}
                  subtitle={[module.subjectName, detail].join(" · ")}
                  value={percent(moduleFraction)}
                />
                <ProgressBar
                  value={
                    module.lessonsTotal > 0 ? module.lessonsCompleted / module.lessonsTotal : 0
                  }
                  accessibilityLabel={[module.moduleName, detail].join(": ")}
                />
              </View>
            );
          })
        )}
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
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Progresso print hub                                                 */
/* ------------------------------------------------------------------ */

/**
 * Progresso print fold, exactly in print order: ai-violet week hero
 * (DESEMPENHO DA SEMANA, % de acertos, 7 white day bars), 2x2 stat
 * cards, Próximo marco with orange spark + S-gradient progress.
 * Every number is real: week accuracy/bars from evolution[7],
 * streak/study-time/module lessons from PerformanceData, reviewed
 * flashcards from learning stats. No invented numbers — a week
 * without questions says so and bars stay stubs.
 */
export const ProgressPrintHub = memo(function ProgressPrintHub({
  performance,
  flashcardsReviewed,
  onOpenPerformance,
}: {
  performance: PerformanceData | null;
  flashcardsReviewed: number | null;
  onOpenPerformance: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const press = usePressMotion({ haptic: "light" });
  const area = theme.areas.ai;

  const week = performance?.evolution[7] ?? [];
  const weekAnswered = week.reduce((sum, bucket) => sum + bucket.answered, 0);
  const weekGraded = week.reduce((sum, bucket) => sum + bucket.graded, 0);
  const weekCorrect = week.reduce((sum, bucket) => sum + bucket.correct, 0);
  const weekAccuracy = weekGraded > 0 ? weekCorrect / weekGraded : null;
  const studyDays = performance?.retentionSummary.weekly.last7Active ?? 0;

  const modules = (performance?.moduleProgress ?? []).filter((m) => m.lessonsTotal > 0);
  const currentModule =
    modules.find((m) => m.lessonsCompleted > 0 && m.lessonsCompleted < m.lessonsTotal) ??
    modules.find((m) => m.lessonsCompleted < m.lessonsTotal) ??
    modules[modules.length - 1] ??
    null;
  const nextModule = currentModule
    ? (modules
        .slice(modules.indexOf(currentModule) + 1)
        .find((m) => m.subjectId === currentModule.subjectId) ?? null)
    : null;
  const moduleDone =
    currentModule !== null && currentModule.lessonsCompleted >= currentModule.lessonsTotal;

  const totalMinutes = performance?.totalStudyMinutes ?? 0;
  const stats: { value: string; label: string }[] = [
    {
      value: t("declutter.statStreakValue", { count: performance?.dailyStreak ?? 0 }),
      label: t("declutter.statStreakLabel"),
    },
    {
      value: String(flashcardsReviewed ?? performance?.retention.reviews ?? 0),
      label: t("declutter.statFlashcardsLabel"),
    },
    {
      value:
        totalMinutes >= 60
          ? t("declutter.statStudyTimeHours", { hours: Math.floor(totalMinutes / 60) })
          : t("declutter.statStudyTimeMinutes", { minutes: totalMinutes }),
      label: t("declutter.statStudyTimeLabel"),
    },
    currentModule
      ? {
          value: t("declutter.statLessonsOf", {
            completed: currentModule.lessonsCompleted,
            total: currentModule.lessonsTotal,
          }),
          label: t("declutter.statModuleLessons", { module: currentModule.moduleName }),
        }
      : {
          value: String(performance?.retentionSummary.lessonsCompletedTotal ?? 0),
          label: t("declutter.statLessonsDone"),
        },
  ];

  const milestoneText =
    currentModule && !moduleDone
      ? nextModule
        ? t("declutter.milestoneFinishOpen", {
            module: currentModule.moduleName,
            next: nextModule.moduleName,
          })
        : t("declutter.milestoneFinish", { module: currentModule.moduleName })
      : t("declutter.milestoneWeekGoal");
  const milestoneFraction =
    currentModule && !moduleDone
      ? currentModule.lessonsCompleted / currentModule.lessonsTotal
      : (performance?.retentionSummary.weekly.fraction ?? 0);

  const heroTitle =
    weekAccuracy !== null
      ? t("declutter.accuracyHeadline", { percent: formatPercent(weekAccuracy, locale) })
      : t("declutter.weekNoQuestions");
  const heroSubtitle = [
    t("declutter.weekQuestions", { count: weekAnswered }),
    t("declutter.weekStudyDays", { count: studyDays }),
  ].join(" · ");

  return (
    <View style={{ gap: 22 }}>
      <Pressable
        {...press.handlers}
        onPress={onOpenPerformance}
        accessibilityRole="button"
        accessibilityLabel={[t("declutter.weekPerformance"), heroTitle, heroSubtitle].join(". ")}
      >
        <Animated.View style={press.style}>
          <LinearGradient
            colors={[area.gradient[0], area.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              minHeight: 170,
              justifyContent: "space-between",
              gap: 13,
              padding: 18,
              borderRadius: theme.shape.hero,
              borderCurve: theme.effects.cornerCurve,
              overflow: "hidden",
            }}
          >
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                width: 117,
                height: 117,
                borderRadius: 59,
                right: -31,
                bottom: -31,
                backgroundColor: area.decorative,
                opacity: 0.1,
              }}
            />
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                width: 67,
                height: 67,
                borderRadius: 34,
                right: -18,
                bottom: -18,
                backgroundColor: area.decorative,
                opacity: 0.08,
              }}
            />
            <View style={{ gap: 6 }}>
              <Text
                style={{
                  color: area.accent,
                  fontSize: typography.caption,
                  fontWeight: "800",
                  letterSpacing: 0.5,
                }}
              >
                {t("declutter.weekPerformance")}
              </Text>
              <Text
                style={{
                  color: area.onContainer,
                  fontSize: typography.title + 2,
                  lineHeight: (typography.title + 2) * 1.15,
                  fontWeight: "800",
                }}
              >
                {heroTitle}
              </Text>
              <Text style={{ color: area.accent, fontSize: typography.label, fontWeight: "500" }}>
                {heroSubtitle}
              </Text>
            </View>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                flexDirection: "row",
                alignItems: "flex-end",
                justifyContent: "space-between",
                paddingHorizontal: 6,
                height: 47,
              }}
            >
              {Array.from({ length: 7 }, (_, index) => {
                const bucket = week[index];
                const value = bucket?.accuracy ?? null;
                return (
                  <View
                    key={bucket?.startKey ?? index}
                    style={{
                      width: 23,
                      height: value !== null ? Math.max(14, Math.round(47 * value)) : 14,
                      borderRadius: 7,
                      backgroundColor: area.onContainer,
                      opacity: index === 6 ? 0.92 : value !== null ? 0.47 : 0.25,
                    }}
                  />
                );
              })}
            </View>
          </LinearGradient>
        </Animated.View>
      </Pressable>

      <View style={{ gap: 13 }}>
        {[0, 2].map((start) => (
          <View key={start} style={{ flexDirection: "row", gap: 13 }}>
            {stats.slice(start, start + 2).map((stat) => (
              <View
                key={stat.label}
                accessible
                accessibilityLabel={[stat.value, stat.label].join(" ")}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 91,
                  justifyContent: "center",
                  gap: 6,
                  padding: 16,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  backgroundColor: theme.colors.surface,
                }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.heading + 6,
                    fontWeight: "800",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {stat.value}
                </Text>
                <Text
                  style={{
                    color: theme.colors.onSurfaceMuted,
                    fontSize: typography.caption + 1,
                    fontWeight: "500",
                  }}
                >
                  {stat.label}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>

      <View
        accessible
        accessibilityLabel={[t("declutter.nextMilestone"), milestoneText].join(". ")}
        style={{
          minHeight: 88,
          justifyContent: "center",
          gap: 10,
          padding: 18,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: theme.colors.surface,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 13 }}>
          <Icon
            name="creation"
            size={26}
            color={
              theme.effects.brandGradientEnabled ? goStudyBrand.sGradient[0] : theme.colors.warning
            }
          />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 2,
                fontWeight: "800",
              }}
            >
              {t("declutter.nextMilestone")}
            </Text>
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                fontWeight: "500",
              }}
            >
              {milestoneText}
            </Text>
          </View>
        </View>
        <GradientProgressBar
          value={milestoneFraction}
          colors={goStudyBrand.sGradient}
          height={11}
          accessibilityLabel={milestoneText}
        />
      </View>
    </View>
  );
});
