/**
 * Automation-first suggestion card: Praticar/Planejamento suggest
 * the next module BY PROGRESS (first module whose lessons are not
 * all completed) with one-tap actions into its ready-made content
 * — practice its questions, review its flashcards, or complete it
 * if content is still partial. No manual setup, no preview walls.
 * Renders nothing when the profile has no subjects/topics yet.
 */
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Subject, Topic } from "@study-platform/core";

import { moduleProgress, nextModuleByProgress } from "../../catalog/module-prep-logic";
import {
  completeModules,
  loadModulePrepStatuses,
  type ModulePrepRecord,
} from "../../catalog/module-prep-service";
import { loadStudyData } from "../../services/content-service";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { SectionHeader } from "../section-header";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";

export function NextModuleSuggestion({
  subjects,
  topics,
  variant,
  onOpenSection,
}: {
  subjects: Subject[];
  topics: Topic[];
  variant: "practice" | "planning";
  /**
   * Route section changes through the hub's open() so the parent
   * stack records where back should return to (e.g. Ferramentas).
   * Falls back to raw setParams when not provided.
   */
  onOpenSection?: (
    section: "bank" | "flashcards",
    extra?: Record<string, string | undefined>,
  ) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [statuses, setStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [lessonsByTopic, setLessonsByTopic] = useState<
    Map<string, { completedAt: string | null }[]>
  >(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const abort = useAbortOnUnmount();

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadModulePrepStatuses(), loadStudyData()])
      .then(([loaded, study]) => {
        if (cancelled) return;
        setStatuses(loaded);
        const map = new Map<string, { completedAt: string | null }[]>();
        for (const lesson of study?.lessons ?? []) {
          if (!lesson.topicId) continue;
          map.set(lesson.topicId, [...(map.get(lesson.topicId) ?? []), lesson]);
        }
        setLessonsByTopic(map);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [subjects, topics]);

  const styles = StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  });

  const nowIso = new Date().toISOString();
  const candidates = subjects.flatMap((subject) =>
    topics
      .filter((topic) => topic.subjectId === subject.id && topic.parentTopicId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((topic) => ({
        subject,
        topic,
        progress: moduleProgress({
          lessons: lessonsByTopic.get(topic.id) ?? [],
          questions: statuses[topic.id]?.questions ?? 0,
          flashcards: [],
          nowIso,
        }),
        status: statuses[topic.id] ?? null,
      })),
  );
  const next = nextModuleByProgress(candidates);
  if (!next) return null;
  const { subject, topic: moduleTopic } = next;

  const doComplete = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const outcomes = await completeModules(
        locale,
        undefined,
        { subjectId: subject.id, topicId: moduleTopic.id },
        { signal: abort.start() },
      );
      setMessage(
        outcomes.length === 0
          ? t("catalog.completeNone")
          : t("catalog.completeDone", {
              lessons: outcomes.reduce((sum, outcome) => sum + outcome.lessonsAdded, 0),
              questions: outcomes.reduce((sum, outcome) => sum + outcome.questionsAdded, 0),
              flashcards: outcomes.reduce((sum, outcome) => sum + outcome.flashcardsAdded, 0),
            }),
      );
      setStatuses(await loadModulePrepStatuses());
    } catch (error) {
      if (!isCancellation(error)) setMessage(t("catalog.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card backgroundColor={theme.areas.ai.container}>
      <SectionHeader
        title={t("catalog.suggestedForYou")}
        icon={profileModuleIcon(subject.name, moduleTopic.name)}
      />
      <Text style={styles.body}>
        {t("catalog.nextModuleLabel", { subject: subject.name, module: moduleTopic.name })}
      </Text>
      {next.status ? (
        <View style={styles.rowActions}>
          <Chip
            label={t(
              next.status.status === "ready"
                ? "catalog.statusReady"
                : next.status.status === "preparing"
                  ? "catalog.statusPreparing"
                  : "catalog.statusPartial",
            )}
            icon={next.status.status === "ready" ? "check-circle-outline" : "progress-clock"}
            tone={next.status.status === "ready" ? "success" : "warning"}
          />
          <Chip
            label={t("catalog.moduleCounts", {
              lessons: next.status.lessons,
              questions: next.status.questions,
              flashcards: next.status.flashcards,
            })}
            icon="layers-outline"
          />
        </View>
      ) : null}
      {message ? (
        <View style={styles.rowActions}>
          <Chip label={message} icon="check-circle-outline" tone="success" />
        </View>
      ) : null}
      <View style={styles.rowActions}>
        {variant === "practice" ? (
          <>
            <AppButton
              label={t("catalog.startPractice")}
              variant="primary"
              icon="help-circle-outline"
              onPress={() =>
                onOpenSection
                  ? onOpenSection("bank", {
                      moduleSubjectId: subject.id,
                      moduleTopicId: moduleTopic.id,
                    })
                  : router.setParams({
                      section: "bank",
                      moduleSubjectId: subject.id,
                      moduleTopicId: moduleTopic.id,
                    })
              }
            />
            <AppButton
              label={t("catalog.reviewFlashcards", { count: 0 })}
              variant="tonal"
              icon="cards-outline"
              onPress={() =>
                onOpenSection
                  ? onOpenSection("flashcards")
                  : router.setParams({ section: "flashcards" })
              }
            />
          </>
        ) : (
          <AppButton
            label={t("catalog.setupPlan")}
            variant="primary"
            icon="calendar-check"
            onPress={() => router.navigate({ pathname: "/study", params: { section: "catalog" } })}
          />
        )}
        {next.status?.status !== "ready" ? (
          <AppButton
            label={t("catalog.completeModule")}
            variant="secondary"
            icon="refresh"
            busy={busy}
            onPress={() => void doComplete()}
          />
        ) : null}
      </View>
    </Card>
  );
}
