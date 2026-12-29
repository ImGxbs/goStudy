/**
 * Subject page — sketch B+ "Grade de módulos melhorada" (Gabriel
 * chose B "segue o padrão do gS", asked to improve it, approved
 * B+ and said "Implementa", 2026-12-29): continue hero (clean
 * lesson title, Assistir + Resumir com IA at 1 tap, no scroll),
 * "Sua trilha · 1 → N" as a numbered 2xN grade with one card per
 * module fusing lessons + state + mastery (the old screen listed
 * the modules twice — accordion + "Domínio dos módulos" — and
 * the two systems disagreed), hierarchy by saturation (current
 * ringed vivid, review orange with amber seal, learning vivid
 * with mastery bar, not-started/preparing muted), flashcards as
 * the last tile, placement demoted to a quiet row (+ header
 * shortcut), and the fixed "Praticar {matéria}" bar above the
 * island (setup B pattern, focus-owned, pathname /study).
 * Tapping a module opens its lessons in a GlassSheet drawer
 * (compact rows, "Ver todas", Praticar este módulo, Resumir com
 * IA, manual override quiet below). The grade + hero eliminate
 * the long scroll, so the old anchored landing / "Voltar à aula
 * atual" pill / sticky module header are gone: the current
 * lesson is already at the top. Nothing is locked and nothing
 * manual is the price to start.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { durationParts, subjectProgress } from "../../catalog/auto-track-logic";
import { trackById } from "../../catalog/catalog-logic";
import { classifyRole, decodePathMeta, type LessonRole } from "../../catalog/lesson-path-logic";
import type { ModulePrepRecord } from "../../catalog/module-prep-service";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";
import { usePressMotion } from "../../motion";
import { loadReviewTopicIds } from "../../refinement/refinement-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { lessonState, type LessonState } from "../../ux/ux-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { cleanLessonTitle } from "../learning/flashcards-home-logic";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { NearMilestoneLine } from "../retention/honest-milestones";
import { SummaryPanel } from "../refinement/ai-tools";
import {
  PlacementPanel,
  PlacementRunnerView,
  useMasteryPlacement,
} from "../refinement/mastery-placement";
import { ShareModuleButton } from "../refinement/slice-d-cards";
import type { ScreenAnchor } from "../screen";
import { accentBadge, typeRoles } from "../ui-rhythm";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { gradeRows } from "./catalog-home-logic";
import { moduleCardPlan, type ModuleCardKind } from "./subject-lessons-logic";

export interface SubjectAnchorInfo {
  anchor: ScreenAnchor | null;
  /** Current module name for the sticky header, if any. */
  stickyLabel: string | null;
  /** Scroll offset past which the sticky header appears. */
  stickyAfterY: number;
}

export interface SubjectLessonsProps {
  subject: Subject;
  topics: Topic[];
  lessons: Lesson[];
  /** Chosen goal track id, for catalog module ordering. */
  trackId: string | null;
  statuses: Record<string, ModulePrepRecord>;
  /** Assembly batch currently running (inline preparing states). */
  assembling: boolean;
  /** Lesson to highlight (Home continue-watching deep link). */
  highlightLessonId?: string | null;
  /** Teia handoff: open exactly this module's drawer on arrival. */
  focusModuleName?: string | null;
  onOpenLesson: (lesson: Lesson) => void;
  onToggleLesson: (lesson: Lesson) => void;
  /** Kept for the shell: B reports no anchor (hero is the top). */
  onAnchorChange?: ((info: SubjectAnchorInfo) => void) | undefined;
}

const HERO_TITLE_TEST_ID = "subject-hero-title";
const HERO_WATCH_TEST_ID = "subject-hero-watch";
const FLASHCARDS_TEST_ID = "subject-flashcards";
const FLASHCARDS_TILE_KEY = "flashcards";
const PLACEMENT_ROW_TEST_ID = "subject-placement-row";
const PLACEMENT_SHORTCUT_TEST_ID = "subject-placement-shortcut";
const SEE_ALL_TEST_ID = "subject-see-all-lessons";
const PRACTICE_MODULE_TEST_ID = "subject-practice-module";
/** Drawer shows the first lessons; "Ver todas" expands in place. */
const DRAWER_LESSON_PREVIEW = 3;
const moduleTestId = (topicId: string) => `subject-module-${topicId}`;
const PREPARING_KIND = "preparing";
const gradeRowKey = (rowIndex: number) => `grade-${rowIndex}`;

const STATE_ICONS: Record<LessonState, IconName> = {
  notStarted: "circle-outline",
  inProgress: "play-circle-outline",
  completed: "check-circle",
  review: "book-refresh-outline",
};

function useStateLabel(state: LessonState): string {
  const { t } = useTranslation();
  return t(
    state === "completed"
      ? "catalog.lessonDone"
      : state === "review"
        ? "ux.stateReview"
        : state === "inProgress"
          ? "ux.stateInProgress"
          : "ux.stateNotStarted",
  );
}

function useRoleLabel(lesson: Lesson): string {
  const { t } = useTranslation();
  const role: LessonRole = decodePathMeta(lesson.description)?.role ?? classifyRole(lesson.title);
  return t(
    role === "intro"
      ? "catalog.roleIntro"
      : role === "theory"
        ? "catalog.roleTheory"
        : role === "examples"
          ? "catalog.roleExamples"
          : role === "exercises"
            ? "catalog.roleExercises"
            : "catalog.roleReview",
  );
}

function useDurationLabel(lesson: Lesson): string | null {
  const { t } = useTranslation();
  const duration = durationParts(lesson.durationSeconds);
  return duration
    ? duration.hours > 0
      ? t("autoTrack.durationHours", duration)
      : t("autoTrack.durationMinutes", { minutes: duration.minutes })
    : null;
}

function LessonRow({
  lesson,
  step,
  isCurrent,
  state,
  onOpenLesson,
  onToggleLesson,
}: {
  lesson: Lesson;
  step: number;
  isCurrent: boolean;
  state: LessonState;
  onOpenLesson: (lesson: Lesson) => void;
  onToggleLesson: (lesson: Lesson) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const [thumbFailed, setThumbFailed] = useState(false);
  const stateLabel = useStateLabel(state);
  const roleLabel = useRoleLabel(lesson);
  const durationLabel = useDurationLabel(lesson);
  const meta = decodePathMeta(lesson.description);
  const cleanTitle = cleanLessonTitle(lesson.title);
  // Raw titles often already carry "Aula N ·"; don't prefix twice.
  const displayTitle = /^aula\s+\d+/iu.test(cleanTitle)
    ? cleanTitle
    : t("catalog.pathStepTitle", { step, title: cleanTitle });
  const watched = state === "completed";
  const compact = true;
  const styles = StyleSheet.create({
    row: {
      minHeight: compact ? 56 : 76,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingVertical: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.shape.large,
      backgroundColor: isCurrent ? theme.colors.primaryContainer : "transparent",
      borderWidth: isCurrent ? 1 : 0,
      borderColor: theme.colors.primary,
    },
    // Open-lesson target; the complete toggle is its sibling, not
    // nested inside it (nested Pressables merge into one TalkBack
    // stop and the toggle becomes unreachable).
    openArea: {
      flex: 1,
      flexShrink: 1,
      minWidth: 0,
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
    },
    // 16:9 thumb with reserved geometry (no layout shift when the
    // image lands or fails offline); fallback is the study-accent
    // wash + state glyph, progress strip along the bottom edge.
    thumb: {
      width: compact ? 64 : 88,
      aspectRatio: 16 / 9,
      borderRadius: theme.shape.medium,
      borderCurve: theme.effects.cornerCurve,
      overflow: "hidden" as const,
      backgroundColor: accentBadge(theme, theme.areas.study.accent).backgroundColor,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    thumbImage: {
      position: "absolute" as const,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      resizeMode: "cover" as const,
    },
    thumbStripTrack: {
      position: "absolute" as const,
      left: 0,
      right: 0,
      bottom: 0,
      height: 4,
      backgroundColor: theme.colors.surfaceVariant,
    },
    thumbStrip: {
      height: 4,
      width:
        state === "completed"
          ? "100%"
          : state === "inProgress" || state === "review" || isCurrent
            ? "50%"
            : "0%",
      backgroundColor:
        state === "completed"
          ? theme.colors.success
          : state === "review"
            ? theme.colors.warning
            : theme.areas.study.accent,
    },
    texts: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
    title: {
      color: compact ? theme.colors.onSurfaceMuted : theme.colors.onSurface,
      ...typeRoles(typography).cardTitle,
    },
    toggle: {
      width: 48,
      height: 48,
      borderRadius: theme.shape.full,
      alignItems: "center",
      justifyContent: "center",
    },
  });
  const accessibilityLabel = [
    displayTitle,
    stateLabel,
    isCurrent ? t("ux.currentLessonLabel") : null,
    roleLabel,
    durationLabel,
    lesson.videoReplacedAt ? t("study.videoReplacedChip") : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <View>
      <View style={styles.row}>
        <Pressable
          {...press.handlers}
          style={styles.openArea}
          onPress={() => onOpenLesson(lesson)}
          accessibilityRole="button"
          accessibilityLabel={t("autoTrack.watchLesson", { title: accessibilityLabel })}
          accessibilityState={{ selected: isCurrent }}
        >
          <View style={styles.thumb}>
            {lesson.thumbnailUrl && !thumbFailed ? (
              <Image
                source={{ uri: lesson.thumbnailUrl }}
                style={styles.thumbImage}
                onError={() => setThumbFailed(true)}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            ) : (
              <Icon
                name={STATE_ICONS[state]}
                size={compact ? 22 : 26}
                color={
                  watched
                    ? theme.colors.success
                    : state === "review"
                      ? theme.colors.warning
                      : theme.areas.study.accent
                }
              />
            )}
            <View style={styles.thumbStripTrack}>
              <View style={styles.thumbStrip} />
            </View>
          </View>
          <View style={styles.texts}>
            <Text style={styles.title}>{displayTitle}</Text>
            <MetaLine
              parts={
                compact
                  ? [stateLabel, durationLabel]
                  : [
                      isCurrent ? t("autoTrack.continueFromHere") : stateLabel,
                      roleLabel,
                      meta?.submoduleName,
                      durationLabel,
                      lesson.videoReplacedAt ? t("study.videoReplacedChip") : null,
                    ]
              }
            />
          </View>
        </Pressable>
        <Pressable
          style={styles.toggle}
          onPress={() => onToggleLesson(lesson)}
          accessibilityRole="button"
          accessibilityLabel={t(watched ? "catalog.lessonDone" : "catalog.markLessonDone")}
          accessibilityState={{ selected: watched }}
          hitSlop={4}
        >
          <Icon
            name={watched ? "check-circle" : "circle-outline"}
            size={26}
            color={watched ? theme.colors.success : theme.colors.onSurfaceMuted}
          />
        </Pressable>
      </View>
    </View>
  );
}

/** One grade tile (module or placement), Mais/Configurações B. */
function GradeTile({
  area,
  icon,
  title,
  meta,
  testID,
  accessibilityLabel,
  neutral = false,
  ring = false,
  seal = null,
  reviewPill = null,
  order = null,
  masteryScore = null,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  testID: string;
  accessibilityLabel: string;
  neutral?: boolean | undefined;
  ring?: boolean | undefined;
  seal?: string | null | undefined;
  reviewPill?: string | null | undefined;
  /** B+ numbered white seal: the path order reads 1 → N. */
  order?: number | null | undefined;
  /** B+ mastery bar fused into the card, when there is evidence. */
  masteryScore?: number | null | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const titleColor = neutral ? theme.colors.onSurface : area.onContainer;
  const metaColor = neutral ? theme.colors.onSurfaceMuted : area.onContainerMuted;
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: ring }}
      style={{ flex: 1, minWidth: 0, minHeight: 132 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface
          area={area}
          decorativeIcon={icon}
          vivid={!neutral}
          emphasis={neutral ? "supporting" : undefined}
          style={{
            flex: 1,
            ...(ring ? { borderWidth: 3, borderColor: area.onContainer } : null),
          }}
        >
          <View
            style={{
              flex: 1,
              paddingHorizontal: 16,
              paddingVertical: 16,
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: theme.spacing.sm,
              }}
            >
              {order !== null ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: theme.shape.full,
                      backgroundColor: seal
                        ? theme.colors.ctaSurface
                        : theme.colors.warningContainer,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: theme.colors.onCtaSurface,
                        fontSize: typography.caption + 1,
                        fontWeight: "800",
                      }}
                    >
                      {order}
                    </Text>
                  </View>
                  <Icon name={icon} size={20} color={titleColor} />
                </View>
              ) : (
                <GlassIconTile area={area} icon={icon} />
              )}
              {seal || reviewPill ? (
                <View
                  style={{
                    borderRadius: theme.shape.full,
                    backgroundColor: seal ? theme.colors.ctaSurface : theme.colors.warningContainer,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    flexShrink: 1,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      color: seal ? theme.colors.onCtaSurface : theme.colors.warning,
                      fontSize: typography.caption,
                      fontWeight: "800",
                      letterSpacing: 0.5,
                      textTransform: "uppercase",
                    }}
                  >
                    {seal ?? reviewPill}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: titleColor,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {title}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: metaColor,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "500",
                }}
              >
                {meta}
              </Text>
              {masteryScore !== null ? (
                <ProgressBar
                  value={masteryScore / 100}
                  accessibilityLabel={meta}
                  color={neutral ? theme.colors.success : theme.colors.ctaSurface}
                />
              ) : null}
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}

export function SubjectLessons({
  subject,
  topics,
  lessons,
  trackId,
  statuses,
  assembling,
  highlightLessonId = null,
  focusModuleName = null,
  onOpenLesson,
  onToggleLesson,
  onAnchorChange,
}: SubjectLessonsProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const heroPress = usePressMotion({ haptic: "light" });
  const track = trackId ? trackById(trackId) : null;
  const progress = useMemo(
    () => subjectProgress(subject, topics, lessons, track),
    [subject, topics, lessons, track],
  );
  const heroLesson =
    (highlightLessonId
      ? progress.modules
          .flatMap((entry) => entry.lessons)
          .find((lesson) => lesson.id === highlightLessonId)
      : undefined) ?? progress.nextLesson;
  const currentLessonId = heroLesson?.id ?? null;
  const currentModuleIndex = progress.modules.findIndex((entry) =>
    entry.lessons.some((lesson) => lesson.id === currentLessonId),
  );
  const currentTopicId =
    (currentModuleIndex >= 0 ? progress.modules[currentModuleIndex]?.topic.id : null) ??
    progress.currentModule?.id ??
    null;

  const placement = useMasteryPlacement(subject.id);
  const placementRunning = placement.prepared !== null && !placement.prepared.partial;

  const [reviewTopics, setReviewTopics] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    loadReviewTopicIds(subject.id)
      .then((ids) => {
        if (!cancelled) setReviewTopics(ids);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [subject.id]);

  // B lands on the hero at the top: no anchored scroll, no
  // return pill, no sticky header (the grade replaced the list).
  useEffect(() => {
    onAnchorChange?.({
      anchor: null,
      stickyLabel: null,
      stickyAfterY: Number.POSITIVE_INFINITY,
    });
  }, [onAnchorChange, subject.id]);

  const focusTopicId = focusModuleName
    ? (progress.modules.find((entry) => entry.topic.name === focusModuleName)?.topic.id ?? null)
    : null;
  const [openModuleId, setOpenModuleId] = useState<string | null>(focusTopicId);
  // Visible separate from id so the drawer keeps its content
  // through the exit animation.
  const [drawerVisible, setDrawerVisible] = useState(focusTopicId !== null);
  const [showAllLessons, setShowAllLessons] = useState(false);
  const openModule = (topicId: string) => {
    setOpenModuleId(topicId);
    setShowAllLessons(false);
    setDrawerVisible(true);
  };
  const [placementSheet, setPlacementSheet] = useState(false);
  // A finished placement opens its result drawer once.
  const shownResultRef = useRef(placement.result);
  useEffect(() => {
    if (placement.result && placement.result !== shownResultRef.current) {
      setPlacementSheet(true);
    }
    shownResultRef.current = placement.result;
  }, [placement.result]);

  // Fixed "Praticar {matéria}" bar above the island (setup B).
  // Focus-owned + pathname-scoped; cleared while the placement
  // test runs so the runner owns the chrome.
  const practiceRef = useRef<() => void>(() => undefined);
  practiceRef.current = () =>
    router.navigate({
      pathname: "/practice",
      params: { section: "fixation", count: "5", moduleSubjectId: subject.id },
    });
  const chrome = useMemo<QuestionChrome | null>(
    () =>
      placementRunning
        ? null
        : {
            pathname: "/study",
            hideHeader: false,
            footer: {
              label: t("declutter.subjectPracticeBar", { subject: subject.name }),
              actionLabel: t("practice.title"),
              actionIcon: "help-circle-outline",
              summaryTitle: t("declutter.subjectPracticeBar", { subject: subject.name }),
              summarySubtitle: t("declutter.subjectPracticeBarSubtitle"),
              busy: false,
              disabled: false,
              testID: "subject-practice-bar",
              onPress: () => practiceRef.current(),
            },
          },
    [placementRunning, subject.name, t],
  );
  useOwnedQuestionChrome(chrome);

  const areas: AreaTokens[] = [
    theme.areas.home,
    theme.areas.practice,
    theme.areas.study,
    theme.areas.planning,
    theme.areas.ai,
    theme.areas.settings,
  ];

  const kindLabel = (kind: ModuleCardKind): string | null => {
    switch (kind) {
      case "preparing":
        return t("declutter.subjectPreparingShort");
      case "mastered":
        return t("refinement.masteryMastered");
      case "completed":
        return t("declutter.subjectModuleCompleted");
      case "learning":
        return t("refinement.masteryLearning");
      case "notStarted":
        return t("ux.stateNotStarted");
      case "current":
      case "review":
        return null;
    }
  };

  const moduleTiles = progress.modules.map((entry, moduleIndex) => {
    const status = statuses[entry.topic.id]?.status ?? null;
    const watched = entry.lessons.filter((lesson) => lesson.completedAt).length;
    const preparing =
      entry.lessons.length === 0 &&
      (assembling || status === "preparing" || status === "partial" || status === null);
    const mastery = placement.masteryByTopic.get(entry.topic.id)?.mastery ?? null;
    const plan = moduleCardPlan({
      lessonsTotal: entry.lessons.length,
      lessonsWatched: watched,
      isCurrent: entry.topic.id === currentTopicId && heroLesson !== null,
      needsReview: reviewTopics.has(entry.topic.id),
      preparing,
      mastery,
      suggested: placement.modules[placement.suggestedIndex]?.topic.id === entry.topic.id,
    });
    const meta = [
      t("ux.lessonsProgress", { watched, total: entry.lessons.length }),
      kindLabel(plan.kind),
      plan.masteryScore !== null
        ? t("refinement.masteryScore", { score: plan.masteryScore })
        : null,
      plan.suggested ? t("refinement.masterySuggested") : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <GradeTile
        key={entry.topic.id}
        area={plan.kind === "review" ? theme.areas.planning : areas[moduleIndex % areas.length]!}
        icon={profileModuleIcon(subject.name, entry.topic.name)}
        title={entry.topic.name}
        meta={meta}
        neutral={plan.kind === PREPARING_KIND || plan.kind === "notStarted"}
        ring={plan.isCurrent}
        order={moduleIndex + 1}
        masteryScore={plan.masteryScore}
        seal={plan.isCurrent ? t("declutter.subjectYouAreHere") : null}
        reviewPill={plan.needsReview && !plan.isCurrent ? t("ux.stateReview") : null}
        testID={moduleTestId(entry.topic.id)}
        accessibilityLabel={[
          t("catalog.moduleOrder", { order: moduleIndex + 1, name: entry.topic.name }),
          meta,
          plan.isCurrent ? t("declutter.subjectYouAreHere") : null,
          plan.needsReview ? t("declutter.subjectReviewErrors") : null,
          t("catalog.lessonsInModule"),
        ]
          .filter(Boolean)
          .join(". ")}
        onPress={() => openModule(entry.topic.id)}
      />
    );
  });

  const placementMeta = placement.preparing
    ? t("refinement.placementPreparing")
    : placement.shownResult
      ? t("refinement.placementDone", {
          module: placement.modules[placement.shownResult.suggestedStartIndex]?.topic.name ?? "",
        })
      : t("declutter.subjectPlacementTileMeta");
  const openPlacement = () => {
    // No saved result: 1 tap starts the test. With a result
    // (or a partial bank), the drawer shows adjust/undo/redo.
    if (placement.shownResult || placement.prepared?.partial) setPlacementSheet(true);
    else void placement.startPlacement();
  };
  // B+: flashcards are study, so they take the grade's last
  // tile; placement is the quiet row below the grade.
  const flashcardsTile = (
    <GradeTile
      key={FLASHCARDS_TILE_KEY}
      area={theme.areas.practice}
      icon="cards-outline"
      title={t("declutter.subjectFlashcardsTile")}
      meta={t("declutter.subjectFlashcardsTileMeta")}
      testID={FLASHCARDS_TEST_ID}
      accessibilityLabel={[
        t("ux.flashcardsOfSubject", { subject: subject.name }),
        t("declutter.subjectFlashcardsTileMeta"),
      ].join(". ")}
      onPress={() =>
        router.navigate({
          pathname: "/practice",
          params: { section: "flashcards", start: "1", moduleSubjectId: subject.id },
        })
      }
    />
  );

  const openEntry = progress.modules.find((entry) => entry.topic.id === openModuleId) ?? null;
  const openIndex = openEntry ? progress.modules.indexOf(openEntry) : -1;
  const openMastery = openEntry ? (placement.masteryByTopic.get(openEntry.topic.id) ?? null) : null;
  const openWatched = openEntry
    ? openEntry.lessons.filter((lesson) => lesson.completedAt).length
    : 0;
  const openStatus = openEntry ? (statuses[openEntry.topic.id]?.status ?? null) : null;
  const openPreparing =
    openEntry !== null &&
    openEntry.lessons.length === 0 &&
    (assembling || openStatus === "preparing" || openStatus === "partial" || openStatus === null);
  const openPreparingMore =
    openEntry !== null && openEntry.lessons.length > 0 && assembling && openStatus !== "ready";
  const drawerScrollRef = useRef(0);

  const styles = StyleSheet.create({
    sections: { gap: 16 },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    gradeHeader: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
  });

  if (placementRunning) {
    return <PlacementRunnerView placement={placement} subjectId={subject.id} />;
  }

  return (
    <View style={styles.sections}>
      <MetaLine
        parts={[
          currentModuleIndex >= 0
            ? t("declutter.subjectModulesMeta", {
                count: progress.modules.length,
                module: progress.modules[currentModuleIndex]?.topic.name ?? "",
              })
            : t("catalog.modulesCount", { count: progress.modules.length }),
          t("ux.lessonsProgress", {
            watched: progress.lessonsWatched,
            total: progress.lessonsTotal,
          }),
        ]}
      />

      {heroLesson ? (
        <GradientSurface area={theme.areas.ai} decorativeIcon="play-circle-outline" vivid>
          <View style={{ padding: 18, gap: theme.spacing.sm }}>
            <Text
              style={{
                color: theme.areas.ai.onContainerMuted,
                fontSize: typography.caption,
                fontWeight: "800",
                letterSpacing: 1,
                textTransform: "uppercase",
              }}
            >
              {currentModuleIndex >= 0
                ? t("declutter.subjectHeroEyebrow", {
                    current: currentModuleIndex + 1,
                    total: progress.modules.length,
                  })
                : t("autoTrack.continueFromHere")}
            </Text>
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                testID={HERO_TITLE_TEST_ID}
                numberOfLines={2}
                style={{
                  color: theme.areas.ai.onContainer,
                  fontSize: typography.heading + 2,
                  lineHeight: (typography.heading + 2) * 1.2,
                  fontWeight: "800",
                }}
              >
                {cleanLessonTitle(heroLesson.title)}
              </Text>
              <HeroMeta
                lesson={heroLesson}
                moduleWatched={
                  currentModuleIndex >= 0
                    ? progress.modules[currentModuleIndex]!.lessons.filter(
                        (lesson) => lesson.completedAt,
                      ).length
                    : null
                }
                moduleTotal={
                  currentModuleIndex >= 0
                    ? progress.modules[currentModuleIndex]!.lessons.length
                    : null
                }
              />
            </View>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: theme.spacing.sm,
              }}
            >
              <Pressable
                {...heroPress.handlers}
                testID={HERO_WATCH_TEST_ID}
                onPress={() => onOpenLesson(heroLesson)}
                accessibilityRole="button"
                accessibilityLabel={t("autoTrack.watchLesson", {
                  title: cleanLessonTitle(heroLesson.title),
                })}
                style={{ minHeight: 52, justifyContent: "center" }}
              >
                <Animated.View
                  style={[
                    heroPress.style,
                    {
                      minHeight: 52,
                      borderRadius: theme.shape.full,
                      borderCurve: theme.effects.cornerCurve,
                      backgroundColor: theme.colors.ctaSurface,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingHorizontal: 20,
                      paddingVertical: 12,
                    },
                  ]}
                >
                  <Icon name="play" size={18} color={theme.colors.onCtaSurface} />
                  <Text
                    style={{
                      color: theme.colors.onCtaSurface,
                      fontSize: typography.label,
                      fontWeight: "800",
                    }}
                  >
                    {t("declutter.watch")}
                  </Text>
                </Animated.View>
              </Pressable>
              <View style={{ flex: 1, minWidth: 180 }}>
                <SummaryPanel
                  scope="lesson"
                  id={heroLesson.id}
                  subjectId={subject.id}
                  subjectName={subject.name}
                  topicId={heroLesson.topicId}
                  topicName={
                    currentModuleIndex >= 0
                      ? progress.modules[currentModuleIndex]!.topic.name
                      : null
                  }
                  title={heroLesson.title}
                  description={heroLesson.description}
                />
              </View>
            </View>
          </View>
        </GradientSurface>
      ) : (
        <Card>
          <Text style={styles.body}>
            {progress.allWatched
              ? t("autoTrack.allWatched")
              : t(
                  progress.modules.length === 0 || assembling
                    ? "autoTrack.modulePreparing"
                    : "catalog.noLessonsYet",
                )}
          </Text>
          <ProgressBar
            value={progress.fraction}
            accessibilityLabel={t("autoTrack.subjectProgressLabel", {
              subject: subject.name,
              watched: progress.lessonsWatched,
              total: progress.lessonsTotal,
            })}
            color={theme.colors.success}
            seenKey={["subject", subject.id].join(":")}
          />
        </Card>
      )}

      {progress.modules.length > 0 ? (
        <>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: theme.spacing.sm,
            }}
          >
            <Text style={[styles.gradeHeader, { flex: 1, minWidth: 0 }]}>
              {t("declutter.subjectTrail", { count: progress.modules.length })}
            </Text>
            <Pressable
              testID={PLACEMENT_SHORTCUT_TEST_ID}
              onPress={openPlacement}
              accessibilityRole="button"
              accessibilityLabel={t("refinement.placementTitle")}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: 2,
                paddingHorizontal: 8,
              }}
            >
              <Text
                style={{
                  color: theme.areas.ai.accent,
                  fontSize: typography.label,
                  fontWeight: "800",
                }}
              >
                {t("declutter.subjectPlacementShort")}
              </Text>
              <Icon name="chevron-right" size={18} color={theme.areas.ai.accent} />
            </Pressable>
          </View>
          {gradeRows([...moduleTiles, flashcardsTile]).map((row, rowIndex) => (
            <CardRow key={gradeRowKey(rowIndex)}>{row}</CardRow>
          ))}
          <Pressable
            testID={PLACEMENT_ROW_TEST_ID}
            onPress={openPlacement}
            accessibilityRole="button"
            accessibilityLabel={[t("declutter.subjectPlacementRow"), placementMeta].join(". ")}
            style={{
              minHeight: 56,
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.sm,
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderRadius: theme.shape.card,
              borderCurve: theme.effects.cornerCurve,
              borderWidth: theme.effects.cardBorderWidth,
              borderColor: theme.effects.translucent
                ? theme.colors.glassBorder
                : theme.colors.outlineVariant,
              backgroundColor: theme.colors.surfaceContainerLow,
            }}
          >
            <Icon name="clipboard-text-outline" size={20} color={theme.colors.onSurfaceMuted} />
            <Text
              style={{
                flex: 1,
                minWidth: 0,
                color: theme.colors.onSurface,
                fontSize: typography.label,
                fontWeight: "700",
              }}
            >
              {t("declutter.subjectPlacementRow")}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                fontWeight: "500",
                flexShrink: 1,
              }}
            >
              {placementMeta}
            </Text>
            <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
          </Pressable>
          <View style={{ alignItems: "flex-start" }}>
            <ShareModuleButton subjectId={subject.id} topicId={null} />
          </View>
        </>
      ) : null}
      {placement.loadFailed ? (
        <View style={styles.rowActions}>
          <Text style={styles.body}>{t("refinement.errorGeneric")}</Text>
          <AppButton
            label={t("practice.modes.retry")}
            variant="ghost"
            icon="refresh"
            onPress={() => void placement.reload().catch(() => undefined)}
          />
        </View>
      ) : null}

      <GlassSheet
        visible={drawerVisible && openEntry !== null}
        onClose={() => setDrawerVisible(false)}
        closeLabel={openEntry?.topic.name ?? subject.name}
        scrollOffsetRef={drawerScrollRef}
      >
        {openEntry ? (
          <ScrollView
            nestedScrollEnabled
            onScroll={(event) => {
              drawerScrollRef.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
          >
            <View style={{ gap: theme.spacing.sm, paddingBottom: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
                <GlassIconTile
                  area={areas[openIndex % areas.length]!}
                  icon={profileModuleIcon(subject.name, openEntry.topic.name)}
                  size={48}
                  iconSize={24}
                />
                <Text
                  accessibilityRole="header"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    color: theme.colors.onSurface,
                    fontSize: typography.heading,
                    fontWeight: "800",
                  }}
                >
                  {t("catalog.moduleOrder", { order: openIndex + 1, name: openEntry.topic.name })}
                </Text>
              </View>
              <MetaLine
                parts={[
                  t("ux.lessonsProgress", {
                    watched: openWatched,
                    total: openEntry.lessons.length,
                  }),
                  openEntry.topic.id === currentTopicId && heroLesson !== null
                    ? t("declutter.subjectYouAreHere")
                    : openMastery
                      ? t(
                          openMastery.mastery.state === "mastered"
                            ? "refinement.masteryMastered"
                            : openMastery.mastery.state === "learning"
                              ? "refinement.masteryLearning"
                              : "refinement.masteryNotStarted",
                        )
                      : null,
                  openMastery && openMastery.mastery.score > 0
                    ? t("refinement.masteryScore", { score: openMastery.mastery.score })
                    : null,
                  reviewTopics.has(openEntry.topic.id) ? t("declutter.subjectReviewErrors") : null,
                ]}
              />
              <ProgressBar
                value={openEntry.lessons.length === 0 ? 0 : openWatched / openEntry.lessons.length}
                accessibilityLabel={t("ux.lessonsProgress", {
                  watched: openWatched,
                  total: openEntry.lessons.length,
                })}
                color={theme.colors.success}
                seenKey={["module", openEntry.topic.id].join(":")}
              />
              {(() => {
                const incidence = placement.data?.incidenceByTopic.get(openEntry.topic.id);
                return incidence && incidence.bankTotal >= 20 && incidence.share >= 0.15 ? (
                  <MetaLine
                    parts={[
                      t("learningScience.incidenceChip", {
                        percent: Math.round(incidence.share * 100),
                      }),
                    ]}
                  />
                ) : null;
              })()}
              {placement.data?.consolidations.get(openEntry.topic.id)?.consolidated ? (
                <View style={styles.rowActions}>
                  <Chip
                    label={t("learningScience.consolidatedChip")}
                    icon="calendar-check"
                    tone="success"
                    size="small"
                  />
                </View>
              ) : null}
              {placement.data?.nearMilestoneByTopic.get(openEntry.topic.id) ? (
                <NearMilestoneLine
                  milestone={placement.data.nearMilestoneByTopic.get(openEntry.topic.id)!}
                />
              ) : null}
              {openEntry.lessons.length === 0 ? (
                <MetaLine
                  parts={[t(openPreparing ? "autoTrack.modulePreparing" : "catalog.noLessonsYet")]}
                />
              ) : (
                (showAllLessons
                  ? openEntry.lessons
                  : openEntry.lessons.slice(0, DRAWER_LESSON_PREVIEW)
                ).map((lesson, lessonIndex) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    step={decodePathMeta(lesson.description)?.step ?? lessonIndex + 1}
                    isCurrent={lesson.id === currentLessonId}
                    state={lessonState({
                      completedAt: lesson.completedAt,
                      lastOpenedAt: lesson.lastOpenedAt,
                      needsReview: reviewTopics.has(openEntry.topic.id),
                    })}
                    onOpenLesson={(next) => {
                      setDrawerVisible(false);
                      onOpenLesson(next);
                    }}
                    onToggleLesson={onToggleLesson}
                  />
                ))
              )}
              {openPreparingMore ? (
                <MetaLine parts={[t("autoTrack.moduleAssemblingMore")]} />
              ) : null}
              {!showAllLessons && openEntry.lessons.length > DRAWER_LESSON_PREVIEW ? (
                <AppButton
                  testID={SEE_ALL_TEST_ID}
                  label={t("declutter.subjectSeeAllLessons", {
                    count: openEntry.lessons.length,
                  })}
                  variant="ghost"
                  icon="chevron-down"
                  onPress={() => setShowAllLessons(true)}
                />
              ) : null}
              <View style={styles.rowActions}>
                <View style={{ flex: 1, minWidth: 170 }}>
                  <AppButton
                    testID={PRACTICE_MODULE_TEST_ID}
                    label={t("declutter.subjectPracticeModule")}
                    variant="primary"
                    icon="target"
                    onPress={() => {
                      setDrawerVisible(false);
                      router.navigate({
                        pathname: "/practice",
                        params: {
                          section: "fixation",
                          count: "5",
                          moduleSubjectId: subject.id,
                          moduleTopicId: openEntry.topic.id,
                        },
                      });
                    }}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 170 }}>
                  <SummaryPanel
                    scope="module"
                    id={openEntry.topic.id}
                    subjectId={subject.id}
                    subjectName={subject.name}
                    topicId={openEntry.topic.id}
                    topicName={openEntry.topic.name}
                    title={openEntry.topic.name}
                    lessonTitles={openEntry.lessons.map((lesson) => lesson.title)}
                    submoduleNames={[
                      ...new Set(
                        openEntry.lessons
                          .map((lesson) => decodePathMeta(lesson.description)?.submoduleName)
                          .filter((name): name is string => Boolean(name)),
                      ),
                    ]}
                  />
                </View>
              </View>
              {openMastery ? (
                <View style={styles.rowActions}>
                  {openMastery.mastery.state !== "mastered" ? (
                    <Chip
                      label={t("refinement.masteryMarkMastered")}
                      icon="check-circle-outline"
                      onPress={() => placement.setOverride(openEntry.topic.id, "mastered")}
                    />
                  ) : null}
                  {openMastery.mastery.state !== "learning" ? (
                    <Chip
                      label={t("refinement.masteryMarkLearning")}
                      icon="progress-clock"
                      onPress={() => placement.setOverride(openEntry.topic.id, "learning")}
                    />
                  ) : null}
                  {openMastery.mastery.overridden ? (
                    <Chip
                      label={t("refinement.masteryClear")}
                      icon="refresh"
                      onPress={() => placement.setOverride(openEntry.topic.id, null)}
                    />
                  ) : null}
                </View>
              ) : null}
              <Card>
                <Text style={styles.body}>{t("declutter.subjectMasteryHowShort")}</Text>
              </Card>
              <ShareModuleButton subjectId={subject.id} topicId={openEntry.topic.id} />
            </View>
          </ScrollView>
        ) : null}
      </GlassSheet>

      <GlassSheet
        visible={placementSheet}
        onClose={() => setPlacementSheet(false)}
        closeLabel={t("refinement.placementTitle")}
      >
        <ScrollView nestedScrollEnabled>
          <PlacementPanel placement={placement} subjectId={subject.id} />
        </ScrollView>
      </GlassSheet>
    </View>
  );
}

function HeroMeta({
  lesson,
  moduleWatched,
  moduleTotal,
}: {
  lesson: Lesson;
  moduleWatched: number | null;
  moduleTotal: number | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const durationLabel = useDurationLabel(lesson);
  const text = [
    durationLabel,
    moduleWatched !== null && moduleTotal !== null
      ? t("ux.lessonsProgress", { watched: moduleWatched, total: moduleTotal })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (!text) return null;
  return (
    <Text
      numberOfLines={1}
      style={{
        color: theme.areas.ai.onContainerMuted,
        fontSize: typography.caption + 1,
        fontWeight: "500",
      }}
    >
      {text}
    </Text>
  );
}
