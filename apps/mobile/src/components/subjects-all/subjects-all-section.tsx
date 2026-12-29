/**
 * Ver todas A "Continuar + grade" (Gabriel chose sketch A,
 * 2026-12-29; quiet completed line from B and the "estudar não
 * troca seu objetivo" phrase from C grafted in): one vivid hero
 * where the student stopped (real next lesson, Assistir in one
 * tap straight into the player; first use becomes the first
 * lesson ready to start), a tonal 2xN grade grouped Continuando /
 * Para começar with ★ only as a favorite marker (toggling stays
 * in Gerenciar), outside-goal subjects in their own quiet group,
 * completed subjects behind a collapsed line, and the fixed bar
 * above the island (favorites/preparing summary + quiet Gerenciar
 * + Catálogo) so both doors are reachable without scrolling the
 * whole grade. The goal chips / inline GoalPicker and the
 * permanent instruction left this surface — changing goal lives
 * in Catálogo/Mais. Tapping a subject opens its lessons directly
 * and never changes the goal. Island untouched; glass only on
 * the floating bar (chrome footer), content tonal/opaque.
 */
import { useMemo, useRef, useState } from "react";
import { Animated, Pressable, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import {
  durationParts,
  subjectProgress,
  type AssemblyProgress,
  type ContinueWatching,
  type SubjectProgress,
} from "../../catalog/auto-track-logic";
import type { CatalogTrack } from "../../catalog/catalog-data";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import { usePressMotion } from "../../motion";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { sortSubjectsForStudy } from "../../ux/ux-logic";
import { AssemblyStatus } from "../catalog/auto-track";
import { gradeRows } from "../catalog/catalog-home-logic";
import { EmptyState } from "../empty-state";
import { GlassSurface } from "../glass-surface";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon } from "../icon";
import { goalSubjectIds } from "../manage-subjects/manage-logic";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { SubjectBadge } from "../subject-badge";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { groupSubjectsAll, subjectsAllBarKind, subjectsAllHeroKind } from "./subjects-all-logic";

export interface SubjectsAllSectionProps {
  /** Active subjects in goal order (orderedTrackSubjects). */
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  track: CatalogTrack | null;
  /** Exact next lesson from loadContinueWatching(), if any. */
  continueEntry: ContinueWatching | null;
  /** Background assembly still preparing modules. */
  assembling: boolean;
  /** Assembly counts for the honest preparing hero, if known. */
  assemblyProgress: AssemblyProgress | null;
  /** Subject tap = its lessons directly, never a goal change. */
  onOpenSubject: (subjectId: string) => void;
  /** Hero Assistir = the lesson itself, no intermediate screen. */
  onWatchLesson: (lesson: Lesson) => void;
  onOpenCatalog: () => void;
  onManage: () => void;
  onGoPractice: () => void;
}

const HERO_TEST_ID = "subjects-all-hero";
const COMPLETED_TEST_ID = "subjects-all-completed";
const tileTestId = (id: string) => `subjects-all-tile-${id}`;
const starTestId = (id: string) => `subjects-all-star-${id}`;

interface GradeEntry {
  subject: Subject;
  progress: SubjectProgress;
  id: string;
  lessonsWatched: number;
  lessonsTotal: number;
  lastOpenedAt: string | null;
  order: number;
  fromGoal: boolean;
}

function SubjectTile({
  entry,
  area,
  track,
  assembling,
  onOpen,
}: {
  entry: GradeEntry;
  area: AreaTokens;
  track: CatalogTrack | null;
  assembling: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const { subject, progress } = entry;
  const moduleName = progress.currentModule?.name ?? null;
  // Real data only: module · x/y aulas; a subject with no lessons
  // yet says preparing (assembly running) or honestly no lessons,
  // never the old "0/0 aulas".
  const meta =
    progress.lessonsTotal > 0
      ? [
          moduleName,
          t("ux.lessonsProgress", {
            watched: progress.lessonsWatched,
            total: progress.lessonsTotal,
          }),
        ]
          .filter(Boolean)
          .join(" · ")
      : assembling
        ? t("autoTrack.noLessonsYet")
        : t("subjectsAllUi.cardNoLessons");
  return (
    <Pressable
      {...press.handlers}
      testID={tileTestId(subject.id)}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={[
        t("declutter.manageOpenSubject", { name: subject.name }),
        meta,
        subject.isFavorite ? t("subjectsAllUi.favoriteMarker") : null,
        entry.fromGoal || !track ? null : t("subjectsAllUi.outsideGoalPhrase"),
      ]
        .filter(Boolean)
        .join(". ")}
      style={{ flex: 1, minWidth: 0 }}
    >
      <Animated.View style={[{ flex: 1, minHeight: 128 }, press.style]}>
        <GlassSurface
          style={{
            flex: 1,
            minHeight: 128,
            padding: 16,
            justifyContent: "space-between",
            gap: theme.spacing.sm,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
            backgroundColor: theme.colors.surfaceContainerLow,
            overflow: "hidden",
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
            <SubjectBadge
              subjectName={subject.name}
              storedIcon={subject.icon}
              moduleName={moduleName}
              track={track}
              size={40}
            />
            {subject.isFavorite ? (
              // ★ is a marker only here, never a toggle target:
              // favoriting stays in Gerenciar (sketch A decision).
              <View
                testID={starTestId(subject.id)}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="star" size={20} color={theme.colors.warning} />
              </View>
            ) : null}
          </View>
          <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 3,
                lineHeight: (typography.label + 3) * 1.2,
                fontWeight: "800",
              }}
            >
              {subject.name}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                fontWeight: "500",
              }}
            >
              {meta}
            </Text>
            {progress.lessonsTotal > 0 ? (
              <ProgressBar
                value={progress.fraction}
                accessibilityLabel={t("autoTrack.subjectProgressLabel", {
                  subject: subject.name,
                  watched: progress.lessonsWatched,
                  total: progress.lessonsTotal,
                })}
                color={area.accent}
              />
            ) : null}
          </View>
        </GlassSurface>
      </Animated.View>
    </Pressable>
  );
}

export function SubjectsAllSection(props: SubjectsAllSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const completedPress = usePressMotion({ haptic: "selection" });
  const [completedOpen, setCompletedOpen] = useState(false);
  const { subjects, topics, lessons, track, continueEntry } = props;

  const entries = useMemo<GradeEntry[]>(() => {
    const goalIds = goalSubjectIds(track, subjects);
    const mapped = subjects.map((subject, order) => {
      const progress = subjectProgress(subject, topics, lessons, track);
      const lastOpenedAt =
        lessons
          .filter((lesson) => lesson.subjectId === subject.id && lesson.lastOpenedAt)
          .map((lesson) => lesson.lastOpenedAt as string)
          .sort()
          .at(-1) ?? null;
      return {
        subject,
        progress,
        id: subject.id,
        lessonsWatched: progress.lessonsWatched,
        lessonsTotal: progress.lessonsTotal,
        lastOpenedAt,
        order,
        fromGoal: goalIds.has(subject.id),
      };
    });
    return sortSubjectsForStudy(mapped);
  }, [subjects, topics, lessons, track]);

  const subjectIds = useMemo(() => new Set(subjects.map((subject) => subject.id)), [subjects]);
  const hasActivity = lessons.some(
    (lesson) =>
      lesson.subjectId !== null &&
      subjectIds.has(lesson.subjectId) &&
      (lesson.completedAt || lesson.lastOpenedAt),
  );
  const hasLessons = lessons.some(
    (lesson) => lesson.subjectId !== null && subjectIds.has(lesson.subjectId) && lesson.topicId,
  );
  // A continue entry pointing outside this list (archived since)
  // never becomes the hero; the grade still leads honestly.
  const heroEntry =
    continueEntry && subjectIds.has(continueEntry.subject.id) ? continueEntry : null;
  const heroKind = subjectsAllHeroKind({
    subjectCount: subjects.length,
    hasNextLesson: heroEntry !== null,
    hasActivity,
    assembling: props.assembling,
    hasLessons,
  });
  const groups = useMemo(
    () =>
      groupSubjectsAll({
        entries,
        heroSubjectId:
          heroKind === "continue" || heroKind === "first" ? (heroEntry?.subject.id ?? null) : null,
        hasGoal: track !== null,
      }),
    [entries, heroKind, heroEntry, track],
  );
  const favorites = subjects.filter((subject) => subject.isFavorite).length;
  const preparing =
    props.assembling || (props.assemblyProgress !== null && !props.assemblyProgress.complete);
  const barKind = subjectsAllBarKind({ favorites, preparing });

  const subjectAreas = [
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.settings,
  ];

  // Fixed bar above the island (focus-owned, pathname /study):
  // favorites/preparing summary + quiet Gerenciar + Catálogo, so
  // neither door waits at the end of the grade scroll. Zero
  // subjects: the empty state owns the action, no bar.
  const catalogRef = useRef(props.onOpenCatalog);
  catalogRef.current = props.onOpenCatalog;
  const manageRef = useRef(props.onManage);
  manageRef.current = props.onManage;
  const chrome = useMemo<QuestionChrome | null>(() => {
    if (subjects.length === 0) return null;
    return {
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("subjectsAllUi.catalogAction"),
        actionLabel: t("subjectsAllUi.catalogAction"),
        actionIcon: "compass-outline",
        summaryTitle:
          barKind === "preparing"
            ? t("subjectsAllUi.barPreparingTitle")
            : barKind === "favorites"
              ? t("declutter.manageBarFavorites", { count: favorites })
              : t("declutter.manageBarNone"),
        summarySubtitle:
          barKind === "preparing"
            ? t("subjectsAllUi.barPreparingSubtitle")
            : barKind === "favorites"
              ? t("subjectsAllUi.barFavoritesSubtitle")
              : t("subjectsAllUi.barNoneSubtitle"),
        busy: false,
        disabled: false,
        testID: "subjects-all-bar-catalog",
        onPress: () => catalogRef.current(),
        secondary: {
          label: t("declutter.manageSubjects"),
          actionLabel: t("subjectsAllUi.manageAction"),
          actionIcon: "tune",
          testID: "subjects-all-bar-manage",
          onPress: () => manageRef.current(),
        },
      },
    };
  }, [subjects.length, barKind, favorites, t]);
  useOwnedQuestionChrome(chrome);

  if (heroKind === "empty") {
    return (
      <EmptyState
        icon="compass-outline"
        title={t("subjectsAllUi.emptyTitle")}
        body={t("subjectsAllUi.emptyBody")}
        actionLabel={t("declutter.catalogExplore")}
        actionIcon="compass-outline"
        onAction={props.onOpenCatalog}
      />
    );
  }

  const heroDuration = (lesson: Lesson): string | null => {
    const parts = durationParts(lesson.durationSeconds);
    if (!parts) return null;
    return parts.hours > 0
      ? t("autoTrack.durationHours", { hours: parts.hours, minutes: parts.minutes })
      : t("autoTrack.durationMinutes", { minutes: parts.minutes });
  };
  const heroModuleLessons = heroEntry?.topic
    ? lessons
        .filter((lesson) => lesson.topicId === heroEntry.topic?.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    : [];
  const heroLessonIndex = heroEntry
    ? heroModuleLessons.findIndex((lesson) => lesson.id === heroEntry.lesson.id)
    : -1;
  const heroModuleWatched = heroModuleLessons.filter((lesson) => lesson.completedAt).length;

  const heroCard =
    (heroKind === "continue" || heroKind === "first") && heroEntry ? (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.study}
        icon={
          heroEntry.topic
            ? profileModuleIcon(heroEntry.subject.name, heroEntry.topic.name, track)
            : profileSubjectIcon(heroEntry.subject, track)
        }
        badgeRow
        badgeLabel={[
          heroKind === "first"
            ? t("subjectsAllUi.heroFirstBadge", { subject: heroEntry.subject.name })
            : t("declutter.continueSubjectBadge", { subject: heroEntry.subject.name }),
          heroEntry.subject.isFavorite ? "★" : null,
        ]
          .filter(Boolean)
          .join(" ")}
        title={heroEntry.lesson.title}
        subtitle={[
          heroEntry.topic && heroLessonIndex >= 0
            ? t("declutter.moduleLessonOf", {
                module: heroEntry.topic.name,
                current: heroLessonIndex + 1,
                total: heroModuleLessons.length,
              })
            : heroEntry.topic?.name,
          heroDuration(heroEntry.lesson),
        ]
          .filter(Boolean)
          .join(" · ")}
        progress={
          heroModuleLessons.length > 0
            ? {
                value: heroModuleWatched / heroModuleLessons.length,
                label: t("declutter.moduleProgressLabel", {
                  watched: heroModuleWatched,
                  total: heroModuleLessons.length,
                }),
              }
            : undefined
        }
        ctaLabel={t(heroKind === "first" ? "declutter.startNow" : "declutter.watchNow")}
        footerLabel={heroKind === "first" ? t("subjectsAllUi.heroFirstFooter") : undefined}
        onPress={() => props.onWatchLesson(heroEntry.lesson)}
        accessibilityLabel={[
          t(heroKind === "first" ? "declutter.firstLessonBadge" : "declutter.continueWatching"),
          heroEntry.subject.name,
          heroEntry.lesson.title,
          heroEntry.subject.isFavorite ? t("subjectsAllUi.favoriteMarker") : null,
        ]
          .filter(Boolean)
          .join(". ")}
      />
    ) : heroKind === "preparing" ? (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.study}
        icon="progress-clock"
        badgeRow
        badgeLabel={t("declutter.preparingBadge")}
        title={
          props.assemblyProgress && props.assemblyProgress.totalModules > 0
            ? t("autoTrack.preparingModules", {
                done: props.assemblyProgress.watchableModules,
                total: props.assemblyProgress.totalModules,
              })
            : t("autoTrack.noLessonsYet")
        }
        subtitle={t(
          props.assemblyProgress && props.assemblyProgress.watchableModules > 0
            ? "declutter.preparingReadyBody"
            : "autoTrack.preparingBody",
        )}
      />
    ) : (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.study}
        icon="check-circle-outline"
        badgeRow
        badgeLabel={t("declutter.allDoneBadge")}
        title={t("declutter.allDoneHeroTitle")}
        subtitle={t("declutter.allDoneHeroSubtitle")}
        ctaLabel={t("declutter.goPracticeCta")}
        onPress={props.onGoPractice}
        accessibilityLabel={t("declutter.allDoneHeroTitle")}
      />
    );

  const grade = (groupEntries: GradeEntry[]) =>
    gradeRows(groupEntries).map((row) => (
      <CardRow key={row.map((entry) => entry.id).join("-")}>
        {row.map((entry) => (
          <SubjectTile
            key={entry.id}
            entry={entry}
            area={subjectAreas[entry.order % subjectAreas.length] ?? theme.areas.study}
            track={track}
            assembling={props.assembling}
            onOpen={() => props.onOpenSubject(entry.id)}
          />
        ))}
        {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
      </CardRow>
    ));

  const groupSection = (
    title: string,
    icon: "play-circle-outline" | "book-open" | "compass-outline",
    groupEntries: GradeEntry[],
    subtitle?: string,
  ) =>
    groupEntries.length > 0 ? (
      <View style={{ gap: 13 }}>
        <SectionHeader title={title} icon={icon} subtitle={subtitle} />
        {grade(groupEntries)}
      </View>
    ) : null;

  return (
    <View style={{ gap: 22 }}>
      {heroCard}
      {preparing && heroKind !== "preparing" && props.assemblyProgress ? (
        <AssemblyStatus progress={props.assemblyProgress} assembling={props.assembling} />
      ) : null}
      {groupSection(t("ux.subjectsContinuing"), "play-circle-outline", groups.continuing)}
      {groupSection(t("ux.subjectsNext"), "book-open", groups.toStart)}
      {groupSection(
        t("subjectsAllUi.outsideGoalTitle", { count: groups.outsideGoal.length }),
        "compass-outline",
        groups.outsideGoal,
        t("subjectsAllUi.outsideGoalPhrase"),
      )}
      {groups.completed.length > 0 ? (
        <View style={{ gap: 13 }}>
          <Pressable
            {...completedPress.handlers}
            testID={COMPLETED_TEST_ID}
            onPress={() => setCompletedOpen(!completedOpen)}
            accessibilityRole="button"
            accessibilityState={{ expanded: completedOpen }}
            accessibilityLabel={t(
              completedOpen ? "subjectsAllUi.completedHide" : "subjectsAllUi.completedShow",
              { count: groups.completed.length },
            )}
          >
            <Animated.View
              style={[
                completedPress.style,
                {
                  minHeight: 64,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: theme.spacing.md,
                  paddingHorizontal: theme.spacing.md,
                  paddingVertical: theme.spacing.sm,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  borderWidth: theme.effects.cardBorderWidth,
                  borderColor: theme.effects.translucent
                    ? theme.colors.glassBorder
                    : theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surfaceContainerLow,
                  overflow: "hidden",
                },
              ]}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: theme.shape.full,
                  backgroundColor: theme.colors.successContainer,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="check" size={20} color={theme.colors.onSuccessContainer} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.label + 2,
                    fontWeight: "800",
                  }}
                >
                  {t("subjectsAllUi.completedTitle", { count: groups.completed.length })}
                </Text>
                <Text
                  style={{
                    color: theme.colors.onSurfaceMuted,
                    fontSize: typography.caption + 1,
                    fontWeight: "500",
                  }}
                >
                  {t("subjectsAllUi.completedSubtitle")}
                </Text>
              </View>
              <Icon
                name={completedOpen ? "chevron-up" : "chevron-down"}
                size={24}
                color={theme.colors.onSurfaceMuted}
              />
            </Animated.View>
          </Pressable>
          {completedOpen ? grade(groups.completed) : null}
        </View>
      ) : null}
    </View>
  );
}
