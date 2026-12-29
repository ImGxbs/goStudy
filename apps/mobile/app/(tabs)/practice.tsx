import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "../../src/components/app-text";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";

import { AppButton } from "../../src/components/app-button";
import { NextModuleSuggestion } from "../../src/components/catalog/suggestion-card";
import { Card } from "../../src/components/card";
import { EmptyState } from "../../src/components/empty-state";
import { FeatureCard } from "../../src/components/feature-card";
import { CardRow, useSectionParam } from "../../src/components/hub";
import { ExamsSection } from "../../src/components/learning/exams-section";
import { FlashcardsSection } from "../../src/components/learning/flashcards-section";
import { QuestionBank } from "../../src/components/learning/question-bank";
import { Notice, useLearningStyles } from "../../src/components/learning/shared";
import { HubSkeleton } from "../../src/components/skeleton";
import {
  ContentArrival,
  ContentArrivalStack,
  useContentArrivalSignal,
} from "../../src/components/content-arrival";
import { StatTile, StatTileGrid } from "../../src/components/stat-tile";
import { ProgressBar } from "../../src/components/progress-bar";
import { QuestionDiscoverySection } from "../../src/components/discovery/discovery-sections";
import { PracticeModes } from "../../src/components/practice/practice-modes";
import { ErrorNotebookSection } from "../../src/components/refinement/error-notebook";
import { EnemMockSection } from "../../src/components/refinement/enem-mock";
import { EssaySection } from "../../src/components/refinement/essay-section";
import { PhotoSection } from "../../src/components/refinement/photo-section";
import { RetentionSessionSection } from "../../src/components/retention/retention-cards";
import { CalendarSection, LeiSecaSection } from "../../src/components/content/slice6-cards";
import {
  ConcursosSection,
  ExamplesSection,
  ManipulativesSection,
  MaterialSection,
  PacksSection,
  RegionSection,
} from "../../src/components/bigbets/slice9-cards";
import {
  AnkiSection,
  ListenSection,
  MindMapSection,
  SchoolSection,
} from "../../src/components/product/slice7-cards";
import {
  RETENTION_SESSION_KINDS,
  type RetentionSessionKind,
} from "../../src/retention/slice5-logic";
import { Screen } from "../../src/components/screen";
import { SectionGroup, SectionHeader } from "../../src/components/section-header";
import { loadPracticeData, type PracticeData } from "../../src/services/learning-service";
import {
  createLoaderGate,
  getLoaderSnapshot,
  setLoaderSnapshot,
} from "../../src/store/loader-gate";
import { useUiStore } from "../../src/store/ui-store";
import { useTheme } from "../../src/theme-context";

/** Hub section ids — Home shortcuts deep-link with these exact values. */
const RESUME_PARAM = "1";
const PRACTICE_SECTIONS = [
  "daily",
  "fixation",
  "knowledge",
  "tools",
  "flashcards",
  "bank",
  "exams",
  "discover",
  "stats",
  "errors",
  "resume",
  "essay",
  "photo",
  "enem",
  "micro",
  "calendar",
  "leiseca",
  // Slice 7 product: listening queue, school mode, Anki/cloze, mind map.
  "listen",
  "school",
  "anki",
  "mindmap",
  // Slice 9 big bets.
  "material",
  "concursos",
  "examples",
  "packs",
  "manipulatives",
  "region",
] as const;

/** Deep-section header titles (Direction A): title = section. */
const PRACTICE_SECTION_TITLES: Record<(typeof PRACTICE_SECTIONS)[number], string> = {
  daily: "practice.modes.dailyTitle",
  fixation: "practice.modes.fixationTitle",
  knowledge: "knowledgeWeb.practice",
  tools: "practice.modes.toolsTitle",
  flashcards: "practice.flashcardsTitle",
  bank: "practice.bankTitle",
  exams: "practice.examsTitle",
  discover: "discovery.questionsTitle",
  stats: "practice.statsTitle",
  errors: "refinement.errorsTitle",
  resume: "practice.title",
  essay: "aiTools.essayTitle",
  photo: "aiTools.photoTitle",
  enem: "refinement2b.enemTitle",
  micro: "practice.title",
  calendar: "content.calendarTitle",
  leiseca: "content.leiSecaTitle",
  listen: "slice7.toolsListen",
  school: "slice7.toolsSchool",
  anki: "slice7.toolsAnki",
  mindmap: "slice7.toolsMindMap",
  material: "slice9.toolsMaterial",
  concursos: "slice9.toolsConcursos",
  examples: "slice9.toolsExamples",
  packs: "slice9.toolsPacks",
  manipulatives: "slice9.toolsManipulatives",
  region: "slice9.toolsRegion",
};

/**
 * Practice tab (Stage 5): learning system scoped to the active
 * profile — question bank with solving/correction, mock exams with
 * timer, flashcards with SM-2 spaced repetition, and stats. Fully
 * offline; data persists in SQLite and exports in .studyprofile.
 * Reloads on focus so profile switches show immediately.
 *
 * Five modes (Gabriel, 2026-12-22): the tab home is Questões do dia
 * (hero) + Fixação / Revisar conteúdos / Desafie-se / Simulado, the
 * app drawing every session automatically. The previous tools
 * (flashcards, bank, exams, discovery, AI, stats) stay reachable
 * behind the Ferramentas card (`section=tools`); Home deep-links to
 * the individual tool sections keep working unchanged.
 */
export default function PracticeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const { section, open, close } = useSectionParam(PRACTICE_SECTIONS);
  const moduleParams = useLocalSearchParams<{
    moduleSubjectId?: string;
    moduleTopicId?: string;
    questionId?: string;
    /** Etiquetas A+: bank pre-filtered to this tag. */
    tagId?: string;
    /** Buscar C+: flashcard to open directly. */
    cardId?: string;
    keyword?: string;
    resume?: string;
    start?: string;
    /** Progresso A+C: fresh-session nonce so a hero tap always
     * starts a new session, even if this tab kept the old one. */
    nonce?: string;
    count?: string;
    kind?: string;
  }>();
  // Buscar C+: cardId is one-shot — clear it after Flashcards
  // focuses the card (child effects run first), so returning to
  // Flashcards later does not refocus the same card.
  useEffect(() => {
    if (section === "flashcards" && moduleParams.cardId) {
      router.setParams({ cardId: undefined });
    }
  }, [section, moduleParams.cardId, router]);
  // Etiquetas A+: tagId is one-shot too — clear after the bank
  // applies the filter, so returning to the bank keeps the
  // preserved filters instead of re-forcing the tag.
  useEffect(() => {
    if (section === "bank" && moduleParams.tagId) {
      router.setParams({ tagId: undefined });
    }
  }, [section, moduleParams.tagId, router]);
  // M8-lite: cached snapshot first (per profile), versioned loads —
  // only the latest refresh for the current profile may land.
  const [data, setData] = useState<PracticeData | null>(() =>
    getLoaderSnapshot<PracticeData>("practice-data"),
  );
  const [loaded, setLoaded] = useState(false);
  // Pilot C4: only sections skeleton; the cold hub paints real
  // cards and never fades. Warm snapshot = no skeleton, no fade.
  const arrival = useContentArrivalSignal(!data && !loaded && section !== null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [runFailed, setRunFailed] = useState(false);
  const loaderGate = useRef(createLoaderGate()).current;

  const refresh = useCallback(async () => {
    const token = loaderGate.begin();
    try {
      const next = await loadPracticeData();
      if (!loaderGate.isCurrent(token)) return;
      if (next) setLoaderSnapshot("practice-data", next);
      setData(next);
      setLoadFailed(false);
      setLoaded(true);
    } catch (error) {
      if (loaderGate.isCurrent(token)) {
        setLoadFailed(true);
        setLoaded(true);
      }
      throw error;
    }
  }, [loaderGate]);

  useFocusEffect(
    useCallback(() => {
      // Inline Notice + retry below, never a native Alert.
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  /** Run a mutation, refresh, and report success to the caller. */
  const run = useCallback(
    async (work: () => Promise<void>): Promise<boolean> => {
      try {
        await work();
        await refresh();
        setRunFailed(false);
        return true;
      } catch {
        setRunFailed(true);
        return false;
      }
    },
    [refresh],
  );

  const onChanged = useCallback(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  if (loaded && !data) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={t("practice.title")}
        subtitle={t("practice.body")}
      >
        <ContentArrival signal={arrival}>
          {loadFailed ? (
            <EmptyState
              icon="alert-circle-outline"
              title={t("practice.errorGeneric")}
              body={t("practice.noProfileBody")}
              actionLabel={t("practice.modes.retry")}
              onAction={() => refresh().catch(() => undefined)}
            />
          ) : (
            <EmptyState
              icon="account-plus"
              title={t("practice.noProfileTitle")}
              body={t("practice.noProfileBody")}
              actionLabel={t("practice.createProfile")}
              onAction={() => router.push("/profiles")}
            />
          )}
        </ContentArrival>
      </Screen>
    );
  }
  if (!data) {
    // Cold hub paints instantly: mode cards need neither the
    // 13-table PracticeData load nor seed decode. Sections that
    // render real local data still skeleton until it lands.
    if (section === null) {
      return (
        <Screen
          transitionKey={section ?? "hub"}
          title={t("practice.title")}
          subtitle={t("practice.body")}
        >
          <PracticeModes
            data={null}
            onChanged={onChanged}
            onOpenTools={() => open("tools")}
            onGoStudy={() =>
              router.navigate({ pathname: "/study", params: { section: "catalog" } })
            }
          />
        </Screen>
      );
    }
    return (
      <Screen
        transitionKey={section}
        title={t(PRACTICE_SECTION_TITLES[section])}
        backAction={{ label: t("hub.backToHub"), onPress: close }}
      >
        <HubSkeleton />
      </Screen>
    );
  }

  const { stats } = data;
  const hasActivity = stats.questions > 0 || stats.flashcards > 0 || stats.attempts.answered > 0;
  const accuracyLabel =
    stats.attempts.accuracy !== null
      ? formatPercent(stats.attempts.accuracy, locale)
      : t("practice.statsAccuracyNone");
  const examsLabel =
    stats.examsFinished > 0
      ? t("practice.statsExamsValue", {
          finished: stats.examsFinished,
          score:
            stats.averageExamScore !== null
              ? formatPercent(stats.averageExamScore, locale)
              : t("practice.statsExamsNone"),
        })
      : t("practice.statsExamsNone");
  const bankValueLabel = t("practice.statsBankValue", {
    questions: stats.questions,
    flashcards: stats.flashcards,
    newCards: stats.newFlashcards,
  });
  const dueLabel = `${t("practice.statsDue")}: ${stats.dueFlashcards}`;
  const examsStatLabel = `${t("practice.statsExams")}: ${examsLabel}`;
  const answeredLabel = `${t("practice.statsAnswered")}: ${stats.attempts.answered}`;
  const accuracyStatLabel = `${t("practice.statsAccuracy")}: ${accuracyLabel}`;
  const reviewsLabel = `${t("practice.statsReviewsToday")}: ${stats.reviewsToday}`;
  const bankStatLabel = `${t("practice.statsBank")}: ${bankValueLabel}`;

  if (section !== null) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={t(PRACTICE_SECTION_TITLES[section])}
        backAction={{ label: t("hub.backToHub"), onPress: close }}
        // Long-list sections own scrolling through FlashList
        // (virtualized rows); every other section keeps the shell
        // ScrollView. Title/margins/island stay identical via the
        // list chrome Screen hands over.
        scrollMode={section === "bank" || section === "flashcards" ? "child" : "screen"}
      >
        <View
          style={[
            styles.sectionStack,
            section === "bank" || section === "flashcards" ? { flex: 1 } : null,
          ]}
        >
          {loadFailed || runFailed ? (
            <Notice
              tone="error"
              icon="alert-circle-outline"
              text={t("practice.errorGeneric")}
              actionLabel={t("practice.modes.retry")}
              onAction={() => refresh().catch(() => undefined)}
            />
          ) : null}
          <ContentArrivalStack
            signal={arrival}
            gap={24}
            style={section === "bank" || section === "flashcards" ? { flex: 1 } : undefined}
          >
            {section === "tools" ? (
              <View style={styles.sectionStack}>
                <NextModuleSuggestion
                  subjects={data.subjects}
                  topics={data.topics}
                  variant="practice"
                  onOpenSection={(next, extra) => open(next, extra)}
                />
                {/* Ferramentas grouped (UX refinement): Revisar / Criar /
                  Simular / Ver, compact neutral cards — the vivid
                  gradient belongs to the 5 modes hub. */}
                <SectionGroup
                  title={t("ux.toolsReview")}
                  icon="book-refresh-outline"
                  area={theme.areas.practice}
                >
                  <View style={styles.sections}>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="cards"
                        testID="tools-flashcards"
                        title={t("practice.flashcardsTitle")}
                        subtitle={
                          stats.dueFlashcards > 0
                            ? t("practice.reviewStart", { count: stats.dueFlashcards })
                            : t("practice.reviewNoneDue")
                        }
                        meta={dueLabel}
                        onPress={() => open("flashcards")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.planning}
                        icon="book-refresh-outline"
                        title={t("refinement.errorsTitle")}
                        subtitle={t("refinement.toolsErrorsMeta")}
                        onPress={() => open("errors")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="volume-high"
                        title={t("slice7.toolsListen")}
                        subtitle={t("slice7.toolsListenSub")}
                        onPress={() => open("listen")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.planning}
                        icon="school-outline"
                        title={t("slice7.toolsSchool")}
                        subtitle={t("slice7.toolsSchoolSub")}
                        onPress={() => open("school")}
                      />
                    </CardRow>
                  </View>
                </SectionGroup>
                <SectionGroup title={t("ux.toolsCreate")} icon="creation" area={theme.areas.ai}>
                  <View style={styles.sections}>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.study}
                        icon="help-circle-outline"
                        testID="tools-question-bank"
                        title={t("practice.bankTitle")}
                        subtitle={t("practice.newQuestion")}
                        meta={bankValueLabel}
                        onPress={() => open("bank")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.ai}
                        icon="creation"
                        title={t("ai.entryTitle")}
                        subtitle={t("ai.openGenerator")}
                        onPress={() => router.push("/ai")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.study}
                        icon="cloud-search-outline"
                        title={t("discovery.questionsTitle")}
                        subtitle={t("discovery.questionsSubtitle")}
                        onPress={() => open("discover")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.ai}
                        icon="camera-outline"
                        title={t("aiTools.photoTitle")}
                        subtitle={t("aiTools.photoSubtitle")}
                        onPress={() => open("photo")}
                      />
                    </CardRow>
                  </View>
                </SectionGroup>
                <SectionGroup
                  title={t("ux.toolsSimulate")}
                  icon="clipboard-text-outline"
                  area={theme.areas.planning}
                >
                  <View style={styles.sections}>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.planning}
                        icon="timer-outline"
                        title={t("practice.examsTitle")}
                        subtitle={t("practice.startExam")}
                        meta={examsStatLabel}
                        onPress={() => open("exams")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="school-outline"
                        title={t("refinement2b.enemTitle")}
                        subtitle={t("refinement2b.enemSubtitle")}
                        onPress={() => open("enem")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.ai}
                        icon="file-document-edit-outline"
                        title={t("aiTools.essayTitle")}
                        subtitle={t("aiTools.essaySubtitle")}
                        onPress={() => open("essay")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.planning}
                        icon="calendar-alert"
                        title={t("content.calendarTitle")}
                        subtitle={t("content.calendarToolsSubtitle")}
                        onPress={() => open("calendar")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.study}
                        icon="scale-balance"
                        title={t("content.leiSecaTitle")}
                        subtitle={t("content.leiSecaToolsSubtitle")}
                        onPress={() => open("leiseca")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="cards-outline"
                        title={t("slice7.toolsAnki")}
                        subtitle={t("slice7.toolsAnkiSub")}
                        onPress={() => open("anki")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.study}
                        icon="sitemap-outline"
                        title={t("slice7.toolsMindMap")}
                        subtitle={t("slice7.toolsMindMapSub")}
                        onPress={() => open("mindmap")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.ai}
                        icon="file-upload-outline"
                        title={t("slice9.toolsMaterial")}
                        subtitle={t("slice9.toolsMaterialSub")}
                        onPress={() => open("material")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.planning}
                        icon="bank-outline"
                        title={t("slice9.toolsConcursos")}
                        subtitle={t("slice9.toolsConcursosSub")}
                        onPress={() => open("concursos")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="stairs"
                        title={t("slice9.toolsExamples")}
                        subtitle={t("slice9.toolsExamplesSub")}
                        onPress={() => open("examples")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.study}
                        icon="package-variant-closed"
                        title={t("slice9.toolsPacks")}
                        subtitle={t("slice9.toolsPacksSub")}
                        onPress={() => open("packs")}
                      />
                    </CardRow>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.practice}
                        icon="chart-bell-curve-cumulative"
                        title={t("slice9.toolsManipulatives")}
                        subtitle={t("slice9.toolsManipulativesSub")}
                        onPress={() => open("manipulatives")}
                      />
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.home}
                        icon="map-marker-outline"
                        title={t("slice9.toolsRegion")}
                        subtitle={t("slice9.toolsRegionSub")}
                        onPress={() => open("region")}
                      />
                    </CardRow>
                  </View>
                </SectionGroup>
                <SectionGroup title={t("ux.toolsSee")} icon="chart-line" area={theme.areas.home}>
                  <View style={styles.sections}>
                    <CardRow>
                      <FeatureCard
                        variant="compact"
                        area={theme.areas.home}
                        icon="chart-line"
                        title={t("practice.statsTitle")}
                        subtitle={answeredLabel}
                        meta={accuracyStatLabel}
                        onPress={() => open("stats")}
                      />
                    </CardRow>
                  </View>
                </SectionGroup>
                <Text style={styles.caption}>{t("ai.entryBody")}</Text>
              </View>
            ) : null}
            {section === "daily" ? (
              <PracticeModes
                key={moduleParams.nonce}
                data={data}
                onChanged={onChanged}
                onOpenTools={() => open("tools")}
                onGoStudy={() =>
                  router.navigate({ pathname: "/study", params: { section: "catalog" } })
                }
                autoStartDaily
              />
            ) : null}
            {section === "fixation" ? (
              <PracticeModes
                key={moduleParams.nonce}
                data={data}
                onChanged={onChanged}
                onOpenTools={() => open("tools")}
                onGoStudy={() =>
                  router.navigate({ pathname: "/study", params: { section: "catalog" } })
                }
                autoStartFixationSubjectId={moduleParams.moduleSubjectId ?? null}
                autoStartFixationTopicId={moduleParams.moduleTopicId ?? null}
                autoStartFixationCount={
                  // Metas A+: remaining-questions count (1–60);
                  // older callers pass "5".
                  moduleParams.count && /^\d+$/.test(moduleParams.count)
                    ? Math.min(60, Math.max(1, Number(moduleParams.count)))
                    : undefined
                }
              />
            ) : null}
            {section === "knowledge" ? (
              <PracticeModes
                data={data}
                onChanged={onChanged}
                onOpenTools={() => open("tools")}
                onGoStudy={() =>
                  router.navigate({ pathname: "/study", params: { section: "knowledge" } })
                }
                autoStartKnowledge={
                  moduleParams.moduleSubjectId
                    ? {
                        subjectId: moduleParams.moduleSubjectId,
                        topicId: moduleParams.moduleTopicId ?? null,
                        keyword: moduleParams.keyword ?? null,
                      }
                    : null
                }
              />
            ) : null}
            {section === "flashcards" ? (
              <FlashcardsSection
                key={moduleParams.nonce}
                data={data}
                run={run}
                onChanged={onChanged}
                autoResume={moduleParams.resume === RESUME_PARAM}
                autoStartReview={moduleParams.start === RESUME_PARAM}
                initialSubjectId={moduleParams.moduleSubjectId ?? null}
                initialCardId={moduleParams.cardId ?? null}
              />
            ) : null}
            {section === "errors" ? <ErrorNotebookSection /> : null}
            {section === "essay" ? <EssaySection /> : null}
            {section === "calendar" ? <CalendarSection /> : null}
            {section === "listen" ? <ListenSection /> : null}
            {section === "school" ? <SchoolSection /> : null}
            {section === "anki" ? <AnkiSection onChanged={onChanged} /> : null}
            {section === "mindmap" ? <MindMapSection /> : null}
            {section === "leiseca" ? <LeiSecaSection /> : null}
            {section === "material" ? <MaterialSection onChanged={onChanged} /> : null}
            {section === "concursos" ? <ConcursosSection onChanged={onChanged} /> : null}
            {section === "examples" ? <ExamplesSection /> : null}
            {section === "packs" ? <PacksSection onChanged={onChanged} /> : null}
            {section === "manipulatives" ? <ManipulativesSection /> : null}
            {section === "region" ? <RegionSection /> : null}
            {section === "enem" ? (
              <EnemMockSection
                data={data}
                onChanged={onChanged}
                onOpenEssay={() => open("essay")}
                autoResume={moduleParams.resume === RESUME_PARAM}
              />
            ) : null}
            {section === "photo" ? <PhotoSection /> : null}
            {section === "resume" ? (
              <PracticeModes
                data={data}
                onChanged={onChanged}
                onOpenTools={() => open("tools")}
                onGoStudy={() =>
                  router.navigate({ pathname: "/study", params: { section: "catalog" } })
                }
                autoResume
              />
            ) : null}
            {section === "micro" ? (
              <RetentionSessionSection
                kind={
                  RETENTION_SESSION_KINDS.includes(moduleParams.kind as RetentionSessionKind)
                    ? (moduleParams.kind as RetentionSessionKind)
                    : "micro5"
                }
                onQuit={close}
                onGoCatalog={() =>
                  router.navigate({ pathname: "/study", params: { section: "catalog" } })
                }
              />
            ) : null}
            {section === "bank" ? (
              <QuestionBank
                data={data}
                run={run}
                onRecorded={onChanged}
                initialSubjectId={moduleParams.moduleSubjectId ?? null}
                initialTopicId={moduleParams.moduleTopicId ?? null}
                initialQuestionId={moduleParams.questionId ?? null}
                initialTagId={moduleParams.tagId ?? null}
              />
            ) : null}
            {section === "exams" ? (
              <ExamsSection data={data} run={run} onChanged={onChanged} />
            ) : null}
            {section === "discover" ? (
              <QuestionDiscoverySection
                subjects={data.subjects}
                topics={data.topics}
                questions={data.questions}
                onSaved={onChanged}
              />
            ) : null}
            {section === "stats" ? (
              <Card>
                <SectionHeader
                  title={t("practice.statsTitle")}
                  icon="chart-line"
                  area={theme.areas.home}
                  subtitle={!hasActivity ? t("practice.statsEmpty") : undefined}
                />
                {/* Big-number tiles, not chips (Direction A diet). */}
                <StatTileGrid>
                  <StatTile
                    value={String(stats.attempts.answered)}
                    label={t("practice.statsAnswered")}
                    icon="check-circle-outline"
                    area={theme.areas.practice}
                    accessibilityLabel={answeredLabel}
                  />
                  <StatTile
                    value={accuracyLabel}
                    label={t("practice.statsAccuracy")}
                    icon="target"
                    area={theme.areas.study}
                    accessibilityLabel={accuracyStatLabel}
                  />
                  <StatTile
                    value={String(stats.dueFlashcards)}
                    label={t("practice.statsDue")}
                    icon="clock-alert-outline"
                    area={theme.areas.planning}
                    accessibilityLabel={dueLabel}
                  />
                  <StatTile
                    value={String(stats.reviewsToday)}
                    label={t("practice.statsReviewsToday")}
                    icon="calendar-check"
                    area={theme.areas.home}
                    accessibilityLabel={reviewsLabel}
                  />
                  <StatTile
                    value={examsLabel}
                    label={t("practice.statsExams")}
                    icon="medal-outline"
                    area={theme.areas.ai}
                    accessibilityLabel={examsStatLabel}
                  />
                  <StatTile
                    value={bankValueLabel}
                    label={t("practice.statsBank")}
                    icon="layers-outline"
                    area={theme.areas.settings}
                    accessibilityLabel={bankStatLabel}
                  />
                </StatTileGrid>
                {stats.attempts.accuracy !== null ? (
                  <ProgressBar
                    value={stats.attempts.accuracy}
                    accessibilityLabel={accuracyStatLabel}
                    color={theme.colors.success}
                  />
                ) : null}
                {!hasActivity ? (
                  <>
                    <AppButton
                      label={t("practice.newQuestion")}
                      icon="help-circle-outline"
                      variant="tonal"
                      onPress={() => open("bank")}
                    />
                    <AppButton
                      label={t("practice.flashcardsTitle")}
                      icon="cards"
                      variant="tonal"
                      onPress={() => open("flashcards")}
                    />
                  </>
                ) : null}
              </Card>
            ) : null}
          </ContentArrivalStack>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      transitionKey={section ?? "hub"}
      title={t("practice.title")}
      subtitle={t("practice.body")}
    >
      <PracticeModes
        data={data}
        onChanged={onChanged}
        onOpenTools={() => open("tools")}
        onGoStudy={() => router.navigate({ pathname: "/study", params: { section: "catalog" } })}
      />
    </Screen>
  );
}
