/**
 * Subject screen (UX refinement, docs/UX-REFINEMENT.md): opens
 * anchored at the current lesson (~35% viewport), only the current
 * module expanded, completed modules as one-line summaries, future
 * modules as collapsed headers (expandable, never locked),
 * completed lessons as compact rows, 16:9 lesson thumbs with a
 * state progress strip, state as a meta caption line (não iniciado /
 * em andamento / concluído / revisar from practice errors) and
 * x/y progress bars at lesson/module/subject level. The shell
 * (Screen) renders the sticky current-module header and the
 * floating "Voltar à aula atual" pill from the measured anchor
 * reported via onAnchorChange. One tap opens the lesson; practice
 * and subject-scoped flashcards are secondary actions.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import { durationParts, subjectProgress } from "../../catalog/auto-track-logic";
import { trackById } from "../../catalog/catalog-logic";
import { classifyRole, decodePathMeta, type LessonRole } from "../../catalog/lesson-path-logic";
import type { ModulePrepRecord } from "../../catalog/module-prep-service";
import { usePressMotion } from "../../motion";
import { loadReviewTopicIds } from "../../refinement/refinement-service";
import { useTheme, useTypography } from "../../theme-context";
import {
  defaultExpandedModuleIds,
  lessonState,
  moduleState,
  toggleExpanded,
  type LessonState,
  type ModuleState,
} from "../../ux/ux-logic";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { MetaLine } from "../meta-line";
import { accentBadge, typeRoles } from "../ui-rhythm";
import { Icon, type IconName } from "../icon";
import { ProgressBar } from "../progress-bar";
import { SummaryPanel } from "../refinement/ai-tools";
import { MasteryPlacementSection } from "../refinement/mastery-placement";
import { useScreenScroll, type MeasurableNode, type ScreenAnchor } from "../screen";
import { ShareModuleButton } from "../refinement/slice-d-cards";
import { SubjectBadge } from "../subject-badge";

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
  /** Teia handoff: expand exactly this module on arrival. */
  focusModuleName?: string | null;
  onOpenLesson: (lesson: Lesson) => void;
  onToggleLesson: (lesson: Lesson) => void;
  /** Measured current-lesson anchor for the shell pill/sticky. */
  onAnchorChange?: ((info: SubjectAnchorInfo) => void) | undefined;
}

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

function LessonRow({
  lesson,
  step,
  isCurrent,
  state,
  subject,
  topicName,
  rowRef,
  onOpenLesson,
  onToggleLesson,
}: {
  lesson: Lesson;
  step: number;
  isCurrent: boolean;
  state: LessonState;
  subject: Subject;
  topicName: string | null;
  rowRef?: ((node: MeasurableNode | null) => void) | undefined;
  onOpenLesson: (lesson: Lesson) => void;
  onToggleLesson: (lesson: Lesson) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const [thumbFailed, setThumbFailed] = useState(false);
  const stateLabel = useStateLabel(state);
  const meta = decodePathMeta(lesson.description);
  const role: LessonRole = meta?.role ?? classifyRole(lesson.title);
  const roleLabel = t(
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
  const duration = durationParts(lesson.durationSeconds);
  const durationLabel = duration
    ? duration.hours > 0
      ? t("autoTrack.durationHours", duration)
      : t("autoTrack.durationMinutes", { minutes: duration.minutes })
    : null;
  const watched = state === "completed";
  const compact = watched && !isCurrent;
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
    t("catalog.pathStepTitle", { step, title: lesson.title }),
    stateLabel,
    isCurrent ? t("ux.currentLessonLabel") : null,
    roleLabel,
    durationLabel,
    lesson.videoReplacedAt ? t("study.videoReplacedChip") : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <View ref={(node) => rowRef?.(node as unknown as MeasurableNode | null)} collapsable={false}>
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
            <Text style={styles.title}>
              {t("catalog.pathStepTitle", { step, title: lesson.title })}
            </Text>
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
      {isCurrent ? (
        <SummaryPanel
          scope="lesson"
          id={lesson.id}
          subjectId={subject.id}
          subjectName={subject.name}
          topicId={lesson.topicId}
          topicName={topicName}
          title={lesson.title}
          description={lesson.description}
        />
      ) : null}
    </View>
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
  const screenScroll = useScreenScroll();
  const track = trackId ? trackById(trackId) : null;
  const progress = useMemo(
    () => subjectProgress(subject, topics, lessons, track),
    [subject, topics, lessons, track],
  );
  const currentLessonId = highlightLessonId ?? progress.nextLesson?.id ?? null;
  const currentTopicId =
    progress.modules.find((entry) => entry.lessons.some((lesson) => lesson.id === currentLessonId))
      ?.topic.id ??
    progress.currentModule?.id ??
    null;

  const moduleStates = useMemo(() => {
    const map = new Map<string, ModuleState>();
    for (const entry of progress.modules) {
      map.set(
        entry.topic.id,
        moduleState({
          lessonsTotal: entry.lessons.length,
          lessonsCompleted: entry.lessons.filter((l) => l.completedAt).length,
          hasActivity: entry.lessons.some((l) => l.lastOpenedAt),
          isCurrentModule: entry.topic.id === currentTopicId && progress.nextLesson !== null,
        }),
      );
    }
    return map;
  }, [progress, currentTopicId]);

  const focusTopicId = focusModuleName
    ? (progress.modules.find((entry) => entry.topic.name === focusModuleName)?.topic.id ?? null)
    : null;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() =>
    focusTopicId
      ? new Set([focusTopicId])
      : defaultExpandedModuleIds(
          progress.modules.map((entry) => ({
            topicId: entry.topic.id,
            state:
              entry.topic.id === currentTopicId && progress.nextLesson !== null
                ? ("current" as const)
                : ("future" as const),
          })),
        ),
  );
  // Pilot D1: only the module toggled by direct touch animates;
  // arrival (Teia/current) mounts settled and the programmatic
  // collapse on advancing settles instantly (animate=false).
  const [animatedModuleId, setAnimatedModuleId] = useState<string | null>(null);
  // Advancing to a new current module collapses the finished one.
  const previousCurrentRef = useRef(currentTopicId);
  useEffect(() => {
    if (focusTopicId) return;
    if (previousCurrentRef.current === currentTopicId) return;
    previousCurrentRef.current = currentTopicId;
    setAnimatedModuleId(null);
    setExpanded(new Set(currentTopicId ? [currentTopicId] : []));
  }, [currentTopicId, focusTopicId]);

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

  // Anchor measurement for the shell: current lesson row + current
  // module header. Re-measured after expansion/layout settles; the
  // nonce (subject+lesson) gates the one-time landing scroll.
  const currentRowRef = useRef<MeasurableNode | null>(null);
  const currentHeaderRef = useRef<MeasurableNode | null>(null);
  const anchorNonce = `${subject.id}:${currentLessonId ?? "none"}`;
  useEffect(() => {
    if (!onAnchorChange || !screenScroll) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const [row, header] = await Promise.all([
          screenScroll.measureAnchor(currentRowRef.current),
          screenScroll.measureAnchor(currentHeaderRef.current),
        ]);
        if (cancelled) return;
        onAnchorChange({
          anchor: row ? { ...row, nonce: anchorNonce } : null,
          stickyLabel: progress.currentModule?.name ?? null,
          stickyAfterY: header ? header.y + header.height : Number.POSITIVE_INFINITY,
        });
      })();
    }, 420);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [onAnchorChange, screenScroll, anchorNonce, expanded, progress.currentModule]);

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.md },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    moduleCard: { gap: theme.spacing.sm },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    moduleHeader: {
      minHeight: 56,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: theme.spacing.md,
    },
    // Long module names keep >=55% width; the state chip wraps
    // below instead of squeezing the title syllable-by-syllable.
    moduleTexts: { flex: 1, minWidth: "55%", gap: 2 },
    moduleTitle: { color: theme.colors.onSurface, ...typeRoles(typography).section },
    moduleMeta: { color: theme.colors.onSurfaceMuted, ...typeRoles(typography).meta },
  });

  const moduleStateLabel = (state: ModuleState, topicId: string): string | null => {
    if (reviewTopics.has(topicId) && state !== "completed") return t("ux.stateReview");
    switch (state) {
      case "completed":
        return t("catalog.lessonDone");
      case "current":
      case "inProgress":
        return t("ux.stateInProgress");
      case "future":
        return t("ux.stateNotStarted");
      case "empty":
        return null;
    }
  };

  return (
    <View style={styles.sections}>
      {/* Screen header already titles the subject + integrates
          back; only the tap hint remains, as a caption line. */}
      <MetaLine parts={[t("autoTrack.tapSubjectHint")]} />
      <Card>
        <View style={styles.moduleCard}>
          <Text style={styles.body}>
            {progress.allWatched
              ? t("autoTrack.allWatched")
              : t("ux.lessonsProgress", {
                  watched: progress.lessonsWatched,
                  total: progress.lessonsTotal,
                })}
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
          {progress.nextLesson ? (
            <AppButton
              label={t("autoTrack.continueWatching")}
              variant="cta"
              icon="play"
              onPress={() => onOpenLesson(progress.nextLesson!)}
            />
          ) : null}
          <View style={styles.rowActions}>
            <AppButton
              label={t("autoTrack.practiceSubject")}
              variant="tonal"
              icon="help-circle-outline"
              onPress={() =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "bank", moduleSubjectId: subject.id },
                })
              }
            />
            <AppButton
              label={t("declutter.reviewFlashcards")}
              accessibilityLabel={t("ux.flashcardsOfSubject", { subject: subject.name })}
              variant="secondary"
              icon="cards-outline"
              onPress={() =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "flashcards", moduleSubjectId: subject.id },
                })
              }
            />
            <ShareModuleButton subjectId={subject.id} topicId={null} />
          </View>
        </View>
      </Card>

      {progress.modules.length === 0 ? (
        <Card>
          <Text style={styles.body}>{t("autoTrack.modulePreparing")}</Text>
        </Card>
      ) : (
        progress.modules.map((entry, moduleIndex) => {
          const status = statuses[entry.topic.id]?.status ?? null;
          const state = moduleStates.get(entry.topic.id) ?? "future";
          const isExpanded = expanded.has(entry.topic.id);
          const watched = entry.lessons.filter((l) => l.completedAt).length;
          const preparing =
            entry.lessons.length === 0 &&
            (assembling || status === "preparing" || status === "partial" || status === null);
          const preparingMore = entry.lessons.length > 0 && assembling && status !== "ready";
          const isCurrentModule = entry.topic.id === currentTopicId;
          return (
            <Card key={entry.topic.id}>
              <View style={styles.moduleCard}>
                <View
                  ref={
                    isCurrentModule
                      ? (node) => {
                          currentHeaderRef.current = node as unknown as MeasurableNode | null;
                        }
                      : undefined
                  }
                  collapsable={false}
                >
                  <Pressable
                    style={styles.moduleHeader}
                    onPress={() => {
                      setAnimatedModuleId(entry.topic.id);
                      setExpanded((prev) => toggleExpanded(prev, entry.topic.id));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={[
                      t("catalog.moduleOrder", {
                        order: moduleIndex + 1,
                        name: entry.topic.name,
                      }),
                      t("ux.lessonsProgress", { watched, total: entry.lessons.length }),
                      t(isExpanded ? "ux.moduleCollapseHint" : "ux.moduleExpandHint"),
                    ].join(". ")}
                    accessibilityState={{ expanded: isExpanded }}
                  >
                    <SubjectBadge
                      subjectName={subject.name}
                      storedIcon={subject.icon}
                      moduleName={entry.topic.name}
                      size={40}
                    />
                    <View style={styles.moduleTexts}>
                      <Text style={styles.moduleTitle}>
                        {t("catalog.moduleOrder", {
                          order: moduleIndex + 1,
                          name: entry.topic.name,
                        })}
                      </Text>
                      <Text style={styles.moduleMeta}>
                        {[
                          t("ux.lessonsProgress", { watched, total: entry.lessons.length }),
                          moduleStateLabel(state, entry.topic.id),
                          isExpanded ? null : t("ux.moduleExpandHint"),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                    <AccordionChevron
                      expanded={isExpanded}
                      animate={animatedModuleId === entry.topic.id}
                      size={24}
                      color={theme.colors.onSurfaceMuted}
                    />
                  </Pressable>
                </View>
                <ProgressBar
                  value={entry.lessons.length === 0 ? 0 : watched / entry.lessons.length}
                  accessibilityLabel={t("ux.lessonsProgress", {
                    watched,
                    total: entry.lessons.length,
                  })}
                  color={theme.colors.success}
                  seenKey={["module", entry.topic.id].join(":")}
                />
                <AccordionReveal
                  expanded={isExpanded}
                  animate={animatedModuleId === entry.topic.id}
                  spacing={theme.spacing.sm}
                  contentStyle={{ gap: theme.spacing.sm }}
                >
                  {entry.lessons.length === 0 ? (
                    <MetaLine
                      parts={[t(preparing ? "autoTrack.modulePreparing" : "catalog.noLessonsYet")]}
                    />
                  ) : (
                    entry.lessons.map((lesson, lessonIndex) => (
                      <LessonRow
                        key={lesson.id}
                        lesson={lesson}
                        step={decodePathMeta(lesson.description)?.step ?? lessonIndex + 1}
                        isCurrent={lesson.id === currentLessonId}
                        state={lessonState({
                          completedAt: lesson.completedAt,
                          lastOpenedAt: lesson.lastOpenedAt,
                          needsReview: reviewTopics.has(entry.topic.id),
                        })}
                        subject={subject}
                        topicName={entry.topic.name}
                        rowRef={
                          lesson.id === currentLessonId
                            ? (node) => {
                                currentRowRef.current = node;
                              }
                            : undefined
                        }
                        onOpenLesson={onOpenLesson}
                        onToggleLesson={onToggleLesson}
                      />
                    ))
                  )}
                  {preparingMore ? (
                    <MetaLine parts={[t("autoTrack.moduleAssemblingMore")]} />
                  ) : null}
                  {/* One summary only: the current lesson already
                    renders its lesson summary above; the module
                    summary shows only when that lesson is not in
                    this module (e.g. a highlighted lesson
                    elsewhere), never stacked under it. */}
                  {state === "current" &&
                  !entry.lessons.some((lesson) => lesson.id === currentLessonId) ? (
                    <SummaryPanel
                      scope="module"
                      id={entry.topic.id}
                      subjectId={subject.id}
                      subjectName={subject.name}
                      topicId={entry.topic.id}
                      topicName={entry.topic.name}
                      title={entry.topic.name}
                      lessonTitles={entry.lessons.map((lesson) => lesson.title)}
                      submoduleNames={[
                        ...new Set(
                          entry.lessons
                            .map((lesson) => decodePathMeta(lesson.description)?.submoduleName)
                            .filter((name): name is string => Boolean(name)),
                        ),
                      ]}
                    />
                  ) : null}
                </AccordionReveal>
              </View>
            </Card>
          );
        })
      )}
      <MasteryPlacementSection subjectId={subject.id} />
    </View>
  );
}
