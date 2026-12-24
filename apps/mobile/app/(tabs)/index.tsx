import { useFocusEffect, useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type ScrollViewInstance,
  type NativeSyntheticEvent,
} from "react-native";
import { Text } from "../../src/components/app-text";
import { useTranslation } from "react-i18next";

import {
  agendaInWindow,
  dayWindow,
  localDateKey,
  type Flashcard,
  type Profile,
} from "@study-platform/core";

import { Notice } from "../../src/components/learning/shared";
import { ExpandedFlashcard } from "../../src/components/learning/expanded-flashcard";
import { EmptyState } from "../../src/components/empty-state";
import { DoneRow, FeatureCard } from "../../src/components/feature-card";
import { GlassIconTile, GradientSurface } from "../../src/components/gradient-surface";
import { BACK_PRIORITY } from "../../src/navigation/back-registry";
import { useBackHandler } from "../../src/navigation/use-back-handler";
import { HeroCard } from "../../src/components/hero-card";
import { Icon } from "../../src/components/icon";
import { RichText } from "../../src/components/rich-text";
import {
  HeroSecondaryRow,
  ResumeHero,
  StudyNowRow,
} from "../../src/components/refinement/home-cards";
import { LessonPlayer } from "../../src/components/refinement/lesson-player";
import { FirstWinWeekCard } from "../../src/components/first-win/first-win-week-card";
import { OnboardingCard } from "../../src/components/refinement/slice-c-cards";
import { firstWinHomeMode, starterPackById } from "../../src/first-win/first-win-logic";
import { recordFirstWinReturn, todayKey } from "../../src/first-win/first-win-service";
import { HomeRetentionCard } from "../../src/components/retention/retention-cards";
import { NearMilestoneLine } from "../../src/components/retention/honest-milestones";
import {
  ContinueLearningSection,
  HomeStatCards,
  StreakWeekCard,
  SubjectTilesSection,
} from "../../src/components/home-layout-sections";
import {
  continueLearningRows,
  firstName,
  greetingPeriod,
  subjectTiles,
} from "../../src/home/home-layout-logic";
import { loadDailyGoal } from "../../src/refinement/refinement2c-service";
import { clozeFilledText, parseCloze } from "../../src/product/slice7-logic";
import { resumeClaimsHomeHero } from "../../src/retention/slice5-logic";
import { onboardingSurface, type OnboardingState } from "../../src/refinement/refinement2c-logic";
import { advanceOnboarding, loadOnboardingState } from "../../src/refinement/refinement2c-service";
import type { ResumeState } from "../../src/refinement/refinement-logic";
import { loadRefinementData, type RefinementData } from "../../src/refinement/refinement-service";
import { youtubeVideoId } from "../../src/refinement/refinement2c-logic";
import { openLesson } from "../../src/services/content-service";
import { subjectProgress } from "../../src/catalog/auto-track-logic";
import {
  flashcardsSurfaceState,
  nextLessonAfter,
  planHomeHero,
  resumeDuplicatesContinue,
  surfaceWeight,
} from "../../src/ux/ux-logic";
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
import { getContentCounts, loadSubjectNames } from "../../src/services/content-service";
import {
  HOME_FLASHCARD_MAX_LINES,
  homeFlashcardContentHeight,
  pickHomeFlashcardsState,
} from "../../src/services/home-logic";
import { dueFlashcards, getLearningStats } from "../../src/services/learning-service";
import { loadPlanningData } from "../../src/services/planning-service";
import { loadPerformanceData, type PerformanceData } from "../../src/services/performance-service";
import { listProfiles } from "../../src/services/profile-service";
import { applyStoredSettings } from "../../src/services/settings-service";
import { Entrance, FeedbackPulse, usePressMotion } from "../../src/motion";
import { createLoaderGate } from "../../src/store/loader-gate";
import { useUiStore } from "../../src/store/ui-store";
import { useTheme, useTypography } from "../../src/theme-context";

/**
 * Home = ONLY today (UX refinement, docs/UX-REFINEMENT.md).
 * Greeting + streak (once) + gear; ONE hero (exact resume >
 * continue lesson > first-use goal > all-done; never empty) with a
 * single secondary row (Estudar agora / continue); Meta do dia as a
 * compact strip; due flashcards carousel (front only, header or
 * second tap starts review); Questões do dia (1 tap into the
 * session) + Agenda as compact cards; done states as one-line rows.
 * Busca/Foco/Meta-exam/backup live in Estudar › Mais / Progresso.
 * Budget ≤ ~950dp (ux-logic HOME_BUDGET_DP).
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

/** Card text for accessibility labels, without raw image markdown/URLs. */
function spokenCardText(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface DueFlashcardCardProps {
  card: Flashcard;
  subjectName: string | null;
  index: number;
  total: number;
  width: number;
  height: number;
  flipped: boolean;
  onPressCard: (card: Flashcard) => void;
}

/**
 * One due flashcard in the Home carousel. Front only until tapped;
 * the tap flips it locally to reveal the back, and tapping again
 * (the white "open review" pill) opens the full review in Praticar.
 * Nothing is graded here.
 */
const DueFlashcardCard = memo(function DueFlashcardCard({
  card,
  subjectName,
  index,
  total,
  width,
  height,
  flipped,
  onPressCard,
}: DueFlashcardCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const area = theme.areas.practice;
  // Explicit adaptive height (parent sizes the carousel to the
  // longest due card): a percentage/flex chain rendered a giant
  // empty card, then a fixed 208dp clipped front+back stacked
  // together (Gabriel's 2026-12-22 screenshots).
  const cardHeight = height;
  const styles = StyleSheet.create({
    // Extra height so the pile peeking below the card is not
    // clipped by the carousel row.
    pressable: { width, height: cardHeight + 22 },
    surface: { width, height: cardHeight },
    stackEdge: {
      position: "absolute",
      top: 0,
      left: 0,
      width,
      height: cardHeight,
      borderRadius: theme.shape.card,
      backgroundColor: area.container,
    },
    content: {
      height: cardHeight,
      padding: theme.spacing.lg,
      gap: theme.spacing.sm,
    },
    deckLabel: {
      flex: 1,
      minWidth: 0,
      color: area.onContainerMuted,
      fontSize: typography.label,
      fontWeight: "700",
    },
    topRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: theme.spacing.md,
    },
    badge: {
      minHeight: 36,
      justifyContent: "center",
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.badgeSurface,
      borderWidth: theme.effects.glassBorderWidth,
      borderColor: area.glassBorder,
    },
    badgeText: {
      color: theme.colors.onBadgeSurface,
      fontSize: typography.label,
      fontWeight: "800",
    },
    texts: { flex: 1, justifyContent: "center" },
    front: {
      textAlign: "center",
      color: area.onContainer,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
      fontWeight: "600",
    },
    back: {
      textAlign: "center",
      color: area.onContainer,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
      fontWeight: "600",
    },
    hintRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
    hint: {
      flexShrink: 1,
      color: area.onContainerMuted,
      fontSize: typography.label,
      fontWeight: "700",
    },
    openPill: {
      alignSelf: "flex-start",
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.xs,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.ctaSurface,
    },
    openPillText: {
      flexShrink: 1,
      color: theme.colors.onCtaSurface,
      fontSize: typography.body,
      fontWeight: "800",
    },
  });
  const badgeLabel = [index + 1, total].join(" / ");
  const frontDisplay = flipped
    ? clozeFilledText(card.front)
    : (parseCloze(card.front)?.blankedText ?? card.front);
  const deckLabel = subjectName?.trim() ? subjectName.trim() : t("declutter.flashcardsToday");
  const accessibilityLabel = flipped
    ? [
        deckLabel,
        spokenCardText(frontDisplay),
        spokenCardText(card.back),
        t("declutter.flashcardOpenReview"),
      ]
        .filter(Boolean)
        .join(". ")
    : [deckLabel, spokenCardText(frontDisplay), t("declutter.flashcardExpand")]
        .filter(Boolean)
        .join(". ");
  return (
    <Pressable
      {...press.handlers}
      style={styles.pressable}
      onPress={() => onPressCard(card)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ expanded: flipped }}
    >
      <Animated.View style={press.style}>
        {/* Real pile: the next cards peek below this one, scaled,
            offset and counter-rotated (Gabriel, 2026-12-22).
            Decorative only — hidden from TalkBack, front text of
            the real next card is its own carousel item. */}
        {index < total - 2 ? (
          <View
            style={[
              styles.stackEdge,
              {
                opacity: 0.38,
                transform: [{ translateY: 20 }, { scale: 0.94 }, { rotate: "2.4deg" }],
              },
            ]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        {index < total - 1 ? (
          <View
            style={[
              styles.stackEdge,
              {
                opacity: 0.58,
                transform: [{ translateY: 11 }, { scale: 0.97 }, { rotate: "-1.6deg" }],
              },
            ]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        <GradientSurface area={area} decorativeIcon="cards-outline" style={styles.surface}>
          <View style={styles.content}>
            <View style={styles.topRow}>
              <GlassIconTile area={area} icon="cards-outline" size={44} iconSize={24} />
              {/* Truncated visually at 2 lines; the full label is
                  in the card's accessibilityLabel above and here. */}
              <Text style={styles.deckLabel} numberOfLines={2} accessibilityLabel={deckLabel}>
                {deckLabel}
              </Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{badgeLabel}</Text>
              </View>
            </View>
            {/* Front OR back only — never both stacked/overlapping. */}
            <View style={styles.texts}>
              {flipped ? (
                <RichText
                  text={card.back}
                  style={styles.back}
                  numberOfLines={HOME_FLASHCARD_MAX_LINES}
                />
              ) : (
                <RichText
                  text={frontDisplay}
                  style={styles.front}
                  numberOfLines={HOME_FLASHCARD_MAX_LINES}
                />
              )}
            </View>
            {flipped ? (
              <View style={styles.openPill}>
                <Text style={styles.openPillText}>{t("declutter.flashcardOpenReview")}</Text>
                <Icon name="chevron-right" size={22} color={theme.colors.onCtaSurface} />
              </View>
            ) : (
              <View style={styles.hintRow}>
                <Icon name="gesture-tap" size={20} color={area.onContainerMuted} />
                <Text style={styles.hint}>{t("declutter.flashcardExpand")}</Text>
              </View>
            )}
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
});

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const { width: windowWidth, fontScale: osFontScale } = useWindowDimensions();
  const [loaded, setLoaded] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<number | null>(null);
  const [learning, setLearning] = useState<LearningSummary | null>(null);
  const [dueCards, setDueCards] = useState<Flashcard[]>([]);
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [agenda, setAgenda] = useState<AgendaToday | null>(null);
  const [performance, setPerformance] = useState<PerformanceData | null>(null);
  const [continueEntry, setContinueEntry] = useState<ContinueWatching | null>(null);
  const [autoStatus, setAutoStatus] = useState<AutoTrackStatus | null>(null);
  const [assembling, setAssembling] = useState(isAssembling());
  const [expandedCardIndex, setExpandedCardIndex] = useState<number | null>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);
  // R2.9 guided first opening (skippable/resumable, never a wall).
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [refinement, setRefinement] = useState<RefinementData | null>(null);
  const [playerLesson, setPlayerLesson] = useState<Lesson | null>(null);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(25);
  const carouselRef = useRef<ScrollViewInstance>(null);
  // Perf: the print fold (hero + Para hoje + Sequência) mounts
  // first; everything below it (stat cards, tiles, flashcard
  // carousel with RichText, retention) mounts after the first
  // interactions settle, so tab arrival never pays for off-screen
  // gradient/blur surfaces. Once mounted it stays mounted.
  const [belowFoldReady, setBelowFoldReady] = useState(false);
  useEffect(() => {
    if (!loaded || belowFoldReady) return;
    const timer = setTimeout(() => setBelowFoldReady(true), 300);
    return () => clearTimeout(timer);
  }, [loaded, belowFoldReady]);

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
          dueResult,
          planningResult,
          performanceResult,
          continueResult,
          autoResult,
          refinementResult,
          subjectNamesResult,
          dailyGoalResult,
        ] = await Promise.allSettled([
          listProfiles(),
          getContentCounts(),
          getLearningStats(),
          dueFlashcards(10),
          loadPlanningData(),
          loadPerformanceData(),
          loadContinueWatching(),
          loadAutoTrackStatus(locale),
          loadRefinementData(),
          loadSubjectNames(),
          loadDailyGoal(),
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
        if (dueResult.status === "fulfilled") setDueCards(dueResult.value);
        if (subjectNamesResult.status === "fulfilled") setSubjectNames(subjectNamesResult.value);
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
        if (dailyGoalResult.status === "fulfilled")
          setDailyGoalMinutes(dailyGoalResult.value.minutes);
        setAssembling(isAssembling());
        // Expanded card never stays open across visits.
        setExpandedCardIndex(null);
        setCarouselIndex(0);
        carouselRef.current?.scrollTo({ x: 0, animated: false });
        // Progressive assembly resumes automatically on Home mount, in
        // the background; refresh what it may have added when it lands.
        resumeAutoTrackAssembly(locale)
          .then(async (result) => {
            if (isStale() || result.assembledModules === 0) return;
            const [nextContinue, nextStatus, nextCounts, nextLearning, nextDue] =
              await Promise.allSettled([
                loadContinueWatching(),
                loadAutoTrackStatus(locale),
                getContentCounts(),
                getLearningStats(),
                dueFlashcards(10),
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
            if (nextDue.status === "fulfilled") setDueCards(nextDue.value);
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

  const dueCount = learning ? learning.due : dueCards.length;
  const flashcardsState = pickHomeFlashcardsState({
    dueCount,
    totalFlashcards: learning ? learning.total : dueCards.length,
    reviewsTotal: learning ? learning.reviewsTotal : 0,
  });
  // Due count says cards exist but the queue fetch came back empty
  // (race/failure): invite opening the review instead of an empty row.
  const showCarousel = flashcardsState === "due" && dueCards.length > 0;

  // 1-tap budgets: header/second tap starts the review session;
  // Questões do dia starts the daily session. No hub in between.
  const openFlashcards = () =>
    router.navigate({ pathname: "/practice", params: { section: "flashcards", start: "1" } });
  const openFlashcardsSection = () =>
    router.navigate({ pathname: "/practice", params: { section: "flashcards" } });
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

  // Carousel is the preview; tapping expands the card to the
  // center of the screen like a real card (Gabriel, 2026-12-22).
  const onFlashcardPress = useCallback(
    (card: Flashcard) => {
      const index = dueCards.findIndex((entry) => entry.id === card.id);
      setExpandedCardIndex(index >= 0 ? index : 0);
    },
    [dueCards],
  );

  // Carousel geometry: card peeks the next one at the screen edge.
  const cardGap = theme.spacing.md;
  const cardWidth = Math.max(240, Math.round(windowWidth * 0.78));
  // Uniform carousel height = longest due card (front or back), so
  // flipping never resizes and no card clips its text.
  const carouselCardHeight = useMemo(
    () =>
      dueCards.reduce(
        (max, card) =>
          Math.max(
            max,
            homeFlashcardContentHeight({
              front: card.front,
              back: card.back,
              cardWidth,
              stemSize: typography.questionStem,
              alternativeSize: typography.questionAlternative,
              lineHeightMultiplier: typography.readingLineHeightMultiplier,
              osFontScale,
            }),
          ),
        0,
      ),
    [dueCards, cardWidth, typography, osFontScale],
  );
  // Render at most six preview cards; the expanded review still
  // receives the full due queue.
  const visibleDueCards = useMemo(() => dueCards.slice(0, 6), [dueCards]);
  const onCarouselScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / (cardWidth + cardGap));
    const clamped = Math.min(Math.max(next, 0), Math.max(visibleDueCards.length - 1, 0));
    if (clamped !== carouselIndex) setCarouselIndex(clamped);
  };

  const continueRows = useMemo(
    () =>
      refinement
        ? continueLearningRows(refinement.subjects, refinement.topics, refinement.lessons)
        : [],
    [refinement],
  );
  const tileRows = useMemo(
    () =>
      refinement ? subjectTiles(refinement.subjects, refinement.topics, refinement.lessons) : [],
    [refinement],
  );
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

  const styles = StyleSheet.create({
    // Print fold rhythm: hero -> "Para hoje" 22dp, rows 13dp.
    sections: { gap: 22 },
    belowFold: { gap: theme.spacing.lg, marginTop: theme.spacing.sm },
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
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    achievementRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
    achievementTexts: { flex: 1, gap: 2 },
    achievementTitle: {
      color: theme.areas.ai.onContainer,
      fontSize: typography.heading,
      fontWeight: "800",
    },
    achievementBody: {
      color: theme.areas.ai.onContainerMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
    flashcardsSection: { gap: theme.spacing.sm },
    carousel: { marginHorizontal: -theme.spacing.md },
    carouselContent: {
      paddingHorizontal: theme.spacing.md,
      gap: cardGap,
      alignItems: "flex-start",
    },
    dots: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: theme.spacing.xs,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.surfaceVariant,
    },
    dotActive: { width: 24, backgroundColor: theme.colors.primary },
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
            icon="play"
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
                icon="trophy-outline"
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
                  <FeatureCard
                    variant="row"
                    area={theme.areas.ai}
                    icon="cards"
                    title={t("declutter.flashcardsDueTitle")}
                    subtitle={
                      dueCount > 0
                        ? t("declutter.flashcardsDueRow", { count: dueCount })
                        : t("declutter.flashcardsNoneDue")
                    }
                    onPress={dueCount > 0 ? openFlashcards : openFlashcardsSection}
                  />
                  {nextSubjectRow ? (
                    <FeatureCard
                      variant="row"
                      area={theme.areas.study}
                      icon="book-open"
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

            {/* Below the print fold: real extra content, mounted
                after first interactions settle (perf). */}
            {belowFoldReady ? (
              <View style={styles.belowFold}>
                {firstWinMode === "week" ? <FirstWinWeekCard variant="home" /> : null}

                {/* One secondary row: Estudar agora, or the continue
                lesson when exact resume owns the hero. */}
                {onboardingView === "goal" ||
                firstWinMode === "session1" ? null : heroPlan.secondary === "studyNow" ? (
                  <StudyNowRow
                    data={refinement}
                    onPress={() =>
                      router.navigate({ pathname: "/study", params: { section: "now" } })
                    }
                  />
                ) : heroPlan.secondary === "continue" && continueEntry ? (
                  <HeroSecondaryRow
                    icon="play"
                    title={t("declutter.continueWatching")}
                    subtitle={[continueEntry.subject.name, continueEntry.lesson.title]
                      .filter(Boolean)
                      .join(" · ")}
                    onPress={openContinueLesson}
                  />
                ) : null}

                {/* Theory slice 4: honest near milestone under the hero
                (hidden when far/complete; never during first win). */}
                {refinement?.nearMilestone &&
                featuredState !== "continue" &&
                onboardingView !== "goal" &&
                firstWinMode !== "session1" ? (
                  <NearMilestoneLine milestone={refinement.nearMilestone} />
                ) : null}

                {/* Reference layout: stat cards, continue rows and
                subject tiles from real records. Suppressed during
                Primeira vitória session 1 (one hero only) and goal
                choice; flashcards below stay featured. */}
                {performance && onboardingView !== "goal" && firstWinMode !== "session1" ? (
                  <HomeStatCards
                    weekly={performance.retentionSummary.weekly}
                    weekMinutes={performance.weekMinutes}
                    weekGoalMinutes={
                      dailyGoalMinutes * performance.retentionSummary.weekly.targetDays
                    }
                    onOpenProgress={() =>
                      router.navigate({ pathname: "/progress", params: { section: "performance" } })
                    }
                  />
                ) : null}
                {refinement && onboardingView !== "goal" && firstWinMode !== "session1" ? (
                  <>
                    <ContinueLearningSection
                      rows={continueRows}
                      onOpenSubject={(subjectId) =>
                        router.navigate({
                          pathname: "/study",
                          params: { section: undefined, subjectId, lessonId: undefined },
                        })
                      }
                      onSeeAll={() =>
                        router.navigate({ pathname: "/study", params: { section: "subjects" } })
                      }
                    />
                    <SubjectTilesSection
                      rows={tileRows}
                      onOpenSubject={(subjectId) =>
                        router.navigate({
                          pathname: "/study",
                          params: { section: undefined, subjectId, lessonId: undefined },
                        })
                      }
                      onSeeAll={() =>
                        router.navigate({ pathname: "/study", params: { section: "subjects" } })
                      }
                    />
                  </>
                ) : null}

                {autoStatus && !autoStatus.progress.complete ? (
                  <Notice
                    tone="primary"
                    icon="progress-clock"
                    text={[
                      t("autoTrack.preparingModules", {
                        done: autoStatus.progress.watchableModules,
                        total: autoStatus.progress.totalModules,
                      }),
                      assembling ? t("catalog.statusPreparing") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                ) : null}

                {performance && performance.newlyUnlocked.length > 0 ? (
                  <FeedbackPulse signal="correct" signalKey={performance.newlyUnlocked.join(",")}>
                    <DoneRow
                      icon="medal-outline"
                      title={
                        performance.newlyUnlocked.length === 1
                          ? t("performance.achievementUnlocked")
                          : t("performance.achievementsUnlockedMany", {
                              count: performance.newlyUnlocked.length,
                            })
                      }
                      meta={t("performance.achievementsBody")}
                      onPress={() =>
                        router.navigate({
                          pathname: "/progress",
                          params: { section: "performance" },
                        })
                      }
                    />
                  </FeedbackPulse>
                ) : null}

                <View style={styles.flashcardsSection}>
                  <SectionHeader
                    title={t("declutter.flashcardsToday")}
                    icon="cards-outline"
                    area={theme.areas.practice}
                    subtitle={
                      flashcardsState === "due"
                        ? t("declutter.flashcardsDueCount", { count: dueCount })
                        : undefined
                    }
                    actionLabel={t("declutter.flashcardOpenReview")}
                    onAction={flashcardsState === "due" ? openFlashcards : openFlashcardsSection}
                  />
                  {showCarousel ? (
                    <>
                      <ScrollView
                        ref={carouselRef}
                        horizontal
                        style={styles.carousel}
                        contentContainerStyle={styles.carouselContent}
                        showsHorizontalScrollIndicator={false}
                        snapToInterval={cardWidth + cardGap}
                        decelerationRate={0.99}
                        onMomentumScrollEnd={onCarouselScroll}
                        accessibilityLabel={t("declutter.flashcardsDueCount", { count: dueCount })}
                      >
                        {visibleDueCards.map((card, index) => (
                          <DueFlashcardCard
                            key={card.id}
                            card={card}
                            subjectName={subjectNames[card.subjectId] ?? null}
                            index={index}
                            total={dueCount}
                            width={cardWidth}
                            height={carouselCardHeight}
                            flipped={false}
                            onPressCard={onFlashcardPress}
                          />
                        ))}
                      </ScrollView>
                      {visibleDueCards.length > 1 ? (
                        <View
                          style={styles.dots}
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                        >
                          {visibleDueCards.map((card, index) => (
                            <View
                              key={card.id}
                              style={[
                                styles.dot,
                                index === carouselIndex ? styles.dotActive : null,
                              ]}
                            />
                          ))}
                        </View>
                      ) : null}
                    </>
                  ) : surfaceWeight(flashcardsSurfaceState(flashcardsState)) === "row" ? (
                    <DoneRow
                      icon="check-circle"
                      title={t("declutter.flashcardsAllDone")}
                      meta={t("declutter.flashcardsAllDoneBody")}
                      onPress={openFlashcardsSection}
                    />
                  ) : (
                    <FeatureCard
                      variant="compact"
                      area={theme.areas.practice}
                      icon="cards-outline"
                      title={t("declutter.flashcardsFirst")}
                      subtitle={t("declutter.goalFirstFlashcards")}
                      meta={t("declutter.flashcardOpenReview")}
                      onPress={openFlashcardsSection}
                    />
                  )}
                </View>

                {firstWinMode === "session1" || !nextSubjectRow ? null : (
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
                {/* Settings lives below the fold now: the print header
                carries no gear, but the route stays one tap away. */}
                <FeatureCard
                  variant="row"
                  area={theme.areas.settings}
                  icon="cog-outline"
                  title={t("declutter.settingsRow")}
                  subtitle={t("declutter.settingsRowSubtitle")}
                  onPress={() => router.push("/settings")}
                />
                {/* Retention/micro-sessions after today's primary
                surfaces: weekly+presence already headline the
                greeting/meta strip, and this card pushed due
                flashcards ~500dp down (visual audit). */}
                {performance && firstWinMode !== "session1" ? (
                  <HomeRetentionCard
                    performance={performance}
                    onOpenSession={(kind) =>
                      router.navigate({
                        pathname: "/practice",
                        params: { section: "micro", kind },
                      })
                    }
                  />
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </View>
      <ExpandedFlashcard
        visible={expandedCardIndex !== null}
        cards={dueCards}
        initialIndex={expandedCardIndex ?? 0}
        subjectName={(card) => subjectNames[card.subjectId] ?? t("declutter.flashcardsToday")}
        onClose={() => setExpandedCardIndex(null)}
        onPositionChange={(index) => {
          setCarouselIndex(index);
          carouselRef.current?.scrollTo({
            x: index * (cardWidth + cardGap),
            animated: false,
          });
        }}
        primaryAction={{
          label: t("declutter.flashcardOpenReview"),
          onPress: () => {
            setExpandedCardIndex(null);
            openFlashcards();
          },
        }}
      />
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
