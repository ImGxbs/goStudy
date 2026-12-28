/**
 * Learning-loops UI (2026-12-23): distractor feedback + repair
 * retry panel and the worked-example fading ladder card, shared by
 * Praticar sessions and the QuestionRunner (error notebook, guided
 * session, retention). Logic lives in src/learning-loops; this file
 * only renders localized messages — the gabarito is never rendered
 * here during feedback/retry (the logic payload cannot carry it).
 */
import { useState } from "react";
import { View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import type { AnswerDraft } from "../../services/learning-logic";
import type {
  DistractorFeedback,
  RepairChoice,
  RepairQuestion,
} from "../../learning-loops/distractor-feedback-logic";
import {
  advanceLadderProgress,
  createLadderProgress,
  currentLadderStepKind,
  gradeLadderAttempt,
  type LadderProgressState,
  type WorkedExampleLadderPlan,
} from "../../learning-loops/worked-example-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Notice, OptionRow, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";

/** Draft -> repair choice for MC/TF; null for other types/incomplete. */
export function repairChoiceFromDraft(question: Question, draft: AnswerDraft): RepairChoice | null {
  if (question.type === "multiple_choice" && draft.mcIndex !== null) {
    return { type: "multiple_choice", selectedIndex: draft.mcIndex };
  }
  if (question.type === "true_false" && draft.tfValue !== null) {
    return { type: "true_false", value: draft.tfValue };
  }
  return null;
}

export function isRepairQuestion(question: Question): question is RepairQuestion {
  return question.type === "multiple_choice" || question.type === "true_false";
}

/**
 * Wrong-first-attempt panel: why the chosen distractor is the trap
 * plus a hint, then one retry — no gabarito anywhere in sight.
 */
export function RepairFeedbackPanel({
  feedback,
  onRetry,
  onGiveUp,
  busy = false,
}: {
  feedback: DistractorFeedback;
  onRetry: () => void;
  onGiveUp: () => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const choiceLabel =
    "value" in feedback.chosen
      ? feedback.chosen.value
        ? t("practice.trueLabel")
        : t("practice.falseLabel")
      : null;
  return (
    <View style={styles.actions}>
      {feedback.messages.map((message, index) => (
        <Notice
          origin="action"
          key={message.key}
          tone={index === 0 ? "warning" : "primary"}
          icon={index === 0 ? "alert-circle-outline" : "lightbulb-outline"}
          text={t(message.key, {
            ...message.params,
            ...(choiceLabel !== null ? { choice: choiceLabel } : {}),
          })}
        />
      ))}
      <Notice
        tone="primary"
        icon="refresh"
        text={t("learningLoops.repairRetry.offer")}
        origin="action"
      />
      <AppButton
        label={t("learningLoops.repairRetry.tryAgain")}
        icon="refresh"
        variant="primary"
        busy={busy}
        onPress={onRetry}
      />
      <AppButton
        label={t("learningLoops.repairRetry.giveUp")}
        icon="eye-outline"
        variant="ghost"
        busy={busy}
        onPress={onGiveUp}
      />
    </View>
  );
}

/**
 * Worked-example ladder shown before a Fixação session when mastery
 * says the student still gains from scaffolding (novice/intermediate).
 * Resolved example teaches with the answer visible on purpose;
 * completion hides the final step and the gabarito until the student
 * picks; the session itself is the independent step. Advanced
 * students never see this card (plan has no scaffold steps).
 */
export function LadderCard({
  plan,
  questionsById,
  onDone,
}: {
  plan: WorkedExampleLadderPlan;
  questionsById: ReadonlyMap<string, Question>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const scaffoldSteps = plan.steps.filter(
    (step): step is Extract<typeof step, { kind: "resolved-example" | "completion" }> =>
      step.kind !== "independent",
  );
  const [progress, setProgress] = useState<LadderProgressState>(() => createLadderProgress(plan));
  const [selected, setSelected] = useState<number | null>(null);
  const [completionResult, setCompletionResult] = useState<boolean | null>(null);
  const currentKind = currentLadderStepKind(progress);
  const step =
    scaffoldSteps.find((entry) => entry.kind === currentKind) ?? scaffoldSteps[0] ?? null;

  if (!step || completionResult !== null) {
    return (
      <Card>
        <View style={styles.actions}>
          <SectionHeader title={t("learningLoops.ladder.title")} icon="stairs" />
          {completionResult !== null ? (
            <Notice
              tone={completionResult ? "success" : "warning"}
              icon={completionResult ? "check-circle-outline" : "information-outline"}
              text={t(
                completionResult
                  ? "learningLoops.ladder.completionCorrect"
                  : "learningLoops.ladder.completionWrong",
              )}
            />
          ) : null}
          {progress.supportRecommended ? (
            <Notice
              tone="primary"
              icon="book-open-outline"
              text={t("learningLoops.ladder.support")}
            />
          ) : null}
          <AppButton
            label={t("learningLoops.ladder.startPractice")}
            icon="play"
            variant="primary"
            onPress={onDone}
          />
        </View>
      </Card>
    );
  }

  const view = step.publicView;
  return (
    <Card>
      <View style={styles.actions}>
        <SectionHeader title={t("learningLoops.ladder.title")} icon="stairs" />
        <View style={styles.rowActions}>
          <Chip
            label={t(
              step.kind === "resolved-example"
                ? "learningLoops.ladder.resolvedChip"
                : "learningLoops.ladder.completionChip",
            )}
            icon={step.kind === "resolved-example" ? "eye-outline" : "puzzle-outline"}
            tone="primary"
            size="small"
          />
        </View>
        <Text style={styles.caption}>
          {t(
            step.kind === "resolved-example"
              ? "learningLoops.ladder.resolvedBody"
              : "learningLoops.ladder.completionBody",
          )}
        </Text>
        <RichText text={view.prompt} style={styles.prompt} />
        {step.kind === "resolved-example" ? (
          <>
            <View style={styles.actions} accessibilityRole="radiogroup">
              {view.options.map((option, index) => (
                <OptionRow
                  key={index}
                  label={option}
                  position={{ index, total: view.options.length }}
                  badge={String.fromCharCode(65 + index)}
                  selected={index === step.publicView.correctIndex}
                  disabled
                  onPress={() => undefined}
                />
              ))}
            </View>
            {step.publicView.workedSteps.map((workedStep, index) => (
              <View key={index} style={styles.subCard}>
                <RichText text={workedStep} style={styles.alternative} />
              </View>
            ))}
            <AppButton
              label={t("learningLoops.ladder.continue")}
              icon="chevron-right"
              variant="primary"
              onPress={() => {
                const next = advanceLadderProgress(progress, {
                  kind: "resolved-example",
                  viewed: true,
                });
                setProgress(next);
                if (currentLadderStepKind(next) === "independent" || !currentLadderStepKind(next)) {
                  setCompletionResult(true);
                }
              }}
            />
          </>
        ) : (
          <>
            {step.publicView.shownSteps.map((shownStep, index) => (
              <View key={index} style={styles.subCard}>
                <RichText text={shownStep} style={styles.alternative} />
              </View>
            ))}
            <Notice
              tone="primary"
              icon="eye-off-outline"
              text={t("learningLoops.ladder.hiddenSteps", {
                count: step.publicView.hiddenStepCount,
              })}
            />
            <View style={styles.actions} accessibilityRole="radiogroup">
              {view.options.map((option, index) => (
                <OptionRow
                  key={index}
                  label={option}
                  position={{ index, total: view.options.length }}
                  badge={String.fromCharCode(65 + index)}
                  selected={selected === index}
                  onPress={() => setSelected(index)}
                />
              ))}
            </View>
            <AppButton
              label={t("learningLoops.ladder.continue")}
              icon="chevron-right"
              variant="primary"
              disabled={selected === null}
              onPress={() => {
                if (selected === null) return;
                const question = questionsById.get(step.questionId);
                const graded = question ? gradeLadderAttempt(question, selected) : null;
                const correct = graded?.isCorrect ?? false;
                setProgress((previous) =>
                  advanceLadderProgress(previous, {
                    kind: "completion",
                    correct,
                  }),
                );
                setCompletionResult(correct);
              }}
            />
          </>
        )}
        <AppButton
          label={t("learningLoops.ladder.skip")}
          icon="chevron-right"
          variant="ghost"
          onPress={onDone}
        />
      </View>
    </Card>
  );
}
