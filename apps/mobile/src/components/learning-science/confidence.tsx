/**
 * Slice 4 confidence capture + calibration feedback.
 * "Chutei / Tenho certeza" is one optional tap, never blocking:
 * the confirm button works with no selection, and tapping the
 * selected chip again clears it. Post-answer, high-confidence
 * errors get contrastive feedback (hypercorrection), lucky
 * guesses are told they return to confirm mastery.
 */
import {
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt, Question } from "@study-platform/core";

import { calibrationKind } from "../../learning-science/slice4-logic";
import { chosenAnswerText, correctAnswerText } from "../../refinement/ai-tools-logic";
import { Chip } from "../chip";
import { Notice, useLearningStyles } from "../learning/shared";

export type ConfidenceValue = "guess" | "sure" | null;

export function ConfidenceChips({
  value,
  onChange,
  disabled = false,
}: {
  value: ConfidenceValue;
  onChange: (value: ConfidenceValue) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  if (disabled) return null;
  return (
    <View style={styles.actions}>
      <Text style={styles.caption}>{t("learningScience.confidencePrompt")}</Text>
      <View style={styles.rowActions}>
        <Chip
          label={t("learningScience.confidenceGuess")}
          icon="help-circle-outline"
          selected={value === "guess"}
          onPress={() => onChange(value === "guess" ? null : "guess")}
        />
        <Chip
          label={t("learningScience.confidenceSure")}
          icon="check-circle-outline"
          selected={value === "sure"}
          onPress={() => onChange(value === "sure" ? null : "sure")}
        />
      </View>
    </View>
  );
}

/** Post-answer calibration feedback; renders nothing without signal. */
export function CalibrationFeedback({
  question,
  attempt,
}: {
  question: Question;
  attempt: Attempt;
}) {
  const { t } = useTranslation();
  const kind = calibrationKind(attempt.confidence ?? null, attempt.isCorrect);
  if (kind === "none") return null;
  const labels = { trueLabel: t("practice.trueLabel"), falseLabel: t("practice.falseLabel") };
  if (kind === "hypercorrection") {
    const text = [
      t("learningScience.hypercorrectionTitle"),
      t("learningScience.hypercorrectionBody", {
        chosen: chosenAnswerText(question, attempt.answer, labels) ?? "—",
        correct: correctAnswerText(question, labels),
      }),
    ].join(". ");
    return <Notice tone="warning" icon="alert-circle-outline" text={text} />;
  }
  if (kind === "luckyGuess") {
    const text = [t("learningScience.luckyGuessTitle"), t("learningScience.luckyGuessBody")].join(
      " ",
    );
    return <Notice tone="primary" icon="lightbulb-outline" text={text} />;
  }
  return (
    <Notice
      tone={kind === "calibratedSure" ? "success" : "primary"}
      icon={kind === "calibratedSure" ? "check-circle-outline" : "information-outline"}
      text={t(
        kind === "calibratedSure" ? "learningScience.calibratedSure" : "learningScience.knownGap",
      )}
    />
  );
}
