/**
 * Ferramentas A · Para agora + grade honesta (Gabriel chose A,
 * 2026-12-29), replacing the equal neutral cards inline in
 * practice.tsx:
 *  1. Hero dinâmico pelo momento — due flashcards > due errors >
 *     open mock > Reforço automático, queue behind the headline
 *     in the same order, CTA straight into the named action
 *     (due review / redo today's errors / resume the mock /
 *     Reforço session), never the generic section.
 *  2. Grade tonal 2xN in the groups (Revisar 5 ·
 *     Criar e trazer 6 · Simular e treinar 6 · Organizar e ver
 *     6): one honest line per tool — real data where it exists,
 *     function description where it does not, never both fighting,
 *     never a praised zero. Anti-collision names/icons
 *     (Gráficos e frações, Calendário oficial, Lei seca).
 *  3. First use: hero is the ready start (Reforço, no key),
 *     "Ou traga o seu" starters, the full 23 grouped right below.
 *  4. Fixed bar above the island (focus-owned, pathname
 *     /practice): "23 ferramentas · 4 grupos · nada escondido" +
 *     Buscar (filters the 23 by name, accent-free, here) +
 *     Reforço always one tap away. The orphan explanation at the
 *     end of the old wall is gone — it lives in the hero/bar.
 * Next-module suggestion left the top (it lives in Estudar/
 * Progresso; here the top belongs to the tools). Section ids and
 * deep links unchanged; island/Responder untouched; glass only
 * on the bar.
 */
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, Pressable, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import type { AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import type { SchoolHours } from "../../product/slice7-logic";
import { loadSlice7Settings } from "../../product/slice7-service";
import { daysPhrase, windowLabel } from "../school/school-logic";
import {
  leiSecaArticleShort,
  leiSecaIsFirstUse,
  leiSecaLawOf,
  leiSecaNextUnread,
  leiSecaReadCount,
  type LeiSecaReadingState,
} from "../lei-seca/lei-seca-logic";
import { loadLeiSecaReading } from "../lei-seca/lei-seca-reading-service";
import { LEI_SECA_ARTICLES } from "../../content/slice6-logic";
import {
  loadErrorNotebookSummary,
  type ErrorNotebookSummary,
} from "../../refinement/refinement-service";
import { listEssays, loadEssayDraft } from "../../refinement/ai-tools-service";
import { essayStats } from "../../refinement/ai-tools-logic";
import { essayEvolution, latestCorrectedEssay } from "../refinement/essay-logic";
import type { LearningStats } from "@study-platform/db";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { notifyKeyboardChromeFocus } from "../../ux/keyboard-chrome";
import { Text } from "../app-text";
import { gradeRows } from "../catalog/catalog-home-logic";
import { EmptyState } from "../empty-state";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  filterToolGroups,
  FIRST_USE_STARTERS,
  TOOL_COUNT,
  toolsHero,
  type HeroKind,
  type ToolGroupId,
  type ToolId,
  type ToolsMoment,
} from "./tools-logic";

export interface ToolsSectionProps {
  stats: LearningStats;
  /** Foto de questão B: real count of photo questions in the
   * bank (marker-stamped only); undefined/0 keeps the function
   * line, never a praised zero. */
  photoCount?: number;
  /** Open a practice section; extra carries the direct-action payload. */
  onOpen: (section: string, extra?: Record<string, string | undefined>) => void;
  /** Reforço automático generator (/ai). */
  onOpenReforco: () => void;
  /** Revisão rápida A lives in Estudar (section=review); the
   * tile here is its always-visible entry (Gabriel, 2026-12-29)
   * — the Estudar card stays conditional on real data. */
  onOpenQuickReview: () => void;
  /** Injected in tests; undefined loads the light summary. */
  errorsSummary?: ErrorNotebookSummary | null;
  /** Injected in tests; undefined loads the school-hours config
   * (light settings read) so the Modo escola tile says the real
   * silence state instead of a generic line. */
  schoolHours?: SchoolHours | null;
  /** Injected in tests; undefined loads the light essay state
   * (draft words / last correction) so the Redação tile says
   * the real state instead of a generic line. */
  essaySummary?: EssayHubSummary | null;
  /** Injected in tests; undefined loads the lei-seca reading
   * record so the tile says the real progress/next article. */
  leiSecaReading?: LeiSecaReadingState | null;
}

export interface EssayHubSummary {
  draftWords: number;
  latestTotal: number | null;
  firstTotal: number | null;
  correctedCount: number;
}

const HERO_TEST_ID = "tools-hero";
const BAR_TEST_ID = "tools-bar";
const SEARCH_BAR_TEST_ID = "tools-search-bar";
const SEARCH_FIELD_TEST_ID = "tools-search-field";
const SEARCH_CLEAR_TEST_ID = "tools-search-clear";
const tileTestId = (id: ToolId) =>
  id === "flashcards"
    ? "tools-flashcards"
    : id === "bank"
      ? "tools-question-bank"
      : `tools-tile-${id}`;

const TOOL_ICON: Record<ToolId, IconName> = {
  flashcards: "cards",
  errors: "book-alert-outline",
  quickreview: "flash-outline",
  listen: "volume-high",
  anki: "swap-horizontal",
  reforco: "creation",
  bank: "help-circle-outline",
  discover: "cloud-search-outline",
  photo: "camera-outline",
  material: "file-upload-outline",
  mindmap: "sitemap-outline",
  exams: "timer-outline",
  enem: "clipboard-text-outline",
  essay: "file-document-edit-outline",
  leiseca: "scale-balance",
  concursos: "bank-outline",
  examples: "stairs",
  school: "school-outline",
  calendar: "calendar-month-outline",
  manipulatives: "function-variant",
  packs: "package-variant-closed",
  region: "map-marker-outline",
  stats: "chart-line",
};

/** Practice section per tool (deep links unchanged); reforco
 * is /ai and quickreview is Estudar section=review. */
const TOOL_SECTION: Record<Exclude<ToolId, "reforco" | "quickreview">, string> = {
  flashcards: "flashcards",
  errors: "errors",
  listen: "listen",
  anki: "anki",
  bank: "bank",
  discover: "discover",
  photo: "photo",
  material: "material",
  mindmap: "mindmap",
  exams: "exams",
  enem: "enem",
  essay: "essay",
  leiseca: "leiseca",
  concursos: "concursos",
  examples: "examples",
  school: "school",
  calendar: "calendar",
  manipulatives: "manipulatives",
  packs: "packs",
  region: "region",
  stats: "stats",
};

export function ToolsSection(props: ToolsSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [loadedErrors, setLoadedErrors] = useState<ErrorNotebookSummary | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

  useEffect(() => {
    if (props.errorsSummary !== undefined) return;
    let alive = true;
    void loadErrorNotebookSummary()
      .then((summary) => {
        if (alive) setLoadedErrors(summary);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [props.errorsSummary]);
  const errors = props.errorsSummary !== undefined ? props.errorsSummary : loadedErrors;
  const [loadedSchool, setLoadedSchool] = useState<SchoolHours | null>(null);
  useEffect(() => {
    if (props.schoolHours !== undefined) return;
    let alive = true;
    void loadSlice7Settings()
      .then((settings) => {
        if (alive) setLoadedSchool(settings.schoolHours);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [props.schoolHours]);
  const school = props.schoolHours !== undefined ? props.schoolHours : loadedSchool;
  const [loadedEssay, setLoadedEssay] = useState<EssayHubSummary | null>(null);
  useEffect(() => {
    if (props.essaySummary !== undefined) return;
    let alive = true;
    void Promise.all([listEssays(), loadEssayDraft()])
      .then(([history, draft]) => {
        if (!alive) return;
        const evolution = essayEvolution(history);
        setLoadedEssay({
          draftWords: draft ? essayStats(draft.text).words : 0,
          latestTotal: latestCorrectedEssay(history)?.correction?.total ?? null,
          firstTotal: evolution?.firstTotal ?? null,
          correctedCount: evolution?.count ?? 0,
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [props.essaySummary]);
  const essay = props.essaySummary !== undefined ? props.essaySummary : loadedEssay;
  const [loadedLeiSeca, setLoadedLeiSeca] = useState<LeiSecaReadingState | null>(null);
  useEffect(() => {
    if (props.leiSecaReading !== undefined) return;
    let alive = true;
    void loadLeiSecaReading()
      .then((state) => {
        if (alive) setLoadedLeiSeca(state);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [props.leiSecaReading]);
  const leiSeca = props.leiSecaReading !== undefined ? props.leiSecaReading : loadedLeiSeca;

  const { stats } = props;
  const moment: ToolsMoment = {
    dueFlashcards: stats.dueFlashcards,
    totalFlashcards: stats.flashcards,
    newFlashcards: stats.newFlashcards,
    dueErrors: errors?.due ?? null,
    totalErrors: errors?.total ?? null,
    examsInProgress: stats.examsInProgress,
    examsFinished: stats.examsFinished,
    averageExamScore: stats.averageExamScore,
    savedQuestions: stats.questions,
    answered: stats.attempts.answered,
    accuracy: stats.attempts.accuracy,
    reviewsToday: stats.reviewsToday,
  };
  const hero = toolsHero(moment);

  const toolArea = (id: ToolId): AreaTokens => {
    const areas = theme.areas;
    switch (id) {
      case "flashcards":
      case "anki":
      case "examples":
      case "manipulatives":
        return areas.practice;
      case "errors":
      case "exams":
      case "concursos":
      case "school":
      case "calendar":
        return areas.planning;
      case "reforco":
      case "photo":
      case "material":
      case "essay":
        return areas.ai;
      case "quickreview":
      case "bank":
      case "discover":
      case "mindmap":
      case "leiseca":
      case "packs":
        return areas.study;
      default:
        return areas.home;
    }
  };

  const toolTitle = (id: ToolId): string => {
    switch (id) {
      case "flashcards":
        return t("practice.flashcardsTitle");
      case "errors":
        return t("refinement.errorsTitle");
      case "quickreview":
        return t("declutter.quickReview");
      case "listen":
        return t("slice7.toolsListen");
      case "anki":
        return t("slice7.toolsAnki");
      case "reforco":
        return t("ai.entryTitle");
      case "bank":
        return t("practice.bankTitle");
      case "discover":
        return t("discovery.questionsTitle");
      case "photo":
        return t("aiTools.photoTitle");
      case "material":
        return t("slice9.toolsMaterial");
      case "mindmap":
        return t("slice7.toolsMindMap");
      case "exams":
        return t("practice.examsTitle");
      case "enem":
        return t("refinement2b.enemTitle");
      case "essay":
        return t("aiTools.essayTitle");
      case "leiseca":
        return t("toolsUi.leiSecaTitle");
      case "concursos":
        return t("slice9.toolsConcursos");
      case "examples":
        return t("slice9.toolsExamples");
      case "school":
        return t("slice7.toolsSchool");
      case "calendar":
        return t("toolsUi.calendarTitle");
      case "manipulatives":
        return t("toolsUi.manipulativesTitle");
      case "packs":
        return t("slice9.toolsPacks");
      case "region":
        return t("slice9.toolsRegion");
      case "stats":
        return t("practice.statsTitle");
    }
  };

  /** One honest line: real data where it exists, function where not. */
  const toolBody = (id: ToolId): string => {
    switch (id) {
      case "flashcards":
        if (stats.flashcards === 0) return t("toolsUi.flashcardsNew");
        return stats.dueFlashcards > 0
          ? t("toolsUi.flashcardsDue", { count: stats.dueFlashcards, total: stats.flashcards })
          : t("toolsUi.flashcardsNone", { total: stats.flashcards });
      case "errors":
        if (errors && errors.due > 0) return t("toolsUi.errorsDue", { count: errors.due });
        if (errors && errors.total > 0) return t("toolsUi.errorsTotal", { count: errors.total });
        return t("toolsUi.errorsNone");
      case "quickreview":
        return t("quickReviewUi.subtitle");
      case "listen":
        return t("slice7.toolsListenSub");
      case "anki":
        // Cofre C: the tile says the real vault state.
        if (stats.flashcards === 0) return t("ankiVaultUi.toolsEmpty");
        return stats.dueFlashcards > 0
          ? t("ankiVaultUi.toolsDue", { total: stats.flashcards, due: stats.dueFlashcards })
          : t("ankiVaultUi.toolsInDay", { total: stats.flashcards });
      case "reforco":
        return t("toolsUi.reforcoBody");
      case "bank":
        return stats.questions > 0
          ? t("toolsUi.bankBody", {
              questions: stats.questions,
              answered: stats.attempts.answered,
            })
          : t("toolsUi.bankNone");
      case "discover":
        return t("discovery.questionsSubtitle");
      case "photo":
        return props.photoCount && props.photoCount > 0
          ? t("photoUi.hubCount", { count: props.photoCount })
          : t("aiTools.photoSubtitle");
      case "material":
        return t("slice9.toolsMaterialSub");
      case "mindmap":
        return t("slice7.toolsMindMapSub");
      case "exams":
        if (stats.examsInProgress > 0)
          return t("toolsUi.examsOpen", { count: stats.examsInProgress });
        return stats.examsFinished > 0 && stats.averageExamScore !== null
          ? t("toolsUi.examsDone", {
              count: stats.examsFinished,
              score: formatPercent(stats.averageExamScore, locale),
            })
          : t("toolsUi.examsNone");
      case "enem":
        return t("refinement2b.enemSubtitle");
      case "essay":
        if (essay && essay.draftWords > 0)
          return t("essayUi.hubDraft", { words: essay.draftWords });
        if (essay && essay.latestTotal !== null && essay.correctedCount > 1)
          return t("essayUi.hubEvolution", {
            first: essay.firstTotal ?? essay.latestTotal,
            latest: essay.latestTotal,
          });
        if (essay && essay.latestTotal !== null)
          return t("essayUi.hubLast", { total: essay.latestTotal });
        return t("aiTools.essaySubtitle");
      case "leiseca": {
        // Lei seca B+: the tile says the real reading state.
        if (!leiSeca) return t("leiSecaUi.tileFallback");
        if (leiSecaIsFirstUse(leiSeca)) return t("leiSecaUi.tileFirst");
        const next = leiSecaNextUnread(leiSeca);
        if (!next) return t("leiSecaUi.tileAllRead", { total: LEI_SECA_ARTICLES.length });
        const lawId = leiSecaLawOf(next);
        return t("leiSecaUi.tileState", {
          read: leiSecaReadCount(leiSeca),
          total: LEI_SECA_ARTICLES.length,
          law: t(
            lawId === "constituicao"
              ? "leiSecaUi.lawConstituicao"
              : lawId === "penal"
                ? "leiSecaUi.lawPenal"
                : lawId === "civil"
                  ? "leiSecaUi.lawCivil"
                  : "leiSecaUi.lawLeis",
          ),
          article: leiSecaArticleShort(next),
        });
      }
      case "concursos":
        return t("slice9.toolsConcursosSub");
      case "examples":
        return t("slice9.toolsExamplesSub");
      case "school": {
        if (!school) return t("slice7.toolsSchoolSub");
        if (!school.enabled) return t("schoolUi.hubOff");
        if (school.weekdays.length === 0) return t("schoolUi.hubNoDays");
        const days = daysPhrase(school.weekdays, {
          weekdays: t("schoolUi.daysWeekdays"),
          everyDay: t("schoolUi.daysEveryDay"),
          none: t("schoolUi.daysNone"),
          shortName: (day) =>
            new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
              .format(new Date(Date.UTC(2026, 11, 20 + day)))
              .replace(/\.$/, "")
              .toLowerCase(),
        });
        return t("schoolUi.hubOn", { window: windowLabel(school), days });
      }
      case "calendar":
        return t("content.calendarToolsSubtitle");
      case "manipulatives":
        return t("toolsUi.manipulativesBody");
      case "packs":
        return t("slice9.toolsPacksSub");
      case "region":
        return t("slice9.toolsRegionSub");
      case "stats":
        return stats.attempts.answered > 0 && stats.attempts.accuracy !== null
          ? t("toolsUi.statsBody", {
              answered: stats.attempts.answered,
              accuracy: formatPercent(stats.attempts.accuracy, locale),
            })
          : t("toolsUi.statsNone");
    }
  };

  const openTool = (id: ToolId) => {
    if (id === "reforco") props.onOpenReforco();
    else if (id === "quickreview") props.onOpenQuickReview();
    else props.onOpen(TOOL_SECTION[id]);
  };

  /* Hero ------------------------------------------------------------ */

  const queueLabel = (kind: Exclude<HeroKind, "reforco">): string =>
    kind === "flashcards"
      ? t("toolsUi.queueFlashcards", { count: stats.dueFlashcards })
      : kind === "errors"
        ? t("toolsUi.queueErrors", { count: errors?.due ?? 0 })
        : t("toolsUi.queueExam", { count: stats.examsInProgress });

  const heroCard = (() => {
    const queue =
      hero.queue.length > 0
        ? t("toolsUi.queueAfter", { queue: hero.queue.map(queueLabel).join(" · ") })
        : undefined;
    switch (hero.kind) {
      case "flashcards":
        return (
          <HeroCard
            testID={HERO_TEST_ID}
            area={theme.areas.ai}
            icon="cards"
            eyebrow={t("toolsUi.heroEyebrow")}
            title={t("toolsUi.heroFlashcards", { count: stats.dueFlashcards })}
            subtitle={queue}
            ctaLabel={t("toolsUi.heroFlashcardsCta")}
            onPress={() => props.onOpen("flashcards", { start: "1" })}
          />
        );
      case "errors":
        return (
          <HeroCard
            testID={HERO_TEST_ID}
            area={theme.areas.ai}
            icon={TOOL_ICON.errors}
            eyebrow={t("toolsUi.heroEyebrow")}
            title={t("toolsUi.heroErrors", { count: errors?.due ?? 0 })}
            subtitle={queue}
            ctaLabel={t("toolsUi.heroErrorsCta")}
            onPress={() => props.onOpen("errors", { start: "1" })}
          />
        );
      case "exam":
        return (
          <HeroCard
            testID={HERO_TEST_ID}
            area={theme.areas.ai}
            icon="timer-outline"
            eyebrow={t("toolsUi.heroEyebrow")}
            title={t("toolsUi.heroExam", { count: stats.examsInProgress })}
            subtitle={queue}
            ctaLabel={t("toolsUi.heroExamCta")}
            onPress={() => props.onOpen("exams", { resume: "1" })}
          />
        );
      case "reforco":
        return (
          <HeroCard
            testID={HERO_TEST_ID}
            area={theme.areas.ai}
            icon="creation"
            eyebrow={hero.firstUse ? t("toolsUi.heroEyebrowFirst") : t("toolsUi.heroEyebrow")}
            title={t("toolsUi.heroReforcoTitle")}
            subtitle={
              hero.firstUse ? t("toolsUi.heroReforcoBody") : t("toolsUi.heroReforcoBodyCalm")
            }
            ctaLabel={t("toolsUi.heroReforcoCta")}
            onPress={props.onOpenReforco}
          />
        );
    }
  })();

  /* Search + grade --------------------------------------------------- */

  const searching = searchOpen && query.trim().length > 0;
  const filtered = useMemo(
    () => filterToolGroups(searching ? query : "", (id) => `${toolTitle(id)} ${toolBody(id)}`),
    // toolTitle/toolBody read t + stats + errors only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searching, query, t, stats, errors, school, locale, leiSeca],
  );

  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery("");
    } else {
      setSearchOpen(true);
      // Focus after the field mounts.
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };
  const toggleSearchRef = useRef(toggleSearch);
  toggleSearchRef.current = toggleSearch;
  const openReforcoRef = useRef(props.onOpenReforco);
  openReforcoRef.current = props.onOpenReforco;

  /* Fixed bar above the island ------------------------------------- */

  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/practice",
      hideHeader: false,
      footer: {
        label: t("toolsUi.barReforco"),
        actionLabel: t("toolsUi.barReforco"),
        actionIcon: "creation",
        summaryTitle: t("toolsUi.barTitle", { count: TOOL_COUNT }),
        summarySubtitle: hero.firstUse ? t("toolsUi.barBodyFirst") : t("toolsUi.barBody"),
        busy: false,
        disabled: false,
        testID: BAR_TEST_ID,
        onPress: () => openReforcoRef.current(),
        secondary: {
          label: t("toolsUi.barSearch"),
          actionLabel: t("toolsUi.barSearch"),
          actionIcon: "magnify",
          testID: SEARCH_BAR_TEST_ID,
          onPress: () => toggleSearchRef.current(),
        },
      },
    }),
    [t, hero.firstUse],
  );
  useOwnedQuestionChrome(chrome);

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };

  const groupName = (id: ToolGroupId): string =>
    id === "review"
      ? t("toolsUi.groupReview")
      : id === "create"
        ? t("toolsUi.groupCreate")
        : id === "simulate"
          ? t("toolsUi.groupSimulate")
          : t("toolsUi.groupOrganize");

  const renderTile = (id: ToolId, starter = false) => (
    <ToolTile
      key={starter ? `starter-${id}` : id}
      testID={starter ? `tools-starter-${id}` : tileTestId(id)}
      area={toolArea(id)}
      icon={TOOL_ICON[id]}
      title={toolTitle(id)}
      body={toolBody(id)}
      onOpen={() => openTool(id)}
    />
  );

  const renderGrade = (tools: readonly ToolId[], starter = false) =>
    gradeRows(tools.map((id) => renderTile(id, starter))).map((row, rowIndex) => (
      <View key={rowIndex} style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {row}
        {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
      </View>
    ));

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text style={sectionHint}>
        {hero.firstUse ? t("toolsUi.subtitleFirst") : t("toolsUi.subtitle")}
      </Text>
      {heroCard}

      {searchOpen ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.sm,
              minHeight: 56,
              paddingHorizontal: theme.spacing.md,
              borderRadius: theme.shape.full,
              borderWidth: theme.effects.cardBorderWidth,
              borderColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surfaceContainerLow,
            }}
          >
            <Icon name="magnify" size={22} color={theme.colors.onSurfaceMuted} />
            <TextInput
              ref={inputRef}
              testID={SEARCH_FIELD_TEST_ID}
              value={query}
              onChangeText={setQuery}
              placeholder={t("toolsUi.searchPlaceholder")}
              placeholderTextColor={theme.colors.onSurfaceMuted}
              accessibilityLabel={t("toolsUi.searchLabel")}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              onFocus={notifyKeyboardChromeFocus}
              style={{
                flex: 1,
                minWidth: 0,
                color: theme.colors.onSurface,
                fontSize: typography.label + 2,
                paddingVertical: 12,
              }}
            />
            {query.length > 0 ? (
              <Pressable
                testID={SEARCH_CLEAR_TEST_ID}
                accessibilityRole="button"
                accessibilityLabel={t("toolsUi.searchClear")}
                onPress={() => setQuery("")}
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: theme.shape.full,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="close" size={20} color={theme.colors.onSurface} />
              </Pressable>
            ) : null}
          </View>
          {searching ? (
            <Text style={sectionHint} accessibilityLiveRegion="polite">
              {t("toolsUi.searchResults", { count: filtered.matched })}
            </Text>
          ) : null}
        </View>
      ) : null}

      {searching && filtered.matched === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("toolsUi.searchEmptyTitle", { query: query.trim() })}
          body={t("toolsUi.searchEmptyBody")}
          actionLabel={t("toolsUi.searchClear")}
          onAction={() => setQuery("")}
        />
      ) : (
        <>
          {hero.firstUse && !searching ? (
            <View style={{ gap: theme.spacing.sm }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: theme.spacing.sm,
                }}
              >
                <Text style={sectionLabel}>{t("toolsUi.startersLabel")}</Text>
                <Text style={sectionHint}>{t("toolsUi.startersHint")}</Text>
              </View>
              {renderGrade(FIRST_USE_STARTERS, true)}
              <Text style={sectionHint}>{t("toolsUi.allBelow")}</Text>
            </View>
          ) : null}

          {filtered.groups.map((group, groupIndex) => (
            <View key={group.id} style={{ gap: theme.spacing.sm }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: theme.spacing.sm,
                }}
              >
                <Text style={sectionLabel}>
                  {t("toolsUi.groupLabel", {
                    group: groupName(group.id),
                    count: group.tools.length,
                  })}
                </Text>
                {groupIndex === 0 && !searching ? (
                  <Text style={sectionHint}>{t("toolsUi.groupHintScroll")}</Text>
                ) : null}
              </View>
              {renderGrade(group.tools)}
            </View>
          ))}
        </>
      )}
    </View>
  );
}

function ToolTile({
  testID,
  area,
  icon,
  title,
  body,
  onOpen,
}: {
  testID: string;
  area: AreaTokens;
  icon: IconName;
  title: string;
  body: string;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 132 }, press.style]}>
      <GradientSurface area={area} decorativeIcon={icon} emphasis="supporting" style={{ flex: 1 }}>
        <Pressable
          {...press.handlers}
          testID={testID}
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={[title, body].join(". ")}
          style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 10 }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: theme.spacing.sm,
            }}
          >
            <GlassIconTile area={area} icon={icon} />
            <Icon name="chevron-right" size={20} color={area.onContainerMuted} />
          </View>
          <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainer,
                fontSize: typography.label + 3,
                lineHeight: (typography.label + 3) * 1.2,
                fontWeight: "800",
              }}
            >
              {title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainerMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                fontWeight: "600",
              }}
            >
              {body}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </Animated.View>
  );
}
