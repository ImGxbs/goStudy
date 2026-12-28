/**
 * R1.4 Automatic error notebook: every still-active wrong question
 * grouped by subject/module/topic, with the correct answer and
 * explanation (post-answer context only), next return date and
 * one-tap re-practice of the group. Mastered questions leave on
 * their own (R1.3: right twice in a row).
 */
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore } from "../../store/ui-store";
import type { AnswerDraft } from "../../services/learning-logic";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import {
  loadAttemptsByIds,
  loadRefinementData,
  type RefinementData,
} from "../../refinement/refinement-service";
import { useTheme } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EmptyState } from "../empty-state";
import { QuestionAnnotationBar } from "../learning/annotation";
import { AnswerKeyView } from "../learning/answer-input";
import { Notice, QuestionMeta, useLearningStyles } from "../learning/shared";
import { MetaLine } from "../meta-line";
import { RichText } from "../rich-text";
import { InlineLoading } from "../skeleton";
import { SectionHeader } from "../section-header";
import { TutorPanel } from "./ai-tools";
import { QuestionRunner } from "./runners";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

export function ErrorNotebookSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<RefinementData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [repractice, setRepractice] = useState<Question[] | null>(null);
  const [resumeInitial, setResumeInitial] = useState<{
    index: number;
    drafts: Record<string, AnswerDraft>;
    attempts: Record<string, import("@study-platform/core").Attempt>;
  } | null>(null);
  const [closing, setClosing] = useState<{
    correct: number;
    total: number;
    repairedCount: number;
    correctedTrap: string | null;
  } | null>(null);
  const [expanded, setExpanded] = usePreservedState<string | null>("errors:expanded", null);
  // Pilot D1: only the touched group animates; the previously
  // open group (and a restored expansion) settles instantly.
  const [animatedGroupKey, setAnimatedGroupKey] = useState<string | null>(null);
  const [visibleByGroup, setVisibleByGroup] = useState<Record<string, number>>({});

  const reload = useCallback(async () => {
    const loaded = await loadRefinementData();
    setData(loaded);
    setLoadFailed(loaded === null);
  }, []);
  useEffect(() => {
    reload().catch(() => setLoadFailed(true));
  }, [reload]);

  // R1.2: reopen an unfinished group re-practice exactly.
  useEffect(() => {
    if (!data || repractice) return;
    let cancelled = false;
    void (async () => {
      const resume = await loadResumeStateRaw().catch(() => null);
      if (cancelled || !resume || resume.kind !== "practice" || resume.mode !== "errors") {
        return;
      }
      const byId = new Map(data.questions.map((q) => [q.id, q]));
      const questions = resume.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      if (questions.length === 0) return;
      const attempts = await loadAttemptsByIds(Object.values(resume.attemptIds)).catch(() => ({}));
      if (cancelled) return;
      setResumeInitial({
        index: resume.index,
        drafts: resume.drafts as Record<string, AnswerDraft>,
        attempts,
      });
      setRepractice(questions);
    })();
    return () => {
      cancelled = true;
    };
  }, [data?.profileId]);

  if (!data) {
    return loadFailed ? (
      <EmptyState
        icon="alert-circle-outline"
        title={t("refinement.errorGeneric")}
        body={t("practice.noProfileBody")}
        actionLabel={t("practice.modes.retry")}
        onAction={() => void reload().catch(() => setLoadFailed(true))}
      />
    ) : (
      <Card>
        <InlineLoading label={t("ui.loading")} />
      </Card>
    );
  }

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(new Date(iso));

  if (repractice) {
    return (
      <View style={styles.sections}>
        <SectionHeader title={t("refinement.errorsTitle")} icon="book-refresh-outline" />
        <QuestionRunner
          questions={repractice}
          subjectName={subjectName}
          topicName={topicName}
          feedback="immediate"
          initial={resumeInitial ?? undefined}
          onProgress={(progress) =>
            saveResumeStateSoon({
              kind: "practice",
              mode: "errors",
              selection: {},
              questionIds: repractice.map((q) => q.id),
              index: progress.index,
              drafts: progress.drafts as Record<string, unknown>,
              attemptIds: progress.attemptIds,
              examId: null,
              startedAt: new Date().toISOString(),
              timeLimitSeconds: null,
              partial: false,
              targetCount: repractice.length,
              dateKey: null,
              updatedAt: new Date().toISOString(),
            })
          }
          onFinish={(attempts, meta) => {
            saveResumeStateSoon(null);
            // Theory slice 8: peak-end closing for the re-practice;
            // every correct here corrected a notebook question.
            setClosing({
              correct: repractice.filter((question) => attempts[question.id]?.isCorrect === true)
                .length,
              total: repractice.length,
              repairedCount: meta.repairedIds.length,
              correctedTrap: Object.values(meta.repairedTraps)[0] ?? null,
            });
            setRepractice(null);
            setResumeInitial(null);
            void reload();
          }}
          onQuit={() => {
            setRepractice(null);
            void reload();
          }}
        />
      </View>
    );
  }

  if (closing) {
    return (
      <View style={styles.sections}>
        <SectionHeader title={t("refinement.errorsTitle")} icon="book-refresh-outline" />
        <PeakEndClosingCard
          closing={peakEndClosing({
            correct: closing.correct,
            total: closing.total,
            repairedCount: closing.repairedCount,
            correctedTrap: closing.correctedTrap,
            correctedCount: closing.correct,
          })}
          nextLabel={t("refinement.errorsTitle")}
          onNext={() => setClosing(null)}
        />
      </View>
    );
  }

  const dueCount = data.notebookGroups.reduce((sum, group) => sum + group.dueCount, 0);
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("refinement.errorsTitle")}
        icon="book-refresh-outline"
        subtitle={
          data.notebookCount > 0
            ? t("refinement.errorsSubtitle", { count: data.notebookCount, due: dueCount })
            : undefined
        }
      />
      {data.notebookCount === 0 ? (
        <EmptyState
          icon="check-circle-outline"
          title={t("refinement.errorsEmptyTitle")}
          body={t("refinement.errorsEmptyBody")}
        />
      ) : (
        <>
          <Notice
            tone="primary"
            icon="information-outline"
            text={t("refinement.errorsResolvedHint")}
          />
          {[...data.notebookGroups]
            .sort(
              (a, b) =>
                b.dueCount - a.dueCount ||
                b.entries.filter((entry) => entry.highConfidenceError).length -
                  a.entries.filter((entry) => entry.highConfidenceError).length ||
                b.entries.reduce((sum, entry) => sum + entry.wrongCount, 0) -
                  a.entries.reduce((sum, entry) => sum + entry.wrongCount, 0),
            )
            .map((group) => {
              const questions = group.entries
                .map((entry) => data.questions.find((q) => q.id === entry.questionId))
                .filter((q): q is Question => Boolean(q));
              const isExpanded = expanded === group.key;
              return (
                <Card key={group.key}>
                  <SectionHeader
                    title={[subjectName(group.subjectId), topicName(group.moduleTopicId)]
                      .filter(Boolean)
                      .join(" · ")}
                    icon={
                      topicName(group.moduleTopicId)
                        ? profileModuleIcon(
                            subjectName(group.subjectId),
                            topicName(group.moduleTopicId)!,
                          )
                        : profileSubjectIcon({ name: subjectName(group.subjectId) })
                    }
                    subtitle={
                      group.topicId && group.topicId !== group.moduleTopicId
                        ? (topicName(group.topicId) ?? undefined)
                        : undefined
                    }
                  />
                  <MetaLine
                    parts={[
                      t("refinement.errorsGroupCount", { count: group.entries.length }),
                      group.dueCount > 0 ? t("refinement.errorsDue") : null,
                    ]}
                  />
                  <View style={styles.actions}>
                    <View>
                      <AppButton
                        label={t("refinement.errorsRepractice")}
                        icon="target"
                        variant="primary"
                        onPress={() => setRepractice(questions.slice(0, 20))}
                      />
                    </View>
                    <View>
                      <AppButton
                        label={t(isExpanded ? "ui.showLess" : "ui.showMore")}
                        icon="chevron-down"
                        expanded={isExpanded}
                        animateExpanded={animatedGroupKey === group.key}
                        variant="secondary"
                        onPress={() => {
                          setAnimatedGroupKey(group.key);
                          setExpanded(isExpanded ? null : group.key);
                        }}
                      />
                    </View>
                  </View>
                  <AccordionReveal
                    expanded={isExpanded}
                    animate={animatedGroupKey === group.key}
                    spacing={theme.spacing.sm}
                    contentStyle={{ gap: theme.spacing.sm }}
                  >
                    {group.entries.slice(0, visibleByGroup[group.key] ?? 5).map((entry) => {
                      const question = data.questions.find((q) => q.id === entry.questionId);
                      if (!question) return null;
                      return (
                        <View key={entry.questionId} style={styles.subCard}>
                          <QuestionMeta
                            question={question}
                            subject={subjectName(question.subjectId)}
                            extra={[
                              t("refinement.errorsWrongCount", { count: entry.wrongCount }),
                              entry.due
                                ? t("refinement.errorsDue")
                                : entry.dueAt
                                  ? t("refinement.errorsNextReturn", {
                                      date: formatDate(entry.dueAt),
                                    })
                                  : null,
                              entry.correctStreak === 1 ? t("refinement.errorsOneCorrect") : null,
                              entry.highConfidenceError
                                ? t("learningScience.hypercorrectionChip")
                                : null,
                              entry.reason === "confirm"
                                ? t("learningScience.confirmMasteryChip")
                                : null,
                              entry.spacedCorrectSessions > 0
                                ? t("learningScience.consolidationChip", {
                                    sessions: entry.spacedCorrectSessions,
                                  })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          />
                          {entry.lastWrongAt ? (
                            <Text style={styles.caption}>
                              {t("refinement.errorsLastWrong", {
                                date: formatDate(entry.lastWrongAt),
                              })}
                            </Text>
                          ) : null}
                          <RichText text={question.prompt} style={styles.prompt} />
                          {/* Post-answer context: gabarito + explanation. */}
                          <AnswerKeyView question={question} />
                          {/* R2.12: bookmark + personal note in the notebook. */}
                          <QuestionAnnotationBar
                            question={question}
                            noteVisible
                            onChanged={() => void reload()}
                          />
                          <TutorPanel
                            question={question}
                            attempt={data.latestAttemptByQuestion.get(question.id) ?? null}
                            subjectName={subjectName(question.subjectId)}
                            topicName={topicName(question.topicId)}
                          />
                        </View>
                      );
                    })}
                    {group.entries.length > (visibleByGroup[group.key] ?? 5) ? (
                      <AppButton
                        label={[
                          t("ui.showMore"),
                          t("ui.showingCount", {
                            shown: Math.min(visibleByGroup[group.key] ?? 5, group.entries.length),
                            total: group.entries.length,
                          }),
                        ].join(" · ")}
                        icon="chevron-down"
                        variant="tonal"
                        onPress={() =>
                          setVisibleByGroup((current) => ({
                            ...current,
                            [group.key]: (current[group.key] ?? 5) + 5,
                          }))
                        }
                      />
                    ) : null}
                  </AccordionReveal>
                </Card>
              );
            })}
        </>
      )}
    </View>
  );
}
