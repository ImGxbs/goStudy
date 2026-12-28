/**
 * Progresso A+C hub (Gabriel approved the mix 2026-12-27): the
 * "hoje" of sketch C is the weak point of sketch A. One corrective
 * hero action chosen automatically from real local data (weak
 * point with evidence -> due flashcards -> Questões do dia ->
 * honest done receipt), the guilt-free week, level/XP +
 * achievements side by side, and the next milestone wide. The
 * planning tools live in a thin row in PlanningScreen; the level
 * card opens the full Desempenho summary and the Conquistas card
 * lands straight on the achievements page (Gabriel, 2026-12-27).
 * Every number is real (performance-service); nothing here
 * invents a weakness, a readiness % or a before/after delta.
 * Island untouched; themes authentic via area/surface tokens
 * (Liquid Glass stays on the floating layer only).
 */
import { useRouter } from "expo-router";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import { goStudyBrand } from "@study-platform/theme";

import {
  nextAchievement,
  progressHero,
  progressMilestone,
  progressQueue,
  type ProgressHeroInput,
} from "../../services/progress-hub-logic";
import type { PerformanceData } from "../../services/performance-service";
import { LightUpOnce } from "../../motion-seen";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Card } from "../card";
import { EMPTY_STATE_ART, EmptyState } from "../empty-state";
import { HeroCard } from "../hero-card";
import { GradientProgressBar } from "../home-layout-sections";
import { Icon } from "../icon";
import { ProgressBar } from "../progress-bar";
import { ACHIEVEMENT_KEYS } from "./performance-section";

/** Pilot B last-seen identity for the level bar. */
const LEVEL_SEEN_KEY = "level";

export const ProgressAcHub = memo(function ProgressAcHub({
  performance,
  onOpenPerformance,
  onOpenAchievements,
}: {
  performance: PerformanceData | null;
  onOpenPerformance: () => void;
  onOpenAchievements: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);

  const styles = StyleSheet.create({
    stack: { gap: 13 },
    cardTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.label + 2,
      fontWeight: "800",
    },
    cardMeta: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "500",
    },
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
    },
    streak: {
      color: theme.colors.success,
      fontSize: typography.caption + 1,
      fontWeight: "800",
      flexShrink: 1,
      textAlign: "right",
    },
    days: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: theme.spacing.xs,
    },
    day: {
      width: 38,
      height: 38,
      borderRadius: theme.shape.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.surfaceContainerHighest,
    },
    dayActive: { backgroundColor: theme.colors.successContainer },
    dayToday: { borderWidth: 2, borderColor: theme.colors.primary },
    dayRest: { borderWidth: 1, borderColor: theme.colors.outlineVariant, borderStyle: "dashed" },
    dayFuture: { opacity: 0.55 },
    dayText: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      fontWeight: "800",
    },
    dayTextActive: { color: theme.colors.onSuccessContainer },
    pair: { flexDirection: "row", gap: 13 },
    pairCard: { flex: 1, minWidth: 0 },
    bigValue: {
      color: theme.colors.onSurface,
      fontSize: typography.heading + 2,
      fontWeight: "800",
      fontVariant: ["tabular-nums"],
    },
  });

  if (!performance) {
    return (
      <Card>
        <Text style={styles.cardTitle}>{t("declutter.progressLoading")}</Text>
      </Card>
    );
  }

  const input: ProgressHeroInput = {
    weakSubjects: performance.weakSubjects.map((point) => ({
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
    weakModules: performance.weakModules.map((point) => ({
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
    dueFlashcards: performance.dueFlashcards,
    dailyDoneToday: performance.dailyDoneToday,
    hasAnyData: performance.hasAnyData,
  };
  const hero = progressHero(input);
  const queue = progressQueue(input, hero)[0] ?? null;
  const queueLabel =
    queue?.kind === "flashcards"
      ? t("declutter.progressQueueFlashcards", { count: queue.due })
      : queue?.kind === "daily"
        ? t("declutter.progressQueueDaily")
        : queue?.kind === "nextWeak"
          ? t("declutter.progressQueueNextWeak", {
              name: queue.weak.name,
              percent: formatPercent(queue.weak.accuracy, locale),
            })
          : undefined;

  // Fresh-session nonce: a hero tap always starts a new session,
  // even when the Praticar tab kept the previous one mounted.
  const nonce = String(Date.now());
  const heroCard = (() => {
    switch (hero.kind) {
      case "weak": {
        const { weak } = hero;
        const trend =
          weak.improvement !== null && Math.abs(weak.improvement) >= 0.01
            ? t(
                weak.improvement < 0
                  ? "declutter.progressWeakFalling"
                  : "declutter.progressWeakRising",
                { points: Math.round(Math.abs(weak.improvement) * 100) },
              )
            : null;
        const subtitle = [
          t("declutter.progressWeakQuestions", { count: weak.answered }),
          trend,
          t("declutter.progressWeakUrgent"),
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <HeroCard
            area={theme.areas.practice}
            icon="target"
            eyebrow={
              weak.kind === "module" && weak.subjectName
                ? t("declutter.progressHeroWeakBadge", { subject: weak.subjectName })
                : t("declutter.progressHeroWeakBadgePlain")
            }
            title={t("declutter.progressWeakTitle", {
              name: weak.name,
              percent: formatPercent(weak.accuracy, locale),
            })}
            subtitle={subtitle}
            progress={{
              value: weak.accuracy,
              label: t("declutter.progressWeakTitle", {
                name: weak.name,
                percent: formatPercent(weak.accuracy, locale),
              }),
            }}
            ctaLabel={t("declutter.progressTrain5")}
            footerLabel={queueLabel}
            testID="progress-hero-weak"
            onPress={() =>
              router.navigate({
                pathname: "/practice",
                params: {
                  section: "fixation",
                  moduleSubjectId: weak.subjectId,
                  ...(weak.kind === "module" ? { moduleTopicId: weak.key } : {}),
                  count: "5",
                  nonce,
                },
              })
            }
          />
        );
      }
      case "flashcards":
        return (
          <HeroCard
            area={theme.areas.study}
            icon="cards-outline"
            eyebrow={t("declutter.progressHeroCardsBadge")}
            title={t("declutter.progressCardsTitle", { count: hero.due })}
            subtitle={t("declutter.progressCardsBody")}
            ctaLabel={t("declutter.progressCardsCta")}
            footerLabel={queueLabel}
            testID="progress-hero-flashcards"
            onPress={() =>
              router.navigate({
                pathname: "/practice",
                params: { section: "flashcards", start: "1", nonce },
              })
            }
          />
        );
      case "daily":
        return (
          <HeroCard
            area={theme.areas.planning}
            icon="calendar-check-outline"
            eyebrow={t("declutter.progressHeroDailyBadge")}
            title={t("declutter.progressDailyTitle")}
            subtitle={t(
              hero.hasEvidenceGap
                ? "declutter.progressDailyBodyGap"
                : "declutter.progressDailyBody",
            )}
            ctaLabel={t("declutter.progressDailyCta")}
            testID="progress-hero-daily"
            onPress={() =>
              router.navigate({ pathname: "/practice", params: { section: "daily", nonce } })
            }
          />
        );
      case "done":
        return (
          <HeroCard
            area={theme.areas.settings}
            icon="check-circle-outline"
            eyebrow={t("declutter.progressHeroDoneBadge")}
            title={
              performance.answeredToday > 0
                ? t("declutter.progressDoneQuestions", { count: performance.answeredToday })
                : t("declutter.progressDoneTitle")
            }
            subtitle={t("declutter.progressDoneBody", { xp: performance.xp.total })}
            ctaLabel={t("declutter.progressDoneCta")}
            testID="progress-hero-done"
            onPress={onOpenPerformance}
          />
        );
    }
  })();

  const weekly = performance.retentionSummary.weekly;
  const streak = performance.streak.current;
  const weekMeta = [
    weekly.targetMet
      ? t("declutter.progressWeekMetaMet", {
          active: weekly.activeDays,
          target: weekly.targetDays,
        })
      : t("declutter.progressWeekMeta", { active: weekly.activeDays, target: weekly.targetDays }),
    weekly.todayPlanKept
      ? t("declutter.progressWeekTodayCounts")
      : t("declutter.progressWeekNoGuilt"),
  ].join(" · ");
  const dayLetter = (dateKey: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" }).format(
      new Date(`${dateKey}T12:00:00Z`),
    );
  const dayLabel = (day: (typeof weekly.days)[number]) => {
    const name = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
      new Date(`${day.dateKey}T12:00:00Z`),
    );
    return t(
      day.active
        ? "declutter.progressWeekDayStudied"
        : day.isRest
          ? "declutter.progressWeekDayRest"
          : day.isFuture
            ? "declutter.progressWeekDayFuture"
            : "declutter.progressWeekDayPending",
      { day: name },
    );
  };

  const level = performance.level;
  const unlocked = performance.achievementStates.filter((state) => state.unlocked).length;
  const next = nextAchievement(performance.achievementStates);

  const milestone = progressMilestone(performance.moduleProgress, weekly.fraction);
  const milestoneText =
    milestone.current && milestone.lessonsLeft !== null && milestone.lessonsLeft > 0
      ? milestone.lessonsLeft <= 2
        ? t("declutter.progressMilestoneAlmost", {
            module: milestone.current.moduleName,
            count: milestone.lessonsLeft,
          })
        : milestone.next
          ? t("declutter.milestoneFinishOpen", {
              module: milestone.current.moduleName,
              next: milestone.next.moduleName,
            })
          : t("declutter.milestoneFinish", { module: milestone.current.moduleName })
      : t("declutter.milestoneWeekGoal");

  return (
    <View style={styles.stack}>
      {heroCard}

      <Card>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>{t("declutter.progressWeekTitle")}</Text>
          <Text style={styles.streak}>
            {streak > 0
              ? t("declutter.progressWeekStreak", { count: streak })
              : t("declutter.progressWeekStarting")}
          </Text>
        </View>
        <View style={styles.days}>
          {weekly.days.map((day) => (
            <LightUpOnce key={day.dateKey} dateKey={day.dateKey} active={day.isToday && day.active}>
              <View
                accessible
                accessibilityLabel={dayLabel(day)}
                style={[
                  styles.day,
                  day.active ? styles.dayActive : null,
                  day.isRest && !day.active ? styles.dayRest : null,
                  day.isToday ? styles.dayToday : null,
                  day.isFuture ? styles.dayFuture : null,
                ]}
              >
                <Text style={[styles.dayText, day.active ? styles.dayTextActive : null]}>
                  {dayLetter(day.dateKey)}
                </Text>
              </View>
            </LightUpOnce>
          ))}
        </View>
        <Text style={styles.cardMeta}>{weekMeta}</Text>
        {weekly.activeDays === 0 ? (
          // Week with no study yet (Piloto C B): guilt-free
          // invite with one tap. Today's lesson only when a
          // module exists to resolve it; otherwise the honest
          // destination is choosing a goal in Estudar.
          <EmptyState
            bare
            illustration={EMPTY_STATE_ART.week}
            illustrationHeight={110}
            title={t("emptyStates.weekTitle")}
            body={t("emptyStates.weekBody")}
            actionLabel={t(
              performance.moduleProgress.length > 0
                ? "emptyStates.weekAction"
                : "emptyStates.weekChooseGoalAction",
            )}
            actionIcon="play"
            onAction={() =>
              router.navigate({
                pathname: "/study",
                params: {
                  section: performance.moduleProgress.length > 0 ? "now" : "subjects",
                },
              })
            }
          />
        ) : null}
      </Card>

      <View style={styles.pair}>
        <View style={styles.pairCard}>
          <Card
            onPress={onOpenPerformance}
            accessibilityLabel={[
              t("performance.levelTitle", { level: level.level }),
              t("declutter.progressDoneCta"),
            ].join(". ")}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.bigValue}>
                {t("performance.levelTitle", { level: level.level })}
              </Text>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </View>
            <Text style={styles.cardMeta}>
              {performance.xp.total === 0
                ? t("declutter.progressLevelFirstXp")
                : t("declutter.progressLevelXpToNext", {
                    xp: level.xpForNextLevel - level.xpInLevel,
                    level: level.level + 1,
                  })}
            </Text>
            <ProgressBar
              value={level.progress}
              accessibilityLabel={t("performance.levelTitle", { level: level.level })}
              color={theme.colors.warning}
              seenKey={LEVEL_SEEN_KEY}
            />
          </Card>
        </View>
        <View style={styles.pairCard}>
          <Card
            onPress={onOpenAchievements}
            accessibilityLabel={[
              t("declutter.progressAchievementsTitle"),
              t("declutter.progressAchievementsUnlocked", { count: unlocked }),
              next
                ? t("declutter.progressAchievementsNext", {
                    name: t(ACHIEVEMENT_KEYS[next.id]),
                  })
                : t("declutter.progressAchievementsAll"),
            ].join(". ")}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{t("declutter.progressAchievementsTitle")}</Text>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </View>
            <Text style={styles.cardMeta}>
              {t("declutter.progressAchievementsUnlocked", { count: unlocked })}
            </Text>
            <Text style={styles.cardMeta}>
              {next
                ? t("declutter.progressAchievementsNext", { name: t(ACHIEVEMENT_KEYS[next.id]) })
                : t("declutter.progressAchievementsAll")}
            </Text>
          </Card>
        </View>
      </View>

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 13 }}>
          <Icon
            name="creation"
            size={26}
            color={
              theme.effects.brandGradientEnabled ? goStudyBrand.sGradient[0] : theme.colors.warning
            }
          />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={styles.cardTitle}>{t("declutter.nextMilestone")}</Text>
            <Text style={styles.cardMeta}>{milestoneText}</Text>
          </View>
        </View>
        <GradientProgressBar
          value={milestone.fraction}
          colors={goStudyBrand.sGradient}
          height={11}
          accessibilityLabel={milestoneText}
          seenKey={
            milestone.current && milestone.lessonsLeft !== null && milestone.lessonsLeft > 0
              ? ["module", milestone.current.moduleId].join(":")
              : ["week", weekly.weekStartKey].join(":")
          }
        />
      </Card>
    </View>
  );
});
