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
import { useResumeSubtitle } from "../../src/components/refinement/home-cards";
import { HomeDayHero, HomeNowCard } from "../../src/components/home-day-hero";
import {
  homeDayStepCascade,
  planHomeDay,
  shouldCelebrateHomeDay,
  type HomeDayStepKind,
} from "../../src/home/home-day-logic";
import {
  loadHomeDayCelebratedDateKey,
  markHomeDayCelebrated,
} from "../../src/home/home-day-celebration-service";
import type { MotionSeenState } from "../../src/motion-logic";
import { loadMotionSeen, recordLitSteps } from "../../src/motion-seen-service";
import { LessonPlayer } from "../../src/components/refinement/lesson-player";
import { OnboardingCard } from "../../src/components/refinement/slice-c-cards";
import { firstWinHomeMode, starterPackById } from "../../src/first-win/first-win-logic";
import { recordFirstWinReturn, todayKey } from "../../src/first-win/first-win-service";
import { nearMilestoneHeadline } from "../../src/components/retention/honest-milestones";
import {
  HomeFlashcardCarousel,
  HOME_CAROUSEL_LIMIT,
} from "../../src/components/learning/home-flashcard-carousel";
import {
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
import { UpdateOffer } from "../../src/components/update-offer";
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
import { ContentArrival, useContentArrivalSignal } from "../../src/components/content-arrival";
import { createLoaderGate } from "../../src/store/loader-gate";
import { useUiStore } from "../../src/store/ui-store";
import { useTheme, useTypography } from "../../src/theme-context";
import {
  moduleIcon,
  profileModuleIcon,
  profileSubjectIcon,
} from "../../src/knowledge-web/knowledge-icons";

/**
 * Home A+ (Gabriel, 2026-12-27): the Home's own job is to
 * orchestrate the day. Greeting + weekday/streak subtitle; ONE
 * "Seu dia" hero with the queue the app mounted from real state
 * (exact resume > today's lesson > due flashcards > daily
 * questions with their real done check) and one tap starting
 * the next pending step — tapping a step starts that one first
 * (adjusting is the exception, never a form). Below it the
 * "Agora" card says why that step is next, then the preserved
 * flashcard carousel with title/due count, and today's agenda
 * line only when there is one today. The second subject and
 * the passive streak card left the Home (Estudar/Progresso own
 * them). First-use goal choice and Primeira vitória keep their
 * single-hero screens; all-done is honest, never a new goal.
 * Below the fold at most ONE quiet next-step line (homeNextStep).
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
  // Home A+ "ajustar": pending-step order override for this visit
  // only; the app-mounted order returns on the next focus load.
  const [dayOrder, setDayOrder] = useState<HomeDayStepKind[] | null>(null);
  // Pilot A: persisted "Seu dia celebrated today" date key.
  // undefined = not loaded yet (never celebrate blind); null =
  // loaded, never celebrated.
  const [dayCelebratedDateKey, setDayCelebratedDateKey] = useState<string | null | undefined>(
    undefined,
  );
  // Pilot B: device-local last-seen/lit state. Loading it here
  // warms the cache for progress bars and decides the next-step
  // cascade; null = not loaded yet (never cascade blind).
  const [motionSeen, setMotionSeen] = useState<MotionSeenState | null>(null);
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
          dayCelebratedResult,
          motionSeenResult,
        ] = await Promise.allSettled([
          listProfiles(),
          getContentCounts(),
          getLearningStats(),
          loadPlanningData(),
          loadPerformanceData(),
          loadContinueWatching(),
          loadAutoTrackStatus(locale),
          loadRefinementData(),
          loadHomeDayCelebratedDateKey(),
          loadMotionSeen(),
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
        if (dayCelebratedResult.status === "fulfilled") {
          setDayCelebratedDateKey(dayCelebratedResult.value);
        }
        if (motionSeenResult.status === "fulfilled") {
          setMotionSeen(motionSeenResult.value);
        }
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
  // Pilot C4: the real hero fades in only if its skeleton showed.
  const heroArrival = useContentArrivalSignal(featuredState === "loading");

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
  const openDaily = useCallback(
    () => router.navigate({ pathname: "/practice", params: { section: "daily" } }),
    [router],
  );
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

  // Home A+: today's queue from real state. A lesson completed
  // today is a checked step (the queue advances); otherwise the
  // current lesson is pending. No second subject on Home.
  const resumeSubtitle = useResumeSubtitle(distinctResume);
  const duration = continueEntry ? durationParts(continueEntry.lesson.durationSeconds) : null;
  const lessonMinutes = duration ? duration.hours * 60 + duration.minutes : null;
  const completedTodayLesson = useMemo(() => {
    if (!refinement || !performance) return null;
    const done = refinement.lessons.filter(
      (lesson) =>
        lesson.completedAt &&
        localDateKey(new Date(lesson.completedAt), performance.timeZone) === performance.todayKey,
    );
    return done.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))[0] ?? null;
  }, [refinement, performance]);
  const dueCount = performance?.dueFlashcards ?? learning?.due ?? 0;
  const dayPlan = planHomeDay({
    hasResume: distinctResume !== null,
    lesson: completedTodayLesson
      ? { done: true, minutes: null }
      : continueEntry
        ? { done: false, minutes: lessonMinutes }
        : null,
    dueFlashcards: dueCount,
    dailyDone: performance ? performance.dailyDoneToday : null,
  });
  // "Ajustar" rotates the pending order for this visit; done
  // steps always read last with their check.
  const pendingKinds = dayPlan.steps.filter((step) => step.status === "pending").map((s) => s.kind);
  const orderedPendingKinds =
    dayOrder &&
    dayOrder.length === pendingKinds.length &&
    dayOrder.every((k) => pendingKinds.includes(k))
      ? dayOrder
      : pendingKinds;
  const orderedSteps = [
    ...orderedPendingKinds
      .map((kind) => dayPlan.steps.find((step) => step.kind === kind))
      .filter((step): step is NonNullable<typeof step> => Boolean(step)),
    ...dayPlan.steps.filter((step) => step.status === "done"),
  ];
  const nextStepDay = orderedSteps.find((step) => step.status === "pending") ?? null;
  const startDayStep = (kind: HomeDayStepKind) => {
    switch (kind) {
      case "resume":
        if (distinctResume) openResume(distinctResume);
        break;
      case "lesson":
        openContinueLesson();
        break;
      case "flashcards":
        openFlashcardsSection();
        break;
      case "daily":
        openDaily();
        break;
    }
  };
  const lessonSubjectName = completedTodayLesson
    ? (refinement?.subjects.find((subject) => subject.id === completedTodayLesson.subjectId)
        ?.name ??
      continueEntry?.subject.name ??
      "")
    : (continueEntry?.subject.name ?? "");
  const dayStepLabel = (kind: HomeDayStepKind, status: "pending" | "done"): string => {
    switch (kind) {
      case "resume":
        return resumeSubtitle ?? t("refinement.continueTitle");
      case "lesson":
        return !completedTodayLesson && lessonMinutes !== null
          ? t("declutter.dayStepLessonMinutes", {
              subject: lessonSubjectName,
              minutes: lessonMinutes,
            })
          : t("declutter.dayStepLesson", { subject: lessonSubjectName });
      case "flashcards":
        return t("declutter.dayStepFlashcards", {
          count: dueCount,
          minutes: dayPlan.steps.find((step) => step.kind === "flashcards")?.minutes ?? 0,
        });
      case "daily":
        return status === "done"
          ? t("declutter.dayStepDailyDone")
          : t("declutter.dayStepDaily", {
              minutes: dayPlan.steps.find((step) => step.kind === "daily")?.minutes ?? 0,
            });
    }
  };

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
          // Agenda today is in the fold now (Home A+), never hidden.
          agendaHiddenFromFold: false,
          // The lesson is a queue step in the hero now.
          continueLessonPending: false,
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

  const heroContent = (() => {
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
      default: {
        // Home A+: resume/continue/all-done collapse into the
        // mounted day. All-done only when every real step is
        // done; otherwise the queue hero starts the next step.
        const dayStepTitle = (step: (typeof orderedSteps)[number]): string => {
          switch (step.kind) {
            case "resume":
              return resumeSubtitle ?? t("refinement.continueTitle");
            case "lesson":
              return t("declutter.dayStepLesson", { subject: lessonSubjectName });
            case "flashcards":
              return t("declutter.dayStepFlashcardsTitle", { count: dueCount });
            case "daily":
              return t("declutter.dailyQuestions");
          }
        };
        const dayStepSubtitle = (step: (typeof orderedSteps)[number]): string | undefined => {
          switch (step.kind) {
            case "resume":
              return t("declutter.dayStepResumeSubtitle");
            case "lesson":
              return step.status === "done"
                ? completedTodayLesson?.title
                : (continueEntry?.topic?.name ?? continueEntry?.lesson.title);
            case "flashcards":
              return t("declutter.dayStepFlashcardsSubtitle");
            case "daily":
              return step.status === "done"
                ? t("declutter.dailyDone")
                : t("declutter.dailyQuestionsSubtitle");
          }
        };
        const dayStepIcon = (step: (typeof orderedSteps)[number]): IconName => {
          switch (step.kind) {
            case "resume":
              return "history";
            case "lesson":
              return "play";
            case "flashcards":
              return "cards-outline";
            case "daily":
              return "calendar-check-outline";
          }
        };
        if (dayPlan.allDone) {
          // Pilot A: the completed day stays the same queue hero
          // (segments + checked steps visible) so the once-per-day
          // completion motion can fill the last segment; title,
          // subtitle and CTA are the previous all-done card's.
          const todayKey = performance?.todayKey ?? "";
          return (
            <HomeDayHero
              // Key flips pending(0) -> done(1) so the hero remounts
              // and the completion motion starts from frame zero.
              key={1}
              eyebrow={t("declutter.dayEyebrow")}
              title={t("declutter.dayAllDoneTitle")}
              summaryLabel={t("declutter.dayAllDoneSubtitle")}
              items={orderedSteps.map((step) => ({
                key: step.kind,
                label: dayStepTitle(step),
                subtitle: dayStepSubtitle(step),
                chipLabel: t("declutter.dayDoneChip"),
                icon: dayStepIcon(step),
                status: step.status,
              }))}
              ctaLabel={t("declutter.dayAllDoneCta")}
              onPress={openPracticeHub}
              accessibilityLabel={[
                t("declutter.dayAllDoneTitle"),
                t("declutter.dayAllDoneSubtitle"),
              ].join(". ")}
              celebrateCompletion={
                dayCelebratedDateKey !== undefined &&
                shouldCelebrateHomeDay({
                  allDone: true,
                  celebratedDateKey: dayCelebratedDateKey,
                  todayKey,
                })
              }
              onCompletionCelebrated={() => {
                if (!todayKey) return;
                setDayCelebratedDateKey(todayKey);
                void markHomeDayCelebrated(todayKey).catch(() => undefined);
              }}
            />
          );
        }
        if (dayPlan.steps.length === 0 || !nextStepDay) {
          return (
            <HeroCard
              area={theme.areas.practice}
              icon="medal-outline"
              title={t("declutter.allDoneTitle")}
              subtitle={t("declutter.allDoneSubtitle")}
              ctaLabel={t("declutter.allDoneCta")}
              onPress={openPracticeHub}
              accessibilityLabel={[
                t("declutter.allDoneTitle"),
                t("declutter.allDoneSubtitle"),
              ].join(". ")}
            />
          );
        }
        const title =
          dayPlan.doneCount > 0 ? t("declutter.dayTitleContinue") : t("declutter.dayTitle");
        const pendingCount = orderedSteps.filter((step) => step.status === "pending").length;
        const summaryLabel = [
          t("declutter.dayPending", { count: pendingCount }),
          dayPlan.doneCount > 0 ? t("declutter.dayDoneCount", { count: dayPlan.doneCount }) : null,
        ]
          .filter(Boolean)
          .join(" · ");
        // Pilot B: a step completed since the last visit cascades
        // once (segment -> connector -> next row -> chip).
        const todayKey = performance?.todayKey ?? "";
        const stepCascade = todayKey
          ? homeDayStepCascade({
              items: orderedSteps.map((step) => ({ key: step.kind, status: step.status })),
              litStepKeys: motionSeen ? (motionSeen.litSteps[todayKey] ?? []) : null,
            })
          : null;
        return (
          <HomeDayHero
            key={0}
            eyebrow={t("declutter.dayEyebrow")}
            minutesLabel={
              dayPlan.pendingMinutes !== null
                ? t("declutter.dayMinutesBadge", { minutes: dayPlan.pendingMinutes })
                : undefined
            }
            title={title}
            summaryLabel={summaryLabel}
            items={orderedSteps.map((step) => ({
              key: step.kind,
              label: dayStepTitle(step),
              subtitle: dayStepSubtitle(step),
              chipLabel:
                step.status === "done"
                  ? t("declutter.dayDoneChip")
                  : step.minutes !== null
                    ? step.kind === "lesson"
                      ? t("declutter.dayMinutes", { minutes: step.minutes })
                      : t("declutter.dayMinutesApprox", { minutes: step.minutes })
                    : undefined,
              icon: dayStepIcon(step),
              status: step.status,
              current: step.kind === nextStepDay.kind,
              onPress: step.status === "pending" ? () => startDayStep(step.kind) : undefined,
            }))}
            ctaLabel={t("declutter.dayStartCta")}
            onPress={() => startDayStep(nextStepDay.kind)}
            adjustLabel={orderedPendingKinds.length > 1 ? t("declutter.dayAdjust") : undefined}
            onAdjust={
              orderedPendingKinds.length > 1
                ? () => setDayOrder([...orderedPendingKinds.slice(1), orderedPendingKinds[0]!])
                : undefined
            }
            accessibilityLabel={[title, dayStepLabel(nextStepDay.kind, "pending")].join(". ")}
            animateStepKey={stepCascade?.animateKey}
            onStepAnimated={() => {
              if (!stepCascade || !todayKey) return;
              recordLitSteps(todayKey, stepCascade.markKeys);
              setMotionSeen((current) =>
                current
                  ? {
                      ...current,
                      litSteps: {
                        ...current.litSteps,
                        [todayKey]: [
                          ...new Set([
                            ...(current.litSteps[todayKey] ?? []),
                            ...stepCascade.markKeys,
                          ]),
                        ],
                      },
                    }
                  : current,
              );
            }}
          />
        );
      }
    }
  })();
  const hero =
    featuredState === "loading" ? (
      heroContent
    ) : (
      <ContentArrival signal={heroArrival} step={0}>
        {heroContent}
      </ContentArrival>
    );

  // Home A+ subtitle: weekday · streak · today already counts
  // (the passive streak card left the fold; Progresso owns it).
  const homeSubtitle = (() => {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date());
    const parts = [weekday];
    if (performance && performance.dailyStreak > 0) {
      parts.push(t("declutter.streakSubtitle", { count: performance.dailyStreak }));
    }
    if (
      performance &&
      (performance.dailyDoneToday || performance.answeredToday > 0 || performance.minutesToday > 0)
    ) {
      parts.push(t("declutter.dayTodayCounts"));
    }
    return parts.join(" · ");
  })();

  // "Agora" card content for the next pending step.
  const nowCard = (() => {
    if (!nextStepDay || dayPlan.allDone) return null;
    switch (nextStepDay.kind) {
      case "resume":
        return {
          icon: "play" as IconName,
          title: resumeSubtitle ?? t("refinement.continueTitle"),
          subtitle: undefined,
          progress: undefined,
          reason: t("declutter.dayReasonResume"),
        };
      case "lesson": {
        if (!continueEntry) return null;
        const module = performance?.moduleProgress.find(
          (entry) => entry.moduleId === continueEntry.topic?.id,
        );
        const current =
          module && module.lessonsTotal > 0
            ? Math.min(module.lessonsCompleted + 1, module.lessonsTotal)
            : null;
        return {
          icon: (continueEntry.topic
            ? profileModuleIcon(continueEntry.subject.name, continueEntry.topic.name)
            : profileSubjectIcon(continueEntry.subject)) as IconName,
          title:
            [continueEntry.subject.name, continueEntry.topic?.name].filter(Boolean).join(" · ") ||
            continueEntry.lesson.title,
          subtitle:
            current !== null && module
              ? lessonMinutes !== null
                ? t("declutter.lessonOfMinutes", {
                    current,
                    total: module.lessonsTotal,
                    minutes: lessonMinutes,
                  })
                : t("declutter.lessonOf", { current, total: module.lessonsTotal })
              : lessonMinutes !== null
                ? t("declutter.lessonMinutes", { minutes: lessonMinutes })
                : continueEntry.lesson.title,
          progress:
            module && module.lessonsTotal > 0
              ? {
                  value: module.lessonsCompleted / module.lessonsTotal,
                  label: t("declutter.lessonOf", {
                    current: module.lessonsCompleted,
                    total: module.lessonsTotal,
                  }),
                }
              : undefined,
          reason: t("declutter.dayReasonLesson"),
        };
      }
      case "flashcards":
        return {
          icon: "cards-outline" as IconName,
          title: t("declutter.flashcardsToday"),
          subtitle: t("declutter.flashcardsDueAction", { count: dueCount }),
          progress: undefined,
          reason: t("declutter.dayReasonFlashcards"),
        };
      case "daily":
        return {
          icon: "target" as IconName,
          title: t("declutter.dailyQuestions"),
          subtitle: t("declutter.dailyRowSubtitle"),
          progress: undefined,
          reason: t("declutter.dayReasonDaily"),
        };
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
      subtitle={homeSubtitle}
      showBrandIcon
      headerAction={{
        icon: "cog-outline",
        label: t("declutter.settingsOpen"),
        onPress: () => router.push("/settings"),
      }}
    >
      <View style={styles.sections}>
        {/* Update sheet A on entry + waiting card (2026-12-31);
            renders nothing offline/without update. */}
        <UpdateOffer />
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
            {/* Home A+ fold: "Agora" (why this step is next),
                preserved flashcard carousel with title/due
                count, agenda only when it is today. Suppressed
                only while goal choice / Primeira vitória
                session 1 own the screen with a single hero. */}
            {onboardingView === "goal" || firstWinMode === "session1" ? null : (
              <>
                {nowCard && nextStepDay ? (
                  <View style={styles.printRows}>
                    <SectionHeader title={t("declutter.dayNow")} subtitle={nowCard.reason} />
                    <HomeNowCard
                      icon={nowCard.icon}
                      title={nowCard.title}
                      subtitle={nowCard.subtitle}
                      progress={nowCard.progress}
                      onPress={() => startDayStep(nextStepDay.kind)}
                    />
                  </View>
                ) : null}
                <View style={styles.printRows}>
                  <SectionHeader
                    title={t("declutter.flashcardsToday")}
                    actionLabel={
                      dueCount > 0
                        ? t("declutter.flashcardsDueAction", { count: dueCount })
                        : undefined
                    }
                    onAction={dueCount > 0 ? openFlashcardsSection : undefined}
                  />
                  {/* Flashcard carousel preserved (Gabriel,
                      2026-12-24): compact snap row, front only,
                      tap expands the real card with grades. */}
                  <HomeFlashcardCarousel
                    cards={dueFlashcards}
                    totalFlashcards={learning?.total ?? 0}
                    subjectName={flashcardSubjectName}
                    onOpenSection={openFlashcardsSection}
                    onPracticeDaily={openDaily}
                    onReviewed={handleFlashcardsReviewed}
                  />
                  {agenda?.first && agendaFirstTime ? (
                    <FeatureCard
                      variant="row"
                      area={theme.areas.planning}
                      icon="calendar-today"
                      title={[agendaFirstTime, agenda.first.title].join(" · ")}
                      subtitle={agenda.first.subjectName ?? t("declutter.agendaToday")}
                      onPress={() =>
                        router.navigate({ pathname: "/progress", params: { section: "agenda" } })
                      }
                    />
                  ) : null}
                </View>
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
          subjectName={
            refinement?.subjects.find((entry) => entry.id === playerLesson.subjectId)?.name
          }
          moduleName={refinement?.topics.find((entry) => entry.id === playerLesson.topicId)?.name}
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
              params: {
                section: "fixation",
                count: "5",
                moduleSubjectId: playerLesson.subjectId ?? undefined,
                moduleTopicId: playerLesson.topicId ?? undefined,
                nonce: String(Date.now()),
              },
            });
          }}
          onReviewFlashcards={() => {
            setPlayerLesson(null);
            router.navigate({
              pathname: "/practice",
              params: {
                section: "flashcards",
                start: "1",
                moduleSubjectId: playerLesson.subjectId ?? undefined,
                nonce: String(Date.now()),
              },
            });
          }}
        />
      ) : null}
    </Screen>
  );
}
