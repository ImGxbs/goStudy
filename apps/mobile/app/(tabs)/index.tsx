import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/app-text";
import { useTranslation } from "react-i18next";

import { agendaInWindow, dayWindow, localDateKey, type Profile } from "@study-platform/core";

import { EmptyState } from "../../src/components/empty-state";
import { FeatureCard } from "../../src/components/feature-card";
import { GlassIconTile, GradientSurface } from "../../src/components/gradient-surface";
import { BACK_PRIORITY } from "../../src/navigation/back-registry";
import { useBackHandler } from "../../src/navigation/use-back-handler";
import { HeroCard } from "../../src/components/hero-card";
import { Icon, type IconName } from "../../src/components/icon";
import { ResumeHero } from "../../src/components/refinement/home-cards";
import { LessonPlayer } from "../../src/components/refinement/lesson-player";
import { OnboardingCard } from "../../src/components/refinement/slice-c-cards";
import { firstWinHomeMode, starterPackById } from "../../src/first-win/first-win-logic";
import { recordFirstWinReturn, todayKey } from "../../src/first-win/first-win-service";
import { nearMilestoneHeadline } from "../../src/components/retention/honest-milestones";
import { StreakWeekCard } from "../../src/components/home-layout-sections";
import {
  HomeFlashcardCarousel,
  HOME_CAROUSEL_LIMIT,
} from "../../src/components/learning/home-flashcard-carousel";
import {
  continueLearningRows,
  firstName,
  greetingPeriod,
  homeNextStep,
  type HomeNextStepKind,
} from "../../src/home/home-layout-logic";
import { resumeClaimsHomeHero } from "../../src/retention/slice5-logic";
import { onboardingSurface, type OnboardingState } from "../../src/refinement/refinement2c-logic";
import { advanceOnboarding, loadOnboardingState } from "../../src/refinement/refinement2c-service";
import { guidedEstimatedMinutes, type ResumeState } from "../../src/refinement/refinement-logic";
import { loadRefinementData, type RefinementData } from "../../src/refinement/refinement-service";
import { youtubeVideoId } from "../../src/refinement/refinement2c-logic";
import { openLesson } from "../../src/services/content-service";
import { subjectProgress } from "../../src/catalog/auto-track-logic";
import { nextLessonAfter, planHomeHero, resumeDuplicatesContinue } from "../../src/ux/ux-logic";
import type { Lesson } from "@study-platform/core";
import { Screen } from "../../src/components/screen";
import { SectionHeader } from "../../src/components/section-header";
import { durationParts } from "../../src/catalog/auto-track-logic";
import {
  chooseGoal,
  isAssembling,
  loadAutoTrackStatus,
  loadContinueWatching,
  resumeAutoTrackAssembly,
  type AutoTrackStatus,
  type ContinueWatching,
} from "../../src/catalog/auto-track-service";
import { getContentCounts } from "../../src/services/content-service";
import { getLearningStats } from "../../src/services/learning-service";
import { loadPlanningData } from "../../src/services/planning-service";
import { loadPerformanceData, type PerformanceData } from "../../src/services/performance-service";
import { listProfiles } from "../../src/services/profile-service";
import { applyStoredSettings } from "../../src/services/settings-service";
import { Entrance, usePressMotion } from "../../src/motion";
import { createLoaderGate } from "../../src/store/loader-gate";
import { useUiStore } from "../../src/store/ui-store";
import { useTheme, useTypography } from "../../src/theme-context";
import {
  moduleIcon,
  profileModuleIcon,
  profileSubjectIcon,
} from "../../src/knowledge-web/knowledge-icons";

/**
 * Home = ONLY today, and the print fold ends the screen (slice 1,
 * Gabriel 2026-12-24): greeting + gear; ONE hero (exact resume >
 * continue lesson > first-use goal > all-done; never empty);
 * "Para hoje" (Questões do dia, compact flashcard carousel
 * restored 2026-12-24 at Gabriel's request, next subject or
 * agenda); Sequência card. Below the fold there is at most ONE
 * quiet next-step line the app decides (homeNextStep) — no
 * second copy of Estudar/Praticar/Progresso sections: continue
 * rows, subject tiles, stat cards, retention and first-week arc
 * live in their tabs, nothing deleted.
 * Settings is the header gear again (its only entry was the cut
 * below-fold row).
 */

interface LearningSummary {
  due: number;
  total: number;
  reviewsTotal: number;
}

interface AgendaToday {
  count: number;
  /** First still-pending agenda item today, if any. */
  first: { startsAt: string; title: string; subjectName: string | null } | null;
  timeZone: string;
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [loaded, setLoaded] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<number | null>(null);
  const [learning, setLearning] = useState<LearningSummary | null>(null);
  const [agenda, setAgenda] = useState<AgendaToday | null>(null);
  const [performance, setPerformance] = useState<PerformanceData | null>(null);
  const [continueEntry, setContinueEntry] = useState<ContinueWatching | null>(null);
  const [autoStatus, setAutoStatus] = useState<AutoTrackStatus | null>(null);
  const [assembling, setAssembling] = useState(isAssembling());
  // R2.9 guided first opening (skippable/resumable, never a wall).
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [refinement, setRefinement] = useState<RefinementData | null>(null);
  const [playerLesson, setPlayerLesson] = useState<Lesson | null>(null);
  // Android back closes the lesson player overlay first (the
  // Modal's onRequestClose does the same; this is idempotent).
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      setPlayerLesson(null);
      return true;
    },
    { enabled: playerLesson !== null },
  );

  const loaderGate = useRef(createLoaderGate()).current;
  useFocusEffect(
    useCallback(() => {
      // M8-lite: versioned load — stale completions (newer focus
      // load or profile switch) never land.
      const token = loaderGate.begin();
      let cancelled = false;
      const isStale = () => cancelled || !loaderGate.isCurrent(token);
      // Re-apply stored settings too: switching/importing a profile in
      // the Profiles stack may have changed the effective preferences.
      applyStoredSettings().catch(() => undefined);
      void recordFirstWinReturn().catch(() => undefined);
      loadOnboardingState()
        .then((state) => {
          if (!isStale()) {
            setOnboarding(state);
            setOnboardingLoaded(true);
          }
        })
        .catch(() => {
          if (!isStale()) setOnboardingLoaded(true);
        });
      void (async () => {
        const [
          profilesResult,
          countsResult,
          learningResult,
          planningResult,
          performanceResult,
          continueResult,
          autoResult,
          refinementResult,
        ] = await Promise.allSettled([
          listProfiles(),
          getContentCounts(),
          getLearningStats(),
          loadPlanningData(),
          loadPerformanceData(),
          loadContinueWatching(),
          loadAutoTrackStatus(locale),
          loadRefinementData(),
        ]);
        if (isStale()) return;
        if (profilesResult.status === "fulfilled") {
          setProfiles(profilesResult.value.profiles);
          setActiveId(profilesResult.value.activeId);
        }
        if (countsResult.status === "fulfilled") {
          setSubjects(countsResult.value ? countsResult.value.subjects : null);
        }
        if (learningResult.status === "fulfilled" && learningResult.value) {
          setLearning({
            due: learningResult.value.dueFlashcards,
            total: learningResult.value.flashcards,
            reviewsTotal: learningResult.value.reviewsTotal,
          });
        }
        if (planningResult.status === "fulfilled" && planningResult.value) {
          const data = planningResult.value;
          const today = agendaInWindow(
            data.tasks,
            dayWindow(localDateKey(new Date(), data.timeZone), data.timeZone),
          );
          const first = today.find((task) => task.status !== "done") ?? null;
          setAgenda({
            count: today.length,
            first: first?.startsAt
              ? {
                  startsAt: first.startsAt,
                  title: first.title,
                  subjectName:
                    data.subjects.find((subject) => subject.id === first.subjectId)?.name ?? null,
                }
              : null,
            timeZone: data.timeZone,
          });
        }
        if (performanceResult.status === "fulfilled") setPerformance(performanceResult.value);
        if (continueResult.status === "fulfilled") setContinueEntry(continueResult.value);
        if (autoResult.status === "fulfilled") setAutoStatus(autoResult.value);
        if (refinementResult.status === "fulfilled") setRefinement(refinementResult.value);
        setAssembling(isAssembling());
        // Progressive assembly resumes automatically on Home mount, in
        // the background; refresh what it may have added when it lands.
        resumeAutoTrackAssembly(locale)
          .then(async (result) => {
            if (isStale() || result.assembledModules === 0) return;
            const [nextContinue, nextStatus, nextCounts, nextLearning] = await Promise.allSettled([
              loadContinueWatching(),
              loadAutoTrackStatus(locale),
              getContentCounts(),
              getLearningStats(),
            ]);
            if (isStale()) return;
            if (nextContinue.status === "fulfilled") setContinueEntry(nextContinue.value);
            if (nextStatus.status === "fulfilled") setAutoStatus(nextStatus.value);
            if (nextCounts.status === "fulfilled" && nextCounts.value) {
              setSubjects(nextCounts.value.subjects);
            }
            if (nextLearning.status === "fulfilled" && nextLearning.value) {
              setLearning({
                due: nextLearning.value.dueFlashcards,
                total: nextLearning.value.flashcards,
                reviewsTotal: nextLearning.value.reviewsTotal,
              });
            }
            setAssembling(isAssembling());
          })
          .catch(() => undefined);
        setLoaded(true);
      })();
      return () => {
        cancelled = true;
      };
    }, [locale, loaderGate]),
  );

  const activeProfile = profiles.find((profile) => profile.id === activeId) ?? null;
  const hasGoal = autoStatus !== null;
  // Hero zone plan (ux-logic): exact resume > continue lesson >
  // first use > all done; one secondary row, never competing cards.
  const resume = refinement?.resume ?? null;
  // Slice 5 (M12 decision): a generic unfinished simulado does NOT
  // claim the Home hero — its exact-resume slot lives in Praticar.
  // ENEM/quick mocks and other Praticar modes keep the hero.
  const distinctResume =
    resume &&
    resume.kind !== "guided" &&
    resumeClaimsHomeHero(resume) &&
    !resumeDuplicatesContinue(resume, continueEntry?.lesson.id ?? null)
      ? resume
      : null;
  const heroPlan = planHomeHero({
    loaded,
    hasGoal,
    subjects,
    hasContinueEntry: continueEntry !== null,
    hasDistinctResume: distinctResume !== null,
    canStudyNow: (subjects ?? 0) > 0,
  });
  const featuredState = heroPlan.hero;

  const onboardingView =
    loaded && onboardingLoaded
      ? onboardingSurface({
          state: onboarding,
          hasGoal,
          hasSubjects: (subjects ?? 0) > 0,
          hasContinueEntry: continueEntry !== null,
        })
      : "none";

  const firstWin = onboarding?.firstWin ?? null;
  const firstWinMode = loaded && onboardingLoaded ? firstWinHomeMode(firstWin, todayKey()) : "none";
  const firstWinPack = firstWin ? starterPackById(firstWin.packId) : null;

  const doOnboardingGoal = async (trackId: string) => {
    setBusyTrackId(trackId);
    try {
      /* chooseGoal first: Primeira vitória eligibility is captured
         inside it from the pre-choice state (no subjects/goal,
         onboarding not yet preparing). Advancing onboarding first
         would look like a pre-existing preparing profile and the
         session would never arm. The transition afterwards
         preserves the armed firstWin field. */
      const result = await chooseGoal(trackId, locale, (subjectName, moduleName) =>
        t("catalog.taskTitle", { subject: subjectName, module: moduleName }),
      );
      const next = await advanceOnboarding("choose-goal", trackId);
      setOnboarding(next);
      // Primeira vitória: a fresh choice lands straight in the
      // ~5-minute session instead of the rich Home.
      if (result.firstWinArmed) {
        router.push("/first-win" as never);
        return;
      }
      const [status, entry, counts] = await Promise.allSettled([
        loadAutoTrackStatus(locale),
        loadContinueWatching(),
        getContentCounts(),
      ]);
      if (status.status === "fulfilled") setAutoStatus(status.value);
      if (entry.status === "fulfilled") setContinueEntry(entry.value);
      if (counts.status === "fulfilled" && counts.value) setSubjects(counts.value.subjects);
      setAssembling(isAssembling());
    } catch {
      // Goal choice stays resumable; the card remains for a retry.
    } finally {
      setBusyTrackId(null);
    }
  };

  // 1-tap budgets: Questões do dia starts the daily session;
  // flashcards review inline in the Home carousel. No hub between.
  const openFlashcardsSection = useCallback(
    () => router.navigate({ pathname: "/practice", params: { section: "flashcards" } }),
    [router],
  );
  // Flashcard carousel props memoized: inline filter/sort/slice +
  // inline callbacks gave the (now memoized) carousel a new cards
  // array and new functions on EVERY Home render, re-rendering all
  // 12 cards. Due set only changes when refinement data reloads.
  const dueFlashcards = useMemo(
    () =>
      (refinement?.flashcards ?? [])
        .filter((card) => !card.deletedAt && card.dueAt <= new Date().toISOString())
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
        .slice(0, HOME_CAROUSEL_LIMIT),
    [refinement?.flashcards],
  );
  const flashcardSubjectName = useCallback(
    (card: { subjectId: string }) =>
      refinement?.subjects.find((subject) => subject.id === card.subjectId)?.name ??
      t("declutter.flashcardsDueTitle"),
    [refinement?.subjects, t],
  );
  const handleFlashcardsReviewed = useCallback(() => {
    void Promise.allSettled([loadRefinementData(), getLearningStats()]).then(
      ([nextRefinement, nextLearning]) => {
        if (nextRefinement.status === "fulfilled") {
          setRefinement(nextRefinement.value);
        }
        if (nextLearning.status === "fulfilled" && nextLearning.value) {
          setLearning({
            due: nextLearning.value.dueFlashcards,
            total: nextLearning.value.flashcards,
            reviewsTotal: nextLearning.value.reviewsTotal,
          });
        }
      },
    );
  }, []);
  const openDaily = () => router.navigate({ pathname: "/practice", params: { section: "daily" } });
  const openPracticeHub = () =>
    router.navigate({ pathname: "/practice", params: { section: undefined } });

  // R1.2: reopen the exact place the student left.
  const openResume = (resume: ResumeState) => {
    switch (resume.kind) {
      case "lesson": {
        const lesson = refinement?.lessons.find((entry) => entry.id === resume.lessonId);
        if (lesson && youtubeVideoId(lesson)) {
          setPlayerLesson(lesson);
        } else if (lesson) {
          void openLesson(lesson).catch(() => undefined);
        } else {
          router.navigate({
            pathname: "/study",
            params: { section: undefined, subjectId: resume.subjectId, lessonId: resume.lessonId },
          });
        }
        break;
      }
      case "practice":
        if (resume.mode === "placement") {
          const subjectId = (resume.selection as { subjectId?: string }).subjectId;
          router.navigate({
            pathname: "/study",
            params: { section: undefined, subjectId, lessonId: undefined },
          });
        } else if (resume.mode === "errors") {
          router.navigate({ pathname: "/practice", params: { section: "errors" } });
        } else if (resume.mode === "enem-mock" || resume.mode === "quick-mock") {
          router.navigate({
            pathname: "/practice",
            params: { section: "enem", resume: "1" },
          });
        } else {
          router.navigate({ pathname: "/practice", params: { section: "resume" } });
        }
        break;
      case "flashcards":
        router.navigate({
          pathname: "/practice",
          params: { section: "flashcards", resume: "1" },
        });
        break;
      case "guided":
        router.navigate({ pathname: "/study", params: { section: "now" } });
        break;
      case "question":
        router.navigate({
          pathname: "/practice",
          params: { section: "bank", questionId: resume.questionId },
        });
        break;
    }
  };

  /** Hero/secondary tap opens the lesson player directly (1 tap). */
  const openContinueLesson = () => {
    if (!continueEntry) return;
    const lesson = continueEntry.lesson;
    if (youtubeVideoId(lesson)) setPlayerLesson(lesson);
    else void openLesson(lesson).catch(() => undefined);
  };

  // Para hoje third row (print): the next subject after the hero's,
  // with its real module position and next-lesson duration.
  const nextSubjectRow = useMemo(() => {
    if (!refinement) return null;
    const rows = continueLearningRows(
      refinement.subjects,
      refinement.topics,
      refinement.lessons,
      4,
    );
    const row = rows.find((entry) => entry.subject.id !== continueEntry?.subject.id) ?? null;
    if (!row) return null;
    const progress = subjectProgress(row.subject, refinement.topics, refinement.lessons);
    const moduleLessons =
      progress.modules.find((entry) => entry.topic.id === progress.currentModule?.id)?.lessons ??
      [];
    const lessonIndex = progress.nextLesson
      ? moduleLessons.findIndex((lesson) => lesson.id === progress.nextLesson?.id)
      : -1;
    const parts = progress.nextLesson ? durationParts(progress.nextLesson.durationSeconds) : null;
    return {
      subjectId: row.subject.id,
      subjectName: row.subject.name,
      moduleName: progress.currentModule?.name ?? null,
      title: [row.subject.name, progress.currentModule?.name].filter(Boolean).join(" · "),
      current:
        lessonIndex >= 0 ? lessonIndex + 1 : Math.min(row.lessonsWatched + 1, row.lessonsTotal),
      total: moduleLessons.length > 0 ? moduleLessons.length : row.lessonsTotal,
      minutes: parts ? parts.hours * 60 + parts.minutes : null,
    };
  }, [refinement, continueEntry?.subject.id]);

  const duration = continueEntry ? durationParts(continueEntry.lesson.durationSeconds) : null;
  const agendaFirstTime = agenda?.first
    ? new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: agenda.timeZone,
      }).format(new Date(agenda.first.startsAt))
    : null;

  // Slice 1: at most one quiet next-step line below the fold, the
  // app decides which (homeNextStep). Suppressed while goal choice
  // or Primeira vitória session 1 own the screen with one hero.
  const nextStepPress = usePressMotion({ haptic: "selection" });
  const nextStepKind: HomeNextStepKind | null =
    onboardingView === "goal" || firstWinMode === "session1"
      ? null
      : homeNextStep({
          preparing: Boolean(autoStatus && !autoStatus.progress.complete),
          newlyUnlocked: performance?.newlyUnlocked.length ?? 0,
          agendaHiddenFromFold: Boolean(nextSubjectRow && agenda?.first && agendaFirstTime),
          continueLessonPending: heroPlan.secondary === "continue" && continueEntry !== null,
          nearMilestone: Boolean(refinement?.nearMilestone) && featuredState !== "continue",
          studyNowAvailable: heroPlan.secondary === "studyNow",
        });
  const nextStep: {
    icon: IconName;
    text: string;
    accessibilityLabel?: string;
    onPress: () => void;
  } | null = (() => {
    switch (nextStepKind) {
      case "preparing":
        if (!autoStatus) return null;
        return {
          icon: "progress-clock",
          text: [
            t("autoTrack.preparingModules", {
              done: autoStatus.progress.watchableModules,
              total: autoStatus.progress.totalModules,
            }),
            assembling ? t("catalog.statusPreparing") : null,
          ]
            .filter(Boolean)
            .join(" · "),
          onPress: () => router.navigate({ pathname: "/study", params: { section: undefined } }),
        };
      case "achievement": {
        const count = performance?.newlyUnlocked.length ?? 0;
        return {
          icon: "medal-outline",
          text:
            count === 1
              ? t("performance.achievementUnlocked")
              : t("performance.achievementsUnlockedMany", { count }),
          // Straight to the achievements page, not the Desempenho
          // summary (Gabriel, 2026-12-27).
          onPress: () =>
            router.navigate({
              pathname: "/progress",
              params: { section: "performance", destination: "achievements" },
            }),
        };
      }
      case "agenda": {
        if (!agenda?.first || !agendaFirstTime) return null;
        const text = `${agendaFirstTime} · ${agenda.first.title}`;
        return {
          icon: "calendar-today",
          text,
          accessibilityLabel: [t("declutter.agendaToday"), text].join(". "),
          onPress: () => router.navigate({ pathname: "/progress", params: { section: "agenda" } }),
        };
      }
      case "continueLesson":
        if (!continueEntry) return null;
        return {
          icon: "play",
          text: [
            t("declutter.continueWatching"),
            continueEntry.subject.name,
            continueEntry.lesson.title,
          ]
            .filter(Boolean)
            .join(" · "),
          onPress: openContinueLesson,
        };
      case "nearMilestone":
        if (!refinement?.nearMilestone) return null;
        return {
          icon: "target",
          text: nearMilestoneHeadline(refinement.nearMilestone, t),
          onPress: () =>
            router.navigate({ pathname: "/progress", params: { section: "performance" } }),
        };
      case "studyNow": {
        const guided = refinement?.guided ?? null;
        const subtitle = guided?.completedAt
          ? t("refinement.nowDone")
          : guided
            ? t("refinement.nowContinue", {
                current: Math.min(guided.currentBlock + 1, guided.blocks.length),
                total: guided.blocks.length,
              })
            : t("ux.studyNowRowSubtitle", {
                minutes: guided ? guidedEstimatedMinutes(guided) : 35,
              });
        return {
          icon: "play",
          text: [t("refinement.nowTitle"), subtitle].join(" · "),
          onPress: () => router.navigate({ pathname: "/study", params: { section: "now" } }),
        };
      }
      case null:
        return null;
    }
  })();

  const styles = StyleSheet.create({
    // Print fold rhythm: hero -> "Para hoje" 22dp, rows 13dp.
    sections: { gap: 22 },
    printRows: { gap: 13 },
    skeletonSurface: { minHeight: 193 },
    skeletonContent: {
      flex: 1,
      padding: 18,
      justifyContent: "space-between",
      gap: theme.spacing.md,
    },
    skeletonTexts: { gap: theme.spacing.sm },
    skeletonBar: {
      height: 22,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.glassSurface,
    },
    skeletonBarWide: { width: "72%" },
    skeletonBarNarrow: { width: "48%", height: 16 },
    skeletonCta: {
      width: 150,
      height: 34,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.glassSurface,
    },
    // The one quiet line below the fold: no card, no gradient,
    // muted label + chevron, full 48dp target.
    nextStepRow: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.xs,
    },
    nextStepText: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
  });

  const hero = (() => {
    switch (featuredState) {
      case "loading":
        return (
          <Entrance hero>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={t("ui.loading")}
              accessibilityState={{ busy: true }}
            >
              <GradientSurface
                area={theme.areas.practice}
                decorativeIcon="play"
                decorativeSize={176}
                style={styles.skeletonSurface}
              >
                <View style={styles.skeletonContent}>
                  <GlassIconTile area={theme.areas.practice} icon="play" size={41} iconSize={22} />
                  <View style={styles.skeletonTexts}>
                    <View style={[styles.skeletonBar, styles.skeletonBarWide]} />
                    <View style={[styles.skeletonBar, styles.skeletonBarNarrow]} />
                    <View style={styles.skeletonCta} />
                  </View>
                </View>
              </GradientSurface>
            </View>
          </Entrance>
        );
      case "firstUse":
        return (
          <HeroCard
            area={theme.areas.practice}
            icon="compass-outline"
            title={t("declutter.goalHeroTitle")}
            subtitle={t("declutter.goalHeroSubtitle")}
            ctaLabel={t("common.start")}
            onPress={() => router.navigate({ pathname: "/study", params: { section: undefined } })}
            accessibilityLabel={[
              t("declutter.goalHeroTitle"),
              t("declutter.goalHeroSubtitle"),
            ].join(". ")}
          />
        );
      case "resume":
        if (!distinctResume) return null;
        return <ResumeHero resume={distinctResume} onPress={() => openResume(distinctResume)} />;
      case "continue": {
        if (!continueEntry) return null;
        const module = performance?.moduleProgress.find(
          (entry) => entry.moduleId === continueEntry.topic?.id,
        );
        const minutes = duration ? duration.hours * 60 + duration.minutes : null;
        const current =
          module && module.lessonsTotal > 0
            ? Math.min(module.lessonsCompleted + 1, module.lessonsTotal)
            : null;
        return (
          <HeroCard
            area={theme.areas.practice}
            icon={
              continueEntry.topic
                ? profileModuleIcon(continueEntry.subject.name, continueEntry.topic.name)
                : profileSubjectIcon(continueEntry.subject)
            }
            title={
              [continueEntry.subject.name, continueEntry.topic?.name].filter(Boolean).join(" · ") ||
              continueEntry.lesson.title
            }
            subtitle={
              current !== null && module
                ? minutes !== null
                  ? t("declutter.lessonOfMinutes", {
                      current,
                      total: module.lessonsTotal,
                      minutes,
                    })
                  : t("declutter.lessonOf", { current, total: module.lessonsTotal })
                : minutes !== null
                  ? t("declutter.lessonMinutes", { minutes })
                  : continueEntry.lesson.title
            }
            badgeLabel={t("declutter.nowBadge")}
            ctaLabel={t("declutter.continueLessonCta")}
            onPress={openContinueLesson}
            accessibilityLabel={[
              t("declutter.continueWatching"),
              continueEntry.subject.name,
              continueEntry.lesson.title,
            ].join(". ")}
            accessibilityHint={t("hub.featuredHint")}
          />
        );
      }
      case "allDone":
        return (
          <HeroCard
            area={theme.areas.practice}
            icon="medal-outline"
            title={t("declutter.allDoneTitle")}
            subtitle={t("declutter.allDoneSubtitle")}
            ctaLabel={t("declutter.allDoneCta")}
            onPress={openPracticeHub}
            accessibilityLabel={[t("declutter.allDoneTitle"), t("declutter.allDoneSubtitle")].join(
              ". ",
            )}
          />
        );
    }
  })();

  return (
    <Screen
      title={
        activeProfile
          ? t(
              `homeLayout.greeting${greetingPeriod(new Date().getHours()) === "morning" ? "Morning" : greetingPeriod(new Date().getHours()) === "afternoon" ? "Afternoon" : "Evening"}`,
              { name: firstName(activeProfile.displayName) },
            )
          : t("home.greetingNoProfile")
      }
      subtitle={t("declutter.homeSubtitle")}
      showBrandIcon
      headerAction={{
        icon: "cog-outline",
        label: t("declutter.settingsOpen"),
        onPress: () => router.push("/settings"),
      }}
    >
      <View style={styles.sections}>
        {loaded && !activeProfile ? (
          <EmptyState
            icon="account-plus"
            title={t("home.noProfileTitle")}
            body={t("home.noProfileBody")}
            actionLabel={t("home.createProfile")}
            onAction={() => router.push("/profiles")}
          />
        ) : !loaded ? (
          hero
        ) : (
          <>
            {onboardingView !== "none" && firstWinMode !== "session1" ? (
              <OnboardingCard
                surface={onboardingView}
                preparing={
                  autoStatus
                    ? {
                        done: autoStatus.progress.watchableModules,
                        total: autoStatus.progress.totalModules,
                      }
                    : null
                }
                busyTrackId={busyTrackId}
                onChooseGoal={(trackId) => void doOnboardingGoal(trackId)}
                onSkip={() =>
                  void advanceOnboarding("skip")
                    .then(setOnboarding)
                    .catch(() => undefined)
                }
                onStudyNow={() => {
                  void advanceOnboarding("finish")
                    .then(setOnboarding)
                    .catch(() => undefined);
                  router.navigate({ pathname: "/study", params: { section: "now" } });
                }}
              />
            ) : null}
            {firstWinMode === "session1" && firstWinPack ? (
              /* Primeira vitória session-1 Home: ONE hero CTA into
                 the session; secondaries stay suppressed until
                 the win (seeded flashcards below remain). */
              <HeroCard
                area={theme.areas.practice}
                icon={moduleIcon(firstWinPack.catalogModuleId, firstWinPack.catalogSubjectId)}
                eyebrow={t("firstWin.homeHeroEyebrow")}
                title={t(
                  firstWin && firstWin.answered.length > 0
                    ? "firstWin.homeResumeTitle"
                    : "firstWin.homeHeroTitle",
                )}
                subtitle={t("firstWin.homeHeroSubtitle", {
                  subject: firstWinPack.subjectName[locale],
                })}
                ctaLabel={t("firstWin.homeHeroCta")}
                onPress={() => router.push("/first-win" as never)}
                accessibilityLabel={t("firstWin.homeHeroTitle")}
              />
            ) : onboardingView === "goal" ? null : (
              hero
            )}
            {/* Print fold (Início): "Para hoje" rows + Sequência
                card, exactly in print order. Suppressed only while
                goal choice / Primeira vitória session 1 own the
                screen with a single hero. */}
            {onboardingView === "goal" || firstWinMode === "session1" ? null : (
              <>
                <View style={styles.printRows}>
                  <SectionHeader title={t("declutter.forToday")} />
                  <FeatureCard
                    variant="row"
                    area={theme.areas.practice}
                    icon="target"
                    title={t("declutter.dailyQuestions")}
                    subtitle={
                      performance?.dailyDoneToday
                        ? t("declutter.dailyDone")
                        : t("declutter.dailyRowSubtitle")
                    }
                    onPress={openDaily}
                  />
                  {/* Flashcard carousel restored (Gabriel,
                      2026-12-24): compact snap row, front only,
                      tap expands the real card with grades.
                      Due cards come from the refinement load Home
                      already does — no extra query, no lag. */}
                  <HomeFlashcardCarousel
                    cards={dueFlashcards}
                    totalFlashcards={learning?.total ?? 0}
                    subjectName={flashcardSubjectName}
                    onOpenSection={openFlashcardsSection}
                    onReviewed={handleFlashcardsReviewed}
                  />
                  {nextSubjectRow ? (
                    <FeatureCard
                      variant="row"
                      area={theme.areas.study}
                      icon={
                        nextSubjectRow.moduleName
                          ? profileModuleIcon(nextSubjectRow.subjectName, nextSubjectRow.moduleName)
                          : profileSubjectIcon({ name: nextSubjectRow.subjectName })
                      }
                      title={nextSubjectRow.title}
                      subtitle={
                        nextSubjectRow.minutes !== null
                          ? t("declutter.lessonOfMinutes", {
                              current: nextSubjectRow.current,
                              total: nextSubjectRow.total,
                              minutes: nextSubjectRow.minutes,
                            })
                          : t("declutter.lessonOf", {
                              current: nextSubjectRow.current,
                              total: nextSubjectRow.total,
                            })
                      }
                      onPress={() =>
                        router.navigate({
                          pathname: "/study",
                          params: {
                            section: undefined,
                            subjectId: nextSubjectRow.subjectId,
                            lessonId: undefined,
                          },
                        })
                      }
                    />
                  ) : (
                    <FeatureCard
                      variant="row"
                      area={theme.areas.planning}
                      icon="calendar-today"
                      title={t("declutter.agendaToday")}
                      subtitle={
                        agenda?.first && agendaFirstTime
                          ? `${agendaFirstTime} · ${agenda.first.title}`
                          : agenda && agenda.count > 0
                            ? t("declutter.agendaTodayCount", { count: agenda.count })
                            : t("declutter.agendaNone")
                      }
                      onPress={() =>
                        router.navigate({ pathname: "/progress", params: { section: "agenda" } })
                      }
                    />
                  )}
                </View>
                {performance ? (
                  <StreakWeekCard
                    streakDays={performance.dailyStreak}
                    weekFraction={performance.retentionSummary.weekly.fraction}
                    onPress={() =>
                      router.navigate({
                        pathname: "/progress",
                        params: { section: "performance" },
                      })
                    }
                  />
                ) : null}
              </>
            )}

            {/* Slice 1: the fold ends the screen. Below it, at
                most one quiet next-step line the app decides;
                everything else lives in its tab. */}
            {nextStep ? (
              <Pressable
                {...nextStepPress.handlers}
                onPress={nextStep.onPress}
                accessibilityRole="button"
                accessibilityLabel={nextStep.accessibilityLabel ?? nextStep.text}
              >
                <Animated.View style={[styles.nextStepRow, nextStepPress.style]}>
                  <Icon name={nextStep.icon} size={20} color={theme.colors.onSurfaceMuted} />
                  <Text style={styles.nextStepText} numberOfLines={2}>
                    {nextStep.text}
                  </Text>
                  <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
                </Animated.View>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
      {playerLesson ? (
        <LessonPlayer
          key={playerLesson.id}
          lesson={playerLesson}
          onClose={() => setPlayerLesson(null)}
          onChanged={() => undefined}
          nextLesson={(() => {
            if (!refinement) return null;
            const subject = refinement.subjects.find(
              (entry) => entry.id === playerLesson.subjectId,
            );
            if (!subject) return null;
            const line = subjectProgress(
              subject,
              refinement.topics,
              refinement.lessons,
            ).modules.flatMap((entry) => entry.lessons);
            return nextLessonAfter(line, playerLesson.id);
          })()}
          onNextLesson={(next) => {
            if (youtubeVideoId(next)) setPlayerLesson(next);
            else {
              setPlayerLesson(null);
              void openLesson(next).catch(() => undefined);
            }
          }}
          onPractice={() => {
            setPlayerLesson(null);
            router.navigate({
              pathname: "/practice",
              params: { section: "bank", moduleSubjectId: playerLesson.subjectId ?? undefined },
            });
          }}
          onReviewFlashcards={() => {
            setPlayerLesson(null);
            router.navigate({
              pathname: "/practice",
              params: {
                section: "flashcards",
                moduleSubjectId: playerLesson.subjectId ?? undefined,
              },
            });
          }}
        />
      ) : null}
    </Screen>
  );
}
