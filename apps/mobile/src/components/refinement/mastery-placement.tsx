/**
 * R1.5 Module mastery + placement test, shown inside a subject:
 * mastery chips per module (suggestion only, never a lock — every
 * module stays openable), manual override per module, and the
 * optional 10-15 question bank-only placement test that suggests a
 * starting module and marks the proven prefix as mastered.
 */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt } from "@study-platform/core";

import {
  placementResult,
  rootTopicId,
  suggestedModuleIndex,
  type MasteryState,
  type PlacementResult,
} from "../../refinement/refinement-logic";
import type { AnswerDraft } from "../../services/learning-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import {
  applyPlacement,
  loadAttemptsByIds,
  clearPlacement,
  loadRefinementData,
  preparePlacement,
  setMasteryOverride,
  type ModuleInfo,
  type PreparedPlacement,
  type RefinementData,
} from "../../refinement/refinement-service";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EmptyState } from "../empty-state";
import { Chip } from "../chip";
import type { IconName } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { QuestionRunner } from "./runners";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { NearMilestoneLine, PeakEndClosingCard } from "../retention/honest-milestones";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";
import { SubjectBadge } from "../subject-badge";

const STATE_KEYS: Record<MasteryState, string> = {
  not_started: "refinement.masteryNotStarted",
  learning: "refinement.masteryLearning",
  mastered: "refinement.masteryMastered",
};
const STATE_ICONS: Record<MasteryState, IconName> = {
  not_started: "circle-outline",
  learning: "progress-clock",
  mastered: "check-circle",
};
const STATE_TONES: Record<MasteryState, "neutral" | "warning" | "success"> = {
  not_started: "neutral",
  learning: "warning",
  mastered: "success",
};

export function MasteryPlacementSection({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [data, setData] = useState<RefinementData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [prepared, setPrepared] = useState<PreparedPlacement | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useAbortOnUnmount();
  const [resumeInitial, setResumeInitial] = useState<{
    index: number;
    drafts: Record<string, AnswerDraft>;
    attempts: Record<string, Attempt>;
  } | null>(null);

  const reload = useCallback(async () => {
    const loaded = await loadRefinementData();
    setData(loaded);
    setLoadFailed(loaded === null);
  }, []);
  useEffect(() => {
    reload().catch(() => setLoadFailed(true));
  }, [reload]);

  // R1.2: an unfinished placement test for this subject reopens
  // exactly where it stopped.
  useEffect(() => {
    if (!data || prepared) return;
    let cancelled = false;
    void (async () => {
      const resume = await loadResumeStateRaw().catch(() => null);
      if (cancelled || !resume || resume.kind !== "practice" || resume.mode !== "placement") {
        return;
      }
      if ((resume.selection as { subjectId?: string }).subjectId !== subjectId) return;
      const byId = new Map(data.questions.map((q) => [q.id, q]));
      const questions = resume.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is NonNullable<typeof q> => Boolean(q));
      if (questions.length < 10) return;
      const attempts = await loadAttemptsByIds(Object.values(resume.attemptIds)).catch(() => ({}));
      if (cancelled) return;
      setResumeInitial({
        index: resume.index,
        drafts: resume.drafts as Record<string, AnswerDraft>,
        attempts,
      });
      setPrepared({
        subject: data.subjects.find((entry) => entry.id === subjectId)!,
        modules: data.modulesBySubject[subjectId] ?? [],
        questions,
        partial: false,
        filledCount: 0,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [data?.profileId, subjectId]);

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
        <ActivityIndicator color={theme.colors.primary} size="small" />
        <Text style={styles.body}>{t("ui.loading")}</Text>
      </Card>
    );
  }
  const modules: ModuleInfo[] = data.modulesBySubject[subjectId] ?? [];
  if (modules.length === 0) return null;
  const suggested = suggestedModuleIndex(modules.map((module) => module.mastery));
  const placement = data.placements[subjectId] ?? null;
  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;

  const startPlacement = async () => {
    setPreparing(true);
    setResult(null);
    try {
      const next = await preparePlacement(subjectId, { signal: abort.start() });
      setPrepared(next);
      await reload();
    } catch (error) {
      if (!isCancellation(error)) Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setPreparing(false);
    }
  };

  const finishPlacement = async (attempts: Record<string, Attempt>) => {
    if (!prepared) return;
    const topicsById = new Map(data.topics.map((topic) => [topic.id, topic]));
    const computed = placementResult({
      subjectId,
      moduleTopicIds: modules.map((module) => module.topic.id),
      answers: prepared.questions.map((question) => ({
        moduleTopicId: rootTopicId(question.topicId, topicsById),
        isCorrect: attempts[question.id]?.isCorrect === true,
      })),
      takenAt: new Date().toISOString(),
    });
    setBusy(true);
    try {
      await applyPlacement(computed, computed.suggestedStartIndex);
      saveResumeStateSoon(null);
      setResult(computed);
      setPrepared(null);
      await reload();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const adjustStart = async (startIndex: number) => {
    const current = result ?? placement;
    if (!current) return;
    setBusy(true);
    try {
      await applyPlacement(current, startIndex);
      setResult({ ...current, suggestedStartIndex: startIndex });
      await reload();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  if (prepared && !prepared.partial) {
    return (
      <View style={styles.sections}>
        <SectionHeader
          title={t("refinement.placementTitle")}
          icon="clipboard-text-outline"
          subtitle={t("refinement.placementNoFeedback")}
        />
        <QuestionRunner
          questions={prepared.questions}
          subjectName={subjectName}
          topicName={topicName}
          feedback="atEnd"
          attemptContext="placement"
          initial={resumeInitial ?? undefined}
          onProgress={(progress) =>
            saveResumeStateSoon({
              kind: "practice",
              mode: "placement",
              selection: { subjectId },
              questionIds: prepared.questions.map((q) => q.id),
              index: progress.index,
              drafts: progress.drafts as Record<string, unknown>,
              attemptIds: progress.attemptIds,
              examId: null,
              startedAt: new Date().toISOString(),
              timeLimitSeconds: null,
              partial: false,
              targetCount: prepared.questions.length,
              dateKey: null,
              updatedAt: new Date().toISOString(),
            })
          }
          finishLabel={t("refinement.placementFinish")}
          onFinish={(attempts) => void finishPlacement(attempts)}
          onQuit={() => setPrepared(null)}
        />
      </View>
    );
  }

  const shownResult = result ?? placement;
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("refinement.masteryTitle")}
        icon="chart-line"
        subtitle={t("refinement.masterySubtitle")}
      />
      <Text style={styles.caption}>{t("refinement.masteryHow")}</Text>

      {prepared?.partial ? (
        <Notice
          tone="warning"
          icon="information-outline"
          text={t("refinement.placementPartial", { count: prepared.questions.length })}
        />
      ) : null}

      {shownResult ? (
        <Card>
          <SectionHeader title={t("refinement.placementResultTitle")} icon="compass-outline" />
          <Text style={styles.body}>
            {shownResult.suggestedStartIndex >= modules.length - 1 && shownResult.accuracy >= 0.85
              ? t("refinement.placementAllKnown")
              : t("refinement.placementResultBody", {
                  correct: shownResult.correct,
                  total: shownResult.total,
                  module: modules[shownResult.suggestedStartIndex]?.topic.name ?? "",
                })}
          </Text>
          {/* Theory slice 8: peak-end closing right after finishing
              (diagnostic tone; the start module is already decided). */}
          {result ? (
            <PeakEndClosingCard
              closing={peakEndClosing({
                correct: result.correct,
                total: result.total,
                diagnostic: true,
              })}
              summaryText={t("honestMilestones.placementSummary", {
                count: result.masteredTopicIds.length,
              })}
              nextText={t("refinement.placementDone", {
                module: modules[result.suggestedStartIndex]?.topic.name ?? "",
              })}
            />
          ) : null}
          <Text style={styles.label}>{t("refinement.placementAdjust")}</Text>
          <View style={styles.rowActions}>
            {modules.map((module, index) => (
              <Chip
                key={module.topic.id}
                label={module.topic.name}
                icon={profileModuleIcon(subjectName(subjectId), module.topic.name)}
                selected={index === shownResult.suggestedStartIndex}
                onPress={() => void adjustStart(index)}
              />
            ))}
          </View>
          <AppButton
            label={t("refinement.placementUndo")}
            icon="undo"
            variant="ghost"
            busy={busy}
            onPress={() => {
              setBusy(true);
              void clearPlacement(subjectId)
                .then(async () => {
                  setResult(null);
                  await reload();
                })
                .catch(() => Alert.alert(t("refinement.errorGeneric")))
                .finally(() => setBusy(false));
            }}
          />
        </Card>
      ) : null}

      <AppButton
        label={preparing ? t("refinement.placementPreparing") : t("refinement.placementStart")}
        icon="clipboard-text-outline"
        variant="tonal"
        busy={preparing}
        onPress={() => void startPlacement()}
      />
      <Text style={styles.caption}>{t("refinement.placementSubtitle")}</Text>

      {modules.map((module, index) => {
        const isMastered = module.mastery.state === "mastered";
        const isLearning = module.mastery.state === "learning";
        const masteryLabel = [
          module.topic.name,
          t(STATE_KEYS[module.mastery.state]),
          t("refinement.masteryScore", { score: module.mastery.score }),
        ].join(". ");
        return (
          <Card key={module.topic.id}>
            <View style={styles.rowActions}>
              <SubjectBadge
                subjectName={subjectName(subjectId)}
                moduleName={module.topic.name}
                size={32}
              />
              <Text style={styles.heading}>{module.topic.name}</Text>
            </View>
            {(() => {
              const incidence = data.incidenceByTopic.get(module.topic.id);
              return incidence && incidence.bankTotal >= 20 && incidence.share >= 0.15 ? (
                <Text style={styles.caption}>
                  {t("learningScience.incidenceChip", {
                    percent: Math.round(incidence.share * 100),
                  })}
                </Text>
              ) : null;
            })()}
            <View style={styles.rowActions}>
              <Chip
                label={t(STATE_KEYS[module.mastery.state])}
                icon={STATE_ICONS[module.mastery.state]}
                tone={STATE_TONES[module.mastery.state]}
                selected={isMastered}
                size="small"
              />
              {index === suggested && !isMastered ? (
                <Chip
                  label={t("refinement.masterySuggested")}
                  icon="compass-outline"
                  tone="primary"
                  size="small"
                />
              ) : null}
              <Chip
                label={t("refinement.masteryScore", { score: module.mastery.score })}
                icon="target"
                size="small"
              />
              {data.consolidations.get(module.topic.id)?.consolidated ? (
                <Chip
                  label={t("learningScience.consolidatedChip")}
                  icon="calendar-check"
                  tone="success"
                  size="small"
                />
              ) : null}
            </View>
            <ProgressBar
              value={module.mastery.score / 100}
              accessibilityLabel={masteryLabel}
              color={theme.colors.success}
            />
            {data.nearMilestoneByTopic.get(module.topic.id) ? (
              <NearMilestoneLine milestone={data.nearMilestoneByTopic.get(module.topic.id)!} />
            ) : null}
            <View style={styles.rowActions}>
              {!isMastered ? (
                <Chip
                  label={t("refinement.masteryMarkMastered")}
                  icon="check-circle-outline"
                  onPress={() => {
                    void setMasteryOverride(module.topic.id, "mastered")
                      .then(reload)
                      .catch(() => Alert.alert(t("refinement.errorGeneric")));
                  }}
                />
              ) : null}
              {!isLearning ? (
                <Chip
                  label={t("refinement.masteryMarkLearning")}
                  icon="progress-clock"
                  onPress={() => {
                    void setMasteryOverride(module.topic.id, "learning")
                      .then(reload)
                      .catch(() => Alert.alert(t("refinement.errorGeneric")));
                  }}
                />
              ) : null}
              {module.mastery.overridden ? (
                <Chip
                  label={t("refinement.masteryClear")}
                  icon="refresh"
                  onPress={() => {
                    void setMasteryOverride(module.topic.id, null)
                      .then(reload)
                      .catch(() => Alert.alert(t("refinement.errorGeneric")));
                  }}
                />
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}
