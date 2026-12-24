/**
 * Slice 4 pre-test before theory: 2-3 unscored "chute sem medo"
 * items at a new module's start. Never gates the lessons (skip is
 * one tap and remembered), answers only after each attempt, and a
 * variant is re-asked later through Revisar/Estudar agora spaced
 * return (pretestState in slice4-logic). Pretest attempts are
 * excluded from mastery/estimates/Elo/error return.
 */
import { useEffect, useMemo, useState } from "react";
import {
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt, Question, Subject, Topic } from "@study-platform/core";

import { drawPretest, enrichAttempts, pretestState } from "../../learning-science/slice4-logic";
import { loadPretestSkipped, skipPretest } from "../../learning-science/slice4-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useLearningStyles } from "../learning/shared";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { QuestionRunner } from "../refinement/runners";
import { SectionHeader } from "../section-header";

export interface PretestPanelProps {
  subject: Subject;
  moduleTopic: Topic;
  topics: Topic[];
  questions: Question[];
  attempts: Attempt[];
  /** Module already started (lessons done): no pretest anymore. */
  moduleStarted: boolean;
  onChanged: () => void;
}

export function PretestPanel({
  subject,
  moduleTopic,
  topics,
  questions,
  attempts,
  moduleStarted,
  onChanged,
}: PretestPanelProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [skipped, setSkipped] = useState<boolean | null>(null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadPretestSkipped()
      .then((set) => {
        if (!cancelled) setSkipped(set.has(moduleTopic.id));
      })
      .catch((error) => {
        logBestEffortFailure("pretest_skipped_load_failed", error);
        if (!cancelled) setSkipped(false);
      });
    return () => {
      cancelled = true;
    };
  }, [moduleTopic.id]);

  const topicIds = useMemo(
    () =>
      new Set([
        moduleTopic.id,
        ...topics
          .filter((topic) => topic.parentTopicId === moduleTopic.id)
          .map((topic) => topic.id),
      ]),
    [moduleTopic.id, topics],
  );
  const done = useMemo(() => {
    const state = pretestState({
      facts: enrichAttempts(attempts, questions),
      questions,
      topics,
      nowIso: new Date().toISOString(),
    });
    return state.doneModuleIds.has(moduleTopic.id);
  }, [attempts, questions, topics, moduleTopic.id]);
  const drawn = useMemo(
    () =>
      drawPretest(questions, {
        topicIds,
        attemptedQuestionIds: new Set(attempts.map((attempt) => attempt.questionId)),
        seed: `pretest:${moduleTopic.id}`,
      }),
    [questions, topicIds, attempts, moduleTopic.id],
  );

  if (moduleStarted || skipped === null || skipped || drawn.length === 0) return null;
  if (done && !finished) return null;

  const topicName = (id: string | null) =>
    id ? (topics.find((topic) => topic.id === id)?.name ?? null) : null;

  return (
    <Card>
      <View style={styles.actions}>
        <SectionHeader title={t("learningScience.pretestTitle")} icon="lightbulb-outline" />
        <View style={styles.rowActions}>
          <Chip label={t("learningScience.pretestUnscored")} icon="check" tone="primary" />
        </View>
        {finished ? (
          <Text style={styles.body}>{t("learningScience.pretestDone")}</Text>
        ) : running ? (
          <QuestionRunner
            questions={drawn}
            subjectName={() => subject.name}
            topicName={topicName}
            feedback="immediate"
            attemptContext="pretest"
            finishLabel={t("learningScience.pretestDone")}
            onFinish={() => {
              setRunning(false);
              setFinished(true);
              onChanged();
            }}
            onQuit={() => setRunning(false)}
          />
        ) : (
          <>
            <Text style={styles.body}>
              {t("learningScience.pretestBody", { count: drawn.length })}
            </Text>
            <View style={styles.gridRow}>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("learningScience.pretestStart")}
                  icon="play"
                  variant="primary"
                  onPress={() => setRunning(true)}
                />
              </View>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("learningScience.pretestSkip")}
                  icon="chevron-right"
                  variant="ghost"
                  onPress={() => {
                    setSkipped(true);
                    skipPretest(moduleTopic.id).catch((error) =>
                      logBestEffortFailure("pretest_skip_save_failed", error),
                    );
                  }}
                />
              </View>
            </View>
          </>
        )}
      </View>
    </Card>
  );
}
