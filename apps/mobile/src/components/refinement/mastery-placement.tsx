/**
 * R1.5 Module mastery + placement test, as a hook + pieces for
 * Matéria B+ (2026-12-29): mastery is fused into each module card
 * on the subject grade (no second "Domínio dos módulos" list),
 * the placement test is a quiet row below the grade, and manual
 * override lives in the module drawer. Mastery stays a
 * suggestion only, never a lock — every module stays openable.
 * The optional 10-15 question bank-only placement test suggests
 * a starting module and marks the proven prefix as mastered.
 */
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt } from "@study-platform/core";

import {
  placementResult,
  rootTopicId,
  suggestedModuleIndex,
  type MasteryOverride,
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
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { QuestionRunner } from "./runners";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";

export interface MasteryPlacement {
  data: RefinementData | null;
  loadFailed: boolean;
  reload: () => Promise<void>;
  modules: ModuleInfo[];
  /** Mastery by topic id, fused into the module grade cards. */
  masteryByTopic: ReadonlyMap<string, ModuleInfo>;
  suggestedIndex: number;
  /** Saved placement for this subject, if any. */
  placement: PlacementResult | null;
  /** Just-finished result, before it settles into `placement`. */
  result: PlacementResult | null;
  shownResult: PlacementResult | null;
  prepared: PreparedPlacement | null;
  preparing: boolean;
  busy: boolean;
  resumeInitial: {
    index: number;
    drafts: Record<string, AnswerDraft>;
    attempts: Record<string, Attempt>;
  } | null;
  subjectName: (id: string) => string;
  topicName: (id: string | null) => string | null;
  startPlacement: () => Promise<void>;
  finishPlacement: (attempts: Record<string, Attempt>) => Promise<void>;
  adjustStart: (startIndex: number) => Promise<void>;
  undoPlacement: () => void;
  quitPlacement: () => void;
  setOverride: (topicId: string, state: MasteryOverride | null) => void;
}

export function useMasteryPlacement(subjectId: string): MasteryPlacement {
  const { t } = useTranslation();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.profileId, subjectId]);

  const modules: ModuleInfo[] = data?.modulesBySubject[subjectId] ?? [];
  const placement = data?.placements[subjectId] ?? null;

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
    if (!prepared || !data) return;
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

  return {
    data,
    loadFailed,
    reload,
    modules,
    masteryByTopic: new Map(modules.map((module) => [module.topic.id, module])),
    suggestedIndex: suggestedModuleIndex(modules.map((module) => module.mastery)),
    placement,
    result,
    shownResult: result ?? placement,
    prepared,
    preparing,
    busy,
    resumeInitial,
    subjectName: (id) => data?.subjects.find((subject) => subject.id === id)?.name ?? id,
    topicName: (id) => (id ? (data?.topics.find((topic) => topic.id === id)?.name ?? null) : null),
    startPlacement,
    finishPlacement,
    adjustStart,
    undoPlacement: () => {
      setBusy(true);
      void clearPlacement(subjectId)
        .then(async () => {
          setResult(null);
          await reload();
        })
        .catch(() => Alert.alert(t("refinement.errorGeneric")))
        .finally(() => setBusy(false));
    },
    quitPlacement: () => setPrepared(null),
    setOverride: (topicId, state) => {
      void setMasteryOverride(topicId, state)
        .then(reload)
        .catch(() => Alert.alert(t("refinement.errorGeneric")));
    },
  };
}

/** The placement test itself, replacing the grade while it runs. */
export function PlacementRunnerView({
  placement,
  subjectId,
}: {
  placement: MasteryPlacement;
  subjectId: string;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { prepared } = placement;
  if (!prepared || prepared.partial) return null;
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("refinement.placementTitle")}
        icon="clipboard-text-outline"
        subtitle={t("refinement.placementNoFeedback")}
      />
      <QuestionRunner
        questions={prepared.questions}
        subjectName={placement.subjectName}
        topicName={placement.topicName}
        feedback="atEnd"
        attemptContext="placement"
        initial={placement.resumeInitial ?? undefined}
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
        onFinish={(attempts) => void placement.finishPlacement(attempts)}
        onQuit={placement.quitPlacement}
      />
    </View>
  );
}

/**
 * Placement drawer content: partial-bank notice, saved result
 * with adjust/undo, and (re)start. Opened from the quiet
 * row; starting with no saved result goes straight to the test.
 */
export function PlacementPanel({
  placement,
  subjectId,
}: {
  placement: MasteryPlacement;
  subjectId: string;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { modules, shownResult, result, prepared, preparing, busy } = placement;
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={styles.heading}>
        {t("refinement.placementTitle")}
      </Text>
      {prepared?.partial ? (
        <Notice
          origin="static"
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
                icon={profileModuleIcon(placement.subjectName(subjectId), module.topic.name)}
                selected={index === shownResult.suggestedStartIndex}
                onPress={() => void placement.adjustStart(index)}
              />
            ))}
          </View>
          <AppButton
            label={t("refinement.placementUndo")}
            icon="undo"
            variant="ghost"
            busy={busy}
            onPress={placement.undoPlacement}
          />
        </Card>
      ) : null}
      <AppButton
        label={preparing ? t("refinement.placementPreparing") : t("refinement.placementStart")}
        icon="clipboard-text-outline"
        variant="tonal"
        busy={preparing}
        onPress={() => void placement.startPlacement()}
      />
      <Text style={styles.caption}>{t("refinement.placementSubtitle")}</Text>
    </View>
  );
}
