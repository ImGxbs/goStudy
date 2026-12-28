/**
 * Module study home: each root topic of a subject is a ready-made
 * module — lessons in order with completion, progress bar,
 * questions count + start practice, flashcards due + review,
 * preparation status, "Completar módulo" for partial modules, and
 * the next-module suggestion by progress. Content arrives via the
 * auto-populate pipeline; this screen only studies it.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import {
  completeModules,
  loadModulePrepStatuses,
  type ModulePrepRecord,
} from "../../catalog/module-prep-service";
import { moduleProgress, nextModuleByProgress } from "../../catalog/module-prep-logic";
import { classifyRole, decodePathMeta, type LessonRole } from "../../catalog/lesson-path-logic";
import { loadPracticeData, type PracticeData } from "../../services/learning-service";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ListRow } from "../list-row";
import { ProgressBar } from "../progress-bar";
import { SpringCheck, Stepper } from "../quick-motion";
import {
  conceptConsolidations,
  enrichAttempts,
  prerequisiteRemediation,
} from "../../learning-science/slice4-logic";
import {
  nearMilestoneCandidates,
  nearMilestoneForModule,
} from "../../retention/honest-milestones-logic";
import { loadMasteryOverrides } from "../../refinement/refinement-service";
import type { MasteryOverride } from "../../refinement/refinement-logic";
import { NearMilestoneLine } from "../retention/honest-milestones";
import { PretestPanel } from "../learning-science/pretest-panel";
import { Notice } from "../learning/shared";
import { SummaryPanel } from "../refinement/ai-tools";
import { SectionHeader } from "../section-header";
import { ShareModuleButton } from "../refinement/slice-d-cards";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";
import { OpenResourcesPanel } from "./open-resources-panel";

export interface ModuleHomeProps {
  subject: Subject;
  topics: Topic[];
  lessons: Lesson[];
  onChanged: () => void;
  onToggleLesson: (lesson: Lesson) => void;
  onOpenLesson: (lesson: Lesson) => void;
}

export function ModuleHome({
  subject,
  topics,
  lessons,
  onChanged,
  onToggleLesson,
  onOpenLesson,
}: ModuleHomeProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [practice, setPractice] = useState<PracticeData | null>(null);
  const [overrides, setOverrides] = useState<Record<string, MasteryOverride>>({});
  const [statuses, setStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [busyTopic, setBusyTopic] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Visual audit: every module rendered fully expanded (lessons +
  // pretest + AI summary), so Revisão/manage was thousands of dp.
  // Only the next module starts expanded; others expand on tap.
  const [expandedOverride, setExpandedOverride] = useState<ReadonlySet<string> | null>(null);
  // Pilot D1: only the directly touched module animates; the
  // next module born open / changing by progress settles.
  const [animatedModuleId, setAnimatedModuleId] = useState<string | null>(null);
  const abort = useAbortOnUnmount();

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadPracticeData(), loadModulePrepStatuses(), loadMasteryOverrides()])
      .then(([data, loaded, loadedOverrides]) => {
        if (cancelled) return;
        setPractice(data);
        setStatuses(loaded);
        setOverrides(loadedOverrides);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [topics, lessons]);

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.lg },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    moduleCard: { gap: theme.spacing.sm },
  });

  const modules = useMemo(() => {
    const nowIso = new Date().toISOString();
    // Theory slice 4: per-module honest near milestone (same
    // mastery evidence; hidden when far/complete).
    const milestoneByTopic = new Map(
      nearMilestoneCandidates({
        subjects: [subject],
        topics,
        lessons,
        questions: practice?.questions ?? [],
        attempts: practice?.attempts ?? [],
        overrides,
        consolidations: practice
          ? conceptConsolidations(enrichAttempts(practice.attempts, practice.questions))
          : null,
      }).flatMap((candidate) => {
        const milestone = nearMilestoneForModule(candidate);
        return milestone ? [[candidate.topicId, milestone] as const] : [];
      }),
    );
    return topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((topic) => {
        const moduleLessons = lessons
          .filter((lesson) => lesson.topicId === topic.id)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
        const questions = (practice?.questions ?? []).filter(
          (question) => question.topicId === topic.id,
        );
        const flashcards = (practice?.flashcards ?? []).filter((card) => card.topicId === topic.id);
        return {
          topic,
          lessons: moduleLessons,
          questions: questions.length,
          flashcards,
          progress: moduleProgress({
            lessons: moduleLessons,
            questions: questions.length,
            flashcards,
            nowIso,
          }),
          status: statuses[topic.id] ?? null,
          nearMilestone: milestoneByTopic.get(topic.id) ?? null,
        };
      });
  }, [topics, lessons, practice, statuses, overrides, subject]);

  const next = nextModuleByProgress(modules);
  const isModuleExpanded = (topicId: string) =>
    expandedOverride ? expandedOverride.has(topicId) : next?.topic.id === topicId;
  const toggleModule = (topicId: string) => {
    setAnimatedModuleId(topicId);
    const base = new Set(expandedOverride ?? (next ? [next.topic.id] : []));
    if (base.has(topicId)) base.delete(topicId);
    else base.add(topicId);
    setExpandedOverride(base);
  };
  // Slice 4 prerequisite remediation suggestions for this subject
  // (repeated submodule errors -> revisit the prerequisite first).
  const remediation = useMemo(() => {
    if (!practice) return [];
    return prerequisiteRemediation({
      facts: enrichAttempts(practice.attempts, practice.questions),
      topics,
      lessons,
      questions: practice.questions,
    }).filter((entry) => entry.subjectId === subject.id);
  }, [practice, topics, lessons, subject.id]);
  if (modules.length === 0) return null;

  const doComplete = async (topicId: string) => {
    setBusyTopic(topicId);
    setMessage(null);
    try {
      const outcomes = await completeModules(
        locale,
        undefined,
        { subjectId: subject.id, topicId },
        { signal: abort.start() },
      );
      const totals = {
        lessons: outcomes.reduce((sum, outcome) => sum + outcome.lessonsAdded, 0),
        questions: outcomes.reduce((sum, outcome) => sum + outcome.questionsAdded, 0),
        flashcards: outcomes.reduce((sum, outcome) => sum + outcome.flashcardsAdded, 0),
      };
      setMessage(
        outcomes.length === 0 ? t("catalog.completeNone") : t("catalog.completeDone", totals),
      );
      setStatuses(await loadModulePrepStatuses());
      setPractice(await loadPracticeData());
      onChanged();
    } catch (error) {
      if (!isCancellation(error)) setMessage(t("catalog.error"));
    } finally {
      setBusyTopic(null);
    }
  };

  return (
    <View style={styles.sections}>
      <SectionHeader title={t("catalog.moduleHome")} icon="file-tree" />
      {next ? (
        <View style={styles.rowActions}>
          <Chip
            label={t("catalog.nextModuleLabel", {
              subject: subject.name,
              module: next.topic.name,
            })}
            icon={profileModuleIcon(subject.name, next.topic.name)}
            tone="primary"
          />
        </View>
      ) : null}
      {message ? (
        <View style={styles.rowActions}>
          <Chip label={message} icon="check-circle-outline" tone="success" />
        </View>
      ) : null}
      {modules.map((entry, index) => (
        <Card key={entry.topic.id}>
          <View style={styles.moduleCard}>
            <ListRow
              label={t("catalog.moduleOrder", { order: index + 1, name: entry.topic.name })}
              icon={profileModuleIcon(subject.name, entry.topic.name)}
              value={
                entry.status
                  ? t(
                      entry.status.status === "ready"
                        ? "catalog.statusReady"
                        : entry.status.status === "preparing"
                          ? "catalog.statusPreparing"
                          : "catalog.statusPartial",
                    )
                  : undefined
              }
              selected={next?.topic.id === entry.topic.id}
            />
            <ProgressBar
              value={entry.progress.fraction}
              accessibilityLabel={t("catalog.moduleProgress", {
                completed: entry.progress.lessonsCompleted,
                total: entry.progress.lessonsTotal,
              })}
              color={theme.colors.success}
              seenKey={["module", entry.topic.id].join(":")}
            />
            <Text style={styles.body}>
              {t("catalog.moduleProgress", {
                completed: entry.progress.lessonsCompleted,
                total: entry.progress.lessonsTotal,
              })}
            </Text>
            <Text style={styles.body}>
              {t("catalog.moduleCounts", {
                lessons: entry.progress.lessonsTotal,
                questions: entry.progress.questions,
                flashcards: entry.progress.flashcardsTotal,
              })}
            </Text>
            {entry.nearMilestone ? <NearMilestoneLine milestone={entry.nearMilestone} /> : null}
            {entry.lessons.some((lesson) => lesson.durationSeconds) ? (
              <Text style={styles.body}>
                {t("catalog.estimatedTime", {
                  minutes: Math.round(
                    entry.lessons.reduce((sum, lesson) => sum + (lesson.durationSeconds ?? 0), 0) /
                      60,
                  ),
                })}
              </Text>
            ) : null}
            {index > 0 ? (
              <Text style={styles.body}>
                {t("catalog.prerequisiteHint", { module: modules[index - 1]!.topic.name })}
              </Text>
            ) : null}
            <View style={styles.rowActions}>
              <AppButton
                label={t(isModuleExpanded(entry.topic.id) ? "ui.showLess" : "ui.showMore")}
                variant="ghost"
                icon="chevron-down"
                expanded={isModuleExpanded(entry.topic.id)}
                animateExpanded={animatedModuleId === entry.topic.id}
                onPress={() => toggleModule(entry.topic.id)}
              />
            </View>
            {/* Pilot D1: pretest + learning path are one logical
                accordion split by always-visible remediation
                notices — same groupId animates both together. */}
            <AccordionReveal
              expanded={isModuleExpanded(entry.topic.id)}
              animate={animatedModuleId === entry.topic.id}
              groupId={`module-home:${entry.topic.id}`}
              spacing={theme.spacing.sm}
            >
              {practice ? (
                <PretestPanel
                  subject={subject}
                  moduleTopic={entry.topic}
                  topics={topics}
                  questions={practice.questions}
                  attempts={practice.attempts}
                  moduleStarted={entry.progress.lessonsCompleted > 0}
                  onChanged={onChanged}
                />
              ) : null}
            </AccordionReveal>
            {remediation
              .filter(
                (suggestion) =>
                  suggestion.topicId === entry.topic.id ||
                  topics.some(
                    (topic) =>
                      topic.id === suggestion.topicId && topic.parentTopicId === entry.topic.id,
                  ),
              )
              .map((suggestion) => {
                const text = [
                  t("learningScience.remediationTitle"),
                  t("learningScience.remediationBody", {
                    wrong: suggestion.wrongCount,
                    graded: suggestion.gradedCount,
                    topic: suggestion.topicName,
                    prerequisite: suggestion.prerequisiteTopicName,
                  }),
                  suggestion.lessonTitle
                    ? t("learningScience.remediationLesson", {
                        title: suggestion.lessonTitle,
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(". ");
                return (
                  <Notice
                    origin="static"
                    key={suggestion.topicId}
                    tone="warning"
                    icon="compass-outline"
                    text={text}
                  />
                );
              })}
            <AccordionReveal
              expanded={isModuleExpanded(entry.topic.id)}
              animate={animatedModuleId === entry.topic.id}
              groupId={`module-home:${entry.topic.id}`}
              spacing={theme.spacing.sm}
              contentStyle={{ gap: theme.spacing.sm }}
            >
              <>
                <SectionHeader title={t("catalog.learningPath")} icon="play-box-multiple" />
                {entry.lessons.length > 0 ? (
                  <Stepper
                    accessibilityLabel={t("catalog.learningPath")}
                    current={(() => {
                      const next = entry.lessons.findIndex((lesson) => !lesson.completedAt);
                      return next === -1 ? entry.lessons.length - 1 : next;
                    })()}
                    steps={entry.lessons.map((lesson) => ({ id: lesson.id, label: lesson.title }))}
                  />
                ) : null}
                {entry.lessons.length === 0 ? (
                  <Text style={styles.body}>{t("catalog.noLessonsYet")}</Text>
                ) : (
                  entry.lessons.map((lesson, lessonIndex) => {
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
                    const showCheckpoint =
                      entry.progress.questions > 0 &&
                      (role === "exercises" ||
                        (role === "theory" &&
                          entry.lessons[lessonIndex + 1] !== undefined &&
                          (decodePathMeta(entry.lessons[lessonIndex + 1]!.description)?.role ??
                            classifyRole(entry.lessons[lessonIndex + 1]!.title)) !== "theory"));
                    return (
                      <View key={lesson.id}>
                        <ListRow
                          label={t("catalog.pathStepTitle", {
                            step: meta?.step ?? lessonIndex + 1,
                            title: lesson.title,
                          })}
                          subtitle={[
                            roleLabel,
                            meta?.submoduleName,
                            lesson.completedAt ? t("catalog.lessonDone") : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          icon={lesson.completedAt ? "check-circle" : "play-circle-outline"}
                          onPress={() => onOpenLesson(lesson)}
                        />
                        {showCheckpoint ? (
                          <View style={styles.rowActions}>
                            <Chip
                              label={t("catalog.practiceCheckpoint")}
                              icon="target"
                              tone="primary"
                              onPress={() =>
                                router.navigate({
                                  pathname: "/practice",
                                  params: {
                                    section: "bank",
                                    moduleSubjectId: subject.id,
                                    moduleTopicId: entry.topic.id,
                                  },
                                })
                              }
                            />
                          </View>
                        ) : null}
                        <View style={styles.rowActions}>
                          <SpringCheck
                            checked={lesson.completedAt !== null}
                            label={lesson.title}
                            onPress={() => onToggleLesson(lesson)}
                          />
                          <Chip
                            label={
                              lesson.completedAt
                                ? t("catalog.lessonDone")
                                : t("catalog.markLessonDone")
                            }
                            icon={lesson.completedAt ? "check" : "circle-outline"}
                            selected={lesson.completedAt !== null}
                            onPress={() => onToggleLesson(lesson)}
                          />
                        </View>
                      </View>
                    );
                  })
                )}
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
                  onSaved={onChanged}
                />
                <OpenResourcesPanel subjectName={subject.name} moduleName={entry.topic.name} />
              </>
            </AccordionReveal>
            <View style={styles.rowActions}>
              <AppButton
                label={t("catalog.startPractice")}
                variant="primary"
                icon="help-circle-outline"
                disabled={entry.progress.questions === 0}
                onPress={() =>
                  router.navigate({
                    pathname: "/practice",
                    params: {
                      section: "bank",
                      moduleSubjectId: subject.id,
                      moduleTopicId: entry.topic.id,
                    },
                  })
                }
              />
              <AppButton
                label={t("catalog.reviewFlashcards", { count: entry.progress.flashcardsDue })}
                variant="tonal"
                icon="cards-outline"
                disabled={entry.progress.flashcardsTotal === 0}
                onPress={() =>
                  router.navigate({ pathname: "/practice", params: { section: "flashcards" } })
                }
              />
              <AppButton
                label={t(
                  entry.status?.status === "ready"
                    ? "catalog.reassembleModule"
                    : "catalog.completeModule",
                )}
                variant="secondary"
                icon="refresh"
                busy={busyTopic === entry.topic.id}
                onPress={() => void doComplete(entry.topic.id)}
              />
              <ShareModuleButton subjectId={subject.id} topicId={entry.topic.id} />
            </View>
          </View>
        </Card>
      ))}
    </View>
  );
}
